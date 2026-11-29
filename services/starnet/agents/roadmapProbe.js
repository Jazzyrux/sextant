/**
 * Proof by execution for the road map.
 *
 * A file in the repository proves nothing: the project already shipped a
 * duplicated import that crashed the server on boot while every filename was
 * still in place. So an item may declare a `probe` — a module and the exports it
 * promises — and an agent loads it for real, then writes down what happened.
 *
 * What a probe proves, and what it does not:
 *  - it proves the module imports without throwing and exposes what it claims;
 *  - it does **not** prove the behaviour: a module that loads can still be
 *    wrong. The road map therefore keeps `loaded` out of its delivered count,
 *    which stays reserved for a measurement.
 *
 * Evidence lives in `.gev/roadmap/evidence.json`, one line per item, with its
 * date: `roadmapReport` reads it and never guesses.
 */

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const PROBE_VERSION = 1;

export const EVIDENCE_FILE = () =>
  process.env.GEV_ROADMAP_EVIDENCE || '.gev/roadmap/evidence.json';

/** The last recorded proof of each item. A missing file is an empty ledger. */
export function readEvidence(file = EVIDENCE_FILE()) {
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    if (!raw || typeof raw !== 'object') return { version: PROBE_VERSION, at: null, probes: {} };
    return {
      version: PROBE_VERSION,
      at: Number(raw.at) || null,
      probes: raw.probes && typeof raw.probes === 'object' ? raw.probes : {},
    };
  } catch {
    return { version: PROBE_VERSION, at: null, probes: {} };
  }
}

export function writeEvidence(data, file = EVIDENCE_FILE()) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  return file;
}

/**
 * The child process that does the import. It runs in its own process because a
 * module is not trusted to behave: a script that calls `process.exit(1)` at top
 * level (several do) would otherwise kill the server that is probing it.
 */
const PROBE_SOURCE = `
const url = process.env.GEV_PROBE_TARGET;
const wanted = JSON.parse(process.env.GEV_PROBE_EXPORTS || '[]');
try {
  const loaded = await import(url);
  const names = Object.keys(loaded || {});
  const missing = wanted.filter((name) => !(name in (loaded || {})));
  const result = missing.length
    ? { ok: false, error: 'export manquant : ' + missing.join(', '), exports: names.length }
    : { ok: true, error: null, exports: names.length };
  process.stdout.write(JSON.stringify(result));
} catch (error) {
  process.stdout.write(
    JSON.stringify({ ok: false, error: String(error && error.message || error).slice(0, 240), exports: 0 }),
  );
}
`;

const PROBE_TIMEOUT_MS = Number(process.env.GEV_PROBE_TIMEOUT_MS) || 20_000;

/**
 * Load one module for real and check the exports it promised.
 *
 * The import is what catches the failure a filename hides: a broken import, a
 * circular dependency, a module that needs a binding the process does not have,
 * or a script that exits instead of exporting.
 */
export function probeModule(modulePath, { exports: wanted = [] } = {}) {
  const module = String(modulePath || '');
  if (!module) return { ok: false, error: 'aucun module déclaré', exports: 0 };
  if (!existsSync(module)) return { ok: false, error: `${module} n’existe pas`, exports: 0 };
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', PROBE_SOURCE], {
    cwd: process.cwd(),
    encoding: 'utf8',
    timeout: PROBE_TIMEOUT_MS,
    env: {
      ...process.env,
      GEV_PROBE_TARGET: pathToFileURL(resolve(module)).href,
      GEV_PROBE_EXPORTS: JSON.stringify(Array.isArray(wanted) ? wanted : []),
    },
  });
  if (result.error)
    return { ok: false, error: String(result.error.message || result.error).slice(0, 240), exports: 0 };
  const text = String(result.stdout || '').trim();
  try {
    const parsed = JSON.parse(text);
    return { ok: Boolean(parsed.ok), error: parsed.error || null, exports: Number(parsed.exports) || 0 };
  } catch {
    // A module that exits on its own prints nothing: the exit code and the last
    // line of its stderr are the evidence, and they are reported as they are.
    const reason = String(result.stderr || '')
      .trim()
      .split('\n')
      .filter(Boolean)
      .pop();
    return {
      ok: false,
      error: `processus sorti (${result.status ?? 'signal'}) : ${String(reason || 'aucune sortie').slice(0, 200)}`,
      exports: 0,
    };
  }
}

/**
 * Write one item's load proof, keeping what the others already proved.
 *
 * A draft that is kept has just been imported by the gate; its evidence is
 * written at once so the item can move from `present` to `loaded` in the same
 * pass, instead of waiting for a probe nobody scheduled.
 */
/**
 * Exercise a module: run the test file that sits next to it.
 *
 * Loading a module proves it imports; it says nothing about whether it does
 * what it claims. Every module the programmer kept has its own suite, so the
 * honest next step is to run that suite and write down the count — a module
 * whose suite is red is not "produced", and saying so is the point.
 */
export const EXERCISE_TIMEOUT_MS =
  Number(process.env.GEV_EXERCISE_TIMEOUT_MS) || 180_000;

