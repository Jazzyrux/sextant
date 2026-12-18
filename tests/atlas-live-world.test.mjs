import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { liveProxy, clearLiveProxyCache } from '../scripts/atlas-live-proxy.mjs';

const source = readFileSync(new URL('../public/atlas/live-world.js', import.meta.url), 'utf8');
const nhcArchive = JSON.parse(readFileSync(new URL('./fixtures/nhc-currentstorms-2025-07-07.json', import.meta.url), 'utf8'));

function loadWorld(fetchImpl, camera = { lat: 48.86, lon: 2.35, zoom: 1, lens: 'Globe', W: 1000, H: 700, CX: 500, CY: 343, R: 301 }) {
  const storage = new Map();
  const window = {
    document: { body: null, addEventListener() {} },
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    setInterval: () => 1,
    ATLAS_LIVE_CAMERA: () => ({ ...camera }),
    ATLAS_REDRAW() {},
  };
  const sandbox = vm.createContext({
    window, document: window.document, Intl, Date, URLSearchParams, AbortSignal, Response, Request,
    fetch: fetchImpl || (async () => { throw new Error('fetch non simulé'); }),
  });
  vm.runInContext(source, sandbox);
  return window.ATLAS_LIVE_WORLD;
}

test('ADS-B : positions réelles, source, heure et compteur ; erreur explicite sans cible', () => {
  const api = loadWorld();
  const parsed = api.parsers.parseAdsb({
    ok: true, provider: { name: 'adsb.lol' }, time: 1797584393, fetchedAt: '2026-12-18T09:00:00.000Z',
    radiusKm: 250, count: 2,
    aircraft: [
      { lat: 48.86, lon: 2.35, heading: 90, altitudeM: 10000, callsign: 'AFR123', icao24: 'abc123' },
      { lat: 48.9, lon: 2.4, heading: 180, onGround: true, icao24: 'def456' },
      { lat: 'x', lon: 2.4 },
    ],
  });
  assert.equal(parsed.count, 2);
  assert.equal(parsed.items.length, 2);
  assert.equal(parsed.sourceLabel, 'adsb.lol');
  assert.equal(parsed.time, '2026-12-18T08:59:53.000Z');
  assert.match(parsed.note, /rayon 250 km/);
  assert.equal(parsed.items[0].source, 'adsb.lol');
  assert.equal(parsed.items[0].time, '2026-12-18T08:59:53.000Z');
  assert.throws(() => api.parsers.parseAdsb({ ok: false, reason: '0 source ADS-B joignable' }), /0 source ADS-B joignable/);
});

