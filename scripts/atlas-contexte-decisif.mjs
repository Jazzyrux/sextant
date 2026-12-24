// Étape 75 — passe « contexte décisif » : six spécialistes qui décident eux-mêmes de leurs
// questions et de leurs sources, puis simulation en masse locale (50 000 tirages, graine fixe).
// Règle absolue : aucun fait inventé. Une source absente est dite « non trouvé » avec le chemin tenté.
import { createHash } from 'node:crypto';
import { dimensionConstructibilite } from './atlas-constructibilite.mjs';

export const NB_SCENARIOS = 50000;
const TIMEOUT_MS = 9000;

// Rôles, jamais de questions ni de sources figées par pays : le spécialiste reçoit le lieu, le métier,
// la date, ce que les autres agents ont trouvé, puis formule sa question et découvre ses sources.
export const ROLES_CONTEXTE = Object.freeze([
  { id: 'urbanisme', nom: 'Urbanisme et quartier à venir', responsable: 'projets urbains, permis, logements attendus, PLU, rénovation urbaine', verifie: 'les permis, opérations et zones à urbaniser datés autour du lieu, le nombre de logements et leur distance', rend: 'projet, nombre de logements si publié, date, distance, source et URL', interdit: 'inventer un projet, un nombre de logements ou une date' },
  { id: 'chantiers', nom: 'Chantiers et circulation', responsable: 'travaux, gares, voiries coupées, alertes trafic', verifie: 'les chantiers et blocages datés qui touchent le lieu, leur durée, leur emprise et leur distance', rend: 'chantier, gare ou voie, durée et emprise si publiées, distance, source et URL', interdit: 'supposer une durée ou un report de trafic non publié' },
  { id: 'meteo', nom: 'Météo et climat', responsable: 'prévision court terme, vigilance, normales et événements extrêmes', verifie: 'la météo réelle à la date et sur les jours à venir, les normales mensuelles et un événement (gel, pluie forte, canicule)', rend: 'températures, précipitations, normales mensuelles, date et maille', interdit: 'fabriquer une normale ou annoncer une vigilance non lue' },
  { id: 'politique', nom: 'Politique et collectivité', responsable: 'majorité en place, dernier scrutin, délibérations et orientations', verifie: 'le dernier scrutin ou la majorité publiée et les délibérations ou orientations datées trouvées', rend: 'date du scrutin, majorité ou délibération, source et URL', interdit: 'déduire une majorité ou une orientation sans résultat publié' },
  { id: 'saisonnalite', nom: 'Saisonnalité', responsable: 'séries mensuelles réelles et niveau d’incertitude', verifie: 'une série mensuelle réelle (ventes, fréquentation, climat) sur le lieu ou à la maille supérieure', rend: 'courbe mensuelle, source, date, maille utilisée et incertitude', interdit: 'inventer une saisonnalité commerciale sans série mensuelle' },
  { id: 'inegalites', nom: 'Quartiers inégaux', responsable: 'revenus et pauvreté à l’IRIS, QPV, comparaison au reste de la commune', verifie: 'les IRIS proches, leur revenu médian et leur pauvreté comparés à la commune', rend: 'quartier le plus riche et le plus pauvre, revenu médian, pauvreté, distance et source', interdit: 'nommer un quartier sans donnée IRIS publiée' },
]);

const norm = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, ' ').replace(/\s+/g, ' ').trim();
const todayIso = () => new Date().toISOString().slice(0, 10);
const r1 = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n) * 10) / 10 : null);
const r2 = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n) * 100) / 100 : null);
const fmtInt = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n)).toLocaleString('fr-FR') : '?');

const IRIS_FILES = [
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
function fichierIris(dept) {
  const key = `${String(dept || '').toUpperCase().padStart(2, '0')}00000`;
  return IRIS_FILES.find((x) => key >= x.first && key <= x.last)?.file || null;
}
function haversine(a, b) {
  const R = 6371, rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function centroide(p) {
  const ring = Array.isArray(p?.[0]?.[0]) ? p[0] : p;
  if (!Array.isArray(ring) || !ring.length) return null;
  let lon = 0, lat = 0, n = 0;
  for (const pt of ring) { if (Array.isArray(pt) && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1]))) { lon += Number(pt[0]); lat += Number(pt[1]); n += 1; } }
  return n ? { lon: lon / n, lat: lat / n } : null;
}
function nearestOnParts(parts, point) {
  let best = null;
  for (const part of parts || []) for (const pt of part || []) {
    if (!Array.isArray(pt)) continue;
    const d = haversine(point, { lat: Number(pt[1]), lon: Number(pt[0]) });
    if (!best || d < best.km) best = { km: d, lat: Number(pt[1]), lon: Number(pt[0]) };
  }
  return best;
}
function hashGraine(s) { return parseInt(createHash('sha256').update(String(s)).digest('hex').slice(0, 8), 16) >>> 0; }
function mulberry32(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* ---------- Lecteur réseau borné, compté par source et par agent ---------- */
function createContexteReader({ env, requestUrl, fetchImpl, maxNet = 8 }) {
  let used = 0; const journal = []; const assetMemo = new Map();
  const base = requestUrl || 'https://atlas.internal/';
  const limit = Math.max(1, Math.min(10, Number(maxNet) || 8));
  let agent = 'contexte';
  const log = (source, appels, extra = {}) => journal.push({ agent, source, appels, ms: Math.max(0, Math.round(extra.ms || 0)), cache: extra.cache || null, ok: extra.ok !== false, echec: extra.echec || null });
  async function assetJson(path) {
    if (assetMemo.has(path)) { log(`référentiel statique ${path.replace('/atlas/referentiels/', '')}`, 0, { cache: 'mémoire de l’invocation' }); return assetMemo.get(path); }
    if (used >= limit) { log(`référentiel statique ${path.replace('/atlas/referentiels/', '')}`, 0, { ok: false, echec: 'BUDGET' }); throw new Error('budget de sous-requêtes du contexte atteint'); }
    if (!env?.ASSETS?.fetch) throw new Error('actifs statiques non reliés');
    used += 1; const t0 = Date.now();
    try {
      const res = await env.ASSETS.fetch(new Request(new URL(path, base), { method: 'GET' }));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json(); assetMemo.set(path, data);
      log(`référentiel statique ${path.replace('/atlas/referentiels/', '')}`, 1, { ms: Date.now() - t0 });
      return data;
    } catch (e) { log(`référentiel statique ${path.replace('/atlas/referentiels/', '')}`, 1, { ms: Date.now() - t0, ok: false, echec: String(e.message || e).slice(0, 40) }); throw e; }
  }
  async function urlFetch(url, { libelle = 'source', timeoutMs = TIMEOUT_MS, headers = {}, method = 'GET', body = undefined } = {}) {
    if (used >= limit) { log(libelle, 0, { ok: false, echec: 'BUDGET' }); const e = new Error('budget de sous-requêtes du contexte atteint'); e.code = 'BUDGET'; throw e; }
    used += 1; const t0 = Date.now(); const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, { method, body, signal: ctrl.signal, redirect: 'follow', headers: { Accept: 'application/json', 'User-Agent': 'ATLAS/1.0 (contexte-decisif)', ...headers } });
      if (!res.ok) {
        let bodyStart = null;
        try { bodyStart = (await res.text()).slice(0, 200); } catch { /* corps illisible */ }
        const e = new Error(`HTTP ${res.status}`);
        e.code = `HTTP_${res.status}`;
        e.status = res.status;
        e.wwwAuthenticate = res.headers.get('www-authenticate') || null;
        e.bodyStart = bodyStart;
        throw e;
      }
      log(libelle, 1, { ms: Date.now() - t0 }); return res;
    } catch (e) {
      log(libelle, 1, { ms: Date.now() - t0, ok: false, echec: String(e.code || e.message || e).slice(0, 40) });
      if (!e.code) e.code = e.name === 'AbortError' ? 'TIMEOUT' : 'RESEAU';
      throw e;
    } finally { clearTimeout(timer); }
  }
  return { assetJson, urlFetch, note: (source, extra = {}) => log(source, 0, extra), setAgent: (a) => { agent = a || 'contexte'; }, get used() { return used; }, get journal() { return journal; }, get limit() { return limit; } };
}

function lieuDe(dossier, options = {}) {
  const rows = dossier?.rows || dossier?.resultats || dossier?.candidats || [];
  const best = rows.find((r) => String(r.code || r.commune?.code || '') === String(dossier?.bestCode || '')) || rows[0] || {};
  const commune = best.commune || best;
  const centre = commune.centre || best.centre || {};
  const lat = Number(centre.lat ?? centre.coordinates?.[1] ?? options.lat);
  const lon = Number(centre.lon ?? centre.coordinates?.[0] ?? options.lon);
  const dept = String(dossier?.dept || options.dept || best.dept || '').toUpperCase();
  const nom = options.lieu || commune.nom || best.nom || dossier?.nom || 'lieu';
  const pays = options.pays || (/^(0[1-9]|[1-8]\d|9[0-5]|2[AB]|97[1-6])$/.test(dept) ? 'France' : dept ? 'France' : 'pays non déterminé');
  return { nom, code: String(commune.code || best.code || ''), lat: Number.isFinite(lat) ? lat : null, lon: Number.isFinite(lon) ? lon : null, dept, deptLabel: dossier?.deptLabel || null, pays, rows: rows.length, metier: dossier?.scenario || null, question: options.question || '' };
}

function extraireActualites(dossier) {
  const e = dossier?.equipe || {};
  const out = [];
  const push = (a, agent) => { if (!a?.url || out.some((x) => x.url === a.url)) return; out.push({ titre: String(a.title || a.titre || '').slice(0, 180), url: a.url, date: String(a.publishedAt || a.date || '').slice(0, 10) || null, source: a.source || a.domain || a.luePar || 'presse', agent: agent || 'actualites', requete: a.requete || null }); };
  for (const a of e.actualites?.articles || []) push(a, 'actualites');
  for (const r of e.recherchesAgent || []) for (const a of r.articles || []) push(a, r.agent);
  for (const p of e.projets || []) if (p.url) push({ ...p, title: p.title || p.titre, publishedAt: p.publishedAt }, p.agent);
  return out;
}

/* ---------- Six dimensions : lecture des faits réels ---------- */
async function lireIrisQuartiers(reader, lieu, dossier, officiel = null) {
  const out = { ok: false, source: 'INSEE RP 2022 + FiLoSoFi 2021 à l’IRIS', date: '2022 / 2021', maille: 'IRIS', quartiers: [], commune: null, fallback: null, reference: null, errors: [] };
  if (lieu.pays !== 'France' || !lieu.dept || !/^(\d{5}|2[AB]\d{3})$/i.test(lieu.code)) { out.errors.push('IRIS : hors France ou code commune absent — source cherchée : recensement national / portail open data local.'); return out; }
  const pack = officiel?.data?.iris;
  let sourceNom = out.source, sourceDate = out.date;
  try {
    let feats = [];
    if (pack?.communes) {
      // Agrégat statique national inclus dans officiel-XX.json : zéro sous-requête réseau.
      const key = String(lieu.code).slice(0, 5);
      const exact = pack.communes[key] || [];
      if (exact.length) feats = exact;
      else {
        const nomLieu = norm(lieu.nom);
        for (const arr of Object.values(pack.communes)) for (const f of arr) {
          const m = norm(f.m);
          if (m === nomLieu || (nomLieu && m.startsWith(`${nomLieu} `))) feats.push(f);
        }
      }
      sourceNom = pack.source?.nom || out.source; sourceDate = pack.source?.date || out.date;
    } else {
      const file = fichierIris(lieu.dept);
      if (!file) { out.errors.push(`IRIS : aucun fichier pour le département ${lieu.dept}`); return out; }
      const data = await reader.assetJson(`/atlas/referentiels/${file}`);
      const nomLieu = norm(lieu.nom);
      feats = (data.features || []).filter((f) => {
        if (String(f.d) !== lieu.dept) return false;
        const m = norm(f.m);
        return String(f.i || '').startsWith(lieu.code) || m === nomLieu || (nomLieu && m.startsWith(`${nomLieu} `));
      });
    }
    out.source = sourceNom; out.date = sourceDate;
    const qs = [];
    for (const f of feats) {
      const c = Number.isFinite(Number(f.lat)) && Number.isFinite(Number(f.lon)) ? { lat: Number(f.lat), lon: Number(f.lon) } : centroide(f.p);
      if (!c) continue;
      const km = lieu.lat != null && lieu.lon != null ? haversine({ lat: lieu.lat, lon: lieu.lon }, c) : null;
      const rev = Number(f.r), pau = Number(f.z);
      qs.push({ code: String(f.i), nom: String(f.l || f.m || '').split(' · ')[0].trim() || String(f.m || 'IRIS'), commune: f.m || lieu.nom, population: Number(f.n) || null, revenuMedian: Number.isFinite(rev) && rev > 0 ? rev : null, tauxPauvrete: Number.isFinite(pau) && pau > 0 ? pau : null, lat: r2(c.lat), lon: r2(c.lon), distanceKm: r1(km) });
    }
    out.quartiers = qs;
    const avecRev = qs.filter((q) => q.revenuMedian != null);
    if (avecRev.length) {
      const agg = documentAgg(qs);
      out.commune = agg;
      const tries = [...avecRev].sort((a, b) => b.revenuMedian - a.revenuMedian);
      out.plusRiche = tries[0]; out.plusPauvre = tries[tries.length - 1];
      out.ok = true;
    } else {
      // Repli à l’échelle réellement publiée : commune (FiLoSoFi base communale), puis département (base départementale Q221).
      const key = String(lieu.code).slice(0, 5);
      const rc = pack?.revenuCommune?.[key] || null;
      const rd = pack?.revenuDept || null;
      const rm = officiel?.data?.revenuMetro || null;
      if (rc?.r > 0) {
        out.commune = { population: qs.reduce((s, q) => s + (Number(q.population) || 0), 0) || null, revenuMedian: Number(rc.r), tauxPauvrete: null, iris: qs.length };
        out.fallback = { echelle: 'commune', annee: rc.an || 2021, libelle: `revenu commune ${rc.an || 2021}, INSEE FiLoSoFi, IRIS non publié` };
        out.source = 'INSEE FiLoSoFi 2021 — base communale (IRIS non publié)'; out.date = String(rc.an || 2021);
        out.reference = rd?.r > 0 ? { echelle: 'département', libelle: `médiane départementale ${rd.an || 2021}`, revenuMedian: Number(rd.r), annee: rd.an || 2021 } : null;
        out.ok = true;
      } else if (rd?.r > 0) {
        out.commune = { population: qs.reduce((s, q) => s + (Number(q.population) || 0), 0) || null, revenuMedian: Number(rd.r), tauxPauvrete: null, iris: qs.length };
        out.fallback = { echelle: 'departement', annee: rd.an || 2021, libelle: `revenu département ${rd.an || 2021}, INSEE FiLoSoFi, IRIS et commune non publiés` };
        out.source = 'INSEE FiLoSoFi 2021 — base départementale (Q221)'; out.date = String(rd.an || 2021);
        out.reference = rm?.r > 0 ? { echelle: 'France métropolitaine', libelle: 'médiane France métropolitaine 2021', revenuMedian: Number(rm.r), annee: 2021 } : null;
        out.ok = true;
      } else {
        const motif = /^97[1-6]|^98[4-8]/.test(String(lieu.dept)) && !/^97[24]$/.test(String(lieu.dept))
          ? 'FiLoSoFi n’est pas diffusé par l’INSEE pour ce territoire (Guadeloupe/Guyane/Mayotte/COM hors Martinique et La Réunion)'
          : 'aucune valeur publiée pour cette commune dans FiLoSoFi base communale ou départementale';
        out.errors.push(`IRIS : aucun revenu médian publié pour cette commune (${feats.length} IRIS lus ; sources essayées : FiLoSoFi IRIS, base communale, base départementale Q221, recensement INSEE sans revenu, data.gouv.fr sans jeu de revenu couvrant ce territoire ; constat daté du ${todayIso()}) — ${motif}.`);
        out.raisonDate = todayIso();
      }
    }
  } catch (e) { out.errors.push(`IRIS indisponible : ${e.message}`); }
  return out;
}
function documentAgg(qs) {
  let pop = 0, rev = 0, w = 0, pauv = 0, wp = 0;
  for (const q of qs) { const n = Number(q.population) || 0; pop += n; if (q.revenuMedian != null && n) { rev += q.revenuMedian * n; w += n; } if (q.tauxPauvrete != null && n) { pauv += q.tauxPauvrete * n; wp += n; } }
  return { population: pop || null, revenuMedian: w ? rev / w : null, tauxPauvrete: wp ? pauv / wp : null, iris: qs.length };
}

async function lireMeteo(reader, lieu, date, officiel = null) {
  const out = { ok: false, source: 'Open-Meteo Forecast API (modèle public mondial)', url: null, date, current: null, daily: null, normales: null, errors: [] };
  if (lieu.lat == null || lieu.lon == null) { out.errors.push('Météo : coordonnées du lieu absentes.'); return out; }
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lieu.lat}&longitude=${lieu.lon}&current=temperature_2m,precipitation&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=auto&forecast_days=5`;
  out.url = url;
  try {
    const res = await reader.urlFetch(url, { libelle: 'Open-Meteo Forecast (API publique mondiale)' });
    const data = await res.json();
    out.current = data.current ? { date: data.current.time, temperature: r1(data.current.temperature_2m), precipitation: r1(data.current.precipitation) } : null;
    out.daily = data.daily ? { dates: data.daily.time || [], tMax: data.daily.temperature_2m_max || [], tMin: data.daily.temperature_2m_min || [], precip: data.daily.precipitation_sum || [] } : null;
    out.ok = !!(out.current || out.daily);
    out.readAt = new Date().toISOString();
  } catch (e) { out.errors.push(`Open-Meteo : ${e.message}${e.code ? ` [${e.code}]` : ''}`); }
  // Normales mensuelles réelles : referentiel statique Open-Meteo Climate 1991-2020 (maille département, chef-lieu).
  if (!lieu.dept) { out.errors.push('Normales climatiques : maille départementale absente hors France.'); return out; }
  try {
    const ref = officiel?.data?.normales
      ? { source: officiel.data.meta?.normales?.source, sourceUrl: officiel.data.meta?.normales?.sourceUrl, readAt: officiel.data.meta?.normales?.readAt, records: [officiel.data.normales] }
      : await reader.assetJson('/atlas/referentiels/open-meteo-normales-1991-2020.json');
    const rec = (ref.records || []).find((x) => String(x.dep) === String(lieu.dept)) || null;
    if (rec) {
      out.normales = { source: ref.source, url: ref.sourceUrl, date: ref.readAt?.slice(0, 10) || '2026-12-15', maille: `département ${rec.dep} — chef-lieu ${rec.nom}`, monthlyTemp: rec.monthlyTemp, annualTemp: rec.annualTemp, note: 'modèle climatique MRI_AGCM3_2_S (CMIP6), pas des normales observées Météo-France' };
    } else {
      out.errors.push(`Normales climatiques : aucun point pour le département ${lieu.dept} (maille supérieure indisponible).`);
      // Étape 79 — fermeture du reste 78 : climatologie mensuelle réelle NASA POWER au point (Saint-Martin, Saint-Barthélemy, TAAF 984).
      if (Number.isFinite(Number(lieu.lat)) && Number.isFinite(Number(lieu.lon))) {
        const u = `https://power.larc.nasa.gov/api/temporal/climatology/point?parameters=T2M&community=RE&longitude=${lieu.lon}&latitude=${lieu.lat}&format=JSON`;
        try {
          const resN = await reader.urlFetch(u, { libelle: 'NASA POWER — climatologie mensuelle (T2M) au point', headers: { Accept: 'application/json' }, timeoutMs: 9000 });
          const jN = await resN.json();
          const t = jN?.properties?.parameter?.T2M || null;
          const moisN = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
          const monthlyTemp = moisN.map((m) => Number(t?.[m]));
          if (monthlyTemp.every((x) => Number.isFinite(x))) {
            out.normales = { source: 'NASA POWER — climatologie mensuelle (T2M, NASA Langley)', url: u, date: date || new Date().toISOString().slice(0, 10), maille: `point ${r2(lieu.lat)}, ${r2(lieu.lon)} (climatologie mensuelle NASA POWER)`, monthlyTemp, annualTemp: Number.isFinite(Number(t.ANN)) ? Number(t.ANN) : monthlyTemp.reduce((a, b) => a + b, 0) / 12, note: 'climatologie mensuelle NASA POWER (température à 2 m, moyenne 1991-2020 environ), remplacement réel de la maille départementale absente ; pas une série d’observations Météo-France' };
            out.errors = out.errors.filter((x) => !/Normales climatiques/.test(x));
          } else out.errors.push('NASA POWER : réponse sans 12 mois T2M exploitables.');
        } catch (eN) { out.errors.push(`NASA POWER : ${eN.message}${eN.code ? ` [${eN.code}]` : ''}`); }
      }
    }
  } catch (e) { out.errors.push(`Normales climatiques : ${e.message}`); }
  return out;
}

