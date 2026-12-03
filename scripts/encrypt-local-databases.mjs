#!/usr/bin/env node
import { mkdirSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  decryptDatabaseSnapshot,
  encryptDatabaseSnapshot,
} from '../server/vectors/snapshots.js';
import { dataKeyStatus, resolveDataKey } from '../server/vectors/crypto.js';

function usage() {
  console.log(`Usage:
  node scripts/encrypt-local-databases.mjs backup [--db-dir DIR] [--out-dir DIR]
  node scripts/encrypt-local-databases.mjs restore <fichier.enc> <destination.sqlite>

Variables:
  GEV_DATA_KEY        clé de 32 octets (base64 ou hex), optionnelle
  GEV_DATA_KEY_FILE   fichier de clé, défaut .gev/data.key
  GEV_DB_DIR          dossier source, défaut .gev
  GEV_ENCRYPTED_DB_DIR dossier des snapshots, défaut .gev/encrypted`);
}

const args = process.argv.slice(2);
const command = args.shift() || 'backup';
const options = {};
for (let index = 0; index < args.length; index += 1) {
  const value = args[index];
  if (value === '--db-dir') options.dbDir = args[++index];
  else if (value === '--out-dir') options.outDir = args[++index];
}
const dbDir = path.resolve(options.dbDir || process.env.GEV_DB_DIR || '.gev');
const outDir = path.resolve(
  options.outDir ||
    process.env.GEV_ENCRYPTED_DB_DIR ||
    path.join(dbDir, 'encrypted'),
);

if (command === 'help' || command === '--help') {
  usage();
  process.exit(0);
}

if (command === 'restore') {
  const remaining = args.filter(
    (value) => value !== '--db-dir' && value !== '--out-dir',
  );
  const [source, output] = remaining;
  if (!source || !output) {
    usage();
    process.exit(2);
  }
  const result = decryptDatabaseSnapshot({ source, output });
  console.log(
    JSON.stringify({
      restored: result.output,
      bytes: result.bytes,
      sha256: result.sha256,
    }),
  );
  process.exit(0);
}

if (command !== 'backup') {
  usage();
  process.exit(2);
}

mkdirSync(outDir, { recursive: true, mode: 0o700 });
// Materialize the key before reporting its source: the first snapshot creates
// .gev/data.key on demand, and the header must not claim no key exists.
resolveDataKey();
const keyStatus = dataKeyStatus();
console.log(
  JSON.stringify({
    dbDir,
    outDir,
    keySource: keyStatus.source,
    encrypted: true,
  }),
);
const files = readdirSync(dbDir)
  .filter((name) => name.endsWith('.sqlite'))
  .filter((name) => statSync(path.join(dbDir, name)).isFile())
  .sort();
let total = 0;
for (const name of files) {
  const source = path.join(dbDir, name);
  const output = path.join(outDir, `${name}.enc`);
  const result = encryptDatabaseSnapshot({ source, output });
  total += result.bytes;
  console.log(
    JSON.stringify({
      snapshot: path.relative(dbDir, output),
      bytes: result.bytes,
      sha256: result.sha256,
    }),
  );
}
console.log(JSON.stringify({ snapshots: files.length, plaintextBytes: total }));
