#!/usr/bin/env node
/**
 * Couches linéaires de France — IGN Géoplateforme, BD TOPO, WFS sans clé.
 *
 * Une lecture, une source : le WFS public de l'IGN (`data.geopf.fr`), en
 * GeoJSON, sans clé et sous Licence Ouverte 2.0. Chaque couche est lue
 * ENTIÈRE, page par page (`startIndex`), et chaque objet garde sa géométrie
 * complète : tous les sommets, tous les tronçons, tous les objets.
 *
 * Aucune simplification, aucun échantillonnage. Les propriétés sont réduites
 * aux champs que la fiche montre ; la géométrie, elle, n'est jamais touchée.
 *
 * Une couche dont le fichier dépasserait `--max-mb` (120 Mo par défaut) n'est
 * PAS écrite : le script imprime la mesure (objets, octets par objet, total
 * estimé, octets lus) et sort avec le code 3. Un relevé partiel ne porte jamais
 * le nom de la source : c'est un blocage daté, pas une couche tronquée.
 *
 *   node scripts/fetch-france-lines.mjs                 # les quatre couches
 *   node scripts/fetch-france-lines.mjs --layer rail    # une couche
 *   node scripts/fetch-france-lines.mjs --max-mb 120
 */
import { writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  readGeometryObject,
  layerPayload,
} from '../services/pipeline/geometry/index.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ENDPOINT = 'https://data.geopf.fr/wfs/ows';
const PAGE_SIZE = 5000;
const USER_AGENT = 'Sextant/ATLAS (https://github.com/Jazzyrux/sextant)';

const SOURCE = 'IGN — BD TOPO (WFS Géoplateforme)';
const ATTRIBUTION = 'BD TOPO® — IGN, Licence Ouverte 2.0 (Etalab)';
const LICENSE = 'Licence Ouverte 2.0';
const SOURCE_URL = `${ENDPOINT}?service=WFS&version=2.0.0&request=GetFeature&typeNames=BDTOPO_V3:cours_d_eau`;

/** Les quatre lectures, décrites une fois : type WFS, genre, famille, champs. */
export const FRANCE_LAYERS = Object.freeze({
  waterways: Object.freeze({
    id: 'france-waterways',
    typeName: 'cours_d_eau',
    kind: 'river',
    family: 'river',
    label: 'Cours d’eau (France)',
    props: Object.freeze(['cleabs', 'toponyme', 'code_hydrographique', 'importance', 'statut_du_toponyme']),
    title: (row) => row.toponyme || row.cleabs || '',
  }),
  lakes: Object.freeze({
    id: 'france-lakes',
    typeName: 'surface_hydrographique',
    kind: 'lake',
    family: 'lake',
    label: 'Plans d’eau (France)',
    props: Object.freeze(['cleabs', 'toponyme', 'nature', 'code_hydrographique']),
    title: (row) => row.toponyme || row.nature || row.cleabs || '',
  }),
  rail: Object.freeze({
    id: 'france-rail',
    typeName: 'troncon_de_voie_ferree',
    kind: 'rail',
    family: 'rail',
    label: 'Voies ferrées (France)',
    props: Object.freeze(['cleabs', 'nature', 'position_par_rapport_au_sol', 'etat_de_l_objet', 'nombre_de_voies']),
    title: (row) => row.nature || row.cleabs || '',
  }),
  roads: Object.freeze({
    id: 'france-roads',
    typeName: 'troncon_de_route',
    kind: 'road',
    family: 'road',
    label: 'Routes (France)',
    props: Object.freeze(['cleabs', 'nature', 'importance', 'nom_collaboratif_gauche', 'nom_collaboratif_droite']),
    title: (row) => row.nom_collaboratif_gauche || row.nom_collaboratif_droite || row.nature || row.cleabs || '',
  }),
});

/** L'adresse d'une page GeoJSON. */
export function pageUrl(typeName, count, startIndex) {
  const params = new URLSearchParams({
    service: 'WFS',
    version: '2.0.0',
    request: 'GetFeature',
    typeNames: `BDTOPO_V3:${typeName}`,
    srsName: 'CRS:84',
    outputFormat: 'application/json',
    count: String(count),
    startIndex: String(startIndex),
  });
  return `${ENDPOINT}?${params}`;
}

/** Le nombre d'objets que la source annonce pour une couche. */
export async function matchedCount(typeName, fetchImpl = fetch) {
  const url = `${pageUrl(typeName, 1, 0)}&resultType=hits`;
  const text = await (await fetchImpl(url, { headers: { 'User-Agent': USER_AGENT } })).text();
  const match = /numberMatched="(\d+)"/.exec(text);
  return match ? Number(match[1]) : null;
}

/** Une page, avec trois essais : une coupure réseau ne tronque pas la couche. */
async function readPage(typeName, startIndex, fetchImpl = fetch) {
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetchImpl(pageUrl(typeName, PAGE_SIZE, startIndex), {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/geo+json, application/json' },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      lastError = error;
      await new Promise((done) => setTimeout(done, 1500 * (attempt + 1)));
    }
  }
  throw lastError;
}

