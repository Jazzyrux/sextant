import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const script = readFileSync(new URL('../public/atlas/place-sheet.js', import.meta.url), 'utf8');

function varint(value) {
  let n = BigInt.asUintN(64, BigInt(value));
  const bytes = [];
  while (n >= 0x80n) { bytes.push(Number(n & 0x7fn) | 0x80); n >>= 7n; }
  bytes.push(Number(n));
  return Uint8Array.from(bytes);
}
function fieldBytes(field, bytes) {
  const head = varint((field << 3) | 2);
  const out = new Uint8Array(head.length + varint(bytes.length).length + bytes.length);
  const len = varint(bytes.length);
  out.set(head, 0); out.set(len, head.length); out.set(bytes, head.length + len.length);
  return out;
}
function fieldVarint(field, value) {
  const head = varint(field << 3);
  const val = varint(value);
  const out = new Uint8Array(head.length + val.length);
  out.set(head, 0); out.set(val, head.length);
  return out;
}
function concat(...parts) {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}
const text = value => new TextEncoder().encode(value);
function tripUpdate({ tripId, stopId, arrivalDelay, departureDelay, cancelled = false, time = 1700000600 }) {
  const trip = concat(
    fieldBytes(1, text(tripId)),
    fieldBytes(5, text('TER:FR:1')),
    ...(cancelled ? [fieldVarint(4, 3)] : []),
  );
  const event = delay => concat(fieldVarint(1, delay), fieldVarint(2, time));
  const stop = concat(
    fieldBytes(2, event(arrivalDelay)),
    fieldBytes(3, event(departureDelay)),
    fieldBytes(4, text(stopId)),
  );
  return fieldBytes(2, fieldBytes(3, concat(fieldBytes(1, trip), fieldBytes(2, stop))));
}
function feed(entities, timestamp = 1700000500) {
  const header = concat(fieldVarint(3, timestamp), fieldBytes(4, text('2.0')));
  return concat(fieldBytes(1, header), ...entities);
}

function loadSheet(fetchImpl) {
  const context = {
    window: null,
    fetch: fetchImpl,
    URL, AbortController, TextDecoder, Uint8Array, ArrayBuffer, Intl, console,
    setTimeout, clearTimeout,
    navigator: { languages: ['fr-FR', 'en'] },
    document: { documentElement: { lang: 'fr' } },
    zoom: 8,
  };
  context.window = context;
  vm.runInNewContext(script, context);
  return context;
}

test('GTFS-Realtime : décodage protobuf, correspondance de gare, retard et annulation', () => {
  const { ATLAS_PLACE_SHEET: S } = loadSheet(async () => { throw new Error('no fetch'); });
  const bytes = feed([
    tripUpdate({ tripId: 'TRIP-OK', stopId: 'StopPoint:OCETrain TER-87212027', arrivalDelay: 120, departureDelay: 300 }),
    tripUpdate({ tripId: 'TRIP-CANCEL', stopId: 'StopPoint:OCETrain TER-87212005', arrivalDelay: 0, departureDelay: 0, cancelled: true }),
  ]);
  const decoded = S.decodeGtfsRt(bytes);
  assert.equal(decoded.header.timestamp, 1700000500);
  assert.equal(decoded.tripUpdates.length, 2);
  const matched = S.matchStationFeed(decoded, [{ field: 'identifiant_gestionnaire', value: '87212027' }]);
  assert.equal(matched.matchedStops, 1);
  assert.equal(matched.items.length, 2);
  assert.equal(matched.items[0].kind, 'arrivée');
  assert.equal(matched.items[0].delayText, 'retard 2 min');
  assert.equal(matched.items[1].kind, 'départ');
  assert.equal(matched.items[1].delayText, 'retard 5 min');
  const cancelled = S.matchStationFeed(decoded, [{ field: 'identifiant_gestionnaire', value: '87212005' }]);
  assert.ok(cancelled.items.every(item => item.cancelled && item.delayText === 'annulé'));
  assert.equal(S.stopCode('StopPoint:OCETrain TER-87212027'), '87212027');
  const translated = concat(fieldBytes(1, concat(fieldBytes(1, text('Travaux en gare')), fieldBytes(2, text('fr')))), fieldBytes(1, concat(fieldBytes(1, text('Works at station')), fieldBytes(2, text('en')))));
  const alertFeed = feed([fieldBytes(2, fieldBytes(5, concat(fieldVarint(6, 2), fieldVarint(7, 1), fieldBytes(10, translated), fieldBytes(11, translated))))]);
  const alertDecoded = S.decodeGtfsRt(alertFeed);
  assert.equal(alertDecoded.alerts.length, 1);
  assert.equal(alertDecoded.alerts[0].header, 'Travaux en gare');
  assert.equal(alertDecoded.alerts[0].description, 'Travaux en gare');
  assert.equal(alertDecoded.alerts[0].cause, 2);
  assert.equal(alertDecoded.alerts[0].effect, 1);
  assert.throws(() => S.decodeGtfsRt(new Uint8Array([0xff, 0xff, 0xff])), /GTFS-Realtime|varint|protobuf/);
});

