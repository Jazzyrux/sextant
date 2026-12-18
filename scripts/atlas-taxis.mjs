/**
 * ATLAS — route serveur des stations de taxi et sources VTC.
 *
 * Lit le catalogue découvert par scripts/discover-taxis.mjs
 * (public/atlas/taxis/sources.json), sépare taxis et VTC, filtre les points
 * par rayon autour d'un point quand lat/lon sont fournis, chiffre chaque
 * source en erreur et renvoie les blocages chiffrés (dont VTC : 0 source
 * ouverte, 0 point, 71 jeux examinés). Aucune position n'est inventée.
 */

const CATALOG_PATH = '/atlas/taxis/sources.json';
const DEFAULT_RADIUS_KM = 30;
// Demi-circonférence terrestre : tout point du globe est atteignable sans
// plafond applicatif arbitraire ; seule la validation géométrique borne.
const MAX_RADIUS_KM = Math.ceil(Math.PI * 6371.0088);
let catalogCache = null;

const json = (status, body, head = false) => new Response(head ? null : JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});
const fmt = n => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
function validCoord(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}
function distanceKm(lat1, lon1, lat2, lon2) {
  const q = Math.sin((lat2 - lat1) * Math.PI / 360) ** 2
    + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin((lon2 - lon1) * Math.PI / 360) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(Math.min(1, q)));
}
async function loadCatalog(env) {
  if (catalogCache) return catalogCache;
  if (!env?.ASSETS?.fetch) throw Object.assign(new Error('Assets du site non reliés'), { status: 503 });
  const response = await env.ASSETS.fetch(new Request('https://atlas.local' + CATALOG_PATH));
  if (!response.ok) throw Object.assign(new Error(`Catalogue taxis introuvable (HTTP ${response.status})`), { status: 503 });
  const catalog = await response.json();
  if (!catalog || !Array.isArray(catalog.sources)) throw Object.assign(new Error('Catalogue taxis illisible'), { status: 503 });
  catalogCache = catalog;
  return catalog;
}

