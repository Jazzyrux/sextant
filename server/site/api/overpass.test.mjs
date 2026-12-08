import assert from 'node:assert/strict';
import test from 'node:test';
import { handle, routes, sanitizeOverpassBody } from './overpass.js';

const URL_BASE = 'https://site.test';

/** Build a Request the way the front does. */
function post(query, { ip = '10.0.0.1', encoded = true } = {}) {
  const body = encoded ? `data=${encodeURIComponent(query)}` : query;
  return new Request(`${URL_BASE}/api/overpass`, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      'cf-connecting-ip': ip,
    },
    body,
  });
}

function url(path) {
  return new URL(`${URL_BASE}${path}`);
}

/** Point the worker at one mirror, so every test owns its cooldowns. */
function env(host) {
  return { OVERPASS_UPSTREAMS: `https://${host}/api/interpreter` };
}

function mockFetch(handler) {
  const calls = [];
  globalThis.fetch = async (target, init) => {
    calls.push({ target: String(target), init });
    return handler(String(target), init, calls.length);
  };
  return calls;
}

const BOUNDED_QUERY = `[out:json][timeout:25];
node(around:800,48.8566,2.3522)["amenity"="cafe"];
out body 10;`;

const ELEMENTS = {
  version: 0.6,
  elements: [{ type: 'node', id: 1, lat: 1, lon: 2 }],
};

test('the module owns the three front-facing routes', () => {
  assert.deepEqual(
    [...routes],
    ['/api/overpass', '/api/overpass/status', '/api/osm/features'],
  );
});

test('the status probe reports a configured proxy', async () => {
  const response = await handle(
    new Request(`${URL_BASE}/api/overpass/status`, {
      headers: { 'cf-connecting-ip': '10.0.0.2' },
    }),
    url('/api/overpass/status'),
    env('status.test'),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { configured: true });
});

test('a bounded query relays the upstream JSON envelope', async () => {
  const calls = mockFetch(async () => Response.json(ELEMENTS));
  const query = `${BOUNDED_QUERY} // relay`;
  const response = await handle(
    post(query, { ip: '10.0.0.3' }),
    url('/api/overpass'),
    env('relay.test'),
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-overpass-cache'), 'MISS');
  assert.deepEqual(await response.json(), ELEMENTS);
  assert.equal(calls.length, 1);
  // The mirror receives the QL as a form body, exactly as the Node proxy sends it.
  assert.match(String(calls[0].init.body), /^data=/);
  assert.match(String(calls[0].init.body), /amenity/);

  // The same query again is served from the isolate's cache, not the mirror.
  const again = await handle(
    post(query, { ip: '10.0.0.4' }),
    url('/api/overpass'),
    env('relay.test'),
  );
  assert.equal(again.status, 200);
  assert.equal(again.headers.get('x-overpass-cache'), 'HIT');
  assert.equal(calls.length, 1);
});

test('an unbounded selector is refused before any upstream call', async () => {
  const calls = mockFetch(async () => Response.json(ELEMENTS));
  const response = await handle(
    post('[out:json];node["amenity"="cafe"];out;', { ip: '10.0.0.5' }),
    url('/api/overpass'),
    env('unbounded.test'),
  );
  assert.equal(response.status, 400);
  assert.equal(
    (await response.json()).error,
    'Overpass query has an unbounded selector',
  );
  assert.equal(calls.length, 0);
});

test('an area-bounded element scan is refused too', async () => {
  const response = await handle(
    post(
      '[out:json];area(3600000001)->.a;node["amenity"="cafe"](area.a);out;',
      { ip: '10.0.0.6' },
    ),
    url('/api/overpass'),
    env('area.test'),
  );
  assert.equal(response.status, 400);
  assert.equal(
    (await response.json()).error,
    'Overpass area-bounded element selector not allowed',
  );
});

test('a missing body is a 400, not an empty answer', async () => {
  const response = await handle(
    new Request(`${URL_BASE}/api/overpass`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'cf-connecting-ip': '10.0.0.7',
      },
    }),
    url('/api/overpass'),
    env('missing.test'),
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, 'Missing Overpass query body');
});

