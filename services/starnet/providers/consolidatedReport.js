import { existsSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { BULK_DIRECTORIES, bulkCoverage } from '../agents/bulkDirectories.js';

/**
 * The owner's consolidated coverage report.
 *
 * Four measurements have four different meanings and must never be added
 * together:
 *  - `bulk` is the catalogue plus the files actually present on disk. A
 *    downloaded register is not an imported company.
 *  - `census` is the country army's own state: units, visits and the book it
 *    has seen.
 *  - `coverage` is computed from the real rows of the company book, excluding
 *    demonstrations.
 *  - `studies` is the persisted intelligence store, not a generated promise.
 *
 * The module is pure apart from reading the bulk manifest: the caller injects
 * the book, the army status and the intel object, so the report has no hidden
 * singleton and no network call.
 */

const SECTION_IDS = Object.freeze(['bulk', 'census', 'coverage', 'studies']);

const number = (value) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
};

const ratio = (part, total) => (total > 0 ? number(part) / total : 0);

const isoDate = (value) => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

const bytes = (value) => number(value);

/**
 * Read the manifest written by `scripts/directories.mjs` without ever
 * returning a path to the browser. Missing files are reported, not hidden: a
 * manifest entry whose file was removed says `present: false`.
 */
export function readBulkDownloads({
  root = process.env.GEV_DIRECTORIES_DIR || '.gev/directories',
} = {}) {
  const directory = resolve(root);
  const manifestPath = join(directory, 'manifest.json');
  if (!existsSync(manifestPath)) {
    return {
      available: false,
      total: 0,
      present: 0,
      missing: 0,
      bytes: 0,
      bytesOnDisk: 0,
      files: [],
      error: null,
    };
  }

  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch {
    return {
      available: false,
      total: 0,
      present: 0,
      missing: 0,
      bytes: 0,
      bytesOnDisk: 0,
      files: [],
      error: 'Manifeste bulk illisible.',
    };
  }

  const entries = Array.isArray(manifest.files)
    ? manifest.files.map((file) => [file.id, file])
    : Object.entries(manifest.files || {});
  const files = entries
    .filter(([id]) => typeof id === 'string' && id)
    .map(([id, file = {}]) => {
      const catalog = BULK_DIRECTORIES.find((entry) => entry.id === id);
      let present = false;
      let bytesOnDisk = 0;
      if (file.path) {
        const path = isAbsolute(String(file.path))
          ? String(file.path)
          : resolve(directory, String(file.path));
        try {
          if (existsSync(path)) {
            present = true;
            bytesOnDisk = statSync(path).size;
          }
        } catch {
          // A file that cannot be stat'ed is absent for this report.
        }
      }
      return {
        id,
        label: catalog?.label || file.label || id,
        country: catalog?.country || null,
        access: catalog?.access || null,
        licence: catalog?.licence || file.licence || null,
        downloadedAt: isoDate(file.downloadedAt),
        present,
        bytes: bytes(file.bytes) || bytesOnDisk,
        bytesOnDisk,
      };
    })
    .sort((left, right) => left.id.localeCompare(right.id));

  const present = files.filter((file) => file.present);
  return {
    available: true,
    total: files.length,
    present: present.length,
    missing: files.length - present.length,
    bytes: files.reduce((total, file) => total + file.bytes, 0),
    bytesOnDisk: files.reduce((total, file) => total + file.bytesOnDisk, 0),
    files,
    error: null,
  };
}

const metric = (key, label, count, total) => ({
  key,
  label,
  count: number(count),
  rate: ratio(count, total),
});

