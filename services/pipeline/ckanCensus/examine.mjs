/**
 * L'examen d'un jeu et la passe en ligne.
 *
 * Un jeu peut repondre par son titre, sa couverture, son datastore ou ses
 * lignes ; la premiere position reelle gagne.
 *
 * Decoupe de `services/pipeline/ckanCensus.mjs` ; les exports gardent leur nom.
 */
import { countryPlaceIndex } from '../../starnet/agents/placeIndex.js';
import { CKAN_CENSUS_MAX_POINTS_PER_DATASET, MAX_RESOURCE_ATTEMPTS, finite, nowIso, openCensus } from './schema.mjs';
import { locatePoints, metaPoint, placeInText, spatialPosition } from './geography.mjs';
import { readResource, resourceOrder } from './sources.mjs';

/**
 * Examine one package. A package can succeed through its metadata (a place in
 * its title), its geometry, its datastore, or its tabular rows; the first real
 * position wins. A failed resource is not a failed package while another one
 * can answer.
 */
export async function examineDataset(
  dataset,
  {
    fetchImpl = globalThis.fetch,
    maxPoints = CKAN_CENSUS_MAX_POINTS_PER_DATASET,
    placeIndex = null,
    offline = false,
    timeoutMs = 45_000,
    maxResources = 4,
  } = {},
) {
  const country = String(dataset.country || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(country))
    return { status: 'no-country', reason: 'portail sans pays publié', points: [], country: null };
  const resources = Array.isArray(dataset.resources)
    ? dataset.resources
    : (() => {
        try {
          return JSON.parse(dataset.resources || '[]');
        } catch {
          return [];
        }
      })();
  const gazetteer = placeIndex
    ? await placeIndex(country, { fetchImpl })
    : await countryPlaceIndex(country, { fetchImpl });
  const titlePlace = placeInText(`${dataset.title} ${dataset.organization || ''}`, gazetteer);
  const spatial = spatialPosition(dataset.spatial);
  const attempts = [];
  const ordered = [...resources]
    .filter((resource) => resource?.url || resource?.datastore)
    .sort((left, right) => resourceOrder(left) - resourceOrder(right))
    .slice(0, Math.max(1, Number(maxResources) || 4));
  // A statistical table named after its commune is already located by that
  // name. Fetching 73 000 TCE-RS CSVs one by one would spend the night on the
  // same three columns; the title point is the dataset's own coverage, and the
  // point keeps `positionBasis` so a row-level read can replace it later.
  const metadataFirst =
    Boolean(titlePlace) &&
    !ordered.some(
      (resource) =>
        resource.geo ||
        resource.datastore ||
        resource.kind === 'api' ||
        resource.kind === 'wfs',
    );
  if (metadataFirst)
    return {
      status: 'connected',
      country,
      reason: null,
      basis: 'title-gazetteer',
      points: [
        {
          ...metaPoint({
            id: dataset.id,
            country,
            title: dataset.title,
            source: 'titre + gazetteer',
            licence: dataset.licence,
            position: titlePlace,
            basis: `title-gazetteer:${titlePlace.level || 'city'}`,
            granularity: titlePlace.level || 'city',
            name: titlePlace.name,
            properties: { place: titlePlace.name, placeMatched: true },
          }),
          seq: 1,
        },
      ],
      skipped: {},
      fields: {},
    };
  for (const resource of offline ? [] : ordered) {
    if (attempts.length >= MAX_RESOURCE_ATTEMPTS && !(resource.datastore || resource.geo)) break;
    try {
      const read = await readResource(dataset, resource, {
        portal: { id: dataset.portal, base: dataset.portalBase || dataset.base },
        country,
        gazetteer,
        fetchImpl,
        timeoutMs,
      });
      if (read.points?.length) {
        const located = locatePoints(read.points, country);
        if (located.points.length) {
          const points = located.points.slice(0, maxPoints).map((point, index) => ({
            ...point,
            id: `${dataset.id}:${index}`,
            seq: index + 1,
          }));
          return {
            status: 'connected',
            country,
            reason: null,
            basis: read.basis,
            resourceId: read.resourceId,
            points,
            skipped: located.skipped,
            fields: read.fields,
          };
        }
        attempts.push({ resource: resource.id, reason: 'points hors pays du portail' });
      } else {
        attempts.push({ resource: resource.id, reason: read.reason || 'aucun point' });
      }
    } catch (error) {
      attempts.push({ resource: resource.id, reason: String(error?.message || error).slice(0, 160) });
    }
  }
  if (titlePlace) {
    const located = locatePoints(
      [
        metaPoint({
          id: dataset.id,
          country,
          title: dataset.title,
          source: 'titre + gazetteer',
          licence: dataset.licence,
          position: titlePlace,
          basis: `title-gazetteer:${titlePlace.level || 'city'}`,
          granularity: titlePlace.level || 'city',
          name: titlePlace.name,
          properties: { place: titlePlace.name, placeMatched: true },
        }),
      ],
      country,
    );
    if (located.points.length)
      return {
        status: 'connected',
        country,
        reason: null,
        basis: 'title-gazetteer',
        points: located.points.map((point, index) => ({ ...point, seq: index + 1 })),
        skipped: located.skipped,
        fields: {},
      };
  }
  if (spatial) {
    const located = locatePoints(
      [
        metaPoint({
          id: dataset.id,
          country,
          title: dataset.title,
          source: 'couverture spatiale CKAN',
          licence: dataset.licence,
          position: spatial,
          basis: spatial.basis,
          granularity: 'zone',
          name: dataset.title,
        }),
      ],
      country,
    );
    if (located.points.length)
      return {
        status: 'connected',
        country,
        reason: null,
        basis: spatial.basis,
        points: located.points.map((point, index) => ({ ...point, seq: index + 1 })),
        skipped: located.skipped,
        fields: {},
      };
  }
  return {
    status: ordered.length ? (attempts.length ? 'unreadable' : 'no-location') : 'country-anchor',
    country,
    reason: attempts.length
      ? attempts.map((attempt) => attempt.reason).filter(Boolean).slice(0, 3).join(' · ')
      : 'aucune position dans les ressources ; pays du portail conservé',
    points: [],
    attempts,
    fields: {},
  };
}

