#!/usr/bin/env node
/**
 * Le catalogue de données de l'application, tiré du recensement CKAN.
 *
 *   node scripts/ckan-catalogue.mjs                 # écrit public/data/catalogue
 *   node scripts/ckan-catalogue.mjs --out <dossier> # ailleurs
 *   node scripts/ckan-catalogue.mjs --json          # le manifeste en JSON
 *
 * Une entrée par jeu réellement lisible (CSV, JSON, GeoJSON, XML, API) :
 * identifiant stable, titre, éditeur, format, licence, URL de la ressource,
 * nombre d'objets mesuré, et une géographie (point lu, sinon la forme du pays).
 */
import path from 'node:path';

import {
  CKAN_CATALOGUE_HEATMAP_MIN,
  buildCkanCatalogue,
} from '../services/pipeline/ckanCatalogue.mjs';
import { censusFile, closeCensus, openCensus } from '../services/pipeline/ckanCensus.mjs';
import { geocodeCatalogueLocations } from '../services/pipeline/cataloguePoint.mjs';

function option(name, fallback = null) {
  const index = process.argv.indexOf(name);
  if (index < 0) return fallback;
  return process.argv[index + 1] ?? fallback;
}

const json = process.argv.includes('--json');
const file = option('--file', censusFile());
const outDir = option('--out', 'public/data/catalogue');
const geocodeEnabled = !process.argv.includes('--no-geocode');
const geocodeBudget = Math.max(0, Number(option('--geocode-budget', 300)) || 0);
const db = openCensus({ file });
try {
  const geocoded = geocodeEnabled
    ? await geocodeCatalogueLocations({
        db,
        cacheFile: path.resolve('.gev/pipeline/ckan/geocode-cache.json'),
        budget: geocodeBudget,
      })
    : null;
  const result = buildCkanCatalogue({ db, outDir: path.resolve(outDir), geocoded });
  if (json) {
    console.log(JSON.stringify(result, null, 1));
  } else {
    console.log(
      `${result.total.toLocaleString('fr-FR')} entrées · ${result.layers.length} couches · heatmap au-delà de ${CKAN_CATALOGUE_HEATMAP_MIN} objets · ${result.file}`,
    );
    for (const layer of result.layers)
      console.log(
        `- ${layer.layer.padEnd(20)} ${String(layer.count).padStart(7)} entrées · ${String(layer.objects).padStart(7)} objets · ${layer.render} · ${Math.round(layer.bytes / 1024)} Ko`,
      );
  }
} finally {
  closeCensus(db);
}
