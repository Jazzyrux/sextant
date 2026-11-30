#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  hashPassword,
  resolvePublicAccessConfig,
  verifyPassword,
} from '../server/security/publicAccess.js';

import { mimeMessage } from '../server/security/mailMessage.js';

// Le client SMTP vit dans le clone externe `starnet-harness/` (docs/STARNET.md).
// Il n'est chargé que si le transport SMTP est réellement demandé : le transport
// fichier, lui, ne dépend de rien d'autre que de ce dépôt.
function loadSmtpClient() {
  const require = createRequire(import.meta.url);
  try {
    return require('../starnet-harness/sidecar/mcp/smtp-client.js').sendMail;
  } catch (error) {
    throw new Error(
      `Transport SMTP indisponible : le clone starnet-harness/ est absent (docs/STARNET.md:110). ${error.message}`,
    );
  }
}

const SCRIPT = fileURLToPath(import.meta.url);
const HASH_KEY = 'GEV_AUTH_PASSWORD_HASH';
const MIN_PASSWORD_LENGTH = 12;
const BARE_ADDRESS = /^[^\s<>()@,;]+@[^\s<>()@,;]+\.[^\s<>()@,;]+$/;
const ENV_KEYS = [
  'GEV_PUBLIC_ACCESS',
  'GEV_AUTH_USER',
  HASH_KEY,
  'GEV_PUBLIC_ORIGIN',
  'GEV_TRUST_PROXY_TLS',
  'HOST',
  'GEV_TLS_CERT_FILE',
  'GEV_TLS_KEY_FILE',
];
const runState = {
  passwordChanged: false,
  notificationSent: false,
  verified: false,
};

function usage() {
  return [
    'Usage: printf \'%s\\n%s\\n\' "$CURRENT" "$NEW" | npm run public:change-password -- [options]',
    '',
    'Options:',
    '  --env-file <path>     Fichier .env à modifier (défaut : .env)',
    '  --capture-dir <path>  Écrit le message et ses métadonnées dans ce répertoire, sans SMTP',
    '  --help                Affiche cette aide',
    '',
    'Les mots de passe sont lus sur stdin, jamais dans argv. Le premier est',
    'l’actuel, le second le nouveau (12 caractères minimum, sans retour ligne).',
  ].join('\n');
}

function parseArgs(argv) {
  const options = {
    envFile: '.env',
    captureDir: null,
    verifyOnly: false,
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--env-file') {
      const value = argv[++index];
      if (!value) throw new Error('--env-file attend un chemin.');
      options.envFile = value;
    } else if (arg === '--capture-dir') {
      const value = argv[++index];
      if (!value) throw new Error('--capture-dir attend un chemin.');
      options.captureDir = value;
    } else if (arg === '--verify-only') {
      options.verifyOnly = true;
    } else if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else {
      throw new Error(`Option inconnue : ${arg}`);
    }
  }
  return options;
}

async function readStdin() {
  let input = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) input += chunk;
  return input;
}

function stdinLines(input, count) {
  const lines = input.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  if (lines.length !== count)
    throw new Error(`Attendu ${count} lignes sur stdin, reçu ${lines.length}.`);
  return lines;
}

function unquoteEnvValue(raw) {
  const value = String(raw || '').trim();
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    return value
      .slice(1, -1)
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, '\r')
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\');
  }
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'"))
    return value.slice(1, -1);
  const comment = value.search(/\s+#/);
  return (comment >= 0 ? value.slice(0, comment) : value).trim();
}

function parseEnvText(text) {
  const values = {};
  for (const line of String(text).split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(
      line,
    );
    if (match) values[match[1]] = unquoteEnvValue(match[2]);
  }
  return values;
}

function hashLineIndex(lines) {
  const indexes = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (/^\s*(?:export\s+)?GEV_AUTH_PASSWORD_HASH\s*=/.test(lines[index]))
      indexes.push(index);
  }
  if (indexes.length !== 1)
    throw new Error(
      `Le fichier doit contenir exactement une ligne ${HASH_KEY} (${indexes.length} trouvée(s)).`,
    );
  return indexes[0];
}

function hashFromLine(line) {
  const raw = line.replace(/^\s*(?:export\s+)?GEV_AUTH_PASSWORD_HASH\s*=/, '');
  return unquoteEnvValue(raw);
}

function envWithFile(text) {
  return { ...process.env, ...parseEnvText(text) };
}

function writeAtomic(target, text, mode) {
  const temporary = join(
    dirname(target),
    `.${basename(target)}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`,
  );
  try {
    writeFileSync(temporary, text, { encoding: 'utf8', mode: mode || 0o600 });
    chmodSync(temporary, mode || 0o600);
    renameSync(temporary, target);
  } finally {
    rmSync(temporary, { force: true });
  }
}

