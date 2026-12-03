import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * Pont de migration, à usage unique : exporte le catalogue de sources écrit
 * aujourd'hui dans le dépôt vers le fichier `sources.json` du hub. Après cette
 * exécution, le hub ne dépend plus de ce module et un nouveau pays s'ajoute en
 * éditant `sources.json`, sans toucher au code.
 *
 *   node scripts/hub-seed-catalog.mjs [--write]
 */

const DATA_DIR = process.env.HUB_DATA_DIR || process.env.SEXTANT_HUB_DIR || 'D:/sextant-hub';
const REGISTER_CONNECTION = process.env.HUB_REGISTER_CONNECTION || 'census';
const WRITE = process.argv.includes('--write');
const TARGET = join(DATA_DIR, 'sources.json');

const catalog = await import(
  pathToFileURL(join(process.cwd(), 'services/starnet/agents/bulkDirectories.js')).href
);

const sources = catalog.BULK_DIRECTORIES.map((entry) => ({
  id: entry.id,
  label: entry.label,
  operator: entry.operator || null,
  country: entry.country === 'world' ? null : entry.country,
  kind: 'register',
  connection: REGISTER_CONNECTION,
  // Toutes les lignes de `companies` sont clées par (source, source_id) :
  // compter les clés distinctes ne demande aucune connaissance du pays.
  distinct: 'source_id',
  statusColumn: 'status',
  licence: entry.licence || null,
  url: entry.url || null,
  cadence: entry.cadence || null,
  format: entry.format || null,
  note: entry.note || null,
}));

/* Un agrégat officiel : une table de référence datée, lue par SQL. Il reste
 * absent du registre tant que sa table n'existe pas — le hub le signalera. */
sources.push({
  id: 'au-abs-active-businesses',
  label: 'ABS — entreprises actives (comptage officiel)',
  operator: 'Australian Bureau of Statistics',
  country: 'AU',
  kind: 'aggregate',
  connection: REGISTER_CONNECTION,
  licence: 'CC BY 4.0',
  url: 'https://www.abs.gov.au/statistics/economy/business-indicators/counts-australian-businesses-including-entries-and-exits/jul2022-jun2026/8165DC01.xlsx',
  sql: "SELECT value, as_of, published_at, url, licence, unit FROM reference_aggregates WHERE id = 'abs-8165dc01-table4-australia'",
  unit: 'entreprises actives',
  note: 'Statistique agrégée publiée, jamais une ligne de nos fichiers.',
});

const payload = {
  schemaVersion: 1,
  updated: new Date().toISOString(),
  origin: 'migration depuis services/starnet/agents/bulkDirectories.js',
  sources,
};

const counts = sources.reduce((accumulator, entry) => {
  accumulator[entry.kind] = (accumulator[entry.kind] || 0) + 1;
  return accumulator;
}, {});

console.log(`${sources.length} sources exportées (${JSON.stringify(counts)})`);
console.log(`${new Set(sources.map((entry) => entry.country).filter(Boolean)).size} pays`);
if (!WRITE) {
  console.log(`aperçu seulement — relancer avec --write pour écrire ${TARGET}`);
} else {
  const { mkdirSync, writeFileSync } = await import('node:fs');
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(TARGET, `${JSON.stringify(payload, null, 2)}\n`);
  console.log(`écrit : ${TARGET}`);
}

void readdirSync;
void readFileSync;
void statSync;
void extname;
