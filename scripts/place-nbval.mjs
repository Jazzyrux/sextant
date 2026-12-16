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
async function json(url, headers = {}) {
  const response = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'SextantAtlasNbval/1.0 (https://github.com/Jazzyrux/sextant)', ...headers } });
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

async function nbvalStadesWikidata() {
  const query = `SELECT ?stade ?stadeLabel ?stadeDesc ?club ?clubLabel WHERE {
    ?club wdt:P115 ?stade .
    ?stade wdt:P31/wdt:P279* wd:Q483110 .
    ?stade schema:description ?stadeDesc . FILTER(LANG(?stadeDesc) = "fr")
    SERVICE wikibase:label { bd:serviceParam wikibase:language "fr,en". }
  } LIMIT 1500`;
  const url = 'https://query.wikidata.org/sparql?query=' + encodeURIComponent(query) + '&format=json';
  const data = await json(url, { Accept: 'application/sparql-results+json' });
  const rows = (data.results?.bindings || []).map(row => ({
    stade: row.stade?.value?.split('/').pop(), stadeLabel: row.stadeLabel?.value || '', stadeDesc: row.stadeDesc?.value || '',
    club: row.club?.value?.split('/').pop(), clubLabel: row.clubLabel?.value || '',
  })).filter(row => row.stade && row.club && row.stadeLabel && row.stadeDesc);
  const draws = sample(rows, N);
  const ids = [...new Set(draws.flatMap(row => [row.stade, row.club]))];
  const entities = {};
  for (let i = 0; i < ids.length; i += 40) {
    const chunk = ids.slice(i, i + 40);
    const api = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(chunk.join('|'))}&props=labels|descriptions|claims&languages=fr|en&format=json&origin=*`;
    const loaded = await json(api);
    for (const [id, entity] of Object.entries(loaded.entities || {})) if (entity && !entity.missing) entities[id] = entity;
  }
  const failures = [];
  let valid = 0;
  for (const row of draws) {
    const stade = entities[row.stade], club = entities[row.club];
    if (!stade || !club) { if (failures.length < 5) failures.push({ ...row, error: 'entité absente' }); continue; }
    const label = S.__test.entityLabel(stade, row.stadeLabel);
    const desc = S.__test.entityDescription(stade) || row.stadeDesc;
    const evidence = S.__test.stadiumEvidence({ name: label, layerText: 'Wikidata', attrs: {} }, { id: row.stade, entity: stade }, { description: desc });
    const reverse = S.__test.claimEntityIds(club, 'P115').includes(row.stade);
    const direct = S.__test.claimEntityIds(stade, 'P466').includes(row.club) || S.__test.claimEntityIds(stade, 'P115').includes(row.club);
    const ok = evidence.active && reverse && (direct || reverse);
    if (ok) valid += 1;
    else if (failures.length < 5) failures.push({ ...row, label, desc, active: evidence.active, reverse, direct });
  }
  return {
    id: 'stades-wikidata-clubs',
    label: 'Stades et clubs résidents — Wikidata P115/P466 (preuve stade + lien club)',
    total: rows.length, population: rows.length, draws: draws.length, valid, failures, url,
  };
}

const ESPN_LEAGUES = ['soccer/fra.1', 'soccer/eng.1', 'soccer/esp.1', 'soccer/ita.1', 'soccer/ger.1', 'rugby/270559', 'basketball/nba', 'football/nfl'];
function espnDay(ms) { return new Date(ms).toISOString().slice(0, 10).replace(/-/g, ''); }

async function nbvalEspnEvenements() {
  const today = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
  const events = [];
  const scanned = [];
  for (let attempt = 0; attempt < 90 && events.length < 180; attempt += 1) {
    const league = ESPN_LEAGUES[randomInt(ESPN_LEAGUES.length)];
    const day = espnDay(today - randomInt(1, 75) * 86400000);
    const key = `${league}/${day}`;
    if (scanned.includes(key)) continue;
    scanned.push(key);
    try {
      const data = await json(`https://site.web.api.espn.com/apis/site/v2/sports/${league}/scoreboard?dates=${day}`);
      for (const event of data.events || []) events.push({ league, event });
    } catch { /* date sans réponse : comptée dans scanned */ }
  }
  const draws = sample(events, N);
  const failures = [];
  let valid = 0;
  for (const { league, event } of draws) {
    const competitor = event.competitions?.[0]?.competitors?.[0];
    const teamId = String(competitor?.team?.id ?? competitor?.id ?? '');
    const parsed = S.__test.parseEspnEvent(event, teamId);
    const ok = parsed.id && Number.isFinite(parsed.when) && ['pre', 'in', 'post'].includes(parsed.state)
      && parsed.competitors.length >= 2 && parsed.competitors.every(c => c.name)
      && parsed.mine && String(parsed.mine.id) === teamId && parsed.opp && parsed.opp !== parsed.mine;
    if (ok) valid += 1;
    else if (failures.length < 5) failures.push({ league, id: event?.id, parsed });
  }
  return {
    id: 'espn-evenements',
    label: 'ESPN — scoreboards, événements, scores et états (lecture et parsing)',
    total: events.length, population: events.length, draws: draws.length, valid, failures,
    scannedDates: scanned.length,
    url: 'https://site.web.api.espn.com/apis/site/v2/sports/soccer/fra.1/scoreboard',
  };
}

async function nbvalEspnClassements() {
  const leagues = ['soccer/fra.1', 'soccer/eng.1', 'soccer/esp.1', 'soccer/ita.1', 'soccer/ger.1', 'soccer/fra.2', 'soccer/eng.2', 'soccer/esp.2', 'soccer/ita.2', 'soccer/ger.2', 'soccer/por.1', 'soccer/ned.1'];
  const entries = [];
  for (const league of leagues) {
    try {
      const data = await json(`https://site.web.api.espn.com/apis/v2/sports/${league}/standings`);
      for (const child of data.children || []) for (const entry of child.standings?.entries || []) entries.push({ league, child: child.name || '', entry });
    } catch { /* ligue indisponible : comptée dans le rapport */ }
  }
  const draws = sample(entries, N);
  const failures = [];
  let valid = 0;
  for (const { league, child, entry } of draws) {
    const stats = Object.fromEntries((entry.stats || []).map(stat => [stat.name, stat]));
    const ok = entry.team?.id && (entry.team.displayName || entry.team.name) && child
      && stats.rank && stats.gamesPlayed && (stats.points || stats.wins);
    if (ok) valid += 1;
    else if (failures.length < 5) failures.push({ league, child, team: entry.team?.id, statNames: Object.keys(stats) });
  }
  return {
    id: 'espn-classements',
    label: 'ESPN — classements (équipes, rang, points, matchs joués)',
    total: entries.length, population: entries.length, draws: draws.length, valid, failures,
    url: 'https://site.web.api.espn.com/apis/v2/sports/soccer/fra.1/standings',
  };
}

const startedAt = new Date().toISOString();
const checks = [];
for (const [id, run] of [['gares-wfs-ign', nbvalGares], ['gtfsrt-sncf-trip-updates', nbvalGtfsrt], ['stades-wikidata-clubs', nbvalStadesWikidata], ['espn-evenements', nbvalEspnEvenements], ['espn-classements', nbvalEspnClassements]]) {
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
