// Étape 70 — l'équipe d'agents métier d'ATLAS.
//
// Chaque agent a un rôle, des outils de mesure réels, et pose ses questions à
// partir des résultats déjà lus (jamais d'une liste figée). Le modèle branché
// (Token Harbor gratuit) est appelé par petits appels JSON (tour 1 puis tour 2)
// pour piloter les questions ; si le modèle est indisponible, des questions de
// repli dérivées des chiffres prennent le relais et l'échec est écrit.
//
// Règle absolue : aucun chiffre inventé. Un chiffre mesuré porte sa source et
// sa date ; une hypothèse est écrite comme hypothèse ([H]) ; un calcul ([C])
// montre les chiffres réels qu'il utilise. Un désaccord entre sources est dit.
import { queryZoneTravel } from '../src/layers/franceIgn/zoneBusiness.js';
import { auditOutreMer } from './atlas-outre-mer-audit.mjs';

const TIMEOUT_MS = 12000;
// Budget compté par invocation du Worker (équipe seule depuis l'étape 74 : le moteur tourne dans
// une invocation séparée côté client). 10 appels comptés laissent la place au modèle et au cache.
const MAX_NET = 10;
const AGENT_BUDGET = 10;
const MODEL_MAX_CALLS = 3;
const ASSET_MEMO = new WeakMap();
// Découpage des fichiers IRIS (ranges.json) et date du référentiel (index.json) embarqués :
// deux lectures d'actifs statiques en moins par invocation froide (971-974 couverts par iris-27/28).
const IRIS_WRITTEN_AT = '2026-12-15';
const IRIS_RANGES = [
  ['iris/iris-01.json', '010010000', '041240000'], ['iris/iris-02.json', '041260000', '091530000'],
  ['iris/iris-03.json', '091540000', '130750104'], ['iris/iris-04.json', '130750105', '163810000'],
  ['iris/iris-05.json', '163820000', '214790000'], ['iris/iris-06.json', '214800000', '253170000'],
  ['iris/iris-07.json', '253180000', '283850000'], ['iris/iris-08.json', '283860000', '313870000'],
  ['iris/iris-09.json', '313880000', '340320604'], ['iris/iris-10.json', '340320701', '381280000'],
  ['iris/iris-11.json', '381290000', '412950101'], ['iris/iris-12.json', '412950102', '460860000'],
  ['iris/iris-13.json', '460870000', '511420000'], ['iris/iris-14.json', '511430000', '543950905'],
  ['iris/iris-15.json', '543951001', '575640000'], ['iris/iris-16.json', '575650000', '595991102'],
  ['iris/iris-17.json', '595991103', '623240000'], ['iris/iris-18.json', '623250000', '644450204'],
  ['iris/iris-19.json', '644450205', '680860000'], ['iris/iris-20.json', '680870000', '710780000'],
  ['iris/iris-21.json', '710790000', '751051703'], ['iris/iris-22.json', '751051704', '766100000'],
  ['iris/iris-23.json', '766110000', '792050000'], ['iris/iris-24.json', '792070000', '831120102'],
  ['iris/iris-25.json', '831120103', '883870000'], ['iris/iris-26.json', '883880000', '920640112'],
  ['iris/iris-27.json', '920710101', '971040101'], ['iris/iris-28.json', '971040102', '974240105'],
].map(([file, first, last]) => ({ file, first, last }));
function assetMemoFor(env) {
  if (!env || typeof env !== 'object') return null;
  let memo = ASSET_MEMO.get(env);
  if (!memo) { memo = new Map(); ASSET_MEMO.set(env, memo); }
  return memo;
}

export const AGENTS_METIER = Object.freeze([
  { id: 'concurrence', nom: 'Concurrence', metier: 'Concurrence et marché local', mission: 'Concurrents directs et indirects, densité, ouvertures et fermetures récentes, zones saturées, angles morts.', outils: ['dossier', 'dvf_annees', 'actualites'] },
  { id: 'economie', nom: 'Économie et démographie', metier: 'Économie et démographie', mission: 'Population et évolution, âge, revenus et pouvoir d’achat, emploi, loyers et prix, dynamique économique, bassin de vie.', outils: ['iris', 'dvf_annees'] },
  { id: 'sociologie', nom: 'Sociologie et usages', metier: 'Sociologie et usages', mission: 'Catégories socio-professionnelles, ménages, équipements et vie de quartier, comportements et attentes de la clientèle, saisonnalité.', outils: ['iris', 'equipements'] },
  { id: 'passeFutur', nom: 'Passé et futur', metier: 'Passé et futur', mission: 'Ouvertures, fermetures, ventes, permis, chantiers passés et projets urbains, ZAC, permis délivrés, annonces, subventions, tendances.', outils: ['dvf_annees', 'actualites', 'actualites_projets'] },
  { id: 'actualites', nom: 'Actualités et Internet', metier: 'Actualités et Internet', mission: 'Recherche web et presse en direct, datée, sourcée par URL, pour tout ce qui est actuel.', outils: ['actualites', 'actualites_projets'] },
  { id: 'terrain', nom: 'Terrain', metier: 'Terrain', mission: 'Accès réel, transport, stationnement, risques et zonages, nuisances, surfaces et parcelles, état du bâti, contraintes physiques.', outils: ['osrm', 'georisques', 'cadastre', 'plu'] },
  { id: 'simulation', nom: 'Simulation et scénarios', metier: 'Simulation et scénarios', mission: 'Transforme les mesures en scénarios chiffrés, écrit les hypothèses et les incertitudes, calcule l’effet avec les chiffres réels déjà lus.', outils: ['scenarios'] },
  { id: 'sante', nom: 'Santé et offre de soins', metier: 'Santé et offre de soins', mission: 'Densité de généralistes, part des 65 ans et plus, équipements de santé ; s’allume quand les résultats montrent un enjeu de santé.', outils: ['iris', 'rpps', 'equipements'] },
]);

const AGENTS_PAR_ID = Object.fromEntries(AGENTS_METIER.map((a) => [a.id, a]));
const fmtInt = (n) => Number.isFinite(Number(n)) && n !== null ? Math.round(Number(n)).toLocaleString('fr-FR') : null;
const fmtDec = (n, d = 1) => Number.isFinite(Number(n)) && n !== null ? Number(n).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }) : null;
const fmtPct = (n, d = 1) => Number.isFinite(Number(n)) && n !== null ? `${fmtDec(Number(n) * 100, d)} %` : null;
const norm = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, ' ').replace(/\s+/g, ' ').trim();
const todayIso = () => new Date().toISOString().slice(0, 10);
const arrondi = (n, d = 1) => (Number.isFinite(Number(n)) ? Math.round(Number(n) * 10 ** d) / 10 ** d : null);

/* ---------- Cache actualités par lieu et par jour + espacement des appels Google News ---------- */
const GOOGLE_MIN_INTERVAL_MS = 1200;
const NEWS_MEMO = new WeakMap();
let lastGoogleNewsAt = 0;
const pauseMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function newsSlug(value) {
  return norm(value).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'lieu';
}
function newsHash(value) {
  let h = 2166136261;
  for (const ch of String(value || '')) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16).padStart(8, '0');
}
function newsMemoFor(env) {
  if (!env || typeof env !== 'object') return null;
  let memo = NEWS_MEMO.get(env);
  if (!memo) { memo = new Map(); NEWS_MEMO.set(env, memo); }
  return memo;
}
async function newsCacheGet(reader, key) {
  const env = reader?.env;
  const memo = newsMemoFor(env);
  if (memo?.has(key)) return { ...memo.get(key), _stockage: 'mémoire du Worker' };
  const bucket = env?.AI_SESSIONS;
  if (bucket && typeof bucket.get === 'function') {
    try {
      const raw = await bucket.get(`atlas-news/${key}.json`);
      if (raw) {
        const text = typeof raw === 'string' ? raw : (typeof raw.text === 'function' ? await raw.text() : null);
        if (text) { const val = JSON.parse(text); memo?.set(key, val); return { ...val, _stockage: 'R2 AI_SESSIONS' }; }
      }
    } catch { /* cache R2 illisible : la source est relue */ }
  }
  return null;
}
async function newsCacheSet(reader, key, value) {
  const env = reader?.env;
  const memo = newsMemoFor(env);
  memo?.set(key, value);
  const bucket = env?.AI_SESSIONS;
  if (bucket && typeof bucket.put === 'function') {
    try { await bucket.put(`atlas-news/${key}.json`, JSON.stringify(value)); } catch { /* écriture R2 refusée : cache mémoire seulement */ }
  }
}
// Disjoncteur par source et par jour : après un HTTP 429/503 (ou délai réseau) de Google News RSS,
// on ne rappelle plus cette source pendant 15 minutes dans ce Worker. Bing et ICI prennent le relais
// sans brûler le budget de sous-requêtes en échecs répétés.
const NEWS_DOWN_MS = 15 * 60 * 1000;
function sourceDownGet(reader, source) {
  const memo = newsMemoFor(reader?.env);
  const val = memo?.get(`source-down/${todayIso()}/${newsSlug(source)}`);
  return val && val.until > Date.now() ? val : null;
}
function sourceDownSet(reader, source, code) {
  const memo = newsMemoFor(reader?.env);
  memo?.set(`source-down/${todayIso()}/${newsSlug(source)}`, { code: code || 'ECHEC', until: Date.now() + NEWS_DOWN_MS });
}
async function paceGoogleNews(reader, intervalMs = GOOGLE_MIN_INTERVAL_MS) {
  if (!reader?.env) return;
  const gap = Math.max(0, Number(intervalMs) || 0);
  if (!gap) return;
  const wait = gap - (Date.now() - lastGoogleNewsAt);
  if (wait > 0) await pauseMs(wait);
  lastGoogleNewsAt = Date.now();
}

function parseJsonModele(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const cleaned = raw.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(cleaned.slice(start, end + 1)); } catch { /* on tente la récupération partielle ci-dessous */ }
  }
  // Sortie coupée en plein JSON : on récupère les questions/outils déjà écrits par le modèle, agent par agent.
  const ids = /"(concurrence|economie|sociologie|passeFutur|actualites|terrain|simulation|sante)"\s*:\s*\{\s*"questions"\s*:\s*\[([^\]]*)/g;
  const agents = {};
  let m;
  while ((m = ids.exec(cleaned))) {
    const questions = [...m[2].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((x) => { try { return JSON.parse(`"${x[1]}"`); } catch { return x[1]; } }).filter(Boolean);
    if (!questions.length) continue;
    const after = cleaned.slice(ids.lastIndex, ids.lastIndex + 220);
    const om = after.match(/"outils"\s*:\s*\[([^\]]*)/);
    const outils = om ? [...om[1].matchAll(/"([a-zA-Z0-9_-]+)"/g)].map((x) => x[1]) : [];
    agents[m[1]] = { questions, outils };
  }
  if (Object.keys(agents).length) return { agents, partiel: true };
  return null;
}

function extraitBrut(text) {
  const s = String(text || '').replace(/\s+/g, ' ');
  return `${s.length} caractères, début : « ${s.slice(0, 70)} »${s.length > 140 ? ` … fin : « ${s.slice(-70)} »` : ''}`;
}

/* ---------- Lecteur réseau propre à l'équipe (budget borné) ---------- */

function libelleReferentiel(path) {
  return `référentiel statique ${String(path || '').replace('/atlas/referentiels/', '').replace('/data/layers/', 'DVF ')}`;
}
function createAgentReader({ env, requestUrl, fetchImpl, maxNet = MAX_NET, sharedCache = null }) {
  let used = 0;
  let reserve = 0;
  const limite = Math.max(1, Math.min(50, Number(maxNet) || MAX_NET));
  const notes = [];
  const cache = sharedCache || new Map();
  const memo = assetMemoFor(env);
  const journal = [];
  let agentActif = null;
  const base = requestUrl || 'https://atlas.internal/';
  const journaliser = (entry) => {
    if (!entry || !entry.source) return;
    journal.push({ agent: entry.agent || agentActif || 'equipe', source: entry.source, appels: Number(entry.appels) || 0, cache: entry.cache || null, ms: Math.max(0, Math.round(Number(entry.ms) || 0)), ok: entry.ok !== false, echec: entry.echec || null });
  };
  async function assetJson(path) {
    const lib = libelleReferentiel(path);
    if (cache.has(path)) {
      journaliser({ source: lib, appels: 0, cache: 'lecture partagée dans l’invocation', ms: 0, ok: true });
      return cache.get(path);
    }
    if (memo?.has(path)) {
      const data = memo.get(path);
      cache.set(path, data);
      journaliser({ source: lib, appels: 0, cache: 'mémoire du Worker (jour)', ms: 0, ok: true });
      return data;
    }
    if (!env?.ASSETS?.fetch) throw new Error('référentiel local non relié');
    if (used >= limite) {
      journaliser({ source: lib, appels: 0, cache: null, ms: 0, ok: false, echec: 'BUDGET' });
      throw new Error('budget de sous-requêtes de l’équipe atteint avant cette lecture');
    }
    used += 1;
    const t0 = Date.now();
    try {
      const res = await env.ASSETS.fetch(new Request(new URL(path, base), { method: 'GET' }));
      if (!res.ok) throw new Error(`référentiel absent (${res.status})`);
      const data = await res.json();
      cache.set(path, data);
      memo?.set(path, data);
      journaliser({ source: lib, appels: 1, cache: null, ms: Date.now() - t0, ok: true });
      return data;
    } catch (error) {
      journaliser({ source: lib, appels: 1, cache: null, ms: Date.now() - t0, ok: false, echec: String(error?.message || error).slice(0, 60) });
      throw error;
    }
  }
  async function urlFetch(url, { headers = {}, timeoutMs = TIMEOUT_MS, libelle = 'lecture', agent = null } = {}) {
    const qui = agent || agentActif || 'equipe';
    if (used >= limite) {
      journaliser({ source: libelle, agent: qui, appels: 0, ms: 0, ok: false, echec: 'BUDGET' });
      const err = new Error('budget de sous-requêtes de l’équipe atteint avant cet appel');
      err.code = 'BUDGET';
      throw err;
    }
    used += 1;
    const t0 = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, { signal: controller.signal, redirect: 'follow', headers: { Accept: '*/*', 'User-Agent': 'ATLAS/1.0 (equipe-agents)', ...headers } });
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status}`);
        err.code = `HTTP_${res.status}`;
        throw err;
      }
      journaliser({ source: libelle, agent: qui, appels: 1, ms: Date.now() - t0, ok: true });
      return res;
    } catch (error) {
      if (error?.name === 'AbortError') {
        const err = new Error(`délai dépassé (${Math.round(timeoutMs / 1000)} s)`);
        err.code = 'TIMEOUT';
        journaliser({ source: libelle, agent: qui, appels: 1, ms: Date.now() - t0, ok: false, echec: 'TIMEOUT' });
        throw err;
      }
      if (!error?.code) error.code = 'RESEAU';
      journaliser({ source: libelle, agent: qui, appels: 1, ms: Date.now() - t0, ok: false, echec: String(error.code || error.message || error).slice(0, 40) });
      throw error;
    } finally { clearTimeout(timer); }
  }
  return {
    assetJson, urlFetch, journaliser,
    setAgent: (id) => { agentActif = id || null; },
    get env() { return env; },
    canUse: (n = 1) => used + n + reserve <= limite,
    compter: (n = 1) => { used += Math.max(0, Number(n) || 0); },
    setReserve: (n = 0) => { reserve = Math.max(0, Math.min(limite, Number(n) || 0)); },
    note: (t) => { if (t && !notes.includes(t)) notes.push(t); },
    get used() { return used; },
    get reserve() { return reserve; },
    get remaining() { return Math.max(0, limite - used - reserve); },
    get notes() { return notes; },
    get journal() { return journal; },
  };
}

/* ---------- Actualités et Internet : web + presse en direct, datées, URL citées ---------- */

function newsDecode(value) {
  return String(value || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => { try { return String.fromCodePoint(parseInt(h, 16)); } catch { return ''; } })
    .replace(/&#(\d+);/g, (_, n) => { try { return String.fromCodePoint(Number(n)); } catch { return ''; } })
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function urlArticleReelle(url) {
  try {
    const u = new URL(url);
    if (/(^|\.)bing\.com$/i.test(u.hostname) && /apiclick/i.test(u.pathname)) {
      const real = u.searchParams.get('url');
      if (real && /^https?:\/\//i.test(real)) return real;
    }
  } catch { /* URL illisible : on garde l’originale */ }
  return url;
}

export function parseNewsRss(xml) {
  const items = [];
  for (const match of String(xml || '').matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
    const block = match[1];
    const tag = (name) => newsDecode(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, 'i').exec(block)?.[1] || '');
    const title = tag('title').slice(0, 220);
    const url = urlArticleReelle(tag('link'));
    if (!title || !/^https?:\/\//i.test(url)) continue;
    const parsed = Date.parse(tag('pubDate'));
    let domain = '';
    try { domain = new URL(url).hostname.replace(/^www\./, ''); } catch { domain = ''; }
    if (!domain) domain = tag('source');
    items.push({ title, url, domain: domain.slice(0, 80), publishedAt: Number.isFinite(parsed) ? new Date(parsed).toISOString() : null });
    if (items.length >= 8) break;
  }
  return items;
}

export function parseGdelt(payload) {
  const list = Array.isArray(payload?.articles) ? payload.articles : [];
  const items = [];
  for (const article of list) {
    const title = String(article?.title || '').replace(/\s+/g, ' ').trim().slice(0, 220);
    const url = String(article?.url || '').trim();
    if (!title || !/^https?:\/\//i.test(url)) continue;
    const m = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z?$/.exec(String(article?.seendate || ''));
    items.push({
      title, url, domain: String(article?.domain || '').slice(0, 80),
      publishedAt: m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])).toISOString() : null,
    });
    if (items.length >= 8) break;
  }
  return items;
}

// Flux directs de la presse locale publique (ICI / ex-France Bleu) par département.
// Utilisés en secours si Google News et Bing ne rendent rien ; les articles sont filtrés sur la commune.
const ICI_FLUX_DEPT = {
  '08': 'champagne-ardenne', '10': 'champagne-ardenne', '51': 'champagne-ardenne', '52': 'champagne-ardenne',
  '28': 'orleans', '45': 'orleans', '41': 'touraine', '37': 'touraine', '36': 'berry', '18': 'berry',
  '02': 'picardie', '60': 'picardie', '80': 'picardie', '59': 'nord', '62': 'nord',
  '14': 'normandie-caen', '50': 'normandie-caen', '61': 'normandie-caen', '27': 'normandie-rouen', '76': 'normandie-rouen',
  '22': 'armorique', '29': 'breizh-izel', '56': 'armorique', '35': 'breizh-izel', '44': 'loire-ocean',
  '49': 'loire-ocean', '72': 'maine', '53': 'maine', '85': 'loire-ocean',
  '21': 'bourgogne', '58': 'bourgogne', '89': 'auxerre', '71': 'bourgogne',
  '54': 'lorraine-nord', '55': 'lorraine-nord', '57': 'lorraine-nord', '88': 'sud-lorraine', '67': 'alsace', '68': 'alsace',
  '25': 'besancon', '39': 'besancon', '70': 'belfort-montbeliard', '90': 'belfort-montbeliard',
  '01': 'pays-de-savoie', '74': 'pays-de-savoie', '73': 'pays-de-savoie', '38': 'isere', '26': 'drome-ardeche', '07': 'drome-ardeche',
  '42': 'saint-etienne-loire', '69': 'lyon', '03': 'pays-d-auvergne', '63': 'pays-d-auvergne', '43': 'pays-d-auvergne', '15': 'pays-d-auvergne',
  '19': 'limousin', '23': 'creuse', '87': 'limousin', '16': 'poitou', '79': 'poitou', '86': 'poitou', '17': 'la-rochelle',
  '24': 'perigord', '33': 'gironde', '40': 'gascogne', '47': 'gascogne', '64': 'pays-basque', '65': 'gascogne',
  '31': 'toulouse', '32': 'gascogne', '09': 'toulouse', '81': 'toulouse', '82': 'toulouse', '46': 'toulouse',
  '11': 'roussillon', '66': 'roussillon', '34': 'herault', '30': 'gard-lozere', '48': 'gard-lozere',
  '13': 'provence', '83': 'provence', '04': 'provence', '05': 'provence', '06': 'azur', '84': 'vaucluse',
  '2A': 'rcfm', '2B': 'rcfm',
};

function codeErreurSource(error) {
  if (error?.code) return String(error.code);
  const msg = String(error?.message || error);
  const http = /\bHTTP\s*(\d{3})\b/i.exec(msg);
  if (http) return `HTTP_${http[1]}`;
  if (/d[ée]lai|timeout|abort/i.test(msg)) return 'TIMEOUT';
  if (/budget/i.test(msg)) return 'BUDGET';
  if (/JSON|invalide|illisible/i.test(msg)) return 'REPONSE_INVALIDE';
  return 'RESEAU';
}

async function chercherFlux(reader, q, { light = false, dept = null, commune = null, intervalMs = GOOGLE_MIN_INTERVAL_MS, useCache = true, maxSources = 3, agent = null } = {}) {
  const readAt = new Date().toISOString();
  const day = todayIso();
  const cacheKey = reader?.env ? `${day}/${String(dept || 'fr').toUpperCase()}/${newsSlug(commune || 'tout')}/${newsHash(q)}` : null;
  if (useCache && cacheKey) {
    const cached = await newsCacheGet(reader, cacheKey);
    if (cached) {
      const { _stockage, ...rest } = cached;
      const stockage = _stockage || 'cache';
      reader?.journaliser?.({ source: stockage === 'mémoire du Worker' ? 'cache mémoire actualités' : 'cache R2 actualités (AI_SESSIONS)', agent: agent || 'actualites', appels: 0, cache: stockage, ms: 0, ok: true });
      return { ...rest, cached: true, cache: { hit: true, jour: day, lieu: commune || dept || null, cle: cacheKey, stockage, lecture: `cache du jour ${day} pour ${commune || dept || 'le lieu'} (${stockage}) — aucun appel réseau` } };
    }
  }
  const google = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=fr&gl=FR&ceid=FR:fr`;
  const bing = `https://www.bing.com/news/search?q=${encodeURIComponent(q)}&format=rss&setlang=fr`;
  const gdelt = `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(q)}&mode=artlist&format=json&maxrecords=8&timespan=14d&sort=hybridrel`;
  const iciKey = dept ? ICI_FLUX_DEPT[String(dept).toUpperCase()] : null;
  const ici = iciKey ? `https://www.ici.fr/rss/${iciKey}/a-la-une.xml` : null;
  const budget = (source, target) => ({ source, ok: false, code: 'BUDGET', reason: 'budget de sous-requêtes atteint', articles: [], url: target || null });
  const runRss = async (source, target, timeoutMs = 9000, filtre = null, { pace = false } = {}) => {
    if (source === 'Google News RSS') {
      const down = sourceDownGet(reader, source);
      if (down) {
        reader?.journaliser?.({ source, agent: agent || 'actualites', appels: 0, cache: `source en échec récent (${down.code}) — non rappelée`, ms: 0, ok: false, echec: String(down.code).slice(0, 40) });
        return { source, ok: false, code: down.code, reason: `source en échec récent (${down.code}) — non rappelée (cache lieu/jour source)`, articles: [], url: target };
      }
    }
    if (!reader.canUse(1)) return budget(source, target);
    try {
      if (pace) await paceGoogleNews(reader, intervalMs);
      const res = await reader.urlFetch(target, { headers: { Accept: 'application/rss+xml, application/xml, text/xml' }, timeoutMs, libelle: source });
      let articles = parseNewsRss(await res.text());
      if (filtre) articles = articles.filter(filtre);
      if (!articles.length && !filtre) {
        return { source, ok: true, count: 0, code: 'VIDE', reason: 'HTTP 200 mais 0 article publié pour cette requête', articles: [], url: target };
      }
      if (!articles.length && filtre) {
        return { source, ok: true, count: 0, code: 'VIDE', reason: 'flux lu mais aucun article sur la commune', articles: [], url: target };
      }
      return { source, ok: true, count: articles.length, articles, url: target };
    } catch (error) {
      return { source, ok: false, code: codeErreurSource(error), reason: `${String(error?.message || error).slice(0, 80)} [${codeErreurSource(error)}]`, articles: [], url: target };
    }
  };
  const runGdelt = async () => {
    if (!reader.canUse(1)) return budget('GDELT DOC 2.0', gdelt);
    try {
      const res = await reader.urlFetch(gdelt, { headers: { Accept: 'application/json' }, timeoutMs: 7000, libelle: 'GDELT' });
      const type = res.headers?.get?.('content-type') || '';
      const text = await res.text();
      if (!type.includes('json')) {
        const code = `HTTP_${res.status}_NON_JSON`;
        return { source: 'GDELT DOC 2.0', ok: false, code, reason: `réponse non JSON (HTTP ${res.status}) [${code}]`, articles: [], url: gdelt };
      }
      const payload = JSON.parse(text);
      const articles = parseGdelt(payload);
      if (!articles.length) return { source: 'GDELT DOC 2.0', ok: true, count: 0, code: 'VIDE', reason: 'HTTP 200 mais 0 article', articles: [], url: gdelt };
      return { source: 'GDELT DOC 2.0', ok: true, count: articles.length, articles, url: gdelt };
    } catch (error) {
      const code = codeErreurSource(error);
      return { source: 'GDELT DOC 2.0', ok: false, code, reason: `${String(error?.message || error).slice(0, 80)} [${code}]`, articles: [], url: gdelt };
    }
  };

  // Google News RSS d'abord (indexe la presse locale et les sites de communes, daté et URL directe),
  // puis Bing News RSS, puis le flux direct ICI du département, puis GDELT. On s'arrête dès qu'une
  // source rend des articles ; chaque source tentée en échec reste écrite avec son code.
  const sources = [];
  const essais = [
    () => runRss('Google News RSS', google, 9000, null, { pace: true }),
    () => runRss('Bing News RSS', bing, 7000),
  ];
  if (ici && commune) {
    const cible = norm(commune);
    essais.push(() => runRss(`ICI ${iciKey} (flux direct)`, ici, 6000, (a) => norm(`${a.title} ${a.domain}`).includes(cible)));
  }
  if (!light) essais.push(() => runGdelt());
  // Une source qui répond HTTP 200 (même VIDE) arrête les essais : on ne paie pas Bing puis ICI
  // pour un zéro déjà constaté. Bing et ICI ne servent que de repli quand Google échoue (429, réseau).
  const max = Math.max(1, Math.min(Number(maxSources) || essais.length, essais.length));
  for (let i = 0; i < max; i++) {
    const r = await essais[i]();
    sources.push(r);
    if (r.source === 'Google News RSS' && !r.ok && /^(HTTP_(429|500|502|503|504)|TIMEOUT|RESEAU)$/.test(String(r.code || ''))) {
      sourceDownSet(reader, r.source, r.code);
    }
    if (r.ok) break;
  }
  const tried = sources.map((s) => {
    if (s.ok) return { source: s.source, ok: true, count: s.count, ...(s.code === 'VIDE' ? { code: 'VIDE', reason: s.reason } : {}) };
    return { source: s.source, ok: false, code: s.code || 'ECHEC', reason: s.reason || 'échec' };
  });
  const all = [];
  const seen = new Set();
  for (const s of sources) for (const a of s.articles) if (!seen.has(a.url)) { seen.add(a.url); all.push({ ...a, luePar: s.source }); }
  all.sort((a, b) => String(b.publishedAt || '').localeCompare(String(a.publishedAt || '')));
  const avec = sources.find((s) => s.ok && s.articles.length);
  if (avec) {
    const value = {
      ok: true, query: q, readAt, source: avec.source, url: avec.url,
      articles: all.slice(0, 12), tried, sourceReussies: sources.filter((s) => s.ok).map((s) => s.source),
    };
    if (cacheKey) await newsCacheSet(reader, cacheKey, value);
    return value;
  }
  // Zéro article rendu par une source lue (HTTP 200, VIDE) : on garde aussi ce résultat en cache par lieu/jour.
  if (sources.some((s) => s.ok && s.code === 'VIDE') && cacheKey) {
    const empty = { ok: true, query: q, readAt, source: sources.find((s) => s.ok)?.source || 'flux', url: sources.find((s) => s.ok)?.url || null, articles: [], tried, sourceReussies: sources.filter((s) => s.ok).map((s) => s.source) };
    await newsCacheSet(reader, cacheKey, empty);
    return empty;
  }
  const codes = tried.map((t) => `${t.source} : ${t.code}`).join(' ; ');
  return {
    ok: false, query: q, readAt, articles: [], tried,
    reason: tried.length ? `aucune source n’a rendu d’article (${codes})` : 'aucune source interrogée',
  };
}

