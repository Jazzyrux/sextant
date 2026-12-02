#!/usr/bin/env node
/**
 * Finish a CKAN portal that caps deep `start` pagination at 10 000. The
 * catalog is split by its own organization facet; each partition is read from
 * zero with a small worker pool. Packages are upserted by id, so re-reading an
 * already scanned organization is harmless.
 *
 *   node scripts/ckan-census-backfill-parallel.mjs dp:data-catalogue-suisse-government
 */
import {
  compactDataset,
  closeCensus,
  openCensus,
  readSurvey,
} from '../services/pipeline/ckanCensus.mjs';

const portalId = process.argv[2];
const concurrency = Math.max(1, Math.min(Number(process.argv[3]) || 6, 12));
if (!portalId) {
  console.error('usage: node scripts/ckan-census-backfill-parallel.mjs <portal-id> [concurrency]');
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
  let last = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const response = await fetch(url, { headers });
      if (response.status === 429) {
        last = new Error('HTTP 429');
        await new Promise((resolve) => setTimeout(resolve, 2000 * (attempt + 1)));
        continue;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = await response.json();
      if (body?.success === false)
        throw new Error(String(body?.error?.message || 'action refusée'));
      return body.result;
    } catch (error) {
      last = error;
      await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
  }
  throw last || new Error('réponse CKAN illisible');
}

async function main() {
  const db = openCensus();
  try {
    const facets = await json(
      `${action}/package_search?rows=0&facet.field=%5B%22organization%22%5D&facet.limit=1000`,
    );
    const organizations = Object.entries(facets?.facets?.organization || {}).map(
      ([name, count]) => ({ name, count: Number(count) || 0 }),
    );
    const insert = db.prepare(`
      INSERT INTO census_datasets (
        id, portal, package_id, name, title, organization, licence, modified, url,
        notes, spatial, extras, resources, formats, priority, country, first_seen
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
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
    let cursor = 0;
    let packages = 0;
    let pages = 0;
    async function worker() {
      while (cursor < organizations.length) {
        const organization = organizations[cursor++];
        let start = 0;
        for (;;) {
          const url = `${action}/package_search?rows=1000&start=${start}&fq=${encodeURIComponent(`organization:${organization.name}`)}`;
          let result;
          try {
            result = await json(url);
          } catch (error) {
            console.error(`[backfill] ${organization.name} échec : ${error.message}`);
            break;
          }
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
          start += batch.length;
          console.error(
            `[backfill] ${organization.name} · ${Math.min(start, organization.count || start)}/${organization.count || '?'} · ${packages} jeux`,
          );
          if (batch.length < 1000 || start >= organization.count) break;
        }
      }
    }
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    db.prepare(`
      UPDATE census_portals
      SET announced = ?, scanned = ?, next_start = ?, pages = pages + ?,
          status = 'complete', error = NULL, updated_at = ?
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
      `Backfill ${portal.id} : ${packages} jeux, ${pages} pages, ${organizations.length} organisations, ${concurrency} workers.`,
    );
  } finally {
    closeCensus(db);
  }
}

main().catch((error) => {
  console.error(String(error?.stack || error));
  process.exitCode = 1;
});
