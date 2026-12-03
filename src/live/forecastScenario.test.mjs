import test from 'node:test';
import assert from 'node:assert/strict';
import { autoForecastScenario } from './forecastScenario.mjs';

const START = Date.parse('2026-12-01T00:00:00Z');
const CURRENT_INDEX = 30;
const NOW = Date.parse('2026-12-02T06:30:00Z');

function historyFor(city, { length = 48 } = {}) {
  const time = Array.from({ length }, (_, index) =>
    new Date(START + index * 3_600_000).toISOString(),
  );
  const fields = {
    temperature: [],
    humidity: [],
    pressure: [],
    wind: [],
    cloud_cover: [],
    precipitation: [],
  };
  for (let index = 0; index < time.length; index += 1) {
    const rhythm = Math.sin((index + city) / 5);
    fields.humidity.push(55 + city * 2 + rhythm * 8);
    fields.pressure.push(1005 + city + rhythm * 4);
    fields.wind.push(8 + city * 0.4 + rhythm * 3);
    fields.cloud_cover.push(40 + city + rhythm * 20);
    fields.precipitation.push(Math.max(0, rhythm * 3 + city * 0.1));
    fields.temperature.push(
      4 +
        0.3 * fields.humidity[index] -
        (0.4 * fields.pressure[index]) / 10 +
        city * 0.1,
    );
  }
  return {
    time,
    currentIndex: Math.min(CURRENT_INDEX, time.length - 7),
    currentTime: time[Math.min(CURRENT_INDEX, time.length - 7)],
    ...fields,
  };
}

function feature(city, history) {
  return {
    id: `city-${city}`,
    layer: 'open-meteo-cities',
    lat: 48 + city / 10,
    lon: 2 + city / 10,
    props: { name: `Ville ${city + 1}`, history },
  };
}

function featuresFor(count = 12, options = {}) {
  return Array.from({ length: count }, (_, city) => {
    const history = historyFor(city, options);
    return feature(city, history);
  });
}

function sparseFeature(city, values, length = 4) {
  const time = Array.from({ length }, (_, index) =>
    new Date(START + index * 3_600_000).toISOString(),
  );
  return feature(city, {
    time,
    currentIndex: Math.max(0, length - 2),
    currentTime: time[Math.max(0, length - 2)],
    ...values,
  });
}

test('automatic scenario prioritises precipitation and selects a bounded model', () => {
  const features = featuresFor();
  const scenario = autoForecastScenario(features, { nowMs: NOW, horizonHours: 6 });

  assert.equal(scenario.kind, 'scenario');
  assert.equal(scenario.auto, true);
  assert.equal(scenario.target, 'precipitation');
  assert.ok(scenario.fields.length >= 3 && scenario.fields.length <= 6);
  assert.equal(scenario.fields[0], scenario.target);
  assert.equal(scenario.predictors.length, scenario.fields.length - 1);
  assert.equal(scenario.forecast.points.length, features.length);
  assert.equal(scenario.backtest.points.length, features.length);
  assert.equal(scenario.generatedAt, new Date(NOW).toISOString());
  assert.equal(
    scenario.validAt,
    new Date(START + (CURRENT_INDEX + 6) * 3_600_000).toISOString(),
  );
  assert.ok(scenario.confidence >= 0 && scenario.confidence <= 0.99);
  assert.equal(scenario.samples.features, features.length);
  assert.ok(scenario.samples.observations >= features.length * 8);
  assert.match(scenario.caption, /^AUTO/);
});

test('without a priority field the target is the field with the broadest variation', () => {
  const features = Array.from({ length: 10 }, (_, city) => {
    const time = Array.from({ length: 40 }, (_, index) =>
      new Date(START + index * 3_600_000).toISOString(),
    );
    const alpha = [];
    const beta = [];
    const gamma = [];
    const delta = [];
    for (let index = 0; index < time.length; index += 1) {
      alpha.push(10 + Math.sin(index / 7));
      beta.push(20 + Math.cos(index / 6));
      gamma.push(30 + Math.sin((index + city) / 5));
      delta.push(100 + (index - 20) * 9 + city * 3);
    }
    return feature(city, {
      time,
      currentIndex: 30,
      currentTime: time[30],
      alpha,
      beta,
      gamma,
      delta,
    });
  });

  const scenario = autoForecastScenario(features, { nowMs: NOW });
  assert.equal(scenario.target, 'delta');
  assert.ok(scenario.fields.includes('delta'));
  assert.ok(scenario.fields.length >= 3);
});

test('a short history is rejected instead of producing an invented forecast', () => {
  const features = [0, 1, 2].map((city) =>
    sparseFeature(city, {
      temperature: [10, 11, 12, 13],
      humidity: [50, 51, 52, 53],
      pressure: [1000, 1001, 1002, 1003],
    }),
  );
  assert.throws(
    () => autoForecastScenario(features, { nowMs: NOW }),
    (error) =>
      error.code === 'INSUFFICIENT_DATA' &&
      /insuffisantes/i.test(error.message),
  );
});

test('an empty collection is rejected with the same explicit code', () => {
  assert.throws(
    () => autoForecastScenario([], { nowMs: NOW }),
    (error) => error.code === 'INSUFFICIENT_DATA',
  );
});