/**
 * Lit une couche ENTIÈRE et rend son relevé. Aucun plafond d'objets ni de
 * sommets ; une page manquante est une erreur, jamais un relevé partiel.
 */
export async function readFranceLayer(name, { fetchImpl = fetch, onPage = null } = {}) {
  const spec = FRANCE_LAYERS[name];
  if (!spec) throw new Error(`couche inconnue : ${name}`);
  const total = await matchedCount(spec.typeName, fetchImpl);
  const features = [];
  let read = 0;
  for (let startIndex = 0; ; startIndex += PAGE_SIZE) {
    const page = await readPage(spec.typeName, startIndex, fetchImpl);
    const rows = Array.isArray(page?.features) ? page.features : [];
    for (const row of rows) {
      if (!row?.geometry) continue;
      const props = row.properties || {};
      const facts = {};
      for (const key of spec.props) if (props[key] != null) facts[key] = props[key];
      const object = readGeometryObject({
        kind: spec.kind,
        source: SOURCE,
        sourceUrl: SOURCE_URL,
        feature: row.geometry,
        id: row.id || props.cleabs || '',
        title: spec.title(props),
        facts,
      });
      features.push({
        id: object.id,
        title: object.title,
        kind: object.kind,
        source: object.source,
        geometry: object.geometry,
        parts: object.parts,
        vertices: object.vertices,
        lengthKm: object.lengthKm,
        bounds: object.bounds,
        ...facts,
      });
    }
    read += rows.length;
    if (onPage) onPage({ read, total, startIndex });
    // Une page plus courte que le pas est la dernière ; le compte annoncé,
    // quand il existe, doit être atteint.
    if (rows.length < PAGE_SIZE) break;
    if (total != null && read >= total) break;
  }
  if (total != null && features.length < total) {
    // Des objets sans géométrie existent dans certaines tables ; on ne les
    // compte pas comme perdus, mais un écart de plus de 0,5 % est une erreur.
    if (features.length < total * 0.995)
      throw new Error(`${spec.typeName} : ${features.length} objets lus sur ${total} annoncés`);
  }
  return layerPayload({
    id: spec.id,
    label: spec.label,
    family: spec.family,
    provider: 'IGN — BD TOPO',
    attribution: ATTRIBUTION,
    license: LICENSE,
    sourceUrl: SOURCE_URL,
    features,
    meta: {
      'Source WFS': `BDTOPO_V3:${spec.typeName}`,
      Objets: String(total ?? features.length),
      'Objets lus': String(features.length),
      Sommets: String(features.reduce((sum, feature) => sum + feature.vertices, 0)),
    },
  });
}

function parseArgs(argv) {
  const args = argv.slice(2);
  const chosen = [];
  let maxMb = 120;
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--layer') {
      chosen.push(args[index + 1]);
      index += 1;
    } else if (args[index] === '--max-mb') {
      maxMb = Number(args[index + 1]) || maxMb;
      index += 1;
    }
  }
  return { chosen: chosen.length ? chosen : Object.keys(FRANCE_LAYERS), maxMb };
}

async function main() {
  const { chosen, maxMb } = parseArgs(process.argv);
  const outDir = resolve(ROOT, 'public/data/layers');
  await mkdir(outDir, { recursive: true });
  const cap = maxMb * 1024 * 1024;
  const report = [];
  for (const name of chosen) {
    if (!FRANCE_LAYERS[name]) {
      report.push({ layer: name, error: 'couche inconnue' });
      continue;
    }
    const started = Date.now();
    const counts = await matchedCount(FRANCE_LAYERS[name].typeName);
    let pages = 0;
    const payload = await readFranceLayer(name, {
      onPage: ({ read, total }) => {
        pages += 1;
        if (pages % 5 === 0) process.stderr.write(`  ${name} ${read}/${total ?? '?'}\n`);
      },
    });
    const text = JSON.stringify(payload);
    const bytes = Buffer.byteLength(text, 'utf8');
    const row = {
      layer: name,
      id: payload.id,
      objects: payload.count,
      announced: counts,
      vertices: payload.vertices,
      lengthKm: payload.lengthKm,
      bytes,
      ms: Date.now() - started,
    };
    if (bytes > cap) {
      row.written = false;
      row.blocker = `fichier ${(bytes / 1048576).toFixed(1)} Mo > ${maxMb} Mo`;
      report.push(row);
      continue;
    }
    await writeFile(resolve(outDir, `${payload.id}.json`), `${text}\n`);
    row.written = true;
    report.push(row);
  }
  console.log(JSON.stringify(report, null, 1));
  const blocked = report.some((row) => row.blocker);
  if (blocked) process.exitCode = 3;
}

if (process.argv[1] && process.argv[1].endsWith('fetch-france-lines.mjs')) {
  main().catch((error) => {
    console.error(error?.stack || error?.message || String(error));
    process.exitCode = 1;
  });
}
