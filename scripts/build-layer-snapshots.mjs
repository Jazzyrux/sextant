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
 *   node scripts/build-layer-snapshots.mjs <dossier>  # écrit ailleurs
 */
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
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
const target = args.find((arg) => !arg.startsWith('--'));
const outDir = resolve(root, target || 'public/data/layers');
// The catalogue sits beside the layer directory: data/layers/*.json and
// data/catalogue.json share the one `data` folder of the published package.
const dataDir = resolve(outDir, '..');
const cataloguePath = resolve(dataDir, 'catalogue.json');

/** Les entrées qu'un lecteur sait lire ici, sans clé, et qui sont des couches. */
export function readableLayerIds() {
  return [...WORLD_LAYERS, ...LOCAL_ENTRIES]
    .filter((entry) => isReadable(entry))
    .map((entry) => entry.id);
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
  const text = `${JSON.stringify(snapshot)}\n`;
  await writeFile(cataloguePath, text, 'utf8');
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
    console.error(
      `${cataloguePath} · relevé publié en retard sur le registre`,
    );
    return false;
  }
  console.log(
    `catalogue · ${layers} couches · ${feeds} flux${published ? ' · relevé publié à jour' : ' · écrit par le build'}`,
  );
  return true;
}

async function main() {
  const ids = readableLayerIds();

  if (check) {
    let missing = 0;
    if (!(await checkCatalogue(createWorldFeedsHandler({}).handle)))
      missing += 1;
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
  const manifest = [];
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
      const kept = await readSnapshot(path);
      console.error(
        `échec ${id} : ${payload?.reason || 'lecture impossible'}` +
          (kept ? ' — relevé précédent conservé' : ' — aucun relevé'),
      );
      failed += 1;
      if (kept) manifest.push(manifestRow(kept, path));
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
    const text = `${JSON.stringify(snapshot)}\n`;
    await writeFile(path, text, 'utf8');
    const bytes = bytesOf(text);
    total += bytes;
    manifest.push({
      id,
      label: snapshot.label || id,
      unit: snapshot.unit || 'points',
      count: snapshot.count ?? null,
      points: Array.isArray(snapshot.points) ? snapshot.points.length : 0,
      records: Array.isArray(snapshot.records) ? snapshot.records.length : 0,
      readAt: snapshot.readAt ?? null,
      bytes,
    });
    console.log(
      `${fileName(id)} · ${snapshot.count} ${snapshot.unit || 'points'} · ${manifest.at(-1).points} points · ${bytes} octets`,
    );
  }

  const index = {
    writtenAt: new Date().toISOString(),
    // The route and the files are the same payload; the reader names only the
    // ones it wrote, so a missing file is a missing layer, never a zero.
    layers: manifest,
  };
  const indexText = `${JSON.stringify(index, null, 1)}\n`;
  await writeFile(resolve(outDir, 'index.json'), indexText, 'utf8');

  console.log(
    `${manifest.length}/${ids.length} relevés · ${total} octets + index ${bytesOf(indexText)} octets · ${outDir}`,
  );
  process.exit(failed ? 1 : 0);
}

function manifestRow(payload, path) {
  return {
    id: payload.id,
    label: payload.label || payload.id,
    unit: payload.unit || 'points',
    count: payload.count ?? null,
    points: Array.isArray(payload.points) ? payload.points.length : 0,
    records: Array.isArray(payload.records) ? payload.records.length : 0,
    readAt: payload.readAt ?? null,
    bytes: 0,
    path,
  };
}

await main();
