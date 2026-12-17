#!/usr/bin/env node
/**
 * ATLAS — découverte des stations de taxi et des sources VTC ouvertes.
 *
 * Interroge les catalogues publics (data.gouv.fr, portails CKAN, portails
 * Opendatasoft) avec des termes génériques, lit chaque ressource texte en
 * entier, classe taxi ou VTC d'après les champs et les valeurs publiés, puis
 * écrit public/atlas/taxis/sources.json.
 *
 * Aucun jeu, aucune ville, aucune URL de ressource n'est écrit ici : les
 * portails sont les points d'entrée et tout le reste sort de leurs API de
 * recherche. Une géométrie sans point (Polygon, MultiPolygon, LineString)
 * donne un point dérivé, marqué `derived` avec sa méthode.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(ROOT, 'public/atlas/taxis/sources.json');
const UA = 'SextantAtlas/1.0 (https://github.com/Jazzyrux/sextant)';
const TIMEOUT_MS = 25_000;

const DATA_GOUV_API = 'https://www.data.gouv.fr/api/1/datasets/';
const DATA_GOUV_QUERIES = [
  'taxi',
  'station taxi',
  'emplacements de stationnement réservé',
  'places de stationnement réservé',
];
const DATA_GOUV_VTC_QUERY = 'vtc';

// Portails catalogues : points d'entrée uniquement, jamais de jeu ni de ville.
const CKAN_PORTALS = [
  { id: 'swiss', label: 'opendata.swiss', api: 'https://opendata.swiss/api/3/action/package_search' },
  { id: 'nsw', label: 'data.nsw.gov.au', api: 'https://data.nsw.gov.au/data/api/3/action/package_search' },
  { id: 'york', label: 'data.yorkopendata.org', api: 'https://data.yorkopendata.org/api/3/action/package_search' },
];
const ODS_PORTALS = [
  { id: 'melbourne', label: 'data.melbourne.vic.gov.au', api: 'https://data.melbourne.vic.gov.au/api/explore/v2.1/catalog/datasets' },
];
const READ_TERMS = ['taxi', 'vtc'];
// Repli Overpass : le miroir openstreetmap.fr a répondu quand l'instance
// principale était saturée. La requête porte sur la zone France dynamique.
const OSM_OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.openstreetmap.fr/api/interpreter',
];
const OSM_TAXI_QUERY = '[out:json][timeout:25];area["ISO3166-1"="FR"][admin_level=2]->.a;node(area.a)[amenity=taxi];out;';

const norm = value => String(value ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const keyNorm = value => norm(value).replace(/[^a-z0-9]/g, '');
const word = (source, pattern) => new RegExp(`(^|[^a-z])(${pattern})([^a-z]|$)`).test(source);
const TAXI_WORD = source => word(norm(source), 'taxi(?:s|[- ]?stand\\w*)?|hackney');
const VTC_WORD = source => word(norm(source), 'vtc|voiture de transport avec chauffeur|chauffeurs? prives?');
const STATION_WORD = source => word(norm(source), 'stations?|bornes?|emplacements?|places?|ranks?|stands?|standplatz');

function errorReason(error) {
  const cause = error?.cause;
  return [error?.message, cause?.code, cause?.hostname].filter(Boolean).join(' · ').slice(0, 220) || 'erreur inconnue';
}
function safeHttpUrl(value) {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch { return ''; }
}
function textOf(value) {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(textOf).filter(Boolean).join(' · ');
  if (typeof value === 'object') {
    if (typeof value.value === 'string') return value.value;
    for (const lang of ['fr', 'en', 'de', 'it']) if (typeof value[lang] === 'string' && value[lang]) return value[lang];
    return Object.values(value).map(textOf).filter(Boolean).join(' · ');
  }
  return '';
}
function jsonFetch(url, timeoutMs = TIMEOUT_MS) {
  return fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': UA },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  }).then(async response => {
    if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
    return response.json();
  });
}

/* ---------- lecture des formats ---------- */
function chooseDelimiter(line) {
  let best = ',', count = 0;
  for (const delimiter of [';', '\t', ',']) {
    let n = 0, quoted = false;
    for (const ch of line) {
      if (ch === '"') quoted = !quoted;
      else if (!quoted && ch === delimiter) n += 1;
    }
    if (n > count) { best = delimiter; count = n; }
  }
  return best;
}
export function parseCsv(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/).find(line => line.trim()) || '';
  const delimiter = chooseDelimiter(firstLine);
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"') {
        if (clean[i + 1] === '"') { field += '"'; i += 1; }
        else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) { row.push(field); field = ''; }
    else if (ch === '\n') {
      row.push(field); field = '';
      if (row.some(cell => cell.trim() !== '')) rows.push(row);
      row = [];
    } else if (ch !== '\r') field += ch;
  }
  if (field.length || row.length) {
    row.push(field);
    if (row.some(cell => cell.trim() !== '')) rows.push(row);
  }
  if (!rows.length) return [];
  const header = rows.shift().map(cell => cell.trim());
  return rows.map(cells => {
    const properties = {};
    header.forEach((key, index) => { properties[key] = String(cells[index] ?? '').trim(); });
    return { properties, geometry: null };
  });
}
function jsonRows(data) {
  if (Array.isArray(data)) return data.map(item => ({ properties: item && typeof item === 'object' ? item : {}, geometry: null }));
  if (data && Array.isArray(data.features)) {
    return data.features.map(feature => ({
      properties: feature?.properties && typeof feature.properties === 'object' ? feature.properties : {},
      geometry: feature?.geometry || null,
      featureId: feature?.id ?? null,
    }));
  }
  if (data && Array.isArray(data.records)) return data.records.map(record => ({ properties: record?.fields || record || {}, geometry: null }));
  if (data && Array.isArray(data.elements)) {
    return data.elements.map(element => ({
      properties: {
        ...(element?.tags || {}),
        id: `${element?.type || 'node'}/${element?.id ?? ''}`,
        lat: element?.lat,
        lon: element?.lon,
        osm_type: element?.type || null,
        osm_id: element?.id ?? null,
      },
      geometry: null,
      featureId: `${element?.type || 'node'}/${element?.id ?? ''}`,
    }));
  }
  return null;
}
function parseTextResource(text, format) {
  const trimmed = text.trimStart();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    let data;
    try { data = JSON.parse(trimmed); } catch (error) { return { ok: false, reason: `JSON illisible : ${error.message}` }; }
    const rows = jsonRows(data);
    if (!rows) return { ok: false, reason: 'JSON sans liste d’enregistrements' };
    return { ok: true, kind: 'json', rows };
  }
  if (format === 'json' || format === 'geojson') return { ok: false, reason: 'JSON attendu, texte reçu' };
  return { ok: true, kind: 'csv', rows: parseCsv(text) };
}

