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
  window: null, fetch, URL, AbortController, TextDecoder, TextEncoder, Uint8Array, ArrayBuffer, Intl, console,
  Blob, Response, DecompressionStream, DataView,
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
  const discovery = S.discoverGtfsFeeds(datasets, ['SNCF', 'France'], { profile: 'rail', operators: ['SNCF'], places: ['France'] });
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

async function nbvalGtfsrtTransit() {
  const datasets = await json('https://transport.data.gouv.fr/api/datasets');
  const discovery = S.discoverGtfsFeeds(datasets, ['Réseau urbain Tisséo', 'Toulouse']);
  const selected = discovery.selected;
  if (!selected) throw new Error('aucun jeu GTFS-RT de transport urbain découvert');
  const resources = selected.resources.filter(resource => resource.kind === 'tripUpdates');
  if (!resources.length) throw new Error('aucune ressource TripUpdate dans le jeu découvert');
  const resource = resources[0];
  const response = await fetch(resource.url, { headers: { Accept: 'application/x-protobuf, application/octet-stream, */*' } });
  if (!response.ok) throw new Error(`HTTP ${response.status} pour ${resource.url}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const decoded = S.decodeGtfsRt(bytes);
  const all = [];
  for (const update of decoded.tripUpdates) {
    for (const stop of update.stopTimeUpdates) {
      if (stop.stopId && (stop.arrival || stop.departure)) all.push({ update, stop });
    }
  }
  const draws = sample(all, N);
  const failures = [];
  let valid = 0;
  for (const { update, stop } of draws) {
    const code = [{ field: 'stop_id', value: stop.stopId }];
    const matched = S.__test.matchTransitFeed({ tripUpdates: [update] }, code);
    const expectedEvents = [stop.arrival, stop.departure].filter(Boolean).length;
    const cancelled = update.trip?.scheduleRelationship === 3 || update.trip?.scheduleRelationship === 6 || stop.scheduleRelationship === 1;
    const ok = matched.matchedStops === 1 && matched.items.length === expectedEvents
      && matched.items.every(item => item.tripId === (update.trip?.tripId || '') && item.routeId === (update.trip?.routeId || '') && item.stopId === stop.stopId)
      && (!update.trip?.routeId || matched.lines.includes(String(update.trip.routeId)))
      && matched.items.every(item => cancelled ? item.cancelled : !item.cancelled)
      && matched.items.every(item => {
        if (cancelled) return true;
        const event = item.kind === 'arrivée' ? stop.arrival : stop.departure;
        const delay = event?.delay != null ? event.delay : update.delay;
        return item.delayText === delayLabel(delay);
      });
    if (ok) valid += 1;
    else if (failures.length < 5) failures.push({ tripId: update.trip?.tripId, routeId: update.trip?.routeId, stopId: stop.stopId, matched });
  }
  return {
    id: 'gtfsrt-transit-arrets',
    label: 'GTFS-Realtime bus, tram et métro — décodage et correspondance d’arrêt (ligne, retard, annulation)',
    dataset: selected.dataset,
    resources: selected.resources.length,
    feed: { url: resource.url, bytes: bytes.length, trips: decoded.tripUpdates.length, stops: decoded.tripUpdates.reduce((sum, u) => sum + (u.stopTimeUpdates?.length || 0), 0), alerts: decoded.alerts.length, vehicles: decoded.vehicles.length },
    population: all.length, draws: draws.length, valid, failures,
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

const STATIONS_URL = 'https://aviationweather.gov/api/data/stationinfo?bbox=41,-5,51.5,10&format=json';
const STATES_URL = 'https://opensky-network.org/api/states/all?lamin=42&lomin=-5&lamax=52&lomax=11&extended=1';

async function nbvalStationsAviation() {
  const rows = await json(STATIONS_URL);
  const validRows = rows.filter(row => /^[A-Z0-9]{4}$/.test(String(row?.icaoId || row?.id || '').trim().toUpperCase())
    && row?.lat != null && row?.lon != null && Number.isFinite(Number(row.lat)) && Number.isFinite(Number(row.lon)));
  const draws = sample(validRows, N);
  const failures = [];
  let valid = 0;
  for (const row of draws) {
    const parsed = S.__test.parseStationInfo([row])[0];
    const icao = String(row.icaoId || row.id || '').trim().toUpperCase();
    const ok = parsed && parsed.icao === icao && parsed.lat === Number(row.lat) && parsed.lon === Number(row.lon) && parsed.name;
    if (ok) valid += 1;
    else if (failures.length < 5) failures.push({ id: row.id, icaoId: row.icaoId, parsed });
  }
  return {
    id: 'aviation-stations', label: 'Aviation Weather Center — stationinfo (stations aéroport, OACI/IATA, coordonnées)',
    total: rows.length, population: validRows.length, draws: draws.length, valid, failures, url: STATIONS_URL,
  };
}

async function nbvalOpenskyEtats() {
  const data = await json(STATES_URL);
  const rawStates = Array.isArray(data.states) ? data.states : [];
  const validRows = rawStates.filter(row => {
    const state = S.__test.parseOpenskyState(row);
    return state && state.icao24 && Number.isFinite(state.lat) && Number.isFinite(state.lon);
  });
  const draws = sample(validRows, N);
  const failures = [];
  let valid = 0;
  for (const row of draws) {
    const state = S.__test.parseOpenskyState(row);
    const expectedCategory = row[17] != null && Number.isInteger(Number(row[17])) ? Number(row[17]) : null;
    const ok = state && state.icao24 === String(row[0] || '').trim()
      && Number.isFinite(state.lat) && Number.isFinite(state.lon) && Math.abs(state.lat) <= 90 && Math.abs(state.lon) <= 180
      && typeof state.onGround === 'boolean' && state.category === expectedCategory && state.categoryLabel
      && state.helicopter === (expectedCategory === 8);
    if (ok) valid += 1;
    else if (failures.length < 5) failures.push({ icao24: row?.[0], state });
  }
  return {
    id: 'opensky-etats', label: 'OpenSky Network — états étendus des aéronefs (position, catégorie ADS-B, hélicoptère, vitesse)',
    total: rawStates.length, population: validRows.length, draws: draws.length, valid, failures, url: STATES_URL,
  };
}

async function nbvalOpenskyFlights() {
  const now = Math.floor(Date.now() / 1000);
  const begin = now - 12 * 3600;
  const all = [];
  const reads = [];
  for (const [op, airport] of [['departure', 'LFPG'], ['arrival', 'LFPG'], ['departure', 'LFPO'], ['arrival', 'LFPO']]) {
    const url = `https://opensky-network.org/api/flights/${op}?airport=${airport}&begin=${begin}&end=${now}`;
    try {
      const rows = await json(url);
      if (Array.isArray(rows)) for (const raw of rows) if (raw?.icao24) all.push({ op, airport, raw });
      reads.push({ op, airport, rows: Array.isArray(rows) ? rows.length : 0 });
    } catch (error) { reads.push({ op, airport, error: String(error?.message || error).slice(0, 120) }); }
  }
  const draws = sample(all, N);
  const failures = [];
  let valid = 0;
  for (const { op, airport, raw } of draws) {
    const flight = S.__test.parseOpenskyFlight(raw);
    const dep = String(raw.estDepartureAirport || '').trim().toUpperCase();
    const arr = String(raw.estArrivalAirport || '').trim().toUpperCase();
    const ok = flight && /^[0-9a-f]{6}$/i.test(flight.icao24) && flight.callsign
      && Number.isFinite(flight.firstSeen) && Number.isFinite(flight.lastSeen) && flight.firstSeen <= flight.lastSeen
      && flight.departure === dep && flight.arrival === arr && flight.departureCandidates >= 0 && flight.arrivalCandidates >= 0
      && (op === 'departure' ? !dep || dep === airport : !arr || arr === airport);
    if (ok) valid += 1;
    else if (failures.length < 5) failures.push({ op, airport, icao24: raw.icao24, dep, arr, flight });
  }
  return {
    id: 'opensky-departs-arrivees', label: 'OpenSky Network — départs et arrivées d’aéroport (indicatif, heures, aéroports estimés)',
    total: all.length, population: all.length, draws: draws.length, valid, failures, reads,
    url: `https://opensky-network.org/api/flights/departure?airport=LFPG&begin=${begin}&end=${now}`,
  };
}