function verifyInFreshProcess(envFile, password, previousPassword) {
  const env = { ...process.env };
  for (const key of ENV_KEYS) delete env[key];
  const result = spawnSync(
    process.execPath,
    [`--env-file=${envFile}`, SCRIPT, '--verify-only'],
    {
      input: `${password}\n${previousPassword}\n`,
      encoding: 'utf8',
      env,
      timeout: 30_000,
      windowsHide: true,
    },
  );
  if (result.error) throw result.error;
  const output = String(result.stdout || '')
    .trim()
    .split(/\r?\n/)
    .at(-1);
  let parsed;
  try {
    parsed = JSON.parse(output);
  } catch {
    throw new Error(
      `Le processus de vérification n’a pas répondu lisiblement (code ${result.status}). ${
        String(result.stderr || '')
          .trim()
          .split(/\r?\n/)
          .at(-1) || ''
      }`.trim(),
    );
  }
  if (
    result.status !== 0 ||
    !parsed.verified ||
    parsed.previousRejected === false
  )
    throw new Error(
      'Le nouveau hash n’est pas vérifiable dans un processus neuf.',
    );
  return parsed;
}

function assertBareAddress(value, field) {
  if (!value || !BARE_ADDRESS.test(value))
    throw new Error(`${field} doit être une adresse e-mail simple.`);
}

function notificationSettings(env, captureDir) {
  const to = String(env.GEV_PASSWORD_NOTIFY_TO || '').trim();
  const from = String(
    env.GEV_PASSWORD_NOTIFY_FROM || env.GEV_SMTP_USER || '',
  ).trim();
  assertBareAddress(to, 'GEV_PASSWORD_NOTIFY_TO');
  assertBareAddress(from, 'GEV_PASSWORD_NOTIFY_FROM (ou GEV_SMTP_USER)');
  if (captureDir) {
    const directory = resolve(captureDir);
    // Create the local sink before the write: an unwritable capture path must
    // fail before the operator's hash changes, not after it.
    mkdirSync(directory, { recursive: true });
    return { transport: 'file', from, to, directory };
  }

  const host = String(env.GEV_SMTP_HOST || 'smtp.gmail.com').trim();
  const port = Number(env.GEV_SMTP_PORT || 465);
  const user = String(env.GEV_SMTP_USER || '').trim();
  const pass = String(env.GEV_SMTP_PASS || '');
  if (!host) throw new Error('GEV_SMTP_HOST est vide.');
  if (!Number.isInteger(port) || port < 1 || port > 65_535)
    throw new Error('GEV_SMTP_PORT doit être un port TCP valide.');
  if (!user || !pass)
    throw new Error(
      'GEV_SMTP_USER et GEV_SMTP_PASS sont requis pour envoyer la notification (ou utilisez --capture-dir pour une preuve locale).',
    );
  return { transport: 'smtp', from, to, host, port, user, pass };
}

function notificationMessage({ from, to, user, now }) {
  const date = now.toUTCString();
  const subject = '[Sextant] Mot de passe d’accès modifié';
  const body = [
    'Bonjour,',
    '',
    `Le mot de passe d’accès propriétaire Sextant a été modifié le ${now.toISOString()} (${date}).`,
    `Identifiant concerné : ${user || 'owner'}.`,
    '',
    'Si vous êtes à l’origine de ce changement, aucune action n’est nécessaire.',
    'Sinon, restaurez immédiatement l’ancien hash GEV_AUTH_PASSWORD_HASH et redémarrez le serveur.',
    '',
    '— Sextant',
  ].join('\r\n');
  const raw = Buffer.from(
    mimeMessage({
      from: `Sextant <${from}>`,
      to: [to],
      subject,
      date,
      body,
    }),
    'base64url',
  );
  return { date, subject, body, raw };
}

async function deliverNotification(settings, message, now) {
  if (settings.transport === 'file') {
    mkdirSync(settings.directory, { recursive: true });
    const stamp = now.toISOString().replace(/[:.]/g, '-');
    const emlPath = join(settings.directory, `${stamp}.eml`);
    const jsonPath = join(settings.directory, `${stamp}.json`);
    const record = {
      transport: 'file',
      capturedAt: now.toISOString(),
      envelopeFrom: settings.from,
      envelopeTo: settings.to,
      subject: message.subject,
      date: message.date,
      body: message.body,
      emlPath,
      jsonPath,
      bytes: message.raw.length,
    };
    writeFileSync(emlPath, message.raw, { mode: 0o600 });
    writeFileSync(jsonPath, `${JSON.stringify(record, null, 2)}\n`, {
      mode: 0o600,
    });
    return record;
  }

  const sendMail = loadSmtpClient();
  const result = await sendMail({
    host: settings.host,
    port: settings.port,
    user: settings.user,
    pass: settings.pass,
    from: settings.from,
    recipients: [settings.to],
    data: message.raw,
  });
  return {
    transport: 'smtp',
    capturedAt: now.toISOString(),
    envelopeFrom: settings.from,
    envelopeTo: settings.to,
    accepted: result.accepted,
    subject: message.subject,
    date: message.date,
    response: result.response,
  };
}

