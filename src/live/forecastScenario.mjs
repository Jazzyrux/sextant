/**
 * Automatic plurivariate forecast scenario.
 *
 * The live panel already holds the observations and `plurivariate.mjs` already
 * fits and backtests the model. This module is the missing orchestrator: it
 * chooses a target from the fields the active layers actually publish, ranks
 * the other fields, refuses a series that cannot support a fit, then returns
 * one scenario object the panel can display and the map can reuse later.
 *
 * Nothing here invents data. Every candidate, row and score comes from the
 * `props.history` arrays of the loaded features.
 */
import {
  PLURIVARIATE_MAX_DIMENSIONS,
  backtestField,
  forecastField,
} from './plurivariate.mjs';
import { t } from '../i18n/index.js';

const MIN_OBSERVATIONS = 8;
const MIN_FEATURES = 1;
const MIN_FIELDS = 3;
const MAX_FIELDS = PLURIVARIATE_MAX_DIMENSIONS;
const DEFAULT_HORIZON_HOURS = 6;

/** Weather first: these are the fields an operator acts on. */
const TARGET_PRIORITY = Object.freeze([
  'precipitation',
  'wind',
  'wind_speed',
  'windspeed',
  'cloud_cover',
  'cloudCover',
  'temperature',
  'temp',
]);

