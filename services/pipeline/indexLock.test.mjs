import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, statSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import { LOCK_STALE_MS, fusionnerIndex } from './indexLock.mjs';

function dossier() {
  return mkdtempSync(path.join(tmpdir(), 'index-lock-'));
}

/** L'écriture réelle n'est pas testée ici : on compte ce qui est écrit. */
function ecrireDans(file = null) {
  return async ({ path: target, payload }) => {
    const text = JSON.stringify(payload);
    writeFileSync(target, text);
    if (file) writeFileSync(file, text);
  };
}

const row = (id) => ({ id, label: id, points: 1, records: 0 });

test('deux fusions simultanées gardent les lignes de l’une et de l’autre', async () => {
  const dir = dossier();
  const indexPath = path.join(dir, 'index.json');
  try {
    await Promise.all([
      fusionnerIndex({ indexPath, rows: ['a', 'b', 'c', 'd', 'e'].map(row), ecrire: ecrireDans() }),
      fusionnerIndex({ indexPath, rows: ['f', 'g', 'h', 'i', 'j'].map(row), ecrire: ecrireDans() }),
    ]);
    const index = JSON.parse(readFileSync(indexPath, 'utf8'));
    assert.deepEqual(
      index.layers.map((entry) => entry.id).sort(),
      ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'],
    );
    assert.equal(statSync(indexPath).isFile(), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('quatre processus écrivent dans le même index sans perdre une ligne', async () => {
  const dir = dossier();
  const indexPath = path.join(dir, 'index.json');
  const moduleUrl = pathToFileURL(path.resolve('services/pipeline/indexLock.mjs')).href;
  const code = `
    const { fusionnerIndex } = await import(${JSON.stringify(moduleUrl)});
    const prefix = process.argv[1];
    const rows = [1, 2, 3, 4].map((n) => ({ id: \`\${prefix}-\${n}\`, label: prefix }));
    await fusionnerIndex({
      indexPath: ${JSON.stringify(indexPath)},
      rows,
      ecrire: async ({ path: target, payload }) => {
        const { writeFileSync } = await import('node:fs');
        await new Promise((resolve) => setTimeout(resolve, 15));
        writeFileSync(target, JSON.stringify(payload));
      },
    });
  `;
  try {
    await Promise.all(
      ['un', 'deux', 'trois', 'quatre'].map(
        (prefix) =>
          new Promise((resolve, reject) => {
            import('node:child_process').then(({ spawn }) => {
              const child = spawn(process.execPath, ['--input-type=module', '-e', code, prefix], {
                stdio: 'ignore',
              });
              child.on('error', reject);
              child.on('exit', (status) =>
                status === 0 ? resolve() : reject(new Error(`enfant ${prefix} : code ${status}`)),
              );
            });
          }),
      ),
    );
    const index = JSON.parse(readFileSync(indexPath, 'utf8'));
    assert.equal(index.layers.length, 16);
    assert.equal(index.layers.filter((entry) => entry.id.startsWith('trois-')).length, 4);
    // Le verrou est retiré : un cinquième écrivain n'attend pas deux minutes.
    assert.equal(statSync(path.join(dir, '.index.lock'), { throwIfNoEntry: false }), undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('un verrou abandonné est repris, l’index reste écrit', async () => {
  const dir = dossier();
  const indexPath = path.join(dir, 'index.json');
  const lock = path.join(dir, '.index.lock');
  try {
    writeFileSync(indexPath, JSON.stringify({ writtenAt: '2026-01-01T00:00:00.000Z', layers: [row('ancien')] }));
    writeFileSync(lock, '999999 mort\n');
    const vieux = (Date.now() - LOCK_STALE_MS - 60_000) / 1000;
    utimesSync(lock, vieux, vieux);
    const index = await fusionnerIndex({ indexPath, rows: [row('neuf')], ecrire: ecrireDans() });
    assert.deepEqual(index.layers.map((entry) => entry.id), ['ancien', 'neuf']);
    assert.equal(statSync(lock, { throwIfNoEntry: false }), undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('order fixe la place des couches connues avant les lignes ajoutées', async () => {
  const dir = dossier();
  const indexPath = path.join(dir, 'index.json');
  try {
    const index = await fusionnerIndex({
      indexPath,
      rows: [row('z'), row('b')],
      order: ['b', 'a'],
      ecrire: ecrireDans(),
    });
    assert.deepEqual(index.layers.map((entry) => entry.id), ['b', 'z']);
    const replaced = await fusionnerIndex({
      indexPath,
      rows: [row('b')],
      order: ['b', 'a'],
      replace: true,
      ecrire: ecrireDans(),
    });
    // `replace` est le mode --reindex : une ligne sans fichier ne survit pas.
    assert.deepEqual(replaced.layers.map((entry) => entry.id), ['b']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('sans écriture, la fusion refuse de partir', async () => {
  await assert.rejects(() => fusionnerIndex({ indexPath: path.join(dossier(), 'index.json') }), TypeError);
});

test('le verrou ne traîne pas après une écriture en échec', async () => {
  const dir = dossier();
  const indexPath = path.join(dir, 'index.json');
  try {
    await assert.rejects(
      fusionnerIndex({
        indexPath,
        rows: [row('a')],
        ecrire: async () => {
          throw new Error('disque plein');
        },
      }),
      /disque plein/,
    );
    assert.equal(statSync(path.join(dir, '.index.lock'), { throwIfNoEntry: false }), undefined);
    // Le dossier reste utilisable : la fusion suivante écrit normalement.
    const index = await fusionnerIndex({ indexPath, rows: [row('b')], ecrire: ecrireDans() });
    assert.deepEqual(index.layers.map((entry) => entry.id), ['b']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
