import assert from 'node:assert/strict';
import test from 'node:test';
import {
  catalogueSnapshotUrl,
  readWorldCatalogue,
  readWorldEntry,
  snapshotUrl,
} from './readSource.js';

/** A response whose body is the text given, as the browser would get it. */
function response(body, { ok = true, status = 200 } = {}) {
  return {
    ok,
    status,
    text: async () => body,
  };
}

const SNAPSHOT = {
  ok: true,
  id: 'spaceports',
  count: 99,
  unit: 'spatioports',
  points: [{ lat: 5.2, lon: -52.8, title: 'Guiana Space Centre' }],
  readAt: 1_765_000_000_000,
  license: 'CC0 1.0 (Wikidata)',
};

test('a static file lives under data/layers, one per entry', () => {
  assert.equal(snapshotUrl('spaceports'), '/data/layers/spaceports.json');
  assert.equal(
    snapshotUrl('spaceports', '/sextant/'),
    '/sextant/data/layers/spaceports.json',
  );
});

test('the route wins when it answers JSON', async () => {
  const asked = [];
  const fetchImpl = async (url) => {
    asked.push(url);
    return response(JSON.stringify({ ...SNAPSHOT, count: 101 }));
  };
  const payload = await readWorldEntry('spaceports', { fetchImpl });
  assert.equal(payload.count, 101);
  assert.equal(payload.via, 'api');
  assert.deepEqual(asked, ['/api/world/read?id=spaceports']);
});

test('a static site that answers the page is not a read: the snapshot is', async () => {
  const asked = [];
  const fetchImpl = async (url) => {
    asked.push(url);
    // A hosted static site answers index.html on any path: 200, not JSON.
    if (url.startsWith('/api/world/read'))
      return response('<!doctype html><html></html>');
    return response(JSON.stringify(SNAPSHOT));
  };
  const payload = await readWorldEntry('spaceports', { fetchImpl });
  assert.equal(payload.count, 99);
  assert.equal(payload.points.length, 1);
  assert.equal(payload.license, 'CC0 1.0 (Wikidata)');
  assert.equal(payload.via, 'snapshot');
  assert.deepEqual(asked, [
    '/api/world/read?id=spaceports',
    '/data/layers/spaceports.json',
  ]);
});

test('a refusal from the route is kept: no snapshot stands in for it', async () => {
  const fetchImpl = async (url) => {
    if (url.startsWith('/api/world/read'))
      return response(JSON.stringify({ ok: false, reason: 'clé requise' }));
    return response(JSON.stringify(SNAPSHOT));
  };
  const payload = await readWorldEntry('spaceports', { fetchImpl });
  assert.equal(payload.ok, false);
  assert.equal(payload.reason, 'clé requise');
  assert.equal(payload.via, 'api');
});

test('an error answer in JSON is the route’s word, not a reason to fall back', async () => {
  const asked = [];
  const fetchImpl = async (url) => {
    asked.push(url);
    return response(
      JSON.stringify({ ok: false, reason: 'HTTP 503 sur la source' }),
      {
        ok: false,
        status: 503,
      },
    );
  };
  const payload = await readWorldEntry('spaceports', { fetchImpl });
  assert.equal(payload.ok, false);
  assert.equal(payload.status, 503);
  assert.equal(payload.reason, 'HTTP 503 sur la source');
  assert.deepEqual(asked, ['/api/world/read?id=spaceports']);
});

test('the catalogue has its own static file, under the same base', () => {
  assert.equal(catalogueSnapshotUrl(), '/data/catalogue.json');
  assert.equal(
    catalogueSnapshotUrl('/sextant/'),
    '/sextant/data/catalogue.json',
  );
});

test('the catalogue reads the route when it answers JSON', async () => {
  const asked = [];
  const fetchImpl = async (url) => {
    asked.push(url);
    return response(
      JSON.stringify({ ok: true, summary: { layers: 63, feeds: 12 } }),
    );
  };
  const payload = await readWorldCatalogue({ fetchImpl });
  assert.equal(payload.summary.layers, 63);
  assert.equal(payload.via, 'api');
  assert.deepEqual(asked, ['/api/world/catalogue']);
});

test('a static site serves the page, so the catalogue reads data/catalogue.json', async () => {
  const asked = [];
  const fetchImpl = async (url) => {
    asked.push(url);
    if (url === '/api/world/catalogue')
      return response('<!DOCTYPE html><html></html>');
    return response(
      JSON.stringify({
        ok: true,
        summary: { layers: 63, feeds: 12 },
        layers: [{ id: 'spaceports' }],
        feeds: [],
      }),
    );
  };
  const payload = await readWorldCatalogue({ fetchImpl });
  assert.equal(payload.summary.feeds, 12);
  assert.equal(payload.layers.length, 1);
  assert.equal(payload.via, 'snapshot');
  assert.deepEqual(asked, ['/api/world/catalogue', '/data/catalogue.json']);
});

test('a missing catalogue file is named as the catalogue, not a layer', async () => {
  const fetchImpl = async () => response('nope', { ok: false, status: 404 });
  await assert.rejects(
    readWorldCatalogue({ fetchImpl }),
    /HTTP 404 · catalogue introuvable \\(404\\)/,
  );
});

test('when neither answers, the error names both', async () => {
  const fetchImpl = async (url) =>
    url.startsWith('/api/world/read')
      ? response('not found', { ok: false, status: 404 })
      : response('not found', { ok: false, status: 404 });
  await assert.rejects(
    readWorldEntry('spaceports', { fetchImpl }),
    /HTTP 404 · relevé introuvable \\(404\\)/,
  );
});
