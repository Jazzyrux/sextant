/**
 * La passe de balayage des portails.
 *
 * Chaque portail se lit page par page, chaque page est ecrite dans SQLite et
 * l'etat du curseur est enregistre : une reprise repart de la bonne page.
 *
 * Decoupe de `services/pipeline/ckanCensus.mjs` ; les exports gardent leur nom.
 */
import { CKAN_CENSUS_ROWS, nowIso, openCensus, readSurvey } from './schema.mjs';
import { fetchPortalPage } from './fetchers.mjs';
import { compactDataset } from './sources.mjs';

function upsertPortal(db, portal) {
  db.prepare(`
    INSERT INTO census_portals (id, label, base, country, announced, status, updated_at)
    VALUES (?, ?, ?, ?, ?, 'pending', ?)
    ON CONFLICT(id) DO UPDATE SET
      label = excluded.label,
      base = excluded.base,
      country = excluded.country,
      announced = COALESCE(excluded.announced, census_portals.announced),
      updated_at = excluded.updated_at
  `).run(
    portal.id,
    portal.label,
    portal.base,
    portal.country,
    portal.count,
    nowIso(),
  );
}

/**
 * Read all pages of every reachable portal, in parallel, and stop cleanly on a
 * page error. Re-running resumes at each portal's `next_start`.
 */
export async function scanCensus({
  db = openCensus(),
  survey = readSurvey(),
  concurrency = 3,
  rows = CKAN_CENSUS_ROWS,
  maxPages = 0,
  fetchImpl = globalThis.fetch,
  onProgress = null,
} = {}) {
  const portals = survey.filter((portal) => portal.ok && portal.base);
  for (const portal of portals) upsertPortal(db, portal);
  let nextPortal = 0;
  let pages = 0;
  let packages = 0;
  let stopped = false;
  const limit = Math.max(0, Number(maxPages) || 0);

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
  const stateOf = db.prepare(`SELECT * FROM census_portals WHERE id = ?`);
  const updateState = db.prepare(`
    UPDATE census_portals
    SET announced = COALESCE(?, announced), scanned = ?, next_start = ?,
        pages = ?, status = ?, error = ?, updated_at = ?
    WHERE id = ?
  `);

  async function worker() {
    while (!stopped) {
      const index = nextPortal++;
      if (index >= portals.length) return;
      const portal = portals[index];
      for (;;) {
        if (stopped) return;
        if (limit && pages >= limit) {
          stopped = true;
          return;
        }
        const state = stateOf.get(portal.id);
        if (!state || state.status === 'complete') break;
        if (Number(state.announced) > 0 && Number(state.next_start) >= Number(state.announced)) {
          updateState.run(state.announced, state.scanned, state.next_start, state.pages, 'complete', null, nowIso(), portal.id);
          break;
        }
        let page;
        try {
          page = await fetchPortalPage(
            portal,
            Number(state.next_start) || 0,
            rows,
            { fetchImpl },
          );
        } catch (error) {
          updateState.run(
            state.announced,
            state.scanned,
            state.next_start,
            state.pages,
            'error',
            String(error?.message || error).slice(0, 300),
            nowIso(),
            portal.id,
          );
          break;
        }
        const batch = Array.isArray(page?.result?.results) ? page.result.results : [];
        const announced = Number.isFinite(Number(page?.result?.count))
          ? Number(page.result.count)
          : Number(state.announced) || null;
        if (!batch.length) {
          updateState.run(announced, state.scanned, state.next_start, state.pages, 'complete', null, nowIso(), portal.id);
          break;
        }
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
              nowIso(),
            );
            packages += 1;
          }
          const nextStart = (Number(state.next_start) || 0) + batch.length;
          pages += 1;
          const complete = announced !== null && nextStart >= announced;
          updateState.run(
            announced,
            (Number(state.scanned) || 0) + batch.length,
            nextStart,
            (Number(state.pages) || 0) + 1,
            complete ? 'complete' : 'reading',
            null,
            nowIso(),
            portal.id,
          );
          db.exec('COMMIT');
          onProgress?.({
            portal: portal.id,
            page: (Number(state.pages) || 0) + 1,
            scanned: (Number(state.scanned) || 0) + batch.length,
            announced,
            pages,
            packages,
          });
          if (complete || batch.length < rows) {
            if (batch.length < rows)
              updateState.run(announced, (Number(state.scanned) || 0) + batch.length, nextStart, (Number(state.pages) || 0) + 1, 'complete', null, nowIso(), portal.id);
            break;
          }
        } catch (error) {
          db.exec('ROLLBACK');
          updateState.run(
            announced,
            state.scanned,
            state.next_start,
            state.pages,
            'error',
            String(error?.message || error).slice(0, 300),
            nowIso(),
            portal.id,
          );
          break;
        }
      }
    }
  }

  const startedAt = nowIso();
  const run = db
    .prepare(`INSERT INTO census_runs (kind, started_at) VALUES ('scan', ?)`)
    .run(startedAt);
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(Number(concurrency) || 3, 6)) }, () => worker()),
  );
  const detail = { pages, packages, portals: portals.length, stopped, rows };
  db.prepare(`UPDATE census_runs SET ended_at = ?, detail = ? WHERE id = ?`).run(
    nowIso(),
    JSON.stringify(detail),
    Number(run.lastInsertRowid),
  );
  return { ok: true, ...detail };
}