/** Real-row coverage, with demonstrations counted separately. */
export function bookCoverage(store) {
  const totals =
    store.query(
      `SELECT COUNT(*) AS total,
                COALESCE(SUM(CASE WHEN demo = 1 THEN 1 ELSE 0 END), 0) AS demo,
                COUNT(DISTINCT source) AS sources
         FROM companies`,
    )[0] || {};
  const total = number(totals.total);
  const demo = number(totals.demo);
  const real = Math.max(0, total - demo);
  const row =
    store.query(
      `SELECT
           COALESCE(SUM(CASE WHEN employees IS NOT NULL OR revenue IS NOT NULL THEN 1 ELSE 0 END), 0) AS quantitative_any,
           COALESCE(SUM(CASE WHEN employees IS NOT NULL THEN 1 ELSE 0 END), 0) AS employees,
           COALESCE(SUM(CASE WHEN revenue IS NOT NULL THEN 1 ELSE 0 END), 0) AS revenue,
           COALESCE(SUM(CASE WHEN
             TRIM(COALESCE(description, '')) <> '' OR
             TRIM(COALESCE(products, '')) <> '' OR
             TRIM(COALESCE(services, '')) <> '' OR
             TRIM(COALESCE(director, '')) <> '' OR
             TRIM(COALESCE(phone, '')) <> '' OR
             TRIM(COALESCE(email, '')) <> '' OR
             TRIM(COALESCE(linkedin, '')) <> '' OR
             TRIM(COALESCE(website, '')) <> ''
           THEN 1 ELSE 0 END), 0) AS qualitative_any,
           COALESCE(SUM(CASE WHEN TRIM(COALESCE(description, '')) <> '' THEN 1 ELSE 0 END), 0) AS description,
           COALESCE(SUM(CASE WHEN TRIM(COALESCE(products, '')) <> '' THEN 1 ELSE 0 END), 0) AS products,
           COALESCE(SUM(CASE WHEN TRIM(COALESCE(services, '')) <> '' THEN 1 ELSE 0 END), 0) AS services,
           COALESCE(SUM(CASE WHEN TRIM(COALESCE(director, '')) <> '' THEN 1 ELSE 0 END), 0) AS director,
           COALESCE(SUM(CASE WHEN
             TRIM(COALESCE(phone, '')) <> '' OR
             TRIM(COALESCE(email, '')) <> '' OR
             TRIM(COALESCE(linkedin, '')) <> ''
           THEN 1 ELSE 0 END), 0) AS contact,
           COALESCE(SUM(CASE WHEN TRIM(COALESCE(website, '')) <> '' THEN 1 ELSE 0 END), 0) AS website,
           COALESCE(SUM(CASE WHEN lat IS NOT NULL AND lon IS NOT NULL THEN 1 ELSE 0 END), 0) AS coordinates,
           COALESCE(SUM(CASE WHEN TRIM(COALESCE(country, '')) <> '' THEN 1 ELSE 0 END), 0) AS country,
           COALESCE(SUM(CASE WHEN TRIM(COALESCE(sector, '')) <> '' THEN 1 ELSE 0 END), 0) AS sector,
           COALESCE(SUM(CASE WHEN enrich_state = 'enriched' THEN 1 ELSE 0 END), 0) AS enriched,
           COALESCE(SUM(CASE WHEN enrich_state = 'pending' THEN 1 ELSE 0 END), 0) AS pending
         FROM companies
         WHERE demo = 0`,
    )[0] || {};

  return {
    basis: 'real rows (demo excluded)',
    total,
    real,
    demo,
    sourceCount: number(totals.sources),
    quantitative: {
      any: metric('any', 'Effectif ou revenu', row.quantitative_any, real),
      fields: [
        metric('employees', 'Effectif', row.employees, real),
        metric('revenue', 'Revenu', row.revenue, real),
      ],
    },
    qualitative: {
      any: metric(
        'any',
        'Au moins un contenu métier',
        row.qualitative_any,
        real,
      ),
      fields: [
        metric('description', 'Description', row.description, real),
        metric('products', 'Produits', row.products, real),
        metric('services', 'Services', row.services, real),
        metric('director', 'Dirigeant', row.director, real),
        metric('contact', 'Téléphone, e-mail ou LinkedIn', row.contact, real),
        metric('website', 'Site web', row.website, real),
      ],
    },
    location: {
      coordinates: metric('coordinates', 'Coordonnées', row.coordinates, real),
      country: metric('country', 'Pays', row.country, real),
      sector: metric('sector', 'Secteur', row.sector, real),
    },
    enrichment: {
      enriched: metric('enriched', 'Enrichies', row.enriched, real),
      pending: metric('pending', 'En attente', row.pending, real),
    },
  };
}

