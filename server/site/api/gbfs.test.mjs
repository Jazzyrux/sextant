import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { _resetGbfsLimiter, fetchGbfsUpstream, handle } from './gbfs.js';

const INFO = 'https://gbfs.bcycle.com/bcycle_indego/station_information.json';
const STATUS = 'https://gbfs.bcycle.com/bcycle_indego/station_status.json';

const originalFetch = globalThis.fetch;

beforeEach(() => {
  _resetGbfsLimiter();
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function proxyUrl(target) {
  return new URL(
    `/api/gbfs/${encodeURIComponent(target)}`,
    'https://site.test',
  );
}

function upstream(body, { status = 200, headers = {} } = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

test('the encoded upstream URL is fetched as-is and relayed as JSON', async () => {
  const seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push({ url, init });
    return upstream({ data: { stations: [{ station_id: 'a' }] } });
  };
  const response = await handle(new Request(proxyUrl(INFO)), proxyUrl(INFO));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    data: { stations: [{ station_id: 'a' }] },
  });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, INFO);
  assert.equal(seen[0].init.redirect, 'manual');
  assert.equal(seen[0].init.headers['Client-Identifier'], 'sextant');
  assert.equal(
    response.headers.get('content-type'),
    'application/json; charset=utf-8',
  );
  assert.equal(response.headers.get('cache-control'), 'public, max-age=300');
  assert.equal(response.headers.get('x-gbfs-upstream'), 'gbfs.bcycle.com');
});

test('station_status stays uncached and Entur gets its client header', async () => {
  const seen = [];
  const entur =
    'https://api.entur.io/mobility/v2/gbfs/v2/kolumbusbysykkel/station_status';
  globalThis.fetch = async (url, init) => {
    seen.push({ url, init });
    return upstream({ data: {} });
  };
  const response = await handle(
    new Request(proxyUrl(STATUS)),
    proxyUrl(STATUS),
  );
  assert.equal(response.headers.get('cache-control'), 'no-store');

  await handle(new Request(proxyUrl(entur)), proxyUrl(entur));
  assert.equal(seen.at(-1).init.headers['ET-Client-Name'], 'sextant-bikeshare');
});

test('only https, allowlisted hosts and station endpoints are proxied', async () => {
  let fetched = 0;
  globalThis.fetch = async () => {
    fetched += 1;
    return upstream({});
  };

  const plain = 'http://gbfs.bcycle.com/bcycle_indego/station_status.json';
  const plainResponse = await handle(
    new Request(proxyUrl(plain)),
    proxyUrl(plain),
  );
  assert.equal(plainResponse.status, 400);

  const hostile = 'https://evil.example/station_status.json';
  const hostileResponse = await handle(
    new Request(proxyUrl(hostile)),
    proxyUrl(hostile),
  );
  assert.equal(hostileResponse.status, 403);

  const wrongPath = 'https://gbfs.bcycle.com/bcycle_indego/gbfs.json';
  const wrongResponse = await handle(
    new Request(proxyUrl(wrongPath)),
    proxyUrl(wrongPath),
  );
  assert.equal(wrongResponse.status, 400);

  const enturWrongTree = 'https://api.entur.io/other/station_information.json';
  const enturResponse = await handle(
    new Request(proxyUrl(enturWrongTree)),
    proxyUrl(enturWrongTree),
  );
  assert.equal(enturResponse.status, 400);
  assert.equal(fetched, 0);
});

test('a redirect is refused instead of followed', async () => {
  globalThis.fetch = async () =>
    new Response(null, {
      status: 302,
      headers: { location: 'https://evil.example/station_status.json' },
    });
  const response = await handle(
    new Request(proxyUrl(STATUS)),
    proxyUrl(STATUS),
  );
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), {
    error: 'GBFS upstream redirect refused',
  });
});

test('an oversized declared body is refused before reading it', async () => {
  globalThis.fetch = async () =>
    new Response('{}', {
      status: 200,
      headers: { 'content-length': String(6 * 1024 * 1024) },
    });
  const response = await handle(
    new Request(proxyUrl(STATUS)),
    proxyUrl(STATUS),
  );
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), {
    error: 'GBFS upstream response too large',
  });
});

test('a non-JSON upstream body is a 502, never relayed', async () => {
  globalThis.fetch = async () =>
    new Response('<html>nope</html>', {
      status: 200,
      headers: { 'content-type': 'text/html' },
    });
  const response = await handle(
    new Request(proxyUrl(STATUS)),
    proxyUrl(STATUS),
  );
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), {
    error: 'GBFS upstream returned non-JSON',
  });
});

test('a timeout aborts the upstream and answers 504', async () => {
  globalThis.fetch = async () => {
    const error = new Error('aborted');
    error.name = 'AbortError';
    throw error;
  };
  const response = await handle(
    new Request(proxyUrl(STATUS)),
    proxyUrl(STATUS),
  );
  assert.equal(response.status, 504);
  assert.deepEqual(await response.json(), { error: 'GBFS upstream timeout' });
});

test('fetchGbfsUpstream enforces its own timeout', async () => {
  await assert.rejects(
    fetchGbfsUpstream(STATUS, {
      timeoutMs: 10,
      fetchImpl: (_url, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            const error = new Error('aborted');
            error.name = 'AbortError';
            reject(error);
          });
        }),
    }),
    (error) => error.name === 'AbortError',
  );
});

test('other routes, methods and clients are handled explicitly', async () => {
  assert.equal(
    await handle(
      new Request('https://site.test/api/x'),
      new URL('https://site.test/api/x'),
    ),
    null,
  );

  const post = await handle(
    new Request(proxyUrl(STATUS), { method: 'POST' }),
    proxyUrl(STATUS),
  );
  assert.equal(post.status, 405);

  const missing = new URL('https://site.test/api/gbfs');
  const missingResponse = await handle(new Request(missing), missing);
  assert.equal(missingResponse.status, 400);

  globalThis.fetch = async () => upstream({});
  const rejected = [];
  for (let index = 0; index < 121; index += 1) {
    rejected.push(
      await handle(
        new Request(proxyUrl(STATUS), {
          headers: { 'CF-Connecting-IP': '198.51.100.7' },
        }),
        proxyUrl(STATUS),
      ),
    );
  }
  assert.equal(rejected.at(-1).status, 429);
  assert.equal(rejected.at(-1).headers.get('retry-after'), '10');
});
