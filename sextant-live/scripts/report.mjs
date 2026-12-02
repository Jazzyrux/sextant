#!/usr/bin/env node
/**
 * Écrit NOUVELLES-SOURCES.md depuis sources.json (statuts de sonde inclus).
 *   node sextant-live/scripts/report.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRegistry, summarize } from '../src/registry.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const registryPath = resolve(here, '..', 'sources.json');
const outPath = resolve(here, '..', 'NOUVELLES-SOURCES.md');

const raw = JSON.parse(readFileSync(registryPath, 'utf8'));
const entries = loadRegistry();
const summary = summarize(entries);
const fresh = entries.filter((entry) => entry.origin === 'new');

const badge = (probe) => {
  if (!probe) return 'non sondée';
  if (probe.ok) return `\`${probe.status}\``;
  if (probe.status === 401 || probe.status === 403) return `clé (${probe.status})`;
  return probe.status ? `\`${probe.status}\`` : `échec (${(probe.error || '').slice(0, 40)})`;
};

const byFamily = new Map();
for (const entry of fresh) {
  if (!byFamily.has(entry.family)) byFamily.set(entry.family, []);
  byFamily.get(entry.family).push(entry);
}

const ok = fresh.filter((entry) => entry.probe?.ok).length;
const keyed = fresh.filter((entry) => entry.needsKey).length;
const lines = [
  '# Nouvelles sources live temps réel — à raccorder en plus',
  '',
  `Sonde du **${raw.generated}** : ${fresh.length} nouvelles sources, **${ok}** répondent, **${keyed}** exigent une clé ou un compte, **${fresh.length - ok - keyed}** demandent une vérification manuelle.`,
  '',
  `Registre complet : **${summary.total} sources** (${summary.byOrigin.catalogue} du catalogue historique + ${summary.byOrigin.new} nouvelles), dont **${summary.realtime}** à cadence temps réel.`,
  '',
  '| Protocole | Sources (nouvelles) |',
  '|---|---|',
];
const protocols = {};
for (const entry of fresh) protocols[entry.protocol] = (protocols[entry.protocol] || 0) + 1;
for (const [protocol, count] of Object.entries(protocols).sort((a, b) => b[1] - a[1]))
  lines.push(`| ${protocol} | ${count} |`);

for (const [family, rows] of [...byFamily.entries()].sort((a, b) => a[0].localeCompare(b[0], 'fr'))) {
  const plural = rows.length > 1 ? 's' : '';
  lines.push('', `## ${family} — ${rows.length} source${plural}`, '', '| Source | Protocole | Tracé | Rythme | Accès | Règle logique | Droits | Sonde |', '|---|---|---|---|---|---|---|---|');
  for (const entry of rows.sort((a, b) => a.name.localeCompare(b.name, 'fr'))) {
    lines.push(
      `| [${entry.name}](${entry.docs}) | ${entry.protocol} | ${entry.geom} | ${entry.cadence} | ${entry.auth} | ${entry.logic} | ${entry.license} | ${badge(entry.probe)} |`,
    );
  }
}

lines.push(
  '',
  '## Ce que la sonde ne prouve pas',
  '',
  'Un 2xx dit que l’endpoint existe et répond depuis ce réseau, pas que la donnée est fraîche, complète, ni que ses droits autorisent la reproduction. Les protocoles poussés (`ws`, `mqtt`) sont vérifiés par une poignée de main réelle (`101 Switching Protocols`) : la sonde ne s’abonne pas, ne consomme pas et ne stocke rien.',
  '',
);
writeFileSync(outPath, `${lines.join('\n')}\n`);
console.log(`${outPath}: ${fresh.length} nouvelles sources, ${ok} ok`);
