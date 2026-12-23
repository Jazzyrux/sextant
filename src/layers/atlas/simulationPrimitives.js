/* ATLAS — primitives de calcul partagées par les 42 types de simulation.
 *
 * Module PUR : aucun DOM, aucun réseau, aucun import Node. Chaque primitive
 * reçoit des données réelles déjà lues par la route `/api/atlas/simulation`
 * (via les routes ATLAS existantes) et rend un résultat chiffré. Aucune
 * valeur n'est inventée : quand une entrée manque, la primitive le dit.
 */

export const RENDER_MODES = Object.freeze([
  'carte_choroplethe',
  'isochrones',
  'cercles',
  'heatmap',
  'reseau',
  'tableau_classe',
  'tournee',
]);

/** Arrondi numérique stable pour les réponses et les tests. */
export function round(value, digits = 1) {
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  const factor = 10 ** digits;
  return Math.round(number * factor) / factor;
}

/** Nombre de colonnes et de lignes de la maille de simulation selon `filtres.maille`. */
export function colonnesMaille(maille) {
  const value = String(maille || '').toLowerCase();
  return /iris|quartier/.test(value) ? 8 : /commune/.test(value) ? 6 : 5;
}

export function clamp01(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.max(0, Math.min(1, number));
}

const RAD = Math.PI / 180;

/** Distance orthodromique réelle entre deux points {lat, lon}, en kilomètres. */
export function haversineKm(a, b) {
  const lat1 = Number(a?.lat) * RAD;
  const lat2 = Number(b?.lat) * RAD;
  const dLat = lat2 - lat1;
  const dLon = (Number(b?.lon) - Number(a?.lon)) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(Math.min(1, h)));
}

function pointDeGeometry(geometry) {
  if (!geometry || typeof geometry !== 'object') return null;
  const roots = [];
  if (Array.isArray(geometry.coordinates)) roots.push(geometry.coordinates);
  if (Array.isArray(geometry.geometries)) roots.push(geometry.geometries);
  let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
  const stack = [...roots];
  while (stack.length) {
    const current = stack.pop();
    if (!Array.isArray(current)) continue;
    if (current.length >= 2 && typeof current[0] === 'number' && typeof current[1] === 'number') {
      const x = Number(current[0]);
      const y = Number(current[1]);
      if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 180 || Math.abs(y) > 90) continue;
      if (x < minLon) minLon = x;
      if (x > maxLon) maxLon = x;
      if (y < minLat) minLat = y;
      if (y > maxLat) maxLat = y;
      continue;
    }
    for (const child of current) {
      if (Array.isArray(child)) stack.push(child);
      else if (child && typeof child === 'object' && child.geometry) stack.push(...(Array.isArray(child.geometry.coordinates) ? [child.geometry.coordinates] : []));
    }
  }
  if (!Number.isFinite(minLon) || !Number.isFinite(minLat)) return null;
  return { lat: (minLat + maxLat) / 2, lon: (minLon + maxLon) / 2 };
}