async function fetchRoadText(url) {
  const response = await fetch(url, { headers: { Accept: 'application/xml, text/xml, text/csv, */*', 'User-Agent': 'SextantAtlasNbval/1.0 (https://github.com/Jazzyrux/sextant)' } });
  if (!response.ok) throw new Error(`HTTP ${response.status} pour ${url}`);
  return response.text();
}

async function discoverRoadResources() {
  const datasets = await json('https://transport.data.gouv.fr/api/datasets');
  const disc = S.__test.discoverRoadFeeds(datasets);
  if (!disc.roles.measures || !disc.roles.reference || !disc.roles.events) throw new Error('ressources routières Bison Futé / Cerema incomplètes');
  return disc;
}

async function nbvalBisonQtv() {
  const disc = await discoverRoadResources();
  const reference = S.__test.parseRoadReference(await fetchRoadText(disc.roles.reference.resource.url));
  const qtv = S.__test.parseQtvXml(await fetchRoadText(disc.roles.measures.resource.url), reference.byCode);
  const validRows = qtv.rows.filter(row => row.codePme && Number.isFinite(row.lat) && Number.isFinite(row.lon)
    && row.measuredAt && (row.speedKmh != null || row.flowVehH != null));
  const draws = sample(validRows, N);
  const failures = [];
  let valid = 0;
  for (const row of draws) {
    const ok = reference.byCode.has(String(row.codePme).toUpperCase())
      && row.lat >= 41 && row.lat <= 52 && row.lon >= -6 && row.lon <= 10
      && Number.isFinite(Date.parse(row.measuredAt))
      && (row.speedKmh == null || Number.isFinite(row.speedKmh)) && (row.flowVehH == null || Number.isFinite(row.flowVehH))
      && !!(row.axe || row.codePme);
    if (ok) valid += 1;
    else if (failures.length < 5) failures.push(row);
  }
  return {
    id: 'bison-qtv-capteurs', label: 'Bison Futé / Cerema — QTV DATEX II et référentiel (capteurs localisés, vitesse, débit)',
    total: qtv.read, population: validRows.length, draws: draws.length, valid, failures,
    referenceRows: reference.rows, referenceWithCoords: reference.withCoords, withRef: qtv.withRef, withPosition: qtv.withPosition,
    url: disc.roles.measures.resource.url, discovery: 'transport.data.gouv.fr/api/datasets (découverte dynamique)',
  };
}

