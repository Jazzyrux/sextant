/**
 * ATLAS — route Worker `/api/atlas/simulation` (pièce 2).
 *
 * `GET|HEAD /api/atlas/simulation?cas=ATL-00001` exécute la simulation d'un
 * cas du catalogue ; `?type=…&bbox=…&seuils=…&rendu=…` exécute des paramètres
 * libres. Les données réelles viennent des routes ATLAS existantes appelées
 * en interne (`zone-flux`, `zone-travel`, `zone-referentials`, `wfs-zone`) et
 * le calcul vient du moteur partagé `src/layers/atlas/simulationEngine.js`.
 * Formats : `json` (défaut), `csv`, `texte`.
 */
import { loadCaseById } from './atlas-case-catalogue.mjs';
import {
  ZONE_FLUX_ROUTE,
  ZONE_REFERENTIALS_ROUTE,
  repliLocalZoneFlux,
  ZONE_TRAVEL_ROUTE,
  zoneFluxRoute,
  zoneReferentialsRoute,
  zoneTravelRoute,
} from './atlas-zone-flux.mjs';
import { WFS_ZONE_ROUTE, wfsZoneRoute } from './atlas-wfs-zone.mjs';
import { zonesRoute } from './atlas-zones.mjs';
import { estStatutWfsTransitoire, parseBbox, queryZoneRaw, WFS_RAW_SLICE_PAGES, FLUX_LAYERS } from '../src/layers/franceIgn/wfsFlux.js';
import { ZONE_FLUX_LAYERS, estStatutTransitoire, queryZoneFlux, withGeopfApiKey } from '../src/layers/franceIgn/zoneFlux.js';
import {
  EXTRACTEURS,
  RENDER_MODES,
  SIMULATION_TYPES,
  normaliserObjetParametre,
  runSimulationEngine,
} from '../src/layers/atlas/simulationEngine.js';
import { colonnesMaille, pointDeFeature, round } from '../src/layers/atlas/simulationPrimitives.js';
import { simulationFilename, toSimulationCsv, toSimulationText } from '../src/layers/atlas/simulationExport.js';
import { toSimulationGeoJson } from '../src/layers/atlas/simulationGeoJson.js';
import { buildSimulationPdf } from '../src/layers/atlas/simulationPdf.js';
import { territoireScope } from '../src/layers/atlas/caseCatalogue.js';
import {
  RAYON_ETUDE_ETRANGER_DEG,
  resoudreTerritoireMonde,
} from '../src/layers/atlas/geocodageMonde.js';
import { collecterDonneesMonde } from '../src/layers/atlas/sourcesMonde.js';

export const SIMULATION_ROUTE = '/api/atlas/simulation';
const ZONES_ROUTE = '/api/atlas/zones';

const RAYONS_NIVEAU = Object.freeze({
  commune: 0.03,
  epci: 0.08,
  departement: 0.35,
  region: 0.6,
});

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});

function blockedDetails(body, fallbackReason) {
  const blocked = body?.blocked && typeof body.blocked === 'object' ? body.blocked : {};
  return {
    reason: blocked.reason || body?.error || fallbackReason,
    request: blocked.request ?? null,
    responseStatus: blocked.responseStatus ?? null,
    response: blocked.response ?? null,
    objectsRead: Number(blocked.objectsRead ?? 0),
    matched: blocked.matched != null ? Number(blocked.matched) : null,
    pages: Number(blocked.pages ?? 0),
    bytes: Number(blocked.bytes ?? 0),
    latencyMs: Number(blocked.latencyMs ?? 0),
  };
}

function estRuntimeWorker() {
  return typeof WebSocketPair !== 'undefined'
    || (typeof navigator !== 'undefined' && /Cloudflare-Workers/i.test(navigator.userAgent || ''));
}

/**
 * Binding de service vers ce Worker lui-même : `ctx.exports.default` est fourni
 * automatiquement par le runtime (compatibilité ≥ 2025-11-17) et
 * `WORKER_SELF_REFERENCE` si la plateforme l’injecte. Un appel par ce binding
 * crée une invocation séparée avec son propre quota de sous-requêtes, sans
 * passer par le réseau public (contrairement à un fetch sur son hostname, même
 * zone, refusé en production).
 */
export function resoudreBindingSoi(env, options = {}) {
  const ctx = options?.workerContext;
  const loopback = ctx?.exports?.default;
  if (loopback && typeof loopback.fetch === 'function') return loopback;
  const named = ctx?.exports?.AtlasSiteLoopback;
  if (named && typeof named.fetch === 'function') return named;
  const self = env?.WORKER_SELF_REFERENCE;
  if (self && typeof self.fetch === 'function') return self;
  return null;
}

/**
 * En invocation Worker, chaque tranche est demandée à la route simulation
 * elle-même (donc une invocation Worker séparée, avec son propre quota de
 * sous-requêtes) ; aucune donnée n’est conservée côté serveur. En Node ou en
 * test, l’appel direct enchaîne les tranches dans le même processus.
 */
