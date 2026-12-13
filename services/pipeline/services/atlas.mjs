/* Couche 3 — cas d'usage Atlas (catalogue, découverte, couches). */

import {
  atlasBreakdown,
  atlasCatalog,
  atlasSourceLayer,
  atlasStatus,
  countryAnalysis,
  discoverPortalPoints,
  filterAtlasPoints,
  loadAtlasSnapshot,
  matchingAtlasPoints,
} from '../atlas.mjs';
import {
  atlasSqlLayer,
  atlasSqlStatus,
  queryAtlasSql,
} from '../atlasSql.mjs';
import { loadCkanSurvey } from '../ckanSurvey.mjs';

export async function atlasOverview() {
  let survey = null;
  try {
    survey = await loadCkanSurvey();
  } catch {
    survey = null;
  }
  return {
    ok: true,
    schema: 'pipeline-atlas/1',
    generatedAt: new Date().toISOString(),
    layers: atlasCatalog(),
    breakdown: atlasBreakdown(),
    countries: countryAnalysis(survey),
    survey: survey
      ? {
          generatedAt: survey.generatedAt,
          portals: survey.portalCount,
          reachable: survey.reachable,
          failed: survey.failed,
          datasets: survey.datasets,
          formats: survey.formats,
        }
      : null,
  };
}

export function atlasSqlStatusPayload() {
  return { ...atlasSqlStatus(), schema: undefined };
}

export function discoverAtlas(args) {
  return discoverPortalPoints(args);
}

export async function atlasLayerStatus(layerId, { force }) {
  const snapshot = await loadAtlasSnapshot(layerId, { force });
  return { ...atlasStatus(snapshot), points: undefined };
}

export async function atlasLayerPoints(layerId, query) {
  const snapshot = await loadAtlasSnapshot(layerId, { force: query.force });
  // `limit` est la taille d'une page, jamais un plafond de couche : absent ou
  // nul, la réponse porte tous les points correspondants.
  const requested = Number(query.limit);
  const limit = Number.isFinite(requested) && requested > 0 ? Math.floor(requested) : null;
  const offset = Math.max(0, Number(query.offset) || 0);
  const filters = {
    country: query.country,
    theme: query.theme,
    category: query.category,
    bbox: query.bbox,
    limit,
    offset,
  };
  // Le tracé lit SQLite quand la couche y est matérialisée avec exactement
  // le comptage publié ; sinon il retombe sur le snapshot JSON. Un cache
  // partiel ne peut donc jamais remplacer la vérité du catalogue.
  const sqlLayer = atlasSqlLayer(layerId);
  const fromSql =
    sqlLayer && Number(sqlLayer.points) === Number(snapshot.count)
      ? queryAtlasSql({ layerId, ...filters })
      : null;
  // Une couche volumineuse porte un magasin : elle est interrogée par fenêtre,
  // page ou maille, et ne tient jamais tous ses points dans un snapshot JSON.
  const externalLayer =
    snapshot.external === true
      ? (snapshot.sources || [])
          .map((entry) => atlasSourceLayer?.(entry.id))
          .find((entry) => typeof entry?.query === 'function') || null
      : null;
  const fromStore = externalLayer
    ? externalLayer.query({
        bbox: query.bbox,
        limit,
        offset: query.offset,
        grid: query.grid,
        category: query.category,
      })
    : null;
  const points = fromStore
    ? fromStore.points
    : fromSql
      ? fromSql.points
      : filterAtlasPoints(snapshot, filters);
  // Le total est le compte des points qui passent les filtres, pas le total
  // de la couche : une page dit sur quoi elle pagine.
  const matching = fromStore
    ? Number(fromStore.matching)
    : matchingAtlasPoints(snapshot, filters).length;
  const pageOffset = fromStore && Number.isFinite(fromStore.offset)
    ? Number(fromStore.offset)
    : offset;
  const hasMore =
    fromStore && typeof fromStore.hasMore === 'boolean'
      ? fromStore.hasMore
      : pageOffset + points.length < matching;
  return {
    ok: true,
    schema: 'layer-point/1',
    layerId,
    label: snapshot.label,
    theme: snapshot.theme,
    country: snapshot.country,
    countryLabel: snapshot.countryLabel,
    total: matching,
    scanned: snapshot.features,
    georeferenced: snapshot.count,
    matching,
    plotted: points.length,
    returned: points.length,
    stored: matching,
    offset: pageOffset,
    limit: fromStore && Number(fromStore.limit) > 0 ? Number(fromStore.limit) : limit,
    hasMore,
    nextOffset: hasMore ? pageOffset + points.length : null,
    complete: !hasMore,
    grid: fromStore ? fromStore.grid : null,
    truncated: false,
    storage: fromStore ? 'store' : fromSql ? 'sqlite' : 'json',
    points,
    status: { ...atlasStatus(snapshot), points: undefined },
  };
}