export async function rechercherActualites(reader, query, querySecteur = null, opts = {}) {
  const q = String(query || '').trim().slice(0, 200);
  const readAt = new Date().toISOString();
  if (!q) return { ok: false, query: q, readAt, articles: [], tried: [], reason: 'requête vide' };
  return chercherFlux(reader, q, { light: opts.light === true, dept: opts.dept || null, commune: opts.commune || null, intervalMs: opts.intervalMs, useCache: opts.useCache !== false, maxSources: opts.maxSources, agent: opts.agent || null });
}

// Recherches web ciblées PAR MÉTIER d'agent : une requête écrite par métier, un résultat daté, URL, date et requête conservées.
const MOTS_METIER = {
  concurrence: 'ouverture fermeture commerce concurrent',
  passeFutur: 'permis construire chantier projet urbanisme',
  economie: 'immobilier prix logement economie',
  sociologie: 'logement famille population',
  sante: 'sante medecins maison de sante',
  terrain: 'travaux voirie transport',
  actualites: 'actualite locale',
  simulation: 'amenagement projet',
};

async function rechercherMetier(reader, { agent, agentNom, requete, dept = null, commune = null }) {
  const readAt = new Date().toISOString();
  const q = String(requete || '').trim().slice(0, 180);
  const base = { agent, agentNom, requete: q, readAt, source: null, url: null, articles: [], echec: null, tried: [] };
  if (!reader.canUse(1)) return { ...base, ok: false, echec: 'budget de sous-requêtes atteint [BUDGET]', code: 'BUDGET' };
  const res = await chercherFlux(reader, q, { light: true, dept, commune, maxSources: 2, agent });
  const avec = res.ok ? res : null;
  return {
    ...base,
    ok: !!avec,
    source: avec?.source || null,
    url: avec?.url || null,
    cache: res.cache || null,
    articles: avec?.articles?.slice(0, 8) || [],
    tried: res.tried || [],
    echec: avec ? null : `${res.reason || 'sources indisponibles'}`,
    code: avec ? null : 'SOURCES_ECHEC',
  };
}

// BODACC (DILA, data.gouv) : annonces commerciales officielles datées par commune — créations, ventes, radiations.
async function rechercherBodacc(reader, { commune, dept = null }) {
  const readAt = new Date().toISOString();
  const nom = String(commune || '').trim();
  const base = { ok: false, source: 'BODACC (DILA, annonces commerciales)', url: null, readAt, faits: [], code: null, echec: null, cache: null };
  if (!nom) return { ...base, echec: 'commune absente' };
  const cacheKey = reader?.env ? `bodacc/${todayIso()}/${String(dept || 'fr').toUpperCase()}/${newsSlug(nom)}` : null;
  if (cacheKey) {
    const cached = await newsCacheGet(reader, cacheKey);
    if (cached) {
      const { _stockage, ...rest } = cached;
      const stockage = _stockage || 'cache';
      reader?.journaliser?.({ source: 'cache BODACC lieu/jour', agent: 'actualites', appels: 0, cache: stockage, ms: 0, ok: true });
      return { ...rest, cached: true, cache: { hit: true, jour: todayIso(), lieu: nom, cle: cacheKey, stockage, lecture: `cache BODACC du jour ${todayIso()} pour ${nom} (${stockage}) — aucun appel réseau` } };
    }
  }
  if (!reader.canUse(1)) return { ...base, code: 'BUDGET', echec: 'budget de sous-requêtes atteint [BUDGET]' };
  const where = `ville="${nom.replace(/"/g, '\\"')}" AND dateparution >= "2025-01-01" AND (familleavis="creation" OR familleavis="vente" OR familleavis="radiation")`;
  const url = `https://bodacc-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/annonces-commerciales/records?${new URLSearchParams({
    limit: '6', where, order_by: 'dateparution desc',
    select: 'id,dateparution,familleavis_lib,typeavis_lib,commercant,ville,url_complete,acte',
  }).toString()}`;
  try {
    const res = await reader.urlFetch(url, { headers: { Accept: 'application/json' }, timeoutMs: 9000, libelle: 'BODACC (DILA, annonces commerciales)', agent: 'actualites' });
    const data = JSON.parse(await res.text());
    const rows = Array.isArray(data?.results) ? data.results : [];
    const faits = rows.map((r) => {
      const acte = r?.acte || {};
      const dateEffet = acte.dateEffet || acte.dateImmatriculation || acte.dateCommencementActivite || null;
      const lien = r.url_complete || (r.id ? `https://www.bodacc.fr/pages/annonces-commerciales-detail/?q.id=id:${r.id}` : null);
      return {
        id: r.id || null,
        date: r.dateparution || null,
        dateEffet: dateEffet ? String(dateEffet).slice(0, 10) : null,
        type: r.familleavis_lib || 'annonce',
        detail: r.typeavis_lib || null,
        commercant: r.commercant || null,
        ville: r.ville || nom,
        url: lien,
      };
    });
    const value = { ...base, ok: true, url, faits, tried: [{ source: base.source, ok: true, count: faits.length }] };
    if (cacheKey) await newsCacheSet(reader, cacheKey, value);
    return value;
  } catch (error) {
    const code = codeErreurSource(error);
    const failed = { ...base, url, code, echec: `${String(error?.message || error).slice(0, 100)} [${code}]`, tried: [{ source: base.source, ok: false, code, reason: String(error?.message || error).slice(0, 80) }] };
    if (cacheKey) await newsCacheSet(reader, cacheKey, failed);
    return failed;
  }
}

const MOTS_ACTUS = {
  implantation: 'boulangerie commerce ouverture concurrence',
  sante: 'santé maison de santé médecin',
  logistique: 'entrepôt logistique foncier activité',
  mna: 'entreprise reprise emploi investissement',
  prospection: 'transport logistique activité',
  tournee: 'pharmacie officine',
};

/* ---------- Profils IRIS (INSEE RP 2022 + FiLoSoFi 2021) ---------- */

export async function chargerIris(reader, dept, communes) {
  const out = { byCode: {}, meta: null, errors: [] };
  try {
    const ranges = IRIS_RANGES;
    out.meta = {
      source: 'INSEE RP 2022 (population, âge, CSP, familles, ménages) et FiLoSoFi 2021 (revenu médian, quartiles, taux de pauvreté), maillage IRIS ; référentiel ATLAS du ' + IRIS_WRITTEN_AT,
      millesimePop: 'RP 2022', millesimeRevenu: 'FiLoSoFi 2021', referentiel: IRIS_WRITTEN_AT,
    };
    const parts = new Map();
    for (const c of communes) {
      const code = String(c.code || '');
      if (code.length < 5) continue;
      const key = `${code}00000`;
      const part = Array.isArray(ranges) ? ranges.find((r) => key >= r.first && key <= r.last) : null;
      if (part) parts.set(part.file, part);
    }
    const features = [];
    for (const file of [...parts.keys()].slice(0, 2)) {
      try {
        const data = await reader.assetJson('/atlas/referentiels/' + file);
        if (Array.isArray(data?.features)) features.push(...data.features);
      } catch (e) { out.errors.push(`${file} : ${e.message}`); }
    }
    if (!parts.size && ['971', '972', '973', '974', '976'].includes(String(dept))) {
      if (String(dept) === '976') out.meta.source += ' — Mayotte : aucune donnée RP à l’IRIS n’est diffusée par l’INSEE (hors champ) ; aucun profil inventé.';
      else out.meta.source += ` — département ${dept} hors des plages IRIS de l’agrégat local (971-974 sont dans iris-27/28).`;
    }
    for (const c of communes) {
      const code = String(c.code || '');
      const nom = norm(c.nom || '');
      const rows = features.filter((f) => String(f.d) === String(dept) && (String(f.i || '').startsWith(code) || (nom && norm(f.m) === nom && String(f.d) === String(dept))));
      if (!rows.length) continue;
      let pop = 0, age65n = 0, age75n = 0, menages = 0, familles = 0, revN = 0, revW = 0, pauvreteN = 0, pauvreteW = 0;
      const cspN = new Array(8).fill(0);
      for (const f of rows) {
        const n = Number(f.n) || 0;
        pop += n;
        age65n += n * (Number(f.a) || 0);
        age75n += n * (Number(f.b) || 0);
        menages += Number(f.h) || 0;
        familles += Number(f.f) || 0;
        const s = Array.isArray(f.s) ? f.s : [];
        for (let i = 0; i < 8; i++) cspN[i] += n * (Number(s[i]) || 0);
        if (f.r != null && Number.isFinite(Number(f.r))) { revN += Number(f.r) * n; revW += n; }
        if (f.z != null && Number.isFinite(Number(f.z))) { pauvreteN += Number(f.z) * n; pauvreteW += n; }
      }
      out.byCode[code] = {
        iris: rows.length, population: pop,
        age65: pop ? age65n / pop : null, age75: pop ? age75n / pop : null,
        menages, familles,
        csp: pop ? cspN.map((x) => x / pop) : null,
        revenuMedian: revW ? revN / revW : null, tauxPauvrete: pauvreteW ? pauvreteN / pauvreteW : null,
      };
    }
  } catch (e) { out.errors.push(`IRIS indisponible : ${e.message}`); }
  return out;
}

/* ---------- DVF par année (tendance passé/futur) ---------- */

export async function chargerDvfAnnees(reader, dept, codes) {
  const wanted = new Set(codes.map(String));
  const out = { byCode: {}, years: [], errors: [] };
  const sales = new Map();
  for (const year of [2024, 2025]) {
    try {
      const data = await reader.assetJson(`/data/layers/france-dvf/${dept}-${year}.part-01.json`);
      out.years.push(year);
      for (const f of Array.isArray(data?.features) ? data.features : []) {
        const code = String(f[5] ?? '');
        if (!wanted.has(code)) continue;
        const type = String(f[6] ?? '');
        const valeur = Number(f[4]), surface = Number(f[7]);
        if (type !== 'Maison' && type !== 'Appartement') continue;
        if (!Number.isFinite(valeur) || valeur <= 0 || !Number.isFinite(surface) || surface <= 0) continue;
        const key = `${year}|${code}|${f[2]}|${f[0]}|${f[1]}|${valeur}`;
        const entry = sales.get(key) || { year, code, valeur, surface: 0 };
        entry.surface += surface;
        sales.set(key, entry);
      }
    } catch (e) { out.errors.push(`DVF ${year} : ${e.message}`); }
  }
  const grouped = new Map();
  for (const e of sales.values()) {
    if (!grouped.has(e.year)) grouped.set(e.year, new Map());
    const m = grouped.get(e.year);
    if (!m.has(e.code)) m.set(e.code, []);
    m.get(e.code).push(e.valeur / e.surface);
  }
  for (const year of out.years) {
    for (const [code, arr] of (grouped.get(year) || new Map())) {
      arr.sort((a, b) => a - b);
      const mid = Math.floor(arr.length / 2);
      const mediane = arr.length % 2 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
      if (!out.byCode[code]) out.byCode[code] = {};
      out.byCode[code][year] = { median: mediane, ventes: arr.length };
    }
  }
  return out;
}

/* ---------- Séries INSEE pluriannuelles (population 2017-2024, niveau de vie FiLoSoFi 2017-2021) ---------- */

export async function chargerSeriesInsee(reader, dept, codes) {
  const out = { byCode: {}, meta: null, errors: [] };
  if (!dept) return out;
  try {
    const data = await reader.assetJson(`/atlas/referentiels/insee/series-${String(dept).toUpperCase()}.json`);
    out.meta = { source: data.source || null, millesimes: data.millesimes || null, ecritLe: data.ecritLe || null };
    for (const code of codes.map(String)) {
      const row = data?.communes?.[code];
      if (row) out.byCode[code] = row;
    }
  } catch (error) {
    out.errors.push(`séries INSEE ${dept} : ${error?.message || error}`);
  }
  return out;
}

/* ---------- Zonage ARS médecins (donnée ouverte DataSanté / Atlasanté) ---------- */

export async function chargerZonageArs(reader, dept, codes) {
  const out = { byCode: {}, meta: null, errors: [], dept: dept || null };
  if (!dept) return out;
  try {
    const data = await reader.assetJson(`/atlas/referentiels/zonage-ars/medecins-${String(dept).toUpperCase()}.json`);
    out.meta = { source: data.source?.nom || 'Zonages des professionnels de santé libéraux — DataSanté / Atlasanté (data.gouv.fr)', producteur: data.source?.producteur || null, datasetUrl: data.source?.datasetUrl || null, resourceUrl: data.source?.resourceUrl || null, licence: data.source?.licence || 'Licence Ouverte 2.0', dateMaj: data.source?.dateMaj || null, ecritLe: data.ecritLe || null, niveaux: data.niveauxMedecins || null };
    for (const code of codes.map(String)) {
      const row = data?.communes?.[code];
      if (row) out.byCode[code] = row;
    }
  } catch (error) {
    out.errors.push(`zonage ARS médecins ${dept} : ${error?.message || error}`);
  }
  return out;
}

function libelleZonageArs(niveau) {
  const map = { '1_ZIP': 'ZIP — zone d’intervention prioritaire', '2_ZAC': 'ZAC — zone d’action complémentaire', '3_HZ': 'hors zonage', '4_ZAR': 'ZAR — zone d’action régionale', NC: 'non communiqué (NC)' };
  return map[String(niveau || '')] || String(niveau || 'non renseigné');
}

/* ---------- Découpage administratif INSEE COG 2026 (canton, arrondissement, département) ---------- */

export async function chargerDecoupage(reader, dept) {
  const out = { byCode: {}, meta: null, errors: [] };
  if (!dept) return out;
  try {
    const data = await reader.assetJson(`/atlas/referentiels/decoupage/communes-${String(dept).toUpperCase()}.json`);
    out.meta = { source: data.source || 'INSEE — Code officiel géographique 2026', millesime: data.millesime || 'COG INSEE 2026', url: 'https://insee.fr/fr/statistiques/fichier/8740222/cog_ensemble_2026_csv.zip' };
    out.byCode = data.communes || {};
  } catch (error) {
    out.errors.push(`découpage ${dept} : ${error?.message || error}`);
  }
  return out;
}

/* ---------- État des lieux (à partir du dossier métier déjà mesuré) ---------- */

function centreDe(obj) {
  const c = obj?.centre;
  if (!c) return null;
  if (Number.isFinite(Number(c.lat)) && Number.isFinite(Number(c.lon))) return { lat: Number(c.lat), lon: Number(c.lon) };
  const co = c.coordinates;
  if (Array.isArray(co) && Number.isFinite(Number(co[0])) && Number.isFinite(Number(co[1]))) return { lat: Number(co[1]), lon: Number(co[0]) };
  return null;
}

function construireLieux(dossier) {
  const lieux = [];
  const push = (item) => {
    if (!item) return;
    const key = String(item.code || norm(item.nom || ''));
    if (!key) return;
    const existing = lieux.find((l) => String(l.code || norm(l.nom || '')) === key);
    if (existing) { Object.assign(existing, { ...item, retenue: existing.retenue || item.retenue }); return; }
    lieux.push(item);
  };
  const scenario = dossier?.scenario;
  if (scenario === 'implantation') {
    for (const r of dossier.rows || []) {
      const c = r.commune || {};
      push({
        code: String(c.code || ''), nom: c.nom || r.nom || '?', centre: centreDe(c),
        pop: r.pop ?? c.population ?? null, concurrents: r.total ?? null, noms: r.noms || [],
        dvfMedian: r.dvfMedian ?? null, dvfVentes: r.dvfVentes ?? null,
        riskEvenements: r.riskEvenements ?? null, riskCellules: r.riskCellules ?? null,
        accessMin: r.accessMin ?? null, accessKm: r.accessKm ?? null,
        generalistes: r.generalistes ?? null, densite: r.densite ?? null,
        finessEtablissements: r.finessEtablissements ?? null, centres: r.centres ?? null, centresGeneralistes: r.centresGeneralistes ?? null,
        cadastre: r.cadastre || null, plu: r.plu || null,
        retenue: String(c.code || '') === String(dossier.bestCode || ''),
      });
    }
  } else if (scenario === 'sante' || scenario === 'logistique') {
    for (const r of dossier.rows || []) {
      push({
        code: String(r.code || ''), nom: r.nom || '?', centre: centreDe(r),
        pop: r.pop ?? null, concurrents: r.total ?? null, noms: r.noms || [],
        dvfMedian: r.dvfMedian ?? null, dvfVentes: r.dvfVentes ?? null,
        riskEvenements: r.riskEvenements ?? null, riskCellules: r.riskCellules ?? null,
        accessMin: r.accessMin ?? null, accessKm: r.accessKm ?? null,
        generalistes: r.generalistes ?? null, densite: r.densite ?? null,
        finessEtablissements: r.finessEtablissements ?? null, centres: r.centres ?? null, centresGeneralistes: r.centresGeneralistes ?? null,
        cadastre: r.cadastre || null, plu: r.plu || null,
        retenue: String(r.code || '') === String(dossier.bestCode || '') || (Array.isArray(dossier.exaequo) && dossier.exaequo.map(String).includes(String(r.code))),
      });
    }
  } else if (scenario === 'mna') {
    for (const c of dossier.cibles || []) {
      const com = c.commune || {};
      push({
        code: String(com.code || c.code || ''), nom: com.nom || c.commune || '?', centre: centreDe(com),
        pop: com.population ?? null, dvfMedian: c.dvfMedian ?? null, dvfVentes: c.dvfVentes ?? null,
        concurrents: null, noms: [{ nom: c.nom, siren: c.siren }],
        retenue: String(com.code || c.code || '') === String(dossier.bestCode || ''),
      });
    }
  } else if (scenario === 'prospection') {
    const groups = new Map();
    for (const r of dossier.resultats || []) {
      const key = String(r.code || r.commune || '?');
      if (!groups.has(key)) groups.set(key, { code: r.code || '', nom: r.commune || '?', centre: centreDe(r), concurrents: 0, noms: [] });
      const g = groups.get(key);
      g.concurrents += 1;
      if (g.noms.length < 25) g.noms.push({ nom: r.nom, siren: r.siren });
    }
    const top = [...groups.values()].sort((a, b) => b.concurrents - a.concurrents).slice(0, 8);
    top.forEach((g, i) => push({ ...g, pop: null, dvfMedian: null, dvfVentes: null, retenue: i === 0 }));
  } else if (scenario === 'tournee') {
    const dep = dossier.depart;
    if (dep) push({ code: String(dep.code || ''), nom: dep.nom || 'Départ', centre: centreDe(dep), pop: null, retenue: String(dep.code) === String(dossier.bestCode || '') });
    const picks = Array.isArray(dossier.picks) && dossier.picks.length ? dossier.picks.map(String) : null;
    for (const c of dossier.candidats || []) {
      if (picks && !picks.includes(String(c.code))) continue;
      const pick = (dossier.picks || []).map(String).includes(String(c.code));
      push({ code: String(c.code || ''), nom: c.nom || '?', centre: centreDe(c), pop: c.pop ?? c.population ?? null, concurrents: c.concurrents ?? c.total ?? null, noms: c.noms || [], dvfMedian: c.dvfMedian ?? null, dvfVentes: c.dvfVentes ?? null, retenue: pick || String(c.code) === String(dossier.bestCode || '') });
    }
  }
  if (lieux.length && !lieux.some((l) => l.retenue)) lieux[0].retenue = true;
  return lieux;
}

/* ---------- Rapprochement des sources ---------- */

