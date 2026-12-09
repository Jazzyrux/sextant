#!/usr/bin/env node
/**
 * Replay the annotated nautical question set against the pure engine, on the
 * dated real extract. One line per question; exit 1 on the first broken
 * expectation.
 *
 *   node scripts/replay-questions-nautique.mjs           # check
 *   node scripts/replay-questions-nautique.mjs --write   # check + evidence file
 *
 * The replay reads `data/nautique/australia-wrecks.json`, never the network, so
 * a pass proves the behaviour, not the reachability of /api/shipwrecks.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { QUESTIONS } from '../src/nautique/questions.js';
import { REGISTER_FIXTURE } from '../src/nautique/register-fixture.js';
import { STATES } from '../src/nautique/states.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const WRITE = process.argv.includes('--write');
const EVIDENCE = path.join(
  ROOT,
  'obsidian/execution/preuves/W01/replay-questions.json',
);

const lower = (value) => String(value ?? '').toLowerCase();

function checkQuestion(result, expected) {
  const failures = [];
  if (result.verdict !== expected.verdict)
    failures.push(`verdict ${result.verdict} != ${expected.verdict}`);
  const answer = lower(result.answer);
  for (const fragment of expected.answerIncludes || []) {
    if (!answer.includes(lower(fragment)))
      failures.push(`answer misses "${fragment}"`);
  }
  for (const fragment of expected.answerExcludes || []) {
    if (answer.includes(lower(fragment)))
      failures.push(`answer contains forbidden "${fragment}"`);
  }
  const claims = Array.isArray(result.claims) ? result.claims : [];
  if (claims.length < (expected.minClaims || 0))
    failures.push(`${claims.length} claims < ${expected.minClaims}`);
  if (expected.fixture != null && result.fixture?.used !== expected.fixture)
    failures.push(`fixture ${result.fixture?.used} != ${expected.fixture}`);
  for (const [index, claim] of claims.entries()) {
    const where = `claim ${index + 1}`;
    if (!claim.source?.name) failures.push(`${where}: no source.name`);
    if (!claim.source?.versionDate)
      failures.push(`${where}: no source.versionDate`);
    if (!STATES.includes(claim.state))
      failures.push(`${where}: bad state ${claim.state}`);
    for (const field of ['access', 'redistribution', 'learning']) {
      if (!claim.source?.[field]) failures.push(`${where}: no right ${field}`);
    }
    if (
      claim.source?.redistribution !== 'établi' &&
      claim.value != null &&
      !claim.mask
    )
      failures.push(`${where}: value shown without redistribution`);
  }
  return failures;
}

async function main() {
  let answerNauticalQuestion;
  try {
    ({ answerNauticalQuestion } = await import('../src/nautique/engine.js'));
  } catch (error) {
    console.error(
      'engine.js is not readable yet: the integrator must write it before ' +
        'this replay can run.',
    );
    console.error(String(error?.message || error));
    process.exit(2);
  }

  const extract = JSON.parse(
    await readFile(
      path.join(ROOT, 'data/nautique/australia-wrecks.json'),
      'utf8',
    ),
  );
  const records = extract.records;
  const dataState = {
    mode: 'extract',
    label: `Extrait Wikidata réel du ${extract.retrievedAt}`,
    fetchedAt: extract.retrievedAt,
  };

  const results = [];
  let failed = 0;
  for (const entry of QUESTIONS) {
    const result = answerNauticalQuestion(entry.question, {
      records,
      register: REGISTER_FIXTURE,
      now: () => new Date('2026-12-09T00:00:00.000Z'),
      dataState,
    });
    const failures = checkQuestion(result, entry.expected);
    if (failures.length) failed += 1;
    results.push({
      id: entry.id,
      scope: entry.scope,
      question: entry.question,
      verdict: result.verdict,
      expectedVerdict: entry.expected.verdict,
      claims: Array.isArray(result.claims) ? result.claims.length : 0,
      fixture: result.fixture?.used === true,
      pass: failures.length === 0,
      failures,
    });
    console.log(
      `${entry.id} ${result.verdict.padEnd(14)} ${
        failures.length ? 'FAIL' : 'ok'
      }  ${entry.question}${failures.length ? ` — ${failures[0]}` : ''}`,
    );
  }

  const inScope = QUESTIONS.filter((q) => q.scope === 'in').length;
  const outScope = QUESTIONS.length - inScope;
  console.log(
    `\n${QUESTIONS.length - failed}/${QUESTIONS.length} pass ` +
      `(${inScope} dans le domaine, ${outScope} hors domaine)`,
  );

  if (WRITE) {
    await mkdir(path.dirname(EVIDENCE), { recursive: true });
    await writeFile(
      EVIDENCE,
      `${JSON.stringify(
        {
          wave: 'W01',
          kind: 'replay-questions',
          ranAt: new Date().toISOString(),
          mode: 'extract',
          extract: {
            path: 'data/nautique/australia-wrecks.json',
            retrievedAt: extract.retrievedAt,
            records: records.length,
            license: extract.license,
          },
          totals: {
            questions: QUESTIONS.length,
            inScope,
            outScope,
            passed: QUESTIONS.length - failed,
            failed,
          },
          results,
        },
        null,
        2,
      )}\n`,
    );
    console.log(`evidence written to ${path.relative(ROOT, EVIDENCE)}`);
  }

  if (failed) process.exit(1);
}

main().catch((error) => {
  console.error(error?.stack || error);
  process.exit(1);
});
