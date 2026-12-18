#!/usr/bin/env node
/**
 * ATLAS — croissance du corpus de nouveaux cas d'usage B2B.
 *
 *   node scripts/atlas-cases-grow.mjs                    # ajoute une passe (3200 cas)
 *   node scripts/atlas-cases-grow.mjs --count=1000       # ajoute un lot partiel
 *   node scripts/atlas-cases-grow.mjs --verify           # contrôle le stock
 *
 * Chaque passe ajoute un lot déterministe de situations métier dans
 * `data/atlas/invention/` (un JSONL par passe + index.json). La génération
 * exclut toute situation logique déjà présente dans les 10 000 cas `ATL-*`
 * (clé secteur + type de calcul + zone) et dans les lots précédents (clé
 * secteur + acteur + contrainte déterminante + décision + zone, et problème
 * logique sans la zone). Aucune réponse ni aucun résultat n'est écrit.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  INVENTION_DEFAULT_COUNT,
  INVENTION_DEFAULT_SEED,
  INVENTION_GENERATED_AT,
  INVENTION_VERSION,
  buildInventionCases,
  catalogueDedupKey,
  inventionKey,
  inventionProblemKey,
  validateInventionCase,
} from './atlas-cases-invention.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const INVENTION_DIR_REL = 'data/atlas/invention';
export const CATALOGUE_DIR_REL = 'public/atlas/catalogue-cas';

/** Lit les 10 000 cas existants (index + shards) sans les modifier. */
export async function loadExistingCatalogue(root = ROOT) {
  const dir = path.join(root, CATALOGUE_DIR_REL);
  const index = JSON.parse(await readFile(path.join(dir, 'index.json'), 'utf8'));
  const cases = [];
  for (const shard of index.shards || []) {
    const rows = JSON.parse(await readFile(path.join(dir, shard.file), 'utf8'));
    if (Array.isArray(rows)) cases.push(...rows);
  }
  return { index, cases };
}

