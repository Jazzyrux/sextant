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

test('aérien et routier : parseurs OpenSky, stationinfo, Lambert-93, QTV, évènements et découverte dynamique', () => {
  const { ATLAS_PLACE_SHEET: S } = loadSheet(async () => { throw new Error('no fetch'); });
  const T = S.__test;
  assert.equal(T.airportEvidence({ name: 'Aéroport de Paris-Charles-de-Gaulle', attrs: {} }, { entity: null }, { description: 'aéroport international' }).active, true);
  assert.equal(T.airportEvidence({ name: 'Parc des Princes', attrs: {} }, { entity: null }, { description: 'stade de football' }).active, false);
  assert.deepEqual(JSON.parse(JSON.stringify(T.airportCodes({ attrs: { icao: 'lfpg', iata: 'cdg' } }))), { icao: ['LFPG'], iata: ['CDG'] });
  const stations = T.parseStationInfo([
    { id: 'LFPG', icaoId: 'LFPG', iataId: 'CDG', site: 'Paris/De Gaulle Arpt', lat: 49.015, lon: 2.534, country: 'FR' },
    { id: 'BAD', icaoId: '', iataId: '', lat: 0, lon: 0 },
    { id: 'BAD2', icaoId: 'XXXX', lat: null, lon: 2 },
  ]);
  assert.equal(stations.length, 1);
  assert.equal(stations[0].icao, 'LFPG');
  assert.equal(stations[0].iata, 'CDG');
  const state = T.parseOpenskyState(['abc123', 'AFR1  ', 'France', 1797394900, 1797394950, 2.55, 49.01, 350, false, 80, 90, null, null, 380, '1234', false, 0, 6]);
  assert.equal(state.lat, 49.01);
  assert.equal(state.category, 6);
  assert.equal(state.helicopter, false);
  const heli = T.parseOpenskyState(['heli01', 'FHT', 'France', 1797394900, 1797394950, 2.55, 49.01, 350, false, 30, 90, null, null, 380, '1200', false, 0, 8]);
  assert.equal(heli.helicopter, true);
  assert.equal(heli.categoryLabel, 'hélicoptère (rotorcraft)');
  assert.equal(T.parseOpenskyState([1, 2]), null);
  const flight = T.parseOpenskyFlight({ icao24: 'abc123', callsign: 'AFR1  ', firstSeen: 1797390000, lastSeen: 1797393600, estDepartureAirport: 'lfpg', estArrivalAirport: 'LFPO', departureAirportCandidatesCount: 1, arrivalAirportCandidatesCount: 2 });
  assert.equal(flight.departure, 'LFPG');
  assert.equal(flight.arrival, 'LFPO');
  assert.equal(flight.arrivalCandidates, 2);
  const paris = T.lambert93ToWgs84(652469, 6862035);
  assert.ok(Math.abs(paris.lat - 48.8566) < 0.01 && Math.abs(paris.lon - 2.3522) < 0.01);
  const refCsv = 'code_pme;source;code_insee_commune;axe;x_deb;y_deb;code_traficolor\nMB1;DIRIF;N1;652469;6862035;TO75\nMB2;DIRNO;;; ;\n';
  const ref = T.parseRoadReference(refCsv);
  assert.equal(ref.error, null);
  assert.equal(ref.rows, 2);
  assert.equal(ref.withCoords, 1);
  assert.equal(ref.byCode.get('MB1').axe, 'N1');
  assert.equal(ref.byCode.get('MB1').traficolor, 'TO75');
  const qtvXml = `<d2LogicalModel><exchange><payloadPublication><siteMeasurements><measurementSiteReference id="MB1"/><measuredValue><basicData><measurementTimeDefault>2026-12-16T05:00:00+01:00</measurementTimeDefault><speed>88</speed><vehicleFlowRate>1200</vehicleFlowRate></basicData></measuredValue></siteMeasurements><siteMeasurements><measurementSiteReference id="ABSENT"/><measuredValue><basicData><speed>70</speed></basicData></measuredValue></siteMeasurements></payloadPublication></exchange></d2LogicalModel>`;
  const qtv = T.parseQtvXml(qtvXml, ref.byCode);
  assert.equal(qtv.read, 2);
  assert.equal(qtv.withRef, 1);
  assert.equal(qtv.withPosition, 1);
  assert.equal(qtv.withValue, 2);
  assert.equal(qtv.rows[0].speedKmh, 88);
  assert.ok(Math.abs(qtv.rows[0].lat - paris.lat) < 0.001);
  const now = Date.now();
  const iso = ms => new Date(ms).toISOString();
  const eventsXml = `<d2LogicalModel><payloadPublication><situation id="s1"><situationRecord id="r1" xsi:type="SpeedManagement"><overallStartTime>${iso(now - 3600000)}</overallStartTime><overallEndTime>${iso(now + 3600000)}</overallEndTime><generalPublicComment><value>Limitation temporaire</value></generalPublicComment><roadName><value>N1104</value></roadName><location><pointCoordinates><latitude>48.99</latitude><longitude>2.52</longitude></pointCoordinates></location></situationRecord></situation><situation id="s2"><situationRecord id="r2" xsi:type="Accident"><overallStartTime>${iso(now - 7200000)}</overallStartTime><overallEndTime>${iso(now - 3600000)}</overallEndTime><location><pointCoordinates><latitude>48.8</latitude><longitude>2.3</longitude></pointCoordinates></location></situationRecord></situation></payloadPublication></d2LogicalModel>`;
  const events = T.parseRoadEventsXml(eventsXml);
  assert.equal(events.read, 2);
  assert.equal(events.active, 1);
  assert.equal(events.rows[0].typeLabel, 'Limitation de vitesse');
  assert.equal(events.rows[0].road, 'N1104');
  assert.equal(events.rows[0].active, true);
  assert.equal(events.rows[1].active, false);
  const datasets = [
    { id: 'd1', title: 'Circulation en temps réel - Réseau routier non concédé', resources: [
      { title: 'Vitesses moyennes et débits', format: 'xml', url: 'https://roads.example/qtv.xml' },
      { title: 'Référentiel des stations de comptage du réseau routier', format: 'csv', url: 'https://roads.example/ref.csv' },
    ] },
    { id: 'd2', title: 'Évènements routiers - Réseau routier non concédé', resources: [{ title: 'Évènements routiers', format: 'xml', url: 'https://roads.example/events.xml' }] },
    { id: 'd3', title: 'Bus de Toulouse', resources: [{ title: 'GTFS', format: 'gtfs', url: 'https://roads.example/gtfs.zip' }] },
    { id: 'd4', title: 'Taxis de Paris temps réel', resources: [{ title: 'Disponibilité temps réel', format: 'json', url: 'https://roads.example/taxi.json' }] },
  ];
  const disc = T.discoverRoadFeeds(datasets);
  assert.equal(disc.examinedDatasets, 4);
  assert.equal(disc.roadDatasets, 2);
  assert.equal(disc.roles.measures.resource.url, 'https://roads.example/qtv.xml');
  assert.equal(disc.roles.reference.resource.url, 'https://roads.example/ref.csv');
  assert.equal(disc.roles.events.resource.url, 'https://roads.example/events.xml');
  const taxi = T.discoverTaxiWaze(datasets);
  assert.equal(taxi.taxiDatasets, 1);
  assert.equal(taxi.taxiRealtime, 1);
  assert.equal(taxi.wazeDatasets, 0);
});

