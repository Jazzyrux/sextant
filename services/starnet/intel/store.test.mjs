import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  factsFromRows,
  normalizeEntityKey,
  openIntelStore,
  readSource,
} from './store.js';

const store = () => openIntelStore({ file: ':memory:' });

test('a study is saved and each re-run keeps a revision', () => {
  const intel = store();
  const first = intel.saveGraph(
    'company:x',
    { type: 'company', id: 'x' },
    { nodes: [], edges: [] },
  );
  assert.equal(first.revision, 1);
  const second = intel.saveGraph(
    'company:x',
    { type: 'company', id: 'x' },
    { nodes: [1], edges: [] },
  );
  assert.equal(second.revision, 2);
  assert.equal(intel.getGraph('company:x').graph.nodes.length, 1);
  assert.equal(intel.listGraphs().length, 1);
  intel.close();
});

test('dedicated studies are stored with their own revisions and counters', () => {
  const intel = store();
  const first = intel.saveStudy({
    kind: 'quantitative',
    subjectKey: 'company:x',
    subject: { type: 'company', id: 'x' },
    title: 'Étude quantitative — X',
    study: { kind: 'quantitative', summary: { companies: 1 } },
    graphRevision: 1,
  });
  assert.match(first.id, /^study_/);
  assert.equal(first.revision, 1);
  assert.equal(first.study.summary.companies, 1);
  assert.equal(intel.studyCounters().quantitative, 1);
  assert.equal(intel.studyCounters().total, 1);

  const second = intel.saveStudy({
    kind: 'quantitative',
    subjectKey: 'company:x',
    subject: { type: 'company', id: 'x' },
    title: 'Étude quantitative — X',
    study: { kind: 'quantitative', summary: { companies: 2 } },
  });
  assert.equal(second.revision, 2);
  const qualitative = intel.saveStudy({
    kind: 'qualitative',
    subjectKey: 'company:x',
    subject: { type: 'company', id: 'x' },
    title: 'Étude qualitative — X',
    study: { kind: 'qualitative', profiles: [] },
  });
  assert.equal(intel.studyCounters().quantitative, 2);
  assert.equal(intel.studyCounters().qualitative, 1);
  assert.equal(intel.studyCounters().total, 3);
  assert.equal(intel.listStudies({ kind: 'qualitative' }).length, 1);
  assert.equal(intel.listStudies().length, 3);
  assert.equal(intel.getStudy(qualitative.id).kind, 'qualitative');
  assert.throws(
    () =>
      intel.saveStudy({
        kind: 'predictive',
        subjectKey: 'company:x',
        subject: {},
        title: 'x',
        study: {},
      }),
    /Type d’étude inconnu/,
  );
  intel.close();
});

test('a source needs a label, a known kind and a name column', () => {
  const intel = store();
  assert.throws(
    () =>
      intel.declareSource({ kind: 'ftp', label: 'x', mapping: { name: 'n' } }),
    /Type/,
  );
  assert.throws(
    () => intel.declareSource({ kind: 'http', label: 'x', mapping: {} }),
    /nom/,
  );
  assert.throws(
    () =>
      intel.declareSource({
        kind: 'http',
        label: 'x',
        dimension: 'spaceship',
        mapping: { name: 'n' },
      }),
    /Dimension/,
  );
  const created = intel.declareSource({
    kind: 'http',
    label: 'Paie',
    dimension: 'hr',
    config: { url: 'https://example.test/rows', tokenEnv: 'PAIE_TOKEN' },
    mapping: {
      name: 'company',
      city: 'city',
      metrics: { headcount: 'headcount' },
    },
  });
  assert.equal(created.dimension, 'hr');
  assert.equal(created.config.tokenEnv, 'PAIE_TOKEN');
  assert.throws(
    () =>
      intel.declareSource({
        kind: 'http',
        label: 'Paie',
        mapping: { name: 'n' },
      }),
    /déjà/,
  );
  intel.close();
});

test('facts are replaced per run and readable by entity', () => {
  const intel = store();
  intel.declareSource({
    id: 'hr.paie',
    kind: 'sqlite',
    label: 'Paie',
    dimension: 'hr',
    config: { path: '/tmp/x.sqlite', query: 'SELECT 1' },
    mapping: { name: 'company', metrics: { headcount: 'headcount' } },
  });
  intel.writeFacts('hr.paie', [
    {
      entityKey: normalizeEntityKey('Boulangerie Martin'),
      entityName: 'Boulangerie Martin',
      metric: 'headcount',
      value: 8,
    },
  ]);
  intel.writeFacts('hr.paie', [
    {
      entityKey: normalizeEntityKey('Boulangerie Martin'),
      entityName: 'Boulangerie Martin',
      metric: 'headcount',
      value: 9,
    },
  ]);
  const facts = intel.factsFor('boulangerie martin');
  assert.equal(facts.length, 1);
  assert.equal(facts[0].value, 9);
  assert.equal(intel.summary()[0].dimension, 'hr');
  intel.close();
});

test('the mapping turns rows into metrics and reports the rest', () => {
  const { facts, unmatched } = factsFromRows(
    [
      { company: 'A', city: 'Paris', employees: '12', turnover: 1000 },
      { company: 'B', city: 'Lyon', employees: 'n/a' },
      { city: 'Nantes', employees: '3' },
    ],
    {
      name: 'company',
      city: 'city',
      metrics: { headcount: 'employees', revenue: 'turnover' },
    },
  );
  assert.equal(facts.length, 2);
  assert.equal(facts[0].metric, 'headcount');
  assert.equal(facts[0].value, 12);
  assert.equal(unmatched.length, 2);
});

test('a SQLite source is read read-only and only with a SELECT', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'gev-intel-'));
  const path = join(directory, 'paie.sqlite');
  const db = new DatabaseSync(path);
  db.exec('CREATE TABLE paie (company TEXT, city TEXT, headcount INTEGER)');
  db.exec("INSERT INTO paie VALUES ('A', 'Paris', 4)");
  db.close();
  const rows = await readSource({
    kind: 'sqlite',
    config: { path, query: 'SELECT * FROM paie' },
  });
  assert.equal(rows.length, 1);
  await assert.rejects(
    () =>
      readSource({
        kind: 'sqlite',
        config: { path, query: 'DELETE FROM paie' },
      }),
    /SELECT/,
  );
  await assert.rejects(
    () =>
      readSource({
        kind: 'sqlite',
        config: { path, query: 'SELECT 1; DELETE FROM paie' },
      }),
    /une seule/i,
  );
});

test('an HTTP source refuses anything but http(s)', async () => {
  await assert.rejects(
    () => readSource({ kind: 'http', config: { url: 'file:///etc/passwd' } }),
    /http/,
  );
});
