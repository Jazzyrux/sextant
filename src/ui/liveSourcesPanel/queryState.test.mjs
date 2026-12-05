import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SOURCE_SORT,
  SOURCE_SORT_STORAGE_KEY,
  layerIdOfSource,
  liveSourceFilterState,
  nextSourceIndex,
  normalizeSourceSort,
  readableFeedError,
  readSourceSort,
  sortLiveSources,
  sourceKeyAction,
  sourceRowDomId,
  writeSourceSort,
} from './queryState.js';

const memoryStorage = (initial = {}) => {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
    read: (key) => values.get(key),
  };
};

const entries = [
  { id: 'b', name: 'Zébulon', family: 'Énergie et réseaux' },
  { id: 'a', name: 'Aéroport', family: 'Aviation et logistique' },
  { id: 'c', name: 'Réseau', family: 'énergie et réseaux' },
];

test('an unknown or absent sort falls back to the catalogue order', () => {
  assert.equal(normalizeSourceSort('name'), 'name');
  assert.equal(normalizeSourceSort('freshness'), 'freshness');
  assert.equal(normalizeSourceSort('bogus'), DEFAULT_SOURCE_SORT);
  assert.equal(normalizeSourceSort(undefined), DEFAULT_SOURCE_SORT);
  assert.equal(normalizeSourceSort(null), DEFAULT_SOURCE_SORT);
});

test('the remembered order is read, validated and written', () => {
  const storage = memoryStorage({ [SOURCE_SORT_STORAGE_KEY]: 'family' });
  assert.equal(readSourceSort(storage), 'family');
  assert.equal(
    readSourceSort(memoryStorage({ [SOURCE_SORT_STORAGE_KEY]: 'x' })),
    DEFAULT_SOURCE_SORT,
  );
  assert.equal(readSourceSort(undefined), DEFAULT_SOURCE_SORT);
  assert.equal(writeSourceSort(storage, 'freshness'), 'freshness');
  assert.equal(storage.read(SOURCE_SORT_STORAGE_KEY), 'freshness');
  assert.equal(writeSourceSort(storage, 'nope'), DEFAULT_SOURCE_SORT);
  assert.equal(storage.read(SOURCE_SORT_STORAGE_KEY), DEFAULT_SOURCE_SORT);
});

test('an unreadable or unwritable storage never throws', () => {
  const refusing = {
    getItem() {
      throw new Error('denied');
    },
    setItem() {
      throw new Error('quota');
    },
  };
  assert.equal(readSourceSort(refusing), DEFAULT_SOURCE_SORT);
  assert.equal(writeSourceSort(refusing, 'name'), 'name');
});

test('the filter summary counts only filters that narrow the registry', () => {
  assert.deepEqual(liveSourceFilterState(), {
    count: 0,
    active: false,
    kinds: [],
  });
  assert.deepEqual(
    liveSourceFilterState({
      query: '   ',
      family: '',
      protocol: '',
      drawingOnly: false,
    }),
    { count: 0, active: false, kinds: [] },
  );
  const state = liveSourceFilterState({
    query: 'port',
    family: 'Maritime et ports',
    protocol: 'gtfs-rt',
    drawingOnly: true,
  });
  assert.equal(state.count, 4);
  assert.equal(state.active, true);
  assert.deepEqual(state.kinds, ['query', 'family', 'protocol', 'drawing']);
});

test('catalogue order is preserved and the input is never mutated', () => {
  const input = [{ id: 'b' }, { id: 'a' }];
  const sorted = sortLiveSources(input, 'catalogue');
  assert.deepEqual(
    sorted.map((entry) => entry.id),
    ['b', 'a'],
  );
  assert.notEqual(sorted, input);
  assert.deepEqual(
    input.map((entry) => entry.id),
    ['b', 'a'],
  );
});

test('name and family orders fold accents and fall back to the id', () => {
  assert.deepEqual(
    sortLiveSources(entries, 'name').map((entry) => entry.id),
    ['a', 'c', 'b'],
  );
  const byFamily = sortLiveSources(entries, 'family');
  assert.equal(byFamily[0].family, 'Aviation et logistique');
  // The two "énergie" spellings group together, then sort by name.
  assert.deepEqual(
    byFamily.map((entry) => entry.name),
    ['Aéroport', 'Réseau', 'Zébulon'],
  );
});