test('fiche aéroport complète : départs, arrivées, aéronefs et hélicoptères, capteurs, évènements, blocages taxi/Waze et clic entité', async () => {
  const fetchImpl = async (url) => {
    const href = String(url);
    const json = body => ({ ok: true, status: 200, text: async () => JSON.stringify(body), json: async () => body });
    if (href.startsWith('/api/atlas/air?kind=stations')) {
      return json([
        { id: 'LFPG', icaoId: 'LFPG', iataId: 'CDG', site: 'Paris/De Gaulle Arpt', lat: 49.015, lon: 2.534, country: 'FR' },
        { id: 'LFPB', icaoId: 'LFPB', iataId: 'LBG', site: 'Paris/Le Bourge Arpt', lat: 48.967, lon: 2.428, country: 'FR' },
      ]);
    }
    if (href.startsWith('/api/atlas/air?kind=opensky&op=states')) {
      return json({ time: 1797395000, states: [
        ['abc123', 'AFR1  ', 'France', 1797394900, 1797394950, 2.55, 49.01, 350, false, 80, 90, null, null, 380, '1234', false, 0, 6],
        ['heli01', 'FHT', 'France', 1797394900, 1797394950, 2.53, 49.02, 250, false, 30, 45, null, null, 300, '1200', false, 0, 8],
      ] });
    }
    if (href.startsWith('/api/atlas/air?kind=opensky&op=departure')) {
      return json([{ icao24: 'abc123', callsign: 'AFR1  ', firstSeen: 1797390000, lastSeen: 1797393600, estDepartureAirport: 'LFPG', estArrivalAirport: 'LFPO', departureAirportCandidatesCount: 1, arrivalAirportCandidatesCount: 1 }]);
    }
    if (href.startsWith('/api/atlas/air?kind=opensky&op=arrival')) {
      return json([{ icao24: 'def456', callsign: 'BAW2  ', firstSeen: 1797390000, lastSeen: 1797393500, estDepartureAirport: 'EGLL', estArrivalAirport: 'LFPG', departureAirportCandidatesCount: 1, arrivalAirportCandidatesCount: 1 }]);
    }
    if (href.startsWith('https://transport.data.gouv.fr/api/datasets')) {
      return json([
        { id: 'd1', title: 'Circulation en temps réel - Réseau routier non concédé', page_url: 'https://transport.example/road', resources: [
          { title: 'Vitesses moyennes et débits', format: 'xml', url: 'https://roads.example/qtv.xml' },
          { title: 'Référentiel des stations de comptage du réseau routier', format: 'csv', url: 'https://roads.example/ref.csv' },
        ] },
        { id: 'd2', title: 'Évènements routiers - Réseau routier non concédé', page_url: 'https://transport.example/events', resources: [{ title: 'Évènements routiers', format: 'xml', url: 'https://roads.example/events.xml' }] },
      ]);
    }
    if (href.startsWith('/api/atlas/roads?url=')) {
      const resource = new URL('https://x.test' + href).searchParams.get('url');
      const now = Date.now();
      const iso = ms => new Date(ms).toISOString();
      const headers = { get: () => 'text/plain; charset=utf-8' };
      if (resource === 'https://roads.example/ref.csv') {
        return { ok: true, status: 200, headers, text: async () => 'code_pme;source;code_insee_commune;axe;x_deb;y_deb;code_traficolor\nMB1;DIRIF;N1104;652469;6862035;TO75\n' };
      }
      if (resource === 'https://roads.example/qtv.xml') {
        return { ok: true, status: 200, headers, text: async () => `<d2LogicalModel><siteMeasurements><measurementSiteReference id="MB1"/><measurementTimeDefault>${iso(now)}</measurementTimeDefault><speed>88</speed><vehicleFlowRate>1200</vehicleFlowRate></siteMeasurements></d2LogicalModel>` };
      }
      if (resource === 'https://roads.example/events.xml') {
        return { ok: true, status: 200, headers, text: async () => `<d2LogicalModel><situation><situationRecord id="r1" xsi:type="SpeedManagement"><overallStartTime>${iso(now - 3600000)}</overallStartTime><overallEndTime>${iso(now + 3600000)}</overallEndTime><generalPublicComment><value>Limitation temporaire</value></generalPublicComment><roadName><value>N1104</value></roadName><location><pointCoordinates><latitude>48.99</latitude><longitude>2.52</longitude></pointCoordinates></location></situationRecord></situation></d2LogicalModel>` };
      }
    }
    if (href.includes('list=geosearch')) return json({ query: { geosearch: [] } });
    if (href.includes('wikipedia.org/w/api.php')) return json({ query: { search: [] } });
    if (href.includes('wbgetentities')) return json({ entities: {} });
    if (href.includes('api.open-meteo.com')) return json({ current: { temperature_2m: 7, weather_code: 2, wind_speed_10m: 10, precipitation: 0, time: '2026-12-16T08:00' } });
    if (href.startsWith('/api/atlas/news')) return json({ ok: true, source: 'Google News RSS', articles: [] });
    throw new Error('URL inattendue : ' + href);
  };
  const context = loadSheet(fetchImpl);
  const opened = [];
  const drawn = [];
  context.atlasInfoCard = payload => opened.push(payload);
  context.focus = () => {};
  context.ATLAS_LIVE = { setExternal: (id, points, options) => drawn.push({ id, count: points.length, label: options?.label || '', first: points[0] || null }) };
  const S = context.ATLAS_PLACE_SHEET;
  const { card, hosts, listeners } = mockCard();
  const result = await S.attach(card, { kind: 'live', name: 'Aéroport de Paris-Charles-de-Gaulle', id: 'ap1', lat: 49.0097, lon: 2.5479, source: 'Test', attributes: { icao: 'LFPG', iata: 'CDG' } }, {});
  assert.match(hosts.live.innerHTML, /Départs — LFPG sur 6 h/);
  assert.match(hosts.live.innerHTML, /AFR1/);
  assert.match(hosts.live.innerHTML, /Arrivées — LFPG sur 6 h/);
  assert.match(hosts.live.innerHTML, /BAW2/);
  assert.match(hosts.live.innerHTML, /Aéronefs en direct/);
  assert.match(hosts.live.innerHTML, /Hélicoptères|hélicoptère/);
  assert.match(hosts.live.innerHTML, /2 avion\(s\) en vol dessiné\(s\)/);
  const aircraftDraw = drawn.find(item => item.id === 'place-sheet-aircraft');
  assert.ok(aircraftDraw, 'les aéronefs en vol sont dessinés');
  assert.equal(aircraftDraw.count, 2);
  assert.equal(aircraftDraw.first.label, 'AFR1 (abc123)');
  assert.match(hosts.live.innerHTML, /Capteurs de trafic \(30 km\)/);
  assert.match(hosts.live.innerHTML, /N1104/);
  assert.match(hosts.live.innerHTML, /Évènements routiers actifs \(30 km\)/);
  assert.match(hosts.live.innerHTML, /Limitation temporaire/);
  assert.match(hosts.live.innerHTML, /Taxi — disponibilités/);
  assert.match(hosts.live.innerHTML, /Waze — trafic temps réel/);
  assert.match(hosts.live.innerHTML, /aucune position simulée/);
  assert.match(hosts.identity.innerHTML, /Code OACI \(source aéroport\)/);
  assert.match(hosts.identity.innerHTML, /LFPG/);
  assert.match(hosts.identity.innerHTML, /CDG/);
  assert.match(hosts.around.innerHTML, /LFPB/);
  assert.match(hosts.around.innerHTML, /data-ps-attrs=/);
  assert.ok(S.sources().some(source => source.id === 'opensky' && source.status === 'branché'));
  assert.ok(S.sources().some(source => source.id === 'aviationweather' && source.status === 'branché'));
  assert.ok(S.sources().some(source => source.id === 'roads-qtv' && source.count === 1));
  assert.ok(S.sources().some(source => source.id === 'roads-events' && source.count === 1));
  assert.ok(S.sources().some(source => source.id === 'taxi' && source.status === 'bloqué'));
  assert.ok(S.sources().some(source => source.id === 'waze' && source.status === 'bloqué'));
  const handler = listeners[0];
  const attrs = encodeURIComponent(JSON.stringify({ icao24: 'abc123', callsign: 'AFR1' }));
  handler({ preventDefault() {}, target: { closest: () => ({ dataset: { psQid: '', psName: 'AFR1 (abc123)', psLat: '49.01', psLon: '2.55', psSource: 'OpenSky Network', psAttrs: attrs } }) } });
  assert.equal(opened[0].name, 'AFR1 (abc123)');
  assert.equal(opened[0].attributes.icao24, 'abc123');
  assert.equal(result.ctx.airport.icao, 'LFPG');
});