async function verifyOnly() {
  const [password, previousPassword] = stdinLines(await readStdin(), 2);
  const hash = String(process.env[HASH_KEY] || '').trim();
  const config = resolvePublicAccessConfig(process.env);
  const result = {
    verified: verifyPassword(password, hash),
    previousRejected: previousPassword
      ? !verifyPassword(previousPassword, hash)
      : null,
    publicAccessEnabled: config.enabled,
  };
  if (!result.verified || result.previousRejected === false || !config.enabled)
    process.exitCode = 1;
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(`${usage()}\n`);
    return;
  }
  if (options.verifyOnly) {
    await verifyOnly();
    return;
  }

  const [currentPassword, newPassword] = stdinLines(await readStdin(), 2);
  if (!currentPassword) throw new Error('Le mot de passe actuel est vide.');
  if (newPassword.length < MIN_PASSWORD_LENGTH)
    throw new Error(
      `Le nouveau mot de passe doit faire au moins ${MIN_PASSWORD_LENGTH} caractères.`,
    );
  if (newPassword === currentPassword)
    throw new Error('Le nouveau mot de passe doit être différent de l’actuel.');

  const target = resolve(options.envFile);
  const originalText = readFileSync(target, 'utf8');
  const originalMode = statSync(target).mode & 0o777;
  const lines = originalText.split(/\r?\n/);
  const lineIndex = hashLineIndex(lines);
  const currentHash = hashFromLine(lines[lineIndex]);
  if (!verifyPassword(currentPassword, currentHash))
    throw new Error('Mot de passe actuel refusé ; rien n’a été modifié.');

  // Resolve the gate and the notification settings before touching the file:
  // a configuration mistake must not leave the operator with changed
  // credentials, an invalid gate or no mail.
  const beforeEnv = envWithFile(originalText);
  const beforeConfig = resolvePublicAccessConfig(beforeEnv);
  if (!beforeConfig.enabled)
    throw new Error(
      'GEV_PUBLIC_ACCESS n’est pas actif ; refuse de changer un hash que le gate ne lit pas.',
    );
  notificationSettings(beforeEnv, options.captureDir);

  const now = new Date();
  const newHash = hashPassword(newPassword);
  const replacement = `${lines[lineIndex].match(/^\s*(?:export\s+)?/)[0]}${HASH_KEY}=${newHash}`;
  const nextLines = [...lines];
  nextLines[lineIndex] = replacement;
  const nextText = nextLines.join(
    originalText.includes('\r\n') ? '\r\n' : '\n',
  );

  try {
    writeAtomic(target, nextText, originalMode);
    runState.passwordChanged = true;

    const reloadedText = readFileSync(target, 'utf8');
    const reloadedEnv = envWithFile(reloadedText);
    const config = resolvePublicAccessConfig(reloadedEnv);
    if (!config.enabled)
      throw new Error(
        'GEV_PUBLIC_ACCESS n’est pas actif ; impossible de vérifier le gate après écriture.',
      );
    if (!verifyPassword(newPassword, reloadedEnv[HASH_KEY]))
      throw new Error(
        'Le nouveau hash relu ne vérifie pas le nouveau mot de passe.',
      );
    if (verifyPassword(currentPassword, reloadedEnv[HASH_KEY]))
      throw new Error('L’ancien mot de passe vérifie encore après écriture.');
    const fresh = verifyInFreshProcess(target, newPassword, currentPassword);
    runState.verified = true;

    const settings = notificationSettings(reloadedEnv, options.captureDir);
    const message = notificationMessage({
      from: settings.from,
      to: settings.to,
      user: reloadedEnv.GEV_AUTH_USER,
      now,
    });
    const notification = await deliverNotification(settings, message, now);
    runState.notificationSent = true;

    const receipt = {
      ok: true,
      envFile: target,
      passwordChanged: true,
      verified: {
        direct: true,
        freshProcess: fresh.verified,
        previousPasswordRejected: fresh.previousRejected,
        publicAccessEnabled: fresh.publicAccessEnabled,
      },
      notification: { ok: true, ...notification },
      generatedAt: now.toISOString(),
    };
    process.stdout.write(`${JSON.stringify(receipt, null, 2)}\n`);
  } catch (error) {
    // A write that cannot be reloaded must not leave the operator locked out
    // with a hash the running verification cannot read. A notification failure
    // happens after verification and does NOT undo the password change.
    if (runState.passwordChanged && !runState.verified) {
      try {
        writeAtomic(target, originalText, originalMode);
        runState.passwordChanged = false;
      } catch (rollbackError) {
        error.message += `; rollback impossible : ${rollbackError.message}`;
      }
    }
    throw error;
  }
}

try {
  await main();
} catch (error) {
  process.stderr.write(
    `${JSON.stringify(
      {
        ok: false,
        error: String(error?.message || error),
        passwordChanged: runState.passwordChanged,
        notificationSent: runState.notificationSent,
        hint: 'Aucun secret n’est inclus dans ce reçu. Si passwordChanged vaut false, le hash a été laissé intact ou restauré.',
      },
      null,
      2,
    )}\n`,
  );
  process.exitCode = 1;
}
