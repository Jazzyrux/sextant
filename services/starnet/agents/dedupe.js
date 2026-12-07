/**
 * Duplicate detection over the book.
 *
 * Registers overlap: the same bakery arrives from OpenStreetMap, SIRENE and a
 * website crawl with three spellings. This finds the groups; it never merges
 * them. Merging is a decision (which address, which phone, which source wins),
 * so the tool reports and the operator decides.
 *
 * The key is deliberately conservative: accents, case, punctuation, legal-form
 * suffixes and spacing are ignored; everything else must match, and two records
 * in different countries are never grouped.
 */

const ACCENTS = /[\u0300-\u036f]/g;
const LEGAL_FORMS =
  /\b(sarl|sas|sasu|sa|eurl|sci|scp|snc|gie|gmbh|ag|kg|ohg|ug|ltd|limited|plc|llc|inc|corp|bv|nv|ab|oy|oyj|as|aps|spa|srl|srls|lda|sl|pte|pty|sro|zrt|kft|doo|ad|ae)\.?\b/g;

const namePart = (value) =>
  String(value || '')
    .normalize('NFD')
    .replace(ACCENTS, '')
    .toLowerCase()
    .replace(/&/g, ' et ')
    .replace(LEGAL_FORMS, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** The comparison key of a company name: no legal form, no accents, no noise. */
export function normalizeName(name) {
  return namePart(name);
}

export const place = (row) => ({
  city: normalizeName(row.city),
  postal: String(row.postalCode || '').replace(/\s+/g, ''),
  website: normalizeWebsite(row.website),
  phone: String(row.phone || '').replace(/[^0-9+]/g, ''),
});

function normalizeWebsite(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/.*$/, '');
}

/**
 * Two records only describe the same company if their names match **and** they
 * share a place or a contact point. A name alone is not enough: five unrelated
 * French companies are legitimately called "CONSEIL", in five different towns.
 */
export function sameEntity(left, right) {
  if (left.website && left.website === right.website) return true;
  if (left.phone && left.phone === right.phone) return true;
  if (left.postal && left.postal === right.postal) return true;
  if (left.city && left.city === right.city) return true;
  return false;
}

/**
 * @param {Array<object>} rows companies as the store returns them
 * @returns {{groups: Array<object>, groups_count: number, duplicate_rows: number}}
 */
export function duplicateGroups(rows = []) {
  const buckets = new Map();
  for (const row of rows) {
    const key = `${normalizeName(row.name)}|${String(row.country || '').toUpperCase()}`;
    if (!key || key.startsWith('|')) continue;
    const bucket = buckets.get(key) || [];
    bucket.push(row);
    buckets.set(key, bucket);
  }
  const groups = [];
  for (const [key, bucket] of buckets) {
    if (bucket.length < 2) continue;
    // Cluster the bucket by place or contact: one name, several real companies.
    const clusters = [];
    for (const row of bucket) {
      const view = place(row);
      const cluster = clusters.find((entry) =>
        entry.rows.some((member) => sameEntity(place(member), view)),
      );
      if (cluster) {
        cluster.rows.push(row);
        cluster.places.push(view);
      } else clusters.push({ rows: [row], places: [view] });
    }
    for (const cluster of clusters) {
      if (cluster.rows.length < 2) continue;
      const best = cluster.rows
        .slice()
        .sort(
          (left, right) =>
            Number(right.completeness || 0) - Number(left.completeness || 0),
        )[0];
      groups.push({
        key: `${key}|${cluster.places[0].city || cluster.places[0].postal || 'contact'}`,
        name: best.name,
        country: best.country || null,
        city: best.city || null,
        count: cluster.rows.length,
        ids: cluster.rows.map((row) => row.id),
        sources: [
          ...new Set(cluster.rows.map((row) => row.source).filter(Boolean)),
        ],
        best: best.id,
        completeness: best.completeness ?? null,
      });
    }
  }
  groups.sort(
    (left, right) =>
      right.count - left.count || left.name.localeCompare(right.name),
  );
  const duplicate_rows = groups.reduce(
    (sum, group) => sum + group.count - 1,
    0,
  );
  return { groups, groups_count: groups.length, duplicate_rows };
}
