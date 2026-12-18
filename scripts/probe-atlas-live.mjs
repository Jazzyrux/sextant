#!/usr/bin/env node
/* Sonde réelle des sources live du globe ATLAS.
 * Mesure statut HTTP, latence, nombre d'objets et un extrait pour chaque source.
 * Aucune clé n'est lue ni écrite : FIRMS est testé via le Worker sans clé pour
 * vérifier le refus explicite ; la clé de production reste côté Worker.
 */
import { readFileSync } from 'node:fs';
import worker from './site-worker.mjs';
import starnet from './site-worker-starnet.mjs';

const UA = 'SextantAtlas/1.0 (https://github.com/Jazzyrux/sextant)';
const results = [];

async function timed(fn) {
  const t0 = performance.now();
  try {
    const value = await fn();
    return { ok: true, ms: Math.round(performance.now() - t0), ...value };
  } catch (error) {
    return { ok: false, ms: Math.round(performance.now() - t0), error: String(error?.message || error).slice(0, 180) };
  }
}
async function getJson(url, headers = {}) {
  const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': UA, ...headers }, signal: AbortSignal.timeout(25000), redirect: 'follow' });
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch { /* non JSON */ }
  return { status: res.status, body, bytes: text.length, cors: res.headers.get('access-control-allow-origin') };
}
async function probe(id, label, fn) {
  const result = await timed(fn);
  results.push({ id, label, ...result });
  const summary = result.ok
    ? `${result.status ?? ''} ${result.count != null ? result.count + ' obj' : ''} ${result.ms} ms${result.cors ? ' CORS ' + result.cors : ''}${result.sample ? ' · ' + result.sample : ''}${result.note ? ' · ' + result.note : ''}`
    : `ERREUR ${result.ms} ms · ${result.error}`;
  console.log(`${id.padEnd(18)} ${summary}`);
  return result;
}

await probe('adsb-relais', 'Worker /api/atlas/air ADS-B (Paris 40 km)', async () => {
  const res = await worker.fetch(new Request('https://local.test/api/atlas/air?kind=adsb&op=states&lat=48.86&lon=2.35&radiusKm=40'), {}, {});
  const body = await res.json();
  return {
    status: res.status, count: body.count ?? 0, source: body.provider?.name || null,
    time: body.time ? new Date(Number(body.time) < 1e12 ? Number(body.time) * 1000 : Number(body.time)).toISOString() : body.fetchedAt || null,
    sample: body.aircraft?.[0] ? `${body.aircraft[0].callsign || body.aircraft[0].icao24} ${body.aircraft[0].lat?.toFixed(2)},${body.aircraft[0].lon?.toFixed(2)}` : null,
    note: body.ok === false ? body.reason : (body.stale ? 'cache ' + body.ageSeconds + ' s' : ''),
  };
});

await probe('adsb-lol', 'adsb.lol direct (Paris 40 NM)', async () => {
  const r = await getJson('https://api.adsb.lol/v2/point/48.86/2.35/40');
  return { status: r.status, count: r.body?.ac?.length ?? 0, bytes: r.bytes, cors: r.cors, sample: r.body?.ac?.[0]?.flight?.trim() || r.body?.ac?.[0]?.hex || null };
});
await probe('adsb-fi', 'adsb.fi direct (Paris 22 NM)', async () => {
  const r = await getJson('https://opendata.adsb.fi/api/v2/lat/48.86/lon/2.35/dist/22');
  return { status: r.status, count: r.body?.aircraft?.length ?? 0, bytes: r.bytes, cors: r.cors, sample: r.body?.aircraft?.[0]?.flight?.trim() || r.body?.aircraft?.[0]?.hex || null };
});
await probe('adsb-airplanes', 'airplanes.live direct (Paris 22 NM)', async () => {
  const r = await getJson('https://api.airplanes.live/v2/point/48.86/2.35/22');
  return { status: r.status, count: r.body?.ac?.length ?? 0, bytes: r.bytes, cors: r.cors, sample: r.body?.ac?.[0]?.flight?.trim() || r.body?.ac?.[0]?.hex || null };
});
await probe('opensky', 'OpenSky direct (bbox Paris)', async () => {
  const r = await getJson('https://opensky-network.org/api/states/all?lamin=48.6&lomin=2.0&lamax=49.1&lomax=2.7');
  return { status: r.status, count: r.body?.states?.length ?? 0, bytes: r.bytes, cors: r.cors, sample: r.body?.states?.[0]?.[1]?.trim() || null };
});

