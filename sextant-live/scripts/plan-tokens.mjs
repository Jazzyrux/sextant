#!/usr/bin/env node
/**
 * Propose les jetons de `LAYER_STATE_REGISTRY` pour les nouvelles couches.
 *
 *   node sextant-live/scripts/plan-tokens.mjs
 *   node sextant-live/scripts/plan-tokens.mjs --existing 4,a,p --limit 5
 *
 * Sans `--existing`, la liste est celle publiée dans `main` au 2026-12-02
 * (`src/data/layerState.js`). Relancer `node scripts/next-layer-state-token.mjs`
 * dans le dépôt avant de fusionner : le registre peut avoir avancé.
 */
import { parseArgs } from 'node:util';
import { planTokens, renderRegistryEntries } from '../src/tokens.mjs';
import { loadRegistry, readyToWire } from '../src/registry.mjs';

const PUBLISHED_TOKENS = [
  '4', 'a', 'p', 'h', 'z', 'c', '8', '2', 'f', '3',
  'd', 'w', 'm', 'g', 'i', 'r', '02', '1', 'x', '5',
  's', '0', 'u', 't', 'y', 'l', 'v', 'o', '9', 'k',
];

const { values } = parseArgs({
  options: { existing: { type: 'string' }, limit: { type: 'string', default: '50' } },
});
const existing = values.existing ? values.existing.split(',').map((token) => token.trim()) : PUBLISHED_TOKENS;
const limit = Math.max(1, Number(values.limit) || 50);

const candidates = readyToWire(loadRegistry())
  .filter((entry) => entry.origin === 'new')
  .slice(0, limit)
  .map((entry) => entry.id);

const plan = planTokens(existing, candidates);
console.log(`${plan.length} jetons proposés (${existing.length} déjà pris)\n`);
console.log(renderRegistryEntries(plan));
