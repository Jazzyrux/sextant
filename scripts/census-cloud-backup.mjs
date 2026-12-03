#!/usr/bin/env node
/**
 * Census cloud backup.
 *
 * Credentials are read from the encrypted admin vault (`.gev/connections.sqlite`)
 * under the `backblaze-b2` provider. They are never accepted from this script's
 * arguments, never written to disk, and never printed.
 *
 *   node scripts/census-cloud-backup.mjs upload --file /tmp/census.sqlite
 *   node scripts/census-cloud-backup.mjs restore --key census/census.sqlite --out /tmp/census-restored.sqlite
 *
 * The upload is multipart, so the 13 GB database never has to fit in memory or
 * in the project directory. Stop the application before uploading a live SQLite
 * file; this script does not create a VACUUM INTO snapshot.
 */

import { createHash } from 'node:crypto';
import {
  closeSync,
  createWriteStream,
  mkdirSync,
  openSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { parseArgs } from 'node:util';
import { signS3Request, s3Url } from '../services/starnet/agents/adapters/s3.js';
import { createConnectionVault } from '../server/security/connectionVault.js';

const PROVIDER = 'backblaze-b2';
const DEFAULT_FILE = '.gev/census.sqlite';
const DEFAULT_PART_SIZE = 64 * 1024 * 1024;
const MIN_PART_SIZE = 5 * 1024 * 1024;
const MAX_PARTS = 10_000;
const REQUIRED_FIELDS = [
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY',
  'AWS_REGION',
  'S3_BUCKET',
  'S3_ENDPOINT',
];

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

function usage() {
  console.log(`Usage:
  node scripts/census-cloud-backup.mjs upload [options]
  node scripts/census-cloud-backup.mjs restore --key <clé> --out <fichier>

Options d'upload :
  --file <fichier>       Base à envoyer (défaut : ${DEFAULT_FILE})
  --key <clé>            Clé objet (défaut : census/census.sqlite)
  --part-size <octets>   Taille des parties (défaut : ${DEFAULT_PART_SIZE})
  --help                 Afficher cette aide

Options de restauration :
  --key <clé>            Clé objet à télécharger (obligatoire)
  --out <fichier>        Destination (obligatoire ; évite d'écraser .gev/census.sqlite)
  --help                 Afficher cette aide

Les identifiants sont lus dans ADMIN · CONNEXIONS → Backblaze B2.
Aucune clé n'est lue depuis les arguments ni depuis l'environnement.
`);
}

function formatBytes(bytes) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} Go`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} Mo`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} Ko`;
  return `${bytes} o`;
}

function cleanError(error) {
  return String(error?.message || error)
    .replace(/\s+/g, ' ')
    .slice(0, 240);
}

function readVaultCredentials() {
  let vault;
  try {
    vault = createConnectionVault();
    const row = vault.read(PROVIDER);
    if (!row) {
      throw new Error(
        'Connecteur Backblaze B2 absent. Configure-le dans ADMIN · CONNEXIONS.',
      );
    }
    const values = row.values || {};
    const missing = REQUIRED_FIELDS.filter((name) => !values[name]);
    if (missing.length) {
      throw new Error(
        `Champs B2 manquants dans le coffre admin : ${missing.join(', ')}.`,
      );
    }
    const base = s3Url(values);
    if (!base) throw new Error('Endpoint/région/bucket B2 invalide dans le coffre.');
    return {
      base,
      region: values.AWS_REGION,
      accessKeyId: values.AWS_ACCESS_KEY_ID,
      secretAccessKey: values.AWS_SECRET_ACCESS_KEY,
    };
  } catch (error) {
    if (
      error?.code === 'VAULT_DECRYPT_FAILED' ||
      error?.code === 'VAULT_KEY_MISSING'
    ) {
      throw new Error(
        'Coffre admin illisible : la clé locale .gev/connections.key a-t-elle changé ?',
      );
    }
    throw error;
  } finally {
    vault?.close();
  }
}

function objectUrl(base, key) {
  const url = new URL(base.href);
  const prefix = url.pathname.replace(/\/+$/, '');
  url.pathname = `${prefix}/${key
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/')}`;
  return url;
}

