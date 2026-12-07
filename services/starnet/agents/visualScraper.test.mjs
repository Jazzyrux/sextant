import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  enqueueVisualTargets,
  extractHtmlPage,
  runVisualQueue,
  visualStatus,
} from './visualScraper.js';

function candidate(overrides = {}) {
  return {
    portal: 'au',
    portalLabel: 'data.gov.au',
    name: 'council-open-data',
    title: 'Council open data',
    url: 'https://data.example.test/dataset/council-open-data',
    licence: 'CC BY 4.0',
    resources: [{ url: 'https://data.example.test/council', format: 'HTML' }],
    probe: { ok: true, contentType: 'text/html' },
    ...overrides,
  };
}

test('a downloadable candidate is not queued for visual extraction', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sextant-visual-'));
  const file = join(dir, 'visual-queue.json');
  try {
    const result = enqueueVisualTargets(
      [
        candidate({
          resources: [
            { url: 'https://data.example.test/council.csv', format: 'CSV' },
          ],
          probe: { ok: true, contentType: 'text/csv' },
        }),
      ],
      { file },
    );
    assert.equal(result.queued, 0);
    assert.equal(result.tasks.length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a page-only candidate is queued once and is not duplicated', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sextant-visual-'));
  const file = join(dir, 'visual-queue.json');
  try {
    const first = enqueueVisualTargets([candidate()], { file });
    assert.equal(first.queued, 1);
    assert.equal(first.tasks[0].status, 'queued');
    assert.equal(first.tasks[0].type, 'visual_extract');
    assert.equal(first.tasks[0].pageUrl, candidate().url);
    const second = enqueueVisualTargets([candidate()], { file });
    assert.equal(second.queued, 0);
    assert.equal(second.tasks.length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a closed social host and a non-https page are not queued', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sextant-visual-'));
  const file = join(dir, 'visual-queue.json');
  try {
    const result = enqueueVisualTargets(
      [
        candidate({ url: 'https://www.linkedin.com/company/example' }),
        candidate({
          name: 'plain-http',
          url: 'http://data.example.test/dataset/plain-http',
        }),
      ],
      { file },
    );
    assert.equal(result.queued, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the extractor keeps table rows and ignores script content', () => {
  const page = extractHtmlPage(
    `<html><head><title> Council data </title><style>.x{}</style></head>
     <body><script>alert('no')</script>
     <table><tr><th>Name</th><th>City</th></tr>
     <tr><td>Alpha</td><td>Oslo</td></tr></table>
     <svg></svg></body></html>`,
    'https://data.example.test/council',
  );
  assert.equal(page.title, 'Council data');
  assert.equal(page.tables.length, 1);
  assert.deepEqual(page.tables[0].rows[1], ['Alpha', 'Oslo']);
  assert.equal(page.rows, 2);
  assert.equal(page.hasVisualSurface, true);
  assert.ok(!JSON.stringify(page).includes("alert('no')"));
});

test('the worker extracts a public table and marks a table-less page for review', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sextant-visual-'));
  const file = join(dir, 'visual-queue.json');
  try {
    enqueueVisualTargets(
      [
        candidate(),
        candidate({
          name: 'map-only',
          title: 'Map only',
          url: 'https://data.example.test/dataset/map-only',
        }),
      ],
      { file },
    );
    const html = `<html><title>Council</title><table>
      <tr><th>Name</th><th>City</th></tr>
      <tr><td>Alpha</td><td>Oslo</td></tr>
    </table></html>`;
    const result = await runVisualQueue({
      file,
      limit: 5,
      robots: async () => true,
      loadPage: async (url) => ({
        url,
        contentType: 'text/html',
        text: url.endsWith('map-only')
          ? '<html><canvas></canvas></html>'
          : html,
      }),
    });
    assert.equal(result.processed, 2);
    assert.equal(result.done, 1);
    assert.equal(result.needsVisualReview, 1);
    assert.equal(
      result.tasks.find((task) => task.status === 'done').extracted.rows,
      2,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('robots.txt refusal blocks a task without fetching the page', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sextant-visual-'));
  const file = join(dir, 'visual-queue.json');
  try {
    enqueueVisualTargets([candidate()], { file });
    let loaded = false;
    const result = await runVisualQueue({
      file,
      robots: async () => false,
      loadPage: async () => {
        loaded = true;
        return { url: candidate().url, contentType: 'text/html', text: '' };
      },
    });
    assert.equal(loaded, false);
    assert.equal(result.blocked, 1);
    assert.match(result.tasks[0].lastError, /robots\.txt/);
    assert.equal(visualStatus(file).blocked, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
