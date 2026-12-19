import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fetchPermisCsvStreamed } from '../src/layers/franceIgn/zoneBusiness.js';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('étape 60 — comptage CSV permis par octets, sans décoder les lignes hors tranche', async () => {
  const csv = [
    'DEP_CODE;nom;code_insee;desc',
    '57;"A";57400;"x;y"',
    '57;"B";99999;"x;y"',
    '57;"C";57300;""',
    '57;"D";57400;"z"',
    '57;"E";57300;"w"',
    '57;"F";99999;"q"',
    '',
  ].join('\r\n');
  const bytes = new TextEncoder().encode(csv);
  const chunks = [];
  for (let i = 0; i < bytes.length; i += 5) chunks.push(bytes.subarray(i, i + 5));
  const body = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
  const keepValueSet = new Set(['57400', '57300']);
  const resource = { communeColumn: 'code_insee', selectedColumns: ['code_insee', 'nom', 'desc'] };
  const res = await fetchPermisCsvStreamed('https://example.test/csv', {
    fetchImpl: async () => new Response(body, { status: 200 }),
    clock: () => 1_700_000_000_000,
    layer: 'permis',
    provider: 'permis',
    resource,
    depColumn: 'DEP_CODE',
    strict: false,
    keepRow: (row) => keepValueSet.has(String(row.code_insee)),
    maxRows: 2,
    keepColumn: 'code_insee',
    keepValueSet,
    retry: 0,
  });
  assert.equal(res.ok, true);
  assert.equal(res.parsed, true);
  assert.equal(res.rowsMatched, 4);
  assert.equal(res.rows.length, 2);
  assert.deepEqual(res.rows.map((row) => row.code_insee), ['57400', '57300']);
  assert.equal(res.rows[0].desc, 'x;y');
});

test('étape 60 — tranche permis réglable par slicePages et sérialisation JSON en flux', async () => {
  const business = await read('src/layers/franceIgn/zoneBusiness.js');
  assert.match(business, /sliceDemandee\) \* 250/);
  assert.match(business, /headerInfo\(\)/);
  assert.match(business, /processByteLine/);
  const flux = await read('scripts/atlas-zone-flux.mjs');
  assert.match(flux, /function jsonFlux\(/);
  assert.match(flux, /return jsonFlux\(200, request\.method === 'HEAD' \? \{\} : result/);
});
