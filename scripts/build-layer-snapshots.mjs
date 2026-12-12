#!/usr/bin/env node
/**
 * Écrit un relevé statique par couche lisible, dans le paquet publié.
 *
 * Un site hébergé est statique : `GET /api/world/read?id=…` y renvoie la page
 * elle-même, donc aucun point ne se dessine. Ce script interroge chaque lecteur
 * de couche, une fois, et écrit le résultat dans `public/data/layers/<id>.json`
 * — le même contenu que la route : points, fiches, compte, en-tête de fraîcheur
 * (licence, attribution), et l'heure de lecture. Les fichiers sont versionnés :
 * `npm run build` les copie tels quels dans `dist/`, sans réseau.
 *
 * Le fichier et l'index passent par `scripts/lib/ecrire-releve.mjs` : une seule
 * version de l'écriture, la même que les autres relevés du dépôt. L'index garde
 * les lignes des couches non relues, pour qu'une relecture d'une seule couche
 * ne fasse pas disparaître les autres.
 *
 * Une couche dont la source ne répond pas garde son relevé précédent : un
 * échec de lecture n'est jamais écrit à la place d'un relevé, et le script sort
 * avec le code 1 pour le dire.
 *
 * Le catalogue prend le même chemin : la route `/api/world/catalogue` répond
 * sans réseau, donc son relevé `public/data/catalogue.json` est écrit à côté
 * des couches, par le même gestionnaire de route. Sans lui, le panneau
 * « MONDE EN DIRECT » d'un site statique lit la page HTML de l'hôte.
 *
 * Usage :
 *   node scripts/build-layer-snapshots.mjs            # écrit public/data/layers
 *   node scripts/build-layer-snapshots.mjs --check    # vérifie les fichiers, sans réseau
 *   node scripts/build-layer-snapshots.mjs --catalogue-seul  # seul le catalogue
 *   node scripts/build-layer-snapshots.mjs --id datacenters  # une couche seule
 *   node scripts/build-layer-snapshots.mjs <dossier>  # écrit ailleurs
 */
import { mkdir, readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ecrireReleve, texteReleve } from './lib/ecrire-releve.mjs';
import {
  LOCAL_ENTRIES,
  WORLD_LAYERS,
  isReadable,
  worldEntry,
} from '../src/worldFeeds/registry.mjs';
import { createWorldFeedsHandler } from '../server/providers/worldFeeds.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const check = args.includes('--check');
const catalogueOnly = args.includes('--catalogue-seul');
// `--id <couche>` names the layers to read; every other word is the output
// folder. A value after `--id` is never read as a folder.
const selected = [];
const positional = [];
for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (arg === '--id') {
    selected.push(args[index + 1]);
    index += 1;
    continue;
  }
  if (arg.startsWith('--')) continue;
  positional.push(arg);
}
const target = positional[0];
const outDir = resolve(root, target || 'public/data/layers');
// The catalogue sits beside the layer directory: data/layers/*.json and
// data/catalogue.json share the one `data` folder of the published package.
const dataDir = resolve(outDir, '..');
const cataloguePath = resolve(dataDir, 'catalogue.json');
const indexPath = resolve(outDir, 'index.json');

/**
 * Les entrées qu'un lecteur sait lire ici, sans clé, et qui sont des couches.
 * Une entrée déclarée deux fois est une couche, pas deux : l'index ne la porte
 * qu'une fois.
 */
export function readableLayerIds() {
  return [
    ...new Set(
      [...WORLD_LAYERS, ...LOCAL_ENTRIES]
        .filter((entry) => isReadable(entry))
        .map((entry) => entry.id),
    ),
  ];
}

function fileName(id) {
  return `${id}.json`;
}

function bytesOf(text) {
  return Buffer.byteLength(text, 'utf8');
}

async function readSnapshot(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return null;
  }
}

/** La réponse d'une route, sans passer par un serveur : même code, même corps. */
function routeBody(handler, path) {
  return new Promise((resolve, reject) => {
    let status = 200;
    const res = {
      writeHead(code) {
        status = code;
      },
      end(body) {
        try {
          resolve({ status, body: JSON.parse(body) });
        } catch (error) {
          reject(error);
        }
      },
    };
    Promise.resolve(handler({ method: 'GET', url: path }, res)).catch(reject);
  });
}

/**
 * Écrit le relevé du catalogue : le corps de `/api/world/catalogue`, sans
 * réseau. Le panneau lit ce fichier quand la route ne répond pas en JSON.
 */
async function writeCatalogue(handler) {
  const { status, body } = await routeBody(handler, '/catalogue');
  if (status !== 200 || body?.ok !== true)
    throw new Error(`la route du catalogue a répondu ${status}`);
  const snapshot = {
    ...body,
    snapshot: {
      path: 'data/catalogue.json',
      writtenAt: new Date().toISOString(),
    },
  };
  const text = texteReleve(snapshot);
  await ecrireReleve({
    path: cataloguePath,
    payload: snapshot,
    label: 'catalogue.json',
  });
  const summary = snapshot.summary || {};
  console.log(
    `catalogue.json · ${summary.layers} couches · ${summary.feeds} flux · ${bytesOf(text)} octets`,
  );
}