/** The country army's counters, kept as counters rather than converted to a rate. */
export function armyReport(army = null) {
  const units = Array.isArray(army?.topUnits) ? army.topUnits : [];
  return {
    units: number(army?.units),
    visited: number(army?.visited),
    due: number(army?.due),
    withBook: number(army?.withBook),
    withQuantitative: number(army?.withQuantitative),
    withQualitative: number(army?.withQualitative),
    withCensusRole: number(army?.withCensusRole),
    withSourceRole: number(army?.withSourceRole),
    runs: number(army?.runs),
    lastRunAt: isoDate(army?.lastRunAt),
    errors: Array.isArray(army?.errors) ? army.errors.length : 0,
    top: units.slice(0, 8).map((unit) => ({
      country: unit.country || null,
      name: unit.name || unit.country || null,
      book: number(unit.book),
      quantitative: number(unit.quantitative),
      qualitative: number(unit.qualitative),
      lastRunAt: isoDate(unit.lastRunAt),
    })),
  };
}

/** Dedicated studies first, then the legacy graphs kept for compatibility. */
export function studiesReport(intel = null) {
  if (!intel) return emptyStudies('Le store Intel n’est pas disponible.');
  let graphs = [];
  let graphError = null;
  try {
    graphs = typeof intel.graphs === 'function' ? intel.graphs(200) : [];
  } catch {
    graphError = 'Les graphes Intel sont illisibles.';
  }
  let dedicated = null;
  let counters = null;
  let dedicatedError = null;
  try {
    if (typeof intel.studies === 'function') {
      const listing = intel.studies({ limit: 200 });
      dedicated = Array.isArray(listing?.studies) ? listing.studies : [];
      counters = listing?.counters || null;
    }
    counters ||=
      typeof intel.studyCounters === 'function' ? intel.studyCounters() : null;
  } catch {
    dedicatedError = 'Les études dédiées sont illisibles.';
  }
  if (graphError && dedicatedError)
    return emptyStudies(`${graphError} ${dedicatedError}`);

  let sources = null;
  try {
    sources = typeof intel.sources === 'function' ? intel.sources() : null;
  } catch {
    // The studies are still a valid report without the source counters.
  }
  const graphList = Array.isArray(graphs) ? graphs : [];
  const graphTypes = {};
  for (const graph of graphList) {
    const subject =
      graph?.subject && typeof graph.subject === 'object' ? graph.subject : {};
    const type =
      subject.type || String(graph?.subjectKey || '').split(':')[0] || 'custom';
    graphTypes[type] = (graphTypes[type] || 0) + 1;
  }
  const graphLatestAt = graphList.reduce((latest, graph) => {
    const updatedAt = isoDate(graph?.updatedAt);
    return updatedAt && (!latest || updatedAt > latest) ? updatedAt : latest;
  }, null);

  const hasDedicated = Array.isArray(dedicated);
  const recentSource = hasDedicated ? dedicated : graphList;
  const recent = recentSource.slice(0, 20).map((entry) => {
    const subject =
      entry?.subject && typeof entry.subject === 'object' ? entry.subject : {};
    const type = hasDedicated
      ? entry.kind || subject.type || 'custom'
      : subject.type ||
        String(entry?.subjectKey || '').split(':')[0] ||
        'custom';
    return {
      id: entry?.id || null,
      subjectKey: entry?.subjectKey || null,
      kind: hasDedicated ? entry?.kind || null : null,
      type,
      name:
        subject.name ||
        subject.label ||
        entry?.title ||
        entry?.subjectKey ||
        null,
      title: entry?.title || null,
      revision: number(entry?.revision),
      updatedAt: isoDate(entry?.updatedAt || entry?.createdAt),
    };
  });
  const latestAt = recent.reduce(
    (latest, study) =>
      study.updatedAt && (!latest || study.updatedAt > latest)
        ? study.updatedAt
        : latest,
    null,
  );
  const byType = hasDedicated
    ? {
        quantitative: number(counters?.quantitative),
        qualitative: number(counters?.qualitative),
      }
    : graphTypes;
  const total = hasDedicated
    ? number(counters?.total ?? (dedicated?.length || 0))
    : graphList.length;
  const summary = Array.isArray(sources?.summary) ? sources.summary : [];
  return {
    available: true,
    dedicated: hasDedicated,
    total,
    truncated: recentSource.length >= 200,
    latestAt,
    byType,
    recent,
    graphs: {
      total: graphList.length,
      latestAt: graphLatestAt,
      byType: graphTypes,
    },
    sources: {
      declared: Array.isArray(sources?.sources) ? sources.sources.length : 0,
      dimensions: summary.map((row) => ({
        dimension: row.dimension || 'custom',
        metrics: number(row.metrics),
        entities: number(row.entities),
      })),
      metrics: summary.reduce((total, row) => total + number(row.metrics), 0),
    },
    error: dedicatedError || graphError,
  };
}

