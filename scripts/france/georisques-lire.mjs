#!/usr/bin/env node
/**
 * Lit en entier les zonages de risque localisés du WFS ouvert de Géorisques et
 * écrit, pour chaque couche, un GeoJSON par département (géométrie conservée)
 * plus un manifeste daté.
 *
 * Usage : node scripts/france/georisques-lire.mjs [--only <id,id>]
 *
 * Mesures du serveur (2026-12-13) :
 *  - `RESULTTYPE=hits` plafonne à 500 : il ne donne pas le total réel.
 *  - une page rend au plus 500 objets, même avec COUNT=1000.
 *  - `SRSNAME=CRS:84` est refusé ; `EPSG:4326` rend les coordonnées lon, lat.
 * Le total exact vient donc de la lecture elle-même : on pagine par STARTINDEX
 * jusqu'à une page incomplète, et une page pleine suivie d'une page vide est
 * une erreur, jamais un total partiel.
 */
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const ENDPOINT = 'https://www.georisques.gouv.fr/services';
const FORMAT = 'application/json; subtype=geojson; charset=utf-8';
const PAGE = 500;

/** Les couches lues : nom publié, risque, propriété qui porte la commune. */
export const COUCHES = [
  {
    id: 'zonage-sismique',
    typename: 'ms:risq_zonage_sismique',
    label: 'Zonage sismique de la France',
    risque: 'naturel',
    alea: 'Séisme',
    deptFrom: null,
    licence: 'Licence Ouverte 2.0',
  },
  {
    id: 'cavites',
    typename: 'ms:CAVITE_LOCALISEE',
    label: 'Cavités souterraines localisées',
    risque: 'naturel',
    alea: 'Mouvement de terrain — cavité',
    deptFrom: 'num_insee',
    licence: 'Licence Ouverte 2.0',
  },
  {
    id: 'mouvements-terrain',
    typename: 'ms:MVT_LOCALISE',
    label: 'Mouvements de terrain localisés',
    risque: 'naturel',
    alea: 'Mouvement de terrain',
    deptFrom: 'num_insee',
    licence: 'Licence Ouverte 2.0',
  },
  {
    id: 'tri',
    typename: 'ms:LIMITETRI_FXX',
    label: 'Territoires à risque important d’inondation (TRI)',
    risque: 'naturel',
    alea: 'Inondation',
    deptFrom: null,
    // Le serveur refuse SORTBY sur cette couche (400) : elle se lit sans tri.
    sortBy: null,
    licence: 'Licence Ouverte 2.0',
  },
  {
    id: 'gaz',
    typename: 'ms:C_GAZ',
    label: 'Zones d’effet létal des canalisations de gaz',
    risque: 'technologique',
    alea: 'Transport de gaz',
    deptFrom: 'num_com',
    licence: 'Licence Ouverte 2.0',
  },
  {
    id: 'hydrocarbures',
    typename: 'ms:C_HYDROCARBURES',
    label: 'Zones d’effet létal des canalisations d’hydrocarbures',
    risque: 'technologique',
    alea: 'Transport d’hydrocarbures',
    deptFrom: 'num_com',
    sortBy: null,
    licence: 'Licence Ouverte 2.0',
  },
  {
    id: 'produits-chimiques',
    typename: 'ms:C_PRODUITS_CHIM',
    label: 'Zones d’effet létal des canalisations de produits chimiques',
    risque: 'technologique',
    alea: 'Transport de produits chimiques',
    deptFrom: 'num_com',
    sortBy: null,
    licence: 'Licence Ouverte 2.0',
  },
  {
    id: 'installations-nucleaires',
    typename: 'ms:INSTALLATIONS_NUCLEAIRES',
    label: 'Installations nucléaires de base',
    risque: 'technologique',
    alea: 'Nucléaire',
    deptFrom: 'num_insee',
    sortBy: null,
    licence: 'Licence Ouverte 2.0',
  },
  {
    id: 'etablissements-pollueurs',
    typename: 'ms:ETABLISSEMENTS_POLLUEURS',
    label: 'Établissements pollueurs',
    risque: 'technologique',
    alea: 'Pollution des sols',
    deptFrom: 'num_insee',
    sortBy: null,
    licence: 'Licence Ouverte 2.0',
  },
];

