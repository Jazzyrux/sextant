/**
 * Harness adapters.
 *
 * The scheduler knows *when* a team may work and *how many* runs it may have.
 * It does not know whether the work is a Node CLI, a local HTTP harness, or an
 * in-process function: those are three small adapters with one contract,
 * `runHarness() -> {output, data}` or a thrown error.
 *
 * No shell is involved in the command adapter. Arguments are an array, the
 * prompt is either one rendered argument or stdin, and the environment is an
 * explicit object. That is what lets one runtime host Freebuff, Codex, Claude
 * Code, the StarNet CLI or a project script without a per-tool integration.
 */

import { spawn } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const MAX_CAPTURE = 24_000;
const TAIL = 8_000;

function renderString(value, vars) {
  return String(value ?? '').replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_match, key) =>
    vars[key] === null || vars[key] === undefined ? '' : String(vars[key]),
  );
}

function renderDeep(value, vars) {
  if (typeof value === 'string') return renderString(value, vars);
  if (Array.isArray(value)) return value.map((entry) => renderDeep(entry, vars));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, renderDeep(entry, vars)]),
    );
  }
  return value;
}

function renderArgs(args, vars) {
  const rendered = (Array.isArray(args) ? args : []).map((arg) => ({
    raw: String(arg),
    value: renderString(arg, vars),
  }));
  // A lone placeholder that resolves to nothing is removed instead of leaving
  // an empty argument where a flag value should be.
  return rendered
    .filter((arg) => !(arg.raw.trim().startsWith('{{') && arg.value === ''))
    .map((arg) => arg.value);
}

function tail(text, size = TAIL) {
  const value = String(text || '');
  return value.length > size ? `…${value.slice(-size)}` : value;
}

function varsFor({ job, run, harness }) {
  const payload = job?.payload && typeof job.payload === 'object' ? job.payload : {};
  return {
    ...payload,
    prompt: payload.prompt ?? job?.kind ?? '',
    jobId: job?.id ?? '',
    runId: run?.id ?? '',
    teamId: job?.team_id ?? '',
    kind: job?.kind ?? 'run',
    harnessId: harness?.id ?? '',
  };
}

function commandEnv(config, vars) {
  const extra = renderDeep(config.env && typeof config.env === 'object' ? config.env : {}, vars);
  const env = { ...process.env };
  for (const [key, value] of Object.entries(extra)) {
    if (value === null || value === undefined) continue;
    env[String(key)] = String(value);
  }
  return env;
}

function killTree(child) {
  try {
    child.kill();
  } catch {
    // already gone
  }
  const timer = setTimeout(() => {
    try {
      child.kill('SIGKILL');
    } catch {
      // already gone
    }
  }, 2000);
  timer.unref?.();
}

/** Spawn one process and wait for its exit; output is always tailed. */
export function runCommand({ harness, job, run, root = process.cwd(), signal }) {
  const config = harness?.config && typeof harness.config === 'object' ? harness.config : {};
  const vars = varsFor({ job, run, harness });
  const command = renderString(config.command, vars);
  if (!command) throw new Error('Command harness has no command');
  const args = renderArgs(config.args, vars);
  const cwd = config.cwd ? path.resolve(root, renderString(config.cwd, vars)) : root;
  const timeoutMs = Math.max(1000, Number(config.timeoutMs) || 300_000);
  const prompt = String(vars.prompt || '');
  const promptInArgs = (Array.isArray(config.args) ? config.args : []).some((arg) =>
    String(arg).includes('{{prompt}}'),
  );
  const useStdin = config.stdin !== false && prompt && !promptInArgs;

  return new Promise((resolve, reject) => {
    const started = Date.now();
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;
    const child = spawn(command, args, {
      cwd,
      env: commandEnv(config, vars),
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: false,
    });

    const finish = (error, code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener?.('abort', onAbort);
      const output = tail(`${stdout}${stderr}`.trim());
      if (error) {
        const failure = new Error(
          timedOut
            ? `Harness timeout after ${timeoutMs} ms`
            : `Harness exited with code ${code ?? 'null'}: ${tail(stderr || stdout, 1200)}`,
        );
        failure.output = output;
        failure.exitCode = code ?? null;
        failure.timedOut = timedOut;
        return reject(failure);
      }
      resolve({
        output,
        exitCode: code ?? 0,
        ms: Date.now() - started,
        data: { stdout: tail(stdout), stderr: tail(stderr) },
      });
    };

    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
    }, timeoutMs);
    const onAbort = () => {
      timedOut = false;
      killTree(child);
    };
    signal?.addEventListener?.('abort', onAbort, { once: true });

    child.stdout.on('data', (chunk) => {
      stdout = `${stdout}${chunk}`.slice(-MAX_CAPTURE);
    });
    child.stderr.on('data', (chunk) => {
      stderr = `${stderr}${chunk}`.slice(-MAX_CAPTURE);
    });
    child.on('error', (error) => finish(error, null));
    child.on('close', (code) => finish(null, code));

    if (useStdin) child.stdin.end(prompt);
    else child.stdin.end();
  });
}