function verdictEcart(a, b, { tolerancePct = 2 } = {}) {
  if (a == null || b == null) return null;
  const na = Number(a), nb = Number(b);
  if (!Number.isFinite(na) || !Number.isFinite(nb)) return null;
  const base = Math.max(Math.abs(na), Math.abs(nb), 1e-9);
  const ecartPct = ((na - nb) / base) * 100;
  return { ecartPct: arrondi(ecartPct, 1), verdict: Math.abs(ecartPct) <= tolerancePct ? 'accord' : 'desaccord' };
}

export function construireRapprochement(lieux, iris, dvfAnnees, actualites) {
  const rows = [];
  for (const l of lieux) {
    const agg = iris?.byCode?.[String(l.code)] || null;
    if (l.pop != null && agg?.population != null) {
      const v = verdictEcart(l.pop, agg.population, { tolerancePct: 2 });
      rows.push({
        lieu: l.nom, indicateur: 'Population',
        sourceA: { nom: 'geo.api.gouv.fr (INSEE RP)', valeur: l.pop, unite: 'hab.', date: todayIso() },
        sourceB: { nom: 'IRIS INSEE RP 2022 (somme des mailles)', valeur: agg.population, unite: 'hab.', date: iris?.meta?.referentiel || '2026-12-15' },
        verdict: v?.verdict || 'non_comparable', ecartPct: v?.ecartPct ?? null,
        note: v?.verdict === 'accord' ? 'Les deux sources concordent (écart ≤ 2 %).' : `Écart de ${fmtDec(v?.ecartPct, 1)} % entre les deux sources : montré tel quel, sans moyenne ni invention.`,
      });
    }
    if (l.dvfMedian != null && l.pop != null && iris?.byCode?.[String(l.code)]) {
      // Revenu médian et prix DVF : unités et définitions différentes, jamais comparés comme une contradiction.
    }
    if (l.generalistes != null && l.centresGeneralistes != null) {
      const mm = l.generalistes !== l.centresGeneralistes;
      rows.push({
        lieu: l.nom, indicateur: 'Généralistes (dénombrement)',
        sourceA: { nom: 'Annuaire Santé RPPS', valeur: l.generalistes, unite: 'médecins', date: 'millésime 2026-12-23' },
        sourceB: { nom: 'CNAM centres de santé', valeur: l.centresGeneralistes, unite: 'centres avec généraliste', date: 'millésime source' },
        verdict: 'perimetres_differents', ecartPct: null,
        note: mm ? `Désaccord apparent de périmètre : ${l.generalistes} médecin(s) RPPS contre ${l.centresGeneralistes} centre(s) CNAM avec généraliste — ce ne sont pas les mêmes objets, les deux chiffres sont montrés.` : 'Même valeur affichée mais périmètres différents (médecins RPPS vs centres CNAM) : non comparables.',
      });
    }
    const parAn = dvfAnnees?.byCode?.[String(l.code)];
    if (parAn?.[2024]?.median != null && parAn?.[2025]?.median != null) {
      const v = verdictEcart(parAn[2025].median, parAn[2024].median, { tolerancePct: 2 });
      rows.push({
        lieu: l.nom, indicateur: 'Prix DVF médian (€/m²)',
        sourceA: { nom: 'DVF 2024 (Maison/Appartement)', valeur: Math.round(parAn[2024].median), unite: '€/m²', date: 'ventes 2024', ventes: parAn[2024].ventes },
        sourceB: { nom: 'DVF 2025 (Maison/Appartement)', valeur: Math.round(parAn[2025].median), unite: '€/m²', date: 'ventes 2025', ventes: parAn[2025].ventes },
        verdict: v?.verdict || 'non_comparable', ecartPct: v?.ecartPct ?? null,
        note: v?.verdict === 'accord' ? 'Prix stables entre 2024 et 2025 (écart ≤ 2 %).' : `Écart de ${fmtDec(v?.ecartPct, 1)} % entre 2024 et 2025 : les deux médianes sont montrées.`,
      });
    }
    if (l.concurrents != null && Array.isArray(l.noms) && l.noms.length) {
      rows.push({
        lieu: l.nom, indicateur: 'Concurrents NAF (total vs noms listés)',
        sourceA: { nom: 'Total lu à la source', valeur: l.concurrents, unite: 'établissements', date: todayIso() },
        sourceB: { nom: 'Noms réellement listés', valeur: l.noms.length, unite: 'noms', date: todayIso() },
        verdict: l.noms.length < l.concurrents ? 'perimetres_differents' : 'accord', ecartPct: null,
        note: l.noms.length < l.concurrents ? `Échantillon partiel : ${l.noms.length} nom(s) sur ${l.concurrents} (aucun nom inventé pour compléter).` : 'Le total et les noms listés concordent.',
      });
    }
  }
  if (actualites?.ok && Array.isArray(actualites.tried)) {
    for (const t of actualites.tried) {
      if (t.ok) continue;
      rows.push({
        lieu: 'Actualités', indicateur: `Source web indisponible (${t.source})`,
        sourceA: { nom: 'Source web', valeur: 'échec', unite: '', date: actualites.readAt?.slice(0, 10) || todayIso() },
        sourceB: { nom: 'Motif', valeur: t.reason, unite: '', date: actualites.readAt?.slice(0, 10) || todayIso() },
        verdict: 'source_indisponible', ecartPct: null,
        note: `La source ${t.source} n’a pas répondu (${t.reason}) : l’échec est montré, aucun article n’est inventé pour la remplacer.`,
      });
    }
  }
  return rows;
}

/* ---------- Scénarios chiffrés sur les chiffres réels lus ---------- */

function scenariosDepuisMesures(lieux, iris, dvfAnnees, acces, scenarioType, consult) {
  const out = [];
  const ret = lieux.find((l) => l.retenue) || lieux[0];
  if (!ret) return out;
  const profil = iris?.byCode?.[String(ret.code)] || null;
  const parAn = dvfAnnees?.byCode?.[String(ret.code)] || null;
  const date = consult || todayIso();
  const sourcePop = 'geo.api.gouv.fr (INSEE RP), consulté le ' + date;

  if (scenarioType === 'implantation') {
    if (ret.pop != null) {
      const part = 0.1, baisse = 0.15;
      const n1 = ret.pop * part, n2 = n1 * (1 - baisse);
      out.push({
        id: 'S1', titre: `Un concurrent ouvre à 300 m : fréquentation −15 % à ${ret.nom}`,
        declencheur: `population ${fmtInt(ret.pop)} hab. et ${ret.concurrents ?? '?'} concurrent(s) NAF déjà comptés dans ${ret.nom}`,
        hypotheses: [
          { code: 'H1', texte: 'clientèle potentielle captable = 10 % de la population communale', valeur: '10 %' },
          { code: 'H2', texte: 'un concurrent qui ouvre à 300 m fait baisser la fréquentation de 15 %', valeur: '−15 %' },
        ],
        base: [
          { libelle: 'Population de ' + ret.nom, valeur: ret.pop, unite: 'hab.', source: sourcePop, date },
          { libelle: 'Concurrents NAF dans la commune', valeur: ret.concurrents, unite: 'établissements', source: 'API Recherche d’Entreprises / cache local', date },
        ],
        calculs: [
          { libelle: 'Clientèle potentielle annuelle (H1)', formule: `${fmtInt(ret.pop)} × 10 %`, valeur: arrondi(n1, 0), unite: 'personnes' },
          { libelle: 'Après baisse de fréquentation (H2)', formule: `${fmtInt(n1)} × (1 − 15 %)`, valeur: arrondi(n2, 0), unite: 'personnes' },
          { libelle: 'Perte de clientèle', formule: `${fmtInt(n1)} − ${fmtInt(n2)}`, valeur: arrondi(n1 - n2, 0), unite: 'personnes' },
        ],
        incertitudes: ['Le panier moyen et le chiffre d’affaires ne sont pas mesurés (aucune source de ventes commerciales) : le scénario s’arrête aux personnes.', 'La position exacte d’un futur concurrent n’est pas connue ; 300 m est une hypothèse.'],
      });
    }
    const autres = lieux.filter((l) => l && l.code !== ret.code && l.pop != null);
    if (autres.length) {
      const cmp = [ret, ...autres].filter((l) => l.pop != null).map((l) => ({
        nom: l.nom, pop: l.pop, concurrents: l.concurrents, dvfMedian: l.dvfMedian,
        pour1000: l.concurrents != null && l.pop ? arrondi((l.concurrents / l.pop) * 1000, 2) : null,
      }));
      const meilleure = [...cmp].filter((c) => c.pour1000 != null).sort((a, b) => a.pour1000 - b.pour1000)[0];
      out.push({
        id: 'S2', titre: `Implantation ${ret.nom} ou ${autres[0].nom} sur 3 ans`,
        declencheur: `comparaison ${cmp.map((c) => `${c.nom} : ${fmtInt(c.pop)} hab., ${c.concurrents ?? '?'} concurrent(s)`).join(' / ')}`,
        hypotheses: [
          { code: 'H1', texte: 'population et nombre de concurrents constants sur 3 ans (aucune projection INSEE lue, hypothèse neutre)', valeur: '0 %/an' },
          { code: 'H2', texte: 'les loyers augmentent de 10 % sur 3 ans', valeur: '+10 %' },
        ],
        base: cmp.map((c) => ({ libelle: `${c.nom} — population / concurrents / DVF médian`, valeur: `${fmtInt(c.pop)} hab. / ${c.concurrents ?? 'non mesuré'} / ${c.dvfMedian != null ? fmtInt(c.dvfMedian) + ' €/m²' : 'non mesuré'}`, source: 'INSEE RP, API Recherche d’Entreprises, DVF', date })),
        calculs: [
          ...cmp.filter((c) => c.pour1000 != null).map((c) => ({ libelle: `Concurrents pour 1 000 hab. — ${c.nom}`, formule: `${c.concurrents} / ${fmtInt(c.pop)} × 1 000`, valeur: c.pour1000, unite: '/1 000 hab.' })),
          ...(ret.dvfMedian != null ? [{ libelle: 'Loyer théorique d’un local de 60 m² [H] après +10 % [H]', formule: `${fmtInt(ret.dvfMedian)} €/m² × 60 m² × 1,10`, valeur: arrondi(ret.dvfMedian * 60 * 1.1, 0), unite: '€ (repère DVF logement)' }] : []),
          ...(meilleure ? [{ libelle: 'Commune la moins concurrentielle pour 1 000 hab.', formule: 'min des ratios calculés', valeur: `${meilleure.nom} (${fmtDec(meilleure.pour1000, 2)} /1 000 hab.)`, unite: '' }] : []),
        ],
        incertitudes: ['Le prix DVF porte sur les logements (Maison/Appartement), pas sur un bail commercial : c’est un repère, pas un loyer.', 'La surface de 60 m² est une hypothèse.', 'Aucune projection de population ni d’emploi n’est lue : les hypothèses neutres sont écrites.'],
      });
    }
    if (parAn?.[2024]?.median != null && parAn?.[2025]?.median != null) {
      const varPct = ((parAn[2025].median - parAn[2024].median) / parAn[2024].median) * 100;
      const proj = parAn[2025].median * (1 + varPct / 100) ** 2;
      out.push({
        id: 'S3', titre: `Prix au m² à 3 ans au rythme observé 2024→2025 (${ret.nom})`,
        declencheur: `DVF 2024 : ${fmtInt(parAn[2024].median)} €/m² (${parAn[2024].ventes} ventes) ; DVF 2025 : ${fmtInt(parAn[2025].median)} €/m² (${parAn[2025].ventes} ventes)`,
        hypotheses: [{ code: 'H1', texte: 'le rythme observé entre 2024 et 2025 se prolonge 2 années de plus', valeur: `${fmtDec(varPct, 1)} %/an` }],
        base: [
          { libelle: 'DVF médian 2024', valeur: Math.round(parAn[2024].median), unite: '€/m²', source: 'DVF files.data.gouv.fr', date: 'ventes 2024' },
          { libelle: 'DVF médian 2025', valeur: Math.round(parAn[2025].median), unite: '€/m²', source: 'DVF files.data.gouv.fr', date: 'ventes 2025' },
        ],
        calculs: [
          { libelle: 'Variation observée 2024→2025', formule: '(2025 − 2024) / 2024', valeur: arrondi(varPct, 1), unite: '%' },
          { libelle: 'Prix projeté après 2 ans (H1)', formule: `${fmtInt(parAn[2025].median)} × (1 + ${fmtDec(varPct, 1)} %)²`, valeur: Math.round(proj), unite: '€/m²' },
        ],
        incertitudes: ['Prolongement linéaire d’une seule variation annuelle : forte incertitude, ce n’est pas une prévision.', 'DVF mesure les logements, pas les locaux commerciaux.'],
      });
    }
  } else if (scenarioType === 'sante') {
    if (ret.generalistes != null && ret.pop) {
      const dens = (ret.generalistes / ret.pop) * 100000;
      const rc = 2;
      const dens2 = ((ret.generalistes + rc) / ret.pop) * 100000;
      out.push({
        id: 'S1', titre: `Ouverture d’un cabinet de 2 généralistes [H] à ${ret.nom}`,
        declencheur: `généralistes RPPS mesurés : ${fmtInt(ret.generalistes)} pour ${fmtInt(ret.pop)} hab. (${fmtDec(dens, 1)} /100 000 hab.)`,
        hypotheses: [{ code: 'H1', texte: 'ouverture d’un cabinet avec 2 médecins généralistes supplémentaires', valeur: '+2' }, { code: 'H2', texte: 'population communale constante', valeur: '0 %' }],
        base: [
          { libelle: 'Généralistes RPPS', valeur: ret.generalistes, unite: 'médecins', source: 'Annuaire Santé RPPS, millésime 2026-12-23', date: '2026-12-23' },
          { libelle: 'Population', valeur: ret.pop, unite: 'hab.', source: sourcePop, date },
        ],
        calculs: [
          { libelle: 'Densité mesurée', formule: `${fmtInt(ret.generalistes)} / ${fmtInt(ret.pop)} × 100 000`, valeur: arrondi(dens, 1), unite: '/100 000 hab.' },
          { libelle: 'Densité après ouverture (H1)', formule: `(${fmtInt(ret.generalistes)} + 2) / ${fmtInt(ret.pop)} × 100 000`, valeur: arrondi(dens2, 1), unite: '/100 000 hab.' },
          { libelle: 'Gain de densité', formule: `${fmtDec(dens2, 1)} − ${fmtDec(dens, 1)}`, valeur: arrondi(dens2 - dens, 1), unite: '/100 000 hab.' },
        ],
        base: [
          { libelle: 'Généralistes RPPS', valeur: ret.generalistes, unite: 'médecins', source: 'Annuaire Santé RPPS, millésime 2026-12-23', date: '2026-12-23' },
          { libelle: 'Population', valeur: ret.pop, unite: 'hab.', source: sourcePop, date },
          ...(ret.zonageArs ? [{ libelle: 'Zonage ARS médecins', valeur: `${libelleZonageArs(ret.zonageArs.niveau)}${ret.zonageArs.dateArrete ? ` (arrêté ${ret.zonageArs.dateArrete})` : ''}`, source: 'DataSanté / Atlasanté (data.gouv.fr), arrêté ARS', date: ret.zonageArs.dateArrete || date }] : []),
        ],
        incertitudes: ['Le classement ZIP/ZAC/HZ est celui publié par l’arrêté régional de l’ARS : ATLAS ne calcule ni n’invente de seuil numérique de sous-dotation.', 'Un médecin peut être rattaché à plusieurs communes (comptage RPPS par commune de structure).'],
      });
      out.push({
        id: 'S2', titre: `Départ non remplacé de 10 % des généralistes [H] à ${ret.nom}`,
        declencheur: `densité mesurée de ${fmtDec(dens, 1)} généralistes /100 000 hab.`,
        hypotheses: [{ code: 'H1', texte: '10 % des généralistes cessent leur activité sans remplacement', valeur: '−10 %' }],
        base: [{ libelle: 'Généralistes RPPS', valeur: ret.generalistes, unite: 'médecins', source: 'Annuaire Santé RPPS, millésime 2026-12-23', date: '2026-12-23' }],
        calculs: [
          { libelle: 'Généralistes restants (H1)', formule: `${fmtInt(ret.generalistes)} × 0,90`, valeur: arrondi(ret.generalistes * 0.9, 1), unite: 'médecins' },
          { libelle: 'Densité résultante', formule: `${fmtDec(ret.generalistes * 0.9, 1)} / ${fmtInt(ret.pop)} × 100 000`, valeur: arrondi((ret.generalistes * 0.9 / ret.pop) * 100000, 1), unite: '/100 000 hab.' },
        ],
        incertitudes: ['Aucune donnée de départ ou d’âge des médecins n’est lue : 10 % est une hypothèse de stress.'],
      });
    }
    if (profil?.age65 != null && ret.pop != null) {
      out.push({
        id: 'S3', titre: `Vieillissement : part des 65 ans et plus +2 points [H] à ${ret.nom}`,
        declencheur: `part des 65+ mesurée par IRIS : ${fmtPct(profil.age65)} (INSEE RP 2022)`,
        hypotheses: [{ code: 'H1', texte: 'la part des 65 ans et plus augmente de 2 points', valeur: '+2 pts' }],
        base: [
          { libelle: 'Population', valeur: ret.pop, unite: 'hab.', source: sourcePop, date },
          { libelle: 'Part des 65+ (IRIS)', valeur: arrondi(profil.age65 * 100, 1), unite: '%', source: 'INSEE RP 2022 (IRIS)', date: iris?.meta?.referentiel || '2026-12-15' },
        ],
        calculs: [
          { libelle: 'Seniors 65+ aujourd’hui', formule: `${fmtInt(ret.pop)} × ${fmtDec(profil.age65 * 100, 1)} %`, valeur: arrondi(ret.pop * profil.age65, 0), unite: 'personnes' },
          { libelle: 'Seniors 65+ après +2 points (H1)', formule: `${fmtInt(ret.pop)} × ${fmtDec(profil.age65 * 100 + 2, 1)} %`, valeur: arrondi(ret.pop * (profil.age65 + 0.02), 0), unite: 'personnes' },
          { libelle: 'Hausse du nombre de seniors', formule: 'différence', valeur: arrondi(ret.pop * 0.02, 0), unite: 'personnes' },
        ],
        incertitudes: ['Projection à population constante ; aucune prévision de vieillissement n’est lue.', 'IRIS est une maille infracommunale INSEE RP 2022, pas une projection.'],
      });
    }
  } else if (scenarioType === 'logistique') {
    const cad = ret.cadastre && !ret.cadastre.error ? ret.cadastre : null;
    if (cad?.maxM2 != null) {
      const surf = 5000;
      out.push({
        id: 'S1', titre: `Location de 5 000 m² [H] sur le parcellaire mesuré de ${ret.nom}`,
        declencheur: `parcellaire cadastral mesuré : ${fmtInt(cad.total)} parcelle(s), max ${fmtInt(cad.maxM2)} m², ${fmtInt(cad.conformes)} ≥ ${fmtInt(cad.seuil)} m² (seuil demandé)`,
        hypotheses: [{ code: 'H1', texte: 'besoin de 5 000 m² de terrain ou de bâti', valeur: '5 000 m²' }],
        base: [
          { libelle: 'Plus grande parcelle cadastrale', valeur: cad.maxM2, unite: 'm²', source: 'Cadastre Etalab (GeoJSON gzip par commune)', date },
          { libelle: 'Parcelles ≥ ' + fmtInt(cad.seuil) + ' m²', valeur: cad.conformes, unite: 'parcelles', source: 'Cadastre Etalab', date },
          { libelle: 'Population', valeur: ret.pop, unite: 'hab.', source: sourcePop, date },
        ],
        calculs: [
          { libelle: 'Part occupée par 5 000 m² sur la plus grande parcelle', formule: `5 000 / ${fmtInt(cad.maxM2)}`, valeur: arrondi((surf / cad.maxM2) * 100, 1), unite: '%' },
          { libelle: 'Nombre de parcelles mesurées ≥ 5 000 m²', formule: 'si 5 000 m² ≠ seuil demandé, non recalculable sans relire le cadastre', valeur: cad.seuil === surf ? cad.conformes : 'non recalculé (seuil ' + fmtInt(cad.seuil) + ' m²)', unite: '' },
        ],
        incertitudes: ['Une parcelle cadastrale n’est pas un terrain disponible : disponibilité, constructibilité et nature agricole ne sont pas mesurées.', 'La plus grande parcelle n’est pas nécessairement à vendre ni viabilisée.'],
      });
    }
    if (ret.dvfMedian != null) {
      out.push({
        id: 'S2', titre: `Repère de prix pour 5 000 m² [H] à ${ret.nom}`,
        declencheur: `DVF médian logements mesuré : ${fmtInt(ret.dvfMedian)} €/m² (${pluriel(ret.dvfVentes, 'vente')})`,
        hypotheses: [{ code: 'H1', texte: 'surface de 5 000 m²', valeur: '5 000 m²' }, { code: 'H2', texte: 'application du prix DVF logement comme repère, pas comme loyer entrepôt', valeur: 'repère' }],
        base: [{ libelle: 'DVF médian', valeur: ret.dvfMedian, unite: '€/m²', source: 'DVF files.data.gouv.fr (Maison/Appartement)', date }],
        calculs: [{ libelle: 'Valeur repère (H1 × DVF)', formule: `${fmtInt(ret.dvfMedian)} €/m² × 5 000 m²`, valeur: arrondi(ret.dvfMedian * 5000, 0), unite: '€' }],
        incertitudes: ['Le prix DVF porte sur les logements, pas sur le foncier d’activité ni les entrepôts : ce montant n’est pas un prix d’entrepôt.', 'Aucun loyer logistique n’est lu.'],
      });
    }
    if (acces?.ok && ret.centre) {
      const lignes = lieux.filter((l) => l.centre && l.code !== ret.code).map((l) => ({ nom: l.nom, km: l.accessKm, min: l.accessMin }));
      const mes = lignes.filter((l) => Number.isFinite(Number(l.min)));
      if (mes.length) {
        const minMax = Math.max(...mes.map((l) => l.min));
        out.push({
          id: 'S3', titre: `Délai routier +20 % [H] vers le pôle depuis ${ret.nom}`,
          declencheur: `matrice OSRM réelle : ${mes.map((l) => `${l.nom} ${fmtDec(l.min, 0)} min`).join(', ')}`,
          hypotheses: [{ code: 'H1', texte: 'congestion ou détour : +20 % de temps de trajet', valeur: '+20 %' }, { code: 'H2', texte: 'même pôle de destination', valeur: 'inchangé' }],
          base: mes.map((l) => ({ libelle: `Trajet ${ret.nom} → ${l.nom}`, valeur: `${fmtDec(l.min, 0)} min${l.km != null ? ` / ${fmtDec(l.km, 1)} km` : ''}`, source: 'OSRM public — matrice table (OpenStreetMap / OSRM, ODbL)', date })),
          calculs: mes.map((l) => ({ libelle: `Trajet ${l.nom} avec +20 % [H]`, formule: `${fmtDec(l.min, 0)} × 1,20`, valeur: fmtDec(l.min * 1.2, 0), unite: 'min' })),
          incertitudes: ['La matrice OSRM mesure centre à centre, sans stationnement ni manutention.', `Le pôle de destination (${ret.nom}) est un centre de commune, pas une parcelle ; pire trajet mesuré : ${fmtDec(minMax, 0)} min.`],
        });
      }
    }
  } else if (scenarioType === 'mna') {
    if (ret.dvfMedian != null) {
      out.push({
        id: 'S1', titre: `Décote de 10 % [H] sur la valeur DVF de ${ret.nom}`,
        declencheur: `DVF médian mesuré : ${fmtInt(ret.dvfMedian)} €/m²`,
        hypotheses: [{ code: 'H1', texte: 'décote de négociation de 10 %', valeur: '−10 %' }, { code: 'H2', texte: 'surface de référence 100 m²', valeur: '100 m²' }],
        base: [{ libelle: 'DVF médian', valeur: ret.dvfMedian, unite: '€/m²', source: 'DVF files.data.gouv.fr', date }],
        calculs: [
          { libelle: 'Prix décoté (H1)', formule: `${fmtInt(ret.dvfMedian)} × 0,90`, valeur: arrondi(ret.dvfMedian * 0.9, 0), unite: '€/m²' },
          { libelle: 'Valeur repère 100 m² [H]', formule: `${fmtInt(ret.dvfMedian * 0.9)} × 100`, valeur: arrondi(ret.dvfMedian * 0.9 * 100, 0), unite: '€' },
        ],
        incertitudes: ['DVF logement ≠ valeur de cession d’une PME ; aucun chiffre d’affaires ni EBITDA n’est lu.'],
      });
    }
    if (ret.pop != null && ret.dvfMedian != null) {
      out.push({
        id: 'S2', titre: `Prix DVF à 3 ans avec une hausse de 5 %/an [H] à ${ret.nom}`,
        declencheur: `DVF médian ${fmtInt(ret.dvfMedian)} €/m² et population ${fmtInt(ret.pop)} hab.`,
        hypotheses: [{ code: 'H1', texte: 'hausse annuelle des prix de 5 %', valeur: '+5 %/an' }],
        base: [{ libelle: 'DVF médian', valeur: ret.dvfMedian, unite: '€/m²', source: 'DVF files.data.gouv.fr', date }],
        calculs: [{ libelle: 'Prix projeté à 3 ans (H1)', formule: `${fmtInt(ret.dvfMedian)} × 1,05³`, valeur: arrondi(ret.dvfMedian * 1.05 ** 3, 0), unite: '€/m²' }],
        incertitudes: ['+5 %/an est une hypothèse de scénario, pas une prévision.'],
      });
    }
  } else {
    if (ret.dvfMedian != null) {
      out.push({
        id: 'S1', titre: `Prix DVF +5 %/an [H] à ${ret.nom}`,
        declencheur: `DVF médian mesuré ${fmtInt(ret.dvfMedian)} €/m²`,
        hypotheses: [{ code: 'H1', texte: 'hausse de 5 %/an', valeur: '+5 %/an' }],
        base: [{ libelle: 'DVF médian', valeur: ret.dvfMedian, unite: '€/m²', source: 'DVF files.data.gouv.fr', date }],
        calculs: [{ libelle: 'Prix projeté à 3 ans', formule: `${fmtInt(ret.dvfMedian)} × 1,05³`, valeur: arrondi(ret.dvfMedian * 1.05 ** 3, 0), unite: '€/m²' }],
        incertitudes: ['Hypothèse de travail, pas une prévision.'],
      });
    }
    if (ret.pop != null) {
      out.push({
        id: 'S2', titre: `Population +1 %/an [H] à ${ret.nom}`,
        declencheur: `population mesurée ${fmtInt(ret.pop)} hab.`,
        hypotheses: [{ code: 'H1', texte: 'croissance de 1 %/an', valeur: '+1 %/an' }],
        base: [{ libelle: 'Population', valeur: ret.pop, unite: 'hab.', source: sourcePop, date }],
        calculs: [{ libelle: 'Population projetée à 3 ans', formule: `${fmtInt(ret.pop)} × 1,01³`, valeur: arrondi(ret.pop * 1.01 ** 3, 0), unite: 'hab.' }],
        incertitudes: ['Hypothèse neutre de travail ; aucune projection INSEE n’est lue.'],
      });
    }
  }
  return out;
}

