/**
 * Plurivariate crossing, forecast and retrospective backtest.
 *
 * The bivariate legend crosses two fields. This module crosses any number of
 * numeric fields published by the live layers: it bins the joint distribution
 * in N dimensions, projects every field pair back to a readable 2D grid, and
 * fits a small linear model of one target field on the others. The model can
 * predict a future step (Open-Meteo publishes the hourly forecast) and replay
 * the most recent observation (hold it out, predict it, compare it).
 *
 * Every value comes from the features the layers actually loaded: the history
 * arrays published with each feature and its current props. No series is
 * synthesised for the demonstration.
 */
import { t } from '../i18n/index.js';

const HISTORY = 'history';
const MAX_DIMENSIONS = 6;

function numeric(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function historyOf(feature) {
  const history = feature?.props?.[HISTORY];
  if (!history || !Array.isArray(history.time)) return null;
  return history;
}

/** Numeric fields every history row can train on: the panel's picker. */
export function plurivariateFields(features) {
  const first = (Array.isArray(features) ? features : [])
    .map(historyOf)
    .find(Boolean);
  if (!first) return [];
  const fields = [];
  for (const key of Object.keys(first)) {
    if (key === 'time' || key === 'currentIndex' || key === 'currentTime')
      continue;
    const values = first[key];
    if (!Array.isArray(values)) continue;
    const count = values.filter((value) => numeric(value) !== null).length;
    if (count >= 6) fields.push({ key, count });
  }
  return fields
    .sort(
      (left, right) =>
        right.count - left.count || left.key.localeCompare(right.key),
    )
    .map((entry) => entry.key);
}

function alignedRows(feature, fields) {
  const history = historyOf(feature);
  if (!history) return [];
  return history.time.map((at, index) => ({
    at,
    index,
    values: fields.map((field) => numeric(history[field]?.[index])),
  }));
}

function median(values) {
  const sorted = values
    .filter((value) => numeric(value) !== null)
    .map(Number)
    .sort((left, right) => left - right);
  if (!sorted.length) return null;
  return sorted[Math.floor(sorted.length / 2)];
}

function mean(values) {
  const nums = values.map(Number).filter(Number.isFinite);
  return nums.length
    ? nums.reduce((sum, value) => sum + value, 0) / nums.length
    : null;
}

function rmseOf(errors) {
  if (!errors.length) return null;
  return Math.sqrt(mean(errors.map((error) => error * error)));
}

/* --------------------------------------------------------- linear model */

function solve(A, b) {
  const size = b.length;
  const matrix = A.map((row, index) => [...row, b[index]]);
  for (let column = 0; column < size; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < size; row += 1) {
      if (Math.abs(matrix[row][column]) > Math.abs(matrix[pivot][column]))
        pivot = row;
    }
    if (
      !Number.isFinite(matrix[pivot][column]) ||
      Math.abs(matrix[pivot][column]) < 1e-12
    )
      return null;
    [matrix[column], matrix[pivot]] = [matrix[pivot], matrix[column]];
    const scale = matrix[column][column];
    for (let entry = column; entry <= size; entry += 1)
      matrix[column][entry] /= scale;
    for (let row = 0; row < size; row += 1) {
      if (row === column) continue;
      const factor = matrix[row][column];
      if (!factor) continue;
      for (let entry = column; entry <= size; entry += 1)
        matrix[row][entry] -= factor * matrix[column][entry];
    }
  }
  const solution = matrix.map((row) => row[size]);
  return solution.every(Number.isFinite) ? solution : null;
}

/**
 * Standardised least squares with a tiny ridge term. Standardising keeps a
 * pressure (hPa) and a humidity (%) on the same footing; the ridge only makes
 * the normal equations solvable when two fields move together.
 */
