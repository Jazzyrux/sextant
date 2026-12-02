import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  graphFile,
  graphifyCompany,
  graphifyNext,
  listGraphs,
  nextUngraphed,
  readGraph,
} from './companyGraph.js';

const company = {
  id: 'annuaire:10089264500019',
  name: 'Atelier Riva',
  legalName: 'ATELIER RIVA SAS',
  sector: 'construction',
  city: 'Lyon',
  country: 'FR',
  director: 'Jules Riva',
  products: 'charpente, ossature bois',
  website: 'https://example.test',
  employees: 42,
};

function fakeStore(rows = [company]) {
  return {
    get: (id) => rows.find((row) => row.id === id) || null,
    search: ({ sector, limit } = {}) =>
      rows.filter((row) => !sector || row.sector === sector).slice(0, limit || 10),
    query: () => rows.map((row) => ({ id: row.id })),
  };
}

const intelStore = { factsFor: () => [], listSources: () => [] };

function withRoot(run) {
  const root = mkdtempSync(join(tmpdir(), 'gev-graphs-'));
  try {
    return run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('un identifiant de registre ne casse pas le nom de fichier', () => {
  assert.equal(graphFile('annuaire:10089264500019'), 'annuaire_10089264500019');
  withRoot((root) => {
    const saved = graphifyCompany({
      store: fakeStore(),
      intelStore,
      id: company.id,
      root,
    });
    const files = readdirSync(root);
    assert.deepEqual(files, ['annuaire_10089264500019.json']);
    const written = JSON.parse(readFileSync(join(root, files[0]), 'utf8'));
    assert.equal(written.id, company.id, 'l’identifiant reste intact dans le JSON');
    assert.equal(readGraph(company.id, root).id, company.id);
    assert.ok(saved.nodes > 0, 'un graphe vide n’est pas un graphe');
  });
});

test('le graphe compte les nœuds réels et se relit', () => {
  withRoot((root) => {
    const saved = graphifyCompany({
      store: fakeStore(),
      intelStore,
      id: company.id,
      root,
      now: 1_700_000_000_000,
    });
    assert.ok(saved.edges >= 0);
    const graph = readGraph(company.id, root);
    assert.equal(graph.savedAt, 1_700_000_000_000);
    assert.equal(graph.graph.nodes.length, saved.nodes);
  });
});

test('le cartographe ne repasse pas deux fois sur la même société', () => {
  withRoot((root) => {
    assert.equal(nextUngraphed(fakeStore(), { root }), company.id);
    graphifyCompany({ store: fakeStore(), intelStore, id: company.id, root });
    assert.equal(nextUngraphed(fakeStore(), { root }), null);
    assert.equal(listGraphs(root).length, 1);
    const again = graphifyNext({ store: fakeStore(), intelStore, root });
    assert.equal(again.id, null);
    assert.match(again.reason, /sans graphe/);
  });
});

test('le cartographe continue au-delà des 200 premiers identifiants', () => {
  withRoot((root) => {
    // 206 sociétés, les 205 premières déjà graphées : la première sans graphe
    // est la dernière du carnet. Une première page de 200 rendrait `null` ici.
    const rows = Array.from({ length: 206 }, (_, index) => ({
      ...company,
      id: `annuaire:${String(index).padStart(6, '0')}`,
    }));
    for (const row of rows.slice(0, 205)) {
      graphifyCompany({ store: fakeStore(rows), intelStore, id: row.id, root });
    }
    assert.equal(listGraphs(root).length, 205);
    const next = nextUngraphed(fakeStore(rows), { root, page: 100 });
    assert.equal(next, rows[205].id);
  });
});

test('un carnet entièrement graphé rend null sans boucler', () => {
  withRoot((root) => {
    const rows = Array.from({ length: 12 }, (_, index) => ({
      ...company,
      id: `annuaire:${String(index).padStart(6, '0')}`,
    }));
    for (const row of rows) {
      graphifyCompany({ store: fakeStore(rows), intelStore, id: row.id, root });
    }
    assert.equal(nextUngraphed(fakeStore(rows), { root, page: 5 }), null);
    assert.equal(graphifyNext({ store: fakeStore(rows), intelStore, root }).id, null);
  });
});

test('une société absente du carnet ne produit pas de graphe inventé', () => {
  withRoot((root) => {
    assert.throws(
      () =>
        graphifyCompany({
          store: fakeStore(),
          intelStore,
          id: 'annuaire:inconnu',
          root,
        }),
      /introuvable/,
    );
    assert.equal(listGraphs(root).length, 0);
  });
});