function pluriel(n, mot) {
  return Number.isFinite(Number(n)) ? `${fmtInt(n)} ${mot}${Number(n) > 1 ? 's' : ''}` : `${n ?? '?'} ${mot}${Number(n) > 1 ? 's' : ''}`;
}

/* ---------- Questions de repli, nées des chiffres mesurés ---------- */

function questionsRepli(agentId, ctx) {
  const ret = ctx.lieux.find((l) => l.retenue) || ctx.lieux[0] || null;
  const profil = ret ? ctx.iris?.byCode?.[String(ret.code)] : null;
  const q = [];
  const ajouter = (texte) => { if (texte && !q.includes(texte)) q.push(texte); };
  if (agentId === 'concurrence' && ret) {
    if (ret.concurrents != null) ajouter(`${ret.nom} : ${ret.concurrents} concurrent(s) NAF ${ctx.naf || '?'} pour ${ret.pop != null ? fmtInt(ret.pop) + ' hab.' : 'une population non mesurée'} — densité relative et zone saturée ?`);
    if (Array.isArray(ret.noms) && ret.noms.length) ajouter(`Quels concurrents nommés de ${ret.nom} sont des ouvertures récentes ?`);
    if (ret.concurrents === 0) ajouter(`Aucun concurrent NAF ${ctx.naf || '?'} compté dans ${ret.nom} : angle mort ou commune sans offre ?`);
  }
  if (agentId === 'economie' && ret) {
    if (ret.pop != null) ajouter(`Population ${fmtInt(ret.pop)} hab. à ${ret.nom} : que dit le profil IRIS (âge, revenus) ?`);
    if (profil?.revenuMedian != null) ajouter(`Revenu médian FiLoSoFi ${fmtInt(profil.revenuMedian)} € et taux de pauvreté ${fmtPct(profil.tauxPauvrete)} : quel pouvoir d’achat local ?`);
    else if (ctx.iris?.meta) ajouter(`Revenu médian non attaché à ${ret.nom} dans FiLoSoFi : quelle part de la population est couverte ?`);
  }
  if (agentId === 'sociologie' && ret) {
    if (profil?.age65 != null) ajouter(`Part des 65 ans et plus mesurée à ${fmtPct(profil.age65)} (IRIS) : quels usages et équipements pour cette population ?`);
    if (profil?.csp) ajouter(`CSP IRIS : retraités ${fmtPct(profil.csp[6])}, employés ${fmtPct(profil.csp[4])}, cadres ${fmtPct(profil.csp[2])} — quel profil de clientèle ?`);
    if (profil?.menages) ajouter(`Ménages ${fmtInt(profil.menages)} pour ${fmtInt(profil.population)} personnes : taille moyenne et vie de quartier ?`);
  }
  if (agentId === 'passeFutur' && ret) {
    const parAn = ctx.dvfAnnees?.byCode?.[String(ret.code)];
    if (parAn?.[2024]?.median != null && parAn?.[2025]?.median != null) ajouter(`DVF ${ret.nom} : ${fmtInt(parAn[2024].median)} €/m² en 2024 → ${fmtInt(parAn[2025].median)} €/m² en 2025 — quelle tendance ?`);
    ajouter(`Des permis, chantiers, ouvertures ou fermetures datés à ${ret.nom} figurent-ils dans les actualités lues ?`);
  }
  if (agentId === 'actualites' && ret) {
    ajouter(`Actualités datées sur ${ret.nom} le ${ctx.consult} : ${ctx.actualites?.ok ? `${ctx.actualites.articles?.length || 0} article(s) lus via ${ctx.actualites.source}` : `aucune source n’a répondu (${ctx.actualites?.reason || 'échec'})`} — quels faits actuels ?`);
  }
  if (agentId === 'terrain' && ret) {
    if (ctx.acces?.ok) {
      const m = ctx.lieux.filter((l) => l.code !== ret.code && l.accessMin != null).map((l) => `${l.nom} ${fmtDec(l.accessMin, 0)} min`);
      if (m.length) ajouter(`Temps routier OSRM depuis ${ret.nom} : ${m.join(', ')} — quel éloignement réel ?`);
    }
    if (ret.riskEvenements != null) ajouter(`Géorisques à ${ret.nom} : ${ret.riskEvenements} événement(s) sur ${ret.riskCellules} cellule(s) — contrainte physique ?`);
    if (ret.cadastre?.maxM2 != null) ajouter(`Parcellaire de ${ret.nom} : maximum ${fmtInt(ret.cadastre.maxM2)} m² — surface suffisante ?`);
    if (ret.plu?.zone) ajouter(`Zone PLU/GPU au chef-lieu de ${ret.nom} : ${ret.plu.zone} — quel usage autorisé ?`);
  }
  if (agentId === 'simulation' && ret) {
    if (ret.pop != null) ajouter(`Avec ${fmtInt(ret.pop)} hab. et ${ret.concurrents ?? '?'} concurrent(s) mesurés, quel scénario « concurrent à 300 m » et quel scénario « loyers +10 % » chiffrer ?`);
    const sc = ctx.scenarios || [];
    if (sc.length) ajouter(`${sc.length} scénario(s) calculés sur les chiffres réels : quelles hypothèses et incertitudes écrire ?`);
  }
  if (agentId === 'sante' && ret) {
    if (ret.generalistes != null) ajouter(`Généralistes RPPS à ${ret.nom} : ${fmtInt(ret.generalistes)} (${fmtDec(ret.densite, 1)} /100 000 hab.) — l’offre est-elle sous tension ?`);
    if (profil?.age65 != null) ajouter(`Part des 65+ ${fmtPct(profil.age65)} : la demande de soins suit-elle ?`);
  }
  if (!q.length) q.push(`Aucun chiffre mesuré pour ${AGENTS_PAR_ID[agentId]?.nom || agentId} sur ce dossier : mesurer avant de conclure.`);
  return q.slice(0, 3);
}

function confrontationsRegles(agentId, ctx) {
  const rows = ctx.rapprochement || [];
  const ret = ctx.lieux.find((l) => l.retenue) || ctx.lieux[0] || null;
  const des = rows.filter((r) => r.verdict === 'desaccord');
  const peri = rows.filter((r) => r.verdict === 'perimetres_differents');
  const indispo = rows.filter((r) => r.verdict === 'source_indisponible');
  if (agentId === 'simulation') {
    const n = (ctx.scenarios || []).length;
    return n ? `Scénarios calculés sur les chiffres réels : ${ctx.scenarios.map((s) => `${s.id} « ${s.titre} »`).join(' ; ')} — hypothèses et incertitudes écrites.` : 'Aucun scénario chiffrable : chiffres de base insuffisants, rien n’est inventé.';
  }
  if (agentId === 'actualites') {
    if (!ctx.actualites?.ok) return `Échec des sources web : ${ctx.actualites?.reason || 'aucune source'} — aucune actualité n’est affirmée.`;
    return `${ctx.actualites.articles?.length || 0} article(s) daté(s) lus le ${ctx.actualites.readAt?.slice(0, 10)} via ${ctx.actualites.source}${ctx.actualites.tried?.some((t) => !t.ok) ? ` ; échec partiel : ${ctx.actualites.tried.filter((t) => !t.ok).map((t) => `${t.source} (${t.reason})`).join(', ')}` : ''}.`;
  }
  if (agentId === 'passeFutur') {
    const n = (ctx.projets || []).length;
    return n ? `${n} fait(s) daté(s) de projet/permis/ouverture/fermeture trouvé(s) dans les actualités lues ; DVF par année confronté.` : `Aucun fait daté de projet ou permis dans les actualités lues le ${ctx.actualites?.readAt?.slice(0, 10) || ctx.consult} : non mesuré, pas d’invention.`;
  }
  if (des.length) return `Désaccord(s) entre sources relevé(s) : ${des.map((r) => `${r.lieu} — ${r.indicateur} (${fmtDec(r.ecartPct, 1)} %)`).join(' ; ')}.`;
  if (peri.length) return `Chiffres lus avec des périmètres différents : ${peri.map((r) => `${r.lieu} — ${r.indicateur}`).join(' ; ')} (les deux valeurs restent montrées).`;
  if (indispo.length) return `Source(s) en échec montrée(s) : ${indispo.map((r) => r.indicateur).join(' ; ')}.`;
  if (ret) return `Mesures de ${ret.nom} cohérentes avec les autres sources ; les limites restent écrites.`;
  return 'Confrontation sans chiffre mesuré : limite dite.';
}

/* ---------- Prompt modèle (petits appels JSON) ---------- */

function etatCompact(ctx) {
  return {
    question: String(ctx.question || '').slice(0, 300),
    scenario: ctx.scenario, naf: ctx.naf || null, dept: ctx.dept, deptLabel: ctx.deptLabel,
    communes: ctx.lieux.map((l) => ({
      nom: l.nom, retenue: Boolean(l.retenue), pop: l.pop, concurrents: l.concurrents, noms: (l.noms || []).length,
      dvfMedian: l.dvfMedian, dvfVentes: l.dvfVentes,
      age65: ctx.iris?.byCode?.[String(l.code)]?.age65 ?? null,
      age75: ctx.iris?.byCode?.[String(l.code)]?.age75 ?? null,
      revenuMedian: ctx.iris?.byCode?.[String(l.code)]?.revenuMedian ?? null,
      generalistes: l.generalistes ?? null, densite: l.densite ?? null,
      risque: l.riskEvenements ?? null, cadastreMax: l.cadastre?.maxM2 ?? null,
    })),
    agentsActifs: ctx.agents.map((a) => ({ id: a.id, nom: a.nom, mission: a.mission, outils: a.outils })),
  };
}

async function appelModele(callModel, { system, user, maxTokens = 650, timeoutMs = 12000 }) {
  if (typeof callModel !== 'function') return { ok: false, error: 'aucun modèle branché pour cette invocation' };
  let lastError = null;
  for (let essai = 0; essai < 2; essai++) {
    try {
      const res = await callModel({ system, user, maxTokens: essai === 0 ? maxTokens : Math.min(maxTokens, 700), timeoutMs: essai === 0 ? timeoutMs : Math.min(timeoutMs, 14000) });
      if (res?.ok) return { ok: true, text: String(res.text || ''), model: res.model || null, provider: res.provider || null, json: parseJsonModele(res.text), essais: essai + 1 };
      lastError = String(res?.error || 'échec du modèle').slice(0, 160);
    } catch (error) {
      lastError = String(error?.message || error).slice(0, 160);
    }
    if (!/timeout|aborted|délai|temporar|429|502|503|504/i.test(lastError || '')) break;
  }
  return { ok: false, error: `${lastError || 'échec du modèle'} (2 essais)` };
}

const SYSTEM_TOUR1 = [
  'Tu coordonnes une équipe d’agents d’étude de terrain pour ATLAS.',
  'Chaque agent reçoit les résultats du premier tour (chiffres réels fournis en JSON). Pour CHAQUE agent actif, écris UNE seule question COURTE (100 caractères maximum) qui naît UNIQUEMENT des chiffres fournis — jamais une liste générique — et choisis 1 outil utile parmi ceux listés pour l’agent.',
  'N’invente aucun chiffre, aucune source, aucune URL. Tu ne calcules rien : les mesures sont faites par les outils.',
  'Réponds uniquement par un JSON COMPACT sur une seule ligne, sans texte avant ni après : {"agents":{"<id>":{"questions":["..."],"outils":["..."]}}}.',
].join('\n');

const SYSTEM_TOUR2 = [
  'Tu confrontes les résultats du tour 1 de l’équipe d’agents ATLAS.',
  'À partir des seuls résultats fournis, écris pour chaque agent actif UNE phrase courte de confrontation (160 caractères maximum : accords, désaccords entre sources, manques), puis 0 à 1 nouvelle question courte née de ces résultats et les agents à activer (parmi "sante" seulement, ou vide).',
  'N’invente aucun chiffre, aucune source, aucune URL. Réponds uniquement par un JSON COMPACT valide, sans texte avant ni après : {"confrontations":{"<id>":"..."},"questions":{"<id>":["..."]},"activer":["..."]}.',
].join('\n');

/* ---------- Exécution de l'équipe ---------- */

