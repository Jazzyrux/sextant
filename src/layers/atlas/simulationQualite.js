/* ATLAS — contrôles qualité sur les 10 000 cas (étape 19).
 *
 * Module PUR : tirage aléatoire reproductible (graine explicite) et agrégation
 * chiffrée des résultats réels / blocages par source et par territoire. Aucun
 * chiffre n'est estimé : chaque compteur vient d'une exécution réelle de la
 * route `/api/atlas/simulation`.
 */
import { territoireScope } from './caseCatalogue.js';

export const QUALITE_ECHANTILLON_DEFAUT = 1000;
export const QUALITE_GRAINE_DEFAUT = 20261217;

function hashGraine(seed) {
  const text = String(seed ?? QUALITE_GRAINE_DEFAUT);
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function generateurAleatoire(seed = QUALITE_GRAINE_DEFAUT) {
  let state = hashGraine(seed);
  return function next() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function melanger(list, rng) {
  const rows = list.slice();
  for (let i = rows.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [rows[i], rows[j]] = [rows[j], rows[i]];
  }
  return rows;
}

/**
 * Tire un échantillon aléatoire reproductible.
 * - `parType` : `N` cas par type de simulation choisi (ex. 100 -> 4200 cas).
 * - sinon : échantillon stratifié par famille de territoire (`sample`, défaut
 *   1000) avec au moins 100 cas par famille quand elle en contient assez et
 *   répartition proportionnelle du reste.
 */
export function tirerEchantillonQualite(cases, { sample = QUALITE_ECHANTILLON_DEFAUT, parType = null, seed = QUALITE_GRAINE_DEFAUT, types = null } = {}) {
  const rng = generateurAleatoire(seed);
  const filtreTypes = Array.isArray(types) && types.length ? new Set(types) : null;
  const pool = (Array.isArray(cases) ? cases : []).filter((item) => !filtreTypes || filtreTypes.has(item?.simulation?.type));
  const selection = [];
  const parTypeEffectif = Number(parType);
  if (Number.isFinite(parTypeEffectif) && parTypeEffectif > 0) {
    const groups = new Map();
    for (const item of pool) {
      const type = item?.simulation?.type || 'inconnu';
      if (!groups.has(type)) groups.set(type, []);
      groups.get(type).push(item);
    }
    const counts = {};
    for (const type of [...groups.keys()].sort((a, b) => a.localeCompare(b, 'fr'))) {
      const ordered = melanger(groups.get(type), rng);
      const picked = ordered.slice(0, Math.min(Math.trunc(parTypeEffectif), ordered.length));
      selection.push(...picked);
      counts[type] = picked.length;
    }
    return {
      selection,
      taille: selection.length,
      graine: seed,
      mode: 'par_type',
      parType: Math.trunc(parTypeEffectif),
      types: [...groups.keys()].sort((a, b) => a.localeCompare(b, 'fr')),
      parTypeEffectif: counts,
    };
  }

  const target = Math.max(1, Math.trunc(Number(sample) || QUALITE_ECHANTILLON_DEFAUT));
  const scopes = ['metropole', 'dom', 'etranger'];
  const groups = new Map(scopes.map((scope) => [scope, []]));
  const autres = [];
  for (const item of pool) {
    const scope = territoireScope(item).scope;
    if (groups.has(scope)) groups.get(scope).push(item);
    else autres.push(item);
  }
  const ordered = new Map();
  for (const scope of scopes) ordered.set(scope, melanger(groups.get(scope), rng));
  const total = Math.min(target, pool.length);
  const quotas = new Map(scopes.map((scope) => [scope, 0]));
  if (total > 0) {
    const dispo = new Map(scopes.map((scope) => [scope, ordered.get(scope).length]));
    let assigned = 0;
    const minimum = Math.min(100, Math.floor(total / Math.max(1, scopes.filter((scope) => dispo.get(scope) > 0).length)));
    for (const scope of scopes) {
      const q = Math.min(dispo.get(scope), minimum);
      quotas.set(scope, q);
      assigned += q;
    }
    let remaining = total - assigned;
    while (remaining > 0) {
      const candidates = scopes.filter((scope) => quotas.get(scope) < dispo.get(scope));
      if (!candidates.length) break;
      const weightSum = candidates.reduce((sum, scope) => sum + (dispo.get(scope) - quotas.get(scope)), 0);
      let progressed = false;
      for (const scope of candidates) {
        if (remaining <= 0) break;
        const share = Math.floor((remaining * (dispo.get(scope) - quotas.get(scope))) / weightSum);
        const add = Math.min(dispo.get(scope) - quotas.get(scope), Math.max(1, share));
        if (add > 0) {
          quotas.set(scope, quotas.get(scope) + Math.min(add, remaining));
          remaining -= Math.min(add, remaining);
          progressed = true;
        }
      }
      if (!progressed) break;
    }
  }
  const parTerritoireEffectif = {};
  for (const scope of scopes) {
    const picked = ordered.get(scope).slice(0, quotas.get(scope));
    selection.push(...picked);
    parTerritoireEffectif[scope] = picked.length;
  }
  // Complète avec les cas hors périmètre connu s'il en reste, sans dépasser la cible.
  if (selection.length < total && autres.length) {
    const complement = melanger(autres, rng).slice(0, total - selection.length);
    selection.push(...complement);
  }
  return {
    selection,
    taille: selection.length,
    graine: seed,
    mode: 'stratifie_territoires',
    parType: null,
    types: filtreTypes ? [...filtreTypes] : [...new Set(pool.map((item) => item?.simulation?.type).filter(Boolean))],
    parTerritoireEffectif,
  };
}

function pousserDansMap(map, key, builder) {
  if (!map.has(key)) map.set(key, builder());
  return map.get(key);
}

function finaliserBlocage(entry) {
  entry.cas = entry.ids.size;
  entry.part = null;
  delete entry.ids;
  return entry;
}

export function agregerRapportQualite(observations, meta = {}) {
  const rows = Array.isArray(observations) ? observations : [];
  const totals = { total: rows.length, reels: 0, bloques: 0, erreurs: 0 };
  const parTerritoire = {};
  const parType = {};
  const parPays = {};
  const sources = new Map();
  const codes = new Map();
  const substitutions = { cas: 0, parCouche: {}, parOrigine: { officielle: 0, osm: 0 }, sources: new Map() };

  for (const row of rows) {
    const scope = row.scope || 'inconnu';
    const type = row.type || 'inconnu';
    const pays = row.pays || (typeof row.territoire === 'string' && row.territoire.includes(' — ')
      ? row.territoire.split(' — ')[0].trim()
      : null);
    if (!parTerritoire[scope]) parTerritoire[scope] = { total: 0, reels: 0, bloques: 0, erreurs: 0 };
    if (!parType[type]) parType[type] = { total: 0, reels: 0, bloques: 0, erreurs: 0, parTerritoire: {} };
    if (!parType[type].parTerritoire[scope]) parType[type].parTerritoire[scope] = { total: 0, reels: 0, bloques: 0, erreurs: 0 };
    if (pays && !parPays[pays]) parPays[pays] = { total: 0, reels: 0, bloques: 0, erreurs: 0 };
    const statusKey = row.statut === 'resultat' ? 'reels' : row.statut === 'bloque' ? 'bloques' : 'erreurs';
    totals.total += 0;
    totals[statusKey] += 1;
    for (const bucket of [parTerritoire[scope], parType[type], parType[type].parTerritoire[scope], ...(pays ? [parPays[pays]] : [])]) {
      bucket.total += 1;
      bucket[statusKey] += 1;
    }
    if (statusKey === 'reels') {
      const couchesSubstituees = Array.isArray(row.substitutions) ? row.substitutions : [];
      const details = Array.isArray(row.substitutionsDetail) ? row.substitutionsDetail : [];
      if (couchesSubstituees.length) substitutions.cas += 1;
      for (const couche of couchesSubstituees) {
        substitutions.parCouche[couche] = (substitutions.parCouche[couche] || 0) + 1;
      }
      for (const detail of details) {
        const origine = detail?.type === 'officielle' ? 'officielle' : 'osm';
        substitutions.parOrigine[origine] = (substitutions.parOrigine[origine] || 0) + 1;
        if (origine === 'officielle' && detail?.source) {
          const key = `${detail.source}|${detail.url || ''}`;
          const agg = pousserDansMap(substitutions.sources, key, () => ({
            source: detail.source,
            url: detail.url || null,
            licence: detail.licence || null,
            origine: detail.origine || null,
            couches: {},
            portees: {},
            ids: new Set(),
          }));
          agg.ids.add(row.id || `${row.type}:${row.territoire}`);
          if (detail.couche) agg.couches[detail.couche] = (agg.couches[detail.couche] || 0) + 1;
          if (detail.portee) agg.portees[detail.portee] = (agg.portees[detail.portee] || 0) + 1;
        }
      }
      continue;
    }
    const blocages = Array.isArray(row.blocages) && row.blocages.length
      ? row.blocages
      : [{ code: row.code || 'erreur_inconnue', source: row.source || 'inconnue', raison: row.erreur || null }];
    for (const entry of blocages) {
      const source = entry?.source || 'inconnue';
      const code = entry?.code || 'blocage_sans_code';
      const aggSource = pousserDansMap(sources, source, () => ({ source, cas: 0, occurrences: 0, ids: new Set(), codes: {} }));
      aggSource.ids.add(row.id);
      aggSource.occurrences += 1;
      aggSource.codes[code] = (aggSource.codes[code] || 0) + 1;
      const aggCode = pousserDansMap(codes, code, () => ({ code, cas: 0, occurrences: 0, ids: new Set(), sources: {} }));
      aggCode.ids.add(row.id);
      aggCode.occurrences += 1;
      aggCode.sources[source] = (aggCode.sources[source] || 0) + 1;
    }
  }
  totals.reels = totals.reels || 0;
  const pourcentage = (value, total) => (total > 0 ? Math.round((value / total) * 1000) / 10 : 0);
  const decorate = (bucket) => ({
    ...bucket,
    tauxReels: pourcentage(bucket.reels, bucket.total),
    tauxBloques: pourcentage(bucket.bloques, bucket.total),
  });
  for (const scope of Object.keys(parTerritoire)) parTerritoire[scope] = decorate(parTerritoire[scope]);
  for (const type of Object.keys(parType)) {
    parType[type] = decorate(parType[type]);
    for (const scope of Object.keys(parType[type].parTerritoire)) parType[type].parTerritoire[scope] = decorate(parType[type].parTerritoire[scope]);
  }
  for (const pays of Object.keys(parPays)) parPays[pays] = decorate(parPays[pays]);
  const parPaysTrie = Object.fromEntries(
    Object.entries(parPays).sort(([a], [b]) => a.localeCompare(b, 'fr')),
  );
  const sourcesOfficielles = [...substitutions.sources.values()]
    .map((entry) => ({
      source: entry.source,
      url: entry.url,
      licence: entry.licence,
      origine: entry.origine,
      cas: entry.ids.size,
      couches: Object.fromEntries(Object.entries(entry.couches).sort(([a], [b]) => a.localeCompare(b, 'fr'))),
      portees: entry.portees,
    }))
    .sort((a, b) => b.cas - a.cas || a.source.localeCompare(b.source, 'fr'));
  const parSource = [...sources.values()].map(finaliserBlocage).sort((a, b) => b.cas - a.cas || a.source.localeCompare(b.source, 'fr'));
  const parCode = [...codes.values()].map(finaliserBlocage).sort((a, b) => b.cas - a.cas || a.code.localeCompare(b.code, 'fr'));
  return {
    ok: true,
    echantillon: {
      taille: rows.length,
      graine: meta.seed ?? null,
      mode: meta.mode || null,
      parType: meta.parType ?? null,
      types: Array.isArray(meta.types) ? meta.types : [...new Set(rows.map((row) => row.type).filter(Boolean))].sort(),
      parTerritoireEffectif: meta.parTerritoireEffectif || null,
      parTypeEffectif: meta.parTypeEffectif || null,
      ...(meta.scope ? { scope: meta.scope } : {}),
    },
    generatedAt: meta.generatedAt || new Date().toISOString(),
    resultats: {
      ...decorate({ total: totals.total, reels: totals.reels, bloques: totals.bloques, erreurs: totals.erreurs }),
    },
    parTerritoire,
    parPays: parPaysTrie,
    parType,
    blocages: { parSource, parCode },
    substitutions: {
      cas: substitutions.cas,
      parCouche: Object.fromEntries(Object.entries(substitutions.parCouche).sort(([a], [b]) => a.localeCompare(b, 'fr'))),
      parOrigine: { ...substitutions.parOrigine },
      sourcesOfficielles,
    },
    note: 'Chiffres issus d’exécutions réelles de /api/atlas/simulation ; aucun résultat inventé.',
  };
}
