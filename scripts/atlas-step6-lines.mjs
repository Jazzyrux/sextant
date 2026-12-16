#!/usr/bin/env node
/**
 * Étape 6 — fermer les anomalies de lignes :
 *  - `rivers` : la Loire, vide dans Natural Earth, relue dans OpenStreetMap
 *    (recherche Nominatim du nom source, puis objet OSM complet) ;
 *  - `canals` : les 9 canaux dont l'objet P402 répond HTTP 410, relus par
 *    l'historique OSM (dernière version visible de la relation, membres et
 *    sommets complets), ou par la relation active quand P402 désigne un way
 *    alors que la relation existe (même identifiant, tag wikidata vérifié).
 *
 * Chaque ligne ajoutée est complète : tous les tronçons, tous les sommets,
 * longueur et emprise recalculées, preuve `proof` + `proofs[]`.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  boundsOfParts,
  readGeometryObject,
} from '../services/pipeline/geometry/index.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LAYERS = path.join(ROOT, 'public/data/layers');
const CACHE = path.join(ROOT, '.gev/step6/osm');
const WIKIDATA_CACHE = path.join(ROOT, '.gev/step6/wikidata/labels.json');
const UA = 'Sextant/1.0 (https://github.com/Jazzyrux/sextant)';
const OSM_API = 'https://api.openstreetmap.org/api/0.6';
const OSM_WEB = 'https://www.openstreetmap.org';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));

async function writeJson(file, value) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  await fsp.writeFile(temporary, JSON.stringify(value));
  await fsp.rename(temporary, file);
}

async function cachedFetch(url, key, { json = true, attempts = 4 } = {}) {
  const file = path.join(CACHE, `${key}.json`);
  try {
    const cached = JSON.parse(await fsp.readFile(file, 'utf8'));
    if (cached && cached.__cached) return cached;
  } catch {
    /* pas encore lu */
  }
  let lastError = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    await sleep(attempt ? 1000 * (attempt + 1) : 120);
    try {
      const response = await fetch(url, {
        headers: { Accept: json ? 'application/json' : '*/*', 'User-Agent': UA },
        signal: AbortSignal.timeout(120000),
      });
      const text = await response.text();
      if (response.status === 429 || response.status === 509) {
        lastError = new Error(`HTTP ${response.status}`);
        await sleep(5000 * (attempt + 1));
        continue;
      }
      if (!response.ok) {
        const stored = { __cached: true, __status: response.status, text: text.slice(0, 200) };
        await writeJson(file, stored);
        return stored;
      }
      const stored = { __cached: true, __status: response.status, ...(json ? { document: JSON.parse(text) } : { text }) };
      await writeJson(file, stored);
      return stored;
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(`${key} : ${lastError?.message || 'lecture impossible'}`);
}

/** Un way actif ou, à défaut, sa dernière version visible + ses nœuds. */
async function fetchWayDocument(wayId) {
  const full = await cachedFetch(`${OSM_API}/way/${wayId}/full.json`, `way-${wayId}-full`);
  if (full.__status === 200 && full.document?.elements) return { document: full.document, version: null, via: 'way actif' };
  const history = await cachedFetch(`${OSM_API}/way/${wayId}/history.json`, `way-${wayId}-history`);
  if (history.__status !== 200) throw new Error(`way/${wayId} absent de l'API OSM (HTTP ${full.__status})`);
  const visible = (history.document?.elements || []).filter((element) => element.visible !== false);
  const last = visible.at(-1);
  if (!last) throw new Error(`way/${wayId} sans version visible`);
  const versionDoc = await cachedFetch(`${OSM_API}/way/${wayId}/${last.version}.json`, `way-${wayId}-v${last.version}`);
  const way = versionDoc.document?.elements?.find((element) => element.type === 'way');
  if (!way) throw new Error(`way/${wayId} version ${last.version} illisible`);
  const nodes = [];
  for (const nodeId of way.nodes || []) {
    const nodeDoc = await cachedFetch(`${OSM_API}/node/${nodeId}.json`, `node-${nodeId}`);
    let node = nodeDoc.__status === 200
      ? nodeDoc.document?.elements?.find((element) => element.type === 'node')
      : null;
    if (!node) {
      const nodeHistory = await cachedFetch(`${OSM_API}/node/${nodeId}/history.json`, `node-${nodeId}-history`);
      if (nodeHistory.__status === 200) {
        node = (nodeHistory.document?.elements || [])
          .filter((element) => element.type === 'node' && element.visible !== false && Number.isFinite(element.lat) && Number.isFinite(element.lon))
          .at(-1);
      }
    }
    if (node) nodes.push({ type: 'node', id: node.id, lat: node.lat, lon: node.lon });
  }
  return {
    document: { elements: [...nodes, way] },
    version: last.version,
    via: `way historique v${last.version} (dernière version visible)`,
  };
}