export async function executerEquipeAgents(options = {}) {
  const { question, scenario, dept, deptLabel = null, naf = null, dossier, carte, env, requestUrl, fetchImpl = (...a) => fetch(...a), callModel = null, precedent = null, relance = false, maxNet = MAX_NET, sharedCache = null } = options;
  const consult = dossier?.consult || todayIso();
  const reader = createAgentReader({ env, requestUrl, fetchImpl, maxNet, sharedCache });
  const lieux = construireLieux(dossier);
  const retenue = lieux.find((l) => l.retenue) || lieux[0] || null;
  const modelLog = { calls: 0, ok: 0, provider: null, model: null, errors: [], disponibles: false };
  const echecsEquipe = [];

  const ctx = {
    question, scenario, dept, deptLabel, naf, consult, lieux, retenue, dossierSourceConcurrents: dossier?.sourceConcurrents || null,
    iris: { byCode: {}, meta: null, errors: [] },
    dvfAnnees: { byCode: {}, years: [], errors: [] },
    inseeSeries: { byCode: {}, meta: null, errors: [] },
    zonageArs: { byCode: {}, meta: null, errors: [] },
    decoupage: { byCode: {}, meta: null, errors: [] },
    actualites: null, recherchesAgent: [], bodacc: null, projets: [], acces: null, scenarios: [], rapprochement: [],
    agents: [], modelLog, descentePresse: null,
  };

  const actifs = ['concurrence', 'economie', 'sociologie', 'passeFutur', 'actualites', 'terrain', 'simulation'];
  if (scenario === 'sante') actifs.push('sante');
  ctx.agents = actifs.map((id) => ({ ...AGENTS_PAR_ID[id], questions: [], outilsChoisis: [], mesures: [], echecs: [], tour2: null }));

  // 1) Profils IRIS et DVF par année : lus avant le tour 1 pour que les questions naissent des chiffres.
  const codes = lieux.map((l) => String(l.code)).filter(Boolean);
  // Profils partagés : la lecture est imputée à Économie (demandeuse), les autres agents la réutilisent.
  reader.setAgent('economie');
  if (codes.length) {
    if (precedent?.iris?.byCode && codes.some((c) => precedent.iris.byCode[c])) {
      ctx.iris = { ...precedent.iris, dont: 'repris du dossier précédent' };
    } else {
      ctx.iris = await chargerIris(reader, dept, lieux.map((l) => ({ code: l.code, nom: l.nom })));
      if (ctx.iris.errors.length) echecsEquipe.push(...ctx.iris.errors.map((e) => `IRIS : ${e}`));
    }
    if (precedent?.dvfAnnees?.byCode && codes.some((c) => precedent.dvfAnnees.byCode[c])) {
      ctx.dvfAnnees = { ...precedent.dvfAnnees, dont: 'repris du dossier précédent' };
    } else if (['implantation', 'logistique', 'mna', 'prospection'].includes(scenario)) {
      ctx.dvfAnnees = await chargerDvfAnnees(reader, dept, codes);
      if (ctx.dvfAnnees.errors.length) echecsEquipe.push(...ctx.dvfAnnees.errors.map((e) => `DVF : ${e}`));
    }
    if (precedent?.inseeSeries?.byCode && codes.some((c) => precedent.inseeSeries.byCode[c])) {
      ctx.inseeSeries = { ...precedent.inseeSeries, dont: 'repris du dossier précédent' };
    } else {
      ctx.inseeSeries = await chargerSeriesInsee(reader, dept, codes);
      if (ctx.inseeSeries.errors.length) echecsEquipe.push(...ctx.inseeSeries.errors.map((e) => `Séries INSEE : ${e}`));
    }
  }
  reader.setAgent(null);

  // 2) Tour 1 : le modèle génère les questions de chaque agent à partir des chiffres.
  const tour1 = await appelModele(callModel, { system: SYSTEM_TOUR1, user: JSON.stringify(etatCompact(ctx)), maxTokens: 900, timeoutMs: 16000 });
  modelLog.calls += 1;
  if (tour1.ok) {
    modelLog.ok += 1; modelLog.provider = tour1.provider; modelLog.model = tour1.model; modelLog.disponibles = true;
    if (!tour1.json) modelLog.errors.push(`réponse du modèle illisible en JSON (repli sur les questions dérivées des chiffres) — reçu : ${extraitBrut(tour1.text)}`);
    else if (tour1.json.partiel) modelLog.errors.push(`sortie du modèle coupée en plein JSON au tour 1 : questions déjà écrites récupérées (${extraitBrut(tour1.text)})`);
  } else {
    modelLog.errors.push(tour1.error);
  }
  for (const agent of ctx.agents) {
    const fromModel = tour1.json?.agents?.[agent.id];
    const qModel = Array.isArray(fromModel?.questions) ? fromModel.questions.filter((x) => typeof x === 'string' && x.trim()).slice(0, 3).map((x) => x.trim().slice(0, 240)) : [];
    agent.questions = qModel.length ? qModel : questionsRepli(agent.id, ctx);
    agent.questionsSource = qModel.length ? 'modèle (tour 1)' : 'règle dérivée des chiffres (modèle indisponible ou muet)';
    const oModel = Array.isArray(fromModel?.outils) ? fromModel.outils.filter((x) => agent.outils.includes(x)) : [];
    agent.outilsChoisis = oModel;
  }

  // 3) Mesures du tour 1, les agents se transmettent leurs résultats.
  const agentParId = Object.fromEntries(ctx.agents.map((a) => [a.id, a]));
  const mesure = (id, libelle, valeur, source, date, extra = {}) => {
    const a = agentParId[id];
    if (a && valeur !== null && valeur !== undefined) a.mesures.push({ libelle, valeur, source, date, ...extra });
  };
  const echecAgent = (id, texte) => {
    const a = agentParId[id];
    if (a && texte) a.echecs.push(texte);
  };
  const ajouterFiltre = (id) => {
    const a = agentParId[id];
    if (a && a.mesures.length === 0) a.mesures.push({ libelle: 'Aucune mesure propre', valeur: 'dossier métier lu', source: 'dossier métier ATLAS', date: consult });
  };

  // Concurrence : chiffres du dossier (déjà mesurés) + ouverture récente via DVF/actualités.
  if (agentParId.concurrence) {
    for (const l of lieux) {
      if (l.concurrents != null) mesure('concurrence', `Concurrents NAF ${naf || '?'} — ${l.nom}`, `${l.concurrents} établissement(s)${l.noms?.length ? ` (${l.noms.length} nom(s) listé(s))` : ''}`, dossier?.sourceConcurrents || 'API Recherche d’Entreprises / cache local', consult);
    }
    ajouterFiltre('concurrence');
  }

  // Économie et démographie : population + IRIS (âge, revenus, ménages).
  if (agentParId.economie) {
    for (const l of lieux) {
      const p = ctx.iris.byCode[String(l.code)];
      if (l.pop != null) mesure('economie', `Population — ${l.nom}`, `${fmtInt(l.pop)} hab.`, 'INSEE RP via geo.api.gouv.fr', consult);
      if (p) {
        if (p.age65 != null) mesure('economie', `Part des 65 ans et plus — ${l.nom}`, fmtPct(p.age65), 'INSEE RP 2022 (IRIS)', ctx.iris.meta?.referentiel || '2026-12-15');
        if (p.age75 != null) mesure('economie', `Part des 75 ans et plus — ${l.nom}`, fmtPct(p.age75), 'INSEE RP 2022 (IRIS)', ctx.iris.meta?.referentiel || '2026-12-15');
        if (p.revenuMedian != null) mesure('economie', `Revenu médian (moyenne pondérée des IRIS) — ${l.nom}`, `${fmtInt(p.revenuMedian)} €/an`, 'INSEE FiLoSoFi 2021 (IRIS)', '2021');
        if (p.tauxPauvrete != null) mesure('economie', `Taux de pauvreté — ${l.nom}`, fmtPct(p.tauxPauvrete), 'INSEE FiLoSoFi 2021 (IRIS)', '2021');
      }
      const parAn = ctx.dvfAnnees.byCode[String(l.code)];
      if (parAn?.[2024]?.median != null) mesure('economie', `Prix DVF médian 2024 — ${l.nom}`, `${fmtInt(parAn[2024].median)} €/m² (${parAn[2024].ventes} ventes)`, 'DVF files.data.gouv.fr', '2024');
      if (parAn?.[2025]?.median != null) mesure('economie', `Prix DVF médian 2025 — ${l.nom}`, `${fmtInt(parAn[2025].median)} €/m² (${parAn[2025].ventes} ventes)`, 'DVF files.data.gouv.fr', '2025');
      if (l.dvfMedian != null && !parAn) mesure('economie', `Prix DVF médian — ${l.nom}`, `${fmtInt(l.dvfMedian)} €/m² (${pluriel(l.dvfVentes, 'vente')})`, 'DVF files.data.gouv.fr 2024-2025', consult);
      const sx = ctx.inseeSeries.byCode[String(l.code)];
      if (sx?.pop) {
        const annees = Object.keys(sx.pop).map(Number).sort((a, b) => a - b);
        if (annees.length >= 2) {
          const a0 = annees[0], a1 = annees[annees.length - 1];
          const pct = sx.pop[a0] ? ((sx.pop[a1] - sx.pop[a0]) / sx.pop[a0]) * 100 : null;
          mesure('economie', `Population ${a0}→${a1} — ${l.nom}`, `${fmtInt(sx.pop[a0])} → ${fmtInt(sx.pop[a1])} hab.${pct != null ? ` (${fmtDec(pct, 1)} %)` : ''}`, 'INSEE — séries historiques PMUN (API Melodi)', `${a0}-${a1}`);
        }
      }
      if (sx?.rev) {
        const annees = Object.keys(sx.rev).map(Number).sort((a, b) => a - b);
        if (annees.length >= 2) {
          const a0 = annees[0], a1 = annees[annees.length - 1];
          const pct = sx.rev[a0] ? ((sx.rev[a1] - sx.rev[a0]) / sx.rev[a0]) * 100 : null;
          mesure('economie', `Niveau de vie médian ${a0}→${a1} — ${l.nom}`, `${fmtInt(sx.rev[a0])} → ${fmtInt(sx.rev[a1])} €/an${pct != null ? ` (${fmtDec(pct, 1)} %)` : ''}`, 'INSEE FiLoSoFi base communale (niveau de vie médian)', `${a0}-${a1}`);
        }
      }
    }
    if (ctx.iris.errors.length) echecAgent('economie', `IRIS : ${ctx.iris.errors.join(' ; ')}`);
    if (!ctx.iris.meta) echecAgent('economie', 'Profils IRIS (âge, revenus) non lus : référentiel indisponible pour ce département.');
    ajouterFiltre('economie');
  }

  // Sociologie et usages : CSP, ménages, familles, équipements de santé lus dans le dossier.
  if (agentParId.sociologie) {
    const libelles = ['agriculteurs', 'artisans/comm. entrep.', 'cadres', 'prof. intermédiaires', 'employés', 'ouvriers', 'retraités', 'autres'];
    for (const l of lieux) {
      const p = ctx.iris.byCode[String(l.code)];
      if (p?.csp) {
        const top = p.csp.map((v, i) => ({ v: v || 0, i })).sort((a, b) => b.v - a.v).slice(0, 3).map((x) => `${libelles[x.i]} ${fmtPct(x.v)}`).join(', ');
        mesure('sociologie', `CSP dominantes — ${l.nom}`, top, 'INSEE RP 2022 (IRIS)', ctx.iris.meta?.referentiel || '2026-12-15');
      }
      if (p?.menages) mesure('sociologie', `Ménages / taille moyenne — ${l.nom}`, `${fmtInt(p.menages)} ménages · ${fmtDec(p.population / p.menages, 2)} pers./ménage`, 'INSEE RP 2022 (IRIS)', ctx.iris.meta?.referentiel || '2026-12-15');
      if (l.finessEtablissements != null) mesure('sociologie', `Établissements FINESS — ${l.nom}`, fmtInt(l.finessEtablissements), 'FINESS / data.gouv.fr (open-finess)', dossier?.finessMillesime || consult);
      if (l.centres != null) mesure('sociologie', `Centres de santé (dont généralistes) — ${l.nom}`, `${l.centres} (${l.centresGeneralistes})`, 'CNAM / data.gouv.fr', consult);
    }
    if (!lieux.some((l) => ctx.iris.byCode[String(l.code)]?.csp)) echecAgent('sociologie', 'Profils IRIS (CSP, ménages) absents pour ces communes : usages non mesurés.');
    ajouterFiltre('sociologie');
  }

  // Actualités et Internet : recherche web et presse en direct, datée, URL citée, À CHAQUE TOUR.
  // Exception : une relance qui ne change qu'un seuil (« et avec 3 concurrents max ? ») recalcule
  // sans réseau et reprend l'actualité du tour précédent ; toute autre relance relance les sources.
  // Réserve le budget des appels OSRM (un appel table par lot de 8 destinations) avant les recherches web :
  // la matrice routière demandée est mesurée d'abord, puis le budget restant va aux actualités.
  const lotsOsrmReserves = (() => {
    if (!retenue || scenario === 'sante' || relance || !agentParId.terrain) return 0;
    const avecCentre = lieux.filter((l) => l.centre);
    if (avecCentre.length <= 1) return 0;
    const dests = avecCentre.filter((l) => String(l.code) !== String(retenue.code)).length;
    return Math.ceil(dests / 8);
  })();
  // Réserve aussi 1 sous-requête pour le BODACC officiel : les recherches web ne peuvent pas
  // consommer ce dernier appel ; il est libéré juste avant le BODACC.
  reader.setReserve(lotsOsrmReserves + 1);
  // Cache par lieu et par jour : une relance le même jour reprend l'actualité, les recherches par
  // métier, le BODACC et la descente du tour précédent sans aucun appel réseau (même si la question change).
  const repriseJour = Boolean(relance && precedent?.actualites && String(precedent.actualites.readAt || '').slice(0, 10) === todayIso());
  const repriseCriteres = repriseJour || Boolean(relance && precedent?.actualites && (() => {
    const q = String(question || '').toLowerCase();
    if (/actualit|projet|chantier|permis|ouverture|fermeture|annonce|travaux|presse|web|nouveau|r[ée]cent|investissement|immobilier|sociolog|sant[ée]|march[ée]/.test(q)) return false;
    return /\b(concurrent|concurrents|habitant|habitants|population|minute|minutes|seuil|plafond|max|maximum|minimum|moins de|plus de|dvf|prix|m2|m²|surface|seulement|juste|crit[eè]re)\b/.test(q);
  })());
  if (retenue && repriseCriteres) {
    ctx.actualites = { ...precedent.actualites, repris: repriseJour ? `relance : actualité, recherches et BODACC du tour précédent repris sans réseau (cache lieu/jour ${todayIso()})` : 'relance de seuil : actualité du tour précédent reprise sans réseau' };
    ctx.recherchesAgent = precedent.recherchesAgent || [];
    ctx.bodacc = precedent.bodacc || null;
    ctx.decoupage = precedent.decoupage || ctx.decoupage;
    ctx.descentePresse = precedent.descentePresse || null;
    reader.journaliser?.({ source: 'cache lieu/jour (tour précédent)', agent: 'actualites', appels: 0, cache: 'dossier précédent du même jour', ms: 0, ok: true });
    const deptCourt = String(deptLabel || '').replace(/\(\d+[A-Z0-9]*\)/gi, '').replace(/\s+/g, ' ').trim();
    ctx.actualitesDept = deptCourt;
  } else if (retenue && (agentParId.actualites || agentParId.passeFutur)) {
    const mots = MOTS_ACTUS[scenario] || 'actualité';
    const deptCourt = String(deptLabel || '').replace(/\(\d+[A-Z0-9]*\)/gi, '').replace(/\s+/g, ' ').trim();
    const qLocal = deptCourt ? `${retenue.nom} ${deptCourt}` : retenue.nom;
    ctx.actualites = await rechercherActualites(reader, qLocal, `${retenue.nom} ${mots}`, { dept, commune: retenue.nom, agent: 'actualites' });
    ctx.actualitesDept = deptCourt;
    // Descente presse : commune → canton (COG INSEE 2026) → arrondissement → département.
    // Chaque niveau est une requête nommée, datée et sourcée ; on s'arrête au premier qui trouve.
    // La source de découpage est l'agrégat statique COG 2026 (canton ou pseudo-canton ville, arrondissement).
    {
      const arts = ctx.actualites?.articles || [];
      const cible = norm(retenue.nom);
      const mentionneCommune = arts.some((a) => norm(`${a.title || ''} ${a.domain || ''}`).includes(cible));
      const essaiCommune = { query: qLocal, ok: !!ctx.actualites?.ok, articles: arts.length, source: ctx.actualites?.source || null, tried: ctx.actualites?.tried || [], cache: ctx.actualites?.cache || null, luLe: ctx.actualites?.readAt?.slice(0, 10) || todayIso(), urls: arts.slice(0, 3).map((a) => ({ titre: a.title, date: a.publishedAt?.slice(0, 10) || null, url: a.url })) };
      if (deptCourt && (!ctx.actualites?.ok || !arts.length || !mentionneCommune)) {
        if (!ctx.decoupage?.meta) {
          reader.setAgent('actualites');
          const dec = await chargerDecoupage(reader, dept);
          if (dec.byCode && Object.keys(dec.byCode).length) ctx.decoupage = dec;
          else echecsEquipe.push(...dec.errors.map((e) => `Découpage COG : ${e}`));
          reader.setAgent(null);
        }
        const entry = ctx.decoupage?.byCode?.[String(retenue.code)] || Object.values(ctx.decoupage?.byCode || {}).find((x) => x && norm(x.cn || '') === cible) || null;
        const traces = [{ niveau: 'commune', territoire: retenue.nom, code: String(retenue.code || ''), requete: qLocal, ok: essaiCommune.ok, articles: essaiCommune.articles, source: essaiCommune.source, luLe: essaiCommune.luLe, urls: essaiCommune.urls, statut: mentionneCommune ? 'article propre' : (arts.length ? 'aucun article ne cite la commune' : 'aucun article') }];
        const qDept = `${deptCourt} actualité locale`;
        const niveaux = [];
        if (entry?.cn) {
          if (norm(entry.cn) === cible) traces.push({ niveau: 'canton', territoire: entry.cn, code: entry.c, requete: null, statut: 'non applicable', raison: `pseudo-canton ville « ${entry.cn} » homonyme de la commune (COG 2026, TYPECT V) : aucun territoire de presse distinct` });
          else niveaux.push({ niveau: 'canton', nom: entry.cn, code: entry.c, requete: `${entry.cn} ${deptCourt} actualité locale` });
        } else traces.push({ niveau: 'canton', territoire: null, requete: null, statut: 'non applicable', raison: 'canton absent du COG INSEE 2026 pour cette commune' });
        if (entry?.an) niveaux.push({ niveau: 'arrondissement', nom: entry.an, code: entry.a, requete: `${entry.an} ${deptCourt} actualité locale` });
        else traces.push({ niveau: 'arrondissement', territoire: null, requete: null, statut: 'non applicable', raison: `aucun arrondissement dans le COG INSEE 2026 pour le département ${dept} (Mayotte n’en a pas)` });
        niveaux.push({ niveau: 'departement', nom: deptCourt, code: dept, requete: qDept });
        let trouve = null;
        let derniere = null;
        for (const lvl of niveaux) {
          if (!reader.canUse(1)) {
            traces.push({ niveau: lvl.niveau, territoire: lvl.nom, code: lvl.code, requete: lvl.requete, ok: false, articles: 0, statut: 'non tenté', raison: 'quota de sous-requêtes de l’invocation atteint (aucun appel réseau envoyé)' });
            break;
          }
          const res = await rechercherActualites(reader, lvl.requete, null, { light: true, dept, commune: null, agent: 'actualites', maxSources: 2 });
          derniere = res;
          const nb = res?.ok ? (res.articles?.length || 0) : 0;
          traces.push({ niveau: lvl.niveau, territoire: lvl.nom, code: lvl.code, requete: lvl.requete, ok: !!res?.ok, articles: nb, source: res?.source || null, luLe: res?.readAt?.slice(0, 10) || todayIso(), urls: (res?.articles || []).slice(0, 3).map((a) => ({ titre: a.title, date: a.publishedAt?.slice(0, 10) || null, url: a.url })), cache: res?.cache?.stockage || null, statut: nb ? 'article trouvé' : (res?.ok ? 'aucun article' : `échec${res?.reason ? ` (${String(res.reason).slice(0, 80)})` : ''}`) });
          if (nb) { trouve = { res, lvl }; break; }
        }
        const libNiveau = { commune: 'commune', canton: 'canton', arrondissement: 'arrondissement', departement: 'département' };
        const descTxt = traces.map((t) => {
          const lib = libNiveau[t.niveau] || t.niveau;
          if (t.statut === 'non applicable') return `${lib} : non applicable — ${t.raison}`;
          if (t.statut === 'non tenté') return `${lib} ${t.territoire || ''} : non tenté — ${t.raison}`;
          const urls = (t.urls || []).map((u) => `${u.date || 'date non fournie'} ${u.url}`).join(' ; ');
          return `${lib} « ${t.requete} » : ${t.statut} (${t.articles} article(s)${t.source ? `, ${t.source}` : ''}${t.luLe ? `, lu le ${t.luLe}` : ''}${t.cache ? `, cache ${t.cache}` : ''}${urls ? ` — ${urls}` : ''})`;
        }).join(' → ');
        const entete = `Aucune presse propre à ${retenue.nom}${!essaiCommune.ok ? ` (requête communale « ${qLocal} » en échec)` : mentionneCommune ? '' : ` (requête communale « ${qLocal} » : ${arts.length} article(s), aucun ne cite ${retenue.nom})`}. Descente sur le découpage INSEE COG 2026 : ${descTxt}.${trouve ? ` Trouvé au niveau ${trouve.lvl.niveau} (${trouve.lvl.nom}) : ${trouve.res.articles.slice(0, 3).map((a) => `${a.publishedAt?.slice(0, 10) || 'date non fournie'} ${a.url}`).join(' ; ')}.` : ' Aucun article trouvé à aucun niveau testé ; aucun fait n’est affirmé.'}`;
        ctx.descentePresse = { traces, niveauTrouve: trouve?.lvl?.niveau || null, territoireTrouve: trouve?.lvl?.nom || null, sourceDecoupage: ctx.decoupage?.meta || null, texte: entete };
        if (trouve) {
          ctx.actualites = { ...trouve.res, niveau: trouve.lvl.niveau, requeteCommune: qLocal, requeteDepartement: qDept, essaiCommune, descendu: entete, niveaux: traces, descente: ctx.descentePresse };
        } else {
          ctx.actualites = { ...(ctx.actualites || derniere), niveau: 'commune', requeteCommune: qLocal, requeteDepartement: qDept, essaiCommune, descendu: entete, niveaux: traces, descente: ctx.descentePresse };
        }
      } else {
        ctx.actualites = { ...ctx.actualites, niveau: 'commune', requeteCommune: qLocal, essaiCommune };
      }
    }
    // Recherches web ciblées par métier d'agent : relancées à chaque tour, budget borné.
    ctx.recherchesAgent = [];
    {
      const prio = ctx.agents.some((a) => a.id === 'sante') ? ['sante', 'passeFutur'] : ['concurrence', 'passeFutur'];
      const cibles = prio.filter((id) => ctx.agents.some((a) => a.id === id));
      const aFaire = cibles.slice(0, Math.max(0, Math.min(cibles.length, reader.remaining)));
      for (const id of aFaire) {
        if (ctx.recherchesAgent.length) await new Promise((r) => setTimeout(r, 350));
        ctx.recherchesAgent.push(await rechercherMetier(reader, {
          agent: id, agentNom: AGENTS_PAR_ID[id].nom, dept, commune: retenue.nom,
          requete: `${retenue.nom}${deptCourt ? ` ${deptCourt}` : ''} ${MOTS_METIER[id]}`.slice(0, 180),
        }));
      }
    }
    // BODACC : annonces commerciales officielles datées (créations, ventes, radiations) sur la commune retenue.
    reader.setReserve(lotsOsrmReserves);
    ctx.bodacc = await rechercherBodacc(reader, { commune: retenue.nom, dept });
    if (agentParId.actualites) {
      const a = ctx.actualites;
      if (a.ok) {
        mesure('actualites', `Recherche web « ${a.query} »`, `${a.articles.length} article(s) daté(s) lu(s)`, `${a.source} (web en direct)`, a.readAt?.slice(0, 10));
        for (const art of a.articles.slice(0, 3)) mesure('actualites', `Article — ${art.title.slice(0, 90)}`, `${art.publishedAt ? art.publishedAt.slice(0, 10) : 'date non fournie'} · ${art.domain || 'domaine ?'}`, art.url, art.publishedAt?.slice(0, 10) || a.readAt?.slice(0, 10), { url: art.url });
        const failed = (a.tried || []).filter((t) => !t.ok);
        if (failed.length) echecAgent('actualites', `Source(s) en échec : ${failed.map((t) => `${t.source} (${t.reason})`).join(' ; ')}`);
      } else {
        echecAgent('actualites', `Aucune source web n’a répondu : ${a.reason || 'échec'} [${(a.tried || []).map((t) => `${t.source}: ${t.code || 'ECHEC'}`).join(' ; ')}]`);
        mesure('actualites', 'Recherche web', 'échec des sources', 'Google News RSS, Bing News RSS, ICI, GDELT', a.readAt?.slice(0, 10));
      }
      for (const r of ctx.recherchesAgent || []) {
        if (r.ok) {
          if (r.articles.length) {
            for (const art of r.articles.slice(0, 2)) mesure('actualites', `Recherche « ${r.requete} » (${r.agentNom}) — ${art.title.slice(0, 70)}`, `${art.publishedAt ? art.publishedAt.slice(0, 10) : 'date non fournie'} · ${art.domain || '?'}`, `${r.source} · ${art.url}`, art.publishedAt?.slice(0, 10) || r.readAt?.slice(0, 10), { url: art.url });
            const failed = (r.tried || []).filter((t) => !t.ok);
            if (failed.length) echecAgent('actualites', `Recherche « ${r.requete} » : source(s) en échec — ${failed.map((t) => `${t.source} (${t.code || 'ECHEC'})`).join(' ; ')}`);
          } else mesure('actualites', `Recherche « ${r.requete} » (${r.agentNom})`, '0 article daté', r.source || 'flux', r.readAt?.slice(0, 10));
        } else {
          echecAgent('actualites', `Recherche par métier « ${r.requete} » en échec : ${r.echec}`);
          mesure('actualites', `Recherche « ${r.requete} » (${r.agentNom})`, `échec${r.code ? ` [${r.code}]` : ''}`, r.source || 'sources web', r.readAt?.slice(0, 10));
        }
      }
      if (ctx.bodacc?.ok) {
        mesure('actualites', `BODACC officiel — ${retenue.nom}`, `${ctx.bodacc.faits.length} annonce(s) depuis 2025`, ctx.bodacc.source, ctx.bodacc.readAt?.slice(0, 10));
        for (const f of ctx.bodacc.faits.slice(0, 3)) mesure('actualites', `BODACC — ${f.type} : ${String(f.commercant || '?').slice(0, 70)}`, `${f.date || 'date ?'}${f.dateEffet ? ` (effet ${f.dateEffet})` : ''} · ${f.detail || ''}`, f.url || ctx.bodacc.source, f.date || ctx.bodacc.readAt?.slice(0, 10), { url: f.url });
      } else if (ctx.bodacc) {
        echecAgent('actualites', `BODACC indisponible : ${ctx.bodacc.echec || 'échec'} [${ctx.bodacc.code || 'ECHEC'}]`);
        mesure('actualites', `BODACC officiel — ${retenue.nom}`, `échec [${ctx.bodacc.code || 'ECHEC'}]`, ctx.bodacc.source, ctx.bodacc.readAt?.slice(0, 10));
      }
    }
    // Passe-futur : projets, permis, chantiers, ouvertures, fermetures dans les actualités et les recherches par métier.
    const motsProjets = /permis|projet|chantier|ouverture|fermeture|travaux|zac|renovation|rénovation|subvention|construction|implantation|recrutement|licenciement|extension|demolition|démolition/i;
    const tousArticles = [];
    for (const a of ctx.actualites?.articles || []) tousArticles.push({ ...a, agent: 'actualites', requete: ctx.actualites.query, source: a.luePar || ctx.actualites.source });
    for (const r of ctx.recherchesAgent || []) for (const a of r.articles || []) tousArticles.push({ ...a, agent: r.agent, requete: r.requete, source: a.luePar || r.source });
    const seenProj = new Set();
    ctx.projets = tousArticles.filter((a) => motsProjets.test(`${a.title} ${a.domain || ''}`)).filter((a) => { if (seenProj.has(a.url)) return false; seenProj.add(a.url); return true; });
    if (ctx.bodacc?.ok) {
      for (const f of ctx.bodacc.faits || []) {
        const url = f.url || `https://www.bodacc.fr/pages/annonces-commerciales-detail/?q.id=id:${f.id || ''}`;
        if (seenProj.has(url)) continue;
        seenProj.add(url);
        ctx.projets.push({
          title: `BODACC — ${f.type}${f.detail ? ` (${f.detail})` : ''} : ${String(f.commercant || f.ville || '').slice(0, 90)}`,
          url, domain: 'bodacc.fr', publishedAt: f.date ? `${f.date}T00:00:00.000Z` : null,
          agent: 'passeFutur', requete: `BODACC ville=${retenue.nom} depuis 2025`, source: ctx.bodacc.source,
        });
      }
    }
    ctx.projets.sort((a, b) => String(b.publishedAt || '').localeCompare(String(a.publishedAt || '')));
    if (agentParId.passeFutur) {
      const ret = retenue;
      if (ret) {
        const parAn = ctx.dvfAnnees.byCode[String(ret.code)];
        if (parAn?.[2024]?.median != null && parAn?.[2025]?.median != null) {
          const v = ((parAn[2025].median - parAn[2024].median) / parAn[2024].median) * 100;
          mesure('passeFutur', `Évolution DVF 2024→2025 — ${ret.nom}`, `${fmtDec(v, 1)} %`, 'DVF files.data.gouv.fr', '2024-2025');
        }
        const ouverts = (ret.noms || []).filter((n) => /20(2[3-6])/.test(String(n.date_creation || n.date || '')));
        if (ouverts.length) mesure('passeFutur', `Ouvertures récentes nommées — ${ret.nom}`, `${ouverts.length}`, 'API Recherche d’Entreprises', consult);
      }
      if (ctx.projets.length) {
        for (const p of ctx.projets.slice(0, 4)) {
          mesure('passeFutur', `Projet / fait daté — ${p.title.slice(0, 90)}`, `${p.publishedAt ? p.publishedAt.slice(0, 10) : 'date non fournie'} · ${p.domain || '?'}`, p.url, p.publishedAt?.slice(0, 10) || consult, { url: p.url });
        }
      } else if (ctx.actualites?.ok) {
        mesure('passeFutur', 'Projets / permis datés dans les actualités', `aucun sur ${ctx.actualites.articles?.length || 0} article(s) lu(s) le ${ctx.actualites.readAt?.slice(0, 10)}`, ctx.actualites.source, ctx.actualites.readAt?.slice(0, 10));
      }
      ajouterFiltre('passeFutur');
    }
  } else if (agentParId.actualites) {
    echecAgent('actualites', 'Aucune commune cible résolue : recherche web non lancée.');
    ajouterFiltre('actualites');
    if (agentParId.passeFutur) ajouterFiltre('passeFutur');
  }

  // Le budget réservé à la matrice OSRM est libéré maintenant que les recherches web sont terminées.
  reader.setReserve(0);
  // Terrain : OSRM centre à centre, risques, cadastre, PLU.
  if (agentParId.terrain) {
    const codesAcces = lieux.map((l) => String(l.code)).filter(Boolean);
    const accesPrec = precedent?.acces?.ok && Array.isArray(precedent.acces.codes) && codesAcces.every((c) => precedent.acces.codes.includes(c)) ? precedent.acces : null;
    if (accesPrec && retenue) {
      const idxRet = accesPrec.codes.indexOf(String(retenue.code));
      ctx.acces = { ok: true, source: accesPrec.source, license: accesPrec.license, matrix: accesPrec.matrix, idxRet, repris: 'matrice OSRM du dossier précédent, aucune nouvelle requête réseau' };
      for (const l of lieux) {
        const i = accesPrec.codes.indexOf(String(l.code));
        if (i < 0 || i === idxRet) continue;
        const dur = Number(accesPrec.matrix?.durations?.[idxRet]?.[i]) / 60, dist = Number(accesPrec.matrix?.distances?.[idxRet]?.[i]) / 1000;
        if (Number.isFinite(dur) && Number.isFinite(dist)) {
          l.accessMin = dur; l.accessKm = dist;
          mesure('terrain', `Temps routier OSRM ${retenue.nom} → ${l.nom}`, `${fmtDec(dur, 0)} min / ${fmtDec(dist, 1)} km`, ctx.acces.source, consult);
        }
      }
    } else if (relance && precedent) {
      echecAgent('terrain', 'Matrice OSRM non relancée : relance sans nouvelle requête réseau, les temps du dossier précédent ne s’appliquent pas aux communes ajoutées.');
    } else if (scenario !== 'sante' && retenue && lieux.length > 1 && lieux.filter((l) => l.centre).length > 1) {
      // Matrice OSRM découpée : l’origine (commune retenue) et au plus 8 destinations par appel table.
      // Aucun plafond à 8 communes : les lots suivants sont appelés tant que le budget Worker le permet ;
      // une commune non mesurée est écrite avec sa raison (budget ou échec du lot).
      const avecCentre = lieux.filter((l) => l.centre);
      const idxRet = Math.max(0, avecCentre.findIndex((l) => l.code === retenue.code));
      const origin = avecCentre[idxRet]?.centre;
      const dests = avecCentre.filter((_, i) => i !== idxRet);
      const lots = [];
      for (let i = 0; i < dests.length; i += 8) lots.push(dests.slice(i, i + 8));
      const fullD = Array.from({ length: avecCentre.length }, () => Array(avecCentre.length).fill(null));
      const fullT = Array.from({ length: avecCentre.length }, () => Array(avecCentre.length).fill(null));
      for (let i = 0; i < avecCentre.length; i++) { fullD[i][i] = 0; fullT[i][i] = 0; }
      const appels = [];
      const nonMesures = [];
      let sourceMatrice = 'OSRM public — matrice table (découpée par lots de 8 destinations)';
      let licenseMatrice = 'OpenStreetMap / OSRM (ODbL)';
      if (origin && lots.length) {
        for (let lotIdx = 0; lotIdx < lots.length; lotIdx++) {
          const lot = lots[lotIdx];
          const lotInfo = { lot: lotIdx + 1, destinations: lot.map((l) => l.nom), points: lot.length + 1, sousRequetes: 0, ms: null, wallMs: null, ok: false, error: null };
          if (!reader.canUse(1)) {
            for (const l of lot) nonMesures.push({ nom: l.nom, raison: `budget de sous-requêtes de l’équipe atteint (${lots.length} appel(s) OSRM nécessaires, ${reader.remaining} restant(s))` });
            appels.push({ ...lotInfo, error: 'budget de sous-requêtes atteint avant ce lot' });
            continue;
          }
          const t0 = Date.now();
          try {
            const pts = [origin, ...lot.map((l) => l.centre)];
            const res = await queryZoneTravel({ points: pts.map((p) => `${p.lon},${p.lat}`).join(';'), profile: 'car', optimization: 'fastest', fetchImpl, clock: () => Date.now(), skipDiscovery: true, maxPairCalls: 0 });
            const sousReq = res?.tableAttempts?.length || 1;
            reader.compter(sousReq);
            reader.journaliser?.({ source: 'OSRM public — table (lots de 8 destinations)', agent: 'terrain', appels: sousReq, ms: Number.isFinite(Number(res?.latencyMs)) ? Number(res.latencyMs) : (Date.now() - t0), ok: !!(res?.ok && res.matrix), echec: res?.ok ? null : String(res?.error || 'réponse inattendue').slice(0, 60) });
            lotInfo.sousRequetes = sousReq;
            lotInfo.ms = Number.isFinite(Number(res?.latencyMs)) ? Math.round(Number(res.latencyMs)) : null;
            lotInfo.wallMs = Date.now() - t0;
            if (res?.ok && res.mode === 'matrix' && res.matrix && res.matrixMethod === 'osrm-table') {
              lotInfo.ok = true;
              sourceMatrice = res.source?.name || sourceMatrice;
              licenseMatrice = res.source?.license || licenseMatrice;
              const idx = (l) => avecCentre.findIndex((x) => x.code === l.code);
              lot.forEach((l, j) => {
                const i = idx(l);
                const dur = Number(res.matrix.durations?.[0]?.[j + 1]) / 60;
                const dist = Number(res.matrix.distances?.[0]?.[j + 1]) / 1000;
                if (Number.isFinite(dur) && Number.isFinite(dist)) {
                  l.accessMin = dur; l.accessKm = dist;
                  fullT[idxRet][i] = dur * 60; fullT[i][idxRet] = dur * 60;
                  fullD[idxRet][i] = dist * 1000; fullD[i][idxRet] = dist * 1000;
                  mesure('terrain', `Temps routier OSRM ${retenue.nom} → ${l.nom}`, `${fmtDec(dur, 0)} min / ${fmtDec(dist, 1)} km`, sourceMatrice, consult);
                } else {
                  nonMesures.push({ nom: l.nom, raison: 'réponse OSRM sans durée exploitable' });
                }
              });
            } else {
              lotInfo.error = res?.error || 'réponse inattendue';
              for (const l of lot) nonMesures.push({ nom: l.nom, raison: lotInfo.error });
              echecAgent('terrain', `Lot OSRM ${lotIdx + 1}/${lots.length} non tabulaire (${lotInfo.error}) : ${lot.map((l) => l.nom).join(', ')} non mesuré(s), aucun temps routier inventé.`);
            }
          } catch (e) {
            lotInfo.error = String(e?.message || e);
            lotInfo.wallMs = Date.now() - t0;
            for (const l of lot) nonMesures.push({ nom: l.nom, raison: lotInfo.error });
            echecAgent('terrain', `Lot OSRM ${lotIdx + 1}/${lots.length} indisponible (${lotInfo.error}) : ${lot.map((l) => l.nom).join(', ')} non mesuré(s), aucun temps routier inventé.`);
          }
          appels.push(lotInfo);
        }
        const okCount = appels.filter((a) => a.ok).length;
        ctx.acces = { ok: okCount > 0, source: sourceMatrice, license: licenseMatrice, matrix: { distances: fullD, durations: fullT }, idxRet, codes: avecCentre.map((l) => String(l.code)), appels, nonMesures, note: `matrice OSRM découpée en ${appels.length} appel(s) table (origine + 8 destinations maximum par appel) ; ${okCount} réussi(s), ${nonMesures.length} commune(s) non mesurée(s) avec raison.` };
        if (appels.length) {
          const detail = appels.map((a) => `appel ${a.lot} (${a.destinations.length} dest. : ${a.destinations.join(', ')}) — ${a.ok ? `${a.ms ?? a.wallMs ?? '?'} ms` : `échec : ${a.error}`}`).join(' ; ');
          mesure('terrain', `Matrice OSRM découpée — ${appels.length} appel(s)`, detail, sourceMatrice, consult);
        }
        if (nonMesures.length) echecAgent('terrain', `Matrice OSRM : ${nonMesures.length} commune(s) non mesurée(s) — ${nonMesures.map((n) => `${n.nom} : ${n.raison}`).join(' ; ')}`);
      }
    }
    for (const l of lieux) {
      if (l.riskEvenements != null) mesure('terrain', `Risques Géorisques — ${l.nom}`, `${l.riskEvenements} événement(s) / ${l.riskCellules} cellule(s)`, 'Géorisques WFS (relevé local)', dossier?.risquesMeta?.writtenAt || 'date non renseignée');
      if (l.cadastre?.error) echecAgent('terrain', `Cadastre ${l.nom} : ${l.cadastre.error}`);
      else if (l.cadastre?.maxM2 != null) mesure('terrain', `Parcellaire cadastral — ${l.nom}`, `${fmtInt(l.cadastre.conformes)}/${fmtInt(l.cadastre.total)} ≥ ${fmtInt(l.cadastre.seuil)} m², max ${fmtInt(l.cadastre.maxM2)} m²`, 'Cadastre Etalab (GeoJSON gzip)', consult);
      if (l.plu?.error) echecAgent('terrain', `PLU/GPU ${l.nom} : ${l.plu.error}`);
      else if (l.plu?.zone) mesure('terrain', `Zone PLU/GPU (chef-lieu) — ${l.nom}`, `${l.plu.zone}${l.plu.typezone ? ` (${l.plu.typezone})` : ''}${l.plu.libelle ? ` — ${l.plu.libelle}` : ''}`, 'API Carto GPU (IGN)', l.plu.date || consult);
      else if (l.accessMin != null) mesure('terrain', `Accessibilité — ${l.nom}`, `${fmtDec(l.accessMin, 0)} min / ${fmtDec(l.accessKm, 1)} km`, 'API Géoplateforme / OSRM', consult);
    }
    ajouterFiltre('terrain');
  }

  // Simulation : scénarios chiffrés, construits à partir des mesures réelles déjà lues.
  ctx.scenarios = scenario ? construireScenarios(ctx, scenario, consult) : [];
  if (agentParId.simulation) {
    if (ctx.scenarios.length) {
      for (const s of ctx.scenarios.slice(0, 3)) {
        const c0 = s.calculs?.[0];
        mesure('simulation', `Scénario ${s.id} — ${s.titre}`, c0 ? `${c0.libelle} : ${c0.valeur} ${c0.unite || ''}`.trim() : 'hypothèses écrites', `calcul sur chiffres réels lus (${(s.base || []).map((b) => b.source).filter(Boolean).slice(0, 2).join(' ; ') || 'dossier'})`, consult);
      }
    } else echecAgent('simulation', 'Chiffres de base insuffisants pour un scénario : aucun scénario inventé.');
    ajouterFiltre('simulation');
  }

  // 4) Rapprochement des sources (avant la synthèse, sur les mesures réelles).
  ctx.rapprochement = construireRapprochement(lieux, ctx.iris, ctx.dvfAnnees, ctx.actualites);

  // 5) Tour 2 : confrontation. Le modèle reçoit les résultats de tous les agents.
  const digest = {
    agents: ctx.agents.map((a) => ({ id: a.id, nom: a.nom, questions: a.questions.slice(0, 1), mesures: a.mesures.slice(0, 5), echecs: a.echecs.slice(0, 2) })),
    rapprochement: ctx.rapprochement.map((r) => ({ lieu: r.lieu, indicateur: r.indicateur, A: r.sourceA?.valeur, B: r.sourceB?.valeur, verdict: r.verdict, ecartPct: r.ecartPct })),
    scenarios: ctx.scenarios.map((s) => ({ id: s.id, titre: s.titre, hypotheses: s.hypotheses, calculs: s.calculs })),
    actualites: ctx.actualites ? { ok: ctx.actualites.ok, query: ctx.actualites.query, source: ctx.actualites.source, readAt: ctx.actualites.readAt, articles: (ctx.actualites.articles || []).slice(0, 5).map((a) => ({ titre: a.title, date: a.publishedAt, url: a.url })), tried: ctx.actualites.tried } : null,
  };
  const tour2 = await appelModele(callModel, { system: SYSTEM_TOUR2, user: JSON.stringify(digest).slice(0, 2600), maxTokens: 700, timeoutMs: 16000 });
  let tour2Json = null;
  if (modelLog.calls < MODEL_MAX_CALLS) {
    modelLog.calls += 1;
    if (tour2.ok) {
      modelLog.ok += 1; modelLog.provider = tour2.provider || modelLog.provider; modelLog.model = tour2.model || modelLog.model; modelLog.disponibles = true;
      tour2Json = tour2.json;
      if (!tour2Json) modelLog.errors.push(`réponse du modèle (tour 2) illisible en JSON — reçu : ${extraitBrut(tour2.text)}`);
    } else modelLog.errors.push(`tour 2 : ${tour2.error}`);
  } else {
    modelLog.errors.push('budget d’appels modèle atteint avant le tour 2');
  }
  const activer = Array.isArray(tour2Json?.activer) ? tour2Json.activer.filter((x) => x === 'sante') : [];
  const ageMax = Math.max(0, ...lieux.map((l) => ctx.iris.byCode[String(l.code)]?.age65 ?? 0));
  const santeExistante = agentParId.sante || null;
  const santeDemandee = !santeExistante && (activer.includes('sante') || ageMax >= 0.25);
  if (santeExistante || santeDemandee) {
    const agent = santeExistante || { ...AGENTS_PAR_ID.sante, questions: [], outilsChoisis: ['rpps'], mesures: [], echecs: [], tour2: null, activePar: ageMax >= 0.25 ? `part des 65+ mesurée jusqu’à ${fmtPct(ageMax)} (IRIS)` : 'tour 2 du modèle' };
    if (santeDemandee) {
      const qModel = Array.isArray(tour2Json?.questions?.sante) ? tour2Json.questions.sante.filter((x) => typeof x === 'string' && x.trim()).slice(0, 2) : [];
      agent.questions = qModel.length ? qModel : [`Part des 65 ans et plus mesurée jusqu’à ${fmtPct(ageMax)} : l’offre de soins de ${retenue?.nom || 'la zone'} suit-elle ?`];
      agent.questionsSource = qModel.length ? 'modèle (tour 2)' : 'règle dérivée des chiffres (âge IRIS)';
      ctx.agents.push(agent);
      agentParId.sante = agent;
    }
    reader.setAgent('sante');
    let rpps = null;
    if (precedent?.rpps?.communes) rpps = precedent.rpps;
    else if (lieux.length && lieux.every((l) => l.generalistes != null)) rpps = {
      source: dossier?.rppsGeneralistes?.source || 'Annuaire Santé RPPS',
      millesime: dossier?.rppsGeneralistes?.millesime || '2026-12-23',
      communes: Object.fromEntries(lieux.map((l) => [String(l.code), l.generalistes])),
    };
    else if (reader.canUse(1)) {
      try { rpps = await reader.assetJson('/atlas/referentiels/rpps/generalistes-par-commune.json'); } catch (e) { agent.echecs.push(`RPPS indisponible : ${e.message}`); }
    } else {
      agent.echecs.push('RPPS non chargé : budget de sous-requêtes de l’équipe atteint avant la lecture du référentiel généralistes.');
    }
    const communesRpps = rpps?.communes ? Object.fromEntries(lieux.map((l) => {
      const g = l.generalistes != null ? Number(l.generalistes) : Number(rpps.communes?.[String(l.code)] ?? 0);
      return [String(l.code), Number.isFinite(g) ? g : 0];
    })) : null;
    for (const l of lieux) {
      let g = l.generalistes;
      if (g == null && rpps?.communes) g = Number(communesRpps?.[String(l.code)] ?? rpps.communes?.[String(l.code)] ?? 0);
      if (g != null) {
        const pop = l.pop ?? ctx.iris.byCode[String(l.code)]?.population ?? null;
        l.generalistes = g;
        if (pop) l.densite = (g / pop) * 100000;
        agent.mesures.push({ libelle: `Généralistes RPPS — ${l.nom}`, valeur: `${fmtInt(g)}${l.densite != null ? ` (${fmtDec(l.densite, 1)} /100 000 hab.)` : ''}`, source: rpps?.source || 'Annuaire Santé RPPS', date: rpps?.millesime || '2026-12-23' });
      }
    }
    if (!agent.mesures.length) agent.echecs.push('Généralistes RPPS non lus pour ces communes.');
    ctx.rpps = rpps ? { source: rpps.source || 'Annuaire Santé RPPS', millesime: rpps.millesime || null, communes: communesRpps || undefined } : null;
    // Zonage ARS médecins : donnée ouverte publiée (DataSanté / Atlasanté), lue pour toute commune demandeuse.
    // Repris du tour précédent le même jour s'il existe déjà pour ce département (aucune lecture).
    if (precedent?.zonageArs?.byCode && Object.keys(precedent.zonageArs.byCode).length && String(precedent.zonageArs.dept || dept) === String(dept)) {
      ctx.zonageArs = { ...precedent.zonageArs, dont: 'repris du dossier précédent' };
      reader.journaliser?.({ source: 'référentiel zonage ARS (tour précédent)', agent: 'sante', appels: 0, cache: 'dossier précédent du même jour', ms: 0, ok: true });
      for (const l of lieux) {
        const z = ctx.zonageArs.byCode[String(l.code)];
        if (!z) continue;
        l.zonageArs = z;
        agent.mesures.push({ libelle: `Zonage ARS médecins — ${l.nom}`, valeur: `${libelleZonageArs(z.niveau)}${z.dateArrete ? ` (arrêté ${z.dateArrete})` : ''}`, source: ctx.zonageArs.meta?.source || 'DataSanté / Atlasanté (data.gouv.fr)', date: z.dateArrete || ctx.zonageArs.meta?.dateMaj || consult });
      }
    } else if (dept && reader.canUse(1)) {
      ctx.zonageArs = await chargerZonageArs(reader, dept, lieux.map((l) => l.code));
      if (ctx.zonageArs.errors.length) agent.echecs.push(...ctx.zonageArs.errors.map((e) => `Zonage ARS : ${e}`));
      for (const l of lieux) {
        const z = ctx.zonageArs.byCode[String(l.code)];
        if (!z) continue;
        l.zonageArs = z;
        agent.mesures.push({ libelle: `Zonage ARS médecins — ${l.nom}`, valeur: `${libelleZonageArs(z.niveau)}${z.dateArrete ? ` (arrêté ${z.dateArrete})` : ''}`, source: ctx.zonageArs.meta?.source || 'DataSanté / Atlasanté (data.gouv.fr)', date: z.dateArrete || ctx.zonageArs.meta?.dateMaj || consult });
      }
      if (!Object.keys(ctx.zonageArs.byCode).length && !ctx.zonageArs.meta) agent.echecs.push('Zonage ARS médecins non lu pour ce département : référentiel ouvert absent.');
    } else if (dept) {
      agent.echecs.push('Zonage ARS non chargé : quota de sous-requêtes de l’équipe atteint avant la lecture du référentiel.');
    }
    reader.setAgent(null);
    // Recalcul des scénarios avec le nouvel agent santé pour le cas santé ou âge élevé.
    if (scenario === 'sante' || santeDemandee) ctx.scenarios = construireScenarios(ctx, scenario, consult);
    ctx.rapprochement = construireRapprochement(lieux, ctx.iris, ctx.dvfAnnees, ctx.actualites);
  }
  for (const agent of ctx.agents) {
    const phrase = tour2Json?.confrontations?.[agent.id];
    agent.tour2 = typeof phrase === 'string' && phrase.trim() ? phrase.trim().slice(0, 320) : confrontationsRegles(agent.id, ctx);
    const q2 = Array.isArray(tour2Json?.questions?.[agent.id]) ? tour2Json.questions[agent.id].filter((x) => typeof x === 'string' && x.trim()).slice(0, 2).map((x) => x.trim().slice(0, 220)) : [];
    if (q2.length) agent.questionsTour2 = q2;
  }
  // Nouvelles mesures déclenchées par le tour 2 : une question « permis/chantier » relance une recherche ciblée si le budget le permet.
  const questionProjets = ctx.agents.some((a) => (a.questionsTour2 || []).some((q) => /permis|chantier|projet|ouverture|fermeture/i.test(q)));
  if (!repriseCriteres && questionProjets && retenue && reader.canUse(1)) {
    const deptCourt = String(deptLabel || '').replace(/\(\d+[A-Z0-9]*\)/gi, '').replace(/\s+/g, ' ').trim();
    const seconde = await rechercherActualites(reader, `${retenue.nom}${deptCourt ? ` ${deptCourt}` : ''} permis chantier ouverture fermeture projet`, null, { light: true, dept, commune: retenue.nom });
    ctx.actualitesProjets = seconde;
    if (seconde.ok && seconde.articles.length) {
      const agent = agentParId.passeFutur;
      for (const art of seconde.articles.slice(0, 4)) {
        if (ctx.projets.some((p) => p.url === art.url)) continue;
        ctx.projets.push(art);
        agent?.mesures.push({ libelle: `Projet daté (recherche ciblée) — ${art.title.slice(0, 90)}`, valeur: `${art.publishedAt ? art.publishedAt.slice(0, 10) : 'date non fournie'} · ${art.domain || '?'}`, source: art.url, date: art.publishedAt?.slice(0, 10) || seconde.readAt?.slice(0, 10), url: art.url });
      }
      if (ctx.scenarios.length) ctx.scenarios = construireScenarios(ctx, scenario, consult);
    } else if (!seconde.ok) {
      agentParId.passeFutur?.echecs.push(`Recherche ciblée projets en échec : ${seconde.reason || 'sources indisponibles'}`);
    }
  }

  // 6) Simulation sur le terrain : site réel (centre de commune), concurrents réels, flux vers les communes comparées.
  const simulation = construireSimulation({ lieux, retenue, carte, scenarios: ctx.scenarios, consult, actualites: ctx.actualites, acces: ctx.acces });

  // 7) Comptes réels de l'invocation : par source et par agent (lectures partagées et cache compris).
  const comptesEquipe = construireComptesEquipe(reader, ctx);

  // 7) Synthèse écrite, chiffrée et sourcée.
  const texte = syntheseEquipe(ctx, { simulation, modelLog, sousRequetes: reader.used, comptes: comptesEquipe });

  // 7 bis) Écran étape 71 : dossier visible, indicateurs, film du débat, passé et futur datés.
  const ecran = construireEcran({ ctx, question, scenario, consult, simulation, modelLog, echecsEquipe, comptes: comptesEquipe });

  // 8) Dossier compact pour les relances et la preuve.
  const equipeDossier = {
    v: 1, consult, scenario, actifs: ctx.agents.map((a) => a.id),
    agents: ctx.agents.map((a) => ({ id: a.id, nom: a.nom, questions: a.questions, questionsSource: a.questionsSource, questionsTour2: a.questionsTour2 || [], mesures: a.mesures.slice(0, 12), echecs: a.echecs, tour2: a.tour2, activePar: a.activePar || null })),
    rapprochement: ctx.rapprochement, scenarios: ctx.scenarios,
    actualites: ctx.actualites ? { ok: ctx.actualites.ok, query: ctx.actualites.query, readAt: ctx.actualites.readAt, source: ctx.actualites.source, url: ctx.actualites.url || null, articles: (ctx.actualites.articles || []).slice(0, 8), tried: ctx.actualites.tried, reason: ctx.actualites.reason || null, cache: ctx.actualites.cache || null, niveau: ctx.actualites.niveau || null, descendu: ctx.actualites.descendu || null, requeteCommune: ctx.actualites.requeteCommune || null, requeteDepartement: ctx.actualites.requeteDepartement || null, essaiCommune: ctx.actualites.essaiCommune || null, niveaux: ctx.actualites.niveaux || null, descente: ctx.descentePresse || null, repris: ctx.actualites.repris || null, memeRequete: true } : null,
    recherchesAgent: (ctx.recherchesAgent || []).map((r) => ({ agent: r.agent, agentNom: r.agentNom, requete: r.requete, readAt: r.readAt, source: r.source, url: r.url, ok: r.ok, echec: r.echec, code: r.code || null, cache: r.cache || null, tried: r.tried || [], articles: (r.articles || []).slice(0, 6) })),
    bodacc: ctx.bodacc || null,
    iris: { byCode: ctx.iris.byCode, meta: ctx.iris.meta, errors: ctx.iris.errors },
    inseeSeries: ctx.inseeSeries || { byCode: {}, meta: null, errors: [] },
    zonageArs: ctx.zonageArs && (Object.keys(ctx.zonageArs.byCode || {}).length || ctx.zonageArs.meta) ? ctx.zonageArs : null,
    dvfAnnees: ctx.dvfAnnees,     rpps: ctx.rpps || null, decoupage: ctx.decoupage?.meta ? ctx.decoupage : null, descentePresse: ctx.descentePresse || null,
    outreMer: auditOutreMer(dept),
    comptes: comptesEquipe,
    acces: ctx.acces?.ok ? { ok: true, source: ctx.acces.source, license: ctx.acces.license, matrix: ctx.acces.matrix, idxRet: ctx.acces.idxRet, codes: ctx.acces.codes || lieux.map((l) => String(l.code)), appels: ctx.acces.appels || null, nonMesures: ctx.acces.nonMesures || null, note: ctx.acces.note || null } : null,
    actualitesProjets: ctx.actualitesProjets ? { ok: ctx.actualitesProjets.ok, query: ctx.actualitesProjets.query, readAt: ctx.actualitesProjets.readAt, source: ctx.actualitesProjets.source, articles: ctx.actualitesProjets.articles || [], tried: ctx.actualitesProjets.tried || [], reason: ctx.actualitesProjets.reason || null } : null,
    modele: { ...modelLog }, echecs: echecsEquipe, simulation: simulation ? { active: true, label: simulation.label, site: simulation.site } : null,
  };
  return { ok: true, texte, equipe: equipeDossier, ecran, simulation, sousRequetes: reader.used, echecs: echecsEquipe, modelLog, comptes: comptesEquipe };
}

