#!/usr/bin/env node
/**
 * Prepare a text-only fine-tuning dataset from the agent corpus.
 *
 *   npm run prepare:agent-finetune
 *   npm run prepare:agent-finetune -- --input .gev/training/agent-corpus.jsonl
 *   npm run prepare:agent-finetune -- --validation-ratio 0.2
 *
 * Outputs train/validation JSONL, a manifest with checksums, and a quality
 * report. The split is deterministic and grouped, so a skill or a task outcome
 * cannot appear in both train and validation.
 *
 * This command does not train a model. The corpus has no synthetic prompt/answer
 * labels, so it produces text documents for continued pre-training or for a
 * trainer that consumes a text field. A chat SFT stage needs human-reviewed
 * targets.
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  AGENT_FINETUNE_VERSION,
  DEFAULT_FINETUNE_SEED,
  DEFAULT_VALIDATION_RATIO,
  buildAgentFinetuneDataset,
  agentFinetuneQuality,
  renderAgentFinetuneReport,
} from '../../services/starnet/agents/agentFinetune.js';

const { values } = parseArgs({
  options: {
    input: { type: 'string', default: '.gev/training/agent-corpus.jsonl' },
    'out-dir': { type: 'string', default: '.gev/training/agent-finetune' },
    seed: { type: 'string', default: DEFAULT_FINETUNE_SEED },
    'validation-ratio': {
      type: 'string',
      default: String(DEFAULT_VALIDATION_RATIO),
    },
    'keep-duplicates': { type: 'boolean', default: false },
  },
});

const root = process.cwd();
const inputPath = resolve(root, values.input);
const outDir = resolve(root, values['out-dir']);
const inputPathRelative = relative(root, inputPath);
const outDirRelative = relative(root, outDir);

if (!existsSync(inputPath)) {
  console.error(
    `prepare-agent-finetune: missing ${inputPathRelative}. Run "npm run train:agent-corpus" first.`,
  );
  process.exit(1);
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function parseJsonLines(source) {
  const records = [];
  const parseErrors = [];
  const lines = String(source ?? '').split('\n');
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) continue;
    try {
      records.push(JSON.parse(line));
    } catch {
      // Never echo a malformed line: it could contain an unredacted credential.
      parseErrors.push(`line ${index + 1}: invalid JSON`);
    }
  }
  return { records, parseErrors };
}

function jsonLines(records) {
  return records.length
    ? `${records.map((record) => JSON.stringify(record)).join('\n')}\n`
    : '';
}

const inputText = readFileSync(inputPath, 'utf8');
const parsed = parseJsonLines(inputText);
const ratio = Number(values['validation-ratio']);
const generatedAt = new Date().toISOString();
const dataset = buildAgentFinetuneDataset(parsed.records, {
  seed: values.seed,
  validationRatio: Number.isFinite(ratio) ? ratio : DEFAULT_VALIDATION_RATIO,
  keepDuplicates: values['keep-duplicates'],
  generatedAt,
});

mkdirSync(outDir, { recursive: true });
const trainPath = resolve(outDir, 'train.jsonl');
const validationPath = resolve(outDir, 'validation.jsonl');
const manifestPath = resolve(outDir, 'manifest.json');
const reportPath = resolve(outDir, 'quality-report.json');
const markdownPath = resolve(outDir, 'quality-report.md');

const trainText = jsonLines(dataset.train);
const validationText = jsonLines(dataset.validation);
writeFileSync(trainPath, trainText);
writeFileSync(validationPath, validationText);

const report = agentFinetuneQuality(dataset, {
  generatedAt,
  inputPath: inputPathRelative,
  inputSha256: sha256(inputText),
  inputRecords: parsed.records.length,
  parseErrors: parsed.parseErrors,
});
writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
writeFileSync(markdownPath, `${renderAgentFinetuneReport(report)}\n`);

const manifest = {
  version: AGENT_FINETUNE_VERSION,
  generatedAt,
  format: 'text-jsonl',
  modality: 'text',
  capabilities: { vision: false, audio: false },
  input: {
    path: inputPathRelative,
    sha256: report.input.sha256,
    records: parsed.records.length,
    parseErrors: parsed.parseErrors.length,
  },
  split: report.split,
  duplicates: {
    removed: report.records.deduplicated,
    retained: report.records.keepDuplicates,
  },
  files: {
    train: {
      path: relative(root, trainPath),
      records: dataset.train.length,
      chars: report.chars.train,
      sha256: sha256(trainText),
    },
    validation: {
      path: relative(root, validationPath),
      records: dataset.validation.length,
      chars: report.chars.validation,
      sha256: sha256(validationText),
    },
  },
  quality: {
    path: relative(root, reportPath),
    markdown: relative(root, markdownPath),
    status: report.status,
    errors: report.errors.length,
    warnings: report.warnings.length,
  },
};
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

console.log(
  `Agent fine-tune data: ${report.records.accepted} records ` +
    `(${report.records.train} train / ${report.records.validation} validation) ` +
    `→ ${outDirRelative}`,
);
console.log(
  `Quality: ${report.status} (${report.errors.length} error(s), ${report.warnings.length} warning(s)); ` +
    `report → ${relative(root, reportPath)}`,
);
if (report.status === 'fail') process.exitCode = 1;