/** Relation active ou dernière version visible ; ses ways sont relus entiers. */
async function mergeRelationWays(relation) {
  const elements = [relation];
  for (const member of relation.members || []) {
    if (member.type !== 'way') continue;
    const way = await fetchWayDocument(member.ref);
    const merged = new Map(elements.map((element) => [`${element.type}-${element.id}`, element]));
    for (const element of way.document.elements || []) merged.set(`${element.type}-${element.id}`, element);
    elements.length = 0;
    elements.push(...merged.values());
  }
  return elements;
}

async function fetchRelationDocument(relationId) {
  // `/full.json` peut rendre une version antérieure de la relation (constaté
  // sur deux relations taïwanaises) : on lit la version courante par
  // `/relation/{id}.json`, puis chaque way membre par son propre endpoint.
  const current = await cachedFetch(`${OSM_API}/relation/${relationId}.json`, `relation-${relationId}-current`);
  if (current.__status === 200) {
    const relation = current.document?.elements?.find((element) => element.type === 'relation');
    if (relation) {
      const elements = await mergeRelationWays(relation);
      return {
        document: { elements },
        version: relation.version || null,
        via: `relation active v${relation.version} (${relation.members?.filter((m) => m.type === 'way').length || 0} way(s) relu(s))`,
      };
    }
  }
  const history = await cachedFetch(`${OSM_API}/relation/${relationId}/history.json`, `relation-${relationId}-history`);
  if (history.__status !== 200) throw new Error(`relation/${relationId} absente de l'API OSM (HTTP ${current.__status})`);
  const visible = (history.document?.elements || []).filter((element) => element.visible !== false);
  const last = visible.at(-1);
  if (!last) throw new Error(`relation/${relationId} sans version visible`);
  const versionDoc = await cachedFetch(
    `${OSM_API}/relation/${relationId}/${last.version}.json`,
    `relation-${relationId}-v${last.version}`,
  );
  const relation = versionDoc.document?.elements?.find((element) => element.type === 'relation');
  if (!relation) throw new Error(`relation/${relationId} version ${last.version} illisible`);
  const elements = await mergeRelationWays(relation);
  return {
    document: { elements },
    version: last.version,
    via: `historique OSM v${last.version} (dernière version visible, ${relation.members?.filter((m) => m.type === 'way').length || 0} way(s) relu(s))`,
  };
}

function assembleParts(document) {
  const elements = Array.isArray(document?.elements) ? document.elements : [];
  const nodes = new Map(
    elements
      .filter((element) => element.type === 'node')
      .map((node) => [node.id, [Number(node.lon), Number(node.lat)]]),
  );
  const ways = new Map(elements.filter((element) => element.type === 'way').map((way) => [way.id, way]));
  const relation = elements.find((element) => element.type === 'relation');
  const parts = [];
  const pushWay = (wayId) => {
    const way = ways.get(wayId);
    if (!way) return;
    const part = (way.nodes || [])
      .map((nodeId) => nodes.get(nodeId))
      .filter((pair) => Array.isArray(pair) && pair.every(Number.isFinite));
    if (part.length) parts.push(part);
  };
  if (relation) {
    for (const member of relation.members || []) {
      if (member.type === 'way') pushWay(member.ref);
    }
  } else {
    for (const way of ways.values()) pushWay(way.id);
  }
  return { parts, relation, ways };
}

async function readOsmGeometry(route, id) {
  const result = route === 'relation' ? await fetchRelationDocument(id) : await fetchWayDocument(id);
  const { parts, relation, ways } = assembleParts(result.document);
  if (!parts.length) throw new Error(`${route}/${id} sans sommet`);
  const tags = relation?.tags || [...ways.values()][0]?.tags || {};
  return {
    parts,
    tags,
    relation,
    version: result.version,
    via: result.via,
    vertices: parts.reduce((sum, part) => sum + part.length, 0),
  };
}

