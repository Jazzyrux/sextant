import test from 'node:test';
import assert from 'node:assert/strict';
import {
  backtestField,
  crossDensity,
  forecastField,
  plurivariateFields,
} from './plurivariate.mjs';

const START = Date.parse('2026-12-01T00:00:00Z');
const FIELDS = ['temperature', 'humidity', 'pressure'];
const CURRENT_INDEX = 30;

function historyFor(city) {
  const time = Array.from({ length: 48 }, (_, index) =>
    new Date(START + index * 3_600_000).toISOString(),
  );
  const temperature = [];
  const humidity = [];
  const pressure = [];
  for (let index = 0; index < time.length; index += 1) {
    const rhythm = Math.sin((index + city) / 5);
    humidity.push(55 + city * 2 + rhythm * 8);
    pressure.push(1005 + city + rhythm * 4);
    temperature.push(
      4 + 0.3 * humidity[index] - 0.4 * pressure[index] / 10 + city * 0.1,
    );
  }
  return {
    time,
    currentIndex: CURRENT_INDEX,
    currentTime: time[CURRENT_INDEX],
    temperature,
    humidity,
    pressure,
  };
}

function feature(city, values) {
  return {
    id: `city-${city}`,
    layer: 'open-meteo-cities',
    lat: 48 + city / 10,
    lon: 2 + city / 10,
    props: { name: `Ville ${city + 1}`, ...values },
  };
}

const features = Array.from({ length: 16 }, (_, city) => {
  const history = historyFor(city);
  return feature(city, {
    temperature: history.temperature[CURRENT_INDEX],
    humidity: history.humidity[CURRENT_INDEX],
    pressure: history.pressure[CURRENT_INDEX],
    history,
  });
});

test('the picker sees the history fields, not the history envelope', () => {
  assert.deepEqual(
    plurivariateFields(features).sort(),
    [...FIELDS].sort(),
  );
  assert.deepEqual(plurivariateFields([feature(0, {})]), []);
});

test('N-way density bins three live fields into eight non-empty cells', () => {
  const result = crossDensity(features, FIELDS);
  assert.equal(result.dimensions, 3);
  assert.equal(result.fields.length, 3);
  assert.equal(result.cells.length, 8);
  assert.equal(result.total, 16);
  assert.equal(result.counts.reduce((sum, count) => sum + count, 0), 16);
  assert.ok(result.counts.some((count) => count > 0));
  assert.equal(result.projections.length, 3);
  for (const projection of result.projections) {
    assert.equal(
      projection.counts.reduce((sum, count) => sum + count, 0),
      16,
    );
    assert.ok(projection.cells.every((cell) => typeof cell.label === 'string'));
  }
});

test('the forecast crosses three fields and predicts the next +6 h step', () => {
  const forecast = forecastField(features, {
    fields: FIELDS,
    target: 'temperature',
    horizon: 6,
  });
  assert.equal(forecast.kind, 'forecast');
  assert.equal(forecast.points.length, 16);
  assert.equal(forecast.target, 'temperature');
  assert.deepEqual(forecast.predictors.sort(), ['humidity', 'pressure']);
  assert.ok(Number.isFinite(forecast.mae));
  assert.ok(forecast.mae >= 0);
  assert.ok(Number.isFinite(forecast.rmse));
  assert.ok(forecast.rmse >= forecast.mae);
  assert.ok(new Set(forecast.points.map((point) => point.error)).size > 1);
  for (const point of forecast.points) {
    assert.ok(Number.isFinite(point.predicted));
    assert.ok(Number.isFinite(point.actual));
    assert.equal(point.error, Math.abs(point.predicted - point.actual));
  }
});

test('the retrospective backtest hides and predicts the latest observation', () => {
  const backtest = backtestField(features, {
    fields: FIELDS,
    target: 'temperature',
  });
  assert.equal(backtest.kind, 'backtest');
  assert.equal(backtest.points.length, 16);
  assert.ok(Number.isFinite(backtest.mae));
  assert.ok(backtest.mae > 0);
  assert.ok(Number.isFinite(backtest.rmse));
  assert.ok(backtest.rmse >= backtest.mae);
  assert.ok(new Set(backtest.points.map((point) => point.error)).size > 1);
  for (const point of backtest.points) {
    assert.equal(
      point.at,
      new Date(START + CURRENT_INDEX * 3_600_000).toISOString(),
    );
  }
});

test('both modes refuse a selection smaller than three fields', () => {
  assert.throws(
    () => crossDensity(features, ['temperature', 'humidity']),
    /au moins 3 champs/,
  );
  assert.throws(
    () =>
      forecastField(features, {
        fields: ['temperature', 'humidity'],
        target: 'temperature',
      }),
    /au moins 3 champs/,
  );
  assert.throws(
    () =>
      backtestField(features, {
        fields: ['temperature', 'humidity'],
        target: 'humidity',
      }),
    /au moins 3 champs/,
  );
});