test('découverte GTFS-RT : sélection par termes dynamiques, aucun flux SNCF écrit en dur', () => {
  const { ATLAS_PLACE_SHEET: S } = loadSheet(async () => { throw new Error('no fetch'); });
  const datasets = [
    {
      id: 'd-sncf', title: 'Réseau SNCF TGV, Intercités et TER', publisher: { name: 'SNCF' },
      page_url: 'https://transport.example/sncf', covered_area: [{ nom: 'France' }],
      resources: [
        { title: 'GTFS-RT trip updates', format: 'gtfs-rt', url: 'https://flux.example/a.pb' },
        { title: 'GTFS-RT service alerts', format: 'gtfs-rt', url: 'https://flux.example/b.pb' },
        { title: 'GTFS horaires', format: 'gtfs', url: 'https://flux.example/gtfs.zip' },
      ],
    },
    {
      id: 'd-bus', title: 'Bus de Toulouse', publisher: { name: 'Tisséo' },
      page_url: 'https://transport.example/toulouse', covered_area: [{ nom: 'Toulouse' }],
      resources: [{ title: 'Vehicle positions', format: 'gtfs-rt', url: 'https://flux.example/c.pb' }],
    },
  ];
  const found = S.discoverGtfsFeeds(datasets, ['Gare de Strasbourg', 'SNCF', 'Strasbourg', '87212027']);
  assert.equal(found.examinedDatasets, 2);
  assert.equal(found.rtDatasets, 3);
  assert.equal(found.selected.dataset.id, 'd-sncf');
  assert.deepEqual(Array.from(found.selected.resources.map(r => r.kind)), ['tripUpdates', 'alerts']);
  assert.equal(found.selected.resources[0].url, 'https://flux.example/a.pb');
  const none = S.discoverGtfsFeeds(datasets, ['Lieu sans transport']);
  assert.equal(none.selected, null);
  assert.doesNotMatch(script, /proxy\.transport\.data\.gouv\.fr\/resource\/sncf|sncf-gtfs-rt/);
});

test('preuve gare : une gare avec code est reconnue, une ville ou un arrêt de tram ne le sont pas', () => {
  const { ATLAS_PLACE_SHEET: S } = loadSheet(async () => { throw new Error('no fetch'); });
  const station = S.__test.stationEvidence({ name: 'Gare de Strasbourg', layerText: 'WFS gares', attrs: { identifiant_gestionnaire: '87212027' } }, { entity: null }, null);
  assert.equal(station.active, true);
  assert.deepEqual(Array.from(station.codes.map(c => c.value)), ['87212027']);
  const city = S.__test.stationEvidence({ name: 'Paris', layerText: 'communes', attrs: {} }, { entity: null }, { extract: 'Capitale de la France.' });
  assert.equal(city.active, false);
  const tram = S.__test.stationEvidence({ name: 'Station de tram Gare Centrale', layerText: 'arrêts', attrs: { stop_id: 'StopPoint:TRAM-123' } }, { entity: null }, { description: 'station de tramway' });
  assert.equal(tram.active, false);
  assert.deepEqual(JSON.parse(JSON.stringify(S.stationCodes({ attrs: { autre: 'x', code: 'StopPoint:OCETrain-87212027' } }))), [{ field: 'code', value: '87212027' }]);
});