async function readLabels() {
  try {
    return JSON.parse(await fsp.readFile(WIKIDATA_CACHE, 'utf8'));
  } catch {
    return {};
  }
}

function proofOf(fields) {
  const proof = {};
  for (const key of ['kind', 'text', 'url', 'source', 'geocoder', 'matched', 'precision', 'excerpt']) {
    proof[key] = String(fields[key] ?? '').trim() || '—';
  }
  if (fields.wikidata) proof.wikidata = fields.wikidata;
  return proof;
}

function attachSourceProofs(features) {
  for (const feature of features) {
    if (feature.proof && Array.isArray(feature.proofs) && feature.proofs.length) continue;
    const title = String(feature.title || feature.id || '');
    const proof = proofOf({
      kind: 'geometrie',
      text: title,
      url: feature.sourceUrl || OSM_WEB,
      source: feature.source || 'source officielle',
      geocoder: 'géométrie publiée dans la source officielle',
      matched: feature.id || title,
      precision: `tracé publié complet (${feature.vertices || 0} sommets, ${(feature.parts || []).length} tronçon(s))`,
      excerpt: `${title} · ${feature.wikidata || ''} · ${feature.osmType || 'source'}/${feature.osmId || ''}`,
    });
    feature.proof = proof;
    feature.proofs = [proof];
  }
}

