/**
 * The thread of a faction's cell.
 *
 * A country's crew is an Ultron, eight roles and JARVIS's hands. Until now the
 * only trace of what they told each other was the last line each role left in
 * its own state: one sentence, overwritten, not attributable. This module keeps
 * the conversation: who spoke, to whom, about which role, what was said and
 * when — appended to `.gev/factions/<CC>/thread.ndjson`.
 *
 * Rules this file enforces:
 *
 *   1. an append-only file per country: a message is never rewritten, so the
 *      screen can show a real order of events;
 *   2. no fabricated line: every message is written by the code that actually
 *      settled a role or queued a hand, with its own result or error;
 *   3. bounded: the file is trimmed to the last `MAX_LINES` messages, and the
 *      reader caps what it returns, so a 24/7 cell does not grow without end.
 */

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

export const MAX_LINES = 400;
export const MAX_TEXT = 400;
// Past this size the file is read back and cut to its last MAX_LINES messages.
// One message is at most MAX_TEXT plus its fields, so a trimmed thread always
// lands under the bound and the next append does not re-read it.
const MAX_BYTES = MAX_LINES * (MAX_TEXT + 80);

/** Where a country's thread lives, next to its faction state. */
export function threadPath(country, root = process.env.GEV_FACTION_DIR || '.gev/factions') {
  const code = String(country || '')
    .toUpperCase()
    .slice(0, 2);
  if (!/^[A-Z]{2}$/.test(code))
    throw new TypeError('threadPath needs a two-letter country');
  return join(root, code, 'thread.ndjson');
}

/**
 * One message:
 *   from  who speaks (`ultron`, a role id, `jarvis`, `main`)
 *   to    who is addressed (`role:<id>`, `ultron`, `cell`)
 *   kind  `settle` | `decide` | `hand` | `note`
 */
export function appendThread(
  country,
  { from, to = 'ultron', kind = 'settle', role = null, status = null, text = '' } = {},
  { root, now = Date.now() } = {},
) {
  const line = JSON.stringify({
    at: now,
    from: String(from || 'ultron'),
    to: String(to || 'ultron'),
    kind: String(kind || 'note'),
    role: role ? String(role) : null,
    status: status || null,
    text: String(text == null ? '' : text).slice(0, MAX_TEXT),
  });
  try {
    const file = threadPath(country, root);
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, `${line}\n`, 'utf8');
    // Its size is one syscall; reading it back to count lines is not. A thread
    // only pays for a trim once it has actually grown past the bound.
    if (statSync(file).size > MAX_BYTES) trimThread(file);
    return JSON.parse(line);
  } catch {
    // A full disk must not fail a faction pass: the thread is a trace, the
    // state file is the truth.
    return null;
  }
}

function trimThread(file) {
  try {
    const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean);
    if (lines.length <= MAX_LINES) return;
    writeFileSync(file, `${lines.slice(-MAX_LINES).join('\n')}\n`, 'utf8');
  } catch {
    // Nothing to trim.
  }
}

/** The last `limit` messages, oldest first, as they were written. */export function readThread(country, { root, limit = 80 } = {}) {
  const file = threadPath(country, root);
  if (!existsSync(file)) return [];
  let lines = [];
  try {
    lines = readFileSync(file, 'utf8').split('\n').filter(Boolean);
  } catch {
    return [];
  }
  const wanted = Math.max(1, Math.min(Number(limit) || 80, MAX_LINES));
  return lines
    .slice(-wanted)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}
