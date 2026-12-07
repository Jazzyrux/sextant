/**
 * Merge engine — one company, one row.
 *
 * `dedupe.js` reports duplicate groups and leaves the decision to an operator.
 * This module takes that decision: it groups the rows that describe the same
 * company, resolves every field into a golden record, and absorbs the others
 * as aliases. Nothing is deleted blindly — each absorbed id keeps its source,
 * its register id and its name, so provenance survives the merge.
 *
 * Matching is deliberately asymmetric:
 *
 *   strong   a register identifier (LEI, SIRET), a website host or a phone
 *            number. Those identify the company itself, so the name may differ
 *            ("SAS Acme" / "ACME FRANCE") and the rows still merge.
 *   weak     a normalised name. Two rows with the same name in the same country
 *            only merge when they also share a place (`sameEntity`), because
 *            five French companies are legitimately called "CONSEIL".
 */

import { normalizeName } from './dedupe.js';
import { identityKeys, phoneKey, websiteHost } from './identity.js';
import { sourceRank } from './store.js';

// Kept exported here because the rest of the engine (and its callers) read the
// comparison helpers from this module; the definitions live with the identity
// keys so an importer and the merge engine cannot disagree about a key.
export { phoneKey, websiteHost };

/**
 * The record fields the merge arbitrates, in the shape the store decodes
 * (camelCase). Provenance and bookkeeping columns are not arbitrated: a merge
 * never changes what a row is, only what it knows.
 */
export const MERGE_FIELDS = Object.freeze([
  'name',
  'legalName',
  'country',
  'region',
  'city',
  'postalCode',
  'address',
  'lat',
  'lon',
  'sector',
  'subsector',
  'industry',
  'products',
  'services',
  'website',
  'phone',
  'email',
  'employees',
  'employeesBand',
  'revenue',
  'revenueCurrency',
  'revenueBasis',
  'revenueYear',
  'founded',
  'linkedin',
  'facebook',
  'instagram',
  'tiktok',
  'twitter',
  'description',
  'openingHours',
  'logo',
  'director',
]);

/** A comparison-safe identifier: letters and digits only, upper case. */
function normalizeId(value) {
  const text = String(value ?? '')
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '');
  return text.length >= 5 ? text : null;
}

/**
 * The identity keys a row carries, strongest first. `kind` is what the report
 * shows; `key` is what the union-find joins on.
 */
/** An LEI found in a registry URL (`…/lei/969500VE80HQVNGV8X92`). */
function leiFromUrl(value) {
  const match =
    /\/(?:lei-records|lei|entities)\/([0-9A-Z]{18,20})(?:\/|$)/i.exec(
      String(value || ''),
    );
  return match ? match[1].toUpperCase() : null;
}

/**
 * The LEI a row carries, wherever the source put it: the identifier column, the
 * evidence it was imported with, or the GLEIF URL it came from. A source that
 * quotes the LEI of another entity is a real rapprochement signal, so it is
 * worth reading three fields rather than one.
 */
export function leiOf(company) {
  const candidates = [
    company?.sourceId,
    company?.registryId,
    company?.evidence?.lei,
    leiFromUrl(company?.registryUrl),
  ];
  for (const candidate of candidates) {
    const id = normalizeId(candidate);
    if (id && /^[0-9A-Z]{18,20}$/.test(id) && /\d/.test(id)) return id;
  }
  return null;
}

export function identifiers(company) {
  // The keys that survive a register boundary — LEI, national number, VAT,
  // website host, phone — live in `identity.js`, so the importer that fills the
  // columns and the engine that joins on them cannot drift apart.
  return identityKeys(company);
}

/**
 * How much two street addresses describe the same place, 0 → 1.
 * Token overlap on the shortest address, with the words every address uses
 * removed: "1 rue de la Paix" and "1 RUE DE LA PAIX" score 1, while two
 * branches of a chain on the same avenue score much lower.
 */
export function addressSimilarity(left, right) {
  const STOP = new Set([
    'de',
    'du',
    'des',
    'la',
    'le',
    'les',
    'the',
    'of',
    'and',
    'et',
    'calle',
    'av',
    'avenida',
    'rue',
    'via',
    'boulevard',
    'bd',
    'street',
    'st',
  ]);
  const tokens = (value) =>
    new Set(
      normalizeName(value)
        .split(' ')
        .filter((token) => token && !STOP.has(token)),
    );
  const a = tokens(left);
  const b = tokens(right);
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const token of a) if (b.has(token)) shared += 1;
  return shared / Math.min(a.size, b.size);
}