function mockCard() {
  const hosts = {};
  const listeners = [];
  const selectorMap = { '[data-ps-live]': 'live', '[data-ps-identity]': 'identity', '[data-ps-history]': 'history', '[data-ps-news]': 'news', '[data-ps-around]': 'around', '[data-ps-links]': 'links' };
  const card = {
    dataset: {},
    querySelector(sel) {
      const key = selectorMap[sel];
      if (!key) return null;
      hosts[key] ||= { innerHTML: '', dataset: {} };
      return hosts[key];
    },
    addEventListener(type, fn) { if (type === 'click') listeners.push(fn); },
  };
  return { card, hosts, listeners };
}

test('fiche gare complète : six catégories, gare, retard, blocage positions, travaux, liens et clic entité liée', async () => {
  const trips = feed([
    tripUpdate({ tripId: 'TRIP-OK', stopId: 'StopPoint:OCETrain TER-87212027', arrivalDelay: 120, departureDelay: 300 }),
  ]);
  const requested = [];
  const fetchImpl = async (url) => {
    const href = String(url);
    requested.push(href);
    const json = body => ({ ok: true, status: 200, text: async () => JSON.stringify(body), json: async () => body });
    if (href.startsWith('https://transport.data.gouv.fr/api/datasets')) {
      return json([{ id: 'd1', title: 'Réseau SNCF TGV, Intercités et TER', publisher: { name: 'SNCF' }, page_url: 'https://transport.example/sncf', covered_area: [{ nom: 'France' }], resources: [
        { title: 'Trip updates', format: 'gtfs-rt', url: 'https://flux.example/trips.pb' },
        { title: 'Alertes', format: 'gtfs-rt', url: 'https://flux.example/alerts.pb' },
      ] }]);
    }
    if (href === 'https://flux.example/trips.pb') return { ok: true, status: 200, arrayBuffer: async () => trips.buffer.slice(trips.byteOffset, trips.byteOffset + trips.byteLength) };
    if (href === 'https://flux.example/alerts.pb') return { ok: true, status: 200, arrayBuffer: async () => feed([]).buffer };
    if (href.includes('list=geosearch')) return json({ query: { geosearch: [{ title: 'Q801473', lat: 48.585144, lon: 7.734263, dist: 12 }] } });
    if (href.includes('wbgetentities') && href.includes('Q801473')) {
      return json({ entities: { Q801473: {
        labels: { fr: { value: 'Gare de Strasbourg-Ville' } }, descriptions: { fr: { value: 'gare ferroviaire française' } },
        sitelinks: { frwiki: { title: 'Gare de Strasbourg-Ville' } },
        claims: {
          P137: [{ mainsnak: { datavalue: { value: { id: 'Q13646' } } } }],
          P81: [{ mainsnak: { datavalue: { value: { id: 'Q268299' } } } }],
          P856: [{ mainsnak: { datavalue: { value: 'https://www.gares-sncf.com/fr/gare/fraeg/strasbourg' } } }],
          P1619: [{ mainsnak: { datavalue: { value: { time: '+1883-01-01T00:00:00Z' } } } }],
        },
      } } });
    }
    if (href.includes('wbgetentities') && href.includes('Q13646')) {
      return json({ entities: { Q13646: { labels: { fr: { value: 'SNCF' } }, descriptions: { fr: { value: 'entreprise ferroviaire' } }, claims: { P856: [{ mainsnak: { datavalue: { value: 'https://www.sncf.com' } } }] } } } });
    }
    if (href.includes('wbgetentities') && href.includes('Q268299')) {
      return json({ entities: { Q268299: { labels: { fr: { value: 'ligne de Paris-Est à Strasbourg-Ville' } }, descriptions: {}, claims: {} } } });
    }
    if (href.includes('wbgetentities')) {
      return json({ entities: { Q999: { labels: { fr: { value: 'entité liée' } }, descriptions: {}, claims: {} } } });
    }
    if (href.includes('wikipedia.org/w/api.php')) return json({ query: { search: [] } });
    if (href.includes('api/rest_v1/page/summary/')) return json({ title: 'Gare de Strasbourg-Ville', extract: 'La gare de Strasbourg est une gare ferroviaire française. Sa rénovation a modernisé les quais.', content_urls: { desktop: { page: 'https://fr.wikipedia.org/wiki/Gare_de_Strasbourg-Ville' } } });
    if (href.includes('api.open-meteo.com')) return json({ current: { temperature_2m: 4.2, weather_code: 3, wind_speed_10m: 8, precipitation: 0, time: '2026-12-16T08:00' } });
    if (href.startsWith('/api/atlas/news')) return json({ ok: true, source: 'Google News RSS', articles: [{ title: 'Travaux en gare de Strasbourg', url: 'https://news.example/a', domain: 'news.example', publishedAt: '2026-12-15T10:00:00Z' }] });
    throw new Error('URL inattendue : ' + href);
  };
  const context = loadSheet(fetchImpl);
  const opened = [];
  context.atlasInfoCard = payload => opened.push(payload);
  context.focus = (where, zoom) => opened.push({ focus: where, zoom });
  const S = context.ATLAS_PLACE_SHEET;
  const { card, hosts, listeners } = mockCard();
  const payload = { kind: 'live', name: 'Gare de Strasbourg', id: 'g1', lat: 48.585094, lon: 7.734588, source: 'WFS gares', attributes: { identifiant_gestionnaire: '87212027' } };
  const result = await S.attach(card, payload, {});
  assert.equal(result.station.status, 'ok', JSON.stringify(result.station, null, 2));
  assert.match(hosts.live.innerHTML, /départ \d\d:\d\d UTC/);
  assert.match(hosts.live.innerHTML, /retard 2 min/);
  assert.match(hosts.live.innerHTML, /retard 5 min/);
  assert.match(hosts.live.innerHTML, /0 flux de positions/);
  assert.match(hosts.live.innerHTML, /Open-Meteo|Température/);
  assert.match(hosts.identity.innerHTML, /SNCF/);
  assert.match(hosts.identity.innerHTML, /ligne de Paris-Est à Strasbourg-Ville/);
  assert.match(hosts.identity.innerHTML, /87212027/);
  assert.match(hosts.history.innerHTML, /1883/);
  assert.match(hosts.history.innerHTML, /rénovation/);
  assert.match(hosts.history.innerHTML, /Travaux en gare de Strasbourg/);
  assert.match(hosts.news.innerHTML, /Travaux en gare de Strasbourg/);
  assert.match(hosts.around.innerHTML, /data-ps-open/);
  assert.match(hosts.links.innerHTML, /pl-ticket-link/);
  assert.match(hosts.links.innerHTML, /ne vend aucun billet/);
  assert.match(hosts.links.innerHTML, /https:\/\/flux\.example\/trips\.pb/);
  assert.ok(S.sources().some(source => source.id === 'gtfsrt' && source.status === 'branché'));
  const handler = listeners[0];
  handler({ preventDefault() {}, target: { closest: () => ({ dataset: { psQid: 'Q13646', psName: 'SNCF', psLat: '', psLon: '' } }) } });
  assert.equal(opened[0].name, 'SNCF');
  assert.equal(opened[0].sourceUrl, 'https://www.wikidata.org/wiki/Q13646');
  assert.equal(opened[0].attributes.wikidataId, 'Q13646');
});

