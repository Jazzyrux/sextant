#!/usr/bin/env node
/**
 * Écrit le relevé du panneau AGENTS dans `public/data/agent-ops.json`.
 *
 * Le panneau sonde huit routes toutes les six secondes : elles lisent le livre
 * local (`.gev/business.sqlite`), absent d'un site publié. Ce qui ne dépend
 * d'aucun livre — le registre des répertoires en masse — est cuit ici, pour que
 * la section montre ses vrais chiffres hors ligne. Le reste est annoncé par une
 * phrase, pas par huit erreurs.
 *
 * Le fichier est versionné, le build le régénère, et `--check` compare.
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bulkCoverage } from '../services/starnet/agents/bulkDirectories.js';
import { ecrireReleve } from './lib/ecrire-releve.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const check = args.includes('--check');
const output = resolve(
  root,
  args.find((arg) => !arg.startsWith('--')) || 'public/data/agent-ops.json',
);

/** Ce que le panneau peut montrer sans serveur : le registre en masse. */
export function agentOpsSnapshot() {
  return {
    source: 'services/starnet/agents/bulkDirectories.js',
    bulk: bulkCoverage(),
  };
}

const result = await ecrireReleve({
  path: output,
  payload: agentOpsSnapshot(),
  check,
  label: output,
});
if (check && !result.upToDate) process.exit(1);
