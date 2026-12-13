#!/usr/bin/env node
/**
 * Rivières et lacs du monde, lus entiers chez Natural Earth (1:10m).
 *
 * Une seule lecture par source, mise en cache dans le dépôt comme les autres
 * couches : `public/data/layers/rivers.json` et `public/data/layers/lakes.json`.
 * Tous les objets, tous les sommets, tous les tronçons. Aucune simplification,
 * aucun échantillonnage, aucun plafond.
 *
 * Natural Earth est dans le domaine public. Les fichiers GeoJSON publiés par le
 * dépôt `nvkelso/natural-earth-vector` portent les mêmes objets que les
 * archives Shapefile de naturalearthdata.com ; la note de source le dit.
 *
 * Usage : node scripts/fetch-natural-earth-lines.mjs
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  layerPayload,
  readGeometryObject,
  spanOfBounds,
} from '../services/pipeline/geometry/index.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT_DIR = resolve(ROOT, 'public/data/layers');
const READ_AT = Date.now();

const SOURCES = Object.freeze([
  Object.freeze({
    id: 'rivers',
    label: 'Rivières',
    family: 'river',
    kind: 'river',
    url: 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_rivers_lake_centerlines.geojson',
  }),
  Object.freeze({
    id: 'lakes',
    label: 'Lacs',
    family: 'lake',
    kind: 'lake',
    url: 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_lakes.geojson',
  }),
]);

const ATTRIBUTION = 'Natural Earth 1:10m (naturalearthdata.com), domaine public';
const LICENSE = 'Domaine public (Natural Earth)';

function bytesOf(text) {
  return Buffer.byteLength(text, 'utf8');
}

/**
 * Une géométrie GeoJSON entière, lue par le lecteur du pipeline.
 *
 * `readGeometryObject` attend une géométrie ou un objet normalisé : on lui
 * donne le Feature avec son type de géométrie, pour qu'aucun sommet ne soit
 * perdu, et on garde ses propriétés pour le titre de la fiche.
 */
function objectOf(source, feature, index) {
  const geometry = feature?.geometry;
  if (!geometry) return null;
  const properties = feature.properties || {};
  const title =
    properties.name ||
    properties.NAME ||
    properties.NAME_EN ||
    properties.name_en ||
    properties.SOVEREIGNT ||
    source.label;
  return readGeometryObject({
    kind: source.kind,
    source: ATTRIBUTION,
    feature: {
      ...feature,
      type: geometry.type,
      coordinates: geometry.coordinates,
    },
    id: feature.id != null ? String(feature.id) : `${source.id}-${index}`,
    title: String(title || ''),
    sourceUrl: source.url,
    facts: {
      // Ce que la source publie sur l'objet, recopié sans calcul.
      ...(properties.featurecla ? { featureClass: properties.featurecla } : {}),
      ...(properties.scalerank != null ? { scaleRank: properties.scalerank } : {}),
      ...(properties.note ? { note: properties.note } : {}),
    },
  });
}

async function fetchSource(source) {
  const response = await fetch(source.url, {
    headers: {
      Accept: 'application/geo+json, application/json',
      'User-Agent': 'Sextant/1.0 (https://github.com/Jazzyrux/sextant)',
    },
    redirect: 'follow',
  });
  if (!response.ok)
    throw new Error(`${source.id} : HTTP ${response.status} sur ${source.url}`);
  const text = await response.text();
  const document = JSON.parse(text);
  const features = Array.isArray(document?.features) ? document.features : [];
  if (!features.length)
    throw new Error(`${source.id} : aucun objet dans la réponse`);

  const objects = [];
  const skipped = [];
  const types = new Map();
  for (let index = 0; index < features.length; index += 1) {
    const feature = features[index];
    const type = feature?.geometry?.type || 'aucune';
    types.set(type, (types.get(type) || 0) + 1);
    const object = objectOf(source, feature, index);
    if (!object || !object.parts.length) {
      // Un objet sans un seul sommet est un défaut de la source, pas une
      // coupe : il est nommé, compté et écrit dans la fiche de la couche.
      skipped.push({
        id: feature?.id != null ? String(feature.id) : `${source.id}-${index}`,
        title: String(feature?.properties?.name || ''),
        geometry: type,
        reason: 'géométrie vide dans le fichier source',
      });
      continue;
    }
    objects.push(object);
  }

  const payload = layerPayload({
    id: source.id,
    label: source.label,
    family: source.family,
    provider: 'Natural Earth',
    attribution: ATTRIBUTION,
    license: LICENSE,
    sourceUrl: source.url,
    features: objects,
    readAt: READ_AT,
    meta: {
      Fournisseur: 'Natural Earth 1:10m',
      Licence: LICENSE,
      'Objets à la source': String(features.length),
      'Types de géométrie': [...types.entries()]
        .map(([type, count]) => `${type} ${count}`)
        .join(', '),
      'Sommets': String(
        objects.reduce((sum, object) => sum + object.vertices, 0),
      ),
      ...(skipped.length
        ? {
            'Objets sans géométrie': skipped
              .map((entry) => `${entry.title || entry.id} (${entry.reason})`)
              .join(', '),
          }
        : {}),
    },
  });
  return { payload, text, features: features.length, types, skipped, objects };
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  const summary = [];
  for (const source of SOURCES) {
    const { payload, text, features, types, skipped } = await fetchSource(source);
    const path = resolve(OUT_DIR, `${source.id}.json`);
    const body = JSON.stringify(payload) + '\n';
    await writeFile(path, body);
    const span = spanOfBounds(payload.bounds);
    const lineFeatures = payload.features.filter(
      (object) => object.geometry === 'line',
    ).length;
    const polygonFeatures = payload.features.filter(
      (object) => object.geometry === 'polygon',
    ).length;
    summary.push({
      id: source.id,
      sourceBytes: bytesOf(text),
      featuresAtSource: features,
      geometryTypes: Object.fromEntries(types),
      kept: payload.count,
      skipped: skipped.length,
      vertices: payload.vertices,
      lines: lineFeatures,
      polygons: polygonFeatures,
      lengthKm: payload.lengthKm,
      bounds: payload.bounds,
      spanDegrees: {
        lat: Number(span.lat.toFixed(2)),
        lon: Number(span.lon.toFixed(2)),
      },
      bytes: bytesOf(body),
      file: `public/data/layers/${source.id}.json`,
    });
    if (skipped.length)
      console.log(
        `  objets sans géométrie écartés (${source.id}) : ${skipped
          .map((entry) => `${entry.title || entry.id} — ${entry.reason}`)
          .join(', ')}`,
      );
  }
  console.log(JSON.stringify({ readAt: READ_AT, layers: summary }, null, 2));
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