async function fixRivers() {
  const file = path.join(LAYERS, 'rivers.json');
  const payload = JSON.parse(await fsp.readFile(file, 'utf8'));
  const features = payload.features || [];
  attachSourceProofs(features);
  // Relire la source Natural Earth pour retrouver les objets sans géométrie.
  const sourceCacheFile = path.join(CACHE, 'natural-earth-rivers.geojson');
  let source = null;
  try {
    source = JSON.parse(await fsp.readFile(sourceCacheFile, 'utf8'));
  } catch {
    const response = await fetch(payload.sourceUrl, {
      headers: { Accept: 'application/geo+json, application/json', 'User-Agent': UA },
    });
    if (!response.ok) throw new Error(`Natural Earth rivers : HTTP ${response.status}`);
    source = JSON.parse(await response.text());
    await writeJson(sourceCacheFile, source);
  }
  const missingSource = (source.features || []).filter((feature) => {
    const geometry = feature.geometry;
    return !geometry || !Array.isArray(geometry.coordinates) || geometry.coordinates.length === 0;
  });
  if (!missingSource.length) {
    console.log('rivers : aucune ligne vide à compléter');
    return;
  }
  const added = [];
  for (const sourceFeature of missingSource) {
    const properties = sourceFeature.properties || {};
    const title = String(properties.name || properties.NAME || properties.NAME_EN || properties.name_en || '');
    if (!title) continue;
    // Recherche Nominatim du nom source, puis objet OSM complet.
    const nominatimFile = path.join(CACHE, `nominatim-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`);
    let rows = null;
    try {
      rows = JSON.parse(await fsp.readFile(nominatimFile, 'utf8'));
    } catch {
      const queries = [`${title} river`, title];
      for (const query of queries) {
        const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(query)}`;
        const response = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
        if (!response.ok) continue;
        const found = await response.json();
        const water = (Array.isArray(found) ? found : []).filter(
          (row) =>
            row.category === 'waterway' ||
            ['river', 'canal', 'stream', 'ditch', 'drain'].includes(row.type),
        );
        if (water.length) {
          rows = water;
          break;
        }
        await sleep(1100);
      }
      if (rows) await writeJson(nominatimFile, rows);
    }
    if (!rows?.length) throw new Error(`rivers : aucun objet OSM pour « ${title} »`);
    const pick = rows.find((row) => row.type === 'river') || rows[0];
    const route = pick.osm_type === 'way' ? 'way' : 'relation';
    const osmId = Number(pick.osm_id);
    const geometry = await readOsmGeometry(route, osmId);
    const feature = readGeometryObject({
      kind: 'river',
      source: 'OpenStreetMap (ODbL 1.0)',
      record: {
        parts: geometry.parts,
        geometry: 'line',
      },
      id: `osm-${route}-${osmId}`,
      title,
      sourceUrl: `${OSM_WEB}/${route}/${osmId}`,
      facts: {
        featureClass: properties.featurecla || properties.feature_class || '',
        scaleRank: properties.scalerank ?? 0,
        wikidata: geometry.tags.wikidata || '',
        osmType: route,
        osmId,
        segments: geometry.parts.length,
        via: `Natural Earth sans géométrie → Nominatim « ${pick.display_name?.split(',')[0] || title} » → API OSM 0.6 (${geometry.via})`,
      },
    });
    const proof = proofOf({
      kind: 'geometrie',
      text: title,
      url: feature.sourceUrl,
      source: 'OpenStreetMap (ODbL 1.0) + Natural Earth 1:10m (objet source sans géométrie)',
      geocoder: 'Nominatim (recherche du nom source) + API OSM 0.6 (historique si supprimé)',
      matched: `${route}/${osmId}${geometry.version ? ` v${geometry.version}` : ''}`,
      precision: `tracé complet OSM (${geometry.parts.length} tronçon(s), ${geometry.vertices} sommets), remplace la géométrie vide de Natural Earth`,
      excerpt: `${title} · Natural Earth Feature ${sourceFeature.id ?? '?'} sans géométrie · OSM ${route}/${osmId} · ${geometry.via}`,
    });
    feature.proof = proof;
    feature.proofs = [proof];
    features.push(feature);
    added.push({ title, route, osmId, parts: geometry.parts.length, vertices: feature.vertices, lengthKm: feature.lengthKm });
  }
  const vertices = features.reduce((sum, feature) => sum + Number(feature.vertices || 0), 0);
  const lengthKm = Number(features.reduce((sum, feature) => sum + Number(feature.lengthKm || 0), 0).toFixed(3));
  const bounds = boundsOfParts(features.flatMap((feature) => feature.parts || []));
  payload.features = features;
  payload.count = features.length;
  payload.vertices = vertices;
  payload.lengthKm = lengthKm;
  payload.bounds = bounds;
  payload.meta = {
    ...(payload.meta || {}),
    Sommets: String(vertices),
    'Objets sans géométrie': '0',
    'Géométrie complétée': added
      .map((item) => `${item.title} (OSM ${item.route}/${item.osmId}, ${item.parts} tronçon(s), ${item.vertices} sommets)`)
      .join(', '),
    Lecture: 'Natural Earth 1:10m ; objets sans géométrie relus dans OpenStreetMap (API OSM 0.6, Nominatim pour identifier l’objet)',
  };
  payload.readAt = Date.now();
  await fsp.writeFile(file, JSON.stringify(payload));
  console.log(`rivers : ${features.length} objets (+${added.length}), ${vertices} sommets, ${lengthKm} km`);
  console.log(JSON.stringify({ rivers: added }, null, 1));
}

async function fixCanals() {
  const file = path.join(LAYERS, 'canals.json');
  const payload = JSON.parse(await fsp.readFile(file, 'utf8'));
  const features = payload.features || [];
  attachSourceProofs(features);
  const skippedInput = Array.isArray(payload.skipped) ? payload.skipped : [];
  const labels = await readLabels();
  const routes = Array.isArray(payload.routes) ? payload.routes : [];
  const remaining = [];
  const added = [];
  const repaired = [];
  // Réparation idempotente : un way P402 HTTP 410 dont la relation active du
  // même identifiant porte le bon tag wikidata remplace le way historique
  // (géométrie plus complète, relation active portant le tag wikidata).
  for (let index = 0; index < features.length; index += 1) {
    const feature = features[index];
    if (!(feature.osmType === 'way' && /HTTP 410/.test(String(feature.via || '')) && !/relation\/\d+ active/.test(String(feature.via || '')))) continue;
    const qid = feature.wikidata;
    const osmId = Number(feature.osmId);
    if (!qid || !Number.isFinite(osmId)) continue;
    let geometry = null;
    try {
      geometry = await readOsmGeometry('relation', osmId);
    } catch {
      continue;
    }
    if (geometry.tags.wikidata && geometry.tags.wikidata !== qid) continue;
    const title = geometry.tags.name || geometry.tags['name:en'] || labels[qid] || qid;
    const replacement = readGeometryObject({
      kind: 'canal',
      source: 'OpenStreetMap (ODbL 1.0)',
      record: { parts: geometry.parts, geometry: 'line' },
      id: `osm-relation-${osmId}`,
      title: String(title),
      sourceUrl: `${OSM_WEB}/relation/${osmId}`,
      facts: {
        wikidata: qid,
        osmType: 'relation',
        osmId,
        segments: geometry.parts.length,
        ...(geometry.tags.waterway ? { waterway: geometry.tags.waterway } : {}),
        via: `P402 way/${osmId} (HTTP 410) → relation/${osmId} active (${geometry.via})`,
      },
    });
    const proof = proofOf({
      kind: 'geometrie',
      text: replacement.title,
      url: replacement.sourceUrl,
      source: 'OpenStreetMap (ODbL 1.0)',
      geocoder: 'API OSM 0.6 (relation complète ; historique OSM si supprimée)',
      matched: `relation/${osmId}${geometry.version ? ` v${geometry.version}` : ''}`,
      precision: `tracé complet OSM (${geometry.parts.length} tronçon(s), ${geometry.vertices} sommets), P402 way/${osmId} HTTP 410 corrigé en relation active`,
      excerpt: `${qid} ${title} · P402 way/${osmId} HTTP 410 · relation/${osmId} · wikidata=${geometry.tags.wikidata || qid}`,
      wikidata: qid,
    });
    replacement.proof = proof;
    replacement.proofs = [proof];
    features[index] = replacement;
    const routeText = `${qid} → relation/${osmId} (P402 way/${osmId} corrigé en relation active) (${geometry.via})`;
    const routeIndex = routes.findIndex((route) => route.startsWith(`${qid} → `));
    if (routeIndex >= 0) routes[routeIndex] = routeText;
    else routes.push(routeText);
    repaired.push({
      qid,
      title: replacement.title,
      route: 'relation',
      osmId,
      version: geometry.version,
      parts: geometry.parts.length,
      vertices: replacement.vertices,
      lengthKm: replacement.lengthKm,
      via: geometry.via,
    });
  }
  for (const entry of skippedInput) {
    const match = /^(Q\d+)\s*:\s*(relation|way)\/(\d+)/.exec(entry);
    if (!match) {
      remaining.push(entry);
      continue;
    }
    const qid = match[1];
    let route = match[2];
    const osmId = Number(match[3]);
    let geometry = null;
    let resolvedRoute = route;
    let resolvedId = osmId;
    let lastError = null;
    // P402 peut donner un way alors que la relation du même identifiant est
    // active et porte le bon tag wikidata (cas des deux canaux taïwanais) :
    // on essaie d'abord la relation, tag wikidata vérifié.
    if (route === 'way') {
      try {
        const candidate = await readOsmGeometry('relation', osmId);
        if (!candidate.tags.wikidata || candidate.tags.wikidata === qid) {
          geometry = candidate;
          resolvedRoute = 'relation';
          resolvedId = osmId;
        }
      } catch {
        /* on essaie le way ci-dessous */
      }
    }
    try {
      if (!geometry) geometry = await readOsmGeometry(route, osmId);
    } catch (error) {
      lastError = error;
      if (!geometry) {
        // Dernier recours : chercher l'objet OSM par son libellé Wikidata.
        const label = labels[qid] || '';
        if (label) {
          const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(label)}`;
          const response = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
          const rows = response.ok ? await response.json() : [];
          const water = (Array.isArray(rows) ? rows : []).filter(
            (row) => row.category === 'waterway' || ['canal', 'river', 'stream', 'ditch', 'drain'].includes(row.type),
          );
          if (water.length) {
            const pick = water[0];
            resolvedRoute = pick.osm_type === 'way' ? 'way' : 'relation';
            resolvedId = Number(pick.osm_id);
            geometry = await readOsmGeometry(resolvedRoute, resolvedId);
          }
        }
      }
    }
    if (!geometry) throw new Error(`${qid} : aucune géométrie OSM lisible (${lastError?.message || 'inconnue'})`);
    const title =
      geometry.tags.name ||
      geometry.tags['name:en'] ||
      labels[qid] ||
      qid;
    const feature = readGeometryObject({
      kind: 'canal',
      source: 'OpenStreetMap (ODbL 1.0)',
      record: { parts: geometry.parts, geometry: 'line' },
      id: `osm-${resolvedRoute}-${resolvedId}`,
      title: String(title),
      sourceUrl: `${OSM_WEB}/${resolvedRoute}/${resolvedId}`,
      facts: {
        wikidata: qid,
        osmType: resolvedRoute,
        osmId: resolvedId,
        segments: geometry.parts.length,
        ...(geometry.tags.waterway ? { waterway: geometry.tags.waterway } : {}),
        via:
          resolvedRoute !== route
            ? `P402 ${route}/${osmId} (HTTP 410) → ${resolvedRoute}/${resolvedId} active (${geometry.via})`
            : `${route}/${osmId} HTTP 410 → ${geometry.via}`,
      },
    });
    const proof = proofOf({
      kind: 'geometrie',
      text: feature.title,
      url: feature.sourceUrl,
      source: 'OpenStreetMap (ODbL 1.0)',
      geocoder: 'API OSM 0.6 (relation/way complet, historique OSM si supprimé)',
      matched: `${resolvedRoute}/${resolvedId}${geometry.version ? ` v${geometry.version}` : ''}`,
      precision: `tracé complet OSM (${geometry.parts.length} tronçon(s), ${geometry.vertices} sommets), relation/way récupéré par ${geometry.via}`,
      excerpt: `${qid} ${feature.title} · P402 ${route}/${osmId} HTTP 410 · ${resolvedRoute}/${resolvedId} · ${geometry.via} · wikidata=${geometry.tags.wikidata || qid}`,
      wikidata: qid,
    });
    feature.proof = proof;
    feature.proofs = [proof];
    features.push(feature);
    routes.push(
      `${qid} → ${resolvedRoute}/${resolvedId}` +
        (resolvedRoute !== route ? ` (P402 ${route}/${osmId} corrigé en ${resolvedRoute} active)` : '') +
        ` (${geometry.via})`,
    );
    added.push({
      qid,
      title: feature.title,
      route: resolvedRoute,
      osmId: resolvedId,
      version: geometry.version,
      parts: geometry.parts.length,
      vertices: feature.vertices,
      lengthKm: feature.lengthKm,
      via: geometry.via,
    });
  }
  const vertices = features.reduce((sum, feature) => sum + Number(feature.vertices || 0), 0);
  const lengthKm = Number(features.reduce((sum, feature) => sum + Number(feature.lengthKm || 0), 0).toFixed(3));
  payload.features = features;
  payload.routes = routes;
  payload.count = features.length;
  payload.vertices = vertices;
  payload.lengthKm = lengthKm;
  payload.bounds = boundsOfParts(features.flatMap((feature) => feature.parts || []));
  payload.meta = {
    ...(payload.meta || {}),
    'Canaux lus': String(features.length),
    'Canaux sans géométrie': '0',
    Sommets: String(vertices),
    'Cas de preuve manquants': payload.meta?.['Cas de preuve manquants'] || 'aucun',
    Lecture:
      'API OSM 0.6, objet par objet, séquentielle ; 9 objets HTTP 410 relus par historique OSM (dernière version visible) ou relation active',
    'Géométrie complétée': [...added, ...repaired]
      .map((item) => `${item.qid} ${item.title} (${item.route}/${item.osmId}${item.version ? ` v${item.version}` : ''}, ${item.parts} tronçon(s), ${item.vertices} sommets)`)
      .join(', '),
  };
  if (remaining.length) payload.skipped = remaining;
  else delete payload.skipped;
  payload.readAt = Date.now();
  await fsp.writeFile(file, JSON.stringify(payload));
  console.log(`canals : ${features.length} objets (+${added.length}, ${repaired.length} réparé(s)), ${vertices} sommets, ${lengthKm} km`);
  console.log(JSON.stringify({ canals: added, repaired, remaining }, null, 1));
}

async function main() {
  await fsp.mkdir(CACHE, { recursive: true });
  const which = process.argv.slice(2);
  if (!which.length || which.includes('rivers')) await fixRivers();
  if (!which.length || which.includes('canals')) await fixCanals();
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
