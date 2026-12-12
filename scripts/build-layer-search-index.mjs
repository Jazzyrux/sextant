#!/usr/bin/env node
/**
 * Écrit l'index de recherche des couches : un fichier, lu par la recherche.
 *
 * L'index range, pour chaque couche vivante, son nom dans chaque langue, son
 * thème, son pays ou sa couverture, ses variables, sa période, sa licence,
 * l'état de ses données (et le nombre de points publiés), les formes et les
 * rendus que sa fiche de qualification autorise, et sa date de fraîcheur.
 * Une couche sans données entre dans l'index et le dit : elle ne disparaît
 * pas, la recherche la garde et la marque.
 *
 * Les entrées lues ici : les couches du registre des flux mondiaux, les
 * indicateurs de l'atlas et leurs sources localisées, puis les fiches de
 * qualification déjà versionnées dans `services/pipeline/qualification.fiches/`.
 *
 * La sortie vit dans `dist/` : elle se produit au build et ne se versionne
 * jamais. `--out <chemin>` écrit ailleurs, pour un test qui reconstruit.
 *
 * Usage :
 *   node scripts/build-layer-search-index.mjs                 # dist/data/layers-search.json
 *   node scripts/build-layer-search-index.mjs --out /tmp/x.json
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { WORLD_LAYERS, LOCAL_ENTRIES } from '../src/worldFeeds/registry.mjs';
import { ATLAS_GLOBAL_LAYERS } from '../src/layers/atlas/indicators.js';
import { ATLAS_SOURCE_LAYERS } from '../services/pipeline/atlas.mjs';
import { buildSearchIndex, searchIndexText } from '../services/search/layerSearchIndex.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const outIndex = args.indexOf('--out');
const target = outIndex >= 0 ? args[outIndex + 1] : 'dist/data/layers-search.json';
const outPath = resolve(root, target);

/** Les catalogues de langue, lus tels quels : une valeur absente retombe sur le libellé. */
async function readLocales() {
  const dir = resolve(root, 'src/i18n/locales');
  const names = (await readdir(dir)).filter((name) => name.endsWith('.json')).sort();
  const locales = [];
  for (const name of names) {
    const code = name.replace(/\.json$/, '');
    if (code === 'en') continue;
    const catalogue = JSON.parse(await readFile(resolve(dir, name), 'utf8'));
    locales.push({ code, catalogue });
  }
  return locales;
}

/** Les relevés publiés, quand ils existent : points, unité, heure de lecture. */
async function readSnapshots() {
  try {
    const raw = await readFile(resolve(root, 'public/data/layers/index.json'), 'utf8');
    const rows = JSON.parse(raw).layers || [];
    return new Map(rows.map((row) => [row.id, row]));
  } catch {
    return new Map();
  }
}

/** Les fiches de qualification versionnées, une par source. */
async function readFiches() {
  const dir = resolve(root, 'services/pipeline/qualification.fiches');
  const fiches = new Map();
  let names = [];
  try {
    names = (await readdir(dir)).filter((name) => name.endsWith('.json')).sort();
  } catch {
    return fiches;
  }
  for (const name of names) {
    const fiche = JSON.parse(await readFile(resolve(dir, name), 'utf8'));
    if (fiche?.source) fiches.set(fiche.source, fiche);
  }
  return fiches;
}

/** Une couche est définie une fois : le registre, l'atlas et l'atlas local se recoupent. */
function mergeById(rows) {
  const byId = new Map();
  for (const row of rows) {
    const kept = byId.get(row.id);
    if (!kept) {
      byId.set(row.id, { ...row });
      continue;
    }
    for (const [key, value] of Object.entries(row)) {
      if (kept[key] === null || kept[key] === undefined) kept[key] = value;
    }
  }
  return [...byId.values()];
}

/** Les couches vivantes, avant la fiche : registre des flux, atlas, sources localisées. */
function liveLayers(snapshots) {
  const rows = [];
  const push = (layer) => {
    const snapshot = snapshots.get(layer.id);
    rows.push({
      ...layer,
      points: snapshot?.points ?? null,
      readAt: snapshot?.readAt ?? null,
      unit: layer.unit || snapshot?.unit || null,
    });
  };
  for (const entry of WORLD_LAYERS) {
    push({
      id: entry.id,
      label: entry.label,
      theme: entry.category,
      licence: entry.license || null,
      provider: entry.provider || null,
      unit: entry.unit || null,
      fields: entry.fields ? Object.keys(entry.fields) : null,
    });
  }
  for (const entry of LOCAL_ENTRIES) {
    push({
      id: entry.id,
      label: entry.label,
      theme: entry.category,
      licence: entry.license || null,
      provider: entry.provider || null,
      unit: entry.unit || null,
      fields: entry.fields ? Object.keys(entry.fields) : null,
    });
  }
  for (const indicator of ATLAS_GLOBAL_LAYERS) {
    push({
      id: indicator.id,
      label: indicator.label,
      theme: indicator.theme,
      licence: null,
      provider: null,
      unit: null,
      fields: null,
    });
  }
  for (const source of ATLAS_SOURCE_LAYERS) {
    push({
      id: source.id,
      label: source.label,
      theme: source.theme,
      country: source.country,
      area: source.area || null,
      licence: source.licence || null,
      provider: source.portal || source.dataset || null,
      unit: null,
      fields: source.fields ? Object.keys(source.fields) : null,
    });
  }
  return mergeById(rows);
}

export async function writeLayerSearchIndex(path = outPath) {
  const [locales, snapshots, fiches] = await Promise.all([
    readLocales(),
    readSnapshots(),
    readFiches(),
  ]);
  const known = new Set(liveLayers(snapshots).map((layer) => layer.id));
  const layers = liveLayers(snapshots);
  // Une fiche sans couche vivante entre quand même : elle est du savoir.
  for (const fiche of fiches.values()) {
    if (known.has(fiche.source)) continue;
    layers.push({ id: fiche.source, label: fiche.source, points: null, readAt: null });
  }
  const index = buildSearchIndex({ layers, fiches, locales });
  const text = searchIndexText(index);
  if (path) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, text);
  }
  return { index, text };
}

/** Exécuté comme script : `--out` choisit le fichier, sinon `dist/`. */
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  writeLayerSearchIndex(outPath).then(({ index, text }) => {
    const count = index.compte;
    console.log(
      `layers-search.json · ${count.couches} couches · ${count.avecDonnees} avec données · ` +
        `${count.sansDonnees} sans données · ${count.avecFiche} qualifiées · ` +
        `${Buffer.byteLength(text, 'utf8')} octets`,
    );
  });
}