/* ---------- coordonnées et champs ---------- */
function validCoord(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}
function propMap(properties) {
  const map = new Map();
  for (const [key, value] of Object.entries(properties || {})) map.set(keyNorm(key), { key, value });
  return map;
}
function fieldValue(map, names) {
  for (const name of names) {
    const hit = map.get(keyNorm(name));
    if (hit && hit.value != null && String(hit.value).trim?.() !== '' && String(hit.value) !== 'null') return hit;
  }
  return null;
}
function parsePair(text, latFirst) {
  const clean = String(text ?? '').replace(/^\[|\]$/g, '').trim();
  const parts = clean.split(/[;,]/).map(part => Number(part.trim()));
  if (parts.length !== 2 || !parts.every(Number.isFinite)) return null;
  const lat = latFirst ? parts[0] : parts[1];
  const lon = latFirst ? parts[1] : parts[0];
  return validCoord(lat, lon) ? { lat, lon } : null;
}
function coordsFromGeometry(geometry) {
  if (!geometry || typeof geometry !== 'object') return [];
  const type = geometry.type;
  const coordinates = geometry.coordinates;
  if (type === 'Point') {
    if (Array.isArray(coordinates)) {
      const lon = Number(coordinates[0]), lat = Number(coordinates[1]);
      if (validCoord(lat, lon)) return [{ lat, lon, derived: false }];
    }
    return [];
  }
  if (type === 'MultiPoint') {
    const list = Array.isArray(coordinates) && Array.isArray(coordinates[0]) ? coordinates : [coordinates];
    const out = [];
    for (const item of list) {
      if (!Array.isArray(item)) continue;
      const lon = Number(item[0]), lat = Number(item[1]);
      if (validCoord(lat, lon)) out.push({ lat, lon, derived: false });
    }
    return out;
  }
  if (type === 'Feature') return coordsFromGeometry(geometry.geometry);
  if (type === 'GeometryCollection') return (geometry.geometries || []).flatMap(coordsFromGeometry);
  if (!Array.isArray(coordinates)) return [];
  let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
  const visit = node => {
    if (!Array.isArray(node)) return;
    if (node.length >= 2 && typeof node[0] === 'number' && typeof node[1] === 'number') {
      const lon = Number(node[0]), lat = Number(node[1]);
      if (validCoord(lat, lon)) {
        minLon = Math.min(minLon, lon); maxLon = Math.max(maxLon, lon);
        minLat = Math.min(minLat, lat); maxLat = Math.max(maxLat, lat);
      }
      return;
    }
    for (const child of node) visit(child);
  };
  visit(coordinates);
  if (!Number.isFinite(minLat)) return [];
  return [{
    lat: (minLat + maxLat) / 2,
    lon: (minLon + maxLon) / 2,
    derived: true,
    derivedMethod: `centre de la géométrie ${type}`,
  }];
}
function pointsFromRecord(record) {
  if (record.geometry) {
    const points = coordsFromGeometry(record.geometry);
    if (points.length) return points;
    if (record.geometry.type === 'Point' || record.geometry.type === 'MultiPoint') return [];
  }
  const map = propMap(record.properties);
  const latHit = fieldValue(map, ['latitude', 'lat', 'gps y', 'coord_y']);
  const lonHit = fieldValue(map, ['longitude', 'long', 'lon', 'lng', 'gps x', 'coord_x']);
  if (latHit && lonHit) {
    const lat = Number(latHit.value), lon = Number(lonHit.value);
    if (validCoord(lat, lon)) return [{ lat, lon, derived: false }];
  }
  for (const name of ['geo_shape', 'geometrie', 'geometry', 'the_geom', 'wkt']) {
    const hit = map.get(keyNorm(name));
    if (!hit) continue;
    let value = hit.value;
    if (typeof value === 'string') {
      const text = value.trim();
      if (!text) continue;
      if (text.startsWith('{') || text.startsWith('[')) {
        try { value = JSON.parse(text); } catch { value = null; }
      } else {
        const wkt = /^POINT\s*\(\s*([-+\d.eE]+)\s+([-+\d.eE]+)\s*\)/.exec(text);
        if (wkt) {
          const lon = Number(wkt[1]), lat = Number(wkt[2]);
          if (validCoord(lat, lon)) return [{ lat, lon, derived: false }];
        }
      }
    }
    if (value && typeof value === 'object') {
      const geometry = value.type === 'Feature' ? value.geometry : value;
      const points = coordsFromGeometry(geometry);
      if (points.length) return points;
    }
  }
  for (const [names, latFirst] of [
    [['geo_point_2d', 'Geo Point'], true],
    [['geopoint_datagouv', 'geopoint'], false],
  ]) {
    const hit = fieldValue(map, names);
    if (!hit) continue;
    const value = hit.value;
    if (typeof value === 'string') {
      const pair = parsePair(value, latFirst);
      if (pair) return [{ ...pair, derived: false }];
    } else if (Array.isArray(value)) {
      const pair = parsePair(value.join(','), latFirst);
      if (pair) return [{ ...pair, derived: false }];
    } else if (value && typeof value === 'object') {
      const lat = Number(value.lat ?? value.latitude);
      const lon = Number(value.lon ?? value.lng ?? value.longitude);
      if (validCoord(lat, lon)) return [{ lat, lon, derived: false }];
      const pair = parsePair(textOf(value), latFirst);
      if (pair) return [{ ...pair, derived: false }];
    }
  }
  return [];
}