/** Lit le stock de nouveaux cas (index + JSONL de chaque passe). */
export async function loadInventionStore(root = ROOT) {
  const dir = path.join(root, INVENTION_DIR_REL);
  let index = null;
  try {
    index = JSON.parse(await readFile(path.join(dir, 'index.json'), 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const cases = [];
  const passes = [];
  for (const entry of index?.passes || []) {
    const text = await readFile(path.join(dir, entry.file), 'utf8');
    const rows = [];
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      rows.push(JSON.parse(line));
    }
    const sha256 = createHash('sha256').update(text).digest('hex');
    const bytes = Buffer.byteLength(text);
    passes.push({ ...entry, rows: rows.length, actualSha256: sha256, actualBytes: bytes });
    cases.push(...rows);
  }
  return { index, cases, passes };
}

function assertPassFile(file) {
  if (!/^cases-pass-\d{2,}\.jsonl$/.test(file)) throw new Error(`Nom de fichier refusé : ${file}`);
  return file;
}

/** Ajoute une passe de `count` cas ; refuse de réécrire une passe existante. */
export async function growInventionPass({
  root = ROOT,
  catalogueRoot = root,
  seed = INVENTION_DEFAULT_SEED,
  pass = null,
  count = INVENTION_DEFAULT_COUNT,
  generatedAt = INVENTION_GENERATED_AT,
} = {}) {
  const catalogue = await loadExistingCatalogue(catalogueRoot);
  const catalogueKeys = new Set(catalogue.cases.map(catalogueDedupKey));
  const store = await loadInventionStore(root);
  const nextPass = pass ?? (store.index?.passes?.length || 0) + 1;
  if (!Number.isInteger(nextPass) || nextPass < 1) throw new Error(`Passe invalide : ${nextPass}`);
  if ((store.index?.passes || []).some((p) => p.pass === nextPass)) {
    throw new Error(`La passe ${nextPass} existe déjà : choisis une nouvelle passe`);
  }
  const existingKeys = new Set();
  const existingProblems = new Set();
  for (const item of store.cases) {
    existingKeys.add(inventionKey(item));
    existingProblems.add(inventionProblemKey(item));
  }
  const startOrdinal = store.cases.length + 1;
  const { cases, stats } = buildInventionCases({
    seed,
    pass: nextPass,
    count,
    existingKeys,
    existingProblems,
    catalogueKeys,
    startOrdinal,
  });
  for (const item of cases) {
    const errors = validateInventionCase(item);
    if (errors.length) throw new Error(`${item.id} : ${errors.join('; ')}`);
  }
  const dir = path.join(root, INVENTION_DIR_REL);
  await mkdir(dir, { recursive: true });
  const file = assertPassFile(`cases-pass-${String(nextPass).padStart(2, '0')}.jsonl`);
  const body = cases.map((item) => JSON.stringify(item)).join('\n') + '\n';
  await writeFile(path.join(dir, file), body);
  const total = store.cases.length + cases.length;
  const index = {
    version: INVENTION_VERSION,
    generatedAt: store.index?.generatedAt || generatedAt,
    generator: 'scripts/atlas-cases-invention.mjs',
    referentielMetier: 'scripts/atlas-cases-metiers.mjs',
    seed,
    total,
    chunking: 'jsonl, un fichier par passe',
    language: 'fr',
    dedup: {
      against: 'situation logique (secteur + acteur + contrainte déterminante + décision + zone), sans zone pour le problème logique, contre les lots précédents, et clé secteur + type de calcul + zone contre les 10 000 cas ATL-*',
      catalogueCases: catalogue.cases.length,
      catalogueKeys: catalogueKeys.size,
      newCases: total,
    },
    languages: ['fr'],
    passes: [
      ...(store.index?.passes || []),
      {
        pass: nextPass,
        seed,
        count: cases.length,
        firstId: cases[0].id,
        lastId: cases[cases.length - 1].id,
        file,
        sha256: createHash('sha256').update(body).digest('hex'),
        bytes: Buffer.byteLength(body),
      },
    ],
  };
  await writeFile(path.join(dir, 'index.json'), JSON.stringify(index, null, 2) + '\n');
  return { index, cases, stats, file, rejectedAgainstCatalogue: stats.rejectedDuplicates };
}

/** Contrôle le stock complet : format, unicité, zéro doublon face aux 10 000. */
export async function verifyInventionStore(root = ROOT, catalogueRoot = root) {
  const errors = [];
  const catalogue = await loadExistingCatalogue(catalogueRoot);
  const catalogueKeys = new Set(catalogue.cases.map(catalogueDedupKey));
  const catalogueIds = new Set(catalogue.cases.map((c) => c.id));
  const store = await loadInventionStore(root);
  if (!store.index) return { ok: false, errors: ['index.json absent'], cases: 0 };
  const ids = new Set();
  const keys = new Set();
  const problems = new Set();
  const demands = new Set();
  const sectors = new Map();
  const types = new Map();
  const countries = new Map();
  const rendus = new Map();
  const difficulties = new Map();
  let duplicateKeys = 0;
  let duplicateProblems = 0;
  let duplicateIds = 0;
  let duplicateDemands = 0;
  let duplicatesCatalogue = 0;
  for (const item of store.cases) {
    const id = item?.id || '(sans id)';
    for (const message of validateInventionCase(item)) errors.push(`${id} : ${message}`);
    if (ids.has(item.id)) { duplicateIds += 1; errors.push(`${id} : id en double`); }
    ids.add(item.id);
    if (catalogueIds.has(item.id)) errors.push(`${id} : id déjà utilisé par le catalogue`);
    const problem = inventionProblemKey(item);
    if (problems.has(problem)) { duplicateProblems += 1; errors.push(`${id} : problème logique en double`); }
    problems.add(problem);
    const key = inventionKey(item);
    if (keys.has(key)) { duplicateKeys += 1; errors.push(`${id} : clé en double`); }
    keys.add(key);
    const demand = String(item.demande || '').trim().toLowerCase();
    if (demands.has(demand)) { duplicateDemands += 1; errors.push(`${id} : demande en double`); }
    demands.add(demand);
    const catKey = catalogueDedupKey(item);
    if (catalogueKeys.has(catKey)) { duplicatesCatalogue += 1; errors.push(`${id} : clé déjà présente dans les 10 000`); }
    sectors.set(item.secteur, (sectors.get(item.secteur) || 0) + 1);
    types.set(item.type_calcul, (types.get(item.type_calcul) || 0) + 1);
    countries.set(item.pays, (countries.get(item.pays) || 0) + 1);
    rendus.set(item.rendu, (rendus.get(item.rendu) || 0) + 1);
    difficulties.set(item.difficulte, (difficulties.get(item.difficulte) || 0) + 1);
  }
  if (Number(store.index.total) !== store.cases.length) errors.push(`index.total=${store.index.total} diffère de ${store.cases.length} cas lus`);
  for (const entry of store.passes) {
    if (entry.count < 1) errors.push(`passe ${entry.pass} : ${entry.count} cas`);
    if (entry.rows !== entry.count) errors.push(`passe ${entry.pass} : ${entry.rows} cas lus pour ${entry.count} annoncés`);
    if (entry.sha256 !== entry.actualSha256) errors.push(`passe ${entry.pass} : SHA-256 de l'index différent du fichier`);
    if (entry.bytes !== entry.actualBytes) errors.push(`passe ${entry.pass} : taille de l'index différente du fichier`);
  }
  return {
    ok: errors.length === 0,
    errors: errors.slice(0, 80),
    cases: store.cases.length,
    passes: store.passes.length,
    perPass: store.passes.map((p) => ({ pass: p.pass, count: p.rows })),
    uniqueIds: ids.size,
    uniqueKeys: keys.size,
    uniqueProblems: problems.size,
    uniqueDemands: demands.size,
    duplicateIds,
    duplicateKeys,
    duplicateProblems,
    duplicateDemands,
    duplicatesCatalogue,
    catalogueCases: catalogue.cases.length,
    language: store.index.language || null,
    sectors: sectors.size,
    types: types.size,
    countries: countries.size,
    rendus: [...rendus.keys()].sort(),
    difficulties: Object.fromEntries([...difficulties.entries()].sort()),
  };
}

function parseArgs(argv) {
  const args = { count: INVENTION_DEFAULT_COUNT, seed: INVENTION_DEFAULT_SEED, pass: null, verify: false };
  for (const raw of argv) {
    if (raw === '--verify') args.verify = true;
    else if (raw.startsWith('--count=')) args.count = Number(raw.slice('--count='.length));
    else if (raw.startsWith('--seed=')) args.seed = raw.slice('--seed='.length);
    else if (raw.startsWith('--pass=')) args.pass = Number(raw.slice('--pass='.length));
    else throw new Error(`Option inconnue : ${raw}`);
  }
  if (!Number.isInteger(args.count) || args.count < 1) throw new Error('--count doit être un entier positif');
  if (args.pass !== null && (!Number.isInteger(args.pass) || args.pass < 1)) throw new Error('--pass doit être un entier positif');
  return args;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const args = parseArgs(process.argv.slice(2));
    if (args.verify) {
      const report = await verifyInventionStore();
      console.log(JSON.stringify(report, null, 2));
      if (!report.ok) process.exitCode = 1;
    } else {
      const { index, stats, file } = await growInventionPass({ seed: args.seed, pass: args.pass, count: args.count });
      console.log(JSON.stringify({ file, pass: index.passes.length, produced: stats.count, total: index.total, rejectedDuplicates: stats.rejectedDuplicates }, null, 2));
    }
  } catch (error) {
    console.error(String(error?.message || error));
    process.exitCode = 1;
  }
}
