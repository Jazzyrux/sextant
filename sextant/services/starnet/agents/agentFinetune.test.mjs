import assert from 'node:assert/strict';
import test from 'node:test';
import { TEXT_ONLY_SYSTEM_PROMPT } from './agentTrainingCorpus.js';
import {
  agentFinetuneQuality,
  buildAgentFinetuneDataset,
  renderAgentFinetuneReport,
} from './agentFinetune.js';

function corpus() {
  return [
    {
      id: 'system:text-only',
      kind: 'system',
      modality: 'text',
      capabilities: { vision: false, audio: false },
      text: TEXT_ONLY_SYSTEM_PROMPT,
    },
    ...Array.from({ length: 12 }, (_, index) => ({
      id: `trace:${index}`,
      kind: 'agent-trace',
      modality: 'text',
      agent: index % 2 ? 'harvest' : 'enrich',
      text: `trace ${index}: the agent read public register rows without inventing a value`,
    })),
    {
      id: 'outcome:fr:food',
      kind: 'agent-outcome',
      modality: 'text',
      agent: 'osm',
      text: 'Task fr-food completed with 12 companies found.',
    },
    {
      id: 'skill:community-pr',
      kind: 'skill',
      modality: 'text',
      skill: 'community-pr',
      text: 'Review a pull request from the trusted checkout.',
    },
    {
      id: 'skill:companies-find',
      kind: 'skill',
      modality: 'text',
      skill: 'companies.find',
      text: 'Find companies from a sector and a city.',
    },
  ];
}

test('the split is deterministic, grouped and keeps the system card in train', () => {
  const first = buildAgentFinetuneDataset(corpus(), {
    seed: 'fixture-seed',
    validationRatio: 0.3,
  });
  const second = buildAgentFinetuneDataset(corpus(), {
    seed: 'fixture-seed',
    validationRatio: 0.3,
  });
  assert.deepEqual(
    first.train.map((record) => record.id),
    second.train.map((record) => record.id),
  );
  assert.deepEqual(
    first.validation.map((record) => record.id),
    second.validation.map((record) => record.id),
  );
  assert.ok(first.train.some((record) => record.id === 'system:text-only'));
  assert.ok(first.validation.length > 0);
  assert.equal(
    first.groups.train.filter((group) =>
      first.groups.validation.includes(group),
    ).length,
    0,
  );
  assert.ok(first.train.every((record) => record.modality === 'text'));
  assert.ok(first.validation.every((record) => record.modality === 'text'));
});

test('exact duplicate documents are removed by default, not leaked across splits', () => {
  const dataset = buildAgentFinetuneDataset([
    ...corpus(),
    {
      id: 'trace:duplicate',
      kind: 'agent-trace',
      modality: 'text',
      agent: 'harvest',
      text: 'trace 0: the agent read public register rows without inventing a value',
    },
  ]);
  assert.equal(dataset.deduplicated.length, 1);
  assert.ok(dataset.train.every((record) => record.id !== 'trace:duplicate'));
  assert.ok(
    dataset.validation.every((record) => record.id !== 'trace:duplicate'),
  );
  const report = agentFinetuneQuality(dataset, {
    inputRecords: corpus().length + 1,
  });
  assert.equal(report.records.deduplicated, 1);
  assert.equal(
    report.checks.find((item) => item.name === 'text-leakage').status,
    'pass',
  );
});

test('the report rejects an exact document that leaked across splits', () => {
  const dataset = buildAgentFinetuneDataset(corpus());
  const leaked = dataset.train.find((record) => record.kind === 'agent-trace');
  dataset.validation[0].text = leaked.text;
  const report = agentFinetuneQuality(dataset, {
    inputRecords: corpus().length,
  });
  assert.equal(report.status, 'fail');
  assert.ok(report.errors.some((error) => error.startsWith('text-leakage:')));
});

test('unsafe or invalid records are rejected, never trained on', () => {
  const dataset = buildAgentFinetuneDataset([
    ...corpus(),
    {
      id: 'trace:media',
      kind: 'agent-trace',
      modality: 'text',
      text: 'Screenshot data:image/png;base64,AAAA',
    },
    {
      id: 'trace:secret',
      kind: 'agent-trace',
      modality: 'text',
      text: 'OPENAI_API_KEY=sk-do-not-train',
    },
    {
      id: 'trace:audio',
      kind: 'agent-trace',
      modality: 'audio',
      text: 'a transcript that should not enter the text split',
    },
    {
      id: 'trace:vision',
      kind: 'agent-trace',
      modality: 'text',
      capabilities: { vision: true },
      text: 'a visual claim that must be rejected',
    },
    {
      id: 'trace:empty',
      kind: 'agent-trace',
      modality: 'text',
      text: '   ',
    },
    {
      id: 'trace:0',
      kind: 'agent-trace',
      modality: 'text',
      text: 'duplicate id',
    },
    {
      id: 'trace:unknown',
      kind: 'mystery',
      modality: 'text',
      text: 'unknown kind',
    },
  ]);
  const reasons = new Set(dataset.rejected.map((item) => item.reason));
  assert.ok(reasons.has('binary-media'));
  assert.ok(reasons.has('credential'));
  assert.ok(reasons.has('non-text-modality'));
  assert.ok(reasons.has('non-text-capability'));
  assert.ok(reasons.has('empty-text'));
  assert.ok(reasons.has('duplicate-id'));
  assert.ok(reasons.has('unknown-kind'));
  assert.ok(
    dataset.train.every((record) => !record.text.includes('sk-do-not-train')),
  );
  const report = agentFinetuneQuality(dataset, {
    inputRecords: corpus().length + 7,
    parseErrors: [],
  });
  assert.equal(report.status, 'fail');
  assert.ok(
    report.checks.some(
      (item) => item.name === 'unsafe-content' && item.status === 'error',
    ),
  );
});

test('the quality report catches an absent validation split and missing system card', () => {
  const dataset = buildAgentFinetuneDataset(
    [
      {
        id: 'trace:only',
        kind: 'agent-trace',
        modality: 'text',
        text: 'a single trace is not enough to validate a model',
      },
    ],
    { validationRatio: 0.2 },
  );
  const report = agentFinetuneQuality(dataset, {
    inputRecords: 1,
    parseErrors: ['line 2: invalid JSON'],
  });
  assert.equal(report.status, 'fail');
  assert.ok(report.errors.some((error) => error.startsWith('system-card:')));
  assert.ok(report.errors.some((error) => error.startsWith('input-jsonl:')));
});

test('a clean corpus gets a readable pass/warn report', () => {
  const dataset = buildAgentFinetuneDataset(corpus(), {
    seed: 'report-seed',
    validationRatio: 0.25,
  });
  const report = agentFinetuneQuality(dataset, {
    inputRecords: corpus().length,
    parseErrors: [],
    inputPath: '.gev/training/agent-corpus.jsonl',
    inputSha256: 'a'.repeat(64),
  });
  assert.notEqual(report.status, 'fail');
  assert.equal(report.modality, 'text');
  assert.deepEqual(report.capabilities, { vision: false, audio: false });
  assert.equal(report.records.accepted, corpus().length);
  assert.equal(
    report.records.train + report.records.validation,
    report.records.accepted,
  );
  assert.ok(report.approxTokens.total > 0);
  assert.match(
    renderAgentFinetuneReport(report),
    /Agent fine-tuning data quality/,
  );
  assert.match(renderAgentFinetuneReport(report), /Status:/);
});