function construireComptesEquipe(reader, ctx) {
  const journal = reader.journal || [];
  const parSourceMap = new Map();
  for (const e of journal) {
    const cur = parSourceMap.get(e.source) || { source: e.source, appels: 0, caches: [], echecs: [], ms: 0, agents: new Set() };
    cur.appels += e.appels || 0;
    if (e.cache && !cur.caches.includes(e.cache)) cur.caches.push(e.cache);
    if (e.echec && !cur.echecs.includes(e.echec)) cur.echecs.push(e.echec);
    cur.ms += e.ms || 0;
    cur.agents.add(e.agent || 'equipe');
    parSourceMap.set(e.source, cur);
  }
  const parSource = [...parSourceMap.values()].map((s) => ({ source: s.source, appels: s.appels, caches: s.caches, echecs: s.echecs, ms: s.ms, agents: [...s.agents] })).sort((a, b) => b.appels - a.appels || a.source.localeCompare(b.source));
  const sourcePartagee = {
    economie: [/iris/, /series-/], concurrence: [/actualites|Google News|Bing News|cache (R2|mémoire|lieu)/],
    sociologie: [/iris/, /series-/, /dvf/], passeFutur: [/dvf/, /series-/],
    sante: [/iris/, /rpps|generalistes/, /zonage/], actualites: [/actualites|Google News|Bing News|BODACC|cache/],
    terrain: [/OSRM/, /overpass|cadastre/i], simulation: [/iris|series|dvf|rpps|zonage|OSRM/],
  };
  const toutesSources = [...parSourceMap.values()];
  const parAgent = ctx.agents.map((a) => {
    const entries = journal.filter((e) => e.agent === a.id);
    const src = new Map();
    let appels = 0;
    for (const e of entries) {
      const cur = src.get(e.source) || { source: e.source, appels: 0, cache: null, ms: 0 };
      cur.appels += e.appels || 0;
      if (e.cache) cur.cache = e.cache;
      cur.ms += e.ms || 0;
      appels += e.appels || 0;
      src.set(e.source, cur);
    }
    // Lectures partagées : l'agent utilise un référentiel lu une seule fois pour plusieurs agents.
    // Comptées 0 appel chez lui, avec la mention « lecture partagée » (le coût reste chez le demandeur).
    for (const re of (sourcePartagee[a.id] || [])) {
      if ([...src.keys()].some((s) => re.test(s))) continue;
      for (const ps of toutesSources) {
        if (ps.appels <= 0 || !re.test(ps.source)) continue;
        if ([...src.keys()].includes(ps.source)) continue;
        src.set(ps.source, { source: ps.source, appels: 0, cache: `lecture partagée (${[...(ps.agents || [])].join(', ')})`, ms: 0, partage: true });
      }
    }
    return { agent: a.id, nom: a.nom, appels, sources: [...src.values()].sort((x, y) => y.appels - x.appels || x.source.localeCompare(y.source)) };
  });
  // Les lectures d'infrastructure (découpage, référentiels partagés) restent visibles hors agent.
  const horsAgent = journal.filter((e) => !ctx.agents.some((a) => a.id === e.agent)).map((e) => ({ agent: e.agent, source: e.source, appels: e.appels, cache: e.cache }));
  return { plafond: MAX_NET, total: reader.used, parSource, parAgent, horsAgent, journal: journal.slice(0, 120) };
}

