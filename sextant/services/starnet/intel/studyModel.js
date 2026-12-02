import { STUDY_KINDS } from './store.js';

/**
 * Two study models over the same observed book.
 *
 * A quantitative study counts and aggregates: companies, employees, revenue,
 * distributions and coverage. A qualitative study reads the declared text:
 * descriptions, products, services, directors and terms. They share a scope but
 * never a number: a term frequency is not a market size.
 *
 * Neither model calls an AI, extrapolates a missing value or infers sentiment.
 * `demo` rows are excluded and counted separately; missing fields reduce the
 * denominator instead of being treated as zero.
 */

const finite = (value) =>
  value !== null &&
  value !== undefined &&
  value !== '' &&
  Number.isFinite(Number(value));
const valueOrNull = (value) => (finite(value) ? Number(value) : null);
const text = (value, limit = 1400) => {
  if (value === null || value === undefined) return null;
  const cleaned = String(value).trim();
  return cleaned ? cleaned.slice(0, limit) : null;
};
const sum = (rows, key) =>
  rows.reduce(
    (total, row) => total + (finite(row[key]) ? Number(row[key]) : 0),
    0,
  );
const median = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
};
const rate = (part, total) => (total > 0 ? part / total : 0);
const countBy = (rows, key) => {
  const counts = new Map();
  for (const row of rows) {
    const value = text(row[key], 120) || 'non renseigné';
    counts.set(value, (counts.get(value) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([label, count]) => ({
      label,
      count,
      share: rate(count, rows.length),
    }))
    .sort(
      (left, right) =>
        right.count - left.count || left.label.localeCompare(right.label),
    );
};
const scopedRows = (rows) => ({
  rows: (Array.isArray(rows) ? rows : []).filter((row) => !row?.demo),
  excludedDemos: (Array.isArray(rows) ? rows : []).filter((row) => row?.demo)
    .length,
});
const studyName = (subject, graph) => {
  const graphSubject = graph?.subject || {};
  return (
    graphSubject.name ||
    graphSubject.label ||
    graphSubject.city ||
    graphSubject.sector ||
    subject?.name ||
    subject?.city ||
    subject?.sector ||
    'sujet'
  );
};

function scopeFor(subject, graph, rows, excludedDemos) {
  const type = subject?.type || graph?.subject?.type || 'company';
  const cities = new Set(rows.map((row) => row.city).filter(Boolean));
  const sectors = new Set(rows.map((row) => row.sector).filter(Boolean));
  return {
    type,
    key: graph?.subjectKey || null,
    name: studyName(subject, graph),
    companies: rows.length,
    excludedDemos,
    cities: cities.size,
    sectors: sectors.size,
    basis: 'observed',
  };
}

function dimensionsOf(graph) {
  const dimensions = Array.isArray(graph?.ml?.dimensions)
    ? graph.ml.dimensions
    : [];
  return {
    attached: dimensions.filter((dimension) => dimension.status === 'attached'),
    missing: dimensions
      .filter((dimension) => dimension.status !== 'attached')
      .map((dimension) => dimension.dimension),
  };
}

/**
 * Quantitative study: observed counts, sums, medians, distributions and
 * coverage. All figures say what they are computed over.
 */
export function buildQuantitativeStudy({ subject, graph, rows = [] } = {}) {
  const scoped = scopedRows(rows);
  const companies = scoped.rows;
  const withEmployees = companies.filter((row) => finite(row.employees));
  const withRevenue = companies.filter((row) => finite(row.revenue));
  const withAny = companies.filter(
    (row) => finite(row.employees) || finite(row.revenue),
  );
  const employees = withEmployees.map((row) => Number(row.employees));
  const revenues = withRevenue.map((row) => Number(row.revenue));
  const completeness = companies
    .map((row) => Number(row.completeness))
    .filter((value) => Number.isFinite(value));
  const summary = {
    companies: companies.length,
    withQuantitative: withAny.length,
    employeesTotal: sum(withEmployees, 'employees'),
    employeesKnown: withEmployees.length,
    employeesAverage: withEmployees.length
      ? sum(withEmployees, 'employees') / withEmployees.length
      : null,
    employeesMedian: median(employees),
    revenueTotal: sum(withRevenue, 'revenue'),
    revenueKnown: withRevenue.length,
    revenueReported: withRevenue.filter(
      (row) => row.revenueBasis === 'reported',
    ).length,
    revenueEstimated: withRevenue.filter(
      (row) => row.revenueBasis === 'estimated',
    ).length,
    revenueAverage: withRevenue.length
      ? sum(withRevenue, 'revenue') / withRevenue.length
      : null,
    revenueMedian: median(revenues),
    completenessAverage: completeness.length
      ? completeness.reduce((total, value) => total + value, 0) /
        completeness.length
      : null,
  };
  // The graph's aggregate can include demonstration rows for a sector or a
  // city. Only fall back to the declared subject values when there is no real
  // row to compute from.
  const declared = companies.length
    ? null
    : {
        employees: valueOrNull(graph?.metrics?.employees),
        revenue: valueOrNull(graph?.metrics?.revenue),
        revenueBasis: graph?.metrics?.revenueBasis || null,
      };
  const companyIds = new Set(companies.map((row) => row.id));
  const peers = Array.isArray(graph?.neighbours)
    ? graph.neighbours.filter((peer) => companyIds.has(peer.id)).slice(0, 6)
    : [];
  const top = [...companies]
    .sort(
      (left, right) =>
        (valueOrNull(right.revenue) || 0) - (valueOrNull(left.revenue) || 0) ||
        (valueOrNull(right.employees) || 0) -
          (valueOrNull(left.employees) || 0),
    )
    .slice(0, 12)
    .map((row) => ({
      name: row.name,
      city: row.city || null,
      sector: row.sector || null,
      employees: valueOrNull(row.employees),
      revenue: valueOrNull(row.revenue),
      revenueBasis: row.revenueBasis || null,
      completeness: valueOrNull(row.completeness),
    }));
  const dimensionState = dimensionsOf(graph);
  return {
    kind: 'quantitative',
    title: `Étude quantitative — ${studyName(subject, graph)}`,
    scope: scopeFor(subject, graph, companies, scoped.excludedDemos),
    summary,
    declared,
    distribution: {
      bySector: countBy(companies, 'sector').slice(0, 12),
      byCity: countBy(companies, 'city').slice(0, 12),
    },
    top,
    peers: peers.map((peer) => ({
      name: peer.name || null,
      city: peer.city || null,
      sector: peer.sector || null,
      score: valueOrNull(peer.score),
      shared: Array.isArray(peer.shared) ? peer.shared : [],
      distanceKm: valueOrNull(peer.distanceKm),
    })),
    coverage: {
      employees: {
        count: withEmployees.length,
        rate: rate(withEmployees.length, companies.length),
      },
      revenue: {
        count: withRevenue.length,
        rate: rate(withRevenue.length, companies.length),
      },
      quantitativeAny: {
        count: withAny.length,
        rate: rate(withAny.length, companies.length),
      },
    },
    dimensions: dimensionState,
    basis: 'observed + derived',
    method:
      'Comptages, sommes, moyennes et médianes sur les lignes réelles du livre. Aucune valeur manquante n’est extrapolée.',
    limitations: [
      companies.length
        ? null
        : 'Aucune ligne réelle dans le périmètre : seules les valeurs déclarées du sujet sont disponibles.',
      withRevenue.length < companies.length
        ? 'Le revenu n’est pas connu pour toutes les entreprises ; les agrégats de revenu portent sur le sous-ensemble renseigné.'
        : null,
      dimensionState.missing.length
        ? `Dimensions sans données : ${dimensionState.missing.join(', ')}.`
        : null,
    ].filter(Boolean),
  };
}

const STOPWORDS = new Set(
  `a au aux avec ce ces cette dans de des du elle en et eux il ils je la le les leur lui ma mais me même mes moi mon ne nos notre nous on ou où par pas pour qu que qui sa se ses son sur ta te tes toi ton tu un une vos votre vous c d j l à m n s t y the and for with from this that these those les des pour dans sur une des est sont être avoir plus moins très chez entre`
    .split(/\s+/)
    .filter(Boolean),
);

function termsOf(rows) {
  const counts = new Map();
  for (const row of rows) {
    const corpus = [row.description, row.products, row.services]
      .map((value) => text(value, 5000))
      .filter(Boolean)
      .join(' ');
    const tokens = new Set(
      corpus
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .split(/[^a-z0-9]+/),
    );
    for (const token of tokens) {
      if (token.length < 3 || STOPWORDS.has(token)) continue;
      counts.set(token, (counts.get(token) || 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([term, count]) => ({ term, count, share: rate(count, rows.length) }))
    .sort(
      (left, right) =>
        right.count - left.count || left.term.localeCompare(right.term),
    )
    .slice(0, 15);
}

/**
 * Qualitative study: declared profiles and terms, with explicit field coverage.
 * No sentiment, intent or growth interpretation is produced.
 */
export function buildQualitativeStudy({ subject, graph, rows = [] } = {}) {
  const scoped = scopedRows(rows);
  const companies = scoped.rows;
  const withDescription = companies.filter((row) => text(row.description));
  const withProducts = companies.filter((row) => text(row.products));
  const withServices = companies.filter((row) => text(row.services));
  const withDirector = companies.filter((row) => text(row.director));
  const withContact = companies.filter(
    (row) => text(row.phone) || text(row.email) || text(row.linkedin),
  );
  const withWebsite = companies.filter((row) => text(row.website));
  const dimensions = dimensionsOf(graph);
  const profiles = [...companies]
    .filter((row) =>
      [
        row.description,
        row.products,
        row.services,
        row.director,
        row.website,
      ].some((value) => text(value)),
    )
    .sort(
      (left, right) =>
        (Number(right.completeness) || 0) - (Number(left.completeness) || 0),
    )
    .slice(0, 12)
    .map((row) => ({
      name: row.name,
      city: row.city || null,
      sector: row.sector || null,
      description: text(row.description, 600),
      products: text(row.products, 400),
      services: text(row.services, 400),
      director: text(row.director, 180),
      website: text(row.website, 240),
      hasContact: Boolean(
        text(row.phone) || text(row.email) || text(row.linkedin),
      ),
      completeness: valueOrNull(row.completeness),
    }));
  return {
    kind: 'qualitative',
    title: `Étude qualitative — ${studyName(subject, graph)}`,
    scope: scopeFor(subject, graph, companies, scoped.excludedDemos),
    coverage: {
      description: {
        count: withDescription.length,
        rate: rate(withDescription.length, companies.length),
      },
      products: {
        count: withProducts.length,
        rate: rate(withProducts.length, companies.length),
      },
      services: {
        count: withServices.length,
        rate: rate(withServices.length, companies.length),
      },
      director: {
        count: withDirector.length,
        rate: rate(withDirector.length, companies.length),
      },
      contact: {
        count: withContact.length,
        rate: rate(withContact.length, companies.length),
      },
      website: {
        count: withWebsite.length,
        rate: rate(withWebsite.length, companies.length),
      },
    },
    terms: termsOf(companies),
    profiles,
    dimensions,
    basis: 'declared text',
    method:
      'Profils et termes extraits des champs texte déclarés. Aucun sentiment, aucune intention et aucune croissance ne sont déduits.',
    limitations: [
      companies.length
        ? null
        : 'Aucune ligne réelle dans le périmètre : aucun texte déclaré à analyser.',
      profiles.length
        ? null
        : 'Aucun profil textuel renseigné dans le périmètre.',
      dimensions.missing.length
        ? `Dimensions sans données : ${dimensions.missing.join(', ')}.`
        : null,
    ].filter(Boolean),
  };
}

export function buildStudy({ kind, subject, graph, rows = [] } = {}) {
  if (!STUDY_KINDS.includes(kind))
    throw Object.assign(new Error(`Type d’étude inconnu: ${kind}`), {
      code: 'BAD_STUDY_KIND',
    });
  return kind === 'quantitative'
    ? buildQuantitativeStudy({ subject, graph, rows })
    : buildQualitativeStudy({ subject, graph, rows });
}

export { STUDY_KINDS };