await probe('ais-digitraffic', 'Digitraffic Meri AIS (Finlande)', async () => {
  const r = await getJson('https://meri.digitraffic.fi/api/ais/v1/locations', { 'Digitraffic-User': UA });
  return { status: r.status, count: r.body?.features?.length ?? 0, bytes: r.bytes, cors: r.cors, time: r.body?.dataUpdatedTime || null, sample: r.body?.features?.[0]?.mmsi ? 'MMSI ' + r.body.features[0].mmsi : null };
});

for (const group of ['stations', 'weather', 'goes', 'gps-ops', 'galileo', 'visual', 'starlink']) {
  await probe('celestrak-' + group, `CelesTrak ${group}`, async () => {
    const r = await getJson(`https://celestrak.org/NORAD/elements/gp.php?GROUP=${group}&FORMAT=json`);
    return { status: r.status, count: Array.isArray(r.body) ? r.body.length : 0, bytes: r.bytes, cors: r.cors, sample: Array.isArray(r.body) ? r.body[0]?.OBJECT_NAME : (r.body?.message || null) };
  });
}

await probe('usgs', 'USGS séismes 24 h', async () => {
  const r = await getJson('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson');
  return { status: r.status, count: r.body?.features?.length ?? 0, bytes: r.bytes, cors: r.cors, time: r.body?.metadata?.generated ? new Date(r.body.metadata.generated).toISOString() : null, sample: r.body?.features?.[0]?.properties?.title || null };
});

await probe('firms-sans-cle', 'Worker /api/firms sans clé locale', async () => {
  const res = await worker.fetch(new Request('https://local.test/api/firms?lat=48.86&lon=2.35&radius=500'), {}, {});
  const body = await res.json();
  return { status: res.status, count: body.count ?? 0, note: body.reason || body.error || '' };
});
await probe('firms-direct', 'NASA FIRMS direct sans clé', async () => {
  const res = await fetch('https://firms.modaps.eosdis.nasa.gov/api/area/csv/SANS_CLE/VIIRS_NOAA20_NRT/2.0,48.0,3.0,49.0/1', { signal: AbortSignal.timeout(15000) });
  return { status: res.status, count: 0, note: (await res.text()).slice(0, 120).replace(/\s+/g, ' ') };
});

await probe('launch-library', 'Launch Library 2 (40 prochains)', async () => {
  const r = await getJson('https://ll.thespacedevs.com/2.2.0/launch/upcoming/?limit=40');
  return { status: r.status, count: r.body?.results?.length ?? 0, bytes: r.bytes, cors: r.cors, note: `total annoncé ${r.body?.count ?? '?'}`, sample: r.body?.results?.[0]?.name || null };
});

await probe('nhc-direct', 'NHC CurrentStorms direct (sans CORS)', async () => {
  const r = await getJson('https://www.nhc.noaa.gov/CurrentStorms.json');
  return { status: r.status, count: r.body?.activeStorms?.length ?? 0, bytes: r.bytes, cors: r.cors, note: r.cors ? '' : 'pas de CORS → relais Worker' };
});
await probe('nhc-relais', 'Worker /api/atlas/live/nhc', async () => {
  const res = await starnet.fetch(new Request('https://local.test/api/atlas/live/nhc'), {}, {});
  const body = await res.json();
  return { status: res.status, count: body.activeStorms?.length ?? 0, time: body.fetchedAt || null, note: body.ok === false ? body.reason : (body.activeStorms?.length ? body.activeStorms[0].name : 'aucune tempête active publiée') };
});

await probe('nws-alertes', 'NOAA/NWS alertes actives sévères', async () => {
  const r = await getJson('https://api.weather.gov/alerts/active?status=actual&severity=Severe');
  const located = (r.body?.features || []).filter(f => f.geometry).length;
  return { status: r.status, count: r.body?.features?.length ?? 0, bytes: r.bytes, cors: r.cors, time: r.body?.updated || null, note: `${located} localisées`, sample: r.body?.features?.[0]?.properties?.event || null };
});

