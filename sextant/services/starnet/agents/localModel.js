/**
 * A model trained here, on our own traces.
 *
 * The dataset says what the agents did; this trains something on it. It is not
 * a LoRA and does not pretend to be one: it is a multinomial naive Bayes that
 * learns to name the agent from the text of a trace, and it is measured on the
 * validation split the dataset already keeps apart.
 *
 * Why this rather than a fine-tuned LLM: `training/finetune_lora.py` does not
 * exist and no Python toolchain is part of the project, so a LoRA would be a
 * file nobody can run. This trains in milliseconds, on the machine, from the
 * corpus the shift writes, and reports an accuracy that can be checked.
 *
 * An accuracy alone says nothing: 97 % naming the busiest agent of a corpus
 * that is 97 % that agent is a mirror, not a model. Every training therefore
 * also reports the best constant guess (the majority class of the validation
 * split) and the gap to it, and keeps a few real misclassifications so the
 * number can be looked at instead of believed.
 *
 * What it refuses: training on a dataset too small to say anything, or on a
 * single label — both would produce a number that means nothing.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { TRAINING_ROOT } from './trainingSet.js';

const TOKEN_PATTERN = /[a-z0-9à-öø-ÿ]{2,}/g;
const MAX_TOKENS = 400;
const MAX_ERRORS = 6;

export function tokenize(text) {
  return (String(text ?? '').toLowerCase().match(TOKEN_PATTERN) || []).slice(
    0,
    MAX_TOKENS,
  );
}

export function readJsonLines(file) {
  if (!existsSync(file)) return [];
  const records = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      records.push(JSON.parse(line));
    } catch {
      // A malformed line is skipped: the count reported is the count usable.
    }
  }
  return records;
}

/** What the model is asked to predict: which agent spoke. */
export function labelOf(record) {
  const agent = String(record?.agent ?? '').trim();
  if (agent) return agent;
  return String(record?.kind ?? 'autre');
}

/** The trace without its leading `[agent] [level]` card. */
export function bodyOf(record) {
  return String(record?.text ?? '').replace(/^\s*(\[[^\]]*\]\s*)+/, ' ');
}

/**
 * What the model is allowed to see.
 *
 * The corpus's leading `[agent] [level]` card is dropped and every label name is
 * masked before tokenizing: a trace that says "gleif" must not be recognised as
 * the gleif agent by reading its name. The accuracy reported is therefore about
 * the message, not about a copied answer.
 */
export function featuresOf(record, masked = new Set()) {
  return tokenize(bodyOf(record)).filter((token) => !masked.has(token));
}

function fit(rows, masked) {
  const byLabel = new Map();
  let documents = 0;
  for (const row of rows) {
    const tokens = featuresOf(row, masked);
    if (!tokens.length) continue;
    const label = labelOf(row);
    const bucket = byLabel.get(label) || { tokens: new Map(), total: 0, rows: 0 };
    for (const token of tokens) {
      bucket.tokens.set(token, (bucket.tokens.get(token) || 0) + 1);
      bucket.total += 1;
    }
    bucket.rows += 1;
    byLabel.set(label, bucket);
    documents += 1;
  }
  if (documents === 0 || byLabel.size < 2) return null;
  const vocabulary = new Set();
  for (const bucket of byLabel.values()) {
    for (const token of bucket.tokens.keys()) vocabulary.add(token);
  }
  const labels = [...byLabel.entries()].map(([label, bucket]) => ({
    label,
    rows: bucket.rows,
    total: bucket.total,
    prior: Math.log(bucket.rows / documents),
    tokens: Object.fromEntries(bucket.tokens),
  }));
  return { documents, vocabulary: [...vocabulary], labels, masked: [...masked] };
}

function predict(model, record) {
  const tokens = featuresOf(record, new Set(model.masked || []));
  let best = null;
  for (const label of model.labels) {
    // Laplace smoothing: a word never seen with this label counts once, so one
    // unseen token cannot drive a whole prediction to zero.
    let score = label.prior;
    for (const token of tokens) {
      const count = label.tokens[token] || 0;
      score += Math.log((count + 1) / (label.total + model.vocabulary.length));
    }
    if (!best || score > best.score) best = { label: label.label, score };
  }
  return best?.label ?? null;
}

