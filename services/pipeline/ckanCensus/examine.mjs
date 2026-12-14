/**
 * L'examen d'un jeu et la passe en ligne.
 *
 * Un jeu peut repondre par son titre, sa couverture, son datastore ou ses
 * lignes ; la premiere position reelle gagne.
 *
 * Decoupe de `services/pipeline/ckanCensus.mjs` ; les exports gardent leur nom.
 */
import { countryPlaceIndex } from '../../starnet/agents/placeIndex.js';
import {
  CKAN_CENSUS_MAX_POINTS_PER_DATASET,
  MAX_RESOURCE_ATTEMPTS,
  finite,
  nowIso,
  openCensus,
} from './schema.mjs';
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
    localOnly = false,
    timeoutMs = 20_000,
    maxResources = 2,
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
  // Une fiche sans position locale n'est pas close : ses ressources restent à
  // lire, et la passe réseau la reprendra telle quelle.
  if (localOnly)
    return {
      status: 'pending',
      country,
      reason: 'sans position locale (titre, couverture) ; les ressources restent à lire',
      points: [],
      attempts,
      fields: {},
    };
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
 * Ce qu'une fiche annonce, lu sans réseau ni requête.
 *
 * Un jeu qui publie un service ou un fichier géographique, un datastore, une
 * couverture spatiale ou des extras de position est un candidat : il passera
 * par le lecteur générique. Tout le reste est une fiche administrative ; elle
 * ne mérite pas une requête.
 */
export function screenVerdict(row = {}) {
  let resources = [];
  if (Array.isArray(row.resources)) resources = row.resources;
  else {
    try {
      const parsed = JSON.parse(row.resources || '[]');
      resources = Array.isArray(parsed) ? parsed : [];
    } catch {
      resources = [];
    }
  }
  for (const resource of resources) {
    const kind = String(resource?.kind || '').toLowerCase();
    if (kind === 'geojson' || kind === 'arcgis' || kind === 'wfs' || kind === 'kml') return 'geo';
    // Un datastore stocke des lignes : les colonnes de position y sont
    // fréquentes, et `examineDataset` les lit sans coût de fichier.
    if (resource?.geo === true || resource?.datastore === true) return 'geo';
  }
  if (String(row.spatial ?? '').trim()) return 'geo';
  let extras = row.extras;
  if (typeof extras === 'string') {
    try {
      extras = JSON.parse(extras || '{}');
    } catch {
      extras = {};
    }
  }
  if (extras && typeof extras === 'object' && !Array.isArray(extras)) {
    for (const [key, value] of Object.entries(extras)) {
      if (!/spatial|bbox|lat|lon|geo|location|coordinate|place|territ|iso/i.test(key)) continue;
      const text = value === null || value === undefined ? '' : String(value).trim();
      if (text && text !== '{}' && text !== '[]' && text !== 'null') return 'geo';
    }
  }
  return 'clear';
}

export const CKAN_SCREEN_REASON =
  'fiche sans annonce géographique (examen de la fiche, sans réseau)';

/**
 * Trie les fiches `pending` d'un portail avant toute lecture réseau.
 *
 * Les fiches `clear` sont datées et closes : elles ne portent aucun signal
 * géographique, aucune requête ne les lira. Les fiches `geo` restent `pending`
 * avec une priorité relevée pour passer devant le reste. Ce tri est purement
 * local : il rend un portail complet sans coût réseau.
 */
