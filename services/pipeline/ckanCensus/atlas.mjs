/**
 * L'atlas tire du recensement.
 *
 * Un fichier par portail, une place par commune, et les compteurs qui disent
 * ce que le recensement a reellement lu.
 *
 * Le repli « centre du pays » n'est pas un point de donnee : c'est la
 * couverture d'un portail qui n'a rien a publier. Il ne se pose donc que sur un
 * portail entierement recense — lecture finie, tous les jeux examines. Tant
 * qu'un jeu attend, la source ne porte aucun point et le dit.
 *
 * Decoupe de `services/pipeline/ckanCensus.mjs` ; les exports gardent leur nom.
 */
import fs from 'node:fs';
import path from 'node:path';
import { normalizePlace } from '../../starnet/agents/placeIndex.js';
import { CKAN_CENSUS_SCHEMA, CKAN_PORTAL_SOURCE, finite, openCensus } from './schema.mjs';
import { countryPack } from './geography.mjs';

function atlasKey(point) {
  const name = normalizePlace(point.name || '');
  return `${Number(point.lat).toFixed(3)},${Number(point.lon).toFixed(3)}:${name}`;
}

/** Granularity read from the resource, kept as an explicit map level. */
function levelForGranularity(granularity) {
  const value = String(granularity || '').toLowerCase();
  if (value === 'country') return { level: 1, levelLabel: 'Pays' };
  if (/(region|province|state|departement|department|county)/.test(value))
    return { level: 2, levelLabel: value.includes('depart') || value.includes('county') ? 'Département' : 'Région' };
  if (/(commune|city|town|municipal|place|localite|postal)/.test(value))
    return { level: 2, levelLabel: value.includes('postal') ? 'Secteur postal' : 'Commune' };
  if (/(site|row|point|geometry)/.test(value)) return { level: 3, levelLabel: 'Site' };
  if (value === 'dataset') return { level: 2, levelLabel: 'Territoire couvert' };
  return { level: 2, levelLabel: 'Zone' };
}

/**
 * What the census actually knows about one portal: how many packages it holds,
 * how many were examined, how many answered with a point. Read once per portal,
 * never guessed.
 */
function portalTally(db, portalId) {
  const row = db
    .prepare(`
      SELECT COUNT(*) AS datasets,
             SUM(CASE WHEN status <> 'pending' THEN 1 ELSE 0 END) AS examined,
             SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
             SUM(CASE WHEN status = 'connected' THEN 1 ELSE 0 END) AS connected,
             SUM(CASE WHEN status = 'unreadable' THEN 1 ELSE 0 END) AS unreadable,
             SUM(CASE WHEN status = 'no-location' THEN 1 ELSE 0 END) AS noLocation,
             SUM(CASE WHEN status = 'no-location'
                       AND reason LIKE '%sans annonce géographique%' THEN 1 ELSE 0 END) AS screenedNoGeo,
             MAX(examined_at) AS lastExaminedAt
      FROM census_datasets WHERE portal = ?
    `)
    .get(portalId);
  return {
    datasets: Number(row?.datasets) || 0,
    examined: Number(row?.examined) || 0,
    pending: Number(row?.pending) || 0,
    connected: Number(row?.connected) || 0,
    unreadable: Number(row?.unreadable) || 0,
    noLocation: Number(row?.noLocation) || 0,
    screenedNoGeo: Number(row?.screenedNoGeo) || 0,
    lastExaminedAt: row?.lastExaminedAt || null,
  };
}

/** The largest shape of the country, used as the coverage anchor. */
function largestShape(pack) {
  return pack.polygons.reduce((best, polygon) => {
    const area =
      (polygon.bbox[2] - polygon.bbox[0]) * (polygon.bbox[3] - polygon.bbox[1]);
    return !best || area > best.area ? { polygon, area } : best;
  }, null)?.polygon;
}

/**
 * Turn the examined rows into one atlas snapshot per portal. Several packages
 * naming the same commune become one place with `datasetCount`, not 73 000
 * copies of the same coordinate; the package ids stay in `datasets` so every
 * point can still be traced back to its source.
 *
 * `completeOnly` (default) keeps the country fallback for a fully censused
 * portal only. With `completeOnly: false`, the caller accepts a coarse
 * coverage before the census ends — the snapshot then says so in
 * `fallbackReason`.
 */