async function nbvalBisonEvenements() {
  const disc = await discoverRoadResources();
  const events = S.__test.parseRoadEventsXml(await fetchRoadText(disc.roles.events.resource.url));
  const validRows = events.rows.filter(row => row.id && row.typeLabel && Number.isFinite(row.lat) && Number.isFinite(row.lon)
    && row.lat >= 41 && row.lat <= 52 && row.lon >= -6 && row.lon <= 10);
  const draws = sample(validRows, N);
  const failures = [];
  let valid = 0;
  for (const row of draws) {
    const ok = row.id && row.typeLabel && Number.isFinite(row.lat) && Number.isFinite(row.lon)
      && row.lat >= 41 && row.lat <= 52 && row.lon >= -6 && row.lon <= 10 && typeof row.active === 'boolean'
      && (row.start === '' || Number.isFinite(Date.parse(row.start))) && (row.end === '' || Number.isFinite(Date.parse(row.end)));
    if (ok) valid += 1;
    else if (failures.length < 5) failures.push(row);
  }
  return {
    id: 'bison-evenements-routiers', label: 'Bison Futé / DIR — évènements routiers DATEX II (type, route, coordonnées, période active)',
    total: events.read, population: validRows.length, draws: draws.length, valid, failures,
    parsed: events.parsed, active: events.active, url: disc.roles.events.resource.url,
    discovery: 'transport.data.gouv.fr/api/datasets (découverte dynamique)',
  };
}

