#!/usr/bin/env node
/**
 * Écrit le relevé de l'offre dans `public/data/offre.json`.
 *
 * Un site publié est statique : `/api/billing/plans` y rend la page elle-même,
 * et le panneau Offre restait vide. Ce script lit la table des plans
 * (`server/billing/plans.js`, celle que le produit applique) et écrit ce que la
 * route aurait rendu. Le fichier est versionné et `npm run build` le régénère :
 * le panneau lit un relevé, jamais une route.
 *
 * Le fichier n'est réécrit que si son contenu change, donc un build ne salit
 * pas l'arbre de travail.
 *
 * Usage :
 *   node scripts/export-offre-snapshot.mjs           # écrit public/data/offre.json
 *   node scripts/export-offre-snapshot.mjs --check   # compare, sans écrire
 *   node scripts/export-offre-snapshot.mjs <fichier> # écrit ailleurs
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planCatalog } from '../server/billing/plans.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const check = args.includes('--check');
const output = resolve(
  root,
  args.find((arg) => !arg.startsWith('--')) || 'public/data/offre.json',
);

/** Ce que la route `/api/billing/plans` rend, sans rien du serveur. */
export function offerSnapshot() {
  return { source: 'server/billing/plans.js', plans: planCatalog() };
}

const text = `${JSON.stringify(offerSnapshot(), null, 2)}\n`;

async function current() {
  try {
    return await readFile(output, 'utf8');
  } catch {
    return null;
  }
}

const previous = await current();

if (check) {
  if (previous !== text) {
    console.error(`${output} n'est pas à jour : lancez npm run offre:snapshot`);
    process.exit(1);
  }
  console.log(`${output} est à jour`);
  process.exit(0);
}

if (previous === text) {
  console.log(`${output} est déjà à jour`);
  process.exit(0);
}

await mkdir(dirname(output), { recursive: true });
await writeFile(output, text);
console.log(`${output} écrit (${planCatalog().length} plans)`);