export function buildCensusAtlas({
  db = openCensus(),
  outDir = '.gev/pipeline/ckan',
  // 0 : aucun plafond. Le relevé d'un portail porte tous les lieux localisés
  // par le recensement, et son compte est ce total.
  maxPointsPerPortal = 0,
  completeOnly = true,
  now = new Date().toISOString(),
} = {}) {
  const target = path.resolve(outDir);
  fs.mkdirSync(target, { recursive: true });
  const portals = db.prepare(`SELECT * FROM census_portals ORDER BY id`).all();
  const select = db.prepare(`
    SELECT d.id AS dataset_id, d.portal, d.title, d.country, d.licence, d.url,
           d.location_basis, d.priority, p.seq, p.lat, p.lon, p.name,
           p.metric, p.value, p.properties
    FROM census_datasets d
    JOIN census_points p ON p.dataset_id = d.id
    WHERE d.portal = ? AND d.status = 'connected'
    ORDER BY d.priority DESC, d.id, p.seq
  `);
  const written = [];
  for (const portal of portals) {
    const sourceId = CKAN_PORTAL_SOURCE[portal.id] || `ckan-${portal.id.replace(/[^a-z0-9]+/gi, '-')}`;
    const tally = portalTally(db, portal.id);
    const scanStatus = String(portal.status || 'pending');
    const scanned = Number(portal.scanned) || 0;
    const announced = Number(portal.announced) || null;
    const places = new Map();
    let rows = 0;
    for (const row of select.iterate(portal.id)) {
      rows += 1;
      const key = atlasKey(row);
      const previous = places.get(key);
      if (previous) {
        previous.datasetCount += 1;
        if (previous.datasets.length < 8 && !previous.datasets.includes(row.dataset_id))
          previous.datasets.push(row.dataset_id);
        if (row.metric && previous.metrics.length < 3)
          previous.metrics.push({ metric: row.metric, value: finite(row.value) });
        continue;
      }
      let properties = {};
      try {
        properties = JSON.parse(row.properties || '{}');
      } catch {
        properties = {};
      }
      const level = levelForGranularity(properties.granularity);
      places.set(key, {
        id: `${row.dataset_id}:${row.seq}`,
        country: row.country || portal.country || null,
        name: String(row.name || row.title || '').slice(0, 180),
        lat: Number(row.lat),
        lon: Number(row.lon),
        category: 'observation',
        granularity: properties.granularity || 'place',
        level: level.level,
        levelLabel: level.levelLabel,
        positionBasis: properties.positionBasis || row.location_basis || null,
        source: row.title,
        sourceUrl: row.url,
        // The portal sometimes publishes a package without a licence field.
        // Keep that fact explicit instead of borrowing another package's terms.
        licence: row.licence || 'Licence non publiée par le portail',
        datasetCount: 1,
        datasets: [row.dataset_id],
        metrics: row.metric
          ? [{ metric: row.metric, value: finite(row.value) }]
          : finite(properties.population) !== null
            ? [{ metric: 'population', value: finite(properties.population) }]
            : [],
      });
    }
    const cap = Number(maxPointsPerPortal) > 0 ? Number(maxPointsPerPortal) : Infinity;
    const all = [...places.values()].filter(
      (point) => Number.isFinite(point.lat) && Number.isFinite(point.lon),
    );
    let points = all.slice(0, cap);
    let fallback = false;
    let fallbackReason = null;
    // A coverage point is only honest once the portal has been read to its end
    // and every package in it has been examined. Before that, silence: the
    // snapshot is written with zero points and the reason says why.
    const censused = scanStatus === 'complete' && tally.pending === 0 && tally.examined > 0;
    if (!points.length) {
      if (!censused) {
        fallbackReason =
          tally.pending > 0
            ? `recensement incomplet : ${tally.pending} jeux encore en attente`
            : scanStatus !== 'complete'
              ? `recensement incomplet : portail en ${scanStatus}`
              : 'recensement incomplet : aucun jeu examiné';
      } else if (completeOnly) {
        const pack = countryPack(portal.country);
        const shape = pack ? largestShape(pack) : null;
        if (shape) {
          const box = shape.bbox || pack.bbox;
          const lat = (box[1] + box[3]) / 2;
          const lon = (box[0] + box[2]) / 2;
          fallback = true;
          fallbackReason = `aucun point localisé après un recensement complet (${tally.examined} jeux examinés, ${tally.connected} connectés, ${tally.screenedNoGeo} sans annonce géographique)`;
          points = [
            {
              id: `${sourceId}:country`,
              country: portal.country,
              name: `${portal.label} — couverture nationale`,
              lat,
              lon,
              category: 'couverture',
              granularity: 'country',
              positionBasis: 'country-coverage-centroid',
              // Le point est dérivé de la forme du pays, pas d'une ligne
              // localisée du portail : le relevé le déclare.
              positionEstimated: true,
              source: portal.label,
              sourceUrl: portal.base,
              licence: 'Licences par jeu (voir chaque point)',
              datasetCount: tally.datasets,
              datasets: [],
              metrics: [],
              coverage: {
                reason: fallbackReason,
                examined: tally.examined,
                connected: tally.connected,
                unreadable: tally.unreadable,
                screenedNoGeo: tally.screenedNoGeo,
                scannedAt: tally.lastExaminedAt || portal.updated_at || null,
              },
            },
          ];
        } else {
          fallbackReason = `aucune forme connue pour le pays ${portal.country || '?'} : pas de point de couverture`;
        }
      } else {
        fallbackReason = 'repli pays désactivé (recensement complet, aucun point)';
      }
    }
    const snapshot = {
      version: 1,
      schema: 'layer-point/1',
      layerId: sourceId,
      label: portal.label,
      indicator: 'statistical-observations',
      level: 2,
      levelLabel: 'Territoire',
      country: portal.country || null,
      area: portal.label,
      theme: 'statistique',
      icon: '▦',
      color: '#94a3b8',
      count: points.length,
      features: rows,
      stored: points.length,
      truncated: all.length > points.length,
      source: `${portal.label} — jeux CKAN localisés`,
      sourceUrl: portal.base,
      resourceUrl: portal.base,
      licence: 'Licences par jeu (voir chaque point)',
      portal: portal.base,
      census: {
        scanStatus,
        scanned,
        announced,
        datasets: tally.datasets,
        examined: tally.examined,
        pending: tally.pending,
        connected: tally.connected,
        fallback,
        fallbackReason,
      },
      generatedAt: now,
      points,
    };
    const file = path.join(target, `atlas-${sourceId}.json`);
    fs.writeFileSync(file, JSON.stringify(snapshot));
    written.push({
      sourceId,
      portal: portal.id,
      file,
      rows,
      places: all.length,
      points: points.length,
      fallback,
      fallbackReason,
      scanStatus,
      datasets: tally.datasets,
      examined: tally.examined,
      pending: tally.pending,
      connected: tally.connected,
    });
  }
  return { ok: true, generatedAt: now, completeOnly, sources: written };
}

