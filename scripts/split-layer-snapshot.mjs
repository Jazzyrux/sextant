#!/usr/bin/env node
/**
 * Découpe un relevé de couche linéaire en morceaux lisibles, sans perdre un objet.
 *
 * Un relevé de 70 Mo dépasse la limite de 25 Mo par fichier du déploiement. Le
 * `dist` ne peut donc pas le servir tel quel. Ce script écrit :
 *
 *   data/layers/<id>.parts.json     l'index : nombre de morceaux, nombre total
 *                                   d'objets, octets et `sha256` par morceau,
 *                                   plus l'en-tête (source, licence, bornes) ;
 *   data/layers/<id>.part-NN.json   les objets, chacun dans un seul morceau.
 *
 * Le découpage se fait par paquets d'objets : un objet n'est jamais coupé en
 * deux. L'index porte le compte exact, et le lecteur refuse de dessiner autre
 * chose que ce compte.
 *
 * Usage :
 *   node scripts/split-layer-snapshot.mjs data/layers/france-rail
 *   node scripts/split-layer-snapshot.mjs data/layers/trajets --max-bytes 18000000
 *
 * Le chemin donné est relatif à `public/` et ne porte pas `.json`.
 */
import { createHash } from 'node:crypto';
import { readFile, stat, unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

/** La limite du déploiement est 25 Mio ; on garde une marge sous 20 Mo. */
const DEFAULT_MAX_BYTES = 18 * 1024 * 1024;

/** Une empreinte stable du contenu écrit, pour vérifier un morceau plus tard. */
function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

/** Les clés de l'en-tête : tout sauf les objets. */
function headerOf(body) {
  const { features, ...header } = body || {};
  return header;
}

/**
 * Découpe un relevé.
 *
 * @param {object} body          le relevé entier
 * @param {number} maxBytes      la taille visée d'un morceau
 * @returns {{ parts: Array<{ file: string, objects: number, bytes: number, sha256: string, body: object }>, remainder: number }}
 */
export function splitSnapshot(body, maxBytes = DEFAULT_MAX_BYTES) {
  const features = Array.isArray(body?.features) ? body.features : [];
  const id = String(body?.id || 'releve');
  const parts = [];
  let batch = [];
  let batchBytes = 0;
  let partNumber = 0;
  const flush = () => {
    if (!batch.length) return;
    partNumber += 1;
    const file = `${id}.part-${String(partNumber).padStart(2, '0')}.json`;
    const part = {
      ok: true,
      id,
      part: partNumber,
      objects: batch.length,
      features: batch,
    };
    parts.push({ file, objects: batch.length, bytes: 0, sha256: '', body: part });
    batch = [];
    batchBytes = 0;
  };
  for (const feature of features) {
    const size = Buffer.byteLength(JSON.stringify(feature), 'utf8') + 1;
    // Un objet plus gros que la cible reste entier : il part seul.
    if (batch.length && batchBytes + size > maxBytes) flush();
    batch.push(feature);
    batchBytes += size;
  }
  flush();
  return { parts, remainder: 0 };
}

async function main() {
  const args = process.argv.slice(2);
  const target = args.find((arg) => !arg.startsWith('--'));
  if (!target)
    throw new Error('Usage : node scripts/split-layer-snapshot.mjs data/layers/<id>');
  const maxIndex = args.indexOf('--max-bytes');
  const maxBytes =
    maxIndex >= 0 ? Number(args[maxIndex + 1]) || DEFAULT_MAX_BYTES : DEFAULT_MAX_BYTES;

  const sourcePath = resolve(root, 'public', `${target}.json`);
  const source = JSON.parse(await readFile(sourcePath, 'utf8'));
  const features = Array.isArray(source?.features) ? source.features : [];
  if (!features.length) throw new Error(`Relevé sans objet : ${sourcePath}`);
  if (Number(source.count) !== features.length)
    throw new Error(
      `Le compte annoncé (${source.count}) n'est pas le nombre d'objets (${features.length}) : ${sourcePath}`,
    );

  const { parts } = splitSnapshot(source, maxBytes);
  const dir = resolve(root, 'public', target.split('/').slice(0, -1).join('/'));
  const id = String(source.id);
  const indexParts = [];
  for (const part of parts) {
    const buffer = Buffer.from(JSON.stringify(part.body), 'utf8');
    await writeFile(resolve(dir, part.file), buffer);
    indexParts.push({
      file: part.file,
      objects: part.objects,
      bytes: buffer.byteLength,
      sha256: sha256(buffer),
    });
  }
  const index = {
    ok: true,
    id,
    count: features.length,
    parts: indexParts,
    totalBytes: indexParts.reduce((sum, part) => sum + part.bytes, 0),
    maxPartBytes: Math.max(...indexParts.map((part) => part.bytes)),
    splitAt: new Date().toISOString(),
    header: headerOf(source),
  };
  const indexPath = resolve(dir, `${id}.parts.json`);
  await writeFile(indexPath, `${JSON.stringify(index, null, 1)}\n`);

  const oversized = indexParts.filter((part) => part.bytes > DEFAULT_MAX_BYTES);
  console.log(
    `${id} · ${features.length} objets · ${indexParts.length} morceaux · ` +
      `plus gros ${(index.maxPartBytes / 1e6).toFixed(2)} Mo · index ${indexPath}`,
  );
  if (oversized.length)
    console.log(
      `  objets plus gros que la cible, laissés entiers : ${oversized
        .map((part) => part.file)
        .join(', ')}`,
    );
  // Le relevé d'origine ne part plus : il dépasserait la limite du déploiement.
  await unlink(sourcePath);
  console.log(`  relevé d'origine retiré : ${sourcePath}`);
  const written = await stat(indexPath);
  console.log(`  index écrit : ${written.size} octets`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