function transitTripUpdate({ tripId, stopId, arrivalDelay, departureDelay, routeId = 'T1', directionId = 0, cancelled = false, time = 1700000600, stopRelation = 0 }) {
  const trip = concat(
    fieldBytes(1, text(tripId)),
    fieldBytes(5, text(routeId)),
    fieldVarint(6, directionId),
    ...(cancelled ? [fieldVarint(4, 3)] : []),
  );
  const event = delay => concat(fieldVarint(1, delay), fieldVarint(2, time));
  const stop = concat(
    fieldBytes(2, event(arrivalDelay)),
    fieldBytes(3, event(departureDelay)),
    fieldBytes(4, text(stopId)),
    ...(stopRelation ? [fieldVarint(5, stopRelation)] : []),
  );
  return fieldBytes(2, fieldBytes(3, concat(fieldBytes(1, trip), fieldBytes(2, stop))));
}

test('bus, tram, métro : preuve d’arrêt, codes, correspondance GTFS-RT et découverte dynamique', () => {
  const { ATLAS_PLACE_SHEET: S } = loadSheet(async () => { throw new Error('no fetch'); });
  const T = S.__test;
  const tram = T.transitEvidence({ name: 'Station de tram Gare Centrale', layerText: 'arrêts', attrs: { stop_id: 'ST_12' } }, { entity: null }, null);
  assert.equal(tram.active, true);
  assert.deepEqual(Array.from(tram.modes), ['tram']);
  assert.deepEqual(Array.from(tram.codes.map(c => c.value)), ['ST_12']);
  const bus = T.transitEvidence({ name: 'Arrêt de bus Jean Jaurès', layerText: 'WFS arrêts', attrs: { code_arret: '1057' } }, { entity: null }, null);
  assert.equal(bus.active, true);
  assert.deepEqual(Array.from(bus.modes), ['bus']);
  const metro = T.transitEvidence({ name: 'Station de métro Châtelet', layerText: 'POI', attrs: { stopId: 'stop_point:SP_5126' } }, { entity: null }, { description: 'station de métro' });
  assert.equal(metro.active, true);
  assert.deepEqual(Array.from(metro.modes), ['métro']);
  assert.equal(T.transitEvidence({ name: 'Gare de Strasbourg', layerText: 'WFS gares', attrs: { identifiant_gestionnaire: '87212027' } }, { entity: null }, null).active, false);
  assert.equal(T.transitEvidence({ name: 'Parc des Princes', layerText: 'Wikidata', attrs: {} }, { entity: null }, { description: 'stade de football' }).active, false);
  const codes = [{ field: 'stop_id', value: 'SP_5126' }, { field: 'stop_id', value: '1057' }, { field: 'stop_id', value: 'ST_JJ' }];
  assert.equal(T.transitStopMatches('stop_point:SP_5126', codes)?.value, 'SP_5126');
  assert.equal(T.transitStopMatches('1057', codes)?.value, '1057');
  assert.equal(T.transitStopMatches('ST_JJ', codes)?.value, 'ST_JJ');
  assert.equal(T.transitStopMatches('autre', codes), null);
  const feedValue = feed([
    transitTripUpdate({ tripId: 'TRIP-1', stopId: '1057', arrivalDelay: 120, departureDelay: 180, routeId: 'T1' }),
    transitTripUpdate({ tripId: 'TRIP-2', stopId: '1057', arrivalDelay: 0, departureDelay: 0, routeId: '5', cancelled: true }),
    transitTripUpdate({ tripId: 'TRIP-3', stopId: '9999', arrivalDelay: 60, departureDelay: 60, routeId: 'T2' }),
  ]);
  const decoded = S.decodeGtfsRt(feedValue);
  const matched = T.matchTransitFeed(decoded, [{ field: 'stop_id', value: '1057' }]);
  assert.equal(matched.matchedStops, 2);
  assert.equal(matched.items.length, 4);
  assert.ok(matched.lines.includes('T1') && matched.lines.includes('5'));
  assert.equal(matched.items[0].kind, 'arrivée');
  assert.equal(matched.items[0].delayText, 'retard 2 min');
  assert.equal(matched.items[1].kind, 'départ');
  assert.equal(matched.items[1].delayText, 'retard 3 min');
  assert.ok(matched.items.slice(2).every(item => item.delayText === 'annulé' && item.cancelled));
  assert.doesNotMatch(script, /setram-lemans-gtfs-rt|tisseo_gtfsrt|bibus-brest-gtfs-rt/i);
});

