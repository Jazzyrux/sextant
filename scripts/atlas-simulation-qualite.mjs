/**
 * ATLAS — route Worker `/api/atlas/simulation-qualite` (étape 19).
 *
 * Exécute un échantillon aléatoire reproductible de cas du catalogue via la
 * même route `/api/atlas/simulation` (aucune logique dupliquée) et agrège un
 * rapport chiffré : résultats réels, blocages par source et par code,
 * ventilation par type et par famille de territoire (métropole, DOM, étranger).
 *
 * `GET|HEAD /api/atlas/simulation-qualite`
 *   ?sample=1000        taille cible stratifiée par territoire (défaut 1000)
 *   &parType=100        sinon N cas aléatoires par type de simulation
 *   &types=a,b          filtre optionnel de types (tests ou rapport ciblé)
 *   &seed=20261217      graine reproductible
 */
import { loadCaseCatalogue } from './atlas-case-catalogue.mjs';
import { SIMULATION_TYPES } from '../src/layers/atlas/simulationEngine.js';
import { territoireScope } from '../src/layers/atlas/caseCatalogue.js';
import {
  QUALITE_ECHANTILLON_DEFAUT,
  QUALITE_GRAINE_DEFAUT,
  agregerRapportQualite,
  tirerEchantillonQualite,
} from '../src/layers/atlas/simulationQualite.js';
import { SIMULATION_ROUTE, simulationRoute } from './atlas-simulation.mjs';
import { QUALITE_SNAPSHOT_DEFAUT } from '../src/layers/atlas/simulationQualiteSnapshot.js';

export const QUALITE_ROUTE = '/api/atlas/simulation-qualite';

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});

function executerCas(cas, env, simulationOptions) {
  return (async () => {
    const url = new URL(`https://atlas.internal${SIMULATION_ROUTE}`);
    url.searchParams.set('cas', cas.id);
    let response;
    try {
      response = await simulationRoute(new Request(url, { method: 'GET' }), env, simulationOptions);
    } catch (error) {
      return {
        id: cas.id, type: cas.simulation?.type || 'inconnu', scope: territoireScope(cas).scope,
        statut: 'erreur', code: 'exception_route', source: 'simulation', erreur: String(error?.message || error).slice(0, 180), blocages: [],
      };
    }
    let body = null;
    try { body = await response.json(); } catch { body = null; }
    const scopeInfo = territoireScope(cas);
    const base = {
      id: cas.id,
      type: cas.simulation?.type || 'inconnu',
      scope: scopeInfo.scope,
      pays: scopeInfo.pays || null,
      niveau: cas.simulation?.parametres?.niveau || 'inconnu',
      territoire: cas.territoire || null,
      territoireCode: cas.territoire_code || null,
    };
    if (response.status < 400 && body?.ok === true && body?.statut === 'resultat') {
      return {
        ...base,
        statut: 'resultat',
        code: null,
        source: null,
        erreur: null,
        blocages: [],
        score: body.score?.global ?? null,
        substitutions: Array.isArray(body?.etranger?.substitutions)
          ? body.etranger.substitutions.map((entry) => entry?.couche).filter(Boolean)
          : [],
        substitutionsDetail: Array.isArray(body?.etranger?.substitutions)
          ? body.etranger.substitutions.map((entry) => ({
            couche: entry?.couche || null,
            type: entry?.type || 'osm',
            source: entry?.source || null,
            url: entry?.url || entry?.sourceUrl || entry?.datasetUrl || null,
            licence: entry?.licence || entry?.license || null,
            origine: entry?.origine || null,
            portee: entry?.portee || null,
            objetsLus: entry?.objetsLus ?? null,
            methode: entry?.methode || null,
          }))
          : [],
      };
    }
    const blocages = Array.isArray(body?.blocages)
      ? body.blocages.map((entry) => ({
        rang: entry.rang ?? null,
        code: entry.code || 'blocage_sans_code',
        source: entry.source || 'inconnue',
        raison: String(entry.raison || '').slice(0, 180),
        chiffres: entry.chiffres && typeof entry.chiffres === 'object' ? entry.chiffres : {},
      }))
      : [];
    const blocked = Boolean(body && (body.ok === false || body.statut === 'bloque' || response.status === 503));
    return {
      ...base,
      statut: blocked ? 'bloque' : 'erreur',
      code: blocages[0]?.code || (blocked ? 'blocage_sans_code' : `http_${response.status}`),
      source: blocages[0]?.source || 'route',
      erreur: body?.error || (blocked ? null : `HTTP ${response.status}`),
      blocages,
    };
  })();
}