function emptyStudies(error) {
  return {
    available: false,
    dedicated: false,
    total: 0,
    truncated: false,
    latestAt: null,
    byType: {},
    recent: [],
    graphs: { total: 0, latestAt: null, byType: {} },
    sources: { declared: 0, dimensions: [], metrics: 0 },
    error,
  };
}

/** Build the one response the admin report tab renders. */
export function buildConsolidatedReport({
  store,
  army = null,
  intel = null,
  directoriesRoot,
  generatedAt = new Date().toISOString(),
} = {}) {
  if (!store?.query)
    throw new TypeError(
      'buildConsolidatedReport needs the business store with query()',
    );
  const catalog = bulkCoverage();
  const downloads = readBulkDownloads({ root: directoriesRoot });
  const coverage = bookCoverage(store);
  const census = armyReport(army);
  const studies = studiesReport(intel);
  const warnings = [];

  if (downloads.error) warnings.push(downloads.error);
  else if (downloads.total === 0)
    warnings.push(
      'Aucun fichier bulk dans le manifeste : le catalogue est renseigné, pas l’import.',
    );
  if (downloads.missing > 0)
    warnings.push(
      `${downloads.missing} fichier(s) bulk déclaré(s) sont absents du disque.`,
    );
  if (coverage.real === 0)
    warnings.push(
      'Aucune fiche réelle dans le livre : la couverture est vide.',
    );
  if (census.visited === 0)
    warnings.push(
      'Le recensement par agents n’a encore visité aucun pays dans cet état.',
    );
  if (studies.total === 0 && studies.graphs.total === 0)
    warnings.push('Aucune étude persistée dans le store Intel.');
  else if (studies.total === 0 && studies.graphs.total > 0)
    warnings.push(
      `Aucune étude dédiée ; ${studies.graphs.total} graphe(s) historique(s) existent encore.`,
    );

  return {
    version: 1,
    generatedAt: isoDate(generatedAt) || new Date().toISOString(),
    sections: SECTION_IDS.map((id) => ({
      id,
      label:
        id === 'bulk'
          ? 'Import bulk'
          : id === 'census'
            ? 'Recensement par agents'
            : id === 'coverage'
              ? 'Couverture quantitative et qualitative'
              : 'Études réelles',
    })),
    book: {
      total: coverage.total,
      real: coverage.real,
      demo: coverage.demo,
      sources: coverage.sourceCount,
    },
    bulk: {
      catalog,
      downloads,
      imported: null,
      note: 'Un fichier téléchargé n’est pas une fiche importée : ce rapport ne confond jamais les deux.',
    },
    census,
    coverage,
    studies,
    warnings,
    method: {
      bulk: 'Catalogue statique + manifeste local des téléchargements.',
      census:
        'État de l’armée par pays, sans promotion des unités non visitées.',
      coverage:
        'Livre réel uniquement ; les fiches de démonstration sont comptées à part.',
      studies:
        'Graphes persistés dans le store Intel ; aucune étude générée à la volée.',
    },
  };
}
