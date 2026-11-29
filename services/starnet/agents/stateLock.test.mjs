import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { consumeMcpRequeues } from './integrationArmy.js';
import { acquireFileLock, readJsonFile, withFileLock } from './stateLock.js';

const moduleUrl = (name) => pathToFileURL(join(process.cwd(), 'services/starnet/agents', name)).href;

function run(script, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
    });
    child.stderr.on('data', (chunk) => {
      err += chunk;
    });
    child.on('error', reject);
    child.on('exit', (code) =>
      code === 0 ? resolve(out) : reject(new Error(`${script} exit ${code}: ${err.slice(0, 800)}`)),
    );
  });
}

test('deux écrivains concurrents ne perdent aucune entrée', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lock-'));
  const path = join(dir, 'shared.json');
  const worker = join(dir, 'append.mjs');
  try {
    writeFileSync(path, JSON.stringify({ list: [] }), 'utf8');
    writeFileSync(
      worker,
      `import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { withFileLock } from '${moduleUrl('stateLock.js')}';
const [, , file, tag, count] = process.argv;
const mine = file + '.' + tag;
const theirs = file + '.' + (tag === 'a' ? 'b' : 'a');
let overlaps = 0;
for (let i = 0; i < Number(count); i += 1) {
  withFileLock(file, (current) => {
    // Inside the lock, the other tag must never be inside too.
    writeFileSync(mine, '1');
    const until = Date.now() + 5;
    while (Date.now() < until) {}
    if (existsSync(theirs)) overlaps += 1;
    rmSync(mine, { force: true });
    const list = Array.isArray(current?.list) ? current.list : [];
    list.push(tag + '-' + i);
    return { list };
  });
}
if (overlaps > 0) {
  console.error('mutual exclusion broken: ' + overlaps);
  process.exit(2);
}
`,
      'utf8',
    );
    // Forty read-modify-write rounds from each of two processes, at the same
    // time, on the same file: without the lock the last writer wins and the
    // other's entries vanish.
    await Promise.all([
      run(worker, [path, 'a', '40']),
      run(worker, [path, 'b', '40']),
    ]);
    // Both writers were inside the lock on their own turn: the worker exits
    // with code 2 if it ever saw the other tag inside at the same time.
    const list = readJsonFile(path).list;
    assert.equal(list.length, 80);
    assert.equal(new Set(list).size, 80);
    assert.equal(list.filter((id) => id.startsWith('a-')).length, 40);
    assert.equal(list.filter((id) => id.startsWith('b-')).length, 40);
    assert.equal(existsSync(`${path}.lock`), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('la file de relance ne perd rien entre l’agent et l’armée', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'queue-'));
  const queue = join(dir, 'requeues.json');
  const producer = join(dir, 'producer.mjs');
  const consumer = join(dir, 'consumer.mjs');
  try {
    writeFileSync(
      producer,
      `import { enqueueMcpRequeue } from '${moduleUrl('mcpTokenAgent.js')}';
const queue = process.argv[2];
for (let i = 0; i < 30; i += 1) {
  enqueueMcpRequeue({ host: 'h' + i + '.test', queueFile: queue, at: Date.now() });
  await new Promise((resolve) => setTimeout(resolve, 3));
}
`,
      'utf8',
    );
    writeFileSync(
      consumer,
      `import { consumeMcpRequeues } from '${moduleUrl('integrationArmy.js')}';
const queue = process.argv[2];
const candidates = Array.from({ length: 30 }, (_, i) => ({
  id: 'mcp:h' + i,
  kind: 'mcp',
  endpoint: 'https://h' + i + '.test/mcp',
  status: 'needs-connector',
}));
const state = {
  teams: { GLOBAL: { country: 'GLOBAL', name: 'International', candidates } },
};
let applied = 0;
const until = Date.now() + 3000;
while (Date.now() < until) {
  for (const candidate of candidates) candidate.status = 'needs-connector';
  applied += consumeMcpRequeues(state, { queueFile: queue, now: Date.now() }).applied;
  await new Promise((resolve) => setTimeout(resolve, 2));
}
console.log(JSON.stringify({ applied }));
`,
      'utf8',
    );
    const [, out] = await Promise.all([run(producer, [queue]), run(consumer, [queue])]);
    let applied = JSON.parse(out).applied;
    // Whatever the race left behind is still in the queue, not lost; drain it
    // once more and the count must reach the thirty the agent asked for.
    const leftovers = Array.from({ length: 30 }, (_, i) => ({
      id: `mcp:h${i}`,
      kind: 'mcp',
      endpoint: `https://h${i}.test/mcp`,
      status: 'needs-connector',
    }));
    applied += consumeMcpRequeues(
      { teams: { GLOBAL: { country: 'GLOBAL', candidates: leftovers } } },
      { queueFile: queue, now: Date.now() },
    ).applied;
    assert.equal(applied, 30);
    assert.equal((readJsonFile(queue)?.entries || []).length, 0);
    assert.equal(existsSync(`${queue}.lock`), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('un verrou laissé par un processus mort est repris', () => {
  const dir = mkdtempSync(join(tmpdir(), 'stale-'));
  const path = join(dir, 'state.json');
  try {
    writeFileSync(path, JSON.stringify({ runs: 1 }), 'utf8');
    const first = acquireFileLock(path);
    assert.ok(first);
    // A killed writer leaves its lock behind with an old timestamp.
    const past = new Date(Date.now() - 120_000);
    utimesSync(`${path}.lock`, past, past);
    const second = acquireFileLock(path, { staleMs: 30_000 });
    assert.ok(second);
    second.release();
    assert.equal(existsSync(`${path}.lock`), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('une mutation qui échoue ne laisse ni fichier à moitié écrit ni verrou', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mutation-'));
  const path = join(dir, 'state.json');
  try {
    writeFileSync(path, JSON.stringify({ runs: 1 }), 'utf8');
    assert.throws(
      () =>
        withFileLock(path, () => {
          throw new Error('mutation cassée');
        }),
      /mutation cassée/,
    );
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), { runs: 1 });
    assert.equal(existsSync(`${path}.lock`), false);
    // And the lock is available again right away.
    const lock = acquireFileLock(path);
    assert.ok(lock);
    lock.release();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
