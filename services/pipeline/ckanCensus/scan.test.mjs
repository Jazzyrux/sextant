import assert from 'node:assert/strict';
import test from 'node:test';

import { closeCensus, openCensus, scanCensus } from '../ckanCensus.mjs';

/** Un portail de test : N jeux annoncés, une page par 1000 jeux. */
function fakePortals(config) {
  const requested = [];
  async function fetchImpl(url) {
    const parsed = new URL(String(url));
    const host = parsed.hostname;
    const entry = config[host];
    const start = Number(parsed.searchParams.get('start') || 0);
    requested.push({ host, start });
    if (!entry) throw new Error(`hôte inconnu ${host}`);
    if (entry.status) {
      return {
        ok: false,
        status: entry.status,
        async json() {
          throw new Error(`HTTP ${entry.status}`);
        },
      };
    }
    const rows = Number(parsed.searchParams.get('rows') || 1000);
    const take = Math.max(0, Math.min(rows, entry.total - start));
    const results = Array.from({ length: take }, (_, index) => ({
      id: `pkg-${start + index}`,
      name: `pkg-${start + index}`,
      title: `Jeu ${start + index}`,
      notes: 'jeu de test',
      resources: [],
    }));
    return {
      ok: true,
      status: 200,
      async json() {
        return { success: true, result: { count: entry.total, results } };
      },
    };
  }
  return { fetchImpl, requested };
}

function surveyOf(...portals) {
  return portals.map((portal) => ({
    id: portal.id,
    label: portal.id,
    base: portal.base,
    country: 'AA',
    ok: true,
    count: portal.count,
    error: null,
  }));
}

function stateOf(db, portal) {
  return db.prepare(`SELECT * FROM census_portals WHERE id = ?`).get(portal);
}

test('un portail atteint son budget, garde sa page suivante et sa raison datée', async () => {
  const { fetchImpl } = fakePortals({
    'alpha.example': { total: 3000 },
    'beta.example': { total: 5 },
  });
  const db = openCensus({ file: ':memory:' });
  try {
    const survey = surveyOf(
      { id: 'alpha', base: 'https://alpha.example', count: 3000 },
      { id: 'beta', base: 'https://beta.example', count: 5 },
    );
    const first = await scanCensus({ db, survey, rows: 1000, concurrency: 2, budget: { pages: 2 }, fetchImpl });
    const alpha = stateOf(db, 'alpha');
    assert.equal(alpha.status, 'budget');
    assert.equal(alpha.next_start, 2000);
    assert.equal(alpha.scanned, 2000);
    assert.match(String(alpha.error), /^budget atteint le \d{4}-\d{2}-\d{2}T/);
    assert.match(String(alpha.error), /2 pages, 2000 jeux/);
    assert.match(String(alpha.error_at), /^\d{4}-\d{2}-\d{2}T/);
    // L'autre portail n'est pas tombé avec lui.
    assert.equal(stateOf(db, 'beta').status, 'complete');
    assert.equal(first.budgeted.length, 1);
    assert.equal(first.budgeted[0].portal, 'alpha');
    assert.equal(first.budgeted[0].status, 'budget');
  } finally {
    closeCensus(db);
  }
});

test('la passe suivante reprend au curseur, sans relire une page déjà lue', async () => {
  const { fetchImpl, requested } = fakePortals({
    'alpha.example': { total: 3000 },
    'beta.example': { total: 5 },
  });
  const db = openCensus({ file: ':memory:' });
  try {
    const survey = surveyOf(
      { id: 'alpha', base: 'https://alpha.example', count: 3000 },
      { id: 'beta', base: 'https://beta.example', count: 5 },
    );
    await scanCensus({ db, survey, rows: 1000, concurrency: 2, budget: { pages: 2 }, fetchImpl });
    requested.length = 0;
    const second = await scanCensus({ db, survey, rows: 1000, concurrency: 2, budget: { pages: 2 }, fetchImpl });
    const alphaStarts = requested.filter((entry) => entry.host === 'alpha.example').map((entry) => entry.start);
    assert.deepEqual(alphaStarts, [2000]);
    assert.equal(stateOf(db, 'alpha').status, 'complete');
    assert.equal(stateOf(db, 'alpha').next_start, 3000);
    assert.equal(stateOf(db, 'alpha').scanned, 3000);
    // Trois pages lues en tout, aucune en double.
    assert.equal(Number(stateOf(db, 'alpha').pages), 3);
    assert.equal(second.ok, true);
    const stored = db.prepare(`SELECT COUNT(*) AS count FROM census_datasets WHERE portal = 'alpha'`).get();
    assert.equal(Number(stored.count), 3000);
  } finally {
    closeCensus(db);
  }
});

test('un portail qui refuse garde son statut daté et ne fait pas tomber les autres', async () => {
  const { fetchImpl } = fakePortals({
    'alpha.example': { total: 1000 },
    'gamma.example': { status: 403 },
  });
  const db = openCensus({ file: ':memory:' });
  try {
    const survey = surveyOf(
      { id: 'alpha', base: 'https://alpha.example', count: 1000 },
      { id: 'gamma', base: 'https://gamma.example', count: 5000 },
    );
    const result = await scanCensus({ db, survey, rows: 1000, concurrency: 2, fetchImpl });
    const gamma = stateOf(db, 'gamma');
    assert.equal(gamma.status, 'refused');
    assert.match(String(gamma.error), /^refus du portail le \d{4}-\d{2}-\d{2}T/);
    assert.match(String(gamma.error), /HTTP 403/);
    assert.match(String(gamma.error_at), /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(gamma.next_start, 0);
    assert.equal(stateOf(db, 'alpha').status, 'complete');
    assert.equal(result.ok, true);
    assert.equal(result.stopped, false);
  } finally {
    closeCensus(db);
  }
});

test('le budget de chaque portail est écrit dans sa ligne', async () => {
  const { fetchImpl } = fakePortals({
    'alpha.example': { total: 5 },
    'beta.example': { total: 5 },
  });
  const db = openCensus({ file: ':memory:' });
  try {
    const survey = surveyOf(
      { id: 'alpha', base: 'https://alpha.example', count: 5 },
      { id: 'beta', base: 'https://beta.example', count: 5 },
    );
    await scanCensus({
      db,
      survey,
      rows: 1000,
      concurrency: 1,
      budget: { pages: 7, datasets: 9000, ms: 600_000 },
      fetchImpl,
    });
    const alpha = stateOf(db, 'alpha');
    assert.equal(alpha.budget_pages, 7);
    assert.equal(alpha.budget_datasets, 9000);
    assert.equal(alpha.budget_ms, 600_000);
  } finally {
    closeCensus(db);
  }
});

test('le plafond global de pages arrête la passe et garde les curseurs', async () => {
  const { fetchImpl } = fakePortals({
    'alpha.example': { total: 3000 },
    'beta.example': { total: 3000 },
  });
  const db = openCensus({ file: ':memory:' });
  try {
    const survey = surveyOf(
      { id: 'alpha', base: 'https://alpha.example', count: 3000 },
      { id: 'beta', base: 'https://beta.example', count: 3000 },
    );
    const result = await scanCensus({ db, survey, rows: 1000, concurrency: 1, maxPages: 1, fetchImpl });
    assert.equal(result.stopped, true);
    assert.equal(result.pages, 1);
  } finally {
    closeCensus(db);
  }
});