export function creerTransportTranchesWfsWorker({ request, type, binding = null, agreger = false, grille = 5 }) {
  return async (params) => {
    const chunkUrl = new URL(SIMULATION_ROUTE, request.url);
    chunkUrl.searchParams.set('type', type);
    chunkUrl.searchParams.set('wfsOnly', '1');
    chunkUrl.searchParams.set('wfsLayer', params.layer);
    if (params.bbox) chunkUrl.searchParams.set('bbox', params.bbox);
    chunkUrl.searchParams.set('wfsStartIndex', String(params.startIndex ?? 0));
    if (agreger) {
      chunkUrl.searchParams.set('wfsAggregate', '1');
      chunkUrl.searchParams.set('wfsGrille', String(Math.max(1, Math.min(12, Math.trunc(Number(grille) || 5)))));
    }
    const chunkRequest = new Request(chunkUrl.href, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    try {
      const response = typeof binding?.fetch === 'function'
        ? await binding.fetch(chunkRequest)
        : await fetch(chunkUrl.href, {
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        });
      const body = await response.json().catch(() => null);
      if (!body) {
        const reason = `Réponse HTTP ${Number(response?.status) || 0} non JSON du sous-appel Worker`;
        return {
          status: Number(response?.status) || 503,
          body: {
            ok: false,
            error: reason,
            blocked: {
              reason,
              request: chunkUrl.href,
              responseStatus: Number(response?.status) || null,
              response: reason,
              objectsRead: 0,
              matched: null,
              pages: 0,
              bytes: 0,
              latencyMs: 0,
            },
          },
        };
      }
      return { status: response.status, body };
    } catch (error) {
      const reason = String(error?.message || error).slice(0, 200);
      return {
        status: 503,
        body: {
          ok: false,
          error: reason,
          blocked: {
            reason,
            request: chunkUrl.href,
            responseStatus: null,
            response: reason,
            objectsRead: 0,
            matched: null,
            pages: 0,
            bytes: 0,
            latencyMs: 0,
          },
        },
      };
    }
  };
}

function cleCellule(row, col) {
  return `${row}:${col}`;
}

/** Agrège des features WFS réelles en cellules, avec les mêmes règles que primitiveMaille. */
export function agregerFeaturesWfs({ layer, features, bbox, colonnes = 5 }) {
  const [west, south, east, north] = Array.isArray(bbox) ? bbox.map(Number) : [];
  if (![west, south, east, north].every(Number.isFinite) || west >= east || south >= north) {
    return { cellules: [], horsBbox: 0 };
  }
  const cols = Math.max(1, Math.min(12, Math.trunc(Number(colonnes) || 5)));
  const rowsN = cols;
  const dx = (east - west) / cols;
  const dy = (north - south) / rowsN;
  const extract = EXTRACTEURS[layer] || null;
  const cells = new Map();
  let horsBbox = 0;
  for (const feature of Array.isArray(features) ? features : []) {
    const point = pointDeFeature(feature);
    if (!point) { horsBbox += 1; continue; }
    if (point.lon < west || point.lon > east || point.lat < south || point.lat > north) {
      horsBbox += 1;
      continue;
    }
    const col = Math.min(cols - 1, Math.max(0, Math.floor((point.lon - west) / dx)));
    const row = Math.min(rowsN - 1, Math.max(0, Math.floor((point.lat - south) / dy)));
    const key = cleCellule(row, col);
    let cell = cells.get(key);
    if (!cell) {
      cell = { row, col, compte: 0, metriques: {}, sommes: {}, moyennes: {}, exemples: [] };
      cells.set(key, cell);
    }
    cell.compte += 1;
    const extracted = typeof extract === 'function' ? extract(feature) : null;
    if (extracted) {
      for (const [cle, valeur] of Object.entries(extracted.metriques || {})) {
        const nombre = Number(valeur);
        if (!Number.isFinite(nombre)) continue;
        cell.metriques[cle] = (cell.metriques[cle] || 0) + nombre;
      }
      for (const [cle, valeur] of Object.entries(extracted.sommes || {})) {
        const nombre = Number(valeur);
        if (!Number.isFinite(nombre)) continue;
        cell.sommes[cle] = (cell.sommes[cle] || 0) + nombre;
      }
      for (const [cle, valeur] of Object.entries(extracted.moyennes || {})) {
        const nombre = Number(valeur);
        if (!Number.isFinite(nombre)) continue;
        if (!cell.moyennes[cle]) cell.moyennes[cle] = { sum: 0, n: 0 };
        cell.moyennes[cle].sum += nombre;
        cell.moyennes[cle].n += 1;
      }
    }
    if (cell.exemples.length < 3) {
      cell.exemples.push(String(feature?.title || feature?.properties?.nom || feature?.properties?.nom_complet || feature?.id || 'objet'));
    }
  }
  return { cellules: [...cells.values()], horsBbox };
}

function fusionnerCelluleWfs(cible, source) {
  const compte = Number(source?.compte);
  if (Number.isFinite(compte) && compte > 0) cible.compte += compte;
  for (const [cle, valeur] of Object.entries(source?.metriques || {})) {
    const nombre = Number(valeur);
    if (!Number.isFinite(nombre)) continue;
    cible.metriques[cle] = (cible.metriques[cle] || 0) + nombre;
  }
  for (const [cle, valeur] of Object.entries(source?.sommes || {})) {
    const nombre = Number(valeur);
    if (!Number.isFinite(nombre)) continue;
    cible.sommes[cle] = (cible.sommes[cle] || 0) + nombre;
  }
  for (const [cle, valeur] of Object.entries(source?.moyennes || {})) {
    const sum = Number(valeur?.sum);
    const n = Number(valeur?.n);
    if (!Number.isFinite(sum) || !Number.isFinite(n) || n <= 0) continue;
    if (!cible.moyennes[cle]) cible.moyennes[cle] = { sum: 0, n: 0 };
    cible.moyennes[cle].sum += sum;
    cible.moyennes[cle].n += n;
  }
  for (const exemple of Array.isArray(source?.exemples) ? source.exemples : []) {
    if (cible.exemples.length >= 3) break;
    cible.exemples.push(String(exemple));
  }
}

/** Reconstruit des features compactes (une par maille) pour le moteur partagé. */
export function featuresDepuisAgregatWfs({ layer, cellules, horsBbox = 0, bbox, colonnes = 5 }) {
  const [west, south, east, north] = Array.isArray(bbox) ? bbox.map(Number) : [];
  if (![west, south, east, north].every(Number.isFinite) || west >= east || south >= north) return [];
  const cols = Math.max(1, Math.min(12, Math.trunc(Number(colonnes) || 5)));
  const rowsN = cols;
  const dx = (east - west) / cols;
  const dy = (north - south) / rowsN;
  const pseudos = [];
  for (const cell of Array.isArray(cellules) ? cellules : []) {
    const row = Math.trunc(Number(cell?.row));
    const col = Math.trunc(Number(cell?.col));
    if (!Number.isFinite(row) || !Number.isFinite(col) || row < 0 || col < 0 || row >= rowsN || col >= cols) continue;
    const compte = Number(cell?.compte);
    if (!Number.isFinite(compte) || compte <= 0) continue;
    const metriques = {};
    for (const [cle, valeur] of Object.entries(cell.metriques || {})) {
      const nombre = Number(valeur);
      if (Number.isFinite(nombre)) metriques[cle] = nombre;
    }
    for (const [cle, valeur] of Object.entries(cell.sommes || {})) {
      const nombre = Number(valeur);
      if (Number.isFinite(nombre)) metriques[cle] = round(nombre, 2);
    }
    for (const [cle, valeur] of Object.entries(cell.moyennes || {})) {
      const sum = Number(valeur?.sum);
      const n = Number(valeur?.n);
      if (Number.isFinite(sum) && Number.isFinite(n) && n > 0) metriques[cle] = round(sum / n, 2);
    }
    const w = west + col * dx;
    const s = south + row * dy;
    pseudos.push({
      id: `agregat:${layer}:${row}:${col}`,
      lat: s + dy / 2,
      lon: w + dx / 2,
      properties: metriques,
      __agregat: { compte, exemples: Array.isArray(cell.exemples) ? cell.exemples.slice(0, 3) : [] },
    });
  }
  const hors = Number(horsBbox);
  if (Number.isFinite(hors) && hors > 0) {
    pseudos.push({
      id: `agregat:${layer}:hors`,
      properties: {},
      __agregat: { compte: hors, exemples: [] },
    });
  }
  return pseudos;
}

/**
 * Enchaîne les tranches WFS agrégées par le Worker : chaque tranche renvoie
 * ses cellules compactes (jamais ses géométries brutes au parent), ce qui
 * garde le parent sous 128 Mo même pour 180 000 tronçons.
 */
/**
 * Une tranche WFS agrégée pour le chat : un seul curseur startIndex, au plus
 * WFS_RAW_SLICE_PAGES pages source (découverte + pages ≤ 9 sous-requêtes),
 * agrégat compact sans aucune géométrie rendue au modèle.
 */
export async function trancheWfsAgregee({ layer, bbox, zoom = 500, startIndex = 0, slicePages = 4, colonnes = 5, fetchImpl, clock } = {}) {
  const zone = Array.isArray(bbox) ? bbox.map(Number) : parseBbox(bbox);
  if (!Array.isArray(zone) || zone.length !== 4 || !zone.every(Number.isFinite) || zone[0] >= zone[2] || zone[1] >= zone[3]) {
    return { ok: false, code: 'INVALID_ARGS', error: 'bbox invalide : w,s,e,n attendus.' };
  }
  const spec = Object.values(FLUX_LAYERS).find((entry) => entry.key === layer || entry.id === layer) || null;
  const key = spec?.key || layer;
  const cols = Math.max(1, Math.min(12, Math.trunc(Number(colonnes) || 5)));
  const maxPages = Math.max(1, Math.min(WFS_RAW_SLICE_PAGES, Number.isFinite(Number(slicePages)) ? Math.trunc(Number(slicePages)) : 4));
  const debut = Math.max(0, Math.trunc(Number(startIndex) || 0));
  try {
    const opened = await queryZoneRaw({
      layerId: key, title: spec?.title || null, bbox: zone.join(','), zoom,
      fetchImpl: typeof fetchImpl === 'function' ? fetchImpl : undefined,
      clock: typeof clock === 'function' ? clock : undefined,
      startIndex: debut, slicePages: maxPages,
    });
    const texte = await new Response(opened.stream).text();
    let payload = null;
    try { payload = JSON.parse(texte); } catch { payload = null; }
    if (!payload || payload.ok === false) {
      const blocked = payload?.blocked || null;
      const upstreamStatus = Number.isFinite(Number(blocked?.responseStatus)) ? Number(blocked.responseStatus) : null;
      const saturated = payload?.saturated === true || blocked?.saturated === true || upstreamStatus === 429;
      const transitoire = !saturated && (
        payload?.transitoire === true || blocked?.transitoire === true
        || payload?.type === 'transitoire' || blocked?.type === 'transitoire'
        || payload?.code === 'SOURCE_TRANSITOIRE'
        || estStatutWfsTransitoire(upstreamStatus)
      );
      const top = payload || {};
      const retryRaw = Number(top.retryAfterSeconds ?? blocked?.retryAfterSeconds);
      const retryAfterSeconds = saturated
        ? Math.max(1, Math.ceil(retryRaw || 5))
        : (transitoire && Number.isFinite(retryRaw) && retryRaw > 0 ? Math.ceil(retryRaw) : null);
      const resumeIndex = Math.max(0, Math.trunc(Number(top.resumeIndex ?? blocked?.resumeIndex ?? top.startIndex ?? debut) || 0));
      const curseur = top.curseur || blocked?.curseur || { startIndex: resumeIndex };
      return {
        ok: false, status: 503, unite: 'wfs', tranche: true,
        code: saturated ? 'SOURCE_SATUREE' : transitoire ? 'SOURCE_TRANSITOIRE' : 'WFS_UNAVAILABLE',
        type: saturated ? 'saturation' : transitoire ? 'transitoire' : 'definitif',
        saturated, transitoire,
        ...(retryAfterSeconds != null ? { retryAfterSeconds } : {}),
        objectsRead: Number(top.objectsRead ?? blocked?.objectsRead ?? 0),
        matched: top.matched ?? blocked?.matched ?? null,
        resumeIndex, curseur,
        error: top.error || (transitoire
          ? `Source temporairement indisponible, reprise possible · objets déjà lus ${Number(top.objectsRead ?? blocked?.objectsRead ?? 0)}${top.matched != null ? `/${top.matched}` : ''}`
          : 'Flux WFS brut illisible.'),
        blocked,
        layer: top.layer || key, layerId: top.layerId || spec?.id || null,
        bbox: zone,
      };
    }
    const features = Array.isArray(payload.features) ? payload.features : [];
    const agregat = agregerFeaturesWfs({ layer: key, features, bbox: zone, colonnes: cols });
    const curseur = {
      depart: Number(payload.startIndex ?? debut),
      suivant: payload.nextStartIndex ?? null,
      done: payload.done !== false,
      pageSize: payload.pageSize ?? null,
      totalPages: payload.totalPages ?? null,
    };
    const objetsLus = Number(payload.objectsRead ?? features.length);
    const matched = payload.matched != null && Number.isFinite(Number(payload.matched)) ? Number(payload.matched) : null;
    return {
      ok: true, status: 200, unite: 'wfs', tranche: true, agregat: true,
      layer: payload.layer || key,
      layerId: payload.layerId || spec?.id || null,
      label: payload.label || spec?.label || null,
      unit: payload.unit || spec?.unit || null,
      bbox: zone,
      grille: { colonnes: cols, lignes: cols },
      cellules: agregat.cellules,
      cellulesTotal: agregat.cellules.length,
      horsBbox: agregat.horsBbox,
      compteurs: {
        objets: Number(payload.objects ?? features.length),
        objetsLus,
        matched,
        pages: Number(payload.pages ?? 0),
        bytes: Number(payload.bytes ?? 0),
        latencyMs: Number(payload.latencyMs ?? 0),
        unplaced: Number(payload.unplaced ?? 0),
      },
      objects: Number(payload.objects ?? features.length),
      objectsRead: objetsLus,
      matched,
      pages: Number(payload.pages ?? 0),
      bytes: Number(payload.bytes ?? 0),
      latencyMs: Number(payload.latencyMs ?? 0),
      unplaced: Number(payload.unplaced ?? 0),
      cached: false,
      curseur,
      nextCurseur: curseur.suivant,
      done: curseur.done,
      startIndex: curseur.depart,
      nextStartIndex: curseur.suivant,
      pageSize: curseur.pageSize,
      totalPages: curseur.totalPages,
      source: payload.source || null,
    };
  } catch (error) {
    const blocked = error?.blocked || null;
    const upstreamStatus = Number.isFinite(Number(blocked?.responseStatus)) ? Number(blocked.responseStatus) : null;
    const saturated = blocked?.saturated === true || upstreamStatus === 429;
    const transitoire = !saturated && (
      blocked?.transitoire === true || blocked?.type === 'transitoire' || estStatutWfsTransitoire(upstreamStatus)
      || error?.name === 'AbortError' || error?.name === 'TimeoutError'
    );
    const retryRaw = Number(blocked?.retryAfterSeconds);
    const retryAfterSeconds = saturated
      ? Math.max(1, Math.ceil(retryRaw || 5))
      : (transitoire && Number.isFinite(retryRaw) && retryRaw > 0 ? Math.ceil(retryRaw) : null);
    return {
      ok: false, status: 503, unite: 'wfs', tranche: true,
      code: saturated ? 'SOURCE_SATUREE' : transitoire ? 'SOURCE_TRANSITOIRE' : 'WFS_UNAVAILABLE',
      type: saturated ? 'saturation' : transitoire ? 'transitoire' : 'definitif',
      saturated, transitoire,
      ...(retryAfterSeconds != null ? { retryAfterSeconds } : {}),
      objectsRead: Number(blocked?.objectsRead ?? 0),
      matched: blocked?.matched ?? null,
      resumeIndex: debut, curseur: { startIndex: debut },
      error: transitoire
        ? `Source temporairement indisponible, reprise possible · objets déjà lus ${Number(blocked?.objectsRead ?? 0)}`
        : String(error?.message || error).slice(0, 220),
      blocked,
      layer: key, layerId: spec?.id || null, bbox: zone,
    };
  }
}

/**
 * Une tranche zone-flux agrégée pour le chat : entreprises/BAN utilisent le
 * curseur de l’étape 43, puis les features sont agrégées et jamais renvoyées.
 */
export async function trancheZoneFluxAgregee({ layer, bbox, zoom = 500, startIndex = 0, startPage = 1, slicePages = 4, colonnes = 5, naf, effectif, env, options = {} } = {}) {
  const zone = Array.isArray(bbox) ? bbox.map(Number) : parseBbox(bbox);
  if (!Array.isArray(zone) || zone.length !== 4 || !zone.every(Number.isFinite) || zone[0] >= zone[2] || zone[1] >= zone[3]) {
    return { ok: false, code: 'INVALID_ARGS', error: 'bbox invalide : w,s,e,n attendus.' };
  }
  const spec = Object.values(ZONE_FLUX_LAYERS).find((entry) => entry.key === layer || entry.id === layer) || null;
  const key = spec?.key || layer;
  const cols = Math.max(1, Math.min(12, Math.trunc(Number(colonnes) || 5)));
  const params = {
    layer: key, bbox: zone.join(','), zoom,
    ...(key === 'entreprises' ? { startPage: Math.max(1, Math.trunc(Number(startPage) || 1)), slicePages: Math.max(1, Math.min(20, Math.trunc(Number(slicePages) || 4))) } : {}),
    ...(key === 'ban' ? { startIndex: Math.max(0, Math.trunc(Number(startIndex) || 0)), slicePages: Math.max(1, Math.min(4, Math.trunc(Number(slicePages) || 1))) } : {}),
    ...(key === 'cadastre' ? { aggregate: '1' } : {}),
    ...(naf ? { naf } : {}), ...(effectif ? { effectif } : {}),
  };
  let result;
  const binding = options?.binding;
  if (binding && typeof binding.fetch === 'function') {
    // Invocation Worker séparée via le binding de service : la lecture
    // zone-flux dispose de son propre quota de sous-requêtes, le parent ne
    // compte qu'un appel. Repli direct si le binding échoue hors budget.
    try {
      const url = new URL(`https://atlas.internal${ZONE_FLUX_ROUTE}`);
      for (const [key, value] of Object.entries(params || {})) {
        if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
      }
      const requestLoopback = () => binding.fetch(new Request(url.href, { method: 'GET', headers: { Accept: 'application/json' } }));
      let response = await requestLoopback();
      let body = await response.json().catch(() => null);
      if (!body && response.status >= 500) {
        // Un 502/503 nu du binding se retente une fois avant tout repli direct.
        await new Promise((resolve) => setTimeout(resolve, 250));
        response = await requestLoopback();
        body = await response.json().catch(() => null);
      }
      if (!body) throw new Error(`Réponse HTTP ${response.status} non JSON de la lecture zone-flux`);
      result = { status: response.status, body };
    } catch (error) {
      if (error?.code === 'WORKER_BUDGET' || /Budget de sous-requêtes Worker atteint/.test(String(error?.message || error))) throw error;
      result = await callAtlasRoute(zoneFluxRoute, ZONE_FLUX_ROUTE, params, env, options);
    }
  } else {
    result = await callAtlasRoute(zoneFluxRoute, ZONE_FLUX_ROUTE, params, env, options);
  }
  const body = result.body;
  if (result.status >= 400 || !body || body.ok === false) {
    const blocked = body?.blocked || null;
    const upstreamStatus = Number.isFinite(Number(blocked?.responseStatus)) ? Number(blocked.responseStatus) : null;
    const saturated = body?.saturated === true || blocked?.saturated === true || upstreamStatus === 429 || /satur/i.test(String(body?.error || ''));
    const transitoire = !saturated && (
      body?.transitoire === true || blocked?.transitoire === true
      || body?.type === 'transitoire' || blocked?.type === 'transitoire'
      || body?.code === 'SOURCE_TRANSITOIRE'
      || estStatutTransitoire(upstreamStatus)
    );
    const retryRaw = Number(body?.retryAfterSeconds ?? blocked?.retryAfterSeconds);
    const retryAfterSeconds = saturated
      ? Math.max(1, Math.ceil(retryRaw || 5))
      : (transitoire && Number.isFinite(retryRaw) && retryRaw > 0 ? Math.ceil(retryRaw) : null);
    const objectsRead = Number(body?.objectsRead ?? blocked?.objectsRead ?? 0);
    const matched = body?.matched ?? blocked?.matched ?? null;
    const resumePage = body?.resumePage ?? blocked?.resumePage ?? (key === 'entreprises' ? Number(params.startPage || 1) : null);
    const curseur = body?.curseur || blocked?.curseur || (resumePage != null ? { startPage: resumePage } : null);
    return {
      ok: false, status: result.status, unite: 'zone-flux', tranche: true,
      code: saturated ? 'SOURCE_SATUREE' : transitoire ? 'SOURCE_TRANSITOIRE' : (body?.code || 'ZONE_FLUX_UNAVAILABLE'),
      type: saturated ? 'saturation' : transitoire ? 'transitoire' : 'definitif',
      saturated, transitoire,
      ...(retryAfterSeconds != null ? { retryAfterSeconds } : {}),
      objectsRead,
      matched,
      ...(resumePage != null ? { resumePage } : {}),
      ...(curseur != null ? { curseur } : {}),
      error: body?.error || (saturated
        ? `Source saturée, réessai dans ${retryAfterSeconds} s · objets déjà lus ${objectsRead}`
        : transitoire
          ? `Source temporairement indisponible, reprise possible · objets déjà lus ${objectsRead}${matched != null ? `/${matched}` : ''}`
          : `HTTP ${result.status}`),
      blocked,
      layer: body?.layer || key, layerId: body?.layerId || spec?.id || null, bbox: zone,
      blockages: Array.isArray(body?.blockages) ? body.blockages.slice(0, 3) : [],
    };
  }
  const features = Array.isArray(body.features) ? body.features : [];
  const agregat = agregerFeaturesWfs({ layer: key, features, bbox: zone, colonnes: cols });
  const chunked = body.chunked === true;
  const depart = key === 'entreprises' ? Number(body.startPage ?? params.startPage ?? startPage ?? 1) : Number(body.startIndex ?? params.startIndex ?? startIndex ?? 0);
  const done = chunked ? body.done === true : true;
  const suivantBrut = !done ? (key === 'entreprises' ? (body.nextPage ?? null) : (body.nextStartIndex ?? null)) : null;
  const suivant = Number.isFinite(Number(suivantBrut)) && Number(suivantBrut) > depart ? Number(suivantBrut) : null;
  const curseur = { depart, suivant, done: done || suivant == null, pageSize: body.pageSize ?? null, totalPages: body.totalPages ?? null };
  return {
    ok: true, status: result.status, unite: 'zone-flux', tranche: true, agregat: true,
    layer: body.layer || key, layerId: body.layerId || spec?.id || null,
    label: body.label || spec?.label || null, unit: body.unit || spec?.unit || null,
    bbox: zone,
    grille: { colonnes: cols, lignes: cols },
    cellules: agregat.cellules,
    cellulesTotal: agregat.cellules.length,
    horsBbox: agregat.horsBbox,
    compteurs: {
      objets: Number(body.objects ?? features.length),
      objetsLus: Number(body.objectsRead ?? features.length),
      matched: body.matched != null && Number.isFinite(Number(body.matched)) ? Number(body.matched) : null,
      pages: Number(body.pages ?? 0),
      bytes: Number(body.bytes ?? 0),
      latencyMs: Number(body.latencyMs ?? 0),
      unplaced: Number(body.unplaced ?? 0),
    },
    objects: Number(body.objects ?? features.length),
    objectsRead: Number(body.objectsRead ?? features.length),
    matched: body.matched != null && Number.isFinite(Number(body.matched)) ? Number(body.matched) : null,
    placed: body.placed ?? null,
    unplaced: Number(body.unplaced ?? 0),
    pages: Number(body.pages ?? 0),
    bytes: Number(body.bytes ?? 0),
    latencyMs: Number(body.latencyMs ?? 0),
    cached: Boolean(body.cached),
    complete: body.complete !== false,
    curseur,
    nextCurseur: curseur.suivant,
    done: curseur.done,
    ...(key === 'entreprises' ? { startPage: depart, nextPage: curseur.suivant } : {}),
    ...(key !== 'entreprises' ? { startIndex: depart, nextStartIndex: curseur.suivant, pageSize: curseur.pageSize, totalPages: curseur.totalPages } : {}),
    filters: body.filters || null,
    avertissements: Array.isArray(body.blockages) ? body.blockages.length : 0,
    blocked: body.blocked || null,
    source: body.source || null,
  };
}

export async function chargerWfsZoneAgrege({ layer, bbox, colonnes = 5, env, options = {}, chargerTranche = null }) {
  const cellules = new Map();
  let horsBbox = 0;
  const result = await chargerWfsZoneComplet({
    layer,
    bbox,
    env,
    options,
    chargerTranche,
    surTranche: (payload) => {
      if (payload?.agregat !== true || !Array.isArray(payload.cellules)) {
        throw new Error(`Tranche WFS sans agrégat de mailles pour la couche ${layer}`);
      }
      for (const source of payload.cellules) {
        const row = Math.trunc(Number(source?.row));
        const col = Math.trunc(Number(source?.col));
        if (!Number.isFinite(row) || !Number.isFinite(col)) continue;
        const key = cleCellule(row, col);
        let cell = cellules.get(key);
        if (!cell) {
          cell = { row, col, compte: 0, metriques: {}, sommes: {}, moyennes: {}, exemples: [] };
          cellules.set(key, cell);
        }
        fusionnerCelluleWfs(cell, source);
      }
      const hors = Number(payload.horsBbox);
      if (Number.isFinite(hors) && hors > 0) horsBbox += hors;
    },
  });
  if (result.status >= 400 || !result.body || result.body.ok === false) return result;
  const features = featuresDepuisAgregatWfs({ layer, cellules: [...cellules.values()], horsBbox, bbox, colonnes });
  const objets = Number(result.body.objectsRead ?? result.body.objects ?? features.length);
  return { status: result.status, body: { ...result.body, features, objets } };
}

/**
 * Lit une couche WFS via le transport par tranches de /api/atlas/wfs-zone
 * (curseur startIndex → nextStartIndex/done) et assemble toutes les features.
 * Un seul chemin pour Node et le Worker : sans tranche, la route garde son
 * comportement d’appel unique ; une tranche en échec ou incomplète produit un
 * blocage nommé et chiffré.
 */
export async function chargerWfsZoneComplet({ layer, bbox, env, options = {}, chargerTranche = null, surTranche = null }) {
  const features = [];
  const paramsBase = { layer, bbox: bbox ? bbox.join(',') : '', zoom: 500 };
  const transmetTranche = typeof surTranche === 'function';
  const recus = { total: 0 };
  const lireTranche = typeof chargerTranche === 'function'
    ? chargerTranche
    : (params) => callAtlasRoute(wfsZoneRoute, WFS_ZONE_ROUTE, params, env, options);
  let firstBody = null;
  let cursor = 0;
  let chunks = 0;
  let pages = 0;
  let bytes = 0;
  let latencyMs = 0;
  let matched = null;
  let lastRequest = null;
  for (;;) {
    const result = await lireTranche({ ...paramsBase, startIndex: cursor });
    const payload = result?.body;
    if (result.status >= 400 || !payload || payload.ok === false) {
      if (chunks === 0) return result;
      const blocked = blockedDetails(payload, `Couche WFS ${layer} indisponible`);
      return {
        status: 503,
        body: {
          ok: false,
          error: payload?.error || blocked.reason,
          blocked: {
            ...blocked,
            reason: `Tranche WFS ${chunks + 1} en échec : ${blocked.reason}`,
            request: blocked.request || lastRequest,
            responseStatus: blocked.responseStatus ?? result.status ?? null,
            objectsRead: Math.max(recus.total, Number(blocked.objectsRead || 0)),
            matched: matched ?? blocked.matched,
            pages: pages + Number(blocked.pages || 0),
            bytes: bytes + Number(blocked.bytes || 0),
            latencyMs: latencyMs + Number(blocked.latencyMs || 0),
          },
        },
      };
    }
    if (!firstBody) {
      firstBody = payload;
      matched = payload.matched != null && Number.isFinite(Number(payload.matched)) ? Number(payload.matched) : null;
    } else if (matched != null && payload.matched != null && Number.isFinite(Number(payload.matched)) && Number(payload.matched) !== matched) {
      return {
        status: 503,
        body: {
          ok: false,
          error: 'Comptage WFS incohérent entre tranches',
          blocked: {
            reason: 'Pagination WFS incohérente : nombre annoncé différent entre tranches',
            request: payload.request?.last || lastRequest,
            responseStatus: result.status,
            response: `matched=${matched} puis ${payload.matched} à startIndex=${cursor}`,
            objectsRead: recus.total,
            matched,
            pages,
            bytes,
            latencyMs,
          },
        },
      };
    }
    const chunk = Array.isArray(payload.features) ? payload.features : [];
    if (transmetTranche) {
      try {
        await surTranche(payload, chunk);
      } catch (error) {
        const reason = String(error?.message || error).slice(0, 200);
        return {
          status: 503,
          body: {
            ok: false,
            error: reason,
            blocked: {
              reason: `Tranche WFS ${chunks + 1} illisible : ${reason}`,
              request: payload.request?.last || lastRequest,
              responseStatus: result.status ?? null,
              response: reason,
              objectsRead: recus.total,
              matched,
              pages,
              bytes,
              latencyMs,
            },
          },
        };
      }
    } else {
      for (const feature of chunk) features.push(feature);
    }
    if (transmetTranche) {
      const objetsTranche = Number(payload.objects ?? payload.objectsRead ?? 0);
      recus.total += Number.isFinite(objetsTranche) && objetsTranche > 0 ? objetsTranche : 0;
    } else {
      recus.total += chunk.length;
    }
    pages += Number(payload.pages || 0);
    bytes += Number(payload.bytes || 0);
    latencyMs += Number(payload.latencyMs || 0);
    lastRequest = payload.request?.last || lastRequest;
    chunks += 1;
    if (payload.chunked !== true) break;
    if (payload.done === true || payload.nextStartIndex == null) break;
    const next = Number(payload.nextStartIndex);
    if (!Number.isFinite(next) || next <= cursor) {
      return {
        status: 503,
        body: {
          ok: false,
          error: 'Curseur WFS non progressif',
          blocked: {
            reason: 'Curseur WFS non progressif : nextStartIndex ne progresse pas',
            request: payload.request?.last || lastRequest,
            responseStatus: result.status,
            response: `startIndex=${cursor} · nextStartIndex=${payload.nextStartIndex}`,
            objectsRead: recus.total,
            matched,
            pages,
            bytes,
            latencyMs,
          },
        },
      };
    }
    cursor = next;
  }
  const body = {
    ...firstBody,
    ok: true,
    features,
    objects: recus.total,
    objectsRead: recus.total,
    placed: transmetTranche ? 0 : features.length,
    unplaced: 0,
    pages,
    bytes,
    latencyMs,
    complete: true,
    ...(firstBody.chunked === true ? { chunks, nextStartIndex: null, done: true } : {}),
    request: {
      ...(firstBody.request && typeof firstBody.request === 'object' ? firstBody.request : {}),
      last: lastRequest ?? firstBody.request?.last ?? null,
    },
  };
  if (body.rawRelay === true && matched != null && recus.total !== matched) {
    return {
      status: 503,
      body: {
        ok: false,
        error: `Flux WFS brut incomplet : ${recus.total} objet(s) reçu(s) sur ${matched} annoncé(s)`,
        blocked: {
          reason: 'Pagination WFS incomplète : nombre d’objets reçus différent du nombre annoncé',
          request: body.request?.last || null,
          responseStatus: firstBody.responseStatus ?? null,
          response: `features=${recus.total} · matched=${matched}`,
          objectsRead: recus.total,
          matched,
          pages,
          bytes,
          latencyMs,
        },
      },
    };
  }
  return { status: 200, body };
}

async function fetchViaBinding(binding, path, params = {}) {
  const url = new URL(`https://atlas.internal${path}`);
  for (const [key, value] of Object.entries(params || {})) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
  }
  try {
    const response = await binding.fetch(new Request(url.href, { method: 'GET', headers: { Accept: 'application/json' } }));
    const body = await response.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      const reason = `Réponse HTTP ${Number(response?.status) || 0} non JSON du sous-appel Worker`;
      return { status: Number(response?.status) || 503, body: { ok: false, error: reason, blocked: blockedDetails(null, reason) } };
    }
    return { status: response.status, body };
  } catch (error) {
    const reason = String(error?.message || error).slice(0, 200);
    return { status: 503, body: { ok: false, error: reason, blocked: blockedDetails(null, reason) } };
  }
}

