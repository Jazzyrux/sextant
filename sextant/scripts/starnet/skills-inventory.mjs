#!/usr/bin/env node
/**
 * Inventaire réel de la bibliothèque de skills de StarNet (F3).
 *
 * Lit `.agents/skills` et rien d'autre. Si la bibliothèque est absente, la
 * commande échoue : un compte vide ne doit jamais passer pour un compte juste.
 */
import { DEFAULT_SKILLS_DIR, inventorySkills, summarise } from '../../services/starnet/runtime/skillsIndex.js';

const dir = process.argv[2] ?? DEFAULT_SKILLS_DIR;
const inventory = inventorySkills(dir);

if (!inventory.present) {
  console.error(`inventaire : ${dir} absent — aucun compte ne peut être établi`);
  process.exit(1);
}

const summary = summarise(inventory.skills);
console.log(`bibliothèque            ${dir}`);
console.log(`dossiers                ${inventory.entries}`);
console.log(`skills indexables       ${inventory.indexable}`);
console.log(`dossiers illisibles     ${inventory.unreadable}`);
console.log(`incidents               ${summary.byKind.incident}`);
console.log(`thématiques             ${summary.byKind.thematic}`);
console.log(`familles de signature   ${summary.families}`);
console.log(`collisions              ${summary.collisions.length}`);
for (const collision of summary.collisions) {
  console.log(`  · ${collision.signature} × ${collision.count} : ${collision.names.join(', ')}`);
}