/** Counts and per-portal progress. Never reads a package body. */
export function censusStatus({ db = openCensus() } = {}) {
  const total = db.prepare(`SELECT COUNT(*) AS count FROM census_datasets`).get();
  const byStatus = db
    .prepare(`SELECT status, COUNT(*) AS count FROM census_datasets GROUP BY status ORDER BY count DESC`)
    .all();
  const byPortal = db
    .prepare(`
      SELECT portal, COUNT(*) AS datasets,
             SUM(CASE WHEN status = 'connected' THEN 1 ELSE 0 END) AS connected,
             SUM(points) AS points
      FROM census_datasets GROUP BY portal ORDER BY datasets DESC
    `)
    .all();
  const points = db.prepare(`SELECT COUNT(*) AS count FROM census_points`).get();
  const online = db
    .prepare(`
      SELECT COUNT(*) AS probed,
             SUM(CASE WHEN online_status = 'connected' THEN 1 ELSE 0 END) AS connected
      FROM census_datasets WHERE online_at IS NOT NULL
    `)
    .get();
  const onlineRemaining = db
    .prepare(
      `SELECT COUNT(*) AS count FROM census_datasets WHERE status = 'no-location' AND online_at IS NULL`,
    )
    .get();
  const portals = db.prepare(`SELECT * FROM census_portals ORDER BY id`).all();
  const recent = db
    .prepare(`SELECT kind, started_at, ended_at, detail FROM census_runs ORDER BY id DESC LIMIT 5`)
    .all();
  return {
    ok: true,
    schema: CKAN_CENSUS_SCHEMA,
    datasets: Number(total?.count) || 0,
    points: Number(points?.count) || 0,
    byStatus: Object.fromEntries(byStatus.map((row) => [row.status, Number(row.count)])),
    online: {
      probed: Number(online?.probed) || 0,
      connected: Number(online?.connected) || 0,
      remaining: Number(onlineRemaining?.count) || 0,
    },
    byPortal: byPortal.map((row) => ({
      portal: row.portal,
      datasets: Number(row.datasets) || 0,
      connected: Number(row.connected) || 0,
      points: Number(row.points) || 0,
    })),
    portals: portals.map((row) => ({
      id: row.id,
      label: row.label,
      country: row.country,
      announced: row.announced,
      scanned: row.scanned,
      nextStart: row.next_start,
      pages: row.pages,
      status: row.status,
      error: row.error,
      errorAt: row.error_at || null,
      budgetPages: row.budget_pages ?? null,
      budgetDatasets: row.budget_datasets ?? null,
      budgetMs: row.budget_ms ?? null,
      updatedAt: row.updated_at || null,
    })),
    recent,
  };
}

/** A bounded proof sample, one row per connected package. */
export function censusSample({ db = openCensus(), limit = 20 } = {}) {
  const rows = db
    .prepare(`
      SELECT d.id, d.portal, d.title, d.country, d.licence, d.url, d.location_basis,
             d.points, p.lat, p.lon, p.name, p.properties
      FROM census_datasets d
      JOIN census_points p ON p.dataset_id = d.id
      WHERE d.status = 'connected'
      ORDER BY d.priority DESC, d.id
      LIMIT ?
    `)
    .all(Math.max(1, Math.min(Number(limit) || 20, 500)));
  return rows.map((row) => ({
    id: row.id,
    portal: row.portal,
    title: row.title,
    country: row.country,
    licence: row.licence,
    url: row.url,
    basis: row.location_basis,
    points: Number(row.points) || 0,
    lat: row.lat,
    lon: row.lon,
    name: row.name,
    properties: (() => {
      try {
        return JSON.parse(row.properties || '{}');
      } catch {
        return {};
      }
    })(),
  }));
}