function construireScenarios(ctx, scenario, consult) {
  return scenario ? scenariosDepuisMesures(ctx.lieux, ctx.iris, ctx.dvfAnnees, ctx.acces, scenario, consult) : [];
}

/* ---------- Simulation terrain (métadonnées pour la carte) ---------- */

function construireSimulation({ lieux, retenue, carte, scenarios, consult, actualites, acces }) {
  if (!retenue?.centre) return null;
  const action = carte?.action || null;
  const site = {
    lat: Number(retenue.centre.lat), lon: Number(retenue.centre.lon),
    nom: retenue.nom, code: retenue.code || null,
    label: `Site simulé — centre de ${retenue.nom}`,
    precision: 'centre de commune (coordonnées geo.api.gouv.fr) ; la parcelle exacte n’est pas géocodée',
  };
  const dist = (p) => Math.hypot((Number(p.lon) - site.lon) * Math.cos((site.lat * Math.PI) / 180), Number(p.lat) - site.lat);
  const nomsRet = norm(retenue.nom);
  const concurrents = [];
  for (const p of action?.points || []) {
    if (!['concurrent', 'cible', 'entreprise'].includes(p.kind)) continue;
    if (!Number.isFinite(Number(p.lat)) || !Number.isFinite(Number(p.lon))) continue;
    if (p.commune && norm(p.commune) !== nomsRet) continue;
    concurrents.push({ lat: Number(p.lat), lon: Number(p.lon), label: p.label || 'concurrent', kind: 'concurrent' });
  }
  const dansCommune = concurrents.slice(0, 20);
  let proches = [];
  if (!dansCommune.length) {
    proches = (action?.points || [])
      .filter((p) => ['concurrent', 'cible', 'entreprise'].includes(p.kind) && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lon)))
      .map((p) => ({ ...p, d: dist(p) })).filter((p) => p.d <= 0.15).sort((a, b) => a.d - b.d).slice(0, 12)
      .map((p) => ({ lat: Number(p.lat), lon: Number(p.lon), label: p.label || 'concurrent', kind: 'concurrent' }));
  }
  const points = [{ lat: site.lat, lon: site.lon, label: `Site — ${retenue.nom}`, kind: 'site' }, ...dansCommune, ...proches];
  const flux = [];
  for (const l of lieux) {
    if (!l.centre || l.code === retenue.code) continue;
    if (dist(l.centre) < 1e-6) continue;
    flux.push({
      from: { lat: site.lat, lon: site.lon }, to: { lat: Number(l.centre.lat), lon: Number(l.centre.lon) },
      de: retenue.nom, a: l.nom, flux: true,
      ...(l.accessMin != null ? { durationMin: l.accessMin, distanceKm: l.accessKm ?? null } : {}),
    });
  }
  for (const p of proches) if (p.label) flux.push({ from: { lat: site.lat, lon: site.lon }, to: { lat: p.lat, lon: p.lon }, de: retenue.nom, a: p.label, flux: true });
  const legende = [
    { couleur: '#ff6b6b', label: `site simulé (centre de ${retenue.nom})` },
    ...(points.some((p) => p.kind === 'concurrent') ? [{ couleur: '#f6b26b', label: 'concurrents / cibles (position réelle ou approchée au centre de commune)' }] : []),
    ...(flux.length ? [{ couleur: '#7ec8ff', label: `flux / accès réels vers ${flux.length} repère(s)${acces?.ok ? ' (temps OSRM)' : ''}` }] : []),
  ];
  return {
    active: true,
    label: `Simulation — ${scenarios?.[0]?.titre || `dossier ${retenue.nom}`}`,
    titre: scenarios?.[0]?.titre || `Simulation sur ${retenue.nom}`,
    site, points, flux, legende,
    zoom: 16000,
    scenarios: (scenarios || []).map((s) => ({ id: s.id, titre: s.titre })),
    source: `Site, concurrents et flux : sources lues le ${consult} (INSEE RP, API Recherche d’Entreprises / cache local, geo.api.gouv.fr${acces?.ok ? ', OSRM' : ''}). Relief ATLAS_TERRAIN et volumes de bâtiments réels BD TOPO IGN (tuiles TNO z15-19).`,
    disclaimer: 'Mode simulation : autres couches éteintes ; le site est le centre de la commune, pas une parcelle géocodée ; les scénarios sont des hypothèses écrites ([H]) calculées sur les chiffres réels lus — aucun chiffre inventé.',
    actualites: actualites?.ok ? actualites.readAt?.slice(0, 10) : null,
  };
}

/* ---------- Écran étape 71 : dossier, indicateurs, film du débat, passé et futur ---------- */

const SCENARIO_LABELS = {
  implantation: 'Implantation commerciale', sante: 'Maison de santé', logistique: 'Entrepôt logistique',
  mna: 'Reprise / cession (M&A)', prospection: 'Prospection', tournee: 'Tournée',
};

function construireIndicateurs(ctx, { consult, naf = null }) {
  const inds = [];
  const points = (fn) => {
    const out = [];
    for (const l of ctx.lieux) {
      if (!l.centre) continue;
      const r = fn(l);
      if (!r || r.valeur == null || !Number.isFinite(Number(r.valeur))) continue;
      out.push({ lieu: l.nom, code: String(l.code || ''), lat: Number(l.centre.lat), lon: Number(l.centre.lon), valeur: Number(r.valeur), affiche: r.affiche, note: r.note || null });
    }
    return out;
  };
  const add = (id, label, agent, source, date, unite, valeurs, usedIn, extra = {}) => {
    if (!valeurs.length) return;
    const ag = AGENTS_PAR_ID[agent];
    inds.push({ id, label, agent, agentNom: ag?.nom || agent, source, date: date || null, unite, valeurs, usedIn, type: extra.type || 'mesure', note: extra.note || null });
  };
  const dIris = ctx.iris.meta?.referentiel || '2026-12-15';
  add('ind-population', 'Population municipale', 'economie', 'INSEE RP via geo.api.gouv.fr', `consulté ${consult}`, 'hab.',
    points((l) => l.pop != null ? { valeur: l.pop, affiche: `${fmtInt(l.pop)} hab.` } : null),
    ['Scénario S1 (base clientèle)', 'Scénario S2 (ratio pour 1 000 hab.)', 'Rapprochement geo.api / IRIS (population)', 'Tableau des agents']);
  add('ind-concurrents', `Concurrents NAF ${naf || '?'}`, 'concurrence', ctx.dossierSourceConcurrents || 'API Recherche d’Entreprises / cache local', consult, 'établissements',
    points((l) => l.concurrents != null ? { valeur: l.concurrents, affiche: `${l.concurrents} établissement(s)` } : null),
    ['Scénario S2 (densité concurrentielle)', 'Réponse : choix de la commune retenue', 'Carte : points concurrents', 'Tableau des agents']);
  add('ind-age65', 'Part des 65 ans et plus', 'economie', 'INSEE RP 2022 (IRIS)', ctx.iris.meta?.referentiel || dIris, '%',
    points((l) => { const p = ctx.iris.byCode[String(l.code)]; return p?.age65 != null ? { valeur: arrondi(p.age65 * 100, 1), affiche: fmtPct(p.age65) } : null; }),
    ['Déclenchement de l’agent santé (seuil 25 %)', 'Scénario S3 (vieillissement)', 'Sociologie et usages', 'Tableau des agents']);
  add('ind-age75', 'Part des 75 ans et plus', 'economie', 'INSEE RP 2022 (IRIS)', ctx.iris.meta?.referentiel || dIris, '%',
    points((l) => { const p = ctx.iris.byCode[String(l.code)]; return p?.age75 != null ? { valeur: arrondi(p.age75 * 100, 1), affiche: fmtPct(p.age75) } : null; }),
    ['Économie et démographie', 'Sociologie et usages', 'Tableau des agents']);
  add('ind-revenu', 'Revenu médian (IRIS, pondéré population)', 'economie', 'INSEE FiLoSoFi 2021 (IRIS)', '2021', '€/an',
    points((l) => { const p = ctx.iris.byCode[String(l.code)]; return p?.revenuMedian != null ? { valeur: arrondi(p.revenuMedian, 0), affiche: `${fmtInt(p.revenuMedian)} €/an` } : null; }),
    ['Économie et démographie', 'Scénario S2 (pouvoir d’achat, hypothèse)', 'Tableau des agents']);
  add('ind-pauvrete', 'Taux de pauvreté (IRIS)', 'economie', 'INSEE FiLoSoFi 2021 (IRIS)', '2021', '%',
    points((l) => {
      const p = ctx.iris.byCode[String(l.code)];
      if (p?.tauxPauvrete == null) return null;
      const v = arrondi(p.tauxPauvrete * 100, 1);
      return { valeur: v, affiche: fmtPct(p.tauxPauvrete), note: v > 100 ? 'valeur source aberrante (> 100 %) affichée telle quelle' : null };
    }),
    ['Économie et démographie', 'Tableau des agents'], { note: 'Valeurs reprises telles quelles du référentiel IRIS ; au-delà de 100 %, l’aberration est signalée et non corrigée.' });
  for (const an of ctx.dvfAnnees.years?.length ? ctx.dvfAnnees.years : [2024, 2025]) {
    add(`ind-dvf-${an}`, `Prix DVF médian ${an}`, 'economie', 'DVF files.data.gouv.fr', String(an), '€/m²',
      points((l) => { const m = ctx.dvfAnnees.byCode[String(l.code)]?.[an]; return m?.median != null ? { valeur: arrondi(m.median, 0), affiche: `${fmtInt(m.median)} €/m² (${pluriel(m.ventes, 'vente')})` } : null; }),
      [`Passé et futur — série DVF ${an}`, 'Scénario S3 (tendance)', 'Rapprochement DVF 2024 / 2025', 'Tableau des agents']);
  }
  add('ind-dvf-evolution', 'Évolution DVF 2024→2025', 'passeFutur', 'DVF files.data.gouv.fr', '2024-2025', '%',
    points((l) => {
      const parAn = ctx.dvfAnnees.byCode[String(l.code)];
      if (parAn?.[2024]?.median == null || parAn?.[2025]?.median == null || !parAn[2024].median) return null;
      const v = ((parAn[2025].median - parAn[2024].median) / parAn[2024].median) * 100;
      return { valeur: arrondi(v, 1), affiche: `${fmtDec(v, 1)} %` };
    }),
    ['Scénario S3 (tendance)', 'Passé et futur — tendance calculée', 'Tableau des agents'], { note: 'Tendance calculée sur deux millésimes réels (2024, 2025) ; aucune extrapolation longue.' });
  if (ctx.agents.some((a) => a.id === 'sante')) {
    add('ind-generalistes', 'Généralistes RPPS (densité)', 'sante', ctx.rpps?.source || 'Annuaire Santé RPPS', ctx.rpps?.millesime || '2026-12-23', 'généralistes',
      points((l) => l.generalistes != null ? { valeur: l.generalistes, affiche: `${fmtInt(l.generalistes)}${l.densite != null ? ` · ${fmtDec(l.densite, 1)} /100 000 hab.` : ''}` } : null),
      ['Scénario S1 santé (offre après ouverture)', 'Scénario S2 santé (−10 % d’offre)', 'Tableau des agents'], { note: 'Zonage ARS publié (ZIP/ZAC/HZ) affiché à part : ATLAS n’invente aucun seuil.' });
    if (ctx.zonageArs?.meta) {
      add('ind-zonage-ars', 'Zonage ARS médecins (arrêté régional)', 'sante', ctx.zonageArs.meta.source || 'DataSanté / Atlasanté (data.gouv.fr)', ctx.zonageArs.meta.dateMaj || consult, 'niveau',
        points((l) => {
          const z = ctx.zonageArs.byCode?.[String(l.code)] || l.zonageArs;
          if (!z) return null;
          const code = String(z.niveau || 'NC').split('_').pop();
          return { valeur: code, affiche: `${libelleZonageArs(z.niveau)}${z.dateArrete ? ` · arrêté ${z.dateArrete}` : ''}`, note: z.niveau === 'NC' ? 'aucun zonage communiqué pour cette commune dans la source' : null };
        }),
        ['Scénario S1 santé (offre après ouverture)', 'Tableau des agents'], { note: 'Niveau publié par l’ARS (zmed_niveau) et date de l’arrêté régional (zmed_date_arrete) ; aucun seuil calculé par ATLAS.' });
    }
  }
  add('ind-acces', 'Temps routier OSRM depuis la commune retenue', 'terrain', ctx.acces?.source || 'API Géoplateforme / OSRM', consult, 'min',
    points((l) => l.accessMin != null ? { valeur: arrondi(l.accessMin, 1), affiche: `${fmtDec(l.accessMin, 0)} min / ${fmtDec(l.accessKm ?? 0, 1)} km` } : null),
    ['Terrain : accessibilité', 'Scénario S2 (accès)', 'Tableau des agents']);
  return inds;
}

