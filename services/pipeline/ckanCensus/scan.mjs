/**
 * La passe de balayage des portails.
 *
 * Chaque portail se lit page par page, chaque page est ecrite dans SQLite et
 * l'etat du curseur est enregistre : une reprise repart de la bonne page.
 *
 * Un portail a un budget declare (pages, jeux, temps). Quand il l'atteint, il
 * s'arrete, garde son curseur et sa raison datee ; les autres continuent.
 *
 * Decoupe de `services/pipeline/ckanCensus.mjs` ; les exports gardent leur nom.
 */
import {
  CKAN_CENSUS_PORTAL_BUDGET,
  CKAN_CENSUS_ROWS,
  nowIso,
  openCensus,
  readSurvey,
} from './schema.mjs';
import { fetchPortalPage } from './fetchers.mjs';
import { compactDataset } from './sources.mjs';

function upsertPortal(db, portal, budget) {
  db.prepare(`
    INSERT INTO census_portals (
      id, label, base, country, announced, status, updated_at,
      budget_pages, budget_datasets, budget_ms
    )
    VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      label = excluded.label,
      base = excluded.base,
      country = excluded.country,
      announced = COALESCE(excluded.announced, census_portals.announced),
      budget_pages = excluded.budget_pages,
      budget_datasets = excluded.budget_datasets,
      budget_ms = excluded.budget_ms,
      updated_at = excluded.updated_at
  `).run(
    portal.id,
    portal.label,
    portal.base,
    portal.country,
    portal.count,
    nowIso(),
    budget.pages,
    budget.datasets,
    budget.ms,
  );
}

/** Le budget d'une passe, lu une fois et applique a chaque portail. */
function budgetOf(value) {
  const source = value && typeof value === 'object' ? value : {};
  const pages = Number(source.pages ?? CKAN_CENSUS_PORTAL_BUDGET.pages);
  const datasets = Number(source.datasets ?? CKAN_CENSUS_PORTAL_BUDGET.datasets);
  const ms = Number(source.ms ?? CKAN_CENSUS_PORTAL_BUDGET.ms);
  return {
    pages: Number.isFinite(pages) && pages > 0 ? Math.trunc(pages) : CKAN_CENSUS_PORTAL_BUDGET.pages,
    datasets:
      Number.isFinite(datasets) && datasets > 0
        ? Math.trunc(datasets)
        : CKAN_CENSUS_PORTAL_BUDGET.datasets,
    ms: Number.isFinite(ms) && ms > 0 ? Math.trunc(ms) : CKAN_CENSUS_PORTAL_BUDGET.ms,
  };
}

/**
 * Un refus se distingue d'une panne : un portail qui dit non garde un statut
 * `refused`, un portail qui casse garde `error`. Dans les deux cas le curseur
 * reste, et les autres portails continuent.
 */
function failureOf(error) {
  const message = String(error?.message || error || 'panne sans message')
    .replace(/\s+/g, ' ')
    .slice(0, 280);
  const http = /HTTP\s+(\d{3})/i.exec(message);
  const status = http ? Number(http[1]) : null;
  const refused =
    (status !== null && [401, 403, 404, 410, 451].includes(status)) ||
    /refus|forbidden|interdit|not found|introuvable/i.test(message);
  return { status: refused ? 'refused' : 'error', message };
}

/**
 * Read all pages of every reachable portal, in parallel, up to each portal's
 * declared budget. Re-running resumes at each portal's `next_start`: a page
 * already written is never read again.
 */
