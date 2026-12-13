/* Les relevés découpés des tracés : aucun objet perdu, aucune lecture partielle.
 *
 * Un relevé de 70 Mo dépasse la limite de 25 Mo par fichier du déploiement. Il
 * est donc découpé par paquets d'objets, avec un index qui porte le compte
 * exact et une empreinte par morceau. Ce test lit les vrais fichiers :
 *   - la somme des objets des morceaux égale le compte de l'index,
 *   - chaque morceau tient sous 20 Mo et son `sha256` est le bon,
 *   - la couche dessine exactement le compte de l'index, rails et trajets,
 *   - un morceau manquant est une erreur nommée, jamais un dessin partiel.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import { drawFeatures, readSplitSnapshot } from './lines.js';

const DIR = new URL('../../../public/data/layers/', import.meta.url);
const LIMIT = 20 * 1024 * 1024;
const LAYERS = ['france-rail', 'trajets'];

const readJson = async (name) =>
  JSON.parse(await readFile(new URL(name, DIR), 'utf8'));

/** Les morceaux servis depuis le disque, comme le site les servirait. */
async function servedFiles(id, { skip = null } = {}) {
  const index = await readJson(`${id}.parts.json`);
  const files = new Map([[`/data/layers/${id}.parts.json`, index]]);
  for (const part of index.parts) {
    if (part.file === skip) continue;
    files.set(`/data/layers/${part.file}`, await readJson(part.file));
  }
  const fetchImpl = async (url) => {
    const body = files.get(String(url));
    return body
      ? { ok: true, json: async () => body }
      : { ok: false, json: async () => null };
  };
  return { index, fetchImpl };
}

for (const id of LAYERS) {
  test(`le relevé découpé « ${id} » : les morceaux font le compte de l'index`, async () => {
    const index = await readJson(`${id}.parts.json`);
    assert.ok(index.parts.length > 1, 'le relevé est bien découpé');
    assert.equal(index.maxPartBytes, Math.max(...index.parts.map((p) => p.bytes)));
    let total = 0;
    for (const part of index.parts) {
      const buffer = await readFile(new URL(part.file, DIR));
      assert.ok(
        buffer.byteLength < LIMIT,
        `${part.file} tient sous 20 Mo (${buffer.byteLength} octets)`,
      );
      assert.equal(buffer.byteLength, part.bytes, 'octets annoncés');
      assert.equal(
        createHash('sha256').update(buffer).digest('hex'),
        part.sha256,
        `sha256 de ${part.file}`,
      );
      const body = JSON.parse(buffer.toString('utf8'));
      assert.equal(body.features.length, part.objects, 'objets annoncés');
      total += body.features.length;
    }
    assert.equal(total, index.count, "la somme des morceaux est le compte de l'index");
    assert.equal(index.header.count, index.count, "l'en-tête garde le compte");
  });
}

test('les rails et les trajets dessinent tout ce que leur index annonce', async () => {
  for (const id of LAYERS) {
    const { index, fetchImpl } = await servedFiles(id);
    const snapshot = await readSplitSnapshot(index, { fetchImpl });
    assert.equal(snapshot.features.length, index.count, 'objets lus');
    assert.equal(snapshot.count, index.count, 'compte du relevé');
    assert.equal(snapshot.id, id, 'identité du relevé');
    // `drawFeatures` est le chemin de dessin de la carte : ce qu'il compte est
    // ce que la couche pose sur le globe.
    const drawn = drawFeatures(snapshot.features, () => true);
    assert.equal(drawn.objects, index.count, 'objets dessinés = compte de l’index');
  }
});

test('un morceau manquant est une erreur nommée, pas un dessin partiel', async () => {
  const index = await readJson('france-rail.parts.json');
  const missing = index.parts[1].file;
  const { fetchImpl } = await servedFiles('france-rail', { skip: missing });
  await assert.rejects(
    () => readSplitSnapshot(index, { fetchImpl }),
    new RegExp(missing.replace('.', '\\.')),
    'le morceau manquant est nommé',
  );
});
