// Audit diagnostic; synthetic inputs only. Does not modify the repository.
// Run: node audit_data_repros.mjs /absolute/path/to/sextant
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const root = path.resolve(process.argv[2]);
const { answerNauticalQuestion } = await import(pathToFileURL(path.join(root, 'src/nautique/engine.js')));
const { collectGroupSnapshot, fetchOsem } = await import(pathToFileURL(path.join(root, 'src/live/adapters.mjs')));
const { detectChanges, detectChangesFromStore } = await import(pathToFileURL(path.join(root, 'services/starnet/agents/detection-de-changement.js')));
const records = [{ id: 'emodnet:british-wreck', name: 'Test Wreck', source: 'emodnet', lat: 50, lon: -2, year: 1910 }];
const options = { records, dataState: { mode: 'live', fetchedAt: '2026-12-09T07:54:00Z' } };
const count = answerNauticalQuestion('Combien y a-t-il d’épaves dans l’extrait ?', options);
const origin = answerNauticalQuestion('Combien d’origines pour le navire Test Wreck ?', options);
const history = answerNauticalQuestion('Compare la réponse d’hier et celle d’aujourd’hui pour le navire Test Wreck.', options);
const denied = answerNauticalQuestion('Où est le navire Test Wreck ?', {
  ...options, records: records.map((r) => ({ ...r, rights: { redistribution: 'non établi' } })),
});
const start = performance.now();
const snapshot = await collectGroupSnapshot({
  id: 'test', protocol: 'http-json', urls: Array.from({ length: 24 }, (_, i) => 'https://example.invalid/' + i),
}, {
  groupBudgetMs: 5,
  fetchImpl: async (url, { signal }) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve({ ok: true, json: async () => [{ id: url, lat: 1, lon: 2 }] }), 40);
    if (signal.aborted) { clearTimeout(timer); reject(new Error('already aborted')); return; }
    signal.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('abort')); }, { once: true });
  }),
});
const elapsedMs = Math.round(performance.now() - start);
const stale = await fetchOsem('https://example.invalid/box', {
  fetchImpl: async () => ({ ok: true, json: async () => ({
    _id: 'box', name: 'stale', currentLocation: { coordinates: [2, 1] },
    lastMeasurementAt: '2020-01-01T00:00:00Z',
    sensors: [{ title: 'temp', lastMeasurement: { value: '', createdAt: '2020-01-01T00:00:00Z' } }],
  }) }),
});
process.env.GEV_BUSINESS_DB = ':memory:';
let changeStore;
try {
  changeStore = await detectChangesFromStore({ previousDate: '2026-12-01', currentDate: '2026-12-09' });
} catch (error) {
  changeStore = { name: error.name, message: error.message };
}
console.log(JSON.stringify({
  syntheticDiagnostic: true,
  auditedSha: 'a2e47abd984a15f0dc46bf48549992433dce1eb5',
  foreignRecordCount: { answer: count.answer, claims: count.claims },
  wrongOrigin: { answer: origin.answer, origins: origin.origins },
  falseHistory: history.history,
  maskedValueLeak: { answer: denied.answer, positionClaim: denied.claims.find((c) => c.id.endsWith(':position')), vessel: denied.vessel },
  groupBudget: { budgetMs: 5, elapsedMs, meta: snapshot.meta },
  staleEmptyOsem: stale,
  absentNotClosed: detectChanges(new Map([['x', { siren: 'x', nom: 'Still open but source unavailable' }]]), new Map()),
  brokenChangeStore: changeStore,
}, null, 2));