async function lireEau(reader, lieu, officiel = null) {
  const out = { ok: false, source: null, url: null, station: null, hauteurMm: null, hauteurCm: null, minMm: null, maxMm: null, dateObs: null, troncon: null, seuils: null, errors: [], cheminTente: [] };
  if (lieu.pays !== 'France') {
    out.cheminTente.push('Hub\'Eau hydrométrie : hors France, connecteur national non appliqué ; source cherchée : portail open data du pays via web/CKAN');
    out.errors.push('Hauteur d’eau : hors France, aucun connecteur hydrométrique local découvert pour ce lieu.');
    return out;
  }
  // 1) Tronçon Vigicrues le plus proche (agrégat départemental statique, repli référentiel national).
  try {
    const vp = officiel?.data?.vigicrues;
    const vg = vp?.features ? { provider: vp.provider || 'Vigicrues / SCHAPI', sourceUrl: vp.sourceUrl, writtenAt: vp.writtenAt, features: vp.features } : await reader.assetJson('/atlas/referentiels/vigicrues.json');
    let best = null;
    for (const f of vg.features || []) {
      const n = nearestOnParts(f.parts, { lat: lieu.lat, lon: lieu.lon });
      if (n && (!best || n.km < best.km)) best = { ...n, label: f.label, niveau: f.niveau || null, cours: f.cours || null };
    }
    if (best && best.km <= 25) out.troncon = { label: best.label, distanceKm: r1(best.km), lat: r2(best.lat), lon: r2(best.lon), niveauVigicrues: best.niveau || null, source: vg.provider || 'Vigicrues / SCHAPI', url: vg.sourceUrl, date: vg.writtenAt || '2026-12-15' };
  } catch (e) { out.errors.push(`Vigicrues (géométrie) : ${e.message}`); out.cheminTente.push('référentiel vigicrues.json'); }
  if (lieu.lat == null || lieu.lon == null) { out.errors.push('Hauteur d’eau : coordonnées absentes.'); return out; }
  const pre = officiel?.data?.hydroStations;
  let st = null;
  try {
    if (pre && Object.prototype.hasOwnProperty.call(pre, lieu.code)) {
      const p = pre[lieu.code];
      if (p) st = { code: p.code, nom: p.nom, lat: Number(p.lat), lon: Number(p.lon), km: Number(p.km), cours: p.cours || null };
      else out.errors.push('Hub’Eau : aucune station à moins de 20 km (précalcul national des 6 578 stations).');
    } else {
      const stationsUrl = `https://hubeau.eaufrance.fr/api/v2/hydrometrie/referentiel/stations?latitude=${lieu.lat}&longitude=${lieu.lon}&distance=20&size=10`;
      out.cheminTente.push(stationsUrl);
      const res = await reader.urlFetch(stationsUrl, { libelle: 'Hub’Eau hydrométrie — stations (API v2)' });
      const data = await res.json();
      const list = (data.data || []).map((s) => {
        const lat = Number(s.latitude_station), lon = Number(s.longitude_station);
        return { code: s.code_station, nom: s.libelle_station, lat, lon, km: Number.isFinite(lat) && Number.isFinite(lon) ? haversine({ lat: lieu.lat, lon: lieu.lon }, { lat, lon }) : null, cours: s.libelle_cours_eau || null };
      }).filter((s) => s.code);
      list.sort((a, b) => (a.km ?? 1e9) - (b.km ?? 1e9));
      st = list[0] || null;
      if (!st) out.errors.push('Hub’Eau : aucune station à moins de 20 km.');
    }
    if (!st) return out;
    const obsUrl = `https://hubeau.eaufrance.fr/api/v2/hydrometrie/observations_tr?code_entite=${encodeURIComponent(st.code)}&grandeur_hydro=H&size=200&sort=desc`;
    out.cheminTente.push(obsUrl);
    const res2 = await reader.urlFetch(obsUrl, { libelle: 'Hub’Eau hydrométrie — observations (API v2)' });
    const obs = await res2.json();
    const rows = (obs.data || []).filter((o) => o.grandeur_hydro === 'H' && (!o.code_station || o.code_station === st.code) && Number.isFinite(Number(o.resultat_obs)) && Number(o.resultat_obs) > 0 && Number(o.resultat_obs) < 50000);
    const vals = rows.map((o) => Number(o.resultat_obs));
    if (vals.length) {
      const last = rows[0];
      out.ok = true;
      out.source = 'Hub’Eau hydrométrie (Eaufrance / OFB) — API v2';
      out.url = obsUrl;
      out.station = { code: st.code, nom: st.nom, cours: st.cours, lat: r2(st.lat), lon: r2(st.lon), distanceKm: r1(st.km) };
      out.hauteurMm = Math.round(last.resultat_obs);
      out.hauteurCm = r1(last.resultat_obs / 10);
      out.minMm = Math.round(Math.min(...vals));
      out.maxMm = Math.round(Math.max(...vals));
      out.nObs = vals.length;
      out.dateObs = last.date_obs || last.date_fin_serie || null;
      out.qualification = last.libelle_qualification_obs || null;
      out.seuils = await lireSeuilsCrue(reader, st.code);
    } else out.errors.push('Hub’Eau : station trouvée mais aucune observation de hauteur H publiée.');
  } catch (e) {
    out.errors.push(`Hub’Eau hydrométrie : ${e.message}${e.code ? ` [${e.code}]` : ''}`);
  }
  return out;
}

async function lireSeuilsCrue(reader, codeStation) {
  const out = { ok: false, source: 'HydroPortail (SC Vigicrues / Eaufrance) — seuils de la station', url: `https://www.hydro.eaufrance.fr/stationhydro/${encodeURIComponent(codeStation)}/seuils`, valeurs: [], errors: [] };
  try {
    const res = await reader.urlFetch(out.url, { libelle: 'HydroPortail — seuils de crue (page station)', headers: { Accept: 'text/html,application/xhtml+xml' }, timeoutMs: TIMEOUT_MS });
    const html = await res.text();
    const m = html.match(/data-threshold-values="([^"]+)"/);
    if (!m) { out.errors.push('HydroPortail : bloc valeurs de seuils absent de la page station.'); return out; }
    const decoded = m[1].replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&');
    const list = JSON.parse(decoded);
    out.valeurs = (Array.isArray(list) ? list : []).map((x) => ({ valeurMm: Number(x.value), tolerance: Number(x.tolerance) || 0, activationDate: x.activationDate ? String(x.activationDate).slice(0, 10) : null, desactivationDate: x.deactivationDate ? String(x.deactivationDate).slice(0, 10) : null, stationCode: x.stationCode || codeStation })).filter((x) => Number.isFinite(x.valeurMm) && x.valeurMm > 0);
    out.ok = out.valeurs.length > 0;
    if (!out.ok) out.errors.push('HydroPortail : aucun seuil de hauteur publié pour cette station.');
  } catch (e) { out.errors.push(`HydroPortail seuils : ${e.message}${e.code ? ` [${e.code}]` : ''}`); }
  return out;
}

/* ---------- Étape 76 : registres officiels France, sans appel réseau par registre ---------- */
async function lireRegistresOfficiels(reader, lieu) {
  const out = { ok: false, source: 'Référentiels officiels compacts (RNE, QPV 2024, Omphale 2026, Eurostat)', data: null, errors: [] };
  if (lieu.pays !== 'France' || !lieu.dept) return out;
  try {
    const data = await reader.assetJson(`/atlas/referentiels/officiel/officiel-${String(lieu.dept).toUpperCase()}.json`);
    out.data = data; out.ok = true; out.readAt = data.readAt || null; out.url = data.meta?.rne?.dataset || data.meta?.qpv?.url || null;
  } catch (e) { out.errors.push(`registres officiels ${lieu.dept} : ${e.message}`); }
  return out;
}
function matchQpvCommune(q, lieu) {
  const n = norm(lieu.nom);
  return q.codeCom === lieu.code || norm(q.commune) === n || norm(q.commune).startsWith(`${n} `);
}

