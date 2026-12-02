/**
 * What Sextant can be asked about: the subjects, as data.
 *
 * The ambition is to read the world on any subject, not only companies. A
 * subject must not become a page of code: it is a file that says what is asked,
 * which corpus already produced by the app answers it, how deep it goes and
 * where its sources are. Adding "climat" or "infrastructures" is therefore a
 * file, not a release.
 *
 * What this module refuses to do: invent a coverage. A subject whose corpus is
 * not wired into the process is reported `measured: false` with its reason,
 * never zero, never "bientôt". A subject that is measured only counts what the
 * corpus actually holds per country.
 *
 * Format, in `data/subjects/` (shipped) or `.gev/subjects/` (written at runtime):
 *
 *   {
 *     "id": "entreprises",
 *     "label": "Entreprises",
 *     "question": "quelles entreprises existent dans ce pays, qui les dirige",
 *     "corpus": "businesses",
 *     "depth": ["identité", "dirigeants", "activité"],
 *     "sources": [{ "label": "…", "where": "…", "licence": "…" }]
 *   }
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const SUBJECT_VERSION = 1;

/** Shipped subjects first, then the ones the app wrote for itself. */
export const SUBJECT_DIRS = Object.freeze(['data/subjects', '.gev/subjects']);

function directories(dirs) {
  if (dirs) return dirs;
  const fromEnv = String(process.env.GEV_SUBJECT_DIRS || '')
    .split(/[;,]/)
    .map((entry) => entry.trim())
    .filter(Boolean);
  return fromEnv.length ? fromEnv : [...SUBJECT_DIRS];
}

/** Every subject on disk. A malformed file is reported, not silently dropped. */
export function readSubjects({ directories: dirs = null } = {}) {
  const subjects = [];
  const rejected = [];
  for (const dir of directories(dirs)) {
    if (!existsSync(dir)) continue;
    let names = [];
    try {
      names = readdirSync(dir)
        .filter((name) => name.endsWith('.json'))
        .sort();
    } catch (error) {
      rejected.push({ file: dir, reason: String(error?.message || error).slice(0, 200) });
      continue;
    }
    for (const name of names) {
      const file = join(dir, name);
      try {
        const raw = JSON.parse(readFileSync(file, 'utf8'));
        if (!raw || typeof raw !== 'object' || !raw.id || !raw.label || !raw.question) {
          rejected.push({ file, reason: 'id, label et question sont requis' });
          continue;
        }
        if (!raw.corpus) {
          rejected.push({ file, reason: 'corpus manquant : un sujet doit dire ce qui le nourrit' });
          continue;
        }
        subjects.push({
          ...raw,
          id: String(raw.id),
          label: String(raw.label),
          question: String(raw.question),
          corpus: String(raw.corpus),
          depth: Array.isArray(raw.depth) ? raw.depth.map(String) : [],
          sources: Array.isArray(raw.sources) ? raw.sources : [],
          source: file,
        });
      } catch (error) {
        rejected.push({ file, reason: String(error?.message || error).slice(0, 200) });
      }
    }
  }
  return { subjects, rejected };
}

/**
 * One subject measured against the corpora the process actually holds.
 *
 * `corpora` maps a corpus name to `{country: units}`. A missing corpus key means
 * the reader is not wired in this process — an honest "non branché", not a zero.
 */
export function subjectReport(subject, corpora = {}, { countries = null } = {}) {
  const corpus = String(subject.corpus || '');
  const values = corpora?.[corpus];
  const report = {
    id: subject.id,
    label: subject.label,
    question: subject.question,
    corpus,
    depth: subject.depth || [],
    sources: subject.sources || [],
    measured: false,
    countries: 0,
    units: 0,
    reference: 0,
    coverage: null,
    missing: [],
    problem: null,
  };
  if (!values || typeof values !== 'object') {
    report.problem = `corpus non branché : ${corpus || 'aucun'}`;
    return report;
  }
  const known = Object.entries(values).map(([country, units]) => [
    String(country).toUpperCase(),
    Number(units) || 0,
  ]);
  const reference = (Array.isArray(countries) && countries.length
    ? countries
    : known.map(([country]) => country)
  ).map((country) => String(country).toUpperCase());
  report.measured = true;
  report.reference = reference.length;
  report.countries = known.filter(([, units]) => units > 0).length;
  report.units = known.reduce((total, [, units]) => total + units, 0);
  // A share of countries holding at least one unit: a count, not an estimate of
  // how complete the country is.
  report.coverage = reference.length
    ? Math.round((report.countries / reference.length) * 100)
    : null;
  report.missing = reference.filter((country) => (values[country] || 0) <= 0);
  return report;
}

/** Every subject, measured, with the totals the screen can show. */
export function subjectsReport(subjects = [], corpora = {}, { countries = null, at = Date.now() } = {}) {
  const rows = subjects.map((subject) => subjectReport(subject, corpora, { countries }));
  return {
    at,
    version: SUBJECT_VERSION,
    subjects: rows,
    totals: {
      subjects: rows.length,
      measured: rows.filter((row) => row.measured).length,
      unmeasured: rows.filter((row) => !row.measured).length,
      units: rows.reduce((total, row) => total + row.units, 0),
    },
    note:
      'Un sujet est un fichier. Sa couverture compte les pays où son corpus tient au moins une unité — jamais une estimation de complétude.',
  };
}

/** The corpus names this build can read, so a subject file can be checked. */
export const SUBJECT_CORPORA = Object.freeze([
  'businesses',
  'dossiers',
  'recipes',
  'macro',
]);
