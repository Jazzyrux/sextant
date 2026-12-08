import assert from 'node:assert/strict';
import test from 'node:test';
import {
  handle,
  normalizeRegionalWeather,
  resetWeatherEffectsState,
} from './weather-effects.js';

const realFetch = globalThis.fetch;

function request(path, { method = 'GET' } = {}) {
  const url = new URL(`https://example.test${path}`);
  return [new Request(url, { method }), url];
}

function current() {
  return {
    current: {
      time: '2026-12-08T09:30',
      temperature_2m: 7.4,
      apparent_temperature: 5.1,
      precipitation: 0,
      weather_code: 3,
      cloud_cover: 88,
      wind_speed_10m: 14.2,
      wind_direction_10m: 240,
      visibility: 12000,
    },
  };
}

test.beforeEach(() => {
  resetWeatherEffectsState();
  globalThis.fetch = realFetch;
});

test.after(() => {
  globalThis.fetch = realFetch;
});

test('the point weather is normalized from the real upstream values', () => {
  assert.deepEqual(normalizeRegionalWeather(current()), {
    observedAt: '2026-12-08T09:30:00.000Z',
    temperatureC: 7.4,
    apparentTemperatureC: 5.1,
    precipitationMm: 0,
    cloudCoverPct: 88,
    windKph: 14.2,
    windDirectionDeg: 240,
    visibilityM: 12000,
    weatherCode: 3,
  });
});

test('the endpoint forwards the point and reports a ready observation', async () => {
  let called = null;
  globalThis.fetch = async (url) => {
    called = String(url);
    return new Response(JSON.stringify(current()), { status: 200 });
  };
  const [req, url] = request(
    '/api/weather-effects?latitude=48.8566&longitude=2.3522',
  );
  const response = await handle(req, url);
  assert.equal(response.status, 200);
  assert.match(called, /api\.open-meteo\.com/);
  assert.match(called, /latitude=48\.85660/);
  assert.match(called, /longitude=2\.35220/);
  assert.match(called, /timezone=UTC/);
  const body = await response.json();
  assert.equal(body.status, 'ready');
  assert.deepEqual(body.coordinates, { latitude: 48.8566, longitude: 2.3522 });
  assert.equal(body.weather.temperatureC, 7.4);
  assert.ok(body.retrievedAt);
});

test('a repeated point is served from the isolate cache', async () => {
  globalThis.fetch = async () =>
    new Response(JSON.stringify(current()), { status: 200 });
  const first = request('/api/weather-effects?latitude=10&longitude=20');
  await handle(...first);
  const second = request('/api/weather-effects?latitude=10&longitude=20');
  const response = await handle(...second);
  assert.equal(response.headers.get('x-weather-effects'), 'HIT');
  assert.equal((await response.json()).status, 'cached');
});

test('missing coordinates are a 400 and upstream failure is a 503', async () => {
  globalThis.fetch = async () => {
    throw new Error('network down');
  };
  let response = await handle(...request('/api/weather-effects'));
  assert.equal(response.status, 400);
  assert.equal(
    (await response.json()).error,
    'Valid latitude and longitude are required',
  );

  response = await handle(
    ...request('/api/weather-effects?latitude=91&longitude=0'),
  );
  assert.equal(response.status, 400);

  response = await handle(
    ...request('/api/weather-effects?latitude=40&longitude=3'),
  );
  assert.equal(response.status, 503);
  assert.equal(
    (await response.json()).error,
    'Weather effects are temporarily unavailable',
  );
});