/**
 * Le catalogue vient du registre local, sans réseau : on vérifie ce que le
 * build écrira, et, quand un relevé est déjà publié, qu'il dit la même chose.
 */
async function checkCatalogue(handler) {
  const { status, body } = await routeBody(handler, '/catalogue');
  const summary = body?.summary || {};
  const layers = body?.layers?.length || 0;
  const feeds = body?.feeds?.length || 0;
  if (
    status !== 200 ||
    body?.ok !== true ||
    layers !== summary.layers ||
    feeds !== summary.feeds
  ) {
    console.error(
      `catalogue · compteurs faux : ${layers}/${summary.layers} couches, ${feeds}/${summary.feeds} flux`,
    );
    return false;
  }
  const published = await readSnapshot(cataloguePath);
  if (
    published &&
    (published.summary?.layers !== layers || published.summary?.feeds !== feeds)
  ) {
    console.error(`${cataloguePath} · relevé publié en retard sur le registre`);
    return false;
  }
  console.log(
    `catalogue · ${layers} couches · ${feeds} flux${published ? ' · relevé publié à jour' : ' · écrit par le build'}`,
  );
  return true;
}

/** The manifest row of one written relevé. */
function manifestRow(payload, bytes) {
  return {
    id: payload.id,
    label: payload.label || payload.id,
    unit: payload.unit || 'points',
    count: payload.count ?? null,
    points: Array.isArray(payload.points) ? payload.points.length : 0,
    records: Array.isArray(payload.records) ? payload.records.length : 0,
    readAt: payload.readAt ?? null,
    bytes,
  };
}

async function main() {
  const allIds = readableLayerIds();
  const unknown = selected.filter((id) => !allIds.includes(id));
  if (unknown.length) {
    console.error(`couche non lisible ici : ${unknown.join(', ')}`);
    process.exit(1);
  }
  const ids = selected.length ? selected : allIds;

  if (check) {
    let missing = 0;
    if (!(await checkCatalogue(createWorldFeedsHandler({}).handle)))
      missing += 1;
    const publishedIndex = await readSnapshot(indexPath);
    const indexed = new Set((publishedIndex?.layers || []).map((row) => row.id));
    let layersMissing = 0;
    for (const id of ids) {
      const path = resolve(outDir, fileName(id));
      const payload = await readSnapshot(path);
      if (!payload || payload.ok !== true) {
        console.error(`manquant ou illisible : ${fileName(id)}`);
        layersMissing += 1;
        missing += 1;
        continue;
      }
      if (!indexed.has(id)) {
        console.error(`absent de index.json : ${fileName(id)}`);
        missing += 1;
      }
      const bytes = (await stat(path)).size;
      console.log(
        `${fileName(id)} · ${payload.count} ${payload.unit || 'points'} · ${payload.points?.length || 0} points · ${bytes} octets`,
      );
    }
    console.log(
      `${ids.length - layersMissing}/${ids.length} relevés lisibles dans ${outDir}`,
    );
    process.exit(missing ? 1 : 0);
  }

  await mkdir(outDir, { recursive: true });
  const reader = createWorldFeedsHandler({});
  // Relecture d'une couche : les lignes des autres restent dans l'index.
  const rowsById = new Map();
  const previousIndex = await readSnapshot(indexPath);
  for (const row of previousIndex?.layers || [])
    if (row?.id) rowsById.set(row.id, row);
  let failed = 0;
  let total = 0;

  // The catalogue needs no network: it is written before any layer, so a site
  // published after a failed read still shows its list.
  await writeCatalogue(reader.handle);
  if (catalogueOnly) {
    process.exit(0);
  }

  for (const id of ids) {
    const entry = worldEntry(id);
    const payload = await reader.read(entry);
    const path = resolve(outDir, fileName(id));
    if (payload?.ok !== true) {
      const kept = rowsById.get(id);
      console.error(
        `échec ${id} : ${payload?.reason || 'lecture impossible'}` +
          (kept ? ' — relevé précédent conservé' : ' — aucun relevé'),
      );
      failed += 1;
      continue;
    }
    const snapshot = {
      ...payload,
      // The file names itself: a reader holding it knows its entry.
      snapshot: {
        entry: id,
        path: `data/layers/${fileName(id)}`,
        writtenAt: new Date().toISOString(),
      },
    };
    await ecrireReleve({ path, payload: snapshot, label: fileName(id) });
    const bytes = bytesOf(texteReleve(snapshot));
    total += bytes;
    rowsById.set(id, manifestRow(snapshot, bytes));
    console.log(
      `${fileName(id)} · ${snapshot.count} ${snapshot.unit || 'points'} · ${rowsById.get(id).points} points · ${bytes} octets`,
    );
  }

  // The route and the files are the same payload; the index names only the
  // ones the directory holds, in the registry's order.
  const index = {
    writtenAt: new Date().toISOString(),
    layers: allIds.filter((id) => rowsById.has(id)).map((id) => rowsById.get(id)),
  };
  const indexText = texteReleve(index);
  await ecrireReleve({ path: indexPath, payload: index, label: 'index.json' });

  console.log(
    `${index.layers.length}/${allIds.length} relevés · ${total} octets + index ${bytesOf(indexText)} octets · ${outDir}`,
  );
  process.exit(failed ? 1 : 0);
}

await main();