export function fitLinearModel(rows, target, predictors) {
  const clean = rows.filter(
    (row) =>
      numeric(row.target) !== null &&
      predictors.every((_, index) => numeric(row.values?.[index]) !== null),
  );
  if (clean.length < predictors.length + 2) return null;
  const means = predictors.map((_, index) =>
    mean(clean.map((row) => row.values[index])),
  );
  const sigmas = predictors.map((_, index) => {
    const values = clean.map((row) => Number(row.values[index]));
    const average = means[index];
    const variance = mean(values.map((value) => (value - average) ** 2));
    return Math.sqrt(variance) || 1;
  });
  const design = clean.map((row) => [
    1,
    ...predictors.map(
      (_, index) => (Number(row.values[index]) - means[index]) / sigmas[index],
    ),
  ]);
  const response = clean.map((row) => Number(row.target));
  const size = predictors.length + 1;
  let weights = null;
  for (const ridge of [1e-8, 1e-5, 1e-2, 1]) {
    const normal = Array.from({ length: size }, () => Array(size).fill(0));
    for (let row = 0; row < size; row += 1) {
      for (let column = 0; column < size; column += 1) {
        normal[row][column] = design.reduce(
          (sum, vector) => sum + vector[row] * vector[column],
          0,
        );
        if (row === column && row > 0) normal[row][column] += ridge;
      }
    }
    const projected = Array.from({ length: size }, (_, row) =>
      design.reduce(
        (sum, vector, index) => sum + vector[row] * response[index],
        0,
      ),
    );
    weights = solve(normal, projected);
    if (weights) break;
  }
  if (!weights) return null;
  return {
    weights,
    means,
    sigmas,
    predict(values) {
      const vector = [
        1,
        ...values.map(
          (value, index) => (Number(value) - means[index]) / sigmas[index],
        ),
      ];
      return vector.reduce(
        (sum, value, index) => sum + value * weights[index],
        0,
      );
    },
  };
}

function trainingRows(aligned, targetIndex, predictorIndices, upTo) {
  return aligned
    .filter((row) => row.index <= upTo)
    .map((row) => ({
      target: numeric(row.values?.[targetIndex]),
      values: predictorIndices.map((index) => row.values?.[index]),
    }))
    .filter(
      (row) =>
        numeric(row.target) !== null &&
        row.values.every((value) => numeric(value) !== null),
    );
}

/* ------------------------------------------------------------ forecasting */

/**
 * Forecast the target field at `horizon` hours from now, using the observed
 * history up to the current index and the forecast predictor values stored in
 * the same history. Also reports the actual future value when the source
 * publishes it, so the point can be compared without pretending it was unknown.
 */
export function forecastField(features, { fields, target, horizon = 6 } = {}) {
  const keys = [...new Set(Array.isArray(fields) ? fields : [])];
  if (keys.length < 3)
    throw new Error('Le croisement demande au moins 3 champs');
  if (!keys.includes(target))
    throw new Error('Le champ cible doit être sélectionné');
  const predictors = keys.filter((key) => key !== target);
  const targetIndex = keys.indexOf(target);
  const predictorIndices = predictors.map((key) => keys.indexOf(key));
  const points = [];
  let skipped = 0;
  for (const feature of features) {
    const aligned = alignedRows(feature, keys);
    if (!aligned.length) continue;
    const history = historyOf(feature);
    const currentIndex = Number(history?.currentIndex);
    if (!Number.isFinite(currentIndex) || currentIndex < 0) continue;
    const currentTime = Date.parse(
      history.currentTime || history.time[currentIndex],
    );
    const targetTime = currentTime + horizon * 3_600_000;
    if (!Number.isFinite(targetTime)) continue;
    const future = aligned.find((row) => Date.parse(row.at) >= targetTime);
    if (!future) {
      skipped += 1;
      continue;
    }
    const futureValues = predictorIndices.map((index) =>
      numeric(future.values?.[index]),
    );
    if (futureValues.some((value) => value === null)) {
      skipped += 1;
      continue;
    }
    const model = fitLinearModel(
      trainingRows(aligned, targetIndex, predictorIndices, currentIndex),
      target,
      predictors,
    );
    if (!model) {
      skipped += 1;
      continue;
    }
    const predicted = model.predict(futureValues);
    const actual = numeric(history[target]?.[future.index]);
    const point = {
      id: String(feature.id || ''),
      name: String(feature.props?.name || feature.id || ''),
      layer: feature.layer || '',
      at: future.at,
      predicted,
      actual,
      error: actual === null ? null : Math.abs(predicted - actual),
    };
    points.push(point);
  }
  const errors = points
    .map((point) => point.error)
    .filter((error) => error !== null);
  return {
    kind: 'forecast',
    fields: keys,
    target,
    horizon,
    predictors,
    points,
    skipped,
    mae: errors.length ? mean(errors) : null,
    rmse: rmseOf(errors),
    caption: t('{count} villes · cible {target} à {horizon} h', {
      count: points.length,
      target,
      horizon,
    }),
  };
}

/**
 * Retrospective mode: hide the latest observation, fit on what came before it,
 * predict it from the other selected fields and compare with the observation
 * that was actually published. The MAE/RMSE come from these real holdouts.
 */
