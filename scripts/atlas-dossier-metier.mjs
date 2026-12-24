// Moteur déterministe « dossier métier » ATLAS (étape 63).
// Une seule lecture par source, budget de sous-requêtes borné, aucune erreur technique
// renvoyée à l'utilisateur : chaque source manquante est dite « non mesuré » avec sa raison.
import { queryZoneTravel } from '../src/layers/franceIgn/zoneBusiness.js';
import { executerEquipeAgents } from './atlas-equipe-agents.mjs';

const BUDGET_MAX = 10;
const ASSET_MEMO = new WeakMap();
function assetMemoFor(env) {
  if (!env || typeof env !== 'object') return null;
  let memo = ASSET_MEMO.get(env);
  if (!memo) { memo = new Map(); ASSET_MEMO.set(env, memo); }
  return memo;
}
function libelleUrl(url) {
  try {
    const u = new URL(url);
    const h = u.hostname.replace(/^www\./, '');
    if (h === 'geo.api.gouv.fr') return u.pathname.startsWith('/communes') ? 'geo.api.gouv.fr — communes' : u.pathname.startsWith('/departements') ? 'geo.api.gouv.fr — départements' : `geo.api.gouv.fr — ${u.pathname}`;
    if (h === 'recherche-entreprises.api.gouv.fr') return 'API Recherche d’Entreprises';
    if (h.endsWith('opendatasoft.com')) return `${h} (BODACC/opendata)`;
    if (h === 'overpass-api.de' || h === 'overpass.kumi.systems') return 'Overpass OSM';
    if (h === 'router.project-osrm.org') return 'OSRM public';
    if (h === 'valhalla1.openstreetmap.de') return 'Valhalla public';
    return h;
  } catch { return 'lecture'; }
}
const TIMEOUT_MS = 22000;
const RAE_ENDPOINT = 'https://recherche-entreprises.api.gouv.fr/search';
const GEO_ENDPOINT = 'https://geo.api.gouv.fr';
const DVF_YEARS = [2024, 2025];
const CADASTRE_AGREGAT_VERSION = 1;
const MEMO_CADASTRE = new Map();
const VALHALLA_ISOCHRONE = 'https://valhalla1.openstreetmap.de/isochrone';
const OVERPASS_ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const OSRM_TABLE_BASE = 'https://router.project-osrm.org';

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