test('fiche arrêt bus/tram/métro complète : passages, lignes cliquables, alertes, véhicules proches, identité et sources', async () => {
  const tripsFeed = feed([
    transitTripUpdate({ tripId: 'TRIP-1', stopId: '1057', arrivalDelay: 120, departureDelay: 180, routeId: 'T1' }),
    transitTripUpdate({ tripId: 'TRIP-2', stopId: '1057', arrivalDelay: 0, departureDelay: 0, routeId: '5', cancelled: true }),
  ]);
  const vehiclesFeed = feed([fieldBytes(2, fieldBytes(4, concat(
    fieldBytes(1, fieldBytes(1, text('TRIP-3'))) ,
    fieldBytes(1, fieldBytes(5, text('T1'))),
    fieldBytes(2, concat(new Uint8Array([0x0d]), new Uint8Array(new Float32Array([48.0061]).buffer), new Uint8Array([0x15]), new Uint8Array(new Float32Array([0.1996]).buffer))),
    fieldBytes(5, fieldVarint(0, 0)),
  )))]);
  const vehicleEntity = fieldBytes(2, fieldBytes(4, concat(
    fieldBytes(1, fieldBytes(5, text('T1'))),
    fieldBytes(2, concat(new Uint8Array([0x0d]), new Uint8Array(new Float32Array([48.0061]).buffer), new Uint8Array([0x15]), new Uint8Array(new Float32Array([0.1996]).buffer))),
    fieldBytes(8, concat(fieldBytes(1, text('231')), fieldBytes(2, text('231')))),
  )));
  const validVehiclesFeed = feed([vehicleEntity]);
  const translated = value => fieldBytes(1, concat(fieldBytes(1, text(value))));
  const alertsFeed = feed([fieldBytes(2, fieldBytes(5, concat(
    fieldVarint(6, 2), fieldVarint(7, 4),
    fieldBytes(5, fieldBytes(2, text('T1'))),
    fieldBytes(10, translated('Travaux ligne T1')),
    fieldBytes(11, translated('Arrêt déplacé')),
  )))]);
  const fetchImpl = async (url) => {
    const href = String(url);
    const json = body => ({ ok: true, status: 200, text: async () => JSON.stringify(body), json: async () => body });
    const bytes = value => ({ ok: true, status: 200, arrayBuffer: async () => value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) });
    if (href.startsWith('https://transport.data.gouv.fr/api/datasets')) {
      return json([{
        id: 'setram', title: 'Réseau urbain SETRAM', publisher: { name: 'SETRAM' }, page_url: 'https://transport.example/setram', covered_area: [{ nom: 'CU Le Mans Métropole' }],
        resources: [
          { title: 'GTFS-RT - TripUpdate', format: 'gtfs-rt', url: 'https://transit.example/trips.pb' },
          { title: 'GTFS-RT - VehiclePosition', format: 'gtfs-rt', url: 'https://transit.example/vehicles.pb' },
          { title: 'GTFS-RT - Alert', format: 'gtfs-rt', url: 'https://transit.example/alerts.pb' },
        ],
      }]);
    }
    if (href === 'https://transit.example/trips.pb') return bytes(tripsFeed);
    if (href === 'https://transit.example/vehicles.pb') return bytes(validVehiclesFeed);
    if (href === 'https://transit.example/alerts.pb') return bytes(alertsFeed);
    if (href.startsWith('/api/atlas/air?kind=stations')) return json([]);
    if (href.includes('list=geosearch')) return json({ query: { geosearch: [] } });
    if (href.includes('wikipedia.org/w/api.php')) return json({ query: { search: [] } });
    if (href.includes('wbgetentities')) return json({ entities: {} });
    if (href.includes('api.open-meteo.com')) return json({ current: { temperature_2m: 8, weather_code: 2, wind_speed_10m: 9, precipitation: 0, time: '2026-12-16T08:00' } });
    if (href.startsWith('/api/atlas/news')) return json({ ok: true, source: 'Google News RSS', articles: [] });
    throw new Error('URL inattendue : ' + href);
  };
  const context = loadSheet(fetchImpl);
  const opened = [];
  context.atlasInfoCard = payload => opened.push(payload);
  context.focus = () => {};
  const S = context.ATLAS_PLACE_SHEET;
  const { card, hosts, listeners } = mockCard();
  const result = await S.attach(card, { kind: 'live', name: 'Arrêt de tram SETRAM 1057 Le Mans', id: 'tr1', lat: 48.0061, lon: 0.1996, source: 'Test', attributes: { stop_id: '1057', commune: 'Le Mans', reseau: 'SETRAM' } }, {});
  assert.equal(result.ctx.transit?.status, 'ok');
  assert.match(hosts.live.innerHTML, /data-ps-transit-status="ok"/);
  assert.match(hosts.live.innerHTML, /Ligne T1/);
  assert.match(hosts.live.innerHTML, /retard 2 min/);
  assert.match(hosts.live.innerHTML, /retard 3 min/);
  assert.match(hosts.live.innerHTML, /annulé/);
  assert.match(hosts.live.innerHTML, /Travaux ligne T1/);
  assert.match(hosts.live.innerHTML, /Arrêt déplacé/);
  assert.match(hosts.live.innerHTML, /Véhicule 231/);
  assert.match(hosts.live.innerHTML, /data-ps-open/);
  assert.match(hosts.identity.innerHTML, /Mode de transport/);
  assert.match(hosts.identity.innerHTML, /Code arrêt \(stop_id\)/);
  assert.match(hosts.identity.innerHTML, /1057/);
  assert.ok(S.sources().some(source => source.id === 'gtfsrt-transit' && source.status === 'branché' && source.count >= 1));
  const handler = listeners[0];
  handler({ preventDefault() {}, target: { closest: () => ({ dataset: { psQid: '', psName: 'Ligne T1 — Arrêt de tram SETRAM 1057 Le Mans', psLat: '48.0061', psLon: '0.1996', psSource: 'GTFS-RT — arrêt', psAttrs: encodeURIComponent(JSON.stringify({ routeId: 'T1', stopId: '1057' })) } }) } });
  assert.equal(opened[0].name, 'Ligne T1 — Arrêt de tram SETRAM 1057 Le Mans');
  assert.equal(opened[0].attributes.routeId, 'T1');
});