async function mapConcurrence(items, limit, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      results[index] = await fn(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

/** Exécute l'échantillon et rend le rapport chiffré complet. */
export async function runSimulationQualite(env, options = {}) {
  const catalogue = await loadCaseCatalogue(env);
  const seed = options.seed ?? QUALITE_GRAINE_DEFAUT;
  const parType = options.parType != null ? Number(options.parType) : null;
  const sample = options.sample != null ? Number(options.sample) : QUALITE_ECHANTILLON_DEFAUT;
  const types = Array.isArray(options.types) && options.types.length ? options.types : null;
  const scope = typeof options.scope === 'string' && ['metropole', 'dom', 'etranger'].includes(options.scope) ? options.scope : null;
  const tirage = tirerEchantillonQualite(catalogue.cases, { sample, parType, seed, types });
  // Filtre optionnel par famille de territoire APRÈS le tirage : avec
  // --sample=1000 --scope=etranger on rejoue exactement les cas étrangers du
  // même échantillon de 1 000 cas (même graine), sans changer le tirage.
  const selection = scope
    ? tirage.selection.filter((cas) => territoireScope(cas).scope === scope)
    : tirage.selection;
  let parTerritoireEffectif = tirage.parTerritoireEffectif || null;
  if (scope) {
    const counts = { metropole: 0, dom: 0, etranger: 0 };
    for (const cas of selection) counts[territoireScope(cas).scope] += 1;
    parTerritoireEffectif = counts;
  }
  const simulationOptions = options.simulationOptions || {};
  const concurrence = Math.max(1, Math.min(16, Math.trunc(Number(options.concurrence) || 4)));
  // Même échantillon aléatoire, exécuté groupé par territoire : les cas d'un
  // même territoire partagent bbox, géocodage et couches, ce qui permet au
  // cache partagé de servir les appels suivants sans changer les résultats.
  const ordonnes = selection.slice().sort((a, b) => (
    String(a.territoire || '').localeCompare(String(b.territoire || ''), 'fr')
    || String(a.simulation?.parametres?.niveau || '').localeCompare(String(b.simulation?.parametres?.niveau || ''), 'fr')
    || String(a.id).localeCompare(String(b.id))
  ));
  let traites = 0;
  const observations = await mapConcurrence(ordonnes, concurrence, async (cas) => {
    const row = await executerCas(cas, env, simulationOptions);
    traites += 1;
    if (typeof options.onProgress === 'function') {
      options.onProgress({ traites, total: ordonnes.length, row });
    }
    return row;
  });
  const now = typeof options.now === 'function' ? options.now() : new Date();
  const rapport = agregerRapportQualite(observations, {
    seed: tirage.graine,
    mode: tirage.mode,
    parType: tirage.parType,
    types: tirage.types,
    parTerritoireEffectif,
    parTypeEffectif: tirage.parTypeEffectif || null,
    scope,
    generatedAt: now instanceof Date && Number.isFinite(now.getTime()) ? now.toISOString() : new Date().toISOString(),
  });
  return {
    ...rapport,
    catalogue: { total: catalogue.cases.length, shardsRead: catalogue.shardsRead, typesCouverts: Object.keys(SIMULATION_TYPES).length },
    echantillon: { ...rapport.echantillon, cible: parType ? 'par_type' : 'stratifie_territoires', sample: parType ? null : sample },
  };
}

export async function simulationQualiteRoute(request, env, options = {}) {
  const url = new URL(request.url);
  if (url.pathname !== QUALITE_ROUTE) return null;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return json(405, { ok: false, error: 'Méthode non autorisée', allow: ['GET', 'HEAD'] });
  }
  const format = String(url.searchParams.get('format') || 'json').toLowerCase();
  if (format !== 'json') return json(400, { ok: false, error: 'format attendu : json' });
  let parType = null;
  if (url.searchParams.has('parType')) {
    parType = Number(url.searchParams.get('parType'));
    if (!Number.isFinite(parType) || parType < 1) return json(400, { ok: false, error: 'parType invalide : entier positif attendu' });
    parType = Math.min(500, Math.trunc(parType));
  }
  let sample = QUALITE_ECHANTILLON_DEFAUT;
  if (url.searchParams.has('sample')) {
    sample = Number(url.searchParams.get('sample'));
    if (!Number.isFinite(sample) || sample < 1) return json(400, { ok: false, error: 'sample invalide : entier positif attendu' });
    sample = Math.min(10000, Math.trunc(sample));
  }
  const seed = url.searchParams.get('seed') || QUALITE_GRAINE_DEFAUT;
  let scope = null;
  if (url.searchParams.get('scope')) {
    scope = String(url.searchParams.get('scope')).trim().toLowerCase();
    if (!['metropole', 'dom', 'etranger'].includes(scope)) {
      return json(400, { ok: false, error: 'scope invalide : metropole, dom ou etranger attendu' });
    }
  }
  let types = null;
  if (url.searchParams.get('types')) {
    const asked = url.searchParams.get('types').split(',').map((item) => item.trim()).filter(Boolean);
    const invalid = asked.filter((item) => !SIMULATION_TYPES[item]);
    if (invalid.length || !asked.length) return json(400, { ok: false, error: `types inconnus : ${invalid.join(', ') || '(vide)'}` });
    types = [...new Set(asked)];
  }
  const clock = typeof options.clock === 'function' ? options.clock : null;
  const refresh = url.searchParams.get('refresh') === '1' || url.searchParams.get('recalcul') === '1';
  const snapshot = options.snapshot || QUALITE_SNAPSHOT_DEFAUT;
  const isDefaultQuery = !refresh
    && !url.searchParams.has('parType')
    && !url.searchParams.has('types')
    && !url.searchParams.has('scope')
    && sample === QUALITE_ECHANTILLON_DEFAUT
    && String(seed) === String(QUALITE_GRAINE_DEFAUT);
  if (isDefaultQuery && snapshot && snapshot.ok === true) {
    const headers = {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
      'X-Atlas-Qualite-Echantillon': String(snapshot.echantillon?.taille ?? QUALITE_ECHANTILLON_DEFAUT),
      'X-Atlas-Qualite-Reels': String(snapshot.resultats?.reels ?? 0),
      'X-Atlas-Qualite-Bloques': String(snapshot.resultats?.bloques ?? 0),
      'X-Atlas-Qualite-Snapshot': '1',
    };
    return new Response(request.method === 'HEAD' ? null : JSON.stringify(snapshot), { status: 200, headers });
  }
  let rapport;
  try {
    rapport = await runSimulationQualite(env, {
      parType, sample, seed, types, scope,
      concurrence: options.concurrence,
      simulationOptions: options.simulationOptions || options,
      now: () => (clock ? new Date(clock()) : new Date()),
    });
  } catch (error) {
    return json(503, {
      ok: false,
      error: error?.message || 'Contrôles qualité indisponibles',
      blocked: error?.blocked || { reason: error?.message || 'catalogue_indisponible' },
    });
  }
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Atlas-Qualite-Echantillon': String(rapport.echantillon.taille),
    'X-Atlas-Qualite-Reels': String(rapport.resultats.reels),
    'X-Atlas-Qualite-Bloques': String(rapport.resultats.bloques),
    ...(scope ? { 'X-Atlas-Qualite-Scope': scope } : {}),
  };
  return new Response(request.method === 'HEAD' ? null : JSON.stringify(rapport), { status: 200, headers });
}

export default simulationQualiteRoute;