test('AIS, séismes, incendies, lancements, NHC, NOAA, radar, caméras et trains sont parsés sans invention', () => {
  const api = loadWorld();
  const ais = api.parsers.parseAis({
    dataUpdatedTime: '2026-12-18T09:01:51Z',
    features: [{ mmsi: 209624000, geometry: { type: 'Point', coordinates: [23.92, 60.01] }, properties: { sog: 4, cog: 126, heading: 318, timestampExternal: 1797584393786 } }],
  });
  assert.equal(ais.count, 1);
  assert.equal(ais.items[0].lat, 60.01);
  assert.equal(ais.time, '2026-12-18T09:01:51.000Z');

  const eq = api.parsers.parseUsgs({
    metadata: { generated: 1797584681000 },
    features: [{ geometry: { type: 'Point', coordinates: [-116.7, 33.0, 25.8] }, properties: { mag: 0.75, place: 'San Diego', time: 1797583708050 } }],
  });
  assert.equal(eq.count, 1);
  assert.equal(eq.items[0].mag, 0.75);
  assert.equal(eq.time, '2026-12-18T09:04:41.000Z');

  const fires = api.parsers.parseFirms({
    fetchedAt: '2026-12-18T09:00:00Z', readAt: '2026-12-18T09:00:01Z', radiusKm: 500, count: 1, truncated: false,
    fires: [{ latitude: 44.1, longitude: 3.2, frp: 12.5, confidence: 'high', acq_date: '2026-12-18', acq_time: '0842', source: 'VIIRS_NOAA20_NRT' }],
  });
  assert.equal(fires.count, 1);
  assert.equal(fires.items[0].frp, 12.5);
  assert.match(fires.note, /rayon 500 km/);

  const launches = api.parsers.parseLaunches({
    count: 474,
    results: [{ name: 'Long March 6A', net: '2026-12-18T17:10:00Z', pad: { name: 'LC-9A', latitude: '38.8583', longitude: '111.5802' }, launch_service_provider: { name: 'CASC' }, status: { name: 'Go' } }],
  });
  assert.equal(launches.count, 1);
  assert.equal(launches.items[0].lat, 38.8583);
  assert.match(launches.note, /474/);

  const nhcEmpty = api.parsers.parseNhc({ ok: true, fetchedAt: '2026-12-18T09:00:00Z', activeStorms: [] });
  assert.equal(nhcEmpty.count, 0);
  assert.match(nhcEmpty.note, /aucune tempête active/);
  const nhc = api.parsers.parseNhc({ ok: true, fetchedAt: '2026-12-18T09:00:00Z', activeStorms: [{ name: 'Test', latitude: '25.4N', longitude: '80.1W', classification: 'HU', intensity: 80 }] });
  assert.equal(nhc.items[0].lat, 25.4);
  assert.equal(nhc.items[0].lon, -80.1);
  const nhcReal = api.parsers.parseNhc({ ok: true, fetchedAt: '2026-12-18T09:00:00Z', activeStorms: nhcArchive.activeStorms });
  assert.equal(nhcReal.count, 1);
  assert.equal(nhcReal.items[0].name, 'Chantal');
  assert.equal(nhcReal.items[0].lat, 34.9);
  assert.equal(nhcReal.items[0].lon, -79);
  assert.equal(nhcReal.items[0].classification, 'TD');
  assert.equal(nhcReal.items[0].intensity, 25);
  assert.equal(nhcReal.items[0].pressure, 1007);

  const nws = api.parsers.parseNws({
    updated: '2026-12-18T09:03:43+00:00',
    features: [
      { geometry: { type: 'Polygon', coordinates: [[[-80.9, 33.84], [-80.83, 33.8], [-80.85, 33.77], [-80.9, 33.84]]] }, properties: { event: 'Winter Storm Warning', severity: 'Severe', sent: '2026-12-18T00:21:00-08:00' } },
      { geometry: null, properties: { event: 'Wind Advisory', severity: 'Severe' } },
    ],
  });
  assert.equal(nws.count, 2);
  assert.equal(nws.located, 1);
  assert.equal(nws.items.length, 1);
  assert.equal(nws.items[0].rings[0][0][0], 33.84);

  const caps = api.parsers.parseRadarCapabilities('<Layer><Name>conus_base_reflectivity_mosaic</Name><Extent name="time" default="2026-12-18T08:56:14Z" nearestValue="1">x</Extent></Layer>');
  assert.equal(caps.time, '2026-12-18T08:56:14.000Z');
  assert.equal(caps.rawTime, '2026-12-18T08:56:14Z');

  const cams = api.parsers.parseCameras({ cameras: [{ id: '4103', name: 'Route 117', lat: 48.26, lon: -79.01, viewerUrl: 'https://example.test' }] });
  assert.equal(cams.count, 1);
  assert.equal(cams.time, null);

  const trains = api.parsers.parseTrains([{ trainNumber: 3, speed: 143, isGpsLocation: true, timestamp: '2026-12-18T09:05:22.000Z', location: { type: 'Point', coordinates: [25.56, 60.96] } }]);
  assert.equal(trains.count, 1);
  assert.equal(trains.items[0].lat, 60.96);
  assert.equal(trains.time, '2026-12-18T09:05:22.000Z');
});

test('CelesTrak déduplique les objets et signale les groupes en échec', () => {
  const api = loadWorld();
  const parsed = api.parsers.parseCelesTrak([
    { group: 'stations', data: [{ OBJECT_NAME: 'ISS (ZARYA)', NORAD_CAT_ID: 25544, EPOCH: '2026-12-17T20:04:38.680320' }] },
    { group: 'visual', data: [{ OBJECT_NAME: 'ISS (ZARYA)', NORAD_CAT_ID: 25544, EPOCH: '2026-12-17T20:04:38.680320' }] },
    { group: 'starlink', error: 'HTTP 403' },
  ]);
  assert.equal(parsed.count, 1);
  assert.equal(parsed.items[0].name, 'ISS (ZARYA)');
  assert.equal(parsed.time, '2026-12-17T20:04:38.680Z');
  assert.match(parsed.note, /starlink \(HTTP 403\)/);
});

