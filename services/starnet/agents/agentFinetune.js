/**
 * Prepare a text-only fine-tuning dataset from the agent corpus.
 *
 * The corpus contains documents, not supervised prompt/answer pairs. This
 * module therefore emits {@code text} JSONL for continued pre-training or for a
 * trainer that uses a text field. It deliberately does not invent assistant
 * answers: a chat/SFT stage needs human-reviewed targets, not synthetic labels.
 *
 * The split is deterministic and grouped. Records that share a skill or a task
 * outcome stay in the same split, so the same item cannot leak from train into
 * validation under a different record id.
 */

import { createHash } from 'node:crypto';
import {
  TEXT_ONLY_SYSTEM_PROMPT,
  redactSecrets,
} from './agentTrainingCorpus.js';

export const AGENT_FINETUNE_VERSION = 1;
export const DEFAULT_FINETUNE_SEED = 'sextant-agent-finetune-v1';
export const DEFAULT_VALIDATION_RATIO = 0.15;
export const FINETUNE_FORMAT = 'text-jsonl';

const MEDIA_DATA_URL =
  /data:(?:image|audio|video)\/[\w.+-]+;base64,[A-Za-z0-9+/=]+/i;
const KNOWN_KINDS = new Set([
  'system',
  'agent-trace',
  'agent-outcome',
  'skill',
]);
const MIN_TEXT_CHARS = 8;
const MAX_TEXT_CHARS = 50_000;

function clean(value, max = 300) {
  return String(value ?? '')
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, max);
}

function textFor(value) {
  return String(value ?? '')
    .replace(/\r\n/g, '\n')
    .trim();
}

function hash(value) {
  return createHash('sha256').update(String(value)).digest('hex');
}

function bucketFor(seed, group) {
  const digest = createHash('sha256').update(`${seed}\0${group}`).digest();
  return digest.readUInt32BE(0) / 0x1_0000_0000;
}

function sensitiveContent(text) {
  if (MEDIA_DATA_URL.test(text)) return 'binary-media';
  // Pass a length that cannot truncate the input. A difference means one of
  // the corpus redaction rules matched, so the line is unsafe to train on.
  if (redactSecrets(text, text.length + 1) !== text) return 'credential';
  return null;
}

