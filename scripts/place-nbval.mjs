#!/usr/bin/env node
/* nbval — 100 valeurs tirées au hasard pour chaque couche ou flux de la fiche de lieu.
 *
 * Les sources sont découvertes à l'exécution : couche WFS gares de voyageurs de
 * la Géoplateforme et ressources GTFS-RT du jeu SNCF trouvé dans le catalogue
 * transport.data.gouv.fr. Aucune URL de flux n'est écrite ici.
 */
import vm from 'node:vm';
import { randomInt } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const script = readFileSync(new URL('../public/atlas/place-sheet.js', import.meta.url), 'utf8');
const statePath = new URL('../public/atlas/place-nbval-state.json', import.meta.url);
const WFS_GARES = 'https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=UTILIYANDGOVERNMENTALSERVICES.IGN.POI.GARES:gares&OUTPUTFORMAT=application/json&SRSNAME=EPSG:4326&COUNT=10000';
const N = 100;

const context = {
  window: null, fetch, URL, AbortController, TextDecoder, Uint8Array, ArrayBuffer, Intl, console,
  setTimeout, clearTimeout,
  navigator: { languages: ['fr-FR'] },
  document: { documentElement: { lang: 'fr' } },
};
context.window = context;
vm.runInNewContext(script, context);
const S = context.ATLAS_PLACE_SHEET;

function sample(list, count) {
  const copy = [...list];
  const picked = [];
  while (picked.length < count && copy.length) {
    picked.push(copy.splice(randomInt(copy.length), 1)[0]);
  }
  return picked;
}
function delayLabel(delay) {
  if (delay == null || !Number.isFinite(Number(delay))) return 'retard non publié';
  const minutes = Math.round(Number(delay) / 60);
  if (minutes > 0) return `retard ${minutes} min`;
  if (minutes < 0) return `avance ${Math.abs(minutes)} min`;
  return 'à l’heure';
}
async function json(url) {
  const response = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`HTTP ${response.status} pour ${url}`);
  return response.json();
}

async function nbvalGares() {
  const collection = await json(WFS_GARES);
  const features = (collection.features || []).map(feature => ({
    name: feature.properties?.toponyme || '',
    attrs: feature.properties || {},
    lat: feature.geometry?.coordinates?.[1],
    lon: feature.geometry?.coordinates?.[0],
  })).filter(feature => feature.name && Number.isFinite(feature.lat) && Number.isFinite(feature.lon));
  const codeable = features.filter(feature => /^\d{8,9}$/.test(String(feature.attrs.identifiant_gestionnaire || '')));
  const draws = sample(codeable, N);
  const failures = [];
  let valid = 0;
  for (const feature of draws) {
    const codes = S.stationCodes({ attrs: feature.attrs });
    const evidence = S.__test.stationEvidence({ name: feature.name, layerText: 'WFS gares', attrs: feature.attrs }, { entity: null }, null);
    const ok = codes.length === 1 && evidence.active && codes[0].field === 'identifiant_gestionnaire'
      && codes[0].value === String(feature.attrs.identifiant_gestionnaire);
    if (ok) valid += 1;
    else if (failures.length < 5) failures.push({ name: feature.name, code: feature.attrs.identifiant_gestionnaire, codes, active: evidence.active });
  }
  return {
    id: 'gares-wfs-ign',
    label: 'Gares de voyageurs — WFS Géoplateforme (preuve gare + code gestionnaire)',
    total: features.length,
    population: codeable.length,
    draws: draws.length,
    valid,
    failures,
    url: WFS_GARES,
  };
}

async function nbvalGtfsrt() {
  const datasets = await json('https://transport.data.gouv.fr/api/datasets');
  const discovery = S.discoverGtfsFeeds(datasets, ['SNCF']);
  const selected = discovery.selected;
  if (!selected) throw new Error('aucun jeu GTFS-RT SNCF découvert');
  const resources = selected.resources.filter(resource => resource.kind === 'tripUpdates');
  const feeds = [];
  const feedReads = [];
  for (const resource of resources) {
    const response = await fetch(resource.url, { headers: { Accept: 'application/x-protobuf, application/octet-stream, */*' } });
    if (!response.ok) throw new Error(`HTTP ${response.status} pour ${resource.url}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const feed = S.decodeGtfsRt(bytes);
    feeds.push({ resource, bytes, feed });
    feedReads.push({ url: resource.url, title: resource.title, bytes: bytes.length, trips: feed.tripUpdates.length, stops: feed.tripUpdates.reduce((sum, u) => sum + u.stopTimeUpdates.length, 0), timestamp: feed.header.timestamp });
  }
  const all = [];
  for (const { feed } of feeds) {
    for (const update of feed.tripUpdates) {
      for (const stop of update.stopTimeUpdates) {
        if (!stop.stopId || !stop.arrival && !stop.departure) continue;
        all.push({ update, stop });
      }
    }
  }
  const draws = sample(all, N);
  const failures = [];
  let valid = 0;
  for (const { update, stop } of draws) {
    const code = S.stopCode(stop.stopId);
    const matched = S.matchStationFeed({ tripUpdates: [update] }, [{ field: 'test', value: code }]);
    const expectedEvents = [stop.arrival, stop.departure].filter(Boolean).length;
    const cancelled = update.trip.scheduleRelationship === 3 || update.trip.scheduleRelationship === 6 || stop.scheduleRelationship === 1;
    const relationOk = matched.items.every(item => cancelled ? item.cancelled : !item.cancelled);
    const ok = /^\d{6,12}$/.test(code) && matched.matchedStops === 1 && matched.items.length === expectedEvents
      && matched.items.every(item => item.tripId === update.trip.tripId && item.stopId === stop.stopId)
      && relationOk
      && matched.items.every(item => {
        const event = item.kind === 'arrivée' ? stop.arrival : stop.departure;
        const delay = event?.delay != null ? event.delay : update.delay;
        return cancelled || item.delayText === delayLabel(delay);
      });
    if (ok) valid += 1;
    else if (failures.length < 5) failures.push({ stopId: stop.stopId, tripId: update.trip.tripId, code, matched });
  }
  return {
    id: 'gtfsrt-sncf-trip-updates',
    label: 'GTFS-Realtime SNCF — décodage et correspondance d’arrêt (retard / annulation)',
    dataset: selected.dataset,
    resources: selected.resources.length,
    feeds: feedReads,
    population: all.length,
    draws: draws.length,
    valid,
    failures,
  };
}

const startedAt = new Date().toISOString();
const checks = [];
for (const [id, run] of [['gares-wfs-ign', nbvalGares], ['gtfsrt-sncf-trip-updates', nbvalGtfsrt]]) {
  try { checks.push(await run()); }
  catch (error) { checks.push({ id, draws: 0, valid: 0, failures: [{ error: String(error?.message || error) }] }); }
}
let previous = {};
try { previous = JSON.parse(readFileSync(statePath, 'utf8')); } catch { /* premier état */ }
const state = {
  ...previous,
  readAt: startedAt,
  requestedDraws: N,
  checks: Object.fromEntries([...(previous.checks ? Object.entries(previous.checks) : []), ...checks.map(check => [check.id, check])]),
};
writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n');
for (const check of checks) {
  console.log(`${check.id}: ${check.valid}/${check.draws} valides · population ${check.population ?? '—'} · total ${check.total ?? '—'}`);
  if (check.failures?.length) console.log('  échecs :', JSON.stringify(check.failures).slice(0, 500));
}
process.exitCode = checks.every(check => check.draws === N && check.valid === N) ? 0 : 1;