test('a body over the cap is a 413', async () => {
  const request = new Request(`${URL_BASE}/api/overpass`, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      'content-length': String(40 * 1024),
      'cf-connecting-ip': '10.0.0.8',
    },
    body: 'data=x',
  });
  const response = await handle(
    request,
    url('/api/overpass'),
    env('large.test'),
  );
  assert.equal(response.status, 413);
  assert.equal((await response.json()).error, 'Overpass query too large');
});

test('a non-POST query gets 405', async () => {
  const response = await handle(
    new Request(`${URL_BASE}/api/overpass?data=x`, {
      headers: { 'cf-connecting-ip': '10.0.0.9' },
    }),
    url('/api/overpass'),
    env('method.test'),
  );
  assert.equal(response.status, 405);
});

test('every mirror failing is a 502 with no payload', async () => {
  mockFetch(async () => {
    throw new Error('network down');
  });
  const response = await handle(
    post(BOUNDED_QUERY, { ip: '10.0.0.10' }),
    url('/api/overpass'),
    env('dead.test'),
  );
  assert.equal(response.status, 502);
  const body = await response.json();
  assert.equal(body.error, 'Overpass proxy error');
  assert.equal(body.elements, undefined);
});

test('a 200 that carries an Overpass runtime error is not served as data', async () => {
  mockFetch(async () =>
    Response.json({ remark: 'runtime error: Query timed out', elements: [] }),
  );
  const response = await handle(
    post(`${BOUNDED_QUERY} // timeout`, { ip: '10.0.0.11' }),
    url('/api/overpass'),
    env('runtime.test'),
  );
  assert.equal(response.status, 502);
  assert.equal((await response.json()).elements, undefined);
});

test('an upstream 429 becomes a 429 with Retry-After', async () => {
  mockFetch(async () => new Response('Too many requests', { status: 429 }));
  const response = await handle(
    post(`${BOUNDED_QUERY} // rate`, { ip: '10.0.0.12' }),
    url('/api/overpass'),
    env('rate.test'),
  );
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('retry-after'), '5');
});

test('an unknown path is not ours', async () => {
  assert.equal(
    await handle(
      new Request(`${URL_BASE}/api/other`),
      url('/api/other'),
      env('other.test'),
    ),
    null,
  );
});

test('osm features refuses an unknown preset without calling upstream', async () => {
  const calls = mockFetch(async () => Response.json(ELEMENTS));
  const response = await handle(
    new Request(
      `${URL_BASE}/api/osm/features?preset=nope&bbox=1,2,3,4&mode=features`,
      { headers: { 'cf-connecting-ip': '10.0.0.13' } },
    ),
    url('/api/osm/features?preset=nope&bbox=1,2,3,4&mode=features'),
    env('features-bad.test'),
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, 'UNKNOWN_PRESET');
  assert.equal(calls.length, 0);
});

test('osm features summarizes a real upstream answer', async () => {
  const { OSM_PRESETS } = await import('../../../src/data/osmPresets.js');
  const preset = Object.keys(OSM_PRESETS).find(
    (id) => OSM_PRESETS[id].tags?.length,
  );
  mockFetch(async () =>
    Response.json({
      elements: [
        {
          type: 'node',
          id: 42,
          lat: 48.85,
          lon: 2.35,
          tags: { name: 'Café de Test', amenity: 'cafe' },
        },
      ],
    }),
  );
  const search = `preset=${preset}&bbox=2.30,48.80,2.40,48.90&mode=features`;
  const response = await handle(
    new Request(`${URL_BASE}/api/osm/features?${search}`, {
      headers: { 'cf-connecting-ip': '10.0.0.14' },
    }),
    url(`/api/osm/features?${search}`),
    env('features.test'),
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.mode, 'features');
  assert.equal(body.preset, preset);
  assert.equal(body.count, 1);
  assert.equal(body.features[0].id, 'node/42');
  assert.equal(body.features[0].tags.name, 'Café de Test');
});

test('the sanitizer clamps the QL timeout instead of passing it through', () => {
  const result = sanitizeOverpassBody(
    `data=${encodeURIComponent('[out:json][timeout:900];node(around:100,1,2);out;')}`,
  );
  assert.equal(result.ok, true);
  const decoded = decodeURIComponent(result.body.slice('data='.length));
  assert.match(decoded, /\[timeout:30\]/);
});
