import { SECTORS, haversineKm } from '../agents/sectors.js';
import { compareDistribution } from './reference.js';
import { normalizeEntityKey } from './store.js';

/**
 * One context per subject — the "graphify" the study builds for itself.
 *
 * A company, a sector, a city or an entity the user submits gets its own graph:
 * nodes for what is known (sector, place, products, people, public links, each
 * attached dataset) and edges for how they relate. Nothing is invented: an edge
 * carries the basis it comes from (`observed`, `declared`, `derived`), and a
 * dimension no source covers is listed as `missing` rather than approximated.
 *
 * The same build produces the ML context: a numeric feature vector, the
 * dimensions it covers, and the label slots that stay empty until real data
 * arrives. Similarity between two entities is a cosine over that vector — a
 * comparison, not a prediction.
 */

const round = (value, digits = 2) => {
  if (!Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};
const log1p = (value) =>
  Number.isFinite(value) && value > 0 ? Math.log1p(value) : 0;
const sectorOf = (id) =>
  SECTORS[id] || { id, label: id, arpe: null, color: null };

/** Numeric features a model can consume, all derived from stored rows. */
export function featuresOf(company) {
  return {
    logEmployees: round(log1p(company.employees), 4),
    logRevenue: round(log1p(company.revenue), 4),
    completeness: round((Number(company.completeness) || 0) / 100, 4),
    hasPhone: company.phone ? 1 : 0,
    hasEmail: company.email ? 1 : 0,
    hasWebsite: company.website ? 1 : 0,
    hasDirector: company.director ? 1 : 0,
    hasLinkedin: company.linkedin ? 1 : 0,
    located:
      Number.isFinite(company.lat) && Number.isFinite(company.lon) ? 1 : 0,
    sector: company.sector || 'other',
    city: company.city || null,
    country: company.country || null,
  };
}

const VECTOR_KEYS = [
  'logEmployees',
  'logRevenue',
  'completeness',
  'hasPhone',
  'hasEmail',
  'hasWebsite',
  'hasDirector',
  'hasLinkedin',
  'located',
];

export function vectorOf(features) {
  return VECTOR_KEYS.map((key) =>
    Number.isFinite(features[key]) ? features[key] : 0,
  );
}

/** Cosine similarity plus the shared and differing attributes behind it. */
export function similarity(left, right, { distanceKm = null } = {}) {
  const a = vectorOf(left.features);
  const b = vectorOf(right.features);
  const dot = a.reduce((sum, value, index) => sum + value * b[index], 0);
  const normA = Math.sqrt(a.reduce((sum, value) => sum + value * value, 0));
  const normB = Math.sqrt(b.reduce((sum, value) => sum + value * value, 0));
  const cosine = normA && normB ? dot / (normA * normB) : 0;
  const shared = [];
  const differences = [];
  if (left.features.sector === right.features.sector) shared.push('secteur');
  else differences.push('secteur');
  if (left.features.city && left.features.city === right.features.city)
    shared.push('ville');
  for (const key of [
    'hasWebsite',
    'hasPhone',
    'hasEmail',
    'hasDirector',
    'hasLinkedin',
  ]) {
    if (left.features[key] && right.features[key])
      shared.push(key.replace('has', '').toLowerCase());
  }
  // Same sector and same city is a stronger signal than a close vector, and a
  // nearby address is one too: fold both in rather than reporting cosine alone.
  const proximity =
    distanceKm === null ? 0 : Math.max(0, 1 - distanceKm / 50) * 0.15;
  const sectorBonus = left.features.sector === right.features.sector ? 0.15 : 0;
  const cityBonus =
    left.features.city && left.features.city === right.features.city ? 0.1 : 0;
  return {
    score: round(
      Math.min(1, cosine * 0.6 + sectorBonus + cityBonus + proximity),
      3,
    ),
    cosine: round(cosine, 3),
    shared,
    differences,
    distanceKm: distanceKm === null ? null : round(distanceKm, 1),
  };
}

function dimensionState(facts, dimension) {
  const rows = facts.filter((fact) => fact.dimension === dimension);
  return {
    dimension,
    metrics: rows.map((fact) => fact.metric),
    values: rows.length,
    status: rows.length ? 'attached' : 'missing',
  };
}

const DIMENSIONS = [
  'hr',
  'logistics',
  'finance',
  'product',
  'commercial',
  'mobility',
  'custom',
];

/**
 * @param {{store: object, intelStore: object, subject: object}} input
 *   subject: `{type:'company', id|name}` | `{type:'sector', sector}` |
 *   `{type:'city', city}` | `{type:'custom', name, city?, sector?, employees?, revenue?}`
 */
export function buildEntityGraph({ store, intelStore, subject }) {
  const type = subject?.type || 'company';
  if (type === 'company') return companyGraph({ store, intelStore, subject });
  if (type === 'sector') return sectorGraph({ store, intelStore, subject });
  if (type === 'city') return cityGraph({ store, intelStore, subject });
  if (type === 'custom') return customGraph({ store, intelStore, subject });
  throw Object.assign(new Error(`Sujet inconnu: ${type}`), {
    code: 'BAD_SUBJECT',
  });
}

function factsFor(intelStore, names) {
  const facts = [];
  for (const name of names) {
    if (!name) continue;
    for (const fact of intelStore.factsFor(name))
      facts.push({ ...fact, entity: name });
  }
  // Sources carry their dimension; the fact query is flat, so re-attach it from
  // the declaration rather than guessing a dimension from a metric name.
  const byId = new Map(
    intelStore.listSources().map((source) => [source.id, source.dimension]),
  );
  return facts.map((fact) => ({
    ...fact,
    dimension: byId.get(fact.sourceId) || 'custom',
  }));
}

function companyGraph({ store, intelStore, subject }) {
  const company =
    (subject.id ? store.get(subject.id) : null) ||
    (subject.name ? store.search({ q: subject.name, limit: 1 })[0] : null);
  if (!company)
    throw Object.assign(new Error('Entreprise introuvable dans le livre'), {
      code: 'NOT_FOUND',
    });
  const facts = factsFor(intelStore, [company.name, company.legalName]);
  const peers = store
    .search({ sector: company.sector, limit: 80 })
    .filter((row) => row.id !== company.id);
  const features = featuresOf(company);
  const ranked = peers
    .map((peer) => {
      const distanceKm =
        Number.isFinite(company.lat) && Number.isFinite(peer.lat)
          ? haversineKm(company.lat, company.lon, peer.lat, peer.lon)
          : null;
      return {
        company: peer,
        ...similarity(
          { features },
          { features: featuresOf(peer) },
          { distanceKm },
        ),
      };
    })
    .sort((left, right) => right.score - left.score);
  const neighbours = ranked.slice(0, 6);
  const sector = sectorOf(company.sector);
  const sectorRows = peers.length + 1;
  const nodes = [
    {
      id: `company:${company.id}`,
      type: 'company',
      label: company.name,
      basis: 'observed',
    },
    {
      id: `sector:${sector.id}`,
      type: 'sector',
      label: sector.label,
      basis: 'observed',
    },
  ];
  if (company.city)
    nodes.push({
      id: `city:${company.city}`,
      type: 'city',
      label: company.city,
      basis: 'observed',
    });
  if (company.country)
    nodes.push({
      id: `country:${company.country}`,
      type: 'country',
      label: company.country,
      basis: 'observed',
    });
  if (company.director)
    nodes.push({
      id: `person:${company.director}`,
      type: 'person',
      label: company.director,
      basis: 'observed',
    });
  for (const product of String(company.products || '')
    .split(/[,;/|]/)
    .map((token) => token.trim())
    .filter(Boolean)
    .slice(0, 8))
    nodes.push({
      id: `product:${product.toLowerCase()}`,
      type: 'product',
      label: product,
      basis: 'observed',
    });
  for (const [key, label] of [
    ['website', 'site'],
    ['linkedin', 'linkedin'],
    ['facebook', 'facebook'],
    ['instagram', 'instagram'],
  ]) {
    if (company[key])
      nodes.push({
        id: `link:${key}`,
        type: 'link',
        label,
        url: company[key],
        basis: 'observed',
      });
  }
  const dimensionNodes = DIMENSIONS.map((dimension) => {
    const state = dimensionState(facts, dimension);
    return {
      id: `dimension:${dimension}`,
      type: 'dimension',
      label: dimension,
      status: state.status,
    };
  });
  const edges = [
    {
      from: `company:${company.id}`,
      to: `sector:${sector.id}`,
      relation: 'in_sector',
      basis: 'observed',
    },
  ];
  if (company.city)
    edges.push({
      from: `company:${company.id}`,
      to: `city:${company.city}`,
      relation: 'in_city',
      basis: 'observed',
    });
  if (company.country)
    edges.push({
      from: `company:${company.id}`,
      to: `country:${company.country}`,
      relation: 'in_country',
      basis: 'observed',
    });
  if (company.director)
    edges.push({
      from: `company:${company.id}`,
      to: `person:${company.director}`,
      relation: 'directed_by',
      basis: 'observed',
    });
  for (const product of nodes.filter((node) => node.type === 'product'))
    edges.push({
      from: `company:${company.id}`,
      to: product.id,
      relation: 'produces',
      basis: 'observed',
    });
  for (const peer of neighbours)
    edges.push({
      from: `company:${company.id}`,
      to: `company:${peer.company.id}`,
      relation: 'nearest_peer',
      weight: peer.score,
      basis: 'derived',
    });
  for (const node of dimensionNodes.filter(
    (entry) => entry.status === 'attached',
  ))
    edges.push({
      from: `company:${company.id}`,
      to: node.id,
      relation: 'has_facts',
      basis: 'declared',
    });

  const graph = {
    subject: { type: 'company', id: company.id, name: company.name },
    nodes: [...nodes, ...dimensionNodes],
    edges,
    metrics: {
      sector: sector.id,
      sectorLabel: sector.label,
      city: company.city,
      employees: company.employees,
      revenue: company.revenue,
      revenueBasis: company.revenueBasis || null,
      completeness: company.completeness,
      confidence: company.confidence,
      sectorPeers: sectorRows,
      rankInSector: ranked.length
        ? Number.isFinite(company.revenue)
          ? ranked.filter(
              (peer) => (peer.company.revenue || 0) > company.revenue,
            ).length + 1
          : null
        : 1,
    },
    neighbours: neighbours.map((peer) => ({
      id: peer.company.id,
      name: peer.company.name,
      city: peer.company.city,
      sector: peer.company.sector,
      score: peer.score,
      shared: peer.shared,
      distanceKm: peer.distanceKm,
    })),
    ml: {
      features: { ...features, vector: vectorOf(features) },
      dimensions: dimensionState_All(facts),
      labelSlots: ['market_share', 'churn', 'growth'],
      labels: {},
      basis: 'derived',
      note: 'Vecteur calculé sur les champs du livre ; aucun modèle n’est entraîné ni appliqué.',
    },
    facts: facts.map((fact) => ({
      source: fact.sourceId,
      dimension: fact.dimension,
      metric: fact.metric,
      value: fact.value,
      unit: fact.unit,
    })),
    missing: DIMENSIONS.filter(
      (dimension) => !facts.some((fact) => fact.dimension === dimension),
    ),
  };
  return { subjectKey: `company:${company.id}`, subject: graph.subject, graph };
}

function dimensionState_All(facts) {
  return DIMENSIONS.map((dimension) => dimensionState(facts, dimension));
}

function sectorGraph({ store, intelStore, subject }) {
  const sector = sectorOf(subject.sector);
  const rows = store.search({ sector: sector.id, limit: 2000 });
  if (!rows.length)
    throw Object.assign(new Error('Secteur vide dans le livre'), {
      code: 'EMPTY',
    });
  const facts = factsFor(
    intelStore,
    rows.map((row) => row.name),
  );
  const byCity = new Map();
  for (const row of rows)
    if (row.city) byCity.set(row.city, (byCity.get(row.city) || 0) + 1);
  const places = [...byCity.keys()].map((name) => ({
    name,
    country: rows.find((row) => row.city === name)?.country || null,
  }));
  const comparison = compareDistribution({ places, observed: byCity });
  const byCompany = new Map();
  for (const row of rows)
    if (row.name) byCompany.set(row.name, (byCompany.get(row.name) || 0) + 1);
  const top = [...rows]
    .sort((left, right) => (right.revenue || 0) - (left.revenue || 0))
    .slice(0, 10);
  const nodes = [
    {
      id: `sector:${sector.id}`,
      type: 'sector',
      label: sector.label,
      basis: 'observed',
    },
    ...top.map((row) => ({
      id: `company:${row.id}`,
      type: 'company',
      label: row.name,
      basis: 'observed',
    })),
    ...comparison.rows.slice(0, 10).map((row) => ({
      id: `city:${row.name}`,
      type: 'city',
      label: row.name,
      basis: 'observed',
    })),
  ];
  const edges = top.map((row) => ({
    from: `company:${row.id}`,
    to: `sector:${sector.id}`,
    relation: 'in_sector',
    basis: 'observed',
  }));
  return {
    subjectKey: `sector:${sector.id}`,
    subject: { type: 'sector', sector: sector.id },
    graph: {
      subject: { type: 'sector', sector: sector.id, label: sector.label },
      nodes,
      edges,
      metrics: {
        companies: rows.length,
        cities: byCity.size,
        revenue: rows.reduce(
          (sum, row) => sum + (Number.isFinite(row.revenue) ? row.revenue : 0),
          0,
        ),
        employees: rows.reduce(
          (sum, row) =>
            sum + (Number.isFinite(row.employees) ? row.employees : 0),
          0,
        ),
        reportedRevenue: rows.filter((row) => row.revenue_basis === 'reported')
          .length,
      },
      comparison,
      top: top.map((row) => ({
        id: row.id,
        name: row.name,
        city: row.city,
        revenue: row.revenue,
        revenueBasis: row.revenueBasis || null,
      })),
      ml: {
        features: {
          companies: rows.length,
          cities: byCity.size,
          penetration: round(
            byCity.size / Math.max(1, comparison.rows.length),
            3,
          ),
          averageCompleteness: round(
            rows.reduce((sum, row) => sum + (row.completeness || 0), 0) /
              rows.length,
            1,
          ),
        },
        dimensions: dimensionState_All(facts),
        basis: 'derived',
      },
      missing: DIMENSIONS.filter(
        (dimension) => !facts.some((fact) => fact.dimension === dimension),
      ),
    },
  };
}

function cityGraph({ store, intelStore, subject }) {
  const city = String(subject.city || '').trim();
  if (!city)
    throw Object.assign(new Error('Ville requise'), { code: 'BAD_SUBJECT' });
  const rows = store.search({ city, limit: 2000 });
  if (!rows.length)
    throw Object.assign(new Error('Ville vide dans le livre'), {
      code: 'EMPTY',
    });
  const facts = factsFor(
    intelStore,
    rows.map((row) => row.name),
  );
  const bySector = new Map();
  for (const row of rows)
    bySector.set(row.sector, (bySector.get(row.sector) || 0) + 1);
  const sectors = [...bySector.entries()]
    .map(([id, count]) => ({
      id,
      label: sectorOf(id).label,
      count,
      share: round(count / rows.length, 3),
    }))
    .sort((left, right) => right.count - left.count);
  return {
    subjectKey: `city:${city}`,
    subject: { type: 'city', city },
    graph: {
      subject: { type: 'city', city },
      nodes: [
        { id: `city:${city}`, type: 'city', label: city, basis: 'observed' },
        ...sectors.map((sector) => ({
          id: `sector:${sector.id}`,
          type: 'sector',
          label: sector.label,
          basis: 'observed',
        })),
      ],
      edges: sectors.map((sector) => ({
        from: `city:${city}`,
        to: `sector:${sector.id}`,
        relation: 'hosts',
        weight: sector.count,
        basis: 'observed',
      })),
      metrics: {
        companies: rows.length,
        located: rows.filter((row) => Number.isFinite(row.lat)).length,
        sectors: sectors.length,
        revenue: rows.reduce(
          (sum, row) => sum + (Number.isFinite(row.revenue) ? row.revenue : 0),
          0,
        ),
      },
      sectors,
      ml: {
        features: { companies: rows.length, sectors: sectors.length },
        dimensions: dimensionState_All(facts),
        basis: 'derived',
      },
      missing: DIMENSIONS.filter(
        (dimension) => !facts.some((fact) => fact.dimension === dimension),
      ),
    },
  };
}

function customGraph({ store, intelStore, subject }) {
  const name = String(subject.name || '').trim();
  if (!name)
    throw Object.assign(
      new Error('Un nom est requis pour une entité soumise'),
      { code: 'BAD_SUBJECT' },
    );
  const existing = store.search({ q: name, limit: 1 })[0] || null;
  const entity = {
    id: existing?.id || `custom:${normalizeEntityKey(name)}`,
    name,
    sector: subject.sector || existing?.sector || 'other',
    city: subject.city || existing?.city || null,
    country: subject.country || existing?.country || null,
    employees: subject.employees ?? existing?.employees ?? null,
    revenue: subject.revenue ?? existing?.revenue ?? null,
    completeness: existing?.completeness ?? null,
    phone: existing?.phone ?? null,
    email: existing?.email ?? null,
    website: subject.website || existing?.website || null,
    director: existing?.director ?? null,
    linkedin: existing?.linkedin ?? null,
    lat: existing?.lat ?? null,
    lon: existing?.lon ?? null,
  };
  const features = featuresOf(entity);
  const facts = factsFor(intelStore, [name]);
  return {
    subjectKey: `custom:${normalizeEntityKey(name)}`,
    subject: { type: 'custom', name },
    graph: {
      subject: { type: 'custom', name, linked: Boolean(existing) },
      nodes: [
        {
          id: `entity:${entity.id}`,
          type: 'entity',
          label: name,
          basis: existing ? 'observed' : 'declared',
        },
        {
          id: `sector:${entity.sector}`,
          type: 'sector',
          label: sectorOf(entity.sector).label,
          basis: 'declared',
        },
        ...(entity.city
          ? [
              {
                id: `city:${entity.city}`,
                type: 'city',
                label: entity.city,
                basis: 'declared',
              },
            ]
          : []),
        ...dimensionState_All(facts).map((state) => ({
          id: `dimension:${state.dimension}`,
          type: 'dimension',
          label: state.dimension,
          status: state.status,
        })),
      ],
      edges: [
        {
          from: `entity:${entity.id}`,
          to: `sector:${entity.sector}`,
          relation: 'in_sector',
          basis: 'declared',
        },
        ...(entity.city
          ? [
              {
                from: `entity:${entity.id}`,
                to: `city:${entity.city}`,
                relation: 'in_city',
                basis: 'declared',
              },
            ]
          : []),
      ],
      metrics: {
        sector: entity.sector,
        sectorLabel: sectorOf(entity.sector).label,
        city: entity.city,
        employees: entity.employees,
        revenue: entity.revenue,
        revenueBasis: subject.revenue
          ? 'declared'
          : existing?.revenue_basis || null,
        linkedToBook: Boolean(existing),
      },
      ml: {
        features: { ...features, vector: vectorOf(features) },
        dimensions: dimensionState_All(facts),
        labelSlots: ['market_share', 'churn', 'growth'],
        labels: {},
        basis: 'derived',
      },
      facts: facts.map((fact) => ({
        source: fact.sourceId,
        dimension: fact.dimension,
        metric: fact.metric,
        value: fact.value,
        unit: fact.unit,
      })),
      missing: DIMENSIONS.filter(
        (dimension) => !facts.some((fact) => fact.dimension === dimension),
      ),
    },
  };
}

/** Entities closest to a subject's vector, across the whole book. */
export function similarEntities({ store, subject, limit = 10 }) {
  const anchor =
    (subject.id ? store.get(subject.id) : null) ||
    (subject.name ? store.search({ q: subject.name, limit: 1 })[0] : null);
  if (!anchor) return [];
  const features = featuresOf(anchor);
  return store
    .search({ sector: null, limit: 2000 })
    .filter((row) => row.id !== anchor.id)
    .map((row) => {
      const distanceKm =
        Number.isFinite(anchor.lat) && Number.isFinite(row.lat)
          ? haversineKm(anchor.lat, anchor.lon, row.lat, row.lon)
          : null;
      return {
        row,
        ...similarity(
          { features },
          { features: featuresOf(row) },
          { distanceKm },
        ),
      };
    })
    .sort((left, right) => right.score - left.score)
    .slice(0, limit)
    .map((entry) => ({
      id: entry.row.id,
      name: entry.row.name,
      city: entry.row.city,
      sector: entry.row.sector,
      score: entry.score,
      shared: entry.shared,
      distanceKm: entry.distanceKm,
    }));
}
