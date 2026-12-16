#!/usr/bin/env node
/**
 * Le catalogue CKAN en morceaux prêts pour une Release.
 *
 * Le recensement écrit une entrée par jeu lisible. Ce script en fait des
 * morceaux de 2 000 entrées (un fichier reste petit pour un navigateur), un
 * manifeste `public/data/catalogue/ckan.json` qui ne porte que les comptes et
 * les URL, et rien d'autre dans git.
 *
 *   node scripts/ckan-catalogue-parts.mjs                  # URL locales
 *   node scripts/ckan-catalogue-parts.mjs --tag ckan-2026-12-14  # URL de Release
 *
 * Les morceaux vont dans `.gev/pipeline/ckan/parts/` : jamais dans git, jamais
 * dans `public/`. Seul le manifeste est versionné.
 */
import fs from 'node:fs';
import path from 'node:path';

import { CKAN_CATALOGUE_VERSION, buildCkanCatalogue } from '../services/pipeline/ckanCatalogue.mjs';
import { censusFile, closeCensus, openCensus } from '../services/pipeline/ckanCensus.mjs';
import { geocodeCatalogueLocations } from '../services/pipeline/cataloguePoint.mjs';
import { countryCentre } from '../services/pipeline/countryCentre.mjs';

function option(name, fallback = null) {
  const index = process.argv.indexOf(name);
  if (index < 0) return fallback;
  return process.argv[index + 1] ?? fallback;
}

const tag = option('--tag', null);
const perPart = Math.max(100, Number(option('--per-part', 2000)) || 2000);
const workDir = path.resolve(option('--dir', '.gev/pipeline/ckan'));
const rawDir = path.join(workDir, 'catalogue-raw');
const partsDir = path.join(workDir, 'parts');
const manifestFile = path.resolve(option('--manifest', 'public/data/catalogue/ckan.json'));
const RELEASE = 'https://github.com/Jazzyrux/sextant/releases/download';

fs.rmSync(partsDir, { recursive: true, force: true });
fs.mkdirSync(partsDir, { recursive: true });
fs.mkdirSync(path.dirname(manifestFile), { recursive: true });

const allowEmpty = process.argv.includes('--allow-empty');
const geocodeEnabled = !process.argv.includes('--no-geocode');
const geocodeBudget = Math.max(0, Number(option('--geocode-budget', 300)) || 0);
const db = openCensus({ file: option('--file', censusFile()) });
let built;
let progress = null;
try {
  const geocoded = geocodeEnabled
    ? await geocodeCatalogueLocations({
        db,
        cacheFile: path.join(workDir, 'geocode-cache.json'),
        budget: geocodeBudget,
      })
    : null;
  built = buildCkanCatalogue({ db, outDir: rawDir, geocoded });
  // L'état du recensement part dans le manifeste : l'écran et l'API montrent
  // le curseur, pas seulement le nombre d'entrées.
  const total = db.prepare('SELECT COUNT(*) AS n FROM census_datasets').get();
  const pending = db.prepare("SELECT COUNT(*) AS n FROM census_datasets WHERE status = 'pending'").get();
  const points = db.prepare('SELECT COUNT(*) AS n FROM census_points').get();
  const portals = db.prepare('SELECT COUNT(*) AS n FROM census_portals').get();
  progress = {
    datasets: Number(total?.n) || 0,
    pending: Number(pending?.n) || 0,
    examined: (Number(total?.n) || 0) - (Number(pending?.n) || 0),
    points: Number(points?.n) || 0,
    portals: Number(portals?.n) || 0
  };
} finally {
  closeCensus(db);
}

if (!built.total && !allowEmpty) {
  // Un passage sans base ne doit pas écraser un catalogue qui existe : on
  // s'arrête sur une erreur explicite, sans écrire ni manifeste ni morceau.
  throw new Error(
    'catalogue vide : aucune entrée lisible dans la base, rien n\'est écrit (utiliser --allow-empty pour forcer)'
  );
}

const layers = [];
let partTotal = 0;
let objectsTotal = 0;
for (const info of built.layers) {
  const raw = JSON.parse(fs.readFileSync(path.join(rawDir, `${info.layer}.json`), 'utf8'));
  const entries = raw.entries || [];
  const parts = [];
  for (let start = 0; start < entries.length; start += perPart) {
    const chunk = entries.slice(start, start + perPart);
    const number = String(parts.length + 1).padStart(3, '0');
    const name = `${info.layer}.part-${number}.json`;
    const payload = {
      version: CKAN_CATALOGUE_VERSION,
      layer: info.layer,
      country: info.country,
      bbox: info.bbox,
      offset: start,
      count: chunk.length,
      entries: chunk,
    };
    const text = JSON.stringify(payload);
    fs.writeFileSync(path.join(partsDir, name), text);
    parts.push({
      name,
      count: chunk.length,
      bytes: Buffer.byteLength(text),
      url: tag ? `${RELEASE}/${tag}/${name}` : `data/catalogue/parts/${name}`,
    });
    partTotal += 1;
  }
  objectsTotal += Number(info.objects) || 0;
  layers.push({
    layer: info.layer,
    portal: info.portal,
    country: info.country,
    bbox: info.bbox,
    render: info.render,
    count: info.count,
    objects: info.objects,
    derived: info.derived,
    blocked: info.blocked,
    parts,
  });
}

const centres = {};
for (const layer of layers) {
  if (!layer.country || centres[layer.country]) continue;
  const centre = countryCentre(layer.country);
  if (centre)
    centres[layer.country] = { name: centre.name, code3: centre.code3, lat: centre.lat, lon: centre.lon };
}
const manifest = {
  version: 'ckan-catalogue/2',
  generatedAt: new Date().toISOString(),
  tag,
  total: built.total,
  portals: layers.length,
  objects: objectsTotal,
  derived: layers.reduce((sum, layer) => sum + (Number(layer.derived) || 0), 0),
  blocked: layers.reduce((sum, layer) => sum + (Number(layer.blocked) || 0), 0),
  parts: partTotal,
  census: progress,
  relay: '/api/catalogue/asset?url=',
  centres,
  layers,
};
fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 1));
// Le manifeste est aussi un asset de Release : l'écran le lit par le relais,
// sans redéploiement à chaque nouveau recensement.
fs.writeFileSync(path.join(partsDir, 'ckan.json'), JSON.stringify(manifest, null, 1));

const bytes = layers.reduce((sum, layer) => sum + layer.parts.reduce((s, part) => s + part.bytes, 0), 0);
console.log(
  JSON.stringify(
    {
      entries: built.total,
      layers: layers.length,
      parts: partTotal,
      objects: objectsTotal,
      bytes,
      megabytes: Math.round(bytes / 1024 / 1024),
      manifest: manifestFile,
      partsDir,
      tag,
    },
    null,
    1,
  ),
);