const ROOT = path.resolve(import.meta.dirname, '../..');
const OUT = path.join(ROOT, 'public/data/layers/france/georisques');

const argued = process.argv.slice(2);
const onlyIndex = argued.indexOf('--only');
const only =
  onlyIndex >= 0 && argued[onlyIndex + 1]
    ? argued[onlyIndex + 1].split(',').map((value) => value.trim())
    : null;

/** Département porté par un code commune INSEE (2, 3 caractères outre-mer). */
export function departementOf(code) {
  const value = String(code ?? '').trim();
  if (!value) return null;
  if (/^97[1-8]/.test(value)) return value.slice(0, 3);
  if (/^(2[AB]|\d{2})/.test(value)) return value.slice(0, 2);
  return null;
}

function propertyOf(properties, name) {
  if (!name || !properties) return null;
  return properties[name] ?? null;
}

/** Point d'une géométrie : centroïde de surface pour un polygone, moyenne sinon. */
export function centroidOf(geometry) {
  if (!geometry) return null;
  const coordinates = geometry.coordinates;
  if (geometry.type === 'Point') return coordinates;
  if (geometry.type === 'MultiPoint' || geometry.type === 'LineString') {
    const points = geometry.type === 'LineString' ? coordinates : coordinates;
    if (!points.length) return null;
    const sum = points.reduce(
      (acc, point) => [acc[0] + point[0], acc[1] + point[1]],
      [0, 0],
    );
    return [sum[0] / points.length, sum[1] / points.length];
  }
  const polygons =
    geometry.type === 'Polygon'
      ? [coordinates]
      : geometry.type === 'MultiPolygon'
        ? coordinates
        : [];
  let area = 0;
  let sx = 0;
  let sy = 0;
  for (const polygon of polygons) {
    const ring = polygon?.[0];
    if (!ring || ring.length < 3) continue;
    let a = 0;
    let cx = 0;
    let cy = 0;
    for (let index = 0; index < ring.length - 1; index += 1) {
      const [x0, y0] = ring[index];
      const [x1, y1] = ring[index + 1];
      const cross = x0 * y1 - x1 * y0;
      a += cross;
      cx += (x0 + x1) * cross;
      cy += (y0 + y1) * cross;
    }
    a /= 2;
    if (!a) continue;
    area += a;
    sx += (cx / (6 * a)) * a;
    sy += (cy / (6 * a)) * a;
  }
  if (area) return [sx / area, sy / area];
  // Repli : moyenne des sommets, dite dans la fiche.
  const vertices = polygons.flatMap((polygon) => polygon?.[0] ?? []);
  if (!vertices.length) return null;
  const sum = vertices.reduce(
    (acc, point) => [acc[0] + point[0], acc[1] + point[1]],
    [0, 0],
  );
  return [sum[0] / vertices.length, sum[1] / vertices.length];
}

async function fetchPage(typename, startIndex, sortBy = 'gid') {
  const url =
    `${ENDPOINT}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature` +
    `&TYPENAMES=${typename}&COUNT=${PAGE}&STARTINDEX=${startIndex}` +
    (sortBy ? `&SORTBY=${sortBy}` : '') +
    `&OUTPUTFORMAT=${encodeURIComponent(FORMAT)}&SRSNAME=EPSG:4326`;
  const started = Date.now();
  // Le serveur rend parfois 400 sous charge (un même appel repasse en 200 une
  // seconde plus tard) : on retente avant de conclure à un échec.
  let response = null;
  let body = null;
  for (let essai = 0; essai < 4; essai += 1) {
    response = await fetch(url, {
      headers: { accept: FORMAT, 'user-agent': 'sextant-france/1.0' },
      signal: AbortSignal.timeout(120_000),
    });
    body = await response.arrayBuffer();
    if (response.ok) break;
    await new Promise((done) => setTimeout(done, 1500 * (essai + 1)));
  }
  const milliseconds = Date.now() - started;
  if (!response.ok) {
    const text = Buffer.from(body).toString('utf8').slice(0, 300);
    throw new Error(`HTTP ${response.status} ${typename} @${startIndex} : ${text}`);
  }
  const parsed = JSON.parse(Buffer.from(body).toString('utf8'));
  if (!Array.isArray(parsed.features)) {
    throw new Error(`réponse sans features ${typename} @${startIndex}`);
  }
  return {
    url,
    status: response.status,
    bytes: body.byteLength,
    milliseconds,
    features: parsed.features,
    text: Buffer.from(body).toString('utf8'),
  };
}