export async function taxisRoute(request, env) {
  const url = new URL(request.url);
  if (url.pathname !== '/api/atlas/taxis') return null;
  const head = request.method === 'HEAD';
  if (request.method !== 'GET' && !head) return json(405, { ok: false, error: 'Lecture uniquement' });

  const latRaw = url.searchParams.get('lat');
  const lonRaw = url.searchParams.get('lon');
  const hasCenter = latRaw != null || lonRaw != null;
  let center = null;
  let radiusKm = null;
  if (hasCenter) {
    const lat = Number(latRaw), lon = Number(lonRaw);
    if (latRaw == null || lonRaw == null || !validCoord(lat, lon)) {
      return json(400, { ok: false, error: 'parametres_invalides', reason: 'lat et lon sont requis ensemble (degrés décimaux)' }, head);
    }
    const radiusRaw = url.searchParams.get('radiusKm');
    radiusKm = radiusRaw == null || radiusRaw === '' ? DEFAULT_RADIUS_KM : Number(radiusRaw);
    if (!Number.isFinite(radiusKm) || radiusKm <= 0 || radiusKm > MAX_RADIUS_KM) {
      return json(400, { ok: false, error: 'parametres_invalides', reason: `radiusKm attendu entre 1 et ${MAX_RADIUS_KM}` }, head);
    }
    center = { lat, lon };
  }

  let catalog;
  try {
    catalog = await loadCatalog(env);
  } catch (error) {
    return json(error.status || 503, { ok: false, error: 'catalogue_indisponible', reason: String(error?.message || error).slice(0, 180) }, head);
  }

  const errors = Array.isArray(catalog.errors) ? catalog.errors : [];
  const blockedSources = Array.isArray(catalog.blockedSources) ? catalog.blockedSources : [];
  const sourceSummaries = [];
  const taxis = { sources: [], points: [], total: 0, catalogPoints: 0 };
  const vtc = { sources: [], points: [], total: 0, catalogPoints: 0 };
  const pointCounts = { taxis: 0, vtc: 0, derived: 0, foreign: 0 };

  for (const source of catalog.sources || []) {
    const category = source.category === 'vtc' ? 'vtc' : 'taxi';
    const allPoints = Array.isArray(source.points) ? source.points : [];
    const filtered = [];
    for (const point of allPoints) {
      const lat = Number(point.lat), lon = Number(point.lon);
      if (!validCoord(lat, lon)) continue;
      let distance = null;
      if (center) {
        distance = distanceKm(center.lat, center.lon, lat, lon);
        if (!Number.isFinite(distance) || distance > radiusKm) continue;
      }
      filtered.push({
        id: point.id,
        lat,
        lon,
        name: point.name || '',
        address: point.address || '',
        capacity: Number.isFinite(Number(point.capacity)) ? Number(point.capacity) : null,
        derived: Boolean(point.derived),
        derivedMethod: point.derivedMethod || '',
        category,
        sourceId: source.id,
        sourceName: source.name || source.id,
        sourceCategory: category,
        portal: source.portal?.id || '',
        foreign: Boolean(source.foreign),
        distanceKm: distance == null ? null : Math.round(distance * 1000) / 1000,
      });
    }
    filtered.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity) || String(a.name).localeCompare(String(b.name)));
    const inZoneDescribed = filtered.filter(point => point.derived).length;
    const summary = {
      id: source.id,
      name: source.name || source.id,
      category,
      portal: source.portal || null,
      foreign: Boolean(source.foreign),
      organization: source.organization || '',
      attribution: source.attribution || '',
      license: source.license || '',
      licenseUrl: source.licenseUrl || '',
      pageUrl: source.pageUrl || '',
      resourceUrl: source.resourceUrl || '',
      resourceFormat: source.resourceFormat || '',
      modified: source.modified || '',
      pointsCount: allPoints.length,
      inZone: filtered.length,
      derivedCount: Number(source.derivedCount) || 0,
      derivedInZone: inZoneDescribed,
      derivedMethod: source.derivedMethod || '',
      readRows: Number(source.readRows) || allPoints.length,
      capacityCount: Number(source.capacityCount) || 0,
      evidence: Array.isArray(source.evidence) ? source.evidence : [],
      error: null,
    };
    sourceSummaries.push(summary);
    if (category === 'vtc') {
      vtc.sources.push(summary);
      vtc.points.push(...filtered);
      vtc.catalogPoints += allPoints.length;
      pointCounts.vtc += filtered.length;
    } else {
      taxis.sources.push(summary);
      taxis.points.push(...filtered);
      taxis.catalogPoints += allPoints.length;
      pointCounts.taxis += filtered.length;
    }
    if (source.foreign) pointCounts.foreign += filtered.length;
    pointCounts.derived += inZoneDescribed;
  }
  taxis.points.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity) || String(a.name).localeCompare(String(b.name)));
  vtc.points.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity) || String(a.name).localeCompare(String(b.name)));
  taxis.total = taxis.points.length;
  vtc.total = vtc.points.length;

  const examinedVtc = Number(catalog.totals?.vtc?.examinedDatasets ?? catalog.vtc?.examinedDatasets ?? 71);
  if (!vtc.sources.length && !vtc.points.length) {
    vtc.blocker = {
      kind: 'vtc',
      label: 'VTC — sources ouvertes',
      count: 0,
      sources: 0,
      points: 0,
      examinedDatasets: examinedVtc,
      detail: `0 source ouverte, 0 point, ${examinedVtc} jeux examinés`,
      sourceUrl: 'https://www.data.gouv.fr/api/1/datasets/',
    };
  } else vtc.blocker = null;

  const blockers = [];
  if (vtc.blocker) blockers.push(vtc.blocker);
  if (center && !taxis.points.length) {
    const perSource = taxis.sources.map(source => `${source.name} (${fmt(source.inZone)}/${fmt(source.pointsCount)})`).join(', ');
    const derivedNote = pointCounts.derived ? ` · ${fmt(pointCounts.derived)} point(s) dérivé(s) dans la zone` : '';
    blockers.push({
      kind: 'taxis',
      label: `Taxis — stations dans ${radiusKm} km`,
      count: 0,
      detail: `0 station dans ${radiusKm} km · ${fmt(taxis.catalogPoints)} point(s) sur ${taxis.sources.length} source(s) ouvertes${derivedNote} · couverture par source : ${perSource || 'aucune'} · aucune position simulée`,
      sourceUrl: 'https://www.data.gouv.fr/api/1/datasets/',
    });
  }
  if (errors.length) {
    const detail = `${errors.length} source(s) en erreur : ${errors.map(error => `${error.name} (${error.reason}${error.attempts ? `, ${error.attempts} ressource(s)` : ''})`).join(' ; ')}`;
    blockers.push({
      kind: 'errors',
      label: 'Taxis — sources en erreur',
      count: errors.length,
      detail: detail.slice(0, 700),
      sourceUrl: errors[0]?.url || '',
    });
  }

  const catalogTaxisSources = (catalog.sources || []).filter(source => source.category !== 'vtc').length;
  const catalogVtcSources = (catalog.sources || []).filter(source => source.category === 'vtc').length;
  return json(200, {
    ok: true,
    fetchedAt: new Date().toISOString(),
    catalogGeneratedAt: catalog.generatedAt || null,
    center,
    radiusKm,
    totals: {
      sources: sourceSummaries.length,
      points: pointCounts.taxis + pointCounts.vtc,
      catalogSources: catalogTaxisSources + catalogVtcSources,
      catalogPoints: taxis.catalogPoints + vtc.catalogPoints,
      taxis: {
        sources: taxis.sources.length,
        points: taxis.total,
        catalogSources: catalogTaxisSources,
        catalogPoints: taxis.catalogPoints,
      },
      vtc: {
        sources: vtc.sources.length,
        points: vtc.total,
        catalogSources: catalogVtcSources,
        catalogPoints: vtc.catalogPoints,
        examinedDatasets: examinedVtc,
      },
      foreign: {
        sources: taxis.sources.filter(source => source.foreign).length + vtc.sources.filter(source => source.foreign).length,
        points: pointCounts.foreign,
      },
      derived: pointCounts.derived,
      errors: errors.length,
      blockedSources: blockedSources.filter(entry => !entry.lifted).length,
      liftedSources: blockedSources.filter(entry => entry.lifted).length,
    },
    sources: sourceSummaries,
    taxis: { sources: taxis.sources, points: taxis.points, total: taxis.total, catalogPoints: taxis.catalogPoints },
    vtc: { sources: vtc.sources, points: vtc.points, total: vtc.total, catalogPoints: vtc.catalogPoints, examinedDatasets: examinedVtc, blocker: vtc.blocker },
    errors,
    blockedSources,
    blockers,
  }, head);
}

export function resetTaxisCatalogCache() { catalogCache = null; }
export const __test = { distanceKm, validCoord };
