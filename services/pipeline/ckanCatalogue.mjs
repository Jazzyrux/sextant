/**
 * Le catalogue de données de l'application, tiré du recensement CKAN.
 *
 * Le recensement dit ce que chaque jeu publie ; ce module en fait une entrée de
 * catalogue, une par jeu réellement lisible : identifiant stable, titre,
 * éditeur, format, licence, URL de la ressource, nombre d'objets mesuré, et une
 * géographie (point lu, sinon la forme du pays). Aucun jeu n'est écarté pour
 * absence de coordonnées : un jeu qui ne nomme qu'un pays reçoit la bbox du
 * pays, et le champ `geography.basis` dit d'où vient la géographie.
 *
 * Un jeu de plus de 5 000 objets s'affiche par défaut en heatmap de densité ;
 * en dessous, le semis de points. Le mode est écrit dans l'entrée, pas deviné
 * par l'écran.
 *
 * Le catalogue est écrit en un fichier par couche de portail, plus un manifeste
 * qui porte les comptes : la page ne charge pas 120 000 entrées pour en lire
 * une.
 */
import fs from 'node:fs';
import path from 'node:path';

import { CKAN_PORTAL_SOURCE, openCensus } from './ckanCensus/schema.mjs';
import { countryPack } from './ckanCensus/geography.mjs';

export const CKAN_CATALOGUE_VERSION = 'ckan-catalogue/1';
/** Au-delà de ce nombre d'objets, le rendu par défaut est une heatmap. */
export const CKAN_CATALOGUE_HEATMAP_MIN = 5000;

/** `heatmap` au-delà du seuil, `points` sinon. Une seule règle, partagée. */
export function renderModeFor(count) {
  return (Number(count) || 0) > CKAN_CATALOGUE_HEATMAP_MIN ? 'heatmap' : 'points';
}

/** Les formats que le lecteur générique du recensement sait ouvrir. */
const READABLE_FORMAT =
  /^(csv|tsv|json|geojson|xml|kml|xlsx?|ods|api|arcgis|wfs|parquet|txt|rss|atom)$/i;

/** Le meilleur couple ressource + format d'un jeu, ou null. */
export function readableResourceOf(resources) {
  if (!Array.isArray(resources)) return null;
  const usable = resources.filter((resource) => resource?.url || resource?.datastore);
  // Un service géographique passe devant un fichier : il porte des géométries.
  const rank = (resource) => {
    const kind = String(resource?.kind || '').toLowerCase();
    if (resource?.geo === true || kind === 'wfs' || kind === 'arcgis') return 0;
    if (kind === 'geojson' || kind === 'kml') return 1;
    if (kind === 'api') return 2;
    if (kind === 'tabular') return 3;
    if (kind === 'json') return 4;
    return 5;
  };
  for (const resource of [...usable].sort((left, right) => rank(left) - rank(right))) {
    const format = String(resource?.format || resource?.kind || '').trim();
    if (!READABLE_FORMAT.test(format)) continue;
    return { resource, format: format.toUpperCase() };
  }
  return null;
}

