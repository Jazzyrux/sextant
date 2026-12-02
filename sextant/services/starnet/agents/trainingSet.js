/**
 * The dataset, written by the shift itself.
 *
 * Until now the corpus and the fine-tuning split existed only as scripts run by
 * hand (`npm run train:agent-corpus`, then `prepare-agent-finetune`): the
 * platform could produce a dataset, but nothing in the night shift did, so
 * `datasets` stayed at zero and the corpus never caught up with the collection.
 *
 * This module does what those scripts do, from the live book: it reads the
 * agents' traces, the completed harvest tasks and the `.agents` skills, builds
 * the corpus, splits it, and writes `train.jsonl` + `validation.jsonl` with a
 * manifest that says what went in.
 *
 * **Incremental on purpose.** The first build reads everything; every later
 * build reads only what the book wrote since the manifest's cursor, and appends
 * it to the split it already belongs to. Rewriting from the newest 5 000 rows
 * every twenty minutes dropped the oldest traces for ever: the dataset looked
 * maintained while it was sliding. A record id or a split group never moves
 * between two builds, so validation stays a held-out set and not a reshuffle.
 *
 * What it refuses:
 *   - writing a dataset made only of the system prompt and the skills, with no
 *     trace and no outcome: an empty dataset trains nothing and looks full;
 *   - inventing records to reach a count. The numbers written are the numbers
 *     read from the book.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  buildAgentTrainingCorpus,
  parseSkillMarkdown,
} from './agentTrainingCorpus.js';
import { buildAgentFinetuneDataset } from './agentFinetune.js';

export const TRAINING_ROOT = () => process.env.GEV_TRAINING_DIR || '.gev/training';
/** 2: rows carry their split group, and the manifest carries a cursor. */
export const DATASET_VERSION = 2;

const DATASET_FILE = /\.jsonl$/;

export function listDatasets(root = TRAINING_ROOT()) {
  try {
    return readdirSync(root)
      .filter((name) => DATASET_FILE.test(name))
      .sort();
  } catch {
    return [];
  }
}

/** Files of one extension in a directory; an absent directory counts zero. */
export function countFiles(directory, extension) {
  try {
    return readdirSync(directory).filter((name) => name.endsWith(extension)).length;
  } catch {
    return 0;
  }
}

/**
 * Is the dataset behind the collection?
 *
 * A dataset written once and never refreshed stops following what the agents
 * do. The manifest carries the moment it was built; the book carries the
 * moment of the latest trace. Older manifest than trace means stale.
 */
export function trainingStaleness({
  root = TRAINING_ROOT(),
  latestTraceAt = 0,
} = {}) {
  let generatedAt = null;
  try {
    const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
    generatedAt = Date.parse(manifest.generatedAt) || null;
  } catch {
    generatedAt = null;
  }
  const traceAt = Number(latestTraceAt) || 0;
  if (!generatedAt) {
    return { stale: true, known: false, generatedAt: null, latestTraceAt: traceAt };
  }
  return {
    stale: traceAt > generatedAt,
    known: true,
    generatedAt,
    latestTraceAt: traceAt,
  };
}

/** The book's latest agent trace, in ms; 0 when there is none. */
export function latestTraceAt(store) {
  try {
    const row = store?.query?.('SELECT MAX(at) AS latest FROM agent_log')?.[0];
    return Number(row?.latest) || 0;
  } catch {
    return 0;
  }
}

/**
 * Freshness, in one place: both the shift's inventory and the road map read
 * this, so the two screens can never disagree on whether the dataset is stale.
 */
export function trainingStatus({ store = null, root = TRAINING_ROOT() } = {}) {
  const traceAt = latestTraceAt(store);
  return { ...trainingStaleness({ root, latestTraceAt: traceAt }), datasets: listDatasets(root).length };
}

/** The `.agents` skills, parsed the same way the corpus script parses them. */
export function readSkillFiles(directory = '.agents/skills') {
  const skills = [];
  let entries = [];
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch {
    return skills;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    try {
      const parsed = parseSkillMarkdown(
        readFileSync(join(directory, entry.name, 'SKILL.md'), 'utf8'),
        entry.name,
      );
      skills.push({
        ...parsed,
        provenance: { kind: 'agents-skill', path: join(directory, entry.name, 'SKILL.md') },
      });
    } catch {
      // A malformed skill is skipped, never treated as an empty one.
    }
  }
  return skills;
}

/**
 * What the book knows about the agents: their traces and their finished tasks.
 *
 * With `since`, only what was written after the previous build is read — the
 * incremental half of the dataset. The cursor returned is the furthest the book
 * was read to, so the next build starts exactly there.
 */
export function collectTrainingRecords({
  store,
  skillsDirectory = '.agents/skills',
  limit = 5000,
  now = Date.now(),
  since = null,
} = {}) {
  const bounded = Math.max(1, Math.min(Number(limit) || 5000, 50_000));
  const after = Number(since?.logId) || 0;
  const afterAt = Number(since?.runAt) || 0;
  const logs = store.query(
    `SELECT id, agent, level, message, at FROM agent_log
     ${since ? 'WHERE id > ?' : ''}
     ORDER BY id ${since ? 'ASC' : 'DESC'} LIMIT ?`,
    since ? [after, bounded] : [bounded],
  );
  const tasks = store.query(
    `SELECT id, source, label, status, found, last_error, last_run_at
     FROM harvest_tasks
     WHERE last_run_at IS NOT NULL ${since ? 'AND last_run_at > ?' : ''}
     ORDER BY last_run_at ${since ? 'ASC' : 'DESC'}
     LIMIT ?`,
    since ? [afterAt, Math.min(bounded, 5000)] : [Math.min(bounded, 5000)],
  );
  const skills = readSkillFiles(skillsDirectory);
  const records = buildAgentTrainingCorpus({
    logs,
    tasks,
    skills,
    generatedAt: new Date(now).toISOString(),
  });
  // The furthest point read: the cursor, not a count. Both sides of the book
  // keep their own clock, so neither can hide new rows behind the other.
  const cursor = {
    logId: Math.max(after, ...logs.map((row) => Number(row?.id) || 0)),
    runAt: Math.max(afterAt, ...tasks.map((row) => Number(row?.last_run_at) || 0)),
  };
  return {
    records,
    cursor,
    counts: { logs: logs.length, tasks: tasks.length, skills: skills.length },
  };
}

