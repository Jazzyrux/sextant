import test from 'node:test';
import assert from 'node:assert/strict';

import { readPaged } from './paging.mjs';

test('readPaged lit toutes les pages et s’arrête sur la page incomplète', async () => {
  const rows = ['a', 'b', 'c', 'd', 'e'];
  const calls = [];
  const result = await readPaged({
    pageSize: 2,
    fetchPage: async (page, size) => {
      calls.push({ page, size });
      return { features: rows.slice(page * size, page * size + size), published: 5 };
    },
  });
  assert.deepEqual(result.features, rows);
  assert.equal(result.pages, 3);
  assert.equal(result.published, 5);
  assert.deepEqual(calls, [
    { page: 0, size: 2 },
    { page: 1, size: 2 },
    { page: 2, size: 2 },
  ]);
});

test('readPaged ne lit pas plus de pages que son plafond', async () => {
  const result = await readPaged({
    pageSize: 1,
    maxPages: 2,
    fetchPage: async (page) => ({ features: [`p${page}`] }),
  });
  assert.deepEqual(result.features, ['p0', 'p1']);
  assert.equal(result.pages, 2);
});

test('readPaged rend le compte lu quand la source n’annonce pas son total', async () => {
  const result = await readPaged({
    pageSize: 2,
    fetchPage: async () => ({ features: ['a'] }),
  });
  assert.equal(result.published, 1);
});