/** Point exploitable d'un objet réel : lat/lon directs, sinon centre des bornes. */
export function pointDeFeature(feature) {
  const lat = Number(feature?.lat ?? feature?.latitude);
  const lon = Number(feature?.lon ?? feature?.longitude ?? feature?.lng);
  if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
    return { lat, lon };
  }
  const bounds = Array.isArray(feature?.bounds) && feature.bounds.length === 4
    ? feature.bounds.map(Number)
    : null;
  if (bounds && bounds.every(Number.isFinite)) {
    return { lat: (bounds[1] + bounds[3]) / 2, lon: (bounds[0] + bounds[2]) / 2 };
  }
  const geometryPoint = pointDeGeometry(feature?.geometry);
  if (geometryPoint) return geometryPoint;
  const parts = Array.isArray(feature?.parts) ? feature.parts : [];
  for (const part of parts) {
    if (!Array.isArray(part) || !part.length) continue;
    let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
    for (const point of part) {
      const x = Number(point?.[0]);
      const y = Number(point?.[1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      if (x < minLon) minLon = x;
      if (x > maxLon) maxLon = x;
      if (y < minLat) minLat = y;
      if (y > maxLat) maxLat = y;
    }
    if (Number.isFinite(minLon)) return { lat: (minLat + maxLat) / 2, lon: (minLon + maxLon) / 2 };
  }
  return null;
}

/** Valeur numérique d'une propriété réelle, ou null (jamais 0 inventé). */
export function nombreDe(feature, ...keys) {
  const sources = [feature?.properties, feature?.attributes, feature];
  for (const source of sources) {
    if (!source || typeof source !== 'object') continue;
    for (const key of keys) {
      if (!(key in source)) continue;
      const value = Number(String(source[key]).replace(',', '.'));
      if (Number.isFinite(value)) return value;
    }
  }
  return null;
}

/**
 * Primitive « score multi-critères » : normalise chaque critère min-max sur
 * les mailles réelles, applique poids et sens (max = plus haut est meilleur,
 * min = plus bas est meilleur), rend un score 0–100 par maille.
 */
export function primitiveScore(items, criteres) {
  const rows = Array.isArray(items) ? items : [];
  const defs = (Array.isArray(criteres) ? criteres : []).filter((c) => c && c.metrique);
  const stats = new Map();
  for (const crit of defs) {
    const values = rows
      .map((row) => Number(row?.metriques?.[crit.metrique]))
      .filter((value) => Number.isFinite(value));
    stats.set(crit.metrique, {
      min: values.length ? Math.min(...values) : null,
      max: values.length ? Math.max(...values) : null,
      count: values.length,
    });
  }
  const scored = rows.map((row) => {
    const scores = {};
    let weightSum = 0;
    let total = 0;
    for (const crit of defs) {
      const raw = Number(row?.metriques?.[crit.metrique]);
      const stat = stats.get(crit.metrique);
      if (!Number.isFinite(raw) || !stat || stat.count === 0) {
        scores[crit.metrique] = null;
        continue;
      }
      const span = stat.max - stat.min;
      let normalized = span > 0 ? (raw - stat.min) / span : (raw > 0 ? 1 : 0);
      if (crit.sens === 'min') normalized = 1 - normalized;
      const poids = Number(crit.poids) > 0 ? Number(crit.poids) : 1;
      scores[crit.metrique] = round(normalized * 100, 1);
      total += normalized * poids;
      weightSum += poids;
    }
    return {
      ...row,
      scores_criteres: scores,
      // Aucun critère mesuré sur cette maille : pas de score inventé.
      score: weightSum > 0 ? round((total / weightSum) * 100, 1) : null,
    };
  });
  const detailCriteres = defs.map((crit) => {
    const stat = stats.get(crit.metrique);
    return {
      metrique: crit.metrique,
      poids: Number(crit.poids) > 0 ? Number(crit.poids) : 1,
      sens: crit.sens === 'min' ? 'min' : 'max',
      valeurs: stat?.count || 0,
      mesure: Boolean(stat?.count),
      min: round(stat?.min, 2),
      max: round(stat?.max, 2),
    };
  });
  const poidsTotal = detailCriteres.filter((crit) => crit.mesure).reduce((sum, crit) => sum + crit.poids, 0);
  return {
    items: scored,
    criteres: detailCriteres,
    poids_total: poidsTotal,
  };
}

/** Source manquante nommée pour un seuil non mesurable (jamais un zéro inventé). */
export function sourceManquanteSeuil(cle) {
  const key = String(cle || '').toLowerCase();
  if (/^loyer/.test(key)) return 'Carte des loyers (ANIL / ministère chargé du Logement) — loyer moyen mensuel par commune';
  if (/ecretement|part_sociale|part_loc|social|sru/.test(key)) return 'RPLS / inventaire Loi SRU — logements sociaux par commune';
  if (/trafic|vehicules/.test(key)) return 'Comptages routiers (Cerema / Bison Futé) — trafic quotidien par voie';
  if (/largeur/.test(key)) return 'IGN BD TOPO — largeur et caractéristiques des voies';
  if (/conflits/.test(key)) return 'Aucune source branchée — conflits d’accès et livraisons';
  if (/effectif/.test(key)) return 'INSEE SIRENE — tranche d’effectif des établissements';
  if (/revenu/.test(key)) return 'INSEE FiLoSoFi / IRIS — revenu médian des ménages';
  if (/tension|vacance/.test(key)) return 'INSEE / LOVAC — tension et vacance du logement par commune';
  return 'Aucune source branchée dans ATLAS pour cette métrique';
}

/** Primitive « classement » : ordonne et numérote sans modifier les entrées. */
export function primitiveClassement(items, { cle = 'score', ordre = 'desc' } = {}) {
  const rows = Array.isArray(items) ? items.slice() : [];
  const factor = ordre === 'asc' ? 1 : -1;
  rows.sort((a, b) => {
    const av = Number(a?.[cle]);
    const bv = Number(b?.[cle]);
    const aOk = Number.isFinite(av);
    const bOk = Number.isFinite(bv);
    if (aOk !== bOk) return aOk ? -1 : 1;
    if (aOk && av !== bv) return (av - bv) * factor;
    return String(a?.id ?? '').localeCompare(String(b?.id ?? ''), 'fr');
  });
  return rows.map((row, index) => ({ ...row, rang: index + 1 }));
}

/* Correspondance entre un seuil du catalogue et une métrique réelle mesurée. */
export const SEUIL_METRIQUES = Object.freeze({
  score: 'score',
  population: 'population',
  etablissements: 'etablissements',
  densite: 'densite_pour_10000',
  densite_pour_10000: 'densite_pour_10000',
  prix_m2: 'prix_m2',
  // Aucune métrique de loyer n'est mesurée : DVF donne un prix de vente au m²,
  // jamais un loyer mensuel. Comparer un seuil de loyer à prix_m2 fausserait
  // le résultat ; le seuil loyer_m2_* reste donc déclaré non applicable.
  mutations: 'ventes',
  ventes: 'ventes',
  surface: 'surface_parcelle',
  parcelle: 'parcelles',
  parcelles: 'parcelles',
  permis: 'permis',
  logements: 'logements',
  risques: 'risques',
  adresses: 'adresses',
  routes: 'routes',
  marches: 'marches',
  marches_publics: 'marches',
  avis: 'marches',
});

export function directionSeuil(cle) {
  const key = String(cle || '');
  const max = key.indexOf('_max');
  const min = key.indexOf('_min');
  if (max >= 0 && (min < 0 || max < min)) return 'max';
  if (min >= 0) return 'min';
  return null;
}

export function metriqueDeSeuil(cle) {
  const key = String(cle || '');
  const cut = key.indexOf('_max') >= 0 && (key.indexOf('_min') < 0 || key.indexOf('_max') < key.indexOf('_min'))
    ? key.indexOf('_max')
    : key.indexOf('_min');
  const base = cut >= 0 ? key.slice(0, cut) : key;
  return SEUIL_METRIQUES[base] || null;
}

/**
 * Primitive « seuils » : applique les bornes numériques du cas aux mailles
 * réelles. Un seuil dont la métrique n'est pas mesurée est déclaré non
 * applicable avec son nom, jamais transformé en vrai/faux silencieux.
 */
export function primitiveSeuils(items, seuils) {
  const rows = Array.isArray(items) ? items : [];
  const entries = Object.entries(seuils && typeof seuils === 'object' ? seuils : {})
    .filter(([, value]) => Number.isFinite(Number(value)));
  const defs = [];
  const nonApplicables = [];
  for (const [cle, value] of entries) {
    const sens = directionSeuil(cle);
    const metrique = metriqueDeSeuil(cle);
    if (!sens || !metrique) {
      nonApplicables.push({
        cle,
        seuil: Number(value),
        raison: 'metrique_non_mesuree',
        non_mesure: true,
        source_manquante: sourceManquanteSeuil(cle),
        explication: 'Aucune mesure réelle de cette contrainte dans la simulation : elle ne pèse pas et la conformité n’est pas évaluée pour elle.',
      });
      continue;
    }
    defs.push({ cle, seuil: Number(value), sens, metrique });
  }
  const evaluated = rows.map((row) => {
    const evaluations = defs.map((def) => {
      const raw = def.metrique === 'score' ? row?.score : row?.metriques?.[def.metrique];
      const value = Number(raw);
      const measured = Number.isFinite(value);
      const conforme = measured && (def.sens === 'min' ? value >= def.seuil : value <= def.seuil);
      return { ...def, valeur: measured ? value : null, mesure: measured, conforme };
    });
    const measuredCount = evaluations.filter((entry) => entry.mesure).length;
    // Sans seuil mesurable, la conformité est null (non évaluée) et jamais un
    // faux « non conforme » ni un « 0 conforme » présenté comme une mesure.
    const conforme = defs.length === 0
      ? null
      : (measuredCount > 0 && evaluations.every((entry) => !entry.mesure || entry.conforme));
    return {
      ...row,
      seuils_evalues: evaluations,
      seuils_mesures: measuredCount,
      conforme,
    };
  });
  const evaluates = defs.length > 0;
  const conformes = evaluates ? evaluated.filter((row) => row.conforme === true).length : null;
  return {
    items: evaluated,
    resume: {
      testes: entries.length,
      appliques: defs.length,
      non_applicables: nonApplicables,
      statut: evaluates ? 'mesuree' : 'non_mesuree',
      conformes,
      ecartes: evaluates ? evaluated.length - conformes : null,
      jauge: evaluated.length,
    },
  };
}

/**
 * Primitive « agrégation par maille » : répartit des objets réels dans une
 * grille sur la bbox et cumule des métriques mesurées (compteurs, sommes,
 * moyennes). Les extracteurs sont fournis par le moteur, couche par couche.
 */
export function primitiveMaille(featuresParCouche, bbox, { colonnes = 6, lignes = 6, extracteurs = {} } = {}) {
  const [west, south, east, north] = Array.isArray(bbox) ? bbox.map(Number) : [];
  if (![west, south, east, north].every(Number.isFinite) || west >= east || south >= north) {
    return { ok: false, raison: 'bbox_invalide', cellules: [], horsBbox: {}, total: 0 };
  }
  const cols = Math.max(1, Math.min(12, Math.trunc(Number(colonnes) || 6)));
  const rowsN = Math.max(1, Math.min(12, Math.trunc(Number(lignes) || 6)));
  const dx = (east - west) / cols;
  const dy = (north - south) / rowsN;
  const cells = [];
  for (let row = 0; row < rowsN; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const w = west + col * dx;
      const s = south + row * dy;
      const e = w + dx;
      const n = s + dy;
      cells.push({
        id: `maille:${row}:${col}`,
        libelle: `Maille ${row + 1}-${col + 1}`,
        index: row * cols + col,
        bbox: [round(w, 5), round(s, 5), round(e, 5), round(n, 5)],
        lat: round((s + n) / 2, 5),
        lon: round((w + e) / 2, 5),
        metriques: {},
        couches: {},
        exemples: [],
        _sommes: {},
        _moyennes: {},
      });
    }
  }
  const horsBbox = {};
  const total = {};
  const layers = Object.keys(extracteurs || {});
  for (const layer of layers) {
    const list = Array.isArray(featuresParCouche?.[layer]) ? featuresParCouche[layer] : [];
    total[layer] = 0;
    horsBbox[layer] = 0;
    const extract = extracteurs[layer];
    for (const feature of list) {
      const agregat = feature && typeof feature === 'object' ? feature.__agregat : null;
      const compteBrut = Number(agregat?.compte);
      const compte = Number.isFinite(compteBrut) && compteBrut > 0 ? compteBrut : 1;
      total[layer] += compte;
      const point = pointDeFeature(feature);
      if (!point) { horsBbox[layer] += compte; continue; }
      if (point.lon < west || point.lon > east || point.lat < south || point.lat > north) {
        horsBbox[layer] += compte;
        continue;
      }
      const col = Math.min(cols - 1, Math.max(0, Math.floor((point.lon - west) / dx)));
      const row = Math.min(rowsN - 1, Math.max(0, Math.floor((point.lat - south) / dy)));
      const cell = cells[row * cols + col];
      cell.couches[layer] = (cell.couches[layer] || 0) + compte;
      const extracted = typeof extract === 'function' ? extract(feature) : null;
      if (!extracted) continue;
      for (const [key, value] of Object.entries(extracted.metriques || {})) {
        const number = Number(value);
        if (!Number.isFinite(number)) continue;
        cell.metriques[key] = (cell.metriques[key] || 0) + number;
      }
      for (const [key, value] of Object.entries(extracted.sommes || {})) {
        const number = Number(value);
        if (!Number.isFinite(number)) continue;
        cell._sommes[key] = (cell._sommes[key] || 0) + number;
      }
      for (const [key, value] of Object.entries(extracted.moyennes || {})) {
        const number = Number(value);
        if (!Number.isFinite(number)) continue;
        if (!cell._moyennes[key]) cell._moyennes[key] = { sum: 0, n: 0 };
        cell._moyennes[key].sum += number;
        cell._moyennes[key].n += 1;
      }
      const exemplesAgregat = Array.isArray(agregat?.exemples) ? agregat.exemples : null;
      if (exemplesAgregat) {
        for (const exemple of exemplesAgregat) {
          if (cell.exemples.length >= 3) break;
          cell.exemples.push(String(exemple));
        }
      } else if (cell.exemples.length < 3) {
        cell.exemples.push(String(feature?.title || feature?.properties?.nom || feature?.properties?.nom_complet || feature?.id || 'objet'));
      }
    }
  }
  for (const cell of cells) {
    for (const [key, value] of Object.entries(cell._sommes)) cell.metriques[key] = round(value, 2);
    for (const [key, entry] of Object.entries(cell._moyennes)) {
      cell.metriques[key] = entry.n > 0 ? round(entry.sum / entry.n, 2) : null;
    }
    if (cell.metriques.population && cell.metriques.etablissements != null) {
      cell.metriques.densite_pour_10000 = cell.metriques.population > 0
        ? round((cell.metriques.etablissements / cell.metriques.population) * 10000, 1)
        : 0;
    }
    delete cell._sommes;
    delete cell._moyennes;
    cell.total = Object.values(cell.couches).reduce((sum, n) => sum + n, 0);
  }
  return {
    ok: true,
    bbox: [west, south, east, north],
    colonnes: cols,
    lignes: rowsN,
    cellules: cells,
    total,
    horsBbox,
    totalFeatures: Object.values(total).reduce((sum, n) => sum + n, 0),
  };
}