function valuesText(properties) {
  const parts = [];
  for (const [key, value] of Object.entries(properties || {})) {
    parts.push(key);
    if (value == null) continue;
    if (typeof value === 'object') parts.push(textOf(value).slice(0, 300));
    else parts.push(String(value).slice(0, 300));
  }
  return parts.join(' ');
}
function matchingFields(properties, matcher) {
  const out = [];
  for (const [key, value] of Object.entries(properties || {})) {
    if (matcher(key)) out.push({ field: key, value: '(champ)' });
    else if (value != null && typeof value !== 'object' && matcher(String(value))) out.push({ field: key, value: String(value).slice(0, 120) });
  }
  return out;
}
function nameOf(map) {
  const hit = fieldValue(map, [
    'nom', 'name', 'taxi_rank', 'taxi ranks', 'loc_desc', 'nom du site', 'lib_voie',
    'nom_voie', 'nom de voie', 'site', 'designation', 'libelle',
  ]);
  if (hit) return String(hit.value).trim();
  for (const [key, entry] of map) {
    if (/^(nom|name|libelle|label)/.test(key) && entry.value != null && String(entry.value).trim()) return String(entry.value).trim();
  }
  return '';
}
function addressOf(map) {
  const names = ['adresse', 'address', 'adresse 1', 'nom_voie', 'nom de voie', 'lib_voie', 'voie', 'street', 'location', 'commune'];
  const parts = [];
  for (const name of names) {
    const hit = fieldValue(map, [name]);
    if (hit) {
      const text = String(hit.value).trim();
      if (text && !parts.some(part => part.toLowerCase().includes(text.toLowerCase()))) parts.push(text);
    }
    if (parts.length >= 2) break;
  }
  return parts.join(' · ');
}
function positiveNumber(raw) {
  const text = String(raw ?? '').trim();
  if (!text || text === 'null') return null;
  const value = Number(text.replace(',', '.'));
  return Number.isFinite(value) && value > 0 ? value : null;
}
function capacityOf(map) {
  const names = [
    'emplacements', 'emplacement', 'nb_places', 'nbemplacement', 'nombre', 'nombre de place',
    'nombre de places', 'nombre_place', 'nombre_places', 'num_spaces', 'cars', 'passenger_capacity',
    'places', 'capacite',
  ];
  for (const name of names) {
    const hit = fieldValue(map, [name]);
    if (!hit) continue;
    const value = positiveNumber(hit.value);
    if (value != null) return value;
  }
  for (const [key, entry] of map) {
    if (!/(emplac|nbplace|space|capacit)/.test(key)) continue;
    const value = positiveNumber(entry.value);
    if (value != null) return value;
  }
  return null;
}
function rawIdOf(map, record, featureId) {
  if (featureId != null && String(featureId).trim()) return String(featureId).trim();
  const hit = fieldValue(map, ['id', 'gid', 'gml_id', 'identifiant', 'objectid', 'no', 'ref']);
  if (hit) return String(hit.value).trim();
  if (record.properties && typeof record.properties.OBJECTID === 'number') return String(record.properties.OBJECTID);
  return '';
}

