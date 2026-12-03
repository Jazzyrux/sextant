#!/usr/bin/env node
/**
 * Cover a CKAN portal whose deep pagination is capped by reading several
 * independent 10 000-row windows (different Solr sort orders), instead of
 * 155 slow organization partitions. Packages are upserted by id.
 *
 *   node scripts/ckan-census-sorted.mjs dp:data-catalogue-suisse-government
 */
import {
  compactDataset,
  closeCensus,
  openCensus,
  readSurvey,
} from '../services/pipeline/ckanCensus.mjs';

const portalId = process.argv[2];
if (!portalId) {
  console.error('usage: node scripts/ckan-census-sorted.mjs <portal-id>');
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
const sorts = ['metadata_modified desc', 'metadata_modified asc', 'name asc', 'name desc'];

async function json(url) {
  let last = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const response = await fetch(url, { headers });
      if (response.status === 429) {
        last = new Error('HTTP 429');
        await new Promise((resolve) => setTimeout(resolve, 2500 * (attempt + 1)));
        continue;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = await response.json();
      if (body?.success === false)
        throw new Error(String(body?.error?.message || 'action refusée'));
      return body.result;
    } catch (error) {
      last = error;
      await new Promise((resolve) => setTimeout(resolve, 800 * (attempt + 1)));
    }
  }
  throw last || new Error('réponse CKAN illisible');
}

async function main() {
  const db = openCensus();
  try {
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
    const countDatasets = db.prepare(
      `SELECT COUNT(*) AS count FROM census_datasets WHERE portal = ?`,
    );
    let packages = 0;
    let pages = 0;
    let stop = false;
    async function worker(sort) {
      for (let start = 0; start < 10_000 && !stop; start += 1000) {
        const url = `${action}/package_search?rows=1000&start=${start}&sort=${encodeURIComponent(sort)}`;
        let result;
        try {
          result = await json(url);
        } catch (error) {
          console.error(`[sorted] ${sort} ${start} échec : ${error.message}`);
          continue;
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
        const total = Number(countDatasets.get(portal.id)?.count) || 0;
        console.error(
          `[sorted] ${sort} · ${start + batch.length} · total ${total}/${portal.count || '?'} · ${packages} lus`,
        );
        if (total >= Number(portal.count || 0)) {
          stop = true;
          break;
        }
        if (batch.length < 1000) break;
      }
    }
    await Promise.all(sorts.map((sort) => worker(sort)));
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
      `Sorted ${portal.id} : ${packages} lignes lues, ${pages} pages, ${sorts.length} tris.`,
    );
  } finally {
    closeCensus(db);
  }
}

main().catch((error) => {
  console.error(String(error?.stack || error));
  process.exitCode = 1;
});