test('freshness puts the most recent layer first and never-seen ones last', () => {
  const fresh = new Map([
    ['b', 1_000],
    ['c', 5_000],
  ]);
  const source = (id) => ({ id: `registry-${id}`, group: id });
  const list = [source('a'), source('b'), source('c')];
  assert.deepEqual(
    sortLiveSources(list, 'freshness', { freshness: fresh }).map(
      (entry) => entry.id,
    ),
    ['registry-c', 'registry-b', 'registry-a'],
  );
  // Equal timestamps (and missing ones) fall back to the name order.
  const tied = [
    { id: 'y', group: 'same' },
    { id: 'x', group: 'same' },
  ];
  assert.deepEqual(
    sortLiveSources(tied, 'freshness', {
      freshness: new Map([['same', 10]]),
    }).map((entry) => entry.id),
    ['x', 'y'],
  );
});

test('a source draws through its group layer when it has one', () => {
  assert.equal(layerIdOfSource({ id: 'a', group: 'g' }), 'g');
  assert.equal(layerIdOfSource({ id: 'a' }), 'a');
  assert.equal(layerIdOfSource(null), '');
});

test('keys map to movement, activation and exit', () => {
  assert.equal(sourceKeyAction('ArrowDown'), 'move');
  assert.equal(sourceKeyAction('ArrowUp'), 'move');
  assert.equal(sourceKeyAction('Home'), 'move');
  assert.equal(sourceKeyAction('End'), 'move');
  assert.equal(sourceKeyAction('Enter'), 'activate');
  assert.equal(sourceKeyAction('Escape'), 'exit');
  assert.equal(sourceKeyAction('a'), null);
});

test('row movement enters the list, clamps and honours Home and End', () => {
  assert.equal(nextSourceIndex('ArrowDown', -1, 3), 0);
  assert.equal(nextSourceIndex('ArrowDown', 1, 3), 2);
  assert.equal(nextSourceIndex('ArrowDown', 2, 3), 2);
  assert.equal(nextSourceIndex('ArrowUp', -1, 3), 0);
  assert.equal(nextSourceIndex('ArrowUp', 0, 3), 0);
  assert.equal(nextSourceIndex('ArrowUp', 2, 3), 1);
  assert.equal(nextSourceIndex('Home', 2, 3), 0);
  assert.equal(nextSourceIndex('End', 0, 3), 2);
  assert.equal(nextSourceIndex('ArrowDown', 0, 0), null);
  assert.equal(nextSourceIndex('ArrowDown', 0, -2), null);
  assert.equal(nextSourceIndex('Enter', 0, 3), null);
});

test('a row id is stable and safe for aria-activedescendant', () => {
  assert.equal(
    sourceRowId('gtfsrt:port/authority'),
    'ls-source-row-gtfsrt-port-authority',
  );
  assert.equal(sourceRowId('  '), 'ls-source-row-source');
  assert.equal(sourceRowId(null), 'ls-source-row-source');
  assert.equal(sourceRowId('simple-id_2'), 'ls-source-row-simple-id_2');
});

test('an error line loses its origin, its query and its length', () => {
  assert.equal(
    readableFeedError('HTTP 503 http://localhost:3003/api/military?bbox=1'),
    'HTTP 503 localhost:3003/api/military',
  );
  assert.equal(readableFeedError('  feed\n  stale  '), 'feed stale');
  assert.equal(readableFeedError(''), '');
  assert.equal(readableFeedError(null), '');
  assert.equal(readableFeedError({ message: 'x' }), '');
});

test('an error line is cut at a word boundary with an ellipsis', () => {
  const long = `HTTP 503 ${'segment '.repeat(40)}end`;
  const shown = readableFeedError(long, { maxLength: 40 });
  assert.ok(shown.length <= 40, shown.length.toString());
  assert.ok(shown.endsWith('…'));
  assert.ok(!shown.includes('  '));
});

function sourceRowId(id) {
  return sourceRowDomId(id);
}