await probe('radar-noaa', 'NOAA nowCOAST radar (Capabilities + GetMap)', async () => {
  const caps = await fetch('https://nowcoast.noaa.gov/geoserver/observations/weather_radar/ows?service=WMS&version=1.1.1&request=GetCapabilities', { signal: AbortSignal.timeout(20000) });
  const xml = await caps.text();
  const m = /<Extent\s+name="time"[^>]*default="([^"]+)"/i.exec(xml);
  const time = m ? m[1] : null;
  const params = new URLSearchParams({ service: 'WMS', version: '1.1.1', request: 'GetMap', layers: 'conus_base_reflectivity_mosaic', styles: '', srs: 'EPSG:4326', bbox: '-125,24,-66,50', width: '512', height: '256', format: 'image/png', transparent: 'true' });
  if (time) params.set('time', time);
  const img = await fetch('https://nowcoast.noaa.gov/geoserver/observations/weather_radar/ows?' + params.toString(), { signal: AbortSignal.timeout(20000) });
  const bytes = (await img.arrayBuffer()).byteLength;
  return { status: img.status, count: 1, bytes, cors: img.headers.get('access-control-allow-origin'), time, note: `image ${img.headers.get('content-type')} ${bytes} o` };
});

await probe('lightning-noaa', 'NOAA nowCOAST éclairs (NLDN/GLD360)', async () => {
  const caps = await fetch('https://nowcoast.noaa.gov/geoserver/lightning_detection/ows?service=WMS&version=1.1.1&request=GetCapabilities', { signal: AbortSignal.timeout(20000) });
  const xml = await caps.text();
  const i = xml.indexOf('<Name>lightning_detection:ldn_lightning_strike_density</Name>');
  const m = /<Extent\s+name="time"[^>]*default="([^"]+)"/i.exec(i >= 0 ? xml.slice(i) : xml);
  const time = m ? m[1] : null;
  const params = new URLSearchParams({ service: 'WMS', version: '1.1.1', request: 'GetMap', layers: 'lightning_detection:ldn_lightning_strike_density', styles: '', srs: 'EPSG:4326', bbox: '-180,-25,180,80', width: '512', height: '256', format: 'image/png', transparent: 'true' });
  if (time) params.set('time', time);
  const img = await fetch('https://nowcoast.noaa.gov/geoserver/lightning_detection/ows?' + params.toString(), { signal: AbortSignal.timeout(20000) });
  const bytes = (await img.arrayBuffer()).byteLength;
  return { status: img.status, count: 1, bytes, cors: img.headers.get('access-control-allow-origin'), time, note: `image ${img.headers.get('content-type')} ${bytes} o` };
});

await probe('cameras-quebec', 'MTQ Québec 511 (fichier local public)', async () => {
  const data = JSON.parse(readFileSync(new URL('../public/quebec-cameras.json', import.meta.url), 'utf8'));
  return { status: 200, count: data.cameras?.length ?? 0, bytes: JSON.stringify(data).length, sample: data.cameras?.[0]?.name?.slice(0, 60) || null, note: 'instantané local, positions fixes' };
});

await probe('trains-fintraffic', 'Digitraffic Rata trains GPS (Finlande)', async () => {
  const r = await getJson('https://rata.digitraffic.fi/api/v1/train-locations/latest', { 'Digitraffic-User': UA });
  const latest = Array.isArray(r.body) ? r.body.reduce((max, row) => row.timestamp && row.timestamp > max ? row.timestamp : max, '') : null;
  return { status: r.status, count: Array.isArray(r.body) ? r.body.length : 0, bytes: r.bytes, cors: r.cors, time: latest || null, sample: Array.isArray(r.body) && r.body[0] ? `train ${r.body[0].trainNumber} ${r.body[0].location?.coordinates?.join(',')}` : null };
});

console.log('\nJSON');
console.log(JSON.stringify({ probedAt: new Date().toISOString(), results }, null, 2));
