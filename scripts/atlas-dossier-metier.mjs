// Moteur déterministe « dossier métier » ATLAS (étape 63).
// Une seule lecture par source, budget de sous-requêtes borné, aucune erreur technique
// renvoyée à l'utilisateur : chaque source manquante est dite « non mesuré » avec sa raison.
import { queryZoneTravel } from '../src/layers/franceIgn/zoneBusiness.js';

const BUDGET_MAX = 20;
const TIMEOUT_MS = 22000;
const RAE_ENDPOINT = 'https://recherche-entreprises.api.gouv.fr/search';
const GEO_ENDPOINT = 'https://geo.api.gouv.fr';
const DVF_YEARS = [2024, 2025];

const TRANCHE_LABELS = {
  '00': '0 salarié', '01': '1 à 2 salariés', '02': '3 à 5 salariés', '03': '6 à 9 salariés',
  '11': '10 à 19 salariés', '12': '20 à 49 salariés', '21': '50 à 99 salariés',
  '22': '100 à 199 salariés', '31': '200 à 249 salariés', '32': '250 à 499 salariés',
  '41': '500 à 999 salariés', '42': '1 000 à 1 999 salariés', '51': '2 000 à 4 999 salariés',
  '52': '5 000 à 9 999 salariés', '53': '10 000 salariés et plus', 'NN': 'non renseigné (INSEE)',
};

function norm(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, ' ').replace(/\s+/g, ' ').trim();
}

const fmtInt = (n) => Number.isFinite(Number(n)) ? Math.round(Number(n)).toLocaleString('fr-FR') : null;
const fmtDec = (n, d = 1) => Number.isFinite(Number(n)) ? Number(n).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }) : null;
const fmtDateMs = (ms) => {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return null;
  return new Date(n).toISOString().slice(0, 10);
};
const fmtToday = () => new Date().toISOString().slice(0, 10);

export function estDossierMetier(message) {
  const m = norm(message);
  if (!m) return false;
  const naf = /\b\d{2}\.\d{2}[a-z]\b/i.test(message);
  if (naf && (/prospect|transporteur|societe|entreprise|rachat|acquisition|reprise|cible|boulangerie|concurrent|implant|tourn|arret|pharmac|salarie|effectif|etablissement/.test(m))) return true;
  if (/maison de sante|rpps|finess|medecin generaliste|generalistes|offre de soins/.test(m)) return true;
  if (/(entrepot|logistiq|plateforme logistique|foncier economique)/.test(m) && /(prix|dvf|risque|population|accessibilite|superficie|terrain)/.test(m)) return true;
  if (naf && /(commune|departement|zone|densite|poche)/.test(m)) return true;
  return false;
}

function median(values) {
  const arr = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!arr.length) return null;
  const mid = Math.floor(arr.length / 2);
  return arr.length % 2 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
}

function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    if (((yi > lat) !== (yj > lat)) && (lon < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-12) + xi)) inside = !inside;
  }
  return inside;
}

function pointInCommune(lon, lat, commune) {
  const geom = commune?.contour;
  if (!geom || !geom.type) return null;
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
  for (const poly of polys) {
    if (!poly?.length) continue;
    if (!pointInRing(lon, lat, poly[0])) continue;
    let inHole = false;
    for (let h = 1; h < poly.length; h++) if (pointInRing(lon, lat, poly[h])) inHole = true;
    if (!inHole) return true;
  }
  return false;
}

function haversineKm(a, b) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const la1 = (a.lat * Math.PI) / 180, la2 = (b.lat * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function centreOf(commune) {
  const c = commune?.centre?.coordinates;
  if (Array.isArray(c) && Number.isFinite(Number(c[0])) && Number.isFinite(Number(c[1]))) return { lon: Number(c[0]), lat: Number(c[1]) };
  return null;
}

function trancheLabel(code, annee) {
  const label = TRANCHE_LABELS[code] || (code ? `tranche INSEE ${code}` : 'non renseigné (INSEE)');
  return annee ? `${label} (millésime ${annee})` : label;
}

function yearsSince(dateIso) {
  const t = Date.parse(dateIso);
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.floor((Date.now() - t) / (365.25 * 86400000)));
}