async function s3Request({
  method,
  url,
  credentials,
  body = null,
  contentType = null,
  extraHeaders = {},
}) {
  const payload = body || Buffer.alloc(0);
  const headers = { ...extraHeaders };
  if (body) {
    headers['content-length'] = String(payload.length);
    if (contentType) headers['content-type'] = contentType;
  }
  const signed = signS3Request({
    method,
    url,
    region: credentials.region,
    accessKeyId: credentials.accessKeyId,
    secretAccessKey: credentials.secretAccessKey,
    payloadHash: sha256(payload),
    extraHeaders: headers,
  });
  const response = await fetch(url, {
    method,
    headers: signed,
    body: body || undefined,
    redirect: 'manual',
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    await response.body?.cancel().catch(() => {});
    throw new Error(
      `S3 ${method} ${response.status}${
        detail ? ` : ${String(detail).replace(/<[^>]+>/g, ' ').slice(0, 180)}` : ''
      }`,
    );
  }
  return response;
}

function readExactly(fd, buffer, offset) {
  let read = 0;
  while (read < buffer.length) {
    const count = readSync(
      fd,
      buffer,
      read,
      buffer.length - read,
      offset + read,
    );
    if (count <= 0) throw new Error('Fichier tronqué pendant la lecture.');
    read += count;
  }
}

function parseUploadId(xml) {
  const match = String(xml).match(
    /<UploadId>([^<]+)<\/UploadId>/i,
  );
  if (!match) throw new Error('Réponse S3 sans UploadId.');
  return match[1];
}

async function putObject({ credentials, key, body, contentType }) {
  const url = objectUrl(credentials.base, key);
  const response = await s3Request({
    method: 'PUT',
    url,
    credentials,
    body,
    contentType,
  });
  await response.body?.cancel().catch(() => {});
}

async function uploadFile({ file, key, credentials, partSize }) {
  const path = resolve(file);
  const info = statSync(path);
  if (!info.isFile() || info.size <= 0)
    throw new Error(`Fichier vide ou introuvable : ${file}`);
  if (info.size > partSize * MAX_PARTS) {
    throw new Error(
      `Fichier trop volumineux pour ${MAX_PARTS} parties ; augmente --part-size.`,
    );
  }

  const totalParts = Math.ceil(info.size / partSize);
  const hash = createHash('sha256');
  const etags = [];
  let uploadId = null;
  let uploaded = 0;
  const fd = openSync(path, 'r');

  try {
    if (totalParts === 1) {
      const buffer = Buffer.allocUnsafe(info.size);
      readExactly(fd, buffer, 0);
      hash.update(buffer);
      await putObject({
        credentials,
        key,
        body: buffer,
        contentType: 'application/octet-stream',
      });
      uploaded = buffer.length;
    } else {
      const createUrl = objectUrl(credentials.base, key);
      createUrl.searchParams.set('uploads', '');
      const created = await s3Request({
        method: 'POST',
        url: createUrl,
        credentials,
      });
      uploadId = parseUploadId(await created.text());

      for (let partNumber = 1; partNumber <= totalParts; partNumber += 1) {
        const offset = (partNumber - 1) * partSize;
        const length = Math.min(partSize, info.size - offset);
        const buffer = Buffer.allocUnsafe(length);
        readExactly(fd, buffer, offset);
        hash.update(buffer);

        const partUrl = objectUrl(credentials.base, key);
        partUrl.searchParams.set('partNumber', String(partNumber));
        partUrl.searchParams.set('uploadId', uploadId);
        const response = await s3Request({
          method: 'PUT',
          url: partUrl,
          credentials,
          body: buffer,
          contentType: 'application/octet-stream',
        });
        await response.body?.cancel().catch(() => {});
        const etag = response.headers.get('etag');
        if (!etag) throw new Error(`Partie ${partNumber} sans ETag.`);
        etags.push({ partNumber, etag });
        uploaded += length;
        console.log(
          `Partie ${partNumber}/${totalParts} · ${formatBytes(uploaded)} / ${formatBytes(info.size)}`,
        );
      }

      const xml = [
        '<CompleteMultipartUpload xmlns="http://s3.amazonaws.com/doc/2006-03-01/">',
        ...etags.map(
          ({ partNumber, etag }) =>
            `<Part><PartNumber>${partNumber}</PartNumber><ETag>${etag}</ETag></Part>`,
        ),
        '</CompleteMultipartUpload>',
      ].join('');
      const completeUrl = objectUrl(credentials.base, key);
      completeUrl.searchParams.set('uploadId', uploadId);
      const completed = await s3Request({
        method: 'POST',
        url: completeUrl,
        credentials,
        body: Buffer.from(xml),
        contentType: 'application/xml',
      });
      await completed.body?.cancel().catch(() => {});
      uploadId = null;
    }
  } catch (error) {
    if (uploadId) {
      const abortUrl = objectUrl(credentials.base, key);
      abortUrl.searchParams.set('uploadId', uploadId);
      await s3Request({
        method: 'DELETE',
        url: abortUrl,
        credentials,
      }).catch(() => {});
    }
    throw error;
  } finally {
    closeSync(fd);
  }

  const digest = hash.digest('hex');
  const manifest = {
    version: 1,
    key,
    size: info.size,
    sha256: digest,
    parts: totalParts,
    uploadedAt: new Date().toISOString(),
    source: basename(path),
  };
  await putObject({
    credentials,
    key: `${key}.manifest.json`,
    body: Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`),
    contentType: 'application/json',
  });
  console.log(`Upload terminé : ${key}`);
  console.log(`Taille : ${formatBytes(info.size)} · SHA-256 : ${digest}`);
}

async function restoreFile({ key, out, credentials }) {
  const url = objectUrl(credentials.base, key);
  const response = await s3Request({ method: 'GET', url, credentials });
  if (!response.body) throw new Error('Réponse S3 vide.');

  const destination = resolve(out);
  mkdirSync(dirname(destination), { recursive: true });
  const temporary = `${destination}.part`;
  const hash = createHash('sha256');
  const hasher = new Transform({
    transform(chunk, _encoding, callback) {
      hash.update(chunk);
      callback(null, chunk);
    },
  });

  try {
    await pipeline(
      Readable.fromWeb(response.body),
      hasher,
      createWriteStream(temporary, { mode: 0o600 }),
    );
    const actual = hash.digest('hex');
    const size = statSync(temporary).size;

    let manifest = null;
    try {
      const manifestResponse = await s3Request({
        method: 'GET',
        url: objectUrl(credentials.base, `${key}.manifest.json`),
        credentials,
      });
      manifest = JSON.parse(await manifestResponse.text());
      await manifestResponse.body?.cancel().catch(() => {});
    } catch {
      // Un manifeste absent ou illisible ne doit pas empêcher une restauration
      // explicite ; on le signale simplement.
    }

    if (manifest && (manifest.sha256 !== actual || manifest.size !== size)) {
      throw new Error(
        `Restauration corrompue : ${formatBytes(size)} reçus, empreinte ${actual.slice(0, 12)}…`,
      );
    }
    renameSync(temporary, destination);
    console.log(`Restauration terminée : ${destination}`);
    console.log(`Taille : ${formatBytes(size)} · SHA-256 : ${actual}`);
    if (manifest) console.log('Manifeste vérifié.');
    else console.log('Manifeste absent : empreinte calculée mais non comparée.');
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0] || 'upload';
  if (command === '--help' || command === '-h' || command === 'help') {
    usage();
    return;
  }

  const parsed = parseArgs({
    args: args.slice(1),
    options: {
      file: { type: 'string' },
      key: { type: 'string' },
      out: { type: 'string' },
      'part-size': { type: 'string' },
      help: { type: 'boolean' },
    },
    allowPositionals: false,
  });
  if (parsed.values.help) {
    usage();
    return;
  }

  const credentials = readVaultCredentials();
  if (command === 'upload') {
    const partSize = parsed.values['part-size']
      ? Number(parsed.values['part-size'])
      : DEFAULT_PART_SIZE;
    if (!Number.isSafeInteger(partSize) || partSize < MIN_PART_SIZE) {
      throw new Error(
        `--part-size doit être un entier >= ${MIN_PART_SIZE} octets.`,
      );
    }
    const file = parsed.values.file || DEFAULT_FILE;
    const key =
      parsed.values.key ||
      `census/${basename(file).replace(/[^A-Za-z0-9._-]/g, '_')}`;
    await uploadFile({ file, key, credentials, partSize });
    return;
  }

  if (command === 'restore') {
    if (!parsed.values.key || !parsed.values.out) {
      throw new Error('restore exige --key et --out.');
    }
    await restoreFile({
      key: parsed.values.key,
      out: parsed.values.out,
      credentials,
    });
    return;
  }

  throw new Error(`Commande inconnue : ${command}. Utilise --help.`);
}

try {
  await main();
} catch (error) {
  console.error(`Erreur : ${cleanError(error)}`);
  process.exitCode = 1;
}
