#!/usr/bin/env node
/**
 * Cloud archive for the files the agents are forced to download.
 *
 * `.gev/directories/<id>/` holds the registers (hundreds of megabytes, rate
 * limited portals) and `D:/sextant-hub/world/` holds the world buffers. A local
 * disk is the wrong place to scale that, so this CLI mirrors those files to an
 * S3-compatible bucket (Cloudflare R2 by default) and can restore them.
 *
 *   node scripts/cloud-archive.mjs push .gev/directories --prefix directories
 *   node scripts/cloud-archive.mjs ls --prefix directories
 *   node scripts/cloud-archive.mjs pull --key directories/brreg/enheter.csv.gz --out .gev/directories/brreg/enheter.csv.gz
 *   node scripts/cloud-archive.mjs du
 *
 * Credentials come from the encrypted admin vault only (ADMIN · CONNEXIONS),
 * never from an argument or a printed line. The archive writes a
 * `<clé>.manifest.json` beside every object, with its size and SHA-256, and a
 * `pull` refuses an object whose digest does not match.
 */

import { readdirSync, statSync } from 'node:fs';
import { basename, join, relative, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';

import {
  DEFAULT_PART_SIZE,
  archiveConfig,
  getObjectFile,
  listAllObjects,
  putObjectFile,
} from '../services/starnet/agents/adapters/s3-archive.js';
import { createConnectionVault } from '../server/security/connectionVault.js';

const PROVIDERS = {
  'cloudflare-r2': [
    'R2_ACCOUNT_ID',
    'R2_ACCESS_KEY_ID',
    'R2_SECRET_ACCESS_KEY',
    'R2_BUCKET',
  ],
  'backblaze-b2': [
    'AWS_ACCESS_KEY_ID',
    'AWS_SECRET_ACCESS_KEY',
    'AWS_REGION',
    'S3_BUCKET',
    'S3_ENDPOINT',
  ],
  'amazon-s3': [
    'AWS_ACCESS_KEY_ID',
    'AWS_SECRET_ACCESS_KEY',
    'AWS_REGION',
    'S3_BUCKET',
  ],
};

const DEFAULT_PROVIDER = 'cloudflare-r2';
const DEFAULT_PREFIX = 'archives';

function usage() {
  console.log(`Usage :
  node scripts/cloud-archive.mjs push <fichier|dossier> [options]
  node scripts/cloud-archive.mjs pull --key <clé> --out <fichier>
  node scripts/cloud-archive.mjs ls [--prefix <préfixe>]
  node scripts/cloud-archive.mjs du [--prefix <préfixe>]

Options :
  --prefix <préfixe>   Préfixe d'objet (défaut : ${DEFAULT_PREFIX})
  --key <clé>          Clé exacte d'un fichier unique (push) ou à lire (pull)
  --out <fichier>      Destination locale d'un pull (obligatoire)
  --part-size <octets> Taille des parties multipart (défaut : ${DEFAULT_PART_SIZE})
  --provider <id>      ${Object.keys(PROVIDERS).join(' | ')} (défaut : ${DEFAULT_PROVIDER})
  --help               Afficher cette aide

Les identifiants sont lus dans le coffre chiffré (ADMIN · CONNEXIONS).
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

function readConfig(provider) {
  let vault;
  try {
    vault = createConnectionVault();
    const row = vault.read(provider);
    if (!row) {
      throw new Error(
        `Connecteur ${provider} absent. Configure-le dans ADMIN · CONNEXIONS.`,
      );
    }
    const values = row.values || {};
    const missing = (PROVIDERS[provider] || []).filter((name) => !values[name]);
    if (missing.length) {
      throw new Error(
        `Champs manquants dans le coffre (${provider}) : ${missing.join(', ')}.`,
      );
    }
    const config = archiveConfig(values);
    if (!config)
      throw new Error('Endpoint, région ou bucket invalide dans le coffre.');
    return config;
  } catch (error) {
    if (
      error?.code === 'VAULT_DECRYPT_FAILED' ||
      error?.code === 'VAULT_KEY_MISSING'
    ) {
      throw new Error(
        'Coffre illisible : la clé locale .gev/connections.key a-t-elle changé ?',
      );
    }
    throw error;
  } finally {
    vault?.close();
  }
}

/** Every regular file below a directory, in stable path order. */
function walk(root) {
  const info = statSync(root);
  if (info.isFile()) return [root];
  if (!info.isDirectory()) throw new Error(`Chemin ignoré : ${root}`);
  const files = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const absolute = join(root, entry.name);
    if (entry.isDirectory()) files.push(...walk(absolute));
    else if (entry.isFile()) files.push(absolute);
  }
  return files.sort();
}

function objectKey(prefix, root, file) {
  const rootInfo = statSync(root);
  const relativePath = rootInfo.isFile()
    ? basename(file)
    : relative(root, file).split(sep).join('/');
  return `${prefix}/${relativePath}`;
}

async function push(paths, values) {
  const config = readConfig(values.provider);
  const prefix = (values.prefix || DEFAULT_PREFIX).replace(/^\/+|\/+$/g, '');
  let files = 0;
  let bytes = 0;
  for (const target of paths) {
    const root = resolve(target);
    for (const file of walk(root)) {
      if (file.endsWith('.part')) continue;
      const key = values.key ? values.key : objectKey(prefix, root, file);
      const info = statSync(file);
      const manifest = await putObjectFile({
        config,
        key,
        file,
        partSize: values.partSize,
        onProgress: ({ part, parts, uploaded, total }) => {
          if (parts > 1 && part < parts) {
            console.log(
              `  ${key} · partie ${part}/${parts} · ${formatBytes(uploaded)} / ${formatBytes(total)}`,
            );
          }
        },
      });
      files += 1;
      bytes += info.size;
      console.log(
        `${key} · ${formatBytes(info.size)} · sha256 ${manifest.sha256.slice(0, 12)}…`,
      );
    }
  }
  console.log(`${files} objet(s) déposé(s) · ${formatBytes(bytes)}.`);
}

async function pull(values) {
  if (!values.key || !values.out) {
    throw new Error('pull exige --key et --out.');
  }
  const config = readConfig(values.provider);
  const destination = resolve(values.out);
  const result = await getObjectFile({
    config,
    key: values.key,
    file: destination,
  });
  console.log(`Restauration terminée : ${destination}`);
  console.log(
    `Taille : ${formatBytes(result.size)} · SHA-256 : ${result.sha256}${
      result.verified ? ' · manifeste vérifié' : ' · manifeste absent'
    }`,
  );
}

async function inventory(values, { totalsOnly }) {
  const config = readConfig(values.provider);
  const objects = await listAllObjects({
    config,
    prefix: (values.prefix || '').replace(/^\/+/, ''),
  });
  const payload = objects.filter(
    (object) => !object.key.endsWith('.manifest.json'),
  );
  const bytes = payload.reduce((sum, object) => sum + object.size, 0);
  if (!totalsOnly) {
    for (const object of payload) {
      console.log(`${object.key} · ${formatBytes(object.size)}`);
    }
  }
  console.log(
    `${payload.length} objet(s) · ${formatBytes(bytes)} · préfixe « ${values.prefix || ''} »`,
  );
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0] || 'help';
  if (['help', '--help', '-h'].includes(command)) {
    usage();
    return;
  }

  const parsed = parseArgs({
    args: args.slice(1),
    options: {
      prefix: { type: 'string' },
      key: { type: 'string' },
      out: { type: 'string' },
      'part-size': { type: 'string' },
      provider: { type: 'string', default: DEFAULT_PROVIDER },
      help: { type: 'boolean' },
    },
    allowPositionals: true,
  });
  if (parsed.values.help) {
    usage();
    return;
  }
  if (!PROVIDERS[parsed.values.provider]) {
    throw new Error(`Fournisseur inconnu : ${parsed.values.provider}.`);
  }
  const partSize = parsed.values['part-size']
    ? Number(parsed.values['part-size'])
    : DEFAULT_PART_SIZE;
  const values = { ...parsed.values, partSize };

  if (command === 'push') {
    if (!parsed.positionals.length) throw new Error('push exige un chemin.');
    await push(parsed.positionals, values);
    return;
  }
  if (command === 'pull') {
    await pull(values);
    return;
  }
  if (command === 'ls') {
    await inventory(values, { totalsOnly: false });
    return;
  }
  if (command === 'du') {
    await inventory(values, { totalsOnly: true });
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