async function nbvalGtfsrtTrains() {
  const datasets = await json('https://transport.data.gouv.fr/api/datasets');
  const discovery = S.discoverGtfsFeeds(datasets, ['Gare de Paris Gare de Lyon', 'SNCF', 'France'], { profile: 'rail', operators: ['SNCF'], places: ['France'] });
  const selected = discovery.selected;
  if (!selected) throw new Error('aucun jeu GTFS-RT ferroviaire découvert');
  const tripResource = selected.resources.find(resource => resource.kind === 'tripUpdates');
  if (!tripResource) throw new Error('aucune ressource TripUpdate dans le jeu ferroviaire découvert');
  if (!selected.staticGtfs?.url) throw new Error('aucun GTFS statique découvert dans le jeu ferroviaire');
  const [feedResponse, zipResponse] = await Promise.all([
    fetch(tripResource.url, { headers: { Accept: 'application/x-protobuf, application/octet-stream, */*' } }),
    fetch(selected.staticGtfs.url, { headers: { Accept: 'application/zip, application/octet-stream, */*' } }),
  ]);
  if (!feedResponse.ok) throw new Error(`HTTP ${feedResponse.status} pour ${tripResource.url}`);
  if (!zipResponse.ok) throw new Error(`HTTP ${zipResponse.status} pour ${selected.staticGtfs.url}`);
  const feedBytes = new Uint8Array(await feedResponse.arrayBuffer());
  const zipBytes = new Uint8Array(await zipResponse.arrayBuffer());
  const decoded = S.decodeGtfsRt(feedBytes);
  const stops = await S.__test.parseGtfsStopsZip(zipBytes);
  if (stops.size < 100) throw new Error(`${stops.size} arrêt(s) localisé(s) seulement dans le GTFS statique`);
  const segments = [];
  for (const update of decoded.tripUpdates) {
    const tripId = update.trip?.tripId || '';
    const filtered = [];
    for (const stop of update.stopTimeUpdates || []) {
      const coord = stops.get(String(stop.stopId || ''));
      const arr = stop.arrival?.time ?? stop.departure?.time ?? null;
      const dep = stop.departure?.time ?? stop.arrival?.time ?? null;
      if (!coord || arr == null || dep == null) continue;
      filtered.push({ stop, coord, arr: Number(arr), dep: Number(dep) });
    }
    for (let i = 0; i < filtered.length - 1; i += 1) {
      const from = filtered[i], to = filtered[i + 1];
      if (!(to.arr > from.dep)) continue;
      segments.push({ update: { ...update, stopTimeUpdates: filtered.map(item => item.stop) }, from, to });
    }
  }
  const draws = sample(segments, N);
  const failures = [];
  let valid = 0;
  for (const { update, from, to } of draws) {
    const mid = Math.floor((from.dep + to.arr) / 2);
    const trains = S.__test.estimateTrainPositions([{ tripUpdates: [update] }], stops, mid);
    const train = trains[0];
    const fraction = (mid - from.dep) / (to.arr - from.dep);
    const expectedLat = from.coord.lat + (to.coord.lat - from.coord.lat) * fraction;
    const expectedLon = from.coord.lon + (to.coord.lon - from.coord.lon) * fraction;
    const stopText = update.stopTimeUpdates.map(stop => String(stop.stopId || '')).join(' ');
    const mode = /OCETGV|OUIGO/.test(stopText) ? 'TGV' : /OCETrain TER|OCECar TER/.test(stopText) ? 'TER' : /OCEINTERCITES|OCELyria/.test(stopText) ? 'Intercités' : 'Train';
    const tripId = update.trip?.tripId || '';
    const number = S.__test.trainNumber(tripId);
    const destination = to.coord.name || '';
    const expectedLabel = `${mode} ${number || tripId.slice(0, 20)}${destination ? ' → ' + destination : ''}`.trim();
    const delay = from.stop.arrival?.delay ?? from.stop.departure?.delay ?? update.delay ?? null;
    const expectedDelay = delay != null && delay > 0 ? delayLabel(delay) : '';
    const ok = trains.length === 1 && train.tripId === tripId
      && Number.isFinite(train.lat) && Number.isFinite(train.lon)
      && Math.abs(train.lat - expectedLat) < 1e-6 && Math.abs(train.lon - expectedLon) < 1e-6
      && train.mode === mode && train.label === expectedLabel && train.from === (from.coord.name || '') && train.to === destination
      && train.atStop === false && train.delayText === expectedDelay;
    if (ok) valid += 1;
    else if (failures.length < 5) failures.push({ tripId, from: from.stop.stopId, to: to.stop.stopId, expected: { expectedLat, expectedLon, expectedLabel, expectedDelay }, trains });
  }
  return {
    id: 'gtfsrt-sncf-trains',
    label: 'GTFS-Realtime SNCF + GTFS statique — positions estimées des trains entre arrêts (mode, retard, destination)',
    dataset: selected.dataset,
    resources: selected.resources.length,
    staticGtfs: selected.staticGtfs,
    feed: { url: tripResource.url, bytes: feedBytes.length, trips: decoded.tripUpdates.length, timestamp: decoded.header.timestamp },
    stops: stops.size,
    population: segments.length, draws: draws.length, valid, failures,
  };
}

const startedAt = new Date().toISOString();
const checks = [];
const wanted = new Set(process.argv.slice(2));
for (const [id, run] of [['gares-wfs-ign', nbvalGares], ['gtfsrt-sncf-trip-updates', nbvalGtfsrt], ['gtfsrt-sncf-trains', nbvalGtfsrtTrains], ['gtfsrt-transit-arrets', nbvalGtfsrtTransit], ['stades-wikidata-clubs', nbvalStadesWikidata], ['espn-evenements', nbvalEspnEvenements], ['espn-classements', nbvalEspnClassements], ['aviation-stations', nbvalStationsAviation], ['opensky-etats', nbvalOpenskyEtats], ['opensky-departs-arrivees', nbvalOpenskyFlights], ['bison-qtv-capteurs', nbvalBisonQtv], ['bison-evenements-routiers', nbvalBisonEvenements]]) {
  if (wanted.size && !wanted.has(id)) continue;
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
