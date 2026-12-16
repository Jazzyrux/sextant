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
    if (href.startsWith('/api/atlas/air?kind=adsb&op=states')) {
      const fetchedAt = new Date(Date.now() - 24_000).toISOString();
      return json({ ok: true, provider: { id: 'adsb.fi', name: 'adsb.fi', url: 'https://adsb.fi/' }, time: Math.floor(Date.now() / 1000) - 24, fetchedAt, lastSuccessAt: fetchedAt, radiusKm: 20, radiusNm: 11, rawRead: 2, count: 1, attempts: [{ id: 'adsb.fi', name: 'adsb.fi', ok: true, status: 200, ms: 210 }], sources: [{ id: 'adsb.fi', name: 'adsb.fi', lastStatus: 200, lastSuccessAt: fetchedAt, lastError: null, quarantined: false }], aircraft: [
        { icao24: 'over01', callsign: 'AFR9', lat: 48.59, lon: 7.73, altitudeM: 9000, onGround: false, velocityMs: 220, heading: 45, category: 6, helicopter: false },
      ] });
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
  const drawn = [];
  context.atlasInfoCard = payload => opened.push(payload);
  context.focus = (where, zoom) => opened.push({ focus: where, zoom });
  context.ATLAS_LIVE = { setExternal: (id, points, options) => drawn.push({ id, count: points.length, label: options?.label || '' }) };
  const S = context.ATLAS_PLACE_SHEET;
  const { card, hosts, listeners } = mockCard();
  const payload = { kind: 'live', name: 'Gare de Strasbourg', id: 'g1', lat: 48.585094, lon: 7.734588, source: 'WFS gares', attributes: { identifiant_gestionnaire: '87212027' } };
  const result = await S.attach(card, payload, {});
  assert.equal(result.station.status, 'ok', JSON.stringify(result.station, null, 2));
  assert.match(hosts.live.innerHTML, /départ \d\d:\d\d UTC/);
  assert.match(hosts.live.innerHTML, /retard 2 min/);
  assert.match(hosts.live.innerHTML, /retard 5 min/);
  assert.match(hosts.live.innerHTML, /0 flux de positions/);
  assert.match(hosts.live.innerHTML, /Aéronefs en direct — Gare de Strasbourg/);
  assert.match(hosts.live.innerHTML, /1 aéronef\(s\) dans 20 km/);
  assert.match(hosts.live.innerHTML, /positions il y a 2[34] s/);
  assert.match(hosts.live.innerHTML, /source retenue : adsb\.fi/);
  assert.match(hosts.live.innerHTML, /over01/);
  const stationAircraft = drawn.find(item => item.id === 'place-sheet-aircraft');
  assert.ok(stationAircraft, 'les aéronefs au-dessus de la gare sont dessinés');
  assert.equal(stationAircraft.count, 1);
  assert.match(stationAircraft.label, /adsb\.fi, 1/);
  assert.equal(result.station.aircraft.ok, true);
  assert.equal(result.station.aircraft.radiusKm, 20);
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
  assert.match(hosts.links.innerHTML, /https:\/\/www\.sncf-connect\.com\/gares\/strasbourg/);
  assert.match(hosts.links.innerHTML, /Billetterie SNCF Connect/);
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
  const wazeDiscovery = T.discoverWaze(datasets);
  assert.equal(wazeDiscovery.examined, 4);
  assert.equal(wazeDiscovery.wazeDatasets, 0);
  const adsb = T.parseAdsbAircraft({ icao24: 'abc123', callsign: 'AFR1 ', lat: 45.73, lon: 5.08, altitudeM: 10668, onGround: false, velocityMs: 231.5, heading: 90, category: 6, helicopter: false });
  assert.equal(adsb.callsign, 'AFR1');
  assert.equal(adsb.categoryLabel, 'gros porteur');
  assert.equal(adsb.helicopter, false);
  const adsbHeli = T.parseAdsbAircraft({ icao24: 'heli01', callsign: 'FHT', lat: 45.72, lon: 5.09, category: 8 });
  assert.equal(adsbHeli.helicopter, true);
  assert.equal(T.parseAdsbAircraft({ icao24: 'bad', lat: 45, lon: 5 }), null);
  const schedule = T.parseScheduleResponse({ ok: true, provider: { id: 'lyon-aeroports', name: 'Lyon Aéroports — API publique temps réel', url: 'https://www.lyonaeroports.com/' }, read: 2, attempts: [{ id: 'site-officiel', ok: true, status: 200, ms: 2500 }], windowHours: 6, items: [
    { callsign: 'AFR1234', scheduledTime: '07:00', time: 1797397200, endTime: 1797398100, delayMinutes: 15, status: 'RETARD', terminal: 'T1', gate: 'A12', city: 'Paris CDG', airline: 'Air France', departure: 'LFLL', arrival: 'CDG', source: 'lyon-aeroports' },
    { icao24: 'abc123', callsign: 'BAW2', firstSeen: 100, lastSeen: 200, departure: 'EGLL', arrival: 'LFLL', source: 'opensky' },
  ] });
  assert.equal(schedule.items.length, 2);
  assert.equal(schedule.read, 2);
  assert.equal(schedule.provider.id, 'lyon-aeroports');
  assert.equal(schedule.attempts.length, 1);
  assert.equal(schedule.items[0].scheduledTime, '07:00');
  assert.equal(schedule.items[0].delayMinutes, 15);
  assert.equal(schedule.items[0].terminal, 'T1');
  assert.equal(schedule.items[0].gate, 'A12');
  assert.equal(schedule.items[1].callsign, 'BAW2');
  assert.throws(() => T.parseScheduleResponse({ ok: false }), /illisible/);
  const wdLyon = { entity: { labels: { fr: { value: 'Paris-Lyon' } }, aliases: { fr: [{ value: 'Paris-Gare-de-Lyon' }, { value: 'Gare de Lyon' }] }, sitelinks: { frwiki: { title: 'Paris-Gare-de-Lyon' } } } };
  assert.equal(T.sncfConnectStationUrl({ name: 'Gare de Lyon' }, wdLyon, ['12e arrondissement de Paris']).url, 'https://www.sncf-connect.com/gares/paris/paris-gare-de-lyon');
  const wdPartDieu = { entity: { labels: { fr: { value: 'Lyon-Part-Dieu' } }, aliases: { fr: [{ value: 'Gare de Lyon-Part-Dieu' }] } } };
  assert.equal(T.sncfConnectStationUrl({ name: 'Gare de Lyon-Part-Dieu' }, wdPartDieu, ['Lyon']).url, 'https://www.sncf-connect.com/gares/lyon/lyon-part-dieu');
  assert.equal(T.sncfConnectStationUrl({ name: 'Gare de Strasbourg' }, { entity: { labels: { fr: { value: 'Gare de Strasbourg-Ville' } } } }, []).url, 'https://www.sncf-connect.com/gares/strasbourg');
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
    if (href.startsWith('/api/atlas/air?kind=adsb&op=states')) {
      return json({ ok: true, provider: { id: 'adsb.lol', name: 'adsb.lol', url: 'https://adsb.lol/' }, time: Math.floor(Date.now() / 1000), fetchedAt: new Date().toISOString(), radiusKm: 40, radiusNm: 22, rawRead: 3, count: 2, attempts: [{ id: 'adsb.lol', name: 'adsb.lol', ok: true, status: 200, ms: 420, read: 3, kept: 2 }], aircraft: [
        { icao24: 'abc123', callsign: 'AFR1', lat: 49.01, lon: 2.55, altitudeM: 350, onGround: false, velocityMs: 80, heading: 90, category: 6, helicopter: false },
        { icao24: 'heli01', callsign: 'FHT', lat: 49.02, lon: 2.53, altitudeM: 250, onGround: false, velocityMs: 30, heading: 45, category: 8, helicopter: true },
      ] });
    }
    if (href.startsWith('/api/atlas/air?kind=flights&op=departure')) {
      const now = Math.floor(Date.now() / 1000);
      return json({ ok: true, provider: { id: 'opensky', name: 'OpenSky Network', url: 'https://opensky-network.org/' }, read: 1, count: 1, windowHours: 6, attempts: [{ id: 'opensky', name: 'OpenSky Network', ok: true, status: 200, ms: 300 }], items: [{ callsign: 'AFR1', icao24: 'abc123', firstSeen: now - 3600, lastSeen: now - 3000, time: now - 3600, departure: 'LFPG', arrival: 'LFPO', departureCandidates: 1, arrivalCandidates: 1, source: 'opensky' }] });
    }
    if (href.startsWith('/api/atlas/air?kind=flights&op=arrival')) {
      const now = Math.floor(Date.now() / 1000);
      return json({ ok: true, provider: { id: 'opensky', name: 'OpenSky Network', url: 'https://opensky-network.org/' }, read: 1, count: 1, windowHours: 6, attempts: [{ id: 'opensky', name: 'OpenSky Network', ok: true, status: 200, ms: 250 }], items: [{ callsign: 'BAW2', icao24: 'def456', firstSeen: now - 3600, lastSeen: now - 3500, time: now - 3600, departure: 'EGLL', arrival: 'LFPG', departureCandidates: 1, arrivalCandidates: 1, source: 'opensky' }] });
    }
    if (href.startsWith('/api/atlas/taxis?')) {
      const blocker = { kind: 'vtc', label: 'VTC — sources ouvertes', count: 0, sources: 0, points: 0, examinedDatasets: 71, detail: '0 source ouverte, 0 point, 71 jeux examinés', sourceUrl: 'https://www.data.gouv.fr/api/1/datasets/' };
      const source = { id: 'data-gouv:test', name: 'Source A', category: 'taxi', portal: { id: 'data-gouv', label: 'data.gouv.fr', type: 'data.gouv' }, foreign: false, organization: 'Org A', attribution: 'Org A', license: 'lov2', licenseUrl: '', pageUrl: 'https://www.data.gouv.fr/fr/datasets/test/', resourceUrl: 'https://example.test/taxis.json', resourceFormat: 'json', modified: '', pointsCount: 0, inZone: 0, derivedCount: 0, derivedInZone: 0, derivedMethod: '', readRows: 0, capacityCount: 0, evidence: [], error: null };
      return json({ ok: true, fetchedAt: new Date().toISOString(), radiusKm: 30, center: { lat: 49.0097, lon: 2.5479 }, totals: { sources: 1, points: 0, catalogSources: 1, catalogPoints: 0, taxis: { sources: 1, points: 0, catalogSources: 1, catalogPoints: 0 }, vtc: { sources: 0, points: 0, catalogSources: 0, catalogPoints: 0, examinedDatasets: 71 }, foreign: { sources: 0, points: 0 }, derived: 0, errors: 1 }, sources: [source], taxis: { sources: [source], points: [], total: 0, catalogPoints: 0 }, vtc: { sources: [], points: [], total: 0, catalogPoints: 0, examinedDatasets: 71, blocker }, errors: [{ id: 'data-gouv:anglet', name: "Stations de taxis sur la commune d'Anglet", url: 'https://www.data.gouv.fr/datasets/stations-de-taxis-sur-la-commune-danglet', reason: 'HTTP 404', attempts: 3 }], blockers: [blocker, { kind: 'taxis', label: 'Taxis — stations dans 30 km', count: 0, detail: '0 station dans 30 km · 0 point(s) sur 1 source(s) ouvertes · couverture par source : Source A (0/0) · aucune position simulée', sourceUrl: 'https://www.data.gouv.fr/api/1/datasets/' }, { kind: 'errors', label: 'Taxis — sources en erreur', count: 1, detail: "1 source(s) en erreur : Stations de taxis sur la commune d'Anglet (HTTP 404, 3 ressource(s))", sourceUrl: 'https://www.data.gouv.fr/datasets/stations-de-taxis-sur-la-commune-danglet' }] });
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
  assert.match(hosts.live.innerHTML, /candidats essayés : adsb\.lol OK HTTP 200 420 ms/);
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
  assert.match(hosts.live.innerHTML, /Taxis — stations ouvertes \(30 km\)/);
  assert.match(hosts.live.innerHTML, /0 station dans 30 km/);
  assert.match(hosts.live.innerHTML, /VTC — sources ouvertes/);
  assert.match(hosts.live.innerHTML, /0 source ouverte, 0 point, 71 jeux examinés/);
  assert.match(hosts.live.innerHTML, /Waze — trafic temps réel/);
  assert.match(hosts.live.innerHTML, /Waze for Cities Data Program/);
  assert.match(hosts.live.innerHTML, /aucune position simulée/);
  assert.match(hosts.identity.innerHTML, /Code OACI \(source aéroport\)/);
  assert.match(hosts.identity.innerHTML, /LFPG/);
  assert.match(hosts.identity.innerHTML, /CDG/);
  assert.match(hosts.around.innerHTML, /LFPB/);
  assert.match(hosts.around.innerHTML, /data-ps-attrs=/);
  assert.ok(S.sources().some(source => source.id === 'adsb' && source.status === 'branché'));
  assert.ok(S.sources().some(source => source.id === 'flights' && source.status === 'branché'));
  assert.ok(S.sources().some(source => source.id === 'aviationweather' && source.status === 'branché'));
  assert.ok(S.sources().some(source => source.id === 'roads-qtv' && source.count === 1));
  assert.ok(S.sources().some(source => source.id === 'roads-events' && source.count === 1));
  assert.ok(S.sources().some(source => source.id === 'taxis-live' && source.status === 'vide'));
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

test('fiche LFLL : site Wikidata découvert, horaires réels filtrés sur 6 h, ADS-B dessiné et taxis couverts', async () => {
  const requested = [];
  const now = Math.floor(Date.now() / 1000);
  const parisClock = epoch => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(new Date(epoch * 1000));
  const fetchImpl = async (url) => {
    const href = String(url);
    requested.push(href);
    const json = body => ({ ok: true, status: 200, text: async () => JSON.stringify(body), json: async () => body });
    if (href.startsWith('/api/atlas/air?kind=stations')) return json([]);
    if (href.startsWith('/api/atlas/air?kind=adsb&op=states')) {
      return json({ ok: true, provider: { id: 'adsb.fi', name: 'adsb.fi', url: 'https://adsb.fi/' }, time: now, fetchedAt: new Date().toISOString(), radiusKm: 40, radiusNm: 22, rawRead: 4, count: 3, attempts: [{ id: 'adsb.lol', name: 'adsb.lol', ok: false, status: 503, ms: 120, error: 'HTTP 503' }, { id: 'adsb.fi', name: 'adsb.fi', ok: true, status: 200, ms: 240, read: 4, kept: 3 }], aircraft: [
        { icao24: 'abc123', callsign: 'AFR1', lat: 45.73, lon: 5.08, altitudeM: 3000, onGround: false, velocityMs: 220, heading: 90, category: 6, helicopter: false },
        { icao24: 'heli01', callsign: 'FHT', lat: 45.72, lon: 5.09, altitudeM: 600, onGround: false, velocityMs: 60, heading: 45, category: 8, helicopter: true },
        { icao24: 'ground1', callsign: '', lat: 45.725, lon: 5.081, altitudeM: 0, onGround: true, velocityMs: 5, heading: 10, category: 2, helicopter: false },
      ] });
    }
    if (href.startsWith('/api/atlas/air?kind=flights&op=departure')) {
      return json({ ok: true, provider: { id: 'lyon-aeroports', name: 'Lyon Aéroports — API publique temps réel', url: 'https://www.lyonaeroports.com/', pageUrl: 'https://www.lyonaeroports.com/vols-et-destinations/les-vols-temps-reel' }, read: 2, count: 2, windowHours: 6, attempts: [{ id: 'site-officiel', name: 'Lyon Aéroports — API publique', ok: true, status: 200, ms: 2300, read: 108, kept: 2 }], items: [
        { callsign: 'AFR123', flightNumber: 'AF123', airline: 'Air France', city: 'Paris', scheduled: '2026-12-16 10:00:00', scheduledTime: parisClock(now + 3600), time: now + 3600, endTime: now + 3600 + 900, delayMinutes: 15, status: 'RETARD', terminal: 'T1', gate: 'A12', departure: 'LFLL', arrival: 'CDG', source: 'lyon-aeroports' },
        { callsign: 'OUT999', airline: 'Hors Fenêtre', city: 'Loin', scheduledTime: parisClock(now + 8 * 3600), time: now + 8 * 3600, source: 'lyon-aeroports', departure: 'LFLL', arrival: 'XXX' },
      ] });
    }
    if (href.startsWith('/api/atlas/air?kind=flights&op=arrival')) {
      return json({ ok: true, provider: { id: 'lyon-aeroports', name: 'Lyon Aéroports — API publique temps réel', url: 'https://www.lyonaeroports.com/' }, read: 1, count: 1, windowHours: 6, attempts: [{ id: 'site-officiel', name: 'Lyon Aéroports — API publique', ok: true, status: 200, ms: 2100, read: 110, kept: 1 }], items: [
        { callsign: 'BAW456', airline: 'British Airways', city: 'Londres', scheduledTime: parisClock(now + 1800), time: now + 1800, status: 'ESTIME A 10:30', terminal: 'T1', gate: 'B7', departure: 'LHR', arrival: 'LFLL', source: 'lyon-aeroports' },
      ] });
    }
    if (href.startsWith('/api/atlas/taxis?')) {
      const blocker = { kind: 'vtc', label: 'VTC — sources ouvertes', count: 0, sources: 0, points: 0, examinedDatasets: 71, detail: '0 source ouverte, 0 point, 71 jeux examinés', sourceUrl: 'https://www.data.gouv.fr/api/1/datasets/' };
      const source = { id: 'data-gouv:lyon', name: 'Source Test', category: 'taxi', portal: { id: 'data-gouv', label: 'data.gouv.fr', type: 'data-gouv' }, foreign: false, organization: 'Org Test', attribution: 'Attribution Test', license: 'lov2', licenseUrl: 'https://license.example/t', pageUrl: 'https://www.data.gouv.fr/fr/datasets/test/', resourceUrl: 'https://example.test/taxis.json', resourceFormat: 'json', modified: '', pointsCount: 2, inZone: 2, derivedCount: 1, derivedInZone: 1, derivedMethod: 'centre de la géométrie Polygon', readRows: 2, capacityCount: 1, evidence: [{ field: 'titre', value: 'Stations de taxi' }], error: null };
      const points = [
        { id: 't1', lat: 45.76, lon: 4.85, name: 'Station Une', address: 'Rue A', capacity: 4, derived: false, derivedMethod: '', category: 'taxi', sourceId: source.id, sourceName: 'Source Test', sourceCategory: 'taxi', portal: 'data-gouv', foreign: false, distanceKm: 3.8 },
        { id: 't2', lat: 45.75, lon: 4.84, name: 'Station Deux', address: 'Rue B', capacity: null, derived: true, derivedMethod: 'centre de la géométrie Polygon', category: 'taxi', sourceId: source.id, sourceName: 'Source Test', sourceCategory: 'taxi', portal: 'data-gouv', foreign: false, distanceKm: 4.2 },
      ];
      return json({ ok: true, fetchedAt: new Date().toISOString(), radiusKm: 30, center: { lat: 45.7256, lon: 5.0811 }, totals: { sources: 1, points: 2, catalogSources: 1, catalogPoints: 2, taxis: { sources: 1, points: 2, catalogSources: 1, catalogPoints: 2 }, vtc: { sources: 0, points: 0, catalogSources: 0, catalogPoints: 0, examinedDatasets: 71 }, foreign: { sources: 0, points: 0 }, derived: 1, errors: 1 }, sources: [source], taxis: { sources: [source], points, total: 2, catalogPoints: 2 }, vtc: { sources: [], points: [], total: 0, catalogPoints: 0, examinedDatasets: 71, blocker }, errors: [{ id: 'data-gouv:anglet', name: "Stations de taxis sur la commune d'Anglet", url: 'https://www.data.gouv.fr/datasets/stations-de-taxis-sur-la-commune-danglet', reason: 'HTTP 404', attempts: 3 }], blockers: [blocker, { kind: 'errors', label: 'Taxis — sources en erreur', count: 1, detail: "1 source(s) en erreur : Stations de taxis sur la commune d'Anglet (HTTP 404, 3 ressource(s))", sourceUrl: 'https://www.data.gouv.fr/datasets/stations-de-taxis-sur-la-commune-danglet' }] });
    }
    if (href.startsWith('https://transport.data.gouv.fr/api/datasets')) return json([]);
    if (href.includes('list=geosearch')) return json({ query: { geosearch: [{ title: 'Q1547', lat: 45.7256, lon: 5.0811, dist: 10 }] } });
    if (href.includes('wbgetentities') && href.includes('Q1547')) {
      return json({ entities: { Q1547: {
        labels: { fr: { value: 'Aéroport de Lyon-Saint-Exupéry' } }, descriptions: { fr: { value: 'aéroport international français' } },
        sitelinks: { frwiki: { title: 'Aéroport de Lyon-Saint-Exupéry' } },
        claims: {
          P239: [{ mainsnak: { datavalue: { value: 'LFLL' } } }], P238: [{ mainsnak: { datavalue: { value: 'LYS' } } }],
          P856: [{ mainsnak: { datavalue: { value: 'https://www.lyonaeroports.com/' } } }],
          P625: [{ mainsnak: { datavalue: { value: { latitude: 45.7256, longitude: 5.0811 } } } }],
        },
      } } });
    }
    if (href.includes('wbgetentities')) return json({ entities: {} });
    if (href.includes('wikipedia.org/w/api.php')) return json({ query: { search: [] } });
    if (href.includes('api.open-meteo.com')) return json({ current: { temperature_2m: 7, weather_code: 2, wind_speed_10m: 10, precipitation: 0, time: '2026-12-16T08:00' } });
    if (href.startsWith('/api/atlas/news')) return json({ ok: true, source: 'Google News RSS', articles: [] });
    throw new Error('URL inattendue : ' + href);
  };
  const context = loadSheet(fetchImpl);
  const drawn = [];
  context.atlasInfoCard = () => {};
  context.focus = () => {};
  context.ATLAS_LIVE = { setExternal: (id, points, options) => drawn.push({ id, count: points.length, label: options?.label || '' }) };
  const S = context.ATLAS_PLACE_SHEET;
  const { card, hosts } = mockCard();
  const result = await S.attach(card, { kind: 'live', name: 'Aéroport de Lyon-Saint-Exupéry', id: 'ap-lfll', lat: 45.7256, lon: 5.0811, source: 'Test', attributes: { wikidataId: 'Q1547', icao: 'LFLL', iata: 'LYS' } }, {});
  assert.equal(result.ctx.airport.icao, 'LFLL');
  const flightUrls = requested.filter(url => url.startsWith('/api/atlas/air?kind=flights'));
  assert.equal(flightUrls.length, 2);
  assert.ok(flightUrls.every(url => url.includes('site=https%3A%2F%2Fwww.lyonaeroports.com')));
  assert.ok(flightUrls.some(url => url.includes('op=departure') && url.includes('airport=LFLL')));
  assert.ok(flightUrls.some(url => url.includes('op=arrival') && url.includes('airport=LFLL')));
  assert.match(hosts.live.innerHTML, /Départs — LFLL sur 6 h \(1\)/);
  assert.match(hosts.live.innerHTML, /AFR123/);
  assert.match(hosts.live.innerHTML, /heure locale/);
  assert.match(hosts.live.innerHTML, /Air France/);
  assert.match(hosts.live.innerHTML, /Paris/);
  assert.match(hosts.live.innerHTML, /terminal T1/);
  assert.match(hosts.live.innerHTML, /porte A12/);
  assert.match(hosts.live.innerHTML, /retard 15 min/);
  assert.doesNotMatch(hosts.live.innerHTML, /OUT999/);
  assert.match(hosts.live.innerHTML, /Arrivées — LFLL sur 6 h \(1\)/);
  assert.match(hosts.live.innerHTML, /BAW456/);
  assert.match(hosts.live.innerHTML, /Londres/);
  assert.match(hosts.live.innerHTML, /Lyon Aéroports — API publique temps réel/);
  assert.match(hosts.live.innerHTML, /Aéronefs en direct/);
  assert.match(hosts.live.innerHTML, /3 aéronef\(s\) dans 40 km sur 4 état\(s\) lus/);
  assert.match(hosts.live.innerHTML, /2 avion\(s\) en vol dessiné\(s\)/);
  assert.match(hosts.live.innerHTML, /candidats essayés : adsb\.lol KO HTTP 503 120 ms .*adsb\.fi OK HTTP 200 240 ms/);
  const aircraftDraw = drawn.find(item => item.id === 'place-sheet-aircraft');
  assert.equal(aircraftDraw.count, 2);
  assert.match(aircraftDraw.label, /adsb\.fi, 2/);
  assert.match(hosts.live.innerHTML, /Taxis — stations ouvertes \(30 km\)/);
  assert.match(hosts.live.innerHTML, /2 station\(s\) dans 30 km/);
  assert.match(hosts.live.innerHTML, /Source Test/);
  assert.match(hosts.live.innerHTML, /https:\/\/license\.example\/t/);
  assert.match(hosts.live.innerHTML, /point dérivé \(centre de la géométrie Polygon\)/);
  assert.match(hosts.live.innerHTML, /VTC — sources ouvertes/);
  assert.match(hosts.live.innerHTML, /0 source ouverte, 0 point, 71 jeux examinés/);
  assert.match(hosts.live.innerHTML, /Waze for Cities Data Program/);
  const taxiDraw = drawn.find(item => item.id === 'place-sheet-taxis');
  assert.ok(taxiDraw && taxiDraw.count === 2, 'les stations de taxi proches sont posées sur la carte');
  assert.ok(S.sources().some(source => source.id === 'adsb' && source.status === 'branché'));
  assert.ok(S.sources().some(source => source.id === 'flights' && source.status === 'branché'));
  assert.ok(S.sources().some(source => source.id === 'taxis-live' && source.status === 'branché' && source.count === 2));
});

test('billet gare : SNCF Connect pointe la gare précise, sinon page gare spécifique sans homepage générique', async () => {
  const entities = {
    Q171689: { labels: { fr: { value: '12e arrondissement de Paris' } }, claims: {} },
    Q456: { labels: { fr: { value: 'Lyon' } }, claims: {} },
    Q13646: { labels: { fr: { value: 'SNCF' } }, claims: { P856: [{ mainsnak: { datavalue: { value: 'https://www.sncf.com/' } } }] } },
    Q999: { labels: { fr: { value: 'RATP' } }, claims: { P856: [{ mainsnak: { datavalue: { value: 'https://www.ratp.fr/' } } }] } },
  };
  const fetchImpl = async (url) => {
    const href = String(url);
    if (href.includes('wbgetentities')) {
      const ids = new URL('https://x.test' + href).searchParams.get('ids')?.split('|') || [];
      const out = {};
      for (const id of ids) if (entities[id]) out[id] = entities[id];
      return { ok: true, status: 200, text: async () => JSON.stringify({ entities: out }), json: async () => ({ entities: out }) };
    }
    throw new Error('URL inattendue : ' + href);
  };
  const { ATLAS_PLACE_SHEET: S } = loadSheet(fetchImpl);
  const T = S.__test;
  const wd = (qid, label, aliases, site, p131, p137) => ({ id: qid, entity: {
    labels: { fr: { value: label } }, aliases: { fr: aliases.map(value => ({ value })) },
    claims: {
      ...(site ? { P856: [{ mainsnak: { datavalue: { value: site } } }] } : {}),
      ...(p131 ? { P131: [{ mainsnak: { datavalue: { value: { id: p131 } } } }] } : {}),
      ...(p137 ? { P137: [{ mainsnak: { datavalue: { value: { id: p137 } } } }] } : {}),
    },
  } });
  const lyon = await T.stationTicket({ name: 'Gare de Lyon' }, wd('Q747541', 'Paris-Lyon', ['Paris-Gare-de-Lyon', 'Gare de Lyon'], 'https://www.garesetconnexions.sncf/fr/gares-services/paris-gare-lyon', 'Q171689', 'Q13646'));
  assert.equal(lyon.ticketUrl, 'https://www.sncf-connect.com/gares/paris/paris-gare-de-lyon');
  assert.equal(lyon.ticketKind, 'sncf-connect');
  assert.match(lyon.ticketLabel, /Billetterie SNCF Connect — Paris-Lyon/);
  const partDieu = await T.stationTicket({ name: 'Gare de Lyon-Part-Dieu' }, wd('Q2008', 'Lyon-Part-Dieu', ['Gare de Lyon-Part-Dieu'], 'https://www.garesetconnexions.sncf/fr/gares-services/lyon-part-dieu', 'Q456', 'Q13646'));
  assert.equal(partDieu.ticketUrl, 'https://www.sncf-connect.com/gares/lyon/lyon-part-dieu');
  assert.equal(partDieu.ticketKind, 'sncf-connect');
  const nonSncf = await T.stationTicket({ name: 'Gare de Test' }, wd('Q1', 'Gare de Test', [], 'https://www.ratp.fr/', 'Q456', 'Q999'));
  assert.equal(nonSncf.ticketUrl, null);
  assert.match(nonSncf.ticketBlocker, /aucun ne pointe vers la page de cette gare précise/);
});

test('ADS-B fiche : âge de la position, reprise croissante sur 429 et dernière position locale conservée', async () => {
  const context = loadSheet(async () => { throw new Error('no fetch'); });
  const S = context.ATLAS_PLACE_SHEET;
  const T = S.__test;
  let calls = 0;
  let mode = 'ok';
  const aircraftRow = { icao24: 'abc123', callsign: 'AFR1', lat: 45.73, lon: 5.08, altitudeM: 3000, onGround: false, velocityMs: 220, heading: 90, category: 6, helicopter: false };
  const okBody = () => {
    const fetchedAt = new Date(Date.now() - 24_000).toISOString();
    return { ok: true, provider: { id: 'adsb.lol', name: 'adsb.lol', url: 'https://adsb.lol/' }, time: Math.floor(Date.now() / 1000) - 24, fetchedAt, lastSuccessAt: fetchedAt, radiusKm: 40, radiusNm: 22, rawRead: 1, count: 1, aircraft: [aircraftRow], attempts: [{ id: 'adsb.lol', name: 'adsb.lol', ok: true, status: 200, ms: 200 }], sources: [{ id: 'adsb.lol', name: 'adsb.lol', lastStatus: 200, lastSuccessAt: fetchedAt, quarantined: false }] };
  };
  const failedBody = { ok: false, error: 'amont_injoignable', status: 429, reason: 'quota amont épuisé', attempts: [{ id: 'adsb.lol', name: 'adsb.lol', ok: false, status: 429, error: 'HTTP 429' }], sources: [{ id: 'adsb.lol', name: 'adsb.lol', lastStatus: 429, lastSuccessAt: new Date(Date.now() - 24_000).toISOString(), lastError: 'HTTP 429 — quarantaine 180 s', quarantined: true, quarantinedUntil: new Date(Date.now() + 180_000).toISOString() }], lastSuccessAt: new Date(Date.now() - 24_000).toISOString() };
  context.fetch = async url => {
    const href = String(url);
    calls += 1;
    if (mode === 'retry' && calls === 1) return { ok: false, status: 429, text: async () => JSON.stringify(failedBody), json: async () => failedBody };
    if (mode === 'fail') return { ok: false, status: 429, text: async () => JSON.stringify(failedBody), json: async () => failedBody };
    const body = okBody();
    return { ok: true, status: 200, text: async () => JSON.stringify(body), json: async () => body };
  };
  const first = await T.fetchAdsbStates(45.7256, 5.0811, 40);
  assert.equal(first.ok, true);
  assert.equal(first.states.length, 1);
  assert.equal(first.provider.name, 'adsb.lol');
  assert.ok(first.ageSeconds >= 23);
  assert.equal(first.stale, false);
  assert.equal(calls, 1);
  mode = 'retry';
  calls = 0;
  const retried = await T.fetchAdsbStates(45.7256, 5.0811, 40);
  assert.equal(retried.ok, true);
  assert.equal(retried.stale, false);
  assert.equal(calls, 2);
  mode = 'fail';
  calls = 0;
  const fallback = await T.fetchAdsbStates(45.7256, 5.0811, 40);
  assert.equal(fallback.ok, true);
  assert.equal(fallback.localCache, true);
  assert.equal(fallback.stale, true);
  assert.equal(fallback.states.length, 1);
  assert.equal(calls, 3);
  assert.ok(fallback.ageSeconds >= 23);
  assert.equal(fallback.attempts[0].status, 429);
  assert.equal(fallback.sources[0].lastStatus, 429);
  assert.match(fallback.failureReason, /HTTP 429/);
});

test('ADS-B fiche : compteur âge/source et diagnostic des sources avec code HTTP et dernier succès', () => {
  const { ATLAS_PLACE_SHEET: S } = loadSheet(async () => { throw new Error('no fetch'); });
  const T = S.__test;
  const stale = T.renderAircraftSection({ name: 'Gare de Lyon' }, {
    ok: true, states: [{ icao24: 'abc123', callsign: 'AFR1', lat: 48.84, lon: 2.37, altitudeM: 3000, onGround: false, velocityMs: 220, heading: 90, category: 6, helicopter: false, categoryLabel: 'gros porteur', distanceKm: 1.2 }],
    radiusKm: 20, rawRead: 1, categoryPublished: 1, helicopters: 0, provider: { name: 'adsb.fi', url: 'https://adsb.fi/' },
    url: '/api/atlas/air?kind=adsb&op=states', readAt: '2026-12-16T05:00:00.000Z', lastSuccessAt: '2026-12-16T05:00:00.000Z',
    ageSeconds: 42, cached: true, stale: true, attempts: [{ id: 'adsb.lol', name: 'adsb.lol', ok: false, status: 429, error: 'HTTP 429' }],
    sources: [{ id: 'adsb.lol', name: 'adsb.lol', lastStatus: 429, lastSuccessAt: '2026-12-16T04:50:00.000Z', lastError: 'HTTP 429 — quarantaine 180 s', quarantined: true, quarantinedUntil: '2026-12-16T05:03:00.000Z' }],
  }, 1);
  assert.match(stale, /positions il y a 42 s/);
  assert.match(stale, /source retenue : adsb\.fi/);
  assert.match(stale, /dernière position connue conservée/);
  assert.match(stale, /data-ps-adsb-sources/);
  assert.match(stale, /HTTP 429/);
  assert.match(stale, /dernier succès : .*UTC/);
  const failed = T.renderAircraftSection({ name: 'Gare de Lyon' }, {
    ok: false, states: [], error: 'HTTP 502 — 0 source ADS-B joignable', radiusKm: 20, url: '/api/atlas/air?kind=adsb&op=states',
    provider: null, attempts: [{ id: 'adsb.lol', name: 'adsb.lol', ok: false, status: 429 }],
    sources: [{ id: 'adsb.lol', name: 'adsb.lol', lastStatus: 429, lastSuccessAt: null, quarantined: true }],
    ageSeconds: null, lastSuccessAt: null,
  }, 0);
  assert.match(failed, /Diagnostic ADS-B/);
  assert.match(failed, /0 aéronef/);
  assert.match(failed, /HTTP 429/);
  assert.match(failed, /dernier succès : aucun succès/);
});

test('fiche aéroport : un 429 et un 504 ADS-B/horaires sont affichés avec code, quota et délai', async () => {
  for (const scenario of [
    { code: 429, body: { ok: false, error: 'amont_http', status: 429, reason: 'quota amont épuisé — réessayer après 3600 s' }, expect: [/HTTP 429/, /quota amont épuisé/, /3600 s/] },
    { code: 504, body: { ok: false, error: 'amont_delai', status: 504, reason: 'délai dépassé après 9 s — amont sans réponse' }, expect: [/HTTP 504/, /délai dépassé après 9 s/] },
  ]) {
    const fetchImpl = async (url) => {
      const href = String(url);
      const json = body => ({ ok: true, status: 200, text: async () => JSON.stringify(body), json: async () => body });
      const failed = () => ({ ok: false, status: scenario.code, text: async () => JSON.stringify(scenario.body), json: async () => scenario.body });
      if (href.startsWith('/api/atlas/air?kind=adsb') || href.startsWith('/api/atlas/air?kind=flights')) return failed();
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

test('lieu quelconque : rejette les homonymes Wikidata/Wikipédia et propose les lieux proches cliquables dans Autour et Liens', async () => {
  const fetchImpl = async (url) => {
    const href = String(url);
    const json = body => ({ ok: true, status: 200, text: async () => JSON.stringify(body), json: async () => body });
    if (href.includes('list=geosearch')) return json({ query: { geosearch: [
      { title: 'Qbad', lat: 48.4487, lon: -2.8176, dist: 100 },
      { title: 'Qnear', lat: 48.4488, lon: -2.8175, dist: 300 },
      { title: 'Qgood', lat: 48.4486, lon: -2.8177, dist: 450 },
    ] } });
    if (href.includes('wbgetentities')) {
      const rawIds = decodeURIComponent((/[?&]ids=([^&"]+)/.exec(href) || [])[1] || '');
      const ids = rawIds.split('|').filter(Boolean);
      const entities = {};
      if (ids.includes('Qbad')) entities.Qbad = { labels: { fr: { value: 'monument aux morts de Saint-Julien' } }, descriptions: { fr: { value: 'monument aux morts' } }, claims: {} };
      if (ids.includes('Qnear')) entities.Qnear = { labels: { fr: { value: 'Boulangerie du bourg' } }, descriptions: { fr: { value: 'boulangerie' } }, claims: {} };
      if (ids.includes('Qgood')) entities.Qgood = { labels: { fr: { value: 'Saint-Julien' } }, descriptions: { fr: { value: 'commune française du département des Côtes-d’Armor' } }, claims: { P625: [{ mainsnak: { datavalue: { value: { latitude: 48.4486, longitude: -2.8177 } } } }] } };
      return json({ entities });
    }
    if (href.includes('wikipedia.org/w/api.php')) return json({ query: { search: [
      { title: 'Julien de Saint Jean' },
      { title: 'Saint-Julien (Côtes-d’Armor)' },
    ] } });
    if (href.includes('api/rest_v1/page/summary/Julien_de_Saint_Jean')) return json({ title: 'Julien de Saint Jean', extract: 'Julien de Saint Jean est un acteur français.', coordinates: { lat: 48.8566, lon: 2.3522 }, content_urls: { desktop: { page: 'https://fr.wikipedia.org/wiki/Julien_de_Saint_Jean' } } });
    if (href.includes('api/rest_v1/page/summary/Saint-Julien_')) return json({ title: 'Saint-Julien (Côtes-d’Armor)', extract: 'Saint-Julien est une commune française des Côtes-d’Armor.', coordinates: { lat: 48.4486, lon: -2.8177 }, content_urls: { desktop: { page: 'https://fr.wikipedia.org/wiki/Saint-Julien_(C%C3%B4tes-d%E2%80%99Armor)' } } });
    if (href.includes('api.open-meteo.com')) return json({ current: { temperature_2m: 8, weather_code: 2, wind_speed_10m: 5, precipitation: 0, time: '2026-12-16T08:00' } });
    if (href.startsWith('/api/atlas/news')) return json({ ok: true, source: 'Google News RSS', articles: [{ title: 'Saint-Julien : la commune inaugure sa mairie', url: 'https://news.example/sj', domain: 'news.example', publishedAt: '2026-12-15T10:00:00Z' }] });
    if (href.startsWith('/api/atlas/air?kind=stations')) return json([]);
    throw new Error('URL inattendue : ' + href);
  };
  const context = loadSheet(fetchImpl);
  const opened = [];
  context.atlasInfoCard = payload => opened.push(payload);
  const S = context.ATLAS_PLACE_SHEET;
  const { card, hosts, listeners } = mockCard();
  card._plReady = Promise.resolve({ nearbyPlaces: [
    { label: 'Pharmacie du bourg', lat: 48.4487, lon: -2.8175, distanceM: 20, source: 'BAN', layerId: 'ban', layerName: 'BAN adresses', attributes: { id: 'addr-1' } },
  ] });
  const result = await S.attach(card, { kind: 'place', name: 'Saint-Julien', lat: 48.4486, lon: -2.8177, source: 'commune' }, {});
  assert.equal(result.wd.id, 'Qgood');
  assert.equal(result.wiki.title, 'Saint-Julien (Côtes-d’Armor)');
  assert.ok(result.nearby.some(item => item.label === 'Pharmacie du bourg' && item.layerId === 'ban'));
  assert.match(hosts.around.innerHTML, /data-ps-open/);
  assert.match(hosts.around.innerHTML, /Pharmacie du bourg/);
  assert.match(hosts.links.innerHTML, /data-ps-links-nearby/);
  assert.match(hosts.links.innerHTML, /data-ps-open/);
  assert.match(hosts.links.innerHTML, /Pharmacie du bourg/);
  assert.match(hosts.news.innerHTML, /Preuve : nom exact « Saint-Julien »/);
  assert.match(hosts.news.innerHTML, /source news\.example/);
  const handler = listeners[0];
  handler({ preventDefault() {}, target: { closest: () => ({ dataset: { psName: 'Pharmacie du bourg', psLat: '48.4487', psLon: '-2.8175', psSource: 'BAN', psLayer: 'ban', psLayerName: 'BAN adresses' } }) } });
  assert.equal(opened[0].name, 'Pharmacie du bourg');
  assert.equal(opened[0].layerName, 'BAN adresses');
});

test('actualités : preuve mesurée, homonymes écartés, preuve et source affichées', async () => {
  let requested = '';
  const fetchImpl = async (url) => {
    const href = String(url);
    requested = href;
    const json = body => ({ ok: true, status: 200, text: async () => JSON.stringify(body), json: async () => body });
    if (href.startsWith('/api/atlas/news')) {
      return json({ ok: true, source: 'Google News RSS', articles: [
        { title: 'Rognon (25680) - Résultats de l’élection présidentielle 2027 - Le Figaro', url: 'https://news.example/a', domain: 'news.example', publishedAt: '2026-12-16T10:00:00Z' },
        { title: 'Rognon (25) - Résultats municipaux', url: 'https://news.example/b', domain: 'news.example', publishedAt: '2026-12-16T09:00:00Z' },
        { title: 'Bernard Rognon nous a quittés', url: 'https://news.example/c', domain: 'news.example', publishedAt: '2026-12-16T08:00:00Z' },
        { title: 'Bourdons-sur-Rognon : un projet', url: 'https://news.example/d', domain: 'news.example', publishedAt: '2026-12-16T07:00:00Z' },
        { title: 'Rognon (85280) - Résultats', url: 'https://news.example/e', domain: 'news.example', publishedAt: '2026-12-16T06:00:00Z' },
        { title: 'Rognon - Résultats des municipales', url: 'https://news.example/f', domain: 'news.example', publishedAt: '2026-12-16T05:00:00Z' },
        { title: 'Événement local', description: 'Rendez-vous à 47.4182, 6.3100 pour la fête', url: 'https://news.example/g', domain: 'news.example', publishedAt: '2026-12-16T04:00:00Z' },
        { title: 'Travaux à l’école du bourg', url: 'https://news.example/h', domain: 'news.example', publishedAt: '2026-12-16T03:00:00Z' },
        { title: 'Recensement 25498 : les chiffres', url: 'https://news.example/i', domain: 'news.example', publishedAt: '2026-12-16T02:00:00Z' },
        { title: 'Bureau de vote 25680', url: 'https://news.example/j', domain: 'news.example', publishedAt: '2026-12-16T01:00:00Z' },
      ] });
    }
    throw new Error('URL inattendue : ' + href);
  };
  const { ATLAS_PLACE_SHEET: S } = loadSheet(fetchImpl);
  const place = {
    name: 'Rognon', lat: 47.4182, lon: 6.31, postcodes: ['25680'], insee: ['25498'],
    adminNames: ['Doubs'], adminCodes: ['25'], neighbors: [{ label: 'École du bourg', source: 'BAN' }],
    postalPeers: ['Bourg-sous-Châtelet'], ambiguous: true, contextTerm: '25680',
  };
  const news = await S.fetchNews('Rognon', { place });
  assert.match(requested, /q=%22Rognon%22%2025680/);
  assert.equal(news.rawCount, 10);
  assert.equal(news.articles.length, 6);
  assert.equal(news.rejectedCount, 4);
  assert.deepEqual(JSON.parse(JSON.stringify(news.articles.map(article => article.url.split('/').pop()).sort())), ['a', 'b', 'g', 'h', 'i', 'j']);
  const first = news.articles[0];
  assert.equal(first.url, 'https://news.example/a');
  assert.ok(first.proofs.some(proof => proof.type === 'name' && /nom exact « Rognon »/.test(proof.label)));
  assert.ok(first.proofs.some(proof => proof.type === 'postal' && /code postal 25680/.test(proof.label)));
  const byId = id => news.articles.find(article => article.url.endsWith('/' + id));
  assert.ok(byId('g').proofs.some(proof => proof.type === 'coords' && /coordonnées 47\.4182, 6\.31/.test(proof.label)));
  assert.ok(byId('h').proofs.some(proof => proof.type === 'neighbor' && /toponyme voisin « École du bourg »/.test(proof.label)));
  assert.ok(byId('i').proofs.some(proof => proof.type === 'insee' && /code INSEE 25498/.test(proof.label)));
  const html = S.__test.renderNews({ name: 'Rognon' }, news);
  assert.match(html, /Preuve : nom exact « Rognon » \+ code postal 25680/);
  assert.match(html, /source news\.example/);
  assert.match(html, /6 pertinent\(s\) sur 10 lu\(s\) · 4 rejeté\(s\)/);
});

test('actualités : acteur, club, autre lieu et code postal partagé rejetés ; vide honnête daté', () => {
  const { ATLAS_PLACE_SHEET: S } = loadSheet(async () => { throw new Error('no fetch'); });
  const T = S.__test;
  const base = {
    name: 'Nordheim', lat: 48.6403, lon: 7.5012, postcodes: ['67520'], insee: ['67335'],
    adminNames: ['Bas-Rhin'], adminCodes: ['67'], neighbors: [], postalPeers: ['Hohengoeft'], ambiguous: false, contextTerm: '67520',
  };
  const keep = (title, context = {}) => T.newsKeptProofs({ title, description: '', url: 'https://news.example/x' }, { ...base, ...context });
  assert.ok(keep('Nordheim (67520) - Résultats'));
  assert.ok(keep('Bureau de vote 67520'));
  assert.equal(keep('Hommage à Louis BEUTIN', { name: 'Beutin', postcodes: ['62170'], insee: ['62124'], adminNames: ['Pas-de-Calais'], adminCodes: ['62'], postalPeers: [] }), null);
  assert.equal(keep('AS Nordheim Kuttolsheim VETERAN'), null);
  assert.equal(keep('Nordheim (Québec) - Concert'), null);
  assert.equal(keep('Nordheim sort sa momie du tombeau'), null);
  assert.equal(keep('Hohengoeft (67520) - Résultats'), null);
  assert.equal(keep('Loguivy-Plougras (22780) - Résultats', { name: 'Plougras', postcodes: ['22780'], insee: ['22217'], adminNames: ['Côtes-d’Armor'], adminCodes: ['22'], postalPeers: ['Loguivy-Plougras'], ambiguous: true }), null);
  const html = T.renderNews({ name: 'Rognon' }, {
    status: 'empty', articles: [], rawCount: 8, rejectedCount: 8, readAt: '2026-12-16T11:22:07.354Z',
    query: '"Rognon" 25680', reason: 'aucun article pertinent trouvé pour ce lieu sur 8 article(s) lu(s)', sourceUrl: '/api/atlas/news?q=Rognon',
  });
  assert.match(html, /aucun article pertinent trouvé pour ce lieu/);
  assert.match(html, /recherche du 16\/12\/2026/);
  assert.match(html, /8 article\(s\) lu\(s\), 8 rejeté\(s\)/);
});

test('actualités : nom ambigu — contexte de géocodage inverse et requête contextualisée', async () => {
  const fetchImpl = async (url) => {
    const href = String(url);
    const json = body => ({ ok: true, status: 200, text: async () => JSON.stringify(body), json: async () => body });
    if (href.startsWith('https://geo.api.gouv.fr/communes?nom=Saint-Julien')) {
      return json([{ nom: 'Saint-Julien', code: '22307' }, { nom: 'Saint-Julien', code: '21555' }, { nom: 'Saint-Julien-des-Landes', code: '85220' }]);
    }
    if (href.startsWith('/api/atlas/news')) {
      return json({ ok: true, source: 'Google News RSS', articles: [
        { title: 'Saint-Julien (22940) - Résultats', url: 'https://news.example/a', domain: 'news.example', publishedAt: '2026-12-16T10:00:00Z' },
        { title: 'Saint-Julien-des-Landes. Belote', url: 'https://news.example/b', domain: 'news.example', publishedAt: '2026-12-16T09:00:00Z' },
        { title: 'Saint Julien l’Hospitalier : Flaubert', url: 'https://news.example/c', domain: 'news.example', publishedAt: '2026-12-16T08:00:00Z' },
      ] });
    }
    throw new Error('URL inattendue : ' + href);
  };
  const context = loadSheet(fetchImpl);
  context.ATLAS_PLACE = {
    resolvePivot: async () => ({ keys: [
      { type: 'postal-code', value: '22940' },
      { type: 'commune-code', value: '22307' },
      { type: 'department-name', value: 'Côtes-d’Armor' },
      { type: 'department-code', value: '22' },
    ] }),
  };
  const S = context.ATLAS_PLACE_SHEET;
  const placeContext = await S.resolveNewsContext({ name: 'Saint-Julien', lat: 48.4486, lon: -2.8177, attrs: {} }, [], []);
  assert.equal(placeContext.ambiguous, true);
  assert.equal(placeContext.contextTerm, '22940');
  assert.ok(placeContext.postcodes.includes('22940'));
  assert.ok(placeContext.adminNames.includes('Côtes-d’Armor'));
  const news = await S.fetchNews('Saint-Julien', { place: placeContext });
  assert.match(decodeURIComponent(news.sourceUrl), /q="Saint-Julien" 22940/);
  assert.equal(news.articles.length, 1);
  assert.equal(news.articles[0].url, 'https://news.example/a');
  assert.equal(news.rejectedCount, 2);
});