async function appelZoneFluxSimulation(params, env, options = {}) {
  // En test ou avec un fetchImpl injecté, conserver le chemin de route complet
  // (repli local compris). En production Worker, lire la source directement
  // évite la sérialisation JSON d’un lot DVF de plusieurs milliers d’objets.
  if (typeof options?.fetchImpl === 'function' && !options?.preferDirect) {
    return callAtlasRoute(zoneFluxRoute, ZONE_FLUX_ROUTE, params, env, options);
  }
  const bbox = parseBbox(params?.bbox);
  if (!bbox) {
    return { status: 400, body: { ok: false, error: 'bbox invalide : w,s,e,n attendus' } };
  }
  // Si le binding de service est disponible, chaque couche tourne dans sa
  // propre invocation ; sinon lecture directe (repli local ci-dessous).
  // Zone communale : le WFS Géorisques (9 familles + capacités, ~10 requêtes)
  // ferait dépasser la limite Worker (~20 sous-requêtes) à lui seul avec DVF et
  // population. On lit d'abord le jeu local Géorisques (daté, Licence Ouverte).
  const [w0G, s0G, e0G, n0G] = bbox;
  const aireG = Math.max(0, e0G - w0G) * Math.max(0, n0G - s0G);
  if (String(params?.layer || '') === 'georisques' && aireG > 0 && aireG < 0.05) {
    try {
      const specG = ZONE_FLUX_LAYERS.georisques;
      const repliG = await repliLocalZoneFlux(env, options?.requestUrl || 'https://atlas.internal', specG, bbox, {
        clock: options?.clock,
        fetcher: env?.ASSETS?.fetch?.bind(env.ASSETS),
        zoom: Number(params?.zoom) || 1,
        details: null,
      });
      if (repliG && Array.isArray(repliG.features) && repliG.features.length) return { status: 200, body: repliG };
    } catch { /* lecture directe ci-dessous */ }
  }
  const bindingCouche = typeof options?.fetchImpl !== 'function'
    ? (options?.workerBinding || resoudreBindingSoi(env, options))
    : null;
  if (bindingCouche && typeof bindingCouche.fetch === 'function') {
    const zfUrl = new URL(ZONE_FLUX_ROUTE, options?.requestUrl || 'https://atlas.internal');
    for (const [key, value] of Object.entries(params || {})) {
      if (value !== undefined && value !== null && value !== '') zfUrl.searchParams.set(key, String(value));
    }
    try {
      const response = await bindingCouche.fetch(new Request(zfUrl.href, { method: 'GET', headers: { Accept: 'application/json' } }));
      const body = await response.json().catch(() => null);
      if (body && typeof body === 'object') {
        if (response.status < 500 || body.ok === true) return { status: response.status, body };
      }
    } catch { /* repli direct ci-dessous */ }
  }
  const baseFetch = typeof options?.fetchImpl === 'function' ? options.fetchImpl : (...args) => fetch(...args);
  const fetchImpl = withGeopfApiKey(baseFetch, env?.GEOPF_API_KEY);
  try {
    const body = await queryZoneFlux({
      layerId: String(params?.layer || ''),
      bbox,
      zoom: Number(params?.zoom) || 1,
      naf: params?.naf,
      effectif: params?.effectif,
      fetchImpl,
      clock: options?.clock,
      cache: null,
      maxObjects: Number.MAX_SAFE_INTEGER,
      maxPages: Number.MAX_SAFE_INTEGER,
      maxBytes: Number.MAX_SAFE_INTEGER,
      maxCommunes: Number.MAX_SAFE_INTEGER,
      maxGeocode: Number.MAX_SAFE_INTEGER,
      melodiMinIntervalMs: options?.melodiMinIntervalMs,
      aggregate: params?.aggregate === '1' || params?.aggregate === true,
      startIndex: Number(params?.startIndex) || 0,
      slicePages: params?.slicePages != null ? Number(params.slicePages) : null,
      startPage: Number(params?.startPage) || 1,
    });
    return { status: 200, body };
  } catch (error) {
    const cause = error?.cause ? ` (${String(error.cause?.message || error.cause).slice(0, 140)})` : '';
    const reason = String(error?.message || error).slice(0, 200);
    // Même repli local que la route zone-flux : si l'amont échoue, les
    // fichiers statiques /data/layers servent de source réelle datée.
    try {
      const cle = String(params?.layer || '').trim();
      const specCouche = ZONE_FLUX_LAYERS[cle]
        || Object.values(ZONE_FLUX_LAYERS).find((spec) => spec.id === cle || spec.key === cle)
        || (cle === 'france-georisques' ? ZONE_FLUX_LAYERS.georisques : null);
      if (specCouche) {
        const repli = await repliLocalZoneFlux(env, options?.requestUrl || 'https://atlas.internal', specCouche, bbox, {
          clock: options?.clock,
          fetcher: env?.ASSETS?.fetch?.bind(env.ASSETS),
          zoom: Number(params?.zoom) || 1,
          details: { code: 'SOURCE_EN_ECHEC', source: 'zone-flux', raison: reason },
        });
        if (repli) return { status: 200, body: repli };
      }
    } catch { /* repli indisponible : blocage chiffré ci-dessous */ }
    const detail = `${reason}${cause}`;
    return { status: 503, body: { ok: false, error: detail, blocked: blockedDetails(null, detail) } };
  }
}