/** How complete and how reliable a row is; higher wins the golden slot. */
export function rowScore(row) {
  const filled = MERGE_FIELDS.reduce(
    (total, field) =>
      total +
      (row[field] !== null && row[field] !== undefined && row[field] !== ''
        ? 1
        : 0),
    0,
  );
  return {
    filled,
    rank: sourceRank(row?.source),
    completeness: Number(row?.completeness) || 0,
    located: Number.isFinite(row?.lat) && Number.isFinite(row?.lon) ? 1 : 0,
    demo: row?.demo ? 1 : 0,
  };
}

function compareRows(left, right) {
  const a = rowScore(left);
  const b = rowScore(right);
  return (
    a.demo - b.demo ||
    b.completeness - a.completeness ||
    b.rank - a.rank ||
    b.filled - a.filled ||
    b.located - a.located ||
    String(left.id).localeCompare(String(right.id))
  );
}

/**
 * Groups of rows that describe the same company. Only groups of two or more are
 * returned, with the reason that joined them.
 *
 * @param {Array<object>} rows company records as the store returns them
 * @param {{bucketLimit?: number}} [options] a name bucket larger than this is
 *   left to the strong identifiers: comparing every pair of 5 000 homonyms is
 *   quadratic for no gain.
 */
export function findMergeClusters(
  rows,
  { bucketLimit = 400, stats = null } = {},
) {
  // Optional out-parameter: the report says how many keys of each kind the book
  // actually carries, which is what explains a zero ("0 lien LEI" because no
  // second source publishes an LEI). Tests that only want the groups skip it.
  if (stats) {
    stats.keys = { lei: 0, registry: 0, domain: 0, phone: 0, name: 0 };
    stats.unions = { lei: 0, registry: 0, domain: 0, phone: 0, name: 0 };
    stats.carriers = { lei: 0 };
    for (const row of rows) if (leiOf(row)) stats.carriers.lei += 1;
  }
  const parent = new Map();
  const reasons = new Map();
  const find = (id) => {
    let current = id;
    while (parent.get(current) !== current) current = parent.get(current);
    let node = id;
    while (parent.get(node) !== current) {
      const next = parent.get(node);
      parent.set(node, current);
      node = next;
    }
    return current;
  };
  const union = (left, right, reason) => {
    const a = find(left);
    const b = find(right);
    if (a === b) {
      reasons.get(a)?.add(reason);
      return;
    }
    if (stats?.unions[reason] !== undefined) stats.unions[reason] += 1;
    const [root, child] = a.localeCompare(b) <= 0 ? [a, b] : [b, a];
    parent.set(child, root);
    const merged = new Set([
      ...(reasons.get(root) || []),
      ...(reasons.get(child) || []),
      reason,
    ]);
    reasons.delete(child);
    reasons.set(root, merged);
  };

  for (const row of rows) {
    if (!row?.id) continue;
    parent.set(row.id, parent.get(row.id) ?? row.id);
    if (!reasons.has(row.id)) reasons.set(row.id, new Set());
  }

  const byId = new Map(rows.filter((row) => row?.id).map((row) => [row.id, row]));
  /**
   * A phone number identifies a line, not always a company: a shared switchboard
   * answers for a group. The join therefore also asks for a shared place or a
   * name that contains the other ("Garage Duval" / "Garage Duval et Fils").
   */
  /**
   * Some keys identify a brand, not a company: every Smart Fit gym in Mexico
   * publishes `smartfit.com.mx`, and a franchise's switchboard answers for all
   * its branches. A domain or a phone therefore only joins two rows whose names
   * are compatible or whose address is the same place; without that guard, the
   * merge would collapse 3 000 gyms into one row.
   */
  const nameContains = (left, right) => {
    const a = normalizeName(left?.name);
    const b = normalizeName(right?.name);
    return Boolean(a && b && (a.includes(b) || b.includes(a)));
  };
  const samePostal = (left, right) => {
    const a = String(left?.postalCode || '').replace(/\s+/g, '');
    const b = String(right?.postalCode || '').replace(/\s+/g, '');
    return Boolean(a && b && a === b);
  };
  const sameCity = (left, right) => {
    const a = normalizeName(left?.city);
    const b = normalizeName(right?.city);
    return Boolean(a && b && a === b);
  };
  /**
   * A register that publishes two rows with the same phone or the same site is
   * publishing two establishments, not a duplicate: only a *different* source
   * can turn a domain or a switchboard into a rapprochement. Weak name matches
   * follow the same rule, which is what keeps 20 identically named arcades in
   * one Mexican town 20 rows.
   */
  const sameSource = (left, right) => {
    const a = String(left?.source || '');
    const b = String(right?.source || '');
    return Boolean(a && b && a === b);
  };
  const compatible = (left, right, kind) => {
    if (!left || !right) return false;
    if (kind !== 'registry' && sameSource(left, right)) return false;
    if (
      String(left.country || '').toUpperCase() !==
      String(right.country || '').toUpperCase()
    )
      return false;
    // Same name is trivially contained in itself: for the name rule, the place
    // has to carry the match on its own.
    if (kind === 'name') {
      if (addressSimilarity(left?.address, right?.address) >= 0.6) return true;
      // Two address-less rows sharing a name, a town and a postal code are the
      // same entry published twice; a shared postal code alone is not enough,
      // and two branches of one chain in one shopping centre share all three.
      if (
        !left?.address &&
        !right?.address &&
        sameCity(left, right) &&
        samePostal(left, right)
      )
        return true;
      return false;
    }
    // A website or a switchboard is a brand, not a company: every branch of a
    // chain shares it. The join therefore needs both a compatible name and a
    // place that agrees, otherwise Rossmann, Albert or Iceland collapse every
    // shop of the chain into one row. The address alone is not enough either:
    // a franchise registers all its shops at the same head office.
    if (!nameContains(left, right)) return false;
    return (
      samePostal(left, right) ||
      sameCity(left, right) ||
      addressSimilarity(left?.address, right?.address) >= 0.6
    );
  };

  // An identifier — LEI, SIREN, SIRET, CNPJ, VAT — identifies the company
  // itself, so the name may differ and the rows still merge. A website or a
  // phone identifies a brand or a switchboard: those still need a compatible
  // name or place.
  const STRONG_KINDS = new Set([
    'lei',
    'registry',
    'registration',
    'siren',
    'siret',
    'cnpj',
    'abn',
    'vat',
    'orgnr',
    'cvr',
    'ytunnus',
    'registrikood',
    'cro',
    'corp',
    'corporate',
    'rut',
    'nit',
    'rfc',
    'uen',
    'company',
    'ein',
  ]);

  // A national number identifies a company, not a row: two rows of *the same*
  // source that disagree on the name while sharing a national id are a data
  // error in that source (a GLEIF record copying a registration number), not a
  // duplicate to absorb. Only a different register may confirm it.
  const NATIONAL_KINDS = new Set([
    'siren',
    'siret',
    'cnpj',
    'abn',
    'orgnr',
    'cvr',
    'ytunnus',
    'registrikood',
    'cro',
    'corp',
    'corporate',
    'rut',
    'nit',
    'rfc',
    'uen',
    'company',
    'ein',
    'registration',
  ]);

  const owner = new Map();
  for (const row of rows) {
    if (!row?.id) continue;
    for (const { kind, key } of identifiers(row)) {
      const first = owner.get(key);
      if (!first) {
        owner.set(key, row.id);
        if (stats) stats.keys[kind] = (stats.keys[kind] || 0) + 1;
        continue;
      }
      // An identifier — LEI, SIRET, register id — identifies the company itself:
      // the name may differ and the rows still merge. Weaker keys are checked.
      if (NATIONAL_KINDS.has(kind)) {
        // A national number is decisive only when the two rows also agree on a
        // name or a place. Sources copy numbers wrongly (a GLEIF record once
        // claimed a SIREN that SIRENE assigns to a water syndicate), and a
        // silent merge on a mistyped digit is unrecoverable for the reader.
        if (sameSource(byId.get(first), row)) continue;
        if (!compatible(byId.get(first), row, 'domain')) continue;
      }
      if (!STRONG_KINDS.has(kind) && !compatible(byId.get(first), row, kind))
        continue;
      union(first, row.id, kind);
    }
  }

  // Weak key: same normalised name in the same country, sharing a place.
  // A name that says nothing ("sans nom", "sin nombre") is not an identity:
  // a hundred unnamed shops in one town are a hundred different shops.
  const GENERIC_NAME =
    /^(sans nom|sin nombre|sem nome|no name|unknown|inconnu|n a|snc|test|autre|otro)$/;
  const buckets = new Map();
  for (const row of rows) {
    if (!row?.id) continue;
    const nameKey = normalizeName(row.name);
    if (!nameKey || nameKey.length < 4 || GENERIC_NAME.test(nameKey)) continue;
    const country = String(row.country || '').toUpperCase().slice(0, 2);
    const bucketKey = `${nameKey}|${country}`;
    const bucket = buckets.get(bucketKey) || [];
    bucket.push(row);
    buckets.set(bucketKey, bucket);
  }
  for (const bucket of buckets.values()) {
    if (bucket.length < 2 || bucket.length > bucketLimit) continue;
    // One row per source in a weak cluster: two rows of the same register are
    // two records the register chose to publish, not a duplicate to absorb.
    const clusters = [];
    for (const row of bucket) {
      const cluster = clusters.find(
        (entry) =>
          entry.rows.some((member) => compatible(member, row, 'name')) &&
          !entry.rows.some((member) => sameSource(member, row)),
      );
      if (cluster) cluster.rows.push(row);
      else clusters.push({ rows: [row] });
    }
    for (const cluster of clusters) {
      if (cluster.rows.length < 2) continue;
      for (let index = 1; index < cluster.rows.length; index += 1)
        union(cluster.rows[0].id, cluster.rows[index].id, 'name');
    }
  }

  const groups = new Map();
  for (const row of rows) {
    if (!row?.id) continue;
    const root = find(row.id);
    const group = groups.get(root) || [];
    group.push(row);
    groups.set(root, group);
  }

  const clusters = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const root = find(group[0].id);
    clusters.push({
      rows: group,
      reasons: [...(reasons.get(root) || [])].sort(),
      keys: group.length,
    });
  }
  clusters.sort((left, right) => right.rows.length - left.rows.length);
  return clusters;
}