function normalizedText(text) {
  return String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

function groupFor(record, normalized) {
  if (record.kind === 'system') return 'system:text-only';
  if (record.kind === 'skill') return `skill:${record.skill || record.id}`;
  if (record.kind === 'agent-outcome') {
    return `outcome:${record.provenance?.id || record.id}`;
  }
  // Identical trace text must stay in one split even if it was logged twice
  // under different ids; otherwise the validation set leaks a known document.
  return `trace:${hash(normalized).slice(0, 24)}`;
}

function exampleFor(record) {
  return {
    id: record.id,
    kind: record.kind,
    // The split group travels with the row: an incremental build appends a new
    // trace to the split its group already belongs to, instead of redrawing.
    group: record.group,
    modality: 'text',
    ...(record.agent ? { agent: record.agent } : {}),
    ...(record.skill ? { skill: record.skill } : {}),
    text: record.text,
  };
}

/**
 * Validate and split corpus records.
 *
 * @param {Array<object>} records parsed JSONL objects
 * @param {{seed?: string, validationRatio?: number, keepDuplicates?: boolean, generatedAt?: string}} options
 */
export function buildAgentFinetuneDataset(records, options = {}) {
  const seed = clean(options.seed, 120) || DEFAULT_FINETUNE_SEED;
  const ratio = Number(options.validationRatio);
  const validationRatio = Number.isFinite(ratio)
    ? Math.min(0.5, Math.max(0.05, ratio))
    : DEFAULT_VALIDATION_RATIO;
  const keepDuplicates = options.keepDuplicates === true;
  const accepted = [];
  const rejected = [];
  const deduplicated = [];
  const warnings = [];
  const seenIds = new Set();
  const seenTexts = new Set();
  const repeatedTextSamples = [];
  let repeatedTexts = 0;
  let missingIds = 0;

  for (const [index, raw] of (Array.isArray(records)
    ? records
    : []
  ).entries()) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      rejected.push({ id: null, reason: 'invalid-record', index });
      continue;
    }
    let id = clean(raw.id, 200);
    if (!id) {
      id = `derived:${hash(`${raw.kind || 'document'}\0${raw.text || ''}`).slice(0, 20)}`;
      missingIds += 1;
    }
    if (seenIds.has(id)) {
      rejected.push({ id, reason: 'duplicate-id', index });
      continue;
    }
    seenIds.add(id);

    if (raw.modality && raw.modality !== 'text') {
      rejected.push({ id, reason: 'non-text-modality', index });
      continue;
    }
    if (raw.capabilities?.vision || raw.capabilities?.audio) {
      rejected.push({ id, reason: 'non-text-capability', index });
      continue;
    }

    const text = textFor(raw.text);
    if (!text) {
      rejected.push({ id, reason: 'empty-text', index });
      continue;
    }
    if (text.length > MAX_TEXT_CHARS) {
      rejected.push({ id, reason: 'text-too-long', index });
      continue;
    }
    const sensitive = sensitiveContent(text);
    if (sensitive) {
      rejected.push({ id, reason: sensitive, index });
      continue;
    }

    const kind = KNOWN_KINDS.has(raw.kind) ? raw.kind : 'document';
    if (kind === 'document') {
      rejected.push({ id, reason: 'unknown-kind', index });
      continue;
    }
    if (text.length < MIN_TEXT_CHARS) {
      warnings.push(
        `record ${id} is shorter than ${MIN_TEXT_CHARS} characters`,
      );
    }
    const normalized = normalizedText(text);
    if (seenTexts.has(normalized)) {
      if (!keepDuplicates) {
        deduplicated.push({ id, index });
        continue;
      }
      repeatedTexts += 1;
      if (repeatedTextSamples.length < 5) repeatedTextSamples.push(id);
    } else {
      seenTexts.add(normalized);
    }

    accepted.push({
      id,
      kind,
      agent: clean(raw.agent, 80) || null,
      skill: clean(raw.skill, 160) || null,
      group: groupFor({ ...raw, id, kind }, normalized),
      text,
    });
  }

  if (missingIds) {
    warnings.push(
      `${missingIds} record(s) had no id and received a derived id`,
    );
  }
  if (repeatedTexts) {
    warnings.push(
      `${repeatedTexts} record(s) repeat another record's text` +
        (repeatedTextSamples.length
          ? ` (examples: ${repeatedTextSamples.join(', ')})`
          : ''),
    );
  }

  // Sort groups by their seeded hash, then accumulate whole groups until the
  // validation target is reached. Group weight varies (a skill is one record,
  // an agent outcome is another), so a simple hash threshold can badly miss the
  // requested share. Whole-group moves still prevent leakage.
  const byGroup = new Map();
  for (const record of accepted) {
    const group = byGroup.get(record.group) || [];
    group.push(record);
    byGroup.set(record.group, group);
  }
  const targetValidation = Math.max(
    1,
    Math.round(accepted.length * validationRatio),
  );
  const validationGroups = new Set();
  let validationCount = 0;
  const candidates = [...byGroup.entries()]
    .filter(([group]) => group !== 'system:text-only')
    .sort(([left], [right]) => bucketFor(seed, left) - bucketFor(seed, right));
  for (const [group, groupRecords] of candidates) {
    if (
      validationCount + groupRecords.length <= targetValidation ||
      validationGroups.size === 0
    ) {
      validationGroups.add(group);
      validationCount += groupRecords.length;
    }
  }

  const train = [];
  const validation = [];
  for (const record of accepted) {
    if (
      record.group !== 'system:text-only' &&
      validationGroups.has(record.group)
    ) {
      validation.push(exampleFor(record));
    } else {
      train.push(exampleFor(record));
    }
  }
  const trainGroups = new Set(
    accepted
      .filter((record) => record.group !== 'system:text-only')
      .map((record) => record.group)
      .filter((group) => !validationGroups.has(group)),
  );
  if (!validation.length) {
    warnings.push(
      'validation is empty; add more distinct groups to the corpus',
    );
  }

  return {
    train,
    validation,
    rejected,
    deduplicated,
    keepDuplicates,
    repeatedTexts,
    repeatedTextSamples,
    warnings,
    groups: {
      train: [...trainGroups].sort(),
      validation: [...validationGroups].sort(),
    },
    seed,
    validationRatio,
  };
}

function countKinds(examples) {
  const counts = {};
  for (const example of examples) {
    counts[example.kind] = (counts[example.kind] || 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).sort());
}

function chars(examples) {
  return examples.reduce((total, example) => total + example.text.length, 0);
}

function coverage(examples, field) {
  return [
    ...new Set(examples.map((example) => example[field]).filter(Boolean)),
  ].sort();
}

function approxTokens(chars) {
  return Math.ceil(chars / 4);
}

function check(name, status, detail) {
  return { name, status, detail };
}

/**
 * Build the machine-readable quality report. It measures corpus integrity and
 * split hygiene, not model accuracy.
 */