test('stade : preuve, requêtes d’équipe et choix ESPN (football, rugby, femmes exclues)', () => {
  const { ATLAS_PLACE_SHEET: S } = loadSheet(async () => { throw new Error('no fetch'); });
  const T = S.__test;
  assert.equal(T.stadiumEvidence({ name: 'Parc des Princes', layerText: 'Wikidata', attrs: {} }, { entity: null }, { description: 'stade de football situé à Paris' }).active, true);
  assert.equal(T.stadiumEvidence({ name: 'Stade de France', layerText: 'POI', attrs: {} }, { entity: null }, { description: 'stade situé à Saint-Denis' }).active, true);
  assert.equal(T.stadiumEvidence({ name: 'Stade Français', layerText: 'Wikidata', attrs: {} }, { entity: null }, { description: 'club de rugby français' }).active, false);
  assert.equal(T.stadiumEvidence({ name: 'Paris Saint-Germain', layerText: 'Wikidata', attrs: {} }, { entity: null }, { description: 'club de football français' }).active, false);
  assert.ok(Array.from(T.teamQueries('équipe de France de football')).includes('France'));
  assert.ok(Array.from(T.teamQueries('équipe de France de rugby à XV')).includes('France'));
  const teams = [
    { uid: 's:600~t:478', displayName: 'France', subtitle: "Men's soccer team", sport: 'soccer', defaultLeagueSlug: 'uefa.nations' },
    { uid: 's:600~t:2755', displayName: 'France', subtitle: "Women's soccer team", sport: 'soccer', defaultLeagueSlug: 'uefa.w.nations' },
    { uid: 's:300~t:9', displayName: 'France', subtitle: 'Rugby', sport: 'rugby', defaultLeagueSlug: '164205' },
  ];
  assert.equal(T.chooseEspnTeam(teams, 'équipe de France de football', 'équipe nationale masculine de football').uid, 's:600~t:478');
  assert.equal(T.chooseEspnTeam(teams, 'équipe de France de rugby à XV', 'équipe nationale de rugby à XV').uid, 's:300~t:9');
  const parsed = T.parseEspnEvent({
    id: '1', date: '2026-12-12T16:15Z', name: 'Paris FC at Paris Saint-Germain',
    competitions: [{ date: '2026-12-12T16:15Z', status: { type: { state: 'post', description: 'Full Time', shortDetail: 'FT' } },
      competitors: [
        { homeAway: 'home', winner: true, team: { id: '160', displayName: 'Paris Saint-Germain' }, score: { displayValue: '2' } },
        { homeAway: 'away', team: { id: '6851', displayName: 'Paris FC' }, score: { displayValue: '0' } },
      ] }],
  }, '160');
  assert.equal(parsed.state, 'post');
  assert.equal(parsed.opp.name, 'Paris FC');
  assert.equal(parsed.teamScore, '2');
  assert.equal(parsed.oppScore, '0');
  assert.equal(parsed.home, true);
});

