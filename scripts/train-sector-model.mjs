#!/usr/bin/env node
/**
 * Train the sector fallback on a real register dump.
 *
 *   node scripts/train-sector-model.mjs
 *   node scripts/train-sector-model.mjs --input .gev/directories/brreg-enheter/*.csv.gz
 *   node scripts/train-sector-model.mjs --limit 200000 --report .gev/training/report.json
 *
 * Input is the Brreg Enhetsregisteret CSV (gzip or plain), whose `navn` and
 * `naeringskode1.kode` columns give a supervised pair: company name → NACE →
 * app sector. The split is deterministic (hash of the organisation number), so
 * two runs on the same dump produce the same validation set. The artifact is
 * JSON so the server can classify without Python or a model server.
 *
 * This is deliberately a small, inspectable model. It is not a foundation
 * model, and the report says exactly what it was trained on and how it scored.
 */

import {
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  sectorForNace,
  tokenizeCompanyName,
} from '../services/starnet/agents/sectorModel.js';

const { values } = parseArgs({
  options: {
    input: { type: 'string' },
    out: {
      type: 'string',
      default: 'services/starnet/agents/models/sector-model.json',
    },
    report: { type: 'string', default: '.gev/training/sector-report.json' },
    limit: { type: 'string', default: '0' },
    'min-count': { type: 'string', default: '3' },
    vocab: { type: 'string', default: '12000' },
    alpha: { type: 'string', default: '0.5' },
    holdout: { type: 'string', default: '10' },
  },
});

function defaultInput() {
  for (const root of [resolve('.gev/datasets'), resolve('.gev/directories')]) {
    if (!existsSync(root)) continue;
    for (const directory of readdirSync(root)) {
      const full = join(root, directory);
      if (!existsSync(full)) continue;
      for (const file of readdirSync(full))
        if (/\.jsonl(\.gz)?$/i.test(file)) return join(full, file);
    }
  }
  return null;
}

const input = resolve(values.input || defaultInput() || '');
if (input && !/\.jsonl(\.gz)?$/i.test(input)) {
  console.error(
    'train-sector-model: input must be JSONL. Run scripts/prepare-register-data.py on the CSV first.',
  );
  process.exit(1);
}
if (!input || !existsSync(input)) {
  console.error(
    'train-sector-model: no JSONL input. Run scripts/prepare-register-data.py first (see training/README.md).',
  );
  process.exit(1);
}

/** Stream JSONL records, gzip or plain. */
async function* jsonLines(path) {
  const source = createReadStream(path);
  const stream = /\.gz$/i.test(path) ? source.pipe(createGunzip()) : source;
  const lines = createInterface({ input: stream, crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line.trim()) continue;
    try {
      yield JSON.parse(line);
    } catch {
      // A truncated last line is skipped, never allowed to poison the corpus.
    }
  }
}

function hashString(text) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

const limit = Math.max(0, Number(values.limit) || 0);
const minCount = Math.max(1, Number(values['min-count']) || 3);
const maxVocabulary = Math.max(100, Number(values.vocab) || 12_000);
const alpha = Math.max(0.01, Number(values.alpha) || 0.5);
const holdout = Math.min(50, Math.max(1, Number(values.holdout) || 10));

const vocabCounts = new Map();
const classCounts = new Map();
const validation = [];
let trainRows = 0;
let validationRows = 0;
let skipped = 0;
let total = 0;

for await (const record of jsonLines(input)) {
  total += 1;
  if (limit && total > limit) break;
  const name = record.name;
  const sector = sectorForNace(record.nace);
  if (!name || sector === 'other') {
    skipped += 1;
    continue;
  }
  const tokens = tokenizeCompanyName(name);
  if (!tokens.length) {
    skipped += 1;
    continue;
  }
  const isValidation = hashString(record.org || name) % 100 < holdout;
  if (isValidation) {
    validation.push({ tokens, label: sector });
    validationRows += 1;
    continue;
  }
  trainRows += 1;
  for (const token of tokens)
    vocabCounts.set(token, (vocabCounts.get(token) || 0) + 1);
  const counts = classCounts.get(sector) || new Map();
  for (const token of tokens) counts.set(token, (counts.get(token) || 0) + 1);
  classCounts.set(sector, counts);
}

const labels = [...classCounts.keys()].sort();
const vocabulary = [...vocabCounts.entries()]
  .filter(([, count]) => count >= minCount)
  .sort((a, b) => b[1] - a[1])
  .slice(0, maxVocabulary)
  .map(([token]) => token);
const index = new Map(vocabulary.map((token, at) => [token, at]));
const vocabularySize = vocabulary.length;