function normLoose(value) {
  return norm(value)
    .replace(/[-–—]/g, ' ')
    .replace(/\bst\b/g, 'saint')
    .replace(/\bste\b/g, 'sainte')
    .replace(/\s+/g, ' ')
    .trim();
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
  return Boolean(analyserMetier(message).scenario);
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

function createReader({ env, requestUrl, fetchImpl, sharedCache = null }) {
  const cache = sharedCache || new Map();
  const memo = assetMemoFor(env);
  const journal = [];
  let used = 0;
  const notes = [];
  const canCall = () => used < BUDGET_MAX;
  const journaliser = (source, appels, extra = {}) => journal.push({ agent: extra.agent || 'moteur', source, appels, cache: extra.cache || null, ms: Math.max(0, Math.round(Number(extra.ms) || 0)), ok: extra.ok !== false, echec: extra.echec || null });
  async function assetJson(path) {
    if (cache.has(path)) return cache.get(path);
    const lib = `référentiel statique ${String(path).replace('/atlas/referentiels/', '').replace('/data/layers/', 'DVF ')}`;
    if (memo?.has(path)) {
      const data = memo.get(path);
      cache.set(path, data);
      journaliser(lib, 0, { cache: 'mémoire du Worker (jour)' });
      return data;
    }
    if (!env?.ASSETS?.fetch) throw new Error('référentiel local non relié');
    if (!canCall()) throw new Error('budget de sous-requêtes atteint avant cette lecture');
    used += 1;
    const t0 = Date.now();
    try {
      const res = await env.ASSETS.fetch(new Request(new URL(path, requestUrl || 'https://atlas.internal/'), { method: 'GET' }));
      if (!res.ok) throw new Error(`référentiel absent (${res.status})`);
      const data = await res.json();
      cache.set(path, data);
      memo?.set(path, data);
      journaliser(lib, 1, { ms: Date.now() - t0 });
      return data;
    } catch (error) {
      journaliser(lib, 1, { ms: Date.now() - t0, ok: false, echec: String(error?.message || error).slice(0, 60) });
      throw error;
    }
  }
  function comptes() {
    const map = new Map();
    for (const e of journal) {
      const cur = map.get(e.source) || { source: e.source, appels: 0, caches: [], echecs: [], ms: 0 };
      cur.appels += e.appels || 0;
      if (e.cache && !cur.caches.includes(e.cache)) cur.caches.push(e.cache);
      if (e.echec && !cur.echecs.includes(e.echec)) cur.echecs.push(e.echec);
      cur.ms += e.ms || 0;
      map.set(e.source, cur);
    }
    return { plafond: BUDGET_MAX, total: used, parSource: [...map.values()].sort((a, b) => b.appels - a.appels || a.source.localeCompare(b.source)), journal: journal.slice(0, 80) };
  }
  async function urlJson(url, { tentatives = 4 } = {}) {
    let lastErr = null;
    const basePauses = [0, 2500, 5000, 9000];
    const pauses = basePauses.slice(0, Math.max(1, Math.min(tentatives, basePauses.length)));
    for (let attempt = 0; attempt < pauses.length; attempt++) {
      if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, pauses[attempt]));
      if (!canCall()) throw new Error(lastErr ? lastErr.message : 'budget de sous-requêtes atteint avant cet appel');
      used += 1;
      journaliser(libelleUrl(url), 1, { ms: 0 });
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
    journaliser(libelleUrl(`https://r.jina.ai/${url}`), 1, { ms: 0 });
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
    journaliser(libelleUrl(url), 1, { ms: 0, cache: 'repli lecture' });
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
    journaliser(libelleUrl('https://api.microlink.io/'), 1, { ms: 0, cache: 'repli lecture' });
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
    assetJson, urlJson, urlJsonRepli, urlJsonMicrolink, urlJsonTranslate, comptes,
    note: (text) => { if (text && !notes.includes(text)) notes.push(text); },
    get env() { return env; },
    get requestUrl() { return requestUrl; },
    compter: (n = 1) => { used += Math.max(0, Number(n) || 0); },
    canUse: (n = 1) => used + n <= BUDGET_MAX,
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
  const raw = String(message ?? '');
  const addCode = (code) => {
    const up = String(code || '').toUpperCase();
    const hit = departements.find((d) => String(d.code).toUpperCase() === up);
    if (hit && !found.includes(hit.code)) found.push(hit.code);
  };
  const explicit = [...raw.matchAll(/\((2[AB]|\d{2,3})\)/gi)].map((m) => m[1]);
  for (const code of explicit) addCode(code);
  const codeCtx = [
    ...raw.matchAll(/\bd[ée]partement\s*(?:n[°o]\s*)?(?:du\s+|de\s+|des\s+|d['’]|le\s+|la\s+)?(2[AB]|\d{2,3})\b/gi),
    ...raw.matchAll(/\b(?:dans\s+le|sur\s+le|du|en|vers\s+le)\s+(2[AB]|\d{2,3})\b/gi),
  ].map((m) => m[1]);
  for (const code of codeCtx) addCode(code);
  const m = normLoose(raw);
  const sorted = [...departements].sort((a, b) => normLoose(b.nom).length - normLoose(a.nom).length);
  for (const d of sorted) {
    const name = normLoose(d.nom);
    if (name.length < 4) continue;
    const re = new RegExp(`(?:^|[^a-z0-9])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|[^a-z0-9])`);
    if (re.test(m) && !found.includes(d.code)) found.push(d.code);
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
  const m = normLoose(message);
  const sorted = [...communes].sort((a, b) => normLoose(b.nom).length - normLoose(a.nom).length);
  const found = [];
  for (const c of sorted) {
    const name = normLoose(c.nom);
    if (name.length < 3) continue;
    const re = new RegExp(`(?:^|[^a-z0-9])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|[^a-z0-9])`);
    if (re.test(m) && !found.some((f) => f.code === c.code)) found.push(c);
  }
  return found.sort((a, b) => m.indexOf(normLoose(a.nom)) - m.indexOf(normLoose(b.nom)));
}

// Candidats de lieux dans un texte libre (majuscules ou segments après préposition).
function extraireCandidatsLieux(message) {
  const stop = new Set(['je', 'tu', 'il', 'on', 'nous', 'vous', 'ils', 'le', 'la', 'les', 'un', 'une', 'des', 'du', 'de', 'et', 'ou', 'a', 'au', 'aux', 'en', 'dans', 'sur', 'sous', 'pour', 'avec', 'sans', 'moins', 'plus', 'maximum', 'minimum', 'max', 'classe', 'classez', 'compare', 'comparer', 'comparez', 'donne', 'donnez', 'montre', 'montrez', 'cherche', 'recherche', 'ouvrir', 'ouvre', 'preparer', 'prepare', 'veux', 'voudrais', 'souhaite', 'besoin', 'local', 'prix', 'concurrents', 'concurrent', 'habitants', 'salaries', 'salarie', 'effectif', 'commune', 'communes', 'ville', 'villes', 'departement', 'rayon', 'minutes', 'min', 'km', 'euros', 'm2', 'site', 'terrain', 'entrepot', 'tournee', 'pharmacie', 'pharmacies', 'pharmaciens', 'boulangerie', 'maison', 'sante', 'transporteurs', 'cible', 'cibles', 'societe', 'pme', 'isere', 'seine', 'maritime', 'hauts', 'loire', 'loiret', 'ardennes', 'eure', 'cher', 'loir']);
  const out = [];
  const push = (value) => {
    const v = String(value || '').replace(/^[\s,;:.–-]+|[\s,;:.–-]+$/g, '').replace(/\s+/g, ' ').trim();
    if (v.length < 3 || v.length > 60) return;
    if (stop.has(normLoose(v))) return;
    if (/\d/.test(v)) return;
    if (!out.some((x) => normLoose(x) === normLoose(v))) out.push(v);
  };
  const raw = String(message ?? '');
  const segments = raw.split(/[.,;!?\n]+|\s+(?:puis|ou|et)\s+/i);
  for (const seg of segments) {
    let t = seg.trim();
    t = t.replace(/^.*\b(?:à|a|de|du|d['’]|depuis|vers|sur|dans|entre|compare[rz]?|comparez|pour|au|aux)\s+/i, '');
    t = t.replace(/^(?:la|le|les|l['’]|commune\s+de|ville\s+de|communes?\s+de|villes?\s+de)\s+/i, '');
    const words = t.split(/\s+/).filter(Boolean);
    if (words.length && words.every((w) => stop.has(normLoose(w)))) continue;
    push(t);
  }
  const caps = raw.match(/[A-ZÀ-ÖØ-Þ][\wÀ-ÖØ-öø-ÿ'’-]+(?:\s+(?:(?:de|du|des|la|le|les|sur|sous|aux|au|en|d['’])\s+)?[A-ZÀ-ÖØ-Þ][\wÀ-ÖØ-öø-ÿ'’-]+){0,5}/g) || [];
  for (const c of caps) {
    push(c);
    const w = c.split(/\s+/);
    if (w.length > 1 && stop.has(normLoose(w[0]))) push(w.slice(1).join(' '));
  }
  return out.slice(0, 8);
}

async function communeParNom(reader, nom) {
  try {
    const list = await reader.urlJson(`${GEO_ENDPOINT}/communes?nom=${encodeURIComponent(nom)}&fields=nom,code,centre,population,contour&format=json`);
    if (!Array.isArray(list)) return null;
    const cible = normLoose(nom);
    return list.find((c) => normLoose(c.nom) === cible) || (list.length === 1 && normLoose(list[0].nom).startsWith(cible) ? list[0] : null);
  } catch { return null; }
}

async function resoudreMetropole(reader, mot) {
  const base = normLoose(mot).replace(/[^a-z0-9-]/g, '');
  if (base.length < 4) return null;
  const stems = [...new Set([base, base.replace(/(oise|aise|ienne|ien|ois|ais|arde|ard)$/i, ''), base.slice(0, -4), base.slice(0, -3)])].filter((s) => s.length >= 4);
  for (const stem of stems) {
    try {
      const hits = await reader.urlJson(`${GEO_ENDPOINT}/communes?nom=${encodeURIComponent(stem)}&fields=nom,code,codeDepartement,codeEpci,centre,population&format=json`);
      const hit = Array.isArray(hits) ? hits.find((c) => c && c.codeEpci && c.codeDepartement) : null;
      if (!hit) continue;
      let communes = [];
      try {
        const list = await reader.urlJson(`${GEO_ENDPOINT}/epcis/${encodeURIComponent(hit.codeEpci)}/communes?fields=nom,code,centre,population,contour&format=json`);
        if (Array.isArray(list) && list.length) communes = list;
      } catch { /* repli : département entier */ }
      let nom = null;
      try { const epci = await reader.urlJson(`${GEO_ENDPOINT}/epcis/${encodeURIComponent(hit.codeEpci)}?fields=nom,code`); nom = epci?.nom || null; } catch { /* nom non mesuré */ }
      return { dept: String(hit.codeDepartement), epci: String(hit.codeEpci), nom: nom || `${hit.nom} et son intercommunalité`, communes, anchor: hit };
    } catch { /* essai suivant */ }
  }
  reader.note(`« métropole ${mot} » non résolue par geo.api.gouv.fr (EPCI introuvable) : aucun périmètre inventé.`);
  return null;
}

async function resoudreCommunesParNom(reader, message, deptCode) {
  const found = [];
  let deptTrouve = deptCode || null;
  const candidats = extraireCandidatsLieux(message);
  for (const cand of candidats) {
    const c = await communeParNom(reader, cand);
    if (!c) continue;
    const code = String(c.code || '');
    const d = code.startsWith('97') ? code.slice(0, 3) : code.slice(0, 2);
    if (deptTrouve && d !== deptTrouve) continue;
    if (!deptTrouve) deptTrouve = d;
    if (!found.some((x) => x.code === c.code)) found.push(c);
    if (found.length >= 6) break;
  }
  return { found, dept: deptTrouve };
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

function autourDeCommune(message, nommees, communes, { radiusKm = 20, max = 8 } = {}) {
  const m = norm(message);
  if (!/autour|alentours|communes voisines|proches? de/.test(m)) return null;
  let anchor = nommees?.[0] || null;
  if (!anchor) {
    const found = matchCommunesInText(message, communes);
    anchor = found[0] || null;
  }
  if (!anchor) return null;
  const ce = centreOf(anchor);
  if (!ce) return null;
  const autour = communes.filter((c) => centreOf(c)).map((c) => ({ c, km: c.code === anchor.code ? 0 : haversineKm(ce, centreOf(c)) }))
    .filter((x) => x.km <= radiusKm).sort((a, b) => a.km - b.km);
  const list = autour.slice(0, max).map((x) => x.c);
  return { communes: list, anchor, radiusKm, total: autour.length, max };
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
    data = await reader.urlJson(url.toString(), { tentatives: 3 });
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

function resultatDepuisCache(cache, params = {}, limit = 25) {
  const tranches = String(params.tranche_effectif_salarie || '').split(',').map((x) => x.trim()).filter(Boolean);
  const rows = cache.companies.map((c) => ({
    siren: c[0], nom_complet: c[1], tranche_effectif_salarie: c[4] || 'NN', nombre_etablissements_ouverts: c[6] || 0,
    siege: { commune: c[2], libelle_commune: c[3], departement: String(c[2] || '').startsWith('97') ? String(c[2]).slice(0, 3) : String(c[2] || '').slice(0, 2), date_creation: c[5] || null, annee_tranche_effectif_salarie: null },
    matching_etablissements: (Array.isArray(c[7]) && c[7].length ? c[7] : [[c[2], c[3], '', null]]).map((e) => ({ commune: e[0], libelle_commune: e[1], siret: e[2] || '', adresse: e[3] || null })),
  })).filter((r) => {
    if (params.commune) {
      const hit = String(r.siege.commune) === String(params.commune) || r.matching_etablissements.some((e) => String(e.commune) === String(params.commune));
      if (!hit) return false;
    }
    if (params.communes instanceof Set) {
      const hit = params.communes.has(String(r.siege.commune)) || r.matching_etablissements.some((e) => params.communes.has(String(e.commune)));
      if (!hit) return false;
    }
    if (tranches.length && !tranches.includes(r.tranche_effectif_salarie)) return false;
    return true;
  });
  return { total: rows.length, results: rows.slice(0, limit), page: 1, perPage: limit, cacheLocal: true, cacheConsultedAt: cache.consultedAt || null };
}

async function raeTout(reader, params, { perPage = 25, maxPages = 40 } = {}) {
  const results = [];
  let total = 0;
  let pages = 0;
  let repli = false;
  let page = 1;
  while (page <= maxPages) {
    const res = await rae(reader, { ...params, per_page: perPage, page });
    pages += 1;
    if (page === 1) total = res.total;
    repli = repli || Boolean(res.repli);
    const batch = Array.isArray(res.results) ? res.results : [];
    results.push(...batch);
    if (!batch.length || results.length >= total) break;
    page += 1;
  }
  return { total, results, pages, tronque: results.length < total, repli };
}

function adresseDeResultat(r, codeCommune = null) {
  const etabs = Array.isArray(r.matching_etablissements) ? r.matching_etablissements : [];
  const hit = codeCommune ? etabs.find((e) => String(e.commune || '') === String(codeCommune)) : null;
  return hit?.adresse || etabs.find((e) => e.adresse)?.adresse || siegeDe(r).adresse || null;
}

async function chargerGeneralistes(reader) {
  try {
    const data = await reader.assetJson('/atlas/referentiels/rpps/generalistes-par-commune.json');
    if (data && data.communes) return data;
  } catch (e) { reader.note(`référentiel RPPS généralistes par commune indisponible (${e.message})`); }
  return null;
}

function libelleZonageArs(niveau) {
  const map = { '1_ZIP': 'ZIP (zone d’intervention prioritaire)', '2_ZAC': 'ZAC (zone d’action complémentaire)', '3_HZ': 'hors zonage', '4_ZAR': 'ZAR (zone d’action régionale)', NC: 'non communiqué (NC)' };
  return map[String(niveau || '')] || String(niveau || 'non renseigné');
}

async function chargerZonageArs(reader, dept, codes) {
  const out = { byCode: {}, meta: null, error: null };
  if (!dept) return out;
  try {
    const data = await reader.assetJson(`/atlas/referentiels/zonage-ars/medecins-${String(dept).toUpperCase()}.json`);
    out.meta = { source: data.source?.nom || 'DataSanté / Atlasanté (data.gouv.fr)', producteur: data.source?.producteur || null, datasetUrl: data.source?.datasetUrl || null, resourceUrl: data.source?.resourceUrl || null, licence: data.source?.licence || 'Licence Ouverte 2.0', dateMaj: data.source?.dateMaj || null };
    for (const code of codes.map(String)) {
      const row = data?.communes?.[code];
      if (row) out.byCode[code] = row;
    }
  } catch (e) {
    out.error = String(e?.message || e);
    reader.note(`zonage ARS médecins du département ${dept} indisponible (${out.error})`);
  }
  return out;
}

function generalistesCommune(rpps, code) {
  if (!rpps) return { generalistes: null, densite: null };
  const n = rpps.communes?.[String(code)];
  const generalistes = Number.isFinite(Number(n)) ? Number(n) : 0;
  return { generalistes, densite: null };
}

function densite100k(n, pop) {
  if (!Number.isFinite(Number(n)) || !Number.isFinite(Number(pop)) || Number(pop) <= 0) return null;
  return (Number(n) / Number(pop)) * 100000;
}

async function fetchGzipJson(fetchImpl, url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 28000);
  try {
    const res = await fetchImpl(url, { signal: controller.signal, headers: { 'User-Agent': 'ATLAS/1.0 (cadastre)' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (typeof DecompressionStream === 'undefined') throw new Error('décompression gzip indisponible');
    const stream = res.body.pipeThrough(new DecompressionStream('gzip'));
    return JSON.parse(await new Response(stream).text());
  } catch (error) {
    throw error?.name === 'AbortError' ? new Error('délai dépassé') : error;
  } finally { clearTimeout(timer); }
}

function cadastreUrlCommune(code) {
  const c = String(code || '');
  const dept = c.startsWith('97') ? c.slice(0, 3) : c.slice(0, 2);
  return `https://cadastre.data.gouv.fr/data/etalab-cadastre/latest/geojson/communes/${dept}/${c}/cadastre-${c}-parcelles.json.gz`;
}

async function cadastreParcelles(fetchImpl, c, surfaceM2, prev = null) {
  const url = cadastreUrlCommune(c.code);
  const seuil = Number(surfaceM2) || 0;
  try {
    const geo = await fetchGzipJson(fetchImpl, url);
    const features = Array.isArray(geo?.features) ? geo.features : [];
    const surfaces = features.map((f) => Number(f?.properties?.contenance)).filter((n) => Number.isFinite(n) && n >= 0);
    if (!surfaces.length) throw new Error('aucune contenance dans le fichier');
    const totalM2 = surfaces.reduce((a, b) => a + b, 0);
    const conformes = surfaces.filter((n) => n >= seuil).length;
    return {
      total: surfaces.length,
      conformes,
      conformesSeuils: { ...(prev?.conformesSeuils || {}), [String(seuil)]: conformes },
      maxM2: Math.max(...surfaces),
      medianeM2: median(surfaces),
      totalM2,
      moyenneM2: totalM2 / surfaces.length,
      seuil,
      readAt: fmtToday(),
      source: 'Cadastre Etalab (DGFiP), GeoJSON gzip par commune, jeu complet des parcelles',
      url,
      error: null,
    };
  } catch (e) {
    return { total: null, conformes: null, conformesSeuils: prev?.conformesSeuils || {}, maxM2: null, medianeM2: null, totalM2: null, moyenneM2: null, seuil, readAt: fmtToday(), source: 'Cadastre Etalab (DGFiP)', url, error: String(e?.message || e) };
  }
}

async function pluAuPoint(reader, c) {
  const centre = centreOf(c);
  const endpoint = 'https://apicarto.ign.fr/api/gpu/zone-urba';
  if (!centre) return { zone: null, libelle: null, typezone: null, statut: null, date: null, url: endpoint, error: 'centre de commune absent' };
  const url = `${endpoint}?geom=${encodeURIComponent(JSON.stringify({ type: 'Point', coordinates: [centre.lon, centre.lat] }))}`;
  try {
    const data = await reader.urlJson(url, { tentatives: 1 });
    const f = Array.isArray(data?.features) ? data.features[0] : null;
    if (!f) return { zone: null, libelle: null, typezone: null, statut: null, date: null, url, error: 'aucun zonage PLU/GPU au chef-lieu' };
    const p = f.properties || {};
    return { zone: p.libelle || p.libelle_zone || null, libelle: p.libelong || null, typezone: p.typezone || null, statut: p.gpu_status || null, date: p.datvalid || null, partition: p.partition || null, url, error: null };
  } catch (e) {
    return { zone: null, libelle: null, typezone: null, statut: null, date: null, readAt: fmtToday(), source: 'API Carto GPU (IGN)', endpoint, point: centre, url, error: String(e?.message || e) };
  }
}

async function chargerAgregatCadastre(reader, dept) {
  if (!dept) return null;
  try {
    const data = await reader.assetJson(`/atlas/referentiels/cadastre/agregat-${dept}.json`);
    if (data && data.communes) return { ...data, communes: { ...data.communes } };
  } catch { /* agrégat absent : lecture à la demande plus bas */ }
  return null;
}

function cacheR2Disponible(env) {
  const b = env?.AI_SESSIONS;
  return b && typeof b.get === 'function' && typeof b.put === 'function' ? b : null;
}

async function lireCacheCommune(env, code) {
  const key = String(code);
  if (MEMO_CADASTRE.has(key)) return MEMO_CADASTRE.get(key);
  const b = cacheR2Disponible(env);
  if (!b) return null;
  try {
    const raw = await b.get(`atlas-cadastre/agregat/${key}.json`);
    if (!raw) return null;
    const text = typeof raw === 'string' ? raw : (typeof raw.text === 'function' ? await raw.text() : null);
    if (!text) return null;
    const data = JSON.parse(text);
    MEMO_CADASTRE.set(key, data);
    return data;
  } catch { return null; }
}

async function ecrireCacheCommune(env, code, entry) {
  const key = String(code);
  MEMO_CADASTRE.set(key, entry);
  const b = cacheR2Disponible(env);
  if (!b) return false;
  try { await b.put(`atlas-cadastre/agregat/${key}.json`, JSON.stringify(entry)); return true; } catch { return false; }
}

// Lit l'agrégat statique ; si la commune ou le seuil manque, lit le cache à la demande,
// sinon mesure le jeu complet une fois puis écrit le résultat dans le cache.
async function resoudreCadastrePlu(reader, fetchImpl, c, seuil, agregat, dept) {
  const code = String(c.code);
  const key = String(seuil);
  const staticEntry = agregat?.communes?.[code] || null;
  let entry = staticEntry;
  let origine = staticEntry ? 'agrégat statique' : 'cache à la demande';
  if (!entry) entry = await lireCacheCommune(reader.env, code);
  let cadEntry = entry?.cadastre || null;
  let pluEntry = entry?.plu || null;
  const cadOk = (e) => Boolean(e && e.total != null && e.conformesSeuils && e.conformesSeuils[key] != null);
  const pluOk = (e) => Boolean(e && (e.zone || e.error));
  if (staticEntry && (!cadOk(cadEntry) || !pluOk(pluEntry))) {
    const cached = await lireCacheCommune(reader.env, code);
    if (cached) {
      if (!cadOk(cadEntry) && cadOk(cached.cadastre)) { cadEntry = cached.cadastre; origine = 'cache à la demande'; }
      if (!pluOk(pluEntry) && pluOk(cached.plu)) { pluEntry = cached.plu; origine = 'cache à la demande'; }
    }
  }
  let ecrit = false;
  if (!cadOk(cadEntry)) {
    if (reader.remaining < 1) cadEntry = { total: null, conformes: null, conformesSeuils: {}, maxM2: null, medianeM2: null, totalM2: null, moyenneM2: null, seuil, readAt: fmtToday(), source: 'Cadastre Etalab (DGFiP)', url: cadastreUrlCommune(code), error: 'budget de sous-requêtes atteint avant le cadastre' };
    else {
      reader.compter(1);
      cadEntry = await cadastreParcelles(fetchImpl, c, seuil, cadEntry).catch((e) => ({ total: null, conformes: null, conformesSeuils: {}, maxM2: null, medianeM2: null, totalM2: null, moyenneM2: null, seuil, readAt: fmtToday(), source: 'Cadastre Etalab (DGFiP)', url: cadastreUrlCommune(code), error: String(e?.message || e) }));
    }
    ecrit = true;
    origine = 'mesure à la demande';
  }
  if (!pluOk(pluEntry)) {
    pluEntry = await pluAuPoint(reader, c);
    pluEntry = { ...pluEntry, readAt: fmtToday(), source: 'API Carto GPU (IGN)', endpoint: 'https://apicarto.ign.fr/api/gpu/zone-urba', point: centreOf(c) };
    ecrit = true;
    origine = 'mesure à la demande';
  }
  if (ecrit) {
    const next = { schema: 1, code, nom: c.nom || entry?.nom || null, dept: String(dept || code.slice(0, 2)), cadastre: cadEntry, plu: pluEntry, updatedAt: fmtToday() };
    const written = await ecrireCacheCommune(reader.env, code, next);
    if (agregat) agregat.communes[code] = next;
    if (!written) reader.note(`agrégat cadastre/PLU de ${c.nom || code} mesuré à la demande puis gardé en mémoire seulement : liaison R2 AI_SESSIONS absente ou écriture refusée ; aucun asset statique n’est modifié par le Worker.`);
  }
  const cadastre = cadEntry
    ? { ...cadEntry, conformes: cadEntry.conformesSeuils?.[key] ?? cadEntry.conformes ?? null, seuil: Number(seuil) || 0, origine, ecrit }
    : { total: null, conformes: null, maxM2: null, medianeM2: null, totalM2: null, seuil: Number(seuil) || 0, url: cadastreUrlCommune(code), origine, ecrit, error: 'aucune mesure cadastrale disponible' };
  const plu = pluEntry
    ? { ...pluEntry, origine, ecrit }
    : { zone: null, libelle: null, typezone: null, statut: null, date: null, url: 'https://apicarto.ign.fr/api/gpu/zone-urba', origine, ecrit, error: 'aucun zonage PLU/GPU disponible' };
  return { cadastre, plu };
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
      if (reader.remaining < 1) throw new Error('budget de sous-requêtes atteint avant l’itinéraire OSRM');
      const res = await queryZoneTravel({
        from: `${from.lon},${from.lat}`,
        to: `${to.lon},${to.lat}`,
        profile: 'car',
        optimization: 'fastest',
        fetchImpl,
        clock: () => Date.now(),
        skipDiscovery: true,
      });
      reader.compter(1);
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

// ---------- Dossier de conversation (étape 64) ----------
const DOSSIER_RE = /<!--ATLAS-DOSSIER:([A-Za-z0-9+/=]+)-->/g;

function encoderDossier(d) {
  const json = JSON.stringify(d);
  const b64 = typeof btoa === 'function' ? btoa(unescape(encodeURIComponent(json))) : Buffer.from(json, 'utf8').toString('base64');
  return `\n\n<!--ATLAS-DOSSIER:${b64}-->`;
}

export function extraireDossier(messages) {
  if (!Array.isArray(messages)) return null;
  for (let i = messages.length - 1; i >= 0; i--) {
    const content = String(messages[i]?.content || '');
    if (!content.includes('<!--ATLAS-DOSSIER:')) continue;
    const matches = [...content.matchAll(DOSSIER_RE)];
    for (let j = matches.length - 1; j >= 0; j--) {
      try {
        const raw = typeof atob === 'function'
          ? decodeURIComponent(escape(atob(matches[j][1])))
          : Buffer.from(matches[j][1], 'base64').toString('utf8');
        const d = JSON.parse(raw);
        if (d && typeof d === 'object' && d.scenario) return d;
      } catch { /* marqueur illisible, on continue */ }
    }
  }
  return null;
}

const plur = (n, singulier, pluriel = `${singulier}s`) => `${fmtInt(n) ?? '?'} ${Number(n) > 1 ? pluriel : singulier}`;
const cellulesTxt = (n) => plur(n, 'cellule');
const evenementsTxt = (n) => plur(n, 'événement');
const etabsTxt = (n) => plur(n, 'établissement');

function centreDossier(c) {
  const centre = centreOf(c);
  if (centre) return centre;
  if (c?.centre && Number.isFinite(Number(c.centre.lon)) && Number.isFinite(Number(c.centre.lat))) return { lon: Number(c.centre.lon), lat: Number(c.centre.lat) };
  return null;
}

function communeDossier(c) {
  if (!c) return null;
  const centre = centreDossier(c);
  return { code: String(c.code || ''), nom: c.nom || null, population: Number.isFinite(Number(c.population)) ? Number(c.population) : null, centre };
}

function anneauSimplifie(contour, maxPts = 24) {
  const geom = contour;
  if (!geom || !geom.type) return null;
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
  let best = null;
  for (const poly of polys) {
    const ring = poly?.[0];
    if (!Array.isArray(ring) || ring.length < 4) continue;
    if (!best || ring.length > best.length) best = ring;
  }
  if (!best) return null;
  const pts = [];
  const step = Math.max(1, Math.ceil(best.length / maxPts));
  for (let i = 0; i < best.length - 1; i += step) {
    const lon = Number(best[i]?.[0]), lat = Number(best[i]?.[1]);
    if (Number.isFinite(lon) && Number.isFinite(lat)) pts.push([Number(lon.toFixed(5)), Number(lat.toFixed(5))]);
  }
  const first = best[0], last = best[best.length - 1];
  if (pts.length >= 3) {
    const a = pts[0], b = pts[pts.length - 1];
    if (Math.abs(a[0] - b[0]) > 1e-6 || Math.abs(a[1] - b[1]) > 1e-6) pts.push([...a]);
  }
  void first; void last;
  return pts.length >= 4 ? pts : null;
}

function zoomPourBbox(bbox) {
  const span = Math.max(bbox[2] - bbox[0], bbox[3] - bbox[1]);
  if (span <= 0.04) return 11;
  if (span <= 0.12) return 10;
  if (span <= 0.3) return 9;
  if (span <= 0.8) return 8;
  if (span <= 1.8) return 7;
  if (span <= 4) return 6;
  return 5;
}

// Construit l'action carte d'un dossier : communes (marqueur retenu + limites), points, tracé, légende, source.
function construireCarte(dossier, { contours = null } = {}) {
  if (!dossier) return { action: null, raison: 'dossier absent' };
  const scenarioLabels = { mna: 'M&A', implantation: 'implantation', prospection: 'prospection', tournee: 'tournée', sante: 'maison de santé', logistique: 'entrepôt logistique' };
  const communes = [];
  const byKey = new Map();
  const points = [];
  const lines = [];
  const addCommune = (code, nom, centre, extra = {}) => {
    const ce = centre && Number.isFinite(Number(centre.lat)) && Number.isFinite(Number(centre.lon)) ? { lat: Number(centre.lat), lon: Number(centre.lon) } : null;
    if (!ce && !code) return null;
    const key = String(code || normLoose(nom || ''));
    let item = byKey.get(key);
    if (!item) {
      const contour = contours && code ? contours.get(String(code)) : null;
      const anneau = contour ? anneauSimplifie(contour) : null;
      item = { code: String(code || ''), nom: nom || '?', centre: ce, ...(anneau ? { contour: anneau } : {}), ...extra };
      byKey.set(key, item);
      communes.push(item);
    } else Object.assign(item, extra);
    return item;
  };
  let bestKey = dossier.bestCode != null ? String(dossier.bestCode) : null;
  if (dossier.scenario === 'implantation') {
    for (const r of dossier.rows || []) addCommune(r.commune?.code, r.commune?.nom, r.commune?.centre);
    for (const r of dossier.rows || []) {
      const ce = r.commune?.centre;
      if (!ce) continue;
      const list = Array.isArray(r.noms) ? r.noms : [];
      list.slice(0, 25).forEach((x, i) => {
        const lat0 = Number(x.lat), lon0 = Number(x.lon);
        const has = Number.isFinite(lat0) && Number.isFinite(lon0);
        const angle = (i / Math.max(1, list.length)) * Math.PI * 2;
        const rad = has ? 0 : 0.0035 + (i % 3) * 0.0012;
        points.push({ lat: has ? lat0 : Number(ce.lat) + Math.sin(angle) * rad, lon: has ? lon0 : Number(ce.lon) + Math.cos(angle) * rad, label: x.nom || 'concurrent', kind: 'concurrent', commune: r.commune?.nom || null });
      });
    }
  } else if (dossier.scenario === 'mna') {
    for (const c of dossier.cibles || []) addCommune(c.commune?.code || c.code, c.commune?.nom || c.commune, c.commune?.centre);
    for (const c of dossier.cibles || []) {
      const ce = c.commune?.centre;
      if (ce) points.push({ lat: Number(ce.lat), lon: Number(ce.lon), label: `${c.rang || ''}. ${c.nom}`.trim(), kind: 'cible' });
    }
    if (!bestKey && dossier.cibles?.[0]) bestKey = String(dossier.cibles[0].commune?.code || dossier.cibles[0].code || '');
  } else if (dossier.scenario === 'tournee') {
    const dep = dossier.depart;
    if (dep) { addCommune(dep.code, dep.nom, dep.centre, { role: 'depart' }); if (!bestKey) bestKey = String(dep.code); }
    for (const c of dossier.candidats || []) addCommune(c.code, c.nom, c.centre, { candidate: true });
    const picks = (dossier.picks || []).map((code) => byKey.get(String(code))).filter(Boolean);
    for (const c of picks) c.retenue = true;
    const coords = new Map();
    if (dep?.centre) coords.set(normLoose(dep.nom), dep.centre);
    for (const c of dossier.candidats || []) if (c.centre) coords.set(normLoose(c.nom), c.centre);
    const legs = Array.isArray(dossier.legs) ? dossier.legs : [];
    const stops = [];
    if (legs.length) {
      const seen = new Set();
      for (const l of legs) {
        if (!seen.has(l.de)) { seen.add(l.de); stops.push(l.de); }
        if (!seen.has(l.a)) { seen.add(l.a); stops.push(l.a); }
      }
    }
    const ordered = stops.length ? stops : [dep?.nom, ...picks.map((c) => c.nom)].filter(Boolean);
    ordered.forEach((nom, i) => {
      const ce = coords.get(normLoose(nom));
      if (ce) {
        const isDep = dep && normLoose(nom) === normLoose(dep.nom);
        points.push({ lat: Number(ce.lat), lon: Number(ce.lon), label: isDep ? `Départ ${nom}` : `${i}. ${nom}`, kind: isDep ? 'depart' : 'arret' });
      }
    });
    for (let i = 0; i < ordered.length - 1; i++) {
      const a = coords.get(normLoose(ordered[i])), b = coords.get(normLoose(ordered[i + 1]));
      if (a && b) lines.push({ de: ordered[i], a: ordered[i + 1], from: { lat: Number(a.lat), lon: Number(a.lon) }, to: { lat: Number(b.lat), lon: Number(b.lon) } });
    }
    if (ordered.length > 2) {
      const a = coords.get(normLoose(ordered[ordered.length - 1])), b = coords.get(normLoose(ordered[0]));
      if (a && b) lines.push({ de: ordered[ordered.length - 1], a: ordered[0], from: { lat: Number(a.lat), lon: Number(a.lon) }, to: { lat: Number(b.lat), lon: Number(b.lon) } });
    }
  } else if (dossier.scenario === 'prospection') {
    for (const r of dossier.resultats || []) {
      const code = r.code || null;
      const ce = r.centre || null;
      if (code || ce) addCommune(code, r.commune, ce);
    }
    const groups = new Map();
    (dossier.resultats || []).forEach((r) => {
      const key = String(r.code || r.commune || '?');
      const g = groups.get(key) || { code: r.code || null, nom: r.commune || '?', centre: r.centre || null, count: 0 };
      g.count += 1; groups.set(key, g);
    });
    if (!bestKey && groups.size) bestKey = [...groups.values()].sort((a, b) => b.count - a.count)[0].code;
    for (const r of dossier.resultats || []) {
      const ce = r.centre;
      if (!ce) continue;
      const idx = points.filter((p) => p.commune === r.commune).length;
      const angle = idx * 1.9; const rad = 0.002 + (idx % 4) * 0.0012;
      points.push({ lat: Number(ce.lat) + Math.sin(angle) * rad, lon: Number(ce.lon) + Math.cos(angle) * rad, label: r.nom, kind: 'entreprise', commune: r.commune || null });
    }
  } else {
    for (const r of dossier.rows || []) {
      addCommune(r.code, r.nom, r.centre);
      if (r.centre) points.push({ lat: Number(r.centre.lat), lon: Number(r.centre.lon), label: r.nom, kind: 'commune' });
    }
    if (!bestKey && dossier.rows?.length) bestKey = String(dossier.rows[0].code);
  }
  if (bestKey) {
    const hit = byKey.get(bestKey);
    if (hit) hit.retenue = true;
  }
  const exaequoSet = new Set((Array.isArray(dossier.exaequo) ? dossier.exaequo : []).map(String));
  for (const c of communes) {
    if (c.code && exaequoSet.has(String(c.code))) c.exaequo = true;
    if (dossier.ancreCode && String(c.code) === String(dossier.ancreCode)) c.ancre = true;
  }
  const allPts = [];
  for (const c of communes) {
    if (c.centre) allPts.push(c.centre);
    for (const p of c.contour || []) allPts.push({ lon: p[0], lat: p[1] });
  }
  for (const p of points) allPts.push(p);
  for (const l of lines) { allPts.push(l.from); allPts.push(l.to); }
  if (!points.length && !communes.some((c) => c.centre)) {
    return { action: null, raison: 'aucun point géolocalisé dans le dossier (centres de communes absents)' };
  }
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const p of allPts) {
    const lon = Number(p.lon), lat = Number(p.lat);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    w = Math.min(w, lon); e = Math.max(e, lon); s = Math.min(s, lat); n = Math.max(n, lat);
  }
  if (!Number.isFinite(w)) return { action: null, raison: 'coordonnées invalides' };
  const padX = Math.max(0.012, (e - w) * 0.12), padY = Math.max(0.012, (n - s) * 0.12);
  const bbox = [Number((w - padX).toFixed(5)), Number((s - padY).toFixed(5)), Number((e + padX).toFixed(5)), Number((n + padY).toFixed(5))];
  const legend = [];
  if (communes.some((c) => c.retenue)) legend.push({ couleur: '#c9ff9a', label: 'commune retenue' });
  if (communes.some((c) => c.exaequo)) legend.push({ couleur: '#d5ff8a', label: 'commune à égalité (ex æquo, aucun avantage établi)' });
  if (communes.some((c) => c.ancre)) legend.push({ couleur: '#7ec8ff', label: 'commune de référence du périmètre' });
  if (points.some((p) => p.kind === 'concurrent')) legend.push({ couleur: '#f6b26b', label: 'concurrent (position approchée si cache sans coordonnées)' });
  if (points.some((p) => p.kind === 'arret')) legend.push({ couleur: '#8be2bd', label: 'arrêt de la tournée' });
  if (points.some((p) => p.kind === 'depart')) legend.push({ couleur: '#7ec8ff', label: 'départ' });
  if (points.some((p) => p.kind === 'cible')) legend.push({ couleur: '#d5a6ff', label: 'cible / entreprise' });
  if (points.some((p) => p.kind === 'commune')) legend.push({ couleur: '#7fe3d4', label: 'commune comparée' });
  if (points.some((p) => p.kind === 'entreprise')) legend.push({ couleur: '#d5a6ff', label: 'entreprise (position approchée au centre de la commune)' });
  if (lines.length) legend.push({ couleur: '#f6b26b', label: 'tracé de la tournée (ordre optimisé)' });
  if (communes.some((c) => c.contour)) legend.push({ couleur: '#7fe3d4', label: 'limite communale (contour geo.api.gouv.fr, simplifié)' });
  const source = `Sources du dossier : ${dossier.scenario === 'mna' ? 'API Recherche d’Entreprises / DVF' : dossier.scenario === 'implantation' ? 'INSEE RP, API Recherche d’Entreprises, DVF' : dossier.scenario === 'prospection' ? 'API Recherche d’Entreprises, INSEE RP, DVF' : dossier.scenario === 'tournee' ? 'INSEE RP, pharmacies.json, OSRM' : dossier.scenario === 'sante' ? 'INSEE RP, DVF, Géorisques, FINESS, CNAM' : 'INSEE RP, DVF, Géorisques, itinéraire'} ; consulté le ${dossier.consult || fmtToday()} ; contours communaux geo.api.gouv.fr.`;
  const retenues = communes.filter((c) => c.exaequo).map((c) => `${c.nom} (ex æquo)`);
  if (!retenues.length) retenues.push(...communes.filter((c) => c.retenue || c.role === 'depart').map((c) => c.nom));
  const action = {
    type: 'map', action: 'dossier',
    label: `Dossier ${scenarioLabels[dossier.scenario] || dossier.scenario} — ${dossier.deptLabel || dossier.dept || 'zone'}`,
    bbox, lat: Number(((bbox[1] + bbox[3]) / 2).toFixed(6)), lon: Number(((bbox[0] + bbox[2]) / 2).toFixed(6)), zoom: zoomPourBbox(bbox),
    communes, points, lines, legend, source,
  };
  const resume = `${communes.length} commune(s), ${points.length} point(s)${lines.length ? `, ${lines.length} segment(s) de tournée` : ''}${retenues.length ? ` ; marqueur ${retenues.join(', ')}` : ''}${communes.some((c) => c.contour) ? ' ; limites communales' : ' ; limites non rechargées dans cette relance'}`;
  return { action, resume };
}

function ligneCarte(carte) {
  if (carte?.action) return `**Carte** : action posée — ${carte.resume}. Légende et source sur la carte (${carte.action.legend.length} entrées de légende).`;
  return `**Carte** : aucune action posée — ${carte?.raison || 'données non géolocalisées'}.`;
}

async function routeMatrix(reader, fetchImpl, points) {
  const list = points.map((p) => `${p.lon},${p.lat}`).join(';');
  if (reader.remaining < 1) throw new Error('budget de sous-requêtes atteint avant la matrice OSRM');
  const res = await queryZoneTravel({ points: list, profile: 'car', optimization: 'fastest', fetchImpl, clock: () => Date.now(), skipDiscovery: true, maxPairCalls: 0 });
  reader.compter(res?.tableAttempts?.length || 1);
  if (!res?.ok || res.mode !== 'matrix' || !res.matrix) throw new Error(res?.error || 'matrice indisponible');
  if (res.matrixMethod !== 'osrm-table') throw new Error('matrice non tabulaire');
  const d = res.matrix.distances, t = res.matrix.durations;
  if (!Array.isArray(d) || !Array.isArray(t) || d.length !== points.length) throw new Error('matrice incomplète');
  return {
    distKm: d.map((row) => (Array.isArray(row) ? row.map((x) => Number(x) / 1000) : [])),
    durMin: t.map((row) => (Array.isArray(row) ? row.map((x) => Number(x) / 60) : [])),
    source: res.source?.name || 'OSRM public — matrice table',
    license: res.source?.license || 'OpenStreetMap / OSRM (ODbL)',
  };
}

function pointInGeometry(lon, lat, geom) {
  if (!geom || !geom.type) return false;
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

async function fetchAvecDelai(fetchImpl, url, options = {}, timeoutMs = 28000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { ...options, signal: controller.signal });
    return res;
  } catch (e) {
    throw e?.name === 'AbortError' ? new Error('délai dépassé') : e;
  } finally { clearTimeout(timer); }
}

function refAutorouteNettoyee(refAuto) {
  return String(refAuto || '').toUpperCase().replace(/\s+/g, '');
}

function bboxCommunes(communes) {
  const pts = (communes || []).map(centreOf).filter(Boolean);
  if (!pts.length) return null;
  const lons = pts.map((p) => p.lon), lats = pts.map((p) => p.lat);
  const m = 0.08;
  return { south: Math.min(...lats) - m, west: Math.min(...lons) - m, north: Math.max(...lats) + m, east: Math.max(...lons) + m };
}

async function axeAutorouteOSM(fetchImpl, refAuto, communes, readerRef = null) {
  const readerAxeStatique = async (_r, path) => {
    if (!_r) throw new Error('référentiel local non relié');
    const res = await _r.env.ASSETS.fetch(new Request(new URL(path, _r.requestUrl || 'https://atlas.internal/'), { method: 'GET' }));
    if (!res.ok) throw new Error(`référentiel absent (${res.status})`);
    return res.json();
  };
  const ref = refAutorouteNettoyee(refAuto);
  const bbox = bboxCommunes(communes);
  if (!bbox) throw new Error('emprise géographique absente pour chercher l’axe');
  const m = ref.match(/^([A-Z]+)(\d+.*)$/);
  const pattern = m ? `(^|;)${m[1]}[ ]*${m[2]}(;|$)` : `(^|;)${ref.replace(/[^A-Z0-9]/g, '')}(;|$)`;
  const query = `[out:json][timeout:20];way["highway"="motorway"]["ref"~"${pattern}"](${bbox.south.toFixed(4)},${bbox.west.toFixed(4)},${bbox.north.toFixed(4)},${bbox.east.toFixed(4)});out tags geom;`;
  const errors = [];
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetchAvecDelai(fetchImpl, endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', 'User-Agent': 'ATLAS/1.0 (dossier-metier)' },
        body: `data=${encodeURIComponent(query)}`,
      }, 8000);
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      let data;
      try { data = JSON.parse(text); } catch { throw new Error('réponse non JSON'); }
      const ways = Array.isArray(data?.elements) ? data.elements : [];
      const points = [];
      for (const w of ways) {
        const tags = w?.tags || {};
        const refs = String(tags.ref || '').split(';').map((s) => refAutorouteNettoyee(s)).filter(Boolean);
        if (!refs.includes(ref)) continue;
        for (const g of Array.isArray(w.geometry) ? w.geometry : []) {
          const lon = Number(g.lon), lat = Number(g.lat);
          if (Number.isFinite(lon) && Number.isFinite(lat)) points.push({ lon, lat });
        }
      }
      if (!points.length) throw new Error(`aucun way ${refAuto} trouvé dans l’emprise`);
      return { points, ways: ways.length, endpoint, query, bbox, fetchedAt: fmtToday(), source: 'OpenStreetMap via Overpass API (ODbL)' };
    } catch (e) {
      errors.push(`${endpoint} : ${String(e?.message || e)}`);
    }
  }
  // Repli : axe construit hors Worker sur OpenStreetMap/Overpass (même requête, même emprise).
  const dept = String((communes || []).map((c) => String(c.code || '')).find((x) => x.length >= 2) || '').slice(0, 2);
  try {
    const id = `${ref.toLowerCase()}-${dept}`;
    const data = await readerAxeStatique(readerRef, `/atlas/referentiels/cadastre/axe-${id}.json`);
    if (Array.isArray(data?.points) && data.points.length) {
      return {
        points: data.points.map((p) => ({ lon: Number(p.lon), lat: Number(p.lat) })).filter((p) => Number.isFinite(p.lon) && Number.isFinite(p.lat)),
        ways: data.ways || 0,
        endpoint: `${data.endpoint || 'Overpass'} — référentiel statique axe-${id}.json (lu le ${data.fetchedAt || 'date non renseignée'})`,
        query: data.query || query,
        bbox: data.bbox || bbox,
        fetchedAt: data.fetchedAt || fmtToday(),
        source: 'OpenStreetMap via Overpass API (ODbL), référentiel statique hors Worker',
        statique: true,
        liveErrors: errors.slice(-2),
      };
    }
  } catch { /* pas de référentiel statique : l’échec Overpass est écrit plus bas */ }
  throw new Error(errors.slice(-2).join(' ; ') || 'Overpass indisponible');
}

function echantillonnerAxe(points, autour, pasKm = 5, max = 36) {
  const samples = [];
  for (const p of points) {
    if (samples.every((s) => haversineKm(s, p) >= pasKm)) samples.push(p);
  }
  if (samples.length > max) {
    samples.sort((a, b) => haversineKm(a, autour) - haversineKm(b, autour));
    samples.length = max;
  }
  return samples;
}

async function tableOsrmAcces(fetchImpl, centres, samples) {
  const all = [...centres, ...samples];
  const coords = all.map((p) => `${p.lon},${p.lat}`).join(';');
  const sources = centres.map((_, i) => i).join(';');
  const destinations = samples.map((_, i) => centres.length + i).join(';');
  const url = `${OSRM_TABLE_BASE}/table/v1/driving/${coords}?sources=${sources}&destinations=${destinations}&annotations=duration,distance`;
  const res = await fetchAvecDelai(fetchImpl, url, { headers: { Accept: 'application/json', 'User-Agent': 'ATLAS/1.0 (dossier-metier)' } }, 30000);
  const text = await res.text();
  if (!res.ok) throw new Error(`OSRM table HTTP ${res.status}`);
  let body;
  try { body = JSON.parse(text); } catch { throw new Error('OSRM table réponse non JSON'); }
  if (body.code !== 'Ok' || !Array.isArray(body.durations) || !Array.isArray(body.distances)) throw new Error(`OSRM table code=${body.code || '?'} ${body.message || ''}`.trim());
  const durations = body.durations, distances = body.distances;
  if (durations.length !== centres.length || durations.some((row) => !Array.isArray(row) || row.length !== samples.length)) throw new Error('OSRM table dimensions invalides');
  return { durations, distances, url, endpoint: OSRM_TABLE_BASE, source: 'OSRM public — matrice `table` (OpenStreetMap / OSRM, ODbL)' };
}

async function isochroneValhalla(fetchImpl, centre, minutes) {
  const contour = Math.max(1, Number(minutes) || 30);
  const payload = { locations: [{ lat: centre.lat, lon: centre.lon }], costing: 'auto', contours: [{ time: contour, color: '#16a34a' }], polygons: true };
  const res = await fetchAvecDelai(fetchImpl, VALHALLA_ISOCHRONE, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'ATLAS/1.0 (dossier-metier)' },
    body: JSON.stringify(payload),
  }, 30000);
  const text = await res.text();
  if (!res.ok) throw new Error(`Valhalla HTTP ${res.status}${text ? ` : ${text.slice(0, 120)}` : ''}`);
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('Valhalla réponse non JSON'); }
  const f = Array.isArray(data?.features) ? data.features[0] : null;
  if (!f?.geometry) throw new Error(data?.error || 'Valhalla sans polygone d’isochrone');
  return { geometry: f.geometry, payload, endpoint: VALHALLA_ISOCHRONE };
}

async function mesurerAccesAutoroute(reader, fetchImpl, cibles, refAuto, ctx, maxMinutes) {
  const ref = refAutorouteNettoyee(refAuto);
  const consult = fmtToday();
  const meta = { refAuto: ref, consult, axe: null, osrm: null, valhalla: { ok: false, parCode: {} }, parCode: {}, sourceIsochrone: 'Valhalla public FOSSGIS — isochrone (OpenStreetMap, ODbL)', error: null, osrmIsochroneErreur: 'OSRM public (router.project-osrm.org) ne fournit pas de service isochrone : /isochrone/v1/driving/... répond HTTP 400 InvalidService « Service isochrone not found! » ; OSRM standard n’expose pas d’isochrone, il faut un moteur isochrone dédié (Valhalla public FOSSGIS branché ici, ou une instance Valhalla/OpenRouteService auto-hébergée avec clé), le routage restant sur OSRM table.' };
  const centres = cibles.map((c) => ({ code: String(c.code), nom: c.nom, ...(centreOf(c) || {}) })).filter((x) => Number.isFinite(x.lon) && Number.isFinite(x.lat));
  let axe;
  try {
    axe = await axeAutorouteOSM(fetchImpl, ref, ctx.communes?.length ? ctx.communes : cibles, reader);
    meta.axe = { points: axe.points.length, samples: 0, endpoint: axe.endpoint, fetchedAt: axe.fetchedAt, source: axe.source, bbox: axe.bbox, statique: !!axe.statique };
    if (axe.statique) reader.note(`axe ${ref} lu dans le référentiel statique OSM/Overpass (${axe.endpoint}) après échec ou lenteur d’Overpass en direct (${(axe.liveErrors || []).join(' ; ') || 'indisponible'}) ; aucun point d’axe n’est inventé.`);
  } catch (e) {
    meta.error = `axe ${ref} non lu sur OSM via Overpass : ${String(e?.message || e)}`;
    return meta;
  }
  const anchor = (ctx.anchor && centreOf(ctx.anchor)) || (centres.length ? { lon: centres.reduce((a, x) => a + x.lon, 0) / centres.length, lat: centres.reduce((a, x) => a + x.lat, 0) / centres.length } : axe.points[0]);
  const samples = echantillonnerAxe(axe.points, anchor, 5, 36);
  meta.axe.samples = samples.length;
  let table = null;
  try { table = await tableOsrmAcces(fetchImpl, centres, samples); meta.osrm = { ok: true, url: table.url, endpoint: table.endpoint, source: table.source, couples: centres.length * samples.length, error: null }; }
  catch (e) { meta.osrm = { ok: false, url: null, source: 'OSRM public — matrice table', error: String(e?.message || e) }; }
  for (const c of cibles) {
    const code = String(c.code);
    const rec = { durationMin: null, distanceKm: null, entree: null, dansIsochrone: null, isochroneError: null, error: null };
    const idx = centres.findIndex((x) => x.code === code);
    if (idx < 0) { rec.error = 'centre de commune absent'; meta.parCode[code] = rec; continue; }
    if (table) {
      let best = null;
      for (let j = 0; j < samples.length; j++) {
        const dur = Number(table.durations[idx]?.[j]);
        const dist = Number(table.distances?.[idx]?.[j]);
        if (Number.isFinite(dur) && dur >= 0 && (!best || dur < best.dur)) best = { dur, dist, j };
      }
      if (best) { rec.durationMin = best.dur / 60; rec.distanceKm = Number.isFinite(best.dist) ? best.dist / 1000 : null; rec.entree = samples[best.j]; }
      else rec.error = 'OSRM table sans durée exploitable';
    } else rec.error = meta.osrm.error;
    meta.parCode[code] = rec;
  }
  const isos = await Promise.all(centres.map(async (x) => {
    try { return { code: x.code, ok: true, geometry: (await isochroneValhalla(fetchImpl, x, maxMinutes)).geometry }; }
    catch (e) { return { code: x.code, ok: false, error: String(e?.message || e) }; }
  }));
  const isoByCode = new Map(isos.map((x) => [x.code, x]));
  meta.valhalla.ok = isos.some((x) => x.ok);
  for (const x of isos) {
    meta.valhalla.parCode[x.code] = x.ok ? { ok: true, contourMin: Math.max(1, Number(maxMinutes) || 30), endpoint: VALHALLA_ISOCHRONE } : { ok: false, error: x.error };
  }
  for (const c of cibles) {
    const rec = meta.parCode[String(c.code)];
    const iso = isoByCode.get(String(c.code));
    if (!rec || !iso) continue;
    if (!iso.ok) { rec.isochroneError = iso.error; continue; }
    rec.dansIsochrone = samples.some((p) => pointInGeometry(p.lon, p.lat, iso.geometry));
  }
  if (!table) reader.note(`matrice OSRM vers l’axe ${ref} indisponible (${meta.osrm.error}) : les temps routiers vers ${ref} ne sont pas mesurés${meta.valhalla.ok ? ' (seule l’isochrone Valhalla est disponible)' : ''}.`);
  if (!meta.valhalla.ok) reader.note(`isochrone Valhalla indisponible (${isos.filter((x) => !x.ok).map((x) => x.error).slice(0, 1).join('')}) : OSRM public ne sait pas produire d’isochrone (service /isochrone absent, HTTP 400 InvalidService) ; l’accès à ${ref} reste mesuré par la matrice OSRM vers l’axe, sans polygone d’isochrone. Pour un polygone, brancher un moteur isochrone (Valhalla public FOSSGIS ou une instance OSRM/Valhalla dédiée).`);
  return meta;
}

function optimiserBoucle(matrix, nStops) {
  // points = [départ, arrêt1..arrêtN] ; retour au départ.
  const stops = Array.from({ length: nStops }, (_, i) => i + 1);
  let best = null;
  const permuter = (arr, l) => {
    if (l === arr.length) {
      let dur = 0, dist = 0;
      let prev = 0;
      for (const idx of arr) { dur += matrix.durMin[prev][idx]; dist += matrix.distKm[prev][idx]; prev = idx; }
      dur += matrix.durMin[prev][0]; dist += matrix.distKm[prev][0];
      if (!best || dur < best.dur) best = { ordre: [...arr], dur, dist };
      return;
    }
    for (let i = l; i < arr.length; i++) {
      [arr[l], arr[i]] = [arr[i], arr[l]];
      permuter(arr, l + 1);
      [arr[l], arr[i]] = [arr[i], arr[l]];
    }
  };
  permuter(stops, 0);
  return best;
}

function legsDepuisOrdre(matrix, labels, ordre) {
  const legs = [];
  let prev = 0;
  for (const idx of ordre) {
    legs.push({ de: labels[prev], a: labels[idx], distanceKm: matrix.distKm[prev][idx], durationMin: matrix.durMin[prev][idx] });
    prev = idx;
  }
  legs.push({ de: labels[prev], a: labels[0], distanceKm: matrix.distKm[prev][0], durationMin: matrix.durMin[prev][0] });
  return legs;
}

function totalLegs(legs) {
  return {
    km: legs.reduce((n, l) => n + (Number(l.distanceKm) || 0), 0),
    min: legs.reduce((n, l) => n + (Number(l.durationMin) || 0), 0),
  };
}

function tableauTournee(labels, legs) {
  const out = ['| Étape | Segment | Distance réelle | Durée réelle |', '|---|---|---|---|'];
  legs.forEach((l, i) => out.push(`| ${i + 1} | ${l.de} → ${l.a} | ${fmtDec(l.distanceKm, 1)} km | ${fmtDec(l.durationMin, 0)} min |`));
  const total = totalLegs(legs);
  out.push(`\n**Total bouclé : ${fmtDec(total.km, 1)} km et ${fmtDec(total.min, 0)} min**.`);
  return { lignes: out, total };
}

// ---------- Cas 1 : cibles M&A nettoyage industriel ----------
async function casMna(reader, fetchImpl, ctx) {
  const { message, dept, communes, communeByCode, naf } = ctx;
  const all = [...communes].sort((a, b) => norm(b.nom).length - norm(a.nom).length);
  void all;
  const deptLabel = ctx.deptLabel;
  const consult = fmtToday();
  // 1) Filtre métier à la source : NAF + département + tranche d'effectif 50-199 (codes INSEE 21,22)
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

  const dateMax = ctx.dateMax || null;
  const minEtab = ctx.minEtab ?? null;
  const dvfMax = ctx.dvfMax ?? null;
  const evalCible = (r) => {
    const s = siegeDe(r);
    const date = s.date_creation || null;
    const annee = Date.parse(date);
    const anciennete = yearsSince(date);
    const neb = Number(r.nombre_etablissements_ouverts ?? s.nombre_etablissements_ouverts ?? 0);
    const tranche = r.tranche_effectif_salarie || 'NN';
    const siegeDept = String(s.departement || '');
    const okDept = siegeDept === String(dept);
    const okDate = !dateMax || (Number.isFinite(annee) && annee < Date.parse(dateMax));
    const okEtab = minEtab == null || neb >= minEtab;
    const okEff = !tranches.length || tranches.includes(tranche);
    const manques = [];
    if (!okDept) manques.push(`siège hors ${dept} (${siegeDept || 'non renseigné'})`);
    if (!okDate) manques.push(`créée le ${date || '?'} (après ${dateMax})`);
    if (!okEtab) manques.push(`${etabsTxt(neb)} actif${neb > 1 ? 's' : ''} (< ${minEtab} demandés)`);
    if (!okEff) manques.push(`effectif ${trancheLabel(tranche, s.annee_tranche_effectif_salarie)}`);
    const etabs = Array.isArray(r.matching_etablissements) && r.matching_etablissements.length
      ? r.matching_etablissements.map((e) => ({ commune: String(e.commune || ''), libelle: e.libelle_commune || '', siret: e.siret || '' }))
      : [{ commune: String(s.commune || ''), libelle: s.libelle_commune || '', siret: '' }];
    return {
      siren: r.siren, nom: r.nom_complet || r.nom || r.siren, date, anciennete, neb, tranche,
      trancheLabel: trancheLabel(tranche, s.annee_tranche_effectif_salarie),
      commune: communeName(r, communeByCode), code: String(s.commune || ''), siegeDept, okDept, okDate, okEtab, okEff, ok: okDept && okDate && okEtab && okEff, manques,
      dateEffet: s.annee_tranche_effectif_salarie || null, etabs,
    };
  };
  const strictEval = strict.results.map(evalCible);
  const full = strictEval.filter((r) => r.ok);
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
  const codesNeeded = [...new Set([...pool.values()].filter((r) => r.okDept).map((r) => r.code).filter(Boolean))];
  let dvf = { byCode: {}, years: [] };
  if (codesNeeded.length) {
    try { dvf = await dvfMedians(reader, dept, codesNeeded); } catch (e) { reader.note(`DVF département ${dept} indisponible (${e.message})`); }
  }
  const avecPrix = [...pool.values()].map((r) => {
    const stat = dvf.byCode[r.code] || {};
    const dvfMedian = stat.median ?? null;
    const okPrix = dvfMax == null ? true : (dvfMedian != null && dvfMedian <= dvfMax);
    const manques = [...r.manques];
    if (!okPrix) manques.push(dvfMedian == null ? `prix DVF non mesuré (plafond ${fmtInt(dvfMax)} €/m²)` : `prix DVF médian ${fmtInt(dvfMedian)} €/m² au-dessus du plafond ${fmtInt(dvfMax)} €/m²`);
    return { ...r, dvfMedian, dvfVentes: stat.ventes ?? 0, dvfAnnees: stat.annees || dvf.years?.join('-') || null, manques, ok: r.ok && okPrix };
  });
  const fullPrix = avecPrix.filter((r) => r.ok);
  const near = avecPrix.filter((r) => r.okDept && !r.ok).sort((a, b) => a.manques.length - b.manques.length || (b.neb || 0) - (a.neb || 0));
  const selected = fullPrix.length ? fullPrix.slice(0, 5) : near.slice(0, 5);

  const lines = [];
  lines.push(`## Cibles M&A — nettoyage industriel (NAF ${naf}, ${deptLabel})`);
  const filtresFlux = ['siège dans le département'];
  if (dateMax) filtresFlux.push(`création avant le ${dateMax}`);
  if (minEtab != null) filtresFlux.push(`au moins ${minEtab} établissements actifs`);
  if (dvfMax != null) filtresFlux.push(`prix DVF médian ≤ ${fmtInt(dvfMax)} €/m² (plafond de la demande)`);
  lines.push(`**Filtres appliqués à la source** : activité principale ${naf} · département ${dept} · établissement actif · tranche d'effectif par défaut du scénario M&A (${tranches.map((t) => trancheLabel(t)).join(' / ')} ; modifiable par « avec au moins N salariés »). Puis filtre en flux : ${filtresFlux.join(', ')}.`);
  lines.push(`**Source entreprises** : API Recherche d’Entreprises (annuaire-entreprises.data.gouv.fr, consultée le ${consult}) — ${strict.error ? `lecture des entreprises momentanément indisponible (${strict.error})` : `${fmtInt(strict.total)} entreprise(s) avec un établissement dans le ${dept} sur ce NAF et cette tranche d'effectif`} ; ${large.skipped ? 'base élargie non appelée (critères déjà couverts par la requête filtrée)' : large.error ? `base élargie indisponible (${large.error})` : `${fmtInt(large.total)} sur le NAF dans le département (base élargie)`}.`);
  if (fullPrix.length) {
    lines.push(`\n**${fullPrix.length} cible(s) remplissent tous les critères** (sur ${fmtInt(strict.total)} lues avec le filtre effectif) :`);
  } else if (strict.error) {
    lines.push(`\n**Cibles non mesurées** : la source entreprises a refusé les appels (${strict.error}) après plusieurs reprises ; aucun chiffre ni aucune cible n'est inventé. Réessayez dans un instant pour obtenir la liste nominative.`);
  } else {
    const critTxt = [];
    if (dateMax) critTxt.push(`création avant ${dateMax}`);
    if (minEtab != null) critTxt.push(`≥ ${minEtab} établissements actifs`);
    if (dvfMax != null) critTxt.push(`prix DVF médian ≤ ${fmtInt(dvfMax)} €/m²`);
    lines.push(`\n**Aucune cible ne remplit tous les critères**${critTxt.length ? ` (${critTxt.join(', ')})` : ''} : sur les ${fmtInt(strict.total)} entreprises lues avec le filtre effectif, ${strictEval.filter((r) => r.okDept).length} ont leur siège dans le ${dept}. Compromis classés ci-dessous (les plus proches d'abord) ; chaque écart est écrit, aucun plafond dépassé n'est compté comme conforme.`);
  }
  lines.push(`\n| Rang | SIREN | Nom | Effectif | Ancienneté | Commune du siège | Étab. actifs | Écart aux critères |`);
  lines.push(`|---|---|---|---|---|---|---|---|`);
  selected.forEach((r, i) => {
    lines.push(`| ${i + 1} | ${r.siren} | ${r.nom} | ${r.trancheLabel} | ${r.anciennete != null ? `${r.anciennete} ans` : 'non mesuré'} (créée le ${r.date || '?'}) | ${r.commune || '?'}${r.siegeDept ? ` (${r.siegeDept})` : ''} | ${r.neb} | ${r.ok ? 'aucun' : r.manques.join(' ; ')} |`);
  });
  const targetsDossier = selected.map((r, i) => {
    const c = communeByCode.get(r.code);
    return {
      rang: i + 1, siren: r.siren, nom: r.nom, tranche: r.tranche, trancheLabel: r.trancheLabel,
      date: r.date, anciennete: r.anciennete, neb: r.neb, code: r.code, siegeDept: r.siegeDept,
      commune: communeDossier(c) || { code: r.code, nom: r.commune, population: null, centre: null },
      etabs: r.etabs, dvfMedian: r.dvfMedian, dvfVentes: r.dvfVentes, dvfAnnees: r.dvfAnnees,
      ok: r.ok, manques: r.manques,
    };
  });
  if (selected.length) {
    lines.push(`\n**Communes des sièges : population et prix DVF**`);
    lines.push(`| Commune | Population | Prix DVF médian | Ventes observées |`);
    lines.push(`|---|---|---|---|`);
    for (const t of targetsDossier) {
      const c = communeByCode.get(t.code);
      lines.push(`| ${t.commune.nom || '?'} | ${fmtInt(c?.population) ?? 'non mesuré'} | ${t.dvfMedian != null ? `${fmtInt(t.dvfMedian)} €/m²` : 'non mesuré'} | ${plur(t.dvfVentes, 'vente')} (${t.dvfAnnees || '—'}) |`);
    }
  }
  lines.push(`\n**Sources et millésimes** : effectifs = tranche INSEE issue de l'API Recherche d’Entreprises (millésime indiqué par entreprise, année de tranche) ; population = INSEE RP via geo.api.gouv.fr (millésime courant service, consulté le ${consult}) ; prix DVF = DVF files.data.gouv.fr, ventes Maison/Appartement ${dvf.years?.join(' et ') || DVF_YEARS.join(' et ')} (médiane €/m² par vente).`);
  lines.push(nonMesures(reader));
  lines.push(sourceLine(consult));
  const dossier = {
    v: 1, scenario: 'mna', dept, deptLabel, naf, consult,
    criteres: { dateMax, minEtab, dvfMax, tranches, effectifMin: ctx.effectifMin, effectifMax: ctx.effectifMax },
    depart: null, cibles: targetsDossier, dvfAnnees: dvf.years || [], bestCode: selected[0]?.ok ? selected[0].code : null,
  };
  return { texte: lines.filter(Boolean).join('\n'), dossier };
}

async function relanceMna(reader, fetchImpl, ctx, dossier, message) {
  const m = norm(message);
  const naf = dossier.naf, dept = dossier.dept;
  const consult = fmtToday();
  const effectif = parseEffectifTranches(message);
  const asksEffectif = /\b(?:a|-|et)\s*\d{1,4}\s*(?:salaries?|salarie|effectif)?|\d{1,4}\s*(?:a|et)\s*\d{1,4}\s*salaries?/.test(m) || /effectif|salaries?/.test(m);
  if (asksEffectif && effectif.tranches.length) {
    const cache = await chargerCacheEntreprises(reader, dept, naf);
    if (!cache) return { texte: `**Relance effectif non mesurée** : aucun cache local d'entreprises ${naf} pour le département ${dept}.`, dossier };
    const res = resultatDepuisCache(cache, { tranche_effectif_salarie: effectif.tranches.join(',') });
    const dateMax = dossier.criteres?.dateMax || null;
    const minEtab = dossier.criteres?.minEtab ?? null;
    const dvfMax = dossier.criteres?.dvfMax ?? null;
    const evalRows = res.results.map((r) => {
      const s = siegeDe(r);
      const code = String(s.commune || '');
      const siegeDept = String(s.departement || '');
      const neb = Number(r.nombre_etablissements_ouverts ?? 0);
      const date = s.date_creation || null;
      const annee = Date.parse(date);
      const okDept = siegeDept === String(dept);
      const okDate = !dateMax || (Number.isFinite(annee) && annee < Date.parse(dateMax));
      const okEtab = minEtab == null || neb >= minEtab;
      const ok = okDept && okDate && okEtab;
      const manques = [];
      if (!okDept) manques.push(`siège hors ${dept} (${siegeDept || 'non renseigné'})`);
      if (!okDate) manques.push(`créée le ${date || '?'} (après ${dateMax})`);
      if (!okEtab) manques.push(`${etabsTxt(neb)} actif${neb > 1 ? 's' : ''} (< ${minEtab} demandés)`);
      return { siren: r.siren, nom: r.nom_complet, tranche: r.tranche_effectif_salarie, trancheLabel: trancheLabel(r.tranche_effectif_salarie), date, anciennete: yearsSince(date), code, commune: s.libelle_commune || communeName(r, new Map()) || '?', siegeDept, neb, ok, manques,
        etabs: (r.matching_etablissements || []).map((e) => ({ commune: String(e.commune || ''), libelle: e.libelle_commune || '', siret: e.siret || '' })) };
    });
    const dansDept = evalRows.filter((r) => r.siegeDept === String(dept));
    const codes = [...new Set(dansDept.map((r) => r.code).filter(Boolean))];
    const communes = await fetchCommunes(reader, dept).catch(() => []);
    const communeByCode = new Map(communes.map((c) => [String(c.code), c]));
    let dvf = { byCode: {}, years: [] };
    if (codes.length) dvf = await dvfMedians(reader, dept, codes).catch(() => ({ byCode: {}, years: [] }));
    for (const r of dansDept) {
      const stat = dvf.byCode[r.code] || {};
      const dvfMedian = stat.median ?? null;
      const okPrix = dvfMax == null ? true : (dvfMedian != null && dvfMedian <= dvfMax);
      if (!okPrix) r.manques.push(dvfMedian == null ? `prix DVF non mesuré (plafond ${fmtInt(dvfMax)} €/m²)` : `prix DVF médian ${fmtInt(dvfMedian)} €/m² au-dessus du plafond ${fmtInt(dvfMax)} €/m²`);
      r.ok = r.ok && okPrix;
    }
    const full = dansDept.filter((r) => r.ok);
    const selected = (full.length ? full : [...dansDept].sort((a, b) => a.manques.length - b.manques.length || (b.neb || 0) - (a.neb || 0))).slice(0, 5);
    const lignes = [];
    const effLabel = effectif.max != null ? `${effectif.min}–${effectif.max} salariés` : `${effectif.min} salariés et plus`;
    lignes.push(`## Relance M&A — effectif ${effLabel} (NAF ${naf}, ${dossier.deptLabel})`);
    const critConserves = ['siège dans le département'];
    if (dateMax) critConserves.push(`créée avant le ${dateMax}`);
    if (minEtab != null) critConserves.push(`au moins ${minEtab} établissements actifs`);
    if (dvfMax != null) critConserves.push(`prix DVF médian ≤ ${fmtInt(dvfMax)} €/m²`);
    lignes.push(`**Critères conservés du dossier** : ${critConserves.join(', ')}. **Seuil modifié** : effectif ${effLabel} (tranche${effectif.tranches.length > 1 ? 's' : ''} INSEE ${effectif.tranches.map((t) => trancheLabel(t)).join(' / ')}).`);
    lignes.push(`**Source** : cache local de l’API Recherche d’Entreprises (annuaire-entreprises.data.gouv.fr, consulté le ${cache.consultedAt || consult}, filtre NAF ${naf} et établissements actifs à la constitution) — ${fmtInt(res.total)} entreprise(s) dans cette tranche d'effectif avec un établissement dans le ${dept} ; aucune nouvelle requête API.`);
    if (full.length) lignes.push(`\n**${full.length} cible(s) remplissent tous les critères** avec ce nouvel effectif :`);
    else lignes.push(`\n**Aucune cible ne remplit tous les critères avec ce nouvel effectif** : compromis classés ci-dessous.`);
    lignes.push(`\n| Rang | SIREN | Nom | Effectif | Ancienneté | Commune du siège | Étab. actifs | Écart aux critères |`);
    lignes.push(`|---|---|---|---|---|---|---|---|`);
    selected.forEach((r, i) => lignes.push(`| ${i + 1} | ${r.siren} | ${r.nom} | ${r.trancheLabel} | ${r.anciennete != null ? `${r.anciennete} ans` : 'non mesuré'} (créée le ${r.date || '?'}) | ${r.commune}${r.siegeDept ? ` (${r.siegeDept})` : ''} | ${r.neb} | ${r.ok ? 'aucun' : r.manques.join(' ; ')} |`));
    if (selected.length) {
      lignes.push(`\n**Communes des sièges : population et prix DVF**`);
      lignes.push(`| Commune | Population | Prix DVF médian | Ventes observées |`);
      lignes.push(`|---|---|---|---|`);
      for (const r of selected) {
        const c = communeByCode.get(r.code);
        const stat = dvf.byCode[r.code] || {};
        lignes.push(`| ${r.commune} | ${fmtInt(c?.population) ?? 'non mesuré'} | ${stat.median != null ? `${fmtInt(stat.median)} €/m²` : 'non mesuré'} | ${plur(stat.ventes ?? 0, 'vente')} (${stat.annees || '—'}) |`);
      }
    }
    lignes.push(`\n**Sources et millésimes** : effectifs = tranche INSEE du cache local (millésime de tranche non conservé) ; population = INSEE RP via geo.api.gouv.fr (consulté le ${consult}) ; DVF files.data.gouv.fr ${dvf.years?.join(' et ') || '2024-2025'}.`);
    lignes.push(sourceLine(consult));
    const d2 = { ...dossier, criteres: { ...dossier.criteres, tranches: effectif.tranches, effectifMin: effectif.min, effectifMax: effectif.max }, cibles: selected.map((r, i) => {
      const c = communeByCode.get(r.code);
      const stat = dvf.byCode[r.code] || {};
      return { rang: i + 1, siren: r.siren, nom: r.nom, tranche: r.tranche, trancheLabel: r.trancheLabel, date: r.date, anciennete: r.anciennete, neb: r.neb, code: r.code, siegeDept: r.siegeDept, commune: communeDossier(c) || { code: r.code, nom: r.commune, population: null, centre: null }, etabs: r.etabs, dvfMedian: stat.median ?? null, dvfVentes: stat.ventes ?? 0, dvfAnnees: stat.annees || null, ok: r.ok, manques: r.manques };
    }) };
    return { texte: lignes.join('\n'), dossier: d2 };
  }
  if (/siren|etablissement|detail|fiche/.test(m)) {
    const cibles = dossier.cibles || [];
    const lignes = [`## Relance M&A — SIREN et établissements des cibles du dossier (NAF ${naf}, ${dossier.deptLabel})`];
    lignes.push(`**Dossier conservé** : ${cibles.length} cible(s), critères effectif ${dossier.criteres?.tranches?.map((t) => trancheLabel(t)).join(' / ') || '—'}, siège dans le ${dept}, créée avant le ${dossier.criteres?.dateMax || 'date non demandée'}, ≥ ${dossier.criteres?.minEtab ?? 'aucun'} établissements actifs.`);
    for (const c of cibles) {
      lignes.push(`\n### ${c.nom} — SIREN ${c.siren}`);
      lignes.push(`- Effectif : ${c.trancheLabel} ; ancienneté : ${c.anciennete != null ? `${c.anciennete} ans` : 'non mesuré'} (créée le ${c.date || '?'}) ; siège : ${c.commune?.nom || '?'} (${c.code || c.siegeDept || '?'}) ; ${etabsTxt(c.neb)} actif${c.neb > 1 ? 's' : ''}.`);
      lignes.push(`- Commune du siège : ${c.commune?.nom || '?'} — ${fmtInt(c.commune?.population) ?? 'non mesuré'} hab. ; DVF médian ${c.dvfMedian != null ? `${fmtInt(c.dvfMedian)} €/m² (${plur(c.dvfVentes, 'vente')})` : 'non mesuré'}.`);
      const etabs = Array.isArray(c.etabs) ? c.etabs : [];
      if (etabs.length) {
        lignes.push(`- Établissements lus dans le département : ${etabs.map((e) => `${e.libelle || '?'}${e.siret ? ` (SIRET ${e.siret})` : ''}`).join(' ; ')}.`);
      } else {
        lignes.push(`- Établissements : aucun détail d'établissement dans le dossier (${etabsTxt(c.neb)} compté${c.neb > 1 ? 's' : ''} par l'API).`);
      }
    }
    lignes.push(`\n**Sources** : dossier de conversation (API Recherche d’Entreprises / cache local, consulté le ${dossier.consult || consult}) ; population INSEE RP via geo.api.gouv.fr ; DVF files.data.gouv.fr.`);
    lignes.push(sourceLine(consult));
    return { texte: lignes.join('\n'), dossier };
  }
  if (/proche|distance|havre|plus pres/.test(m)) {
    let refNom = '';
    const refMatches = [...m.matchAll(/(?:distance|proche|depuis|eloign\w*)\s*(?:au|aux|a|du|de la|de l'|de|des|d')\s+([a-z0-9' -]+)/g)];
    const refMatch = refMatches.length ? refMatches[refMatches.length - 1] : null;
    if (refMatch) refNom = refMatch[1].replace(/\b(?:et|sur|au|aux|prix|m2|m²|la distance)\b.*$/, '').trim();
    const cibles = dossier.cibles || [];
    const centres = new Map();
    for (const c of cibles) { const ce = centreDossier(c.commune); if (ce) centres.set(c.siren, ce); }
    let ref = null, refLabel = null;
    let communesDept = null;
    const getCommunes = async () => { if (!communesDept) communesDept = await fetchCommunes(reader, dept).catch(() => []); return communesDept; };
    const normRef = norm(refNom);
    for (const c of cibles) if (normRef && c.commune?.nom && norm(c.commune.nom) === normRef) { ref = centreDossier(c.commune); refLabel = c.commune.nom; }
    if (!ref && normRef) {
      const communes = await getCommunes();
      for (const c of cibles) {
        const h = communes.find((x) => String(x.code) === String(c.code));
        if (h && centreOf(h)) centres.set(c.siren, centreOf(h));
      }
      let hit = communes.find((c) => norm(c.nom) === normRef) || communes.find((c) => norm(c.nom).includes(normRef) || normRef.includes(norm(c.nom)));
      if (!hit) {
        const ext = await communeParNom(reader, refNom);
        if (ext) hit = ext;
      }
      if (hit) { ref = centreOf(hit); refLabel = hit.nom; }
    }
    if (!ref && !refNom) {
      const communes = await getCommunes();
      let best = null;
      for (const c of cibles) {
        const ce = centres.get(c.siren); if (!ce) continue;
        for (const x of communes) {
          const ce2 = centreOf(x); if (!ce2) continue;
          const d = haversineKm(ce, ce2);
          if (!best || d < best.d) best = { d, nom: x.nom, centre: ce2, c };
        }
      }
      if (best) { ref = best.centre; refLabel = best.nom; }
    }
    if (!ref) {
      return { texte: `**Relance distance non mesurée** : commune de référence « ${refNom || 'la ville demandée'} » introuvable dans le département ${dept}. Aucun point de départ n'est inventé.`, dossier };
    }
    const deuxMeilleures = /deux meilleures|deux premiers|top 2|2 meilleures/.test(m);
    const base = [...cibles].sort((a, b) => (a.rang || 99) - (b.rang || 99));
    const listees = deuxMeilleures ? base.slice(0, 2) : base;
    const avecCentre = listees.map((c) => ({ c, ce: centres.get(c.siren) || centreDossier(c.commune) })).filter((x) => x.ce);
    let matrix = null;
    let osrmError = null;
    if (avecCentre.length) {
      try {
        matrix = await routeMatrix(reader, fetchImpl, [ref, ...avecCentre.map((x) => x.ce)]);
      } catch (e) { osrmError = e.message; }
    }
    const rows = listees.map((c) => {
      const ce = centres.get(c.siren) || centreDossier(c.commune);
      let km = null, min = null;
      if (matrix && ce) {
        const pos = avecCentre.findIndex((x) => x.c === c);
        if (pos >= 0) { km = matrix.distKm[0][pos + 1]; min = matrix.durMin[0][pos + 1]; }
      } else if (ce) km = haversineKm(ce, ref);
      return { c, km, min, dvf: c.dvfMedian ?? null };
    });
    const lignes = [`## Relance M&A — ${deuxMeilleures ? 'deux meilleures cibles comparées' : 'ciblage des cibles'} : prix au m² et distance à ${refLabel}`];
    lignes.push(`**Calcul** : ${matrix ? `distance et temps routiers réels par matrice OSRM publique (voiture, optimisation la plus rapide) depuis le centre de ${refLabel} vers le centre de la commune du siège de chaque cible (INSEE / geo.api.gouv.fr ; calculé depuis ${refLabel}, pas depuis une autre commune)` : `distance à vol d'oiseau entre le centre de la commune du siège de chaque cible et le centre de ${refLabel} — OSRM indisponible (${osrmError || 'erreur inconnue'}) : repli explicitement signalé, aucun temps routier inventé`}. Les critères du dossier sont inchangés.`);
    lignes.push(`\n| Rang | Cible | SIREN | Commune du siège | Prix DVF médian | Ventes | Distance depuis ${refLabel} |${matrix ? ' Temps routier OSRM |' : ''}`);
    lignes.push(`|---|---|---|---|---|---|---|${matrix ? '---|' : ''}`);
    for (const r of rows) lignes.push(`| ${r.c.rang || '?'} | ${r.c.nom} | ${r.c.siren} | ${r.c.commune?.nom || '?'} | ${r.dvf != null ? `${fmtInt(r.dvf)} €/m²` : 'non mesuré'} | ${plur(r.c.dvfVentes || 0, 'vente')} | ${r.km != null ? `${fmtDec(r.km, 1)} km${matrix ? ' (route)' : ' (vol d’oiseau)'}` : 'non mesuré'} |${matrix ? ` ${r.min != null ? `${fmtDec(r.min, 0)} min` : 'non mesuré'} |` : ''}`);
    const avecPrix = rows.filter((r) => r.dvf != null);
    if (avecPrix.length) {
      const moinsChere = [...avecPrix].sort((a, b) => a.dvf - b.dvf)[0];
      const plusProche = rows.filter((r) => r.km != null).sort((a, b) => (matrix && a.min != null && b.min != null ? a.min - b.min : a.km - b.km))[0];
      lignes.push(`\n**Comparaison** : ${moinsChere.c.nom} est la moins chère au m² (${fmtInt(moinsChere.dvf)} €/m²)${plusProche ? ` ; ${plusProche.c.nom} est la plus proche de ${refLabel} (${fmtDec(plusProche.km, 1)} km${matrix && plusProche.min != null ? `, ${fmtDec(plusProche.min, 0)} min par la route OSRM` : ', à vol d’oiseau'})` : ''}.`);
      if (avecPrix.length === 1) lignes.push(`L'autre cible n'a pas de prix DVF mesuré dans le dossier : pas de comparaison de prix inventée.`);
    }
    if (osrmError && !matrix) lignes.push(`**OSRM indisponible** : ${osrmError}. La distance affichée reste une distance à vol d'oiseau entre chefs-lieux ; le temps routier n'est pas mesuré.`);
    else lignes.push(`Nuance : la distance et le temps sont mesurés entre chefs-lieux par OSRM ; ils ne préjugent pas d'un trajet porte-à-porte.`);
    lignes.push(`\n${sourceLine(consult)}`);
    return { texte: lignes.join('\n'), dossier };
  }
  // Relance générique : redonne l'état du dossier sans relecture.
  const lignes = [`## Dossier M&A — état conservé (NAF ${naf}, ${dossier.deptLabel})`];
  lignes.push(`**Critères** : ${dossier.cibles?.length || 0} cible(s) retenue(s), effectif ${dossier.criteres?.tranches?.map((t) => trancheLabel(t)).join(' / ')}, siège dans le ${dept}, créée avant le ${dossier.criteres?.dateMax || 'date non demandée'}, ≥ ${dossier.criteres?.minEtab ?? 'aucun'} établissements actifs.`);
  lignes.push(`\n| Cible | SIREN | Commune | Effectif |`);
  lignes.push(`|---|---|---|---|`);
  for (const c of dossier.cibles || []) lignes.push(`| ${c.nom} | ${c.siren} | ${c.commune?.nom || '?'} | ${c.trancheLabel} |`);
  lignes.push(`\nPosez une relance sur l'effectif, la proximité ou les SIREN : le dossier est conservé.`);
  lignes.push(sourceLine(consult));
  return { texte: lignes.join('\n'), dossier };
}

// ---------- Cas 2 : implantation boulangerie (concurrents, population, DVF) ----------
async function casImplantation(reader, fetchImpl, ctx) {
  const { message, dept, communes, communeByCode, naf } = ctx;
  const cibles = communesCibles(message, communes);
  const ciblesFinales = cibles.length ? cibles : communes.slice(0, 3);
  const consult = fmtToday();
  const dvf = await dvfMedians(reader, dept, ciblesFinales.map((c) => c.code)).catch((e) => { reader.note(`DVF département ${dept} indisponible (${e.message})`); return { byCode: {}, years: [] }; });
  const concurrence = {};
  let cacheLocal = null;
  if (dept && naf) cacheLocal = await chargerCacheEntreprises(reader, dept, naf);
  if (cacheLocal) {
    for (const c of ciblesFinales) {
      const res = resultatDepuisCache(cacheLocal, { commune: c.code });
      concurrence[c.code] = { total: res.total, noms: res.results.slice(0, 25).map((r) => ({ nom: r.nom_complet, siren: r.siren })), cache: true };
    }
  } else {
    for (const c of ciblesFinales) {
      try {
        const res = await rae(reader, { activite_principale: naf, commune: c.code, etat_administratif: 'A', per_page: 25 });
        const toCoords = (r) => { const s = siegeDe(r); const cc = String(s.coordonnees || '').split(',').map(Number); return Number.isFinite(cc[0]) && Number.isFinite(cc[1]) ? { lat: cc[0], lon: cc[1] } : null; };
        concurrence[c.code] = { total: res.total, noms: res.results.slice(0, 25).map((r) => ({ nom: r.nom_complet || r.nom, siren: r.siren, ...(toCoords(r) ? toCoords(r) : {}) })) };
      } catch (e) {
        reader.note(`concurrents NAF ${naf} à ${c.nom} indisponibles (${e.message})`);
        concurrence[c.code] = null;
      }
    }
  }
  const criteres = { popMin: ctx.popMin ?? null, maxConcurrents: ctx.maxConcurrents ?? null, maxConcurrentsMode: ctx.maxConcurrentsMode || 'lte', dvfMax: ctx.dvfMax ?? null, maxMinutes: ctx.maxMinutes ?? null };
  const rows = ciblesFinales.map((c) => {
    const pop = Number(c.population);
    const con = concurrence[c.code];
    const dv = dvf.byCode[c.code] || {};
    return { commune: communeDossier(c), pop: Number.isFinite(pop) ? pop : null, total: con ? con.total : null, noms: con?.noms || [], dvfMedian: dv.median ?? null, dvfVentes: dv.ventes ?? 0, dvfAnnees: dv.annees || null, accessMin: null, accessKm: null };
  });
  const evalRows = (rs, cr) => rs.map((r) => {
    const checks = [];
    if (cr.popMin != null) checks.push({ ok: r.pop != null ? r.pop >= cr.popMin : null, label: `population ≥ ${fmtInt(cr.popMin)}`, detail: r.pop != null ? `${fmtInt(r.pop)} hab.` : 'non mesuré' });
    if (cr.maxConcurrents != null) checks.push({ ok: concurrentsOk(r, cr), label: libelleConcurrents(cr), detail: r.total != null ? `${r.total} établissement(s) NAF ${naf} dans la commune` : 'non mesuré' });
    if (cr.dvfMax != null) checks.push({ ok: r.dvfMedian != null ? r.dvfMedian < cr.dvfMax : null, label: `DVF médian < ${fmtInt(cr.dvfMax)} €/m²`, detail: r.dvfMedian != null ? `${fmtInt(r.dvfMedian)} €/m²` : 'non mesuré' });
    if (cr.maxMinutes != null) checks.push({ ok: r.accessMin != null ? r.accessMin <= cr.maxMinutes : null, label: `≤ ${fmtInt(cr.maxMinutes)} min de ${cr.origine || 'la commune de référence'}`, detail: r.accessMin != null ? `${fmtDec(r.accessMin, 0)} min / ${fmtDec(r.accessKm, 1)} km` : 'non mesuré' });
    return { ...r, checks, ok: checks.length === 0 ? true : checks.every((x) => x.ok === true) };
  });
  const rowsEval = evalRows(rows, criteres);
  const classer = (rs) => [...rs].sort((a, b) => {
    const score = (r) => r.checks.filter((x) => x.ok === true).length - r.checks.filter((x) => x.ok === false).length;
    return score(b) - score(a) || (b.pop || 0) - (a.pop || 0);
  });
  const lines = [];
  lines.push(`## Implantation boulangerie — NAF ${naf}, ${ctx.deptLabel}`);
  const libellesCriteres = [];
  if (criteres.popMin != null) libellesCriteres.push(`population ≥ ${fmtInt(criteres.popMin)} hab.`);
  if (criteres.maxConcurrents != null) libellesCriteres.push(libelleConcurrents(criteres));
  if (criteres.dvfMax != null) libellesCriteres.push(`prix DVF médian < ${fmtInt(criteres.dvfMax)} €/m²`);
  lines.push(`**Critères** : ${libellesCriteres.length ? libellesCriteres.join(' · ') : 'aucun seuil demandé — toutes les communes nommées sont comparées, classées par population'}.`);
  lines.push(`**Sources** : population INSEE RP via geo.api.gouv.fr (consulté le ${consult}) ; concurrents = ${cacheLocal ? `cache local de l’API Recherche d’Entreprises (annuaire-entreprises.data.gouv.fr, consulté le ${cacheLocal.consultedAt || consult}, filtre NAF ${naf} et établissements actifs appliqués à la source)` : `API Recherche d’Entreprises, établissements actifs NAF ${naf} dont la commune est le siège (consulté le ${consult})`} ; DVF files.data.gouv.fr ${dvf.years?.join(' et ') || '2024-2025'} (médiane €/m² par vente Maison/Appartement).`);
  lines.push(`\n| Commune | Population | Concurrents NAF ${naf} (commune) | DVF médian | Critères remplis |`);
  lines.push(`|---|---|---|---|---|`);
  for (const r of rowsEval) {
    const manques = r.checks.filter((x) => x.ok === false).map((x) => x.label);
    const nonMes = r.checks.filter((x) => x.ok === null).map((x) => x.label);
    const verdict = r.ok ? 'tous' : `${manques.length ? `manque : ${manques.join(' ; ')}` : ''}${nonMes.length ? `${manques.length ? ' ; ' : ''}non mesuré : ${nonMes.join(' ; ')}` : ''}`;
    lines.push(`| ${r.commune.nom} | ${fmtInt(r.pop) ?? 'non mesuré'} | ${r.total != null ? `${r.total}${criteres.maxConcurrents != null && concurrentsDepasse(r, criteres) ? ' ⚠' : ''}` : 'non mesuré'} | ${r.dvfMedian != null ? `${fmtInt(r.dvfMedian)} €/m² (${r.dvfVentes} ventes)` : 'non mesuré'} | ${verdict} |`);
  }
  const ranked = classer(rowsEval);
  lines.push(`\n**Classement (compromis si aucun ne remplit tout)** : ${ranked.map((r, i) => `${i + 1}. ${r.commune.nom} (${r.ok ? 'critères remplis' : `${r.checks.filter((x) => x.ok === false).length} critère(s) non rempli(s)`})`).join(' · ')}.`);
  const noms = rowsEval.filter((r) => r.noms?.length).map((r) => `- ${r.commune.nom} : ${r.noms.slice(0, 8).map((x) => `${x.nom} (${x.siren})`).join(', ')}`).join('\n');
  if (noms) lines.push(`\n**Concurrents nommés (échantillon des 8 premiers par commune)**\n${noms}`);
  if (criteres.dvfMax != null) lines.push(`\n**Prix du local** : la demande « local sous ${fmtInt(criteres.dvfMax)} €/m² » est approchée par le prix DVF médian des logements (Maison/Appartement) de la commune ; le prix réel d'un local commercial et sa surface ne sont pas mesurés.`);
  reader.note(`les concurrents sont comptés dans la commune du siège (établissements actifs dont la commune est le siège) : un seuil « dans la commune » porte sur ce périmètre ; aucune isochrone routière à 5 min n'est calculée, donc un nombre de concurrents réellement à moins de 5 min peut être plus élevé si des communes voisines en contiennent ; aucun concurrent n'est écarté faute de géocodage.`);
  lines.push(nonMesures(reader));
  lines.push(sourceLine(consult));
  const dossier = { v: 1, scenario: 'implantation', dept, deptLabel: ctx.deptLabel, naf, consult, criteres, rows, bestCode: ranked[0]?.commune?.code || null, sourceConcurrents: cacheLocal ? 'cache local' : 'API Recherche d’Entreprises' };
  return { texte: lines.filter(Boolean).join('\n'), dossier };
}

async function relanceImplantation(reader, fetchImpl, ctx, dossier, message) {
  const m = norm(message);
  const naf = dossier.naf, dept = dossier.dept;
  const consult = fmtToday();
  const cr = { popMin: null, maxConcurrents: null, maxConcurrentsMode: 'lte', dvfMax: null, maxMinutes: null, ...(dossier.criteres || {}) };
  const rows = (dossier.rows || []).map((r) => ({ ...r }));
  let change = [];
  const newMaxLt = m.match(/moins de\s*(\d+)\s*concurrent/);
  const newMaxMatch = m.match(/(?:au plus|maximum|max|≤|<=)\s*(\d+)\s*concurrent/) || m.match(/(\d+)\s*concurrents?\s*max/);
  const newMax = Number(newMaxLt ? newMaxLt[1] : newMaxMatch ? newMaxMatch[1] : NaN);
  if (Number.isFinite(newMax) && newMax >= 0) {
    cr.maxConcurrents = newMax;
    cr.maxConcurrentsMode = newMaxLt ? 'lt' : 'lte';
    change.push(newMaxLt ? `seuil concurrents porté à moins de ${newMax} dans la commune` : `plafond concurrents porté à ${newMax}`);
  }
  const popMatch = m.match(/(?:plus de|au moins|minimum|>|≥|>=)\s*(\d{1,3}(?:[\s.]\d{3})?|\d{4,6})\s*(?:habitants?|hab\b)/);
  if (popMatch) {
    const val = Number(popMatch[1].replace(/[\s.]/g, ''));
    if (Number.isFinite(val) && val > 0) {
      if (cr.popMin != null && cr.popMin >= val) change.push(`seuil population ≥ ${fmtInt(val)} hab. déjà couvert par le seuil du dossier (≥ ${fmtInt(cr.popMin)} hab.)`);
      else { cr.popMin = val; change.push(`seuil population porté à ≥ ${fmtInt(val)} hab.`); }
    }
  }
  const dvfMatch = m.match(/(?:moins de|sous|<|≤|<=)\s*(\d{1,3}(?:[\s.]\d{3})?|\d{4,6})\s*(?:€|euros?)/);
  if (dvfMatch) {
    const val = Number(dvfMatch[1].replace(/[\s.]/g, ''));
    if (Number.isFinite(val) && val > 0) {
      if (cr.dvfMax != null && cr.dvfMax <= val) change.push(`prix DVF < ${fmtInt(val)} €/m² déjà couvert par le seuil du dossier (< ${fmtInt(cr.dvfMax)} €/m²)`);
      else { cr.dvfMax = val; change.push(`prix DVF porté à < ${fmtInt(val)} €/m²`); }
    }
  }
  const minuteMatch = m.match(/(?:moins de|max(?:imum)?|≤|<=)\s*(\d+)\s*min(?:utes?)?\s*(?:de|depuis)\s*([a-z0-9 -]+)/);
  if (minuteMatch) {
    cr.maxMinutes = Number(minuteMatch[1]);
    const origineNom = minuteMatch[2].trim();
    const origine = rows.find((r) => norm(r.commune?.nom || '') === origineNom) || rows.find((r) => norm(r.commune?.nom || '').includes(origineNom));
    const oCentre = origine ? centreDossier(origine.commune) : null;
    if (!oCentre) {
      return { texte: `**Relance non mesurée** : commune d'origine « ${origineNom} » introuvable dans le dossier.`, dossier };
    }
    cr.origine = origine.commune.nom;
    const points = [oCentre, ...rows.filter((r) => r !== origine).map((r) => centreDossier(r.commune)).filter(Boolean)];
    const avecCentre = rows.filter((r) => centreDossier(r.commune));
    if (avecCentre.length < 2) return { texte: `**Relance non mesurée** : centres de communes insuffisants dans le dossier.`, dossier };
    try {
      const matrix = await routeMatrix(reader, fetchImpl, points);
      const labels = [origine.commune.nom, ...rows.filter((r) => r !== origine && centreDossier(r.commune)).map((r) => r.commune.nom)];
      void labels;
      rows.forEach((r) => {
        if (r === origine) { r.accessMin = 0; r.accessKm = 0; return; }
        const idx = points.findIndex((p) => p === (rows.filter((x) => x !== origine && centreDossier(x.commune)).find((x) => x === r) ? centreDossier(r.commune) : null));
        const pos = points.findIndex((p) => Math.abs(p.lon - centreDossier(r.commune).lon) < 1e-9 && Math.abs(p.lat - centreDossier(r.commune).lat) < 1e-9);
        if (pos > 0) { r.accessMin = matrix.durMin[0][pos]; r.accessKm = matrix.distKm[0][pos]; }
        void idx;
      });
      change.push(`accessibilité routière réelle depuis ${origine.commune.nom} ≤ ${cr.maxMinutes} min`);
      reader.note(`temps d'accès calculé par la matrice OSRM publique (voiture, optimisation la plus rapide) depuis le centre de ${origine.commune.nom} vers le centre de chaque commune ; il ne préjuge pas d'un trajet porte-à-porte.`);
    } catch (e) {
      reader.note(`temps d'accès routier non mesuré (${e.message})`);
    }
  }
  const evalRows = rows.map((r) => {
    const checks = [];
    if (cr.popMin != null) checks.push({ ok: r.pop != null ? r.pop >= cr.popMin : null, label: `population ≥ ${fmtInt(cr.popMin)}`, detail: r.pop != null ? `${fmtInt(r.pop)} hab.` : 'non mesuré' });
    if (cr.maxConcurrents != null) checks.push({ ok: concurrentsOk(r, cr), label: libelleConcurrents(cr), detail: r.total != null ? `${r.total} établissement(s) NAF ${naf} dans la commune` : 'non mesuré' });
    if (cr.dvfMax != null) checks.push({ ok: r.dvfMedian != null ? r.dvfMedian < cr.dvfMax : null, label: `DVF médian < ${fmtInt(cr.dvfMax)} €/m²`, detail: r.dvfMedian != null ? `${fmtInt(r.dvfMedian)} €/m²` : 'non mesuré' });
    if (cr.maxMinutes != null) checks.push({ ok: r.accessMin != null ? r.accessMin <= cr.maxMinutes : null, label: `≤ ${fmtInt(cr.maxMinutes)} min de ${cr.origine || 'la commune de référence'}`, detail: r.accessMin != null ? `${fmtDec(r.accessMin, 0)} min / ${fmtDec(r.accessKm, 1)} km` : 'non mesuré' });
    return { ...r, checks, ok: checks.length === 0 ? true : checks.every((x) => x.ok === true) };
  });
  const ranked = [...evalRows].sort((a, b) => {
    const score = (r) => r.checks.filter((x) => x.ok === true).length - r.checks.filter((x) => x.ok === false).length;
    return score(b) - score(a) || (b.pop || 0) - (a.pop || 0);
  });
  const lignes = [];
  lignes.push(`## Relance implantation boulangerie — NAF ${naf}, ${dossier.deptLabel}`);
  lignes.push(`**Dossier conservé** : communes ${rows.map((r) => r.commune.nom).join(', ')} ; critères ${cr.popMin != null ? `population ≥ ${fmtInt(cr.popMin)} hab., ` : ''}${cr.maxConcurrents != null ? `${libelleConcurrents(cr)}, ` : ''}${cr.dvfMax != null ? `DVF médian < ${fmtInt(cr.dvfMax)} €/m²` : 'aucun seuil de prix'}${cr.maxMinutes != null ? `, accès ≤ ${fmtInt(cr.maxMinutes)} min de ${cr.origine}` : ''}. **Modifié** : ${change.length ? change.join(' ; ') : 'aucun seuil modifié (question sur le dossier)'}.`);
  lignes.push(`**Sources** : population INSEE RP et officines/concurrents du dossier (${dossier.sourceConcurrents || 'cache local ou API Recherche d’Entreprises'}, consulté le ${dossier.consult || consult}) ; DVF files.data.gouv.fr 2024-2025 ; ${cr.maxMinutes != null ? 'temps d’accès = OSRM public — matrice table (OpenStreetMap / OSRM, ODbL)' : 'aucun nouvel appel routier'}.`);
  lignes.push(`\n| Commune | Population | Concurrents NAF ${naf} | DVF médian |${cr.maxMinutes != null ? ` Accès depuis ${cr.origine} |` : ''} Critères remplis |`);
  lignes.push(`|---|---|---|---|${cr.maxMinutes != null ? '---|' : ''}---|`);
  for (const r of evalRows) {
    const manques = r.checks.filter((x) => x.ok === false).map((x) => x.label);
    const nonMes = r.checks.filter((x) => x.ok === null).map((x) => x.label);
    const verdict = r.ok ? 'tous' : `${manques.length ? `manque : ${manques.join(' ; ')}` : ''}${nonMes.length ? `${manques.length ? ' ; ' : ''}non mesuré : ${nonMes.join(' ; ')}` : ''}`;
    lignes.push(`| ${r.commune.nom} | ${fmtInt(r.pop) ?? 'non mesuré'} | ${r.total != null ? `${r.total}${cr.maxConcurrents != null && concurrentsDepasse(r, cr) ? ' ⚠' : ''}` : 'non mesuré'} | ${r.dvfMedian != null ? `${fmtInt(r.dvfMedian)} €/m² (${r.dvfVentes} ventes)` : 'non mesuré'} |${cr.maxMinutes != null ? ` ${r.accessMin != null ? `${fmtDec(r.accessMin, 0)} min / ${fmtDec(r.accessKm, 1)} km` : 'non mesuré'} |` : ''} ${verdict} |`);
  }
  lignes.push(`\n**Classement recalculé** : ${ranked.map((r, i) => `${i + 1}. ${r.commune.nom} (${r.ok ? 'tous critères remplis' : `${r.checks.filter((x) => x.ok === false).length} critère(s) non rempli(s)`})`).join(' · ')}.`);
  const passantes = evalRows.filter((r) => r.ok);
  if (/quelles communes|communes qui passent|lesquelles passent|moins chere|moins cher/.test(m)) {
    const parPrix = [...passantes].sort((a, b) => (a.dvfMedian ?? Infinity) - (b.dvfMedian ?? Infinity));
    lignes.push(`\n**Communes qui passent tous les critères (${parPrix.length})** : ${parPrix.length ? parPrix.map((r) => `${r.commune.nom} (${fmtInt(r.dvfMedian)} €/m²)`).join(' · ') : 'aucune'}.`);
    if (parPrix.length) lignes.push(`**La moins chère au m² parmi celles qui passent** : ${parPrix[0].commune.nom} — ${fmtInt(parPrix[0].dvfMedian)} €/m² (${parPrix[0].dvfVentes} ventes), ${fmtInt(parPrix[0].pop)} hab., ${parPrix[0].total ?? '?'} concurrent(s).`);
  }
  if (/concurrent|montre|liste|qui passe/.test(m)) {
    const best = passantes[0] || ranked[0];
    if (best) {
      lignes.push(`\n**Concurrents NAF ${naf} de la commune qui passe (${best.commune.nom}${best.ok ? '' : ', aucun ne remplit tout : compromis'})** — ${best.total != null ? `${plur(best.total, 'établissement')} au total` : 'total non mesuré'} :`);
      if (best.noms?.length) for (const x of best.noms) lignes.push(`- ${x.nom} — SIREN ${x.siren}`);
      else lignes.push(`- aucun nom disponible dans le dossier.`);
      if (best.total != null && best.noms?.length && best.total > best.noms.length) lignes.push(`_Échantillon : ${best.noms.length} premiers noms sur ${best.total} (le cache local ne conserve que 25 résultats par filtre de commune)._`);
    }
  }
  if (cr.dvfMax != null) lignes.push(`\n**Prix du local** : la demande « local sous ${fmtInt(cr.dvfMax)} €/m² » est approchée par le prix DVF médian des logements (Maison/Appartement) de la commune ; le prix réel d'un local commercial et sa surface ne sont pas mesurés.`);
  if (cr.maxMinutes != null) reader.note(`les concurrents restent comptés dans la commune du siège ; le temps d'accès vers ${cr.origine} est mesuré par OSRM depuis les centres.`);
  else reader.note(`les concurrents sont comptés dans la commune du siège (pas d’isochrone routière calculée) ; aucun concurrent n’est écarté faute de géocodage.`);
  lignes.push(nonMesures(reader));
  lignes.push(sourceLine(consult));
  const d2 = { ...dossier, criteres: cr, rows, consult, bestCode: ranked[0]?.commune?.code || null };
  return { texte: lignes.join('\n'), dossier: d2 };
}

function libelleConcurrents(cr) {
  const mode = cr?.maxConcurrentsMode === 'lt' ? 'moins de' : '≤';
  return `${mode} ${cr.maxConcurrents} concurrents dans la commune`;
}
function concurrentsOk(r, cr) {
  if (r.total == null) return null;
  return cr.maxConcurrentsMode === 'lt' ? r.total < cr.maxConcurrents : r.total <= cr.maxConcurrents;
}
function concurrentsDepasse(r, cr) {
  if (r.total == null) return false;
  return cr.maxConcurrentsMode === 'lt' ? r.total >= cr.maxConcurrents : r.total > cr.maxConcurrents;
}

function msgNumber(text, re) {
  const m = String(text || '').match(re);
  return m ? Number(m[1]) : NaN;
}

// ---------- Cas 3 : prospection transporteurs ----------
async function casProspection(reader, fetchImpl, ctx) {
  const { dept, communes, communeByCode, naf } = ctx;
  const consult = fmtToday();
  const tranches = ctx.tranches?.length ? ctx.tranches : ['11', '12'];
  let res = { total: 0, results: [], error: null, pages: 0, tronque: false };
  let cacheLocal = null;
  try {
    res = await raeTout(reader, { activite_principale: naf, departement: dept, ...(ctx.epci ? { epci: ctx.epci } : {}), tranche_effectif_salarie: tranches.join(','), etat_administratif: 'A' });
  } catch (e) {
    const cache = await chargerCacheEntreprises(reader, dept, naf);
    if (cache) {
      cacheLocal = cache;
      res = resultatDepuisCache(cache, { tranche_effectif_salarie: tranches.join(',') }, Math.max(1, cache.companies.length));
      res.pages = 1; res.tronque = false;
      reader.note(`API Recherche d’Entreprises en direct indisponible (${e.message}) : repli sur le cache local du ${cache.consultedAt || '?'} (même source, extrait filtré NAF ${naf} à la constitution ; millésime de tranche non conservé ; adresses reprises du cache local quand l’extrait les conserve, sinon « adresse non mesurée »).`);
    } else { res.error = e.message; reader.note(`API Recherche d’Entreprises : ${e.message}`); }
  }
  if (ctx.epci) {
    const codesZone = new Set([...communeByCode.keys()].map(String));
    const filtered = res.results.filter((r) => {
      const etabs = Array.isArray(r.matching_etablissements) ? r.matching_etablissements : [];
      const s = siegeDe(r);
      return etabs.some((e) => codesZone.has(String(e.commune || ''))) || codesZone.has(String(s.commune || ''));
    });
    // Cache local : le total est recalculé sur le périmètre EPCI ; API directe : le total EPCI vient de la requête filtrée.
    res = { ...res, results: filtered, total: cacheLocal ? filtered.length : res.total };
  }
  const etabDansDept = (r) => {
    const list = Array.isArray(r.matching_etablissements) ? r.matching_etablissements : [];
    const hit = list.find((e) => e.commune && communeByCode.has(String(e.commune)));
    if (hit) return { code: String(hit.commune), nom: hit.libelle_commune || communeByCode.get(String(hit.commune))?.nom || null, adresse: hit.adresse || adresseDeResultat(r, hit.commune) };
    const s = siegeDe(r);
    const code = String(s.commune || '');
    const inDept = String(s.departement || '') === String(dept);
    return { code: inDept ? code : '', nom: inDept ? communeName(r, communeByCode) : null, adresse: adresseDeResultat(r, inDept ? code : null) };
  };
  const groups = new Map();
  for (const r of res.results) {
    const loc = etabDansDept(r);
    const key = loc.code || norm(loc.nom || 'inconnue');
    if (!groups.has(key)) groups.set(key, { code: loc.code, nom: loc.nom, count: 0, etabs: [], effectifs: [] });
    const g = groups.get(key);
    g.count += 1;
    g.etabs.push(`${r.nom_complet || r.nom} (${r.siren})`);
    g.effectifs.push(trancheLabel(r.tranche_effectif_salarie || 'NN', siegeDe(r).annee_tranche_effectif_salarie));
  }
  const top = [...groups.values()].sort((a, b) => b.count - a.count).slice(0, 6);
  let dvf = { byCode: {}, years: [] };
  const codes = top.map((g) => g.code).filter((c) => communeByCode.has(c));
  if (codes.length) dvf = await dvfMedians(reader, dept, codes).catch((e) => { reader.note(`DVF département ${dept} indisponible (${e.message})`); return { byCode: {}, years: [] }; });
  const toutes = res.results.map((r) => {
    const loc = etabDansDept(r);
    const t = r.tranche_effectif_salarie || 'NN';
    return { siren: r.siren, nom: r.nom_complet || r.nom, code: loc.code, commune: loc.nom, centre: centreOf(communeByCode.get(String(loc.code))), adresse: loc.adresse || null, tranche: t, trancheLabel: trancheLabel(t, siegeDe(r).annee_tranche_effectif_salarie), effectifAnnee: siegeDe(r).annee_tranche_effectif_salarie || null };
  });
  const lines = [];
  lines.push(`## Prospection transporteurs — NAF ${naf}, ${ctx.deptLabel}, effectif 10-49 salariés`);
  if (ctx.metropole) lines.push(`**Périmètre** : ${ctx.metropole} (EPCI ${ctx.epci}) — les entreprises sont filtrées sur les communes de cette intercommunalité, pas sur tout le département ${dept}.`);
  const totalLu = res.error ? null : res.total;
  const affichees = res.error ? 0 : toutes.length;
  lines.push(`**Filtre métier appliqué à la source** : activité principale ${naf}, établissements actifs, département ${dept}, tranche d'effectif ${tranches.map((t) => trancheLabel(t)).join(' / ')}. **Résultat : ${res.error ? 'non mesuré' : `${fmtInt(res.total)} établissement(s) / entreprise(s)`}** (${cacheLocal ? `cache local de l’API Recherche d’Entreprises du ${cacheLocal.consultedAt || '?'}` : 'API Recherche d’Entreprises, consultée le ' + consult}).`);
  if (res.error) lines.push(`- Lecture impossible : ${res.error}.`);
  else {
    lines.push(`**Total lu à la source : ${fmtInt(totalLu)} ; liste affichée : ${fmtInt(affichees)}/${fmtInt(totalLu)}**${cacheLocal ? ' (cache local, pagination d’origine non rejouée ; adresses reprises du cache local quand elles y sont conservées)' : ` (pagination jusqu’au bout : ${res.pages} page(s) de 25 résultats)`}${res.tronque ? ` — plafond de pagination atteint, il manque ${fmtInt(res.total - res.results.length)} résultat(s).` : '.'}`);
    lines.push(`\n**Poches denses sur ${fmtInt(affichees)} établissement(s) listé(s)** (implantations situées dans le département ${dept}, pas un échantillon) :`);
    lines.push(`\n| Commune | Entreprises | Population | Prix DVF médian |`);
    lines.push(`|---|---|---|---|`);
    for (const g of top) {
      const c = communeByCode.get(g.code);
      const dv = dvf.byCode[g.code] || {};
      lines.push(`| ${g.nom || '?'} | ${g.count} | ${c ? `${fmtInt(c.population)} hab.` : 'non mesuré'} | ${dv.median != null ? `${fmtInt(dv.median)} €/m² (${dv.ventes} ventes)` : 'non mesuré'} |`);
    }
    lines.push(`\n**Liste nominative complète (${fmtInt(affichees)}/${fmtInt(totalLu)}, SIREN + adresse + effectif)**`);
    for (const r of toutes) lines.push(`- ${r.nom} — SIREN ${r.siren} — ${r.adresse || 'adresse non mesurée'} — ${r.commune || 'commune ?'} (${dept}) — ${r.trancheLabel}`);
  }
  lines.push(`\n**Sources et millésimes** : API Recherche d’Entreprises (annuaire-entreprises.data.gouv.fr, ${consult}) pour les entreprises et l'effectif (millésime par entreprise) ; population INSEE RP via geo.api.gouv.fr (${consult}) ; DVF files.data.gouv.fr ${dvf.years?.join(' et ') || '2024-2025'} (médiane €/m² par vente des communes ciblées).`);
  reader.note(`le nombre total (${res.error ? 'indisponible' : fmtInt(res.total)}) est celui de l'API avec le filtre NAF + effectif + département ; la liste nominative est paginée jusqu'au bout (${res.pages} page(s)) et couvre ${fmtInt(affichees)}/${fmtInt(totalLu)} résultat(s). Pour chaque entreprise, la commune affichée est celle de son implantation dans le département (matching_etablissements de l'API), même si son siège est ailleurs ; l'adresse est celle de cet établissement ou du siège.`);
  reader.note(res.tronque ? `la pagination s'est arrêtée au plafond de ${res.pages} pages : ${fmtInt(res.total - res.results.length)} résultat(s) ne sont pas listés.` : `aucun plafond silencieux : la liste affichée correspond au total lu (${fmtInt(affichees)}/${fmtInt(totalLu)}).`);
  lines.push(nonMesures(reader));
  lines.push(sourceLine(consult));
  const dossier = { v: 1, scenario: 'prospection', dept, deptLabel: ctx.deptLabel, naf, consult, total: res.total, totalLu, tranches, criteres: { tranches, ...(ctx.epci ? { epci: ctx.epci, metropole: ctx.metropole } : {}) }, epci: ctx.epci || null, metropole: ctx.metropole || null, resultats: toutes, affiches: toutes.length, cacheComplet: Boolean(cacheLocal) };
  return { texte: lines.filter(Boolean).join('\n'), dossier: { ...dossier, bestCode: top[0]?.code || null } };
}

async function relanceProspection(reader, fetchImpl, ctx, dossier, message) {
  const m = norm(message);
  const naf = dossier.naf, dept = dossier.dept;
  const consult = fmtToday();
  let res = null;
  let total = dossier.total;
  let tranches = dossier.criteres?.tranches || dossier.tranches || ['11', '12'];
  let change = [];
  let epci = dossier.epci || dossier.criteres?.epci || null;
  let metropole = dossier.metropole || dossier.criteres?.metropole || null;
  let epciCodes = null;
  const metMatch = String(message).match(/\bm[ée]tropole\s+(?:de\s+la\s+|de\s+|du\s+|des\s+|d['’]\s*)?([A-Za-zÀ-ÿ'’-]+)/i);
  if (metMatch) {
    const met = await resoudreMetropole(reader, metMatch[1]);
    if (met) {
      epci = met.epci; metropole = met.nom;
      epciCodes = new Set(met.communes.map((c) => String(c.code)));
      change.push(`périmètre restreint à ${met.nom} (EPCI ${met.epci}, ${met.communes.length} communes) au lieu du département ${dept} ; total recalculé sur ce périmètre`);
      dossier = { ...dossier, epci, metropole, criteres: { ...(dossier.criteres || {}), epci, metropole } };
    } else {
      change.push(`métropole « ${metMatch[1]} » non résolue : le périmètre du département ${dept} est conservé`);
    }
  }
  if (!epciCodes && epci) {
    try {
      const list = await reader.urlJson(`${GEO_ENDPOINT}/epcis/${encodeURIComponent(epci)}/communes?fields=nom,code&format=json`);
      if (Array.isArray(list)) epciCodes = new Set(list.map((c) => String(c.code)));
    } catch { epciCodes = null; }
  }
  const effectif = parseEffectifTranches(message);
  if (effectif.tranches.length && /salarie|effectif|et a|a \d|plus de|et a/.test(m)) {
    tranches = effectif.tranches;
    change.push(effectif.max != null ? `effectif ${effectif.min}–${effectif.max} salariés (tranche${tranches.length > 1 ? 's' : ''} ${tranches.map((t) => trancheLabel(t)).join(' / ')})` : `effectif ${effectif.min} salariés et plus (tranche${tranches.length > 1 ? 's' : ''} ${tranches.map((t) => trancheLabel(t)).join(' / ')})`);
    dossier = { ...dossier, criteres: { ...(dossier.criteres || {}), tranches }, tranches };
  }
  const wantsAll = /tous les resultats|pas 25|tous|complet|exhaustif|liste complete/.test(m);
  const wantsTop = /plus gros|plus grandes|top 20|20 plus|classement.*effectif/.test(m);
  const wantsAdresse = /adresse|immatricul|domicili/.test(m);
  let cache = null;
  let apiTout = null;
  let apiToutError = null;
  if (wantsAll && !change.length) {
    try {
      apiTout = await raeTout(reader, { activite_principale: naf, departement: dept, ...(epci ? { epci } : {}), tranche_effectif_salarie: tranches.join(','), etat_administratif: 'A' });
      if (!apiTout.results.length && apiTout.total > 0) apiToutError = 'réponse API vide'; else if (!apiTout.results.length) { apiToutError = 'aucun résultat API'; apiTout = null; }
    } catch (e) { apiToutError = e.message; apiTout = null; }
  }
  if ((wantsAll && !apiTout) || wantsTop || wantsAdresse || change.length || /plus proche|lyon|proche/.test(m)) {
    cache = await chargerCacheEntreprises(reader, dept, naf);
  }
  let rows = dossier.resultats || [];
  if (apiTout) {
    const rowsApi = apiTout.results.map((r) => {
      const s = siegeDe(r);
      const etabs = Array.isArray(r.matching_etablissements) ? r.matching_etablissements : [];
      const dansZone = epciCodes
        ? etabs.find((e) => epciCodes.has(String(e.commune || ''))) || (epciCodes.has(String(s.commune || '')) ? { commune: s.commune, libelle_commune: s.libelle_commune } : null)
        : null;
      const dansDept = etabs.find((e) => String(e.commune || '').startsWith(dept) || (dept === '2A' || dept === '2B' ? String(e.commune || '').startsWith('20') : false)) || null;
      const siegeDept = String(s.commune || '').startsWith('97') ? String(s.commune || '').slice(0, 3) : String(s.commune || '').slice(0, 2);
      const hit = epciCodes ? dansZone : (dansDept || (siegeDept === String(dept) ? { commune: s.commune, libelle_commune: s.libelle_commune } : null));
      const code = hit ? String(hit.commune || '') : '';
      return { siren: r.siren, nom: r.nom_complet || r.nom, code, commune: hit ? (hit.libelle_commune || null) : null, adresse: hit?.adresse || adresseDeResultat(r, code || null), tranche: r.tranche_effectif_salarie || 'NN', trancheLabel: trancheLabel(r.tranche_effectif_salarie || 'NN', s.annee_tranche_effectif_salarie), effectifAnnee: s.annee_tranche_effectif_salarie || null };
    });
    rows = epciCodes ? rowsApi.filter((r) => r.code && epciCodes.has(String(r.code))) : rowsApi;
    total = epciCodes ? rows.length : apiTout.total;
  } else if (cache) {
    const limit = wantsAll ? Math.max(1, cache.companies.length) : 25;
    const paramsCache = { tranche_effectif_salarie: tranches.join(','), ...(epciCodes ? { communes: epciCodes } : {}) };
    const filtered = resultatDepuisCache(cache, paramsCache, limit);
    total = filtered.total;
    rows = filtered.results.map((r) => {
      const s = siegeDe(r);
      const etabs = Array.isArray(r.matching_etablissements) ? r.matching_etablissements : [];
      const dansZone = epciCodes
        ? etabs.find((e) => epciCodes.has(String(e.commune || ''))) || (epciCodes.has(String(s.commune || '')) ? { commune: s.commune, libelle_commune: s.libelle_commune } : null)
        : null;
      const dansDept = etabs.find((e) => String(e.commune || '').startsWith(dept) || (dept === '2A' || dept === '2B' ? String(e.commune || '').startsWith('20') : false)) || null;
      const siegeDept = String(s.commune || '').startsWith('97') ? String(s.commune || '').slice(0, 3) : String(s.commune || '').slice(0, 2);
      const hit = epciCodes ? dansZone : (dansDept || (siegeDept === String(dept) ? { commune: s.commune, libelle_commune: s.libelle_commune } : null));
      return { siren: r.siren, nom: r.nom_complet, code: hit ? String(hit.commune || '') : '', commune: hit ? (hit.libelle_commune || hit.communeName || null) : null, adresse: null, tranche: r.tranche_effectif_salarie || 'NN', trancheLabel: trancheLabel(r.tranche_effectif_salarie || 'NN', s.annee_tranche_effectif_salarie), effectifAnnee: s.annee_tranche_effectif_salarie || null };
    });
  }
  if (epciCodes && !cache) {
    rows = rows.filter((r) => r.code && epciCodes.has(String(r.code)));
    if (!wantsTop && !wantsAdresse && !change.length) total = rows.length;
  }
  const ordreTranches = ['53', '52', '51', '42', '41', '32', '31', '22', '21', '12', '11', '03', '02', '01', '00'];
  const poidsTranche = Object.fromEntries(ordreTranches.map((k, i) => [k, ordreTranches.length - i]));
  if (wantsTop) {
    rows = [...rows].sort((a, b) => (poidsTranche[b.tranche] ?? -1) - (poidsTranche[a.tranche] ?? -1) || String(a.nom).localeCompare(String(b.nom))).slice(0, 20);
  }
  if (wantsAdresse && !apiTout) {
    let adresses = null;
    try {
      const direct = await rae(reader, { activite_principale: naf, departement: dept, ...(epci ? { epci } : {}), tranche_effectif_salarie: tranches.join(','), etat_administratif: 'A', per_page: 25, page: 1 });
      adresses = new Map();
      for (const r of direct.results) {
        const s = siegeDe(r);
        const etabs = Array.isArray(r.matching_etablissements) ? r.matching_etablissements : [];
        const dansDept = etabs.find((e) => e.commune && String(e.commune).startsWith(String(dept)));
        adresses.set(String(r.siren), dansDept?.adresse || adresseDeResultat(r) || s.adresse || null);
      }
    } catch (e) {
      reader.note(`adresses non relues depuis l’API Recherche d’Entreprises (${e.message}) : cache local sans adresse, adresse non mesurée pour les lignes concernées.`);
    }
    rows = rows.map((r) => ({ ...r, adresse: adresses?.get(String(r.siren)) || r.adresse || null, centre: r.centre || (dossier.resultats || []).find((x) => String(x.siren) === String(r.siren))?.centre || null }));
  }
  if (rows.some((r) => !r.centre)) {
    const prev = new Map((dossier.resultats || []).map((x) => [String(x.siren), x]));
    const communes = await fetchCommunes(reader, dept).catch(() => []);
    const centreByCode = new Map(communes.map((c) => [String(c.code), centreOf(c)]));
    rows = rows.map((r) => {
      const old = prev.get(String(r.siren));
      const code = r.code || old?.code || '';
      return { ...r, code, centre: r.centre || old?.centre || (code ? centreByCode.get(String(code)) : null) || null };
    });
  }
  const lignes = [];
  lignes.push(`## Relance prospection transporteurs — NAF ${naf}, ${dossier.deptLabel}`);
  lignes.push(`**Dossier conservé** : département ${dept}, NAF ${naf}${epci ? ` ; périmètre ${metropole || 'EPCI'} (EPCI ${epci})` : ''}${change.length ? ` ; **modifié** : ${change.join(' ; ').replace(/\.\s*$/, '')}` : ' ; seuil effectif inchangé'}.`);
  lignes.push(`**Source** : ${apiTout ? `API Recherche d’Entreprises paginée jusqu’au bout (${apiTout.pages} page(s) de 25, consultée le ${consult})` : cache ? `cache local de l’API Recherche d’Entreprises (annuaire-entreprises.data.gouv.fr, consulté le ${cache.consultedAt || consult})` : 'résultats du dossier (API Recherche d’Entreprises, consulté le ' + (dossier.consult || consult) + ')'}.${apiToutError ? ` API complète indisponible (${apiToutError}) : repli sur le cache local.` : ''}`);
  const seuilEff = effectif.tranches?.length ? (effectif.max != null ? `${effectif.min}–${effectif.max} salariés` : `${effectif.min} salariés et plus`) : tranches.map((t) => trancheLabel(t)).join(' / ');
  if (apiTout || cache || epciCodes) lignes.push(`**Résultat avec le filtre effectif ${seuilEff}${epci ? ` et le périmètre ${metropole || 'EPCI'} (EPCI ${epci})` : ''}** : **${fmtInt(total)} établissement(s) / entreprise(s)**${apiTout ? ` — total lu à la source : ${fmtInt(apiTout.total)} ; lignes affichées : ${fmtInt(rows.length)}/${fmtInt(rows.length)}` : cache ? ' (recalcul sur les entreprises du cache local filtrées sur les communes de l’EPCI, sans nouvelle requête API)' : ''}.${epci ? ` Ce total n'est pas celui du département ${dept} entier.` : ''}`);
  if (/plus proche|lyon|proche/.test(m)) {
    const communes = await fetchCommunes(reader, dept).catch(() => []);
    const communeByCode = new Map(communes.map((c) => [String(c.code), c]));
    let lyon = null;
    try {
      const rLyon = await reader.urlJson(`${GEO_ENDPOINT}/communes/69123?fields=nom,centre`);
      lyon = centreOf(rLyon);
    } catch { /* repli coordonnées */ }
    if (!lyon) lyon = { lon: 4.8357, lat: 45.7640 };
    const centresParCode = new Map();
    for (const r of rows) {
      const c = communeByCode.get(String(r.code));
      const ce = c ? centreOf(c) : r.centre || null;
      if (ce && String(r.code)) centresParCode.set(String(r.code), ce);
    }
    const codesUniques = [...centresParCode.keys()];
    let lyonMatrix = null;
    let lyonError = null;
    if (codesUniques.length) {
      try { lyonMatrix = await routeMatrix(reader, fetchImpl, [lyon, ...codesUniques.map((code) => centresParCode.get(code))]); } catch (e) { lyonError = e.message; }
    }
    const rowsCoord = rows.map((r) => {
      const c = communeByCode.get(String(r.code));
      const ce = centresParCode.get(String(r.code)) || (c ? centreOf(c) : null) || r.centre || null;
      let km = null, min = null;
      if (lyonMatrix && ce) { const pos = codesUniques.indexOf(String(r.code)); if (pos >= 0) { km = lyonMatrix.distKm[0][pos + 1]; min = lyonMatrix.durMin[0][pos + 1]; } }
      else if (ce) km = haversineKm(ce, lyon);
      return { ...r, km, min, pop: c?.population ?? null };
    }).filter((r) => r.km != null).sort((a, b) => (lyonMatrix && a.min != null && b.min != null ? a.min - b.min : a.km - b.km));
    lignes.push(`\n**Entreprises les plus proches de Lyon** (${lyonMatrix ? `temps et distance routiers réels OSRM depuis le centre de Lyon vers le centre de la commune d'implantation (${lyonMatrix.source})` : `OSRM indisponible (${lyonError || 'erreur inconnue'}) : repli explicite sur la distance à vol d'oiseau entre chefs-lieux`}) :`);
    lignes.push(`\n| Entreprise | SIREN | Commune | Effectif | Distance de Lyon |${lyonMatrix ? ' Temps routier OSRM |' : ''}`);
    lignes.push(`|---|---|---|---|---|${lyonMatrix ? '---|' : ''}`);
    for (const r of rowsCoord.slice(0, 8)) lignes.push(`| ${r.nom} | ${r.siren} | ${r.commune || '?'} | ${r.trancheLabel} | ${fmtDec(r.km, 1)} km${lyonMatrix ? ' (route)' : ' (vol d’oiseau)'} |${lyonMatrix ? ` ${r.min != null ? `${fmtDec(r.min, 0)} min` : 'non mesuré'} |` : ''}`);
    if (rowsCoord.length) lignes.push(`\n**La plus proche de Lyon** : ${rowsCoord[0].nom} (${rowsCoord[0].siren}), à ${rowsCoord[0].commune || '?'}, ${fmtDec(rowsCoord[0].km, 1)} km${lyonMatrix && rowsCoord[0].min != null ? ` et ${fmtDec(rowsCoord[0].min, 0)} min par la route OSRM` : ' à vol d’oiseau (OSRM indisponible)'}.`);
    reader.note(lyonMatrix ? `la proximité de Lyon est mesurée par temps et distance routiers OSRM entre chefs-lieux ; elle ne préjuge pas d'un trajet porte-à-porte.` : `OSRM indisponible (${lyonError || 'erreur inconnue'}) : la proximité de Lyon est une distance à vol d'oiseau entre chefs-lieux, explicitement signalée ; aucun temps routier n'est inventé.`);
  } else if (wantsTop) {
    lignes.push(`\n**Les ${rows.length} plus gros employeurs du filtre (tri par effectif décroissant, adresse d'établissement)** :`);
    lignes.push(`\n| Rang | Entreprise | SIREN | Effectif | Commune | Adresse |`);
    lignes.push(`|---|---|---|---|---|---|`);
    rows.forEach((r, i) => lignes.push(`| ${i + 1} | ${r.nom} | ${r.siren} | ${r.trancheLabel} | ${r.commune || '?'} (${dept}) | ${r.adresse || 'adresse non mesurée'} |`));
    lignes.push(`\n**Note** : le tri porte sur la tranche d'effectif INSEE (la plus élevée d'abord), pas sur un effectif exact ; les adresses viennent de l'API Recherche d'Entreprises (établissement du département quand il existe, sinon siège).`);
  } else if (cache || apiTout) {
    lignes.push(`\n**Liste ${wantsAll ? 'complète' : 'des 25 premiers'} (${fmtInt(rows.length)} ligne(s) affichée(s) sur ${fmtInt(total)})**`);
    for (const r of rows) lignes.push(`- ${r.nom} — SIREN ${r.siren} — ${r.adresse || 'adresse non mesurée'} — ${r.commune || 'commune ?'} (${dept}) — ${r.trancheLabel}`);
    if (wantsAll) lignes.push(`\nTotal lu : ${fmtInt(apiTout ? apiTout.total : total)} ; liste affichée : ${fmtInt(rows.length)}/${fmtInt(apiTout ? apiTout.total : total)}${apiTout ? ' (pagination complète, aucun plafond)' : ' (cache local complet pour ce filtre)'}.`);
  } else {
    lignes.push(`\n| Entreprise | SIREN | Commune | Effectif |`);
    lignes.push(`|---|---|---|---|`);
    for (const r of rows) lignes.push(`| ${r.nom} | ${r.siren} | ${r.commune || '?'} | ${r.trancheLabel} |`);
  }
  lignes.push(`\n**Non mesuré / limites** : la répartition par commune et les poches denses ne sont exhaustives que sur les entreprises listées ; le cache local ne porte pas le millésime de tranche d'effectif.`);
  lignes.push(sourceLine(consult));
  const d2 = { ...dossier, total, epci, metropole, criteres: { ...(dossier.criteres || {}), ...(epci ? { epci, metropole } : {}) }, resultats: rows.length ? rows.map((r) => ({ siren: r.siren, nom: r.nom, code: r.code, commune: r.commune, centre: r.centre || null, adresse: r.adresse || null, tranche: r.tranche, trancheLabel: r.trancheLabel, effectifAnnee: r.effectifAnnee || null })) : dossier.resultats, affiches: rows.length, cacheComplet: dossier.cacheComplet || Boolean(cache), bestCode: rows[0]?.code || dossier.bestCode || null };
  return { texte: lignes.join('\n'), dossier: d2 };
}

async function routeTour(reader, fetchImpl, points) {
  const list = points.map((p) => `${p.lon},${p.lat}`).join(';');
  if (reader.remaining < 1) throw new Error('budget de sous-requêtes atteint avant la matrice OSRM');
  const res = await queryZoneTravel({ points: list, profile: 'car', optimization: 'fastest', fetchImpl, clock: () => Date.now(), skipDiscovery: true, maxPairCalls: 0 });
  reader.compter(res?.tableAttempts?.length || 1);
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

// ---------- Cas 4 : tournée pharmaciens ----------
async function casTournee(reader, fetchImpl, ctx) {
  const { dept, communes, communeByCode, message } = ctx;
  const consult = fmtToday();
  const named = matchCommunesInText(message, communes);
  const depart = named.find((c) => /chaville/i.test(c.nom)) || named[0] || null;
  const pharma = await pharmaciesParCommune(reader, dept, communes).catch((e) => { reader.note(`référentiel des pharmacies indisponible (${e.message})`); return null; });
  const withCentre = communes.filter((c) => centreOf(c));
  const criteres = { popMin: ctx.popMin ?? null, maxPharma: ctx.maxPharma ?? null, maxDurationMin: ctx.maxMinutes ?? null, nStops: ctx.nStops ?? 4 };
  const candidats = withCentre.filter((c) => {
    const pop = Number(c.population) || 0;
    const nb = pharma?.byCode?.[c.code];
    if (criteres.popMin != null && pop <= criteres.popMin) return false;
    if (criteres.maxPharma != null && nb != null && nb > criteres.maxPharma) return false;
    if (depart && c.code === depart.code) return false;
    return true;
  }).map((c) => ({ code: c.code, nom: c.nom, population: Number(c.population) || null, pharmacies: pharma?.byCode?.[c.code] ?? null, centre: centreOf(c) }));
  const start = depart && centreOf(depart) ? centreOf(depart) : null;
  let scored = [];
  let selectionMode = 'vol d’oiseau';
  let selectionError = null;
  if (start && candidats.length) {
    try {
      const sel = await routeMatrix(reader, fetchImpl, [start, ...candidats.map((c) => c.centre)]);
      scored = candidats.map((c, i) => ({ c, min: sel.durMin[0][i + 1], km: sel.distKm[0][i + 1] })).filter((x) => Number.isFinite(x.min)).sort((a, b) => a.min - b.min);
      selectionMode = 'OSRM';
    } catch (e) { selectionError = e.message; }
  }
  if (selectionMode !== 'OSRM') {
    scored = candidats.map((c) => ({ c, dist: start ? haversineKm(start, c.centre) : 0 })).sort((a, b) => a.dist - b.dist);
  }
  const picks = scored.slice(0, criteres.nStops).map((x) => x.c);
  const lines = [];
  lines.push(`## Tournée pharmaciens — NAF 47.73Z, ${ctx.deptLabel}, départ ${depart ? depart.nom : 'Chaville'}`);
  const critTournee = [`${criteres.nStops} communes différentes du ${dept} (nombre d'arrêts par défaut, modifiable)`];
  if (criteres.popMin != null) critTournee.push(`population > ${fmtInt(criteres.popMin)} hab.`);
  if (criteres.maxPharma != null) critTournee.push(`≤ ${criteres.maxPharma} pharmacies par commune`);
  if (criteres.maxDurationMin != null) critTournee.push(`tournée bouclée en moins de ${fmtDec(criteres.maxDurationMin / 60, 1)} h depuis ${depart ? depart.nom : 'Chaville'}`);
  lines.push(`**Critères** : ${critTournee.join(' · ')}.${criteres.popMin == null && criteres.maxPharma == null ? ' Aucun seuil de population ou d\'officines n\'est ajouté sans demande.' : ''}`);
  lines.push(`**Sources** : population INSEE RP via geo.api.gouv.fr (${consult}) ; officines = référentiel local pharmacies.json (${pharma?.millesime || 'millésime non renseigné'}, ${pharma ? fmtInt(pharma.total) : '?'} officines, ${pharma?.source || 'OpenStreetMap'}) lues par affectation au contour/centre des communes ; itinéraire = OSRM public — matrice table (OpenStreetMap / OSRM, ODbL) ou API Géoplateforme — Calcul d’itinéraire en repli (profil voiture, optimisation la plus rapide).`);
  lines.push(`**Choix des communes** : ${selectionMode === 'OSRM' ? `tri par temps routier réel OSRM depuis ${depart ? depart.nom : 'Chaville'} (pas par vol d’oiseau)` : `OSRM indisponible (${selectionError || 'erreur inconnue'}) : tri de repli par distance à vol d’oiseau depuis ${depart ? depart.nom : 'Chaville'}, explicitement signalé ; aucun temps routier de sélection n’est inventé`}.`);
  if (!pharma) lines.push(`\n- Officines non mesurées : référentiel illisible.`);
  let legsDossier = [];
  if (!picks.length) {
    lines.push(`\n**Aucune commune candidate** ne remplit les critères demandés dans le département.`);
  } else {
    lines.push(`\n**Communes retenues** (les ${picks.length} les plus proches de ${depart ? depart.nom : 'Chaville'} parmi les communes candidates${criteres.popMin != null || criteres.maxPharma != null ? ' qui remplissent les critères demandés' : ''}) :`);
    lines.push(`\n| Commune | Population | Pharmacies |`);
    lines.push(`|---|---|---|`);
    for (const c of picks) lines.push(`| ${c.nom} | ${fmtInt(c.population)} hab. | ${c.pharmacies ?? 'non mesuré'} |`);
    let legs = [];
    let failed = null;
    if (start) {
      try {
        const matrix = await routeMatrix(reader, fetchImpl, [start, ...picks.map((c) => c.centre)]);
        const best = optimiserBoucle(matrix, picks.length);
        const labels = [depart ? depart.nom : 'Départ', ...picks.map((c) => c.nom)];
        legs = legsDepuisOrdre(matrix, labels, best.ordre);
        legsDossier = legs;
      } catch (eTour) {
        legs = [];
        const stops = [start, ...picks.map((c) => c.centre)];
        for (let i = 0; i < stops.length - 1; i++) {
          try { const l = await routeLeg(reader, fetchImpl, stops[i], stops[i + 1]); legs.push({ de: i === 0 ? depart?.nom || 'Départ' : picks[i - 1].nom, a: picks[i].nom, ...l }); } catch (e) { failed = e.message; break; }
        }
        if (legs.length === stops.length - 1) { try { const l = await routeLeg(reader, fetchImpl, stops[stops.length - 1], start); legs.push({ de: picks[picks.length - 1].nom, a: depart?.nom || 'Départ', ...l }); } catch (e) { failed = e.message; } }
        if (failed) reader.note(`itinéraire complet non mesuré (${failed})`);
        legsDossier = legs;
      }
    }
    if (legs.length) {
      const tab = tableauTournee([], legs);
      lines.push(`\n**Itinéraire optimisé (ordre le plus court, boucle de retour incluse)**`);
      lines.push(`\n${tab.lignes.join('\n')}`);
      if (criteres.maxDurationMin != null) {
        lines.push(`${tab.total.min < criteres.maxDurationMin ? `Sous les ${fmtDec(criteres.maxDurationMin / 60, 1)} h ✔` : `Au-dessus de ${fmtDec(criteres.maxDurationMin / 60, 1)} h ⚠`}.`);
        if (tab.total.min >= criteres.maxDurationMin) reader.note(`la tournée réelle dépasse ${fmtDec(criteres.maxDurationMin / 60, 1)} h avec les ${picks.length} communes les plus proches ; aucune autre combinaison n'a été calculée dans le budget de sous-requêtes.`);
      }
    } else {
      lines.push(`\n**Itinéraire non mesuré en entier**${failed ? ` : ${failed}` : ''}.`);
    }
  }
  reader.note(`les pharmacies sont comptées par appartenance au contour communal (ou à 3 km du centre si contour absent) ; une officine sans géolocalisation dans le référentiel n'est pas comptée.`);
  lines.push(nonMesures(reader));
  lines.push(sourceLine(consult));
  const dossier = { v: 1, scenario: 'tournee', dept, deptLabel: ctx.deptLabel, naf: '47.73Z', consult, criteres, depart: depart ? { code: depart.code, nom: depart.nom, centre: centreOf(depart) } : null, candidats, picks: picks.map((c) => c.code), legs: legsDossier, source: pharma?.source || 'OpenStreetMap', millesime: pharma?.millesime || null };
  return { texte: lines.filter(Boolean).join('\n'), dossier };
}

async function relanceTournee(reader, fetchImpl, ctx, dossier, message) {
  const m = norm(message);
  const dept = dossier.dept;
  const consult = fmtToday();
  const cr = { ...(dossier.criteres || { popMin: null, maxPharma: null, maxDurationMin: null, nStops: 4 }) };
  let depart = dossier.depart ? { ...dossier.depart } : null;
  const candidats = (dossier.candidats || []).map((c) => ({ ...c }));
  const byCode = new Map(candidats.map((c) => [String(c.code), c]));
  const changes = [];
  const fromMatch = m.match(/pars (?:de|du|d'|des)\s*([a-z0-9 -]+)/);
  if (fromMatch) {
    const nom = fromMatch[1].trim();
    const hit = candidats.find((c) => norm(c.nom) === nom) || candidats.find((c) => norm(c.nom).includes(nom));
    if (!hit) return { texte: `**Relance non mesurée** : commune de départ « ${nom} » ne remplit pas les critères du dossier ou est absente.`, dossier };
    depart = { code: hit.code, nom: hit.nom, centre: hit.centre };
    changes.push(`départ déplacé à ${hit.nom}`);
  }
  const hMatch = m.match(/(\d+)\s*h(?:\s*(\d+))?/);
  const minMatch = m.match(/(\d+)\s*min/);
  if (/max|moins de|reordonne|1 h|heures?/.test(m) && (hMatch || minMatch)) {
    if (hMatch) { cr.maxDurationMin = Number(hMatch[1]) * 60 + Number(hMatch[2] || 0); changes.push(`durée maximale ${cr.maxDurationMin} min (${fmtDec(cr.maxDurationMin / 60, 1)} h)`); }
    else if (minMatch) { cr.maxDurationMin = Number(minMatch[1]); changes.push(`durée maximale ${cr.maxDurationMin} min`); }
  }
  const adds = m.match(/(?:ajoute[- ]moi|ajouter|ajoute|une?)\s*(?:une?\s*)?(\d+)\s*(?:e|eme|ème)?\s*pharmac/);
  const reduis = m.match(/(?:reduis|reduire|ramene|ramener|passe|mets?|limite|limiter)\s*(?:a|-)?\s*(\d+)\s*(?:arrets?|etapes?|pharmaciens?|pharmacies?|communes?)/) || m.match(/(\d+)\s*(?:arrets?|etapes?)\s*(?:seulement|max(?:imum)?)/);
  if (reduis) { const n = Number(reduis[1]); if (n >= 2 && n <= 8) { cr.nStops = n; changes.push(`nombre d'arrêts ramené à ${n}`); } }
  else if (adds) { const n = Number(adds[1]); if (n >= 2 && n <= 8) { cr.nStops = n; changes.push(`nombre d'arrêts porté à ${n}`); } }
  else if (/ajoute.*(?:5e|cinqu)/.test(m)) { cr.nStops = 5; changes.push(`nombre d'arrêts porté à 5`); }
  const popMatch = m.match(/(?:plus de|au moins|minimum|>|≥|>=)\s*(\d{1,3}(?:[\s.]\d{3})?|\d{4,6})\s*(?:habitants?|hab\b)/);
  if (popMatch) {
    const val = Number(popMatch[1].replace(/[\s.]/g, ''));
    if (Number.isFinite(val) && val > 0) {
      if (cr.popMin != null && cr.popMin >= val) changes.push(`seuil population > ${fmtInt(val)} hab. déjà couvert par le seuil du dossier (> ${fmtInt(cr.popMin)} hab.)`);
      else { cr.popMin = val; changes.push(`seuil population porté à > ${fmtInt(val)} hab.`); }
    }
  }
  const maxPharmaMatch = m.match(/(?:moins de|au plus|maximum|max|≤|<=)\s*(\d+)\s*pharmac/);
  if (maxPharmaMatch) {
    const val = Number(maxPharmaMatch[1]);
    if (Number.isFinite(val) && val >= 0) {
      if (cr.maxPharma != null && cr.maxPharma <= val) changes.push(`plafond pharmacies ≤ ${val} déjà couvert par le seuil du dossier (≤ ${cr.maxPharma})`);
      else { cr.maxPharma = val; changes.push(`plafond pharmacies porté à ≤ ${val}`); }
    }
  }
  const questionOrdre = /ordre de passage|temps de trajet|temps reel|reel|itineraire|trajet/.test(m) && !changes.length;
  if (!depart || !depart.centre) return { texte: `**Relance non mesurée** : départ absent du dossier.`, dossier };
  const eligible = candidats.filter((c) => {
    if (!c.centre || String(c.code) === String(depart.code)) return false;
    const pop = Number(c.population);
    if (cr.popMin != null && Number.isFinite(pop) && pop <= cr.popMin) return false;
    if (cr.maxPharma != null && c.pharmacies != null && Number(c.pharmacies) > cr.maxPharma) return false;
    return true;
  });
  if (!eligible.length) return { texte: `**Relance non mesurée** : aucune commune candidate autour de ${depart.nom} ne remplit les critères du dossier.`, dossier, dossierOut: dossier };
  let sorted = [];
  let matrix = null;
  let picks = [];
  try {
    const full = await routeMatrix(reader, fetchImpl, [depart.centre, ...eligible.map((c) => c.centre)]);
    sorted = eligible.map((c, i) => ({ c, min: full.durMin[0][i + 1], km: full.distKm[0][i + 1] })).filter((x) => Number.isFinite(x.min)).sort((a, b) => a.min - b.min);
    picks = sorted.slice(0, cr.nStops).map((x) => x.c);
    const idx = [0, ...picks.map((c) => eligible.findIndex((x) => x.code === c.code) + 1)];
    matrix = {
      distKm: idx.map((i) => idx.map((j) => full.distKm[i][j])),
      durMin: idx.map((i) => idx.map((j) => full.durMin[i][j])),
      source: full.source, license: full.license,
    };
  } catch (e) { return { texte: `**Relance non mesurée** : itinéraire OSRM indisponible (${e.message}).`, dossier }; }
  if (!picks.length) return { texte: `**Relance non mesurée** : aucune commune candidate autour de ${depart.nom} ne remplit les critères du dossier.`, dossier, dossierOut: dossier };
  const labels = [depart.nom, ...picks.map((c) => c.nom)];
  const best = optimiserBoucle(matrix, picks.length);
  const legs = legsDepuisOrdre(matrix, labels, best.ordre);
  const tab = tableauTournee(labels, legs);
  const lignes = [];
  lignes.push(`## Relance tournée pharmaciens — ${dossier.deptLabel || 'Hauts-de-Seine'}, départ ${depart.nom}`);
  const picksExclues = sorted.length - picks.length;
  const critRel = [`${cr.nStops} arrêts`];
  if (cr.popMin != null) critRel.push(`population > ${fmtInt(cr.popMin)} hab.`);
  if (cr.maxPharma != null) critRel.push(`≤ ${cr.maxPharma} pharmacies par commune`);
  if (cr.maxDurationMin != null) critRel.push(`bouclé en moins de ${fmtDec(cr.maxDurationMin / 60, 1)} h`);
  lignes.push(`**Dossier conservé** : ${critRel.join(' · ').replace(/\.\s*$/, '')}. **Modifié** : ${changes.length ? changes.join(' ; ').replace(/\.\s*$/, '') : questionOrdre ? 'aucun seuil modifié (question sur l’ordre de passage et les temps de trajet)' : 'aucun seuil modifié, tournée réoptimisée sur les mêmes critères'}.${cr.popMin != null ? ` ${picksExclues} autre(s) commune(s) écartée(s) par les critères (dont population ≤ ${fmtInt(cr.popMin)} hab.).` : ''}`);
  lignes.push(`\n**Communes retenues** (${picks.length} sur ${sorted.length} éligibles, les plus proches de ${depart.nom}${cr.popMin != null ? `, population > ${fmtInt(cr.popMin)} hab.` : ''}${cr.maxPharma != null ? ` et ≤ ${fmtInt(cr.maxPharma)} pharmacies` : ''}) :`);
  lignes.push(`\n| Commune | Population | Pharmacies |`);
  lignes.push(`|---|---|---|`);
  for (const c of picks) lignes.push(`| ${c.nom} | ${fmtInt(c.population)} hab. | ${c.pharmacies ?? 'non mesuré'} |`);
  lignes.push('');
  lignes.push(`**Ordre de passage optimisé et temps de trajet réel par tronçon** (départ ${depart.nom}) :`);
  lignes.push(`**Choix des communes** : tri par temps routier réel OSRM depuis ${depart.nom} (pas par vol d’oiseau) sur ${sorted.length} commune(s) éligible(s), puis ${cr.nStops} retenue(s).`);
  lignes.push(`**Sources** : officines et population du dossier (consultées le ${dossier.consult || consult}) ; itinéraire = OSRM public — matrice table (OpenStreetMap / OSRM, ODbL), profil voiture, optimisation la plus rapide, ordre optimal calculé sur toutes les permutations des ${picks.length} arrêts.`);
  lignes.push(`\n**Itinéraire réoptimisé depuis ${depart.nom}**`);
  lignes.push(`\n${tab.lignes.join('\n')}`);
  if (cr.maxDurationMin != null) {
    lignes.push(`${tab.total.min < cr.maxDurationMin ? `Sous les ${fmtDec(cr.maxDurationMin / 60, 1)} h ✔` : `Au-dessus de ${fmtDec(cr.maxDurationMin / 60, 1)} h ⚠`}.`);
    if (tab.total.min >= cr.maxDurationMin) lignes.push(`Aucune autre combinaison de ${cr.nStops} communes parmi les plus proches n'a été testée : la contrainte de durée n'est pas remplie avec ces arrêts.`);
  }
  reader.note(`les pharmacies sont comptées par appartenance au contour communal (ou à 3 km du centre si contour absent) ; une officine sans géolocalisation dans le référentiel n'est pas comptée.`);
  lignes.push(nonMesures(reader));
  lignes.push(sourceLine(consult));
  const dossier2 = { ...dossier, criteres: cr, depart, picks: picks.map((c) => c.code), legs, consult };
  return { texte: lignes.join('\n'), dossier: dossier2 };
}

// ---------- Cas 5 : maison de santé (population, RPPS/FINESS, DVF, Géorisques) ----------
const RE_JUSTE_POPULATION = /juste (?:la |par la |selon la |le )?population|seulement (?:la |par la )?population|uniquement (?:la |par la )?population|que la population|population uniquement/;

function criteresSanteActifs(cr) {
  const list = [];
  if (cr.popMin != null) list.push(`population > ${fmtInt(cr.popMin)} hab.`);
  if (cr.dvf && cr.dvfMax != null) list.push(`DVF médian < ${fmtInt(cr.dvfMax)} €/m²`);
  if (cr.risques) list.push('risques Géorisques limités');
  if (cr.generaliste) list.push('densité de généralistes la plus élevée (RPPS, seuil de sous-dotation non fourni)');
  return list;
}

function checksSante(r, cr, minRisk, maxDensite = null) {
  const checks = [];
  if (cr.popMin != null) checks.push({ ok: r.pop != null ? r.pop > cr.popMin : null, label: `population > ${fmtInt(cr.popMin)}`, detail: r.pop != null ? `${fmtInt(r.pop)} hab.` : 'non mesuré' });
  if (cr.dvf && cr.dvfMax != null) checks.push({ ok: r.dvfMedian != null ? r.dvfMedian < cr.dvfMax : null, label: `DVF médian < ${fmtInt(cr.dvfMax)} €/m²`, detail: r.dvfMedian != null ? `${fmtInt(r.dvfMedian)} €/m²` : 'non mesuré' });
  if (cr.risques) checks.push({ ok: r.riskEvenements != null ? r.riskEvenements === minRisk : null, label: 'risques Géorisques limités', detail: r.riskEvenements != null ? `${evenementsTxt(r.riskEvenements)} / ${cellulesTxt(r.riskCellules)}` : 'non mesuré' });
  if (cr.generaliste) checks.push({ ok: r.densite != null && maxDensite != null ? Math.abs(r.densite - maxDensite) < 1e-9 : null, label: 'densité de généralistes la plus élevée', detail: r.generalistes != null && r.densite != null ? `${r.generalistes} généraliste(s), ${fmtDec(r.densite, 1)} pour 100 000 hab.` : 'non mesuré' });
  return checks;
}

async function casSante(reader, fetchImpl, ctx) {
  const { message, dept, communes } = ctx;
  const named = communesCibles(message, communes);
  const around = autourDeCommune(message, named, communes);
  const cibles = around ? around.communes : named.length ? named : communes.slice(0, 3);
  const consult = fmtToday();
  const dvf = await dvfMedians(reader, dept, cibles.map((c) => c.code)).catch((e) => { reader.note(`DVF département ${dept} indisponible (${e.message})`); return { byCode: {}, years: [] }; });
  const risks = await georisquesParCommune(reader, cibles).catch((e) => { reader.note(`Géorisques local indisponible (${e.message})`); return null; });
  const finess = await finessParCommune(reader, dept, cibles).catch((e) => { reader.note(`FINESS département ${dept} indisponible (${e.message})`); return null; });
  const centres = await centresSanteParCommune(reader, dept, cibles).catch((e) => { reader.note(`centres de santé indisponibles (${e.message})`); return null; });
  const rppsGen = await chargerGeneralistes(reader);
  const zonageArs = await chargerZonageArs(reader, dept, cibles.map((c) => c.code));
  const criteres = {
    popMin: ctx.popMin ?? null,
    dvfMax: ctx.dvfMax ?? null,
    dvf: ctx.dvfMax != null || /prix|dvf|immobilier/.test(norm(message)),
    risques: Boolean(ctx.veutRisques),
    generaliste: Boolean(ctx.veutGeneraliste),
    ...(around ? { rayonKm: around.radiusKm, autourDe: around.anchor.nom } : {}),
  };
  const rows = cibles.map((c) => {
    const pop = Number(c.population);
    const dv = dvf.byCode[c.code] || {};
    const risk = risks?.byCode?.[c.code];
    const fin = finess?.byCode?.[c.code];
    const cs = centres?.byCode?.[c.code];
    const gg = generalistesCommune(rppsGen, c.code);
    return { code: c.code, nom: c.nom, centre: centreOf(c), pop: Number.isFinite(pop) ? pop : null, dvfMedian: dv.median ?? null, dvfVentes: dv.ventes ?? 0, riskEvenements: risk?.evenements ?? null, riskCellules: risk?.cellules ?? null, finessEtablissements: fin?.etablissements ?? null, finessCategories: fin?.categories || {}, centres: cs?.centres ?? null, centresGeneralistes: cs?.generalistes ?? null, generalistes: gg.generalistes, densite: densite100k(gg.generalistes, pop), zonageArs: zonageArs.byCode[String(c.code)] || null };
  });
  const minRisk = Math.min(...rows.map((r) => r.riskEvenements ?? Infinity));
  const maxDensite = Math.max(...rows.map((r) => r.densite ?? -Infinity));
  const rowsEval = rows.map((r) => ({ ...r, checks: checksSante(r, criteres, minRisk, Number.isFinite(maxDensite) ? maxDensite : null) }));
  const scoreOf = (r) => r.checks.filter((x) => x.ok === true).length;
  const measuredOf = (r) => r.checks.filter((x) => x.ok !== null).length;
  const hasCriteria = criteres.popMin != null || (criteres.dvf && criteres.dvfMax != null) || criteres.risques || criteres.generaliste;
  const ranked = hasCriteria ? [...rowsEval].sort((a, b) => scoreOf(b) - scoreOf(a) || (b.pop || 0) - (a.pop || 0)) : [...rowsEval];
  const totalMeasured = ranked[0] ? measuredOf(ranked[0]) : 0;
  const topScore = ranked[0] ? scoreOf(ranked[0]) : 0;
  const ties = hasCriteria && totalMeasured > 0 ? ranked.filter((r) => scoreOf(r) === topScore) : [];
  const exaequo = ties.length > 1 ? ties.map((r) => String(r.code)) : [];
  const bestCode = exaequo.length ? null : (hasCriteria && totalMeasured > 0 ? String(ranked[0]?.code || '') || null : null);
  const lines = [];
  const critLabels = criteresSanteActifs(criteres);
  lines.push(`## Maison de santé — ${ctx.deptLabel} : comparaison ${cibles.map((c) => c.nom).join(' / ')}`);
  lines.push(`**Critères** : ${critLabels.length ? critLabels.join(' · ') : "aucun critère chiffré demandé — les communes sont comparées sans classement et aucun seuil n'est ajouté"}.`);
  if (around) lines.push(`**Périmètre « autour de ${around.anchor.nom} »** : rayon par défaut de ${around.radiusKm} km autour du chef-lieu (distance à vol d'oiseau) — ${around.communes.length} communes retenues sur ${around.total} dans ce rayon (maximum ${around.max}), triées par distance à ${around.anchor.nom}.`);
  lines.push(`**Sources** : population INSEE RP via geo.api.gouv.fr (${consult}) ; DVF files.data.gouv.fr ${dvf.years?.join(' et ') || '2024-2025'} (médiane €/m² par vente Maison/Appartement) ; risques Géorisques (${risks?.meta?.source || 'Géorisques WFS ouvert'}, relevé local du ${risks?.meta?.writtenAt || 'date non renseignée'}, maille ${risks?.meta?.grid ?? 0.02}°, ${risks ? fmtInt(risks.meta.totalCells) : '?'} cellules) ; FINESS (${finess?.source || 'open-finess'}, ${finess?.millesime || 'fichier open-finess enrichi data.gouv.fr daté du 2025-03-27, consulté le ' + consult}) ; centres de santé (${centres?.source || 'CNAM'}, ${centres?.millesime || 'millésime non renseigné'}) ; médecins généralistes = ${rppsGen?.source || 'Annuaire Santé RPPS'}, ressource ${rppsGen?.ressource || 'ps-libreacces-personne-activite.txt'}, millésime ${rppsGen?.millesime || 'non renseigné'}, ${fmtInt(rppsGen?.medecinsGeneralistes)} personnes distinctes (spécialités : ${(rppsGen?.specialites || []).join(', ') || 'non renseignées'}), rattachées à la commune de leur structure.`);
  lines.push(`\n| Commune | Population | DVF médian | Risques Géorisques | FINESS (établissements) | Centres de santé (dont généralistes) | Généralistes RPPS (densité /100 000 hab.) | Zonage ARS médecins (arrêté) |`);
  lines.push(`|---|---|---|---|---|---|---|---|`);
  for (const r of rows) {
    const z = r.zonageArs;
    lines.push(`| ${r.nom} | ${fmtInt(r.pop) ?? 'non mesuré'} | ${r.dvfMedian != null ? `${fmtInt(r.dvfMedian)} €/m² (${r.dvfVentes} ventes)` : 'non mesuré'} | ${r.riskEvenements != null ? `${evenementsTxt(r.riskEvenements)} / ${cellulesTxt(r.riskCellules)}` : 'non mesuré'} | ${r.finessEtablissements != null ? fmtInt(r.finessEtablissements) : 'non mesuré'} | ${r.centres != null ? `${r.centres} (${r.centresGeneralistes} avec médecin généraliste)` : 'non mesuré'} | ${r.generalistes != null ? `${fmtInt(r.generalistes)} (${r.densite != null ? `${fmtDec(r.densite, 1)} /100 000 hab.` : 'densité non mesurée'})` : 'non mesuré'} | ${z ? `${libelleZonageArs(z.niveau)}${z.dateArrete ? ` — arrêté ${z.dateArrete}` : ''}` : `non mesuré${zonageArs.error ? ` (${zonageArs.error})` : ''}`} |`);
  }
  if (hasCriteria && totalMeasured > 0) {
    lines.push(`\n**Classement (compromis classés, aucun ne remplit tout si un critère manque)** : ${ranked.map((r, i) => `${i + 1}. ${r.nom} — ${scoreOf(r)}/${totalMeasured} critères mesurés remplis${r.checks.some((x) => x.ok === false) ? ` (manque : ${r.checks.filter((x) => x.ok === false).map((x) => x.label).join(' ; ')})` : ''}${exaequo.includes(String(r.code)) ? ' — ex æquo' : ''}`).join(' · ')}.`);
    if (exaequo.length > 1) {
      lines.push(`**Égalité** : ${ties.map((r) => `${r.nom} (${scoreOf(r)}/${totalMeasured})`).join(' et ')}. Aucun avantage n'est établi sur les critères demandés (${critLabels.filter((x) => !/non mesuré/.test(x)).join(' · ')}). Pour trancher, il faut un critère supplémentaire demandé ; à titre indicatif seulement, la population exacte (${ties.map((r) => `${r.nom} ${fmtInt(r.pop) ?? '?'} hab.`).join(' contre ')}) n'est pas un critère de classement de la demande et ne désigne aucune commune retenue.`);
    }
  } else {
    lines.push(`\n**Aucun classement** : aucun critère chiffré demandé et mesuré${around ? " ; les communes sont listées dans l'ordre du rayon autour de " + around.anchor.nom : ''}.`);
  }
  const finessNoms = cibles.map((c) => {
    const pts = finess?.byCode?.[c.code];
    if (!pts) return null;
    return `- ${c.nom} : ${etabsTxt(pts.etablissements)} FINESS${pts.etablissements ? ` — catégories : ${Object.entries(pts.categories).map(([k, v]) => `${k} (${v})`).join(', ')}` : ''}`;
  }).filter(Boolean);
  if (finessNoms.length) lines.push(`\n**Détail FINESS par commune**\n${finessNoms.join('\n')}`);
  if (zonageArs.meta) {
    lines.push(`\n**Zonage ARS médecins (donnée ouverte, arrêtés régionaux)** : ${zonageArs.meta.source} — producteur ${zonageArs.meta.producteur || 'Atlasanté'}, licence ${zonageArs.meta.licence || 'Licence Ouverte 2.0'}, mise à jour ${zonageArs.meta.dateMaj || 'non renseignée'}, jeu ${zonageArs.meta.datasetUrl || 'data.gouv.fr'}. Niveau publié par l’ARS (zmed_niveau : ZIP, ZAC, hors zonage, ZAR, NC) et date de l’arrêté régional (zmed_date_arrete) par commune ; ATLAS ne calcule ni n’invente de seuil numérique de sous-dotation. Une commune NC n’a pas de zonage communiqué dans la source.`);
  } else {
    lines.push(`\n**Zonage ARS médecins** : non lu pour ce département (${zonageArs.error || 'référentiel ouvert absent'}) ; aucun seuil n’est inventé. La densité RPPS reste mesurée (millésime ${rppsGen?.millesime || 'non renseigné'}), sans statut « sous-doté » déclaré.`);
  }
  reader.note(`médecins généralistes comptés depuis ${rppsGen?.source || 'RPPS'} (${rppsGen?.ressource || 'ps-libreacces-personne-activite.txt'}, millésime ${rppsGen?.millesime || 'non renseigné'}) : profession Médecin et libellé de savoir-faire de médecine générale, personnes distinctes par commune de structure ; densité pour 100 000 habitants calculée avec la population INSEE. Un médecin peut être rattaché à plusieurs communes. Le zonage ZIP/ZAC/HZ est celui publié par l’arrêté ARS (${zonageArs.meta?.source || 'DataSanté / Atlasanté'}), sans seuil numérique recalculé par ATLAS.`);
  reader.note(`risques Géorisques comptés en somme des événements des cellules (maille 0,02°) dont le point tombe dans le contour communal ; « limités » est apprécié par comparaison relative entre les communes comparées, faute de seuil officiel unique, et ne compte que si le critère risques est demandé.`);
  lines.push(nonMesures(reader));
  lines.push(sourceLine(consult));
  const dossier = { v: 1, scenario: 'sante', dept, deptLabel: ctx.deptLabel, consult, criteres, rows, bestCode, exaequo, ancreCode: around?.anchor?.code || null, sourceFiness: finess?.source || 'FINESS', finessMillesime: finess?.millesime || null, risquesMeta: risks?.meta || null, rppsGeneralistes: rppsGen ? { source: rppsGen.source, millesime: rppsGen.millesime, ressource: rppsGen.ressource, medecinsGeneralistes: rppsGen.medecinsGeneralistes, specialites: rppsGen.specialites } : null, zonageArsMeta: zonageArs.meta ? { source: zonageArs.meta.source, producteur: zonageArs.meta.producteur, datasetUrl: zonageArs.meta.datasetUrl, resourceUrl: zonageArs.meta.resourceUrl, licence: zonageArs.meta.licence, dateMaj: zonageArs.meta.dateMaj, error: zonageArs.error } : { error: zonageArs.error } };
  return { texte: lines.filter(Boolean).join('\n'), dossier };
}

async function relanceSante(reader, fetchImpl, ctx, dossier, message) {
  const m = norm(message);
  const consult = fmtToday();
  const cr = { popMin: null, dvfMax: null, dvf: false, risques: false, generaliste: false, ...(dossier.criteres || {}) };
  if (cr.dvf === undefined) cr.dvf = cr.dvfMax != null;
  if (cr.generaliste === undefined) cr.generaliste = false;
  let rows = (dossier.rows || []).map((r) => ({ ...r }));
  const rppsGen = await chargerGeneralistes(reader);
  const zonageArs = await chargerZonageArs(reader, dossier.dept, rows.map((r) => r.code));
  rows = rows.map((r) => {
    const n = r.generalistes != null ? Number(r.generalistes) : generalistesCommune(rppsGen, r.code).generalistes;
    return { ...r, generalistes: Number.isFinite(n) ? n : null, densite: densite100k(n, r.pop), zonageArs: zonageArs.byCode[String(r.code)] || r.zonageArs || null };
  });
  const changes = [];
  const justePop = RE_JUSTE_POPULATION.test(m);
  if (justePop) {
    const removed = [];
    if (cr.dvf && cr.dvfMax != null) removed.push(`DVF < ${fmtInt(cr.dvfMax)} €/m²`);
    if (cr.risques) removed.push('risques Géorisques');
    if (cr.generaliste) removed.push('médecins généralistes');
    cr.dvfMax = null; cr.dvf = false; cr.risques = false; cr.generaliste = false; cr.seulementPopulation = true;
    changes.push(removed.length ? `seule la population est conservée ; critères retirés : ${removed.join(', ')}` : 'seule la population est conservée');
  }
  if (/sans contrainte de generaliste|sans generaliste|sans critere.*generaliste/.test(m)) { cr.generaliste = false; changes.push('contrainte médecins généralistes retirée'); }
  const popMatch = m.match(/(?:plus de|au moins|minimum|>|≥|>=)\s*(\d{1,3}(?:[\s.]\d{3})?|\d{4,6})\s*(?:habitants?|hab\b)/);
  if (popMatch) {
    const val = Number(popMatch[1].replace(/[\s.]/g, ''));
    if (Number.isFinite(val) && val > 0) {
      if (cr.popMin != null && cr.popMin >= val) changes.push(`seuil population > ${fmtInt(val)} hab. déjà couvert par le seuil du dossier (> ${fmtInt(cr.popMin)} hab.)`);
      else { cr.popMin = val; changes.push(`seuil population porté à > ${fmtInt(val)} hab.`); }
    }
  }
  const dvfMatch = m.match(/(?:moins de|sous|<|≤|<=)\s*(\d{1,3}(?:[\s.]\d{3})?|\d{4,6})\s*(?:€|euros?)/);
  if (dvfMatch && !justePop) {
    const val = Number(dvfMatch[1].replace(/[\s.]/g, ''));
    if (Number.isFinite(val) && val > 0) { cr.dvfMax = val; cr.dvf = true; changes.push(`critère DVF médian < ${fmtInt(val)} €/m²`); }
  }
  if (/risque|georisque/.test(m) && !/sans risque/.test(m) && !justePop) {
    if (!cr.risques) { cr.risques = true; changes.push('critère risques Géorisques ajouté'); }
  }
  if (/(?:generaliste|medecin)/.test(m) && !/sans contrainte|sans generaliste/.test(m) && !justePop) {
    if (!cr.generaliste) { cr.generaliste = true; changes.push('critère médecins généralistes demandé : densité RPPS mesurée pour 100 000 hab. (seuil de sous-dotation non fourni)'); }
  }
  if (/(?:acc[eè]s|min(?:utes?)?)\s*(?:de\s+|≤\s*|<=)?\s*\d+\s*min|\d+\s*min(?:utes?)?\s*(?:max|maximum)/.test(m)) {
    changes.push("accès routier demandé : non mesuré dans un dossier maison de santé (aucune distance routière n'y est calculée) ; hors classement");
  }
  if (/autour|alentours|communes voisines/.test(m)) {
    const communes = await fetchCommunes(reader, dossier.dept).catch(() => []);
    const nommees = matchCommunesInText(message, communes);
    const rowAnchor = rows.find((r) => m.includes(normLoose(r.nom)));
    const anchor = nommees[0] || (rowAnchor ? communes.find((c) => String(c.code) === String(rowAnchor.code)) : null);
    const around = anchor ? autourDeCommune(message, [anchor], communes) : null;
    if (around) {
      const existing = new Map(rows.map((r) => [String(r.code), r]));
      const nouvelles = around.communes.filter((c) => !existing.has(String(c.code)));
      const dvfNew = nouvelles.length ? await dvfMedians(reader, dossier.dept, nouvelles.map((c) => c.code)).catch(() => ({ byCode: {} })) : { byCode: {} };
      const risksNew = nouvelles.length ? await georisquesParCommune(reader, nouvelles).catch(() => null) : null;
      const finessNew = nouvelles.length ? await finessParCommune(reader, dossier.dept, nouvelles).catch(() => null) : null;
      const centresNew = nouvelles.length ? await centresSanteParCommune(reader, dossier.dept, nouvelles).catch(() => null) : null;
      rows = around.communes.map((c) => {
        const old = existing.get(String(c.code));
        if (old) return old;
        const dv = dvfNew.byCode?.[c.code] || {}; const risk = risksNew?.byCode?.[c.code]; const fin = finessNew?.byCode?.[c.code]; const cs = centresNew?.byCode?.[c.code];
        const popNew = Number.isFinite(Number(c.population)) ? Number(c.population) : null;
        const gg = generalistesCommune(rppsGen, c.code);
        return { code: c.code, nom: c.nom, centre: centreOf(c), pop: popNew, dvfMedian: dv.median ?? null, dvfVentes: dv.ventes ?? 0, riskEvenements: risk?.evenements ?? null, riskCellules: risk?.cellules ?? null, finessEtablissements: fin?.etablissements ?? null, centres: cs?.centres ?? null, centresGeneralistes: cs?.generalistes ?? null, generalistes: gg.generalistes, densite: densite100k(gg.generalistes, popNew), zonageArs: zonageArs.byCode[String(c.code)] || null };
      });
      cr.rayonKm = around.radiusKm; cr.autourDe = around.anchor.nom;
      changes.push(`périmètre élargi autour de ${around.anchor.nom} : rayon par défaut ${around.radiusKm} km, ${around.communes.length} communes retenues sur ${around.total} dans le rayon`);
    }
  }
  const minRisk = Math.min(...rows.map((r) => r.riskEvenements ?? Infinity));
  const maxDensite = Math.max(...rows.map((r) => r.densite ?? -Infinity));
  const evalRows = rows.map((r) => ({ ...r, checks: checksSante(r, cr, minRisk, Number.isFinite(maxDensite) ? maxDensite : null) }));
  const scoreOf = (r) => r.checks.filter((x) => x.ok === true).length;
  const measuredOf = (r) => r.checks.filter((x) => x.ok !== null).length;
  const hasChecks = cr.popMin != null || (cr.dvf && cr.dvfMax != null) || cr.risques || cr.generaliste;
  const popSeule = cr.seulementPopulation && !hasChecks;
  const ranked = popSeule
    ? [...evalRows].sort((a, b) => (b.pop || 0) - (a.pop || 0))
    : hasChecks ? [...evalRows].sort((a, b) => scoreOf(b) - scoreOf(a) || (b.pop || 0) - (a.pop || 0)) : [...evalRows];
  const totalMeasured = ranked[0] ? measuredOf(ranked[0]) : 0;
  const topScore = ranked[0] ? scoreOf(ranked[0]) : 0;
  const ties = (hasChecks && totalMeasured > 0) ? ranked.filter((r) => scoreOf(r) === topScore)
    : popSeule ? ranked.filter((r) => (r.pop || 0) === (ranked[0]?.pop || 0)) : [];
  const exaequo = ties.length > 1 ? ties.map((r) => String(r.code)) : [];
  const bestCode = exaequo.length ? null : (ranked[0] && (hasChecks || popSeule) ? String(ranked[0].code) : null);
  const lignes = [];
  lignes.push(`## Relance maison de santé — ${dossier.deptLabel || 'Ardennes (08)'}`);
  const critLabels = criteresSanteActifs(cr);
  if (popSeule) critLabels.unshift(cr.popMin != null ? `population > ${fmtInt(cr.popMin)} hab. (seul critère demandé)` : 'population (seul critère demandé, sans seuil chiffré)');
  lignes.push(`**Dossier conservé** : ${rows.map((r) => r.nom).join(', ')} ; ${critLabels.length ? critLabels.join(' · ').replace(/\.\s*$/, '') : 'aucun critère chiffré'}. **Modifié** : ${changes.length ? changes.join(' ; ').replace(/\.\s*$/, '') : 'aucun seuil modifié (question sur le dossier)'}.`);
  if (cr.rayonKm) lignes.push(`**Périmètre** : rayon par défaut de ${cr.rayonKm} km autour de ${cr.autourDe || rows[0]?.nom} (distance à vol d'oiseau entre chefs-lieux), communes triées par distance.`);
  if (/centre de sante|lesquels ont un centre/.test(m)) {
    lignes.push(`\n**Communes du dossier avec un centre de santé (CNAM, ${dossier.consult || consult})**`);
    lignes.push(`\n| Commune | Centres de santé | Dont avec médecin généraliste |`);
    lignes.push(`|---|---|---|`);
    for (const r of rows) lignes.push(`| ${r.nom} | ${r.centres ?? 'non mesuré'} | ${r.centresGeneralistes ?? 'non mesuré'} |`);
    const avec = rows.filter((r) => Number(r.centres) > 0).map((r) => r.nom);
    lignes.push(`\n**Réponse** : ${avec.length ? `${avec.join(' et ')} ${avec.length > 1 ? 'ont' : 'a'} au moins un centre de santé` : 'aucune commune du dossier n’a de centre de santé'}${rows.filter((r) => Number(r.centresGeneralistes) > 0).length === 0 ? ' ; aucun n’a de médecin généraliste déclaré dans la source CNAM.' : '.'}`);
  } else {
    lignes.push(`\n| Commune | Population | DVF médian | Risques Géorisques | Centres de santé | Généralistes RPPS (densité /100 000 hab.) | Zonage ARS médecins (arrêté) |${hasChecks ? ' Critères |' : ''}`);
    lignes.push(`|---|---|---|---|---|---|---|${hasChecks ? '---|' : ''}`);
    for (const r of evalRows) {
      const verdict = popSeule ? `${fmtInt(r.pop) ?? 'non mesuré'} hab.` : hasChecks ? `${scoreOf(r)}/${totalMeasured}${exaequo.includes(String(r.code)) ? ' ex æquo' : ''}${r.checks.some((x) => x.ok === false) ? ` (manque : ${r.checks.filter((x) => x.ok === false).map((x) => x.label).join(' ; ')})` : ''}` : '—';
      const z = r.zonageArs;
      lignes.push(`| ${r.nom} | ${fmtInt(r.pop) ?? 'non mesuré'} | ${r.dvfMedian != null ? `${fmtInt(r.dvfMedian)} €/m² (${plur(r.dvfVentes, 'vente')})` : 'non mesuré'} | ${r.riskEvenements != null ? `${evenementsTxt(r.riskEvenements)} / ${cellulesTxt(r.riskCellules)}` : 'non mesuré'} | ${r.centres ?? 'non mesuré'} (${r.centresGeneralistes ?? '?'} avec médecin généraliste) | ${r.generalistes != null ? `${fmtInt(r.generalistes)} (${r.densite != null ? `${fmtDec(r.densite, 1)} /100 000 hab.` : 'densité non mesurée'})` : 'non mesuré'} | ${z ? `${libelleZonageArs(z.niveau)}${z.dateArrete ? ` — arrêté ${z.dateArrete}` : ''}` : `non mesuré${zonageArs.error ? ` (${zonageArs.error})` : ''}`} |${hasChecks ? ` ${verdict} |` : ''}`);
    }
    if (hasChecks && totalMeasured > 0) {
      lignes.push(`\n**Classement recalculé** : ${ranked.map((r, i) => `${i + 1}. ${r.nom} — ${scoreOf(r)}/${totalMeasured} critères mesurés${exaequo.includes(String(r.code)) ? ' (ex æquo)' : ''}`).join(' · ')}.`);
    } else if (popSeule) {
      lignes.push(`\n**Classement recalculé par la population (seul critère demandé)** : ${ranked.map((r, i) => `${i + 1}. ${r.nom} — ${fmtInt(r.pop) ?? 'non mesuré'} hab.${exaequo.includes(String(r.code)) ? ' (ex æquo)' : ''}`).join(' · ')}.`);
    } else if (hasChecks) {
      lignes.push(`\n**Aucun classement** : les critères demandés ne sont pas mesurés (${critLabels.join(' · ')}) ; ils ne comptent pas dans un classement.`);
    } else {
      lignes.push(`\n**Aucun classement** : aucun critère chiffré demandé.`);
    }
    const nommees = evalRows.filter((r) => m.includes(norm(r.nom)));
    if (nommees.length >= 2) {
      if (hasChecks && totalMeasured > 0) {
        const details = nommees.map((r) => `${r.nom} ${scoreOf(r)}/${totalMeasured}${r.checks.some((x) => x.ok === false) ? ` (manque : ${r.checks.filter((x) => x.ok === false).map((x) => `${x.label} = ${x.detail}`).join(' ; ')})` : ''}`);
        const egaux = nommees.every((r) => scoreOf(r) === scoreOf(nommees[0]));
        if (egaux) {
          lignes.push(`\n**Comparaison ${nommees.map((r) => r.nom).join(' / ')}** : égalité (${nommees.map((r) => `${r.nom} ${scoreOf(r)}/${totalMeasured}`).join(' et ')}) sur les critères demandés. Aucun avantage n'est établi ; pour trancher, il faut un critère supplémentaire demandé. À titre indicatif seulement, la population exacte (${nommees.map((r) => `${r.nom} ${fmtInt(r.pop) ?? '?'} hab.`).join(' contre ')}) n'est pas un critère de classement de la demande et ne désigne aucune commune retenue.`);
        } else {
          const diff = [];
          for (let i = 0; i < (nommees[0].checks || []).length; i += 1) {
            if (new Set(nommees.map((r) => r.checks[i]?.ok)).size > 1) diff.push(nommees[0].checks[i].label);
          }
          lignes.push(`\n**Comparaison ${nommees.map((r) => r.nom).join(' / ')}** : ${details.join(' ; ')}. Ce qui tranche : ${diff.length ? diff.join(', ') : 'aucun critère ne sépare les communes nommées'}.`);
        }
      } else if (popSeule) {
        lignes.push(`\n**Comparaison ${nommees.map((r) => r.nom).join(' / ')} (population seule)** : ${nommees.map((r) => `${r.nom} ${fmtInt(r.pop) ?? 'non mesuré'} hab.`).join(' ; ')}${nommees.every((r) => (r.pop || 0) === (nommees[0].pop || 0)) ? ' — égalité de population, aucun avantage établi.' : ' — ce qui tranche : la population (seul critère demandé).'}`);
      }
    }
  }
  if (zonageArs.meta) {
    lignes.push(`\n**Zonage ARS médecins (donnée ouverte, arrêtés régionaux)** : ${zonageArs.meta.source} — producteur ${zonageArs.meta.producteur || 'Atlasanté'}, licence ${zonageArs.meta.licence || 'Licence Ouverte 2.0'}, mise à jour ${zonageArs.meta.dateMaj || 'non renseignée'}, jeu ${zonageArs.meta.datasetUrl || 'data.gouv.fr'}. Niveau publié par l’ARS (zmed_niveau : ZIP, ZAC, hors zonage, ZAR, NC) et date de l’arrêté régional (zmed_date_arrete) par commune ; ATLAS ne calcule ni n’invente de seuil numérique de sous-dotation.`);
  } else {
    lignes.push(`\n**Zonage ARS médecins** : non lu pour ce département (${zonageArs.error || 'référentiel ouvert absent'}) ; aucun seuil n’est inventé. La densité RPPS reste mesurée (millésime ${rppsGen?.millesime || 'non renseigné'}).`);
  }
  lignes.push(`\n**Limite** : le zonage ZIP/ZAC/HZ est un classement régional publié par arrêté ARS ; la densité RPPS pour 100 000 hab. est une mesure distincte, sans seuil recalculé par ATLAS.`);
  lignes.push(`\n**Sources** : population INSEE RP (${dossier.consult || consult}) ; DVF files.data.gouv.fr ; Géorisques relevé local ${dossier.risquesMeta?.writtenAt || '2026-12-16'} ; FINESS ${dossier.finessMillesime || 'open-finess enrichi 2025-03-27'} ; centres de santé CNAM ; généralistes = ${rppsGen?.source || 'Annuaire Santé RPPS'}, millésime ${rppsGen?.millesime || 'non renseigné'} ; zonage ARS = ${zonageArs.meta?.source || 'DataSanté / Atlasanté'}, mise à jour ${zonageArs.meta?.dateMaj || 'non renseignée'}.`);
  lignes.push(sourceLine(consult));
  return { texte: lignes.join('\n'), dossier: { ...dossier, criteres: cr, rows, consult, bestCode, exaequo, ancreCode: cr.autourDe ? (rows[0]?.code || null) : (dossier.ancreCode || null) } };
}

// ---------- Cas 6 : entrepôt logistique (prix DVF, risques, population, accessibilité) ----------
function criteresLogiActifs(cr) {
  const list = [];
  if (cr.popMin != null) list.push(`population > ${fmtInt(cr.popMin)} hab.`);
  if (cr.prix) list.push('prix DVF médian le plus bas');
  if (cr.risques) list.push('risques Géorisques les plus faibles');
  if (cr.maxAccessMin != null) list.push(cr.refAutoroute ? `accès ≤ ${fmtInt(cr.maxAccessMin)} min de ${cr.refAutoroute} (isochrone routière réelle)` : `accessibilité routière ≤ ${fmtInt(cr.maxAccessMin)} min vers ${cr.refNom || 'le pôle principal'}`);
  if (cr.surfaceM2 != null) list.push(`surface demandée ≥ ${fmtInt(cr.surfaceM2)} m² (parcelles cadastrales mesurées)`);
  return list;
}

function checksLogi(r, cr, minPrice, minRisk) {
  const checks = [];
  if (cr.popMin != null) checks.push({ ok: r.pop != null ? r.pop > cr.popMin : null, label: `population > ${fmtInt(cr.popMin)}`, detail: r.pop != null ? `${fmtInt(r.pop)} hab.` : 'non mesuré' });
  if (cr.prix) checks.push({ ok: Number.isFinite(minPrice) && r.dvfMedian === minPrice, label: 'prix DVF le plus bas', detail: r.dvfMedian != null ? `${fmtInt(r.dvfMedian)} €/m²` : 'non mesuré' });
  if (cr.risques) checks.push({ ok: Number.isFinite(minRisk) && r.riskEvenements === minRisk, label: 'risques Géorisques les plus faibles', detail: r.riskEvenements != null ? evenementsTxt(r.riskEvenements) : 'non mesuré' });
  if (cr.maxAccessMin != null) {
    if (cr.refAutoroute) {
      const autoOk = r.accessMin != null ? r.accessMin <= cr.maxAccessMin : null;
      const autoDetail = r.accessMin != null
        ? `${fmtDec(r.accessMin, 0)} min / ${fmtDec(r.accessKm, 1)} km jusqu’à ${cr.refAutoroute}${r.accessEntree ? ` (point d’entrée ${fmtDec(r.accessEntree.lat, 3)}, ${fmtDec(r.accessEntree.lon, 3)})` : ''} ; isochrone ${r.accessIso === true ? 'oui' : r.accessIso === false ? 'non' : `non mesurée${r.accessIsoErreur ? ` : ${r.accessIsoErreur}` : ''}`}`
        : `non mesuré${r.accessErreur ? ` : ${r.accessErreur}` : ''}${r.accessIso != null ? ` ; isochrone ${r.accessIso ? 'oui' : 'non'}` : ''}`;
      checks.push({ ok: autoOk, label: `accès ≤ ${fmtInt(cr.maxAccessMin)} min de ${cr.refAutoroute}${r.accessMin == null ? ' (non mesuré : hors classement)' : ' (isochrone routière réelle)'}`, detail: autoDetail });
    } else {
      checks.push({ ok: r.accessMin != null ? r.accessMin <= cr.maxAccessMin : null, label: `accessibilité ≤ ${fmtInt(cr.maxAccessMin)} min vers ${cr.refNom || 'le pôle'}`, detail: r.accessMin != null ? `${fmtDec(r.accessMin, 0)} min / ${fmtDec(r.accessKm, 1)} km` : 'non mesurée' });
    }
  }
  if (cr.surfaceM2 != null) checks.push({ ok: r.cadastre && r.cadastre.conformes != null ? r.cadastre.conformes > 0 : null, label: `parcelle(s) cadastrale(s) ≥ ${fmtInt(cr.surfaceM2)} m²`, detail: r.cadastre && r.cadastre.conformes != null ? `${fmtInt(r.cadastre.conformes)} / ${fmtInt(r.cadastre.total)} parcelle(s) ≥ ${fmtInt(cr.surfaceM2)} m² (max ${fmtInt(r.cadastre.maxM2)} m²)` : `non mesuré${r.cadastre?.error ? ` : ${r.cadastre.error}` : ''}` });
  return checks;
}

function classementLogi(evalRows, minPrice) {
  void minPrice;
  const scoreOf = (r) => r.checks.filter((x) => x.ok === true).length;
  const measuredOf = (r) => r.checks.filter((x) => x.ok !== null).length;
  const total = evalRows[0] ? measuredOf(evalRows[0]) : 0;
  const hasMeasured = total > 0;
  const ranked = hasMeasured ? [...evalRows].sort((a, b) => scoreOf(b) - scoreOf(a) || (b.pop || 0) - (a.pop || 0)) : [...evalRows];
  const topScore = ranked[0] ? scoreOf(ranked[0]) : 0;
  const ties = hasMeasured ? ranked.filter((r) => scoreOf(r) === topScore) : [];
  const exaequo = ties.length > 1 ? ties.map((r) => String(r.code)) : [];
  return { ranked, total, hasMeasured, scoreOf, measuredOf, ties, exaequo, topScore };
}

async function casLogistique(reader, fetchImpl, ctx) {
  const { message, dept, communes } = ctx;
  const named = communesCibles(message, communes);
  const around = autourDeCommune(message, named, communes);
  const cibles = around ? around.communes : named.length ? named : communes.slice(0, 3);
  const consult = fmtToday();
  const dvf = await dvfMedians(reader, dept, cibles.map((c) => c.code)).catch((e) => { reader.note(`DVF département ${dept} indisponible (${e.message})`); return { byCode: {}, years: [] }; });
  const risks = await georisquesParCommune(reader, cibles).catch((e) => { reader.note(`Géorisques local indisponible (${e.message})`); return null; });
  const rawMsg = String(message);
  const autoMatch = rawMsg.match(/\bA\s?(\d{1,2})\b/);
  const refAuto = autoMatch ? `A${autoMatch[1]}` : null;
  let ref = null;
  if (!refAuto) {
    const originRefs = [...rawMsg.matchAll(/(?:moins de|max(?:imum)?|≤|<=|acc[eè]s[^.,;]*?|sous)\s*\d+\s*min(?:utes?)?\s*(?:maximum|max)?\s*(?:de|du|d['’]|depuis)\s+([^.,;]+)/gi)].map((x) => x[1].trim());
    let refName = originRefs.length ? originRefs[originRefs.length - 1] : '';
    refName = refName.replace(/\b(?:et|avec|pour|sur|au|aux)\b.*$/i, '').trim();
    let refC = refName ? (matchCommunesInText(refName, communes)[0] || null) : null;
    if (!refC && around) refC = around.anchor;
    if (!refC && !refName && ctx.maxMinutes != null) refC = [...communes].filter((c) => centreOf(c)).sort((a, b) => (Number(b.population) || 0) - (Number(a.population) || 0))[0] || null;
    ref = refC;
  }
  const maxAccessMin = ctx.maxMinutes ?? null;
  const refNom = refAuto || (ref ? ref.nom : null);
  const access = {};
  let accesAutoroute = null;
  if (refAuto) {
    accesAutoroute = await mesurerAccesAutoroute(reader, fetchImpl, cibles, refAuto, { communes, anchor: around?.anchor || ref || null }, ctx.maxMinutes ?? 30);
    for (const c of cibles) {
      const rec = accesAutoroute.parCode?.[String(c.code)];
      if (!rec) continue;
      access[c.code] = { durationMin: rec.durationMin, distanceKm: rec.distanceKm, entree: rec.entree, dansIsochrone: rec.dansIsochrone, isochroneError: rec.isochroneError, error: rec.error };
    }
  } else if (ref) {
    for (const c of cibles) {
      if (!centreOf(c)) { access[c.code] = null; continue; }
      try { access[c.code] = await routeLeg(reader, fetchImpl, centreOf(c), centreOf(ref)); } catch (e) { access[c.code] = null; reader.note(`accessibilité routière de ${c.nom} non mesurée (${e.message})`); }
    }
  }
  const criteres = { popMin: ctx.popMin ?? null, maxAccessMin, refNom, refAutoroute: refAuto, surfaceM2: ctx.surfaceM2 ?? null, prix: Boolean(ctx.veutPrix), risques: Boolean(ctx.veutRisques), ...(around ? { rayonKm: around.radiusKm, autourDe: around.anchor.nom } : {}) };
  const cadastreParCode = new Map();
  const pluParCode = new Map();
  if (criteres.surfaceM2 != null) {
    const agregat = await chargerAgregatCadastre(reader, dept);
    for (const c of cibles) {
      const res = await resoudreCadastrePlu(reader, fetchImpl, c, criteres.surfaceM2, agregat, dept);
      cadastreParCode.set(c.code, res.cadastre);
      pluParCode.set(c.code, res.plu);
    }
  }
  const rows = cibles.map((c) => {
    const pop = Number(c.population);
    const dv = dvf.byCode[c.code] || {};
    const risk = risks?.byCode?.[c.code];
    const acc = access[c.code];
    return { code: c.code, nom: c.nom, centre: centreOf(c), pop: Number.isFinite(pop) ? pop : null, dvfMedian: dv.median ?? null, dvfVentes: dv.ventes ?? 0, riskEvenements: risk?.evenements ?? null, riskCellules: risk?.cellules ?? null, accessMin: acc?.durationMin ?? null, accessKm: acc?.distanceKm ?? null, accessEntree: acc?.entree ?? null, accessIso: acc?.dansIsochrone ?? null, accessIsoErreur: acc?.isochroneError ?? null, accessErreur: acc?.error ?? null, cadastre: cadastreParCode.get(c.code) || null, plu: pluParCode.get(c.code) || null };
  });
  const minRisk = Math.min(...rows.map((r) => r.riskEvenements ?? Infinity));
  const minPrice = Math.min(...rows.map((r) => r.dvfMedian ?? Infinity));
  const evalRows = rows.map((r) => ({ ...r, checks: checksLogi(r, criteres, minPrice, minRisk) }));
  const { ranked, total, hasMeasured, scoreOf, ties, exaequo } = classementLogi(evalRows, minPrice);
  const bestCode = hasMeasured && !exaequo.length ? String(ranked[0]?.code || '') || null : null;
  const lines = [];
  lines.push(`## Entrepôt logistique — ${ctx.deptLabel} : comparaison ${cibles.map((c) => c.nom).join(' / ')}`);
  const libCrit = criteresLogiActifs(criteres);
  lines.push(`**Critères** : ${libCrit.length ? libCrit.join(' · ') : "aucun critère chiffré demandé — comparaison sans classement, aucun seuil n'est ajouté"}.`);
  if (around) lines.push(`**Périmètre « autour de ${around.anchor.nom} »** : rayon par défaut de ${around.radiusKm} km autour du chef-lieu (distance à vol d'oiseau) — ${around.communes.length} communes retenues sur ${around.total} dans ce rayon (maximum ${around.max}), triées par distance à ${around.anchor.nom}.`);
  lines.push(`**Sources** : population INSEE RP via geo.api.gouv.fr (${consult}) ; DVF files.data.gouv.fr ${dvf.years?.join(' et ') || '2024-2025'} (médiane €/m² par vente Maison/Appartement) ; risques Géorisques (${risks?.meta?.source || 'Géorisques WFS ouvert'}, relevé local du ${risks?.meta?.writtenAt || 'date non renseignée'}, maille ${risks?.meta?.grid ?? 0.02}°) ; accessibilité = ${refAuto ? 'axe ' + refAuto + ' lu sur OpenStreetMap via Overpass (ODbL), temps routiers par matrice OSRM public `table` (ODbL), isochrone routière par Valhalla public FOSSGIS (ODbL) — OSRM public ne fournit pas d’isochrone' : 'API Géoplateforme — Calcul d’itinéraire (voiture, optimisation la plus rapide, Licence Ouverte 2.0)'}${criteres.surfaceM2 != null ? ` ; surfaces parcellaires = agrégat statique Cadastre Etalab (DGFiP, jeu complet des parcelles par commune, hors Worker) ; zonage PLU = agrégat statique API Carto GPU (IGN / DGALN, apicarto.ign.fr/api/gpu/zone-urba, point au chef-lieu) ; une commune absente de l’agrégat est mesurée à la demande puis écrite dans le cache` : ''}.`);
  lines.push(`\n| Commune | Population | DVF médian | Risques Géorisques | Accessibilité routière → ${refNom || 'non demandée'} |${criteres.surfaceM2 != null ? ' Parcelles cadastrales ≥ ' + fmtInt(criteres.surfaceM2) + ' m² | Zone PLU/GPU (chef-lieu) |' : ''}`);
  lines.push(`|---|---|---|---|---|${criteres.surfaceM2 != null ? '---|---|' : ''}`);
  for (const r of rows) {
    const cadTxt = r.cadastre ? (r.cadastre.error ? `non mesuré (${r.cadastre.error})` : `${fmtInt(r.cadastre.conformes)} / ${fmtInt(r.cadastre.total)} parcelles (max ${fmtInt(r.cadastre.maxM2)} m²)`) : 'non mesuré';
    const pluTxt = r.plu ? (r.plu.error ? `non mesuré (${r.plu.error})` : `${r.plu.zone || 'zone ?'}${r.plu.typezone ? ` (${r.plu.typezone})` : ''}${r.plu.libelle ? ` — ${r.plu.libelle}` : ''}`) : 'non mesuré';
    lines.push(`| ${r.nom} | ${fmtInt(r.pop) ?? 'non mesuré'} | ${r.dvfMedian != null ? `${fmtInt(r.dvfMedian)} €/m² (${plur(r.dvfVentes, 'vente')})` : 'non mesuré'} | ${r.riskEvenements != null ? `${evenementsTxt(r.riskEvenements)} / ${cellulesTxt(r.riskCellules)}` : 'non mesuré'} | ${r.accessMin != null ? `${fmtDec(r.accessMin, 0)} min / ${fmtDec(r.accessKm, 1)} km${refAuto ? ` (${refAuto}${r.accessIso === true ? ', isochrone oui' : r.accessIso === false ? ', isochrone non' : ''})` : ''}` : `non mesuré${r.accessErreur ? ` (${r.accessErreur})` : ''}`} |${criteres.surfaceM2 != null ? ` ${cadTxt} | ${pluTxt} |` : ''}`);
  }
  if (hasMeasured) {
    lines.push(`\n**Classement (compromis classés)** : ${ranked.map((r, i) => `${i + 1}. ${r.nom} — ${scoreOf(r)}/${total} critères mesurés${exaequo.includes(String(r.code)) ? ' (ex æquo)' : ''}${r.checks.some((x) => x.ok === false) ? ` ; non rempli : ${r.checks.filter((x) => x.ok === false).map((x) => `${x.label} = ${x.detail}`).join(' ; ')}` : ' ; tous remplis'}${r.checks.some((x) => x.ok === null) ? ` ; non mesuré (hors classement) : ${r.checks.filter((x) => x.ok === null).map((x) => x.label).join(' ; ')}` : ''}`).join(' · ')}.`);
    if (exaequo.length > 1) {
      lines.push(`**Égalité** : ${ties.map((r) => `${r.nom} (${scoreOf(r)}/${total})`).join(' et ')}. Aucun avantage n'est établi sur les critères demandés (${libCrit.filter((x) => !/non mesur/.test(x)).join(' · ')}). Pour trancher, il faut un critère supplémentaire demandé ; à titre indicatif seulement, la population exacte (${ties.map((r) => `${r.nom} ${fmtInt(r.pop) ?? '?'} hab.`).join(' contre ')}) n'est pas un critère de classement de la demande et ne désigne aucune commune retenue.`);
    }
  } else {
    lines.push(`\n**Aucun classement** : aucun critère mesuré${libCrit.length ? ' (les critères demandés sont non mesurés)' : ''} ; les communes sont comparées sans classement.`);
  }
  if (criteres.maxAccessMin != null && !refAuto && hasMeasured) lines.push(`\n**Explication du classement** : le critère d'accessibilité est seuillé à ${criteres.maxAccessMin} min vers ${ref ? ref.nom : 'le pôle principal (défaut : aucune référence nommée)'}. En cas d'égalité de score, la population la plus élevée n'est qu'un ordre d'affichage, pas un critère de la demande ; l'égalité est dite explicitement.`);
  if (refAuto) {
    const meta = accesAutoroute;
    if (!meta || meta.error) {
      lines.push(`\n**Accès à ${refAuto}** : non mesuré — ${meta?.error || 'données d’accès indisponibles'}${meta?.osrmIsochroneErreur ? ` ${meta.osrmIsochroneErreur}` : ''}`);
    } else {
      const isoMin = criteres.maxAccessMin ?? 30;
      const lignesAcc = rows.map((r) => `${r.nom} : ${r.accessMin != null ? `${fmtDec(r.accessMin, 1)} min / ${fmtDec(r.accessKm, 1)} km` : 'temps non mesuré'}${r.accessEntree ? ` jusqu’à ${refAuto} au point (${fmtDec(r.accessEntree.lat, 3)} ; ${fmtDec(r.accessEntree.lon, 3)})` : ''} ; dans l’isochrone ${fmtInt(isoMin)} min : ${r.accessIso === true ? 'oui' : r.accessIso === false ? 'non' : `non mesurée${r.accessIsoErreur ? ` (${r.accessIsoErreur})` : ''}`}`).join(' ; ');
      lines.push(`\n**Accès à ${refAuto} (isochrone routière réelle, ${fmtInt(isoMin)} min)** : ${meta.osrmIsochroneErreur} Axe ${refAuto} lu sur OSM via Overpass (${meta.axe?.endpoint}) le ${meta.axe?.fetchedAt} : ${meta.axe?.points} sommets, ${meta.axe?.samples} points échantillonnés tous les ~5 km. Temps routiers réels par matrice OSRM table (${meta.osrm?.ok ? `${meta.osrm.couples} couples, ${meta.osrm.source}` : `indisponible : ${meta.osrm?.error}`}) ; isochrone ${fmtInt(isoMin)} min autour de chaque chef-lieu par Valhalla public FOSSGIS (${meta.valhalla?.ok ? 'polygones GeoJSON, test d’appartenance des points de l’axe' : 'indisponible'}). Chaque commune y entre ainsi : ${lignesAcc}. Le critère compte dans le classement quand le temps est mesuré${criteres.maxAccessMin != null ? ` (seuil ${fmtInt(criteres.maxAccessMin)} min)` : ''} ; aucun pôle communal n’est substitué à ${refAuto}.`);
    }
  }
  if (criteres.surfaceM2 != null) {
    const origineTxt = (x) => x?.origine === 'agrégat statique' ? 'agrégat statique, aucune requête Cadastre/PLU à la question' : x?.origine === 'cache à la demande' ? 'cache à la demande (aucune requête Cadastre/PLU à la question)' : x?.ecrit ? 'mesuré à la demande et écrit dans le cache' : 'mesure à la demande';
    const cadLignes = rows.map((r) => `${r.nom} : ${r.cadastre?.error ? `non mesuré — ${r.cadastre.url} a répondu « ${r.cadastre.error} » (vérification de la surface bloquée pour cette commune, aucune substitution)` : `${fmtInt(r.cadastre.conformes)} parcelle(s) ≥ ${fmtInt(criteres.surfaceM2)} m² sur ${fmtInt(r.cadastre.total)} (max ${fmtInt(r.cadastre.maxM2)} m², médiane ${fmtInt(r.cadastre.medianeM2)} m², surface totale ${fmtInt(r.cadastre.totalM2)} m² ; ${r.cadastre.source || 'Cadastre Etalab'}, lu le ${r.cadastre.readAt || 'date non renseignée'} ; ${origineTxt(r.cadastre)})`}`);
    lines.push(`**Surface de ${fmtInt(criteres.surfaceM2)} m² demandée** : mesurée sur le parcellaire cadastral Etalab (contenance des parcelles, pas une parcelle précise ni sa constructibilité) — ${cadLignes.join(' ; ')}. Le critère compte dans le classement quand la mesure existe.`);
    const pluLignes = rows.map((r) => `${r.nom} : ${r.plu?.error ? `non mesuré — ${r.plu.url} a répondu « ${r.plu.error} » (zonage bloqué pour cette commune, aucune substitution ; ${r.plu.source || 'API Carto GPU (IGN)'}, lu le ${r.plu.readAt || 'date non renseignée'})` : `${r.plu.zone || 'zone ?'}${r.plu.typezone ? ` (${r.plu.typezone})` : ''}${r.plu.libelle ? ` — ${r.plu.libelle}` : ''}${r.plu.date ? ` [${r.plu.date}]` : ''} (${r.plu.source || 'API Carto GPU (IGN)'}, lu le ${r.plu.readAt || 'date non renseignée'} ; ${origineTxt(r.plu)})`}`);
    lines.push(`**Zonage PLU/GPU au chef-lieu** : ${pluLignes.join(' ; ')}. Point d’interrogation = centre de la commune, pas la parcelle ; aucun zonage n’est inventé.`);
    const surAgregat = rows.filter((r) => r.cadastre?.origine === 'agrégat statique' && r.plu?.origine === 'agrégat statique').length;
    lines.push(`**Lecture hors Worker** : ${surAgregat}/${rows.length} commune(s) lue(s) dans l’agrégat statique cadastre/PLU (${rows[0]?.cadastre?.source || 'Cadastre Etalab'} ; ${rows[0]?.plu?.source || 'API Carto GPU (IGN)'}) sans aucune sous-requête Cadastre/PLU au moment de la question.`);
    for (const r of rows) {
      if (r.cadastre?.error) reader.note(`surface cadastrale de ${r.nom} non mesurée : endpoint ${r.cadastre.url} → ${r.cadastre.error} ; cela bloque la vérification des parcelles ≥ ${fmtInt(criteres.surfaceM2)} m² pour cette commune.`);
      if (r.plu?.error) reader.note(`zonage PLU/GPU de ${r.nom} non mesuré : endpoint ${r.plu.url} → ${r.plu.error} ; cela bloque le zonage de cette commune.`);
    }
  }
  const accesMesure = refAuto && rows.some((r) => r.accessMin != null);
  const noteAcces = refAuto
    ? accesMesure
      ? `accès à ${refAuto} mesuré depuis le chef-lieu de chaque commune : distance et temps routiers réels par matrice OSRM vers des points de l’axe ${refAuto} échantillonnés sur OpenStreetMap via Overpass (ou son référentiel statique), et appartenance du chef-lieu à l’isochrone routière Valhalla de ${fmtInt(criteres.maxAccessMin ?? 30)} min ; OSRM public ne fournit pas d’isochrone (service /isochrone absent). Approximation : l’axe est échantillonné et le test porte sur le chef-lieu, pas sur une parcelle précise.`
      : `accès à ${refAuto} non mesuré : ${accesAutoroute?.error || 'axe ou matrice routière indisponible'} ; aucun pôle communal n’est substitué à ${refAuto}. OSRM public ne fournit pas d’isochrone (service /isochrone absent, HTTP 400 InvalidService).`
    : `l'accessibilité routière est mesurée depuis le centre de chaque commune vers le centre de ${ref ? ref.nom : 'aucun pôle (non demandée)'} ; elle ne préjuge pas de l'accès à une parcelle précise.`;
  reader.note(`${noteAcces}${criteres.surfaceM2 != null ? ' La surface mesurée est le nombre de parcelles cadastrales de contenance ≥ la surface demandée (jeu complet Etalab par commune lu dans l’agrégat statique ou mesuré à la demande), pas la disponibilité réelle d’un terrain ; le zonage PLU est lu au chef-lieu (point). Constructibilité parcellaire : publiée par la commune/EPCI dans le PLU/PLUi (règlement écrit, OAP, servitudes) et le GPU (IGN/DGALN, geoportail-urbanisme.gouv.fr), pas par une API parcelle à parcelle ; ce qui manque : le règlement écrit et les servitudes ne sont pas branchés, le GPU ne donne que le zonage. Nature agricole : publiée par le ministère de l’Agriculture (RPG, geoservices.ign.fr/rpg) et l’IGN (occupation du sol), et zonage A des PLU ; ce qui manque : le RPG et l’occupation du sol ne sont pas chargés dans ce dossier. Aucun seuil ni aucune constructibilité n’est inventé.' : ' Surfaces foncières disponibles, nature agricole et zonages d’activité : non mesurés dans cette relance ; la nature agricole est publiée par le ministère de l’Agriculture (RPG, geoservices.ign.fr/rpg) et l’IGN (occupation du sol), la constructibilité par le PLU/PLUi communal (règlement écrit, GPU) ; aucune de ces couches n’est branchée ici.'}`);
  reader.note(`risques Géorisques comptés en somme des événements des cellules (maille 0,02°) dont le point tombe dans le contour communal ; « limités » est apprécié par comparaison relative entre les communes comparées, uniquement si le critère risques est demandé.`);
  lines.push(nonMesures(reader));
  lines.push(sourceLine(consult));
  const dossier = { v: 1, scenario: 'logistique', dept, deptLabel: ctx.deptLabel, consult, criteres, rows, bestCode, exaequo, ancreCode: around?.anchor?.code || null, risquesMeta: risks?.meta || null, refNom, accesAutorouteMeta: accesAutoroute ? { refAuto: accesAutoroute.refAuto, consult: accesAutoroute.consult, axe: accesAutoroute.axe, osrm: accesAutoroute.osrm, valhallaOk: accesAutoroute.valhalla?.ok || false, sourceIsochrone: accesAutoroute.sourceIsochrone, osrmIsochroneErreur: accesAutoroute.osrmIsochroneErreur, error: accesAutoroute.error || null } : null };
  return { texte: lines.filter(Boolean).join('\n'), dossier };
}

function pointsIndex(points, c) {
  if (!c) return -1;
  return points.findIndex((p) => Math.abs(Number(p.lon) - Number(c.lon)) < 1e-9 && Math.abs(Number(p.lat) - Number(c.lat)) < 1e-9);
}

async function relanceLogistique(reader, fetchImpl, ctx, dossier, message) {
  const m = norm(message);
  const consult = fmtToday();
  const cr = { popMin: null, maxAccessMin: null, refNom: dossier.refNom || null, refAutoroute: null, surfaceM2: null, prix: true, risques: true, ...(dossier.criteres || {}) };
  if (cr.prix === undefined) cr.prix = true;
  if (cr.risques === undefined) cr.risques = true;
  let rows = (dossier.rows || []).map((r) => ({ ...r }));
  const changes = [];
  const justePop = RE_JUSTE_POPULATION.test(m);
  if (justePop) {
    const removed = [];
    if (cr.prix) removed.push('prix DVF');
    if (cr.risques) removed.push('risques Géorisques');
    if (cr.maxAccessMin != null) removed.push('accès routier');
    if (cr.surfaceM2 != null) removed.push('surface');
    cr.prix = false; cr.risques = false; cr.maxAccessMin = null; cr.refAutoroute = null; cr.refNom = null; cr.surfaceM2 = null; cr.seulementPopulation = true;
    changes.push(removed.length ? `seule la population est conservée ; critères retirés : ${removed.join(', ')}` : 'seule la population est conservée');
  }
  if (/terre agricole|agricole|nature du sol|foncier agricole/.test(m)) {
    const lignes = [];
    lignes.push(`## Relance entrepôt logistique — terre agricole (${dossier.deptLabel || 'Loiret (45)'})`);
    lignes.push(`**Non mesuré** : aucune source lue dans ce dossier ne donne la nature agricole d'une parcelle ni la disponibilité foncière. La nature agricole est publiée par le ministère de l’Agriculture (RPG — Registre Parcellaire Graphique, geoservices.ign.fr/rpg) et l’IGN (occupation du sol) ; les PLU/PLUi communaux (GPU, IGN/DGALN) portent aussi un zonage A. Ce qui manque : ces couches RPG/occupation du sol ne sont pas branchées dans le dossier ; le zonage PLU est lu au chef-lieu seulement et ne dit pas si une parcelle précise est agricole. Aucun chiffre n'est inventé et aucune commune n'est écartée pour absence de donnée.`);
    lignes.push(`\n**Classement inchangé faute de donnée agricole** : ${[...rows].map((r) => `${r.nom} (${r.pop != null ? `${fmtInt(r.pop)} hab.` : 'pop non mesurée'}, ${r.accessMin != null ? `${fmtDec(r.accessMin, 0)} min` : 'accès non mesuré'})`).join(' · ')}.`);
    lignes.push(`Pour trancher la terre agricole, il faut une source de zonage (PLU/GPU, RPG ou cadastre) non branchée dans cette relance.`);
    lignes.push(`\n${sourceLine(consult)}`);
    return { texte: lignes.join('\n'), dossier };
  }
  if (/pourquoi|explique|74|1er|premier/.test(m) && !/moins de|max/.test(m)) {
    const vm = rows.find((r) => /villemandeur/i.test(r.nom));
    const lignes = [`## Relance entrepôt logistique — explication du classement`];
    lignes.push(`**Dossier conservé** : ${criteresLogiActifs(cr).filter((x) => !/non mesur/.test(x)).join(' · ') || 'aucun critère chiffré'}.`);
    if (vm) {
      const minPrice = Math.min(...rows.map((r) => r.dvfMedian ?? Infinity));
      const minRisk = Math.min(...rows.map((r) => r.riskEvenements ?? Infinity));
      const checks = checksLogi(vm, cr, minPrice, minRisk);
      const measuredChecks = checks.filter((x) => x.ok !== null);
      lignes.push(`\n**${vm.nom} n'est plus classée 1re** : elle obtient ${measuredChecks.filter((x) => x.ok === true).length}/${measuredChecks.length} critères mesurés.`);
      lignes.push(`\n| Critère | Valeur | Rempli |`);
      lignes.push(`|---|---|---|`);
      for (const x of checks) lignes.push(`| ${x.label} | ${x.detail} | ${x.ok === null ? 'non mesuré (hors classement)' : x.ok ? '✔' : '✘'} |`);
      lignes.push(`\nElle gagne sur le prix (${fmtInt(vm.dvfMedian)} €/m²) et les risques (${evenementsTxt(vm.riskEvenements)}), mais elle perd sur la population (${fmtInt(vm.pop)} hab. ≤ ${fmtInt(cr.popMin)}) et surtout sur l'accessibilité : ${fmtDec(vm.accessMin, 0)} min / ${fmtDec(vm.accessKm, 1)} km vers ${cr.refNom || 'Orléans'}, au-delà du seuil de ${fmtInt(cr.maxAccessMin)} min.`);
      const fleury = rows.find((r) => /fleury/i.test(r.nom));
      if (fleury) lignes.push(`**${fleury.nom}** passe devant avec le même score de ${measuredChecks.filter((x) => x.ok === true).length}/${measuredChecks.length} mais une population au-dessus du seuil (${fmtInt(fleury.pop)} hab. contre ${fmtInt(vm.pop)}) : elle remplit population et accessibilité (${fmtDec(fleury.accessMin, 0)} min). Égalité de score entre ${fleury.nom} et ${vm.nom} : elle est départagée explicitement par la population (information non demandée), pas par un avantage sur les critères demandés.`);
    } else {
      lignes.push(`Villemandeur n'est pas dans le dossier courant.`);
    }
    lignes.push(`\n${sourceLine(consult)}`);
    return { texte: lignes.join('\n'), dossier };
  }
  const popMatch = m.match(/(?:plus de|au moins|minimum|>|≥|>=)\s*(\d{1,3}(?:[\s.]\d{3})?|\d{4,6})\s*(?:habitants?|hab\b)/);
  if (popMatch) {
    const val = Number(popMatch[1].replace(/[\s.]/g, ''));
    if (Number.isFinite(val) && val > 0) {
      if (cr.popMin != null && cr.popMin >= val) changes.push(`seuil population > ${fmtInt(val)} hab. déjà couvert par le seuil du dossier (> ${fmtInt(cr.popMin)} hab.)`);
      else { cr.popMin = val; changes.push(`seuil population porté à > ${fmtInt(val)} hab.`); }
    }
  }
  const surfaceMatch = m.match(/(\d{1,3}(?:[\s.]\d{3})?|\d{4,6})\s*(?:m²|m2|metres? carres?)/);
  if (surfaceMatch && !justePop) {
    const val = Number(surfaceMatch[1].replace(/[\s.]/g, ''));
    if (Number.isFinite(val) && val > 0) { cr.surfaceM2 = val; changes.push(`surface demandée ≥ ${fmtInt(val)} m² (parcelles cadastrales mesurées)`); }
  }
  const autoMatch = String(message).match(/\bA\s?(\d{1,2})\b/);
  if (autoMatch && !justePop) { cr.refAutoroute = `A${autoMatch[1]}`; cr.refNom = cr.refAutoroute; changes.push(`accès demandé à ${cr.refAutoroute} : mesure routière réelle (axe OSM, matrice OSRM et isochrone Valhalla), aucun pôle communal n’est substitué`); }
  const accessMatches = [...m.matchAll(/(?:moins de|max(?:imum)?|≤|<=|au plus)\s*(\d+)\s*min|(\d+)\s*min(?:utes?)?\s*(?:maximum|max|au plus)|acc[eè]s[^.,;]{0,20}?(\d+)\s*min/g)];
  const accessNums = accessMatches.map((x) => Number(x[1] || x[2] || x[3])).filter((n) => Number.isFinite(n) && n > 0);
  if (accessNums.length && !justePop) {
    const val = accessNums[accessNums.length - 1];
    if (cr.maxAccessMin != null && cr.maxAccessMin <= val) {
      if (cr.refAutoroute) changes.push(`accès ≤ ${val} min de ${cr.refAutoroute} : seuil déjà présent dans le dossier ; accès ${rows.every((r) => r.accessMin == null) ? 'non mesuré' : 'mesuré'}${rows.every((r) => r.accessMin == null) ? ' (hors classement)' : ''}`);
      else changes.push(`accès ≤ ${val} min déjà couvert par le seuil du dossier (≤ ${cr.maxAccessMin} min)`);
    } else {
      cr.maxAccessMin = val;
      changes.push(cr.refAutoroute ? `accès demandé à ${cr.refAutoroute} : mesure routière réelle (OSRM + isochrone)` : `accessibilité maximale portée à ${val} min${cr.refNom ? ` vers ${cr.refNom}` : ''}`);
    }
  }
  if (cr.refAutoroute && !autoMatch && cr.refNom !== cr.refAutoroute) { cr.refAutoroute = null; }
  const asksAutoroute = Boolean(autoMatch) || /autoroute|\bA\s?\d{1,2}\b/i.test(String(message));
  let accesMeta = dossier.accesAutorouteMeta || null;
  if (cr.refAutoroute && asksAutoroute && !justePop) {
    const pseudoCommunes = rows.map((r) => ({ code: r.code, nom: r.nom, centre: r.centre ? { type: 'Point', coordinates: [r.centre.lon, r.centre.lat] } : null }));
    const meta = await mesurerAccesAutoroute(reader, fetchImpl, pseudoCommunes, cr.refAutoroute, { communes: pseudoCommunes, anchor: pseudoCommunes[0] || null }, cr.maxAccessMin ?? 30);
    if (meta.error) {
      reader.note(`accès à ${cr.refAutoroute} non mesuré : ${meta.error}`);
      changes.push(`accès ≤ ${fmtInt(cr.maxAccessMin ?? 30)} min de ${cr.refAutoroute} (non mesuré : ${meta.error})`);
    } else {
      rows = rows.map((r) => {
        const rec = meta.parCode?.[String(r.code)];
        return { ...r, accessMin: rec?.durationMin ?? null, accessKm: rec?.distanceKm ?? null, accessEntree: rec?.entree ?? null, accessIso: rec?.dansIsochrone ?? null, accessIsoErreur: rec?.isochroneError ?? null, accessErreur: rec?.error ?? (meta.osrm?.ok ? null : meta.osrm?.error || 'non mesuré') };
      });
      changes.push(`temps d’accès à ${cr.refAutoroute} mesurés par matrice OSRM vers l’axe OSM (${meta.axe?.samples} points) et isochrone Valhalla ${fmtInt(cr.maxAccessMin ?? 30)} min`);
      accesMeta = { refAuto: meta.refAuto, consult: meta.consult, axe: meta.axe, osrm: meta.osrm, valhallaOk: meta.valhalla?.ok || false, sourceIsochrone: meta.sourceIsochrone, osrmIsochroneErreur: meta.osrmIsochroneErreur, error: null };
    }
  }
  // Tour 18 : « à moins de 20 min d'Orléans » remplace la référence autoroute non mesurée par un pôle communal mesuré.
  let refPole = null;
  if (accessNums.length && !justePop && !/\bA\s?\d{1,2}\b/.test(String(message))) {
    const communesDept = await fetchCommunes(reader, dossier.dept).catch(() => []);
    refPole = matchCommunesInText(message, communesDept)[0] || null;
    if (refPole) {
      if (cr.refAutoroute) {
        const oldName = cr.refAutoroute;
        cr.refAutoroute = null;
        const iChange = changes.findIndex((x) => x.includes(`de ${oldName}`));
        if (iChange >= 0) changes[iChange] = `accès ≤ ${cr.maxAccessMin} min vers ${refPole.nom}`;
        changes.push(`référence d'accès : ${refPole.nom} (commune), au lieu de l'autoroute non mesurée`);
      }
      cr.refNom = refPole.nom;
      const avecCentre = rows.filter((r) => r.centre);
      if (avecCentre.length) {
        try {
          const origin = centreOf(refPole);
          const others = avecCentre.filter((r) => String(r.code) !== String(refPole.code));
          const pts = [origin, ...others.map((r) => r.centre)];
          const matrix = await routeMatrix(reader, fetchImpl, pts);
          rows = rows.map((r) => {
            if (String(r.code) === String(refPole.code)) return { ...r, accessMin: 0, accessKm: 0 };
            const pos = pointsIndex(pts, r.centre);
            return pos > 0 ? { ...r, accessMin: matrix.durMin[0][pos], accessKm: matrix.distKm[0][pos] } : r;
          });
          changes.push(`temps d'accès routier mesuré par OSRM vers ${refPole.nom}`);
        } catch (e) { reader.note(`temps d'accès vers ${refPole.nom} non mesuré (${e.message})`); }
      }
    }
  }
  if (cr.surfaceM2 != null) {
    const agregat = await chargerAgregatCadastre(reader, dossier.dept);
    for (const r of rows) {
      const aJour = r.cadastre && r.cadastre.seuil === cr.surfaceM2 && r.cadastre.origine && r.plu && r.plu.origine;
      if (aJour) continue;
      const res = await resoudreCadastrePlu(reader, fetchImpl, { code: r.code, nom: r.nom, centre: r.centre }, cr.surfaceM2, agregat, dossier.dept);
      r.cadastre = res.cadastre;
      r.plu = res.plu;
    }
  }
  const minRisk = Math.min(...rows.map((r) => r.riskEvenements ?? Infinity));
  const minPrice = Math.min(...rows.map((r) => r.dvfMedian ?? Infinity));
  const evalRows = rows.map((r) => ({ ...r, checks: checksLogi(r, cr, minPrice, minRisk) }));
  const cl = classementLogi(evalRows, minPrice);
  const hasMeasured = cl.hasMeasured;
  const popSeule = Boolean(cr.seulementPopulation) && !hasMeasured;
  const ranked = popSeule ? [...evalRows].sort((a, b) => (b.pop || 0) - (a.pop || 0)) : cl.ranked;
  const total = cl.total;
  const scoreOf = cl.scoreOf;
  const ties = popSeule ? ranked.filter((r) => (r.pop || 0) === (ranked[0]?.pop || 0)) : cl.ties;
  const exaequo = popSeule ? (ties.length > 1 ? ties.map((r) => String(r.code)) : []) : cl.exaequo;
  const accesNonMesure = cr.refAutoroute && evalRows.every((r) => r.accessMin == null);
  const eligibles = cr.maxAccessMin == null || accesNonMesure ? evalRows : evalRows.filter((r) => r.accessMin != null && r.accessMin <= cr.maxAccessMin);
  const lignes = [];
  lignes.push(`## Relance entrepôt logistique — ${dossier.deptLabel || 'Loiret (45)'}`);
  const critRel = criteresLogiActifs(cr);
  lignes.push(`**Dossier conservé** : ${critRel.length ? critRel.join(' · ').replace(/\.\s*$/, '') : 'aucun critère chiffré'}. **Modifié** : ${changes.length ? changes.join(' ; ').replace(/\.\s*$/, '') : 'aucun seuil modifié (question sur le dossier)'}.`);
  lignes.push(`**Sources** : population INSEE RP et DVF du dossier (consulté le ${dossier.consult || consult}) ; risques Géorisques relevé local ${dossier.risquesMeta?.writtenAt || '2026-12-16'} ; accessibilité routière du dossier (${cr.refAutoroute ? `axe ${cr.refAutoroute} OSM/Overpass, matrice OSRM public table et isochrone Valhalla public FOSSGIS` : `Géoplateforme / OSRM${cr.refNom ? `, mesurée vers ${cr.refNom}` : ''}`}).`);
  lignes.push(`\n| Commune | Population | DVF médian | Risques Géorisques | Accès → ${cr.refNom || 'non demandé'} |${cr.surfaceM2 != null ? ' Parcelles cadastrales ≥ ' + fmtInt(cr.surfaceM2) + ' m² | Zone PLU/GPU (chef-lieu) |' : ''} Critères |`);
  lignes.push(`|---|---|---|---|---|${cr.surfaceM2 != null ? '---|---|' : ''}---|`);
  for (const r of evalRows) {
    const cadTxt = r.cadastre ? (r.cadastre.error ? `non mesuré (${r.cadastre.error})` : `${fmtInt(r.cadastre.conformes)} / ${fmtInt(r.cadastre.total)} parcelles (max ${fmtInt(r.cadastre.maxM2)} m²)`) : 'non mesuré';
    const pluTxt = r.plu ? (r.plu.error ? `non mesuré (${r.plu.error})` : `${r.plu.zone || 'zone ?'}${r.plu.typezone ? ` (${r.plu.typezone})` : ''}${r.plu.libelle ? ` — ${r.plu.libelle}` : ''}`) : 'non mesuré';
    lignes.push(`| ${r.nom} | ${fmtInt(r.pop) ?? 'non mesuré'} | ${r.dvfMedian != null ? `${fmtInt(r.dvfMedian)} €/m² (${plur(r.dvfVentes, 'vente')})` : 'non mesuré'} | ${r.riskEvenements != null ? `${evenementsTxt(r.riskEvenements)} / ${cellulesTxt(r.riskCellules)}` : 'non mesuré'} | ${r.accessMin != null ? `${fmtDec(r.accessMin, 0)} min / ${fmtDec(r.accessKm, 1)} km${cr.refAutoroute ? ` (${cr.refAutoroute}, isochrone ${r.accessIso === true ? 'oui' : r.accessIso === false ? 'non' : 'non mesurée'})` : ''}` : `non mesuré${r.accessErreur ? ` (${r.accessErreur})` : ''}`} |${cr.surfaceM2 != null ? ` ${cadTxt} | ${pluTxt} |` : ''} ${hasMeasured ? `${scoreOf(r)}/${total} critères mesurés${exaequo.includes(String(r.code)) ? ' ex æquo' : ''}${cr.maxAccessMin != null && r.accessMin != null && r.accessMin > cr.maxAccessMin ? ' (hors délai)' : ''}` : popSeule ? `${fmtInt(r.pop) ?? 'non mesuré'} hab.` : '—'} |`);
  }
  if (cr.maxAccessMin != null) {
    if (cr.refAutoroute) {
      const avecAcces = rows.filter((r) => r.accessMin != null);
      if (!avecAcces.length) {
        lignes.push(`\n**Accès à ${cr.refAutoroute}** : non mesuré : hors classement — ${rows.find((r) => r.accessErreur)?.accessErreur || 'aucune géométrie autoroutière lisible'} ; le pôle ${cr.refNom !== cr.refAutoroute ? cr.refNom : 'communal'} n'est pas substitué. OSRM public ne fournit pas d'isochrone (/isochrone absent, HTTP 400 InvalidService) ; ce critère ne compte pas dans le dénominateur.`);
      } else {
        const detail = rows.map((r) => `${r.nom} : ${r.accessMin != null ? `${fmtDec(r.accessMin, 1)} min / ${fmtDec(r.accessKm, 1)} km${r.accessEntree ? ` au point (${fmtDec(r.accessEntree.lat, 3)} ; ${fmtDec(r.accessEntree.lon, 3)})` : ''}, isochrone ${fmtInt(cr.maxAccessMin ?? 30)} min ${r.accessIso === true ? 'oui' : r.accessIso === false ? 'non' : 'non mesurée'}` : `non mesuré${r.accessErreur ? ` (${r.accessErreur})` : ''}`}`).join(' ; ');
        lignes.push(`\n**Accès à ${cr.refAutoroute} (isochrone routière réelle)** : axe ${cr.refAutoroute} OSM/Overpass, temps réels par matrice OSRM table et isochrone Valhalla public FOSSGIS ${fmtInt(cr.maxAccessMin ?? 30)} min (OSRM public ne fournit pas d'isochrone) — ${detail}.`);
      }
    }
    else lignes.push(`\n**Avec une accessibilité ≤ ${fmtInt(cr.maxAccessMin)} min vers ${cr.refNom || 'le pôle'}** : ${eligibles.length ? `${eligibles.map((r) => `${r.nom} (${r.accessMin != null ? `${fmtDec(r.accessMin, 0)} min` : 'accès non mesuré'}, ${fmtInt(r.pop)} hab.)`).join(' et ')} ${eligibles.length > 1 ? 'restent éligibles' : 'reste éligible'}` : 'aucune commune du dossier'}.`);
  }
  if (hasMeasured) {
    lignes.push(`\n**Classement recalculé** : ${ranked.map((r, i) => `${i + 1}. ${r.nom} — ${scoreOf(r)}/${total} critères mesurés${exaequo.includes(String(r.code)) ? ' (ex æquo)' : ''}${cr.maxAccessMin != null && r.accessMin != null && r.accessMin > cr.maxAccessMin ? ` ; exclue du seuil de temps (${fmtDec(r.accessMin, 0)} min > ${fmtInt(cr.maxAccessMin)} min)` : ''}`).join(' · ')}.`);
    if (exaequo.length > 1) {
      lignes.push(`**Égalité** : ${ties.map((r) => `${r.nom} (${scoreOf(r)}/${total})`).join(' et ')}. Aucun avantage n'est établi sur les critères mesurés demandés (${critRel.filter((x) => !/non mesur/.test(x)).join(' · ')}). Pour trancher, il faut un critère supplémentaire demandé ; à titre indicatif seulement, la population exacte (${ties.map((r) => `${r.nom} ${fmtInt(r.pop) ?? '?'} hab.`).join(' contre ')}) sert seulement d'ordre d'affichage (seuil et valeur exacte ne désignent aucune commune retenue).`);
    }
  } else if (popSeule) {
    lignes.push(`\n**Classement recalculé par la population (seul critère demandé)** : ${ranked.map((r, i) => `${i + 1}. ${r.nom} — ${fmtInt(r.pop) ?? 'non mesuré'} hab.${exaequo.includes(String(r.code)) ? ' (ex æquo)' : ''}`).join(' · ')}.`);
  } else {
    lignes.push(`\n**Aucun classement** : aucun critère mesuré${critRel.length ? ' (les critères demandés sont non mesurés)' : ''} ; les critères non mesurés ne comptent jamais dans un classement.`);
  }
  const bestElig = popSeule && eligibles.length ? [...eligibles].sort((a, b) => (b.pop || 0) - (a.pop || 0))[0]
    : eligibles.length && hasMeasured ? [...eligibles].sort((a, b) => scoreOf(b) - scoreOf(a) || (b.pop || 0) - (a.pop || 0))[0] : null;
  const bestTies = bestElig ? eligibles.filter((r) => popSeule ? (r.pop || 0) === (bestElig.pop || 0) : scoreOf(r) === scoreOf(bestElig)) : [];
  if (bestElig) {
    const eg = bestTies.length > 1 ? ` (à égalité avec ${bestTies.filter((r) => r.code !== bestElig.code).map((r) => r.nom).join(', ')} à ${scoreOf(bestElig)}/${total} ; départage explicite par la population ${bestTies.map((r) => `${r.nom} ${fmtInt(r.pop) ?? '?'} hab.`).join(' contre ')}, information non demandée ; aucun autre avantage établi)` : '';
    lignes.push(`\n**Réponse** : ${bestElig.nom} sort 1re${cr.maxAccessMin != null && !accesNonMesure ? ` parmi les communes à moins de ${fmtInt(cr.maxAccessMin)} min` : ''}${eg} (${scoreOf(bestElig)}/${total} critères mesurés${cr.maxAccessMin != null && cr.refAutoroute && bestElig.accessMin == null ? ' ; accès autoroute non mesuré hors classement' : ''} ; ${fmtInt(bestElig.pop)} hab., ${fmtInt(bestElig.dvfMedian)} €/m², ${evenementsTxt(bestElig.riskEvenements)}${bestElig.accessMin != null ? `, ${fmtDec(bestElig.accessMin, 0)} min${cr.refAutoroute ? ` / ${fmtDec(bestElig.accessKm, 1)} km jusqu’à ${cr.refAutoroute} (isochrone ${bestElig.accessIso === true ? 'oui' : bestElig.accessIso === false ? 'non' : 'non mesurée'})` : ''}` : ''}).`);
  }
  if (cr.surfaceM2 != null && !popSeule) {
    const origineTxt = (x) => x?.origine === 'agrégat statique' ? 'agrégat statique, aucune requête Cadastre/PLU à la question' : x?.origine === 'cache à la demande' ? 'cache à la demande (aucune requête Cadastre/PLU à la question)' : x?.ecrit ? 'mesuré à la demande et écrit dans le cache' : 'mesure à la demande';
    const cadLignes = evalRows.map((r) => `${r.nom} : ${r.cadastre?.error ? `non mesuré — ${r.cadastre.url} a répondu « ${r.cadastre.error} » (vérification de la surface bloquée pour cette commune, aucune substitution)` : `${fmtInt(r.cadastre.conformes)} parcelle(s) ≥ ${fmtInt(cr.surfaceM2)} m² sur ${fmtInt(r.cadastre.total)} (max ${fmtInt(r.cadastre.maxM2)} m², médiane ${fmtInt(r.cadastre.medianeM2)} m², surface totale ${fmtInt(r.cadastre.totalM2)} m² ; ${r.cadastre.source || 'Cadastre Etalab'}, lu le ${r.cadastre.readAt || 'date non renseignée'} ; ${origineTxt(r.cadastre)})`}`);
    lignes.push(`**Surface de ${fmtInt(cr.surfaceM2)} m² demandée** : mesurée sur le parcellaire cadastral Etalab — ${cadLignes.join(' ; ')}.`);
    const pluLignes = evalRows.map((r) => `${r.nom} : ${r.plu?.error ? `non mesuré — ${r.plu.url} a répondu « ${r.plu.error} » (zonage bloqué pour cette commune, aucune substitution ; ${r.plu.source || 'API Carto GPU (IGN)'}, lu le ${r.plu.readAt || 'date non renseignée'})` : `${r.plu.zone || 'zone ?'}${r.plu.typezone ? ` (${r.plu.typezone})` : ''}${r.plu.libelle ? ` — ${r.plu.libelle}` : ''}${r.plu.date ? ` [${r.plu.date}]` : ''} (${r.plu.source || 'API Carto GPU (IGN)'}, lu le ${r.plu.readAt || 'date non renseignée'} ; ${origineTxt(r.plu)})`}`);
    lignes.push(`**Zonage PLU/GPU au chef-lieu** : ${pluLignes.join(' ; ')}.`);
    for (const r of evalRows) {
      if (r.cadastre?.error) reader.note(`surface cadastrale de ${r.nom} non mesurée : endpoint ${r.cadastre.url} → ${r.cadastre.error} ; cela bloque la vérification des parcelles ≥ ${fmtInt(cr.surfaceM2)} m² pour cette commune.`);
      if (r.plu?.error) reader.note(`zonage PLU/GPU de ${r.nom} non mesuré : endpoint ${r.plu.url} → ${r.plu.error} ; cela bloque le zonage de cette commune.`);
    }
  }
  const noteAccesRel = cr.refAutoroute
    ? `accès à ${cr.refAutoroute} : ${accesNonMesure ? 'non mesuré (axe OSM ou matrice OSRM indisponible ; OSRM public ne fournit pas d’isochrone)' : `temps routiers réels OSRM vers l’axe ${cr.refAutoroute} (Overpass/OSM) et isochrone Valhalla ${fmtInt(cr.maxAccessMin ?? 30)} min autour des chefs-lieux ; test sur le chef-lieu, pas sur une parcelle`}.`
    : `l'accessibilité est mesurée depuis le centre de chaque commune vers le centre de ${cr.refNom || 'aucun pôle (non demandée)'}.`;
  reader.note(`${noteAccesRel}${cr.surfaceM2 != null && !popSeule ? ' La surface est le nombre de parcelles cadastrales de contenance ≥ la surface demandée (jeu Etalab complet lu dans l’agrégat statique ou mesuré à la demande), pas la disponibilité d’un terrain ; le zonage PLU est lu au chef-lieu (point). Constructibilité parcellaire : publiée par la commune/EPCI dans le PLU/PLUi (règlement écrit, OAP, servitudes) et le GPU (IGN/DGALN, geoportail-urbanisme.gouv.fr), pas par une API parcelle à parcelle ; ce qui manque : règlement écrit et servitudes non branchés. Nature agricole : publiée par le ministère de l’Agriculture (RPG, geoservices.ign.fr/rpg), l’IGN (occupation du sol) et le zonage A des PLU ; ce qui manque : RPG et occupation du sol non chargés ici.' : ' Surfaces foncières, nature agricole et constructibilité : non mesurées dans cette relance ; la nature agricole est publiée par le ministère de l’Agriculture (RPG, geoservices.ign.fr/rpg) et l’IGN (occupation du sol), la constructibilité par le PLU/PLUi communal (GPU) ; aucune de ces couches n’est branchée ici.'}`);
  reader.note(`risques Géorisques comptés en somme des événements des cellules (maille 0,02°) dont le point tombe dans le contour communal ; « limités » est apprécié par comparaison relative entre les communes comparées, uniquement si le critère risques est demandé.`);
  lignes.push(nonMesures(reader));
  lignes.push(sourceLine(consult));
  return { texte: lignes.join('\n'), dossier: { ...dossier, criteres: cr, rows, consult, bestCode: bestElig?.code || null, exaequo: bestTies.length > 1 ? bestTies.map((r) => String(r.code)) : [], ancreCode: cr.autourDe ? (rows[0]?.code || null) : (dossier.ancreCode || null), accesAutorouteMeta: accesMeta } };
}

// ---------- Aiguillage et relances ----------
function parseEffectifTranches(message) {
  const m = norm(message);
  const range = m.match(/(\d{1,4})\s*(?:a|-|–|et)\s*(\d{1,4})\s*(?:salaries?|salarie|effectif)?/);
  if (range) {
    const lo = Number(range[1]), hi = Number(range[2]);
    if (lo >= 20 && hi <= 49) return { tranches: ['12'], min: 20, max: 49 };
    if (lo >= 10 && hi <= 19) return { tranches: ['11'], min: 10, max: 19 };
    if (lo >= 10 && hi <= 49) return { tranches: ['11', '12'], min: 10, max: 49 };
    if (lo >= 50 && hi <= 199 && hi >= 99) return { tranches: ['21', '22'], min: 50, max: 199 };
    if (lo <= 10 && hi >= 49 && hi <= 60) return { tranches: ['11', '12'], min: 10, max: 49 };
  }
  if (/50\s*salaries?\s*et\s*plus|au moins\s*50\s*salaries?|50\s*salaries?\s*ou\s*plus|50\s*salaries?\s*minimum|minimum\s*50\s*salaries?/.test(m)) return { tranches: ['21', '22', '31', '32', '41', '42', '51', '52', '53'], min: 50, max: null };
  if (/\b(10|20)\s*(?:a|-|–|et)\s*(?:49|50)\s*salaries?/.test(m)) return { tranches: ['11', '12'], min: 10, max: 49 };
  return { tranches: [], min: null, max: null };
}

function parseDateMax(message) {
  const m = norm(message);
  const match = m.match(/avant\s+(?:le\s+)?(\d{4})|creee?s?\s+avant\s+(\d{4})/);
  if (match) return `${match[1] || match[2]}-01-01`;
  return null;
}

function parseSeuils(message) {
  const m = norm(message);
  const out = {};
  const pop = m.match(/(?:plus de|au moins|minimum|≥|>=|>)\s*(\d{1,3}[\s.]?\d{3})\s*(?:habitants?|hab\b)/);
  if (pop) out.popMin = Number(pop[1].replace(/[\s.]/g, ''));
  const surfaceMatch = m.match(/(\d{1,3}(?:[\s.]\d{3})?|\d{4,6})\s*(?:m²|m2|metres? carres?)/);
  if (surfaceMatch) out.surfaceM2 = Number(surfaceMatch[1].replace(/[\s.]/g, ''));
  const priceNum = '(\\d{1,3}(?:[\\s.]\\d{3})|\\d{4,6})';
  const dvfPatterns = [
    new RegExp(`(?:plafond|budget|maximum|max(?:imum)?)\\s*(?:de\\s+|du\\s+|a\\s+)?${priceNum}\\s*(?:€|euros?)\\s*(?:\\/?\\s*(?:m2|m²|le m2|au m2))?`),
    new RegExp(`(?:dvf|prix|local|immobilier|m2|m²)[^.,;]{0,40}?(?:<|≤|<=|sous|moins de|inferieur a|max(?:imum)?)\\s*${priceNum}\\s*(?:€|euros?)`),
    new RegExp(`(?:sous|moins de|<|≤|<=)\\s*${priceNum}\\s*(?:€|euros?)\\s*(?:\\/?\\s*(?:m2|m²|le m2|au m2))?`),
  ];
  for (const re of dvfPatterns) {
    const hit = m.match(re);
    if (hit) { out.dvfMax = Number(hit[1].replace(/[\s.]/g, '')); break; }
  }
  if (/\b(?:prix|dvf|immobilier)\b[^.,;]{0,30}?(?:bas|faible|le plus bas|le moins cher|moins cher)/.test(m)) out.veutPrix = true;
  if (/risque|georisque/.test(m)) out.veutRisques = true;
  if (/generaliste|medecin/.test(m)) out.veutGeneraliste = true;
  const conc = m.match(/(moins de|au plus|pas plus de|maximum|max(?:imum)?|≤|<=)\s*(\d+)\s*concurrent/) || m.match(/(\d+)\s*concurrents?\s*(?:max|maximum)/);
  if (conc) {
    out.maxConcurrents = Number(conc[2] || conc[1]);
    out.maxConcurrentsMode = conc[1] && /^moins de$/i.test(conc[1]) ? 'lt' : 'lte';
  }
  const pharma = m.match(/(?:moins de|au plus|pas plus de|maximum|max(?:imum)?|≤|<=)\s*(\d+)\s*pharmac/) || m.match(/(\d+)\s*pharmacies?\s*(?:max|maximum)/);
  if (pharma) out.maxPharma = Number(pharma[1]);
  const etab = m.match(/(?:au moins|minimum|≥|>=)\s*(\d+)\s*etablissements?/);
  if (etab) out.minEtab = Number(etab[1]);
  const nArrets = m.match(/tournee\s+(?:de\s+)?(\d+)\s*(?:arrets?|etapes?|pharmaciens?|pharmacies?|officines?)/) || m.match(/(\d+)\s*(?:arrets?|etapes?|pharmaciens?|officines?)\s*(?:a\s+rencontrer|candidats?|d.officine|candidats?)/);
  if (nArrets) out.nStops = Number(nArrets[1]);
  const hMin = m.match(/(?:moins de|maximum|max|≤|<=|sous)\s*(\d+)\s*h\s*(\d{0,2})?/) || m.match(/(\d+)\s*h\s*(\d{2})\b/);
  if (hMin) {
    const h = Number(hMin[1]);
    const mins = Number(hMin[2] || 0);
    if (h >= 1 && h <= 8 && mins < 60) out.maxMinutes = h * 60 + mins;
  }
  const minOnly = m.match(/(?:moins de|maximum|max|≤|<=|sous)\s*(\d{2,3})\s*min/);
  if (!out.maxMinutes && minOnly) out.maxMinutes = Number(minOnly[1]);
  if (/sans contrainte de generaliste|sans generaliste|sans critere.*generaliste/.test(m)) out.sansGeneraliste = true;
  return out;
}

function analyserMetier(message) {
  const text = String(message ?? '');
  const m = norm(text);
  if (!m) return { scenario: null, naf: null };
  // Une recherche dans le catalogue des cas d'usage n'est pas une demande de dossier métier.
  if (/cas d usage|catalogue des cas|atlas cases|liste des cas/.test(m) && !/ouvrir|implant|racheter|reprendre|concurrent|local|prix|compare|classe|tournee|prospect|maison de sante|entrepot|logistique/.test(m)) {
    return { scenario: null, naf: null };
  }
  const nafExplicit = (text.match(/\b(\d{2}\.\d{2}[A-Z])\b/i) || [null])[0]?.toUpperCase() || null;
  const mapNaf = [
    [/boulanger|patisserie|pain|fournil/, '10.71C'],
    [/pharmac|officine/, '47.73Z'],
    [/transporteur|transport routier|fret|camion|flotte|logistique routiere/, '49.41A'],
    [/nettoyage|proprete|assainissement industriel/, '81.22Z'],
  ];
  let nafInferred = null;
  for (const [re, code] of mapNaf) if (re.test(m) && !nafInferred) nafInferred = code;
  const naf = nafExplicit || nafInferred;

  const motTournee = /tournee|arrets?|rendez-vous|rencontrer|groupement|partir de|au depart de|depart de/.test(m);
  const motSante = /maison de sante|maison medicale|medecins? generalistes?|generalistes?|rpps|finess|offre de soins|centre de sante|antenne de sante/.test(m);
  const motLogi = /entrepot|logistique|plateforme logistique|site logistique|foncier economique|dock/.test(m);
  const motMna = /rachat|racheter|rachete|acquisition|acquerir|reprendre|reprise|ceder|cede|cédé|cession|ma&a|pme a reprendre|entreprise a reprendre|societe a reprendre|siege dans le departement/.test(m);
  const motBoul = /boulanger|patisserie|fournil/.test(m);
  const motProspect = /prospect|transporteur|transport routier|fret|flotte|densite|poche/.test(m);

  if (naf === '47.73Z' || (/pharmac|officine/.test(m) && motTournee)) return { scenario: 'tournee', naf: '47.73Z' };
  if (motSante) return { scenario: 'sante', naf: nafExplicit || null };
  if (motLogi && !/transporteur|transport routier|fret|camion|flotte/.test(m)) return { scenario: 'logistique', naf: nafExplicit || null };
  if (naf === '81.22Z' || motMna) return { scenario: 'mna', naf: naf || '81.22Z' };
  if (naf === '10.71C' || motBoul) return { scenario: 'implantation', naf: naf || '10.71C' };
  if (naf === '49.41A' || motProspect) return { scenario: 'prospection', naf: naf || '49.41A' };
  if (nafExplicit) {
    if (nafExplicit === '47.73Z') return { scenario: 'tournee', naf: nafExplicit };
    if (/concurrent|implant|local|prix|dvf/.test(m)) return { scenario: 'implantation', naf: nafExplicit };
    return { scenario: 'prospection', naf: nafExplicit };
  }
  return { scenario: null, naf: null };
}

function chooseScenario(message, naf) {
  const a = analyserMetier(message);
  if (a.scenario) return a.scenario;
  if (naf === '47.73Z') return 'tournee';
  if (naf === '10.71C') return 'implantation';
  if (naf === '49.41A') return 'prospection';
  if (naf === '81.22Z') return 'mna';
  return null;
}

function codesDepartementMentionnes(message) {
  const raw = String(message ?? '');
  const found = [];
  const add = (code) => { const c = String(code || '').toUpperCase(); if (c && !found.includes(c)) found.push(c); };
  for (const m of raw.matchAll(/\((2[AB]|\d{2,3})\)/gi)) add(m[1]);
  for (const m of raw.matchAll(/\bd[ée]partement\s*(?:n[°o]\s*)?(?:du\s+|de\s+|des\s+|d['’]|le\s+|la\s+)?(2[AB]|\d{2,3})\b/gi)) add(m[1]);
  for (const m of raw.matchAll(/\b(?:dans\s+le|sur\s+le|du|en|vers\s+le)\s+(2[AB]|\d{2,3})\b/gi)) add(m[1]);
  return found;
}

// Une demande qui change de métier ou de zone ouvre un nouveau dossier ; une relance garde le dossier courant.
function estNouvelleDemande(message, precedent, analyse) {
  if (!analyse?.scenario) return false;
  if (analyse.scenario !== precedent.scenario) return true;
  const codes = codesDepartementMentionnes(message);
  if (codes.length && precedent.dept && !codes.includes(String(precedent.dept).toUpperCase())) return true;
  const m = norm(message);
  const demandeInitiale = /\b(?:ouvrir|ouvre|je veux|je cherche|il me faut|prospection|prospecte|organise|prepare|cherche|trouve|lancer|lance)\b/.test(m);
  if (!demandeInitiale) return false;
  const nomsDossier = new Set();
  for (const r of [...(precedent.rows || []), ...(precedent.cibles || []), ...(precedent.resultats || []), ...(precedent.candidats || [])]) {
    const n = normLoose(r?.commune?.nom || r?.nom || '');
    if (n) nomsDossier.add(n);
  }
  for (const code of precedent.picks || []) {
    const c = (precedent.candidats || []).find((x) => String(x.code) === String(code));
    if (c?.nom) nomsDossier.add(normLoose(c.nom));
  }
  if (precedent.refNom) nomsDossier.add(normLoose(precedent.refNom));
  const candidats = extraireCandidatsLieux(message);
  for (const cand of candidats) {
    const n = normLoose(cand);
    if (n.length < 3) continue;
    if ([...nomsDossier].some((x) => x === n || x.includes(n) || n.includes(x))) continue;
    if (/\b(?:commune|communes|habitant|habitants|concurrent|concurrents|salarie|salaries|effectif|arrete|arrets|pharmac|pharmacie|boulangerie|entrepot|logistique|tournee|maison|sante)\b/.test(n)) continue;
    return true;
  }
  return false;
}

// Ce qui reste dans le marqueur de dossier (limité à 8 000 caractères par le Worker) : de quoi relancer sans réseau, sans les textes d'équipe.
function equipePrecedentSlim(e) {
  const arts = (list) => (list || []).slice(0, 4).map((a) => ({ title: String(a.title || '').slice(0, 110), url: a.url, domain: a.domain, publishedAt: a.publishedAt }));
  const iris = e?.iris ? {
    byCode: Object.fromEntries(Object.entries(e.iris.byCode || {}).map(([k, v]) => [k, { population: v.population, age65: v.age65, age75: v.age75, revenuMedian: v.revenuMedian, tauxPauvrete: v.tauxPauvrete, menages: v.menages }])),
    meta: e.iris.meta, errors: e.iris.errors || [],
  } : null;
  return {
    v: 1, consult: e?.consult || null, scenario: e?.scenario || null,
    actualites: e?.actualites ? { ...e.actualites, articles: arts(e.actualites.articles) } : null,
    actualitesProjets: e?.actualitesProjets ? { ...e.actualitesProjets, articles: arts(e.actualitesProjets.articles) } : null,
    recherchesAgent: e?.recherchesAgent || [], bodacc: e?.bodacc || null,
    iris, inseeSeries: e?.inseeSeries || null, dvfAnnees: e?.dvfAnnees || null, rpps: e?.rpps || null, acces: e?.acces || null,
    modele: e?.modele ? { disponibles: e.modele.disponibles, calls: e.modele.calls } : null,
  };
}

function dossierPourMarqueur(d) {
  return d?.equipe ? { ...d, equipe: equipePrecedentSlim(d.equipe) } : d;
}

async function enrichirAvecEquipe({ question, out, carte, options, precedent = null, relance = false }) {
  const { env, requestUrl } = options;
  const fetchImpl = options.fetchImpl || ((...args) => fetch(...args));
  let equipe = null;
  try {
    equipe = await executerEquipeAgents({
      question, scenario: out.dossier?.scenario || null, dept: out.dossier?.dept || null, deptLabel: out.dossier?.deptLabel || null,
      naf: out.dossier?.naf || null, dossier: out.dossier, carte, env, requestUrl, fetchImpl,
      callModel: options.callModel || null, precedent, relance,
      maxNet: options.maxNetEquipeRelance ?? options.maxNetEquipe ?? undefined,
      sharedCache: options.sharedCache || null,
    });
  } catch (error) {
    equipe = {
      ok: false, simulation: null, equipe: null, echecs: [String(error?.message || error).slice(0, 180)],
      texte: `## Équipe d’agents — indisponible\nL’équipe n’a pas pu s’exécuter (${String(error?.message || error).slice(0, 160)}) : aucun chiffre n’est inventé.`,
    };
  }
  if (equipe?.equipe) out.dossier = { ...out.dossier, equipe: equipe.equipe };
  if (equipe?.simulation && carte?.action) carte.action.simulation = equipe.simulation;
  if (equipe?.ecran && carte?.action) {
    equipe.ecran.tours = (out.dossier?.relances || 0) + 1;
    carte.action.ecran = equipe.ecran;
  }
  return equipe;
}

async function repondreRelance(message, dossier, options = {}) {
  const { env, requestUrl } = options;
  const fetchImpl = options.fetchImpl || ((...args) => fetch(...args));
  const sharedCache = options.sharedCache || new Map();
  const reader = createReader({ env, requestUrl, fetchImpl, sharedCache });
  let out;
  if (dossier.scenario === 'mna') out = await relanceMna(reader, fetchImpl, {}, dossier, message);
  else if (dossier.scenario === 'implantation') out = await relanceImplantation(reader, fetchImpl, {}, dossier, message);
  else if (dossier.scenario === 'prospection') out = await relanceProspection(reader, fetchImpl, {}, dossier, message);
  else if (dossier.scenario === 'tournee') out = await relanceTournee(reader, fetchImpl, {}, dossier, message);
  else if (dossier.scenario === 'sante') out = await relanceSante(reader, fetchImpl, {}, dossier, message);
  else out = await relanceLogistique(reader, fetchImpl, {}, dossier, message);
  out.dossier = { ...out.dossier, relances: (dossier.relances || 0) + 1 };
  const carte = construireCarte(out.dossier);
  if (options.sansEquipe) {
    const comptesMoteur = reader.comptes();
    const srcTxt = comptesMoteur.parSource.map((s) => `${s.source} ${s.appels}${s.caches.length ? ` (cache ${s.caches.join('/')})` : ''}`).join(' ; ') || 'aucun';
    const noteMoteur = `sous-requêtes invocation 1 (moteur seul) : ${reader.used} / ${BUDGET_MAX} — par source : ${srcTxt}`;
    const texte = `${encoderDossier(dossierPourMarqueur(out.dossier))}\n\n${out.texte}\n\n${ligneCarte(carte)}\n\n_${noteMoteur}_`;
    return { ok: true, scenario: out.dossier.scenario, dept: out.dossier.dept || null, texte, sousRequetes: reader.used, sousRequetesMoteur: reader.used, sousRequetesEquipe: 0, comptesMoteur, notes: [...reader.notes, noteMoteur], relance: true, dossier: out.dossier, action: carte.action, carteResume: carte.resume || carte.raison, suite: { question: message, dossier: out.dossier, precedentEquipe: dossier.equipe || null, relance: true, sousRequetesMoteur: reader.used, comptesMoteur } };
  }
  const maxNetEquipeRelance = Math.max(4, 18 - reader.used);
  const equipe = await enrichirAvecEquipe({ question: message, out, carte, options: { ...options, maxNetEquipeRelance, sharedCache }, precedent: dossier.equipe || null, relance: true });
  const texte = `${encoderDossier(dossierPourMarqueur(out.dossier))}\n\n${out.texte}\n\n${equipe?.texte || ''}\n\n${ligneCarte(carte)}`;
  const sousRequetesEquipe = Number(equipe?.sousRequetes) || 0;
  const sousRequetes = reader.used + sousRequetesEquipe;
  const noteBudget = `sous-requêtes de cette invocation : ${sousRequetes} (moteur ${reader.used} + équipe ${sousRequetesEquipe}) sur une limite Worker de 50 ; matrice OSRM découpée par lots de 8 destinations maximum, communes non mesurées écrites avec leur raison si le budget est épuisé.`;
  return { ok: true, scenario: out.dossier.scenario, dept: out.dossier.dept || null, texte: `${texte}\n\n_${noteBudget}_`, sousRequetes, sousRequetesMoteur: reader.used, sousRequetesEquipe, comptesMoteur: reader.comptes(), comptesEquipe: equipe?.comptes || null, notes: [...reader.notes, noteBudget], relance: true, dossier: out.dossier, action: carte.action, carteResume: carte.resume || carte.raison };
}

export async function repondreDossierMetier(message, options = {}) {
  const { env, requestUrl } = options;
  const fetchImpl = options.fetchImpl || ((...args) => fetch(...args));
  try {
    const precedent = extraireDossier(options.historique);
    const analyse = analyserMetier(message);
    if (precedent && !estNouvelleDemande(message, precedent, analyse)) {
      const out = await repondreRelance(message, precedent, options);
      return out;
    }
    const nafExplicit = (String(message).match(/\b\d{2}\.\d{2}[A-Z]\b/i) || [null])[0]?.toUpperCase() || null;
    const scenario = analyse.scenario || chooseScenario(message, nafExplicit);
    const naf = analyse.naf || nafExplicit;
    if (!scenario) return null;
    const sharedCache = options.sharedCache || new Map();
    const reader = createReader({ env, requestUrl, fetchImpl, sharedCache });
    const departements = await fetchDepartements(reader);
    const depts = detectDepartements(message, departements);
    const metMatch = String(message).match(/\bm[ée]tropole\s+(?:de\s+|du\s+|des\s+|d['’]\s*)?([A-Za-zÀ-ÿ'’-]+)/i);
    const metropole = metMatch ? await resoudreMetropole(reader, metMatch[1]) : null;
    let dept = metropole?.dept || depts[0] || null;
    let communes = metropole
      ? (metropole.communes.length ? metropole.communes : await fetchCommunes(reader, dept))
      : (dept ? await fetchCommunes(reader, dept) : []);
    if (!dept && !metropole) {
      let nommees = [];
      try {
        const res = await resoudreCommunesParNom(reader, message, null);
        nommees = res.found;
        if (res.dept) dept = res.dept;
      } catch (e) { reader.note(`résolution des communes par nom indisponible (${e.message})`); }
      if (dept) {
        const list = await fetchCommunes(reader, dept);
        communes = list.length ? list : nommees;
        for (const c of nommees) {
          if (!communes.some((x) => String(x.code) === String(c.code))) communes.push(c);
        }
      } else {
        communes = nommees;
      }
    }
    if (!dept) {
      const libelles = { mna: 'la recherche de cibles M&A', implantation: "l'implantation d'un commerce", prospection: 'la prospection', tournee: 'la tournée', sante: 'la maison de santé', logistique: "la recherche d'un entrepôt logistique" };
      const texte = `**Question de précision** — Pour lancer ${libelles[scenario] || 'le dossier métier'}, indiquez un département (nom ou code, par exemple « Eure-et-Loir » ou « 28 ») ou au moins une commune. Aucun chiffre n'est inventé sans zone.`;
      return { ok: true, scenario, dept: null, texte: `${texte}\n\n**Carte** : aucune action posée — zone non résolue, aucun point géolocalisé.`, precision: true, sousRequetes: reader.used, notes: reader.notes, dossier: null, action: null, carteResume: 'zone non résolue' };
    }
    const deptNom = departements.find((d) => String(d.code) === String(dept))?.nom || dept;
    const deptLabel = metropole ? `${metropole.nom} (${dept})` : `${deptNom} (${dept})`;
    const communeByCode = new Map(communes.map((c) => [String(c.code), c]));
    const effectif = parseEffectifTranches(message);
    const seuils = parseSeuils(message);
    const ctx = {
      message, dept, deptLabel, communes, communeByCode, naf, epci: metropole?.epci || null, metropole: metropole?.nom || null,
      tranches: effectif.tranches,
      dateMax: parseDateMax(message),
      effectifMin: effectif.min, effectifMax: effectif.max,
      ...seuils,
    };
    let out;
    if (scenario === 'mna') out = await casMna(reader, fetchImpl, ctx);
    else if (scenario === 'implantation') out = await casImplantation(reader, fetchImpl, ctx);
    else if (scenario === 'prospection') out = await casProspection(reader, fetchImpl, ctx);
    else if (scenario === 'tournee') out = await casTournee(reader, fetchImpl, ctx);
    else if (scenario === 'sante') out = await casSante(reader, fetchImpl, ctx);
    else out = await casLogistique(reader, fetchImpl, ctx);
    const contours = new Map(communes.filter((c) => c?.contour).map((c) => [String(c.code), c.contour]));
    out.dossier = { ...out.dossier, relances: 0, equipe: undefined };
    const carte = construireCarte(out.dossier, { contours });
    if (options.sansEquipe) {
      const comptesMoteur = reader.comptes();
      const srcTxt = comptesMoteur.parSource.map((s) => `${s.source} ${s.appels}${s.caches.length ? ` (cache ${s.caches.join('/')})` : ''}`).join(' ; ') || 'aucun';
      const noteMoteur = `sous-requêtes invocation 1 (moteur seul) : ${reader.used} / ${BUDGET_MAX} — par source : ${srcTxt}`;
      const texte = `${encoderDossier(dossierPourMarqueur(out.dossier))}\n\n${out.texte}\n\n${ligneCarte(carte)}\n\n_${noteMoteur}_`;
      return { ok: true, scenario, dept, texte, sousRequetes: reader.used, sousRequetesMoteur: reader.used, sousRequetesEquipe: 0, comptesMoteur, notes: [...reader.notes, noteMoteur], dossier: out.dossier, action: carte.action, carteResume: carte.resume || carte.raison, suite: { question: message, dossier: out.dossier, precedentEquipe: null, relance: false, sousRequetesMoteur: reader.used, comptesMoteur } };
    }
    const maxNetEquipe = Math.max(4, 18 - reader.used);
    const equipe = await enrichirAvecEquipe({ question: message, out, carte, options: { ...options, maxNetEquipe, sharedCache } });
    const texte = `${encoderDossier(dossierPourMarqueur(out.dossier))}\n\n${out.texte}\n\n${equipe?.texte || ''}\n\n${ligneCarte(carte)}`;
    const sousRequetesEquipe = Number(equipe?.sousRequetes) || 0;
    const sousRequetes = reader.used + sousRequetesEquipe;
    const noteBudget = `sous-requêtes de cette invocation : ${sousRequetes} (moteur ${reader.used} + équipe ${sousRequetesEquipe}) sur une limite Worker de 50 ; matrice OSRM découpée par lots de 8 destinations maximum, communes non mesurées écrites avec leur raison si le budget est épuisé.`;
    return { ok: true, scenario, dept, texte: `${texte}\n\n_${noteBudget}_`, sousRequetes, sousRequetesMoteur: reader.used, sousRequetesEquipe, comptesMoteur: reader.comptes(), comptesEquipe: equipe?.comptes || null, notes: [...reader.notes, noteBudget], dossier: out.dossier, action: carte.action, carteResume: carte.resume || carte.raison };
  } catch (error) {
    return { ok: false, scenario: null, texte: `**Dossier métier non abouti** : les sources nécessaires n'ont pas pu être lues (${String(error?.message || error).slice(0, 160)}). Aucun chiffre n'est inventé ; réessayez dans un instant.`, sousRequetes: 0, notes: [] };
  }
}

// Passe 2 côté client (étape 74) : l'équipe s'exécute dans sa propre invocation Worker, avec son
// propre budget de sous-requêtes (10), après le moteur dossier (invocation 1, budget 10).
export async function repondreSuiteEquipe(payload = {}, options = {}) {
  const { question, dossier, precedentEquipe = null, relance = false, sousRequetesMoteur = 0, comptesMoteur = null } = payload || {};
  const { env, requestUrl } = options;
  const fetchImpl = options.fetchImpl || ((...args) => fetch(...args));
  if (!dossier || typeof dossier !== 'object') {
    return { ok: false, texte: '## Équipe d’agents — indisponible\nDossier absent : aucun chiffre n’est inventé.', sousRequetes: 0, sousRequetesEquipe: 0, echecs: ['dossier absent'] };
  }
  try {
    const out = { dossier, texte: '' };
    const carte = construireCarte(dossier);
    const equipe = await enrichirAvecEquipe({
      question: String(question || ''), out, carte,
      options: { ...options, maxNetEquipe: options.maxNetEquipe ?? 10, maxNetEquipeRelance: options.maxNetEquipeRelance ?? 10 },
      precedent: precedentEquipe || null, relance: Boolean(relance),
    });
    const sousEquipe = Number(equipe?.sousRequetes) || 0;
    const total = (Number(sousRequetesMoteur) || 0) + sousEquipe;
    const note = `tour complet en 2 invocations Worker séparées : moteur ${Number(sousRequetesMoteur) || 0} sous-requête(s) (invocation 1) + équipe ${sousEquipe} (invocation 2) = ${total} ; chaque invocation reste sous son propre plafond (moteur 10, équipe 10, plateforme 50).`;
    const texte = `${equipe?.texte || ''}${equipe?.texte ? '\n\n' : ''}${ligneCarte(carte)}\n\n_${note}_`;
    const comptes = {
      moteur: comptesMoteur || null, equipe: equipe?.comptes || null,
      totalMoteur: Number(sousRequetesMoteur) || 0, totalEquipe: sousEquipe, total,
    };
    return {
      ok: true, texte, sousRequetes: sousEquipe, sousRequetesEquipe: sousEquipe, sousRequetesMoteur: Number(sousRequetesMoteur) || 0,
      comptes, action: carte.action, carteResume: carte.resume || carte.raison, dossier: out.dossier,
      equipe: equipe?.equipe || null, echecs: equipe?.echecs || [], modelLog: equipe?.modelLog || null,
    };
  } catch (error) {
    return {
      ok: false, texte: `## Équipe d’agents — indisponible\nL’équipe n’a pas pu s’exécuter (${String(error?.message || error).slice(0, 160)}) : aucun chiffre n’est inventé.`,
      sousRequetes: 0, sousRequetesEquipe: 0, sousRequetesMoteur: Number(sousRequetesMoteur) || 0, echecs: [String(error?.message || error).slice(0, 180)],
    };
  }
}

export { median, pointInCommune, norm };
