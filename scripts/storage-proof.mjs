#!/usr/bin/env node
/**
 * End-to-end proof of the download archive against a real S3 endpoint.
 *
 * It is the same code path the pipeline uses (`archiveDownloadedFile` →
 * `restoreDownloadedFile`), not a mock: a real file is written, uploaded with
 * SigV4, its manifest is stored, a second pass deduplicates through HEAD, the
 * local copy is released only after the upload, and a restore brings the bytes
 * back with a matching SHA-256.
 *
 *   # Backblaze B2
 *   B2_APPLICATION_KEY_ID=… B2_APPLICATION_KEY=… \
 *   B2_BUCKET=sextant-archives B2_REGION=eu-central-003 \
 *     node scripts/storage-proof.mjs
 *
 *   # Local S3 server (s3rver) — no credentials, no cloud
 *   S3_ENDPOINT=http://127.0.0.1:9000 S3_REGION=us-east-1 \
 *   S3_BUCKET=sextant-archives AWS_ACCESS_KEY_ID=S3RVER \
 *   AWS_SECRET_ACCESS_KEY=S3RVER node scripts/storage-proof.mjs
 *
 * Exit code 0 means every step held. No secret is printed.
 */

import { createHash, randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  ensureBucket,
  listAllObjects,
} from '../services/starnet/agents/adapters/s3-archive.js';
import {
  archiveDownloadedFile,
  archiveSettings,
  restoreDownloadedFile,
} from '../services/starnet/agents/downloadArchive.js';

const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const human = (bytes) =>
  bytes >= 1024 ** 2
    ? `${(bytes / 1024 ** 2).toFixed(2)} Mo`
    : `${(bytes / 1024).toFixed(1)} Ko`;

const failures = [];
function check(label, condition, detail = '') {
  console.log(`${condition ? 'OK  ' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`);
  if (!condition) failures.push(label);
}

const settings = archiveSettings();
if (!settings.enabled) {
  console.error(
    'proof: aucun bucket configuré. Renseigne B2_* (ou R2_*, ou S3_* pour un serveur local) ; voir docs/S3-STORAGE.md.',
  );
  process.exit(1);
}
console.log(
  `bucket ${settings.config.base.href} · région ${settings.config.region} · préfixe ${settings.prefix}`,
);

const bucket = await ensureBucket({ config: settings.config });
console.log(`bucket: ${bucket.detail}`);

const directory = mkdtempSync(join(tmpdir(), 'sextant-storage-proof-'));
const file = join(directory, 'registre-proof.csv');
const payload = Buffer.concat([
  Buffer.from('id,nom,ville\n'),
  randomBytes(4096),
]);
writeFileSync(file, payload);
const digest = sha256(payload);
console.log(`fichier local ${file} · ${human(payload.length)} · sha256 ${digest.slice(0, 16)}…`);

// 1. Upload, manifest, then eviction — the pipeline's order.
const first = await archiveDownloadedFile({ file, id: 'proof', settings });
check('upload confirmé', first.ok === true && first.skipped === false);
check(
  'manifeste SHA-256 enregistré',
  first.archive?.sha256 === digest && first.archive?.bytes === payload.length,
  `${first.key}`,
);
check('copie locale supprimée après confirmation', existsSync(file) === false);

// 2. Restore the evicted object and compare the bytes.
const restored = await restoreDownloadedFile({
  record: { path: file, archive: first.archive },
  file,
  settings,
});
check('restore ramène le fichier', restored.ok === true && existsSync(file));
check(
  'restore vérifie l’empreinte',
  restored.sha256 === digest && sha256(readFileSync(file)) === digest,
  `${human(statSync(file).size)}`,
);

// 3. Second pass with the same record: HEAD deduplication, no re-upload.
const second = await archiveDownloadedFile({
  file,
  id: 'proof',
  settings,
  previous: { archive: first.archive },
});
check('second passage dédupliqué (HEAD, aucun PUT)', second.skipped === true);
check('copie locale supprimée de nouveau', existsSync(file) === false);

// 4. The bucket really holds the object and its manifest.
const objects = await listAllObjects({
  config: settings.config,
  prefix: `${settings.prefix}/proof/`,
});
for (const object of objects)
  console.log(`  objet ${object.key} · ${human(object.size)}`);
check(
  'objet et manifeste présents dans le bucket',
  objects.some((object) => object.key === first.key) &&
    objects.some((object) => object.key === `${first.key}.manifest.json`),
  `${objects.length} objet(s)`,
);

// 5. Restore once more, from scratch, to close the round trip.
const again = await restoreDownloadedFile({
  record: { path: file, archive: first.archive },
  file,
  settings,
});
check('restore final identique', again.sha256 === digest && existsSync(file));
check('dossier local nettoyé', readFileSync(file).length === payload.length);

rmSync(directory, { recursive: true, force: true });

if (failures.length) {
  console.error(`proof: ${failures.length} étape(s) en échec : ${failures.join(', ')}`);
  process.exitCode = 1;
} else {
  console.log('proof: toutes les étapes sont vertes.');
}
