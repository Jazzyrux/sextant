import { existsSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const ALLOCATION_TEST_FILES = Object.freeze([
  'src/data/focusAllocations.test.mjs',
  'src/overlays/worldOverlayAllocation.test.mjs',
]);

/** Whether this runtime matches a supported major the allocation budgets are calibrated on. */
export function isCalibratedAllocationRuntime(version = process.versions.node) {
  const major = Number.parseInt(String(version).split('.')[0], 10);
  return major === 24 || major === 26;
}

/** Require a runtime on which allocation budgets are calibrated. */
export function assertCalibratedAllocationRuntime(
  version = process.versions.node,
) {
  if (!isCalibratedAllocationRuntime(version)) {
    throw new Error(
      `Allocation budgets require calibrated Node 24 or 26; received ${version}`,
    );
  }
  return version;
}

/**
 * Directories this runner searches for `*.test.{mjs,cjs}`, in stable order.
 *
 * `server/` belongs here because provider modules own tests of their own: a
 * suite placed beside the module it covers must run, and CI's unit-test job runs
 * `npm test`, so a directory missing from this list is a suite that never runs
 * there. `unitTestRunner.test.mjs` asserts the list covers every `*.test.{mjs,cjs}`
 * outside dependencies, build output and dot-directories, so adding a tree
 * without adding it here fails.
 */
export const UNIT_TEST_ROOTS = Object.freeze([
  'src',
  'server',
  'services',
  'mcp',
  'tests',
]);

/** Discover repository unit tests in stable path order. */
export function discoverUnitTestFiles(root = process.cwd()) {
  const files = [];
  const visit = (directory) => {
    // A tree without one of the roots is a valid tree (a fixture repository, a
    // partial checkout): it contributes no test instead of throwing ENOENT and
    // taking the whole run down.
    if (!existsSync(directory)) return;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(absolute);
      else if (entry.isFile() && /\.test\.[cm]js$/.test(entry.name)) {
        files.push(path.relative(root, absolute).split(path.sep).join('/'));
      }
    }
  };
  for (const testRoot of UNIT_TEST_ROOTS) visit(path.join(root, testRoot));
  return files.sort();
}

/** Partition ordinary parallel tests from the two GC-bracketed probes. */
export function buildUnitTestPlan(files) {
  const known = new Set(files);
  const missingAllocationTests = ALLOCATION_TEST_FILES.filter(
    (file) => !known.has(file),
  );
  if (missingAllocationTests.length) {
    throw new Error(
      `Missing allocation microbenchmarks: ${missingAllocationTests.join(', ')}`,
    );
  }
  const allocationSet = new Set(ALLOCATION_TEST_FILES);
  return {
    parallel: files.filter((file) => !allocationSet.has(file)).sort(),
    serializedAllocations: [...ALLOCATION_TEST_FILES],
  };
}

/** Build the isolated Node invocation for one GC-bracketed allocation probe. */
export function allocationTestArgs(file) {
  if (!ALLOCATION_TEST_FILES.includes(file)) {
    throw new Error(`Not an allocation microbenchmark: ${file}`);
  }
  return ['--expose-gc', '--test', '--test-concurrency=1', '--test-force-exit', file];
}

/** Node flags every unit-test process receives. */
export const UNIT_TEST_NODE_FLAGS = Object.freeze([
  // Single-file components compile on import.
  '--import=./build/registerVue.js',
]);

/**
 * Windows caps a single command line at ~32k characters, and a mature repository
 * names more test files than that: passing the whole plan to one child process
 * fails with `ENAMETOOLONG` before any test runs. The suite is therefore split
 * into batches, each a complete `node --test` invocation.
 */
export const UNIT_TEST_BATCH = 40;

export function chunkUnitTests(files, size = UNIT_TEST_BATCH) {
  if (!Number.isInteger(size) || size < 1)
    throw new Error(`Invalid unit-test batch size: ${size}`);
  const batches = [];
  for (let index = 0; index < files.length; index += size)
    batches.push(files.slice(index, index + size));
  return batches;
}

/** The counts one `node --test` process printed, read back for the summary. */
function countsOf(output) {
  const totals = { tests: 0, pass: 0, fail: 0, skipped: 0, todo: 0 };
  for (const match of String(output).matchAll(
    /^\u2139 (tests|pass|fail|skipped|todo) (\d+)/gm,
  )) {
    totals[match[1]] += Number(match[2]);
  }
  return totals;
}

function runTests(args) {
  // Piped rather than inherited so the batch's own counts can be summarised;
  // the output is written back verbatim, so nothing is hidden from the reader.
  const result = spawnSync(
    process.execPath,
    [...UNIT_TEST_NODE_FLAGS, ...args],
    {
      cwd: process.cwd(),
      encoding: 'utf8',
      env: process.env,
      // A batch that reports many failures prints its whole tail; the default 1 MiB
      // pipe killed the run with ENOBUFS instead of showing the failures.
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  if (result.error) throw result.error;
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  process.stdout.write(output);
  return { status: result.status ?? 1, output };
}

export function runUnitTests() {
  const plan = buildUnitTestPlan(discoverUnitTestFiles());
  const batches = chunkUnitTests(plan.parallel);
  // Every batch runs, even after a red one: stopping at the first failure hides
  // the state of the rest of the suite, and a fix in the first batch then costs
  // a second full run to discover what the tail was saying. The exit code still
  // reports the failure.
  const totals = { tests: 0, pass: 0, fail: 0, skipped: 0, todo: 0 };
  let failedBatches = 0;
  batches.forEach((batch, index) => {
    const { status, output } = runTests(['--test', ...batch]);
    const counts = countsOf(output);
    for (const key of Object.keys(totals)) totals[key] += counts[key];
    if (status !== 0) failedBatches += 1;
    console.log(
      `[unit] lot ${index + 1}/${batches.length} exit=${status} tests ${counts.tests}` +
        ` pass ${counts.pass} fail ${counts.fail} skipped ${counts.skipped} todo ${counts.todo}`,
    );
  });
  const report = () => {
    console.log(
      `[unit] total tests ${totals.tests} pass ${totals.pass} fail ${totals.fail}` +
        ` skipped ${totals.skipped} todo ${totals.todo}` +
        ` — ${failedBatches}/${batches.length} lot(s) en échec`,
    );
    return failedBatches ? 1 : 0;
  };

  // The GC-bracketed budgets are calibrated on every supported Node major.
  // Unsupported runtimes may still run ordinary tests, so uncalibrated runtimes skip the
  // probes with a warning. Set GEV_REQUIRE_ALLOCATION_GATE=1 (pinned CI /
  // release batteries) to make an uncalibrated runtime a hard failure.
  if (!isCalibratedAllocationRuntime()) {
    if (process.env.GEV_REQUIRE_ALLOCATION_GATE === '1') {
      assertCalibratedAllocationRuntime();
    }
    console.warn(
      `[unit] SKIPPED ${ALLOCATION_TEST_FILES.length} allocation microbenchmarks: ` +
        `budgets are calibrated for Node 24 and 26, running ${process.versions.node}. ` +
        'Run under Node 24 or 26 (or set GEV_REQUIRE_ALLOCATION_GATE=1 to fail instead).',
    );
    return report();
  }
  for (const file of plan.serializedAllocations) {
    const { status } = runTests(allocationTestArgs(file));
    if (status !== 0) failedBatches += 1;
  }
  return report();
}

const invokedPath = process.argv[1]
  ? pathToFileURL(path.resolve(process.argv[1])).href
  : '';
if (import.meta.url === invokedPath) process.exitCode = runUnitTests();