function jsonLines(records) {
  return records.length
    ? `${records.map((record) => JSON.stringify(record)).join('\n')}\n`
    : '';
}

function readExamples(file) {
  if (!existsSync(file)) return [];
  const rows = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      rows.push(JSON.parse(line));
    } catch {
      // A truncated last line is dropped; the next build rewrites the file.
    }
  }
  return rows;
}

function readManifest(root) {
  try {
    return JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
  } catch {
    return null;
  }
}

function kindsOf(rows) {
  const count = (kind) => rows.filter((row) => row.kind === kind).length;
  return {
    total: rows.length,
    traces: count('agent-trace'),
    outcomes: count('agent-outcome'),
    skills: count('skill'),
  };
}

/**
 * Write one dataset. Returns what was written, or why nothing was.
 *
 * A build with nothing new to read is not a failure: it says `unchanged` and
 * leaves the files alone, which is what keeps the night shift from rewriting
 * 1 000 lines every twenty minutes to add none.
 */
export function writeTrainingSet({
  store,
  root = TRAINING_ROOT(),
  skillsDirectory = '.agents/skills',
  limit = 5000,
  now = Date.now(),
} = {}) {
  const previous = readManifest(root);
  // A version-1 dataset has no groups on its rows and no cursor: it is rebuilt
  // whole once, then follows the book.
  const resumable = Boolean(previous) && Number(previous.version) >= DATASET_VERSION;
  const trainPath = join(root, 'train.jsonl');
  const validationPath = join(root, 'validation.jsonl');
  const kept = resumable
    ? { train: readExamples(trainPath), validation: readExamples(validationPath) }
    : { train: [], validation: [] };
  const known = new Set(
    [...kept.train, ...kept.validation].map((row) => row.id).filter(Boolean),
  );

  const { records, cursor, counts } = collectTrainingRecords({
    store,
    skillsDirectory,
    limit,
    now,
    since: resumable ? previous.cursor || null : null,
  });
  const fresh = records.filter((record) => !known.has(record.id));
  const traces = records.filter((record) => record.kind === 'agent-trace').length;
  const outcomes = records.filter((record) => record.kind === 'agent-outcome').length;

  if (!resumable && traces + outcomes === 0) {
    return {
      written: false,
      reason: `aucune trace ni résultat dans le carnet (${counts.logs} trace(s), ${counts.tasks} tâche(s)) : un dataset vide n’entraîne rien`,
      counts,
    };
  }
  if (resumable && fresh.length === 0) {
    return {
      written: false,
      unchanged: true,
      reason: `rien de nouveau dans le carnet depuis ${previous.generatedAt} (${kept.train.length + kept.validation.length} exemple(s) conservés)`,
      train: kept.train.length,
      validation: kept.validation.length,
      cursor,
    };
  }

  const generatedAt = new Date(now).toISOString();
  const batch = buildAgentFinetuneDataset(fresh, { generatedAt });
  // A group that is already in a split stays there: a new trace of a skill or
  // of a task must not leak into validation because the split was redrawn.
  const assigned = new Map();
  for (const row of kept.train) if (row.group) assigned.set(row.group, 'train');
  for (const row of kept.validation) if (row.group) assigned.set(row.group, 'validation');
  const proposed = new Set(batch.validation.map((row) => row.id));
  const train = [...kept.train];
  const validation = [...kept.validation];
  const added = { train: 0, validation: 0 };
  for (const row of [...batch.train, ...batch.validation]) {
    const where =
      assigned.get(row.group) || (proposed.has(row.id) ? 'validation' : 'train');
    assigned.set(row.group, where);
    (where === 'validation' ? validation : train).push(row);
    added[where] += 1;
  }

  mkdirSync(root, { recursive: true });
  writeFileSync(trainPath, jsonLines(train), 'utf8');
  writeFileSync(validationPath, jsonLines(validation), 'utf8');
  const written = kindsOf([...train, ...validation]);
  writeFileSync(
    join(root, 'manifest.json'),
    `${JSON.stringify(
      {
        version: DATASET_VERSION,
        generatedAt,
        source: { table: 'agent_log + harvest_tasks + .agents/skills', ...counts },
        incremental: resumable
          ? {
              kept: { train: kept.train.length, validation: kept.validation.length },
              added,
              from: previous.generatedAt,
            }
          : { full: true },
        cursor,
        records: { ...written, train: train.length, validation: validation.length },
        files: {
          train: { path: trainPath, records: train.length },
          validation: { path: validationPath, records: validation.length },
        },
      },
      null,
      2,
    )}\n`,
    'utf8',
  );

  return {
    written: true,
    train: train.length,
    validation: validation.length,
    added,
    traces: written.traces,
    outcomes: written.outcomes,
    skillCount: counts.skills,
    cursor,
    files: [trainPath, validationPath],
  };
}
