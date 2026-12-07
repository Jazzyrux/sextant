#!/usr/bin/env node
/**
 * Couverture de l'inventaire de découverte : chaque ressource ponctuelle
 * mesurée est-elle lue par au moins une couche publiée ? Écrit un rapport
 * JSON, sans réseau.
 *
 *   node scripts/atlas-resource-coverage.mjs
 */

import fs from 'node:fs';
import path from 'node:path';

import {
  ATLAS_CACHE_DIR,
  ATLAS_SOURCE_LAYERS,
  readCachedSnapshot,
} from '../services/pipeline/atlas.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const discoveryPath = path.join(ROOT, '.gev/pipeline/atlas/discovery.json');
const reportPath = path.join(ROOT, '.gev-logs/atlas-resource-coverage.json');

const discovery = JSON.parse(fs.readFileSync(discoveryPath, 'utf8'));
const layerByUrl = new Map();
for (const layer of ATLAS_SOURCE_LAYERS) {
  for (const url of [layer.resourceUrl, ...(layer.resourceUrls || [])]) {
    const list = layerByUrl.get(url) || [];
    list.push(layer.id);
    layerByUrl.set(url, list);
  }
}

const resources = [];
for (const portal of discovery.portals || []) {
  for (const resource of portal.resources || []) {
    if (!(Number(resource.points) > 0)) continue;
    const layers = layerByUrl.get(resource.url) || [];
    resources.push({
      portal: portal.id,
      portalLabel: portal.label,
      dataset: resource.dataset,
      url: resource.url,
      measuredPoints: Number(resource.points),
      layers,
      covered: layers.length > 0,
    });
  }
}

const layerIds = [...new Set(resources.flatMap((row) => row.layers))];
const output = {
  generatedAt: new Date().toISOString(),
  cacheDirectory: ATLAS_CACHE_DIR,
  resources: resources.length,
  covered: resources.filter((row) => row.covered).length,
  missing: resources.filter((row) => !row.covered).length,
  layers: layerIds.length,
  pointsInCoveringLayers: layerIds.reduce((sum, id) => {
    const snapshot = readCachedSnapshot(id);
    return sum + (Number(snapshot?.count) || 0);
  }, 0),
  rows: resources,
};

fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, `${JSON.stringify(output, null, 2)}\n`);

console.log(
  `${output.covered}/${output.resources} ressources ponctuelles couvertes · ` +
    `${output.layers} couches · ${output.pointsInCoveringLayers} points ` +
    `· ${output.missing} manquante(s)`,
);
if (output.missing) {
  for (const row of resources.filter((item) => !item.covered))
    console.log(`MANQUE ${row.portal} · ${row.dataset} · ${row.url}`);
  process.exit(1);
}