test('découverte GTFS-RT : un jeu VLS/Vélib n’est jamais retenu pour une gare, SNCF passe avant une navette', () => {
  const { ATLAS_PLACE_SHEET: S } = loadSheet(async () => { throw new Error('no fetch'); });
  const datasets = [
    { id: 'velib', title: 'VLS Vélib Paris et communes limitrophes', publisher: { name: 'Ville de Paris' }, page_url: 'https://transport.example/velib', covered_area: [{ nom: 'Île-de-France' }], resources: [
      { title: 'velib-disponibilite-en-temps-reel.csv', format: 'csv', url: 'https://flux.example/velib.csv' },
      { title: 'Flux GBFS', format: 'gbfs', url: 'https://flux.example/velib-gbfs' },
      { title: 'velib-disponibilite-en-temps-reel.json', format: 'json', url: 'https://flux.example/velib.json' },
      { title: 'velib-disponibilite-en-temps-reel.geojson', format: 'geojson', url: 'https://flux.example/velib.geojson' },
    ] },
    { id: 'navette', title: 'Navette estivale SNGO! Giverny Vernon - Gare SNCF', publisher: { name: 'Syndicat mixte Atoumod' }, covered_area: [{ nom: 'Giverny' }], resources: [
      { title: 'Données en temps réel de la ligne Giverny Vernon Gare SNCF', format: 'gtfs-rt', url: 'https://flux.example/navette.pb' },
    ] },
    { id: 'sncf', title: 'Réseau SNCF TGV, Intercités et TER', publisher: { name: 'SNCF' }, page_url: 'https://transport.example/sncf', covered_area: [{ nom: 'France' }], resources: [
      { title: 'GTFS-RT service alerts', format: 'gtfs-rt', url: 'https://flux.example/sncf-alerts.pb' },
      { title: 'GTFS-RT trip updates', format: 'gtfs-rt', url: 'https://flux.example/sncf-trips.pb' },
      { title: 'Export GTFS', format: 'GTFS', url: 'https://flux.example/sncf-gtfs.zip' },
    ] },
  ];
  const T = S.__test;
  assert.equal(T.isGtfsRt(datasets[0].resources[0]), false);
  assert.equal(T.isGtfsRt(datasets[0].resources[1]), false);
  assert.equal(T.isGtfsRt(datasets[2].resources[0]), true);
  const found = S.discoverGtfsFeeds(datasets, ['Gare de Paris Gare de Lyon', 'SNCF', 'Paris', 'France'], { profile: 'rail', operators: ['SNCF'], places: ['Paris', 'France'] });
  assert.equal(found.selected.dataset.id, 'sncf');
  assert.equal(found.selected.staticGtfs.url, 'https://flux.example/sncf-gtfs.zip');
  assert.deepEqual(Array.from(found.selected.resources.map(r => r.kind)), ['alerts', 'tripUpdates']);
  assert.ok(!found.ranked.some(entry => /v[eé]lib/i.test(entry.dataset.title)));
  const transit = S.discoverGtfsFeeds(datasets, ['Arrêt de tram', 'Paris', 'tram'], { profile: 'transit', places: ['Paris'] });
  assert.notEqual(transit.selected?.dataset?.id, 'velib');
});

