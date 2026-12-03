/**
 * The dossier a country agent produced, read back for the panel.
 *
 * No access rule lives in this file. The explorer agent reads registry pages
 * and writes `.gev/dossiers/<CC>.json`; this module only turns that file into
 * the counts and the verdict, so an unexplored country looks unexplored instead
 * of inheriting a table somebody typed once.
 */

import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { ACCESS, ACCESS_LABEL, readDossier } from './countryExplorer.js';

export { ACCESS, ACCESS_LABEL };

/**
 * The escalation ladder an agent must walk before writing « pas de bulk ».
 * The dossier shows it, so a reader can see what was tried and what was not.
 */
export const ESCALATION = Object.freeze([
  { rung: 1, id: 'national-bulk', label: 'bulk national officiel' },
  {
    rung: 2,
    id: 'subnational-bulk',
    label: 'bulk infranational (État, province, canton, Land)',
  },
  { rung: 3, id: 'sectoral-bulk', label: 'bulk sectoriel ou de chambre' },
  { rung: 4, id: 'public-api', label: 'API publique documentée' },
  {
    rung: 5,
    id: 'open-data-portal',
    label: 'portail open data avec export complet',
  },
  { rung: 6, id: 'index-pagination', label: 'pagination d’index officielle' },
  {
    rung: 7,
    id: 'block-scraping',
    label: 'scraping par blocs, en dernier recours',
  },
]);

/**
 * The agent stores the raw error it got (fetch's English, an HTTP code). The
 * panel is French and a reader needs the cause, not the runtime's wording:
 * "The operation was aborted due to timeout" four times is not a finding.
 */
export function frenchReason(reason) {
  const text = String(reason || '').trim();
  if (!text) return null;
  if (/aborted due to timeout|timed?\s?out|TimeoutError/i.test(text))
    return 'délai dépassé';
  if (/hors juridiction/i.test(text)) return text;
  if (
    /fetch failed|ENOTFOUND|EAI_AGAIN|ECONNRESET|ECONNREFUSED|socket|TypeError/i.test(
      text,
    )
  )
    return 'hôte injoignable';
  if (/robots/i.test(text))
    return `robots.txt : ${text.replace(/^robots\.txt\s*:?\s*/i, '')}`;
  const status = /HTTP (\d{3})/.exec(text)?.[1];
  if (status === '403') return 'accès refusé (403)';
  if (status === '404') return 'page absente (404)';
  if (status) return `réponse HTTP ${status}`;
  return text.length > 160 ? `${text.slice(0, 157)}…` : text;
}

/** Totals by access kind, so the panel never sums apples and oranges. */
export function accessCounts(jurisdictions = []) {
  const counts = Object.fromEntries(
    Object.values(ACCESS).map((key) => [key, 0]),
  );
  for (const row of jurisdictions)
    counts[row.access] = (counts[row.access] || 0) + 1;
  return counts;
}

/**
 * What the panel shows for one country: the agent's findings plus the totals
 * derived from them. `verdict` refuses to conclude while a jurisdiction is
 * still unread.
 */
export function dossierFor(country, { root = null } = {}) {
  const stored = readDossier(country, { root });
  if (!stored) return null;
  const jurisdictions = stored.jurisdictions || [];
  const counts = accessCounts(jurisdictions);
  const total = jurisdictions.length;
  const ready = counts[ACCESS.freeBulk] + counts[ACCESS.freeApi];
  const ceiling = counts[ACCESS.paid] + counts[ACCESS.none];
  return {
    ...stored,
    // Read-side, so dossiers written before this label existed are covered too.
    jurisdictions: jurisdictions.map((row) => ({
      ...row,
      reasonLabel: frenchReason(row.reason),
    })),
    counts,
    total,
    ready,
    ceiling,
    unknown: counts[ACCESS.unknown],
    covered:
      counts[ACCESS.freeBulk] +
      counts[ACCESS.freeApi] +
      counts[ACCESS.paid] +
      counts[ACCESS.request] +
      counts[ACCESS.none] +
      counts[ACCESS.unknown],
    headline:
      `${ready} juridictions téléchargeables sans compte ni frais, ` +
      `${counts[ACCESS.paid]} vendent leur base, ${counts[ACCESS.request]} sur demande, ` +
      `${counts[ACCESS.none]} n’offrent que la recherche, ` +
      `${counts[ACCESS.unknown]} encore à explorer.`,
    escalation: ESCALATION,
    verdict:
      counts[ACCESS.unknown] > 0
        ? 'à explorer'
        : ready > 0
          ? 'exploré'
          : 'plafond atteint',
  };
}

/** Every dossier the agent has written, summarised for a list. */
export function listDossiers({ root = null } = {}) {
  const directory = resolve(
    root || process.env.GEV_DOSSIER_DIR || '.gev/dossiers',
  );
  let files = [];
  try {
    files = readdirSync(directory).filter((name) =>
      /^[A-Z]{2}\.json$/.test(name),
    );
  } catch {
    return [];
  }
  return files
    .map((name) => {
      const dossier = dossierFor(name.slice(0, 2), { root });
      return dossier
        ? {
            country: dossier.country,
            total: dossier.total,
            ready: dossier.ready,
            ceiling: dossier.ceiling,
            unknown: dossier.unknown,
            verdict: dossier.verdict,
            runs: dossier.runs || 0,
            lastRunAt: dossier.lastRunAt || null,
          }
        : null;
    })
    .filter(Boolean)
    .sort((left, right) => left.country.localeCompare(right.country));
}
