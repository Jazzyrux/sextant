/* Le registre des flux publié par paquets : chaque source, chaque identifiant.
 *
 * La page `/sources/` ne doit plus charger 5,8 Mo de registre dans son paquet
 * JavaScript. `scripts/export-live-sources.mjs` écrit l'index et des paquets de
 * 200 entrées dans `public/data/live-sources/` ; ce test lit les vrais fichiers
 * et les compare au registre, entrée par entrée.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile, stat } from 'node:fs/promises';

import { LIVE_SOURCES, LIVE_SOURCE_AUDIT_DATE } from '../../../live/registry.mjs';

const dir = new URL('../../../../public/data/live-sources/', import.meta.url);
/** Le plafond demandé pour un paquet. */
const PLAFOND = 600 * 1000;

const index = JSON.parse(await readFile(new URL('index.json', dir), 'utf8'));

test("l'index porte le compte du registre et sa date d'audit", () => {
  assert.equal(index.count, LIVE_SOURCES.length);
  assert.equal(index.auditDate, LIVE_SOURCE_AUDIT_DATE);
  assert.ok(index.shards.length > 1, `${index.shards.length} paquet(s)`);
});

test('chaque paquet reste sous 600 ko', async () => {
  for (const shard of index.shards) {
    const fichier = new URL(`${shard.nom.split('/')[1]}.json`, dir);
    const { size } = await stat(fichier);
    assert.ok(
      size < PLAFOND,
      `${shard.nom} : ${size} octets, au-dessus de ${PLAFOND}`,
    );
  }
});

test('les paquets rendent le registre entier, dans son ordre', async () => {
  const lus = [];
  for (const shard of index.shards) {
    const fichier = new URL(`${shard.nom.split('/')[1]}.json`, dir);
    const payload = JSON.parse(await readFile(fichier, 'utf8'));
    assert.equal(payload.nom, shard.nom);
    assert.equal(payload.sources.length, shard.entrees);
    lus.push(...payload.sources);
  }
  assert.equal(lus.length, LIVE_SOURCES.length);
  assert.deepEqual(
    lus.map((entree) => entree.id),
    LIVE_SOURCES.map((entree) => entree.id),
  );
});

test('aucun fichier du dossier n’est en trop', async () => {
  const attendus = new Set([
    'index.json',
    ...index.shards.map((shard) => `${shard.nom.split('/')[1]}.json`),
  ]);
  const presents = (await readdir(dir)).filter((nom) => nom.endsWith('.json'));
  const enTrop = presents.filter((nom) => !attendus.has(nom));
  assert.deepEqual(enTrop, []);
  assert.equal(presents.length, attendus.size);
});