export function backtestField(features, { fields, target } = {}) {
  const keys = [...new Set(Array.isArray(fields) ? fields : [])];
  if (keys.length < 3) throw new Error('Le backtest demande au moins 3 champs');
  if (!keys.includes(target))
    throw new Error('Le champ cible doit être sélectionné');
  const predictors = keys.filter((key) => key !== target);
  const targetIndex = keys.indexOf(target);
  const predictorIndices = predictors.map((key) => keys.indexOf(key));
  const points = [];
  let skipped = 0;
  for (const feature of features) {
    const aligned = alignedRows(feature, keys);
    if (!aligned.length) continue;
    const history = historyOf(feature);
    const currentIndex = Number(history?.currentIndex);
    if (!Number.isFinite(currentIndex) || currentIndex < 1) continue;
    const held = aligned.find((row) => row.index === currentIndex);
    if (!held) {
      skipped += 1;
      continue;
    }
    const actual = numeric(held.values?.[targetIndex]);
    if (actual === null) {
      skipped += 1;
      continue;
    }
    const model = fitLinearModel(
      trainingRows(aligned, targetIndex, predictorIndices, currentIndex - 1),
      target,
      predictors,
    );
    if (!model) {
      skipped += 1;
      continue;
    }
    const values = predictorIndices.map((index) =>
      numeric(held.values?.[index]),
    );
    if (values.some((value) => value === null)) {
      skipped += 1;
      continue;
    }
    const predicted = model.predict(values);
    points.push({
      id: String(feature.id || ''),
      name: String(feature.props?.name || feature.id || ''),
      layer: feature.layer || '',
      at: held.at,
      predicted,
      actual,
      observed: actual,
      error: Math.abs(predicted - actual),
    });
  }
  const errors = points.map((point) => point.error);
  return {
    kind: 'backtest',
    fields: keys,
    target,
    predictors,
    points,
    skipped,
    mae: errors.length ? mean(errors) : null,
    rmse: rmseOf(errors),
    caption: t('{count} observations retirées puis prédites', {
      count: points.length,
    }),
  };
}

/* ------------------------------------------------------- N-D density/cross */

/** Joint N-way classes: one low/high median split per selected field. */
export function crossDensity(features, fields) {
  const keys = [...new Set(Array.isArray(fields) ? fields : [])];
  if (keys.length < 3)
    throw new Error('Le croisement demande au moins 3 champs');
  if (keys.length > MAX_DIMENSIONS)
    throw new Error(`Le croisement est borné à ${MAX_DIMENSIONS} champs`);
  const points = [];
  for (const feature of features) {
    const values = keys.map((key) => numeric(feature?.props?.[key]));
    if (values.some((value) => value === null)) continue;
    points.push({ feature, values });
  }
  const thresholds = keys.map((_, index) =>
    median(points.map((point) => point.values[index])),
  );
  const words = ['Faible', 'Élevé'];
  const size = 1 << keys.length;
  const counts = Array.from({ length: size }, () => 0);
  const cells = Array.from({ length: size }, (_, cell) => ({
    index: cell,
    classes: keys.map((_, dimension) => (cell >> dimension) & 1),
    count: 0,
  }));
  for (const point of points) {
    let cell = 0;
    point.values.forEach((value, dimension) => {
      const threshold = thresholds[dimension];
      const high = threshold === null ? 0 : Number(value) > threshold ? 1 : 0;
      cell |= high << dimension;
    });
    counts[cell] += 1;
    cells[cell].count += 1;
  }
  for (const cell of cells) {
    cell.label = keys
      .map(
        (key, dimension) =>
          `${key} ${words[cell.classes[dimension]].toLowerCase()}`,
      )
      .join(' · ');
    cell.shortLabel = cell.classes.map((value) => words[value][0]).join('');
  }
  const projections = [];
  for (let left = 0; left < keys.length; left += 1) {
    for (let right = left + 1; right < keys.length; right += 1) {
      const pairCounts = [0, 0, 0, 0];
      for (const point of points) {
        const a =
          thresholds[left] !== null &&
          Number(point.values[left]) > thresholds[left]
            ? 1
            : 0;
        const b =
          thresholds[right] !== null &&
          Number(point.values[right]) > thresholds[right]
            ? 1
            : 0;
        pairCounts[a * 2 + b] += 1;
      }
      projections.push({
        a: keys[left],
        b: keys[right],
        counts: pairCounts,
        cells: pairCounts.map((count, index) => ({
          index,
          count,
          label: `${keys[left]} ${words[index >> 1].toLowerCase()} · ${keys[right]} ${words[index & 1].toLowerCase()}`,
        })),
      });
    }
  }
  return {
    kind: 'cross',
    dimensions: keys.length,
    fields: keys,
    points: points.length,
    thresholds,
    counts,
    cells,
    projections,
    total: points.length,
    caption: t(
      '{fields} champs · {classes} classes croisées · {count} points',
      {
        fields: keys.length,
        classes: size,
        count: points.length,
      },
    ),
  };
}

export const PLURIVARIATE_MAX_DIMENSIONS = MAX_DIMENSIONS;