test('trains SNCF : stops.txt GTFS, estimation entre arrêts et libellé de circulation', async () => {
  const { ATLAS_PLACE_SHEET: S } = loadSheet(async () => { throw new Error('no fetch'); });
  const T = S.__test;
  const stops = T.parseStopsCsv('stop_id,stop_name,stop_lat,stop_lon\nStopPoint:OCETrain TER-1,"Gare, Nord",48.8,2.3\nStopPoint:OCETrain TER-2,Gare Sud,48.9,2.4\nStopPoint:OCETrain TER-3,Sans coordonnées,,2.5\n');
  assert.equal(stops.size, 2);
  assert.equal(stops.get('StopPoint:OCETrain TER-1').name, 'Gare, Nord');
  const now = 1797398100;
  const stopUpdate = (stopId, arr, dep, delay = 0) => fieldBytes(2, concat(
    fieldBytes(2, concat(fieldVarint(1, delay), fieldVarint(2, arr))),
    fieldBytes(3, concat(fieldVarint(1, delay), fieldVarint(2, dep))),
    fieldBytes(4, text(stopId)),
  ));
  const update = fieldBytes(2, fieldBytes(3, concat(
    fieldBytes(1, concat(fieldBytes(1, text('OCESN1234F1187_F:TER:FR:Line::x')))),
    stopUpdate('StopPoint:OCETrain TER-1', now - 600, now - 300, 180),
    stopUpdate('StopPoint:OCETrain TER-2', now + 300, now + 360, 0),
  )));
  const decoded = S.decodeGtfsRt(feed([update], now));
  const trains = T.estimateTrainPositions([decoded], stops, now);
  assert.equal(trains.length, 1);
  assert.equal(trains[0].label, 'TER 1234 → Gare Sud');
  assert.equal(trains[0].delayText, 'retard 3 min');
  assert.ok(Math.abs(trains[0].lat - 48.85) < 0.0001 && Math.abs(trains[0].lon - 2.35) < 0.0001);
  assert.equal(T.trainNumber('OCESN5300F1187_F:OUI:FR'), '5300');
});

