/**
 * Bibliothèque de skills du dépôt.
 *
 * Convention observée dans `.agents/skills` :
 *   `reparer-<découpage administratif>-<message d'erreur>` tronqué à 64 caractères.
 * Les skills thématiques (`apprendre-un-registre`, `brancher-une-source`, …)
 * n'ont pas de suffixe d'erreur et ne doivent jamais expirer.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const MAX_NAME = 64;
export const DEFAULT_SKILLS_DIR = '.agents/skills';

const ERROR_TAIL =
  /-(the-operation-was-aborted.*|fetch-failed.*|und-err-socket.*|econnreset.*|enotfound.*|etimedout.*|http-[a-z0-9-]+.*|terminated.*|cannot-read-properties.*|resolve-[a-z0-9-]+.*)$/;

export function slug(input) {
  return String(input)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function incidentName(subject, error) {
  const raw = `reparer-${slug(subject)}-${slug(error)}`;
  return raw.slice(0, MAX_NAME).replace(/-+$/, '');
}

export function classify(name) {
  return name.startsWith('reparer-') ? 'incident' : 'thematic';
}

/** Deux skills de même signature traitent le même sujet, quelle que soit l'erreur. */
export function signature(name) {
  if (classify(name) === 'thematic') return name;
  return name.replace(ERROR_TAIL, '');
}

export function parseSkill(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!match) throw new Error('SKILL.md sans en-tête frontmatter');
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const pair = /^([a-z_]+):\s*(.+)$/.exec(line.trim());
    if (pair) meta[pair[1]] = pair[2];
  }
  if (!meta.name) throw new Error('SKILL.md sans champ name');
  return {
    name: meta.name,
    description: meta.description ?? '',
    kind: classify(meta.name),
    signature: signature(meta.name),
    body: text.slice(match[0].length).trim(),
  };
}

export function renderSkill({ name, description, body }) {
  return `---\nname: ${name}\ndescription: ${description}\n---\n\n${body.trim()}\n`;
}

/**
 * Inventaire réel : lit les dossiers de skills présents sur disque.
 * Un dossier sans SKILL.md lisible est compté comme `unreadable`, jamais ignoré
 * en silence — sinon le compte serait faux.
 */
export function inventorySkills(dir = DEFAULT_SKILLS_DIR) {
  if (!existsSync(dir)) {
    return { dir, present: false, entries: 0, indexable: 0, unreadable: 0, skills: [] };
  }
  const entries = readdirSync(dir).filter((entry) => {
    try {
      return statSync(join(dir, entry)).isDirectory();
    } catch {
      return false;
    }
  });
  const skills = [];
  let unreadable = 0;
  for (const entry of entries) {
    const file = join(dir, entry, 'SKILL.md');
    if (!existsSync(file)) {
      unreadable += 1;
      continue;
    }
    try {
      skills.push({ ...parseSkill(readFileSync(file, 'utf8')), path: file });
    } catch {
      unreadable += 1;
    }
  }
  return {
    dir,
    present: true,
    entries: entries.length,
    indexable: skills.length,
    unreadable,
    skills,
  };
}

export function summarise(skills) {
  const byKind = { incident: 0, thematic: 0 };
  const bySignature = new Map();
  for (const skill of skills) {
    byKind[skill.kind] += 1;
    const bucket = bySignature.get(skill.signature) ?? [];
    bucket.push(skill.name);
    bySignature.set(skill.signature, bucket);
  }
  const collisions = [...bySignature.entries()]
    .filter(([, names]) => names.length > 1)
    .map(([signature, names]) => ({ signature, count: names.length, names }));
  return { total: skills.length, byKind, families: bySignature.size, collisions };
}
