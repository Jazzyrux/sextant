import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { _resetRadioState, handle } from './radio.js';

const originalFetch = globalThis.fetch;
const BASE_TAGS = [
  'news',
  'talk',
  'weather',
  'emergency',
  'scanner',
  'aviation',
  'marine',
  'traffic',
];

beforeEach(() => {
  _resetRadioState();
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

/** A structurally valid Radio Browser row for every base tag query. */
function stationRow(index) {
  return {
    stationuuid: crypto.randomUUID(),
    name: `Station ${index}`,
    url_resolved: `https://stream.example.com/${index}.mp3`,
    homepage: 'https://radio.example.com',
    lastcheckok: 1,
    hls: 0,
    geo_lat: 48.85 + (index % 10) * 0.01,
    geo_long: 2.35 + (index % 10) * 0.01,
    codec: 'MP3',
    tags: BASE_TAGS.join(','),
    language: 'french',
    countrycode: 'FR',
    country: 'France',
    clickcount: 1000 - index,
  };
}

/** A fetch standing in for discovery, every search and the click report. */
function radioFetch({
  stations = (index) => stationRow(index),
  onSearch = null,
  redirectSearch = false,
} = {}) {
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    calls.push({ url, init });
    if (url.pathname === '/json/servers')
      return new Response(
        JSON.stringify([{ name: 'de1.api.radio-browser.info' }]),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    if (url.pathname === '/json/stations/search') {
      if (redirectSearch)
        return new Response(null, {
          status: 302,
          headers: { location: 'https://evil.example/x' },
        });
      const rows = onSearch
        ? onSearch(url)
        : Array.from({ length: 500 }, (_value, index) => stations(index));
      return new Response(JSON.stringify(rows), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (url.pathname.startsWith('/json/url/'))
      return new Response('', { status: 200 });
    return new Response('', { status: 404 });
  };
  return calls;
}

function stationsUrl() {
  return new URL('/api/radio/stations', 'https://site.test');
}

test('the directory envelope is the server contract', async () => {
  radioFetch();
  const url = stationsUrl();
  const response = await handle(new Request(url), url);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.ok(Array.isArray(body.stations));
  assert.ok(body.stations.length >= 375);
  assert.ok(body.stations.length <= 750);
  assert.equal(body.stale, false);
  assert.equal(body.degraded, false);
  assert.equal(body.degradedReason, null);
  assert.equal(body.acceptedGeneration, 1);
  assert.equal(typeof body.catalogInstance, 'string');
  assert.ok(body.catalogInstance.length > 0);
  assert.ok(Number.isFinite(Date.parse(body.updatedAt)));
  assert.equal(body.rejectedStationCount, 0);
  assert.equal(body.coverage.successfulQueries, 9);
  assert.equal(body.coverage.totalQueries, 9);
  assert.equal(body.coverage.stationCount, body.stations.length);
  const station = body.stations[0];
  assert.equal(typeof station.streamUrl, 'string');
  assert.ok(station.streamUrl.startsWith('https://'));
  assert.equal(station.metadataTrust, 'untrusted-community');
  assert.equal(station.clickCount, undefined);
});

test('the catalog is reused inside its freshness window', async () => {
  const calls = radioFetch();
  const url = stationsUrl();
  await handle(new Request(url), url);
  const searchCalls = calls.filter(
    (call) => call.url.pathname === '/json/stations/search',
  ).length;
  await handle(new Request(url), url);
  assert.equal(
    calls.filter((call) => call.url.pathname === '/json/stations/search')
      .length,
    searchCalls,
  );
});

test('a click is reported only for a station this instance served', async () => {
  const calls = radioFetch();
  const url = stationsUrl();
  const body = await (await handle(new Request(url), url)).json();
  const served = body.stations[0].id;

  const clickUrl = new URL(`/api/radio/click/${served}`, 'https://site.test');
  const accepted = await handle(
    new Request(clickUrl, { method: 'POST' }),
    clickUrl,
  );
  assert.equal(accepted.status, 204);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(calls.some((call) => call.url.pathname === `/json/url/${served}`));

  const unknown = new URL(
    `/api/radio/click/${crypto.randomUUID()}`,
    'https://site.test',
  );
  const refused = await handle(
    new Request(unknown, { method: 'POST' }),
    unknown,
  );
  assert.equal(refused.status, 404);
  assert.deepEqual(await refused.json(), { error: 'Unknown radio station' });

  const wrongMethod = await handle(new Request(clickUrl), clickUrl);
  assert.equal(wrongMethod.status, 405);
});

test('an empty upstream catalog never becomes an empty success', async () => {
  radioFetch({ onSearch: () => [] });
  const url = stationsUrl();
  const response = await handle(new Request(url), url);
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.degraded, true);
  assert.ok(body.degradedReason);
  assert.equal(body.stations, undefined);
});

test('redirecting mirrors are refused, so the directory fails honestly', async () => {
  radioFetch({ redirectSearch: true });
  const url = stationsUrl();
  const response = await handle(new Request(url), url);
  assert.equal(response.status, 503);
});

test('other routes, methods and bad priority configuration are explicit', async () => {
  const other = new URL('/api/radio/other', 'https://site.test');
  assert.equal(await handle(new Request(other), other), null);

  const url = stationsUrl();
  const post = await handle(new Request(url, { method: 'POST' }), url);
  assert.equal(post.status, 405);

  radioFetch();
  const invalid = await handle(new Request(url), url, {
    RADIO_PRIORITY_COUNTRIES: 'FRA,ZZ',
  });
  assert.equal(invalid.status, 500);
});