test('ESPN : alias Wikidata (Lyon, OL) et ville dérivée (Nantes) choisissent l’équipe masculine', () => {
  const { ATLAS_PLACE_SHEET: S } = loadSheet(async () => { throw new Error('no fetch'); });
  const T = S.__test;
  const lyonQueries = Array.from(T.teamQueries('Olympique lyonnais', ['OL', 'Lyon', 'O. Lyonnais']));
  assert.ok(lyonQueries.includes('Lyon'));
  assert.ok(!lyonQueries.includes('OL'));
  assert.ok(lyonQueries.indexOf('Lyon') < lyonQueries.indexOf('lyonnais'));
  const nantesQueries = Array.from(T.teamQueries('Football Club de Nantes', ['FCN']));
  assert.ok(nantesQueries.includes('Nantes'));
  const teams = [
    { uid: 's:600~t:19256', displayName: 'OL Lyonnes', subtitle: 'Première Ligue', sport: 'soccer', defaultLeagueSlug: 'fra.w.1' },
    { uid: 's:600~t:18101', displayName: 'Hauts Lyonnais', subtitle: 'Coupe de France', sport: 'soccer', defaultLeagueSlug: 'fra.coupe_de_france' },
    { uid: 's:600~t:167', displayName: 'Lyon', subtitle: 'Ligue 1', sport: 'soccer', defaultLeagueSlug: 'fra.1' },
    { uid: 's:600~t:22328', displayName: 'Nantes', subtitle: 'Première Ligue', sport: 'soccer', defaultLeagueSlug: 'fra.w.1' },
    { uid: 's:600~t:165', displayName: 'Nantes', subtitle: 'Ligue 2', sport: 'soccer', defaultLeagueSlug: 'fra.2' },
  ];
  assert.equal(T.chooseEspnTeam(teams, 'Olympique lyonnais', 'club de football français', lyonQueries).uid, 's:600~t:167');
  assert.equal(T.chooseEspnTeam(teams, 'Football Club de Nantes', 'club de football français basé à Nantes', nantesQueries).uid, 's:600~t:165');
});

