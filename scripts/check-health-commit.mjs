#!/usr/bin/env node
/**
 * Refuse un `/health` qui ne nomme pas le commit attendu.
 *
 *   node scripts/check-health-commit.mjs <fichier.json> [--commit <sha>]
 *
 * Le commit attendu est `--commit`, sinon `GIT_SHA`. `/health` rend les sept
 * premiers caractères du commit (`services/web/repositories/commit.mjs`) : un
 * préfixe de sept caractères ou plus est accepté, un autre commit ne l'est pas.
 */
import { readFileSync } from 'node:fs';

const argv = process.argv.slice(2);
const file = argv.find((value) => !value.startsWith('--'));
const at = argv.indexOf('--commit');
const expected = String(at >= 0 ? argv[at + 1] : process.env.GIT_SHA || '').trim();

function refuse(reason) {
  console.error(`REFUS : ${reason}`);
  process.exit(1);
}

if (!expected || expected === 'unknown') refuse('commit attendu absent (GIT_SHA vide ou `unknown`)');
if (!file) refuse('aucun fichier /health donné');

let health;
try {
  health = JSON.parse(readFileSync(file, 'utf8'));
} catch (error) {
  refuse(`/health illisible (${error.message})`);
}

if (health.ok !== true) refuse('/health ne dit pas `ok: true`');
const seen = String(health.commit || '').trim();
if (!seen || seen === 'unknown') refuse('/health ne nomme aucun commit');
if (seen.length < 7) refuse(`/health nomme un commit trop court (${seen})`);
if (!expected.startsWith(seen)) {
  refuse(`/health nomme ${seen}, le commit attendu est ${expected.slice(0, 7)}`);
}
console.log(`OK : /health nomme ${seen}, commit attendu ${expected.slice(0, 7)}`);