test('fiche stade complète : club cliquable, prochain match, entraînement, classement, résultats, actus et blocage expliqué', async () => {
  const dayMs = 86400000;
  const today = new Date();
  const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const future = new Date(todayUtc + 17 * dayMs).toISOString();
  const futureDay = future.slice(0, 10).replace(/-/g, '');
  const requested = [];
  const fetchImpl = async (url) => {
    const href = String(url);
    requested.push(href);
    const json = body => ({ ok: true, status: 200, text: async () => JSON.stringify(body), json: async () => body });
    if (href.includes('list=geosearch')) return json({ query: { geosearch: [{ title: 'Q193431', lat: 48.84145, lon: 2.25305, dist: 5 }] } });
    if (href.includes('query.wikidata.org/sparql')) {
      return json({ results: { bindings: [
        { club: { value: 'http://www.wikidata.org/entity/Q483020' }, clubLabel: { value: 'Paris Saint-Germain FC' } },
        { club: { value: 'http://www.wikidata.org/entity/Q2944149' }, clubLabel: { value: 'Celtic de Paris' } },
        { club: { value: 'http://www.wikidata.org/entity/Q124753' }, clubLabel: { value: 'Coupe du monde de rugby à XV 2007' } },
      ] } });
    }
    if (href.includes('wbgetentities')) {
      const rawIds = decodeURIComponent((/[?&]ids=([^&"]+)/.exec(href) || [])[1] || '');
      const ids = rawIds.split('|').filter(Boolean);
      if (/^P\d+$/.test(rawIds)) return json({ entities: { [rawIds]: { labels: { fr: { value: rawIds === 'P466' ? 'occupant' : 'terrain d’accueil' } } } } });
      const entities = {};
      if (ids.includes('Q193431')) entities.Q193431 = {
        labels: { fr: { value: 'Parc des Princes' } }, descriptions: { fr: { value: 'stade de football situé à Paris' } },
        sitelinks: { frwiki: { title: 'Parc des Princes' } },
        claims: {
          P466: [{ mainsnak: { datavalue: { value: { id: 'Q483020' } } } }],
          P856: [{ mainsnak: { datavalue: { value: 'https://www.psg.fr/club/parc-des-princes' } } }],
          P1619: [{ mainsnak: { datavalue: { value: { time: '+1972-05-25T00:00:00Z' } } } }],
        },
      };
      if (ids.includes('Q483020')) entities.Q483020 = {
        labels: { fr: { value: 'Paris Saint-Germain FC' } }, descriptions: { fr: { value: 'club de football français' } },
        sitelinks: { frwiki: { title: 'Paris Saint-Germain Football Club' } },
        claims: { P115: [{ mainsnak: { datavalue: { value: { id: 'Q193431' } } } }], P856: [{ mainsnak: { datavalue: { value: 'https://www.psg.fr' } } }] },
      };
      if (ids.includes('Q2944149')) entities.Q2944149 = { labels: { fr: { value: 'Celtic de Paris' } }, descriptions: { fr: { value: 'ancienne équipe de rugby à XIII' } }, claims: {} };
      if (ids.includes('Q124753')) entities.Q124753 = { labels: { fr: { value: 'Coupe du monde de rugby à XV 2007' } }, descriptions: { fr: { value: 'compétition de rugby' } }, claims: {} };
      return json({ entities });
    }
    if (href.includes('wikipedia.org/w/api.php')) return json({ query: { search: [] } });
    if (href.includes('api/rest_v1/page/summary/')) return json({ title: 'Parc des Princes', extract: 'Le Parc des Princes est un stade de football situé à Paris. Sa rénovation a été achevée en 2016.', content_urls: { desktop: { page: 'https://fr.wikipedia.org/wiki/Parc_des_Princes' } } });
    if (href.includes('api.open-meteo.com')) return json({ current: { temperature_2m: 9, weather_code: 2, wind_speed_10m: 9, precipitation: 0, time: '2026-12-16T08:00' } });
    if (href.startsWith('/api/atlas/news')) {
      const q = new URL('https://x.test' + href).searchParams.get('q') || '';
      if (/entraînement/.test(q)) return json({ ok: true, source: 'Google News RSS', articles: [{ title: 'Entraînement du Paris Saint-Germain avant Lens', url: 'https://news.example/train', domain: 'news.example', publishedAt: new Date(Date.now() - 3600000).toISOString() }] });
      if (/Paris Saint-Germain/.test(q)) return json({ ok: true, source: 'Google News RSS', articles: [{ title: 'Paris Saint-Germain prépare le mercato', url: 'https://news.example/psg', domain: 'news.example', publishedAt: '2026-12-15T09:00:00Z' }] });
      return json({ ok: true, source: 'Google News RSS', articles: [{ title: 'Le Parc des Princes accueille un concert', url: 'https://news.example/stade', domain: 'news.example', publishedAt: '2026-12-14T10:00:00Z' }] });
    }
    if (href.includes('/apis/search/v2')) return json({ results: [{ type: 'team', contents: [{ uid: 's:600~t:160', displayName: 'Paris Saint-Germain', subtitle: 'Ligue 1', sport: 'soccer', defaultLeagueSlug: 'fra.1', abbreviation: 'PSG', link: { web: 'https://www.espn.com/football/club/_/id/160' } }] }] });
    if (href.includes('/teams/160/schedule')) return json({ events: [
      { id: 'e1', date: '2026-12-12T16:15Z', name: 'Paris FC at Paris Saint-Germain', competitions: [{ date: '2026-12-12T16:15Z', status: { type: { state: 'post', description: 'Full Time', shortDetail: 'FT' } }, competitors: [
        { homeAway: 'home', winner: true, team: { id: '160', displayName: 'Paris Saint-Germain' }, score: { displayValue: '2' } },
        { homeAway: 'away', team: { id: '6851', displayName: 'Paris FC' }, score: { displayValue: '0' } },
      ] }] },
    ] });
    if (href.includes('/scoreboard?dates=')) {
      if (href.includes(futureDay)) return json({ events: [{ id: 'e2', date: future, name: 'Paris Saint-Germain at Lens', competitions: [{ date: future, status: { type: { state: 'pre', description: 'Scheduled', shortDetail: 'Scheduled' } }, venue: { fullName: 'Stade Bollaert-Delelis' }, competitors: [
        { homeAway: 'home', team: { id: '176', displayName: 'Lens' } },
        { homeAway: 'away', team: { id: '160', displayName: 'Paris Saint-Germain' } },
      ], links: [{ rel: ['summary', 'desktop'], href: 'https://www.espn.com/soccer/game/_/gameId/e2' }] }] }] });
      return json({ events: [] });
    }
    if (href.includes('/standings')) return json({ children: [{ name: 'French Ligue 1 2026-27', standings: { entries: [
      { team: { id: '160' }, stats: [{ name: 'rank', displayValue: '1' }, { name: 'points', displayValue: '35' }, { name: 'gamesPlayed', displayValue: '14' }, { name: 'wins', displayValue: '11' }, { name: 'ties', displayValue: '2' }, { name: 'losses', displayValue: '1' }, { name: 'pointDifferential', displayValue: '+19' }] },
    ], links: [{ href: 'https://www.espn.com/soccer/table/_/league/fra.1' }] } }] });
    throw new Error('URL inattendue : ' + href);
  };
  const context = loadSheet(fetchImpl);
  const opened = [];
  context.atlasInfoCard = payload => opened.push(payload);
  context.focus = () => {};
  const S = context.ATLAS_PLACE_SHEET;
  const { card, hosts, listeners } = mockCard();
  const result = await S.attach(card, { kind: 'live', name: 'Parc des Princes', id: 'st1', lat: 48.84145, lon: 2.25305, source: 'Wikidata' }, {});
  assert.match(hosts.live.innerHTML, /Parc des Princes/);
  assert.match(hosts.live.innerHTML, /Paris Saint-Germain FC/);
  assert.match(hosts.live.innerHTML, /data-ps-club="Q483020"/);
  assert.doesNotMatch(hosts.live.innerHTML, /Celtic de Paris/);
  assert.doesNotMatch(hosts.live.innerHTML, /Coupe du monde de rugby/);
  assert.match(hosts.live.innerHTML, /Prochain match/);
  assert.match(hosts.live.innerHTML, /Lens/);
  assert.match(hosts.live.innerHTML, /Entraînement du Paris Saint-Germain/);
  assert.ok(hosts.live.innerHTML.includes('<dt>Rang</dt><dd>1</dd>'));
  assert.match(hosts.live.innerHTML, /Derniers résultats/);
  assert.match(hosts.live.innerHTML, /Paris FC/);
  assert.match(hosts.live.innerHTML, /Actualités du club/);
  assert.match(hosts.around.innerHTML, /occupant/);
  assert.match(hosts.around.innerHTML, /data-ps-open/);
  assert.ok(S.sources().some(source => source.id === 'espn'));
  assert.ok(S.sources().some(source => source.id === 'wikidata-sparql'));
  const handler = listeners[0];
  handler({ preventDefault() {}, target: { closest: () => ({ dataset: { psQid: 'Q483020', psName: 'Paris Saint-Germain FC', psLat: '', psLon: '' } }) } });
  assert.equal(opened[0].name, 'Paris Saint-Germain FC');
  assert.equal(opened[0].sourceUrl, 'https://www.wikidata.org/wiki/Q483020');
});
