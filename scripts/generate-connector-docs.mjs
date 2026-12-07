/**
 * Render the enterprise connector table from the registry. The Markdown table
 * is generated output, not a second source of truth.
 *
 * Usage:
 *   node scripts/generate-connector-docs.mjs --write
 *   node scripts/generate-connector-docs.mjs --check
 */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { ENTERPRISE_CONNECTORS } from '../services/starnet/agents/enterpriseConnectors.js';

const DOC_PATH = new URL('../docs/ENTERPRISE-CONNECTORS.md', import.meta.url);
const TABLE_HEADING = '## Tableau';
const NEXT_HEADING = '## Ajouter un connecteur';
const NOTICE =
  '<!-- Table générée depuis services/starnet/agents/enterpriseConnectors.js. Ne pas éditer à la main ; lancer npm run connectors:docs. -->';

export const DOC_CATEGORIES = Object.freeze({
  cdp: 'CDP',
  commerce: 'Commerce',
  communication: 'Communication',
  crm: 'CRM',
  database: 'Bases de données',
  elt: 'ELT',
  erp: 'ERP',
  finance: 'Finance',
  marketing: 'Marketing',
  productivity: 'Productivité',
  project: 'Projets',
  spreadsheet: 'Tableurs',
  storage: 'Stockage',
  support: 'Support',
  warehouse: 'Entrepôts',
});

const adapterOf = (entry) => entry.adapter || (entry.probe ? 'http' : 'custom');

function rowFor(entry) {
  return [
    entry.label,
    DOC_CATEGORIES[entry.category] || entry.category,
    entry.auth,
    adapterOf(entry),
    entry.requires.map((name) => `\`${name}\``).join('<br>'),
  ];
}

/** @param {Array<object>} [connectors] */
export function renderConnectorTable(connectors = ENTERPRISE_CONNECTORS) {
  const header = ['Connecteur', 'Catégorie', 'Auth', 'Adaptateur', 'Variables'];
  const rows = [header, ...connectors.map(rowFor)];
  const widths = header.map((_, index) =>
    Math.max(...rows.map((row) => row[index].length)),
  );
  const line = (cells) =>
    `| ${cells.map((cell, index) => cell.padEnd(widths[index])).join(' | ')} |`;
  return [
    line(header),
    `| ${widths.map((width) => '-'.repeat(width)).join(' | ')} |`,
    ...rows.slice(1).map(line),
  ].join('\n');
}

/** @param {string} markdown @param {string} table */
export function replaceConnectorTable(markdown, table) {
  const start = markdown.indexOf(TABLE_HEADING);
  const end = markdown.indexOf(NEXT_HEADING, start);
  if (start < 0 || end < 0) {
    throw new Error(
      `Sections "${TABLE_HEADING}" ou "${NEXT_HEADING}" introuvables dans ${DOC_PATH.pathname}`,
    );
  }
  return `${markdown.slice(0, start)}${TABLE_HEADING}\n\n${NOTICE}\n\n${table}\n\n${markdown.slice(end)}`;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  if (args.has('--write') && args.has('--check')) {
    throw new Error('Choisir --write ou --check, pas les deux.');
  }
  const write = args.has('--write');
  const markdown = await readFile(DOC_PATH, 'utf8');
  const table = renderConnectorTable();
  const expected = replaceConnectorTable(markdown, table);

  if (!write) {
    if (markdown !== expected) {
      console.error(
        'Le tableau enterprise est désynchronisé du registre. Lancer : npm run connectors:docs',
      );
      process.exitCode = 1;
      return;
    }
    console.log(
      `Tableau enterprise à jour : ${ENTERPRISE_CONNECTORS.length} connecteurs.`,
    );
    return;
  }

  if (markdown === expected) {
    console.log(
      `Tableau enterprise déjà à jour : ${ENTERPRISE_CONNECTORS.length} connecteurs.`,
    );
    return;
  }
  await writeFile(DOC_PATH, expected);
  console.log(
    `Tableau enterprise régénéré : ${ENTERPRISE_CONNECTORS.length} connecteurs.`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