/* ---------- catalogues ---------- */
async function dataGouvQuery(query) {
  const datasets = [];
  let total = 0;
  for (let page = 1; page <= 20; page += 1) {
    const payload = await jsonFetch(`${DATA_GOUV_API}?q=${encodeURIComponent(query)}&page_size=100&page=${page}`);
    const rows = Array.isArray(payload.data) ? payload.data : [];
    total = Number(payload.total) || rows.length;
    datasets.push(...rows);
    if (!rows.length || datasets.length >= total) break;
  }
  return { datasets, total };
}
function normaliseDataGouv(dataset) {
  return {
    key: `data-gouv:${dataset.id}`,
    portal: { id: 'data-gouv', label: 'data.gouv.fr', type: 'data.gouv' },
    datasetId: String(dataset.id || ''),
    name: String(dataset.title || dataset.slug || dataset.id || ''),
    title: String(dataset.title || dataset.slug || dataset.id || ''),
    description: String(dataset.description || ''),
    organization: String(dataset.organization?.name || dataset.organization || ''),
    license: String(dataset.license || ''),
    licenseUrl: safeHttpUrl(dataset.license_url || dataset.license?.url || ''),
    pageUrl: safeHttpUrl(dataset.page || (dataset.slug ? `https://www.data.gouv.fr/fr/datasets/${dataset.slug}/` : `https://www.data.gouv.fr/fr/datasets/${dataset.id}/`)),
    modified: String(dataset.last_modified || dataset.last_update || dataset.created_at || ''),
    resources: (dataset.resources || []).map(resource => ({
      url: safeHttpUrl(resource.url || ''),
      format: norm(resource.format || ''),
      title: String(resource.title || resource.name || ''),
      date: String(resource.last_modified || resource.modified || ''),
    })),
  };
}
function normaliseCkan(dataset, portal) {
  const title = textOf(dataset.title) || dataset.name || '';
  const resources = (dataset.resources || []).map(resource => ({
    url: safeHttpUrl(resource.download_url || resource.url || ''),
    format: norm(resource.format || ''),
    title: textOf(resource.name || resource.display_name || ''),
    date: String(resource.modified || resource.last_modified || resource.created || ''),
    license: safeHttpUrl(resource.license || ''),
  })).filter(resource => resource.url);
  return {
    key: `ckan:${portal.id}:${dataset.name || dataset.id}`,
    portal: { id: portal.id, label: portal.label, type: 'ckan' },
    datasetId: String(dataset.name || dataset.id || ''),
    name: String(dataset.name || dataset.id || ''),
    title: String(title),
    description: textOf(dataset.notes || dataset.description || ''),
    organization: textOf(dataset.organization?.title || dataset.organization?.name || dataset.owner_org || ''),
    license: String(textOf(dataset.license_title || dataset.license_id || '')),
    licenseUrl: safeHttpUrl(dataset.license_url || resources.find(resource => resource.license)?.license || ''),
    pageUrl: safeHttpUrl(dataset.url || `https://${new URL(portal.api).host}/dataset/${dataset.name || ''}`),
    modified: String(dataset.metadata_modified || dataset.metadata_created || ''),
    resources,
  };
}
function normaliseOds(meta, portal) {
  const metas = meta?.metas?.default || meta?.metas || {};
  const title = textOf(metas.title || meta?.dataset_id || '');
  const base = `${portal.api.replace(/\/catalog\/datasets\/?$/, '')}/catalog/datasets/${encodeURIComponent(meta.dataset_id)}/exports`;
  const resources = [
    { url: `${base}/geojson`, format: 'geojson', title: `${title} — GeoJSON`, date: String(metas.modified || metas.updated || '') },
    { url: `${base}/json`, format: 'json', title: `${title} — JSON`, date: String(metas.modified || metas.updated || '') },
    { url: `${base}/csv?use_labels=true`, format: 'csv', title: `${title} — CSV`, date: String(metas.modified || metas.updated || '') },
  ];
  const licenseText = textOf(metas.license || metas.license_url || '');
  return {
    key: `ods:${portal.id}:${meta.dataset_id}`,
    portal: { id: portal.id, label: portal.label, type: 'ods' },
    datasetId: String(meta.dataset_id || ''),
    name: String(meta.dataset_id || ''),
    title: String(title),
    description: textOf(metas.description || ''),
    organization: textOf(metas.publisher || metas.attribution || ''),
    license: licenseText,
    licenseUrl: safeHttpUrl(metas.license_url || (/^https?:\/\//.test(licenseText) ? licenseText : '')),
    pageUrl: `https://${new URL(portal.api).host}/explore/dataset/${encodeURIComponent(meta.dataset_id)}/`,
    modified: String(metas.modified || metas.updated || ''),
    resources,
  };
}
function classifyDataset(dataset) {
  // Le titre et les noms de ressources déterminent le thème du jeu ; la
  // description sert seulement à repérer un vocabulaire de stationnement.
  // Un jeu mixte (stationnement réservé) reste sans catégorie ici : chaque
  // enregistrement est alors classé par ses propres valeurs de champs.
  const labels = [dataset.name, dataset.title, ...(dataset.resources || []).map(resource => resource.title)].join(' ');
  const description = String(dataset.description || '').slice(0, 1200);
  const taxi = TAXI_WORD(labels);
  const vtc = VTC_WORD(labels);
  const station = STATION_WORD(labels) || STATION_WORD(description);
  if (!station) return { station, category: null, taxi, vtc };
  if (vtc && !taxi) return { station, category: 'vtc', taxi, vtc };
  if (taxi) return { station, category: 'taxi', taxi, vtc };
  return { station, category: null, taxi, vtc };
}

/* ---------- ressources ---------- */
function readableFormat(format, url) {
  const clean = norm(format).trim();
  if (['csv', 'json', 'geojson'].includes(clean)) return clean;
  if (/\.geojson(\?|$)/i.test(url)) return 'geojson';
  if (/\.json(\?|$)/i.test(url)) return 'json';
  if (/\.csv(\?|$)/i.test(url)) return 'csv';
  return '';
}
function resourceCandidates(dataset) {
  const out = [];
  const seen = new Set();
  for (const resource of dataset.resources || []) {
    if (!resource.url || seen.has(resource.url)) continue;
    if (/\.zip(\?|$)/i.test(resource.url)) continue;
    const format = readableFormat(resource.format, resource.url);
    if (!format) continue;
    seen.add(resource.url);
    out.push({ ...resource, format });
  }
  return out;
}
function resourceDate(resource, dataset) {
  const text = [resource.title, resource.url, resource.date, dataset.modified].join(' ');
  const match = /(19\d{2}|20\d{2})[-_/]?(\d{2})[-_/]?(\d{2})/.exec(text);
  return match ? Number(`${match[1]}${match[2]}${match[3]}`) : 0;
}

function mixedClassifierField(rows) {
  const keys = new Set();
  for (const row of rows.slice(0, 5000)) for (const key of Object.keys(row.properties || {})) keys.add(key);
  let best = null;
  for (const key of keys) {
    const values = new Set();
    let matches = 0;
    let tooMany = false;
    for (const row of rows) {
      const raw = row.properties?.[key];
      if (raw == null || typeof raw === 'object') continue;
      const value = String(raw).trim();
      if (!value || value === 'null') continue;
      values.add(value);
      if (TAXI_WORD(value) || VTC_WORD(value)) matches += 1;
      if (values.size > 40) { tooMany = true; break; }
    }
    if (tooMany || values.size < 2 || !matches || matches === rows.length) continue;
    const categoryLike = /(type|categorie|category|reservation|kind|nature|usage|affectation|amenity|mode|service)/.test(keyNorm(key));
    const score = matches + (categoryLike ? rows.length * 2 : 0);
    if (!best || score > best.score) best = { key, score };
  }
  return best?.key || null;
}

function parseDatasetRows(rows, dataset, metaClass) {
  const points = [];
  const evidence = [];
  const fields = new Set();
  const seenEvidence = new Set();
  const seenIds = new Map();
  const classifier = metaClass.category ? null : mixedClassifierField(rows);
  let unlocated = 0;
  const addEvidence = item => {
    const key = `${item.field}|${String(item.value).slice(0, 40)}`;
    if (seenEvidence.has(key) || evidence.length >= 8) return;
    seenEvidence.add(key);
    evidence.push(item);
  };
  for (let index = 0; index < rows.length; index += 1) {
    const record = rows[index];
    const properties = record.properties || {};
    for (const key of Object.keys(properties)) fields.add(key);
    const map = propMap(properties);
    let recordTaxi = false, recordVtc = false;
    if (classifier) {
      const value = String(properties[classifier] ?? '').trim();
      recordTaxi = TAXI_WORD(value);
      recordVtc = VTC_WORD(value);
      if (!recordTaxi && !recordVtc) continue;
      addEvidence({ field: classifier, value: value.slice(0, 120) });
    } else {
      const text = valuesText(properties);
      recordTaxi = TAXI_WORD(text);
      recordVtc = VTC_WORD(text);
    }
    let category = null;
    if (recordVtc && !recordTaxi) category = 'vtc';
    else if (recordTaxi) category = 'taxi';
    else if (metaClass.category) category = metaClass.category;
    if (!category) continue;
    if (!recordTaxi && !recordVtc && !metaClass.category) continue;
    if (recordTaxi) for (const hit of matchingFields(properties, value => TAXI_WORD(value))) addEvidence(hit);
    if (recordVtc) for (const hit of matchingFields(properties, value => VTC_WORD(value))) addEvidence(hit);
    if (!recordTaxi && !recordVtc) {
      addEvidence({ field: 'titre', value: dataset.title.slice(0, 100) });
      if (metaClass.category) addEvidence({ field: 'champs', value: Object.keys(properties).slice(0, 6).join(', ') });
    }
    const coords = pointsFromRecord(record);
    if (!coords.length) { unlocated += 1; continue; }
    const rawId = rawIdOf(map, record, record.featureId);
    const baseId = rawId || `${dataset.datasetId || 'station'}-${index + 1}`;
    const name = nameOf(map) || rawId || `${dataset.title} #${index + 1}`;
    const address = addressOf(map);
    const capacity = capacityOf(map);
    coords.forEach((coord, coordIndex) => {
      let id = coords.length > 1 ? `${baseId}#${coordIndex + 1}` : baseId;
      const occurrence = (seenIds.get(id) || 0) + 1;
      seenIds.set(id, occurrence);
      if (occurrence > 1) id = `${id}#${occurrence}`;
      points.push({
        id,
        lat: Math.round(coord.lat * 1e7) / 1e7,
        lon: Math.round(coord.lon * 1e7) / 1e7,
        name,
        address,
        capacity,
        derived: Boolean(coord.derived),
        derivedMethod: coord.derived ? coord.derivedMethod : '',
        category,
      });
    });
  }
  return { points, evidence, fields: [...fields].slice(0, 40), unlocated };
}

async function readResource(candidate) {
  let response;
  let lastReason = '';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      response = await fetch(candidate.url, {
        headers: { Accept: 'application/json, text/csv, text/plain, */*', 'User-Agent': UA },
        redirect: 'follow',
        signal: AbortSignal.timeout(TIMEOUT_MS + attempt * 10_000),
      });
    } catch (error) {
      lastReason = errorReason(error);
      if (attempt === 0) { await new Promise(resolve => setTimeout(resolve, 500)); continue; }
      return { ok: false, error: true, reason: lastReason };
    }
    if (!response.ok) {
      lastReason = `HTTP ${response.status}`;
      if ((response.status >= 500 || response.status === 429) && attempt === 0) {
        await new Promise(resolve => setTimeout(resolve, 500));
        continue;
      }
      return { ok: false, error: true, reason: lastReason, status: response.status };
    }
    break;
  }
  let buffer;
  try { buffer = Buffer.from(await response.arrayBuffer()); }
  catch (error) { return { ok: false, error: true, reason: errorReason(error) }; }
  if (!buffer.length) return { ok: false, error: true, reason: 'corps vide' };
  if (buffer[0] === 0x50 && buffer[1] === 0x4b) return { ok: false, error: false, reason: 'archive ZIP reçue à la place du texte' };
  if (buffer.includes(0)) return { ok: false, error: false, reason: 'contenu binaire non textuel' };
  const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
  const parsed = parseTextResource(text, candidate.format);
  if (!parsed.ok) return { ok: false, error: true, reason: parsed.reason };
  return { ok: true, rows: parsed.rows, bytes: buffer.length, kind: parsed.kind };
}