function testFileFor(modulePath) {
  const base = String(modulePath || '').replace(/\.(mjs|cjs|js)$/i, '');
  if (!base) return null;
  for (const name of [`${base}.test.mjs`, `${base}.test.js`, `${base}.test.cjs`]) {
    if (existsSync(name)) return name;
  }
  return null;
}

function failureLine(text) {
  const line = String(text || '')
    .split('\n')
    .map((entry) => entry.trim())
    .filter((entry) => /^(✖|not ok|Error|AssertionError)/.test(entry))
    .pop();
  return line ? line.slice(0, 200) : null;
}

/**
 * @returns {{ran: boolean, ok: boolean, passed: number, failed: number,
 *   test: string|null, error: string|null}}
 */
export function exerciseModule(modulePath) {
  const test = testFileFor(modulePath);
  if (!test)
    return {
      ran: false,
      ok: false,
      passed: 0,
      failed: 0,
      test: null,
      error: 'aucune suite à côté du module',
    };
  const attempt = () =>
    spawnSync(process.execPath, ['--test', test], {
      cwd: process.cwd(),
      encoding: 'utf8',
      timeout: EXERCISE_TIMEOUT_MS,
    });
  // A suite that fails once is retried once: a locked temporary directory on
  // Windows is not a behaviour verdict. A real failure fails both times, and
  // the trace says so with `tries: 2`.
  let tries = 1;
  let result = attempt();
  if (result.status !== 0) {
    tries = 2;
    result = attempt();
  }
  const text = `${result.stdout || ''}\n${result.stderr || ''}`;
  const count = (name) => {
    const match = new RegExp(`^\\s*(?:ℹ|#)\\s*${name} (\\d+)`, 'm').exec(text);
    return match ? Number(match[1]) : 0;
  };
  const passed = count('pass');
  const failed = count('fail');
  const ok = result.status === 0 && failed === 0;
  return {
    ran: true,
    ok,
    passed,
    failed,
    test,
    tries,
    at: Date.now(),
    error: ok
      ? null
      : failureLine(text) || `sortie ${result.status ?? 'signal'}`,
  };
}

export function recordProbe(id, result, { file = EVIDENCE_FILE(), now = Date.now() } = {}) {
  if (!id) return null;
  const evidence = readEvidence(file);
  const row = {
    ok: Boolean(result?.ok),
    error: result?.error || null,
    exports: Number(result?.exports) || 0,
    at: now,
    module: String(result?.module || ''),
    ...(result?.exercised ? { exercised: result.exercised } : {}),
  };
  evidence.probes[String(id)] = row;
  evidence.at = now;
  writeEvidence(evidence, file);
  return row;
}

/** Every item of the road map that declares a probe, run in one pass. */
export async function probeRoadmap(phases = [], { file = EVIDENCE_FILE(), now = Date.now() } = {}) {
  const previous = readEvidence(file);
  const probes = { ...previous.probes };
  const results = [];
  for (const phase of phases) {
    for (const item of Array.isArray(phase?.items) ? phase.items : []) {
      const probe = item?.proof?.probe;
      if (!probe?.module) continue;
      // A module that was already loaded and has not been touched since costs
      // nothing to trust: the same bytes cannot start failing on their own.
      // A broken one is retried every pass, because a repair is what changes it.
      const knownRow = previous.probes?.[item.id];
      // The import is skipped when the bytes are unchanged; the *behaviour* is
      // not: its suite is re-run every pass, so a module that used to load but
      // no longer passes its own tests cannot keep looking produced.
      let loaded = null;
      if (knownRow?.ok) {
        try {
          if (statSync(String(probe.module)).mtimeMs <= Number(knownRow.at))
            loaded = knownRow;
        } catch {
          // A missing module is probed, so its absence is written down.
        }
      }
      const result = loaded || (await probeModule(probe.module, probe));
      const exercised = result.ok
        ? { ...exerciseModule(probe.module), at: now }
        : null;
      probes[item.id] = {
        ...result,
        at: now,
        loadedAt: Number(loaded?.at ?? knownRow?.at ?? now) || now,
        module: String(probe.module),
        ...(exercised ? { exercised } : {}),
      };
      results.push({ id: item.id, ...probes[item.id] });
    }
  }
  const evidence = { version: PROBE_VERSION, at: now, probes };
  writeEvidence(evidence, file);
  return {
    at: now,
    inspected: results.length,
    probed: results.filter((row) => Number(row.loadedAt) === now).length,
    ok: results.filter((row) => row.ok).length,
    broken: results.filter((row) => !row.ok),
    exercised: results.filter((row) => row.exercised?.ok).length,
    exercising: results
      .filter((row) => row.exercised?.ran && !row.exercised.ok)
      .map((row) => ({ id: row.id, module: row.module, error: row.exercised.error })),
    results,
    file,
  };
}

/** What the night shift measures: how many declared probes have never run. */
export function unprovenItems(phases = [], evidence = null) {
  const probes = evidence?.probes || {};
  return phases
    .flatMap((phase) => (Array.isArray(phase?.items) ? phase.items : []))
    .filter((item) => item?.proof?.probe?.module && !probes[item.id])
    .map((item) => item.id);
}
