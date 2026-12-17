#!/usr/bin/env node
/**
 * Vérifie le magasin BAN reproductible et la couche publiée.
 *
 *   npm run ban:verify
 *   npm run ban:verify -- --require-store
 *
 * Sans magasin local (`.gev/pipeline/atlas/ban/manifest.json`), vérifie la
 * couche publiée et rappelle la commande de reconstruction. Avec le magasin,
 * vérifie chaque département : présence des fichiers, octets = count × 20,
 * bornes et compte total. `--require-store` transforme l'absence en échec.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { banStoreDir, readBanManifest } from '../services/pipeline/atlas/france/banStore.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const LAYER = path.join(ROOT, 'public', 'data', 'layers', 'fr-ban-adresses.json');
const RECORD_BYTES = 20;
const requireStore = process.argv.includes('--require-store');

const layer = JSON.parse(readFileSync(LAYER, 'utf8'));
const errors = [];

if (layer.count !== 26_056_276) errors.push(`count publié ${layer.count} ≠ 26056276`);
if (!Array.isArray(layer.departments) || layer.departments.length !== 102) {
  errors.push(`départements publiés ${layer.departments?.length ?? 0} ≠ 102`);
}
if (!Array.isArray(layer.parts) || layer.parts.length !== 5) {
  errors.push(`morceaux publiés ${layer.parts?.length ?? 0} ≠ 5`);
}
for (const part of layer.parts || []) {
  const file = path.join(ROOT, 'public', 'data', 'layers', part.file);
  if (!existsSync(file)) errors.push(`morceau absent : ${part.file}`);
  else if (part.bytes && statSync(file).size !== part.bytes) {
    errors.push(`morceau ${part.file} : ${statSync(file).size} o ≠ ${part.bytes} o`);
  }
}

const dir = banStoreDir();
const manifest = readBanManifest();
let store = { present: false, dir, schema: null, departments: 0, count: 0, bytes: 0 };
if (manifest) {
  store = {
    present: true,
    dir,
    schema: manifest.schema,
    departments: manifest.departments.length,
    count: manifest.count,
    bytes: manifest.bytes,
    failed: manifest.failed?.length ?? 0,
  };
  if (manifest.departments.length !== 102) errors.push(`magasin : ${manifest.departments.length} départements ≠ 102`);
  if (manifest.count !== layer.count) errors.push(`magasin : count ${manifest.count} ≠ ${layer.count}`);
  if (manifest.failed?.length) errors.push(`magasin : ${manifest.failed.length} département(s) en échec`);
  for (const entry of manifest.departments) {
    const bin = path.join(dir, `${entry.code}.bin`);
    const json = path.join(dir, `${entry.code}.json`);
    if (!existsSync(bin)) { errors.push(`magasin : ${entry.code}.bin absent`); continue; }
    if (!existsSync(json)) { errors.push(`magasin : ${entry.code}.json absent`); continue; }
    const expected = entry.count * RECORD_BYTES;
    const actual = statSync(bin).size;
    if (actual !== expected) errors.push(`magasin ${entry.code} : ${actual} o ≠ ${expected} o`);
    const meta = JSON.parse(readFileSync(json, 'utf8'));
    if (meta.count !== entry.count) errors.push(`magasin ${entry.code} : dictionnaire count ${meta.count} ≠ ${entry.count}`);
    if (!Array.isArray(meta.bounds) || meta.bounds.length !== 4) errors.push(`magasin ${entry.code} : bornes absentes`);
  }
} else if (requireStore) {
  errors.push(`magasin absent : ${dir}/manifest.json (lancer npm run ban:build)`);
}

const result = {
  ok: errors.length === 0,
  layer: {
    count: layer.count,
    departments: layer.departments.length,
    parts: layer.parts.length,
    partsBytes: layer.partsBytes,
    store: layer.store,
  },
  storeReproducible: true,
  storeCommand: 'npm run ban:build',
  verifyCommand: 'npm run ban:verify -- --require-store',
  store,
  errors,
};
console.log(JSON.stringify(result, null, 2));
if (errors.length) process.exitCode = 1;