test('chaque ligne affiche source, heure et compteur ; une source tombée reste vide avec la raison', async () => {
  const api = loadWorld(async () => new Response(JSON.stringify({ ok: false, reason: '0 source ADS-B joignable sur 7 candidat(s)' }), { status: 502, headers: { 'Content-Type': 'application/json' } }));
  const layer = api.layers.find(item => item.id === 'flights');
  const idle = api.__test.describeLayer(layer, { status: 'idle' });
  assert.match(idle.state, /inactif/);
  assert.match(idle.state, /adsb\.lol/);
  const ready = api.__test.describeLayer(layer, {
    status: 'ready', count: 12, time: '2026-12-18T09:00:00.000Z', readAt: '2026-12-18T09:00:01.000Z',
    sourceLabel: 'adsb.lol', note: 'rayon 250 km',
  });
  assert.equal(ready.count, '12');
  assert.match(ready.state, /adsb\.lol/);
  assert.match(ready.state, /18\/12\/2026/);
  assert.match(ready.state, /rayon 250 km/);
  const empty = api.__test.describeLayer(layer, {
    status: 'empty', count: 0, time: '2026-12-18T09:00:00.000Z', readAt: '2026-12-18T09:00:01.000Z',
    sourceLabel: 'adsb.lol', note: '0 aéronef dans le rayon',
  });
  assert.equal(empty.count, '0');
  assert.match(empty.state, /0 aéronef dans le rayon/);

  api.setEnabled('flights', true);
  const entry = await api.refresh('flights');
  assert.equal(entry.status, 'error');
  assert.equal(entry.items.length, 0);
  assert.equal(entry.count, 0);
  assert.match(entry.error, /0 source ADS-B joignable/);
  const errorLine = api.__test.describeLayer(layer, entry);
  assert.equal(errorLine.count, '—');
  assert.match(errorLine.state, /indisponible/);
  assert.match(errorLine.state, /0 source ADS-B joignable/);
  assert.match(errorLine.state, /adsb\.lol/);
});