/**
 * Resolve one cluster into the record to keep and the aliases to absorb.
 *
 * Every field comes from the highest-ranked source that actually has it, so a
 * register's legal name and address survive while a directory's phone fills a
 * gap the register left. The golden id is the best row's, never a new one:
 * links, exports and the map keep working.
 */
export function resolveGolden(rows) {
  const ordered = rows.slice().sort(compareRows);
  const golden = { ...ordered[0] };
  // The golden id is the most complete row — links and exports keep working.
  // Each field, however, comes from the most authoritative source that has it:
  // a register's legal name beats a directory's, even on a thinner row.
  const byAuthority = ordered.slice().sort((left, right) => {
    const rank = sourceRank(right.source) - sourceRank(left.source);
    if (rank) return rank;
    const score =
      rowScore(right).completeness - rowScore(left).completeness;
    if (score) return score;
    return String(left.id).localeCompare(String(right.id));
  });
  const fieldSources = {};
  for (const field of MERGE_FIELDS) {
    const candidates = byAuthority.filter(
      (row) =>
        row[field] !== null && row[field] !== undefined && row[field] !== '',
    );
    if (!candidates.length) {
      golden[field] = null;
      continue;
    }
    golden[field] = candidates[0][field];
    fieldSources[field] = candidates[0].source || 'unknown';
  }
  golden.fieldSources = fieldSources;
  golden.demo = ordered.every((row) => row.demo);
  const absorbed = ordered.slice(1).map((row) => ({
    id: row.id,
    source: row.source,
    sourceId: row.sourceId,
    name: row.name,
  }));
  golden.evidence = {
    ...(ordered[0].evidence || {}),
    merged: absorbed.slice(0, 25),
    mergedAt: new Date().toISOString(),
  };
  return { golden, aliases: absorbed, ordered };
}

