/* Le lecteur à la demande du cadastre : le compte dessiné est le compte de
 * l'index, la géométrie vient du réseau morceau par morceau, et un département
 * hors vue ne demande rien.
 *
 * Le test lit les vrais fichiers publiés du département 973 (2 morceaux,
 * 81 447 parcelles) : ce sont les octets et les `sha256` que le site sert.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import {
  CadastrePartError,
  createCadastreReader,
  departmentsInView,
  drawParcels,
  readDepartment,
} from './reader.js';

const DIR = new URL('../../../public/data/layers/france-cadastre/', import.meta.url);
const readJson = async (name) => JSON.parse(await readFile(new URL(name, DIR), 'utf8'));
const readBytes = async (name) => readFile(new URL(name, DIR));

/** Le site tel qu'il répond : les morceaux servis depuis le disque. */
async function served(code, { skip = null, corrupt = null } = {}) {
  const index = await readJson('index.json');
  const entry = index.departments.find((item) => item.code === code);
  const files = new Map([['index.json', await readBytes('index.json')]]);
  for (const part of entry.parts) {
    if (part.file === skip) continue;
    const bytes = await readBytes(part.file);
    if (part.file === corrupt) bytes[Math.floor(bytes.length / 2)] ^= 0xff;
    files.set(part.file, bytes);
  }
  const asked = [];
  const fetchImpl = async (url) => {
    const file = decodeURIComponent(String(url).split('/').pop());
    asked.push(file);
    const bytes = files.get(file);
    if (!bytes) return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      json: async () => JSON.parse(bytes.toString('utf8')),
    };
  };
  return { index, entry, fetchImpl, asked };
}

test('le lecteur dessine le compte exact de l’index, morceau par morceau', async () => {
  const { index, entry, fetchImpl, asked } = await served('973');
  const department = await readDepartment(index, '973', { fetchImpl });
  assert.equal(department.parcelles, entry.parcelles, 'compte de l’index');
  assert.equal(department.features.length, entry.parcelles, 'parcelles lues');
  assert.equal(department.parts, entry.parts.length);
  assert.deepEqual(
    asked,
    entry.parts.map((part) => part.file),
    'chaque morceau est demandé une fois, dans l’ordre de l’index',
  );
  let parcels = 0;
  const drawn = drawParcels(department.features, () => {
    parcels += 1;
    return true;
  });
  assert.equal(drawn, entry.parcelles, 'parcelles dessinées = compte de l’index');
  assert.equal(parcels, entry.parcelles, 'aucune parcelle sautée au dessin');
});

test('aucune requête ne part pour un département hors de la vue', async () => {
  const { index, fetchImpl, asked } = await served('973');
  // La vue couvre la Guyane ; 973 est le seul département dedans.
  const guyane = [-53.5, 3.5, -52.5, 4.5];
  assert.deepEqual(departmentsInView(index, guyane), ['973']);
  // Une vue sur Paris ne nomme pas la Guyane.
  assert.ok(!departmentsInView(index, [2.32, 48.86, 2.34, 48.88]).includes('973'));

  const reader = createCadastreReader({
    fetchImpl,
    indexUrl: '/data/layers/france-cadastre/index.json',
  });
  const view = await reader.loadView(guyane);
  assert.deepEqual(view.fetched, ['973'], 'seul le département visible est demandé');
  assert.equal(view.parcelles, index.departments.find((d) => d.code === '973').parcelles);
  assert.ok(
    asked.filter((file) => file !== 'index.json').every((file) => file.startsWith('973.part-')),
    'aucun autre département',
  );
  // Une deuxième vue identique ne redemande rien.
  const again = await reader.loadView(guyane);
  assert.deepEqual(again.fetched, []);
  assert.equal(reader.stats().parcelles, view.parcelles);
});

test('un morceau manquant est une erreur nommée, jamais un dessin partiel', async () => {
  const { index, entry, fetchImpl } = await served('973', { skip: '973.part-02.json' });
  await assert.rejects(
    () => readDepartment(index, '973', { fetchImpl }),
    (error) =>
      error instanceof CadastrePartError &&
      error.file === '973.part-02.json' &&
      /manquant/.test(error.message),
    'le morceau manquant est nommé',
  );
  assert.equal(entry.parts.length, 2);
});

test('un morceau dont le sha256 diffère est refusé', async () => {
  const { index, fetchImpl } = await served('973', { corrupt: '973.part-01.json' });
  await assert.rejects(
    () => readDepartment(index, '973', { fetchImpl }),
    (error) =>
      error instanceof CadastrePartError &&
      error.file === '973.part-01.json' &&
      /sha256/.test(error.message),
    'l’empreinte fausse est nommée',
  );
});
