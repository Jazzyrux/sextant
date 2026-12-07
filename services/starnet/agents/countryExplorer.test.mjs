import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ACCESS,
  classifyRegistryPage,
  exploreCountry,
  pageText,
  parseSearchResults,
  pickOfficialResult,
  readDossier,
  robotsAllows,
} from './countryExplorer.js';
import { dossierFor, ESCALATION, listDossiers } from './countryDossiers.js';

test('a page that links a data file is a free bulk', () => {
  const html =
    '<h1>Corporations database</h1><p>Download the full corporations database</p>' +
    '<a href="/files/corporations.zip">All corporations (ZIP)</a>';
  const verdict = classifyRegistryPage(html, 'https://commerce.example.gov/db');
  assert.equal(verdict.access, ACCESS.freeBulk);
  assert.equal(verdict.confidence, 'high');
  assert.ok(verdict.evidence[0].length > 10);
});

test('the same file behind a price is paid, not free', () => {
  const html =
    '<p>Full corporate data monthly export — $600.00</p><a href="/x/full.zip">Download</a>';
  const verdict = classifyRegistryPage(html, 'https://sos.example.gov/bulk');
  assert.equal(verdict.access, ACCESS.paid);
});

test('an open-data portal with an API is a free API', () => {
  const html =
    '<p>Business Entities in Colorado, updated daily, available through Socrata ' +
    'and a full download.</p>';
  const verdict = classifyRegistryPage(html, 'https://data.example.gov/business');
  assert.equal(verdict.access, ACCESS.freeApi);
});

test('a request page is a request', () => {
  const page = '<h1>Open records</h1><p>Submit an open records request for the database.</p>';
  assert.equal(classifyRegistryPage(page, 'https://sos.example.gov/records').access, ACCESS.request);
});

test('a search-only page is not called a bulk', () => {
  const page = '<h1>Business entity search</h1><p>Search our business registry by name.</p>';
  assert.equal(classifyRegistryPage(page, 'https://sos.example.gov/').access, ACCESS.none);
});

test('a page we cannot read stays unknown, never "no bulk"', () => {
  const verdict = classifyRegistryPage('<html><body>Bienvenue</body></html>', 'https://x.gov/');
  assert.equal(verdict.access, ACCESS.unknown);
  assert.deepEqual(verdict.evidence, []);
});

test('pageText strips scripts and collapses whitespace', () => {
  const text = pageText('<style>a{}</style><p>Hello   <b>world</b></p><script>x()</script>');
  assert.equal(text, 'Hello world');
});

test('search results are parsed and the official one wins', () => {
  const html =
    '<a class="result__a" href="https://www.facebook.com/x">Facebook</a>' +
    '<a class="result__a" href="https://sos.example.gov/business/bulk">Bulk data</a>';
  const rows = parseSearchResults(html);
  assert.equal(rows.length, 2);
  const best = pickOfficialResult(rows);
  assert.equal(best.url, 'https://sos.example.gov/business/bulk');
});

test('a robots.txt Disallow stops the agent', async () => {
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    text: async () => 'User-agent: *\nDisallow: /private\n',
  });
  const blocked = await robotsAllows('https://x.gov/private/data', { fetchImpl });
  assert.equal(blocked.allowed, false);
  const allowed = await robotsAllows('https://x.gov/public/data', { fetchImpl });
  assert.equal(allowed.allowed, true);
});

test('one run reads pages, records evidence, and skips what it already knows', async () => {
  const root = mkdtempSync(join(tmpdir(), 'gew-dossiers-'));
  const catalogue = async () => [
    { id: 'catalog:state:1', name: 'Alpha', level: 'state' },
    { id: 'catalog:state:2', name: 'Beta', level: 'state' },
    { id: 'catalog:state:3', name: 'Gamma', level: 'state' },
  ];
  const search = async (query) => ({
    results: [{ url: `https://sos.${query.split(' ')[0].toLowerCase()}.gov/bulk`, title: 'Bulk' }],
    error: null,
  });
  const fetchImpl = async (url) => {
    if (String(url).includes('robots.txt'))
      return { ok: false, status: 404, text: async () => '' };
    return {
      ok: true,
      status: 200,
      text: async () => '<p>Download the full corporations database</p><a href="/all.zip">all</a>',
    };
  };
  const first = await exploreCountry('ZZ', {
    root,
    limit: 2,
    delayMs: 0,
    catalogue,
    search,
    fetchImpl,
    now: () => new Date('2026-11-18T10:00:00Z'),
  });
  assert.equal(first.lastVisited, 2, 'the limit bounds the run');
  assert.equal(first.total, 2);
  assert.equal(first.jurisdictions[0].access, ACCESS.freeBulk);
  assert.ok(first.jurisdictions[0].evidence.length);
  assert.ok(existsSync(join(root, 'ZZ.json')));

  const second = await exploreCountry('ZZ', {
    root,
    limit: 5,
    delayMs: 0,
    catalogue,
    search,
    fetchImpl,
  });
  assert.equal(second.runs, 2);
  assert.equal(second.total, 3, 'the remaining jurisdiction is picked up');
  assert.equal(second.lastVisited, 1, 'known jurisdictions are not read again');
});

test('a failing search is written as unexplored with its reason', async () => {
  const root = mkdtempSync(join(tmpdir(), 'gew-dossiers-'));
  const dossier = await exploreCountry('YY', {
    root,
    limit: 1,
    delayMs: 0,
    catalogue: async () => [{ id: 'catalog:state:1', name: 'Solo', level: 'state' }],
    search: async () => ({ results: [], error: 'recherche HTTP 503' }),
    fetchImpl: async () => ({ ok: false, status: 503, text: async () => '' }),
  });
  assert.equal(dossier.jurisdictions[0].access, ACCESS.unknown);
  assert.match(dossier.jurisdictions[0].reason, /503/);
  assert.equal(dossier.counts[ACCESS.unknown], 1);
});

test('the dossier derives its verdict and counts from the file', () => {
  const root = mkdtempSync(join(tmpdir(), 'gew-dossiers-'));
  assert.equal(dossierFor('QQ', { root }), null, 'a country never explored has no dossier');
  return exploreCountry('QQ', {
    root,
    limit: 1,
    delayMs: 0,
    catalogue: async () => [{ id: 'catalog:state:1', name: 'One', level: 'state' }],
    search: async () => ({ results: [], error: 'aucun' }),
    fetchImpl: async () => ({ ok: false, status: 404, text: async () => '' }),
  }).then(() => {
    const dossier = dossierFor('QQ', { root });
    assert.ok(dossier);
    assert.equal(dossier.verdict, 'à explorer', 'one unread jurisdiction keeps it open');
    assert.equal(dossier.covered, dossier.total);
    assert.match(dossier.headline, /encore à explorer/);
    assert.equal(dossier.escalation.length, 7);
    assert.equal(ESCALATION.length, 7);
    const all = listDossiers({ root });
    assert.equal(all.length, 1);
    assert.equal(all[0].country, 'QQ');
  });
});

test('readDossier returns null for an absent file, not an empty dossier', () => {
  const root = mkdtempSync(join(tmpdir(), 'gew-dossiers-'));
  assert.equal(readDossier('PP', { root }), null);
});