async function hitsOf(typename) {
  const url =
    `${ENDPOINT}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature` +
    `&TYPENAMES=${typename}&RESULTTYPE=hits`;
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  const text = await response.text();
  const match = text.match(/numberMatched="(\d+)"/);
  return match ? Number(match[1]) : null;
}

/** Lit une couche entièrement. Une page pleine suivie d'une page vide lève. */
export async function readLayer(couche) {
  const started = Date.now();
  const hits = await hitsOf(couche.typename);
  const features = [];
  const seen = new Set();
  let pages = 0;
  let bytes = 0;
  let firstPage = null;
  let lastPage = null;
  for (let startIndex = 0; ; startIndex += PAGE) {
    const page = await fetchPage(couche.typename, startIndex, couche.sortBy === null ? null : (couche.sortBy ?? 'gid'));
    pages += 1;
    bytes += page.bytes;
    firstPage ??= page;
    lastPage = page;
    for (const feature of page.features) {
      const key = feature.id ?? feature.properties?.gid ?? null;
      if (key !== null) {
        if (seen.has(key)) {
          throw new Error(
            `${couche.typename} : objet ${key} rendu deux fois à STARTINDEX=${startIndex}`,
          );
        }
        seen.add(key);
      }
      features.push(feature);
    }
    if (page.features.length === 0 && startIndex > 0) {
      throw new Error(
        `${couche.typename} : page vide après ${features.length} objets — total non établi`,
      );
    }
    if (page.features.length < PAGE) break;
  }
  return {
    hits,
    features,
    pages,
    bytes,
    milliseconds: Date.now() - started,
    firstPage,
    lastPage,
  };
}

function slugDepartment(code) {
  return code ?? 'FXX';
}

