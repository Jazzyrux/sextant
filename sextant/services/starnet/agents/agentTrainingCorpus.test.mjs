import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TEXT_ONLY_SYSTEM_PROMPT,
  buildAgentTrainingCorpus,
  corpusReport,
  parseSkillMarkdown,
  redactSecrets,
} from './agentTrainingCorpus.js';

test('a skill markdown keeps its frontmatter name and description', () => {
  const parsed = parseSkillMarkdown(
    `---
name: community-pr
description: Review a pull request from the trusted checkout.
---

# Community PR

Read the workflow from the trusted revision.`,
    'fallback',
  );
  assert.equal(parsed.name, 'community-pr');
  assert.equal(
    parsed.description,
    'Review a pull request from the trusted checkout.',
  );
  assert.match(parsed.text, /Read the workflow/);
  assert.doesNotMatch(parsed.text, /^---/);
});

test('the corpus prompt is explicitly text-only', () => {
  assert.match(TEXT_ONLY_SYSTEM_PROMPT, /text-only/i);
  assert.match(TEXT_ONLY_SYSTEM_PROMPT, /cannot see/i);
  assert.match(TEXT_ONLY_SYSTEM_PROMPT, /cannot hear/i);
});

test('credentials and binary media never enter the corpus', () => {
  const redacted = redactSecrets(
    'OPENAI_API_KEY=sk-super-secret Authorization: Bearer abc.def.ghi data:image/png;base64,AAAA',
  );
  assert.doesNotMatch(redacted, /sk-super-secret/);
  assert.doesNotMatch(redacted, /abc\.def\.ghi/);
  assert.doesNotMatch(redacted, /AAAA/);
  assert.match(redacted, /\[redacted\]/);
  assert.match(redacted, /\[binary media omitted\]/);
});

test('the corpus has one text-only system card, traces, outcomes and skills', () => {
  const records = buildAgentTrainingCorpus({
    generatedAt: '2026-11-13T00:00:00.000Z',
    logs: [
      {
        id: 7,
        agent: 'harvest',
        level: 'info',
        message: 'Armée FR · food · annuaire: 12 entreprises lues.',
        at: 1_700_000_000_000,
      },
      { id: 8, agent: 'enrich', level: 'error', message: 'timeout' },
    ],
    tasks: [
      {
        id: 'army:osm:FR:food',
        source: 'osm',
        label: 'Armée FR · food · OSM',
        status: 'pending',
        found: 3,
        last_error: null,
      },
    ],
    skills: [
      {
        name: 'community-pr',
        description: 'Review a pull request.',
        text: '# Community PR\n\nRead the trusted workflow.',
        provenance: { kind: 'agents-skill', path: '.agents/skills/community-pr/SKILL.md' },
      },
      {
        name: 'companies.find',
        description: 'Trouver des entreprises',
        text: 'Input: sector and city',
        provenance: { kind: 'platform-skill', id: 'companies.find' },
      },
      {
        name: 'community-pr',
        description: 'duplicate',
        text: 'duplicate',
      },
    ],
  });
  assert.equal(records[0].kind, 'system');
  assert.equal(records[0].modality, 'text');
  assert.deepEqual(records[0].capabilities, { vision: false, audio: false });
  assert.equal(records.filter((record) => record.kind === 'system').length, 1);
  assert.equal(records.filter((record) => record.kind === 'agent-trace').length, 2);
  assert.equal(records.filter((record) => record.kind === 'agent-outcome').length, 1);
  assert.equal(records.filter((record) => record.kind === 'skill').length, 2);
  assert.ok(records.every((record) => record.modality === 'text'));
  assert.match(records[1].text, /^\[harvest\] \[info\]/);
  assert.match(records.at(-1).text, /Skill: companies\.find/);
  const report = corpusReport(records);
  assert.equal(report.modality, 'text');
  assert.deepEqual(report.capabilities, { vision: false, audio: false });
  assert.equal(report.counts.skill, 2);
  assert.deepEqual(report.agents, ['enrich', 'harvest', 'osm']);
});