/**
 * Merge the whole book.
 *
 * @param {object} store an `openBusinessStore` instance
 * @param {{dryRun?: boolean, batchSize?: number, limit?: number}} [options]
 *   `dryRun` reports the plan without writing anything — the panel shows it
 *   before asking for the write.
 */
export function mergeBook(
  store,
  { dryRun = false, batchSize = 5000, limit = null } = {},
) {
  if (!store) throw new TypeError('mergeBook requires a store');
  const rows = [];
  for (const batch of store.iterate({ batchSize })) {
    rows.push(...batch);
    if (limit && rows.length >= limit) break;
  }
  const stats = {};
  const clusters = findMergeClusters(rows, { stats });
  const report = {
    dryRun,
    scanned: rows.length,
    clusters: clusters.length,
    absorbed: 0,
    written: 0,
    reasons: { lei: 0, registry: 0, domain: 0, phone: 0, name: 0 },
    keys: { lei: 0, registry: 0, domain: 0, phone: 0, name: 0 },
    carriers: { lei: 0 },
    links: { lei: 0, registry: 0, domain: 0, phone: 0, name: 0 },
    samples: [],
  };
  for (const cluster of clusters) {
    const { golden, aliases } = resolveGolden(cluster.rows);
    report.absorbed += aliases.length;
    for (const reason of cluster.reasons)
      if (report.reasons[reason] !== undefined) report.reasons[reason] += 1;
    if (report.samples.length < 8)
      report.samples.push({
        kept: golden.id,
        name: golden.name,
        country: golden.country,
        city: golden.city,
        source: golden.source,
        absorbed: aliases.map((alias) => ({
          id: alias.id,
          source: alias.source,
          name: alias.name,
        })),
        reasons: cluster.reasons,
      });
    if (dryRun) continue;
    store.consolidate({ golden, aliases });
    report.written += 1;
  }
  report.keys = stats.keys;
  report.carriers = stats.carriers;
  report.links = stats.unions;
  report.remaining = store.count();
  report.aliases = store.mergeStats().aliases;
  return report;
}