function construireEcran({ ctx, question, scenario, consult, simulation, modelLog, echecsEquipe = [], comptes = null }) {
  const retenue = ctx.retenue || null;
  const naf = ctx.naf || null;
  const indicateurs = construireIndicateurs(ctx, { consult, naf });
  const xy = (l) => l?.centre ? { lat: Number(l.centre.lat), lon: Number(l.centre.lon) } : null;

  // Passé : séries réellement datées par les sources lues, sans extrapolation.
  const seriesPasse = [];
  const ouvertures = [];
  for (const l of ctx.lieux) {
    const p = ctx.iris.byCode[String(l.code)];
    const parAn = ctx.dvfAnnees.byCode[String(l.code)];
    const ptsDvf = [];
    for (const an of ctx.dvfAnnees.years?.length ? ctx.dvfAnnees.years : [2024, 2025]) {
      const m = parAn?.[an];
      if (m?.median != null) ptsDvf.push({ date: String(an), valeur: arrondi(m.median, 0), affiche: `${fmtInt(m.median)} €/m² (${pluriel(m.ventes, 'vente')})` });
    }
    if (ptsDvf.length) seriesPasse.push({ id: `serie-dvf-${l.code}`, indicateur: 'Prix DVF médian', lieu: l.nom, code: String(l.code || ''), unite: '€/m²', source: 'DVF files.data.gouv.fr (fichiers annuels)', date: ptsDvf.map((x) => x.date).join(', '), points: ptsDvf });
    const sx = ctx.inseeSeries?.byCode?.[String(l.code)] || null;
    const ptsPop = sx?.pop ? Object.keys(sx.pop).map(Number).sort((a, b) => a - b).map((an) => ({ date: String(an), valeur: Math.round(sx.pop[an]), affiche: `${fmtInt(sx.pop[an])} hab.` })) : [];
    if (ptsPop.length >= 2) {
      seriesPasse.push({ id: `serie-pop-${l.code}`, indicateur: 'Population municipale', lieu: l.nom, code: String(l.code || ''), unite: 'hab.', source: 'INSEE — séries historiques (PMUN, API Melodi)', date: `${ptsPop[0].date}–${ptsPop[ptsPop.length - 1].date} (${ptsPop.length} millésimes)`, points: ptsPop, note: 'Série réelle INSEE, millésimes affichés sans extrapolation.' });
    } else if (l.pop != null) {
      seriesPasse.push({ id: `serie-pop-${l.code}`, indicateur: 'Population municipale', lieu: l.nom, code: String(l.code || ''), unite: 'hab.', source: 'INSEE RP via geo.api.gouv.fr', date: `consulté ${consult}`, points: [{ date: `consulté ${consult}`, valeur: l.pop, affiche: `${fmtInt(l.pop)} hab.` }], note: 'un seul millésime lu : aucune série historique inventée' });
    }
    if (p?.age65 != null) seriesPasse.push({ id: `serie-age65-${l.code}`, indicateur: 'Part des 65 ans et plus', lieu: l.nom, code: String(l.code || ''), unite: '%', source: 'INSEE RP 2022 (IRIS)', date: '2022', points: [{ date: 'RP 2022', valeur: arrondi(p.age65 * 100, 1), affiche: fmtPct(p.age65) }] });
    const ptsRev = sx?.rev ? Object.keys(sx.rev).map(Number).sort((a, b) => a - b).map((an) => ({ date: String(an), valeur: Math.round(sx.rev[an]), affiche: `${fmtInt(sx.rev[an])} €/an` })) : [];
    if (ptsRev.length >= 2) {
      seriesPasse.push({ id: `serie-revenu-${l.code}`, indicateur: 'Niveau de vie médian (FiLoSoFi)', lieu: l.nom, code: String(l.code || ''), unite: '€/an', source: 'INSEE-DGFiP-Cnaf-Cnav-CCMSA — FiLoSoFi base communale (niveau de vie médian par UC)', date: `${ptsRev[0].date}–${ptsRev[ptsRev.length - 1].date} (${ptsRev.length} millésimes)`, points: ptsRev, note: 'Séries FiLoSoFi 2017–2021 comparables entre elles ; le millésime 2023 (Filosofi 2) n’est pas mélangé car méthodologie différente.' });
    } else if (p?.revenuMedian != null) {
      seriesPasse.push({ id: `serie-revenu-${l.code}`, indicateur: 'Revenu médian', lieu: l.nom, code: String(l.code || ''), unite: '€/an', source: 'INSEE FiLoSoFi 2021 (IRIS)', date: '2021', points: [{ date: 'FiLoSoFi 2021', valeur: arrondi(p.revenuMedian, 0), affiche: `${fmtInt(p.revenuMedian)} €/an` }] });
    }
    const parDate = {};
    for (const n of l.noms || []) {
      const m = String(n.date_creation || n.date || '').match(/^(20\d{2})/);
      if (m) parDate[m[1]] = (parDate[m[1]] || 0) + 1;
    }
    const ptsCre = Object.entries(parDate).sort().map(([an, n]) => ({ date: an, valeur: n, affiche: `${n} création(s)` }));
    if (ptsCre.length) ouvertures.push({ id: `serie-creations-${l.code}`, indicateur: 'Créations d’établissements (date_creation)', lieu: l.nom, code: String(l.code || ''), unite: 'établissements', source: 'API Recherche d’Entreprises (date_creation)', date: ptsCre.map((x) => x.date).join(', '), points: ptsCre });
  }

  // Futur : projets et annonces datés (web + recherches par métier) et tendances calculées sur les séries.
  const projets = (ctx.projets || []).slice(0, 12).map((p) => ({
    date: p.publishedAt ? String(p.publishedAt).slice(0, 10) : 'date non fournie',
    titre: String(p.title || '').slice(0, 160), url: p.url || null, source: p.source || p.domain || null,
    agent: p.agent || 'actualites', requete: p.requete || null,
  }));
  const tendances = [];
  const pousserTendance = ({ indicateur, lieu, code, base, unite, source, note = null }) => {
    if (!Array.isArray(base) || base.length < 2) return;
    const first = base[0], last = base[base.length - 1];
    const n = Number(last.date) - Number(first.date);
    if (!(n > 0) || !Number(first.valeur)) return;
    const pctTotal = ((Number(last.valeur) - Number(first.valeur)) / Number(first.valeur)) * 100;
    const pctAn = ((Math.pow(Number(last.valeur) / Number(first.valeur), 1 / n) - 1) * 100);
    tendances.push({
      indicateur, lieu, code, pentePctAn: arrondi(pctAn, 1), pentePctTotale: arrondi(pctTotal, 1),
      base: base.map((b) => ({ date: String(b.date), affiche: b.affiche })),
      methode: `Taux de variation annuel moyen (TCAM) entre ${first.date} et ${last.date} sur ${base.length} millésimes lus (${base.map((b) => b.date).join(', ')}), soit ${fmtDec(pctTotal, 1)} % sur la période — calcul sur série réelle, aucune extrapolation.`,
      hypothese: 'Prolongement du rythme annuel observé à taux constant sur 12 mois : hypothèse [H], pas une prévision.',
      source, note,
    });
  };
  for (const l of ctx.lieux) {
    const parAn = ctx.dvfAnnees.byCode[String(l.code)];
    if (parAn?.[2024]?.median != null && parAn?.[2025]?.median != null && parAn[2024].median) {
      pousserTendance({
        indicateur: 'Prix DVF médian', lieu: l.nom, code: String(l.code || ''), unite: '€/m²', source: 'DVF files.data.gouv.fr',
        base: [{ date: '2024', valeur: parAn[2024].median, affiche: `${fmtInt(parAn[2024].median)} €/m²` }, { date: '2025', valeur: parAn[2025].median, affiche: `${fmtInt(parAn[2025].median)} €/m²` }],
        note: 'Deux millésimes DVF seulement : un pas, prudence.',
      });
    }
    const sx = ctx.inseeSeries?.byCode?.[String(l.code)];
    if (sx?.pop) {
      const annees = Object.keys(sx.pop).map(Number).sort((a, b) => a - b);
      const base = annees.map((an) => ({ date: an, valeur: sx.pop[an], affiche: `${fmtInt(sx.pop[an])} hab.` }));
      pousserTendance({ indicateur: 'Population municipale', lieu: l.nom, code: String(l.code || ''), base, source: 'INSEE — DS_POPULATIONS_HISTORIQUES (PMUN, API Melodi)' });
    }
    if (sx?.rev) {
      const annees = Object.keys(sx.rev).map(Number).sort((a, b) => a - b);
      const base = annees.map((an) => ({ date: an, valeur: sx.rev[an], affiche: `${fmtInt(sx.rev[an])} €/an` }));
      pousserTendance({ indicateur: 'Niveau de vie médian (FiLoSoFi)', lieu: l.nom, code: String(l.code || ''), base, source: 'INSEE-DGFiP-Cnaf-Cnav-CCMSA — FiLoSoFi base communale', note: 'Millésimes 2017–2021 comparables ; Filosofi 2 (2023) exclu car non comparable.' });
    }
  }
  const hypotheses = ctx.scenarios.flatMap((s) => (s.hypotheses || []).map((h) => ({ scenario: s.id, code: h.code, texte: h.texte, valeur: h.valeur })));

  // Film du débat : étapes lisibles, chacune avec sa vue de carte.
  const film = [];
  film.push({
    kind: 'intro', titre: 'Demande et zone', agent: 'Équipe ATLAS', tour: 0,
    texte: `${question}\n${SCENARIO_LABELS[scenario] || scenario || 'Dossier'} · ${ctx.lieux.map((l) => l.nom).join(', ')} · consulté le ${consult}`,
    indicateurId: null, focus: retenue ? { ...xy(retenue), zoom: 12.5 } : null,
  });
  for (const a of ctx.agents) {
    const ind = indicateurs.find((i) => i.agent === a.id);
    const q = (a.questions || [])[0] || null;
    const mes = (a.mesures || []).slice(0, 2).map((m) => `${m.libelle} : ${m.valeur} [${m.source}${m.date ? `, ${m.date}` : ''}]`).join(' — ');
    film.push({
      kind: 'question', titre: `${a.nom} — question et mesure`, agent: a.nom, tour: 1,
      texte: `${q ? `Question : « ${q} »\n` : ''}Mesuré : ${mes || a.echecs?.[0] || 'aucune mesure'}`,
      echec: (a.echecs || [])[0] || null, indicateurId: ind?.id || null,
      focus: retenue ? { ...xy(retenue), zoom: 12.9 } : null,
    });
  }
  const des = ctx.rapprochement.filter((r) => r.verdict === 'desaccord');
  const nonComp = ctx.rapprochement.filter((r) => ['perimetres_differents', 'source_indisponible', 'non_comparable'].includes(r.verdict));
  let texteRap;
  if (des.length) texteRap = des.map((r) => `Désaccord — ${r.lieu} / ${r.indicateur} : ${fmtDec(r.ecartPct, 1)} % d’écart. ${r.note || ''}`).join('\n');
  else if (ctx.rapprochement.length) texteRap = `Aucun désaccord chiffré sur ${ctx.rapprochement.length} recoupement(s).${nonComp.length ? ` ${nonComp.length} recoupement(s) non comparables (périmètre ou source).` : ''}`;
  else texteRap = 'Aucun recoupement chiffré disponible sur ce dossier (limite dite).';
  film.push({ kind: 'contradiction', titre: 'Rapprochement — ce qui se contredit', agent: 'Rapprochement des sources', tour: 1, texte: texteRap, indicateurId: 'ind-population', focus: retenue ? { ...xy(retenue), zoom: 12.5 } : null });
  film.push({
    kind: 'confrontation', titre: 'Tour 2 — confrontation', agent: 'Tous les agents', tour: 2,
    texte: ctx.agents.map((a) => `${a.nom} : ${a.tour2 || '—'}${(a.questionsTour2 || []).length ? ` Nouvelles questions : ${a.questionsTour2.map((q) => `« ${q} »`).join(' · ')}` : ''}`).join('\n'),
    indicateurId: null, focus: retenue ? { ...xy(retenue), zoom: 12.5 } : null,
  });
  for (const s of ctx.scenarios.slice(0, 3)) {
    const c = (s.calculs || []).slice(0, 2).map((x) => `${x.libelle} = ${typeof x.valeur === 'number' ? fmtInt(x.valeur) : x.valeur}${x.unite ? ` ${x.unite}` : ''}`).join(' ; ');
    film.push({
      kind: 'scenario', titre: `Scénario ${s.id} — ${s.titre}`, agent: 'Simulation et scénarios', tour: 2,
      texte: `Déclenché par (mesuré) : ${s.declencheur}\nHypothèses [H] : ${(s.hypotheses || []).map((h) => `${h.code} ${h.texte} (${h.valeur})`).join(' ; ')}\nCalcul [C] : ${c}\nIncertitudes : ${(s.incertitudes || []).join(' ')}`,
      indicateurId: null, terrain: true, focus: simulation?.site ? { lat: simulation.site.lat, lon: simulation.site.lon, zoom: simulation.zoom || 16000 } : null,
    });
  }
  if (!ctx.scenarios.length && simulation?.site) {
    film.push({ kind: 'terrain', titre: 'Vue terrain simulée', agent: 'Simulation et scénarios', tour: 2, texte: `${simulation.label} — ${simulation.points.length} point(s), ${simulation.flux.length} flux.`, indicateurId: null, terrain: true, focus: { lat: simulation.site.lat, lon: simulation.site.lon, zoom: simulation.zoom || 16000 } });
  }

  const echecs = [...new Set([
    ...(ctx.agents || []).flatMap((a) => a.echecs || []),
    ...(modelLog?.errors || []), ...(echecsEquipe || []),
    ...((ctx.recherchesAgent || []).filter((r) => !r.ok).map((r) => `Recherche « ${r.requete} » : ${r.echec}`)),
    ...(ctx.bodacc && !ctx.bodacc.ok ? [`BODACC indisponible : ${ctx.bodacc.echec || 'échec'} [${ctx.bodacc.code || 'ECHEC'}]`] : []),
    ...((ctx.inseeSeries?.errors || []).map((e) => `Séries INSEE : ${e}`)),
    ...((ctx.zonageArs?.errors || []).map((e) => `Zonage ARS : ${e}`)),
  ])].slice(0, 16);

  return {
    v: 1, nom: `${SCENARIO_LABELS[scenario] || 'Dossier'} — ${retenue?.nom || 'zone'}`, scenario, scenarioLabel: SCENARIO_LABELS[scenario] || scenario || 'Dossier',
    lieu: ctx.lieux.map((l) => l.nom), retenue: retenue?.nom || null, question: String(question || '').slice(0, 600), consult, tours: 1,
    agents: ctx.agents.map((a) => ({
      id: a.id, nom: a.nom, activePar: a.activePar || null, questionsSource: a.questionsSource || null,
      questions: (a.questions || []).slice(0, 2), questionsTour2: (a.questionsTour2 || []).slice(0, 2),
      mesures: (a.mesures || []).slice(0, 8).map((m) => ({ libelle: m.libelle, valeur: m.valeur, source: m.source, date: m.date || null, url: m.url || null })),
      echecs: (a.echecs || []).slice(0, 3), tour2: a.tour2 || null,
    })),
    indicateurs, film,
    passe: {
      series: seriesPasse, ouvertures,
      note: 'Seules les séries réellement portées par les sources lues sont affichées. Un point isolé n’est pas une tendance ; les millésimes absents ne sont pas extrapolés.',
    },
    futur: { projets, tendances, hypotheses },
    actualites: ctx.actualites ? {
      ok: !!ctx.actualites.ok, query: ctx.actualites.query, readAt: ctx.actualites.readAt || null, source: ctx.actualites.source || null, url: ctx.actualites.url || null,
      reason: ctx.actualites.reason || null, cache: ctx.actualites.cache || null, niveau: ctx.actualites.niveau || 'commune', descendu: ctx.actualites.descendu || null,
      requeteCommune: ctx.actualites.requeteCommune || null, requeteDepartement: ctx.actualites.requeteDepartement || null, essaiCommune: ctx.actualites.essaiCommune || null,
      niveaux: ctx.actualites.niveaux || ctx.descentePresse?.traces || null, descente: ctx.descentePresse || ctx.actualites.descente || null,
      echecs: (ctx.actualites.tried || []).filter((t) => !t.ok || t.code === 'VIDE').map((t) => ({ source: t.source, raison: t.reason, code: t.code || null })),
      articles: (ctx.actualites.articles || []).slice(0, 8).map((a) => ({ titre: a.title, url: a.url, domaine: a.domain || null, date: a.publishedAt || null })),
      bodacc: ctx.bodacc ? {
        ok: !!ctx.bodacc.ok, source: ctx.bodacc.source, url: ctx.bodacc.url || null, readAt: ctx.bodacc.readAt || null,
        code: ctx.bodacc.code || null, echec: ctx.bodacc.echec || null,
        faits: (ctx.bodacc.faits || []).slice(0, 6).map((f) => ({ date: f.date, dateEffet: f.dateEffet, type: f.type, detail: f.detail, commercant: f.commercant, ville: f.ville, url: f.url })),
      } : null,
    } : null,
    recherchesAgent: (ctx.recherchesAgent || []).map((r) => ({
      agent: r.agent, agentNom: r.agentNom, requete: r.requete, source: r.source, date: r.readAt || null, url: r.url || null,
      ok: !!r.ok, echec: r.echec || null, code: r.code || null, cache: r.cache || null,
      tried: (r.tried || []).map((t) => ({ source: t.source, ok: !!t.ok, code: t.code || null, raison: t.reason || null })),
      articles: (r.articles || []).slice(0, 5).map((a) => ({ titre: a.title, url: a.url, domaine: a.domain || null, date: a.publishedAt || null })),
    })),
    scenarios: ctx.scenarios.map((s) => ({ id: s.id, titre: s.titre, declencheur: s.declencheur, hypotheses: s.hypotheses || [], base: s.base || [], calculs: s.calculs || [], incertitudes: s.incertitudes || [] })),
    acces: ctx.acces?.ok ? { source: ctx.acces.source, license: ctx.acces.license, note: ctx.acces.note || null, appels: ctx.acces.appels || null, nonMesures: ctx.acces.nonMesures || null, codes: ctx.acces.codes || null } : null,
    echecs,
    outreMer: auditOutreMer(ctx.dept),
    comptes: comptes || null,
    modele: { disponibles: !!modelLog?.disponibles, calls: modelLog?.calls || 0, ok: modelLog?.ok || 0, provider: modelLog?.provider || null, model: modelLog?.model || null, erreurs: (modelLog?.errors || []).slice(0, 2) },
  };
}

/* ---------- Synthèse lisible ---------- */

function syntheseEquipe(ctx, { simulation, modelLog, sousRequetes = 0, comptes = null }) {
  const L = [];
  const nomsAgents = ctx.agents.map((a) => a.nom);
  L.push(`## Équipe d’agents — ${ctx.agents.length} agent(s), 2 tours`);
  const modeleTxt = modelLog.disponibles
    ? `**Modèle** : ${[modelLog.provider, modelLog.model].filter(Boolean).join(' · ') || 'modèle branché'} — ${modelLog.calls} appel(s) court(s) JSON (tour 1 questions, tour 2 confrontation), ${modelLog.ok} réussi(s).`
    : `**Modèle** : indisponible pour cette invocation (${modelLog.errors.slice(0, 2).join(' ; ') || 'aucun appel abouti'}) — les questions sont dérivées directement des chiffres mesurés, sans invention.`;
  L.push(modeleTxt);
  L.push(`**Budget réseau de cette invocation (équipe seule)** : ${sousRequetes} / ${MAX_NET} sous-requêtes comptées ; le moteur dossier tourne dans une invocation Worker séparée (passe côté client), donc chaque invocation reste loin du plafond plateforme.`);
  if (comptes) {
    L.push('**Comptes par source** : ' + (comptes.parSource.length ? comptes.parSource.map((s) => `${s.source} — ${s.appels} appel(s)${s.ms ? `, ${s.ms} ms` : ''}${s.caches.length ? `, cache : ${s.caches.join(' / ')}` : ''}${s.echecs.length ? `, échec : ${s.echecs.join(' / ')}` : ''}`).join(' ; ') : 'aucun appel') + '.');
    L.push('**Comptes par agent (par source)** : ' + (comptes.parAgent.length ? comptes.parAgent.map((a) => `${a.nom} — ${a.sources.length ? a.sources.map((s) => `${s.source} : ${s.appels}${s.cache ? ` (cache ${s.cache})` : ''}`).join(', ') : 'aucune lecture propre (chiffres du dossier moteur)'}`).join(' ; ') : 'aucun agent') + '.');
  }
  L.push(`**Agents actifs** : ${nomsAgents.join(' · ')}.`);
  const om = auditOutreMer(ctx.dept);
  if (om) {
    L.push(`**Outre-mer — ${om.nom} (${om.code}) : trous dits par source** (audit du ${'2026-12-24'}, aucun chiffre inventé) : ${om.lignes.join(' | ')}.`);
  }
  L.push('');
  L.push('| Agent | Ce qu’il a mesuré (chiffres réels) | Source et date | Échec / limite |');
  L.push('|---|---|---|---|');
  for (const a of ctx.agents) {
    const premieres = a.mesures.slice(0, 4).map((m) => `${m.libelle} : ${m.valeur}`).join(' ; ') || 'aucune mesure';
    const sources = [...new Set(a.mesures.map((m) => `${m.source}${m.date ? ` (${m.date})` : ''}`))].slice(0, 2).join(' ; ') || 'non mesuré';
    const echecs = a.echecs.length ? a.echecs.join(' ; ') : (a.mesures.length > 4 ? `+ ${a.mesures.length - 4} mesure(s) en détail ci-dessous` : 'aucun');
    L.push(`| **${a.nom}**${a.activePar ? ` _(allumé par : ${a.activePar})_` : ''} | ${premieres.replace(/\|/g, '/')} | ${sources.replace(/\|/g, '/')} | ${echecs.replace(/\|/g, '/').slice(0, 220)} |`);
  }
  L.push('');
  L.push('### Tour 1 — questions nées des résultats mesurés');
  for (const a of ctx.agents) {
    L.push(`- **${a.nom}** (${a.questionsSource}) : ${a.questions.map((q) => `« ${q} »`).join(' · ')}`);
  }
  L.push('');
  L.push('### Tour 2 — confrontation');
  for (const a of ctx.agents) {
    L.push(`- **${a.nom}** : ${a.tour2}${(a.questionsTour2 || []).length ? ` Nouvelles questions : ${a.questionsTour2.map((q) => `« ${q} »`).join(' · ')}` : ''}`);
  }
  L.push('');
  L.push('#### Rapprochement des sources');
  if (ctx.rapprochement.length) {
    L.push('| Lieu | Indicateur | Source A | Source B | Verdict |');
    L.push('|---|---|---|---|---|');
    for (const r of ctx.rapprochement) {
      const fmtS = (s) => `${s.valeur ?? '?'}${s.unite ? ` ${s.unite}` : ''} — ${s.nom}${s.date ? ` (${s.date})` : ''}`;
      const verdict = r.verdict === 'accord' ? 'accord' : r.verdict === 'desaccord' ? `**désaccord (${fmtDec(r.ecartPct, 1)} %)**` : r.verdict === 'perimetres_differents' ? 'périmètres différents' : r.verdict === 'source_indisponible' ? 'source indisponible' : 'non comparable';
      L.push(`| ${r.lieu} | ${r.indicateur} | ${fmtS(r.sourceA)} | ${fmtS(r.sourceB)} | ${verdict} |`);
    }
    const des = ctx.rapprochement.filter((r) => r.verdict === 'desaccord');
    if (des.length) L.push(`\n**Désaccords montrés tels quels** : ${des.map((r) => `${r.lieu} — ${r.indicateur} : ${fmtDec(r.ecartPct, 1)} % d’écart. ${r.note}`).join(' ')}`);
  } else L.push('- Aucun recoupement chiffré disponible sur ce dossier (limite dite).');
  L.push('');
  if (ctx.actualites) {
    L.push('### Actualités et Internet (web daté, URL citée)');
          if (ctx.actualites.ok) {
      L.push(`Recherche « ${ctx.actualites.query} » lue le ${ctx.actualites.readAt?.slice(0, 10)} via ${ctx.actualites.source} — ${ctx.actualites.articles?.length || 0} article(s) retenu(s)${ctx.actualites.cache?.hit ? ` (${ctx.actualites.cache.lecture})` : ''}${ctx.actualites.niveau && ctx.actualites.niveau !== 'commune' ? ` [descente : niveau ${ctx.actualites.niveau}]` : ''}.`);
      if (ctx.actualites.descendu) L.push(`- ${ctx.actualites.descendu}`);
      if (ctx.actualites.articles?.length) {
        for (const art of ctx.actualites.articles.slice(0, 8)) L.push(`- ${art.publishedAt ? art.publishedAt.slice(0, 10) : 'date non fournie'} — **${art.title}** — ${art.domain || ''} — ${art.url}`);
      } else L.push('- Aucun article trouvé pour cette requête : aucun fait n’est affirmé.');
      const failed = (ctx.actualites.tried || []).filter((t) => !t.ok || t.code === 'VIDE');
      if (failed.length) L.push(`- Échecs/limites des sources : ${failed.map((t) => `${t.source} (${t.reason || t.code})`).join(' ; ')}.`);
    } else {
      L.push(`- Recherche « ${ctx.actualites.query} » en échec le ${ctx.actualites.readAt?.slice(0, 10)} : ${ctx.actualites.reason || 'sources indisponibles'} (${(ctx.actualites.tried || []).map((t) => `${t.source}: ${t.reason} [${t.code || 'ECHEC'}]`).join(' ; ')}). Aucune actualité n’est inventée.`);
    }
    for (const r of ctx.recherchesAgent || []) {
      if (r.ok) {
        const failed = (r.tried || []).filter((t) => !t.ok);
        L.push(`- Recherche par métier « ${r.requete} » (${r.agentNom}) lue le ${r.readAt?.slice(0, 10)} via ${r.source} — ${r.articles?.length || 0} article(s)${r.cache?.hit ? ` (${r.cache.lecture})` : ''}${failed.length ? ` ; échec(s) : ${failed.map((t) => `${t.source} [${t.code || 'ECHEC'}]`).join(', ')}` : ''}.`);
        for (const art of (r.articles || []).slice(0, 3)) L.push(`  - ${art.publishedAt ? art.publishedAt.slice(0, 10) : 'date non fournie'} — ${art.title} — ${art.url}`);
      } else {
        L.push(`- Recherche par métier « ${r.requete} » (${r.agentNom}) en échec le ${r.readAt?.slice(0, 10)} : ${r.echec || 'sources indisponibles'}${r.code ? ` [${r.code}]` : ''}.`);
      }
    }
    if (ctx.bodacc) {
      if (ctx.bodacc.ok) {
        L.push(`- **BODACC officiel (${ctx.bodacc.readAt?.slice(0, 10)})** : ${ctx.bodacc.faits?.length || 0} annonce(s) datée(s) depuis 2025 à ${ctx.retenue?.nom || 'la commune'} (créations, ventes, radiations).`);
        for (const f of (ctx.bodacc.faits || []).slice(0, 4)) L.push(`  - ${f.date || 'date ?'} — ${f.type}${f.detail ? ` (${f.detail})` : ''} : ${f.commercant || '?'} — ${f.url || ''}`);
      } else {
        L.push(`- BODACC officiel en échec : ${ctx.bodacc.echec || 'source indisponible'} [${ctx.bodacc.code || 'ECHEC'}].`);
      }
    }
    if (ctx.actualitesProjets) {
      const s = ctx.actualitesProjets;
      L.push(`**Recherche ciblée projets/permis/chantiers** (« ${s.query} ») : ${s.ok ? `${s.articles.length} article(s) via ${s.source}` : `échec — ${s.reason}`}.`);
    }
    L.push('');
  }
  if (ctx.zonageArs?.meta && Object.keys(ctx.zonageArs.byCode || {}).length) {
    L.push('### Zonage ARS médecins (donnée ouverte, arrêtés régionaux)');
    L.push(`Source : ${ctx.zonageArs.meta.source} — producteur ${ctx.zonageArs.meta.producteur || 'Atlasanté'}, licence ${ctx.zonageArs.meta.licence || 'Licence Ouverte 2.0'}, mise à jour ${ctx.zonageArs.meta.dateMaj || 'non renseignée'}.`);
    for (const l of ctx.lieux) {
      const z = ctx.zonageArs.byCode?.[String(l.code)] || l.zonageArs;
      if (!z) continue;
      L.push(`- ${l.nom} : ${libelleZonageArs(z.niveau)}${z.dateArrete ? ` — arrêté du ${z.dateArrete}` : ''}${z.tvsLib ? ` — territoire de vie-santé ${z.tvsLib}` : ''}.`);
    }
    L.push('Aucun seuil numérique n’est calculé par ATLAS : le classement est celui de l’arrêté ARS publié.');
    L.push('');
  }
  L.push('### Scénarios proposés par l’équipe (chiffrés sur les données réelles lues)');
  if (!ctx.scenarios.length) {
    L.push('- Aucun scénario chiffrable : les chiffres de base manquent (non mesuré). Aucune hypothèse n’est inventée pour combler.');
  } else {
    for (const s of ctx.scenarios) {
      L.push(`#### Scénario ${s.id} — ${s.titre}`);
      L.push(`- **Déclenché par (mesuré)** : ${s.declencheur}`);
      L.push(`- **Hypothèses [H]** : ${s.hypotheses.map((h) => `${h.code} — ${h.texte} (${h.valeur})`).join(' ; ')}`);
      L.push(`- **Base mesurée [R]** : ${s.base.map((b) => `${b.libelle} = ${typeof b.valeur === 'number' ? fmtInt(b.valeur) : b.valeur}${b.unite ? ` ${b.unite}` : ''} [${b.source}${b.date ? `, ${b.date}` : ''}]`).join(' ; ')}`);
      L.push(`- **Résultats calculés [C]** : ${s.calculs.map((c) => `${c.libelle} = ${typeof c.valeur === 'number' ? fmtInt(c.valeur) : c.valeur}${c.unite ? ` ${c.unite}` : ''} (${c.formule})`).join(' ; ')}`);
      L.push(`- **Incertitudes** : ${s.incertitudes.join(' ')}`);
    }
  }
  if (ctx.acces?.appels?.length) {
    L.push('');
    L.push(`**Matrice OSRM découpée** (origine + 8 destinations maximum par appel, aucun plafond à 8 communes) : ${ctx.acces.appels.map((a) => `appel ${a.lot} — ${a.destinations.length} destination(s) (${a.destinations.join(', ')}) : ${a.ok ? `${a.ms ?? a.wallMs ?? '?'} ms, ${a.sousRequetes} sous-requête(s)` : `échec [${a.error}]`}`).join(' ; ')}.${ctx.acces.nonMesures?.length ? ` Communes non mesurées : ${ctx.acces.nonMesures.map((n) => `${n.nom} (${n.raison})`).join(' ; ')}.` : ''}`);
  }
  if (simulation) {
    L.push('');
    L.push(`**Vue simulation terrain** : ${simulation.label} — site au centre de ${simulation.site.nom} (${fmtDec(simulation.site.lat, 4)}, ${fmtDec(simulation.site.lon, 4)}), ${simulation.points.filter((p) => p.kind === 'concurrent').length} concurrent(s) repéré(s), ${simulation.flux.length} flux. Autres couches éteintes, bâtiments réels BD TOPO et relief ; bouton « Quitter la simulation » pour revenir à la carte normale.`);
  }
  const echecsTous = [...new Set([...ctx.agents.flatMap((a) => a.echecs), ...ctx.modelLog.errors])];
  if (echecsTous.length) {
    L.push('');
    L.push('**Échecs et limites montrés tels quels**');
    for (const e of echecsTous) L.push(`- ${e}`);
  }
  return L.join('\n');
}