function numeric(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function historyOf(feature) {
  const history = feature?.props?.history;
  if (!history || !Array.isArray(history.time)) return null;
  return history;
}

function mean(values) {
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function statsFor(features, key) {
  const values = [];
  let featureCount = 0;
  let observations = 0;
  for (const feature of features) {
    const history = historyOf(feature);
    if (!history) continue;
    const series = Array.isArray(history[key]) ? history[key] : [];
    const finite = series.map(numeric).filter((value) => value !== null);
    if (finite.length < MIN_OBSERVATIONS) continue;
    featureCount += 1;
    observations += finite.length;
    values.push(...finite);
  }
  if (featureCount < MIN_FEATURES || observations < MIN_OBSERVATIONS)
    return null;
  const average = mean(values);
  const variance = mean(values.map((value) => (value - average) ** 2)) || 0;
  const standardDeviation = Math.sqrt(variance);
  let minimum = values[0];
  let maximum = values[0];
  for (const value of values) {
    if (value < minimum) minimum = value;
    if (value > maximum) maximum = value;
  }
  let historyLength = 1;
  for (const feature of features) {
    const length = historyOf(feature)?.time?.length || 0;
    if (length > historyLength) historyLength = length;
  }
  return {
    key,
    observations,
    featureCount,
    coverage: observations / historyLength,
    standardDeviation,
    // A field that varies on its own scale scores higher, but coverage still
    // dominates: a sparse, spectacular field is not a usable predictor.
    variability: standardDeviation / (Math.abs(average) + 1),
    minimum,
    maximum,
  };
}

function fieldStats(features) {
  const keys = new Set();
  for (const feature of features) {
    const history = historyOf(feature);
    if (!history) continue;
    for (const key of Object.keys(history)) {
      if (key === 'time' || key === 'currentIndex' || key === 'currentTime')
        continue;
      if (Array.isArray(history[key])) keys.add(key);
    }
  }
  const output = [];
  for (const key of keys) {
    const stats = statsFor(features, key);
    if (stats) output.push(stats);
  }
  return output.sort((left, right) => left.key.localeCompare(right.key));
}

function chooseTarget(stats) {
  for (const preferred of TARGET_PRIORITY) {
    const match = stats.find((entry) => entry.key === preferred);
    if (match) return match;
  }
  return [...stats].sort(
    (left, right) =>
      right.coverage * (1 + right.variability) -
        left.coverage * (1 + left.variability) ||
      right.featureCount - left.featureCount ||
      left.key.localeCompare(right.key),
  )[0];
}

function chooseFields(stats, target) {
  const predictors = stats
    .filter((entry) => entry.key !== target.key)
    .sort(
      (left, right) =>
        right.coverage - left.coverage ||
        right.variability - left.variability ||
        right.observations - left.observations ||
        left.key.localeCompare(right.key),
    )
    .slice(0, Math.max(0, Math.min(5, MAX_FIELDS - 1)))
    .map((entry) => entry.key);
  return [target.key, ...predictors];
}

function confidenceFrom(backtest, targetStats) {
  const error = Number(backtest?.rmse ?? backtest?.mae);
  const span = targetStats.maximum - targetStats.minimum;
  if (!Number.isFinite(error) || !Number.isFinite(span) || span <= 0) return 0;
  return Math.max(0, Math.min(0.99, 1 - error / span));
}

function insufficient(detail) {
  const error = new Error(
    `Données insuffisantes pour une prévision automatique : ${detail}`,
  );
  error.code = 'INSUFFICIENT_DATA';
  return error;
}

/**
 * Build the next automatic scenario from the features the active live layers
 * publish. The caller supplies `nowMs` in tests so the result is deterministic.
 *
 * @param {Array<object>} features Features with `props.history` and a layer id.
 * @param {{ nowMs?: number, horizonHours?: number }} [options]
 * @returns {object} One scenario with forecast, backtest and confidence.
 */
export function autoForecastScenario(
  features,
  { nowMs = Date.now(), horizonHours = DEFAULT_HORIZON_HOURS } = {},
) {
  if (!Array.isArray(features) || !features.length)
    throw insufficient('aucune série chargée');
  const horizon = Number(horizonHours);
  if (!Number.isFinite(horizon) || horizon <= 0)
    throw new TypeError('horizonHours doit être un nombre positif');
  const generatedAt = new Date(Number(nowMs)).toISOString();

  const stats = fieldStats(features);
  if (stats.length < MIN_FIELDS)
    throw insufficient(
      `${stats.length} champ(s) avec au moins ${MIN_OBSERVATIONS} observations, ${MIN_FIELDS} requis`,
    );

  const targetStats = chooseTarget(stats);
  if (!targetStats) throw insufficient('aucun champ cible exploitable');
  const fields = chooseFields(stats, targetStats);
  if (fields.length < MIN_FIELDS)
    throw insufficient(
      `${fields.length} champ(s) croisables, ${MIN_FIELDS} requis`,
    );

  let forecast;
  let backtest;
  try {
    forecast = forecastField(features, {
      fields,
      target: targetStats.key,
      horizon,
    });
    backtest = backtestField(features, {
      fields,
      target: targetStats.key,
    });
  } catch (error) {
    throw insufficient(error?.message || String(error));
  }

  if (!forecast?.points?.length)
    throw insufficient('aucune série ne possède de valeur future publiée');
  if (!backtest?.points?.length)
    throw insufficient(
      'aucune série ne possède assez d’historique pour le backtest',
    );

  const currentTime = features
    .map((feature) => historyOf(feature)?.currentTime)
    .map((value) => Date.parse(value))
    .filter((value) => Number.isFinite(value))
    .sort((left, right) => right - left)[0];
  const validAt =
    forecast.points.find((point) => Number.isFinite(Date.parse(point.at)))
      ?.at ||
    new Date(
      (currentTime ?? Number(nowMs)) + horizon * 3_600_000,
    ).toISOString();
  const featureCount = features.filter((feature) => historyOf(feature)).length;

  return {
    kind: 'scenario',
    auto: true,
    generatedAt,
    validAt,
    horizon,
    fields,
    target: targetStats.key,
    predictors: fields.filter((key) => key !== targetStats.key),
    forecast,
    backtest,
    confidence: Number(confidenceFrom(backtest, targetStats).toFixed(3)),
    samples: {
      features: featureCount,
      observations: targetStats.observations,
    },
    caption: t('AUTO · cible {target} à +{horizon} h · {count} séries', {
      target: targetStats.key,
      horizon,
      count: forecast.points.length,
    }),
  };
}
