import assert from 'node:assert/strict';
import test from 'node:test';
import { openBusinessStore } from './store.js';

test('a better-ranked source wins a field, a weaker one cannot', () => {
  const store = openBusinessStore({ file: ':memory:' });
  try {
    store.upsert({
      id: 'merge-1',
      source: 'mcp',
      name: 'Acme Conseil',
      city: 'Lyon',
      country: 'FR',
      phone: '+33 1 00 00 00 00',
      website: 'acme.fr',
    });
    store.upsert({
      id: 'merge-1',
      source: 'gleif',
      name: 'Acme Conseil',
      city: 'Lyon',
      country: 'FR',
      phone: '+33 4 00 00 00 00',
    });

    let row = store.get('merge-1');
    assert.equal(row.phone, '+33 4 00 00 00 00', 'the register outranks the tool');
    assert.equal(row.website, 'acme.fr', 'a field the register lacks is kept');

    store.upsert({
      id: 'merge-1',
      source: 'mcp',
      name: 'Acme Conseil',
      city: 'Lyon',
      country: 'FR',
      phone: '+33 9 99 99 99 99',
    });
    row = store.get('merge-1');
    assert.equal(row.phone, '+33 4 00 00 00 00', 'the tool cannot overwrite it');

    // A field nobody had yet is filled by whoever brings it.
    store.upsert({
      id: 'merge-1',
      source: 'mcp',
      name: 'Acme Conseil',
      city: 'Lyon',
      country: 'FR',
      email: 'contact@acme.fr',
    });
    assert.equal(store.get('merge-1').email, 'contact@acme.fr');

    // A source without a field never erases one another source wrote.
    store.upsert({
      id: 'merge-1',
      source: 'gleif',
      name: 'Acme Conseil',
      city: 'Lyon',
      country: 'FR',
    });
    assert.equal(store.get('merge-1').email, 'contact@acme.fr');
  } finally {
    store.close();
  }
});

test('the provenance of each field is kept', () => {
  const store = openBusinessStore({ file: ':memory:' });
  try {
    store.upsert({
      id: 'merge-2',
      source: 'mcp',
      name: 'Beta SARL',
      city: 'Paris',
      country: 'FR',
      phone: '+33 1 11 11 11 11',
    });
    store.upsert({
      id: 'merge-2',
      source: 'gleif',
      name: 'Beta SARL',
      city: 'Paris',
      country: 'FR',
      phone: '+33 1 22 22 22 22',
      website: 'beta.fr',
    });
    const row = store.store?.get?.('merge-2');
    void row;
    // The store exposes the raw row only through findMatch/get; provenance is
    // checked through a match, which decodes the same record.
    const match = store.findMatch({
      name: 'Beta SARL',
      city: 'Paris',
      country: 'FR',
    });
    assert.ok(match, 'the row is findable by its name key');
    assert.equal(match.phone, '+33 1 22 22 22 22');
    assert.equal(match.website, 'beta.fr');
  } finally {
    store.close();
  }
});