/**
 * Primitive « isochrone / trajet » : classe des points réels dans des anneaux
 * de temps calculés par la matrice de trajet réelle (secondes → minutes) et
 * mesure le rayon atteint réellement par anneau.
 */
export function primitiveIsochrone({ points, matrix, seuilsMinutes = [] } = {}) {
  const list = Array.isArray(points) ? points : [];
  const durations = matrix?.durations;
  const distances = matrix?.distances;
  if (list.length < 2 || !Array.isArray(durations) || !Array.isArray(durations[0])) {
    return { ok: false, raison: 'matrice_trajet_invalide', points: [], anneaux: [] };
  }
  if (durations.length < list.length || durations[0].length < list.length) {
    return { ok: false, raison: 'matrice_trajet_incomplete', points: [], anneaux: [] };
  }
  const centre = { lat: Number(list[0].lat), lon: Number(list[0].lon), id: list[0].id ?? 'centre', libelle: list[0].libelle || 'Centre' };
  const seuils = [...new Set((Array.isArray(seuilsMinutes) ? seuilsMinutes : [])
    .map(Number).filter((n) => Number.isFinite(n) && n > 0))].sort((a, b) => a - b);
  const effective = seuils.length ? seuils : [15];
  const enriched = list.map((point, index) => {
    const lat = Number(point.lat);
    const lon = Number(point.lon);
    const seconds = index === 0 ? 0 : Number(durations[0][index]);
    const meters = index === 0 ? 0 : Number(distances?.[0]?.[index]);
    const minutes = Number.isFinite(seconds) ? round(seconds / 60, 1) : null;
    const distanceKm = Number.isFinite(meters) && meters >= 0
      ? round(meters / 1000, 2)
      : (Number.isFinite(lat) && Number.isFinite(lon) ? round(haversineKm(centre, { lat, lon }), 2) : null);
    const anneau = minutes == null ? null : (effective.find((seuil) => minutes <= seuil) ?? null);
    return {
      index,
      id: point.id ?? `point:${index}`,
      libelle: point.libelle || point.id || `Point ${index + 1}`,
      lat,
      lon,
      minutes,
      distance_km: distanceKm,
      anneau,
    };
  });
  const anneaux = effective.map((minutes, ringIndex) => {
    const reached = enriched.filter((point) => point.index > 0 && point.minutes != null && point.minutes <= minutes);
    const maxKm = reached.reduce((max, point) => Math.max(max, Number(point.distance_km) || 0), 0);
    return {
      index: ringIndex,
      minutes,
      rayon_km: round(maxKm, 2),
      points: reached.map((point) => point.id),
      nombre: reached.length,
    };
  });
  return {
    ok: true,
    centre,
    seuils_min: effective,
    anneaux,
    points: enriched.slice(1),
    methode: 'matrice_trajet_reelle',
  };
}

