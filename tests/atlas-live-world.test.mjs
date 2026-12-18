import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { liveProxy } from '../scripts/atlas-live-proxy.mjs';

const source = readFileSync(new URL('../public/atlas/live-world.js', import.meta.url), 'utf8');

function loadWorld(fetchImpl) {
  const storage = new Map();
  const window = {
    document: { body: null, addEventListener() {} },
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    setInterval: () => 1,
    ATLAS_LIVE_CAMERA: () => ({ lat: 48.86, lon: 2.35, zoom: 1, lens: 'Globe', W: 1000, H: 700, CX: 500, CY: 343, R: 301 }),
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

test('le Worker public importe le relais et le manifeste le déploie', () => {
  const entry = readFileSync(new URL('../scripts/site-worker-starnet.mjs', import.meta.url), 'utf8');
  const deploy = JSON.parse(readFileSync(new URL('../site-deploy.json', import.meta.url), 'utf8'));
  assert.match(entry, /atlas-live-proxy\.mjs/);
  assert.match(entry, /liveProxy\(request, env, url\)/);
  assert.ok(deploy.modules.some(mod => mod.path === 'scripts/atlas-live-proxy.mjs'));
});
