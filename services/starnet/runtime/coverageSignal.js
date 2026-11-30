/**
 * Lit la couverture réellement produite par le dépôt et en tire des signaux.
 *
 * Source unique : `docs/DATASET-COVERAGE.md`, le rapport généré par
 * `scripts/business-coverage-report.mjs`. Aucun chiffre n'est saisi à la main :
 * tout vient du tableau, avec le numéro de ligne comme preuve.
 */
import { readFileSync } from 'node:fs';

const clean = (value) => String(value).replace(/[\u202f\u00a0\s]/g, '');
const int = (value) => {
  const digits = clean(value);
  return /^-?\d+$/.test(digits) ? Number(digits) : null;
};

export function parseCoverage(markdown) {
  const lines = markdown.split(/\r?\n/);
  const totals = {};
  const sources = [];

  for (const [index, line] of lines.entries()) {
    const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
    if (cells.length < 2) continue;

    if (/^Lignes dans le carnet/.test(cells[0])) totals.bookRows = int(cells[1]);
    if (/^Lignes dans le recensement/.test(cells[0])) totals.censusRows = int(cells[1]);
    if (/^Sources bloquées/.test(cells[0])) totals.blocked = int(cells[1]);
    if (/^Sources absentes/.test(cells[0])) totals.absent = int(cells[1]);

    const name = /^`([a-z0-9-]+)`$/.exec(cells[0]);
    if (!name) continue;

    // Tableau principal : source | pays | recensement | carnet | manquant | ... | statut
    if (cells.length === 9 && int(cells[2]) !== null && int(cells[3]) !== null) {
      sources.push({
        source: name[1],
        country: cells[1] === '—' ? null : cells[1],
        census: int(cells[2]),
        book: int(cells[3]),
        missing: int(cells[4]) ?? Math.max(0, (int(cells[2]) ?? 0) - (int(cells[3]) ?? 0)),
        status: cells[6],
        error: cells[8] === '—' ? null : cells[8],
        line: index + 1,
      });
      continue;
    }

    // Tableau des sources absentes : source | pays | recensement | tentatives | erreur
    if (cells.length === 5) {
      sources.push({
        source: name[1],
        country: cells[1] === '—' ? null : cells[1],
        census: int(cells[2]) ?? 0,
        book: 0,
        missing: null,
        status: 'absent',
        error: cells[4] === '—' ? null : cells[4],
        attempts: int(cells[3]) ?? 0,
        line: index + 1,
      });
    }
  }

  return { totals, sources };
}

/** Traduit un message d'erreur du rapport en suffixe de skill, comme le dépôt le fait. */
export function errorSlug(error) {
  const text = String(error ?? '').toLowerCase();
  const http = /http\s*(4\d\d|5\d\d)/.exec(text);
  if (http) return `http-${http[1]}`;
  if (/timeout|timed out|aborted due to time/.test(text)) return 'the-operation-was-aborted-due-to-timeout';
  if (/terminated/.test(text)) return 'terminated';
  if (/econnreset/.test(text)) return 'fetch-failed-econnreset';
  if (/enotfound/.test(text)) return 'fetch-failed-enotfound';
  if (/fetch failed/.test(text)) return 'fetch-failed';
  return 'fetch-failed';
}

/**
 * Un signal = une source mesurée en défaut, avec sa preuve et le gain possible.
 * `coverageDelta` est le nombre de lignes manquantes : c'est la seule chose que
 * la boucle accepte comme preuve de gain.
 */
export function signalsFromCoverage({ path = 'docs/DATASET-COVERAGE.md', markdown } = {}) {
  const text = markdown ?? readFileSync(path, 'utf8');
  const { sources } = parseCoverage(text);
  const signals = [];
  for (const row of sources) {
    if (row.status === 'complete') continue;
    const evidence = `${path}:${row.line}`;
    if (row.status === 'absent') {
      signals.push({
        source: row.source,
        country: row.country,
        error: row.error ?? 'source absente du recensement',
        status: row.status,
        coverageDelta: row.attempts > 0 ? 0 : 0,
        evidence,
        reason: row.attempts > 0 ? `${row.attempts} tentative(s) sans ligne importée` : 'jamais tentée',
      });
      continue;
    }
    if (!row.missing || row.missing <= 0) continue;
    signals.push({
      source: row.source,
      country: row.country,
      error: row.error ?? 'couverture incomplète',
      status: row.status,
      coverageDelta: row.missing,
      evidence,
    });
  }
  // Une source peut figurer dans les deux tableaux (principale et « absentes ») :
  // on garde la mesure la plus informative, jamais deux signaux pour un même sujet.
  const best = new Map();
  for (const signal of signals) {
    const current = best.get(signal.source);
    if (!current || (signal.coverageDelta ?? 0) > (current.coverageDelta ?? 0)) {
      best.set(signal.source, signal);
    }
  }
  return [...best.values()];
}