async function callAtlasRoute(routeFn, path, params, env, options) {
  const url = new URL(`https://atlas.internal${path}`);
  for (const [key, value] of Object.entries(params || {})) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
  }
  try {
    const response = await routeFn(new Request(url, { method: 'GET' }), env, options || {});
    const body = await response.json().catch(() => null);
    return { status: response.status, body };
  } catch (error) {
    return {
      status: 503,
      body: {
        ok: false,
        error: String(error?.message || error).slice(0, 200),
        blocked: blockedDetails(null, String(error?.message || error).slice(0, 200)),
      },
    };
  }
}

const GEO_API = 'https://geo.api.gouv.fr';
const GEO_API_CACHE = new Map();
const BBOX_DEPARTEMENT_MARGE_DEG = 0.01;

function bboxDeCentresDeCommunes(communes) {
  if (!Array.isArray(communes) || communes.length < 2) return null;
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  let centres = 0;
  for (const commune of communes) {
    const coords = commune?.centre?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) continue;
    const lon = Number(coords[0]);
    const lat = Number(coords[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    centres += 1;
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  if (centres < 2 || maxLon - minLon < 0.05 || maxLat - minLat < 0.05) return null;
  return [
    Math.max(-180, Number((minLon - BBOX_DEPARTEMENT_MARGE_DEG).toFixed(5))),
    Math.max(-85, Number((minLat - BBOX_DEPARTEMENT_MARGE_DEG).toFixed(5))),
    Math.min(180, Number((maxLon + BBOX_DEPARTEMENT_MARGE_DEG).toFixed(5))),
    Math.min(85, Number((maxLat + BBOX_DEPARTEMENT_MARGE_DEG).toFixed(5))),
  ];
}

async function chargerBboxDepartement(code, options) {
  try {
    // /communes?codeDepartement=… répond en ~0,1–0,6 s, contre ~8,6 s pour
    // l'ancien /departements/{code}/communes (même contenu, même référentiel).
    const url = `${GEO_API}/communes?codeDepartement=${encodeURIComponent(code)}&fields=nom,code,centre`;
    const communes = await fetchGeoApiJson(url, options);
    return bboxDeCentresDeCommunes(communes);
  } catch {
    return null;
  }
}

function normerLibelleZone(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/['’]/g, ' ').replace(/\s+/g, ' ');
}

const MOTS_VIDES_ZONE = new Set([
  'de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'un', 'une', 'et', 'en', 'au', 'aux',
  'departement', 'region', 'commune', 'ville', 'zone', 'lieu', 'adresse',
]);

/**
 * Vérifie qu’un résultat de géocodage correspond réellement à la demande :
 * score suffisant, pas de rue homonyme sans numéro, et au moins un mot
 * significatif de la demande présent dans le libellé résolu. Un homonyme
 * (« département de la Lune » → « Rue du Département 75018 Paris ») est refusé
 * pour qu’aucune action carte ne parte sur une autre zone.
 */
export function zoneGeocodeCorrespond(zoneLabel, resolved) {
  const label = normerLibelleZone(zoneLabel);
  const cible = normerLibelleZone(resolved?.label || '');
  if (!label || !cible) return false;
  const score = Number(resolved?.score);
  if (Number.isFinite(score) && score < 0.55) return false;
  const type = String(resolved?.type || '').toLowerCase();
  if (['street', 'housenumber'].includes(type) && !/\d/.test(label)) return false;
  const tokens = label.split(/[^a-z0-9]+/).filter((token) => token.length >= 3 && !MOTS_VIDES_ZONE.has(token));
  if (!tokens.length) return true;
  return tokens.some((token) => cible.includes(token));
}

/**
 * Résout une zone lisible pour l’affichage carte (département ou lieu) :
 * un département est résolu par son nom officiel auprès de geo.api.gouv.fr
 * (jamais par une rue homonyme), puis sa bbox vient des centres de communes.
 * Un lieu non départemental retombe sur la résolution existante.
 */
const ZONE_AFFICHAGE_CACHE = new Map();
const ZONE_AFFICHAGE_CACHE_TTL_MS = 5 * 60 * 1000;

// Résolution directe d'une commune française par son nom officiel (geo.api.gouv.fr),
// y compris les petites communes et les graphies sans traits d'union ou sans accents.
async function resoudreCommuneNomGeo(candidat, options = {}) {
  const label = String(candidat || '').trim();
  if (!label || label.length < 2 || /\d/.test(label)) return null;
  try {
    const list = await fetchGeoApiJson(`${GEO_API}/communes?nom=${encodeURIComponent(label)}&fields=nom,code,centre,population&format=json`, options);
    if (!Array.isArray(list) || !list.length) return null;
    const cible = normerLibelleZone(label).replace(/[-–—]/g, ' ').replace(/\s+/g, ' ').trim();
    const normLoose = (v) => normerLibelleZone(v).replace(/[-–—]/g, ' ').replace(/\bst\b/g, 'saint').replace(/\bste\b/g, 'sainte').replace(/\s+/g, ' ').trim();
    const hit = list.find((c) => normLoose(c?.nom) === normLoose(cible) || normLoose(c?.nom) === normLoose(label));
    const coords = hit?.centre?.coordinates;
    if (!hit || !Array.isArray(coords)) return null;
    const lon = Number(coords[0]); const lat = Number(coords[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
    const dLat = 0.06;
    const dLon = 0.06 / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
    const bbox = [lon - dLon, lat - dLat, lon + dLon, lat + dLat].map((v) => Number(v.toFixed(5)));
    const source = { name: 'geo.api.gouv.fr — communes (nom)', endpoints: ['/communes?nom={nom}'], license: 'Licence Ouverte 2.0' };
    return {
      ok: true, type: 'commune', label: hit.nom || label, code: String(hit.code || ''),
      bbox, lat: Number(lat.toFixed(6)), lon: Number(lon.toFixed(6)),
      source, origine: { label: hit.nom || label, code: String(hit.code || ''), type: 'commune', bbox, source },
    };
  } catch { return null; }
}

export async function resoudreZoneAffichage(zoneLabel, options = {}) {
  const label = String(zoneLabel || '').trim();
  if (!label) return { ok: false, error: 'Libellé de zone vide.' };
  const cacheKey = label.toLowerCase();
  const cached = ZONE_AFFICHAGE_CACHE.get(cacheKey);
  if (cached && Date.now() - cached.at < ZONE_AFFICHAGE_CACHE_TTL_MS) return { ...cached.value, cached: true };
  const value = await resoudreZoneAffichageBrut(label, options);
  if (value?.ok) ZONE_AFFICHAGE_CACHE.set(cacheKey, { at: Date.now(), value });
  return value;
}

async function resoudreZoneAffichageBrut(label, options = {}) {
  const sansPrefixe = label
    .replace(/^d[ée]partement\s+(?:de\s+l['’]|de\s+la\s+|des\s+|du\s+|de\s+|d['’])?/i, '')
    .replace(/\s*\([0-9]{2,3}[AB]?\)\s*$/i, '')
    .trim();
  const candidat = sansPrefixe || label;
  const demandeDepartement = /^d[ée]partement\b/i.test(label)
    || /\bd[ée]partement\s+(?:de\s+la\s+|de\s+l['’]|des\s+|du\s+|de\s+|d['’])/i.test(label);
  let departementErreur = null;
  let departementMatch = null;
  // Code de département explicite (« département 57 », « Moselle (57) »).
  const codeLabel = label.match(/\((\d{2,3}[AB]?)\)\s*$/i);
  const codeExplicite = codeLabel ? codeLabel[1].toUpperCase() : (/^\d{2,3}[AB]?$/i.test(candidat) ? candidat.toUpperCase() : '');
  try {
    if (codeExplicite) {
      const row = await fetchGeoApiJson(`${GEO_API}/departements/${encodeURIComponent(codeExplicite)}?fields=nom,code,chefLieu`, options);
      if (row && typeof row === 'object' && row.code) departementMatch = row;
    }
  } catch (error) {
    departementErreur = error;
  }
  if (candidat && !departementMatch) {
    try {
      const rows = await fetchGeoApiJson(`${GEO_API}/departements?nom=${encodeURIComponent(candidat)}&fields=nom,code,chefLieu`, options);
      const list = Array.isArray(rows) ? rows : [];
      const cible = normerLibelleZone(candidat);
      const match = list.find((row) => normerLibelleZone(row?.nom) === cible)
        || (list.length === 1 && normerLibelleZone(list[0]?.nom).includes(cible) ? list[0] : null);
      if (match?.code) departementMatch = match;
    } catch (error) {
      if (!departementErreur) departementErreur = error;
    }
  }
  if (departementMatch?.code) {
    try {
      const match = departementMatch;
      {
        let bbox = await chargerBboxDepartement(match.code, options);
        let lat = null;
        let lon = null;
        if (!bbox && match.chefLieu) {
          try {
            const commune = await fetchGeoApiJson(`${GEO_API}/communes/${encodeURIComponent(String(match.chefLieu))}?fields=nom,code,centre`, options);
            const coords = commune?.centre?.coordinates;
            if (Array.isArray(coords) && Number.isFinite(Number(coords[0])) && Number.isFinite(Number(coords[1]))) {
              lat = Number(coords[1]); lon = Number(coords[0]);
              const dLon = 0.35 / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
              bbox = [
                Number((lon - dLon).toFixed(5)), Number((lat - 0.35).toFixed(5)),
                Number((lon + dLon).toFixed(5)), Number((lat + 0.35).toFixed(5)),
              ];
            }
          } catch { /* bbox indisponible : repli ci-dessous */ }
        }
        if (bbox) {
          const centreLat = lat ?? Number(((bbox[1] + bbox[3]) / 2).toFixed(6));
          const centreLon = lon ?? Number(((bbox[0] + bbox[2]) / 2).toFixed(6));
          return {
            ok: true, type: 'departement', label: match.nom || candidat, code: match.code,
            bbox, lat: centreLat, lon: centreLon,
            source: { name: 'geo.api.gouv.fr — découpage administratif', endpoints: ['/departements', '/communes?codeDepartement={code}'], license: 'Licence Ouverte 2.0' },
            origine: { label: match.nom || candidat, code: match.code, type: 'departement', bbox },
          };
        }
      }
    } catch (error) {
      departementErreur = error;
    }
  }
  if (demandeDepartement) {
    const raison = departementErreur
      ? `Référentiel départemental indisponible (${String(departementErreur?.message || departementErreur).slice(0, 120)}) pour « ${candidat} ».`
      : departementMatch
        ? `Département « ${candidat} » trouvé dans geo.api.gouv.fr mais sans bbox exploitable.`
        : `Département « ${candidat} » introuvable dans le référentiel officiel geo.api.gouv.fr : aucun département de ce nom.`;
    const error = `${raison} Aucune zone homonyme n’est utilisée et aucune action carte n’est émise.`;
    return {
      ok: false,
      error,
      blocked: {
        reason: raison, responseStatus: null, response: `geo.api.gouv.fr/departements?nom=${candidat}`,
        objectsRead: 0, matched: 0, pages: 0, bytes: 0, latencyMs: 0,
      },
      status: 404,
    };
  }
  const communeDirecte = await resoudreCommuneNomGeo(candidat === label ? label : candidat, options);
  if (communeDirecte) return communeDirecte;
  const fallback = await resoudreBbox({ zoneLabel: label, niveau: 'commune', env: options.env || null, options: { fetchImpl: options.fetchImpl }, autoriserMonde: false, bboxDepartementale: false });
  if (fallback?.ok && Array.isArray(fallback.bbox)) {
    if (!zoneGeocodeCorrespond(label, fallback.origine)) {
      const homonyme = fallback.origine?.label || label;
      const raison = `Zone « ${label} » non résolue : le géocodage ne rend qu’un homonyme « ${homonyme} » (score ${fallback.origine?.score ?? 'inconnu'}, type ${fallback.origine?.type || 'inconnu'}).`;
      return {
        ok: false,
        error: `${raison} Aucune action carte n’est émise sur une autre zone.`,
        blocked: {
          ...(fallback.blocked || {}),
          reason: raison, responseStatus: fallback.blocked?.responseStatus ?? null,
          response: homonyme,
        },
        status: 404,
      };
    }
    const [west, south, east, north] = fallback.bbox;
    return {
      ok: true,
      type: fallback.origine?.source?.includes?.('geo.api.gouv.fr') ? 'commune' : 'lieu',
      label: fallback.origine?.label || label,
      bbox: fallback.bbox,
      lat: Number(((south + north) / 2).toFixed(6)),
      lon: Number(((west + east) / 2).toFixed(6)),
      source: fallback.origine?.source || null,
      origine: fallback.origine || null,
    };
  }
  return {
    ok: false,
    error: `Zone « ${label} » introuvable.`,
    blocked: fallback?.blocked || null,
    status: fallback?.status ?? 502,
  };
}

async function fetchGeoApiJson(url, options) {
  const fetchImpl = typeof options?.fetchImpl === 'function' ? options.fetchImpl : (...args) => fetch(...args);
  const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(8000)
    : undefined;
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        headers: { Accept: 'application/json' },
        signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? AbortSignal.timeout(8000)
          : signal,
      });
      if (response?.ok) return response.json();
      const status = Number(response?.status) || 0;
      lastError = new Error(`geo.api.gouv.fr HTTP ${status}`);
      if (status && status < 500 && status !== 429) break;
    } catch (error) {
      lastError = error;
    }
    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt));
  }
  throw lastError || new Error('geo.api.gouv.fr indisponible');
}