export function agentFinetuneQuality(dataset, meta = {}) {
  const inputRecords = Number(meta.inputRecords) || 0;
  const parseErrors = Array.isArray(meta.parseErrors) ? meta.parseErrors : [];
  const train = dataset.train;
  const validation = dataset.validation;
  const all = [...train, ...validation];
  const rejected = dataset.rejected;
  const rejectionReasons = {};
  for (const item of rejected) {
    rejectionReasons[item.reason] = (rejectionReasons[item.reason] || 0) + 1;
  }
  const systemRecords = all.filter((record) => record.kind === 'system');
  const trainChars = chars(train);
  const validationChars = chars(validation);
  const validationShare = all.length ? validation.length / all.length : 0;
  const expectedShare = dataset.validationRatio;
  const groupOverlap = dataset.groups.train.filter((group) =>
    dataset.groups.validation.includes(group),
  );
  const trainText = new Set(train.map((record) => normalizedText(record.text)));
  const textLeaks = validation.filter((record) =>
    trainText.has(normalizedText(record.text)),
  );
  const unsafe = rejected.filter(
    (item) => item.reason === 'binary-media' || item.reason === 'credential',
  );
  const modalityRejected = rejected.filter(
    (item) =>
      item.reason === 'non-text-modality' ||
      item.reason === 'non-text-capability',
  );

  const checks = [
    check(
      'input-jsonl',
      parseErrors.length ? 'error' : 'pass',
      parseErrors.length
        ? `${parseErrors.length} malformed JSONL line(s)`
        : 'all input lines parsed',
    ),
    check(
      'system-card',
      systemRecords.length === 1 ? 'pass' : 'error',
      systemRecords.length === 1
        ? 'one text-only system card is present'
        : `expected exactly one system card, found ${systemRecords.length}`,
    ),
    check(
      'modality-text',
      modalityRejected.length ? 'error' : 'pass',
      modalityRejected.length
        ? `${modalityRejected.length} non-text record(s) rejected`
        : 'every accepted record is text',
    ),
    check(
      'unsafe-content',
      unsafe.length ? 'error' : 'pass',
      unsafe.length
        ? `${unsafe.length} credential or binary-media record(s) rejected`
        : 'no credential or binary-media record was accepted',
    ),
    check(
      'split-nonempty',
      train.length && validation.length ? 'pass' : 'error',
      `${train.length} train / ${validation.length} validation`,
    ),
    check(
      'group-overlap',
      groupOverlap.length ? 'error' : 'pass',
      groupOverlap.length
        ? `${groupOverlap.length} group(s) occur in both splits`
        : 'no group occurs in both splits',
    ),
    check(
      'text-leakage',
      textLeaks.length ? 'error' : 'pass',
      textLeaks.length
        ? `${textLeaks.length} validation document(s) also occur in train`
        : 'no exact validation document occurs in train',
    ),
    check(
      'duplicate-ids',
      rejected.some((item) => item.reason === 'duplicate-id')
        ? 'error'
        : 'pass',
      rejected.filter((item) => item.reason === 'duplicate-id').length
        ? `${rejected.filter((item) => item.reason === 'duplicate-id').length} duplicate id(s) rejected`
        : 'record ids are unique',
    ),
    check(
      'validation-share',
      Math.abs(validationShare - expectedShare) <= 0.1 ? 'pass' : 'warn',
      `${(validationShare * 100).toFixed(1)} % observed / ${(expectedShare * 100).toFixed(1)} % target`,
    ),
    check(
      'minimum-size',
      all.length >= 10 ? 'pass' : 'warn',
      `${all.length} accepted record(s); 10+ recommended for a train/validation split`,
    ),
    check(
      'duplicate-text',
      dataset.keepDuplicates && dataset.repeatedTexts ? 'warn' : 'pass',
      dataset.keepDuplicates
        ? `${dataset.repeatedTexts || 0} exact duplicate text(s) retained by --keep-duplicates`
        : `${(dataset.deduplicated || []).length} exact duplicate text(s) removed`,
    ),
    check(
      'rejected-records',
      rejected.length ? 'warn' : 'pass',
      rejected.length
        ? `${rejected.length} record(s) rejected; inspect reasons`
        : 'no accepted record was rejected',
    ),
  ];

  const errors = checks
    .filter((item) => item.status === 'error')
    .map((item) => `${item.name}: ${item.detail}`);
  const warnings = [
    ...checks
      .filter((item) => item.status === 'warn')
      .map((item) => `${item.name}: ${item.detail}`),
    ...(dataset.warnings || []),
  ];
  if (
    !systemRecords.length ||
    systemRecords[0].text !== TEXT_ONLY_SYSTEM_PROMPT
  ) {
    warnings.push(
      'system card text differs from the canonical text-only prompt or is absent',
    );
  }
  const status = errors.length ? 'fail' : warnings.length ? 'warn' : 'pass';
  const generatedAt = clean(meta.generatedAt, 80) || new Date().toISOString();

  return {
    version: AGENT_FINETUNE_VERSION,
    generatedAt,
    modality: 'text',
    format: FINETUNE_FORMAT,
    capabilities: { vision: false, audio: false },
    input: {
      path: meta.inputPath || null,
      sha256: meta.inputSha256 || null,
      records: inputRecords,
      parseErrors,
    },
    records: {
      accepted: all.length,
      train: train.length,
      validation: validation.length,
      rejected: rejected.length,
      deduplicated: (dataset.deduplicated || []).length,
      keepDuplicates: dataset.keepDuplicates === true,
      rejectedByReason: Object.fromEntries(
        Object.entries(rejectionReasons).sort(),
      ),
    },
    chars: {
      train: trainChars,
      validation: validationChars,
      accepted: trainChars + validationChars,
    },
    approxTokens: {
      train: approxTokens(trainChars),
      validation: approxTokens(validationChars),
      total: approxTokens(trainChars + validationChars),
      method: 'ceil(characters / 4); approximate, no tokenizer was run',
    },
    split: {
      seed: dataset.seed,
      validationRatio: dataset.validationRatio,
      method: 'sha256-group-bucket',
      trainGroups: dataset.groups.train.length,
      validationGroups: dataset.groups.validation.length,
      observedValidationShare: Number(validationShare.toFixed(4)),
    },
    coverage: {
      kinds: {
        train: countKinds(train),
        validation: countKinds(validation),
      },
      agents: {
        train: coverage(train, 'agent'),
        validation: coverage(validation, 'agent'),
      },
      skills: {
        train: coverage(train, 'skill'),
        validation: coverage(validation, 'skill'),
      },
    },
    checks,
    errors,
    warnings,
    status,
    notes: [
      'This report checks corpus integrity and split hygiene, not model quality or accuracy.',
      'The dataset contains text documents without synthetic prompt/answer labels. Use it for continued pre-training, or add human-reviewed targets for chat SFT.',
      'vision=false and audio=false: no image, video, map, chart or audio evidence is included or inferred.',
      'Token counts are approximate; run the target tokenizer before budgeting a GPU job.',
    ],
  };
}