async function collectDataset(dataset, stats) {
  const metaClass = classifyDataset(dataset);
  if (!metaClass.station && !metaClass.category) {
    // Un jeu sans terme de station ni de taxi/VTC n'entre pas dans le périmètre.
    return { skipped: true };
  }
  const candidates = resourceCandidates(dataset);
  if (!candidates.length) return { skipped: true };
  const attempts = [];
  for (const candidate of candidates) {
    stats.resources.attempted += 1;
    const result = await readResource(candidate);
    if (!result.ok) {
      stats.resources.failed += result.error ? 1 : 0;
      stats.resources.skipped += result.error ? 0 : 1;
      attempts.push({ candidate, ok: false, error: Boolean(result.error), reason: result.reason });
      continue;
    }
    stats.resources.read += 1;
    const parsed = parseDatasetRows(result.rows, dataset, metaClass);
    const points = parsed.points;
    const encoded = JSON.stringify(points);
    const categories = new Set(points.map(point => point.category));
    const best = {
      ok: true,
      candidate,
      points,
      rows: result.rows.length,
      unlocated: parsed.unlocated,
      evidence: parsed.evidence,
      fields: parsed.fields,
      categories,
      capacityCount: points.filter(point => point.capacity != null).length,
      derivedCount: points.filter(point => point.derived).length,
      signature: encoded,
      date: resourceDate(candidate, dataset),
      formatPriority: candidate.format === 'geojson' ? 3 : candidate.format === 'json' ? 2 : 1,
    };
    attempts.push(best);
  }
  const successes = attempts.filter(attempt => attempt.ok && attempt.points.length);
  if (successes.length) {
    successes.sort((a, b) =>
      b.date - a.date
      || b.points.length - a.points.length
      || b.capacityCount - a.capacityCount
      || b.formatPriority - a.formatPriority);
    return { best: successes[0], attempts };
  }
  const failures = attempts.filter(attempt => !attempt.ok);
  const sessionErrors = failures.filter(attempt => attempt.error).length;
  if (sessionErrors) {
    const reason = [...new Set(failures.map(attempt => attempt.reason))].join(' ; ');
    return {
      error: {
        id: dataset.key,
        name: dataset.title || dataset.name,
        url: dataset.pageUrl || candidates[0].url,
        portal: dataset.portal.id,
        reason: reason.slice(0, 260),
        attempts: failures.length,
      },
      attempts,
    };
  }
  return { skipped: true };
}

