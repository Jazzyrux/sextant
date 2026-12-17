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
import { loadCaseCatalogue } from './atlas-case-catalogue.mjs';
import {
  ZONE_FLUX_ROUTE,
  ZONE_REFERENTIALS_ROUTE,
  ZONE_TRAVEL_ROUTE,
  zoneFluxRoute,
  zoneReferentialsRoute,
  zoneTravelRoute,
} from './atlas-zone-flux.mjs';
import { WFS_ZONE_ROUTE, wfsZoneRoute } from './atlas-wfs-zone.mjs';
import { parseBbox } from '../src/layers/franceIgn/wfsFlux.js';
import {
  RENDER_MODES,
  SIMULATION_TYPES,
  normaliserObjetParametre,
  runSimulationEngine,
} from '../src/layers/atlas/simulationEngine.js';
import { simulationFilename, toSimulationCsv, toSimulationText } from '../src/layers/atlas/simulationExport.js';

export const SIMULATION_ROUTE = '/api/atlas/simulation';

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

async function resoudreBbox({ zoneLabel, niveau, env, options }) {
  const res = await callAtlasRoute(zoneTravelRoute, ZONE_TRAVEL_ROUTE, { q: zoneLabel }, env, options);
  if (res.status >= 400 || !res.body?.ok || !Number.isFinite(Number(res.body.lat)) || !Number.isFinite(Number(res.body.lon))) {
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
    origine: { lat, lon, label: res.body.label || zoneLabel, source: res.body.source || null },
  };
}

function jetonsActivite(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 4);
}

async function resoudreNaf(activite, env, options) {
  const res = await callAtlasRoute(zoneReferentialsRoute, ZONE_REFERENTIALS_ROUTE, { name: 'naf' }, env, options);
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
  const tokens = jetonsActivite(activite);
  const match = tokens.length
    ? categories.find((category) => {
      const label = String(category?.label || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      return tokens.some((token) => label.includes(token));
    })
    : null;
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
  return { json: build('json'), csv: build('csv'), texte: build('texte') };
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
      },
    }],
  };
}

