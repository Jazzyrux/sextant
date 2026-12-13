#!/usr/bin/env node
/**
 * Canaux du monde par OpenStreetMap, lus objet par objet.
 *
 * La couche `waterways` de Wikidata ne publie que `P625` : un point par canal.
 * Ici, chaque canal est lu ENTIER chez OpenStreetMap : Wikidata donne la liste
 * des canaux (classe Q12284) qui publient un identifiant OSM (`P402`), puis
 * l'API OSM rend la relation (ou le chemin) complet, tous ses membres, tous ses
 * sommets. Rien n'est simplifié, rien n'est échantillonné, aucun objet n'est
 * écarté : un objet sans géométrie est compté et nommé, jamais fondu.
 *
 * Le canal de Suez (Q899) et le canal de Panama (Q7350) sont ajoutés d'office :
 * si Wikidata ne donne pas leur `P402`, Nominatim les rend avec leur géométrie
 * (`polygon_geojson=1`), et la note dit quelle route a servi.
 *
 * Usage :
 *   node scripts/fetch-osm-canals.mjs                 # lit tout, écrit le relevé
 *   node scripts/fetch-osm-canals.mjs --limit 20      # essai borné, pour la mise au point
 *   node scripts/fetch-osm-canals.mjs --refresh       # ignore le cache /tmp
 *
 * Une lecture réelle = une requête OSM, séquentielle, avec un agent nommé. Le
 * cache de travail vit dans /tmp/osm-canals : une reprise ne relit pas ce qui a
 * déjà répondu.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { layerPayload, readGeometryObject, spanOfBounds } from '../services/pipeline/geometry/index.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const limitArg = args.indexOf('--limit');
const LIMIT = limitArg >= 0 ? Math.max(1, Number(args[limitArg + 1]) || 0) : 0;
const REFRESH = args.includes('--refresh');
const OUT = resolve(root, 'public/data/layers/canals.json');
const CACHE = '/tmp/osm-canals';
const UA = 'Sextant/1.0 (https://github.com/Jazzyrux/sextant)';
const PAUSE_MS = 700;
const ATTRIBUTION = '© OpenStreetMap contributors, ODbL 1.0';
const SOURCE = 'OpenStreetMap (ODbL 1.0)';

const sleep = (ms) => new Promise((done) => setTimeout(done, Math.max(0, ms)));

const WIKIDATA_CANALS = `
SELECT ?item ?itemLabel ?osm ?coord WHERE {
  ?item wdt:P31/wdt:P279* wd:Q12284; wdt:P402 ?osm.
  OPTIONAL { ?item wdt:P625 ?coord. }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,fr,de,es,it,nl,pl". }
}`;

const WIKIDATA_ONE = (qid) => `
SELECT ?item ?itemLabel ?osm WHERE {
  BIND(wd:${qid} AS ?item)
  OPTIONAL { ?item wdt:P402 ?osm. }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,fr". }
}`;

async function fetchJson(url, label, headers = {}) {
  const response = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': UA, ...headers },
  });
  const text = await response.text();
  if (!response.ok)
    throw new Error(`${label} : HTTP ${response.status} · ${text.slice(0, 200)}`);
  return JSON.parse(text);
}

async function wikidata(query, label) {
  const url = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(query)}`;
  return fetchJson(url, label, { Accept: 'application/sparql-results+json' });
}

/** Un objet OSM complet, mis en cache de travail. */
async function osmDocument(kind, id) {
  await mkdir(CACHE, { recursive: true });
  const path = `${CACHE}/${kind}-${id}.json`;
  if (!REFRESH) {
    try {
      return JSON.parse(await readFile(path, 'utf8'));
    } catch {
      // Pas encore lu : la requête qui suit est la première.
    }
  }
  const url = `https://api.openstreetmap.org/api/0.6/${kind}/${id}/full.json`;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await sleep(PAUSE_MS * (attempt + 1));
    const response = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': UA },
      // Un objet anormalement lourd ne bloque pas la lecture des suivants.
      signal: AbortSignal.timeout(120_000),
    });
    const text = await response.text();
    if (response.status === 429 || response.status === 509) {
      await sleep(5_000 * (attempt + 1));
      continue;
    }
    if (response.status === 404) {
      const missing = { missing: true, url };
      await writeFile(path, JSON.stringify(missing));
      return missing;
    }
    if (!response.ok)
      throw new Error(`${kind}/${id} : HTTP ${response.status} · ${text.slice(0, 160)}`);
    const document = JSON.parse(text);
    await writeFile(path, JSON.stringify(document));
    return document;
  }
  throw new Error(`${kind}/${id} : limiteur OSM, quatre essais`);
}

/**
 * Assemble les tronçons d'un document OSM complet (`/full.json`) : chaque
 * chemin devient un tronçon, dans l'ordre des membres de la relation. Tous les
 * sommets sont gardés.
 */
