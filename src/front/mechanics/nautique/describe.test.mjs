import test from 'node:test';
import assert from 'node:assert/strict';
import { dataSourceLine, extractMetaLine } from './describe.mjs';

test('the live line names the route, the count and the date', () => {
  assert.equal(
    dataSourceLine({
      mode: 'live',
      fetchedAt: '2026-12-09T07:47:00Z',
      count: 14,
      license: 'CC0',
      loading: false,
      error: null,
    }),
    'Données : /api/shipwrecks en direct · 14 enregistrements · relevé du 9 décembre 2026 à 07:47.',
  );
});

test('the extract line names the licence, and says « inconnue » when absent', () => {
  assert.equal(
    dataSourceLine({ mode: 'extract', fetchedAt: null, count: 3, license: undefined, loading: false, error: null }),
    'Données : extrait réel Wikidata · 3 enregistrements · licence inconnue.',
  );
});

test('a failed route says that the dated extract is used', () => {
  const line = dataSourceLine({
    mode: 'extract',
    fetchedAt: null,
    count: 3,
    license: 'CC0',
    loading: false,
    error: 'délai dépassé',
  });
  assert.match(line, /Route \/api\/shipwrecks indisponible \(délai dépassé\) : l’extrait daté est utilisé\./);
});

test('the footer line keeps the count, the date, the licence and the source', () => {
  assert.equal(
    extractMetaLine({ count: 14, retrievedAt: '2026-12-09', license: 'CC0', source: 'Wikidata' }),
    'Extrait : 14 enregistrements · relevé du 9 décembre 2026 · licence CC0 · source Wikidata.',
  );
  assert.match(extractMetaLine({ count: 0, retrievedAt: null }), /relevé du inconnu · licence inconnue · source inconnue/);
});