test('fiche aéroport : un 429 et un 504 OpenSky sont affichés avec code, quota et délai', async () => {
  for (const scenario of [
    { code: 429, body: { ok: false, error: 'amont_http', status: 429, reason: 'quota amont épuisé — réessayer après 3600 s' }, expect: [/HTTP 429/, /quota amont épuisé/, /3600 s/] },
    { code: 504, body: { ok: false, error: 'amont_delai', status: 504, reason: 'délai dépassé après 12 s — amont sans réponse' }, expect: [/HTTP 504/, /délai dépassé après 12 s/] },
  ]) {
    const fetchImpl = async (url) => {
      const href = String(url);
      const json = body => ({ ok: true, status: 200, text: async () => JSON.stringify(body), json: async () => body });
      const failed = () => ({ ok: false, status: scenario.code, text: async () => JSON.stringify(scenario.body), json: async () => scenario.body });
      if (href.startsWith('/api/atlas/air?kind=opensky')) return failed();
      if (href.startsWith('/api/atlas/air?kind=stations')) return json([]);
      if (href.startsWith('https://transport.data.gouv.fr/api/datasets')) return json([]);
      if (href.includes('list=geosearch')) return json({ query: { geosearch: [] } });
      if (href.includes('wbgetentities')) return json({ entities: {} });
      if (href.includes('wikipedia.org/w/api.php')) return json({ query: { search: [] } });
      if (href.includes('api.open-meteo.com')) return json({ current: { temperature_2m: 7, weather_code: 2, wind_speed_10m: 10, precipitation: 0, time: '2026-12-16T08:00' } });
      if (href.startsWith('/api/atlas/news')) return json({ ok: true, source: 'Google News RSS', articles: [] });
      throw new Error('URL inattendue : ' + href);
    };
    const context = loadSheet(fetchImpl);
    const drawn = [];
    context.ATLAS_LIVE = { setExternal: (id, points) => drawn.push({ id, count: points.length }) };
    context.atlasInfoCard = () => {};
    context.focus = () => {};
    const S = context.ATLAS_PLACE_SHEET;
    const { card, hosts } = mockCard();
    await S.attach(card, { kind: 'live', name: 'Aéroport de Lyon-Saint-Exupéry', id: 'ap-err', lat: 45.7256, lon: 5.0811, source: 'Test', attributes: { icao: 'LFLL', iata: 'LYS' } }, {});
    for (const pattern of scenario.expect) assert.match(hosts.live.innerHTML, pattern);
    assert.equal(drawn.filter(item => item.id === 'place-sheet-aircraft').length, 0);
  }
});
