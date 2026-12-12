/* L'instantané publié est la copie conforme du disque.
 *
 * `data/qualification/` est produit par le Pipeline, jamais écrit à la main :
 * une fiche par source, et un index qui porte le compte, les rangs et
 * l'empreinte SHA-256 de chaque fiche. Ce test refuse tout écart — entre
 * l'index et les fichiers, et entre l'instantané et le magasin `.gev` quand il
 * existe sur la machine.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { normaliseFiche } from './domain/qualification.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const SNAPSHOT = path.join(here, '..', '..', 'data', 'qualification');
const STORE = path.join(here, '..', '..', '.gev', 'pipeline', 'qualification', 'fiches');

const sha = (text) => createHash('sha256').update(text).digest('hex');

function readIndex() {
  return JSON.parse(fs.readFileSync(path.join(SNAPSHOT, 'index.json'), 'utf8'));
}

test('l’instantané porte un index et une fiche par source', () => {
  const index = readIndex();
  assert.equal(index.version, 'qualification-snapshot/1');
  assert.ok(index.sources.length >= 10, `sources: ${index.sources.length}`);
  const files = fs.readdirSync(SNAPSHOT).filter((name) => name.endsWith('.json') && name !== 'index.json');
  const listed = index.sources.filter((row) => row.fiche).map((row) => `${row.source}.json`);
  assert.deepEqual(files.sort(), listed.sort(), 'un fichier de fiche n’est pas dans l’index, ou l’inverse');
});

test('chaque empreinte de l’index correspond au fichier de la fiche', () => {
  const index = readIndex();
  for (const row of index.sources.filter((entry) => entry.fiche)) {
    const text = fs.readFileSync(path.join(SNAPSHOT, `${row.source}.json`), 'utf8');
    assert.equal(sha(text), row.sha256, `${row.source} : empreinte différente`);
    assert.ok(text.endsWith('\n'), `${row.source} ne finit pas par un saut de ligne`);
    const fiche = JSON.parse(text);
    assert.equal(fiche.source, row.source, `${row.source} décrit une autre source`);
    assert.equal(fiche.statut, row.statut, `${row.source} : statut de l’index différent`);
    assert.equal(normaliseFiche(fiche).ok, true, `${row.source} ne passe pas le schéma`);
  }
});

test('le compte et les rangs de l’index sont ceux de ses lignes', () => {
  const index = readIndex();
  const compte = {
    sources: index.sources.length,
    fiches: index.sources.filter((row) => row.fiche).length,
    qualifiees: index.sources.filter((row) => row.statut === 'qualifie').length,
    aRevoir: index.sources.filter((row) => row.statut === 'a-revoir').length,
    refusees: index.sources.filter((row) => row.statut === 'refuse').length,
  };
  assert.deepEqual(index.compte, compte);
  const rangs = {};
  for (const row of index.sources) {
    const key = String(row.ordre ?? 'sans-rang');
    rangs[key] = (rangs[key] || 0) + 1;
  }
  assert.deepEqual(index.rangs, rangs);
});

test('l’instantané est la copie conforme du magasin quand il existe', () => {
  if (!fs.existsSync(STORE)) return;
  const index = readIndex();
  const names = fs.readdirSync(STORE).filter((name) => name.endsWith('.json'));
  for (const name of names) {
    const source = name.replace(/\.json$/, '');
    const row = index.sources.find((entry) => entry.source === source);
    assert.ok(row, `${source} est dans le magasin mais pas dans l’instantané`);
    const stored = fs.readFileSync(path.join(STORE, name), 'utf8');
    const published = fs.readFileSync(path.join(SNAPSHOT, name), 'utf8');
    assert.equal(published, stored, `${source} diffère entre l’instantané et le magasin`);
    assert.equal(sha(stored), row.sha256, `${source} : empreinte du magasin différente`);
  }
});