/* ---------- OpenStreetMap / Overpass : chantiers réels + gares proches ---------- */
async function lireOsmChantiers(reader, lieu) {
  const out = { ok: false, source: 'OpenStreetMap (Overpass API)', url: null, date: null, timestamp: null, constructions: [], gares: [], errors: [] };
  if (lieu.lat == null || lieu.lon == null) { out.errors.push('OSM : coordonnées absentes.'); return out; }
  const q = `[out:json][timeout:20];(nwr["construction"](around:6000,${lieu.lat},${lieu.lon});nwr["highway"="construction"](around:6000,${lieu.lat},${lieu.lon});nwr["landuse"="construction"](around:6000,${lieu.lat},${lieu.lon});nwr["railway"="construction"](around:6000,${lieu.lat},${lieu.lon});node["railway"="station"](around:15000,${lieu.lat},${lieu.lon}););out geom 60;`;
  const endpoints = ['https://overpass.openstreetmap.fr/api/interpreter', 'https://overpass-api.de/api/interpreter'];
  let json = null;
  for (let i = 0; i < endpoints.length; i++) {
    const endpoint = endpoints[i];
    try {
      const res = await reader.urlFetch(endpoint, { libelle: `OpenStreetMap Overpass (${i === 0 ? 'principal' : 'repli'})`, method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: `data=${encodeURIComponent(q)}`, timeoutMs: 12000 });
      json = await res.json(); out.url = endpoint; break;
    } catch (e) {
      out.errors.push(`Overpass ${endpoint} : ${e.message}${e.code ? ` [${e.code}]` : ''}`);
      // Repli sur le second miroir pour toute panne (HTTP 5xx/429, timeout, réseau, réponse invalide), sauf budget épuisé.
      const retry = e.code !== 'BUDGET' && i < endpoints.length - 1;
      if (!retry) break;
    }
  }
  if (!json) return out;
  const stamp = json.osm3s?.timestamp_osm_base || null;
  out.timestamp = stamp; out.date = stamp ? stamp.slice(0, 10) : null; out.ok = true;
  const elems = Array.isArray(json.elements) ? json.elements : [];
  for (const el of elems) {
    const geom = [];
    if (Array.isArray(el.geometry)) for (const pt of el.geometry) if (pt && Number.isFinite(Number(pt.lon)) && Number.isFinite(Number(pt.lat))) geom.push([r2(pt.lon), r2(pt.lat)]);
    if (Array.isArray(el.members)) for (const mb of el.members) if (Array.isArray(mb.geometry)) for (const pt of mb.geometry) if (pt && Number.isFinite(Number(pt.lon)) && Number.isFinite(Number(pt.lat))) geom.push([r2(pt.lon), r2(pt.lat)]);
    let lat = Number(el.lat ?? el.center?.lat), lon = Number(el.lon ?? el.center?.lon);
    if ((!Number.isFinite(lat) || !Number.isFinite(lon)) && geom.length) {
      lat = geom.reduce((s, p) => s + p[1], 0) / geom.length; lon = geom.reduce((s, p) => s + p[0], 0) / geom.length;
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const tags = el.tags || {};
    const km = haversine({ lat: lieu.lat, lon: lieu.lon }, { lat, lon });
    if (tags.railway === 'station') { out.gares.push({ nom: tags.name || 'gare', lat: r2(lat), lon: r2(lon), km: r1(km), id: el.id, type: el.type }); continue; }
    const isConstruction = tags.construction || tags.highway === 'construction' || tags.landuse === 'construction' || tags.railway === 'construction' || tags['construction:highway'];
    if (!isConstruction || km > 6.5) continue;
    // Tracé réel pour les façons/relations (géométrie linéaire), réduit à 60 sommets pour la carte.
    let trace = geom.length >= 2 ? geom : null;
    if (trace && trace.length > 60) { const step = Math.ceil(trace.length / 60); trace = trace.filter((_, i) => i % step === 0 || i === trace.length - 1); }
    out.constructions.push({
      id: el.id, type: el.type, lat: r2(lat), lon: r2(lon), km: r1(km),
      nom: tags.name || tags.ref || `${tags.highway || tags.landuse || tags.railway || tags.construction || 'chantier'}`,
      tags: Object.fromEntries(Object.entries(tags).filter(([k]) => /^(name|construction|highway|landuse|railway|description|start_date|end_date|opening_date|check_date|note)$/.test(k)).slice(0, 8)),
      trace,
      url: `https://www.openstreetmap.org/${el.type || 'node'}/${el.id}`,
    });
  }
  out.constructions.sort((a, b) => a.km - b.km);
  out.gares.sort((a, b) => a.km - b.km);
  out.constructions = out.constructions.slice(0, 12); out.gares = out.gares.filter((g) => g.km <= 15).slice(0, 5);
  return out;
}

/* ---------- SNCF : SIRI Lite / GTFS-RT Service Alerts (transport.data.gouv.fr, sans clé) ---------- */
async function lireSncfSiri(reader, lieu, osm) {
  const out = { ok: false, source: 'SNCF Open Data — SIRI Lite / GTFS-RT Service Alerts (proxy transport.data.gouv.fr)', url: 'https://proxy.transport.data.gouv.fr/resource/sncf-siri-lite-situation-exchange', date: todayIso(), total: 0, locales: [], garesProches: [], errors: [] };
  try {
    const res = await reader.urlFetch(out.url, { libelle: 'SNCF — SIRI Lite / GTFS-RT Service Alerts', headers: { Accept: 'application/xml,text/xml' }, timeoutMs: 12000 });
    const xml = await res.text();
    const elems = [...xml.matchAll(/<PtSituationElement>([\s\S]*?)<\/PtSituationElement>/g)].map((m) => m[1]);
    out.total = elems.length;
    const tokens = new Set();
    if (lieu.nom && norm(lieu.nom).length >= 4) tokens.add(norm(lieu.nom));
    for (const g of osm?.gares || []) {
      const n = norm(String(g.nom || '').replace(/^gare (de |d')?/i, ''));
      if (n.length >= 4) tokens.add(n);
    }
    const pick = (el, tag) => {
      const fr = el.match(new RegExp(`<${tag}[^>]*xml:lang="FR"[^>]*>([\\s\\S]*?)<\\/${tag}>`));
      const any = el.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`));
      return decodeXmlEntities((fr?.[1] || any?.[1] || '').replace(/\\n/g, ' ').replace(/\s+/g, ' ').trim());
    };
    const tag1 = (el, tag) => (el.match(new RegExp(`<${tag}>([^<]*)<\\/${tag}>`)) || [])[1] || null;
    const gares = (osm?.gares || []).map((g) => g.nom);
    out.garesProches = gares;
    for (const el of elems) {
      const resumé = pick(el, 'Summary'); const desc = pick(el, 'Description');
      const stops = [...el.matchAll(/<(?:StopPointName|StopName|Name)[^>]*>([^<]{2,80})<\/(?:StopPointName|StopName|Name)>/g)].map((m) => decodeXmlEntities(m[1]));
      const hay = norm(`${resumé} ${desc} ${stops.join(' ')}`);
      const matched = [...tokens].filter((t) => t.length >= 4 && hay.includes(t));
      if (!matched.length) continue;
      out.locales.push({
        titre: resumé || desc.slice(0, 90) || 'Alerte SNCF', description: desc.slice(0, 240),
        debut: (tag1(el, 'StartTime') || '').slice(0, 16), fin: (tag1(el, 'EndTime') || '').slice(0, 16),
        gravite: tag1(el, 'Severity') || 'non renseignée', gares: stops.slice(0, 4), correspond: matched.slice(0, 4),
      });
      if (out.locales.length >= 4) break;
    }
    out.ok = true;
  } catch (e) { out.errors.push(`SNCF SIRI : ${e.message}${e.code ? ` [${e.code}]` : ''}`); }
  return out;
}

/* ---------- Étape 77 : accès officiels France entière (Vigilance, Bison Futé/DIR, SNCF, GPU, Sitadel2) ---------- */
async function lirePluGpu(reader, lieu) {
  const out = { ok: false, source: 'API Carto GPU (IGN) — zonage PLU/GPU', url: null, date: null, zone: null, typezone: null, libelle: null, idurba: null, errors: [] };
  if (lieu.pays !== 'France' || lieu.lat == null || lieu.lon == null) { out.errors.push('PLU/GPU : hors France ou coordonnées absentes.'); return out; }
  const url = `https://apicarto.ign.fr/api/gpu/zone-urba?geom=${encodeURIComponent(JSON.stringify({ type: 'Point', coordinates: [lieu.lon, lieu.lat] }))}`;
  out.url = url;
  try {
    const res = await reader.urlFetch(url, { libelle: 'API Carto GPU (IGN) — zonage PLU', headers: { Accept: 'application/json' } });
    const j = await res.json(); const feats = j.features || [];
    if (!feats.length) { out.errors.push('PLU/GPU : aucun zonage publié au point demandé.'); return out; }
    const p = feats[0].properties || {};
    const dv = String(p.datvalid || '');
    out.date = /^\d{8}$/.test(dv) ? `${dv.slice(0, 4)}-${dv.slice(4, 6)}-${dv.slice(6, 8)}` : (String(p.gpu_timestamp || '').slice(0, 10) || null);
    out.zone = p.libelle || p.typezone || null; out.typezone = p.typezone || null; out.libelle = p.libelong || p.libelle || null; out.idurba = p.idurba || null;
    out.ok = Boolean(out.zone);
    if (!out.ok) out.errors.push('PLU/GPU : zonage présent sans libellé de zone.');
  } catch (e) { out.errors.push(`PLU/GPU : ${e.message}${e.code ? ` [${e.code}]` : ''}`); }
  return out;
}

function objetVigilancePourDept(obj, dept, depth = 0, acc = []) {
  if (depth > 8 || obj == null) return acc;
  if (Array.isArray(obj)) { for (const x of obj) objetVigilancePourDept(x, dept, depth + 1, acc); return acc; }
  if (typeof obj !== 'object') return acc;
  const cle = (x) => String(x ?? '').trim();
  const ids = [obj.domain_id, obj.domainId, obj.code, obj.code_insee, obj.codeInsee, obj.departement, obj.dep, obj.numero, obj.id].map(cle).filter(Boolean);
  const cible = cle(dept); const same = (a, b) => a === b || (/^\d+$/.test(a) && /^\d+$/.test(b) && Number(a) === Number(b));
  if (ids.some((x) => same(x, cible))) acc.push(obj);
  for (const [k, v] of Object.entries(obj)) { if (k === 'product' || k === 'metadata') continue; if (v && typeof v === 'object') objetVigilancePourDept(v, dept, depth + 1, acc); }
  return acc;
}
function texteVigilance(obj, prof = 0) {
  if (obj == null || prof > 4) return '';
  if (typeof obj === 'string') return obj;
  if (typeof obj === 'number') return String(obj);
  if (Array.isArray(obj)) return obj.map((x) => texteVigilance(x, prof + 1)).filter(Boolean).join(' · ');
  if (typeof obj === 'object') return Object.entries(obj).filter(([k]) => /couleur|niveau|risque|phenom|libelle|commentaire|echeance|type/i.test(k)).map(([k, v]) => `${k}=${texteVigilance(v, prof + 1)}`).filter((x) => !x.endsWith('=')).join(' ; ');
  return '';
}
async function lireVigilanceMeteo(reader, lieu, token) {
  const out = { ok: false, source: 'Vigilance Météo-France (API DonneesPubliquesVigilance)', url: 'https://public-api.meteofrance.fr/public/DPVigilance/v1/cartevigilance/encours', tokenPresent: Boolean(token), tokenLength: String(token || '').trim().length, departement: lieu.dept || null, niveau: null, echeance: null, date: null, errors: [] };
  if (!token) { out.errors.push('Vigilance : jeton absent du Worker (secret METEO_FRANCE_TOKEN non configuré) ; compte créé, validation e-mail en attente.'); return out; }
  if (!lieu.dept) { out.errors.push('Vigilance : département absent.'); return out; }
  try {
    // Le secret par défaut est une API Key Météo-France : en-tête `apikey` seul.
    // Un jeton OAuth2 est traité à part (préfixe explicite `Bearer ` ou `oauth2:`) : en-tête `Authorization` seul.
    // Ne jamais mélanger les deux en-têtes : l'API répond 401 si `apikey` et `Authorization` sont envoyés ensemble.
    const brut = String(token || '').trim();
    const estOAuth2 = /^(?:Bearer\s+|oauth2:)/i.test(brut);
    const jeton = brut.replace(/^(?:Bearer\s+|oauth2:)/i, '').trim();
    const entetesVigilance = { Accept: 'application/json', ...(estOAuth2 ? { Authorization: `Bearer ${jeton}` } : { apikey: jeton }) };
    const res = await reader.urlFetch(out.url, { libelle: 'Vigilance Météo-France (API DonneesPubliquesVigilance)', headers: entetesVigilance });
    const j = await res.json();
    // Structure réelle DPVigilance v1 : product.periods[].timelaps.domain_ids[] avec max_color_id (1=vert, 2=jaune, 3=orange, 4=rouge, 5=violet).
    const couleurs = { 1: 'vert', 2: 'jaune', 3: 'orange', 4: 'rouge', 5: 'violet' };
    const periods = Array.isArray(j?.product?.periods) ? j.product.periods : [];
    let reel = null;
    for (const per of periods) {
      const dom = (per?.timelaps?.domain_ids || []).find((d) => String(d?.domain_id ?? '').trim() === String(lieu.dept).trim() || (/^\d+$/.test(String(d?.domain_id ?? '')) && Number(d.domain_id) === Number(lieu.dept)));
      if (!dom) continue;
      const niv = couleurs[Number(dom.max_color_id)] || null;
      if (!niv) continue;
      reel = {
        niveau: niv,
        echeance: per.end_validity_time || per.begin_validity_time || per.echeance || null,
        echeanceCode: per.echeance || null,
        resume: `Département ${dom.domain_id} : ${niv} (${per.echeance || 'période'})`,
      };
      break;
    }
    if (reel) {
      out.niveau = reel.niveau;
      out.echeance = reel.echeance;
      out.echeanceCode = reel.echeanceCode;
      out.miseAJour = j.product?.update_time || j.update_time || j.updateTime || j.meta?.product_datetime || null;
      out.date = String(out.miseAJour || new Date().toISOString()).slice(0, 10);
      out.resume = reel.resume.slice(0, 300);
      out.ok = true;
    } else {
      // Compatibilité avec une réponse plate de test : vigilance[] avec domain_id et couleur.
      const trouves = objetVigilancePourDept(j, lieu.dept);
      const raw = JSON.stringify(j);
      let resume = trouves.length ? texteVigilance(trouves[0]) : '';
      let niveau = (resume.match(/couleur[^=]*=(vert|jaune|orange|rouge|violet)|(vert|jaune|orange|rouge|violet)/i) || [])[1] || (resume.match(/couleur[^=]*=(vert|jaune|orange|rouge|violet)/i) || [])[1] || null;
      if (!niveau) {
        const re = new RegExp(`(vert|jaune|orange|rouge|violet)`, 'i');
        const around = raw.slice(Math.max(0, raw.indexOf(`"${lieu.dept}"`) - 120), raw.indexOf(`"${lieu.dept}"`) + 180);
        niveau = (around.match(re) || [])[1] || null;
      }
      out.niveau = niveau ? niveau.toLowerCase() : null;
      out.echeance = trouves[0]?.echeance || trouves[0]?.validity_time || trouves[0]?.validityTime || j.update_time || j.updateTime || null;
      out.miseAJour = j.update_time || j.updateTime || j.meta?.product_datetime || null;
      out.date = String(out.miseAJour || out.echeance || new Date().toISOString()).slice(0, 10);
      out.resume = (resume || '').slice(0, 300);
      out.ok = Boolean(trouves.length || out.niveau);
    }
    if (!out.ok) out.errors.push(`Vigilance : département ${lieu.dept} absent de la réponse (clés lues : ${Object.keys(j).slice(0, 8).join(', ')}).`);
  } catch (e) {
    if (e.status) out.httpStatus = e.status;
    if (e.wwwAuthenticate) out.wwwAuthenticate = e.wwwAuthenticate;
    if (e.bodyStart != null) out.bodyStart = e.bodyStart;
    out.errors.push(`Vigilance Météo-France : ${e.message}${e.code ? ` [${e.code}]` : ''}`);
  }
  return out;
}

function decodeXmlSimple(v) { return String(v || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'); }
function parserBisonFute(xml, lieu) {
  const now = Date.now(); const chunks = String(xml || '').split(/<ns2:situationRecord\b/).slice(1); const evs = [];
  for (const ch of chunks) {
    const body = ch.split('</ns2:situationRecord>')[0];
    const type = (body.match(/xsi:type="ns2:([^"]+)/) || [])[1] || 'situation';
    const lats = [...body.matchAll(/<ns2:latitude>([^<]+)<\/ns2:latitude>/g)].map((m) => Number(m[1]));
    const lons = [...body.matchAll(/<ns2:longitude>([^<]+)<\/ns2:longitude>/g)].map((m) => Number(m[1]));
    let best = null;
    for (let i = 0; i < Math.min(lats.length, lons.length); i++) {
      if (!Number.isFinite(lats[i]) || !Number.isFinite(lons[i])) continue;
      const km = haversine({ lat: lieu.lat, lon: lieu.lon }, { lat: lats[i], lon: lons[i] });
      if (!best || km < best.km) best = { km, lat: lats[i], lon: lons[i] };
    }
    if (!best || best.km > 30) continue;
    const start = (body.match(/<ns2:overallStartTime>([^<]+)/) || [])[1] || null;
    const end = (body.match(/<ns2:overallEndTime>([^<]+)/) || [])[1] || null;
    const tStart = start ? Date.parse(start) : NaN, tEnd = end ? Date.parse(end) : NaN;
    if (Number.isFinite(tEnd) && tEnd < now - 86400000) continue;
    if (Number.isFinite(tStart) && tStart > now + 86400000 * 30) continue;
    const vals = [...body.matchAll(/<ns2:value[^>]*>([^<]+)<\/ns2:value>/g)].map((m) => decodeXmlSimple(m[1]).trim()).filter(Boolean);
    const uniq = [...new Set(vals)].slice(0, 6);
    const categorie = /ConstructionWorks|MaintenanceWorks/i.test(type) ? 'genie_civil' : /Accident|AbnormalTraffic|VehicleObstruction|GeneralObstruction|WeatherRelatedRoadConditions|EnvironmentalObstruction|InfrastructureDamage/i.test(type) ? 'trafic' : 'gestion';
    const route = uniq.find((v) => /^(?:[ANDR]\d+|A\d+|N\d+|D\d+)\b/i.test(v)) || null;
    evs.push({ type, categorie, lat: r2(best.lat), lon: r2(best.lon), km: r1(best.km), debut: start ? start.slice(0, 16) : null, fin: end ? end.slice(0, 16) : null, route, titre: route ? `${route} — ${type}` : (uniq[0] || type).slice(0, 90), detail: uniq.slice(0, 4).join(' · ') });
  }
  evs.sort((a, b) => a.km - b.km); return evs;
}
async function lireBisonFute(reader, lieu, regions = []) {
  const rrn = 'https://tipi.bison-fute.gouv.fr/bison-fute-ouvert/publicationsDIR/Evenementiel-DIR/grt/RRN/content.xml';
  const out = { ok: false, source: 'Bison Futé / DIR — événements routiers DATEX II (RRN)', url: rrn, date: null, evenements: [], total: 0, travaux: 0, trafic: 0, errors: [], chemin: [], reprise: 0, repli: null };
  if (lieu.pays !== 'France') return out;
  const poser = (xml, source, url) => {
    const evs = parserBisonFute(xml, lieu);
    out.source = source; out.url = url; out.date = new Date().toISOString().slice(0, 10); out.ok = true;
    out.evenements = evs.slice(0, 8); out.total = evs.length;
    out.travaux = evs.filter((e) => e.categorie === 'genie_civil').length;
    out.trafic = evs.filter((e) => e.categorie === 'trafic' || e.categorie === 'gestion').length;
  };
  // Reprise bornée : deux essais sur le flux national, court délai, jamais plus ; le budget est respecté avant chaque essai.
  for (let essai = 1; essai <= 2; essai++) {
    if (essai === 2 && reader.used >= reader.limit) { out.errors.push('Bison Futé : reprise bornée non tentée (budget atteint)'); break; }
    try {
      const res = await reader.urlFetch(rrn, { libelle: essai === 1 ? 'Bison Futé / DIR — événements routiers DATEX II' : 'Bison Futé / DIR — RRN (reprise bornée)', headers: { Accept: 'application/xml,text/xml' }, timeoutMs: 12000 });
      const xml = await res.text();
      poser(xml, essai === 1 ? 'Bison Futé / DIR — événements routiers DATEX II (RRN)' : 'Bison Futé / DIR — événements routiers DATEX II (RRN, reprise)', rrn);
      out.reprise = essai - 1; out.chemin.push({ etape: essai === 1 ? 'flux national' : 'reprise bornée', source: out.source, url: rrn, ok: true });
      return out;
    } catch (e) {
      out.chemin.push({ etape: essai === 1 ? 'flux national' : 'reprise bornée', url: rrn, ok: false, code: e.code || 'RESEAU', message: String(e.message || e) });
      out.errors.push(`Bison Futé / DIR : ${e.message}${e.code ? ` [${e.code}]` : ''}${essai === 1 ? ' (reprise bornée)' : ''}`);
      if (essai === 1) await new Promise((r) => setTimeout(r, 350));
    }
  }
  // Remplacement par le flux DATEX II du réseau routier concerné (flux régionaux DIR publiés dans l’index).
  const regs = (regions || []).filter((f) => f?.bbox && lieu.lat != null && lieu.lon != null && lieu.lat >= f.bbox.minLat && lieu.lat <= f.bbox.maxLat && lieu.lon >= f.bbox.minLon && lieu.lon <= f.bbox.maxLon);
  if (!regs.length) { out.errors.push('Bison Futé : aucun flux DATEX II régional DIR publié pour ce secteur dans l’index (remplacement indisponible).'); return out; }
  if (reader.used >= reader.limit) { out.errors.push('Bison Futé : remplacement régional non tenté (budget atteint).'); return out; }
  for (const reg of regs.slice(0, 1)) {
    try {
      const res = await reader.urlFetch(reg.url, { libelle: `Bison Futé / DIR — flux régional ${reg.nom} (remplacement)`, headers: { Accept: 'application/xml,text/xml' }, timeoutMs: 12000 });
      const xml = await res.text();
      poser(xml, `Bison Futé / DIR — flux régional ${reg.nom} (DATEX II)`, reg.url);
      out.repli = reg.nom; out.chemin.push({ etape: 'remplacement régional', zone: reg.nom, source: out.source, url: reg.url, ok: true });
      return out;
    } catch (e) {
      out.chemin.push({ etape: 'remplacement régional', zone: reg.nom, url: reg.url, ok: false, code: e.code || 'RESEAU', message: String(e.message || e) });
      out.errors.push(`Bison Futé remplacement régional ${reg.nom} : ${e.message}${e.code ? ` [${e.code}]` : ''}`);
    }
  }
  return out;
}

async function lireSncfRegularite(reader, lieu, region) {
  const out = { ok: false, source: 'SNCF Open Data — régularité mensuelle TER par région (API Explore v2.1)', url: null, date: null, region: region || null, taux: null, serie: [], taux12: [], errors: [] };
  if (!region) { out.errors.push('Régularité TER : région absente du dossier (source cherchée : SNCF Open Data regularite-mensuelle-ter).'); return out; }
  // Les libellés SNCF diffèrent par la ponctuation (« Nouvelle Aquitaine » vs « Nouvelle-Aquitaine ») :
  // on interroge sur le premier mot significatif sans accent, puis on filtre sur le libellé normalisé complet.
  const ascii = (v) => String(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const token = ascii(region).split(/[^A-Za-z]+/).find((x) => x.length >= 3) || ascii(region);
  const url = `https://data.sncf.com/api/explore/v2.1/catalog/datasets/regularite-mensuelle-ter/records?limit=12&order_by=date%20desc&where=${encodeURIComponent(`region like "${token}"`)}`;
  out.url = url;
  try {
    const res = await reader.urlFetch(url, { libelle: 'SNCF Open Data — régularité mensuelle TER', headers: { Accept: 'application/json' } });
    const j = await res.json(); const cleRegion = (v) => norm(v).replace(/[^a-z0-9]+/g, ' ').trim();
    const rows = (j.results || []).filter((r) => cleRegion(r.region) === cleRegion(region));
    if (!rows.length) { out.errors.push(`Régularité TER : aucune ligne publiée pour la région ${region} (total API ${j.total_count ?? 0}).`); return out; }
    out.serie = rows.map((r) => ({ date: r.date || null, taux: Number(r.taux_de_regularite), trainsProgrammes: Number(r.nombre_de_trains_programmes) || null, trainsAnnules: Number(r.nombre_de_trains_annules) || null, trainsRetard: Number(r.nombre_de_trains_en_retard_a_l_arrivee) || null })).filter((r) => r.date && Number.isFinite(r.taux));
    if (!out.serie.length) { out.errors.push(`Régularité TER : lignes sans taux exploitable pour ${region}.`); return out; }
    out.taux = out.serie[0].taux; out.date = out.serie[0].date;
    out.taux12 = out.serie.map((r) => r.taux); out.min = Math.min(...out.taux12); out.max = Math.max(...out.taux12);
    out.ok = true;
  } catch (e) { out.errors.push(`Régularité TER : ${e.message}${e.code ? ` [${e.code}]` : ''}`); }
  return out;
}

async function lireSncfOuvrages(reader, lieu) {
  const out = { ok: false, source: 'SNCF Open Data — liste des ponts-route (génie civil, API Explore v2.1)', url: null, date: null, total: 0, ouvrages: [], errors: [] };
  if (lieu.pays !== 'France' || lieu.lat == null || lieu.lon == null) return out;
  const url = `https://data.sncf.com/api/explore/v2.1/catalog/datasets/liste-des-ponts-route/records?limit=5&where=${encodeURIComponent(`within_distance(geo_point_2d, geom'POINT(${lieu.lon} ${lieu.lat})', 25km)`)}`;
  out.url = url;
  try {
    const res = await reader.urlFetch(url, { libelle: 'SNCF Open Data — ouvrages d’art (ponts-route)', headers: { Accept: 'application/json' } });
    const j = await res.json();
    out.total = Number(j.total_count) || 0;
    out.ouvrages = (j.results || []).map((r) => { const c = r.geo_point_2d || r.c_geo || {}; const lat = Number(c.lat ?? r.y_wgs84), lon = Number(c.lon ?? r.x_wgs84); return { obstacle: r.obstacle || null, libelle: r.libelle || null, codeLigne: r.code_ligne || null, pk: r.pk || null, lat: Number.isFinite(lat) ? r2(lat) : null, lon: Number.isFinite(lon) ? r2(lon) : null, km: Number.isFinite(lat) && Number.isFinite(lon) ? r1(haversine({ lat: lieu.lat, lon: lieu.lon }, { lat, lon })) : null }; }).filter((x) => x.lat != null).sort((a, b) => (a.km ?? 1e9) - (b.km ?? 1e9));
    out.date = new Date().toISOString().slice(0, 10); out.ok = true;
  } catch (e) { out.errors.push(`SNCF ponts-route : ${e.message}${e.code ? ` [${e.code}]` : ''}`); }
  return out;
}

// Sitadel2 : l'API DiDo n'ouvre qu'à partir du 2026-12-30T07:45:00.000Z (HTTP 400 avant). Appel écrit, reprise datée, zéro appel avant l'ouverture.
const SITADEL_REPRISE = '2026-12-30T07:45:00.000Z';
async function lireSitadel2(reader) {
  const url = 'https://data.statistiques.developpement-durable.gouv.fr/dido/api/v1/datafiles/577a8a66-4157-4787-b00a-031b61afea61/csv';
  const out = { ok: false, source: 'Sitadel2 — logements autorisés et commencés (SDES / DiDo)', url, reprise: SITADEL_REPRISE, errors: [], appele: false };
  if (Date.now() < Date.parse(SITADEL_REPRISE)) { out.errors.push(`Sitadel2 : reprise programmée au ${SITADEL_REPRISE} (HTTP 400 avant cette date) — appel écrit, aucun appel réseau avant l’ouverture.`); return out; }
  out.appele = true;
  try {
    const res = await reader.urlFetch(url, { libelle: 'Sitadel2 (SDES / DiDo)', headers: { Accept: 'text/csv', Range: 'bytes=0-400000' }, timeoutMs: 12000 });
    const txt = await res.text(); out.ok = /\d{4}/.test(txt); out.date = new Date().toISOString().slice(0, 10); out.lignes = Math.max(0, txt.split('\n').length - 1);
    if (!out.ok) out.errors.push('Sitadel2 : réponse sans série lisible.');
  } catch (e) { out.errors.push(`Sitadel2 : ${e.message}${e.code ? ` [${e.code}]` : ''}`); }
  return out;
}

function decodeXmlEntities(v) {
  return String(v || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
}
function parseRssItems(xml) {
  const items = [];
  for (const m of String(xml || '').matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const el = m[1];
    const get = (tag) => { const r = el.match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`)); return decodeXmlEntities((r?.[1] || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim()); };
    const title = get('title'); const link = get('link');
    if (!title || !link) continue;
    const pd = get('pubDate'); const d = pd ? new Date(pd) : null;
    const date = d && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : null;
    let source = 'presse locale'; try { source = new URL(link).hostname.replace(/^www\./, ''); } catch {}
    items.push({ titre: title.slice(0, 180), url: link, date, publishedAt: date, source, description: get('description').slice(0, 240) });
  }
  return items;
}

/* ---------- Découverte hors France : pays et langue déduits du lieu, aucun pays codé ---------- */
async function lireDecouverteHorsFrance(reader, lieu, date, metier) {
  const out = { ok: false, pays: null, countryCode: null, city: lieu.nom, state: null, language: null, wiki: null, website: null, socrata: { tested: [], accepted: [] }, presse: [], osm: null, cheminRemplacement: [], errors: [] };
  if (lieu.lat == null || lieu.lon == null) { out.errors.push('Découverte : coordonnées absentes.'); return out; }
  let city = lieu.nom, state = '', country = '', cc = '', wikiRaw = '', website = '';
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?lat=${lieu.lat}&lon=${lieu.lon}&format=jsonv2&zoom=10&addressdetails=1&extratags=1`;
    const res = await reader.urlFetch(url, { libelle: 'OpenStreetMap Nominatim — géocodage inverse (pays, langue, site)', headers: { Accept: 'application/json' } });
    const j = await res.json(); const a = j.address || {};
    city = a.city || a.town || a.village || a.municipality || j.name || city;
    state = a.state || a.region || a.county || '';
    country = a.country || ''; cc = a.country_code || '';
    wikiRaw = j.extratags?.wikipedia || ''; website = j.extratags?.website || '';
    out.pays = country || null; out.countryCode = cc || null; out.city = city; out.state = state || null; out.website = website || null; out.wikidata = j.extratags?.wikidata || null;
    out.nominatim = { url, date, displayName: j.display_name || null };
  } catch (e) { out.errors.push(`Nominatim : ${e.message}${e.code ? ` [${e.code}]` : ''}`); }
  let lang = '';
  if (wikiRaw.includes(':')) {
    const i = wikiRaw.indexOf(':'); lang = wikiRaw.slice(0, i); const title = wikiRaw.slice(i + 1);
    out.language = lang;
    try {
      const url = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`;
      const res = await reader.urlFetch(url, { libelle: 'Wikipédia — page locale (langue du lieu)' });
      const j = await res.json();
      out.wiki = { titre: j.title || title, resume: String(j.extract || '').slice(0, 300), url: j.content_urls?.desktop?.page || url, date, langue: lang, pageUrl: url };
    } catch (e) { out.errors.push(`Wikipédia (${lang}) : ${e.message}`); }
  } else out.errors.push('Langue locale : aucune page Wikipédia rattachée au lieu dans Nominatim.');
  // Catalogue mondial de jeux de données (Socrata Discovery, US puis EU) : filtre lieu + État/pays, rejet explicite sinon.
  const cityN = norm(city); const cityCompact = cityN.replace(/ /g, '');
  const stateN = norm(state); const countryN = norm(country);
  const endpoints = ['https://api.us.socrata.com/api/catalog/v1', 'https://api.eu.socrata.com/api/catalog/v1'];
  for (const endpoint of endpoints) {
    const url = `${endpoint}?q=${encodeURIComponent(city)}&limit=10`;
    try {
      const res = await reader.urlFetch(url, { libelle: `Catalogue mondial Socrata (${endpoint.includes('.eu.') ? 'EU' : 'US'})` });
      const j = await res.json(); const results = j.results || [];
      const accepted = []; let rejected = 0;
      for (const r of results) {
        const name = r.resource?.name || ''; const desc = r.resource?.description || ''; const domain = r.metadata?.domain || '';
        const hay = norm(`${name} ${desc} ${domain}`); const dom = norm(domain).replace(/ /g, '');
        const hasCity = hay.includes(cityN) || dom.includes(cityCompact);
        const locMatch = (stateN && hay.includes(stateN)) || (countryN && hay.includes(countryN)) || dom.includes(cityCompact);
        if (hasCity && locMatch) accepted.push({ nom: name, domain, url: r.permalink || r.link || `https://${domain}/d/${r.resource?.id || ''}`, date: (r.resource?.updatedAt || '').slice(0, 10) || null, description: String(desc).slice(0, 200), id: r.resource?.id || null });
        else rejected += 1;
      }
      out.socrata.tested.push({ endpoint, url, date, total: results.length, retenus: accepted.length, rejetes: rejected, critere: `nom/domaine contient « ${city} » ET État « ${state || '?'} » ou pays « ${country || '?'} », sinon rejeté` });
      if (accepted.length && out.socrata.accepted.length < 4) out.socrata.accepted.push(...accepted.slice(0, 4 - out.socrata.accepted.length));
      if (out.socrata.accepted.length) break;
    } catch (e) { out.socrata.tested.push({ endpoint, url, date, erreur: `${e.message}${e.code ? ` [${e.code}]` : ''}` }); }
  }
  // Presse locale dans la langue du lieu (Bing News RSS, paramètre setlang = langue Wikipédia).
  try {
    const q = [city, state].filter(Boolean).join(' ');
    const url = `https://www.bing.com/news/search?q=${encodeURIComponent(q)}&format=RSS${lang ? `&setlang=${encodeURIComponent(lang)}` : ''}`;
    const res = await reader.urlFetch(url, { libelle: 'Presse locale — Bing News RSS (langue du lieu)', headers: { Accept: 'application/rss+xml,application/xml' } });
    const xml = await res.text(); const items = parseRssItems(xml).slice(0, 6);
    out.presse = items.map((x) => ({ ...x, luePar: 'presse locale', requete: q }));
    out.presseTestee = { url, date, lus: items.length };
  } catch (e) { out.errors.push(`Presse locale : ${e.message}${e.code ? ` [${e.code}]` : ''}`); }
  // Tags OSM travaux + gares : registre local mondial, même fonction que la France.
  out.osm = await lireOsmChantiers(reader, lieu);
  if (out.socrata.accepted.length) {
    out.cheminRemplacement.push(`Catalogue mondial Socrata interrogé (${out.socrata.tested.map((t) => `${t.endpoint.includes('.eu.') ? 'EU' : 'US'}: ${t.total ?? 'ERR'} lus, ${t.retenus ?? 0} retenus`).join(' → ')}) : source locale officielle retenue.`);
  } else {
    out.cheminRemplacement.push(`Catalogue mondial Socrata US puis EU : 0 jeu correspondant au lieu (${out.socrata.tested.map((t) => `${t.endpoint.includes('.eu.') ? 'EU' : 'US'}: ${t.total ?? 'ERR'} lus, ${t.rejetes ?? 0} rejetés — ${t.critere || t.erreur || ''}`).join(' → ')}) ; remplacement retenu : Wikipédia (langue ${lang || '?'}), Open-Meteo, OpenStreetMap Overpass, presse locale Bing RSS${out.presse.length ? ` (${out.presse.length} article(s) daté(s))` : ' (0 article)'} — chemin écrit.`);
  }
  out.ok = Boolean(out.pays || out.wiki || out.presse.length || out.osm?.ok);
  return out;
}

function analyserPresse(presse) {
  const r = { urbanisme: [], chantiers: [], politique: [] };
  const reUrb = /permis|construire|urbanisme|logement|zac|quartier|rénovation|renovation|aménagement|amenagement|métro|metro|tram|lgv|pont|barrage|gare/i;
  const reCha = /travaux|chantier|gare|voie|fermeture|circulation|dévi|devi|bloqu|grève|greve|interruption|hindrance/i;
  const rePol = /mairie|municipal|élection|election|maire|majorité|majorite|bascule|conseil municipal|délibération|deliberation|scrutin|politique|préfecture|prefecture/i;
  for (const a of presse) {
    if (reUrb.test(`${a.titre} ${a.requete || ''}`)) r.urbanisme.push(a);
    if (reCha.test(`${a.titre} ${a.requete || ''}`)) r.chantiers.push(a);
    if (rePol.test(`${a.titre} ${a.requete || ''}`)) r.politique.push(a);
  }
  return r;
}

function questionsSpecialistes(lieu, date, faits) {
  const base = `${lieu.nom} (${lieu.pays}, maille ${lieu.rows > 1 ? 'commune retenue' : 'commune'}) le ${date}`;
  const ctx = [];
  if (faits.meteo?.ok) ctx.push(`prévision lue ${faits.meteo.current?.temperature ?? '?'} °C / ${faits.meteo.daily?.precip?.[0] ?? '?'} mm au ${faits.meteo.current?.date?.slice(0, 10) || date}`);
  if (faits.eau?.troncon) ctx.push(`tronçon ${faits.eau.troncon.label} à ${faits.eau.troncon.distanceKm} km`);
  if (faits.eau?.station) ctx.push(`station ${faits.eau.station.nom} à ${faits.eau.station.distanceKm} km`);
  if (faits.iris?.plusRiche) ctx.push(`IRIS ${faits.iris.plusRiche.nom} à ${fmtInt(faits.iris.plusRiche.revenuMedian)} € vs ${faits.iris.plusPauvre.nom} à ${fmtInt(faits.iris.plusPauvre.revenuMedian)} €`);
  if (faits.presse?.urbanisme?.length) ctx.push(`${faits.presse.urbanisme.length} article(s) datés à croiser`);
  return ROLES_CONTEXTE.map((role) => {
    const contexteDuLieu = ctx.length ? ` Le lieu donne déjà : ${ctx.slice(0, 3).join(' ; ')}.` : ' Aucun fait local n’est encore connu : l’agent descend à la maille supérieure sans inventer.';
    return {
      ...role,
      question: `${role.nom} — pour ${base}, le métier « ${lieu.metier || 'général'} » : ${role.verifie} ?`,
      raisonnement: `Le spécialiste lit d’abord le lieu (${lieu.nom}, ${lieu.pays}), la date (${date}) et le métier (${lieu.metier || 'général'}).${contexteDuLieu} Il choisit donc de vérifier : ${role.verifie}, puis rend ${role.rend}, sans jamais ${role.interdit}.`,
    };
  });
}

function fait(dimension, agent, libelle, valeur, source, date, url, portee, extra = {}) {
  const { valeur: valeurNum, ...reste } = extra || {};
  return { dimension, agent, libelle, valeur, source: source || 'source non renseignée', date: date || null, url: url || null, portee: portee || 'commune', ...reste, valeurNum: valeurNum ?? null };
}

const perfMs = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : 0);
const elapsedMs = (t0p, t0d, precision = 10) => {
  const ep = perfMs() - t0p, ed = Date.now() - t0d;
  return ep > 0 ? Math.round(ep * precision) / precision : Math.round(ed * precision) / precision;
};
export async function collecterContexte({ dossier, equipe = null, question = '', env, requestUrl, fetchImpl = (...a) => fetch(...a), maxNet = 8, options = {} }) {
  const t0 = perfMs(), t0d = Date.now();
  const reader = createContexteReader({ env, requestUrl, fetchImpl, maxNet });
  const lieu = lieuDe(dossier, options);
  const e = equipe || dossier?.equipe || {};
  const date = todayIso();
  const faits = {};
  const horsFrance = lieu.pays !== 'France';
  const presseEquipe = extraireActualites({ equipe: e });

  reader.setAgent('contexte');
  const officiel = await lireRegistresOfficiels(reader, lieu);
  const od = officiel.ok ? officiel.data : null;
  const blocages = od?.meta?.blocages || [];
  const blocageDe = (re) => blocages.find((b) => re.test(b.source || '')) || null;
  const bSitadel = blocageDe(/Sitadel/i); const bVigilance = blocageDe(/Vigilance/i); const bExplore2 = blocageDe(/Explore2|Drias/i);
  const qpvCommune = (od?.qpv || []).filter((q) => matchQpvCommune(q, lieu));
  const rneRow = od?.rne?.[lieu.code] || Object.values(od?.rne || {}).find((x) => norm(x.nom) === norm(lieu.nom)) || null;
  const tokenMeteo = env?.METEO_FRANCE_TOKEN || env?.METEO_FRANCE_API_KEY || '';
  reader.setAgent('meteo');
  const meteo = await lireMeteo(reader, lieu, date, officiel);
  faits.meteo = meteo;
  reader.setAgent('inegalites');
  const iris = await lireIrisQuartiers(reader, lieu, dossier, officiel);
  faits.iris = iris;
  reader.setAgent('terrain');
  const eau = await lireEau(reader, lieu, officiel);
  faits.eau = eau;
  reader.setAgent('chantiers');
  const osm = await lireOsmChantiers(reader, lieu);
  faits.osm = osm;
  let siri = null;
  if (!horsFrance) { reader.setAgent('chantiers'); siri = await lireSncfSiri(reader, lieu, osm); faits.siri = siri; }
  // Sources officielles France entière, dans l'ordre du budget (10 max) ; les comptes disent chaque échec.
  let vigilance = null, bison = null, sncfTrafic = null, sncfOuvrages = null, pluGpu = null, sitadel = null;
  if (!horsFrance) {
    const rowPlu = (dossier.rows || []).find((r) => String(r.code || r.commune?.code || '') === String(dossier.bestCode || '')) || dossier.rows?.[0] || {};
    const pluDossier0 = rowPlu.plu || rowPlu.commune?.plu || null;
    // Bison Futé d’abord : une panne réseau peut consommer jusqu’à 2 essais + 1 repli ; TER et ponts restent prioritaires, PLU passe en dernier si le budget le permet.
    reader.setAgent('chantiers'); bison = await lireBisonFute(reader, lieu, od?.bisonRegions || []);
    reader.setAgent('terrain'); sncfTrafic = await lireSncfRegularite(reader, lieu, od?.gdpRegion?.region || null);
    if (tokenMeteo) { reader.setAgent('meteo'); vigilance = await lireVigilanceMeteo(reader, lieu, tokenMeteo); }
    else {
      vigilance = { ok: false, tokenPresent: false, source: 'Vigilance Météo-France (API DonneesPubliquesVigilance)', url: 'https://public-api.meteofrance.fr/public/DPVigilance/v1/cartevigilance/encours', departement: lieu.dept || null, errors: ['Vigilance : jeton absent du Worker (secret METEO_FRANCE_TOKEN non configuré) ; compte créé, validation e-mail en attente.'] };
      reader.setAgent('meteo'); reader.note(vigilance.source, { ok: false, echec: 'TOKEN_ABSENT' });
    }
    if (!pluDossier0 && reader.used < reader.limit) { reader.setAgent('urbanisme'); pluGpu = await lirePluGpu(reader, lieu); }
    if (reader.used < reader.limit) { reader.setAgent('terrain'); sncfOuvrages = await lireSncfOuvrages(reader, lieu); }
    reader.setAgent('urbanisme'); sitadel = await lireSitadel2(reader);
    faits.vigilance = vigilance; faits.bison = bison; faits.sncfTrafic = sncfTrafic; faits.sncfOuvrages = sncfOuvrages; faits.pluGpu = pluGpu; faits.sitadel = sitadel;
  }
  let decouverte = null;
  if (horsFrance) { reader.setAgent('contexte'); decouverte = await lireDecouverteHorsFrance(reader, lieu, date, lieu.metier); faits.decouverte = decouverte; }
  const officielSlim = {
    ok: officiel.ok, readAt: od?.readAt || null, errors: officiel.errors || [], meta: od?.meta || null,
    qpvCommune, rne: rneRow, omphale: od?.omphale || null, gdpRegion: od?.gdpRegion || null,
    blocages,
  };
  faits.officiel = officielSlim;
  const presse = [...presseEquipe, ...(decouverte?.presse || [])];
  const presseAnalysee = analyserPresse(presse);
  const l = (dossier.rows || []).find((r) => String(r.code || r.commune?.code || '') === String(dossier.bestCode || '')) || dossier.rows?.[0] || {};
  const pluDossier = l.plu || l.commune?.plu || null;
  const plu = pluDossier || (pluGpu?.ok ? { zone: pluGpu.zone, typezone: pluGpu.typezone, libelle: pluGpu.libelle, date: pluGpu.date, source: pluGpu.source, url: pluGpu.url, idurba: pluGpu.idurba } : null);

  // Six dimensions, chacune avec ce qui est trouvé et le manque exact.
  const dimensions = [];
  const ajouter = (id, statut, faitsDim, manque, sourceCherchee) => dimensions.push({ id, nom: ROLES_CONTEXTE.find((r) => r.id === id)?.nom || id, statut, faits: faitsDim, manque: manque || null, sourceCherchee: sourceCherchee || [] });
  const qpvURL = 'https://www.data.gouv.fr/datasets/quartiers-prioritaires-de-la-politique-de-la-ville-qpv/';
  const urbaFaits = [];
  if (plu && (plu.zone || plu.typezone)) urbaFaits.push(fait('urbanisme', ROLES_CONTEXTE[0].nom, `Zone PLU/GPU — ${lieu.nom}`, `${plu.zone || '?'}${plu.typezone ? ` (${plu.typezone})` : ''}${plu.libelle ? ` — ${plu.libelle}` : ''}${plu.idurba ? ` · dossier ${plu.idurba}` : ''}`, plu.source || 'API Carto GPU (IGN) — zonage PLU', plu.date || null, plu.url || 'https://apicarto.ign.fr/api/gpu/zone-urba', 'commune'));
  if (od) {
    if (qpvCommune.length) urbaFaits.push(fait('urbanisme', ROLES_CONTEXTE[0].nom, `Quartiers prioritaires QPV 2024 — ${lieu.nom}`, `${qpvCommune.length} QPV : ${qpvCommune.map((q) => q.nom).slice(0, 8).join(', ')}${qpvCommune.length > 8 ? '…' : ''}`, 'QPV 2024 — data.gouv.fr (géométrie WGS84 sur la carte)', (od.readAt || date).slice(0, 10), qpvURL, 'commune', { lat: qpvCommune[0].centre.lat, lon: qpvCommune[0].centre.lon, valeur: qpvCommune.length }));
    else urbaFaits.push(fait('urbanisme', ROLES_CONTEXTE[0].nom, `Quartiers prioritaires QPV 2024 — ${lieu.nom}`, '0 QPV dans la commune (liste officielle 2024)', 'QPV 2024 — data.gouv.fr', (od.readAt || date).slice(0, 10), qpvURL, 'commune'));
  }
  if (decouverte?.wiki) urbaFaits.push(fait('urbanisme', ROLES_CONTEXTE[0].nom, `Contexte local — ${decouverte.wiki.titre} (Wikipédia ${decouverte.language || '?'})`, decouverte.wiki.resume, `Wikipédia (${decouverte.language || '?'})`, decouverte.wiki.date, decouverte.wiki.url, 'commune'));
  for (const d of decouverte?.socrata?.accepted || []) if (/permis|permit|licen|construc|urban|habitat|housing|planejament|territorial|carto|plan\b/i.test(`${d.nom} ${d.description}`)) urbaFaits.push(fait('urbanisme', ROLES_CONTEXTE[0].nom, `Jeu local découvert — ${d.nom}`, `${d.description || d.nom} · mis à jour ${d.date || '?'}`, `Portail open data local (${d.domain}) via catalogue Socrata mondial`, d.date, d.url, 'commune'));
  for (const a of presseAnalysee.urbanisme.slice(0, 4)) urbaFaits.push(fait('urbanisme', ROLES_CONTEXTE[0].nom, `Projet/urbanisme daté — ${a.titre}`, `${a.date || 'date non fournie'} · ${a.source}`, a.url, a.date, a.url, 'commune'));
  const bAnru = blocageDe(/ANRU|NPNRU/i); const bElec = blocageDe(/élection|nuance/i);
  const sitadelTxt = sitadel?.ok ? `${sitadel.source} : ${sitadel.lignes ?? '?'} ligne(s) lue(s) le ${sitadel.date}` : (sitadel?.errors?.length ? `${sitadel.source} : ${sitadel.errors.join(' ; ')}` : (bSitadel ? `${bSitadel.source} : ${bSitadel.raison} (test ${bSitadel.dateTest})` : 'Sitadel2 non testé dans ce build'));
  const urbaManque = horsFrance
    ? (decouverte?.socrata?.accepted?.length ? `Portail local découvert via Socrata mondial (${decouverte.socrata.accepted.length} jeu(x)) ; permis locaux non détaillés dans le jeu retenu.` : `Catalogue mondial Socrata : 0 jeu local correspondant ; remplacement écrit : ${decouverte?.cheminRemplacement?.join(' ') || 'Wikipédia/OSM/presse'}`)
    : `${sitadelTxt} ; ANRU/NPNRU : ${bAnru ? `${bAnru.raison} (test ${bAnru.dateTest}, ${bAnru.url})` : 'aucun registre national courant ouvert (recherche data.gouv datée)'} ; PLU/GPU : ${plu ? 'lu' : (pluGpu ? `non trouvé (${pluGpu.errors.join(' ; ') || 'aucun zonage'})` : 'non renseigné dans le dossier')} ; QPV 2024 lu.`;
  ajouter('urbanisme', urbaFaits.length ? 'trouvé' : 'non trouvé', urbaFaits, urbaManque,
    horsFrance ? ['catalogue mondial Socrata', 'Wikipédia local', 'presse locale', 'OSM'] : ['Sitadel2 (data.gouv / DiDo)', 'ANRU / NPNRU', 'API Carto GPU (IGN)', 'QPV 2024 (data.gouv)', 'presse datée']);

  const chaFaits = [];
  if (osm.ok) {
    for (const c of osm.constructions.slice(0, 3)) {
      const tagsTxt = Object.entries(c.tags || {}).filter(([k]) => k !== 'name').map(([k, v]) => `${k}=${v}`).join(', ');
      chaFaits.push(fait('chantiers', ROLES_CONTEXTE[1].nom, `Chantier OSM — ${c.nom}`, `${tagsTxt || 'construction'} ; à ${c.km} km ; durée/emprise : ${c.tags?.start_date || c.tags?.end_date ? `dates publiées ${c.tags.start_date || '?'} → ${c.tags.end_date || '?'}` : 'non publiées'}`, 'OpenStreetMap — Overpass API (tag construction)', osm.date, c.url, 'chantier', { lat: c.lat, lon: c.lon, valeur: c.km }));
    }
    if (!osm.constructions.length) chaFaits.push(fait('chantiers', ROLES_CONTEXTE[1].nom, `Chantiers OSM — ${lieu.nom}`, `0 chantier référencé dans 6 km (tags construction / highway=construction / landuse=construction) au ${osm.timestamp || osm.date || '?'}`, 'OpenStreetMap — Overpass API', osm.date, osm.url || 'https://overpass-api.de/', 'commune', { lat: lieu.lat, lon: lieu.lon }));
    const g = osm.gares[0];
    if (g) chaFaits.push(fait('chantiers', ROLES_CONTEXTE[1].nom, `Gare OSM la plus proche — ${g.nom}`, `à ${g.km} km (${g.lat}, ${g.lon}) ; ${osm.gares.length} gare(s) dans 15 km`, 'OpenStreetMap — Overpass API', osm.date, `https://www.openstreetmap.org/${g.type || 'node'}/${g.id}`, 'gare', { lat: g.lat, lon: g.lon, valeur: g.km }));
  } else if (osm.errors.length) chaFaits.push(fait('chantiers', ROLES_CONTEXTE[1].nom, `Chantiers OSM — ${lieu.nom}`, `non lus : ${osm.errors.join(' ; ')}`, 'OpenStreetMap — Overpass API', date, null, 'commune'));
  if (siri?.ok) {
    if (siri.locales.length) {
      for (const a of siri.locales.slice(0, 3)) chaFaits.push(fait('chantiers', ROLES_CONTEXTE[1].nom, `Alerte SNCF / GTFS-RT — ${a.titre}`, `${a.description || 'description non publiée'} · ${a.debut || '?'} → ${a.fin || '?'} · gravité ${a.gravite} · correspond : ${a.correspond.join(', ')}`, siri.source, siri.date, siri.url, 'commune', { lat: lieu.lat, lon: lieu.lon }));
    } else chaFaits.push(fait('chantiers', ROLES_CONTEXTE[1].nom, `Alertes SNCF / GTFS-RT — ${lieu.nom}`, `0 alerte mentionnant le lieu ou les gares proches (${siri.total} alertes actives au flux national) au ${siri.date}`, siri.source, siri.date, siri.url, 'commune', { lat: lieu.lat, lon: lieu.lon }));
  } else if (siri?.errors?.length) chaFaits.push(fait('chantiers', ROLES_CONTEXTE[1].nom, `Alertes SNCF / GTFS-RT — ${lieu.nom}`, `non lues : ${siri.errors.join(' ; ')}`, 'SNCF Open Data — SIRI Lite / GTFS-RT Service Alerts', date, siri.url, 'commune'));
  if (bison?.ok) {
    if (bison.evenements.length) {
      for (const e of bison.evenements.slice(0, 4)) chaFaits.push(fait('chantiers', ROLES_CONTEXTE[1].nom, `Bison Futé / DIR — ${e.titre}`, `${e.categorie === 'genie_civil' ? 'chantier de génie civil routier' : e.categorie === 'trafic' ? 'perturbation trafic' : 'gestion de voirie'} ; à ${e.km} km ; ${e.detail || 'détail non publié'} ; ${e.debut || 'début ?'} → ${e.fin || 'fin non publiée'}`, bison.source, bison.date, bison.url, 'route', { lat: e.lat, lon: e.lon, valeur: e.km }));
      chaFaits.push(fait('chantiers', ROLES_CONTEXTE[1].nom, `Bison Futé — synthèse ${lieu.nom}`, `${bison.total} événement(s) actif(s) dans 30 km : ${bison.travaux} chantier(s) de génie civil routier, ${bison.trafic} perturbation(s)/gestion ; ${bison.evenements.length} plus proches affichés`, bison.source, bison.date, bison.url, 'commune', { lat: lieu.lat, lon: lieu.lon, valeur: bison.total }));
    } else chaFaits.push(fait('chantiers', ROLES_CONTEXTE[1].nom, `Bison Futé / DIR — ${lieu.nom}`, `0 événement routier actif dans 30 km au flux national DATEX II (RRN) lu le ${bison.date}`, bison.source, bison.date, bison.url, 'commune', { lat: lieu.lat, lon: lieu.lon }));
  } else if (bison?.errors?.length) chaFaits.push(fait('chantiers', ROLES_CONTEXTE[1].nom, `Bison Futé / DIR — ${lieu.nom}`, `non lu : ${bison.errors.join(' ; ')}`, bison.source, date, bison.url, 'commune'));
  if (sncfOuvrages?.ok) chaFaits.push(fait('chantiers', ROLES_CONTEXTE[1].nom, `Génie civil SNCF — ouvrages d’art à moins de 25 km de ${lieu.nom}`, `${sncfOuvrages.total} pont(s)-route SNCF publié(s) dans 25 km${sncfOuvrages.ouvrages[0] ? ` ; plus proche : ${sncfOuvrages.ouvrages[0].obstacle || sncfOuvrages.ouvrages[0].libelle || 'ouvrage'} (${sncfOuvrages.ouvrages[0].codeLigne || 'ligne ?'}, PK ${sncfOuvrages.ouvrages[0].pk || '?'}) à ${sncfOuvrages.ouvrages[0].km} km` : ''}`, sncfOuvrages.source, sncfOuvrages.date, sncfOuvrages.url, 'ouvrage d’art', sncfOuvrages.ouvrages[0]?.lat != null ? { lat: sncfOuvrages.ouvrages[0].lat, lon: sncfOuvrages.ouvrages[0].lon, valeur: sncfOuvrages.ouvrages[0].km } : { lat: lieu.lat, lon: lieu.lon }));
  // GTFS statique : index officiel précalculé au build (zéro sous-requête), statistiques officielles des flux.
  let gtfsLus = 0;
  if (od?.gtfs && lieu.code) {
    const ids = od.gtfs.parCommune?.[lieu.code] || [];
    const feeds = ids.map((id) => od.gtfs.feeds?.[id]).filter(Boolean).slice(0, 5);
    gtfsLus = feeds.length;
    for (const f of feeds) chaFaits.push(fait('chantiers', ROLES_CONTEXTE[1].nom, `GTFS statique — ${f.titre}`, `Horaires théoriques : ${f.routes ?? '?'} ligne(s), ${f.arrets ?? '?'} arrêt(s), ${f.trajets ?? '?'} trajet(s) ; période ${f.debut || '?'} → ${f.fin || '?'} ; flux mis à jour ${f.maj || '?'}`, 'transport.data.gouv.fr — GTFS statique (statistiques officielles du flux)', f.maj || date, f.page || f.url, 'réseau', { lat: lieu.lat, lon: lieu.lon }));
  }
  for (const a of presseAnalysee.chantiers.slice(0, 4)) chaFaits.push(fait('chantiers', ROLES_CONTEXTE[1].nom, `Chantier/circulation daté — ${a.titre}`, `${a.date || 'date non fournie'} · ${a.source}`, a.url, a.date, a.url, 'commune'));
  const chaManque = `Durée et emprise non publiées dans OSM, Bison Futé ou les alertes quand elles manquent : non extrapolées. GTFS statique : ${gtfsLus ? `${gtfsLus} flux lu(s) via les statistiques officielles transport.data.gouv.fr (routes, arrêts, trajets, période ; les horaires arrêt par arrêt ne sont pas chargés)` : (horsFrance ? 'aucun flux indexé' : 'aucun flux GTFS indexé pour cette commune')} ; SIRI Lite / GTFS-RT Service Alerts lu${horsFrance ? ' (flux SNCF non applicable hors France ; tags OSM travaux et presse locale lus)' : ''}. Trafic/génie civil : Bison Futé/DIR ${bison?.ok ? `lu${bison.repli ? ` (repli régional ${bison.repli})` : (bison.reprise ? ` (reprise bornée ${bison.reprise})` : '')}` : (bison?.errors?.length ? `non lu (${bison.errors.join(' ; ')})` : 'non lu')} ; SNCF ponts-route ${sncfOuvrages?.ok ? 'lu' : (sncfOuvrages?.errors?.length ? `non lu (${sncfOuvrages.errors.join(' ; ')})` : 'non lu (budget ou hors France)')}.${osm.ok ? '' : ` OSM : ${osm.errors.join(' ; ') || 'non lu'}.`}`;
  ajouter('chantiers', chaFaits.length ? 'trouvé' : 'non trouvé', chaFaits, chaManque,
    horsFrance ? ['OpenStreetMap travaux', 'presse locale', 'opérateurs locaux (non trouvés par Socrata)'] : ['OpenStreetMap travaux (Overpass, géométrie linéaire)', 'Bison Futé / DIR — DATEX II (trafic et génie civil routier)', 'SNCF Open Data — ponts-route, SIRI Lite / GTFS-RT', 'presse datée']);

  const meteoFaits = [];
  if (meteo.ok) {
    const m = meteo.current, d = meteo.daily;
    meteoFaits.push(fait('meteo', ROLES_CONTEXTE[2].nom, `Prévision météo — ${lieu.nom}`,
      `${m ? `${m.temperature} °C, ${m.precipitation} mm au ${String(m.date || date).slice(0, 10)}` : ''}${d ? ` ; max/min prévus ${Math.max(...(d.tMax || [0]))} / ${Math.min(...(d.tMin || [0]))} °C, pluie cumulée ${d.precip?.reduce((s, x) => s + (Number(x) || 0), 0).toFixed(1)} mm sur ${d.dates?.length || 0} j` : ''}`,
      meteo.source, meteo.readAt?.slice(0, 10) || date, meteo.url, 'commune', { lat: lieu.lat, lon: lieu.lon, url: meteo.url }));
  }
  if (meteo.normales) {
    const nowMonth = new Date(`${date}T12:00:00Z`).getUTCMonth();
    const mTemp = meteo.normales.monthlyTemp?.[nowMonth];
    meteoFaits.push(fait('meteo', ROLES_CONTEXTE[2].nom, `Normales climatiques 1991-2020 — ${meteo.normales.maille}`,
      `mois courant : ${mTemp != null ? `${r1(mTemp)} °C` : '?'} ; moyenne annuelle ${r1(meteo.normales.annualTemp)} °C (${meteo.normales.note})`,
      meteo.normales.source, meteo.normales.date, meteo.normales.url, 'département'));
  }
  if (vigilance?.ok) {
    meteoFaits.push(fait('meteo', ROLES_CONTEXTE[2].nom, `Vigilance Météo-France — département ${lieu.dept}`,
      `niveau ${vigilance.niveau || 'non coloré'}${vigilance.echeanceCode ? ` (${vigilance.echeanceCode})` : ''}${vigilance.echeance ? ` ; échéance ${String(vigilance.echeance).slice(0, 16)}` : ''}${vigilance.miseAJour ? ` ; mise à jour ${vigilance.miseAJour}` : ''}${vigilance.resume && !/^Département /.test(vigilance.resume) ? ` ; ${vigilance.resume}` : ''}`,
      vigilance.source, vigilance.date || date, vigilance.url, 'département', { lat: lieu.lat, lon: lieu.lon }));
  }
  const vigErr = vigilance?.errors?.join(' ; ') || '';
  const vigilanceManque = vigilance?.ok ? null : (vigilance?.tokenPresent ? `${vigilance.source} : ${vigErr || 'erreur'} (secret Worker METEO_FRANCE_TOKEN présent)` : `jeton absent du Worker (secret METEO_FRANCE_TOKEN) ; ${bVigilance ? `${bVigilance.raison} (test ${bVigilance.dateTest})` : 'compte créé, validation e-mail en attente'}`);
  ajouter('meteo', meteoFaits.length ? (meteo.ok ? 'trouvé' : 'partiel') : 'non trouvé', meteoFaits,
    meteo.ok ? (horsFrance ? `Vigilance officielle non lue pour ce pays (source cherchée : portail national de vigilance) ; prévision lue sur API publique mondiale. ${decouverte?.wiki ? `Contexte Wikipédia (${decouverte.language}) lu.` : ''}` : `Prévision Open-Meteo lue ; vigilance officielle Météo-France ${vigilance?.ok ? 'lue (niveau départemental)' : `non lue : ${vigilanceManque}`}.`) : [meteo.errors.join(' ; '), 'source cherchée : Open-Meteo Forecast (API publique mondiale)'].filter(Boolean).join(' — '),
    horsFrance ? ['Open-Meteo Forecast (monde)', 'portail national de vigilance', 'Wikipédia local'] : ['Open-Meteo Forecast (monde)', 'Open-Meteo Climate 1991-2020', 'Vigilance Météo-France (API DonneesPubliquesVigilance)']);

  const polFaits = [];
  if (rneRow) {
    const maire = rneRow.maire || {};
    polFaits.push(fait('politique', ROLES_CONTEXTE[3].nom, `RNE — composition du conseil municipal de ${lieu.nom}`,
      `${rneRow.conseillers} conseillers municipaux ; ${rneRow.femmesPct != null ? `${rneRow.femmesPct} % de femmes` : 'part de femmes non publiée'} ; âge moyen ${rneRow.ageMoyen != null ? `${rneRow.ageMoyen} ans` : 'non publié'} ; maire ${maire.nom || 'non publié'}${maire.mandatDebut ? ` (mandat depuis ${maire.mandatDebut})` : ''}`,
      'RNE — Répertoire national des élus (Ministère de l’Intérieur), data.gouv.fr', (od?.meta?.rne?.maj || od?.readAt || date).slice(0, 10), 'https://www.data.gouv.fr/datasets/repertoire-national-des-elus-1/', 'commune', { lat: lieu.lat, lon: lieu.lon }));
  } else if (od) {
    polFaits.push(fait('politique', ROLES_CONTEXTE[3].nom, `RNE — ${lieu.nom}`, `aucune ligne publiée pour le code commune ${lieu.code || '?'} (non trouvé, pas zéro inventé)`, 'RNE — Répertoire national des élus (Ministère de l’Intérieur)', date, 'https://www.data.gouv.fr/datasets/repertoire-national-des-elus-1/', 'commune'));
  }
  for (const a of presseAnalysee.politique.slice(0, 4)) polFaits.push(fait('politique', ROLES_CONTEXTE[3].nom, `Signal politique délibération/scrutin — ${a.titre}`, `${a.date || 'date non fournie'} · ${a.source}`, a.url, a.date, a.url, 'commune'));
  const bodacc = e.bodacc?.ok ? e.bodacc.faits || [] : [];
  for (const f of bodacc.slice(0, 2)) if (/mairie|commune|société d'économie mixte|sem/i.test(`${f.commercant || ''} ${f.type || ''}`)) polFaits.push(fait('politique', ROLES_CONTEXTE[3].nom, `Annonce officielle BODACC — ${f.commercant || f.type}`, `${f.date || '?'} · ${f.type || ''}`, f.url || 'https://www.bodacc.fr', f.date, f.url, 'commune'));
  const polManque = horsFrance
    ? `Aucun résultat électoral local lu (commission électorale / portail local cherchés via Socrata et Wikipédia${decouverte?.socrata?.accepted?.length ? ' ; jeu local trouvé mais pas électoral' : ' ; 0 jeu local correspondant'}) ; presse locale datée lue.`
    : `Nuance politique non publiée dans le RNE : non inventée ; résultats par bureau de vote / nuance : ${bElec ? `${bElec.raison} (test ${bElec.dateTest}, ${bElec.url})` : 'aucun jeu national courant trouvé sur data.gouv'} — aucune nuance déduite du nom. RNE lu : composition, âge, parité, maire.`;
  ajouter('politique', polFaits.length ? 'trouvé' : 'non trouvé', polFaits, polManque,
    horsFrance ? ['catalogue mondial Socrata', 'Wikipédia local', 'presse locale'] : ['RNE — data.gouv.fr', 'résultats par bureau (non lus)', 'presse datée']);

  const saisFaits = [];
  if (meteo.normales?.monthlyTemp) {
    const nowMonth = new Date(`${date}T12:00:00Z`).getUTCMonth();
    const mois = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
    saisFaits.push(fait('saisonnalite', ROLES_CONTEXTE[4].nom, `Normales mensuelles 1991-2020 — ${meteo.normales.maille}`,
      `courbe 12 mois : ${meteo.normales.monthlyTemp.map((x, i) => `${mois[i].slice(0, 3)} ${r1(x)}`).join(', ')} ; mois de la demande : ${mois[nowMonth]} ${r1(meteo.normales.monthlyTemp[nowMonth])} °C vs annuelle ${r1(meteo.normales.annualTemp)} °C`,
      meteo.normales.source, meteo.normales.date, meteo.normales.url, 'département', { incertitude: 'modèle climatique CMIP6, maille département (chef-lieu), pas une série d’observations' }));
  }
  if (sncfTrafic?.ok) {
    saisFaits.push(fait('saisonnalite', ROLES_CONTEXTE[4].nom, `Régularité mensuelle TER — ${sncfTrafic.region}`,
      `courbe ${sncfTrafic.serie.length} mois : ${sncfTrafic.serie.map((r) => `${r.date} ${r1(r.taux)} %`).join(', ')} ; dernier mois ${sncfTrafic.date} à ${sncfTrafic.taux} %`,
      sncfTrafic.source, sncfTrafic.date, sncfTrafic.url, 'région', { incertitude: 'taux mensuel régional publié par SNCF Open Data ; pas une série communale de ventes' }));
  }
  // DROM-COM Pacifique : séries réelles des instituts locaux (ISPF, ISEE, STSEE/INSEE).
  const pac = od?.pacifique || null;
  if (pac?.monthly?.serie?.length) {
    const s = pac.monthly.serie; const last = s[s.length - 1];
    saisFaits.push(fait('saisonnalite', ROLES_CONTEXTE[4].nom, `Emploi salarié mensuel — ${pac.territoire} (${pac.institut})`, `${s.length} mois lus : ${s.slice(-12).map((x) => `${x.date} ${fmtInt(x.salaries)}`).join(', ')} ; dernier ${last.date} : ${fmtInt(last.salaries)} salariés (${fmtInt(last.etp)} ETP)`, pac.monthly.source, last.date, pac.monthly.url, 'territoire', { incertitude: 'série mensuelle salariés CPS publiée par l’ISPF ; pas une série de ventes locales' }));
  }
  const pacPop = pac?.population?.serie?.length ? pac.population.serie[pac.population.serie.length - 1] : null;
  if (pacPop) saisFaits.push(fait('saisonnalite', ROLES_CONTEXTE[4].nom, `Population — ${pac.territoire}`, `${pacPop.annee} : ${fmtInt(pacPop.population)} habitants (${pac.population.titre})`, pac.population.source, String(pacPop.annee), pac.population.url, 'territoire'));
  const pacEmp = pac?.emploi?.serie?.length ? pac.emploi.serie[pac.emploi.serie.length - 1] : null;
  if (pacEmp) saisFaits.push(fait('saisonnalite', ROLES_CONTEXTE[4].nom, `Emploi — ${pac.territoire}`, `${pacEmp.annee} : taux d’emploi ${pacEmp.tauxEmploi != null ? `${r1(pacEmp.tauxEmploi * 100)} %` : 'non publié'}, taux de chômage ${pacEmp.tauxChomage != null ? `${r1(pacEmp.tauxChomage * 100)} %` : 'non publié'} (${pac.emploi.titre})`, pac.emploi.source, String(pacEmp.annee), pac.emploi.url, 'territoire'));
  const pacCom = pac?.parCommune?.[lieu.code] || null;
  if (pacCom?.population != null) saisFaits.push(fait('saisonnalite', ROLES_CONTEXTE[4].nom, `Population — ${lieu.nom} (${pac.territoire})`, `${fmtInt(pacCom.population)} habitants en ${pacCom.annee || pac.population?.date || '?'} (${pac.population?.titre || 'recensement'})`, pac.population?.source, String(pacCom.annee || pac.population?.date || date), pac.population?.url, pacCom.echelle || 'commune'));
  if (pacCom?.emploi2019 != null) saisFaits.push(fait('saisonnalite', ROLES_CONTEXTE[4].nom, `Emploi — ${lieu.nom} (${pac.territoire})`, `${fmtInt(pacCom.emploi2019)} personnes de 15 ans et + ayant un emploi (lieu de travail) en ${pacCom.emploiAnnee || 2019}`, pac.emploi?.source, String(pacCom.emploiAnnee || 2019), pac.emploi?.url, 'commune'));
  const pacManque = pac ? (pac.monthly?.serie?.length ? `Série mensuelle locale lue (${pac.institut} : ${pac.monthly.titre}) ; population/emploi locaux lus quand publiés ; aucune série mensuelle de ventes trouvée.` : `Aucune série mensuelle publiée par l’institut local testé (${pac.institut}) au ${pac.readAt?.slice(0, 10) || date} : ${pac.note || (pac.erreur ? `erreur de lecture : ${pac.erreur}` : 'série mensuelle absente')} ; sources testées : ${(pac.sourceTestee || []).join(' → ')}.`) : '';
  const saisManque = saisFaits.length
    ? (pacManque || (horsFrance ? 'Normale climatique mensuelle lue à la maille départementale française absente hors France ; aucune série mensuelle locale trouvée : aucune saisonnalité inventée.' : `Normale thermique mensuelle lue${sncfTrafic?.ok ? ` ; série mensuelle de régularité TER lue (${sncfTrafic.date})` : ''} ; série mensuelle communale Sitadel2 : ${sitadelTxt} ; aucune série mensuelle de ventes ou fréquentation trouvée : aucune saisonnalité commerciale inventée.`))
    : `${pacManque || ''} Aucune série mensuelle ni normale climatique mensuelle trouvée pour ce lieu${horsFrance ? '' : ` (Sitadel2 : ${sitadelTxt})`} ; aucune saisonnalité commerciale inventée.`;
  ajouter('saisonnalite', saisFaits.length ? 'partiel' : 'non trouvé', saisFaits,
    saisManque,
    [...(horsFrance ? ['Wikipédia local', 'catalogue Socrata', 'presse locale'] : ['Open-Meteo Climate 1991-2020', 'NASA POWER — climatologie mensuelle T2M au point (repli hors maille départementale)', 'SNCF Open Data — régularité mensuelle TER', 'Sitadel2 (séries mensuelles communales — reprise 2026-12-30)', 'INSEE / DVF mensuel']), 'ISPF (Polynésie française) — 10102, 10001, 10105', 'ISEE (Nouvelle-Calédonie) — RP 2025, emploi RP 2019', 'STSEE / INSEE (Wallis-et-Futuna) — RP 2023']);

  const inegFaits = [];
  if (iris.ok) {
    const com = iris.commune;
    if (iris.plusRiche) inegFaits.push(fait('inegalites', ROLES_CONTEXTE[5].nom, `IRIS le plus riche — ${iris.plusRiche.nom} (${iris.plusRiche.commune})`, `${fmtInt(iris.plusRiche.revenuMedian)} €/an médian, pauvreté ${iris.plusRiche.tauxPauvrete != null ? `${iris.plusRiche.tauxPauvrete} %` : 'non publiée'}, ${iris.plusRiche.population != null ? `${fmtInt(iris.plusRiche.population)} hab.` : 'pop. ?'}, à ${iris.plusRiche.distanceKm ?? '?'} km`, iris.source, iris.date, 'https://www.insee.fr/fr/statistiques/8229323', `quartier IRIS ${iris.plusRiche.code}`, { lat: iris.plusRiche.lat, lon: iris.plusRiche.lon, valeur: iris.plusRiche.revenuMedian }));
    if (iris.plusPauvre) inegFaits.push(fait('inegalites', ROLES_CONTEXTE[5].nom, `IRIS le plus pauvre — ${iris.plusPauvre.nom} (${iris.plusPauvre.commune})`, `${fmtInt(iris.plusPauvre.revenuMedian)} €/an médian, pauvreté ${iris.plusPauvre.tauxPauvrete != null ? `${iris.plusPauvre.tauxPauvrete} %` : 'non publiée'}, à ${iris.plusPauvre.distanceKm ?? '?'} km`, iris.source, iris.date, 'https://www.insee.fr/fr/statistiques/8229323', `quartier IRIS ${iris.plusPauvre.code}`, { lat: iris.plusPauvre.lat, lon: iris.plusPauvre.lon, valeur: iris.plusPauvre.revenuMedian }));
    if (iris.fallback && com?.revenuMedian != null) {
      const ech = iris.fallback.echelle;
      inegFaits.push(fait('inegalites', ROLES_CONTEXTE[5].nom, `Revenu médian ${ech === 'commune' ? 'commune' : 'départemental'} — ${ech === 'commune' ? lieu.nom : `département ${lieu.dept}`}`, `${fmtInt(com.revenuMedian)} €/an — ${iris.fallback.libelle}${iris.reference ? ` ; référence ${iris.reference.libelle} : ${fmtInt(iris.reference.revenuMedian)} €/an` : ''}`, iris.source, iris.date, 'https://www.insee.fr/fr/statistiques/8229323', ech === 'commune' ? 'commune' : 'département', { lat: lieu.lat, lon: lieu.lon, valeur: com.revenuMedian }));
    } else if (com?.revenuMedian != null) inegFaits.push(fait('inegalites', ROLES_CONTEXTE[5].nom, `Revenu médian commune — ${lieu.nom}`, `${fmtInt(com.revenuMedian)} €/an (moyenne pondérée des ${com.iris} IRIS), pauvreté ${com.tauxPauvrete != null ? `${r1(com.tauxPauvrete)} %` : 'non publiée'}`, iris.source, iris.date, 'https://www.insee.fr/fr/statistiques/8229323', 'commune'));
    if (iris.plusRiche && iris.plusPauvre && iris.plusRiche.revenuMedian && iris.plusPauvre.revenuMedian) {
      inegFaits.push(fait('inegalites', ROLES_CONTEXTE[5].nom, `Écart quartiers riches / pauvres — ${lieu.nom}`, `${r2(iris.plusRiche.revenuMedian / iris.plusPauvre.revenuMedian)} × (${fmtInt(iris.plusRiche.revenuMedian)} vs ${fmtInt(iris.plusPauvre.revenuMedian)} €/an)`, iris.source, iris.date, 'https://www.insee.fr/fr/statistiques/8229323', 'quartiers IRIS'));
    }
  }
  if (od && qpvCommune.length) inegFaits.push(fait('inegalites', ROLES_CONTEXTE[5].nom, `QPV 2024 — ${lieu.nom}`, `${qpvCommune.length} quartier(s) prioritaire(s) : ${qpvCommune.map((q) => q.nom).slice(0, 8).join(', ')}`, 'QPV 2024 — data.gouv.fr', (od.readAt || date).slice(0, 10), qpvURL, 'commune'));
  ajouter('inegalites', inegFaits.length ? 'trouvé' : 'non trouvé', inegFaits,
    iris.ok ? (iris.fallback ? `Revenu lu à l’échelle ${iris.fallback.echelle} : ${iris.fallback.libelle}${iris.reference ? ` ; référence ${iris.reference.libelle} (${fmtInt(iris.reference.revenuMedian)} €/an)` : ''} ; IRIS non publié pour cette commune (${iris.quartiers.length} IRIS lus dans l’agrégat) ; écart quartiers non calculable ; QPV 2024 lus (${qpvCommune.length}, géométrie sur la carte) ; activité par IRIS non lue.` : `Revenus et pauvreté IRIS lus ; QPV 2024 lus (${qpvCommune.length} dans la commune, géométrie sur la carte) ; activité par IRIS non lue.`) : (iris.errors.join(' ; ') || 'IRIS indisponible.'),
    ['INSEE FiLoSoFi IRIS', 'INSEE FiLoSoFi base communale', 'INSEE FiLoSoFi base départementale (Q221)', 'INSEE RP IRIS', 'QPV 2024 (data.gouv)']);

  // Cours d'eau : une dimension transversale (projetée et liée à l'inondation).
  const eauFaits = [];
  if (eau.troncon) eauFaits.push(fait('eau', 'Cours d’eau et inondation', `Tronçon Vigicrues proche — ${eau.troncon.label}`, `à ${eau.troncon.distanceKm} km ; niveau publié : ${eau.troncon.niveauVigicrues || 'non renseigné'}`, eau.troncon.source, eau.troncon.date, eau.troncon.url, 'tronçon', { lat: eau.troncon.lat, lon: eau.troncon.lon }));
  if (eau.ok) eauFaits.push(fait('eau', 'Cours d’eau et inondation', `Hauteur d’eau réelle — ${eau.station.nom} (${eau.station.cours || 'cours d’eau'})`, `${eau.hauteurCm} cm (${eau.hauteurMm} mm) au ${eau.dateObs || '?'} ; min/max lus sur ${eau.nObs} obs. : ${Math.round(eau.minMm / 10)}–${Math.round(eau.maxMm / 10)} cm ; station à ${eau.station.distanceKm} km ; ${eau.qualification || ''}`, eau.source, eau.dateObs?.slice(0, 10) || date, eau.url, 'station hydrométrique', { lat: eau.station.lat, lon: eau.station.lon, valeur: eau.hauteurCm }));
  if (eau.seuils?.ok) eauFaits.push(fait('eau', 'Cours d’eau et inondation', `Seuils de crue publiés — ${eau.station?.nom || 'station'}`, eau.seuils.valeurs.map((v) => `${v.valeurMm} mm (${r1(v.valeurMm / 10)} cm)${v.activationDate ? ` activé ${v.activationDate}` : ''}${v.desactivationDate ? ` désactivé ${v.desactivationDate}` : ''}`).join(' ; '), eau.seuils.source, date, eau.seuils.url, 'station hydrométrique', { lat: eau.station?.lat, lon: eau.station?.lon, valeur: eau.seuils.valeurs[0].valeurMm }));
  if (!eau.ok) eauFaits.push(fait('eau', 'Cours d’eau et inondation', `Hauteur d’eau — ${lieu.nom}`, 'non trouvée', horsFrance ? 'source cherchée : portail open data du pays, web' : ((eau.cheminTente || []).join(' → ') || 'Hub’Eau / Vigicrues'), date, null, 'commune'));
  const eauStatut = eau.ok ? 'trouvé' : (eau.troncon ? 'partiel' : 'non trouvé');
  const eauManque = eau.ok
    ? `Seuils HydroPortail ${eau.seuils?.ok ? 'lus' : `non lus${eau.seuils?.errors?.length ? ` (${eau.seuils.errors.join(' ; ')})` : ''}`} ; projections hydrologiques Explore2 bloquées : ${bExplore2 ? `${bExplore2.raison} (test ${bExplore2.dateTest})` : 'accès sur commande avec identifiant'} ; hauteur, min/max et seuils lus.`
    : (horsFrance ? 'Hors France, aucun connecteur hydrométrique local découvert pour ce lieu ; source cherchée : portail open data du pays, web.' : ([eau.errors.join(' ; '), (eau.cheminTente || []).length ? `chemin tenté : ${eau.cheminTente.join(' → ')}` : ''].filter(Boolean).join(' — ') || 'non trouvé'));
  dimensions.push({ id: 'eau', nom: 'Cours d’eau et inondation', statut: eauStatut, faits: eauFaits, manque: eauManque, sourceCherchee: horsFrance ? ['portail open data du pays', 'web'] : ['Vigicrues / SCHAPI', 'Hub’Eau hydrométrie (API v2)', 'HydroPortail — seuils de crue', 'Explore2 / Drias'] });

  // Projections : dimension transversale officielle (Omphale, PIB régional, blocages écrits).
  const projFaits = [];
  if (od?.omphale?.pop) {
    const pop = od.omphale.pop; const y0 = 2023; const yEnd = 2070; const yMid = 2030;
    const p0 = Number(pop[y0]), pMid = Number(pop[yMid]), pEnd = Number(pop[yEnd] ?? pop[Math.max(...Object.keys(pop).map(Number))]);
    if (Number.isFinite(p0) && Number.isFinite(pMid)) {
      const evo = p0 ? ((pMid - p0) / p0) * 100 : null;
      projFaits.push(fait('projections', 'Projections et tendances officielles', `Projection de population Omphale 2026 — ${od.omphale.nom} (département ${lieu.dept})`, `${fmtInt(p0)} milliers en ${y0} → ${fmtInt(pMid)} en ${yMid} (${evo != null ? `${evo >= 0 ? '+' : ''}${r1(evo)} %` : '?'})${Number.isFinite(pEnd) ? ` → ${fmtInt(pEnd)} en ${yEnd}` : ''} ; scénario central`, 'Insee — Omphale 2026, projections de population 2023-2070 (scénario central)', (od.readAt || date).slice(0, 10), 'https://www.insee.fr/fr/statistiques/9166468', 'département', { valeur: pMid }));
    }
  }
  if (od?.gdpRegion) {
    const g = od.gdpRegion;
    projFaits.push(fait('projections', 'Projections et tendances officielles', `PIB régional 2023 — ${g.region}`, `${fmtInt(g.valeurM)} M€ courants (NUTS 2 ${g.nuts}) ; série Eurostat mise à jour ${g.updated || '?'}`, g.source, '2023', g.url, 'région', { valeur: g.valeurM }));
  }
  if (horsFrance) {
    // Hors France : aucune source nationale française appliquée.
  } else {
    if (sncfTrafic?.ok) projFaits.push(fait('projections', 'Projections et tendances officielles', `Régularité mensuelle TER — ${sncfTrafic.region}`, `dernier mois ${sncfTrafic.date} : ${sncfTrafic.taux} % ; plage ${sncfTrafic.serie.length} mois : ${r1(sncfTrafic.min)}–${r1(sncfTrafic.max)} % ; ${sncfTrafic.serie[0].trainsProgrammes ? `${fmtInt(sncfTrafic.serie[0].trainsProgrammes)} trains programmés, ${fmtInt(sncfTrafic.serie[0].trainsAnnules || 0)} annulés` : ''}`, sncfTrafic.source, sncfTrafic.date, sncfTrafic.url, 'région', { valeur: sncfTrafic.taux }));
    else if (sncfTrafic?.errors?.length) projFaits.push(fait('projections', 'Projections et tendances officielles', `Régularité TER — ${lieu.nom}`, `non trouvée : ${sncfTrafic.errors.join(' ; ')}`, 'SNCF Open Data — régularité mensuelle TER', date, sncfTrafic.url, 'région'));
    if (bison?.ok) projFaits.push(fait('projections', 'Projections et tendances officielles', `Événements routiers Bison Futé / DIR — ${lieu.nom}`, `${bison.total} événement(s) actif(s) dans 30 km (${bison.travaux} chantier(s) de génie civil routier, ${bison.trafic} perturbation(s)/gestion) au flux DATEX II national`, bison.source, bison.date, bison.url, 'commune', { valeur: bison.total }));
    else if (bison?.errors?.length) projFaits.push(fait('projections', 'Projections et tendances officielles', `Bison Futé / DIR — ${lieu.nom}`, `non lu : ${bison.errors.join(' ; ')}`, 'Bison Futé / DIR — DATEX II', date, bison.url, 'commune'));
    if (sncfOuvrages?.ok) projFaits.push(fait('projections', 'Projections et tendances officielles', `Génie civil SNCF — ouvrages d’art à moins de 25 km de ${lieu.nom}`, `${sncfOuvrages.total} pont(s)-route SNCF dans 25 km (liste nationale des ponts-route)`, sncfOuvrages.source, sncfOuvrages.date, sncfOuvrages.url, 'ouvrage d’art', { valeur: sncfOuvrages.total }));
  }
  const projManque = `Trafic : Bison Futé/DIR ${bison?.ok ? 'lu' : 'non lu'} ; régularité TER SNCF ${sncfTrafic?.ok ? 'lue' : 'non lue'} ; génie civil SNCF ponts-route ${sncfOuvrages?.ok ? 'lu' : 'non lu'} ; Sitadel2 locaux non résidentiels : ${sitadelTxt} ; Explore2 : ${bExplore2 ? `${bExplore2.raison} (test ${bExplore2.dateTest})` : 'accès sur commande'}.${od ? '' : ' Registres officiels indisponibles pour ce lieu.'}`;
  const projectionsDimension = { id: 'projections', nom: 'Projections et tendances officielles', statut: projFaits.length ? 'trouvé' : 'non trouvé', faits: projFaits, manque: projManque, sourceCherchee: ['Insee Omphale 2026', 'Eurostat PIB NUTS 2', 'Bison Futé / DIR — DATEX II', 'SNCF Open Data — régularité TER, ponts-route', 'Explore2 / Drias'] };

  // Étape 79 : dimension constructibilité parcellaire, lue dans l'agrégat précalculé du pack officiel (zéro sous-requête réseau).
  const dimConstr = horsFrance ? null : dimensionConstructibilite(officiel?.data, lieu.code);
  if (dimConstr) {
    const pC = dimConstr.parcelles, zC = dimConstr.zones;
    const faitsC = [];
    if (pC?.total) faitsC.push(fait('constructibilite', 'Constructibilité parcellaire', `Parcellaire cadastral — ${lieu.nom}`, `${fmtInt(pC.total)} parcelles ; médiane ${fmtInt(pC.medianeM2)} m² ; plus grand tènement ${fmtInt(pC.maxM2)} m² ; ${fmtInt(pC.auDessusSeuil)} parcelles ≥ ${fmtInt(pC.seuil)} m²`, pC.source || 'Etalab cadastre', pC.date || date, pC.url || null, 'commune', { valeur: pC.total, echelle: pC.echelle, precalcule: true }));
    if (zC?.publie) {
      const rep = zC.repartition || {};
      faitsC.push(fait('constructibilite', 'Constructibilité parcellaire', `Zonage PLU/GPU — ${lieu.nom}`, `parcelles par zone : U ${fmtInt(rep.U?.parcelles || 0)} · AU ${fmtInt(rep.AU?.parcelles || 0)} · A ${fmtInt(rep.A?.parcelles || 0)} · N ${fmtInt(rep.N?.parcelles || 0)} ; ${fmtInt(zC.parcellesAssignees || 0)} parcelle(s) rattachée(s) à une zone publiée`, zC.source || 'API Carto GPU (IGN)', zC.date || date, zC.url || null, 'commune', { echelle: zC.echelle }));
    } else {
      faitsC.push(fait('constructibilite', 'Constructibilité parcellaire', `Zonage PLU/GPU — ${lieu.nom}`, `zonage non publié pour cette commune : ${zC?.raison || 'aucun polygone GPU retourné'}`, 'API Carto GPU (IGN) — WFS zone_urba', zC?.date || date, zC?.url || null, 'commune', { publie: false }));
    }
    const dimension = { id: 'constructibilite', nom: 'Constructibilité parcellaire', statut: faitsC.length ? 'trouvé' : 'non trouvé', faits: faitsC, manque: faitsC.length ? null : 'aucun agrégat parcellaire précalculé pour cette commune', sourceCherchee: ['Etalab / DGFiP — cadastre parcellaire', 'API Carto GPU (IGN) — zonage PLU/GPU'], resume: dimConstr.resume, precalcule: true };
    dimensions.push(dimension);
    dimConstr.dimension = dimension;
  }
  const specialistes = questionsSpecialistes(lieu, date, faits);
  const eauDimension = dimensions.find((d) => d.id === 'eau') || null;
  const sixDimensions = dimensions.filter((d) => d.id !== 'eau');
  const tousFaits = [...dimensions.flatMap((d) => d.faits), ...projFaits];
  const manques = [...dimensions, projectionsDimension].filter((d) => d.statut !== 'trouvé' || d.manque).map((d) => ({ dimension: d.nom, statut: d.statut, manque: d.manque }));
  // Blocages datés : le build porte les sources fermées, l'invocation met à jour Vigilance/Sitadel selon le secret et la date.
  const blocagesDyn = [...blocages];
  const upsertBlocage = (re, obj) => { const i = blocagesDyn.findIndex((b) => re.test(b.source || '')); if (i >= 0) blocagesDyn[i] = { ...blocagesDyn[i], ...obj }; else blocagesDyn.push(obj); };
  if (!horsFrance) {
    if (vigilance?.ok) upsertBlocage(/Vigilance/i, { statut: 200, ouvert: true, raison: 'accessible avec le jeton du Worker (METEO_FRANCE_TOKEN)', dateTest: date, tokenPresent: true });
    else if (tokenMeteo) upsertBlocage(/Vigilance/i, { statut: null, ouvert: false, raison: `${vigErr || 'erreur'} (jeton présent dans le Worker)`, dateTest: date, tokenPresent: true });
    if (sitadel?.ok) upsertBlocage(/Sitadel/i, { statut: 200, ouvert: true, raison: `accessible : ${sitadel.lignes ?? '?'} ligne(s) lue(s)`, dateTest: date });
  }
  const couverture = couvertureDe(dimensions, projectionsDimension);
  const montant = {
    lieu, date, pays: lieu.pays, dimensions: sixDimensions, eauDimension, projectionsDimension, constructibilite: dimConstr || null, faits: tousFaits, meteo, iris, eau, osm, siri, vigilance, bison, sncfTrafic, sncfOuvrages, pluGpu, sitadel, officiel: officielSlim, decouverte, blocages: blocagesDyn, presse: presseAnalysee, couverture,
    specialistes, manques, plu: plu ? { zone: plu.zone || null, typezone: plu.typezone || null, libelle: plu.libelle || null, date: plu.date || null, source: plu.source || null, url: plu.url || null, idurba: plu.idurba || null } : null,
    sourceDiscovery: {
      principe: 'Les spécialistes reçoivent un rôle (ce qu’ils vérifient, ce qu’ils rendent, ce qu’ils ne font jamais). Leurs questions et leurs sources ne sont pas des listes figées : ils lisent le lieu, le pays, la date, le métier et les faits déjà trouvés, puis découvrent les sources disponibles. Aucune liste de pays en dur : la découverte part du point géocodé, du pays et de la langue déduits du lieu.',
      connecteurs: [
        { schema: 'prévision météo mondiale', source: 'Open-Meteo Forecast', pays: 'monde' },
        { schema: 'vigilance météorologique officielle', source: 'Vigilance Météo-France (API DonneesPubliquesVigilance, jeton secret Worker METEO_FRANCE_TOKEN)', pays: 'France' },
        { schema: 'événements routiers, trafic et génie civil routier', source: 'Bison Futé / DIR — DATEX II (RRN)', pays: 'France' },
        { schema: 'régularité mensuelle TER', source: 'SNCF Open Data — API Explore v2.1 regularite-mensuelle-ter', pays: 'France' },
        { schema: 'ouvrages d’art ferroviaires (ponts-route)', source: 'SNCF Open Data — API Explore v2.1 liste-des-ponts-route', pays: 'France' },
        { schema: 'zonage PLU/GPU communal', source: 'API Carto GPU (IGN) — zone-urba (appel conditionnel si absent du dossier)', pays: 'France' },
        { schema: 'Sitadel2 (appel écrit, reprise 2026-12-30T07:45Z)', source: 'SDES / DiDo — datafiles 577a8a66…', pays: 'France' },
        { schema: 'normales climatiques mensuelles', source: 'Open-Meteo Climate 1991-2020 (maille département France)', pays: 'France' },
        { schema: 'hydrométrie temps réel', source: 'Hub’Eau hydrométrie API v2 (station la plus proche précalculée par commune)', pays: 'France' },
        { schema: 'seuils de crue publiés', source: 'HydroPortail — page seuils de la station', pays: 'France' },
        { schema: 'géométrie vigilance crue', source: 'Vigicrues / SCHAPI (tronçons précalculés par département)', pays: 'France' },
        { schema: 'revenus et pauvreté à l’IRIS', source: 'INSEE RP 2022 / FiLoSoFi 2021 (agrégat précalculé par commune)', pays: 'France' },
        { schema: 'urbanisme et quartiers prioritaires', source: 'API Carto GPU (IGN), QPV 2024 data.gouv.fr', pays: 'France' },
        { schema: 'élus et composition des conseils', source: 'RNE — Ministère de l’Intérieur (data.gouv.fr)', pays: 'France' },
        { schema: 'projections de population', source: 'Insee Omphale 2026', pays: 'France' },
        { schema: 'PIB régional', source: 'Eurostat nama_10r_2gdp (NUTS 2)', pays: 'France' },
        { schema: 'chantiers et gares', source: 'OpenStreetMap Overpass API', pays: 'monde' },
        { schema: 'alertes trafic ferroviaire', source: 'SNCF Open Data — SIRI Lite / GTFS-RT Service Alerts (proxy transport.data.gouv.fr)', pays: 'France' },
        { schema: 'projets et délibérations datés', source: 'presse web datée (Google/Bing RSS)', pays: 'monde' },
        { schema: 'découverte hors France', source: 'Nominatim (pays, langue, site) → Wikipédia langue locale → catalogue mondial Socrata (US puis EU) → presse locale Bing RSS → OSM Overpass → Open-Meteo ; remplacement de source morte écrit dans decouverte.cheminRemplacement', pays: 'monde' },
      ],
    },
    comptes: null,
  };
  montant.comptes = construireComptes(reader, dimensions);
  montant.sousRequetes = reader.used;
  montant.tempsMs = elapsedMs(t0, t0d, 10);
  return montant;
}

function couvertureDe(dimensions, projectionsDimension = null) {
  const all = [...(dimensions || []), ...(projectionsDimension ? [projectionsDimension] : [])];
  const estPresse = (f) => /presse|Bing|Wikipédia|Socrata/i.test(`${f.source || ''} ${f.agent || ''}`);
  const parDimension = {}; let officiel = 0, presse = 0, manquant = 0;
  for (const d of all) {
    const fs = d.faits || []; const po = fs.filter((f) => estPresse(f)).length; const of = fs.length - po;
    const mn = d.statut === 'trouvé' ? 0 : (d.statut === 'partiel' ? 1 : 2);
    parDimension[d.id || d.nom] = { statut: d.statut, faits: fs.length, officiel: of, presse: po, manquant: mn };
    officiel += of; presse += po; manquant += mn;
  }
  return { parDimension, resume: { officiel, presse, manquant, dimensions: all.length } };
}

function construireComptes(reader, dimensions) {
  const journal = reader.journal || [];
  const map = new Map();
  for (const e of journal) {
    const cur = map.get(e.source) || { source: e.source, appels: 0, caches: [], echecs: [], ms: 0, agents: new Set() };
    cur.appels += e.appels || 0; if (e.cache && !cur.caches.includes(e.cache)) cur.caches.push(e.cache); if (e.echec && !cur.echecs.includes(e.echec)) cur.echecs.push(e.echec); cur.ms += e.ms || 0; cur.agents.add(e.agent || 'contexte'); map.set(e.source, cur);
  }
  const parSource = [...map.values()].map((s) => ({ source: s.source, appels: s.appels, caches: s.caches, echecs: s.echecs, ms: s.ms, agents: [...s.agents] }));
  const parAgent = [...new Set(journal.map((e) => e.agent))].map((id) => ({ agent: id, nom: ROLES_CONTEXTE.find((r) => r.id === id)?.nom || (id === 'terrain' ? 'Terrain — cours d’eau' : id === 'meteo' ? 'Météo et climat' : id), sources: journal.filter((e) => e.agent === id).map((e) => ({ source: e.source, appels: e.appels, cache: e.cache })) }));
  return { total: reader.used, plafond: reader.limit, parSource, parAgent };
}

/* ---------- 50 000 scénarios locaux, graine fixe, sans LLM ---------- */
export function simulerMasse({ question = '', dossier, contexte, n = NB_SCENARIOS, graine = null } = {}) {
  const t0 = perfMs(), t0d = Date.now();
  const lieu = contexte.lieu;
  const e = dossier?.equipe || {};
  const l = (dossier.rows || []).find((r) => String(r.code || r.commune?.code || '') === String(dossier.bestCode || '')) || dossier.rows?.[0] || {};
  const popActuelle = Number(l.pop ?? l.commune?.population ?? e.iris?.byCode?.[lieu.code]?.population) || null;
  const scenario = dossier?.scenario || 'general';
  const partHyp = 0.10;
  const base = popActuelle ? popActuelle * partHyp : null;
  const seed = graine != null ? (Number(graine) >>> 0) : hashGraine(`${question}|${lieu.nom}|${lieu.code}|${contexte.date}`);
  const params = [];
  // Trafic ferroviaire TER : taux de régularité mensuel réel (SNCF Open Data), série sur 12 mois.
  const ter = contexte.sncfTrafic || null;
  let terParam;
  if (ter?.ok && Number.isFinite(Number(ter.taux))) {
    const taux12 = (ter.taux12 || [ter.taux]).map(Number).filter(Number.isFinite);
    const mn = Math.min(...taux12), mx = Math.max(...taux12);
    terParam = { id: 'regularite_ter', nom: `Régularité TER — ${ter.region}`, source: ter.source, date: ter.date, min: r2(mn), max: r2(mx), tendance: r2(ter.taux), unite: '%', used: true, mois: taux12.length, hypothesis: 'Effet de la régularité TER sur la clientèle : chaque point sous 100 % fait perdre 0,5 % [H] (facteur = 1 − (100 − taux)/100 × 0,5).' };
  } else terParam = { id: 'regularite_ter', nom: 'Régularité TER', source: 'SNCF Open Data — régularité mensuelle TER', min: null, max: null, tendance: null, unite: '%', used: false, unknown: `non trouvé (${ter?.errors?.join(' ; ') || 'régularité TER indisponible'}) : paramètre inconnu, sort du tirage` };
  params.push(terParam);
  // Bison Futé / DIR : événements routiers actifs dans 30 km (trafic + génie civil routier).
  const bis = contexte.bison || null;
  let bisonParam, chantierRoutierParam;
  if (bis?.ok) {
    const n = bis.total || 0, nTrav = bis.travaux || 0;
    if (n > 0) bisonParam = { id: 'evenements_voirie', nom: 'Événements routiers actifs — Bison Futé/DIR (30 km)', source: bis.source, date: bis.date, min: 0, max: r2(Math.min(1, n / 3)), tendance: r2(Math.min(1, n / 3)), unite: 'probabilité', used: true, nbEvenements: n, hypothesis: 'Chaque tirage sous la probabilité observée (min(1, nb événements actifs / 3)) applique une baisse de trafic de 5 % [H].' };
    else bisonParam = { id: 'evenements_voirie', nom: 'Événements routiers actifs — Bison Futé/DIR', source: bis.source, date: bis.date, min: null, max: null, tendance: null, unite: 'probabilité', used: false, unknown: 'non trouvé (0 événement routier actif dans 30 km au flux Bison Futé) : paramètre inconnu, sort du tirage' };
    if (nTrav > 0) chantierRoutierParam = { id: 'chantiers_routiers', nom: 'Chantiers routiers en cours — Bison Futé/DIR (30 km)', source: bis.source, date: bis.date, min: 0.90, max: 1, tendance: 0.95, unite: '×', used: true, nbChantiers: nTrav, hypothesis: 'Chantier routier actif dans 30 km : baisse de flux de 0 à 10 %, tendance −5 % [H].' };
    else chantierRoutierParam = { id: 'chantiers_routiers', nom: 'Chantiers routiers en cours — Bison Futé/DIR', source: bis.source, date: bis.date, min: null, max: null, tendance: null, unite: '×', used: false, unknown: 'non trouvé (0 chantier routier actif dans 30 km au flux Bison Futé) : paramètre inconnu, sort du tirage' };
  } else {
    const msg = bis?.errors?.join(' ; ') || 'Bison Futé indisponible';
    bisonParam = { id: 'evenements_voirie', nom: 'Événements routiers actifs — Bison Futé/DIR', source: 'Bison Futé / DIR — DATEX II', min: null, max: null, tendance: null, unite: 'probabilité', used: false, unknown: `non trouvé (${msg}) : paramètre inconnu, sort du tirage` };
    chantierRoutierParam = { id: 'chantiers_routiers', nom: 'Chantiers routiers en cours — Bison Futé/DIR', source: 'Bison Futé / DIR — DATEX II', min: null, max: null, tendance: null, unite: '×', used: false, unknown: `non trouvé (${msg}) : paramètre inconnu, sort du tirage` };
  }
  params.push(bisonParam, chantierRoutierParam);
  // Génie civil ferroviaire SNCF : ponts-route publics dans 25 km.
  const ponts = contexte.sncfOuvrages || null;
  let pontsParam;
  if (ponts?.ok && (ponts.total || 0) > 0) pontsParam = { id: 'ouvrages_sncf', nom: 'Ouvrages d’art SNCF à moins de 25 km', source: ponts.source, date: ponts.date, min: 0.92, max: 1, tendance: 0.96, unite: '×', used: true, nbOuvrages: ponts.total, hypothesis: 'Ouvrages d’art SNCF (liste des ponts-route) à moins de 25 km : contrainte d’accès de 0 à 8 %, tendance −4 % [H].' };
  else pontsParam = { id: 'ouvrages_sncf', nom: 'Ouvrages d’art SNCF à moins de 25 km', source: 'SNCF Open Data — liste des ponts-route', min: null, max: null, tendance: null, unite: '×', used: false, unknown: `non trouvé (${ponts?.ok ? '0 ouvrage dans 25 km' : (ponts?.errors?.join(' ; ') || 'non lu (budget ou hors France)')}) : paramètre inconnu, sort du tirage` };
  params.push(pontsParam);
  // Vigilance Météo-France : niveau lu pour le département, aucune couleur inventée.
  const vig = contexte.vigilance || null;
  let vigilanceParam;
  if (vig?.ok) {
    const niv = String(vig.niveau || '').toLowerCase();
    const p = /rouge/.test(niv) ? 0.2 : /orange/.test(niv) ? 0.1 : /jaune/.test(niv) ? 0.04 : 0;
    if (p > 0) vigilanceParam = { id: 'vigilance_meteo', nom: `Vigilance Météo-France — département ${vig.departement || lieu.dept}`, source: vig.source, date: vig.date, min: 0, max: p, tendance: p, unite: 'probabilité', used: true, niveau: niv, hypothesis: `Niveau ${niv} lu : probabilité d’aléa retenue ${p} par jour, perte d’activité de 5 % le jour d’aléa [H].` };
    else vigilanceParam = { id: 'vigilance_meteo', nom: 'Vigilance Météo-France', source: vig.source, date: vig.date, min: 0, max: 0, tendance: 0, unite: 'probabilité', used: true, niveau: niv || 'vert/non coloré', hypothesis: 'Niveau vert ou non coloré lu : probabilité d’aléa 0, aucun effet inventé.' };
  } else vigilanceParam = { id: 'vigilance_meteo', nom: 'Vigilance Météo-France', source: 'Vigilance Météo-France (API DonneesPubliquesVigilance)', min: null, max: null, tendance: null, unite: 'probabilité', used: false, unknown: `non trouvé (${vig?.errors?.join(' ; ') || 'jeton absent ou vigilance non lue'}) : paramètre inconnu, sort du tirage` };
  params.push(vigilanceParam);
  // Population : taux annuels observés (min, max, moyenne) sur la série réelle, horizon 5 ans.
  const sx = e.inseeSeries?.byCode?.[lieu.code] || l.equipe?.inseeSeries?.byCode?.[lieu.code] || null;
  const popSerie = sx?.pop ? Object.keys(sx.pop).map(Number).sort((a, b) => a - b).map((an) => ({ an, v: Number(sx.pop[an]) })).filter((x) => x.v > 0) : [];
  let popParam = null;
  if (popSerie.length >= 2) {
    const rates = [];
    for (let i = 1; i < popSerie.length; i++) rates.push(((popSerie[i].v - popSerie[i - 1].v) / popSerie[i - 1].v) * 100);
    const min = Math.min(...rates), max = Math.max(...rates);
    const moy = rates.reduce((s, x) => s + x, 0) / rates.length;
    popParam = { id: 'population', nom: 'Croissance de la population (5 ans)', source: 'INSEE — séries historiques PMUN (API Melodi)', date: `${popSerie[0].an}–${popSerie[popSerie.length - 1].an}`, min: r2(min), max: r2(max), tendance: r2(moy), unite: '%/an', horizon: 5, used: true, hypothesis: 'Prolongement du taux annuel observé sur 5 ans, tiré dans la plage des taux annuels observés [H].' };
  } else {
    popParam = { id: 'population', nom: 'Croissance de la population (5 ans)', source: 'INSEE — séries historiques PMUN', min: null, max: null, tendance: null, unite: '%/an', used: false, unknown: 'non trouvé pour ce lieu : paramètre inconnu, sort du tirage' };
  }
  params.push(popParam);
  // Projection officielle Omphale 2026 : taux annuels réellement publiés 2023-2030 (scénario central).
  const omphPop = contexte.officiel?.omphale?.pop || null;
  let omphaleParam = null;
  if (omphPop) {
    const ys = Object.keys(omphPop).map(Number).filter((y) => y >= 2023 && y <= 2030).sort((a, b) => a - b);
    const rates = [];
    for (let i = 1; i < ys.length; i++) { const a = Number(omphPop[ys[i - 1]]), b = Number(omphPop[ys[i]]); if (a > 0 && b > 0) rates.push(((b - a) / a) * 100); }
    if (rates.length) {
      const min = Math.min(...rates), max = Math.max(...rates), moy = rates.reduce((s, x) => s + x, 0) / rates.length;
      if (max - min > 0.001) omphaleParam = { id: 'projection_omphale', nom: `Projection de population Omphale (${ys[0]}→${ys[ys.length - 1]})`, source: 'Insee — Omphale 2026, scénario central', date: `${ys[0]}–${ys[ys.length - 1]}`, min: r2(min), max: r2(max), tendance: r2(moy), unite: '%/an', horizon: 5, used: true, hypothesis: 'Trajectoire centrale Omphale déclinée en taux annuels publiés (plage min/max des taux annuels de la série) ; effet sur la clientèle à élasticité 1 [H].' };
    }
  }
  if (!omphaleParam) omphaleParam = { id: 'projection_omphale', nom: 'Projection de population Omphale (2023→2030)', source: 'Insee — Omphale 2026', min: null, max: null, tendance: null, unite: '%/an', used: false, unknown: 'non trouvé (projection Omphale absente pour ce lieu) : paramètre inconnu, sort du tirage' };
  params.push(omphaleParam);
  // IRIS : plage de revenus médians réellement publiée autour du lieu.
  const irisAvec = (contexte.iris?.quartiers || []).filter((q) => q.revenuMedian != null);
  let irisParam;
  if (irisAvec.length >= 2 && contexte.iris.commune?.revenuMedian) {
    const med = contexte.iris.commune.revenuMedian;
    const lo = Math.min(...irisAvec.map((q) => q.revenuMedian)) / med;
    const hi = Math.max(...irisAvec.map((q) => q.revenuMedian)) / med;
    irisParam = { id: 'revenu_iris', nom: 'Revenu du quartier / commune', source: contexte.iris.source, date: contexte.iris.date, min: r2(lo), max: r2(hi), tendance: r2((lo + hi) / 2), unite: '×', used: true, hypothesis: 'Effet du panier local proportionnel au rapport de revenu médian du quartier à la commune (élasticité 1) [H].' };
  } else if (contexte.iris?.fallback && contexte.iris.commune?.revenuMedian != null) {
    const fb = contexte.iris.fallback; const med = Number(contexte.iris.commune.revenuMedian); const ref = contexte.iris.reference;
    const q = ref?.revenuMedian > 0 ? med / ref.revenuMedian : 1;
    irisParam = { id: 'revenu_iris', nom: `Revenu ${fb.echelle === 'commune' ? 'commune' : 'départemental'} / référence`, source: contexte.iris.source, date: contexte.iris.date, min: r2(q), max: r2(q), tendance: r2(q), unite: '×', used: true, echelle: fb.echelle, valeurSource: med, reference: ref ? { libelle: ref.libelle, revenuMedian: ref.revenuMedian } : null, hypothesis: `Revenu médian ${fb.echelle === 'commune' ? 'communal' : 'départemental'} FiLoSoFi ${fb.annee} (${fmtInt(med)} €/an) rapporté à la ${ref ? ref.libelle : 'référence'} (${ref ? `${fmtInt(ref.revenuMedian)} €/an` : 'absente'}) = ${r2(q)} ×, élasticité 1 [H] ; échelle publiée « ${fb.libelle} », valeur unique, aucune plage IRIS inventée.` };
  } else irisParam = { id: 'revenu_iris', nom: 'Revenu du quartier / commune', source: 'INSEE FiLoSoFi IRIS', min: null, max: null, tendance: null, unite: '×', used: false, unknown: 'non trouvé (IRIS absents ou sans revenu publié, aucune valeur communale ou départementale FiLoSoFi publiée) : paramètre inconnu, sort du tirage' };
  params.push(irisParam);
  // DVF : deux médianes réelles, plage min/max.
  const parAn = e.dvfAnnees?.byCode?.[lieu.code] || null;
  const anneesDvf = parAn ? Object.keys(parAn).map(Number).filter((y) => Number(parAn[y]?.median) > 0).sort((a, b) => a - b) : [];
  let dvfParam;
  if (anneesDvf.length >= 2) {
    const y0 = anneesDvf[anneesDvf.length - 2], y1 = anneesDvf[anneesDvf.length - 1];
    const a = parAn[y0].median, b = parAn[y1].median;
    dvfParam = { id: 'prix_dvf', nom: `Prix DVF (${y0}→${y1})`, source: 'DVF files.data.gouv.fr (médianes Maison/Appartement)', date: `${y0}, ${y1}`, min: r2(Math.min(a, b) / a), max: r2(Math.max(a, b) / a), tendance: r2(b / a), unite: '×', used: true, hypothesis: 'Effet du prix immobilier sur la clientèle : élasticité 0,5 [H].' };
  } else dvfParam = { id: 'prix_dvf', nom: 'Prix DVF (dernières années disponibles)', source: 'DVF files.data.gouv.fr', min: null, max: null, tendance: null, unite: '×', used: false, unknown: 'non trouvé (moins de deux années DVF publiées pour ce lieu) : paramètre inconnu, sort du tirage' };
  params.push(dvfParam);
  // Cours d'eau : hauteur observée min/max récente ; risque au-dessus du P90 observé.
  const eau = contexte.eau || {};
  const seuilsMm = (eau.seuils?.ok ? eau.seuils.valeurs : []).map((v) => Number(v.valeurMm)).filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
  const seuilCrueMm = seuilsMm.length ? seuilsMm[0] : null;
  let eauParam;
  if (eau.ok && Number.isFinite(eau.minMm) && Number.isFinite(eau.maxMm) && eau.maxMm > eau.minMm) {
    eauParam = { id: 'hauteur_eau', nom: `Hauteur d’eau — ${eau.station?.nom || 'station'}`, source: eau.source, date: (eau.dateObs || '').slice(0, 10), min: eau.minMm, max: eau.maxMm, tendance: eau.hauteurMm, unite: 'mm', station: eau.station, seuilCrueMm, used: true, hypothesis: seuilCrueMm ? `Au-dessus du seuil de crue publié ${seuilCrueMm} mm (${r1(seuilCrueMm / 10)} cm, HydroPortail), perte d’activité de 10 % [H] ; sinon au-dessus du maximum observé ${eau.maxMm} mm, perte de 5 % [H].` : 'Si la hauteur tirée dépasse le maximum observé sur la série lue, perte d’activité de 5 % [H] ; aucun seuil de crue inventé.' };
  } else eauParam = { id: 'hauteur_eau', nom: 'Hauteur d’eau', source: 'Hub’Eau hydrométrie API v2 / Vigicrues', min: null, max: null, tendance: null, unite: 'mm', used: false, unknown: 'non trouvé pour ce lieu : paramètre inconnu, sort du tirage' };
  params.push(eauParam);
  // Météo : événements réellement prévus (gel, pluie >= 5 mm, chaleur >= 30 °C) sur la prévision lue.
  const dly = contexte.meteo?.daily || null;
  let meteoParam;
  if (dly?.dates?.length) {
    const jours = dly.dates.length;
    let ev = 0, pluie = 0, gel = 0, chaud = 0;
    for (let i = 0; i < jours; i++) {
      const pl = Number(dly.precip?.[i]) || 0, tmin = Number(dly.tMin?.[i]), tmax = Number(dly.tMax?.[i]);
      const g = Number.isFinite(tmin) && tmin <= 0, p = pl >= 5, c = Number.isFinite(tmax) && tmax >= 30;
      if (g) gel += 1; if (p) pluie += 1; if (c) chaud += 1; if (g || p || c) ev += 1;
    }
    meteoParam = { id: 'meteo_evenement', nom: 'Événement météo prévu (gel, pluie ≥ 5 mm ou ≥ 30 °C)', source: contexte.meteo.source, date: (contexte.meteo.current?.date || contexte.date).slice(0, 10), min: 0, max: r2(ev / jours), tendance: r2(ev / jours), unite: 'probabilité/jour', used: true, jours, gel, pluie, chaud, hypothesis: ev > 0 ? 'Un jour d’événement prévu fait perdre 5 % d’activité ce jour-là [H].' : 'Aucun événement prévu sur les jours lus : probabilité observée 0, aucun effet inventé.' };
  } else meteoParam = { id: 'meteo_evenement', nom: 'Événement météo prévu', source: 'Open-Meteo Forecast', min: null, max: null, tendance: null, unite: 'probabilité/jour', used: false, unknown: 'non trouvé (prévision indisponible) : paramètre inconnu, sort du tirage' };
  params.push(meteoParam);
  // Travaux / projet datés trouvés dans la presse déjà lue : branche « pendant travaux » [H -15 %], durée si publiée sinon dite inconnue.
  const travaux = contexte.presse?.chantiers || [];
  const travauxActif = travaux.length > 0;
  if (travauxActif) params.push({ id: 'travaux', nom: 'Chantier/gare en travaux (fait daté)', source: travaux[0].url || travaux[0].source, date: travaux[0].date, min: 0.85, max: 1, tendance: 0.85, unite: '×', used: true, fait: travaux[0].titre, hypothesis: 'Pendant travaux : baisse de flux de 15 % [H] (durée non publiée si absente de l’article : non extrapolée) ; branche après travaux = 1.' });
  else params.push({ id: 'travaux', nom: 'Chantier/gare en travaux (fait daté)', source: 'presse datée / SNCF / OSM', min: null, max: null, tendance: null, unite: '×', used: false, unknown: 'non trouvé : paramètre inconnu, sort du tirage' });

  const rand = mulberry32(seed);
  const hzd = 5;
  const results = new Float64Array(n);
  const tiragesExtremes = [];
  let sousSeuil = 0;
  const seuil = base;
  const sensitivitySamples = [];
  for (let i = 0; i < n; i++) {
    const tir = {};
    let f = 1;
    if (popParam.used) { const g = popParam.min + rand() * (popParam.max - popParam.min); tir.population = r2(g); f *= (1 + g / 100) ** hzd; }
    if (omphaleParam.used) { const g = omphaleParam.min + rand() * (omphaleParam.max - omphaleParam.min); tir.projection_omphale = r2(g); f *= (1 + g / 100) ** hzd; }
    if (irisParam.used) { const q = irisParam.min + rand() * (irisParam.max - irisParam.min); tir.revenu_iris = r2(q); f *= q; }
    if (dvfParam.used) { const q = dvfParam.min + rand() * (dvfParam.max - dvfParam.min); tir.prix_dvf = r2(q); f *= q ** 0.5; }
    if (eauParam.used) { const h = eauParam.min + rand() * (eauParam.max - eauParam.min); tir.hauteur_eau = Math.round(h); if (h > (eauParam.seuilCrueMm || eauParam.max)) f *= 0.9; else if (h > eauParam.max) f *= 0.95; }
          if (meteoParam.used && meteoParam.max > 0) { const p = rand() * meteoParam.max; tir.meteo_evenement = r2(p); if (rand() < p) f *= 0.95; }
    if (terParam.used) { const tx = terParam.min + rand() * (terParam.max - terParam.min); tir.regularite_ter = r2(tx); f *= 1 - ((100 - tx) / 100) * 0.5; }
    if (bisonParam.used && bisonParam.max > 0) { const p = rand() * bisonParam.max; tir.evenements_voirie = r2(p); if (rand() < p) f *= 0.95; }
    if (chantierRoutierParam.used) { const t = chantierRoutierParam.min + rand() * (chantierRoutierParam.max - chantierRoutierParam.min); tir.chantiers_routiers = r2(t); f *= t; }
    if (pontsParam.used) { const t = pontsParam.min + rand() * (pontsParam.max - pontsParam.min); tir.ouvrages_sncf = r2(t); f *= t; }
    if (vigilanceParam.used && vigilanceParam.max > 0) { const p = rand() * vigilanceParam.max; tir.vigilance_meteo = r2(p); if (rand() < p) f *= 0.95; }
    if (travauxActif) { const t = 0.85 + rand() * (1 - 0.85); tir.travaux = r2(t); f *= t; }
    const val = base != null ? base * f : null;
    results[i] = val != null ? val : 0;
    if (val != null && seuil != null && val < seuil) sousSeuil += 1;
    if (i < 4000) sensitivitySamples.push({ tir, f });
  }
  const vals = Array.from(results).sort((a, b) => a - b);
  const pct = (p) => vals[Math.min(vals.length - 1, Math.max(0, Math.floor(p * (vals.length - 1))))];
  const mediane = pct(0.5), p10 = pct(0.1), p90 = pct(0.9), min = vals[0], max = vals[vals.length - 1];
  const moyenne = vals.reduce((s, x) => s + x, 0) / vals.length;
  const bins = 20; const hMin = min, hMax = max, w = (hMax - hMin) / bins || 1;
  const histogramme = Array.from({ length: bins }, (_, b) => ({ min: Math.round(hMin + b * w), max: Math.round(hMin + (b + 1) * w), count: 0 }));
  for (let i = 0; i < n; i++) { const b = Math.min(bins - 1, Math.max(0, Math.floor((results[i] - hMin) / w))); histogramme[b].count += 1; }
  // Sensibilité : écart du résultat entre borne basse et borne haute de chaque paramètre (autres à leur tendance).
  const sensibilite = params.filter((p) => p.used).map((p) => {
    const evalAt = (x) => {
      let f = 1;
      const g = (id) => (id === p.id ? x : params.find((q) => q.id === id)?.tendance);
      if (popParam.used) f *= (1 + (g('population') ?? 0) / 100) ** hzd;
      if (omphaleParam.used) f *= (1 + (g('projection_omphale') ?? 0) / 100) ** hzd;
      if (irisParam.used) f *= g('revenu_iris') ?? 1;
      if (dvfParam.used) f *= (g('prix_dvf') ?? 1) ** 0.5;
      if (eauParam.used) { const hv = g('hauteur_eau') ?? 0; f *= hv > (eauParam.seuilCrueMm || eauParam.max) ? 0.9 : (hv > eauParam.max ? 0.95 : 1); }
      if (meteoParam.used) f *= (1 - 0.05 * (g('meteo_evenement') ?? 0));
      if (meteoParam.used && !(meteoParam.tendance > 0)) f *= 1;
      if (terParam.used) f *= 1 - ((100 - (g('regularite_ter') ?? 100)) / 100) * 0.5;
      if (bisonParam.used && bisonParam.max > 0) f *= (1 - 0.05 * (g('evenements_voirie') ?? 0));
      if (chantierRoutierParam.used) f *= g('chantiers_routiers') ?? 1;
      if (pontsParam.used) f *= g('ouvrages_sncf') ?? 1;
      if (vigilanceParam.used && vigilanceParam.max > 0) f *= (1 - 0.05 * (g('vigilance_meteo') ?? 0));
      if (travauxActif) f *= g('travaux') ?? 1;
      return base * f;
    };
    const lo = evalAt(p.id === 'hauteur_eau' ? p.max : p.min), hi = evalAt(p.id === 'hauteur_eau' ? p.min : p.max);
    const swingPct = base ? Math.abs(hi - lo) / base * 100 : 0;
    return { id: p.id, nom: p.nom, swingPct: r1(swingPct), bas: r1(lo), haut: r1(hi), source: p.source, plage: `${p.min} → ${p.max} ${p.unite}` };
  }).sort((a, b) => b.swingPct - a.swingPct);
  // 5 scénarios extrêmes sourcés : indices des 2 pires, médian et 2 meilleurs.
  const picks = [{ rang: 'pire', idx: 0 }, { rang: 'pire', idx: Math.floor(n * 0.01) }, { rang: 'médian', idx: Math.floor(n * 0.5) }, { rang: 'meilleur', idx: Math.floor(n * 0.99) }, { rang: 'meilleur', idx: n - 1 }];
  const extremes = picks.map(({ rang, idx }) => ({ rang, valeur: Math.round(vals[idx]), part: `${((vals[idx] / (mediane || 1) - 1) * 100).toFixed(1)} % vs médiane` }));
  const avantApres = [];
  if (base != null) {
    let avec = base;
    if (popParam.used) avec *= (1 + popParam.tendance / 100) ** hzd;
    if (omphaleParam.used) avec *= (1 + omphaleParam.tendance / 100) ** hzd;
    if (irisParam.used) avec *= irisParam.tendance;
    if (dvfParam.used) avec *= dvfParam.tendance ** 0.5;
    if (terParam.used) avec *= 1 - ((100 - terParam.tendance) / 100) * 0.5;
    if (chantierRoutierParam.used) avec *= chantierRoutierParam.tendance;
    if (pontsParam.used) avec *= pontsParam.tendance;
    if (travauxActif) avec *= 0.85;
    avantApres.push({ libelle: 'Sans contexte décisif (population actuelle × 10 % [H])', valeur: Math.round(base), source: 'population lue ' + (popActuelle ? fmtInt(popActuelle) : '?') });
    avantApres.push({ libelle: 'Avec contexte retenu (tendances centrales des paramètres sourcés)', valeur: Math.round(avec), variationPct: r1(((avec - base) / base) * 100), source: params.filter((p) => p.used).map((p) => p.nom).join(' ; ') || 'aucun paramètre connu' });
  }
  const tempsMs = elapsedMs(t0, t0d, 100);
  return {
    n, graine: seed, graineTexte: `graine ${seed} (sha256 de la question + lieu + date)`, tempsMs, scenario,
    metrique: scenario === 'sante' ? 'patients potentiels annuels (population × 10 % [H])' : 'clientèle potentielle annuelle (population × 10 % [H])',
    base: base != null ? Math.round(base) : null, parametres: params, mediane: Math.round(mediane), p10: Math.round(p10), p90: Math.round(p90), min: Math.round(min), max: Math.round(max), moyenne: Math.round(moyenne),
    seuil: seuil != null ? Math.round(seuil) : null, probabiliteSousSeuil: seuil != null ? r1((sousSeuil / n) * 100) : null,
    histogramme, sensibilite, extremes, avantApres,
    note: '50 000 tirages locaux sans appel LLM par scénario ; chaque plage vient d’une série réelle (source et date ci-dessus) ; un paramètre sans donnée est « inconnu » et sort du tirage ; les coefficients d’effet marqués [H] sont des hypothèses explicites.',
  };
}

/* ---------- Rendu : indicateurs, film, synthèse ---------- */
export function indicateursContexte(contexte, scenariosMasse) {
  const out = [];
  const l = contexte.lieu;
  const xy = l.lat != null && l.lon != null ? { lat: l.lat, lon: l.lon } : null;
  if (contexte.eau?.ok && contexte.eau.station && xy) {
    out.push({ id: 'ctx-eau-hauteur', label: `Hauteur d’eau — ${contexte.eau.station.nom}`, agent: 'terrain', agentNom: 'Contexte décisif — cours d’eau', source: contexte.eau.source, date: (contexte.eau.dateObs || '').slice(0, 10), unite: 'cm', valeurs: [{ lieu: contexte.eau.station.nom, lat: contexte.eau.station.lat, lon: contexte.eau.station.lon, valeur: contexte.eau.hauteurCm, affiche: `${contexte.eau.hauteurCm} cm (${contexte.eau.hauteurMm} mm)` }] });
  } else if (contexte.eau?.troncon && xy) {
    out.push({ id: 'ctx-eau-troncon', label: `Tronçon Vigicrues — ${contexte.eau.troncon.label}`, agent: 'terrain', agentNom: 'Contexte décisif — cours d’eau', source: contexte.eau.troncon.source, date: contexte.eau.troncon.date, unite: 'km', valeurs: [{ lieu: contexte.eau.troncon.label, lat: contexte.eau.troncon.lat, lon: contexte.eau.troncon.lon, valeur: contexte.eau.troncon.distanceKm, affiche: `à ${contexte.eau.troncon.distanceKm} km` }] });
  }
  const qs = (contexte.iris?.quartiers || []).filter((q) => q.revenuMedian != null && q.lat != null && q.lon != null);
  if (qs.length) {
    out.push({ id: 'ctx-iris-revenu', label: `Revenu médian par quartier IRIS — ${l.nom}`, agent: 'contexte', agentNom: 'Contexte décisif — quartiers inégaux', source: contexte.iris.source, date: contexte.iris.date, unite: '€/an', valeurs: qs.slice(0, 16).map((q) => ({ lieu: `${q.nom} (${q.commune})`, lat: q.lat, lon: q.lon, valeur: q.revenuMedian, affiche: `${fmtInt(q.revenuMedian)} €/an, pauvreté ${q.tauxPauvrete ?? '?'} %` })) });
  }
  if (contexte.meteo?.ok && xy && contexte.meteo.current) {
    out.push({ id: 'ctx-meteo', label: `Météo prévue — ${l.nom}`, agent: 'contexte', agentNom: 'Contexte décisif — météo', source: contexte.meteo.source, date: (contexte.meteo.current.date || '').slice(0, 10), unite: '°C', valeurs: [{ lieu: l.nom, lat: l.lat, lon: l.lon, valeur: contexte.meteo.current.temperature, affiche: `${contexte.meteo.current.temperature} °C, pluie ${contexte.meteo.current.precipitation} mm` }] });
  }
  const qpv = contexte.officiel?.qpvCommune || [];
  if (qpv.length) {
    out.push({ id: 'ctx-qpv', label: `Quartiers prioritaires QPV 2024 — ${l.nom}`, agent: 'urbanisme', agentNom: 'Contexte décisif — urbanisme et quartiers', source: 'QPV 2024 — data.gouv.fr (géométrie WGS84)', date: (contexte.officiel?.readAt || '').slice(0, 10), unite: 'QPV', valeurs: qpv.slice(0, 16).flatMap((q) => (q.contours || []).filter((r) => Array.isArray(r) && r.length >= 4).slice(0, 3).map((r, i) => ({ lieu: i === 0 ? `QPV ${q.nom}` : `${q.nom} (${i + 1})`, lat: q.centre.lat, lon: q.centre.lon, valeur: 1, affiche: `QPV 2024 · ${q.commune}`, contours: [r] }))) });
  }
  const chantiersOsm = (contexte.osm?.constructions || []).filter((c) => c.lat != null && c.lon != null);
  if (chantiersOsm.length) {
    out.push({ id: 'ctx-chantiers-osm', label: `Chantiers OSM — ${l.nom}`, agent: 'chantiers', agentNom: 'Contexte décisif — chantiers', source: 'OpenStreetMap — Overpass API', date: contexte.osm?.date || null, unite: 'km', valeurs: chantiersOsm.slice(0, 10).map((c) => ({ lieu: c.nom, lat: c.lat, lon: c.lon, valeur: c.km, trace: c.trace || null, affiche: `${c.km} km · ${Object.entries(c.tags || {}).filter(([k]) => k !== 'name').slice(0, 2).map(([k, v]) => `${k}=${v}`).join(', ') || 'construction'}` })) });
  }
  if (contexte.bison?.ok && (contexte.bison.evenements || []).length) {
    out.push({ id: 'ctx-bison', label: `Événements routiers Bison Futé / DIR — ${l.nom}`, agent: 'chantiers', agentNom: 'Contexte décisif — trafic et génie civil', source: contexte.bison.source, date: contexte.bison.date || null, unite: 'km', valeurs: contexte.bison.evenements.slice(0, 8).map((e) => ({ lieu: e.titre, lat: e.lat, lon: e.lon, valeur: e.km, affiche: `${e.km} km · ${e.categorie === 'genie_civil' ? 'génie civil routier' : e.categorie} · ${e.debut || '?'} → ${e.fin || 'non publiée'}` })) });
  }
  if (contexte.vigilance?.ok && l.lat != null && l.lon != null) {
    out.push({ id: 'ctx-vigilance', label: `Vigilance Météo-France — département ${contexte.vigilance.departement || l.dept}`, agent: 'meteo', agentNom: 'Contexte décisif — météo', source: contexte.vigilance.source, date: contexte.vigilance.date || null, unite: 'niveau', valeurs: [{ lieu: `${l.nom} — niveau ${contexte.vigilance.niveau || 'non coloré'}`, lat: l.lat, lon: l.lon, valeur: contexte.vigilance.niveau === 'rouge' ? 4 : contexte.vigilance.niveau === 'orange' ? 3 : contexte.vigilance.niveau === 'jaune' ? 2 : 1, affiche: `niveau ${contexte.vigilance.niveau || 'non coloré'}${contexte.vigilance.echeance ? ` · échéance ${String(contexte.vigilance.echeance).slice(0, 16)}` : ''}` }] });
  }
  return out;
}

export function filmContexte(contexte, scenariosMasse) {
  const etapes = [];
  etapes.push({
    kind: 'contexte', titre: 'Contexte décisif — six spécialistes lisent le lieu', agent: 'Contexte décisif', tour: 1,
    texte: contexte.specialistes.map((s) => `${s.nom} : « ${s.question} »\nRaisonnement : ${s.raisonnement}`).join('\n\n'),
    indicateurId: null,
  });
  for (const d of [...(contexte.dimensions || []), ...(contexte.eauDimension ? [contexte.eauDimension] : []), ...(contexte.projectionsDimension ? [contexte.projectionsDimension] : [])]) {
    etapes.push({
      kind: 'contexte-dimension', titre: `Contexte — ${d.nom} : ${d.statut}`, agent: 'Contexte décisif', tour: 1,
      texte: `${d.faits.map((f) => `${f.libelle} : ${f.valeur} [${f.source}${f.date ? `, ${f.date}` : ''}]${f.url ? ` — ${f.url}` : ''}`).join('\n') || 'Non trouvé.'}${d.manque ? `\nManque : ${d.manque}` : ''}`,
      indicateurId: d.id === 'inegalites' && (contexte.iris?.quartiers || []).length ? 'ctx-iris-revenu' : d.id === 'eau' ? 'ctx-eau-hauteur' : d.id === 'meteo' ? 'ctx-meteo' : d.id === 'urbanisme' && (contexte.officiel?.qpvCommune || []).length ? 'ctx-qpv' : d.id === 'chantiers' && (contexte.bison?.evenements || []).length ? 'ctx-bison' : d.id === 'chantiers' && (contexte.osm?.constructions || []).length ? 'ctx-chantiers-osm' : null,
    });
  }
  if (scenariosMasse) {
    etapes.push({
      kind: 'contexte-scenarios', titre: `Simulation en masse — ${scenariosMasse.n.toLocaleString('fr-FR')} scénarios (graine ${scenariosMasse.graine})`, agent: 'Simulation et scénarios', tour: 2,
      texte: `Médiane ${fmtInt(scenariosMasse.mediane)} ; P10 ${fmtInt(scenariosMasse.p10)} ; P90 ${fmtInt(scenariosMasse.p90)} ; pire ${fmtInt(scenariosMasse.min)} ; meilleur ${fmtInt(scenariosMasse.max)} ; probabilité sous le seuil ${scenariosMasse.seuil} : ${scenariosMasse.probabiliteSousSeuil} %. Sensibilité : ${scenariosMasse.sensibilite.slice(0, 3).map((s) => `${s.nom} ${s.swingPct} %`).join(' ; ')}. Temps ${scenariosMasse.tempsMs} ms, aucun LLM par scénario.`,
      indicateurId: null,
    });
    for (const s of scenariosMasse.extremes.slice(0, 5)) {
      etapes.push({ kind: 'contexte-extreme', titre: `Scénario extrême (${s.rang}) — ${fmtInt(s.valeur)}`, agent: 'Simulation et scénarios', tour: 2, texte: `${s.part}. Paramètres tirés dans les plages sourcées listées dans le dossier ; graine ${scenariosMasse.graine}.`, indicateurId: null });
    }
  }
  return etapes;
}

export function syntheseContexte(contexte, scenariosMasse, msTotal) {
  const L = [];
  L.push('## Contexte décisif — 6 spécialistes, 3e temps');
  L.push(`Lieu : **${contexte.lieu.nom}** (${contexte.lieu.pays}, dept ${contexte.lieu.dept || '?'}) le ${contexte.date}. Chaque spécialiste décide de sa question à partir du lieu, du métier et de la date ; ses sources ne sont pas une liste figée.`);
  L.push('');
  L.push('### Questions posées par les spécialistes (raisonnement)');
  for (const s of contexte.specialistes) L.push(`- **${s.nom}** — « ${s.question} »\n  - Raisonnement : ${s.raisonnement}`);
  L.push('');
  L.push('### Ce qui est trouvé, source et date, ce qui manque');
  for (const d of [...(contexte.dimensions || []), ...(contexte.eauDimension ? [contexte.eauDimension] : []), ...(contexte.projectionsDimension ? [contexte.projectionsDimension] : [])]) {
    L.push(`**${d.nom} — ${d.statut}**`);
    if (d.faits.length) for (const f of d.faits) L.push(`- ${f.libelle} : **${f.valeur}** — source : ${f.source}${f.date ? ` (${f.date})` : ''}${f.url ? ` — ${f.url}` : ''} — portée : ${f.portee} — agent : ${f.agent}`);
    else L.push('- Non trouvé.');
    if (d.manque) L.push(`- Manque / source cherchée : ${d.manque}`);
    L.push('');
  }
  if (contexte.couverture) {
    L.push('### Couverture (officiel / presse / manquant)');
    const cv = contexte.couverture;
    L.push(`- Résumé : ${cv.resume.officiel} fait(s) officiel(s), ${cv.resume.presse} fait(s) presse/web, ${cv.resume.manquant} manque(s) sur ${cv.resume.dimensions} dimensions.`);
    for (const [id, c] of Object.entries(cv.parDimension || {})) L.push(`- ${id} — ${c.statut} : ${c.officiel} officiel(s), ${c.presse} presse/web, ${c.manquant} manquant(s)`);
    L.push('');
  }
  if (scenariosMasse) {
    const s = scenariosMasse;
    L.push(`### Simulation en masse — ${s.n.toLocaleString('fr-FR')} scénarios locaux (graine ${s.graine})`);
    L.push(`- **Temps** : ${s.tempsMs > 0 ? `${s.tempsMs} ms` : '< 1 ms (horloge Worker arrondie à la milliseconde)'} pour ${s.n.toLocaleString('fr-FR')} tirages (0 appel LLM par scénario) ; ${msTotal} ms pour toute la passe contexte.`);
    L.push(`- **Graine** : ${s.graineTexte} — rejouable à l’identique.`);
    L.push(`- **Métrique** : ${s.metrique} ; base sans contexte = ${fmtInt(s.base)}.`);
    L.push(`- **Distribution** : médiane **${fmtInt(s.mediane)}** ; P10 **${fmtInt(s.p10)}** ; P90 **${fmtInt(s.p90)}** ; pire ${fmtInt(s.min)} ; meilleur ${fmtInt(s.max)} ; moyenne ${fmtInt(s.moyenne)}.`);
    L.push(`- **Probabilité de passer sous le seuil ${fmtInt(s.seuil)}** : **${s.probabiliteSousSeuil} %**.`);
    L.push(`- **Histogramme (20 classes)** : ${s.histogramme.map((b) => `${fmtInt(b.min)}–${fmtInt(b.max)} : ${b.count}`).join(' | ')}`);
    L.push(`- **Sensibilité** (écart du résultat entre borne basse et haute) : ${s.sensibilite.map((x) => `${x.nom} : ${x.swingPct} % (${x.plage})`).join(' ; ')}.`);
    L.push(`- **Paramètres** : ${s.parametres.map((p) => p.used ? `${p.nom} — plage ${p.min} → ${p.max} ${p.unite} [${p.source}${p.date ? `, ${p.date}` : ''}]` : `${p.nom} — inconnu (${p.unknown})`).join(' ; ')}.`);
    L.push(`- **Avant / après contexte** : ${s.avantApres.map((a) => `${a.libelle} = ${fmtInt(a.valeur)}${a.variationPct != null ? ` (${a.variationPct >= 0 ? '+' : ''}${a.variationPct} %)` : ''}`).join(' ; ')}.`);
    L.push(`- ${s.note}`);
    L.push('');
  }
  if (contexte.decouverte) {
    const dc = contexte.decouverte;
    L.push('### Découverte hors France (sans liste de pays en dur)');
    L.push(`- Lieu déduit : ${dc.city || contexte.lieu.nom}${dc.state ? `, ${dc.state}` : ''}${dc.pays ? `, ${dc.pays}` : ''} (code ${dc.countryCode || '?'}) — langue Wikipédia : ${dc.language || '?'}.`);
    for (const t of dc.socrata?.tested || []) L.push(`- Catalogue mondial Socrata ${t.endpoint.includes('.eu.') ? 'EU' : 'US'} : ${t.total ?? 'erreur'} lus, ${t.retenus ?? 0} retenus, ${t.rejetes ?? 0} rejetés — ${t.url || ''} — ${t.critere || t.erreur || ''}`);
    for (const s of dc.socrata?.accepted || []) L.push(`- Jeu local retenu : ${s.nom} — ${s.url} (${s.date || 'date ?'})`);
    if (dc.presseTestee) L.push(`- Presse locale (Bing RSS, langue ${dc.language || '?'}) : ${dc.presseTestee.lus} article(s) — ${dc.presseTestee.url}`);
    for (const r of dc.cheminRemplacement || []) L.push(`- Remplacement / chemin : ${r}`);
    L.push('');
  }
  if (contexte.blocages?.length) {
    L.push('### Sources fermées ou bloquées (test daté)');
    for (const b of contexte.blocages) L.push(`- **${b.source}** : ${b.raison}${b.dateTest ? ` — test du ${b.dateTest}` : ''}${b.url ? ` — ${b.url}` : ''}`);
    L.push('');
  }
  return L.join('\n');
}

export async function repondreContexteDecisif(payload = {}, options = {}) {
  const { question = '', dossier = null, graine = null } = payload || {};
  const { env, requestUrl } = options;
  const fetchImpl = options.fetchImpl || ((...args) => fetch(...args));
  if (!dossier || typeof dossier !== 'object') return { ok: false, texte: '## Contexte décisif — indisponible\nDossier absent : aucun fait inventé.', sousRequetes: 0 };
  const t0 = Date.now();
  try {
    const contexte = await collecterContexte({ dossier, equipe: dossier.equipe || payload.equipe || null, question, env, requestUrl, fetchImpl, maxNet: options.maxNet ?? 8, options: options.lieu || {} });
    const scenariosMasse = simulerMasse({ question, dossier, contexte, n: options.n ?? NB_SCENARIOS, graine });
    const indicateurs = indicateursContexte(contexte, scenariosMasse);
    const film = filmContexte(contexte, scenariosMasse);
    const texte = syntheseContexte(contexte, scenariosMasse, Date.now() - t0);
    const note = `contexte décisif : ${contexte.sousRequetes} / ${contexte.comptes.plafond} sous-requête(s) (invocation 3, plafond 10) ; ${scenariosMasse.n.toLocaleString('fr-FR')} scénarios locaux en ${scenariosMasse.tempsMs > 0 ? `${scenariosMasse.tempsMs} ms` : '< 1 ms'} ; aucune donnée inventée.`;
    return {
      ok: true, texte: `${texte}\n\n_${note}_`, contexte, scenariosMasse, indicateurs, film,
      sousRequetes: contexte.sousRequetes, comptes: contexte.comptes, ms: Date.now() - t0, note,
      modelLog: { calls: 0, ok: 0, note: '50 000 scénarios calculés localement, aucun LLM par scénario' },
    };
  } catch (error) {
    return { ok: false, texte: `## Contexte décisif — indisponible\nLa passe contexte n’a pas pu s’exécuter (${String(error?.message || error).slice(0, 160)}) : aucun chiffre inventé.`, sousRequetes: 0, echecs: [String(error?.message || error).slice(0, 180)] };
  }
}