export async function simulationRoute(request, env, options = {}) {
  const url = new URL(request.url);
  if (url.pathname !== SIMULATION_ROUTE) return null;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return json(405, { ok: false, error: 'Méthode non autorisée', allow: ['GET', 'HEAD'] });
  }
  const format = String(url.searchParams.get('format') || 'json').toLowerCase();
  if (!['json', 'csv', 'texte'].includes(format)) {
    return json(400, { ok: false, error: 'format attendu : json, csv ou texte' });
  }
  const casId = String(url.searchParams.get('cas') || url.searchParams.get('case') || '').trim().toUpperCase();
  const typeParam = String(url.searchParams.get('type') || '').trim();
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
    let catalogue;
    try {
      catalogue = await loadCaseCatalogue(env);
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
    const found = catalogue.cases.find((entry) => String(entry?.id || '').toUpperCase() === casId);
    if (!found) {
      return json(404, {
        ok: false,
        error: `Cas inconnu : ${casId}`,
        blocked: {
          code: 'cas_inconnu',
          source: 'catalogue-cas',
          raison: `Aucun cas ne porte l’identifiant ${casId}.`,
          chiffres: { casLus: catalogue.cases.length, correspondances: 0 },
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
    catalogueMeta = { total: catalogue.cases.length, shardsRead: catalogue.shardsRead };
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
  const renduRaw = String(url.searchParams.get('rendu') || caseParams.rendu || recipe.renduDefaut || 'tableau_classe').trim();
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
    ...normaliserObjetParametre(url.searchParams.get('seuils')),
  };
  const filtres = {
    ...(caseParams.filtres && typeof caseParams.filtres === 'object' ? caseParams.filtres : {}),
    ...normaliserObjetParametre(url.searchParams.get('filtres')),
  };
  const zone = String(url.searchParams.get('zone') || caseParams.zone || caseData?.territoire || '').trim() || null;
  const niveau = String(url.searchParams.get('niveau') || caseParams.niveau || 'commune').trim();
  const critereScore = String(url.searchParams.get('critere_score') || caseParams.critere_score || '').trim() || null;
  const sourcesCas = url.searchParams.get('sources')
    ? String(url.searchParams.get('sources')).split(',').map((s) => s.trim()).filter(Boolean)
    : (cas?.sources || []);
  const parms = { zone, niveau, critere_score: critereScore, seuils, filtres, rendu: renduRaw };
  const exportsUrls = exportUrls(url);

  const bboxRaw = url.searchParams.get('bbox');
  let bbox = null;
  let origine = null;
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
    const resolved = await resoudreBbox({ zoneLabel: zone, niveau, env, options });
    if (!resolved.ok) {
      const blockedResult = reponseBloqueeZone({
        cas, type, recipe, rendu: renduRaw, parms, bbox: null,
        blocked: resolved.blocked, status: resolved.status, source: 'zone-travel:geocode',
      });
      blockedResult.exports = exportsUrls;
      return json(503, blockedResult);
    }
    bbox = resolved.bbox;
    origine = resolved.origine;
  }

  const couches = {};
  const wfs = {};
  let nafInfo = null;
  for (const layer of recipe.couches) {
    let result;
    if (layer === 'entreprises' && filtres.activite) {
      if (nafInfo == null) nafInfo = await resoudreNaf(filtres.activite, env, options);
      result = await callAtlasRoute(zoneFluxRoute, ZONE_FLUX_ROUTE, {
        layer,
        bbox: bbox ? bbox.join(',') : '',
        zoom: 500,
        naf: nafInfo.code || undefined,
      }, env, options);
    } else {
      result = await callAtlasRoute(zoneFluxRoute, ZONE_FLUX_ROUTE, {
        layer,
        bbox: bbox ? bbox.join(',') : '',
        zoom: 500,
      }, env, options);
    }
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
  for (const layer of recipe.wfs || []) {
    const result = await callAtlasRoute(wfsZoneRoute, WFS_ZONE_ROUTE, {
      layer,
      bbox: bbox ? bbox.join(',') : '',
      zoom: 500,
    }, env, options);
    if (result.status >= 400 || !result.body || result.body.ok === false) {
      wfs[layer] = { ok: false, features: [], meta: null, blocked: blockedDetails(result.body, `Couche WFS ${layer} indisponible`) };
    } else {
      wfs[layer] = { ok: true, features: Array.isArray(result.body.features) ? result.body.features : [], meta: result.body };
    }
  }

  const chargerVoyage = async (points) => {
    const pointsParam = points.map((point) => `${point.lon},${point.lat}`).join(';');
    const result = await callAtlasRoute(zoneTravelRoute, ZONE_TRAVEL_ROUTE, {
      points: pointsParam,
      maxPoints: points.length,
      profile: url.searchParams.get('profile') || undefined,
    }, env, options);
    if (result.status >= 400 || !result.body?.ok) {
      return { ok: false, blocked: blockedDetails(result.body, 'Matrice de trajet indisponible'), error: result.body?.error || null };
    }
    return result.body;
  };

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
    chargerVoyage,
  });
  result.cas = cas;
  result.origine = origine;
  result.catalogue = catalogueMeta;
  result.exports = exportsUrls;
  if (nafInfo?.code) result.filtreNaf = { activite: filtres.activite, code: nafInfo.code, label: nafInfo.label || null, categoriesLues: nafInfo.categoriesLues || 0 };
  if (nafInfo?.blockage) {
    result.blocages = [...(result.blocages || []), { rang: (result.blocages?.length || 0) + 1, ...nafInfo.blockage }];
  }
  result.parametres = { ...result.parametres, sources: sourcesCas };

  if (format === 'csv' || format === 'texte') {
    const body = format === 'csv' ? toSimulationCsv(result) : toSimulationText(result);
    const filename = simulationFilename(result, format);
    return new Response(request.method === 'HEAD' ? null : body, {
      status: 200,
      headers: {
        'Content-Type': format === 'csv' ? 'text/csv; charset=utf-8' : 'text/plain; charset=utf-8',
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

export default simulationRoute;