const docTotals = labels.map((label) =>
  [...(classCounts.get(label)?.values() || [])].reduce(
    (sum, count) => sum + count,
    0,
  ),
);
const totalDocs = docTotals.reduce((sum, count) => sum + count, 0);
const logPrior = labels.map((label, at) =>
  Number(
    Math.log((docTotals[at] + 1) / (totalDocs + labels.length)).toFixed(6),
  ),
);
const logLikelihood = labels.map((label, at) => {
  const counts = classCounts.get(label) || new Map();
  const denominator = docTotals[at] + alpha * vocabularySize;
  return vocabulary.map((token) => {
    const count = counts.get(token) || 0;
    return Number(Math.log((count + alpha) / denominator).toFixed(4));
  });
});

function predict(tokens) {
  let best = null;
  for (let at = 0; at < labels.length; at += 1) {
    let score = logPrior[at];
    for (const token of tokens) {
      const tokenAt = index.get(token);
      if (tokenAt !== undefined) score += logLikelihood[at][tokenAt];
    }
    if (!best || score > best.score) best = { label: labels[at], score };
  }
  return best?.label || null;
}

const confusion = {};
for (const label of labels)
  confusion[label] = Object.fromEntries(labels.map((other) => [other, 0]));
const perClass = Object.fromEntries(
  labels.map((label) => [label, { tp: 0, fp: 0, fn: 0 }]),
);
let correct = 0;
for (const entry of validation) {
  const predicted = predict(entry.tokens);
  if (predicted === entry.label) correct += 1;
  confusion[entry.label][predicted] += 1;
  for (const label of labels) {
    if (label === entry.label && label === predicted) perClass[label].tp += 1;
    else if (label === predicted) perClass[label].fp += 1;
    else if (label === entry.label) perClass[label].fn += 1;
  }
}
const accuracy = validationRows ? correct / validationRows : 0;
const f1s = labels.map((label) => {
  const { tp, fp, fn } = perClass[label];
  const precision = tp + fp ? tp / (tp + fp) : 0;
  const recall = tp + fn ? tp / (tp + fn) : 0;
  return precision + recall
    ? (2 * precision * recall) / (precision + recall)
    : 0;
});
const macroF1 = f1s.reduce((sum, value) => sum + value, 0) / (f1s.length || 1);
const majority =
  Math.max(
    ...labels.map((label) =>
      confusion[label]
        ? Object.values(confusion[label]).reduce((sum, value) => sum + value, 0)
        : 0,
    ),
  ) / (validationRows || 1);

const version = `sector-nb-${new Date().toISOString().slice(0, 10)}-${trainRows}`;
const model = {
  version,
  trainedAt: new Date().toISOString(),
  source: basename(input),
  licence: 'NLOD 2.0 (Brreg Enhetsregisteret)',
  rows: { total, train: trainRows, validation: validationRows, skipped },
  labels,
  vocabulary,
  logPrior,
  logLikelihood,
  tokenizer: 'unigrams + bigrams, lowercase, min token length 3, v1',
  metrics: {
    accuracy: Number(accuracy.toFixed(4)),
    macroF1: Number(macroF1.toFixed(4)),
    majorityBaseline: Number(majority.toFixed(4)),
    validationRows,
    perClass: Object.fromEntries(
      labels.map((label, at) => [
        label,
        {
          ...perClass[label],
          precision:
            perClass[label].tp + perClass[label].fp
              ? Number(
                  (
                    perClass[label].tp /
                    (perClass[label].tp + perClass[label].fp)
                  ).toFixed(4),
                )
              : 0,
          recall:
            perClass[label].tp + perClass[label].fn
              ? Number(
                  (
                    perClass[label].tp /
                    (perClass[label].tp + perClass[label].fn)
                  ).toFixed(4),
                )
              : 0,
          f1: Number(f1s[at].toFixed(4)),
        },
      ]),
    ),
    confusion,
  },
  notes:
    'Fallback only: rules in sectors.js decide first, the model fills the other bucket above a confidence threshold. Trained on names and NACE codes, not on revenue or staff.',
};

mkdirSync(dirname(resolve(values.out)), { recursive: true });
mkdirSync(dirname(resolve(values.report)), { recursive: true });
writeFileSync(resolve(values.out), `${JSON.stringify(model)}\n`);
writeFileSync(
  resolve(values.report),
  `${JSON.stringify(
    {
      artifact: resolve(values.out),
      version,
      input,
      rows: model.rows,
      metrics: { ...model.metrics, confusion: undefined },
    },
    null,
    2,
  )}\n`,
);
console.log(
  `${version}: ${trainRows} train / ${validationRows} validation, accuracy ${(accuracy * 100).toFixed(1)} %, macro-F1 ${(macroF1 * 100).toFixed(1)} %, baseline ${(majority * 100).toFixed(1)} %`,
);
console.log(`vocabulaire ${vocabularySize} · modèle ${resolve(values.out)}`);