/** Human-readable companion to the JSON quality report. */
export function renderAgentFinetuneReport(report) {
  const rows = (items) =>
    items
      .map((item) => `| ${item.name} | ${item.status} | ${item.detail} |`)
      .join('\n');
  const rejected = Object.entries(report.records.rejectedByReason)
    .map(([reason, count]) => `- ${reason}: ${count}`)
    .join('\n');
  const warnings = report.warnings.length
    ? report.warnings.map((warning) => `- ${warning}`).join('\n')
    : '- none';
  const errors = report.errors.length
    ? report.errors.map((error) => `- ${error}`).join('\n')
    : '- none';
  return [
    '# Agent fine-tuning data quality',
    '',
    `**Status: ${report.status}**`,
    '',
    `Generated: ${report.generatedAt}`,
    `Input: \`${report.input.path || 'unknown'}\``,
    `Input SHA-256: \`${report.input.sha256 || 'unknown'}\``,
    '',
    '## Split',
    '',
    '| Split | Records | Characters | Approx. tokens |',
    '| --- | ---: | ---: | ---: |',
    `| Train | ${report.records.train} | ${report.chars.train} | ${report.approxTokens.train} |`,
    `| Validation | ${report.records.validation} | ${report.chars.validation} | ${report.approxTokens.validation} |`,
    `| **Total** | **${report.records.accepted}** | **${report.chars.accepted}** | **${report.approxTokens.total}** |`,
    '',
    `Seed: \`${report.split.seed}\` · target validation share: ${(report.split.validationRatio * 100).toFixed(1)} % · observed: ${(report.split.observedValidationShare * 100).toFixed(1)} %`,
    '',
    '## Checks',
    '',
    '| Check | Result | Detail |',
    '| --- | --- | --- |',
    rows(report.checks),
    '',
    '## Rejected records',
    '',
    rejected || '- none',
    '',
    '## Errors',
    '',
    errors,
    '',
    '## Warnings',
    '',
    warnings,
    '',
    '## Coverage',
    '',
    `- Kinds — train: ${JSON.stringify(report.coverage.kinds.train)}, validation: ${JSON.stringify(report.coverage.kinds.validation)}`,
    `- Agents — train: ${report.coverage.agents.train.join(', ') || 'none'}; validation: ${report.coverage.agents.validation.join(', ') || 'none'}`,
    `- Skills — train: ${report.coverage.skills.train.join(', ') || 'none'}; validation: ${report.coverage.skills.validation.join(', ') || 'none'}`,
    '',
    '## Limits',
    '',
    ...report.notes.map((note) => `- ${note}`),
    '',
  ].join('\n');
}
