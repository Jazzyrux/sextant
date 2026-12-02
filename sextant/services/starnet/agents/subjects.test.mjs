import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  SUBJECT_CORPORA,
  readSubjects,
  subjectReport,
  subjectsReport,
} from './subjects.js';

const subject = {
  id: 'entreprises',
  label: 'Entreprises',
  question: 'quelles entreprises existent dans ce pays',
  corpus: 'businesses',
  depth: ['identité'],
  sources: [{ label: 'registres', where: 'x', licence: 'y' }],
};

test('a subject counts the countries its corpus actually holds', () => {
  const report = subjectReport(
    subject,
    { businesses: { FR: 10, DE: 0, IT: 3 } },
    { countries: ['FR', 'DE', 'IT', 'ES'] },
  );
  assert.equal(report.measured, true);
  assert.equal(report.countries, 2);
  assert.equal(report.units, 13);
  assert.equal(report.reference, 4);
  assert.equal(report.coverage, 50);
  assert.deepEqual(report.missing, ['DE', 'ES']);
});

test('a corpus that is not wired is not zero, it is unknown', () => {
  const report = subjectReport(subject, { macro: { FR: 5 } }, { countries: ['FR'] });
  assert.equal(report.measured, false);
  assert.equal(report.countries, 0);
  assert.match(report.problem, /corpus non branché : businesses/);
  // And a subject with no corpus at all is refused at read time.
  assert.equal(subjectReport({ ...subject, corpus: '' }, {}, {}).measured, false);
});

test('files are the only thing to add, and a broken one is visible', () => {
  const dir = mkdtempSync(join(tmpdir(), 'subjects-'));
  const learned = join(dir, 'learned');
  mkdirSync(learned, { recursive: true });
  try {
    writeFileSync(join(dir, '10-a.json'), JSON.stringify(subject));
    // A subject that does not say what feeds it cannot be measured, ever.
    writeFileSync(
      join(dir, '20-nocorpus.json'),
      JSON.stringify({ ...subject, id: 'vide', corpus: undefined }),
    );
    writeFileSync(join(dir, '30-broken.json'), '{ pas du json');
    writeFileSync(
      join(learned, '40-local.json'),
      JSON.stringify({ ...subject, id: 'climat', corpus: 'macro' }),
    );

    const { subjects, rejected } = readSubjects({ directories: [dir, learned] });
    assert.deepEqual(
      subjects.map((entry) => entry.id),
      ['entreprises', 'climat'],
    );
    assert.equal(subjects[1].source, join(learned, '40-local.json'));
    assert.deepEqual(
      rejected.map((entry) => entry.file.split(/[\\/]/).pop()),
      ['20-nocorpus.json', '30-broken.json'],
    );
    assert.deepEqual(readSubjects({ directories: [join(dir, 'absent')] }), {
      subjects: [],
      rejected: [],
    });

    const report = subjectsReport(subjects, { businesses: { FR: 2 } }, {
      countries: ['FR'],
    });
    assert.equal(report.totals.subjects, 2);
    assert.equal(report.totals.measured, 1);
    assert.equal(report.totals.unmeasured, 1);
    assert.equal(report.totals.units, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the shipped subjects are real, and their corpus is one the app reads', () => {
  const { subjects, rejected } = readSubjects();
  assert.deepEqual(rejected, []);
  const ids = subjects.map((entry) => entry.id);
  for (const id of ['entreprises', 'sources-publiques', 'connecteurs', 'macroeconomie'])
    assert.ok(ids.includes(id), `${id} doit être livré`);
  for (const entry of subjects) {
    assert.ok(entry.question.length > 20, `${entry.id} doit porter la question`);
    assert.ok(entry.sources.length > 0, `${entry.id} doit nommer ses sources`);
    if (SUBJECT_CORPORA.includes(entry.corpus)) continue;
    // A corpus the app cannot read yet is allowed only as a declared
    // candidacy: the sources are verified, the coverage is not claimed, and the
    // file says so itself instead of passing for a measured subject.
    assert.equal(
      entry.state,
      'candidate',
      `${entry.id} : corpus inconnu, il doit se déclarer « candidate »`,
    );
  }
});