export function assembleOsmParts(document) {
  const elements = Array.isArray(document?.elements) ? document.elements : [];
  const nodes = new Map(
    elements
      .filter((element) => element.type === 'node')
      .map((node) => [node.id, [Number(node.lon), Number(node.lat)]]),
  );
  const ways = new Map(
    elements.filter((element) => element.type === 'way').map((way) => [way.id, way]),
  );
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

/** Un canal : son objet OSM, sa géométrie entière, sa fiche. */
async function readCanal({ qid, label, osmId, route }) {
  const document = await osmDocument(route, osmId);
  if (document?.missing) return { skipped: `${qid} : ${route}/${osmId} absent d'OSM` };
  const { parts, relation } = assembleOsmParts(document);
  if (!parts.length) return { skipped: `${qid} : ${route}/${osmId} sans sommet` };
  const name =
    relation?.tags?.name ||
    relation?.tags?.['name:en'] ||
    [...(document.elements || [])].find((element) => element.type === 'way')?.tags?.name ||
    label ||
    qid;
  const feature = {
    id: `osm-${route}-${osmId}`,
    title: String(name),
    kind: 'canal',
    source: SOURCE,
    sourceUrl: `https://www.openstreetmap.org/${route}/${osmId}`,
    geometry: 'line',
    parts,
    vertices: parts.reduce((sum, part) => sum + part.length, 0),
    lengthKm: 0,
    bounds: null,
    derived: false,
    wikidata: qid,
    osmType: route,
    osmId,
    segments: parts.length,
    ...(relation?.tags?.waterway ? { waterway: relation.tags.waterway } : {}),
  };
  const normalized = readGeometryObject({
    kind: 'canal',
    source: SOURCE,
    record: feature,
    id: feature.id,
    title: feature.title,
    sourceUrl: feature.sourceUrl,
    facts: { wikidata: qid, osmType: route, osmId, segments: parts.length },
  });
  return { feature: normalized };
}

/**
 * Nominatim, en dernier recours : il nomme l'objet OSM (type et identifiant),
 * puis l'objet se lit entier chez OSM. La géométrie de Nominatim est simplifiée
 * pour l'affichage : elle sert à trouver l'objet, jamais à le dessiner.
 */
async function nominatimObject(name) {
  const url =
    'https://nominatim.openstreetmap.org/search?format=jsonv2&polygon_geojson=1&limit=1&q=' +
    encodeURIComponent(name);
  const rows = await fetchJson(url, `Nominatim ${name}`);
  const row = Array.isArray(rows) ? rows[0] : null;
  if (!row?.osm_type || !row?.osm_id) return null;
  return {
    route: row.osm_type === 'way' ? 'way' : 'relation',
    osmId: Number(row.osm_id),
    label: row.display_name?.split(',')[0] || name,
  };
}

async function main() {
  const listing = await wikidata(WIKIDATA_CANALS, 'Wikidata Q12284 + P402');
  const rows = listing?.results?.bindings || [];
  const seen = new Set();
  const targets = [];
  for (const row of rows) {
    const osmId = Number(row.osm?.value);
    const qid = String(row.item?.value || '').split('/').pop();
    if (!Number.isFinite(osmId) || !qid) continue;
    const key = `${qid}:${osmId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    targets.push({
      qid,
      label: row.itemLabel?.value || qid,
      osmId,
      route: 'relation',
      via: 'Wikidata P402',
    });
  }
  const listed = targets.length;
  if (LIMIT) targets.length = Math.min(targets.length, LIMIT);

  // Les deux cas de preuve : Suez et Panama, d'office.
  const proofs = [
    { qid: 'Q899', name: 'Suez Canal' },
    { qid: 'Q7350', name: 'Panama Canal' },
  ];
  const proofRows = [];
  for (const proof of proofs) {
    const answer = await wikidata(WIKIDATA_ONE(proof.qid), `Wikidata ${proof.qid}`);
    const row = answer?.results?.bindings?.[0];
    proofRows.push({
      qid: proof.qid,
      name: row?.itemLabel?.value || proof.name,
      osmId: Number(row?.osm?.value) || null,
    });
  }

  const features = [];
  const skipped = [];
  const routes = [];
  const proofsRead = [];
  const queue = [];
  const proofQids = new Set(proofRows.map((proof) => proof.qid));
  // Suez et Panama passent par Nominatim : le `P402` de Suez désigne un
  // polygone d'eau d'une section (0,24° de latitude), pas la voie entière
  // (1,34°). Les autres canaux suivent leur `P402`.
  for (const target of targets) {
    if (proofQids.has(target.qid)) continue;
    if (queue.some((item) => item.osmId === target.osmId)) continue;
    queue.push(target);
  }

  let index = 0;
  for (const target of queue) {
    index += 1;
    try {
      let result = await readCanal(target);
      if (!result.feature && target.route === 'relation') {
        // Un P402 peut nommer un chemin : la relation absente se relit en way.
        result = await readCanal({ ...target, route: 'way' });
      }
      if (result.feature) {
        features.push(result.feature);
        routes.push(`${target.qid} → ${target.route}/${target.osmId}`);
      } else {
        skipped.push(result.skipped);
      }
    } catch (error) {
      skipped.push(`${target.qid} : ${error.message}`);
    }
    if (index % 25 === 0) {
      console.log(
        `${index}/${queue.length} · ${features.length} canaux · ${features.reduce((sum, feature) => sum + feature.vertices, 0)} sommets`,
      );
    }
  }

  // Suez et Panama : deux candidats, le `P402` de Wikidata et l'objet que
  // Nominatim nomme. Le plus long des deux est retenu — le `P402` de Suez
  // désigne un polygone d'eau de section (62 km, 0,24° de latitude), la
  // relation de voie couvre 227 km et 1,34° ; pour Panama, c'est l'inverse
  // (le `P402` donne les 188 km du canal, Nominatim un chemin de 9 km).
  for (const proof of proofRows) {
    const candidates = [];
    if (proof.osmId) candidates.push({ route: 'relation', osmId: proof.osmId, via: 'Wikidata P402' });
    try {
      const found = await nominatimObject(proof.name);
      if (found && !candidates.some((candidate) => candidate.osmId === found.osmId))
        candidates.push({ ...found, via: 'Nominatim' });
    } catch (error) {
      skipped.push(`${proof.qid} : Nominatim · ${error.message}`);
    }
    const read = [];
    for (const candidate of candidates) {
      try {
        let result = await readCanal({ qid: proof.qid, label: proof.name, ...candidate });
        if (!result.feature && candidate.route === 'relation')
          result = await readCanal({ qid: proof.qid, label: proof.name, ...candidate, route: 'way' });
        if (result.feature) read.push({ ...result.feature, via: `${candidate.via} → API OSM` });
        else skipped.push(result.skipped);
      } catch (error) {
        skipped.push(`${proof.qid} : ${candidate.via} · ${error.message}`);
      }
    }
    if (!read.length) {
      skipped.push(`${proof.qid} : aucun objet OSM lisible`);
      continue;
    }
    read.sort((left, right) => right.lengthKm - left.lengthKm);
    const feature = read[0];
    features.push(feature);
    proofsRead.push(feature);
    routes.push(
      `${proof.qid} → ${feature.osmType}/${feature.osmId} (${feature.via} ; ${read.length} candidat(s), le plus long retenu)`,
    );
  }

  // Un même objet OSM peut servir deux fiches Wikidata : il ne se dessine
  // qu'une fois, et sa fiche garde le premier identifiant rencontré.
  const unique = new Map();
  for (const feature of features) {
    const key = `${feature.osmType}/${feature.osmId}`;
    if (unique.has(key)) continue;
    unique.set(key, feature);
  }
  features.length = 0;
  features.push(...unique.values());

  const known = new Map(features.map((feature) => [feature.id, feature]));
  const missingProofs = proofRows.filter(
    (proof) => ![...known.values()].some((feature) => feature.wikidata === proof.qid),
  );

  const payload = layerPayload({
    id: 'canals',
    label: 'Canaux',
    family: 'canal',
    provider: 'OpenStreetMap',
    attribution: ATTRIBUTION,
    license: 'ODbL 1.0',
    sourceUrl: 'https://www.openstreetmap.org/',
    readAt: Date.now(),
    features,
    meta: {
      'Objets Wikidata (Q12284 avec P402)': String(listed),
      'Canaux lus': String(features.length),
      'Canaux sans géométrie': String(skipped.length),
      Sommets: String(features.reduce((sum, feature) => sum + feature.vertices, 0)),
      'Cas de preuve manquants': missingProofs.map((proof) => proof.qid).join(', ') || 'aucun',
      Lecture: 'API OSM 0.6, objet par objet, séquentielle',
    },
  });
  // Le relevé garde sa provenance route par route : il n'y a pas de « source »
  // unique quand P402 et Nominatim servent le même fichier.
  payload.routes = routes;
  if (skipped.length) payload.skipped = skipped.slice(0, 500);
  await mkdir(resolve(OUT, '..'), { recursive: true });
  await writeFile(OUT, `${JSON.stringify(payload)}\n`);

  const proofReport = ['Q899', 'Q7350'].map((qid) => {
    const feature = proofsRead.find((entry) => entry.wikidata === qid);
    if (!feature) return { qid, found: false };
    const span = spanOfBounds(feature.bounds);
    return {
      qid,
      title: feature.title,
      found: true,
      vertices: feature.vertices,
      parts: feature.parts.length,
      lengthKm: feature.lengthKm,
      latSpan: Number(span.lat.toFixed(3)),
      lonSpan: Number(span.lon.toFixed(3)),
    };
  });
  console.log(
    JSON.stringify(
      {
        canals: features.length,
        vertices: payload.vertices,
        bytes: Buffer.byteLength(JSON.stringify(payload)),
        listed,
        skipped: skipped.length,
        proofReport,
      },
      null,
      1,
    ),
  );
}

main().catch((error) => {
  console.error('Échec :', error.message);
  process.exit(1);
});