/**
 * Résout un libellé de territoire français officiel (département, commune,
 * EPCI) auprès de geo.api.gouv.fr : code INSEE exact plutôt qu'une recherche
 * d'adresse ambiguë sur « Département de la Drôme (26) » ou « Commune de X
 * (13001) ». Retourne null pour l'étranger ou si l'API ne répond pas (le
 * géocodage existant sert alors de repli).
 */
async function resoudreZoneFrance(zoneLabel, options) {
  const key = String(zoneLabel || '').trim();
  if (!key || key.includes(' — ')) return null;
  if (GEO_API_CACHE.has(key)) return GEO_API_CACHE.get(key);
  const resolved = await resoudreZoneFranceBrut(key, options);
  if (resolved) {
    if (GEO_API_CACHE.size >= 512) GEO_API_CACHE.delete(GEO_API_CACHE.keys().next().value);
    GEO_API_CACHE.set(key, resolved);
  }
  return resolved;
}

async function resoudreZoneFranceBrut(zoneLabel, options) {
  const label = String(zoneLabel || '').trim();
  if (!label || label.includes(' — ')) return null;
  const withCode = /^(?:Département|Commune|Ville)\s+(?:de\s+l['’]|de\s+la\s+|de\s+la\s+|de\s+|du\s+|des\s+|d['’])?(.+?)\s+\(([0-9]{2,3}[AB]?|[0-9]{5})\)$/i.exec(label);
  try {
    if (withCode) {
      const [, name, code] = withCode;
      if (/^\d{5}$/.test(code)) {
        const commune = await fetchGeoApiJson(`${GEO_API}/communes/${encodeURIComponent(code)}?fields=nom,code,centre`, options);
        const coords = commune?.centre?.coordinates;
        if (Array.isArray(coords) && Number.isFinite(Number(coords[0])) && Number.isFinite(Number(coords[1]))) {
          return { lat: Number(coords[1]), lon: Number(coords[0]), label: commune.nom || name, source: 'geo.api.gouv.fr/communes', code, type: 'commune' };
        }
      } else {
        const departement = await fetchGeoApiJson(`${GEO_API}/departements/${encodeURIComponent(code)}?fields=nom,code,chefLieu`, options);
        if (departement?.chefLieu) {
          const commune = await fetchGeoApiJson(`${GEO_API}/communes/${encodeURIComponent(String(departement.chefLieu))}?fields=nom,code,centre`, options);
          const coords = commune?.centre?.coordinates;
          if (Array.isArray(coords) && Number.isFinite(Number(coords[0])) && Number.isFinite(Number(coords[1]))) {
            return { lat: Number(coords[1]), lon: Number(coords[0]), label: departement.nom || name, source: 'geo.api.gouv.fr/departements', code, type: 'departement', centre: commune.nom || null };
          }
        }
      }
    }
    if (!withCode) {
      const rows = await fetchGeoApiJson(`${GEO_API}/epcis?nom=${encodeURIComponent(label)}&fields=nom,code,centre&limit=1`, options);
      const first = Array.isArray(rows) ? rows[0] : null;
      const coords = first?.centre?.coordinates;
      if (Array.isArray(coords) && Number.isFinite(Number(coords[0])) && Number.isFinite(Number(coords[1]))) {
        return { lat: Number(coords[1]), lon: Number(coords[0]), label: first.nom || label, source: 'geo.api.gouv.fr/epcis', code: first.code || null, type: 'epci' };
      }
    }
  } catch {
    return null;
  }
  return null;
}

function blockedDetailsGeocodageMonde(resolved, label) {
  const attempts = Array.isArray(resolved?.attempts) ? resolved.attempts : [];
  const blocked = resolved?.blocked || {};
  return {
    reason: blocked.reason || `Géocodage mondial de « ${label} » impossible`,
    request: null,
    responseStatus: attempts[attempts.length - 1]?.httpStatus ?? null,
    response: null,
    objectsRead: 0,
    matched: null,
    pages: attempts.length,
    bytes: attempts.reduce((sum, entry) => sum + Number(entry?.bytes || 0), 0),
    latencyMs: attempts.reduce((sum, entry) => sum + Number(entry?.latencyMs || 0), 0),
    fournisseursTestes: Number(blocked.fournisseursTestes ?? attempts.length),
    fournisseursRepondus: Number(blocked.fournisseursRepondus ?? 0),
    candidatsTrouves: Number(blocked.candidatsTrouves ?? 0),
    source: 'geocodage-monde',
  };
}

export async function resoudreBbox({ zoneLabel, niveau, env, options, etranger = false, autoriserMonde = false, bboxDepartementale = false }) {
  const label = String(zoneLabel || '').trim();
  const labelEtranger = etranger || /^.+?\s+[—–]\s+.+$/.test(label);
  if (labelEtranger) {
    const monde = await resoudreTerritoireMonde(label, {
      env,
      fetchImpl: options?.fetchImpl,
      clock: options?.clock,
      cache: options?.cache,
    });
    if (!monde.ok) {
      return {
        ok: false,
        status: 503,
        blocked: blockedDetailsGeocodageMonde(monde, label),
        monde: true,
      };
    }
    const bbox = monde.bbox;
    return {
      ok: true,
      bbox,
      origine: {
        ...monde.origine,
        zoneEtude: {
          rayon_deg: RAYON_ETUDE_ETRANGER_DEG,
          bbox,
          note: 'Maille locale autour du centre résolu ; l’origine (pays, ville ou région et fournisseur) est indiquée dans la fiche.',
        },
      },
      monde: true,
    };
  }
  const officiel = await resoudreZoneFrance(zoneLabel, options);
  if (officiel) {
    const lat = officiel.lat;
    const lon = officiel.lon;
    const rayon = RAYONS_NIVEAU[String(niveau || '').toLowerCase()] ?? 0.25;
    const dLon = rayon / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
    const bboxOfficielle = bboxDepartementale && officiel.type === 'departement' && officiel.code
      ? await chargerBboxDepartement(officiel.code, options)
      : null;
    return {
      ok: true,
      bbox: bboxOfficielle || [
        Math.max(-180, Number((lon - dLon).toFixed(5))),
        Math.max(-85, Number((lat - rayon).toFixed(5))),
        Math.min(180, Number((lon + dLon).toFixed(5))),
        Math.min(85, Number((lat + rayon).toFixed(5))),
      ],
      origine: { lat, lon, label: officiel.label, source: officiel.source, code: officiel.code, centre: officiel.centre || null },
    };
  }
  const res = await callAtlasRoute(zoneTravelRoute, ZONE_TRAVEL_ROUTE, { q: zoneLabel }, env, options);
  if (res.status >= 400 || !res.body?.ok || !Number.isFinite(Number(res.body.lat)) || !Number.isFinite(Number(res.body.lon))) {
    if (autoriserMonde && label) {
      const monde = await resoudreTerritoireMonde(label, {
        env,
        fetchImpl: options?.fetchImpl,
        clock: options?.clock,
        cache: options?.cache,
      });
      if (monde.ok) {
        return {
          ok: true,
          bbox: monde.bbox,
          origine: {
            ...monde.origine,
            zoneEtude: {
              rayon_deg: RAYON_ETUDE_ETRANGER_DEG,
              bbox: monde.bbox,
              note: 'Maille locale autour du centre résolu ; l’origine (pays, ville ou région et fournisseur) est indiquée dans la fiche.',
            },
          },
          monde: true,
        };
      }
    }
    return {
      ok: false,
      blocked: blockedDetails(res.body, `Géocodage de la zone « ${zoneLabel} » impossible`),
      status: res.status,
    };
  }
  const lat = Number(res.body.lat);
  const lon = Number(res.body.lon);
  const rayon = RAYONS_NIVEAU[String(niveau || '').toLowerCase()] ?? 0.25;
  const dLon = rayon / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const bbox = [
    Math.max(-180, Number((lon - dLon).toFixed(5))),
    Math.max(-85, Number((lat - rayon).toFixed(5))),
    Math.min(180, Number((lon + dLon).toFixed(5))),
    Math.min(85, Number((lat + rayon).toFixed(5))),
  ];
  return {
    ok: true,
    bbox,
    origine: {
      lat, lon, label: res.body.label || zoneLabel, source: res.body.source || null,
      score: res.body.score ?? null, type: res.body.type ?? null,
      citycode: res.body.citycode ?? null, postcode: res.body.postcode ?? null, city: res.body.city ?? null,
    },
  };
}

function jetonsActivite(value) {
  return normTexte(value)
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 4);
}

// Mots-clés métier supplémentaires (aucun code NAF inventé) : ils orientent la
// recherche lexicale vers les libellés officiels du référentiel INSEE pour
// les activités courantes dont le mot exact n'apparaît pas dans le libellé.
const NAF_EXTRA_TOKENS = Object.freeze({
  photovoltaique: ['electricite'],
  methanisation: ['combustibles'],
  viticulture: ['vigne'],
  maraichage: ['legumes'],
  hotellerie: ['hotels'],
  camping: ['camping'],
  assainissement: ['usees'],
  comptabilite: ['comptab'],
  expertise: ['comptab'],
  videoprotection: ['securite'],
  surete: ['securite'],
  protection: ['ordre', 'public'],
  infrastructures: ['ordre', 'public'],
  critiques: ['ordre', 'public'],
});