/**
 * Examine pending packages one by one, highest priority first. Re-running picks
 * up the rows left `pending`; a package examined once is never counted twice.
 */
export async function examineCensus({
  db = openCensus(),
  limit = 500,
  concurrency = 3,
  maxPriority = 0,
  offline = false,
  retry = false,
  statuses: onlyStatuses = null,
  fetchImpl = globalThis.fetch,
  onProgress = null,
} = {}) {
  const statuses = Array.isArray(onlyStatuses) && onlyStatuses.length
    ? onlyStatuses
    : retry
      ? ['pending', 'country-anchor', 'no-location', 'unreadable', 'connected']
      : ['pending'];
  const placeholders = statuses.map(() => '?').join(', ');
  const rows = db
    .prepare(`
      SELECT * FROM census_datasets
      WHERE status IN (${placeholders}) AND priority >= ?
      ORDER BY priority DESC, id
      LIMIT ?
    `)
    .all(
      ...statuses,
      Math.max(0, Number(maxPriority) || 0),
      Math.max(1, Number(limit) || 500),
    );
  const insertPoint = db.prepare(`
    INSERT OR REPLACE INTO census_points
      (dataset_id, seq, lat, lon, country, name, metric, value, properties)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const update = db.prepare(`
    UPDATE census_datasets
    SET status = ?, reason = ?, country = COALESCE(country, ?),
        location_basis = ?, points = ?, resource_id = ?, examined_at = ?
    WHERE id = ?
  `);
  let done = 0;
  let connected = 0;
  let points = 0;
  const failures = [];
  const run = db
    .prepare(`INSERT INTO census_runs (kind, started_at) VALUES ('examine', ?)`)
    .run(nowIso());

  async function examineOne(row) {
    const portal = db.prepare(`SELECT base FROM census_portals WHERE id = ?`).get(row.portal);
    const dataset = { ...row, portalBase: portal?.base || row.portal };
    let result;
    try {
      result = await examineDataset(dataset, { fetchImpl, offline });
    } catch (error) {
      result = {
        status: 'failed',
        country: row.country || null,
        reason: String(error?.message || error).slice(0, 220),
        points: [],
      };
    }
    const existing = db
      .prepare(`SELECT points FROM census_datasets WHERE id = ?`)
      .get(row.id);
    // A title/coverage point is already a real location. A deeper pass that
    // cannot read the file must not erase it: the point stays, the reason says
    // why the row-level read added nothing.
    if (!result.points?.length && Number(existing?.points) > 0) {
      db.prepare(`UPDATE census_datasets SET reason = ?, examined_at = ? WHERE id = ?`).run(
        result.reason || 'lecture détaillée sans nouveau point',
        nowIso(),
        row.id,
      );
      done += 1;
      connected += 1;
      points += Number(existing.points) || 0;
      onProgress?.({
        dataset: row.id,
        portal: row.portal,
        status: 'connected',
        points: Number(existing.points) || 0,
        done,
        connected,
        examined: points,
      });
      return;
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('DELETE FROM census_points WHERE dataset_id = ?').run(row.id);
      for (const point of result.points || []) {
        insertPoint.run(
          row.id,
          Number(point.seq) || 0,
          Number(point.lat),
          Number(point.lon),
          point.country || result.country || row.country || null,
          point.name || null,
          point.metric || (finite(point.population) !== null ? 'population' : null),
          finite(point.value) ?? finite(point.population),
          JSON.stringify(point),
        );
      }
      update.run(
        result.status,
        result.reason || null,
        result.country || row.country || null,
        result.basis || null,
        result.points?.length || 0,
        result.resourceId || null,
        nowIso(),
        row.id,
      );
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      failures.push({ id: row.id, reason: String(error?.message || error).slice(0, 200) });
      return;
    }
    done += 1;
    if (result.status === 'connected') connected += 1;
    points += result.points?.length || 0;
    onProgress?.({
      dataset: row.id,
      portal: row.portal,
      status: result.status,
      points: result.points?.length || 0,
      done,
      connected,
      examined: points,
    });
  }

  let cursor = 0;
  async function worker() {
    while (cursor < rows.length) {
      const row = rows[cursor++];
      if (row) await examineOne(row);
    }
  }
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(Number(concurrency) || 3, 6)) }, () => worker()),
  );
  const detail = { requested: rows.length, done, connected, points, failures: failures.slice(0, 10) };
  db.prepare(`UPDATE census_runs SET ended_at = ?, detail = ? WHERE id = ?`).run(
    nowIso(),
    JSON.stringify(detail),
    Number(run.lastInsertRowid),
  );
  return { ok: true, ...detail };
}

/**
 * How likely a resource is to answer with a point. The online pass reads the
 * best two resources of a package first; a dead HTML page or a WMS thumbnail
 * must not consume the whole probe budget.
 */
function resourcePromise(resource) {
  const kind = String(resource?.kind || '').toLowerCase();
  const format = String(resource?.format || '').toLowerCase();
  let score = 0;
  if (resource?.datastore) score = 130;
  else if (kind === 'arcgis') score = 110;
  else if (kind === 'geojson') score = 100;
  else if (kind === 'wfs') score = 85;
  else if (kind === 'kml') score = 80;
  else if (kind === 'tabular') score = 60;
  else if (kind === 'json') score = 50;
  else if (kind === 'api') score = 40;
  if (resource?.geo) score += 15;
  if (/csv|tsv|xlsx?|ods|geojson|json|feature|mapserver|wfs/i.test(format)) score += 8;
  if (/arcgis|feature|mapserver|wfs|geojson|kml|csv|xlsx?/i.test(String(resource?.url || ''))) score += 4;
  return score;
}

function datasetPromise(row) {
  let resources = [];
  try {
    resources = JSON.parse(row.resources || '[]');
  } catch {
    resources = [];
  }
  const scores = resources
    .filter((resource) => resource?.url || resource?.datastore)
    .map(resourcePromise)
    .filter((score) => score > 0)
    .sort((left, right) => right - left);
  if (!scores.length) return 0;
  return scores[0] + (scores[1] || 0) / 10 + (Number(row.priority) || 0) / 100;
}

/**
 * Read the resources of `no-location` packages in the order most likely to
 * carry a position. Each row is checkpointed in SQLite before the next one, so
 * an interrupted pass resumes with the remaining packages instead of replaying
 * the successful reads. A failed endpoint stays `no-location` with the exact
 * HTTP/parse reason; it is never converted into an invented coordinate.
 */
export async function probeCensusOnline({
  db = openCensus(),
  limit = 200,
  concurrency = 4,
  timeoutMs = 12_000,
  maxResources = 2,
  maxPriority = 0,
  resourceKinds = null,
  onProgress = null,
  fetchImpl = globalThis.fetch,
} = {}) {
  const window = Math.max(1000, Math.min(50_000, Number(limit) * 40 || 8000));
  const kinds = (Array.isArray(resourceKinds) ? resourceKinds : String(resourceKinds || '').split(','))
    .map((kind) => String(kind || '').trim().toLowerCase())
    .filter((kind) => /^[a-z0-9_-]+$/.test(kind));
  const kindClause = kinds.length
    ? `AND (${kinds.map(() => 'resources LIKE ?').join(' OR ')})`
    : '';
  const candidates = db
    .prepare(`
      SELECT * FROM census_datasets
      WHERE status = 'no-location'
        AND online_at IS NULL
        AND priority >= ?
        ${kindClause}
      ORDER BY priority DESC, id
      LIMIT ?
    `)
    .all(
      Math.max(0, Number(maxPriority) || 0),
      ...kinds.map((kind) => `%"kind":"${kind}"%`),
      window,
    )
    .map((row) => ({ row, promise: datasetPromise(row) }))
    .filter((entry) => entry.promise > 0)
    .sort((left, right) => right.promise - left.promise)
    .slice(0, Math.max(1, Number(limit) || 200))
    .map((entry) => entry.row);

  const insertPoint = db.prepare(`
    INSERT OR REPLACE INTO census_points
      (dataset_id, seq, lat, lon, country, name, metric, value, properties)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const update = db.prepare(`
    UPDATE census_datasets
    SET status = ?, reason = ?, country = COALESCE(country, ?),
        location_basis = ?, points = ?, resource_id = ?, examined_at = ?,
        online_status = ?, online_reason = ?, online_at = ?,
        online_basis = ?, online_resource = ?, online_field = ?
    WHERE id = ?
  `);
  const insertPointFor = (row, points, result) => {
    db.prepare('DELETE FROM census_points WHERE dataset_id = ?').run(row.id);
    for (const point of points || []) {
      insertPoint.run(
        row.id,
        Number(point.seq) || 0,
        Number(point.lat),
        Number(point.lon),
        point.country || result.country || row.country || null,
        point.name || null,
        point.metric || (finite(point.population) !== null ? 'population' : null),
        finite(point.value) ?? finite(point.population),
        JSON.stringify(point),
      );
    }
  };

  let done = 0;
  let connected = 0;
  let points = 0;
  const newlyConnected = [];
  const reasons = {};
  const failures = [];
  const run = db
    .prepare(`INSERT INTO census_runs (kind, started_at) VALUES ('online', ?)`)
    .run(nowIso());

  async function probeOne(row) {
    const portal = db.prepare(`SELECT base FROM census_portals WHERE id = ?`).get(row.portal);
    const dataset = { ...row, portalBase: portal?.base || row.portal };
    let result;
    try {
      result = await examineDataset(dataset, {
        fetchImpl,
        offline: false,
        timeoutMs,
        maxResources,
      });
    } catch (error) {
      result = {
        status: 'no-location',
        country: row.country || null,
        reason: String(error?.message || error).slice(0, 240),
        points: [],
      };
    }
    const connectedNow = result.status === 'connected' && result.points?.length;
    const field = result.fields
      ? [result.fields.lat, result.fields.lon].filter(Boolean).join(',') || result.basis
      : result.basis;
    const reason = connectedNow
      ? null
      : `en ligne: ${result.reason || 'aucune position dans les ressources lues'}`;
    db.exec('BEGIN IMMEDIATE');
    try {
      if (connectedNow) insertPointFor(row, result.points, result);
      update.run(
        connectedNow ? 'connected' : 'no-location',
        reason,
        result.country || row.country || null,
        result.basis || null,
        connectedNow ? result.points.length : Number(row.points) || 0,
        result.resourceId || null,
        nowIso(),
        connectedNow ? 'connected' : 'no-location',
        reason,
        nowIso(),
        result.basis || null,
        result.resourceId || null,
        field || null,
        row.id,
      );
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      failures.push({ id: row.id, reason: String(error?.message || error).slice(0, 200) });
      return;
    }
    done += 1;
    if (connectedNow) {
      connected += 1;
      points += result.points.length;
      newlyConnected.push({
        id: row.id,
        title: row.title,
        country: result.country || row.country || null,
        resource: result.resourceId || null,
        basis: result.basis || null,
        field: field || null,
        points: result.points.length,
      });
    } else {
      const key = String(result.reason || 'sans position').slice(0, 120);
      reasons[key] = (reasons[key] || 0) + 1;
    }
    onProgress?.({
      dataset: row.id,
      status: connectedNow ? 'connected' : 'no-location',
      points: result.points?.length || 0,
      done,
      connected,
      total: candidates.length,
      reason,
    });
  }

  let cursor = 0;
  async function worker() {
    while (cursor < candidates.length) {
      const row = candidates[cursor++];
      if (row) await probeOne(row);
    }
  }
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(Number(concurrency) || 4, 16)) }, () => worker()),
  );
  const detail = {
    requested: candidates.length,
    done,
    connected,
    points,
    newlyConnected: newlyConnected.slice(0, 20),
    reasons,
    failures: failures.slice(0, 10),
  };
  db.prepare(`UPDATE census_runs SET ended_at = ?, detail = ? WHERE id = ?`).run(
    nowIso(),
    JSON.stringify(detail),
    Number(run.lastInsertRowid),
  );
  return { ok: true, ...detail };
}
