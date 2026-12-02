#!/usr/bin/env node
/**
 * Backfill a CKAN portal whose `start` cursor is capped (HTTP 429
 * "Pagination limit exceeded"). The catalog is partitioned by organization,
 * each partition is read from `start=0`, and packages are upserted with the
 * same compact shape as `ckan-census scan`.
 *
 *   node scripts/ckan-census-organizations.mjs dp:data-catalogue-suisse-government
 */
import { compactDataset, openCensus, closeCensus, readSurvey } from '../services/pipeline/ckanCensus.mjs';

const portalId = process.argv[2];
if (!portalId) {
  console.error('usage: node scripts/ckan-census-organizations.mjs <portal-id>');
  process.exit(1);
}
const portal = readSurvey().find((entry) => entry.id === portalId);
if (!portal) {
  console.error(`portail absent du survey : ${portalId}`);
  process.exit(1);
}
const base = portal.base.replace(/\/+$/, '');
const action = /\/api$/.test(base) ? `${base}/3/action` : `${base}/api/3/action`;
const headers = { Accept: 'application/json', 'User-Agent': 'Sextant CKAN census' };

async function json(url) {
  const response = await fetch(url, { headers });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body = await response.json();
  if (body?.success === false)
    throw new Error(String(body?.error?.message || 'action refusée'));
  return body.result;
}

async function main() {
  const db = openCensus();
  try {
    // `organization_list` is capped at 25 by this portal even with limit=1000.
    // The search facet returns every organization, with its package count.
    const facets = await json(
      `${action}/package_search?rows=0&facet.field=%5B%22organization%22%5D&facet.limit=1000`,
    );
    const organizations = Object.entries(facets?.facets?.organization || {}).map(
      ([name, count]) => ({ name, package_count: Number(count) || 0 }),
    );
    const insert = db.prepare(`
      INSERT INTO census_datasets (
        id, portal, package_id, name, title, organization, licence, modified, url,
        notes, spatial, extras, resources, formats, priority, country, first_seen
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        portal = excluded.portal,
        package_id = excluded.package_id,
        name = excluded.name,
        title = excluded.title,
        organization = excluded.organization,
        licence = excluded.licence,
        modified = excluded.modified,
        url = excluded.url,
        notes = excluded.notes,
        spatial = excluded.spatial,
        extras = excluded.extras,
        resources = excluded.resources,
        formats = excluded.formats,
        priority = excluded.priority,
        country = COALESCE(census_datasets.country, excluded.country)
    `);
    let packages = 0;
    let pages = 0;
    for (const organization of organizations) {
      let start = 0;
      for (;;) {
        const url = `${action}/package_search?rows=1000&start=${start}&fq=${encodeURIComponent(`organization:${organization.name}`)}`;
        const result = await json(url);
        const batch = Array.isArray(result?.results) ? result.results : [];
        if (!batch.length) break;
        db.exec('BEGIN IMMEDIATE');
        try {
          for (const dataset of batch) {
            const compact = compactDataset(portal, dataset);
            insert.run(
              compact.id,
              compact.portal,
              compact.packageId,
              compact.name,
              compact.title,
              compact.organization,
              compact.licence,
              compact.modified,
              compact.url,
              compact.notes,
              compact.spatial,
              JSON.stringify(compact.extras),
              JSON.stringify(compact.resources),
              JSON.stringify(compact.formats),
              compact.priority,
              compact.country,
              new Date().toISOString(),
            );
            packages += 1;
          }
          db.exec('COMMIT');
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
        pages += 1;
        console.error(
          `[organizations] ${organization.name} · ${start + batch.length}/${organization.package_count ?? '?'} · ${packages} jeux`,
        );
        start += batch.length;
        if (batch.length < 1000 || start >= Number(organization.package_count || 0)) break;
      }
    }
    db.prepare(`
      UPDATE census_portals
      SET announced = COALESCE(?, announced), scanned = ?, next_start = ?,
          pages = pages + ?, status = 'complete', error = NULL, updated_at = ?
      WHERE id = ?
    `).run(
      Number(portal.count) || packages,
      Number(portal.count) || packages,
      Number(portal.count) || packages,
      pages,
      new Date().toISOString(),
      portal.id,
    );
    console.log(
      `Backfill ${portal.id} : ${packages} jeux, ${pages} pages, ${organizations.length} organisations.`,
    );
  } finally {
    closeCensus(db);
  }
}

main().catch((error) => {
  console.error(String(error?.stack || error));
  process.exitCode = 1;
});
