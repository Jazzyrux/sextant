import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  bookCoverage,
  buildConsolidatedReport,
  readBulkDownloads,
} from './consolidatedReport.js';

const store = {
  query(sql) {
    if (sql.includes('COUNT(DISTINCT source)')) {
      return [{ total: 10, demo: 2, sources: 3 }];
    }
    if (sql.includes('quantitative_any')) {
      return [
        {
          quantitative_any: 6,
          employees: 5,
          revenue: 4,
          qualitative_any: 7,
          description: 6,
          products: 3,
          services: 4,
          director: 2,
          contact: 5,
          website: 3,
          coordinates: 8,
          country: 9,
          sector: 8,
          enriched: 6,
          pending: 4,
        },
      ];
    }
    throw new Error(`unexpected query: ${sql.slice(0, 60)}`);
  },
};

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'gev-report-'));
  const file = join(root, 'companieshouse', 'latest.zip');
  mkdirSync(join(root, 'companieshouse'), { recursive: true });
  writeFileSync(file, 'directory-data');
  writeFileSync(
    join(root, 'manifest.json'),
    JSON.stringify({
      files: {
        companieshouse: {
          label: 'Companies House',
          path: file,
          bytes: 100,
          downloadedAt: '2026-11-01T10:00:00.000Z',
        },
        sirene: {
          label: 'Sirene',
          path: join(root, 'sirene', 'missing.zip'),
          bytes: 50,
          downloadedAt: '2026-11-02T10:00:00.000Z',
        },
      },
    }),
  );
  return root;
}

test('the consolidated report keeps the four measurements separate', () => {
  const root = fixture();
  try {
    const report = buildConsolidatedReport({
      store,
      directoriesRoot: root,
      army: {
        units: 217,
        visited: 12,
        due: 205,
        withBook: 8,
        withQuantitative: 6,
        withQualitative: 7,
        withCensusRole: 200,
        withSourceRole: 120,
        runs: 3,
        lastRunAt: '2026-11-12T09:00:00.000Z',
        topUnits: [
          {
            country: 'FR',
            name: 'France',
            book: 40,
            quantitative: 30,
            qualitative: 25,
            lastRunAt: '2026-11-12T09:00:00.000Z',
          },
        ],
        errors: [{ country: 'FR' }],
      },
      intel: {
        graphs: () => [
          {
            subjectKey: 'company:acme',
            subject: { type: 'company', name: 'Acme' },
            revision: 2,
            updatedAt: Date.parse('2026-11-12T08:00:00.000Z'),
          },
        ],
        sources: () => ({
          sources: [{ id: 'hr.paie' }],
          summary: [{ dimension: 'hr', metrics: 4, entities: 2 }],
        }),
      },
      generatedAt: '2026-11-13T12:00:00.000Z',
    });

    assert.deepEqual(
      report.sections.map((section) => section.id),
      ['bulk', 'census', 'coverage', 'studies'],
    );
    assert.equal(report.bulk.downloads.total, 2);
    assert.equal(report.bulk.downloads.present, 1);
    assert.equal(report.bulk.downloads.missing, 1);
    assert.equal(report.bulk.downloads.bytesOnDisk, 14);
    assert.equal(report.bulk.imported, null);
    assert.equal(report.census.units, 217);
    assert.equal(report.census.top[0].country, 'FR');
    assert.equal(report.coverage.real, 8);
    assert.equal(report.coverage.demo, 2);
    assert.equal(report.coverage.quantitative.any.count, 6);
    assert.equal(report.coverage.quantitative.any.rate, 0.75);
    assert.equal(report.coverage.qualitative.any.rate, 0.875);
    assert.equal(report.studies.total, 1);
    assert.equal(report.studies.byType.company, 1);
    assert.equal(report.studies.sources.metrics, 4);
    assert.equal(report.warnings.length, 1);
    assert.match(report.warnings[0], /absent/);
    assert.doesNotMatch(JSON.stringify(report), new RegExp(root));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a missing or broken bulk manifest is reported without throwing', () => {
  const root = mkdtempSync(join(tmpdir(), 'gev-report-'));
  try {
    const missing = readBulkDownloads({ root });
    assert.equal(missing.available, false);
    assert.equal(missing.total, 0);
    assert.equal(missing.error, null);

    writeFileSync(join(root, 'manifest.json'), '{not json');
    const broken = readBulkDownloads({ root });
    assert.equal(broken.available, false);
    assert.match(broken.error, /illisible/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('book coverage counts empty text and demonstrations honestly', () => {
  const coverage = bookCoverage(store);
  assert.equal(coverage.total, 10);
  assert.equal(coverage.real, 8);
  assert.equal(coverage.demo, 2);
  assert.equal(coverage.sourceCount, 3);
  assert.equal(coverage.quantitative.fields[0].key, 'employees');
  assert.equal(coverage.qualitative.fields[0].key, 'description');
  assert.equal(coverage.location.coordinates.rate, 1);
});
