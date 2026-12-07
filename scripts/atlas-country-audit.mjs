#!/usr/bin/env node
/**
 * Vérifie AU NIVEAU DES DONNÉES qu'une couche de l'atlas ne contient qu'un
 * seul pays.
 *
 * Deux lectures, jamais confondues :
 *  - `source` : le pays porté par chaque point publié (code source ; pour le
 *    réseau Stadtklima Basel, la station a été rattachée par géocodage OSM
 *    inverse, station par station) ;
 *  - `geographic` : le pays que donne la frontière simplifiée Natural Earth
 *    (point-dans-pays). Elle sert de contrôle, pas de vérité aux frontières :
 *    autour de Bâle et sur l'Argentine, elle classe mal des points à quelques
 *    centaines de mètres de la limite (Riehen, Kleinhüningen, Misiones).
 *
 * Sort en erreur si une couche porte plus d'un pays source. Les écarts
 * géographiques sont comptés et listés séparément.
 *
 *   node scripts/atlas-country-audit.mjs [--json chemin]
 */

import fs from 'node:fs';
import path from 'node:path';
import { placeBelow } from '../src/data/placeBelow.js';
import {
  ATLAS_LAYERS,
  ATLAS_SOURCE_LAYERS,
  readCachedSnapshot,
} from '../services/pipeline/atlas.mjs';

const args = process.argv.slice(2);
const jsonIndex = args.indexOf('--json');
const reportPath =
  jsonIndex >= 0 ? args[jsonIndex + 1] : '.gev-logs/atlas-country-audit.json';

// La pureté pays se vérifie au niveau des JEUX SOURCES. Une couche mondiale
// agrège volontairement plusieurs pays ; chaque source, elle, n'en porte qu'un.
const rows = [];
for (const sourceLayer of ATLAS_SOURCE_LAYERS) {
  const snapshot = readCachedSnapshot(sourceLayer.id);
  if (!Array.isArray(snapshot?.points))
    throw new Error(`snapshot source absent : ${sourceLayer.id}`);
  for (const point of snapshot.points) {
    rows.push({
      layer_id: sourceLayer.id,
      source: point.country || sourceLayer.country,
      lat: point.lat,
      lon: point.lon,
      label: sourceLayer.label,
      theme: sourceLayer.theme,
    });
  }
}

/** Ignore les divisions et lieux proches : seul le pays nous intéresse. */
const countryOnly = Object.freeze({
  division: () => null,
  near: () => null,
});

const layers = new Map();
let unresolved = 0;
let borderAnomalyTotal = 0;
const borderAnomalies = [];

for (const row of rows) {
  let layer = layers.get(row.layer_id);
  if (!layer) {
    layer = {
      id: row.layer_id,
      label: row.label,
      theme: row.theme,
      points: 0,
      source: new Map(),
      geographic: new Map(),
      unresolved: 0,
      anomalies: [],
    };
    layers.set(row.layer_id, layer);
  }
  layer.points += 1;
  const source = row.source ?? '(null)';
  layer.source.set(source, (layer.source.get(source) || 0) + 1);

  const place = await placeBelow(row.lat, row.lon, { detail: countryOnly });
  const geographic =
    place?.kind === 'country' && /^[A-Z]{2}$/.test(place.countryCode || '')
      ? place.countryCode
      : null;
  if (geographic) {
    layer.geographic.set(
      geographic,
      (layer.geographic.get(geographic) || 0) + 1,
    );
    if (geographic !== source) {
      const anomaly = {
        layer: row.layer_id,
        source,
        geographic,
        place: place.name,
        lat: row.lat,
        lon: row.lon,
      };
      layer.anomalies.push(anomaly);
      borderAnomalyTotal += 1;
      if (borderAnomalies.length < 50) borderAnomalies.push(anomaly);
    }
  } else {
    layer.unresolved += 1;
    unresolved += 1;
  }
}

const multiCountry = [...layers.values()]
  .filter((layer) => layer.source.size > 1)
  .map((layer) => ({
    id: layer.id,
    label: layer.label,
    points: layer.points,
    countries: Object.fromEntries(layer.source),
  }));

const geographicMultiCountry = [...layers.values()]
  .filter((layer) => layer.geographic.size > 1)
  .map((layer) => ({
    id: layer.id,
    label: layer.label,
    points: layer.points,
    countries: Object.fromEntries(layer.geographic),
    anomalies: layer.anomalies.length,
  }));

const themeMap = new Map();
for (const layer of layers.values()) {
  const entry = themeMap.get(layer.theme) || {
    theme: layer.theme,
    layers: 0,
    countries: new Set(),
  };
  entry.layers += 1;
  for (const code of layer.source.keys()) entry.countries.add(code);
  themeMap.set(layer.theme, entry);
}

const report = {
  generatedAt: new Date().toISOString(),
  schema: 'atlas-source-country-audit/1',
  indicators: ATLAS_LAYERS.length,
  sources: layers.size,
  points: rows.length,
  unresolved,
  multiCountryLayers: multiCountry,
  geographicMultiCountryLayers: geographicMultiCountry,
  borderAnomalyCount: borderAnomalyTotal,
  borderAnomalies,
  byLayer: [...layers.values()].map((layer) => ({
    id: layer.id,
    label: layer.label,
    theme: layer.theme,
    points: layer.points,
    source: Object.fromEntries(layer.source),
    geographic: Object.fromEntries(layer.geographic),
    unresolved: layer.unresolved,
    anomalyCount: layer.anomalies.length,
    anomalyExamples: layer.anomalies.slice(0, 3),
  })),
  themesAcrossLayers: [...themeMap.values()]
    .map((entry) => ({
      theme: entry.theme,
      layers: entry.layers,
      countries: [...entry.countries].sort(),
    }))
    .sort((a, b) => b.layers - a.layers || a.theme.localeCompare(b.theme)),
};

fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);

console.log(
  `${report.indicators} indicateurs mondiaux · ${report.sources} sources · ` +
    `${report.points} points · ` +
    `${multiCountry.length} source(s) multi-pays · ` +
    `${geographicMultiCountry.length} source(s) avec écart géographique · ` +
    `${borderAnomalyTotal} écart(s) source/frontière · ` +
    `${unresolved} point(s) sans pays résolu`,
);
for (const layer of multiCountry) {
  console.log(
    `MULTI ${layer.id} : ${layer.points} points, ` +
      Object.entries(layer.countries)
        .map(([code, n]) => `${n} en ${code}`)
        .join(', '),
  );
}
for (const layer of geographicMultiCountry) {
  console.log(
    `GEO ${layer.id} : ` +
      Object.entries(layer.countries)
        .map(([code, n]) => `${n} en ${code}`)
        .join(', ') +
      ` · ${layer.anomalies} écart(s)`,
  );
}
if (borderAnomalies.length) {
  console.log('Écarts source/frontière, ex. :');
  for (const a of borderAnomalies.slice(0, 8))
    console.log(
      `  ${a.layer} : ${a.lat},${a.lon} source ${a.source} → frontière ${a.geographic} (${a.place})`,
    );
}
console.log(`Rapport : ${reportPath}`);

if (multiCountry.length) process.exit(1);
