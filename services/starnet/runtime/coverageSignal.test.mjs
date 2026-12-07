import assert from 'node:assert/strict';
import test from 'node:test';
import { errorSlug, parseCoverage, signalsFromCoverage } from './coverageSignal.js';

const REPORT = `# Couverture

## Totaux

| Mesure | Valeur |
| --- | ---: |
| Lignes dans le recensement | 59 823 837 |
| Lignes dans le carnet | 59 454 896 |
| Sources bloquées | 3 |

## Sources

| Source | Pays | Recensement | Carnet | Manquant | Mesurée | Statut | Tentatives | Dernière erreur |
| --- | --- | ---: | ---: | ---: | ---: | --- | ---: | --- |
| \`sirene\` | FR | 30 279 536 | 30 279 536 | 0 | 100.0 % | complete | 15 | — |
| \`ukraine-edr\` | UA | 687 182 | 996 | 686 186 | 0.1 % | truncated | 13 | resolve ukraine-edr: HTTP 403 |

## Sources absentes

| Source | Pays | Recensement | Tentatives | Erreur |
| --- | --- | ---: | ---: | --- |
| \`cnpj\` | BR | 0 | 31 | The operation was aborted due to timeout |
| \`sec-edgar\` | US | 0 | 0 | — |
`;

test('le rapport est lu avec ses totaux et ses lignes', () => {
  const { totals, sources } = parseCoverage(REPORT);
  assert.equal(totals.censusRows, 59823837);
  assert.equal(totals.bookRows, 59454896);
  assert.equal(sources.length, 4);
  const ukraine = sources.find((row) => row.source === 'ukraine-edr');
  assert.equal(ukraine.missing, 686186);
  assert.equal(ukraine.status, 'truncated');
  assert.equal(ukraine.line, 16);
});

test('seules les sources en défaut produisent un signal', () => {
  const signals = signalsFromCoverage({ markdown: REPORT });
  assert.deepEqual(
    signals.map((signal) => signal.source),
    ['ukraine-edr', 'cnpj', 'sec-edgar'],
  );
  assert.equal(signals[0].coverageDelta, 686186);
  assert.equal(signals[0].evidence, 'docs/DATASET-COVERAGE.md:16');
});

test('une source sans ligne importée n’a aucun gain mesurable', () => {
  const signals = signalsFromCoverage({ markdown: REPORT });
  for (const signal of signals.filter((row) => row.status === 'absent')) {
    assert.equal(signal.coverageDelta, 0);
  }
});

test('l’erreur réelle devient le suffixe de skill', () => {
  assert.equal(errorSlug('resolve ukraine-edr: HTTP 403'), 'http-403');
  assert.equal(errorSlug('The operation was aborted due to timeout'), 'the-operation-was-aborted-due-to-timeout');
  assert.equal(errorSlug('téléchargement interrompu — terminated'), 'terminated');
  assert.equal(errorSlug('boom'), 'fetch-failed');
});
