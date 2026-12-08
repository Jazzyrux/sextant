#!/usr/bin/env node
/**
 * Train one binary vertical detector per commercial intelligence.
 *
 *   node scripts/train-specialists.mjs
 *   node scripts/train-specialists.mjs --input .gev/datasets/brreg.jsonl.gz
 *
 * The general sector model answers "which sector is this company?". A
 * specialist answers a narrower, sellable question: "is this name a real-estate
 * company, a construction company, a logistics company…?" Each detector is a
 * one-vs-rest Naive Bayes over name tokens, compared with the whole-register
 * token background. The artifact is JSON, so the API classifies with no Python
 * process and no model server.
 *
 * This is deliberately not a foundation model. The report gives precision,
 * recall and F1 per vertical; a specialist that cannot beat its base rate is
 * not a product and must not be sold as one.
 */

import {
  createReadStream,
  existsSync,
  mkdirSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  sectorForNace,
  tokenizeCompanyName,
} from '../services/starnet/agents/sectorModel.js';

const VERTICALS = Object.freeze([
  'realestate',
  'construction',
  'food',
  'tech',
  'health',
  'logistics',
  'retail',
  'finance',
  'services',
  'industry',
]);

const VERTICAL_LABELS = Object.freeze({
  realestate: 'Immobilier',
  construction: 'Construction & BTP',
  food: 'Alimentation',
  tech: 'Tech & numérique',
  health: 'Santé',
  logistics: 'Transport & logistique',
  retail: 'Commerce de détail',
  finance: 'Finance & assurance',
  services: 'Services aux entreprises',
  industry: 'Industrie & fabrication',
});

const { values } = parseArgs({
  options: {
    input: { type: 'string', default: '.gev/datasets/brreg.jsonl.gz' },
    out: {
      type: 'string',
      default: 'services/starnet/agents/models/specialists.json',
    },
    report: {
      type: 'string',
      default: '.gev/training/specialists-report.json',
    },
    limit: { type: 'string', default: '0' },
    'eval-limit': { type: 'string', default: '120000' },
    'min-count': { type: 'string', default: '3' },
    vocab: { type: 'string', default: '12000' },
    alpha: { type: 'string', default: '0.5' },
  },
});

const input = resolve(values.input);
if (!existsSync(input)) {
  console.error(`train-specialists: missing ${input}; run prepare:brreg first`);
  process.exit(1);
}
const limit = Math.max(0, Number(values.limit) || 0);
const evalLimit = Math.max(1000, Number(values['eval-limit']) || 120000);
const minCount = Math.max(1, Number(values['min-count']) || 3);
const vocabLimit = Math.max(1000, Number(values.vocab) || 12000);
const alpha = Math.max(0.01, Number(values.alpha) || 0.5);

const globalCounts = new Map();
const positives = Object.fromEntries(
  VERTICALS.map((vertical) => [
    vertical,
    { docs: 0, tokens: 0, counts: new Map() },
  ]),
);
const evaluation = [];
let globalDocs = 0;
let globalTokens = 0;
let read = 0;
let skipped = 0;

function validation(org) {
  const digest = createHash('sha256')
    .update(String(org || ''))
    .digest();
  return digest[0] % 10 === 0;
}

const stream = createReadStream(input).pipe(createGunzip());
const lines = createInterface({ input: stream, crlfDelay: Infinity });
for await (const line of lines) {
  if (!line.trim()) continue;
  read += 1;
  if (limit && read > limit) break;
  let record;
  try {
    record = JSON.parse(line);
  } catch {
    skipped += 1;
    continue;
  }
  const sector = sectorForNace(record.nace);
  const tokens = tokenizeCompanyName(record.name);
  if (sector === 'other' || !record.org || !tokens.length) {
    skipped += 1;
    continue;
  }
  if (validation(record.org)) {
    if (evaluation.length < evalLimit) evaluation.push({ sector, tokens });
    continue;
  }
  globalDocs += 1;
  globalTokens += tokens.length;
  const seen = new Set(tokens);
  for (const token of seen)
    globalCounts.set(token, (globalCounts.get(token) || 0) + 1);
  const vertical = positives[sector];
  if (vertical) {
    vertical.docs += 1;
    vertical.tokens += tokens.length;
    for (const token of tokens)
      vertical.counts.set(token, (vertical.counts.get(token) || 0) + 1);
  }
}

const vocabulary = [...globalCounts.entries()]
  .filter(([, count]) => count >= minCount)
  .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
  .slice(0, vocabLimit);
