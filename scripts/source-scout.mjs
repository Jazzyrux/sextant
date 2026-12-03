#!/usr/bin/env node
/**
 * Run the source scout once, or keep it asking on a schedule.
 *
 *   node scripts/source-scout.mjs --probe
 *   node scripts/source-scout.mjs --watch --interval-min 360
 *
 * The state is written to `.gev/discovery/scout-state.json`; the readable
 * candidate queue is `.gev/discovery/candidates.md`. This is metadata discovery:
 * it does not download a file or accept a licence on the operator's behalf.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  runSourceScout,
  scoutStatePath,
} from '../services/starnet/agents/sourceScout.js';

const { values } = parseArgs({
  options: {
    watch: { type: 'boolean', default: false },
    probe: { type: 'boolean', default: true },
    'interval-min': { type: 'string', default: '360' },
    'probe-limit': { type: 'string', default: '10' },
    out: { type: 'string', default: '.gev/discovery' },
  },
});

const outDir = resolve(values.out);
mkdirSync(outDir, { recursive: true });
const intervalMs = Math.max(15, Number(values['interval-min']) || 360) * 60_000;

function writeReport(state) {
  const lines = [
    '# File de veille des sources',
    '',
    `Passage : ${state.lastRunAt} · ${state.candidates.length} candidats · ${state.newCandidates} nouveaux · ${state.errors.length} erreurs.`,
    '',
    'Aucun candidat n’est promu automatiquement : la licence et l’accès se vérifient avant d’entrer dans le catalogue.',
    '',
  ];
  for (const candidate of state.candidates) {
    lines.push(
      `## ${candidate.title}`,
      '',
      `- Portail : ${candidate.portalLabel}`,
      `- Licence déclarée : ${candidate.licence || 'non déclarée'}`,
      `- Organisation : ${candidate.organization || 'n/c'}`,
      `- Page : ${candidate.url}`,
      `- Sonde : ${candidate.probe ? `${candidate.probe.ok ? 'OK' : 'échec'} ${candidate.probe.status || ''}` : 'non lancée'}`,
      '',
    );
    for (const resource of candidate.resources.slice(0, 3))
      lines.push(`  - ${resource.format || '?'} — ${resource.url}`);
    lines.push('');
  }
  writeFileSync(
    resolve(outDir, 'scout-candidates.md'),
    `${lines.join('\n')}\n`,
  );
}

async function once() {
  const { state } = await runSourceScout({
    probe: values.probe,
    probeLimit: Number(values['probe-limit']) || 10,
    stateFile: scoutStatePath(),
  });
  writeReport(state);
  console.log(
    `scout: ${state.candidates.length} candidats · ${state.newCandidates} nouveaux · ${state.errors.length} erreurs`,
  );
  return state;
}

if (!values.watch) {
  await once();
} else {
  let stopped = false;
  const stop = () => {
    stopped = true;
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  while (!stopped) {
    try {
      const state = await once();
      state.nextRunAt = new Date(Date.now() + intervalMs).toISOString();
      writeFileSync(scoutStatePath(), `${JSON.stringify(state, null, 2)}\n`);
    } catch (error) {
      console.error(`scout: ${error.message}`);
    }
    if (stopped) break;
    console.log(
      `scout: prochain passage dans ${Math.round(intervalMs / 60_000)} min`,
    );
    await new Promise((resolvePromise) =>
      setTimeout(resolvePromise, intervalMs),
    );
  }
}
