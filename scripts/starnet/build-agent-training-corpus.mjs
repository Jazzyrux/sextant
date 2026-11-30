#!/usr/bin/env node
/**
 * Build the agent/skill training corpus.
 *
 *   npm run train:agent-corpus
 *   npm run train:agent-corpus -- --db .gev/business-norway.sqlite
 *   npm run train:agent-corpus -- --out .gev/training/agent-corpus.jsonl
 *
 * The output is text JSONL for a text-only model. It contains the agents'
 * operational traces, completed task outcomes, the `.agents` skills and the
 * platform skill declarations. Images, video, maps, charts and audio are never
 * fetched or embedded; credentials and binary data: URLs are redacted.
 *
 * This command does not train a foundation model. It produces the inspectable
 * corpus that a text-only fine-tuning or retrieval pipeline can consume.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { openBusinessStore } from '../../services/starnet/agents/store.js';
import {
  buildAgentTrainingCorpus,
  corpusReport,
  parseSkillMarkdown,
} from '../../services/starnet/agents/agentTrainingCorpus.js';
import { createExtensionRegistry } from '../../services/starnet/platform/registry.js';
import { registerBuiltins } from '../../services/starnet/platform/builtins.js';

const { values } = parseArgs({
  options: {
    db: { type: 'string' },
    out: { type: 'string', default: '.gev/training/agent-corpus.jsonl' },
    report: {
      type: 'string',
      default: '.gev/training/agent-corpus-report.json',
    },
    skills: { type: 'string', default: '.agents/skills' },
    limit: { type: 'string', default: '5000' },
    'no-platform-skills': { type: 'boolean', default: false },
  },
});

const root = process.cwd();
const limit = Math.max(1, Math.min(Number(values.limit) || 5000, 50_000));

function latestTraceAt(file) {
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    const row = db.prepare('SELECT MAX(at) AS latest FROM agent_log').get();
    return Number(row?.latest) || 0;
  } catch {
    return 0;
  } finally {
    db?.close();
  }
}

function existingDatabase() {
  const explicit = values.db || process.env.GEV_BUSINESS_DB;
  if (explicit) {
    const file = resolve(root, explicit);
    return existsSync(file) ? file : null;
  }
  // No explicit book: use the local book with the freshest agent trace. This
  // avoids silently training on the demo book while the imported register is
  // the one the server is actually writing.
  const candidates = ['.gev/business.sqlite', '.gev/business-norway.sqlite']
    .map((file) => resolve(root, file))
    .filter((file) => existsSync(file));
  return (
    candidates
      .map((file) => ({ file, latest: latestTraceAt(file) }))
      .sort((left, right) => right.latest - left.latest)[0]?.file || null
  );
}

function readDatabase(file) {
  if (!file) return { logs: [], tasks: [], error: 'no database found' };
  let store;
  try {
    store = openBusinessStore({ file });
    const logs = store.query(
      'SELECT id, agent, level, message, at FROM agent_log ORDER BY id DESC LIMIT ?',
      [limit],
    );
    const tasks = store.query(
      `SELECT id, source, label, status, found, last_error, last_run_at
       FROM harvest_tasks
       WHERE last_run_at IS NOT NULL
       ORDER BY last_run_at DESC
       LIMIT ?`,
      [Math.min(limit, 5000)],
    );
    return { logs, tasks, error: null };
  } catch (error) {
    return {
      logs: [],
      tasks: [],
      error: String(error?.message || error).slice(0, 300),
    };
  } finally {
    store?.close();
  }
}

function readSkillFiles(directory) {
  const skills = [];
  if (!existsSync(directory)) return skills;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const file = join(directory, entry.name, 'SKILL.md');
    if (!existsSync(file)) continue;
    try {
      const parsed = parseSkillMarkdown(
        readFileSync(file, 'utf8'),
        entry.name,
      );
      skills.push({
        ...parsed,
        provenance: {
          kind: 'agents-skill',
          path: relative(root, file),
        },
      });
    } catch {
      // A malformed skill is skipped, never silently treated as an empty one.
    }
  }
  return skills;
}

function readPlatformSkills() {
  if (values['no-platform-skills']) return [];
  try {
    const registry = createExtensionRegistry({ env: {} });
    registerBuiltins(registry, {
      env: {},
      getStore() {
        throw new Error('No store access while building a corpus');
      },
      getAgents() {
        throw new Error('No agent access while building a corpus');
      },
    });
    return registry.list({ kind: 'skill' }).map((skill) => ({
      name: skill.id,
      description: skill.description || null,
      text: [
        skill.label,
        skill.description,
        skill.input ? `Input: ${JSON.stringify(skill.input)}` : null,
      ]
        .filter(Boolean)
        .join('\n\n'),
      provenance: { kind: 'platform-skill', id: skill.id },
    }));
  } catch (error) {
    return [
      {
        name: 'platform-skills-unavailable',
        description: 'The platform skill registry could not be read.',
        text: String(error?.message || error).slice(0, 500),
        provenance: { kind: 'platform-skill', id: 'unavailable' },
      },
    ];
  }
}

const db = existingDatabase();
const loaded = readDatabase(db);
const skills = [
  ...readSkillFiles(resolve(root, values.skills)),
  ...readPlatformSkills(),
];
const generatedAt = new Date().toISOString();
const records = buildAgentTrainingCorpus({
  logs: loaded.logs,
  tasks: loaded.tasks,
  skills,
  generatedAt,
});
const out = resolve(root, values.out);
const reportPath = resolve(root, values.report);
mkdirSync(dirname(out), { recursive: true });
mkdirSync(dirname(reportPath), { recursive: true });
writeFileSync(out, `${records.map((record) => JSON.stringify(record)).join('\n')}\n`);
const report = corpusReport(records, {
  generatedAt,
  database: db ? relative(root, db) : null,
  databaseError: loaded.error,
  skillsDirectory: relative(root, resolve(root, values.skills)),
  sources: {
    agentLogs: loaded.logs.length,
    outcomes: loaded.tasks.length,
    skills: skills.length,
  },
});
writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  `Agent corpus: ${report.records} text records ` +
    `(${report.counts['agent-trace'] || 0} traces, ` +
    `${report.counts['agent-outcome'] || 0} outcomes, ` +
    `${report.counts.skill || 0} skills) → ${relative(root, out)}`,
);
console.log(
  `Modality: text only (vision=false, audio=false); report → ${relative(root, reportPath)}`,
);
