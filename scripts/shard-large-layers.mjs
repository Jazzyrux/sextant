#!/usr/bin/env node
/**
 * Découpe dans `dist/` les relevés de points qui dépassent la limite de 25 Mio
 * par fichier du déploiement. Le relevé source du dépôt n'est pas modifié.
 *
 * Un relevé volumineux devient :
 *   data/layers/<id>.json          l'en-tête et `parts: [{file, count, bytes}]`
 *   data/layers/<id>.part-NN.json  les points, jamais coupés en deux
 * et son entrée d'index reçoit `parts` (nombre entier) et `bytes` (somme réelle).
 *
 * Usage : node scripts/shard-large-layers.mjs [racine=dist]
 */
import { readFile, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const root = resolve(process.argv[2] || 'dist');
const dir = join(root, 'data/layers');
const FILE_LIMIT = 25 * 1024 * 1024;
const PART_TARGET = 18 * 1024 * 1024;

async function main() {
  const indexPath = join(dir, 'index.json');
  const index = JSON.parse(await readFile(indexPath, 'utf8'));
  const done = [];
  for (const desc of index.layers || []) {
    if (!desc?.id) continue;
    const sourcePath = join(dir, `${desc.id}.json`);
    let bytes;
    try {
      bytes = (await stat(sourcePath)).size;
    } catch {
      continue;
    }
    if (bytes <= FILE_LIMIT) continue;
    const payload = JSON.parse(await readFile(sourcePath, 'utf8'));
    if (!Array.isArray(payload.points) || !payload.points.length) continue;
    if (Array.isArray(payload.parts) && payload.parts.length) continue;

    const { points, parts: _oldParts, ...header } = payload;
    const emptyPart = Buffer.byteLength(JSON.stringify({ ...header, points: [] }), 'utf8');
    if (emptyPart >= PART_TARGET) throw new Error(`En-tête trop lourd pour ${desc.id}`);
    const pointBudget = PART_TARGET - emptyPart;
    const parts = [];
    let batch = [];
    let batchBytes = 0;
    const flush = async () => {
      if (!batch.length) return;
      const file = `${desc.id}.part-${String(parts.length + 1).padStart(2, '0')}.json`;
      const buffer = Buffer.from(JSON.stringify({ ...header, points: batch }), 'utf8');
      await writeFile(join(dir, file), buffer);
      parts.push({ file, count: batch.length, bytes: buffer.byteLength });
      batch = [];
      batchBytes = 0;
    };
    for (const point of points) {
      const size = Buffer.byteLength(JSON.stringify(point), 'utf8') + 1;
      if (batch.length && batchBytes + size > pointBudget) await flush();
      batch.push(point);
      batchBytes += size;
    }
    await flush();
    const manifest = { ...header, parts };
    await writeFile(sourcePath, JSON.stringify(manifest));
    desc.parts = parts.length;
    desc.bytes = parts.reduce((sum, part) => sum + part.bytes, 0);
    done.push(`${desc.id}: ${parts.length} morceaux`);
  }
  if (done.length) {
    await writeFile(indexPath, JSON.stringify(index, null, 1));
    console.log('ATLAS gros relevés découpés —', done.join(', '));
  } else {
    console.log('ATLAS gros relevés : aucun découpage nécessaire');
  }
}

await main();