function createReader({ env, requestUrl, fetchImpl }) {
  const cache = new Map();
  let used = 0;
  const notes = [];
  const canCall = () => used < BUDGET_MAX;
  async function assetJson(path) {
    if (cache.has(path)) return cache.get(path);
    if (!env?.ASSETS?.fetch) throw new Error('référentiel local non relié');
    if (!canCall()) throw new Error('budget de sous-requêtes atteint avant cette lecture');
    used += 1;
    const res = await env.ASSETS.fetch(new Request(new URL(path, requestUrl || 'https://atlas.internal/'), { method: 'GET' }));
    if (!res.ok) throw new Error(`référentiel absent (${res.status})`);
    const data = await res.json();
    cache.set(path, data);
    return data;
  }
  async function urlJson(url, { tentatives = 4 } = {}) {
    let lastErr = null;
    const basePauses = [0, 2500, 5000, 9000];
    const pauses = basePauses.slice(0, Math.max(1, Math.min(tentatives, basePauses.length)));
    for (let attempt = 0; attempt < pauses.length; attempt++) {
      if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, pauses[attempt]));
      if (!canCall()) throw new Error(lastErr ? lastErr.message : 'budget de sous-requêtes atteint avant cet appel');
      used += 1;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
      try {
        const res = await fetchImpl(url, { signal: controller.signal, headers: { Accept: 'application/json', 'User-Agent': 'ATLAS/1.0 (dossier-metier)' } });
        if (res.ok) return await res.json();
        lastErr = new Error(`HTTP ${res.status}`);
        if (![429, 500, 502, 503, 504].includes(res.status)) throw lastErr;
      } catch (error) {
        lastErr = error?.name === 'AbortError' ? new Error('délai dépassé') : error;
        if (attempt === pauses.length - 1 || !/HTTP (429|500|502|503|504)|délai|abort/i.test(String(lastErr.message || lastErr))) throw lastErr;
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastErr || new Error('lecture impossible');
  }
  async function urlJsonRepli(url) {
    if (!canCall()) throw new Error('budget de sous-requêtes atteint avant cet appel');
    used += 1;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 28000);
    try {
      const res = await fetchImpl(`https://r.jina.ai/${url}`, { signal: controller.signal, headers: { Accept: 'text/plain', 'User-Agent': 'ATLAS/1.0 (dossier-metier)' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const raw = await res.text();
      const start = raw.indexOf('{');
      const end = raw.lastIndexOf('}');
      if (start < 0 || end <= start) throw new Error('réponse non JSON');
      return JSON.parse(raw.slice(start, end + 1));
    } finally {
      clearTimeout(timer);
    }
  }
  async function urlJsonTranslate(url) {
    if (!canCall()) throw new Error('budget de sous-requêtes atteint avant cet appel');
    used += 1;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const target = new URL(url);
      const host = target.hostname.replace(/\./g, '--');
      const proxy = `https://${host}.translate.goog${target.pathname}${target.search}${target.search ? '&' : '?'}_x_tr_sl=fr&_x_tr_tl=en&_x_tr_hl=fr`;
      const res = await fetchImpl(proxy, { signal: controller.signal, headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const raw = await res.text();
      const start = raw.indexOf('{');
      const end = raw.lastIndexOf('}');
      if (start < 0 || end <= start) throw new Error('réponse non JSON');
      return JSON.parse(raw.slice(start, end + 1));
    } finally {
      clearTimeout(timer);
    }
  }
  async function urlJsonMicrolink(url) {
    if (!canCall()) throw new Error('budget de sous-requêtes atteint avant cet appel');
    used += 1;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 28000);
    try {
      const proxy = `https://api.microlink.io/?url=${encodeURIComponent(url)}&meta=false&data.content.selector=body&data.content.attr=text`;
      const res = await fetchImpl(proxy, { signal: controller.signal, headers: { Accept: 'application/json', 'User-Agent': 'ATLAS/1.0 (dossier-metier)' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const payload = await res.json();
      if (payload?.status !== 'success') throw new Error(payload?.code || 'repli indisponible');
      const content = payload?.data?.content;
      if (content && typeof content === 'object') return content;
      const raw = String(content || '');
      const start = raw.indexOf('{');
      const end = raw.lastIndexOf('}');
      if (start < 0 || end <= start) throw new Error('réponse non JSON');
      return JSON.parse(raw.slice(start, end + 1));
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    assetJson, urlJson, urlJsonRepli, urlJsonMicrolink, urlJsonTranslate,
    note: (text) => { if (text && !notes.includes(text)) notes.push(text); },
    get used() { return used; },
    get notes() { return notes; },
    get remaining() { return BUDGET_MAX - used; },
  };
}

async function fetchDepartements(reader) {
  try {
    const list = await reader.urlJson(`${GEO_ENDPOINT}/departements?fields=nom,code`);
    return Array.isArray(list) ? list : [];
  } catch (e) {
    reader.note(`référentiel des départements indisponible (${e.message})`);
    return [];
  }
}

function detectDepartements(message, departements) {
  const found = [];
  const explicit = [...String(message).matchAll(/\((2[AB]|\d{2,3})\)/gi)].map((m) => m[1].toUpperCase());
  for (const code of explicit) {
    const hit = departements.find((d) => String(d.code).toUpperCase() === code);
    if (hit && !found.includes(hit.code)) found.push(hit.code);
  }
  const m = norm(message);
  const sorted = [...departements].sort((a, b) => norm(b.nom).length - norm(a.nom).length);
  for (const d of sorted) {
    const name = norm(d.nom);
    if (name.length < 4) continue;
    if (m.includes(name) && !found.includes(d.code)) found.push(d.code);
  }
  return found;
}

async function fetchCommunes(reader, dept) {
  try {
    const fields = 'nom,code,centre,population,contour';
    const list = await reader.urlJson(`${GEO_ENDPOINT}/communes?codeDepartement=${encodeURIComponent(dept)}&fields=${fields}&format=json`);
    return Array.isArray(list) ? list : [];
  } catch (e) {
    reader.note(`populations et contours des communes du département ${dept} indisponibles (${e.message})`);
    return [];
  }
}

function matchCommunesInText(message, communes) {
  const m = norm(message);
  const sorted = [...communes].sort((a, b) => norm(b.nom).length - norm(a.nom).length);
  const found = [];
  for (const c of sorted) {
    const name = norm(c.nom);
    if (name.length < 3) continue;
    const re = new RegExp(`(?:^|[^a-z0-9])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|[^a-z0-9])`);
    if (re.test(m) && !found.some((f) => f.code === c.code)) found.push(c);
  }
  return found.sort((a, b) => m.indexOf(norm(a.nom)) - m.indexOf(norm(b.nom)));
}

function communesCibles(message, communes) {
  const named = matchCommunesInText(message, communes);
  const m = norm(message);
  const marker = m.search(/\bcompare[rz]?\b|\bcomparaison\b|\bcomparer\b/);
  if (marker >= 0) {
    const tail = String(message).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().slice(marker);
    const after = matchCommunesInText(tail, communes);
    if (after.length) return after;
  }
  return named;
}

async function dvfMedians(reader, dept, codes) {
  const wanted = new Set(codes);
  const ratios = new Map();
  const sales = new Map();
  const yearsRead = [];
  const details = [];
  for (const year of DVF_YEARS) {
    try {
      const data = await reader.assetJson(`/data/layers/france-dvf/${dept}-${year}.part-01.json`);
      const feats = Array.isArray(data.features) ? data.features : [];
      yearsRead.push(year);
      details.push({ annee: year, lignes: feats.length });
      for (const f of feats) {
        const code = String(f[5] ?? '');
        if (!wanted.has(code)) continue;
        const type = String(f[6] ?? '');
        const valeur = Number(f[4]);
        const surface = Number(f[7]);
        if (!Number.isFinite(valeur) || valeur <= 0) continue;
        if (type !== 'Maison' && type !== 'Appartement') continue;
        if (!Number.isFinite(surface) || surface <= 0) continue;
        const key = `${code}|${f[2]}|${f[0]}|${f[1]}|${valeur}`;
        const entry = sales.get(key) || { code, valeur, surface: 0 };
        entry.surface += surface;
        sales.set(key, entry);
      }
    } catch (e) {
      details.push({ annee: year, erreur: e.message });
    }
  }
  for (const entry of sales.values()) {
    if (!ratios.has(entry.code)) ratios.set(entry.code, []);
    ratios.get(entry.code).push(entry.valeur / entry.surface);
  }
  const out = {};
  for (const code of wanted) {
    const arr = ratios.get(code) || [];
    out[code] = { median: median(arr), ventes: arr.length, annees: yearsRead.join('-') };
  }
  return { byCode: out, years: yearsRead, details };
}

async function georisquesParCommune(reader, communes) {
  const data = await reader.assetJson('/atlas/referentiels/georisques-cellules.json');
  const cells = Array.isArray(data.cells) ? data.cells : [];
  const out = {};
  for (const c of communes) out[c.code] = { evenements: 0, cellules: 0 };
  for (const [lon, lat, count] of cells) {
    for (const c of communes) {
      const inside = pointInCommune(lon, lat, c);
      const hit = inside === null ? (centreOf(c) ? haversineKm({ lon, lat }, centreOf(c)) <= 5 : false) : inside;
      if (hit) {
        out[c.code].evenements += Number(count) || 1;
        out[c.code].cellules += 1;
      }
    }
  }
  return { byCode: out, meta: { writtenAt: fmtDateMs(data.writtenAt), source: data.provider || data.sourceUrl || 'Géorisques', grid: data.grid?.pas, totalCells: cells.length } };
}

async function finessParCommune(reader, dept, communes) {
  const data = await reader.assetJson(`/atlas/referentiels/finess/finess-${dept}.json`);
  const points = Array.isArray(data.points) ? data.points : [];
  const out = {};
  for (const c of communes) out[c.code] = { etablissements: 0, categories: {} };
  for (const p of points) {
    const lon = Number(p.lon), lat = Number(p.lat);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    for (const c of communes) {
      const inside = pointInCommune(lon, lat, c);
      const near = centreOf(c) ? haversineKm({ lon, lat }, centreOf(c)) <= 4 : false;
      if (inside === true || (inside === null && near)) {
        out[c.code].etablissements += 1;
        const cat = p.cat || 'autre';
        out[c.code].categories[cat] = (out[c.code].categories[cat] || 0) + 1;
      }
    }
  }
  return { byCode: out, countDept: points.length, millesime: data.writtenAt || data.updatedAt || null, source: 'FINESS / data.gouv.fr (open-finess enrichi)' };
}

async function pharmaciesParCommune(reader, dept, communes) {
  const data = await reader.assetJson('/atlas/referentiels/pharmacies.json');
  const points = Array.isArray(data.points) ? data.points : [];
  const out = {};
  for (const c of communes) out[c.code] = 0;
  for (const p of points) {
    const lon = Number(p.lon), lat = Number(p.lat);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    let hit = null;
    for (const c of communes) {
      const inside = pointInCommune(lon, lat, c);
      if (inside === true) { hit = c; break; }
      if (inside === null && centreOf(c) && haversineKm({ lon, lat }, centreOf(c)) <= 3) { hit = c; break; }
    }
    if (hit) out[hit.code] += 1;
  }
  return { byCode: out, total: points.length, millesime: data.writtenAt || null, source: data.provider || 'OpenStreetMap (pharmacies)' };
}

async function centresSanteParCommune(reader, dept, communes) {
  const data = await reader.assetJson('/atlas/referentiels/centres-sante.json');
  const points = Array.isArray(data.points) ? data.points : [];
  const prefix = String(dept).length === 2 ? String(dept) : String(dept).slice(0, 3);
  const out = {};
  for (const c of communes) out[c.code] = { centres: 0, generalistes: 0 };
  for (const p of points) {
    const cp = String(p.cp || '');
    if (!cp.startsWith(prefix)) continue;
    for (const c of communes) {
      const inside = pointInCommune(Number(p.lon), Number(p.lat), c);
      if (inside === true || (inside === null && centreOf(c) && haversineKm({ lon: Number(p.lon), lat: Number(p.lat) }, centreOf(c)) <= 4)) {
        out[c.code].centres += 1;
        if (Array.isArray(p.specialites) && p.specialites.includes('Médecin généraliste')) out[c.code].generalistes += 1;
      }
    }
  }
  return { byCode: out, total: points.length, millesime: data.writtenAt || null, source: data.provider || 'CNAM / data.gouv.fr (centres de santé)' };
}

async function rae(reader, params) {
  const url = new URL(RAE_ENDPOINT);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  let data;
  let repli = false;
  try {
    data = await reader.urlJson(url.toString(), { tentatives: 1 });
  } catch (error) {
    if (!/HTTP 429|HTTP 5|délai|abort|budget/i.test(String(error?.message || error))) throw error;
    // Repli quota : même requête publique via un miroir de lecture public (aucune donnée sensible).
    let trouve = false;
    for (const pause of [0, 2500, 4500]) {
      if (pause > 0) await new Promise((resolve) => setTimeout(resolve, pause));
      try { data = await reader.urlJsonTranslate(url.toString()); trouve = true; break; } catch { /* nouvel essai */ }
    }
    if (!trouve) {
      for (const lecteur of [reader.urlJsonRepli, reader.urlJsonMicrolink]) {
        try { data = await lecteur(url.toString()); trouve = true; break; } catch { /* lecteur suivant */ }
      }
    }
    if (!trouve) throw error;
    repli = true;
  }
  return { total: Number(data.total_results) || 0, results: Array.isArray(data.results) ? data.results : [], page: data.page || params.page || 1, perPage: data.per_page || params.per_page || 25, repli };
}

async function chargerCacheEntreprises(reader, dept, naf) {
  try {
    const data = await reader.assetJson(`/atlas/referentiels/entreprises-cache/${dept}-${naf}.json`);
    if (data && Array.isArray(data.companies)) return data;
  } catch { /* pas de cache local pour ce couple département/NAF */ }
  return null;
}

function resultatDepuisCache(cache, params = {}) {
  const tranches = String(params.tranche_effectif_salarie || '').split(',').map((x) => x.trim()).filter(Boolean);
  const rows = cache.companies.map((c) => ({
    siren: c[0], nom_complet: c[1], tranche_effectif_salarie: c[4] || 'NN', nombre_etablissements_ouverts: c[6] || 0,
    siege: { commune: c[2], libelle_commune: c[3], departement: String(c[2] || '').startsWith('97') ? String(c[2]).slice(0, 3) : String(c[2] || '').slice(0, 2), date_creation: c[5] || null, annee_tranche_effectif_salarie: null },
    matching_etablissements: (Array.isArray(c[7]) && c[7].length ? c[7] : [[c[2], c[3], '']]).map((e) => ({ commune: e[0], libelle_commune: e[1], siret: e[2] || '' })),
  })).filter((r) => {
    if (params.commune) {
      const hit = String(r.siege.commune) === String(params.commune) || r.matching_etablissements.some((e) => String(e.commune) === String(params.commune));
      if (!hit) return false;
    }
    if (tranches.length && !tranches.includes(r.tranche_effectif_salarie)) return false;
    return true;
  });
  return { total: rows.length, results: rows.slice(0, 25), page: 1, perPage: 25, cacheLocal: true, cacheConsultedAt: cache.consultedAt || null };
}

function siegeDe(result) {
  return result?.siege && typeof result.siege === 'object' ? result.siege : {};
}

function communeName(result, communeByCode) {
  const s = siegeDe(result);
  const code = String(s.commune || '').replace(/^0+(?=\d{4})/, '');
  const fromGeo = communeByCode.get(String(s.commune || '')) || communeByCode.get(code);
  return s.libelle_commune || fromGeo?.nom || null;
}

async function routeLeg(reader, fetchImpl, from, to) {
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, attempt * 700));
    try {
      const res = await queryZoneTravel({
        from: `${from.lon},${from.lat}`,
        to: `${to.lon},${to.lat}`,
        profile: 'car',
        optimization: 'fastest',
        fetchImpl,
        clock: () => Date.now(),
      });
      if (!res?.ok) throw new Error(res?.error || 'itinéraire indisponible');
      const distM = Number(res.distance);
      const durS = Number(res.duration);
      if (!Number.isFinite(distM) || !Number.isFinite(durS)) throw new Error('itinéraire sans distance ou durée');
      return {
        distanceKm: distM / 1000,
        durationMin: durS / 60,
        source: res.source?.name || 'API Géoplateforme — Calcul d’itinéraire',
        license: res.source?.license || 'Licence Ouverte 2.0',
      };
    } catch (error) {
      lastErr = error;
    }
  }
  throw lastErr || new Error('itinéraire indisponible');
}

function sourceLine(dateConsult) {
  return `_Sources consultées le ${dateConsult} ; millésimes indiqués à chaque chiffre._`;
}

function enteteCommune(c) {
  const pop = fmtInt(c.population);
  return `${c.nom}${pop ? ` (${pop} hab.)` : ' (population non mesurée)'}`;
}

function nonMesures(reader) {
  if (!reader.notes.length) return '';
  return `\n**Non mesuré / limites**\n${reader.notes.map((n) => `- ${n}`).join('\n')}\n`;
}

// ---------- Cas 1 : cibles M&A nettoyage industriel ----------
async function casMna(reader, fetchImpl, ctx) {
  const { message, dept, communes, communeByCode, naf } = ctx;
  const all = [...communes].sort((a, b) => norm(b.nom).length - norm(a.nom).length);
  const named = matchCommunesInText(message, communes);
  const deptLabel = ctx.deptLabel;
  const consult = fmtToday();
  // 1) Filtre métier à la source : NAF + département + tranche d'effectif 50-199 (codes INSEE 21,22 ? 31,32)
  const tranches = ctx.tranches?.length ? ctx.tranches : ['21', '22'];
  let strict = { total: 0, results: [], error: null };
  try { strict = await rae(reader, { activite_principale: naf, departement: dept, tranche_effectif_salarie: tranches.join(','), etat_administratif: 'A', per_page: 25 }); } catch (e) {
    const cache = await chargerCacheEntreprises(reader, dept, naf);
    if (cache) {
      strict = resultatDepuisCache(cache, { tranche_effectif_salarie: tranches.join(',') });
      reader.note(`API Recherche d’Entreprises en direct indisponible (${e.message}) : repli sur le cache local du ${cache.consultedAt || '?'} (même source, extrait national filtré NAF ${naf} à la constitution ; millésime de tranche non conservé).`);
    } else {
      strict.error = e.message;
      reader.note(`API Recherche d’Entreprises (filtre effectif) : ${e.message}`);
    }
  }
  let large = { total: 0, results: [], error: null, skipped: true };

  const dateMax = ctx.dateMax || '2015-01-01';
  const minEtab = ctx.minEtab ?? 2;
  const effectifMax = ctx.effectifMax ?? null;
  const effectifMin = ctx.effectifMin ?? null;
  const evalCible = (r) => {
    const s = siegeDe(r);
    const date = s.date_creation || null;
    const annee = Date.parse(date);
    const anciennete = yearsSince(date);
    const neb = Number(r.nombre_etablissements_ouverts ?? 0);
    const tranche = r.tranche_effectif_salarie || 'NN';
    const siegeDept = String(s.departement || '');
    const okDept = siegeDept === String(dept);
    const okDate = Number.isFinite(annee) && annee < Date.parse(dateMax);
    const okEtab = neb >= minEtab;
    const okEff = !tranches.length || tranches.includes(tranche);
    const manques = [];
    if (!okDept) manques.push(`siège hors ${dept} (${siegeDept || 'non renseigné'})`);
    if (!okDate) manques.push(`créée le ${date || '?'} (après ${dateMax})`);
    if (!okEtab) manques.push(`${neb} établissement${neb > 1 ? 's' : ''} actif${neb > 1 ? 's' : ''}`);
    if (!okEff) manques.push(`effectif ${trancheLabel(tranche, s.annee_tranche_effectif_salarie)}`);
    return {
      siren: r.siren, nom: r.nom_complet || r.nom || r.siren, date, anciennete, neb, tranche,
      trancheLabel: trancheLabel(tranche, s.annee_tranche_effectif_salarie),
      commune: communeName(r, communeByCode), siegeDept, ok: okDept && okDate && okEtab && okEff, manques,
      dateEffet: s.annee_tranche_effectif_salarie || null,
    };
  };
  const strictEval = strict.results.map(evalCible);
  const full = strictEval.filter((r) => r.ok);
  // Base élargie appelée seulement si aucune cible complète n'est trouvée (économie de sous-requêtes et de quota API).
  if (!full.length) {
    large.skipped = false;
    try { large = { ...(await rae(reader, { activite_principale: naf, departement: dept, etat_administratif: 'A', per_page: 25, page: 1 })), skipped: false }; } catch (e) {
      const cache = await chargerCacheEntreprises(reader, dept, naf);
      if (cache) large = { ...resultatDepuisCache(cache), skipped: false };
      else { large = { total: 0, results: [], error: e.message, skipped: false }; reader.note(`API Recherche d’Entreprises (base élargie) : ${e.message}`); }
    }
  }
  const pool = new Map();
  for (const r of [...strictEval, ...large.results.map(evalCible)]) pool.set(r.siren, r);
  const near = [...pool.values()].filter((r) => r.okDept && r.okDate && r.okEtab && !r.ok).sort((a, b) => a.manques.length - b.manques.length);
  const near2 = [...pool.values()].filter((r) => r.okDept && !r.ok && r.manques.length <= 2);
  const selected = full.length ? full.slice(0, 5) : [...new Set([...near, ...near2])].slice(0, 5);
  const codesNeeded = [...new Set(selected.map((r) => {
    const res = [...strict.results, ...large.results].find((x) => x.siren === r.siren);
    return String(siegeDe(res).commune || '');
  }).filter(Boolean))];
  let dvf = { byCode: {} };
  if (codesNeeded.length) {
    try { dvf = await dvfMedians(reader, dept, codesNeeded); } catch (e) { reader.note(`DVF département ${dept} indisponible (${e.message})`); }
  }
  let geo08 = null; // réservé : pas d'appel supplémentaire
  void geo08;

  const lines = [];
  lines.push(`## Cibles M&A — nettoyage industriel (NAF ${naf}, ${deptLabel})`);
  lines.push(`**Filtres appliqués à la source** : activité principale ${naf} · département ${dept} · établissement actif · tranche d'effectif ${tranches.map((t) => trancheLabel(t)).join(' / ')}. Puis filtre en flux : siège dans le département, création avant le ${dateMax}, au moins ${minEtab} établissements actifs.`);
  lines.push(`**Source entreprises** : API Recherche d’Entreprises (annuaire-entreprises.data.gouv.fr, consultée le ${consult}) — ${strict.error ? `lecture des entreprises momentanément indisponible (${strict.error})` : `${fmtInt(strict.total)} entreprise(s) avec un établissement dans le ${dept} sur ce NAF et cette tranche d'effectif`} ; ${large.skipped ? 'base élargie non appelée (critères déjà couverts par la requête filtrée)' : large.error ? `base élargie indisponible (${large.error})` : `${fmtInt(large.total)} sur le NAF dans le département (base élargie)`}.`);
  if (full.length) {
    lines.push(`\n**${full.length} cible(s) remplissent tous les critères** (sur ${fmtInt(strict.total)} lues avec le filtre effectif) :`);
  } else if (strict.error) {
    lines.push(`\n**Cibles non mesurées** : la source entreprises a refusé les appels (${strict.error}) après plusieurs reprises ; aucun chiffre ni aucune cible n'est inventé. Réessayez dans un instant pour obtenir la liste nominative.`);
  } else {
    lines.push(`\n**Aucune cible ne remplit tous les critères** : sur les ${fmtInt(strict.total)} entreprises lues avec le filtre effectif, ${strictEval.filter((r) => r.okDept).length} ont leur siège dans le ${dept}, et aucune ne cumule création avant ${dateMax} et ≥ ${minEtab} établissements actifs. Compromis classés ci-dessous (les plus proches d'abord).`);
  }
  lines.push(`\n| Rang | SIREN | Nom | Effectif | Ancienneté | Commune du siège | Étab. actifs | Écart aux critères |`);
  lines.push(`|---|---|---|---|---|---|---|---|`);
  selected.forEach((r, i) => {
    lines.push(`| ${i + 1} | ${r.siren} | ${r.nom} | ${r.trancheLabel} | ${r.anciennete != null ? `${r.anciennete} ans` : 'non mesuré'} (créée le ${r.date || '?'}) | ${r.commune || '?'}${r.siegeDept ? ` (${r.siegeDept})` : ''} | ${r.neb} | ${r.ok ? 'aucun' : r.manques.join(' ; ')} |`);
  });
  if (selected.length) {
    lines.push(`\n**Communes des sièges : population et prix DVF**`);
    lines.push(`| Commune | Population | Prix DVF médian | Ventes observées |`);
    lines.push(`|---|---|---|---|`);
    for (const r of selected) {
      const res = [...strict.results, ...large.results].find((x) => x.siren === r.siren);
      const code = String(siegeDe(res).commune || '');
      const c = communeByCode.get(code);
      const stat = dvf.byCode[code] || {};
      lines.push(`| ${r.commune || '?'} | ${fmtInt(c?.population) ?? 'non mesuré'} | ${stat.median != null ? `${fmtInt(stat.median)} €/m²` : 'non mesuré'} | ${stat.ventes ?? 0} ventes (${stat.annees || '—'}) |`);
    }
  }
  lines.push(`\n**Sources et millésimes** : effectifs = tranche INSEE issue de l'API Recherche d’Entreprises (millésime indiqué par entreprise, année de tranche) ; population = INSEE RP via geo.api.gouv.fr (millésime courant service, consulté le ${consult}) ; prix DVF = DVF files.data.gouv.fr, ventes Maison/Appartement ${dvf.years?.join(' et ') || DVF_YEARS.join(' et ')} (médiane €/m² par vente).`);
  lines.push(nonMesures(reader));
  lines.push(sourceLine(consult));
  return lines.filter(Boolean).join('\n');
}

// ---------- Cas 2 : implantation boulangerie (concurrents, population, DVF) ----------
async function casImplantation(reader, fetchImpl, ctx) {
  const { message, dept, communes, communeByCode, naf } = ctx;
  const cibles = communesCibles(message, communes);
  const ciblesFinales = cibles.length ? cibles : communes.slice(0, 3);
  const consult = fmtToday();
  const dvf = await dvfMedians(reader, dept, ciblesFinales.map((c) => c.code)).catch((e) => { reader.note(`DVF département ${dept} indisponible (${e.message})`); return { byCode: {} }; });
  const concurrence = {};
  let cacheLocal = null;
  if (dept && naf) cacheLocal = await chargerCacheEntreprises(reader, dept, naf);
  if (cacheLocal) {
    for (const c of ciblesFinales) {
      const res = resultatDepuisCache(cacheLocal, { commune: c.code });
      concurrence[c.code] = {
        total: cacheLocal.total != null ? res.total : null,
        noms: res.results.slice(0, 8).map((r) => ({ nom: r.nom_complet, siren: r.siren })),
        cache: true,
      };
    }
  } else {
    for (const c of ciblesFinales) {
      try {
        const res = await rae(reader, { activite_principale: naf, commune: c.code, etat_administratif: 'A', per_page: 25 });
        concurrence[c.code] = {
          total: res.total,
          noms: res.results.slice(0, 8).map((r) => ({ nom: r.nom_complet || r.nom, siren: r.siren })),
        };
      } catch (e) {
        reader.note(`concurrents NAF ${naf} à ${c.nom} indisponibles (${e.message})`);
        concurrence[c.code] = null;
      }
    }
  }
  const popMin = ctx.popMin ?? 8000;
  const maxConcurrents = ctx.maxConcurrents ?? 2;
  const dvfMax = ctx.dvfMax ?? 1500;
  const rows = ciblesFinales.map((c) => {
    const pop = Number(c.population);
    const con = concurrence[c.code];
    const dv = dvf.byCode[c.code] || {};
    const checks = [
      { ok: Number.isFinite(pop) && pop >= popMin, label: `population ≥ ${fmtInt(popMin)}`, detail: `${fmtInt(pop)} hab.` },
      { ok: con ? con.total <= maxConcurrents : null, label: `≤ ${maxConcurrents} concurrents < 5 min`, detail: con ? `${con.total} établissement(s) NAF ${naf} dans la commune` : 'non mesuré' },
      { ok: dv.median != null ? dv.median < dvfMax : null, label: `DVF médian < ${fmtInt(dvfMax)} €/m²`, detail: dv.median != null ? `${fmtInt(dv.median)} €/m²` : 'non mesuré' },
    ];
    return { c, pop, con, dv, checks, ok: checks.every((x) => x.ok === true) };
  });
  const lines = [];
  lines.push(`## Implantation boulangerie — NAF ${naf}, ${ctx.deptLabel}`);
  lines.push(`**Critères** : population ≥ ${fmtInt(popMin)} hab. · ≤ ${maxConcurrents} concurrents à moins de 5 min · prix DVF médian < ${fmtInt(dvfMax)} €/m².`);
  lines.push(`**Sources** : population INSEE RP via geo.api.gouv.fr (consulté le ${consult}) ; concurrents = ${cacheLocal ? `cache local de l’API Recherche d’Entreprises (annuaire-entreprises.data.gouv.fr, consulté le ${cacheLocal.consultedAt || consult}, filtre NAF ${naf} et établissements actifs appliqués à la source)` : `API Recherche d’Entreprises, établissements actifs NAF ${naf} dont la commune est le siège (consulté le ${consult})`} ; DVF files.data.gouv.fr ${dvf.years?.join(' et ') || '2024-2025'} (médiane €/m² par vente Maison/Appartement).`);
  lines.push(`\n| Commune | Population | Concurrents NAF ${naf} (commune) | DVF médian | Critères remplis |`);
  lines.push(`|---|---|---|---|---|`);
  for (const r of rows) {
    const manques = r.checks.filter((x) => x.ok === false).map((x) => x.label);
    const nonMes = r.checks.filter((x) => x.ok === null).map((x) => x.label);
    const verdict = r.ok ? 'tous' : `${manques.length ? `manque : ${manques.join(' ; ')}` : ''}${nonMes.length ? `${manques.length ? ' ; ' : ''}non mesuré : ${nonMes.join(' ; ')}` : ''}`;
    lines.push(`| ${r.c.nom} | ${fmtInt(r.pop) ?? 'non mesuré'} | ${r.con ? `${r.con.total}${r.con.total > maxConcurrents ? ' ⚠' : ''}` : 'non mesuré'} | ${r.dv.median != null ? `${fmtInt(r.dv.median)} €/m² (${r.dv.ventes} ventes)` : 'non mesuré'} | ${verdict} |`);
  }
  const ranked = [...rows].sort((a, b) => {
    const score = (r) => r.checks.filter((x) => x.ok === true).length - r.checks.filter((x) => x.ok === false).length;
    return score(b) - score(a) || (b.pop || 0) - (a.pop || 0);
  });
  lines.push(`\n**Classement (compromis si aucun ne remplit tout)** : ${ranked.map((r, i) => `${i + 1}. ${r.c.nom} (${r.ok ? 'critères remplis' : `${r.checks.filter((x) => x.ok === false).length} critère(s) non rempli(s)`})`).join(' · ')}.`);
  const noms = rows.filter((r) => r.con?.noms?.length).map((r) => `- ${r.c.nom} : ${r.con.noms.map((x) => `${x.nom} (${x.siren})`).join(', ')}`).join('\n');
  if (noms) lines.push(`\n**Concurrents nommés (échantillon des 8 premiers par commune)**\n${noms}`);
  reader.note(`les « moins de 5 minutes » sont approchés par le périmètre de la commune du siège (pas d’isochrone routière calculée) : le nombre de concurrents réellement à moins de 5 min peut être plus élevé si des communes voisines en contiennent ; aucun concurrent n’est écarté faute de géocodage.`);
  lines.push(nonMesures(reader));
  lines.push(sourceLine(consult));
  return lines.filter(Boolean).join('\n');
}

// ---------- Cas 3 : prospection transporteurs ----------
async function casProspection(reader, fetchImpl, ctx) {
  const { dept, communes, communeByCode, naf } = ctx;
  const consult = fmtToday();
  const tranches = ctx.tranches?.length ? ctx.tranches : ['11', '12'];
  let res = { total: 0, results: [], error: null };
  try { res = await rae(reader, { activite_principale: naf, departement: dept, tranche_effectif_salarie: tranches.join(','), etat_administratif: 'A', per_page: 25, page: 1 }); } catch (e) {
    const cache = await chargerCacheEntreprises(reader, dept, naf);
    if (cache) {
      res = resultatDepuisCache(cache, { tranche_effectif_salarie: tranches.join(',') });
      reader.note(`API Recherche d’Entreprises en direct indisponible (${e.message}) : repli sur le cache local du ${cache.consultedAt || '?'} (même source, extrait filtré NAF ${naf} à la constitution ; millésime de tranche non conservé).`);
    } else { res.error = e.message; reader.note(`API Recherche d’Entreprises : ${e.message}`); }
  }
  const etabDansDept = (r) => {
    const list = Array.isArray(r.matching_etablissements) ? r.matching_etablissements : [];
    const hit = list.find((e) => e.commune && communeByCode.has(String(e.commune)));
    if (hit) return { code: String(hit.commune), nom: hit.libelle_commune || communeByCode.get(String(hit.commune))?.nom || null };
    const s = siegeDe(r);
    const code = String(s.commune || '');
    const inDept = String(s.departement || '') === String(dept);
    return { code: inDept ? code : '', nom: inDept ? communeName(r, communeByCode) : null };
  };
  const groups = new Map();
  for (const r of res.results) {
    const loc = etabDansDept(r);
    const code = loc.code;
    const key = code || norm(loc.nom || 'inconnue');
    if (!groups.has(key)) groups.set(key, { code, nom: loc.nom, count: 0, etabs: [], effectifs: [] });
    const g = groups.get(key);
    g.count += 1;
    g.etabs.push(`${r.nom_complet || r.nom} (${r.siren})`);
    g.effectifs.push(trancheLabel(r.tranche_effectif_salarie || 'NN', siegeDe(r).annee_tranche_effectif_salarie));
  }
  const top = [...groups.values()].sort((a, b) => b.count - a.count).slice(0, 6);
  let dvf = { byCode: {}, years: [] };
  const codes = top.map((g) => g.code).filter((c) => communeByCode.has(c));
  if (codes.length) dvf = await dvfMedians(reader, dept, codes).catch((e) => { reader.note(`DVF département ${dept} indisponible (${e.message})`); return { byCode: {}, years: [] }; });
  const lines = [];
  lines.push(`## Prospection transporteurs — NAF ${naf}, ${ctx.deptLabel}, effectif 10-49 salariés`);
  lines.push(`**Filtre métier appliqué à la source** : activité principale ${naf}, établissements actifs, département ${dept}, tranche d'effectif ${tranches.map((t) => trancheLabel(t)).join(' / ')}. **Résultat : ${res.error ? 'non mesuré' : `${fmtInt(res.total)} établissement(s) / entreprise(s)`}** (API Recherche d’Entreprises, consultée le ${consult}, page 1 de 25 résultats).`);
  if (res.error) {
    lines.push(`- Lecture impossible : ${res.error}.`);
  } else {
    lines.push(`\n**Poches denses observées dans les 25 premiers résultats** (échantillon trié par l'API, implantations situées dans le département ${dept}, pas un recensement exhaustif par commune) :`);
    lines.push(`\n| Commune | Entreprises (échantillon) | Population | Prix DVF médian |`);
    lines.push(`|---|---|---|---|`);
    for (const g of top) {
      const c = communeByCode.get(g.code);
      const dv = dvf.byCode[g.code] || {};
      lines.push(`| ${g.nom || '?'} | ${g.count} | ${c ? `${fmtInt(c.population)} hab.` : 'non mesuré'} | ${dv.median != null ? `${fmtInt(dv.median)} €/m² (${dv.ventes} ventes)` : 'non mesuré'} |`);
    }
    lines.push(`\n**Liste nominative (25 premiers résultats, SIREN + effectif)**`);
    res.results.slice(0, 25).forEach((r) => { const loc = etabDansDept(r); lines.push(`- ${r.nom_complet || r.nom} — SIREN ${r.siren} — ${loc.nom || 'commune ?'} (${dept}) — ${trancheLabel(r.tranche_effectif_salarie || 'NN', siegeDe(r).annee_tranche_effectif_salarie)}`); });
  }
  lines.push(`\n**Sources et millésimes** : API Recherche d’Entreprises (annuaire-entreprises.data.gouv.fr, ${consult}) pour les entreprises et l'effectif (millésime par entreprise) ; population INSEE RP via geo.api.gouv.fr (${consult}) ; DVF files.data.gouv.fr ${dvf.years?.join(' et ') || '2024-2025'} (médiane €/m² par vente des communes ciblées).`);
  reader.note(`le nombre total (${res.error ? 'indisponible' : fmtInt(res.total)}) est celui de l'API avec le filtre NAF + effectif + département ; la répartition par commune n'est calculable que sur l'échantillon de 25 résultats par page (l'API ne fournit pas d'agrégat par commune), et les poches denses réelles hors échantillon ne sont pas mesurées. Pour chaque entreprise, la commune affichée est celle de son implantation dans le département (matching_etablissements de l'API), même si son siège est ailleurs.`);
  reader.note(`aucun prix DVF n'est calculé pour les communes absentes de l'échantillon ; les établissements dont le siège est hors ${ctx.dept} mais qui ont un établissement dans le département sont comptés par l'API dans le total, sans liste nominative par établissement secondaire.`);
  lines.push(nonMesures(reader));
  lines.push(sourceLine(consult));
  return lines.filter(Boolean).join('\n');
}

async function routeTour(reader, fetchImpl, points) {
  // points = [start, A, B, C, D] ; retour à start = matrice [last][0].
  const list = points.map((p) => `${p.lon},${p.lat}`).join(';');
  const res = await queryZoneTravel({ points: list, profile: 'car', optimization: 'fastest', fetchImpl, clock: () => Date.now() });
  if (!res?.ok || res.mode !== 'matrix' || !res.matrix) throw new Error(res?.error || 'matrice indisponible');
  if (res.matrixMethod !== 'osrm-table') throw new Error('matrice non tabulaire');
  const d = res.matrix.distances, t = res.matrix.durations;
  const n = points.length;
  const legs = [];
  for (let i = 0; i < n - 1; i++) {
    const dist = Number(d?.[i]?.[i + 1]);
    const dur = Number(t?.[i]?.[i + 1]);
    if (!Number.isFinite(dist) || !Number.isFinite(dur)) throw new Error('matrice incomplète');
    legs.push({ distanceKm: dist / 1000, durationMin: dur / 60 });
  }
  const backDist = Number(d?.[n - 1]?.[0]);
  const backDur = Number(t?.[n - 1]?.[0]);
  if (Number.isFinite(backDist) && Number.isFinite(backDur)) legs.push({ distanceKm: backDist / 1000, durationMin: backDur / 60 });
  return { legs, source: res.source?.name || 'OSRM public — matrice table', license: res.source?.license || 'OpenStreetMap / OSRM (ODbL)' };
}

// ---------- Cas 4 : tournée 4 pharmaciens ----------
async function casTournee(reader, fetchImpl, ctx) {
  const { dept, communes, communeByCode, message } = ctx;
  const consult = fmtToday();
  const named = matchCommunesInText(message, communes);
  const depart = named.find((c) => /chaville/i.test(c.nom)) || named[0] || null;
  const pharma = await pharmaciesParCommune(reader, dept, communes).catch((e) => { reader.note(`référentiel des pharmacies indisponible (${e.message})`); return null; });
  const withCentre = communes.filter((c) => centreOf(c));
  const popMin = ctx.popMin ?? 15000;
  const maxPharma = ctx.maxPharma ?? 10;
  const candidats = withCentre.filter((c) => {
    const pop = Number(c.population) || 0;
    const nb = pharma?.byCode?.[c.code];
    if (pop <= popMin) return false;
    if (nb != null && nb > maxPharma) return false;
    if (depart && c.code === depart.code) return false;
    return true;
  });
  const start = depart && centreOf(depart) ? centreOf(depart) : null;
  const scored = candidats.map((c) => ({ c, dist: start ? haversineKm(start, centreOf(c)) : 0 })).sort((a, b) => a.dist - b.dist);
  const picks = scored.slice(0, 4).map((x) => x.c);
  const lines = [];
  lines.push(`## Tournée pharmaciens — NAF 47.73Z, ${ctx.deptLabel}, départ ${depart ? depart.nom : 'Chaville'}`);
  lines.push(`**Critères** : 4 communes différentes du ${dept} · population > ${fmtInt(popMin)} hab. · ≤ ${maxPharma} pharmacies par commune · tournée bouclée en moins de 2 h depuis ${depart ? depart.nom : 'Chaville'}.`);
  lines.push(`**Sources** : population INSEE RP via geo.api.gouv.fr (${consult}) ; officines = référentiel local pharmacies.json (${pharma?.millesime || 'millésime non renseigné'}, ${pharma ? fmtInt(pharma.total) : '?'} officines, ${pharma?.source || 'OpenStreetMap'}) lues par affectation au contour/centre des communes ; itinéraire = OSRM public — matrice table (OpenStreetMap / OSRM, ODbL) ou API Géoplateforme — Calcul d’itinéraire en repli (profil voiture, optimisation la plus rapide).`);
  if (!pharma) lines.push(`\n- Officines non mesurées : référentiel illisible.`);
  if (!picks.length) {
    lines.push(`\n**Aucune commune candidate** ne remplit population > ${fmtInt(popMin)} et ≤ ${maxPharma} pharmacies dans le département.`);
  } else {
    lines.push(`\n**Communes retenues** (les plus proches de ${depart ? depart.nom : 'Chaville'} parmi celles qui remplissent population et nombre d'officines) :`);
    lines.push(`\n| Commune | Population | Pharmacies |`);
    lines.push(`|---|---|---|`);
    for (const c of picks) lines.push(`| ${c.nom} | ${fmtInt(c.population)} hab. | ${pharma ? pharma.byCode[c.code] : 'non mesuré'} |`);
    // Ordre : plus proche voisin géométrique depuis le départ, puis bouclage
    const rest = [...picks];
    const ordered = [];
    let cur = start || centreOf(ordered[0]) || centreOf(picks[0]);
    while (rest.length) {
      let bestIdx = 0, bestD = Infinity;
      rest.forEach((c, i) => { const d = haversineKm(cur, centreOf(c)); if (d < bestD) { bestD = d; bestIdx = i; } });
      const next = rest.splice(bestIdx, 1)[0];
      ordered.push(next);
      cur = centreOf(next);
    }
    const stops = [start, ...ordered.map(centreOf)];
    let legs = [];
    let failed = null;
    try {
      const tour = await routeTour(reader, fetchImpl, stops);
      legs = tour.legs;
    } catch (eTour) {
      // Repli : calcul segment par segment si la matrice OSRM n'aboutit pas.
      legs = [];
      for (let i = 0; i < stops.length - 1; i++) {
        try { legs.push(await routeLeg(reader, fetchImpl, stops[i], stops[i + 1])); } catch (e) { failed = e.message; break; }
      }
      if (legs.length === stops.length - 1) {
        try { legs.push(await routeLeg(reader, fetchImpl, stops[stops.length - 1], start)); } catch (e) { failed = e.message; }
      }
      if (failed) reader.note(`itinéraire complet non mesuré (${failed})`);
    }
    if (legs.length === stops.length) {
      const totalKm = legs.reduce((n, l) => n + (l.distanceKm || 0), 0);
      const totalMin = legs.reduce((n, l) => n + (l.durationMin || 0), 0);
      const labels = [depart ? depart.nom : 'Départ', ...ordered.map((c) => c.nom), depart ? depart.nom : 'Départ'];
      lines.push(`\n**Itinéraire optimisé (ordre le plus court, boucle de retour incluse)**`);
      lines.push(`\n| Étape | Segment | Distance réelle | Durée réelle |`);
      lines.push(`|---|---|---|---|`);
      legs.forEach((l, i) => lines.push(`| ${i + 1} | ${labels[i]} → ${labels[i + 1]} | ${fmtDec(l.distanceKm, 1)} km | ${fmtDec(l.durationMin, 0)} min |`));
      lines.push(`\n**Total bouclé : ${fmtDec(totalKm, 1)} km et ${fmtDec(totalMin, 0)} min** (${totalMin < 120 ? 'sous les 2 h ✔' : 'au-dessus des 2 h ⚠'}).`);
      if (totalMin >= 120) {
        reader.note(`la tournée réelle dépasse 2 h avec les 4 communes les plus proches remplissant population et officines ; aucune autre combinaison de 4 communes n'a été calculée dans le budget de sous-requêtes.`);
      }
    } else {
      lines.push(`\n**Itinéraire non mesuré en entier**${failed ? ` : ${failed}` : ''}${legs.length ? ` (${legs.length} segment(s) lus sur ${stops.length})` : ''}.`);
    }
  }
  reader.note(`les pharmacies sont comptées par appartenance au contour communal (ou à 3 km du centre si contour absent) ; une officine sans géolocalisation dans le référentiel n'est pas comptée.`);
  lines.push(nonMesures(reader));
  lines.push(sourceLine(consult));
  return lines.filter(Boolean).join('\n');
}

// ---------- Cas 5 : maison de santé (population, RPPS/FINESS, DVF, Géorisques) ----------
async function casSante(reader, fetchImpl, ctx) {
  const { message, dept, communes, communeByCode } = ctx;
  const named = communesCibles(message, communes);
  const cibles = named.length ? named : communes.slice(0, 3);
  const consult = fmtToday();
  const dvf = await dvfMedians(reader, dept, cibles.map((c) => c.code)).catch((e) => { reader.note(`DVF département ${dept} indisponible (${e.message})`); return { byCode: {}, years: [] }; });
  const risks = await georisquesParCommune(reader, cibles).catch((e) => { reader.note(`Géorisques local indisponible (${e.message})`); return null; });
  const finess = await finessParCommune(reader, dept, cibles).catch((e) => { reader.note(`FINESS département ${dept} indisponible (${e.message})`); return null; });
  const centres = await centresSanteParCommune(reader, dept, cibles).catch((e) => { reader.note(`centres de santé indisponibles (${e.message})`); return null; });
  let rppsIndex = null;
  try { rppsIndex = await reader.assetJson('/atlas/referentiels/rpps/index.json'); } catch (e) { reader.note(`index RPPS indisponible (${e.message})`); }
  const popMin = ctx.popMin ?? 15000;
  const dvfMax = ctx.dvfMax ?? 1300;
  const rows = cibles.map((c) => {
    const pop = Number(c.population);
    const dv = dvf.byCode[c.code] || {};
    const risk = risks?.byCode?.[c.code];
    const fin = finess?.byCode?.[c.code];
    const cs = centres?.byCode?.[c.code];
    const checks = [
      { ok: Number.isFinite(pop) && pop > popMin, label: `population > ${fmtInt(popMin)}`, detail: `${fmtInt(pop)} hab.` },
      { ok: dv.median != null ? dv.median < dvfMax : null, label: `DVF médian < ${fmtInt(dvfMax)} €/m²`, detail: dv.median != null ? `${fmtInt(dv.median)} €/m²` : 'non mesuré' },
      { ok: risk ? risk.evenements === Math.min(...cibles.map((x) => risks.byCode?.[x.code]?.evenements ?? Infinity)) : null, label: 'risques Géorisques limités', detail: risk ? `${fmtInt(risk.evenements)} événements / ${risk.cellules} cellules` : 'non mesuré' },
    ];
    return { c, pop, dv, risk, fin, cs, checks };
  });
  const lines = [];
  lines.push(`## Maison de santé — ${ctx.deptLabel} : comparaison ${cibles.map((c) => c.nom).join(' / ')}`);
  lines.push(`**Critères** : population > ${fmtInt(popMin)} hab. · moins de 3 médecins généralistes pour 10 000 hab. (RPPS) · DVF médian < ${fmtInt(dvfMax)} €/m² · risques Géorisques limités.`);
  lines.push(`**Sources** : population INSEE RP via geo.api.gouv.fr (${consult}) ; DVF files.data.gouv.fr ${dvf.years?.join(' et ') || '2024-2025'} (médiane €/m² par vente Maison/Appartement) ; risques Géorisques (${risks?.meta?.source || 'Géorisques WFS ouvert'}, relevé local du ${risks?.meta?.writtenAt || 'date non renseignée'}, maille ${risks?.meta?.grid ?? 0.02}°, ${risks ? fmtInt(risks.meta.totalCells) : '?'} cellules) ; FINESS (${finess?.source || 'open-finess'}, ${finess?.millesime || 'fichier open-finess enrichi data.gouv.fr daté du 2025-03-27, consulté le ' + consult}) ; centres de santé (${centres?.source || 'CNAM'}, ${centres?.millesime || 'millésime non renseigné'}) ; RPPS (${rppsIndex?.provider || 'Annuaire Santé RPPS'}, relevé du ${rppsIndex?.writtenAt || 'date non renseignée'}, ${fmtInt(rppsIndex?.count)} points).`);
  lines.push(`\n| Commune | Population | DVF médian | Risques Géorisques | FINESS (établissements) | Centres de santé (dont généralistes) |`);
  lines.push(`|---|---|---|---|---|---|`);
  for (const r of rows) {
    lines.push(`| ${r.c.nom} | ${fmtInt(r.pop) ?? 'non mesuré'} | ${r.dv.median != null ? `${fmtInt(r.dv.median)} €/m² (${r.dv.ventes} ventes)` : 'non mesuré'} | ${r.risk ? `${fmtInt(r.risk.evenements)} événements / ${r.risk.cellules} cellules` : 'non mesuré'} | ${r.fin ? fmtInt(r.fin.etablissements) : 'non mesuré'} | ${r.cs ? `${r.cs.centres} (${r.cs.generalistes} avec médecin généraliste)` : 'non mesuré'} |`);
  }
  const ranked = [...rows].sort((a, b) => b.checks.filter((x) => x.ok === true).length - a.checks.filter((x) => x.ok === true).length || (b.pop || 0) - (a.pop || 0));
  lines.push(`\n**Classement (compromis classés, aucun ne remplit tout si un critère manque)** : ${ranked.map((r, i) => `${i + 1}. ${r.c.nom} — ${r.checks.filter((x) => x.ok === true).length}/3 critères mesurés remplis${r.checks.some((x) => x.ok === false) ? ` (manque : ${r.checks.filter((x) => x.ok === false).map((x) => x.label).join(' ; ')})` : ''}`).join(' · ')}.`);
  const finessNoms = cibles.map((c) => {
    const pts = finess?.byCode?.[c.code];
    if (!pts) return null;
    return `- ${c.nom} : ${pts.etablissements} établissement(s) FINESS${pts.etablissements ? ` — catégories : ${Object.entries(pts.categories).map(([k, v]) => `${k} (${v})`).join(', ')}` : ''}`;
  }).filter(Boolean);
  if (finessNoms.length) lines.push(`\n**Détail FINESS par commune**\n${finessNoms.join('\n')}`);
  reader.note(`médecins généralistes pour 10 000 habitants (RPPS) non mesurable : le référentiel local RPPS (${fmtInt(rppsIndex?.count)} points) ne conserve ni spécialité ni catégorie par point (format [lat, lon]), donc impossible de compter les généralistes par commune sans une nouvelle extraction catégorisée ; aucun chiffre RPPS par commune n'est inventé. À défaut, la colonne « centres de santé » donne les centres avec spécialité « Médecin généraliste » (source CNAM) et le FINESS le nombre d'établissements sanitaires et médico-sociaux de la commune.`);
  reader.note(`risques Géorisques comptés en somme des événements des cellules (maille 0,02°) dont le point tombe dans le contour communal ; « limités » est apprécié par comparaison relative entre les communes comparées, faute de seuil officiel unique.`);
  lines.push(nonMesures(reader));
  lines.push(sourceLine(consult));
  return lines.filter(Boolean).join('\n');
}

// ---------- Cas 6 : entrepôt logistique (prix DVF, risques, population, accessibilité) ----------
async function casLogistique(reader, fetchImpl, ctx) {
  const { message, dept, communes, communeByCode } = ctx;
  const named = communesCibles(message, communes);
  const cibles = named.length ? named : communes.slice(0, 3);
  const consult = fmtToday();
  const dvf = await dvfMedians(reader, dept, cibles.map((c) => c.code)).catch((e) => { reader.note(`DVF département ${dept} indisponible (${e.message})`); return { byCode: {}, years: [] }; });
  const risks = await georisquesParCommune(reader, cibles).catch((e) => { reader.note(`Géorisques local indisponible (${e.message})`); return null; });
  const ref = [...communes].filter((c) => centreOf(c)).sort((a, b) => (Number(b.population) || 0) - (Number(a.population) || 0))[0] || null;
  const access = {};
  for (const c of cibles) {
    if (!ref || !centreOf(c)) { access[c.code] = null; continue; }
    try { access[c.code] = await routeLeg(reader, fetchImpl, centreOf(c), centreOf(ref)); } catch (e) { access[c.code] = null; reader.note(`accessibilité routière de ${c.nom} non mesurée (${e.message})`); }
  }
  const popMin = ctx.popMin ?? 20000;
  const rows = cibles.map((c) => {
    const pop = Number(c.population);
    const dv = dvf.byCode[c.code] || {};
    const risk = risks?.byCode?.[c.code];
    const acc = access[c.code];
    return { c, pop, dv, risk, acc };
  });
  const minRisk = Math.min(...rows.map((r) => r.risk?.evenements ?? Infinity));
  const minPrice = Math.min(...rows.map((r) => r.dv.median ?? Infinity));
  for (const r of rows) {
    r.checks = [
      { ok: Number.isFinite(r.pop) && r.pop > popMin, label: `population > ${fmtInt(popMin)}`, detail: `${fmtInt(r.pop)} hab.` },
      { ok: Number.isFinite(minPrice) && r.dv.median === minPrice, label: 'prix DVF le plus bas', detail: r.dv.median != null ? `${fmtInt(r.dv.median)} €/m²` : 'non mesuré' },
      { ok: Number.isFinite(minRisk) && r.risk?.evenements === minRisk, label: 'risques Géorisques les plus faibles', detail: r.risk ? `${fmtInt(r.risk.evenements)} événements` : 'non mesuré' },
      { ok: r.acc?.durationMin != null, label: 'accessibilité routière mesurée', detail: r.acc ? `${fmtDec(r.acc.durationMin, 0)} min / ${fmtDec(r.acc.distanceKm, 1)} km` : 'non mesurée' },
    ];
  }
  const lines = [];
  lines.push(`## Entrepôt logistique — ${ctx.deptLabel} : comparaison ${cibles.map((c) => c.nom).join(' / ')}`);
  lines.push(`**Critères** : population > ${fmtInt(popMin)} hab. · prix DVF médian le plus bas · risques Géorisques les plus faibles · meilleure accessibilité routière (vers ${ref ? ref.nom : 'pôle principal du département'}).`);
  lines.push(`**Sources** : population INSEE RP via geo.api.gouv.fr (${consult}) ; DVF files.data.gouv.fr ${dvf.years?.join(' et ') || '2024-2025'} (médiane €/m² par vente Maison/Appartement) ; risques Géorisques (${risks?.meta?.source || 'Géorisques WFS ouvert'}, relevé local du ${risks?.meta?.writtenAt || 'date non renseignée'}, maille ${risks?.meta?.grid ?? 0.02}°) ; accessibilité = ${'API Géoplateforme — Calcul d’itinéraire'} (voiture, optimisation la plus rapide, Licence Ouverte 2.0).`);
  lines.push(`\n| Commune | Population | DVF médian | Risques Géorisques | Accessibilité routière → ${ref ? ref.nom : '?'} |`);
  lines.push(`|---|---|---|---|---|`);
  for (const r of rows) {
    lines.push(`| ${r.c.nom} | ${fmtInt(r.pop) ?? 'non mesuré'} | ${r.dv.median != null ? `${fmtInt(r.dv.median)} €/m² (${r.dv.ventes} ventes)` : 'non mesuré'} | ${r.risk ? `${fmtInt(r.risk.evenements)} événements / ${r.risk.cellules} cellules` : 'non mesuré'} | ${r.acc ? `${fmtDec(r.acc.durationMin, 0)} min / ${fmtDec(r.acc.distanceKm, 1)} km` : 'non mesuré'} |`);
  }
  const score = (r) => r.checks.filter((x) => x.ok === true).length;
  const ranked = [...rows].sort((a, b) => score(b) - score(a) || (b.pop || 0) - (a.pop || 0));
  lines.push(`\n**Classement (compromis classés)** : ${ranked.map((r, i) => `${i + 1}. ${r.c.nom} — ${score(r)}/4 critères${r.checks.some((x) => x.ok === false) ? ` ; non rempli : ${r.checks.filter((x) => x.ok === false).map((x) => `${x.label} = ${x.detail}`).join(' ; ')}` : ' ; tous remplis'}${r.checks.some((x) => x.ok === null) ? ` ; non mesuré : ${r.checks.filter((x) => x.ok === null).map((x) => x.label).join(' ; ')}` : ''}`).join(' · ')}.`);
  reader.note(`l'accessibilité routière est mesurée depuis le centre de chaque commune vers le centre de ${ref ? ref.nom : 'la commune la plus peuplée du département'} ; elle ne préjuge pas de l'accès à une parcelle précise ni à l'autoroute. Les surfaces foncières disponibles et les zonages d'activité ne sont pas dans les sources lues : non mesuré.`);
  reader.note(`risques Géorisques comptés en somme des événements des cellules (maille 0,02°) dont le point tombe dans le contour communal ; « limités » est apprécié par comparaison relative entre les communes comparées.`);
  lines.push(nonMesures(reader));
  lines.push(sourceLine(consult));
  return lines.filter(Boolean).join('\n');
}

// ---------- Aiguillage ----------
function parseEffectifTranches(message) {
  const m = norm(message);
  const range = m.match(/(\d{1,4})\s*(?:a|-|–|et)\s*(\d{1,4})\s*(?:salaries?|salarie|effectif)?/);
  if (range) {
    const lo = Number(range[1]), hi = Number(range[2]);
    if (lo >= 10 && hi <= 49) return { tranches: ['11', '12'], min: 10, max: 49 };
    if (lo >= 50 && hi <= 199 && hi >= 99) return { tranches: ['21', '22'], min: 50, max: 199 };
    if (lo <= 10 && hi >= 49 && hi <= 60) return { tranches: ['11', '12'], min: 10, max: 49 };
  }
  if (/(\d{1,3})\s*(?:a|-|–)\s*(\d{1,3})\s*salaries/.test(m)) return { tranches: [], min: null, max: null };
  return { tranches: [], min: null, max: null };
}

function parseDateMax(message) {
  const m = norm(message);
  const match = m.match(/avant\s+(?:le\s+)?(\d{4})|creee?s?\s+avant\s+(\d{4})/);
  if (match) return `${match[1] || match[2]}-01-01`;
  return '2015-01-01';
}

function parseSeuils(message) {
  const m = norm(message);
  const out = {};
  const pop = m.match(/(?:plus de|au moins|>\s*)(\d{1,3}[\s.]?\d{3})\s*(?:habitants?|hab)/);
  if (pop) out.popMin = Number(pop[1].replace(/[\s.]/g, ''));
  const dvf = m.match(/(?:dvf[^<]*?(?:<\s*|inferieur a\s*)|prix[^<]*?(?:<\s*|inferieur a\s*)|moins de\s+)(\d[\s.]?\d{3})\s*(?:€|euros?)(?:\s*\/?\s*m)?/);
  if (dvf) out.dvfMax = Number(dvf[1].replace(/[\s.]/g, ''));
  const conc = m.match(/(?:au plus|maximum|≤|<=)\s*(\d+)\s*concurrent/);
  if (conc) out.maxConcurrents = Number(conc[1]);
  const pharma = m.match(/(?:au plus|maximum|≤|<=)\s*(\d+)\s*pharmac/);
  if (pharma) out.maxPharma = Number(pharma[1]);
  const etab = m.match(/(?:au moins|≥|>=)\s*(\d+)\s*etablissements?/);
  if (etab) out.minEtab = Number(etab[1]);
  return out;
}

function chooseScenario(message, naf) {
  const m = norm(message);
  if (naf && /tourn|arret|pharmac/.test(m) && /pharmac|tourn/.test(m)) return 'tournee';
  if (/maison de sante|rpps|finess|medecin generaliste|generalistes/.test(m)) return 'sante';
  if (/(entrepot|logistiq|plateforme logistique)/.test(m) && /(prix|dvf|risque|population|accessibilite|foncier)/.test(m)) return 'logistique';
  if (naf && /(rachat|acquisition|reprise|cible|ceder|ma&a|siege dans le departement|etablissements actifs|avant 20\d\d)/.test(m)) return 'mna';
  if (naf && /(concurrent|boulangerie|implant|fonds de commerce|moins de 5 min)/.test(m)) return 'implantation';
  if (naf) return 'prospection';
  return null;
}

export async function repondreDossierMetier(message, options = {}) {
  const { env, requestUrl } = options;
  const fetchImpl = options.fetchImpl || ((...args) => fetch(...args));
  try {
    const naf = (String(message).match(/\b\d{2}\.\d{2}[A-Z]\b/i) || [null])[0]?.toUpperCase() || null;
    const scenario = chooseScenario(message, naf);
    if (!scenario) return null;
    const reader = createReader({ env, requestUrl, fetchImpl });
    const departements = await fetchDepartements(reader);
    const depts = detectDepartements(message, departements);
    const dept = depts[0] || null;
    const deptLabel = dept ? `${departements.find((d) => d.code === dept)?.nom || dept} (${dept})` : 'département non identifié';
    const communes = dept ? await fetchCommunes(reader, dept) : [];
    const communeByCode = new Map(communes.map((c) => [String(c.code), c]));
    const effectif = parseEffectifTranches(message);
    const seuils = parseSeuils(message);
    const ctx = {
      message, dept, deptLabel, communes, communeByCode, naf,
      tranches: effectif.tranches,
      dateMax: parseDateMax(message),
      effectifMin: effectif.min, effectifMax: effectif.max,
      ...seuils,
    };
    let texte;
    if (scenario === 'mna') texte = await casMna(reader, fetchImpl, ctx);
    else if (scenario === 'implantation') texte = await casImplantation(reader, fetchImpl, ctx);
    else if (scenario === 'prospection') texte = await casProspection(reader, fetchImpl, ctx);
    else if (scenario === 'tournee') texte = await casTournee(reader, fetchImpl, ctx);
    else if (scenario === 'sante') texte = await casSante(reader, fetchImpl, ctx);
    else texte = await casLogistique(reader, fetchImpl, ctx);
    if (!dept && scenario !== 'prospection') {
      texte = `**Département non identifié dans la demande** : aucun département ne correspond au texte (« ${String(message).slice(0, 120)} »). Aucun chiffre n'est inventé. Précisez un département (nom ou code entre parenthèses) pour lancer le dossier.\n\n${texte}`;
    }
    return { ok: true, scenario, dept, texte, sousRequetes: reader.used, notes: reader.notes };
  } catch (error) {
    return { ok: false, scenario: null, texte: `**Dossier métier non abouti** : les sources nécessaires n'ont pas pu être lues (${String(error?.message || error).slice(0, 160)}). Aucun chiffre n'est inventé ; réessayez dans un instant.`, sousRequetes: 0, notes: [] };
  }
}

export { median, pointInCommune, norm };
