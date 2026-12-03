/**
 * Repairing a faction role that never succeeds.
 *
 * The night shift used to look at a blocked role and write a sentence about it.
 * A role blocked on `fetch failed`, on a ZIP it could not open or on an MCP
 * server that answered nothing stayed blocked forever, and the same failure was
 * rediscovered by hand every time. Nothing learned, nothing improved.
 *
 * What this module does, and what it refuses:
 *
 *  - it reads the failure **as it was written** (`lastError`), never a guess
 *    about the country. The same text produces the same signature, so the same
 *    repair is not attempted twice in an hour;
 *  - it names a family of failure (transport, archive, MCP, format, access) and
 *    the module of this repository that owns that capability. A family is a
 *    mechanic, not a country: France failing on a download and Brazil failing
 *    on a download are one family;
 *  - it proves the capability before blaming it: the module is imported for
 *    real in a child process, and the skill records what that import said. If
 *    the module does not load, that is the finding;
 *  - an access failure (a key, a licence, a password) is not repaired here. It
 *    is named as needing a human, because pretending otherwise is how a blocked
 *    country stays blocked while the log says "repair attempted".
 *
 * The lesson is written as a SKILL.md and amended at every attempt: the file
 * grows a dated journal of what was tried and what came back, which is the only
 * way a later pass can avoid repeating a dead end.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const REPAIR_VERSION = 1;
/** One repair per signature per six hours: a download storm repairs nothing. */
export const REPAIR_COOLDOWN_MS = 6 * 3_600_000;
/** Three attempts on the same signature, then it is named as a dead end. */
export const REPAIR_MAX_ATTEMPTS = 3;

export const REPAIR_LEDGER = () =>
  process.env.GEV_STEWARD_REPAIRS || '.gev/steward/repairs.json';

/**
 * The families of failure, matched on the message the role wrote. Order matters
 * only for messages that carry two families: an archive that asks for a
 * password is an access problem, not a deflate problem.
 */
const FAMILIES = Object.freeze([
  {
    id: 'acces',
    module: null,
    pattern:
      /401|403|demande un mot de passe|chiffr|token|clé|api key|licence|licen[cs]|robots|plafond|quota|authentification|auth requise/i,
  },
  {
    id: 'reseau',
    module: 'services/starnet/agents/fetchPublic.js',
    pattern:
      /fetch failed|econn|etimedout|enotfound|eai_again|socket|tls|certificat|certificate|timeout|timed out|http (?:429|5\d\d)|net::/i,
  },
  {
    id: 'archive',
    module: 'services/starnet/agents/zipArchive.js',
    pattern:
      /zip|archive|répertoire central|central directory|membre|inflate|unzip|tronqu|truncat|crc|décompression|compression \d/i,
  },
  {
    id: 'mcp',
    module: 'services/starnet/agents/mcpClient.js',
    pattern: /mcp|json-?rpc|outil\(s\)|aucun outil|session/i,
  },
  {
    id: 'format',
    module: 'services/starnet/agents/censusImporters.js',
    pattern: /csv|délimiteur|colonne|encodage|utf-?8|json|parse|syntax|schéma|schema/i,
  },
]);

/** The mechanic each family needs, in one line. Never about a country. */
const MECHANIC = Object.freeze({
  reseau:
    'rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.',
  archive:
    'lire l’archive avec `zipArchive.js` : `unzip` n’est pas installé par défaut sous Windows, donc une décompression qui échoue n’est pas un registre muet.',
  mcp:
    'ouvrir une session avec `mcpClient.js` et lister ses outils : un serveur MCP muet, ou sans outil de données, n’est pas une source vide.',
  format:
    'passer par `censusImporters.js` : délimiteur, encodage et colonnes y sont lus, pas devinés.',
  acces:
    'aucune réparation mécanique : il faut une clé, une licence ou une décision humaine. Le rôle reste bloqué, et c’est la vérité.',
});

/**
 * A stable short name for a failure. Digits, urls and identifiers are removed,
 * so `HTTP 503 on https://x/1` and `HTTP 502 on https://y/2` are one signature
 * while two different messages stay two.
 */
export function signatureOf(reason) {
  return String(reason ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/https?:\/\/\S+/g, 'url')
    .replace(/\b[0-9a-f]{8,}\b/g, 'id')
    .replace(/\d+/g, 'n')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 52);
}

