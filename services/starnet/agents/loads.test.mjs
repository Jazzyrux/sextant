import assert from 'node:assert/strict';
import test from 'node:test';
import { openBusinessStore } from './store.js';

test('a load is opened, incremented page after page and settled', () => {
  const store = openBusinessStore({ file: ':memory:' });
  store.startLoad({
    id: 'gleif:NO',
    source: 'gleif',
    label: 'GLEIF · NO',
    scope: 'NO',
    page: 1,
  });
  store.addLoad('gleif:NO', {
    extracted: 200,
    written: 195,
    page: 1,
    total: 66_269,
    status: 'queued',
  });
  store.addLoad('gleif:NO', {
    extracted: 200,
    written: 200,
    page: 2,
    status: 'queued',
  });

  let [row] = store.loads();
  assert.equal(row.extracted, 400);
  assert.equal(row.written, 395);
  assert.equal(row.total, 66_269);
  assert.equal(row.page, 2);
  assert.equal(row.status, 'queued');

  // Reopening the same register resumes the same row instead of creating one.
  store.startLoad({
    id: 'gleif:NO',
    source: 'gleif',
    label: 'GLEIF · NO',
    scope: 'NO',
    page: 3,
  });
  store.addLoad('gleif:NO', {
    extracted: 200,
    written: 200,
    page: 3,
    status: 'done',
  });

  const loads = store.loads();
  assert.equal(loads.length, 1);
  assert.equal(loads[0].extracted, 600);
  assert.equal(loads[0].status, 'done');

  store.settleLoad('gleif:NO', 'blocked', 'HTTP 500');
  assert.equal(store.loads()[0].status, 'blocked');
  assert.equal(store.loads()[0].error, 'HTTP 500');
  store.close();
});

test('two pages of 200 rows are reported as page 2, not page 1', () => {
  const store = openBusinessStore({ file: ':memory:' });
  store.startLoad({
    id: 'gleif:NL',
    source: 'gleif',
    label: 'GLEIF · NL',
    scope: 'NL',
    page: 1,
    pageSize: 200,
    total: 201_227,
  });
  store.addLoad('gleif:NL', {
    extracted: 200,
    written: 200,
    page: 1,
    pageSize: 200,
    total: 201_227,
  });
  assert.equal(store.loads()[0].page, 1);

  // A second page that repeats page 1 in its params is still page 2.
  store.addLoad('gleif:NL', {
    extracted: 200,
    written: 200,
    page: 1,
    pageSize: 200,
    total: 201_227,
  });
  const [row] = store.loads();
  assert.equal(row.extracted, 400);
  assert.equal(row.page, 2);
  assert.equal(row.page_size, 200);

  // A load counted in bytes keeps its unit and invents no page.
  store.startLoad({
    id: 'file:x:dl',
    source: 'file',
    label: 'x · téléchargement',
    unit: 'octets',
    total: 1000,
  });
  store.addLoad('file:x:dl', { extracted: 400, unit: 'octets' });
  const bytes = store.loads().find((entry) => entry.id === 'file:x:dl');
  assert.equal(bytes.unit, 'octets');
  assert.equal(bytes.page, 0);
  store.close();
});

test('a new run restarts the counters of an import row', () => {
  const store = openBusinessStore({ file: ':memory:' });
  store.startLoad({
    id: 'file:x:import',
    source: 'file',
    label: 'x · import',
    unit: 'lignes',
    total: 5,
    reset: true,
  });
  store.addLoad('file:x:import', { extracted: 5, written: 5, total: 5 });
  assert.equal(store.loads()[0].extracted, 5);

  store.startLoad({
    id: 'file:x:import',
    source: 'file',
    label: 'x · import',
    unit: 'lignes',
    total: 5,
    reset: true,
  });
  const row = store.loads()[0];
  assert.equal(row.extracted, 0, 'a re-import starts from zero');
  assert.equal(row.written, 0);
  store.close();
});

test('a failure does not mark a load blocked when items already landed', () => {
  const store = openBusinessStore({ file: ':memory:' });
  store.startLoad({
    id: 'dataset:US',
    source: 'dataset',
    label: 'Jeux de données · US',
    scope: 'US',
    unit: 'jeux',
    pageSize: 1,
    total: 9,
  });
  store.addLoad('dataset:US', {
    extracted: 3,
    written: 3,
    pageSize: 1,
    unit: 'jeux',
    total: 9,
    status: 'idle',
  });
  store.failLoad('dataset:US', 'HTTP 404');
  const [row] = store.loads();
  assert.equal(row.extracted, 3);
  assert.equal(row.status, 'idle', 'three datasets landed: not blocked');
  assert.equal(row.error, 'HTTP 404');

  // Nothing integrated yet: the same failure really is a block.
  store.startLoad({
    id: 'dataset:IE',
    source: 'dataset',
    label: 'Jeux de données · IE',
    scope: 'IE',
    unit: 'jeux',
    pageSize: 1,
    total: 2,
  });
  store.failLoad('dataset:IE', 'HTTP 404');
  const empty = store.loads().find((entry) => entry.id === 'dataset:IE');
  assert.equal(empty.status, 'blocked');
  store.close();
});

test('a second register keeps its own progress', () => {
  const store = openBusinessStore({ file: ':memory:' });
  store.startLoad({
    id: 'gleif:FR',
    source: 'gleif',
    label: 'GLEIF · FR',
    scope: 'FR',
    page: 1,
  });
  store.addLoad('gleif:FR', { extracted: 120, written: 120, page: 1, total: 5000 });
  store.startLoad({
    id: 'brreg:NO',
    source: 'brreg',
    label: 'Brreg · Norvège',
    scope: 'NO',
    page: 0,
  });
  store.addLoad('brreg:NO', { extracted: 100, written: 100, page: 0, total: 1_181_438 });

  const byId = new Map(store.loads().map((row) => [row.id, row]));
  assert.equal(byId.get('gleif:FR').extracted, 120);
  assert.equal(byId.get('gleif:FR').total, 5000);
  assert.equal(byId.get('brreg:NO').total, 1_181_438);
  store.close();
});
