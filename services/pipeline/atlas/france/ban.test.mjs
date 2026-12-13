/**
 * La BAN est lue en entier, département par département, et servie depuis un
 * magasin compact. Les tests fixent un CSV minuscule : chaque adresse publiée
 * doit être posée, une ligne sans coordonnée comptée, et la fenêtre, la page
 * et la maille doivent rendre les mêmes points que la lecture.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { gzipSync } from 'node:zlib';

import { buildBanStore, queryBanPoints, readBanManifest } from './banStore.mjs';
import { LAYER } from './ban.mjs';

const HEADER =
  'id;id_fantoir;numero;rep;nom_voie;code_postal;code_insee;nom_commune;lon;lat;type_position';

const ROWS = {
  '01': [
    '01001_0001_00001;01001_0001;1;;Rue de la Gare;01000;01001;Bourg;5.225000;46.200000;entrée',
    '01001_0001_00002;01001_0001;3;;Rue de la Gare;01000;01001;Bourg;5.225500;46.200500;entrée',
    '01001_0002_00001;01001_0002;;;Le Pré;01000;01001;Bourg;5.230000;46.201000;lieu-dit',
    // Sans coordonnée : comptée, jamais posée.
    '01001_0003_00001;01001_0003;5;;Rue Sans Point;01000;01001;Bourg;;;entrée',
  ].join('\n'),
  '02': [
    '02001_0001_00001;02001_0001;2;bis;Rue du Moulin;02000;02001;Village;3.500000;49.500000;entrée',
  ].join('\n'),
};

function gzipResponse(text) {
  const buffer = gzipSync(Buffer.from(text, 'utf8'));
  return {
    ok: true,
    status: 200,
    headers: {
      get: (name) => (name === 'content-length' ? String(buffer.length) : null),
    },
    async arrayBuffer() {
      return buffer.buffer.slice(
        buffer.byteOffset,
        buffer.byteOffset + buffer.length,
      );
    },
  };
}

async function built(dir) {
  return buildBanStore({
    dir,
    departments: ['01', '02'],
    fetchImpl: async (url) => {
      const code = /adresses-(\w+)\.csv\.gz$/.exec(String(url))[1];
      return gzipResponse(`${HEADER}\n${ROWS[code]}\n`);
    },
  });
}

test('le magasin lit chaque département en entier et compte les lignes sans point', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ban-store-'));
  try {
    const manifest = await built(dir);
    assert.equal(manifest.count, 4);
    assert.equal(manifest.sansCoordonnee, 1);
    assert.deepEqual(
      manifest.departments.map((entry) => [entry.code, entry.count]),
      [
        ['01', 3],
        ['02', 1],
      ],
    );
    assert.equal(manifest.failed.length, 0);
    assert.equal(readBanManifest(dir).count, 4);
    assert.equal(fs.existsSync(path.join(dir, '01.bin')), true);
    assert.equal(fs.statSync(path.join(dir, '01.bin')).size, 3 * 20);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('tous les points lus sont servis, avec voie, numéro, type et commune', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ban-store-'));
  try {
    await built(dir);
    const all = queryBanPoints({ dir, layer: LAYER, limit: 1000 });
    assert.equal(all.total, 4);
    assert.equal(all.points.length, 4);
    assert.equal(all.hasMore, false);
    const byLabel = new Map(all.points.map((point) => [point.label, point]));
    const gare = byLabel.get('1 Rue de la Gare');
    assert.equal(gare.name, 'Rue de la Gare');
    assert.equal(gare.category, 'entrée');
    assert.equal(gare.locality, 'Bourg');
    assert.equal(gare.postcode, '01000');
    assert.equal(gare.positionEstimated, false);
    assert.deepEqual([gare.lon, gare.lat], [5.225, 46.2]);
    assert.ok(byLabel.has('2 bis Rue du Moulin'));
    assert.equal(byLabel.get('Le Pré').category, 'lieu-dit');
    // Aucune ligne sans coordonnée n'est posée.
    assert.equal(all.points.some((point) => point.name === 'Rue Sans Point'), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('la fenêtre, la page et le type filtrent sans rien inventer', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ban-store-'));
  try {
    await built(dir);
    const page = queryBanPoints({ dir, layer: LAYER, limit: 2 });
    assert.equal(page.total, 4);
    assert.equal(page.points.length, 2);
    assert.equal(page.hasMore, true);
    const second = queryBanPoints({ dir, layer: LAYER, limit: 10, offset: 2 });
    assert.equal(second.points.length, 2);
    assert.equal(second.hasMore, false);

    const window = queryBanPoints({
      dir,
      layer: LAYER,
      bbox: [5.2, 46.19, 5.24, 46.21],
      limit: 100,
    });
    assert.equal(window.total, 3);
    assert.ok(window.points.every((point) => point.lat > 46));

    const lieux = queryBanPoints({
      dir,
      layer: LAYER,
      category: 'lieu-dit',
      limit: 100,
    });
    assert.equal(lieux.total, 1);
    assert.equal(lieux.points[0].name, 'Le Pré');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('la maille de 500 m est calculée sur les points réels', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ban-store-'));
  try {
    await built(dir);
    const cells = queryBanPoints({ dir, layer: LAYER, grid: 0.005, limit: 100 });
    assert.equal(cells.grid, 0.005);
    assert.equal(cells.total, 4);
    const total = cells.points.reduce((sum, cell) => sum + cell.count, 0);
    assert.equal(total, 4);
    assert.ok(cells.points.every((cell) => cell.count >= 1));
    const busiest = cells.points[0];
    assert.equal(busiest.count, 2);
    assert.equal(busiest.categories['entrée'], 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('un département en échec est nommé et les autres continuent', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ban-store-'));
  try {
    const manifest = await buildBanStore({
      dir,
      departments: ['01', '02'],
      fetchImpl: async (url) => {
        if (String(url).includes('adresses-01')) throw new Error('HTTP 503');
        return gzipResponse(`${HEADER}\n${ROWS['02']}\n`);
      },
    });
    assert.equal(manifest.count, 1);
    assert.equal(manifest.failed.length, 1);
    assert.equal(manifest.failed[0].code, '01');
    assert.match(manifest.failed[0].error, /HTTP 503/);
    assert.ok(manifest.failed[0].at);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('le snapshot de la couche est un index, pas une copie partielle', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ban-store-'));
  try {
    await built(dir);
    const snapshot = LAYER.storeSnapshot({ dir });
    assert.equal(snapshot.external, true);
    assert.equal(snapshot.count, 4);
    assert.equal(snapshot.stored, 4);
    assert.equal(snapshot.lu, 4);
    assert.equal('plafondDessin' in snapshot, false);
    assert.equal(snapshot.truncated, false);
    assert.deepEqual(snapshot.points, []);
    assert.equal(snapshot.departments.length, 2);
    assert.equal('maxPoints' in LAYER, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