/** Primitive « graphe / réseau » : arcs réels par distance entre points. */
export function primitiveReseau(noeuds, { k = 2 } = {}) {
  const list = (Array.isArray(noeuds) ? noeuds : [])
    .map((node, index) => ({
      id: String(node?.id ?? `noeud:${index}`),
      libelle: String(node?.libelle || node?.id || `Nœud ${index + 1}`),
      lat: Number(node?.lat),
      lon: Number(node?.lon),
      valeur: Number.isFinite(Number(node?.valeur)) ? Number(node.valeur) : null,
    }))
    .filter((node) => Number.isFinite(node.lat) && Number.isFinite(node.lon));
  const n = list.length;
  const seen = new Set();
  const arcs = [];
  const maxK = Math.max(1, Math.min(3, Math.trunc(Number(k) || 2)));
  for (let i = 0; i < n; i += 1) {
    const neighbours = list
      .map((node, j) => ({ j, km: j === i ? Infinity : haversineKm(list[i], node) }))
      .filter((entry) => Number.isFinite(entry.km))
      .sort((a, b) => a.km - b.km)
      .slice(0, maxK);
    for (const { j, km } of neighbours) {
      const key = i < j ? `${i}-${j}` : `${j}-${i}`;
      if (seen.has(key)) continue;
      seen.add(key);
      arcs.push({
        id: `arc:${key}`,
        de: list[i].id,
        vers: list[j].id,
        de_index: i,
        vers_index: j,
        distance_km: round(km, 2),
      });
    }
  }
  const degree = new Map(list.map((node) => [node.id, 0]));
  const adjacency = new Map(list.map((node) => [node.id, []]));
  for (const arc of arcs) {
    degree.set(arc.de, (degree.get(arc.de) || 0) + 1);
    degree.set(arc.vers, (degree.get(arc.vers) || 0) + 1);
    adjacency.get(arc.de)?.push(arc.vers);
    adjacency.get(arc.vers)?.push(arc.de);
  }
  const seenNodes = new Set();
  const composantes = [];
  for (const node of list) {
    if (seenNodes.has(node.id)) continue;
    const stack = [node.id];
    const component = [];
    seenNodes.add(node.id);
    while (stack.length) {
      const current = stack.pop();
      component.push(current);
      for (const next of adjacency.get(current) || []) {
        if (seenNodes.has(next)) continue;
        seenNodes.add(next);
        stack.push(next);
      }
    }
    composantes.push(component);
  }
  const maxDegree = Math.max(1, ...[...degree.values()]);
  return {
    ok: true,
    noeuds: list.map((node) => ({
      ...node,
      degre: degree.get(node.id) || 0,
      centralite: round((degree.get(node.id) || 0) / maxDegree, 2),
    })),
    arcs,
    composantes: composantes.map((component) => ({ taille: component.length, noeuds: component })),
    densite: n > 1 ? round((2 * arcs.length) / (n * (n - 1)), 3) : 0,
  };
}