const normTexte = (value) => String(value || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase();

function jetonsRechercheNaf(activite) {
  const tokens = jetonsActivite(activite);
  const extra = [];
  const label = normTexte(activite);
  if (label.includes('stationnement')) {
    extra.push('terrestres');
  } else if (label.includes('mobilite')) {
    extra.push('location', 'vehicules');
  }
  if (label.includes('plein air')) extra.push('camping');
  for (const token of tokens) {
    if (NAF_EXTRA_TOKENS[token]) extra.push(...NAF_EXTRA_TOKENS[token]);
  }
  return [...new Set([...tokens, ...extra])];
}

function scoreCategorieNaf(label, tokens) {
  if (!tokens.length) return 0;
  const texte = normTexte(label);
  const mots = texte.split(/[^a-z0-9]+/).filter(Boolean);
  let score = 0;
  for (const token of tokens) {
    const direct = texte.includes(token);
    const prefixe = !direct && token.length >= 8 && mots.some((mot) => {
      if (mot.length < 6) return false;
      let commun = 0;
      while (commun < token.length && commun < mot.length && token[commun] === mot[commun]) commun += 1;
      return commun >= 6;
    });
    if (direct || prefixe) score += 1;
  }
  return score;
}

async function resoudreNaf(activite, env, options, binding = null) {
  const res = binding
    ? await fetchViaBinding(binding, ZONE_REFERENTIALS_ROUTE, { name: 'naf' })
    : await callAtlasRoute(zoneReferentialsRoute, ZONE_REFERENTIALS_ROUTE, { name: 'naf' }, env, options);
  const categories = Array.isArray(res.body?.categories) ? res.body.categories : [];
  if (res.status >= 400 || !res.body?.ok) {
    return {
      code: null,
      blockage: {
        code: 'referentiel_naf_indisponible',
        source: 'zone-referentials:naf',
        raison: blockedDetails(res.body, 'Référentiel NAF indisponible').reason,
        chiffres: {
          categoriesLues: categories.length,
          objetsLus: Number(res.body?.blocked?.objectsRead ?? 0),
          pages: Number(res.body?.blocked?.pages ?? 0),
          bytes: Number(res.body?.blocked?.bytes ?? 0),
          latencyMs: Number(res.body?.blocked?.latencyMs ?? 0),
          responseStatus: res.status,
        },
      },
    };
  }
  const tokens = jetonsRechercheNaf(activite);
  let match = null;
  let best = 0;
  if (tokens.length) {
    for (const category of categories) {
      const score = scoreCategorieNaf(category?.label, tokens);
      if (score > best) {
        best = score;
        match = category;
      }
    }
  }
  if (!match) {
    return {
      code: null,
      blockage: {
        code: 'referentiel_naf_sans_correspondance',
        source: 'zone-referentials:naf',
        raison: `Aucun code NAF du référentiel réel ne correspond à « ${activite} ».`,
        chiffres: { categoriesLues: categories.length, jetons: tokens.length, correspondances: 0 },
      },
    };
  }
  return { code: String(match.code), label: match.label || null, blockage: null, categoriesLues: categories.length };
}

function exportUrls(url) {
  const build = (format) => {
    const params = new URLSearchParams(url.search);
    params.set('format', format);
    return `${url.pathname}?${params.toString()}`;
  };
  return { json: build('json'), csv: build('csv'), texte: build('texte'), geojson: build('geojson'), pdf: build('pdf') };
}

function reponseBloqueeZone({ cas, type, recipe, rendu, parms, bbox, blocked, status, source }) {
  return {
    ok: false,
    statut: 'bloque',
    cas,
    type,
    libelle: recipe.libelle,
    rendu: {
      mode: rendu,
      legende: null,
      tableau: { colonnes: [], lignes: [] },
      cellules: [],
      cercles: [],
      isochrones: null,
      reseau: null,
      tournee: null,
    },
    score: null,
    parametres: parms,
    bbox: bbox || null,
    sources: [],
    primitives: recipe.primitives.slice(),
    blocages: [{
      rang: 1,
      code: 'geocodage_zone_bloque',
      source: source || 'zone-travel:geocode',
      raison: blocked.reason || 'Géocodage de la zone impossible',
      chiffres: {
        sourcesDemandees: recipe.couches.length,
        sourcesDisponibles: 0,
        sourcesManquantes: recipe.couches.length,
        objetsLus: Number(blocked.objectsRead ?? 0),
        pages: Number(blocked.pages ?? 0),
        bytes: Number(blocked.bytes ?? 0),
        latencyMs: Number(blocked.latencyMs ?? 0),
        responseStatus: blocked.responseStatus ?? status ?? null,
        ...(Number.isFinite(Number(blocked.fournisseursTestes)) ? {
          fournisseursTestes: Number(blocked.fournisseursTestes),
          fournisseursRepondus: Number(blocked.fournisseursRepondus ?? 0),
          candidatsTrouves: Number(blocked.candidatsTrouves ?? 0),
        } : {}),
      },
    }],
  };
}

async function simulationRouteInterne(request, env, options = {}) {
  const url = new URL(request.url);
  if (url.pathname !== SIMULATION_ROUTE) return null;
  const unite = String(url.searchParams.get('unite') || '').trim().toLowerCase();
  const estAssemblage = unite === 'assemblage';
  const estPlan = unite === 'plan';
  const estUniteZone = unite === 'zone-flux';
  const estUniteWfs = unite === 'wfs';
  const methodeAutorisee = request.method === 'GET' || request.method === 'HEAD' || (estAssemblage && request.method === 'POST');
  if (!methodeAutorisee) {
    return json(405, { ok: false, error: 'Méthode non autorisée', allow: estAssemblage ? ['GET', 'HEAD', 'POST'] : ['GET', 'HEAD'] });
  }
  const format = String(url.searchParams.get('format') || 'json').toLowerCase();
  if (!['json', 'csv', 'texte', 'geojson', 'pdf'].includes(format)) {
    return json(400, { ok: false, error: 'format attendu : json, csv, texte, geojson ou pdf' });
  }
  let corpsAssemblage = null;
  if (estAssemblage && request.method === 'POST') {
    try {
      corpsAssemblage = await request.json();
    } catch {
      return json(400, { ok: false, unite: 'assemblage', error: 'Corps JSON invalide' });
    }
    if (!corpsAssemblage || typeof corpsAssemblage !== 'object' || Array.isArray(corpsAssemblage)) {
      return json(400, { ok: false, unite: 'assemblage', error: 'Objet JSON attendu' });
    }
  }
  const sp = new URLSearchParams(url.searchParams);
  if (corpsAssemblage) {
    for (const key of ['cas', 'case', 'type', 'zone', 'niveau', 'rendu', 'critere_score']) {
      if (corpsAssemblage[key] != null && corpsAssemblage[key] !== '') sp.set(key, String(corpsAssemblage[key]));
    }
    if (corpsAssemblage.seuils != null) sp.set('seuils', JSON.stringify(corpsAssemblage.seuils));
    if (corpsAssemblage.filtres != null) sp.set('filtres', JSON.stringify(corpsAssemblage.filtres));
    if (corpsAssemblage.sources != null) {
      sp.set('sources', Array.isArray(corpsAssemblage.sources) ? corpsAssemblage.sources.join(',') : String(corpsAssemblage.sources));
    }
    if (Array.isArray(corpsAssemblage.bbox)) sp.set('bbox', corpsAssemblage.bbox.join(','));
  }
  const casId = String(sp.get('cas') || sp.get('case') || '').trim().toUpperCase();
  const typeParam = String(sp.get('type') || '').trim();
  if (!casId && !typeParam) {
    return json(400, {
      ok: false,
      error: 'Paramètre cas ou type requis',
      blocked: {
        code: 'parametre_manquant',
        source: 'simulation',
        raison: 'Fournissez cas=ATL-00001 ou type=<type de simulation>.',
        chiffres: { parametresFournis: 0, typesCouverts: Object.keys(SIMULATION_TYPES).length },
      },
    });
  }

  let cas = null;
  let caseData = null;
  let catalogueMeta = null;
  if (casId) {
    let loaded;
    try {
      loaded = await loadCaseById(env, casId);
    } catch (error) {
      const blocked = error?.blocked || { reason: error?.message || 'catalogue_indisponible' };
      return json(503, {
        ok: false,
        error: error?.message || 'Catalogue des cas indisponible',
        blocked: {
          code: 'catalogue_cas_indisponible',
          source: 'catalogue-cas',
          ...blocked,
          chiffres: {
            shardsLus: Number(blocked.shardsRead ?? 0),
            shardsTotal: Number(blocked.shardsTotal ?? 0),
            octets: Number(blocked.bytes ?? 0),
            casLus: Number(blocked.casLus ?? 0),
            totalAnnonce: Number(blocked.totalAnnonce ?? 0),
          },
        },
      });
    }
    const found = loaded.found;
    if (!found) {
      return json(404, {
        ok: false,
        error: `Cas inconnu : ${casId}`,
        blocked: {
          code: 'cas_inconnu',
          source: 'catalogue-cas',
          raison: `Aucun cas ne porte l’identifiant ${casId}.`,
          chiffres: { casLus: loaded.total, correspondances: 0 },
        },
      });
    }
    cas = {
      id: found.id,
      famille: found.famille || null,
      secteur: found.secteur || null,
      client: found.client || null,
      decision: found.decision || null,
      sortie: found.sortie || null,
      livrable: found.livrable || null,
      prix_indicatif: found.prix_indicatif || null,
      territoire: found.territoire || null,
      territoire_code: found.territoire_code || null,
      methode: found.methode || null,
      sources: Array.isArray(found.sources) ? found.sources : [],
    };
    catalogueMeta = { total: loaded.total, shardsRead: loaded.shardsRead };
    caseData = found;
  }

  const caseParams = caseData?.simulation?.parametres || {};
  const type = typeParam || caseData?.simulation?.type || '';
  const recipe = SIMULATION_TYPES[type];
  if (!recipe) {
    return json(400, {
      ok: false,
      error: `Type de simulation inconnu : ${type || '(vide)'}`,
      blocked: {
        code: 'type_inconnu',
        source: 'simulation',
        raison: `Types couverts : ${Object.keys(SIMULATION_TYPES).join(', ')}`,
        chiffres: { typesCouverts: Object.keys(SIMULATION_TYPES).length, trouve: 0 },
      },
    });
  }
  const renduRaw = String(sp.get('rendu') || caseParams.rendu || recipe.renduDefaut || 'tableau_classe').trim();
  if (!RENDER_MODES.includes(renduRaw)) {
    return json(400, {
      ok: false,
      error: `Rendu inconnu : ${renduRaw}`,
      blocked: {
        code: 'rendu_inconnu',
        source: 'simulation',
        raison: `Modes de rendu attendus : ${RENDER_MODES.join(', ')}`,
        chiffres: { modesRendus: RENDER_MODES.length, trouve: 0 },
      },
    });
  }
  const seuils = {
    ...(caseParams.seuils && typeof caseParams.seuils === 'object' ? caseParams.seuils : {}),
    ...normaliserObjetParametre(sp.get('seuils')),
  };
  const filtres = {
    ...(caseParams.filtres && typeof caseParams.filtres === 'object' ? caseParams.filtres : {}),
    ...normaliserObjetParametre(sp.get('filtres')),
  };
  const zone = String(sp.get('zone') || caseParams.zone || caseData?.territoire || '').trim() || null;
  const niveau = String(sp.get('niveau') || caseParams.niveau || 'commune').trim();
  const critereScore = String(sp.get('critere_score') || caseParams.critere_score || '').trim() || null;
  const sourcesCas = sp.get('sources')
    ? String(sp.get('sources')).split(',').map((s) => s.trim()).filter(Boolean)
    : (cas?.sources || []);
  const parms = { zone, niveau, critere_score: critereScore, seuils, filtres, rendu: renduRaw };
  const exportsUrls = exportUrls(url);

  const wfsOnlyParam = String(sp.get('wfsOnly') || (estUniteWfs ? '1' : '')).toLowerCase();
  const wfsStartRaw = sp.get('wfsStartIndex') ?? (estUniteWfs ? sp.get('curseur') : null);
  const modeTrancheWfs = ['1', 'true', 'oui'].includes(wfsOnlyParam)
    || (wfsStartRaw != null && wfsStartRaw !== '');
  if (modeTrancheWfs && wfsStartRaw != null && wfsStartRaw !== '' && !/^\d+$/.test(String(wfsStartRaw))) {
    return json(400, {
      ok: false,
      wfsOnly: true,
      error: 'wfsStartIndex invalide : entier positif ou nul attendu',
      blocked: {
        code: 'wfs_start_index_invalide',
        source: 'simulation:wfs',
        raison: 'wfsStartIndex invalide : entier positif ou nul attendu',
        chiffres: { wfsStartIndex: String(wfsStartRaw).slice(0, 40) },
      },
    });
  }
  const bboxRaw = sp.get('bbox');
  const scopeCas = caseData ? territoireScope(caseData) : null;
  const estEtranger = scopeCas?.scope === 'etranger'
    || /^INT-/i.test(String(caseData?.territoire_code || ''))
    || /^.+?\s+[—–]\s+.+$/.test(String(zone || ''));
  let bbox = null;
  let origine = null;
  let monde = false;
  if (bboxRaw != null && bboxRaw !== '') {
    bbox = parseBbox(bboxRaw);
    if (!bbox) {
      return json(400, {
        ok: false,
        error: 'bbox invalide : w,s,e,n attendus',
        blocked: { code: 'bbox_invalide', source: 'simulation', raison: 'bbox attendue : w,s,e,n', chiffres: { bornes: 0 } },
      });
    }
  } else if (zone) {
    const resolved = await resoudreBbox({
      zoneLabel: zone,
      niveau,
      env,
      options,
      etranger: estEtranger,
      autoriserMonde: !caseData,
      bboxDepartementale: Array.isArray(recipe.zones) && recipe.zones.length > 0,
    });
    if (!resolved.ok) {
      const blockedResult = reponseBloqueeZone({
        cas, type, recipe, rendu: renduRaw, parms, bbox: null,
        blocked: resolved.blocked, status: resolved.status,
        source: resolved.blocked?.source || 'zone-travel:geocode',
      });
      blockedResult.exports = exportsUrls;
      return json(503, blockedResult);
    }
    bbox = resolved.bbox;
    origine = resolved.origine;
    monde = Boolean(resolved.monde);
  }

  const bindingSoi = !monde && !estAssemblage ? resoudreBindingSoi(env, options) : null;
  // Les lectures zone-flux restent dans l’invocation parente : sur ce site, les
  // sous-appels de binding comptent dans le même quota de sous-requêtes et
  // ajouteraient deux appels au lieu d’en économiser.
  const appelInterne = (routeFn, path, params) => callAtlasRoute(routeFn, path, params, env, options);

  if (estPlan) {
    const zonesPublies = Array.isArray(recipe.zones) ? recipe.zones.filter(Boolean) : [];
    const primitivesVoyage = recipe.primitives.includes('isochrone') || recipe.primitives.includes('tournee');
    const couchesPlan = (recipe.couches || []).filter(Boolean).map((couche) => ({
      couche,
      curseurInitial: couche === 'entreprises' ? 1 : 0,
    }));
    const wfsPlan = (recipe.wfs || []).filter(Boolean).map((couche) => ({ couche, curseurInitial: 0 }));
    if (monde || zonesPublies.length || primitivesVoyage || (!couchesPlan.length && !wfsPlan.length)) {
      return json(200, {
        ok: true,
        unite: 'plan',
        orchestre: false,
        cas: cas?.id || null,
        type,
        bbox,
        raison: monde
          ? 'Territoire étranger : collecte monde hors orchestration par unités'
          : zonesPublies.length
            ? 'Couches publiées requises : chemin direct conservé'
            : primitivesVoyage
              ? 'Primitive de trajet requise : chemin direct conservé'
              : 'Aucune couche à orchestrer',
      });
    }
    let nafPlan = null;
    if (recipe.couches.includes('entreprises') && filtres.activite) {
      nafPlan = await resoudreNaf(filtres.activite, env, options, null);
      if (!nafPlan?.code) {
        return json(200, {
          ok: true,
          unite: 'plan',
          orchestre: false,
          cas: cas?.id || null,
          type,
          bbox,
          raison: 'Référentiel NAF sans correspondance : chemin direct conservé',
          blockage: nafPlan?.blockage || null,
        });
      }
    }
    return json(200, {
      ok: true,
      unite: 'plan',
      orchestre: true,
      cas: cas?.id || null,
      type,
      libelle: recipe.libelle,
      bbox,
      origine,
      grille: colonnesMaille(filtres.maille),
      params: {
        zone,
        niveau,
        seuils,
        filtres,
        rendu: renduRaw,
        critere_score: critereScore,
        sources: sourcesCas,
      },
      couches: couchesPlan,
      wfs: wfsPlan,
      nafInfo: nafPlan,
      naf: nafPlan ? { code: nafPlan.code, label: nafPlan.label || null } : null,
      primitives: recipe.primitives.slice(),
      formats: ['json', 'csv', 'texte', 'geojson', 'pdf'],
    });
  }

  if (modeTrancheWfs) {
    const wfsLayers = Array.isArray(recipe.wfs) ? recipe.wfs.filter(Boolean) : [];
    if (!wfsLayers.length) {
      return json(400, {
        ok: false,
        wfsOnly: true,
        error: `Le type ${type} n’a aucune couche WFS brute`,
        blocked: {
          code: 'wfs_absent',
          source: 'simulation:wfs',
          raison: `Le type ${type} n’a aucune couche WFS brute.`,
          chiffres: { couchesWfs: 0, wfsLayers: [] },
        },
      });
    }
    const wfsLayerParam = String(sp.get('wfsLayer') || (estUniteWfs ? sp.get('couche') : '') || '').trim();
    if (wfsLayerParam && !wfsLayers.includes(wfsLayerParam)) {
      return json(400, {
        ok: false,
        wfsOnly: true,
        error: `Couche WFS inconnue pour ce type : ${wfsLayerParam}`,
        blocked: {
          code: 'wfs_layer_inconnue',
          source: 'simulation:wfs',
          raison: `Couche WFS attendue parmi : ${wfsLayers.join(', ')}.`,
          chiffres: { couchesWfs: wfsLayers.length, wfsLayers },
        },
      });
    }
    if (!wfsLayerParam && wfsLayers.length > 1) {
      return json(400, {
        ok: false,
        wfsOnly: true,
        error: 'wfsLayer requis pour choisir la couche WFS',
        blocked: {
          code: 'wfs_layer_manquante',
          source: 'simulation:wfs',
          raison: `Plusieurs couches WFS existent pour ce type : ${wfsLayers.join(', ')}.`,
          chiffres: { couchesWfs: wfsLayers.length, wfsLayers },
        },
      });
    }
    const wfsLayer = wfsLayerParam || wfsLayers[0];
    if (!bbox || bbox.length !== 4) {
      return json(400, {
        ok: false,
        wfsOnly: true,
        error: 'bbox requise pour une tranche WFS',
        blocked: {
          code: 'bbox_manquante',
          source: 'simulation:wfs',
          raison: 'Une tranche WFS exige une bbox valide (w,s,e,n).',
          chiffres: { wfsLayer, wfsLayers },
        },
      });
    }
    const startIndex = Number(wfsStartRaw != null && wfsStartRaw !== '' ? wfsStartRaw : 0);
    const wfsSliceRaw = Number(sp.get('slicePages'));
    const wfsSlicePages = Number.isFinite(wfsSliceRaw) && wfsSliceRaw > 0
      ? Math.min(Math.trunc(wfsSliceRaw), 6)
      : 3;
    const optionsTrancheWfs = estUniteWfs
      ? { ...(options || {}), slicePages: wfsSlicePages }
      : options;
    const result = await callAtlasRoute(wfsZoneRoute, WFS_ZONE_ROUTE, {
      layer: wfsLayer,
      bbox: bbox.join(','),
      zoom: 500,
      startIndex,
    }, env, optionsTrancheWfs);
    if (result.status >= 400 || !result.body || result.body.ok === false) {
      const blocked = blockedDetails(result.body, `Tranche WFS ${wfsLayer} indisponible`);
      return json(503, {
        ok: false,
        wfsOnly: true,
        statut: 'bloque',
        cas,
        type,
        wfsLayer,
        wfsLayers,
        bbox,
        wfsStartIndex: startIndex,
        startIndex,
        nextStartIndex: null,
        done: false,
        matched: blocked.matched,
        pages: blocked.pages,
        bytes: blocked.bytes,
        latencyMs: blocked.latencyMs,
        blocked,
        blocages: [{
          rang: 1,
          code: 'source_bloquee',
          source: `wfs-zone:${wfsLayer}`,
          raison: blocked.reason,
          chiffres: {
            sourcesDemandees: 1,
            sourcesDisponibles: 0,
            sourcesManquantes: 1,
            objetsLus: blocked.objectsRead,
            matched: blocked.matched,
            pages: blocked.pages,
            bytes: blocked.bytes,
            latencyMs: blocked.latencyMs,
            responseStatus: blocked.responseStatus,
          },
        }],
      });
    }
    const body = result.body;
    const features = Array.isArray(body.features) ? body.features : [];
    const wfsAgregeRaw = sp.get('wfsAggregate');
    const wfsAgrege = estUniteWfs
      ? wfsAgregeRaw !== '0' && wfsAgregeRaw !== 'false'
      : ['1', 'true', 'oui'].includes(String(wfsAgregeRaw || '').toLowerCase());
    if (wfsAgrege) {
      const grilleDemandee = Number(sp.get('wfsGrille') || sp.get('grille') || 5);
      const colonnes = Number.isFinite(grilleDemandee) ? Math.max(1, Math.min(12, Math.trunc(grilleDemandee))) : 5;
      const agregat = agregerFeaturesWfs({ layer: wfsLayer, features, bbox, colonnes });
      const { features: _featuresBrutes, ...metaSansFeatures } = body;
      return json(200, {
        ...metaSansFeatures,
        ok: true,
        wfsOnly: true,
        wfsAggregate: true,
        agregat: true,
        statut: 'tranche',
        cas,
        type,
        wfsLayer,
        wfsLayers,
        bbox,
        wfsStartIndex: startIndex,
        startIndex: body.startIndex ?? startIndex,
        nextStartIndex: body.nextStartIndex ?? null,
        done: body.chunked === true ? body.done === true : true,
        matched: body.matched ?? null,
        pages: Number(body.pages || 0),
        bytes: Number(body.bytes || 0),
        latencyMs: Number(body.latencyMs || 0),
        objects: Number(body.objects ?? features.length),
        objectsRead: Number(body.objectsRead ?? features.length),
        grille: { colonnes, lignes: colonnes },
        cellules: agregat.cellules,
        horsBbox: agregat.horsBbox,
        ...(estUniteWfs ? {
          unite: 'wfs',
          couche: wfsLayer,
          curseur: {
            depart: startIndex,
            suivant: body.nextStartIndex ?? null,
            done: body.chunked === true ? body.done === true : true,
            pageSize: body.pageSize ?? null,
            totalPages: body.totalPages ?? null,
          },
          nextCurseur: body.nextStartIndex ?? null,
        } : {}),
      });
    }
    return json(200, {
      ...body,
      ok: true,
      wfsOnly: true,
      statut: 'tranche',
      cas,
      type,
      wfsLayer,
      wfsLayers,
      bbox,
      wfsStartIndex: startIndex,
      startIndex: body.startIndex ?? startIndex,
      nextStartIndex: body.nextStartIndex ?? null,
      done: body.chunked === true ? body.done === true : true,
      matched: body.matched ?? null,
      pages: Number(body.pages || 0),
      bytes: Number(body.bytes || 0),
      latencyMs: Number(body.latencyMs || 0),
      objects: Number(body.objects ?? features.length),
      features,
      ...(estUniteWfs ? { unite: 'wfs', couche: wfsLayer, nextCurseur: body.nextStartIndex ?? null } : {}),
    });
  }

  if (estUniteZone) {
    const couche = String(sp.get('couche') || sp.get('layer') || '').trim();
    if (!couche || !Array.isArray(recipe.couches) || !recipe.couches.includes(couche)) {
      return json(400, {
        ok: false,
        unite: 'zone-flux',
        error: `Couche zone-flux absente du type ${type} : ${couche || '(vide)'}`,
        blocked: {
          code: 'couche_zone_inconnue',
          source: 'simulation:zone-flux',
          raison: `Couche attendue parmi : ${(recipe.couches || []).join(', ')}.`,
          chiffres: { couches: (recipe.couches || []).length, couche: couche || null },
        },
      });
    }
    if (!bbox || bbox.length !== 4) {
      return json(400, {
        ok: false,
        unite: 'zone-flux',
        error: 'bbox requise pour une unité zone-flux',
        blocked: {
          code: 'bbox_manquante',
          source: 'simulation:zone-flux',
          raison: 'Une unité zone-flux exige une bbox valide (w,s,e,n).',
          chiffres: { couche },
        },
      });
    }
    const grilleRaw = Number(sp.get('grille') ?? sp.get('wfsGrille') ?? 5);
    const grille = Number.isFinite(grilleRaw) ? Math.max(1, Math.min(12, Math.trunc(grilleRaw))) : 5;
    const curseurRaw = sp.get('curseur') ?? (couche === 'entreprises' ? sp.get('startPage') : sp.get('startIndex'));
    const curseurMin = couche === 'entreprises' ? 1 : 0;
    const curseur = curseurRaw == null || curseurRaw === '' ? curseurMin : Number(curseurRaw);
    if (!Number.isFinite(curseur) || !Number.isInteger(curseur) || curseur < curseurMin) {
      return json(400, {
        ok: false,
        unite: 'zone-flux',
        error: 'curseur invalide',
        blocked: {
          code: 'curseur_invalide',
          source: 'simulation:zone-flux',
          raison: `curseur entier attendu (minimum ${curseurMin})`,
          chiffres: { couche, curseur: String(curseurRaw).slice(0, 40) },
        },
      });
    }
    const sliceRaw = sp.get('slicePages');
    let slicePages;
    if (sliceRaw != null && sliceRaw !== '') {
      if (!/^\d+$/.test(String(sliceRaw)) || Number(sliceRaw) < 1) {
        return json(400, {
          ok: false,
          unite: 'zone-flux',
          error: 'slicePages invalide',
          blocked: { code: 'slice_invalide', source: 'simulation:zone-flux', raison: 'slicePages entier positif attendu' },
        });
      }
      slicePages = Math.min(Number(sliceRaw), couche === 'entreprises' ? 12 : 4);
    } else {
      slicePages = couche === 'entreprises' ? 8 : 2;
    }
    const nafCode = String(sp.get('nafCode') || '').trim();
    const paramsRoute = {
      layer: couche,
      bbox: bbox.join(','),
      zoom: 500,
      slicePages,
      ...(couche === 'entreprises' ? { startPage: curseur } : { startIndex: curseur }),
      ...(couche === 'entreprises' && nafCode ? { naf: nafCode } : {}),
      ...(sp.get('effectif') ? { effectif: sp.get('effectif') } : {}),
    };
    const result = await appelZoneFluxSimulation(paramsRoute, env, options);
    if (result.status >= 400 || !result.body || result.body.ok === false) {
      const blocked = blockedDetails(result.body, `Unité zone-flux ${couche} indisponible`);
      return json(503, {
        ok: false,
        unite: 'zone-flux',
        couche,
        statut: 'bloque',
        cas,
        type,
        bbox,
        curseur: { depart: curseur, suivant: null, done: false },
        blocked,
        blocages: [{
          rang: 1,
          code: 'source_bloquee',
          source: `zone-flux:${couche}`,
          raison: blocked.reason,
          chiffres: {
            sourcesDemandees: 1,
            sourcesDisponibles: 0,
            sourcesManquantes: 1,
            objetsLus: blocked.objectsRead,
            matched: blocked.matched,
            pages: blocked.pages,
            bytes: blocked.bytes,
            latencyMs: blocked.latencyMs,
            responseStatus: blocked.responseStatus,
          },
        }],
      });
    }
    const body = result.body;
    const features = Array.isArray(body.features) ? body.features : [];
    const agregat = agregerFeaturesWfs({ layer: couche, features, bbox, colonnes: grille });
    const chunked = body.chunked === true;
    const done = chunked ? body.done === true : true;
    let nextCurseur = null;
    if (!done) {
      if (couche === 'entreprises') {
        nextCurseur = body.nextPage ?? (curseur + Number(body.pages || 0));
      } else {
        nextCurseur = body.nextStartIndex ?? (curseur + Number(body.pageSize || 0) * Number(body.pages || slicePages));
      }
      if (!Number.isFinite(Number(nextCurseur)) || Number(nextCurseur) <= curseur) nextCurseur = null;
    }
    return json(200, {
      ok: true,
      unite: 'zone-flux',
      couche,
      statut: 'unite',
      cas: cas?.id || null,
      type,
      bbox,
      grille: { colonnes: grille, lignes: grille },
      agregat: true,
      cellules: agregat.cellules,
      horsBbox: agregat.horsBbox,
      curseur: { depart: curseur, suivant: nextCurseur, done },
      nextCurseur,
      done,
      compteurs: {
        objets: Number(body.objects ?? features.length),
        objetsLus: Number(body.objectsRead ?? features.length),
        matched: body.matched != null ? Number(body.matched) : null,
        pages: Number(body.pages ?? 0),
        bytes: Number(body.bytes ?? 0),
        latencyMs: Number(body.latencyMs ?? 0),
        unplaced: Number(body.unplaced ?? 0),
      },
      source: body.source || null,
      label: body.label || null,
      unit: body.unit || null,
      filters: body.filters || null,
      ...(couche === 'entreprises'
        ? { startPage: body.startPage ?? curseur, nextPage: body.nextPage ?? nextCurseur }
        : {
          startIndex: body.startIndex ?? curseur,
          nextStartIndex: body.nextStartIndex ?? nextCurseur,
          pageSize: body.pageSize ?? null,
          totalPages: body.totalPages ?? null,
        }),
      ...(nafCode ? { filtreNaf: { code: nafCode } } : {}),
    });
  }

  const agregerTranchesWfs = Boolean(bindingSoi) && typeof options.chargerTrancheWfs !== 'function';
  const transportTrancheWfs = !monde && !estAssemblage
    ? (typeof options.chargerTrancheWfs === 'function'
      ? options.chargerTrancheWfs
      : (bindingSoi
        ? creerTransportTranchesWfsWorker({
          request,
          type,
          binding: bindingSoi,
          agreger: true,
          grille: colonnesMaille(filtres.maille),
        })
        : (estRuntimeWorker() ? creerTransportTranchesWfsWorker({ request, type }) : null)))
    : null;
  const couches = {};
  const wfs = {};
  const zones = {};
  let nafInfo = null;
  let collecteMonde = null;
  if (estAssemblage) {
    const agregats = corpsAssemblage?.agregats && typeof corpsAssemblage.agregats === 'object' ? corpsAssemblage.agregats : {};
    const agrCouches = agregats.couches && typeof agregats.couches === 'object' ? agregats.couches : {};
    const agrWfs = agregats.wfs && typeof agregats.wfs === 'object' ? agregats.wfs : {};
    const grille = colonnesMaille(filtres.maille);
    for (const layer of recipe.couches) {
      const entry = agrCouches[layer];
      if (!entry || entry.ok === false || entry.blocked) {
        couches[layer] = {
          ok: false,
          features: [],
          meta: null,
          blocked: blockedDetails(entry, `Unité zone-flux ${layer} indisponible`),
        };
        continue;
      }
      const cellules = Array.isArray(entry.cellules) ? entry.cellules : [];
      const features = featuresDepuisAgregatWfs({
        layer,
        cellules,
        horsBbox: entry.horsBbox,
        bbox,
        colonnes: grille,
      });
      const compteurs = entry.compteurs && typeof entry.compteurs === 'object' ? entry.compteurs : {};
      const totalCellules = cellules.reduce((sum, cell) => sum + (Number(cell?.compte) || 0), 0)
        + (Number(entry.horsBbox) || 0);
      const objets = Number(compteurs.objets ?? entry.objets ?? totalCellules);
      couches[layer] = {
        ok: true,
        features,
        meta: {
          ok: true,
          objectsRead: Number(compteurs.objetsLus ?? entry.objetsLus ?? objets),
          objets,
          matched: compteurs.matched ?? entry.matched ?? null,
          pages: Number(compteurs.pages ?? entry.pages ?? 0),
          bytes: Number(compteurs.bytes ?? entry.bytes ?? 0),
          latencyMs: Number(compteurs.latencyMs ?? entry.latencyMs ?? 0),
          source: entry.source || null,
          fallback: false,
          ...(entry.label ? { note: entry.label } : {}),
        },
      };
    }
    for (const layer of recipe.wfs || []) {
      const entry = agrWfs[layer];
      if (!entry || entry.ok === false || entry.blocked) {
        wfs[layer] = {
          ok: false,
          features: [],
          meta: null,
          blocked: blockedDetails(entry, `Unité WFS ${layer} indisponible`),
        };
        continue;
      }
      const cellules = Array.isArray(entry.cellules) ? entry.cellules : [];
      const features = featuresDepuisAgregatWfs({
        layer,
        cellules,
        horsBbox: entry.horsBbox,
        bbox,
        colonnes: grille,
      });
      const compteurs = entry.compteurs && typeof entry.compteurs === 'object' ? entry.compteurs : {};
      const totalCellules = cellules.reduce((sum, cell) => sum + (Number(cell?.compte) || 0), 0)
        + (Number(entry.horsBbox) || 0);
      const objets = Number(compteurs.objets ?? entry.objets ?? totalCellules);
      wfs[layer] = {
        ok: true,
        features,
        objets,
        meta: {
          ok: true,
          objectsRead: Number(compteurs.objetsLus ?? entry.objetsLus ?? objets),
          matched: compteurs.matched ?? entry.matched ?? null,
          pages: Number(compteurs.pages ?? entry.pages ?? 0),
          bytes: Number(compteurs.bytes ?? entry.bytes ?? 0),
          latencyMs: Number(compteurs.latencyMs ?? entry.latencyMs ?? 0),
          source: entry.source || null,
          fallback: false,
        },
      };
    }
    if (corpsAssemblage?.origine && typeof corpsAssemblage.origine === 'object') origine = corpsAssemblage.origine;
    if (corpsAssemblage?.nafInfo && typeof corpsAssemblage.nafInfo === 'object') nafInfo = corpsAssemblage.nafInfo;
  } else if (monde) {
    // Territoires étrangers : couches réelles par pays (Eurostat, Banque
    // mondiale, OpenStreetMap/Overpass, Open-Meteo, TED), jamais de couche France.
    collecteMonde = await collecterDonneesMonde({
      origine,
      bbox,
      recipe,
      env,
      options,
      cas: caseData,
      secteur: caseData?.secteur || null,
      activite: filtres.activite || null,
      type,
      filtres,
    });
    Object.assign(couches, collecteMonde.couches || {});
    Object.assign(wfs, collecteMonde.wfs || {});
    Object.assign(zones, collecteMonde.zones || {});
  } else {
    if (recipe.couches.includes('entreprises') && filtres.activite) {
      nafInfo = await resoudreNaf(filtres.activite, env, options, null);
    }
    // Les couches zone-flux sont interrogées l'une après l'autre pour ne pas
    // cumuler plusieurs requêtes lourdes simultanées (géorisques + DVF +
    // population) dans la même invocation.
    for (const layer of recipe.couches) {
      const result = await appelZoneFluxSimulation({
        layer,
        bbox: bbox ? bbox.join(',') : '',
        zoom: 500,
        naf: layer === 'entreprises' && nafInfo?.code ? nafInfo.code : undefined,
        aggregate: layer === 'cadastre' ? '1' : undefined,
      }, env, { ...options, requestUrl: request.url });
      if (result.status >= 400 || !result.body || result.body.ok === false) {
        couches[layer] = { ok: false, features: [], meta: null, blocked: blockedDetails(result.body, `Couche ${layer} indisponible`) };
      } else {
        couches[layer] = {
          ok: true,
          features: Array.isArray(result.body.features) ? result.body.features : [],
          meta: result.body,
        };
      }
    }
    await Promise.all([
      ...(recipe.wfs || []).map(async (layer) => {
        const result = agregerTranchesWfs
          ? await chargerWfsZoneAgrege({
            layer,
            bbox,
            colonnes: colonnesMaille(filtres.maille),
            env,
            options,
            chargerTranche: transportTrancheWfs,
          })
          : await chargerWfsZoneComplet({ layer, bbox, env, options, chargerTranche: transportTrancheWfs });
        if (result.status >= 400 || !result.body || result.body.ok === false) {
          wfs[layer] = { ok: false, features: [], meta: null, blocked: blockedDetails(result.body, `Couche WFS ${layer} indisponible`) };
        } else {
          const body = result.body;
          const features = Array.isArray(body.features) ? body.features : [];
          wfs[layer] = {
            ok: true,
            features,
            meta: body,
            ...(agregerTranchesWfs ? { objets: Number(body.objectsRead ?? body.objects ?? features.length) } : {}),
          };
        }
      }),
      ...(recipe.zones || []).map(async (layer) => {
        const result = await appelInterne(zonesRoute, ZONES_ROUTE, {
          layer,
          bbox: bbox ? bbox.join(',') : '',
          zoom: 8,
        }, env, options);
        if (result.status >= 400 || !result.body || result.body.ok === false) {
          zones[layer] = { ok: false, meta: null, blocked: blockedDetails(result.body, `Couche publiée ${layer} indisponible`) };
        } else {
          zones[layer] = { ok: true, meta: result.body };
        }
      }),
    ]);
  }

  const chargerVoyage = async (points) => {
    const pointsParam = points.map((point) => `${point.lon},${point.lat}`).join(';');
    const result = await appelInterne(zoneTravelRoute, ZONE_TRAVEL_ROUTE, {
      points: pointsParam,
      maxPoints: points.length,
      profile: url.searchParams.get('profile') || undefined,
    }, env, options);
    if (result.status >= 400 || !result.body?.ok) {
      return { ok: false, blocked: blockedDetails(result.body, 'Matrice de trajet indisponible'), error: result.body?.error || null };
    }
    return result.body;
  };

  const mesureLe = new Date(typeof options.clock === 'function' ? options.clock() : Date.now()).toISOString();
  const result = await runSimulationEngine({
    type,
    zone,
    niveau,
    critereScore,
    seuils,
    filtres,
    rendu: renduRaw,
    bbox,
    couches,
    wfs,
    zones,
    pointsReels: collecteMonde?.pointsReels || [],
    chargerVoyage,
    mesureLe,
  });
  result.mesureLe = mesureLe;
  result.cas = cas;
  result.origine = origine;
  if (collecteMonde) {
    result.etranger = {
      ...collecteMonde.etranger,
      filtres: filtres.activite
        ? {
          activite: filtres.activite,
          applique: false,
          raison: 'Le référentiel NAF est propre à la France ; la classe OSM des objets géolocalisés est déduite du secteur/activité du catalogue (Taginfo, repli POI génériques).',
        }
        : null,
    };
  }
  result.catalogue = catalogueMeta;
  result.exports = exportsUrls;
  if (nafInfo?.code) result.filtreNaf = { activite: filtres.activite, code: nafInfo.code, label: nafInfo.label || null, categoriesLues: nafInfo.categoriesLues || 0 };
  if (nafInfo?.blockage) {
    result.blocages = [...(result.blocages || []), { rang: (result.blocages?.length || 0) + 1, ...nafInfo.blockage }];
  }
  result.parametres = { ...result.parametres, sources: sourcesCas };

  if (format !== 'json') {
    const now = typeof options.clock === 'function' ? new Date(options.clock()) : new Date();
    let body;
    let mime;
    if (format === 'csv') {
      body = toSimulationCsv(result);
      mime = 'text/csv; charset=utf-8';
    } else if (format === 'texte') {
      body = toSimulationText(result);
      mime = 'text/plain; charset=utf-8';
    } else if (format === 'geojson') {
      body = JSON.stringify(toSimulationGeoJson(result, { date: now }));
      mime = 'application/geo+json; charset=utf-8';
    } else {
      body = buildSimulationPdf(result, { date: now });
      mime = 'application/pdf';
    }
    const filename = simulationFilename(result, format, now);
    return new Response(request.method === 'HEAD' ? null : body, {
      status: 200,
      headers: {
        'Content-Type': mime,
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
        'X-Atlas-Simulation-Status': result.statut,
      },
    });
  }
  return new Response(request.method === 'HEAD' ? null : JSON.stringify(result), {
    status: result.ok ? 200 : 503,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export async function simulationRoute(request, env, options = {}) {
  try {
    return await simulationRouteInterne(request, env, options);
  } catch (error) {
    const reason = String(error?.message || error || 'Erreur interne simulation').slice(0, 240);
    return json(503, {
      ok: false,
      statut: 'bloque',
      error: `Erreur interne simulation : ${reason}`,
      blocked: {
        code: 'simulation_erreur_interne',
        source: 'simulation',
        raison: reason,
        chiffres: { erreurInterne: 1 },
      },
      blocages: [{
        rang: 1,
        code: 'simulation_erreur_interne',
        source: 'simulation',
        raison: reason,
        chiffres: { erreurInterne: 1 },
      }],
    });
  }
}

export default simulationRoute;
