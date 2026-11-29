#!/usr/bin/env node
import { hashPassword } from '../server/security/publicAccess.js';

/**
 * Read the password from stdin, never from argv: argv is visible in the process
 * table and often in shell history. The output is a scrypt hash suitable for
 * GEV_AUTH_PASSWORD_HASH, not the password itself.
 */

function usage() {
  console.error(
    'Usage: printf %s "$PASSWORD" | node scripts/hash-public-password.mjs',
  );
}

let input = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) input += chunk;
const password = input.replace(/\r?\n$/, '');
if (!password) {
  usage();
  process.exitCode = 2;
} else {
  process.stdout.write(`${hashPassword(password)}\n`);
}