/** Écrit un GeoJSON par département et rend le compte de chacun. */
async function writeByDepartment(couche, features, readAt) {
  const directory = path.join(OUT, couche.id);
  await mkdir(directory, { recursive: true });
  const buckets = new Map();
  for (const feature of features) {
    const code = propertyOf(feature.properties, couche.deptFrom);
    const dept = slugDepartment(departementOf(code));
    if (!buckets.has(dept)) buckets.set(dept, []);
    buckets.get(dept).push(feature);
  }
  const perDepartment = [];
  for (const [dept, list] of [...buckets].sort((a, b) => a[0].localeCompare(b[0]))) {
    const collection = {
      type: 'FeatureCollection',
      name: `${couche.id}-${dept}`,
      crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:OGC:1.3:CRS84' } },
      source: 'Géorisques — WFS ouvert, https://www.georisques.gouv.fr',
      typename: couche.typename,
      licence: couche.licence,
      readAt,
      count: list.length,
      features: list,
    };
    const file = path.join(directory, `${dept}.geojson`);
    const text = JSON.stringify(collection);
    await writeFile(file, text);
    perDepartment.push({
      departement: dept,
      features: list.length,
      bytes: Buffer.byteLength(text),
      file: path.relative(ROOT, file).split(path.sep).join('/'),
    });
  }
  return perDepartment;
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const readAt = new Date().toISOString();
  const manifestPath = path.join(OUT, 'index.json');
  const manifest = existsSync(manifestPath)
    ? JSON.parse(await readFile(manifestPath, 'utf8'))
    : { source: 'Géorisques WFS ouvert', endpoint: ENDPOINT, layers: [] };
  for (const couche of COUCHES) {
    if (only && !only.includes(couche.id)) continue;
    const started = Date.now();
    let read;
    try {
      read = await readLayer(couche);
    } catch (error) {
      const reason = String(error?.message || error).slice(0, 300);
      const index = manifest.failed ? manifest.failed.findIndex((f) => f.id === couche.id) : -1;
      const entry = { id: couche.id, typename: couche.typename, reason, at: new Date().toISOString() };
      if (!manifest.failed) manifest.failed = [];
      if (index >= 0) manifest.failed[index] = entry;
      else manifest.failed.push(entry);
      await writeFile(manifestPath, `${JSON.stringify(manifest, null, 1)}\n`);
      console.log(`${couche.id} ÉCHEC : ${reason}`);
      continue;
    }
    const perDepartment = await writeByDepartment(couche, read.features, readAt);
    const entry = {
      id: couche.id,
      typename: couche.typename,
      label: couche.label,
      risque: couche.risque,
      alea: couche.alea,
      licence: couche.licence,
      sourceUrl:
        `${ENDPOINT}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=${couche.typename}` +
        `&OUTPUTFORMAT=${encodeURIComponent(FORMAT)}&SRSNAME=EPSG:4326`,
      readAt,
      hits: read.hits,
      hitsCapped: read.hits === 500,
      read: read.features.length,
      pages: read.pages,
      pageSize: PAGE,
      bytes: read.bytes,
      seconds: Math.round((Date.now() - started) / 100) / 10,
      sortBy: couche.sortBy === null ? null : (couche.sortBy ?? 'gid'),
      geometryTypes: [...new Set(read.features.map((f) => f.geometry?.type))],
      perDepartment,
    };
    const existing = manifest.layers.findIndex((layer) => layer.id === couche.id);
    if (existing >= 0) manifest.layers[existing] = entry;
    else manifest.layers.push(entry);
    manifest.readAt = readAt;
    manifest.method =
      'Lecture par STARTINDEX, page pleine = 500 objets (plafond du serveur). ' +
      'Le total est celui des objets lus : la dernière page doit être incomplète.';
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 1)}\n`);
    console.log(
      `${couche.id}: ${entry.read} objets lus, ${entry.pages} pages, ` +
        `${(entry.bytes / 1e6).toFixed(1)} Mo, ${entry.seconds}s, ` +
        `${perDepartment.length} fichiers départementaux, hits ${entry.hits}` +
        `${entry.hitsCapped ? ' (plafonné)' : ' (exact)'}`,
    );
    // Les centroïdes de chaque zone, pour la couche statique de la carte.
    const centroidsPath = path.join(OUT, `${couche.id}-centroides.json`);
    const centroids = read.features
      .map((feature) => {
        const point = centroidOf(feature.geometry);
        if (!point) return null;
        const properties = feature.properties ?? {};
        return {
          lon: point[0],
          lat: point[1],
          title: String(
            properties.nom_cavite ??
              properties.lieu_dit ??
              properties.nom_com ??
              properties.nom ??
              properties.zone_sismicite ??
              couche.label,
          ).slice(0, 120),
          meta: `${couche.alea} · ${properties.type_cavite ?? properties.type_mvt ?? properties.cat_fluide ?? properties.departement ?? ''} · position : centroide-geometrie`.replace(
            / · +/g,
            ' · ',
          ),
          geometryType: feature.geometry?.type ?? null,
          departement: departementOf(
            propertyOf(properties, couche.deptFrom),
          ),
        };
      })
      .filter(Boolean);
    await writeFile(centroidsPath, JSON.stringify({ id: couche.id, readAt, count: centroids.length, points: centroids }));
  }
  console.log(JSON.stringify({ ok: true, manifest: path.relative(ROOT, manifestPath), readAt }, null, 1));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(`échec : ${error?.message || error}`);
    process.exitCode = 1;
  });
}