const vocabSize = vocabulary.length;
const vocabularySet = new Set(vocabulary.map(([token]) => token));

function score(vertical, tokens) {
  const prior = Math.log(
    (vertical.docs + 1) / Math.max(1, globalDocs - vertical.docs + 1),
  );
  let value = prior;
  for (const token of tokens) {
    const positive = vertical.counts.get(token) || 0;
    const background = globalCounts.get(token) || 0;
    if (!positive && !background) continue;
    const positiveRate =
      (positive + alpha) / (vertical.tokens + alpha * vocabSize);
    const backgroundRate =
      (background + alpha) / (globalTokens + alpha * vocabSize);
    value += Math.log(positiveRate / backgroundRate);
  }
  return 1 / (1 + Math.exp(-Math.max(-40, Math.min(40, value))));
}

function sweep(verticalId) {
  const vertical = positives[verticalId];
  const thresholds = [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8];
  const counts = thresholds.map(() => ({ tp: 0, fp: 0, fn: 0, tn: 0 }));
  for (const row of evaluation) {
    const probability = score(vertical, row.tokens);
    const actual = row.sector === verticalId;
    thresholds.forEach((threshold, index) => {
      const predicted = probability >= threshold;
      const bucket = counts[index];
      if (predicted && actual) bucket.tp += 1;
      else if (predicted && !actual) bucket.fp += 1;
      else if (!predicted && actual) bucket.fn += 1;
      else bucket.tn += 1;
    });
  }
  let best = null;
  thresholds.forEach((threshold, index) => {
    const bucket = counts[index];
    const precision = bucket.tp / Math.max(1, bucket.tp + bucket.fp);
    const recall = bucket.tp / Math.max(1, bucket.tp + bucket.fn);
    const f1 =
      precision + recall === 0
        ? 0
        : (2 * precision * recall) / (precision + recall);
    const result = {
      threshold,
      precision: Math.round(precision * 1000) / 1000,
      recall: Math.round(recall * 1000) / 1000,
      f1: Math.round(f1 * 1000) / 1000,
      ...bucket,
    };
    if (!best || result.f1 > best.f1) best = result;
  });
  const baseRate = vertical.docs / Math.max(1, globalDocs);
  return {
    ...best,
    baseRate: Math.round(baseRate * 1000) / 1000,
    evaluated: evaluation.length,
  };
}

const verticals = {};
const reportVertical = {};
for (const id of VERTICALS) {
  const vertical = positives[id];
  if (!vertical.docs) continue;
  const metrics = sweep(id);
  const tokens = {};
  for (const [token, count] of vertical.counts) {
    if (vocabularySet.has(token)) tokens[token] = count;
  }
  verticals[id] = {
    id,
    label: VERTICAL_LABELS[id],
    docs: vertical.docs,
    tokens: vertical.tokens,
    tokenCounts: tokens,
    metrics,
  };
  reportVertical[id] = { docs: vertical.docs, ...metrics };
  console.log(
    `${id.padEnd(13)} f1 ${metrics.f1.toFixed(3)} · précision ${metrics.precision.toFixed(3)} · rappel ${metrics.recall.toFixed(3)} · base ${metrics.baseRate.toFixed(3)}`,
  );
}

const artifact = {
  version: `specialists-${new Date().toISOString().slice(0, 10)}-${globalDocs}`,
  trainedAt: new Date().toISOString(),
  source: input.split('/').pop(),
  licence: 'NLOD 2.0 (Brreg Enhetsregisteret)',
  alpha,
  vocabulary: vocabulary.map(([token, count]) => [token, count]),
  background: {
    docs: globalDocs,
    tokens: globalTokens,
    tokenCount: vocabulary.length,
  },
  verticals,
};
mkdirSync(dirname(resolve(values.out)), { recursive: true });
writeFileSync(resolve(values.out), `${JSON.stringify(artifact)}\n`);
mkdirSync(dirname(resolve(values.report)), { recursive: true });
writeFileSync(
  resolve(values.report),
  `${JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      artifact: resolve(values.out),
      read,
      skipped,
      globalDocs,
      evaluationRows: evaluation.length,
      verticals: reportVertical,
    },
    null,
    2,
  )}\n`,
);
console.log(
  `\n${Object.keys(verticals).length} spécialistes · ${globalDocs.toLocaleString('fr-FR')} documents · ${evaluation.length.toLocaleString('fr-FR')} validations`,
);
console.log(resolve(values.out));
