#!/usr/bin/env node
/**
 * Bounded, explicitly-labelled test of the CNPJ file-end path.
 *
 * It never touches the production CNPJ database or downloads directory. It
 * creates two tiny ZIPs with EMPRECSV members, points the real supervisor and
 * worker at a separate DB/progress/log, and asserts that:
 *   - file 0 gets a checksum/line receipt,
 *   - its ZIP is gone after validation,
 *   - the supervisor starts file 1 automatically,
 *   - file 1 gets its own receipt,
 *   - the final DB contains exactly the test rows.
 *
 * Run: node scripts/cnpj-eof-test.mjs
 */

import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  readFileSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const ROOT = resolve('D:/sextant-db/test-cnpj');
const DB = resolve(ROOT, 'test.sqlite');
const PROGRESS = resolve(ROOT, 'progress.json');
const LOCK = resolve(ROOT, 'supervisor.lock.json');
const LOG = resolve('D:/sextant-db/.gev-logs/cnpj-eof-test.log');
const SUPERVISOR = resolve('scripts/cnpj-supervisor.mjs');

function psCompress(csv, zip) {
  const script = `${resolve(ROOT, 'zip.ps1')}`;
  writeFileSync(
    script,
    `Compress-Archive -LiteralPath '${csv.replace(/'/g, "''")}' -DestinationPath '${zip.replace(/'/g, "''")}' -Force\n`,
  );
  const result = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script],
    { encoding: 'utf8', windowsHide: true },
  );
  if (result.status !== 0)
    throw new Error(`Compress-Archive: ${result.stderr || result.stdout}`);
}

mkdirSync(ROOT, { recursive: true });
rmSync(DB, { force: true });
rmSync(`${DB}-wal`, { force: true });
rmSync(`${DB}-shm`, { force: true });
rmSync(PROGRESS, { force: true });
rmSync(LOCK, { force: true });
rmSync(resolve(ROOT, 'cnpj-1.zip'), { force: true });
rmSync(resolve(ROOT, 'cnpj-2.zip'), { force: true });

const rows0 = [
  '11111111;ALPHA TEST BOUNDED;2062',
  '22222222;BETA TEST BOUNDED;2062',
  '33333333;GAMMA TEST BOUNDED;2062',
];
const rows1 = [
  '44444444;DELTA TEST BOUNDED;2062',
  '55555555;EPSILON TEST BOUNDED;2062',
  '66666666;ZETA TEST BOUNDED;2062',
];
const csv0 = resolve(ROOT, 'EMPRECSV0.csv');
const csv1 = resolve(ROOT, 'EMPRECSV1.csv');
writeFileSync(csv0, `${rows0.join('\n')}\n`, 'latin1');
writeFileSync(csv1, `${rows1.join('\n')}\n`, 'latin1');
psCompress(csv0, resolve(ROOT, 'cnpj-1.zip'));
psCompress(csv1, resolve(ROOT, 'cnpj-2.zip'));

writeFileSync(
  PROGRESS,
  `${JSON.stringify(
    {
      version: 4,
      product: 'cnpj',
      month: 'test',
      dbPath: DB,
      completed: [],
      currentIndex: 0,
      queue: [
        { name: 'Test0.zip', url: null },
        { name: 'Test1.zip', url: null },
      ],
      files: {},
    },
    null,
    2,
  )}\n`,
);

const env = {
  ...process.env,
  CNPJ_DB: DB,
  CNPJ_DOWNLOAD_DIR: ROOT,
  CNPJ_PROGRESS: PROGRESS,
  CNPJ_LOCK: LOCK,
  CNPJ_LOG: LOG,
  CNPJ_SKIP_RESOLVE: '1',
  CNPJ_BATCH_SIZE: '2',
};
const child = spawn(process.execPath, [SUPERVISOR, '--batch-size', '2'], {
  cwd: resolve('.'),
  env,
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
});
let stdout = '';
let stderr = '';
child.stdout.on('data', (chunk) => {
  stdout += chunk;
});
child.stderr.on('data', (chunk) => {
  stderr += chunk;
});
const exit = await new Promise((resolveExit) => {
  const timer = setTimeout(() => {
    child.kill('SIGTERM');
    resolveExit({ code: null, timeout: true });
  }, 60_000);
  child.once('exit', (code, signal) => {
    clearTimeout(timer);
    resolveExit({ code, signal, timeout: false });
  });
});

const state = JSON.parse(readFileSync(PROGRESS, 'utf8'));
const db = new DatabaseSync(DB, { readOnly: true });
const count = db.prepare("SELECT COUNT(*) AS n FROM companies WHERE source = 'cnpj'").get();
db.close();
const receipt0 = state.files?.['Test0.zip']?.lastReceipt;
const receipt1 = state.files?.['Test1.zip']?.lastReceipt;
const result = {
  test: true,
  scope: 'two bounded EMPRECSV ZIPs, separate DB; no production data',
  exit,
  stdout: stdout.trim().slice(-2_000),
  stderr: stderr.trim().slice(-2_000),
  completed: state.completed,
  receipts: [receipt0, receipt1],
  zip0Exists: existsSync(resolve(ROOT, 'cnpj-1.zip')),
  zip1Exists: existsSync(resolve(ROOT, 'cnpj-2.zip')),
  count: count.n,
  supervisor: state.supervisor,
  lockExists: existsSync(LOCK),
};
console.log(JSON.stringify(result, null, 2));
const ok =
  !exit.timeout &&
  exit.code === 0 &&
  state.completed?.includes(0) &&
  state.completed?.includes(1) &&
  receipt0?.sha256 &&
  receipt0?.rowsRead === 3 &&
  receipt0?.archiveRemoved === true &&
  receipt1?.sha256 &&
  receipt1?.rowsRead === 3 &&
  receipt1?.archiveRemoved === true &&
  !result.zip0Exists &&
  !result.zip1Exists &&
  count.n === 6 &&
  !result.lockExists;
process.exit(ok ? 0 : 1);