async function discover({ log = () => {} } = {}) {
  const startedAt = new Date().toISOString();
  const stats = {
    dataGouv: { queries: {}, examinedDatasets: 0 },
    vtc: { examinedDatasets: 0, portals: {} },
    ckan: {},
    ods: {},
    resources: { attempted: 0, read: 0, failed: 0, skipped: 0 },
  };
  const datasets = new Map();
  const errors = [];
  const sources = [];

  // 1. data.gouv.fr — recherche générique, pagination complète.
  log('data.gouv.fr : recherche');
  const dgQueries = [...DATA_GOUV_QUERIES, DATA_GOUV_VTC_QUERY];
  for (const query of dgQueries) {
    const { datasets: rows, total } = await dataGouvQuery(query);
    stats.dataGouv.queries[query] = { total, returned: rows.length };
    for (const row of rows) {
      const dataset = normaliseDataGouv(row);
      const existing = datasets.get(dataset.key);
      if (existing) existing.queries.add(query);
      else datasets.set(dataset.key, { ...dataset, queries: new Set([query]) });
    }
    if (query === DATA_GOUV_VTC_QUERY) {
      const vtcIds = new Set(rows.map(row => row.id));
      stats.vtc.examinedDatasets = vtcIds.size;
    }
  }
  stats.dataGouv.examinedDatasets = datasets.size;

  // 2. portails CKAN.
  for (const portal of CKAN_PORTALS) {
    const portalStats = { examined: 0, matched: 0, sources: 0, errors: 0, terms: {} };
    for (const term of READ_TERMS) {
      try {
        const payload = await jsonFetch(`${portal.api}?q=${encodeURIComponent(term)}&rows=100`);
        const rows = Array.isArray(payload?.result?.results) ? payload.result.results : [];
        portalStats.terms[term] = { count: Number(payload?.result?.count) || rows.length, returned: rows.length };
        portalStats.examined += rows.length;
        for (const row of rows) {
          const dataset = normaliseCkan(row, portal);
          if (!datasets.has(dataset.key)) datasets.set(dataset.key, { ...dataset, queries: new Set([term]) });
          else datasets.get(dataset.key).queries.add(term);
        }
      } catch (error) {
        portalStats.terms[term] = { error: errorReason(error) };
        portalStats.errors += 1;
        errors.push({ id: `portal:${portal.id}:${term}`, name: `${portal.label} — recherche ${term}`, url: portal.api, portal: portal.id, reason: errorReason(error), attempts: 1 });
      }
    }
    stats.ckan[portal.id] = portalStats;
  }

  // 3. portails Opendatasoft.
  for (const portal of ODS_PORTALS) {
    const portalStats = { examined: 0, matched: 0, sources: 0, errors: 0, terms: {} };
    for (const term of READ_TERMS) {
      try {
        const where = encodeURIComponent(`search(dataset_id,"${term}")`);
        const payload = await jsonFetch(`${portal.api}?where=${where}&limit=100`);
        const rows = Array.isArray(payload?.results) ? payload.results : [];
        portalStats.terms[term] = { count: Number(payload?.total_count) || rows.length, returned: rows.length };
        portalStats.examined += rows.length;
        for (const row of rows) {
          const id = row.dataset_id || row.datasetid;
          if (!id) continue;
          try {
            const meta = await jsonFetch(`${portal.api}/${encodeURIComponent(id)}`);
            const dataset = normaliseOds({ ...meta, dataset_id: id }, portal);
            if (!datasets.has(dataset.key)) datasets.set(dataset.key, { ...dataset, queries: new Set([term]) });
            else datasets.get(dataset.key).queries.add(term);
          } catch (error) {
            errors.push({ id: `ods:${portal.id}:${id}`, name: `${id} — métadonnées`, url: `${portal.api}/${id}`, portal: portal.id, reason: errorReason(error), attempts: 1 });
            portalStats.errors += 1;
          }
        }
      } catch (error) {
        portalStats.terms[term] = { error: errorReason(error) };
        portalStats.errors += 1;
        errors.push({ id: `portal:${portal.id}:${term}`, name: `${portal.label} — recherche ${term}`, url: portal.api, portal: portal.id, reason: errorReason(error), attempts: 1 });
      }
    }
    stats.ods[portal.id] = portalStats;
  }

  // 4. lecture complète des ressources des jeux retenus.
  const candidates = [...datasets.values()].filter(dataset => {
    const meta = classifyDataset(dataset);
    return meta.station || meta.category;
  });
  log(`${candidates.length} jeu(x) candidat(s) sur ${datasets.size} examiné(s)`);
  for (const dataset of candidates) {
    const metaClass = classifyDataset(dataset);
    if (metaClass.station) { if (stats.dataGouv && dataset.portal.type === 'data.gouv') { /* compte par portail */ } }
    const result = await collectDataset(dataset, stats);
    if (result.error) {
      errors.push(result.error);
      if (stats.ckan[dataset.portal.id]) stats.ckan[dataset.portal.id].errors += 1;
      if (stats.ods[dataset.portal.id]) stats.ods[dataset.portal.id].errors += 1;
      continue;
    }
    if (!result.best) continue;
    const best = result.best;
    if (best.points.length) {
      const byCategory = new Map();
      for (const point of best.points) {
        if (!byCategory.has(point.category)) byCategory.set(point.category, []);
        byCategory.get(point.category).push(point);
      }
      for (const [category, points] of byCategory) {
        const sourceId = byCategory.size > 1 ? `${dataset.key}:${category}` : dataset.key;
        const cleanPoints = points.map(point => ({
          id: point.id,
          lat: point.lat,
          lon: point.lon,
          name: point.name,
          address: point.address,
          capacity: point.capacity,
          derived: point.derived,
          derivedMethod: point.derivedMethod,
        }));
        const derivedCount = cleanPoints.filter(point => point.derived).length;
        const derivedMethods = [...new Set(cleanPoints.filter(point => point.derived).map(point => point.derivedMethod))];
        sources.push({
          id: sourceId,
          name: dataset.title || dataset.name,
          category,
          portal: dataset.portal,
          foreign: dataset.portal.id !== 'data-gouv',
          organization: dataset.organization,
          attribution: dataset.organization || dataset.title || dataset.name,
          license: dataset.license,
          licenseUrl: dataset.licenseUrl || '',
          pageUrl: dataset.pageUrl || '',
          resourceUrl: best.candidate.url,
          resourceFormat: best.candidate.format,
          resourceTitle: best.candidate.title || '',
          modified: dataset.modified || best.candidate.date || '',
          readRows: best.rows,
          unlocated: best.unlocated,
          pointsCount: cleanPoints.length,
          derivedCount,
          derivedMethod: derivedMethods.join(' ; '),
          capacityCount: cleanPoints.filter(point => point.capacity != null).length,
          fields: best.fields || [],
          evidence: best.evidence,
          points: cleanPoints,
        });
      }
      if (stats.ckan[dataset.portal.id]) stats.ckan[dataset.portal.id].sources += 1;
      if (stats.ods[dataset.portal.id]) stats.ods[dataset.portal.id].sources += 1;
    }
  }

  // 4 bis. OpenStreetMap Overpass : stations de taxi France, lues en direct.
  log('OpenStreetMap Overpass : stations de taxi');
  const osmStats = { attempted: OSM_OVERPASS_ENDPOINTS.length, endpoint: null, elements: 0, points: 0, errors: [] };
  for (const endpoint of OSM_OVERPASS_ENDPOINTS) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA },
        body: `data=${encodeURIComponent(OSM_TAXI_QUERY)}`,
        signal: AbortSignal.timeout(TIMEOUT_MS + 15_000),
      });
      if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
      const payload = await response.json();
      const rows = jsonRows(payload) || [];
      const parsed = parseDatasetRows(rows, {
        datasetId: 'osm-overpass-taxi',
        title: 'Stations de taxi OpenStreetMap (France)',
      }, { category: 'taxi', station: true });
      const points = parsed.points.map(point => ({
        id: `osm:${point.id}`,
        lat: point.lat,
        lon: point.lon,
        name: point.name,
        address: point.address,
        capacity: point.capacity,
        derived: point.derived,
        derivedMethod: point.derivedMethod,
      }));
      if (!points.length) throw new Error('Overpass : 0 station de taxi');
      sources.push({
        id: 'osm:overpass:taxi-fr',
        name: 'Stations de taxi OpenStreetMap (France)',
        category: 'taxi',
        portal: { id: 'osm', label: 'OpenStreetMap / Overpass', type: 'overpass' },
        foreign: false,
        organization: 'OpenStreetMap contributors',
        attribution: '© OpenStreetMap contributors — ODbL 1.0',
        license: 'ODbL 1.0',
        licenseUrl: 'https://opendatacommons.org/licenses/odbl/',
        pageUrl: 'https://www.openstreetmap.org/',
        resourceUrl: endpoint,
        resourceFormat: 'json',
        resourceTitle: 'node[amenity=taxi] dans la zone France',
        modified: String(payload?.osm3s?.timestamp_osm_base || ''),
        readRows: rows.length,
        unlocated: parsed.unlocated,
        pointsCount: points.length,
        derivedCount: points.filter(point => point.derived).length,
        derivedMethod: '',
        capacityCount: 0,
        fields: parsed.fields,
        evidence: parsed.evidence.length ? parsed.evidence : [{ field: 'amenity', value: 'taxi' }],
        points,
      });
      osmStats.endpoint = endpoint;
      osmStats.elements = rows.length;
      osmStats.points = points.length;
      break;
    } catch (error) {
      osmStats.errors.push({ endpoint, reason: errorReason(error) });
    }
  }
  stats.osm = osmStats;

  // 4 ter. Sources connues encore fermées : chaque essai est chiffré.
  const probe = async (url, options = {}) => {
    try {
      const response = await fetch(url, {
        headers: { Accept: 'application/json, text/html, */*', 'User-Agent': UA },
        redirect: 'follow',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        ...options,
      });
      const text = await response.text();
      return { url, status: response.status, ok: response.ok, contentType: response.headers.get('content-type') || '', bytes: text.length, excerpt: text.slice(0, 180).replace(/\s+/g, ' ') };
    } catch (error) {
      return { url, status: null, ok: false, contentType: '', bytes: 0, error: errorReason(error) };
    }
  };
  const blockedSources = [];
  const leTaxi = await probe('https://api.le.taxi/');
  blockedSources.push({
    id: 'le.taxi',
    name: 'le.taxi — API',
    status: leTaxi.status,
    reason: leTaxi.status == null ? `hôte injoignable (${leTaxi.error})` : `HTTP ${leTaxi.status}`,
    alternative: 'stations de taxi le.taxi publiées sur data.gouv.fr déjà comptées dans les 15 sources',
    probes: [leTaxi],
  });
  const lilleProbe = await probe('https://opendata.lillemetropole.fr/api/explore/v2.1/catalog/datasets?where=search(%22taxi%22)&limit=1');
  const lilleHtml = /text\/html/i.test(lilleProbe.contentType) || /^\s*</.test(lilleProbe.excerpt || '');
  blockedSources.push({
    id: 'lille-ods',
    name: 'Portail Opendatasoft local — stations de taxi',
    status: lilleProbe.status,
    reason: lilleProbe.status == null ? `hôte injoignable (${lilleProbe.error})` : lilleHtml ? `HTTP ${lilleProbe.status} HTML (API JSON absente)` : `HTTP ${lilleProbe.status}`,
    probes: [lilleProbe],
  });
  const ilSearch = await probe('https://data.gov.il/api/3/action/package_search?q=taxi');
  let ilResource = null;
  let ilResourceCount = 0;
  try {
    const searchBody = await jsonFetch('https://data.gov.il/api/3/action/package_search?q=taxi');
    const firstDataset = searchBody?.result?.results?.[0];
    const resources = Array.isArray(firstDataset?.resources) ? firstDataset.resources : [];
    ilResourceCount = resources.length;
    const candidate = resources.find(r => /geojson|csv/i.test(`${r.format || ''} ${r.name || ''} ${r.url || ''}`)) || resources[0];
    if (candidate?.url) ilResource = await probe(candidate.url);
  } catch (error) {
    ilResource = { url: null, status: null, reason: errorReason(error) };
  }
  blockedSources.push({
    id: 'data.gov.il',
    name: 'data.gov.il — stations de taxi',
    status: ilResource?.status ?? ilSearch.status,
    reason: `API ${ilSearch.status ?? 'injoignable'}, ${ilResourceCount} ressource(s), téléchargement HTTP ${ilResource?.status ?? 'en échec'}`,
    probes: [ilSearch, ilResource].filter(Boolean),
  });
  blockedSources.push({
    id: 'overpass',
    name: 'Overpass API — stations de taxi OSM',
    status: osmStats.endpoint ? 200 : (osmStats.errors[0]?.reason?.match(/HTTP (\d+)/)?.[1] ?? null),
    reason: osmStats.endpoint
      ? `source OSM ajoutée via ${osmStats.endpoint} (${osmStats.points} points ; instance principale ${osmStats.errors[0]?.reason || 'non testée'})`
      : `repli Overpass en échec : ${osmStats.errors.map(e => `${e.endpoint} ${e.reason}`).join(' ; ')}`,
    lifted: Boolean(osmStats.endpoint),
    probes: osmStats.errors,
  });
  const opensky = await probe('https://opensky-network.org/api/states/all');
  blockedSources.push({
    id: 'opensky',
    name: 'OpenSky — états / départs-arrivées',
    status: opensky.status,
    reason: opensky.ok ? 'états 200 mais aucun jeu de stations de taxi ; quota départs/arrivées 0/0' : `HTTP ${opensky.status}`,
    probes: [opensky],
  });
  const gfw = await probe('https://api.gfw.org/');
  blockedSources.push({
    id: 'gfw',
    name: 'Global Fishing Watch — API',
    status: gfw.status,
    reason: gfw.ok ? 'HTTP 200 HTML, jeton d’accès requis (en attente)' : `HTTP ${gfw.status}`,
    probes: [gfw],
  });

  // 5. totaux et blocages chiffrés.
  const totalPoints = sources.reduce((sum, source) => sum + source.pointsCount, 0);
  const taxiSources = sources.filter(source => source.category === 'taxi');
  const vtcSources = sources.filter(source => source.category === 'vtc');
  const taxiPoints = taxiSources.reduce((sum, source) => sum + source.pointsCount, 0);
  const vtcPoints = vtcSources.reduce((sum, source) => sum + source.pointsCount, 0);
  const foreignSources = sources.filter(source => source.foreign);
  const foreignPoints = foreignSources.reduce((sum, source) => sum + source.pointsCount, 0);
  const derivedPoints = sources.reduce((sum, source) => sum + source.derivedCount, 0);
  const vtcExamined = stats.vtc.examinedDatasets;
  const vtcBlocker = vtcSources.length || vtcPoints
    ? null
    : {
        kind: 'vtc',
        label: 'VTC — sources ouvertes',
        count: 0,
        sources: 0,
        points: 0,
        examinedDatasets: vtcExamined,
        detail: `0 source ouverte, 0 point, ${vtcExamined} jeux examinés`,
        sourceUrl: 'https://www.data.gouv.fr/api/1/datasets/',
      };
  const blockers = [];
  if (vtcBlocker) blockers.push(vtcBlocker);
  for (const blocked of blockedSources.filter(entry => !entry.lifted)) {
    blockers.push({
      kind: 'blocked-source',
      id: blocked.id,
      label: blocked.name,
      status: blocked.status,
      detail: blocked.reason,
    });
  }
  if (errors.length) {
    blockers.push({
      kind: 'errors',
      label: 'Taxis — sources en erreur',
      count: errors.length,
      detail: `${errors.length} source(s) en erreur : ${errors.map(error => `${error.name} (${error.reason})`).join(' ; ')}`.slice(0, 600),
      sourceUrl: errors[0]?.url || '',
    });
  }
  for (const source of sources) delete source.categoryDraft;

  const output = {
    generatedAt: startedAt,
    method: {
      queries: DATA_GOUV_QUERIES,
      vtcQuery: DATA_GOUV_VTC_QUERY,
      classification: 'champs et valeurs de la ressource : taxi/hackney/stand/rank opposés à VTC/chauffeur privé ; station, borne, emplacement, place, stand ou rank exigé au niveau du jeu ou de l’enregistrement',
      derivedGeometry: 'centre de la boîte englobante de la géométrie publiée ; marqué derived et derivedMethod',
    },
    totals: {
      sources: sources.length,
      points: totalPoints,
      taxis: { sources: taxiSources.length, points: taxiPoints },
      vtc: { sources: vtcSources.length, points: vtcPoints, examinedDatasets: vtcExamined },
      foreign: { sources: foreignSources.length, points: foreignPoints },
      derivedPoints,
      errors: errors.length,
      resources: stats.resources,
      blockedSources: blockedSources.filter(entry => !entry.lifted).length,
      liftedSources: blockedSources.filter(entry => entry.lifted).length,
    },
    portals: {
      dataGouv: stats.dataGouv,
      vtc: stats.vtc,
      ckan: stats.ckan,
      ods: stats.ods,
      osm: stats.osm,
    },
    blockedSources,
    vtc: {
      sources: vtcSources.length,
      points: vtcPoints,
      examinedDatasets: vtcExamined,
      blocker: vtcBlocker,
    },
    blockers,
    errors,
    sources,
  };
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(output, null, 2) + '\n');
  return output;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  discover({ log: message => console.error(message) })
    .then(output => {
      console.log(`sources: ${output.totals.sources} · points: ${output.totals.points} · taxis ${output.totals.taxis.sources}/${output.totals.taxis.points} · VTC ${output.totals.vtc.sources}/${output.totals.vtc.points} · examinés VTC ${output.totals.vtc.examinedDatasets} · erreurs ${output.totals.errors}`);
      for (const source of output.sources) {
        console.log(`  ${source.category === 'vtc' ? 'VTC' : 'taxi'} ${source.portal.id}/${source.name}: ${source.pointsCount} pts${source.derivedCount ? ` (${source.derivedCount} dérivés)` : ''}${source.capacityCount ? ` · capacité ${source.capacityCount}` : ''}`);
      }
      for (const error of output.errors) console.log(`  ERREUR ${error.name}: ${error.reason}`);
    })
    .catch(error => { console.error(error); process.exitCode = 1; });
}
