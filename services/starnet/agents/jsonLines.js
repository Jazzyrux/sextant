/**
 * A JSONL file read line by line.
 *
 * The traces, the datasets, the production ratings and the terrain queue are
 * all written one JSON record per line. A file that is still being appended to
 * can end on a half-written line, and a hand-edited line can be malformed: both
 * are skipped, and the count returned is the count that can be used.
 *
 * A missing file is an empty list, never an error: the caller decides whether
 * nothing yet is a normal state.
 */

import { existsSync, readFileSync } from 'node:fs';

export function readJsonLines(file) {
  if (!existsSync(file)) return [];
  const records = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      records.push(JSON.parse(line));
    } catch {
      // A malformed or truncated line is skipped; the next write repairs it.
    }
  }
  return records;
}