function resourcesOf(row) {
  if (Array.isArray(row.resources)) return row.resources;
  try {
    const parsed = JSON.parse(row.resources || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Une entrée de catalogue pour un jeu. `point` vient du recensement quand il
 * existe ; sinon la géographie est celle du pays, et `basis` le dit.
 */
export function catalogueEntryOf(row, { label = null, point = null, now = new Date().toISOString() } = {}) {
  const readable = readableResourceOf(resourcesOf(row));
  if (!readable) return null;
  const country = String(row.country || '').toUpperCase() || null;
  const pack = country ? countryPack(country) : null;
  const objects = Number(row.points) || 0;
  // La bbox du pays est écrite une fois par couche, dans le manifeste : la
  // répéter dans 30 000 entrées ferait un catalogue de dizaines de mégaoctets
  // pour la même forme.
  const geography = point && Number.isFinite(Number(point.lat)) && Number.isFinite(Number(point.lon))
    ? {
        basis: 'point-lu',
        point: { lat: Number(point.lat), lon: Number(point.lon), name: point.name || null },
      }
    : country
      ? { basis: pack?.bbox ? 'pays-derive' : 'pays', country }
      : { basis: 'aucune' };
  return {
    id: `ckan:${row.portal}:${row.id}`,
    title: String(row.title || row.name || row.id).slice(0, 300),
    publisher: row.organization || label || row.portal,
    portal: row.portal,
    layer: CKAN_PORTAL_SOURCE[row.portal] || `ckan-${String(row.portal).replace(/[^a-z0-9]+/gi, '-')}`,
    format: readable.format,
    licence: row.licence || 'Licence non publiée par le portail',
    url: readable.resource.url
      ? String(readable.resource.url)
      : String(row.url || readable.resource.datastore || ''),
    objects,
    render: renderModeFor(objects),
    country,
    geography,
  };
}

/**
 * Écrit le catalogue : un fichier par couche de portail, et un manifeste.
 * Le manifeste porte le compte, le mode de rendu et les octets écrits, pour
 * que l'écran sache quoi charger sans lire les fichiers.
 */
export function buildCkanCatalogue({
  db = openCensus(),
  outDir = 'public/data/catalogue',
  now = new Date().toISOString(),
} = {}) {
  const target = path.resolve(outDir);
  fs.mkdirSync(target, { recursive: true });
  const portals = db.prepare(`SELECT * FROM census_portals ORDER BY id`).all();
  const labelOf = new Map(portals.map((portal) => [portal.id, portal.label]));
  const select = db.prepare(`
    SELECT d.*, p.lat AS point_lat, p.lon AS point_lon, p.name AS point_name
    FROM census_datasets d
    LEFT JOIN census_points p
      ON p.dataset_id = d.id
     AND p.seq = (SELECT MIN(seq) FROM census_points WHERE dataset_id = d.id)
    WHERE d.resources IS NOT NULL AND d.resources <> '[]'
    ORDER BY d.portal, d.id
  `);
  const byLayer = new Map();
  let total = 0;
  for (const row of select.iterate()) {
    const entry = catalogueEntryOf(row, {
      label: labelOf.get(row.portal) || row.portal,
      point: {
        lat: row.point_lat,
        lon: row.point_lon,
        name: row.point_name,
      },
      now,
    });
    if (!entry) continue;
    const list = byLayer.get(entry.layer) || [];
    list.push(entry);
    byLayer.set(entry.layer, list);
    total += 1;
  }
  const layers = [];
  for (const [layer, entries] of [...byLayer].sort((left, right) => left[0].localeCompare(right[0]))) {
    const objects = entries.reduce((sum, entry) => sum + (Number(entry.objects) || 0), 0);
    // Le rendu de la couche suit son nombre d'objets mesurés.
    const render = renderModeFor(objects);
    const bbox = countryPack(entries[0].country)?.bbox || null;
    const payload = {
      version: CKAN_CATALOGUE_VERSION,
      layer,
      portal: entries[0].portal,
      country: entries[0].country,
      bbox,
      render,
      objects,
      count: entries.length,
      generatedAt: now,
      entries: entries.map((entry) => ({ ...entry, render })),
    };
    const file = path.join(target, `${layer}.json`);
    const text = JSON.stringify(payload);
    fs.writeFileSync(file, text);
    layers.push({
      layer,
      portal: entries[0].portal,
      country: entries[0].country,
      bbox,
      count: entries.length,
      objects,
      render,
      bytes: Buffer.byteLength(text),
      url: `data/catalogue/${layer}.json`,
    });
  }
  const manifest = {
    version: CKAN_CATALOGUE_VERSION,
    generatedAt: now,
    method: 'recensement CKAN : une entrée par jeu réellement lisible',
    total,
    layers,
  };
  const manifestText = JSON.stringify(manifest, null, 1);
  fs.writeFileSync(path.join(target, 'ckan.json'), manifestText);
  return { ok: true, total, layers, bytes: Buffer.byteLength(manifestText), file: path.join(target, 'ckan.json') };
}