test('le relais NHC est allowlisté, renvoie les tempêtes réelles et échoue proprement', async () => {
  const originalFetch = globalThis.fetch;
  try {
    let called = '';
    globalThis.fetch = async url => {
      called = String(url);
      return new Response(JSON.stringify({ activeStorms: [{ name: 'Alpha', latitude: '25.4N', longitude: '80.1W' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    const url = new URL('https://atlas.test/api/atlas/live/nhc');
    const res = await liveProxy(new Request(url), {}, url);
    assert.equal(res.status, 200);
    assert.equal(called, 'https://www.nhc.noaa.gov/CurrentStorms.json');
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.activeStorms.length, 1);
    assert.match(body.source, /NHC/);

    const other = new URL('https://atlas.test/api/atlas/live/autre');
    assert.equal(await liveProxy(new Request(other), {}, other), null);

    globalThis.fetch = async () => new Response('indisponible', { status: 503 });
    const failed = await liveProxy(new Request(url), {}, url);
    assert.equal(failed.status, 502);
    const failedBody = await failed.json();
    assert.equal(failedBody.ok, false);
    assert.match(failedBody.reason, /NHC HTTP 503/);

    globalThis.fetch = async () => new Response('pas du json', { status: 200 });
    const bad = await liveProxy(new Request(url), {}, url);
    assert.equal(bad.status, 502);
    assert.equal((await bad.json()).error, 'reponse_non_json');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('AIS monde, éclairs individuels et transports France : parseurs réels sans invention', () => {
  const api = loadWorld();
  const ais = api.parsers.parseAisWorld([
    { features: [
      { id: 311001913, geometry: { type: 'Point', coordinates: [1.186, 50.934] }, properties: { name: 'GREENSEA ARACENA', sog: 13.7, cog: 222, heading: 223, seen: '2026-12-18T09:23:44Z', source: 'aishub' } },
      { id: 311001913, geometry: { type: 'Point', coordinates: [1.2, 50.94] }, properties: { name: 'GREENSEA ARACENA', seen: '2026-12-18T09:24:44Z' } },
    ] },
    { features: [
      { id: 244740279, geometry: { type: 'Point', coordinates: [3.856, 51.759] }, properties: { name: 'ARGENAUT', sog: 0, seen: '2026-12-18T09:12:32Z', source: 'aisstream' } },
    ] },
  ], { boxes: [[50.5, 1, 51.5, 2.5], [51.5, 3.5, 52.5, 5]], tiles: 2, failed: 0 });
  assert.equal(ais.count, 2);
  assert.equal(ais.items[0].name, 'GREENSEA ARACENA');
  assert.equal(ais.items[0].source, 'aishub');
  assert.equal(ais.time, '2026-12-18T09:23:44.000Z');
  assert.match(ais.note, /boîte 50\.5°\.\.52\.5°/);
  assert.match(ais.note, /2 tuile\(s\)/);
  assert.equal(api.parsers.parseAisWorld([{ features: [] }], { boxes: [[50, 1, 51, 2]], tiles: 1 }).count, 0);

  const strikes = api.parsers.parseLightningStrikes([
    { features: [
      { geometry: { type: 'Point', coordinates: [-28.67, 21.31] }, properties: { utc: '2026-12-18T09:24:39+00:00', energy: 1.5e-14, satellite: 'goes19' } },
      { geometry: { type: 'Point', coordinates: [-28.67, 21.31] }, properties: { utc: '2026-12-18T09:24:39+00:00', energy: 1.5e-14, satellite: 'goes19' } },
    ] },
    { features: [
      { geometry: { type: 'Point', coordinates: [12.3, 45.6] }, properties: { utc: '2026-12-18T09:20:00+00:00', energy: 0.2, satellite: 'meteosat12' } },
    ] },
  ], { failed: 0 });
  assert.equal(strikes.count, 2);
  assert.equal(strikes.items[0].satellite, 'goes19');
  assert.equal(strikes.time, '2026-12-18T09:24:39.000Z');
  assert.match(strikes.note, /goes19/);
  assert.match(strikes.note, /meteosat12/);
  assert.equal(api.parsers.parseLightningStrikes([{ features: [] }]).count, 0);

  const transit = api.parsers.parseTransitFrance([
    { name: 'Réseau urbain et scolaire TBM', feed: { header: { timestamp: 1797585843 }, vehicles: [
      { position: { lat: 44.8626, lon: -0.5314, bearing: 0, speed: 5.55 }, timestamp: 1797585828, trip: { routeId: 'TBM-1' } },
      { position: null, timestamp: 1797585828 },
    ] } },
    { name: 'RLV Mobilités', feed: { header: { timestamp: 1797585843 }, vehicles: [
      { position: { lat: 45.8673, lon: 3.1341, bearing: 0 }, timestamp: 1797585840, label: '42' },
    ] } },
  ], { failed: 0 });
  assert.equal(transit.count, 2);
  assert.equal(transit.items[0].gps, true);
  assert.equal(transit.items[0].network, 'Réseau urbain et scolaire TBM');
  assert.equal(transit.time, '2026-12-18T09:24:03.000Z');
  assert.match(transit.note, /2 position\(s\) GPS sur 2 flux/);
  assert.equal(api.parsers.parseTransitFrance([{ name: 'Vide', feed: { vehicles: [] } }]).count, 0);
});

test('tuiles ADS-B, boîtes AIS, zones FIRMS et sélection GTFS sont bornées et dynamiques', () => {
  const api = loadWorld();
  assert.equal(api.__test.tileCenters(48.86, 2.35, 1).length, 9);
  assert.equal(api.__test.tileCenters(48.86, 2.35, 8).length, 25);
  const boxes = api.__test.aisBoxes(48.86, 2.35, 1);
  assert.equal(boxes.length, 9);
  for (const [minLat, minLon, maxLat, maxLon] of boxes) {
    assert.ok((maxLat - minLat) * (maxLon - minLon) <= 100.001);
    assert.ok(minLat >= -90 && maxLat <= 90 && minLon >= -180 && maxLon <= 180);
  }
  assert.equal(api.__test.firmsPoints(48.86, 2.35, 1).length, 5);
  assert.equal(api.__test.firmsPoints(48.86, 2.35, 4).length, 1);
  const picked = api.__test.pickFrenchGtfsFeeds([
    { title: 'Réseau TBM', resources: [{ title: 'GTFS-RT VehiclePositions', format: 'gtfs-rt', url: 'https://proxy.transport.data.gouv.fr/resource/tbm' }] },
    { title: 'Autre', resources: [{ title: 'GTFS-RT TripUpdates', format: 'gtfs-rt', url: 'https://proxy.transport.data.gouv.fr/resource/trips' }] },
    { title: 'Sans CORS', resources: [{ title: 'Vehicle positions', format: 'gtfs-rt', url: 'https://example.test/vehicle.pb' }] },
  ]);
  assert.equal(picked.length, 1);
  assert.equal(picked[0].name, 'Réseau TBM');
  const bbox = api.__test.viewBbox({ lat: 48.86, lon: 2.35, zoom: 4, lens: 'Globe', W: 1000, H: 700, CX: 500, CY: 343, R: 1204 });
  assert.ok(bbox && bbox[2] > bbox[0] && bbox[3] > bbox[1]);
});

test('ADS-B : OpenSky monde à faible zoom, tuiles autour de la vue à fort zoom, erreurs nommées', async () => {
  clearLiveProxyCache();
  const originalFetch = globalThis.fetch;
  try {
    const calls = [];
    globalThis.fetch = async url => {
      calls.push(String(url));
      if (String(url).includes('opensky-network.org')) {
        return new Response(JSON.stringify({ time: 1797585926, states: [['39de4e', 'TVF54NZ', 'France', 1797585926, 1797585926, 5.2266, 46.011, 11308, false, 229.98, 322.36, -5.53, null, 11178.54, '1000', false, 0]] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (String(url).includes('api.adsb.lol')) return new Response('indisponible', { status: 503 });
      if (String(url).includes('opendata.adsb.fi')) {
        return new Response(JSON.stringify({ now: 1797585932, aircraft: [{ hex: '4caeb3', flight: 'ITY641', lat: 48.86, lon: 2.35, alt_geom: 39000, track: 90, seen_pos: 2 }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('non', { status: 404 });
    };
    const globalUrl = new URL('https://atlas.test/api/atlas/live/adsb?mode=global');
    const globalRes = await liveProxy(new Request(globalUrl), {}, globalUrl);
    assert.equal(globalRes.status, 200);
    const globalBody = await globalRes.json();
    assert.equal(globalBody.source, 'OpenSky Network');
    assert.equal(globalBody.count, 1);
    assert.equal(globalBody.aircraft[0].source, 'OpenSky Network');
    assert.equal(globalBody.aircraft[0].time, '2026-12-18T09:25:26.000Z');
    assert.equal(calls[0], 'https://opensky-network.org/api/states/all');

    const pointUrl = new URL('https://atlas.test/api/atlas/live/adsb?lat=48.86&lon=2.35&radiusNm=250');
    const pointRes = await liveProxy(new Request(pointUrl), {}, pointUrl);
    assert.equal(pointRes.status, 200);
    const pointBody = await pointRes.json();
    assert.equal(pointBody.source, 'adsb.fi');
    assert.equal(pointBody.aircraft[0].callsign, 'ITY641');
    assert.equal(pointBody.aircraft[0].source, 'adsb.fi');
    assert.equal(pointBody.attempts[0].source, 'adsb.lol');
    assert.match(pointBody.attempts[0].error, /HTTP 503/);

    const badUrl = new URL('https://atlas.test/api/atlas/live/adsb?lat=999&lon=2&radiusNm=250');
    const badRes = await liveProxy(new Request(badUrl), {}, badUrl);
    assert.equal(badRes.status, 400);
    assert.equal((await badRes.json()).error, 'parametres_invalides');

    clearLiveProxyCache();
    globalThis.fetch = async () => new Response('indisponible', { status: 503 });
    const failUrl = new URL('https://atlas.test/api/atlas/live/adsb?lat=48.86&lon=2.35&radiusNm=250');
    const failRes = await liveProxy(new Request(failUrl), {}, failUrl);
    assert.equal(failRes.status, 502);
    const failBody = await failRes.json();
    assert.equal(failBody.ok, false);
    assert.equal(failBody.attempts.length, 4);
    assert.match(failBody.reason, /0 source ADS-B joignable/);
  } finally {
    globalThis.fetch = originalFetch;
    clearLiveProxyCache();
  }
});

test('NHC : réponse réelle archivée du 7 juillet 2025 (Chantal) affichée par le relais', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(JSON.stringify(nhcArchive), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const url = new URL('https://atlas.test/api/atlas/live/nhc');
    const res = await liveProxy(new Request(url), {}, url);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.activeStorms.length, 1);
    assert.equal(body.activeStorms[0].name, 'Chantal');
    const api = loadWorld();
    const parsed = api.parsers.parseNhc(body);
    assert.equal(parsed.count, 1);
    assert.equal(parsed.items[0].lat, 34.9);
    assert.equal(parsed.items[0].lon, -79);
    assert.match(parsed.note, /1 tempête\(s\) localisée\(s\)/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('chargeurs : ADS-B monde/tuiles, AIS monde, FIRMS multi-zones et éclairs réels', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    const u = String(url);
    calls.push(u);
    if (u.startsWith('/api/atlas/live/adsb?mode=global')) {
      return new Response(JSON.stringify({ ok: true, mode: 'global', source: 'OpenSky Network', fetchedAt: '2026-12-18T09:25:00Z', time: '2026-12-18T09:25:00Z', count: 1, aircraft: [{ icao24: 'abc', callsign: 'AFR1', lat: 48, lon: 2, heading: 90, source: 'OpenSky Network', time: '2026-12-18T09:25:00Z' }] }), { status: 200 });
    }
    if (u.startsWith('/api/atlas/live/adsb?lat=')) {
      return new Response(JSON.stringify({ ok: true, mode: 'point', source: 'adsb.lol', fetchedAt: '2026-12-18T09:25:00Z', time: '2026-12-18T09:25:00Z', count: 1, aircraft: [{ icao24: 'def', callsign: 'AFR2', lat: 48.8, lon: 2.3, heading: 180, source: 'adsb.lol', time: '2026-12-18T09:25:00Z' }] }), { status: 200 });
    }
    if (u.startsWith('https://ais.openwaters.io/v1/vessels?bbox=')) {
      return new Response(JSON.stringify({ type: 'FeatureCollection', features: [{ id: 123, geometry: { type: 'Point', coordinates: [2.1, 48.9] }, properties: { name: 'BATEAU', sog: 5, heading: 90, seen: '2026-12-18T09:24:00Z' } }] }), { status: 200 });
    }
    if (u.startsWith('/api/firms?lat=')) {
      const params = new URL(u, 'https://local.test').searchParams;
      const lat = Number(params.get('lat')), lon = Number(params.get('lon'));
      return new Response(JSON.stringify({ fetchedAt: '2026-12-18T09:20:00Z', readAt: '2026-12-18T09:20:01Z', radiusKm: 500, count: 1, readCount: 1, truncated: false, fires: [{ latitude: lat, longitude: lon, acq_date: '2026-12-18', acq_time: '0800', source: 'VIIRS_NOAA20_NRT', frp: 2 }] }), { status: 200 });
    }
    if (u.startsWith('https://api.librewxr.net/v2/lightning')) {
      return new Response(JSON.stringify({ type: 'FeatureCollection', features: [{ geometry: { type: 'Point', coordinates: [-28.6, 21.3] }, properties: { utc: '2026-12-18T09:24:39+00:00', satellite: 'goes19', energy: 1e-14 } }] }), { status: 200 });
    }
    throw new Error('URL inattendue ' + u);
  };
  const api = loadWorld(fetchImpl);
  api.setEnabled('flights', true);
  const globalEntry = await api.refresh('flights');
  assert.equal(globalEntry.status, 'ready');
  assert.equal(globalEntry.count, 1);
  assert.equal(globalEntry.refreshMs, 900000);
  assert.match(globalEntry.note, /monde/);
  assert.ok(calls.some(u => u.includes('mode=global')));

  const zoomed = loadWorld(fetchImpl, { lat: 48.86, lon: 2.35, zoom: 3, lens: 'Globe', W: 1000, H: 700, CX: 500, CY: 343, R: 903 });
  zoomed.setEnabled('flights', true);
  await new Promise(resolve => setTimeout(resolve, 0));
  calls.length = 0;
  const tileEntry = await zoomed.refresh('flights');
  assert.equal(tileEntry.status, 'ready');
  assert.equal(tileEntry.count, 1);
  assert.equal(calls.filter(u => u.startsWith('/api/atlas/live/adsb?lat=')).length, 9);
  assert.match(tileEntry.note, /9 tuiles × 250 NM/);

  api.setEnabled('vesselsWorld', true);
  await new Promise(resolve => setTimeout(resolve, 0));
  calls.length = 0;
  const aisEntry = await api.refresh('vesselsWorld');
  assert.equal(aisEntry.status, 'ready');
  assert.equal(aisEntry.count, 1);
  assert.equal(calls.filter(u => u.startsWith('https://ais.openwaters.io/')).length, 9);
  assert.match(aisEntry.note, /boîte/);

  api.setEnabled('fires', true);
  await new Promise(resolve => setTimeout(resolve, 0));
  calls.length = 0;
  const firesEntry = await api.refresh('fires');
  assert.equal(firesEntry.status, 'ready');
  assert.equal(firesEntry.count, 5);
  assert.equal(calls.filter(u => u.startsWith('/api/firms?')).length, 5);
  assert.match(firesEntry.note, /5 zones × rayon 500 km/);

  api.setEnabled('lightningStrikes', true);
  await new Promise(resolve => setTimeout(resolve, 0));
  calls.length = 0;
  const lightningEntry = await api.refresh('lightningStrikes');
  assert.equal(lightningEntry.status, 'ready');
  assert.equal(lightningEntry.count, 1);
  assert.equal(calls.filter(u => u.startsWith('https://api.librewxr.net/v2/lightning')).length, 3);
  assert.match(lightningEntry.note, /goes19/);
});

test('le Worker public importe le relais et le manifeste le déploie', () => {
  const entry = readFileSync(new URL('../scripts/site-worker-starnet.mjs', import.meta.url), 'utf8');
  const deploy = JSON.parse(readFileSync(new URL('../site-deploy.json', import.meta.url), 'utf8'));
  assert.match(entry, /atlas-live-proxy\.mjs/);
  assert.match(entry, /liveProxy\(request, env, url\)/);
  assert.ok(deploy.modules.some(mod => mod.path === 'scripts/atlas-live-proxy.mjs'));
});

test('étape 55 — ADS-B repli Planedata mondial et point, en-têtes navigateur, filtre de rayon réel', async () => {
  clearLiveProxyCache();
  const originalFetch = globalThis.fetch;
  try {
    const requests = [];
    const states = [
      ['39de4e', 'TVF54NZ', 'France', 1797585926, 1797585926, 2.35, 48.86, 11308, false, 229.98, 322.36, -5.53, null, 11178.54, '1000', false, 0],
      ['4caeb3', 'ITY641', 'Italy', 1797585926, 1797585926, -74.0, 40.7, 39000, false, 250, 90, 0, null, 11887, '1000', false, 0],
    ];
    globalThis.fetch = async (url, init = {}) => {
      requests.push({ url: String(url), headers: init.headers || {} });
      if (String(url).includes('opensky-network.org')) return new Response('timeout', { status: 503 });
      if (String(url).includes('planedata.io/api/states/all')) {
        return new Response(JSON.stringify({ time: 1797585926, states }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (String(url).includes('api.adsb.lol')) return new Response('bloque', { status: 503 });
      if (String(url).includes('opendata.adsb.fi')) return new Response('bloque', { status: 503 });
      return new Response('non', { status: 404 });
    };
    const globalUrl = new URL('https://atlas.test/api/atlas/live/adsb?mode=global');
    const globalRes = await liveProxy(new Request(globalUrl), {}, globalUrl);
    assert.equal(globalRes.status, 200);
    const globalBody = await globalRes.json();
    assert.equal(globalBody.source, 'Planedata');
    assert.equal(globalBody.count, 2);
    assert.equal(globalBody.aircraft[0].source, 'Planedata');
    assert.equal(globalBody.attempts[0].source, 'OpenSky Network');
    assert.match(String(requests.find((r) => r.url.includes('planedata')).headers['User-Agent']), /Mozilla/);
    assert.equal(requests.find((r) => r.url.includes('planedata')).headers['Accept-Language'], 'fr-FR,fr;q=0.9,en;q=0.8');

    clearLiveProxyCache();
    const pointUrl = new URL('https://atlas.test/api/atlas/live/adsb?lat=48.86&lon=2.35&radiusNm=25');
    const pointRes = await liveProxy(new Request(pointUrl), {}, pointUrl);
    assert.equal(pointRes.status, 200);
    const pointBody = await pointRes.json();
    assert.equal(pointBody.source, 'Planedata');
    assert.equal(pointBody.count, 1);
    assert.equal(pointBody.aircraft[0].callsign, 'TVF54NZ');
    assert.equal(pointBody.attempts.length, 3);
  } finally {
    globalThis.fetch = originalFetch;
    clearLiveProxyCache();
  }
});