export async function scanCensus({
  db = openCensus(),
  survey = readSurvey(),
  concurrency = 3,
  rows = CKAN_CENSUS_ROWS,
  maxPages = 0,
  budget: budgetOption = {},
  fetchImpl = globalThis.fetch,
  onProgress = null,
} = {}) {
  const budget = budgetOf(budgetOption);
  const portals = survey.filter((portal) => portal.ok && portal.base);
  for (const portal of portals) upsertPortal(db, portal, budget);
  let nextPortal = 0;
  let pages = 0;
  let packages = 0;
  let stopped = false;
  const limit = Math.max(0, Number(maxPages) || 0);
  const outcomes = [];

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
        pages = ?, status = ?, error = ?, error_at = ?, updated_at = ?
    WHERE id = ?
  `);

  function close(portal, state, status, error) {
    const at = nowIso();
    updateState.run(
      state?.announced ?? null,
      Number(state?.scanned) || 0,
      Number(state?.next_start) || 0,
      Number(state?.pages) || 0,
      status,
      error || null,
      error && status !== 'complete' ? at : null,
      at,
      portal.id,
    );
    outcomes.push({
      portal: portal.id,
      status,
      pages: Number(state?.pages) || 0,
      datasets: Number(state?.scanned) || 0,
      nextStart: Number(state?.next_start) || 0,
      error: error || null,
    });
  }

  /** Une passe sur un portail, bornee par son budget et sa page suivante. */
  async function readPortal(portal) {
    const startedAt = Date.now();
    let passPages = 0;
    let passDatasets = 0;
    for (;;) {
      if (stopped) {
        // Un arret global garde l'etat tel quel : la reprise repart de la
        // meme page, avec `next_start` deja ecrit.
        const state = stateOf.get(portal.id);
        close(portal, state, state?.status === 'complete' ? 'complete' : state?.status || 'pending', null);
        return;
      }
      if (limit && pages >= limit) {
        stopped = true;
        const state = stateOf.get(portal.id);
        close(portal, state, state?.status === 'complete' ? 'complete' : state?.status || 'pending', null);
        return;
      }
      const state = stateOf.get(portal.id);
      if (!state || state.status === 'complete') return;
      if (Number(state.announced) > 0 && Number(state.next_start) >= Number(state.announced)) {
        close(portal, state, 'complete', null);
        return;
      }
      if (
        passPages >= budget.pages ||
        passDatasets >= budget.datasets ||
        Date.now() - startedAt >= budget.ms
      ) {
        const seconds = Math.round((Date.now() - startedAt) / 1000);
        close(
          portal,
          state,
          'budget',
          `budget atteint le ${nowIso()} : ${passPages} pages, ${passDatasets} jeux, ${seconds} s (plafond ${budget.pages} pages, ${budget.datasets} jeux, ${Math.round(budget.ms / 1000)} s)`,
        );
        return;
      }
      let page;
      try {
        page = await fetchPortalPage(portal, Number(state.next_start) || 0, rows, { fetchImpl });
      } catch (error) {
        const failure = failureOf(error);
        close(
          portal,
          state,
          failure.status,
          `${failure.status === 'refused' ? 'refus' : 'panne'} du portail le ${nowIso()} : ${failure.message}`,
        );
        return;
      }
      const batch = Array.isArray(page?.result?.results) ? page.result.results : [];
      const announced = Number.isFinite(Number(page?.result?.count))
        ? Number(page.result.count)
        : Number(state.announced) || null;
      if (!batch.length) {
        close(portal, { ...state, announced }, 'complete', null);
        return;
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
        passPages += 1;
        passDatasets += batch.length;
        const complete = announced !== null && nextStart >= announced;
        const fresh = {
          announced,
          scanned: (Number(state.scanned) || 0) + batch.length,
          next_start: nextStart,
          pages: (Number(state.pages) || 0) + 1,
        };
        updateState.run(
          announced,
          fresh.scanned,
          nextStart,
          fresh.pages,
          complete ? 'complete' : 'reading',
          null,
          null,
          nowIso(),
          portal.id,
        );
        db.exec('COMMIT');
        onProgress?.({
          portal: portal.id,
          page: fresh.pages,
          scanned: fresh.scanned,
          announced,
          pages,
          packages,
          budget: { ...budget, passPages, passDatasets },
        });
        if (complete || batch.length < rows) {
          close(portal, { ...state, ...fresh }, 'complete', null);
          return;
        }
      } catch (error) {
        db.exec('ROLLBACK');
        close(
          portal,
          state,
          'error',
          `panne d'écriture le ${nowIso()} : ${String(error?.message || error).slice(0, 240)}`,
        );
        return;
      }
    }
  }

  const startedAt = nowIso();
  const run = db
    .prepare(`INSERT INTO census_runs (kind, started_at) VALUES ('scan', ?)`)
    .run(startedAt);
  async function worker() {
    while (!stopped) {
      const index = nextPortal++;
      if (index >= portals.length) return;
      try {
        await readPortal(portals[index]);
      } catch (error) {
        const state = stateOf.get(portals[index].id);
        close(
          portals[index],
          state,
          'error',
          `passe interrompue le ${nowIso()} : ${String(error?.message || error).slice(0, 240)}`,
        );
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(Number(concurrency) || 3, 6)) }, () => worker()),
  );
  const detail = {
    pages,
    packages,
    portals: portals.length,
    stopped,
    rows,
    budget,
    budgeted: outcomes.filter((outcome) => outcome.status !== 'complete'),
  };
  db.prepare(`UPDATE census_runs SET ended_at = ?, detail = ? WHERE id = ?`).run(
    nowIso(),
    JSON.stringify(detail),
    Number(run.lastInsertRowid),
  );
  return { ok: true, ...detail, outcomes };
}