/** POST one payload to an HTTP harness (StarNet 8787, a provider, an agent). */
export async function runHttp({ harness, job, run, signal }) {
  const config = harness?.config && typeof harness.config === 'object' ? harness.config : {};
  const vars = varsFor({ job, run, harness });
  const url = renderString(config.url, vars);
  if (!url) throw new Error('HTTP harness has no url');
  const headers = {
    'content-type': 'application/json',
    ...renderDeep(config.headers && typeof config.headers === 'object' ? config.headers : {}, vars),
  };
  if (config.tokenEnv) {
    const token = process.env[String(config.tokenEnv)];
    if (token) headers.authorization = `Bearer ${token}`;
  }
  const body = config.body
    ? renderDeep(config.body, vars)
    : { prompt: vars.prompt, agentId: vars.agentId ?? undefined };
  const timeoutMs = Math.max(1000, Number(config.timeoutMs) || 300_000);
  const timer = AbortSignal.timeout(timeoutMs);
  const composed = signal ? AbortSignal.any([signal, timer]) : timer;
  const started = Date.now();
  const response = await fetch(url, {
    method: String(config.method || 'POST').toUpperCase(),
    headers,
    body: JSON.stringify(body),
    signal: composed,
  });
  const text = await response.text();
  if (!response.ok) {
    const failure = new Error(`HTTP harness ${response.status}: ${tail(text, 1200)}`);
    failure.output = tail(text);
    failure.status = response.status;
    throw failure;
  }
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  return { output: tail(text), data, ms: Date.now() - started };
}

/** Call a project module. Used for the pipeline step and small local jobs. */
export async function runBuiltin({ harness, job, run, root = process.cwd(), signal }) {
  const config = harness?.config && typeof harness.config === 'object' ? harness.config : {};
  const vars = varsFor({ job, run, harness });
  const modulePath = config.module ? path.resolve(root, renderString(config.module, vars)) : '';
  if (!modulePath) throw new Error('Builtin harness has no module');
  const exported = String(config.export || 'run');
  const module = await import(pathToFileURL(modulePath).href);
  const handler = module[exported];
  if (typeof handler !== 'function')
    throw new Error(`Builtin ${modulePath} has no exported ${exported}()`);
  const result = await handler({
    job,
    run,
    harness,
    root,
    payload: job?.payload || {},
    vars,
    signal,
  });
  if (typeof result === 'string') return { output: tail(result), data: result };
  return { output: tail(JSON.stringify(result ?? null)), data: result ?? null };
}

/** One contract for every adapter. */
export async function runHarness({ harness, job, run, root = process.cwd(), signal }) {
  const kind = harness?.kind || 'command';
  if (kind === 'command') return runCommand({ harness, job, run, root, signal });
  if (kind === 'http') return runHttp({ harness, job, run, signal });
  if (kind === 'builtin') return runBuiltin({ harness, job, run, root, signal });
  throw new Error(`Unknown harness kind: ${kind}`);
}
