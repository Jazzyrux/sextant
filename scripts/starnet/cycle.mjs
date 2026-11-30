#!/usr/bin/env node
/**
 * Cycle d'évolution de StarNet — le plan de contrôle des agents et des skills.
 *
 *   npm run starnet:cycle                # lit docs/DATASET-COVERAGE.md, écrit skills + mémoire
 *   npm run starnet:cycle -- --dry-run   # mêmes portes, aucune écriture (CI)
 *
 * Ce script ne touche aucune donnée métier : il lit un rapport produit par le
 * pipeline et écrit dans la mémoire du plan de contrôle (`.gev/starnet/`).
 */
import {
  DEFAULT_MEMORY_PATH,
  SharedMemory,
} from '../../services/starnet/runtime/sharedMemory.js';
import { signalsFromCoverage } from '../../services/starnet/runtime/coverageSignal.js';
import { runCycle } from '../../services/starnet/runtime/evolutionLoop.js';
import { inventorySkills, summarise } from '../../services/starnet/runtime/skillsIndex.js';

const dryRun = process.argv.includes('--dry-run');
const reportPath = 'docs/DATASET-COVERAGE.md';
const skillsDir = '.agents/skills';

const signals = signalsFromCoverage({ path: reportPath });
const before = inventorySkills(skillsDir);

const memory = dryRun ? new SharedMemory(':memory:') : new SharedMemory(DEFAULT_MEMORY_PATH);
memory.registerAgent('collector', 'lit la couverture produite par le pipeline');
memory.registerAgent('librarian', 'indexe la bibliothèque réellement présente');
memory.registerAgent('evolver', 'propose, passe les trois portes, journalise');

// La bibliothèque existante entre dans la mémoire avant toute proposition :
// sans cela la porte de nouveauté ne verrait pas les 228 skills déjà écrits.
for (const skill of before.skills) {
  memory.remember({
    scope: 'skills',
    key: skill.name,
    value: { path: skill.path, kind: skill.kind, signature: skill.signature },
    source: skill.path,
    agent: 'librarian',
  });
}

const decisions = runCycle({ memory, skillsDir, signals, agent: 'evolver', write: !dryRun });

const after = inventorySkills(skillsDir);
const summary = summarise(after.skills);
const line = (label, value) => console.log(`${label.padEnd(34)} ${value}`);

console.log('STARNET — cycle d’évolution');
console.log('='.repeat(64));
line('signal lu', `${reportPath} — ${signals.length} source(s) en défaut`);
line('mémoire', dryRun ? ':memory: (à blanc, aucune écriture)' : DEFAULT_MEMORY_PATH);
line('skills indexés', `${before.indexable} (incident ${before.skills.filter((s) => s.kind === 'incident').length}, thématique ${before.skills.filter((s) => s.kind === 'thematic').length})`);
line('décisions', decisions.length);
for (const decision of decisions) {
  const suffix = decision.reason ? ` — ${decision.reason}` : ` (v${decision.version})`;
  console.log(`  · ${decision.decision.padEnd(9)} ${decision.name}${suffix}`);
}
line('skills après', `${summary.total} (incident ${summary.byKind.incident}, thématique ${summary.byKind.thematic})`);
line('familles de signature', summary.families);
line('collisions', summary.collisions.length);
line('mémoire (faits)', JSON.stringify(memory.stats()));

console.log('\nJournal (6 derniers événements) :');
for (const event of memory.events(6)) {
  console.log(`  ${event.at}  ${event.kind.padEnd(18)} ${event.agent.padEnd(9)} ${event.payload}`);
}
memory.close();