/** Every fifth row held back, the rest trained on: same dataset, same split. */
export function holdOut(rows, every = 5) {
  const validation = rows.filter((_, index) => index % every === 0);
  if (!validation.length || validation.length === rows.length)
    return { train: rows, validation: [] };
  return {
    train: rows.filter((_, index) => index % every !== 0),
    validation,
  };
}

/** The best constant answer on a split, and how often it would be right. */
export function majorityClass(rows) {
  const counts = new Map();
  for (const row of rows) {
    const label = labelOf(row);
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  const [label, count] =
    [...counts.entries()].sort(
      (left, right) => right[1] - left[1] || left[0].localeCompare(right[0]),
    )[0] || [null, 0];
  return { label, count, share: rows.length ? count / rows.length : 0 };
}

export function readModel(root = TRAINING_ROOT()) {
  try {
    return JSON.parse(readFileSync(join(root, 'model.json'), 'utf8'));
  } catch {
    return null;
  }
}

export function trainLocalModel({
  root = TRAINING_ROOT(),
  now = Date.now(),
  minRecords = 40,
} = {}) {
  const trainPath = join(root, 'train.jsonl');
  const validationPath = join(root, 'validation.jsonl');
  const dataset = readJsonLines(trainPath);
  if (!dataset.length) {
    return { trained: false, reason: 'aucun dataset à entraîner' };
  }
  if (dataset.length < minRecords) {
    return {
      trained: false,
      reason: `${dataset.length} exemple(s) : trop peu pour apprendre quelque chose`,
    };
  }

  const held = readJsonLines(validationPath);
  const split = held.length ? { train: dataset, validation: held } : holdOut(dataset);
  const masked = new Set(split.train.map((row) => labelOf(row).toLowerCase()));
  const model = fit(split.train, masked);
  if (!model) {
    return {
      trained: false,
      reason: 'une seule catégorie de traces : le modèle n’a rien à distinguer',
    };
  }

  const baseline = majorityClass(split.validation);
  let correct = 0;
  const errors = [];
  for (const row of split.validation) {
    const expected = labelOf(row);
    const predicted = predict(model, row);
    if (predicted === expected) {
      correct += 1;
      continue;
    }
    const excerpt = bodyOf(row).trim().slice(0, 160);
    // The same log line can be written twice: one example per mistake, not one
    // per row, or the sample shows a single error six times.
    if (
      errors.length < MAX_ERRORS &&
      !errors.some((seen) => seen.excerpt === excerpt && seen.predicted === predicted)
    ) {
      errors.push({ expected, predicted, excerpt });
    }
  }
  const accuracy = split.validation.length ? correct / split.validation.length : 0;
  const lift = accuracy - baseline.share;

  const written = {
    version: 1,
    kind: 'naive-bayes-agent-classifier',
    task: 'nommer l’agent à partir du texte d’une trace',
    trainedAt: new Date(now).toISOString(),
    dataset: {
      train: split.train.length,
      validation: split.validation.length,
      validationFrom: held.length
        ? 'validation.jsonl'
        : 'découpe déterministe du train (1 ligne sur 5)',
    },
    labels: model.labels.map((label) => label.label),
    vocabulary: model.vocabulary.length,
    accuracy: Number(accuracy.toFixed(4)),
    baseline: {
      label: baseline.label,
      share: Number(baseline.share.toFixed(4)),
      detail: 'meilleure réponse constante sur la validation',
    },
    lift: Number(lift.toFixed(4)),
    beatsBaseline: lift > 0,
    errors,
    files: { model: join(root, 'model.json'), train: trainPath },
    weights: {
      labels: model.labels,
      vocabulary: model.vocabulary,
      documents: model.documents,
      masked: model.masked,
    },
  };
  writeFileSync(join(root, 'model.json'), `${JSON.stringify(written)}\n`, 'utf8');

  return {
    trained: true,
    accuracy: written.accuracy,
    baseline: written.baseline,
    lift: written.lift,
    beatsBaseline: written.beatsBaseline,
    errors,
    train: split.train.length,
    validation: split.validation.length,
    labels: written.labels.length,
    file: join(root, 'model.json'),
  };
}
