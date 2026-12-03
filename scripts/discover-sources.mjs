#!/usr/bin/env node
/**
 * Discover company datasets by asking open-data portals, not by guessing URLs.
 *
 *   node scripts/discover-sources.mjs
 *   node scripts/discover-sources.mjs --probe --max-probe 20
 *   node scripts/discover-sources.mjs --json > candidates.json
 *
 * The result is a review queue: `.gev/discovery/candidates.json` and a readable
 * Markdown report. Nothing is promoted into the curated bulk catalogue
 * automatically; a metadata match still has to pass the licence and probe checks.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  CKAN_PORTALS,
  DISCOVERY_TERMS,
  discoverSources,
  probeDiscovered,
} from '../services/starnet/agents/sourceDiscovery.js';

const { values } = parseArgs({
  options: {
    out: { type: 'string', default: '.gev/discovery' },
    probe: { type: 'boolean', default: false },
    'max-probe': { type: 'string', default: '12' },
    json: { type: 'boolean', default: false },
    rows: { type: 'string', default: '10' },
  },
});

const outDir = resolve(values.out);
mkdirSync(outDir, { recursive: true });
const started = Date.now();
const report = await discoverSources({
  portals: CKAN_PORTALS,
  terms: DISCOVERY_TERMS,
  rows: Number(values.rows) || 10,
});

if (values.probe) {
  const max = Math.max(1, Math.min(Number(values['max-probe']) || 12, 50));
  const selected = report.candidates.slice(0, max);
  const probed = [];
  let cursor = 0;
  const worker = async () => {
    while (cursor < selected.length) {
      const candidate = selected[cursor];
      cursor += 1;
      probed.push(await probeDiscovered(candidate));
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  report.candidates = probed;
  report.probed = probed.filter((candidate) => candidate.probe?.ok).length;
}

report.durationMs = Date.now() - started;
writeFileSync(
  resolve(outDir, 'candidates.json'),
  `${JSON.stringify(report, null, 2)}\n`,
);
const lines = [
  '# Sources découvertes automatiquement',
  '',
  `Généré le ${report.discoveredAt} · ${report.candidates.length} candidats · ${report.portals} portails · ${report.terms} requêtes par portail.`,
  '',
  'Un candidat est une piste, pas une source validée : la licence et la sonde restent à vérifier avant promotion dans `bulkDirectories.js`.',
  '',
];
for (const candidate of report.candidates) {
  lines.push(
    `## ${candidate.title}`,
    '',
    `- Portail : ${candidate.portalLabel}`,
    `- Organisation : ${candidate.organization || 'n/c'}`,
    `- Licence : ${candidate.licence || 'non déclarée'}`,
    `- Page : ${candidate.url}`,
    `- Ressources https : ${candidate.resources.length}`,
  );
  if (candidate.probe)
    lines.push(
      `- Sonde : ${candidate.probe.ok ? 'OK' : 'échec'} ${candidate.probe.status || ''} ${candidate.probe.contentType || ''}`.trim(),
    );
  lines.push('');
  for (const resource of candidate.resources.slice(0, 3))
    lines.push(`  - ${resource.format || '?'} — ${resource.url}`);
  lines.push('');
}
writeFileSync(resolve(outDir, 'candidates.md'), `${lines.join('\n')}\n`);

if (values.json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(
    `${report.candidates.length} candidats sur ${report.portals} portails · ${report.errors.length} erreurs · ${Math.round(report.durationMs / 1000)} s`,
  );
  for (const candidate of report.candidates.slice(0, 12))
    console.log(
      `  ${candidate.portal.padEnd(3)} ${candidate.title.slice(0, 90)} — ${candidate.licence || 'licence n/c'}${candidate.probe ? ` — sonde ${candidate.probe.status || 'échec'}` : ''}`,
    );
  console.log(`\n${resolve(outDir, 'candidates.md')}`);
}