/**
 * Primitive « tournée » : ordre de passage par plus proche voisin sur la
 * matrice de trajet réelle (durée, puis distance), totaux et tronçons réels.
 */
export function primitiveTournee({ points, matrix } = {}) {
  const list = Array.isArray(points) ? points : [];
  const distances = matrix?.distances;
  const durations = matrix?.durations;
  const n = list.length;
  if (n < 2 || !Array.isArray(distances) || !Array.isArray(durations)
    || distances.length < n || durations.length < n) {
    return { ok: false, raison: 'matrice_trajet_invalide', arrets: [], legs: [] };
  }
  for (let i = 0; i < n; i += 1) {
    if (!Array.isArray(distances[i]) || !Array.isArray(durations[i]) || distances[i].length < n || durations[i].length < n) {
      return { ok: false, raison: 'matrice_trajet_incomplete', arrets: [], legs: [] };
    }
  }
  const visited = new Set([0]);
  const ordre = [0];
  while (ordre.length < n) {
    const current = ordre[ordre.length - 1];
    let best = null;
    for (let j = 0; j < n; j += 1) {
      if (visited.has(j)) continue;
      const duree = Number(durations[current][j]);
      const distance = Number(distances[current][j]);
      if (!Number.isFinite(duree) || !Number.isFinite(distance)) continue;
      if (!best || duree < best.duree || (duree === best.duree && distance < best.distance)) {
        best = { j, duree, distance };
      }
    }
    if (!best) return { ok: false, raison: 'matrice_trajet_discontinue', arrets: [], legs: [] };
    visited.add(best.j);
    ordre.push(best.j);
  }
  const legs = [];
  let distanceM = 0;
  let durationS = 0;
  for (let step = 1; step < ordre.length; step += 1) {
    const from = ordre[step - 1];
    const to = ordre[step];
    const distance = Number(distances[from][to]);
    const duree = Number(durations[from][to]);
    distanceM += distance;
    durationS += duree;
    legs.push({
      de: list[from].id ?? `point:${from}`,
      vers: list[to].id ?? `point:${to}`,
      de_index: from,
      vers_index: to,
      distance_m: round(distance, 0),
      duree_s: round(duree, 0),
    });
  }
  const arrets = ordre.map((index, order) => ({
    id: list[index].id ?? `point:${index}`,
    libelle: list[index].libelle || list[index].id || `Arrêt ${index + 1}`,
    lat: Number(list[index].lat),
    lon: Number(list[index].lon),
    ordre: order + 1,
    source_index: index,
  }));
  return {
    ok: true,
    ordre,
    arrets,
    legs,
    distance_m: round(distanceM, 0),
    duree_s: round(durationS, 0),
    distance_km: round(distanceM / 1000, 2),
    duree_min: round(durationS / 60, 1),
    methode: 'matrice_trajet_reelle',
  };
}
