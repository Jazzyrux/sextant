/**
 * Une couche déclarée ne reste jamais vide.
 *
 * Le défaut mesuré : `au-brisbane-catchments` était déclarée dans le registre
 * et dans l'index de recherche, avec un lecteur, mais sans relevé publié et
 * sans fiche. La recherche trouvait la couche, puis affichait « aucune donnée
 * relevée ». Ce test compare, dans les deux sens, les sources déclarées aux
 * lignes de `public/data/layers/index.json` (versionné, c'est lui que lit la
 * recherche) et aux fiches de qualification. Un relevé de couche est un cache
 * non versionné : quand le fichier est présent, son compte doit être celui de
 * l'index ; quand il est absent, l'index reste la vérité publiée.
 *
 * Aucun réseau : tout est lu sur le disque.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { ATLAS_SOURCE_LAYERS } from './runtime.mjs';

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..',
);
const LAYERS_DIR = path.join(ROOT, 'public/data/layers');
const FICHES_DIR = path.join(ROOT, 'services/pipeline/qualification.fiches');

function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function publishedRows() {
  const index = readJson(path.join(LAYERS_DIR, 'index.json'), { layers: [] });
  return new Map(
    (Array.isArray(index.layers) ? index.layers : []).map((row) => [row.id, row]),
  );
}

/**
 * Les couches qui ont un relevé sur le disque.
 *
 * Un relevé au-delà de 25 Mo est publié découpé : `france-rail.parts.json` et
 * ses `france-rail.part-01.json`… appartiennent à la couche `france-rail`, et
 * ne sont pas des couches à eux seuls.
 */
function publishedFiles() {
  const ids = new Set();
  for (const name of fs.readdirSync(LAYERS_DIR)) {
    if (!name.endsWith('.json') || name === 'index.json') continue;
    const base = name.slice(0, -'.json'.length);
    const part = /^(.+)\.parts?(-\d+)?$/.exec(base);
    ids.add(part ? part[1] : base);
  }
  return ids;
}

/** Le relevé d'une couche : un fichier, ou l'index et ses morceaux réunis. */
function readLayerPayload(id) {
  const single = path.join(LAYERS_DIR, `${id}.json`);
  if (fs.existsSync(single)) return readJson(single, null);
  const index = readJson(path.join(LAYERS_DIR, `${id}.parts.json`), null);
  if (!index || !Array.isArray(index.parts)) return null;
  const features = [];
  for (const part of index.parts) {
    const body = readJson(path.join(LAYERS_DIR, part.file), null);
    if (!body || !Array.isArray(body.features)) return null;
    features.push(...body.features);
  }
  return { ...(index.header || {}), ok: true, id, count: index.count, features };
}

function fiches() {
  return new Set(
    fs
      .readdirSync(FICHES_DIR)
      .filter((name) => name.endsWith('.json'))
      .map((name) => name.slice(0, -'.json'.length)),
  );
}

test('chaque source déclarée a une ligne d’index avec des données', () => {
  const rows = publishedRows();
  const files = publishedFiles();
  const missing = [];
  for (const source of ATLAS_SOURCE_LAYERS) {
    const row = rows.get(source.id);
    if (!row) {
      missing.push(`${source.id} : absent de index.json`);
      continue;
    }
    if (!(Number(row.count) > 0)) missing.push(`${source.id} : compte nul`);
    if (!files.has(source.id)) continue;
    const payload = readLayerPayload(source.id);
    if (!payload || payload.ok !== true) {
      missing.push(`${source.id} : relevé illisible`);
      continue;
    }
    if (Number(payload.count) !== Number(row.count))
      missing.push(
        `${source.id} : index ${row.count} ≠ relevé ${payload.count}`,
      );
    // Un relevé à fiches compte ses lignes ; une couche ponctuelle ses points.
    const lines = Array.isArray(payload.points) ? payload.points.length : 0;
    const records = Array.isArray(payload.records) ? payload.records.length : 0;
    if (lines <= 0 && records <= 0 && !payload.external)
      missing.push(`${source.id} : relevé sans point ni ligne`);
  }
  assert.deepEqual(missing, [], missing.join('\n'));
});

test('chaque relevé présent a sa ligne d’index, et réciproquement', () => {
  const rows = publishedRows();
  const files = publishedFiles();
  // Un clone neuf n'a que l'index : les relevés sont des caches non versionnés.
  // La correspondance ne se vérifie que là où des relevés ont été écrits.
  if (files.size === 0) return;
  const orphanFiles = [...files].filter((id) => !rows.has(id));
  assert.deepEqual(orphanFiles, [], `fichiers sans ligne : ${orphanFiles.join(', ')}`);
  const rowsWithoutFile = [...rows.keys()].filter((id) => !files.has(id));
  assert.deepEqual(
    rowsWithoutFile,
    [],
    `lignes d’index sans fichier : ${rowsWithoutFile.join(', ')}`,
  );
});

test('une couche déclarée sans donnée doit au moins avoir une fiche', () => {
  const rows = publishedRows();
  const knownFiches = fiches();
  const naked = [];
  for (const source of ATLAS_SOURCE_LAYERS) {
    const row = rows.get(source.id);
    const count = Number(row?.count) || 0;
    if (count <= 0 && !knownFiches.has(source.id))
      naked.push(`${source.id} : ni donnée (index ${row?.count ?? 0}) ni fiche`);
  }
  assert.deepEqual(naked, [], naked.join('\n'));
});

test('Brisbane : 58 bassins posés au centroïde, le motif est déclaré', () => {
  const row = publishedRows().get('au-brisbane-catchments');
  assert.ok(row, 'ligne absente de index.json');
  assert.equal(Number(row.count), 58);
  const file = path.join(LAYERS_DIR, 'au-brisbane-catchments.json');
  if (fs.existsSync(file)) {
    const payload = readJson(file, null);
    assert.equal(payload.ok, true);
    assert.equal(payload.count, 58);
    assert.equal(payload.points.length, 58);
    for (const point of payload.points)
      assert.match(String(point.meta || ''), /position : polygon-centroid/);
  }
  const fiche = readJson(
    path.join(FICHES_DIR, 'au-brisbane-catchments.json'),
    null,
  );
  assert.ok(fiche, 'fiche absente');
  assert.equal(fiche.positionEstimated, true);
  assert.equal(fiche.positionBasis, 'polygon-centroid');
  assert.match(fiche.licence, /^CC BY 4\.0/);
});