/** What failed, which module owns it, and whether a human is needed. */
export function diagnose(reason) {
  const text = String(reason ?? '').trim();
  const signature = signatureOf(text);
  if (!signature) return null;
  const family = FAMILIES.find((entry) => entry.pattern.test(text)) || null;
  if (!family)
    return {
      signature,
      family: null,
      module: null,
      mechanic: null,
      repairable: false,
      needsHuman: true,
    };
  return {
    signature,
    family: family.id,
    module: family.module,
    mechanic: MECHANIC[family.id],
    repairable: family.id !== 'acces',
    needsHuman: family.id === 'acces',
  };
}

export function emptyRepairLedger() {
  return { version: REPAIR_VERSION, signatures: {} };
}

export function readRepairLedger(file = REPAIR_LEDGER()) {
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    if (!raw || typeof raw !== 'object') return emptyRepairLedger();
    return {
      version: REPAIR_VERSION,
      signatures:
        raw.signatures && typeof raw.signatures === 'object' ? raw.signatures : {},
    };
  } catch {
    return emptyRepairLedger();
  }
}

/** How many times this signature was already repaired, and when last. */
export function repairsOf(ledger, signature) {
  const entry = ledger?.signatures?.[signature];
  const attempts = Array.isArray(entry?.attempts) ? entry.attempts : [];
  return {
    attempts: attempts.length,
    lastAt: Number(entry?.lastAt) || 0,
    exhausted: attempts.length >= REPAIR_MAX_ATTEMPTS,
    family: entry?.family || null,
    module: entry?.module || null,
  };
}

/**
 * Record one attempt. The ledger is the memory of the shift: without it, the
 * same blocked role is "repaired" at every pass and nothing ever escalates.
 */
export function recordRepair(
  file,
  { signature, family = null, module = null, country, factionRole, ok, detail = null },
  { now = Date.now() } = {},
) {
  const ledger = readRepairLedger(file);
  const entry = ledger.signatures[signature] || {
    signature,
    family,
    module,
    attempts: [],
    lastAt: 0,
  };
  entry.family = family || entry.family || null;
  entry.module = module || entry.module || null;
  entry.attempts = [
    ...entry.attempts,
    { at: now, country, role: factionRole, ok: Boolean(ok), detail },
  ].slice(-REPAIR_MAX_ATTEMPTS);
  entry.lastAt = now;
  ledger.signatures[signature] = entry;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(ledger, null, 2)}\n`, 'utf8');
  return { ...repairsOf(ledger, signature), entry };
}

/**
 * The skill body, written from what was measured: the role, its message, its
 * signature, the module that owns the capability and the result of loading it.
 * Nothing here is a promise about a country.
 */
export function repairSkillBody({
  country,
  factionRole,
  reason,
  diagnosis,
  probe = null,
  attempt = 1,
}) {
  const lines = [
    `# Réparer ${diagnosis.family || 'un échec inconnu'} — ${factionRole} de ${country}`,
    '',
    `Écrit par le quart de nuit le ${new Date().toISOString().slice(0, 16).replace('T', ' ')}.`,
    '',
    '## Ce qui a été observé',
    '',
    `- rôle : \`${factionRole}\` de la faction \`${country}\``,
    `- message écrit par le rôle : « ${String(reason).slice(0, 240)} »`,
    `- signature : \`${diagnosis.signature}\``,
    `- tentative : ${attempt}`,
    '',
    '## La capacité existe-t-elle ?',
    '',
    diagnosis.module
      ? probe?.ok
        ? `\`${diagnosis.module}\` se charge pour de vrai : ${probe.exports} export(s). L’échec ne vient donc pas d’un module absent.`
        : `\`${diagnosis.module}\` ne se charge pas : ${String(probe?.error || 'aucune sortie').slice(0, 200)}. C’est le premier défaut à corriger.`
      : 'Famille d’accès : aucun module du dépôt ne peut lever cette erreur.',
    '',
    '## Le geste',
    '',
    diagnosis.mechanic || MECHANIC.acces,
    '',
    '## Comment savoir que c’est réparé',
    '',
    `Relancer la faction \`${country}\` et relire \`${factionRole}\`. Tant que le message contient « ${String(reason).slice(0, 80)} », ce n’est pas réparé, quel que soit le nombre d’essais.`,
    '',
    '## Journal des tentatives',
    '',
  ];
  const verdict = probe
    ? probe.ok
      ? 'capacité chargée, rôle remis au travail'
      : `capacité en échec (${String(probe.error || 'sans message').slice(0, 120)})`
    : 'pas de capacité à sonder, rôle laissé au blocage';
  lines.push(
    `- ${new Date().toISOString().slice(0, 16).replace('T', ' ')} — ${verdict}`,
    '',
  );
  return lines.join('\n');
}

