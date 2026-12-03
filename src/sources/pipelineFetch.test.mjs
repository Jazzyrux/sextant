import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createPipelineFetch,
  pipelineApiPath,
  PIPELINE_PROVIDER_PREFIXES,
} from './pipelineFetch.js';
import { PROVIDER_SOURCES } from '../../services/pipeline/providers.mjs';

test('the browser allowlist and the pipeline registry cannot drift apart', () => {
  assert.deepEqual(
    [...PIPELINE_PROVIDER_PREFIXES].sort(),
    PROVIDER_SOURCES.map((source) => source.id).sort(),
  );
});

test('known source reads are routed through the pipeline gateway', () => {
  assert.equal(
    pipelineApiPath('/api/news/feed?limit=20'),
    '/api/pipeline/provider/news/feed?limit=20',
  );
  assert.equal(
    pipelineApiPath('/api/military-installations?bbox=1,2,3,4'),
    '/api/pipeline/provider/military-installations?bbox=1,2,3,4',
  );
  assert.equal(
    pipelineApiPath('/api/intel/reference?kind=market'),
    '/api/pipeline/provider/intel/reference?kind=market',
  );
  assert.equal(
    pipelineApiPath('/api/macro/points?limit=1'),
    '/api/pipeline/macro/points?limit=1',
  );
  assert.equal(
    pipelineApiPath('/api/businesses/registers'),
    '/api/pipeline/businesses/registers',
  );
});

test('pipeline routes, unknown routes and non-API URLs are untouched', () => {
  assert.equal(pipelineApiPath('/api/pipeline/layers'), null);
  assert.equal(pipelineApiPath('/api/setup/status'), null);
  assert.equal(pipelineApiPath('/assets/logo.svg'), null);
  assert.equal(pipelineApiPath('https://example.test/api/news'), null);
});

test('the fetch wrapper preserves the init and rewrites only known paths', async () => {
  const calls = [];
  const fetch = createPipelineFetch(async (url, init) => {
    calls.push({ url, init });
    return new Response('{}', { status: 200 });
  });
  const init = { signal: new AbortController().signal };
  await fetch('/api/cyclones', init);
  await fetch('/api/pipeline/mcp', init);
  assert.deepEqual(
    calls.map((call) => call.url),
    ['/api/pipeline/provider/cyclones', '/api/pipeline/mcp'],
  );
  assert.equal(calls[0].init, init);
});