export function screenCensus({
  db = openCensus(),
  portal = null,
  limit = 0,
  now = () => new Date().toISOString(),
  batchSize = 500,
} = {}) {
  const bound = Math.max(0, Number(limit) || 0);
  const clause = portal ? 'AND portal = ?' : '';
  const args = [];
  if (portal) args.push(String(portal));
  if (bound) args.push(bound);
  const rows = db
    .prepare(`
      SELECT id, portal, resources, spatial, extras, priority
      FROM census_datasets
      WHERE status = 'pending' ${clause}
      ORDER BY priority DESC, id
      ${bound ? 'LIMIT ?' : ''}
    `)
    .all(...args);
  const stamp = now();
  const closeFiche = db.prepare(`
    UPDATE census_datasets SET status = 'no-location', reason = ?, examined_at = ?
    WHERE id = ? AND status = 'pending'
  `);
  const raisePriority = db.prepare(`
    UPDATE census_datasets SET priority = ?
    WHERE id = ? AND status = 'pending' AND priority < ?
  `);
  const size = Math.max(1, Number(batchSize) || 500);
  let screened = 0;
  let geo = 0;
  let clear = 0;
  const byPortal = new Map();
  for (let start = 0; start < rows.length; start += size) {
    const batch = rows.slice(start, start + size);
    const verdicts = batch.map((row) => ({ row, verdict: screenVerdict(row) }));
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const { row, verdict } of verdicts) {
        if (verdict === 'geo') {
          raisePriority.run(60, row.id, 60);
          geo += 1;
        } else {
          closeFiche.run(CKAN_SCREEN_REASON, stamp, row.id);
          clear += 1;
        }
        screened += 1;
        const entry = byPortal.get(row.portal) || { portal: row.portal, screened: 0, geo: 0, clear: 0 };
        entry.screened += 1;
        entry[verdict] += 1;
        byPortal.set(row.portal, entry);
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  return {
    ok: true,
    screened,
    geo,
    clear,
    byPortal: [...byPortal.values()].sort((left, right) => left.portal.localeCompare(right.portal)),
  };
}

/**
 * Examine pending packages one by one, highest priority first. Re-running picks
 * up the rows left `pending`; a package examined once is never counted twice.
 */
export async function examineCensus({
  db = openCensus(),
  limit = 0,
  concurrency = 3,
  maxPriority = 0,
  portal = null,
  offline = false,
  localOnly = false,
  retry = false,
  // Une seule ressource peut ne jamais répondre : le jeu est alors clos avec sa
  // raison datée, pour que la passe avance et que le reste soit lu. Ce n'est
  // pas un compte de jeux coupé, c'est une attente bornée, écrite.
  datasetTimeoutMs = 45_000,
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
        ${portal ? 'AND portal = ?' : ''}
      ORDER BY priority DESC, id
      ${Math.max(0, Number(limit) || 0) ? 'LIMIT ?' : ''}
    `)
    .all(
      ...statuses,
      Math.max(0, Number(maxPriority) || 0),
      ...(portal ? [String(portal)] : []),
      ...(Math.max(0, Number(limit) || 0) ? [Math.max(0, Number(limit) || 0)] : []),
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
  const readByPortal = new Map();
  const run = db
    .prepare(`INSERT INTO census_runs (kind, started_at) VALUES ('examine', ?)`)
    .run(nowIso());

  async function examineOne(row) {
    readByPortal.set(row.portal, (readByPortal.get(row.portal) || 0) + 1);
    const portal = db.prepare(`SELECT base FROM census_portals WHERE id = ?`).get(row.portal);
    const dataset = { ...row, portalBase: portal?.base || row.portal };
    let result;
    const bound = Math.max(1000, Number(datasetTimeoutMs) || 60_000);
    try {
      let timer = null;
      const expired = new Promise((resolve) => {
        timer = setTimeout(
          () =>
            resolve({
              status: 'unreadable',
              country: row.country || null,
              reason: `aucune réponse après ${Math.round(bound / 1000)} s : lecture interrompue`,
              points: [],
            }),
          bound,
        );
        timer.unref?.();
      });
      // La lecture abandonnée garde son `catch` : une erreur tardive ne doit
      // pas tuer le processus qui a déjà tourné la page.
      const attempt = examineDataset(dataset, { fetchImpl, offline, localOnly }).catch(
        (error) => ({
          status: 'failed',
          country: row.country || null,
          reason: String(error?.message || error).slice(0, 220),
          points: [],
        }),
      );
      try {
        result = await Promise.race([attempt, expired]);
      } finally {
        clearTimeout(timer);
      }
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
    // La lecture est en réseau : plusieurs jeux en vol à la fois. Le plafond
    // monte haut, la tranche règle le débit qu'elle tient.
    Array.from({ length: Math.max(1, Math.min(Number(concurrency) || 3, 192)) }, () => worker()),
  );
  // Aucune passe ne s'arrête sur un plafond de jeux. La seule limite est la
  // durée du tour, et chaque jeu écrit son état : la passe suivante reprend au
  // jeu exact. Un portail qui garde des jeux en attente dit combien, sans
  // plafond ni raison déguisée.
  const pendingOf = db.prepare(
    `SELECT COUNT(*) AS count FROM census_datasets WHERE portal = ? AND status = 'pending'`,
  );
  const byPortal = [...readByPortal].map(([id, read]) => ({
    portal: id,
    read,
    pending: Number(pendingOf.get(id)?.count) || 0,
  }));
  // L'état écrit d'un portail suit la dernière passe : plus d'attente, plus de
  // raison ; une attente qui reste a sa date et son compte. Aucune raison de
  // plafond ne survit d'une passe à l'autre.
  const writeLeft = db.prepare(`UPDATE census_portals SET examine_error = ? WHERE id = ?`);
  for (const entry of byPortal)
    writeLeft.run(
      entry.pending > 0
        ? `passe du ${nowIso()} : ${entry.read} jeux lus, ${entry.pending} encore en attente`
        : null,
      entry.portal,
    );
  const detail = {
    requested: rows.length,
    done,
    connected,
    points,
    byPortal: byPortal.slice(0, 40),
    failures: failures.slice(0, 10),
  };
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
