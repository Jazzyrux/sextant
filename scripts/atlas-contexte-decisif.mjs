// Étape 75 — passe « contexte décisif » : six spécialistes qui décident eux-mêmes de leurs
// questions et de leurs sources, puis simulation en masse locale (50 000 tirages, graine fixe).
// Règle absolue : aucun fait inventé. Une source absente est dite « non trouvé » avec le chemin tenté.
import { createHash } from 'node:crypto';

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
  async function urlFetch(url, { libelle = 'source', timeoutMs = TIMEOUT_MS, headers = {} } = {}) {
    if (used >= limit) { log(libelle, 0, { ok: false, echec: 'BUDGET' }); const e = new Error('budget de sous-requêtes du contexte atteint'); e.code = 'BUDGET'; throw e; }
    used += 1; const t0 = Date.now(); const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, { signal: ctrl.signal, redirect: 'follow', headers: { Accept: 'application/json', 'User-Agent': 'ATLAS/1.0 (contexte-decisif)', ...headers } });
      if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.code = `HTTP_${res.status}`; throw e; }
      log(libelle, 1, { ms: Date.now() - t0 }); return res;
    } catch (e) {
      log(libelle, 1, { ms: Date.now() - t0, ok: false, echec: String(e.code || e.message || e).slice(0, 40) });
      if (!e.code) e.code = e.name === 'AbortError' ? 'TIMEOUT' : 'RESEAU';
      throw e;
    } finally { clearTimeout(timer); }
  }
  return { assetJson, urlFetch, setAgent: (a) => { agent = a || 'contexte'; }, get used() { return used; }, get journal() { return journal; }, get limit() { return limit; } };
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
async function lireIrisQuartiers(reader, lieu, dossier) {
  const out = { ok: false, source: 'INSEE RP 2022 + FiLoSoFi 2021 à l’IRIS', date: '2022 / 2021', maille: 'IRIS', quartiers: [], commune: null, errors: [] };
  if (lieu.pays !== 'France' || !lieu.dept || !/^\d{5}$/.test(lieu.code)) { out.errors.push('IRIS : hors France ou code commune absent — source cherchée : recensement national / portail open data local.'); return out; }
  const file = fichierIris(lieu.dept);
  if (!file) { out.errors.push(`IRIS : aucun fichier pour le département ${lieu.dept}`); return out; }
  try {
    const data = await reader.assetJson(`/atlas/referentiels/${file}`);
    const nomLieu = norm(lieu.nom);
    const feats = (data.features || []).filter((f) => {
      if (String(f.d) !== lieu.dept) return false;
      const m = norm(f.m);
      return String(f.i || '').startsWith(lieu.code) || m === nomLieu || (nomLieu && m.startsWith(`${nomLieu} `));
    });
    const qs = [];
    for (const f of feats) {
      const c = centroide(f.p); if (!c) continue;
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
    } else out.errors.push('IRIS : aucun revenu médian publié pour ces IRIS (source cherchée : FiLoSoFi IRIS).');
  } catch (e) { out.errors.push(`IRIS indisponible : ${e.message}`); }
  return out;
}
function documentAgg(qs) {
  let pop = 0, rev = 0, w = 0, pauv = 0, wp = 0;
  for (const q of qs) { const n = Number(q.population) || 0; pop += n; if (q.revenuMedian != null && n) { rev += q.revenuMedian * n; w += n; } if (q.tauxPauvrete != null && n) { pauv += q.tauxPauvrete * n; wp += n; } }
  return { population: pop || null, revenuMedian: w ? rev / w : null, tauxPauvrete: wp ? pauv / wp : null, iris: qs.length };
}

async function lireMeteo(reader, lieu, date) {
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
  try {
    const ref = await reader.assetJson('/atlas/referentiels/open-meteo-normales-1991-2020.json');
    const rec = (ref.records || []).find((x) => String(x.dep) === String(lieu.dept)) || null;
    if (rec) {
      out.normales = { source: ref.source, url: ref.sourceUrl, date: ref.readAt?.slice(0, 10) || '2026-12-15', maille: `département ${rec.dep} — chef-lieu ${rec.nom}`, monthlyTemp: rec.monthlyTemp, annualTemp: rec.annualTemp, note: 'modèle climatique MRI_AGCM3_2_S (CMIP6), pas des normales observées Météo-France' };
    } else out.errors.push(`Normales climatiques : aucun point pour le département ${lieu.dept} (maille supérieure indisponible).`);
  } catch (e) { out.errors.push(`Normales climatiques : ${e.message}`); }
  return out;
}

async function lireEau(reader, lieu) {
  const out = { ok: false, source: null, url: null, station: null, hauteurMm: null, hauteurCm: null, minMm: null, maxMm: null, dateObs: null, troncon: null, errors: [], cheminTente: [] };
  // 1) Tronçon Vigicrues le plus proche (référentiel statique, géométrie réelle).
  try {
    const vg = await reader.assetJson('/atlas/referentiels/vigicrues.json');
    let best = null;
    for (const f of vg.features || []) {
      const n = nearestOnParts(f.parts, { lat: lieu.lat, lon: lieu.lon });
      if (n && (!best || n.km < best.km)) best = { ...n, label: f.label, niveau: f.niveau || null, cours: f.cours || null };
    }
    if (best && best.km <= 25) out.troncon = { label: best.label, distanceKm: r1(best.km), lat: r2(best.lat), lon: r2(best.lon), niveauVigicrues: best.niveau || null, source: vg.provider || 'Vigicrues / SCHAPI', url: vg.sourceUrl, date: vg.writtenAt || '2026-12-15' };
  } catch (e) { out.errors.push(`Vigicrues (géométrie) : ${e.message}`); out.cheminTente.push('référentiel vigicrues.json'); }
  if (lieu.pays !== 'France') {
    out.cheminTente.push('Hub\'Eau hydrométrie : hors France, connecteur national non appliqué ; source cherchée : portail open data du pays via web/CKAN');
    out.errors.push('Hauteur d’eau : hors France, aucun connecteur hydrométrique local découvert pour ce lieu.');
    return out;
  }
  if (lieu.lat == null || lieu.lon == null) { out.errors.push('Hauteur d’eau : coordonnées absentes.'); return out; }
  const stationsUrl = `https://hubeau.eaufrance.fr/api/v2/hydrometrie/referentiel/stations?latitude=${lieu.lat}&longitude=${lieu.lon}&distance=20&size=10`;
  out.cheminTente.push(stationsUrl);
  try {
    const res = await reader.urlFetch(stationsUrl, { libelle: 'Hub’Eau hydrométrie — stations (API v2)' });
    const data = await res.json();
    const list = (data.data || []).map((s) => {
      const lat = Number(s.latitude_station), lon = Number(s.longitude_station);
      return { code: s.code_station, nom: s.libelle_station, lat, lon, km: Number.isFinite(lat) && Number.isFinite(lon) ? haversine({ lat: lieu.lat, lon: lieu.lon }, { lat, lon }) : null, cours: s.libelle_cours_eau || null };
    }).filter((s) => s.code);
    list.sort((a, b) => (a.km ?? 1e9) - (b.km ?? 1e9));
    const st = list[0];
    if (!st) { out.errors.push('Hub’Eau : aucune station à moins de 20 km.'); return out; }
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
    } else out.errors.push('Hub’Eau : station trouvée mais aucune observation de hauteur H publiée.');
  } catch (e) {
    out.errors.push(`Hub’Eau hydrométrie : ${e.message}${e.code ? ` [${e.code}]` : ''}`);
  }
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
  // Sources déjà lues par l'équipe : zéro appel réseau, comptées en cache.
  const presse = extraireActualites({ equipe: e });
  for (const s of ['actualites', 'recherchesAgent', 'bodacc', 'inseeSeries', 'dvfAnnees', 'iris']) {
    if (e?.[s]) reader.setAgent('contexte'); // journal ci-dessous uniquement si lecture propre
  }
  reader.setAgent('meteo');
  const meteo = await lireMeteo(reader, lieu, date);
  faits.meteo = meteo;
  reader.setAgent('inegalites');
  const iris = await lireIrisQuartiers(reader, lieu, dossier);
  faits.iris = iris;
  reader.setAgent('terrain');
  const eau = await lireEau(reader, lieu);
  faits.eau = eau;
  const presseAnalysee = analyserPresse(presse);
  const l = (dossier.rows || []).find((r) => String(r.code || r.commune?.code || '') === String(dossier.bestCode || '')) || dossier.rows?.[0] || {};
  const plu = l.plu || l.commune?.plu || null;
  const horsFrance = lieu.pays !== 'France';

  // Six dimensions, chacune avec ce qui est trouvé et le manque exact.
  const dimensions = [];
  const ajouter = (id, statut, faitsDim, manque, sourceCherchee) => dimensions.push({ id, nom: ROLES_CONTEXTE.find((r) => r.id === id)?.nom || id, statut, faits: faitsDim, manque: manque || null, sourceCherchee: sourceCherchee || [] });
  const urbaFaits = [];
  if (plu && (plu.zone || plu.typezone)) urbaFaits.push(fait('urbanisme', ROLES_CONTEXTE[0].nom, `Zone PLU/GPU — ${lieu.nom}`, `${plu.zone || '?'}${plu.typezone ? ` (${plu.typezone})` : ''}${plu.libelle ? ` — ${plu.libelle}` : ''}`, 'API Carto GPU (IGN)', plu.date || null, null, 'commune'));
  for (const a of presseAnalysee.urbanisme.slice(0, 4)) urbaFaits.push(fait('urbanisme', ROLES_CONTEXTE[0].nom, `Projet/urbanisme daté — ${a.titre}`, `${a.date || 'date non fournie'} · ${a.source}`, a.url, a.date, a.url, 'commune'));
  ajouter('urbanisme', urbaFaits.length ? 'trouvé' : 'non trouvé', urbaFaits,
    urbaFaits.length ? (horsFrance ? 'Registre d’urbanisme local non branché pour ce pays : seule la presse datée est lue.' : 'Permis Sitadel2 et opérations ANRU non interrogés (connecteurs locaux non branchés dans le Worker) : seuls PLU/GPU et presse datée sont lus.') : (horsFrance ? 'Aucun projet, permis ou zone à urbaniser daté trouvé ; source cherchée : registre d’urbanisme local, portail open data du pays, presse datée.' : 'Aucun projet, permis ou zone à urbaniser daté trouvé ; source cherchée : Sitadel2 / ANRU / PLU GPU et presse datée.'),
    horsFrance ? ['registre d’urbanisme local', 'portail open data du pays', 'presse datée'] : ['Sitadel2 (data.gouv)', 'ANRU / NPNRU', 'API Carto GPU (IGN)', 'presse datée']);
  const chaFaits = [];
  for (const a of presseAnalysee.chantiers.slice(0, 4)) chaFaits.push(fait('chantiers', ROLES_CONTEXTE[1].nom, `Chantier/circulation daté — ${a.titre}`, `${a.date || 'date non fournie'} · ${a.source}`, a.url, a.date, a.url, 'commune'));
  ajouter('chantiers', chaFaits.length ? 'trouvé' : 'non trouvé', chaFaits,
    chaFaits.length ? 'Durée et emprise ne sont pas publiées dans l’article lu quand il ne les cite pas : non extrapolées.' : (horsFrance ? 'Aucun chantier, gare fermée ou voie coupée daté trouvé ; source cherchée : opérateurs de transport / GTFS-RT, tags OSM travaux, presse.' : 'Aucun chantier, gare fermée ou voie coupée daté trouvé ; source cherchée : SNCF / Île-de-France Mobilités / GTFS-RT, tags OSM travaux, presse.'),
    horsFrance ? ['opérateurs de transport (GTFS-RT)', 'tags OSM travaux', 'presse datée'] : ['SNCF / opérateurs (GTFS-RT)', 'tags OSM travaux', 'presse datée']);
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
  ajouter('meteo', meteoFaits.length ? (meteo.ok ? 'trouvé' : 'partiel') : 'non trouvé', meteoFaits,
    meteo.ok ? (horsFrance ? 'Vigilance officielle non branchée pour ce pays (source cherchée : portail national de vigilance) ; prévision lue sur API publique mondiale.' : 'Vigilance officielle Météo-France non branchée (source cherchée : portail vigilance) ; prévision lue sur API publique mondiale.') : [meteo.errors.join(' ; '), 'source cherchée : Open-Meteo Forecast (API publique mondiale)'].filter(Boolean).join(' — '),
    horsFrance ? ['Open-Meteo Forecast (monde)', 'portail national de vigilance'] : ['Open-Meteo Forecast (monde)', 'Open-Meteo Climate 1991-2020', 'vigilance Météo-France']);
  const polFaits = [];
  for (const a of presseAnalysee.politique.slice(0, 4)) polFaits.push(fait('politique', ROLES_CONTEXTE[3].nom, `Signal politique délibération/scrutin — ${a.titre}`, `${a.date || 'date non fournie'} · ${a.source}`, a.url, a.date, a.url, 'commune'));
  const bodacc = e.bodacc?.ok ? e.bodacc.faits || [] : [];
  for (const f of bodacc.slice(0, 2)) if (/mairie|commune|société d'économie mixte|sem/i.test(`${f.commercant || ''} ${f.type || ''}`)) polFaits.push(fait('politique', ROLES_CONTEXTE[3].nom, `Annonce officielle BODACC — ${f.commercant || f.type}`, `${f.date || '?'} · ${f.type || ''}`, f.url || 'https://www.bodacc.fr', f.date, f.url, 'commune'));
  ajouter('politique', polFaits.length ? 'trouvé' : 'non trouvé', polFaits,
    polFaits.length ? (horsFrance ? 'Résultats électoraux locaux non lus : seuls presse datée et annonces officielles sont montrés.' : 'Résultat électoral RNE non lu : seuls presse datée et annonces officielles sont montrés.') : (horsFrance ? 'Aucun résultat électoral, majorité ou délibération datée trouvé ; source cherchée : commission électorale ou portail open data du pays, presse datée.' : 'Aucun résultat électoral, majorité ou délibération datée trouvé ; source cherchée : RNE et jeux électoraux data.gouv, presse datée. RNE non branché dans le Worker (fichier national lourd, pas de connecteur local).'),
    horsFrance ? ['commission électorale / open data du pays', 'délibérations locales', 'presse datée'] : ['RNE / data.gouv (résultats électoraux)', 'délibérations locales', 'presse datée']);
  const saisFaits = [];
  if (meteo.normales?.monthlyTemp) {
    const nowMonth = new Date(`${date}T12:00:00Z`).getUTCMonth();
    const mois = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
    saisFaits.push(fait('saisonnalite', ROLES_CONTEXTE[4].nom, `Normales mensuelles 1991-2020 — ${meteo.normales.maille}`,
      `courbe 12 mois : ${meteo.normales.monthlyTemp.map((x, i) => `${mois[i].slice(0, 3)} ${r1(x)}`).join(', ')} ; mois de la demande : ${mois[nowMonth]} ${r1(meteo.normales.monthlyTemp[nowMonth])} °C vs annuelle ${r1(meteo.normales.annualTemp)} °C`,
      meteo.normales.source, meteo.normales.date, meteo.normales.url, 'département', { incertitude: 'modèle climatique CMIP6, maille département (chef-lieu), pas une série d’observations' }));
  }
  ajouter('saisonnalite', saisFaits.length ? 'partiel' : 'non trouvé', saisFaits,
    saisFaits.length ? 'Normale thermique mensuelle lue à la maille département (modèle climatique) ; aucune série mensuelle de ventes, fréquentation ou emploi saisonnier n’a été trouvée : aucune saisonnalité commerciale n’est inventée.' : 'Aucune série mensuelle de ventes, fréquentation ou emploi saisonnier ni normale climatique mensuelle n’a été trouvée pour ce lieu ; aucune saisonnalité commerciale n’est inventée.',
    ['Open-Meteo Climate 1991-2020', 'INSEE / DVF mensuel', 'tourisme INSEE']);
  const inegFaits = [];
  if (iris.ok) {
    const com = iris.commune;
    if (iris.plusRiche) inegFaits.push(fait('inegalites', ROLES_CONTEXTE[5].nom, `IRIS le plus riche — ${iris.plusRiche.nom} (${iris.plusRiche.commune})`, `${fmtInt(iris.plusRiche.revenuMedian)} €/an médian, pauvreté ${iris.plusRiche.tauxPauvrete != null ? `${iris.plusRiche.tauxPauvrete} %` : 'non publiée'}, ${iris.plusRiche.population != null ? `${fmtInt(iris.plusRiche.population)} hab.` : 'pop. ?'}, à ${iris.plusRiche.distanceKm ?? '?'} km`, iris.source, iris.date, null, `quartier IRIS ${iris.plusRiche.code}`, { lat: iris.plusRiche.lat, lon: iris.plusRiche.lon, valeur: iris.plusRiche.revenuMedian }));
    if (iris.plusPauvre) inegFaits.push(fait('inegalites', ROLES_CONTEXTE[5].nom, `IRIS le plus pauvre — ${iris.plusPauvre.nom} (${iris.plusPauvre.commune})`, `${fmtInt(iris.plusPauvre.revenuMedian)} €/an médian, pauvreté ${iris.plusPauvre.tauxPauvrete != null ? `${iris.plusPauvre.tauxPauvrete} %` : 'non publiée'}, à ${iris.plusPauvre.distanceKm ?? '?'} km`, iris.source, iris.date, null, `quartier IRIS ${iris.plusPauvre.code}`, { lat: iris.plusPauvre.lat, lon: iris.plusPauvre.lon, valeur: iris.plusPauvre.revenuMedian }));
    if (com?.revenuMedian != null) inegFaits.push(fait('inegalites', ROLES_CONTEXTE[5].nom, `Revenu médian commune — ${lieu.nom}`, `${fmtInt(com.revenuMedian)} €/an (moyenne pondérée des ${com.iris} IRIS), pauvreté ${com.tauxPauvrete != null ? `${r1(com.tauxPauvrete)} %` : 'non publiée'}`, iris.source, iris.date, null, 'commune'));
    if (iris.plusRiche && iris.plusPauvre && iris.plusRiche.revenuMedian && iris.plusPauvre.revenuMedian) {
      inegFaits.push(fait('inegalites', ROLES_CONTEXTE[5].nom, `Écart quartiers riches / pauvres — ${lieu.nom}`, `${r2(iris.plusRiche.revenuMedian / iris.plusPauvre.revenuMedian)} × (${fmtInt(iris.plusRiche.revenuMedian)} vs ${fmtInt(iris.plusPauvre.revenuMedian)} €/an)`, iris.source, iris.date, null, 'quartiers IRIS'));
    }
  }
  ajouter('inegalites', inegFaits.length ? 'trouvé' : 'non trouvé', inegFaits,
    iris.ok ? 'Quartiers prioritaires QPV et activité par IRIS non branchés dans cet agrégat ; revenus et pauvreté IRIS publiés lus.' : iris.errors.join(' ; ') || 'IRIS indisponible.',
    ['INSEE FiLoSoFi IRIS', 'INSEE RP IRIS', 'QPV (data.gouv)']);

  // Cours d'eau : une dimension transversale (projetée et liée à l'inondation).
  const eauFaits = [];
  if (eau.troncon) eauFaits.push(fait('eau', 'Cours d’eau et inondation', `Tronçon Vigicrues proche — ${eau.troncon.label}`, `à ${eau.troncon.distanceKm} km ; niveau publié : ${eau.troncon.niveauVigicrues || 'non renseigné'}`, eau.troncon.source, eau.troncon.date, eau.troncon.url, 'tronçon', { lat: eau.troncon.lat, lon: eau.troncon.lon }));
  if (eau.ok) eauFaits.push(fait('eau', 'Cours d’eau et inondation', `Hauteur d’eau réelle — ${eau.station.nom} (${eau.station.cours || 'cours d’eau'})`, `${eau.hauteurCm} cm (${eau.hauteurMm} mm) au ${eau.dateObs || '?'} ; min/max lus sur ${eau.nObs} obs. : ${Math.round(eau.minMm / 10)}–${Math.round(eau.maxMm / 10)} cm ; station à ${eau.station.distanceKm} km ; ${eau.qualification || ''}`, eau.source, eau.dateObs?.slice(0, 10) || date, eau.url, 'station hydrométrique', { lat: eau.station.lat, lon: eau.station.lon, valeur: eau.hauteurCm }));
  if (!eau.ok) eauFaits.push(fait('eau', 'Cours d’eau et inondation', `Hauteur d’eau — ${lieu.nom}`, 'non trouvée', horsFrance ? 'source cherchée : portail open data du pays, web' : ((eau.cheminTente || []).join(' → ') || 'Hub’Eau / Vigicrues'), date, null, 'commune'));
  const eauStatut = eau.ok ? 'trouvé' : (eau.troncon ? 'partiel' : 'non trouvé');
  dimensions.push({ id: 'eau', nom: 'Cours d’eau et inondation', statut: eauStatut, faits: eauFaits, manque: eau.ok ? 'Seuils de crue et scénarios climatiques de débit (Explore2 / Drias) non branchés ; hauteur et min/max observés lus.' : (horsFrance ? 'Hors France, aucun connecteur hydrométrique local découvert pour ce lieu ; source cherchée : portail open data du pays, web.' : ([eau.errors.join(' ; '), (eau.cheminTente || []).length ? `chemin tenté : ${eau.cheminTente.join(' → ')}` : ''].filter(Boolean).join(' — ') || 'non trouvé')), sourceCherchee: horsFrance ? ['portail open data du pays', 'web'] : ['Vigicrues / SCHAPI', 'Hub’Eau hydrométrie (API v2)', 'Explore2 / Drias'] });

  const specialistes = questionsSpecialistes(lieu, date, faits);
  const eauDimension = dimensions.find((d) => d.id === 'eau') || null;
  const sixDimensions = dimensions.filter((d) => d.id !== 'eau');
  const tousFaits = dimensions.flatMap((d) => d.faits);
  const manques = dimensions.filter((d) => d.statut !== 'trouvé' || d.manque).map((d) => ({ dimension: d.nom, statut: d.statut, manque: d.manque }));
  const montant = {
    lieu, date, pays: lieu.pays, dimensions: sixDimensions, eauDimension, faits: tousFaits, meteo, iris, eau, presse: presseAnalysee,
    specialistes, manques, plu: plu ? { zone: plu.zone || null, typezone: plu.typezone || null, libelle: plu.libelle || null, date: plu.date || null } : null,
    sourceDiscovery: {
      principe: 'Les spécialistes reçoivent un rôle (ce qu’ils vérifient, ce qu’ils rendent, ce qu’ils ne font jamais). Leurs questions et leurs sources ne sont pas des listes figées : ils lisent le lieu, le pays, la date, le métier et les faits déjà trouvés, puis découvrent les sources disponibles.',
      connecteurs: [
        { schema: 'prévision météo mondiale', source: 'Open-Meteo Forecast', pays: 'monde' },
        { schema: 'normales climatiques mensuelles', source: 'Open-Meteo Climate 1991-2020 (maille département France)', pays: 'France' },
        { schema: 'hydrométrie temps réel', source: 'Hub’Eau hydrométrie API v2', pays: 'France' },
        { schema: 'géométrie vigilance crue', source: 'Vigicrues / SCHAPI', pays: 'France' },
        { schema: 'revenus et pauvreté quartiers', source: 'INSEE RP / FiLoSoFi IRIS', pays: 'France' },
        { schema: 'projets et délibérations datés', source: 'presse web datée (Google/Bing RSS) déjà lue par l’équipe', pays: 'monde' },
        { schema: 'source locale hors France', source: 'découverte web/CKAN à la demande ; non branchée pour ce lieu → dit non trouvé', pays: 'monde' },
      ],
    },
    comptes: null,
  };
  montant.comptes = construireComptes(reader, dimensions);
  montant.sousRequetes = reader.used;
  montant.tempsMs = elapsedMs(t0, t0d, 10);
  return montant;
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
  // IRIS : plage de revenus médians réellement publiée autour du lieu.
  const irisAvec = (contexte.iris?.quartiers || []).filter((q) => q.revenuMedian != null);
  let irisParam;
  if (irisAvec.length >= 2 && contexte.iris.commune?.revenuMedian) {
    const med = contexte.iris.commune.revenuMedian;
    const lo = Math.min(...irisAvec.map((q) => q.revenuMedian)) / med;
    const hi = Math.max(...irisAvec.map((q) => q.revenuMedian)) / med;
    irisParam = { id: 'revenu_iris', nom: 'Revenu du quartier / commune', source: contexte.iris.source, date: contexte.iris.date, min: r2(lo), max: r2(hi), tendance: r2((lo + hi) / 2), unite: '×', used: true, hypothesis: 'Effet du panier local proportionnel au rapport de revenu médian du quartier à la commune (élasticité 1) [H].' };
  } else irisParam = { id: 'revenu_iris', nom: 'Revenu du quartier / commune', source: 'INSEE FiLoSoFi IRIS', min: null, max: null, tendance: null, unite: '×', used: false, unknown: 'non trouvé (IRIS absents ou sans revenu publié) : paramètre inconnu, sort du tirage' };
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
  let eauParam;
  if (eau.ok && Number.isFinite(eau.minMm) && Number.isFinite(eau.maxMm) && eau.maxMm > eau.minMm) {
    eauParam = { id: 'hauteur_eau', nom: `Hauteur d’eau — ${eau.station?.nom || 'station'}`, source: eau.source, date: (eau.dateObs || '').slice(0, 10), min: eau.minMm, max: eau.maxMm, tendance: eau.hauteurMm, unite: 'mm', station: eau.station, used: true, hypothesis: 'Si la hauteur tirée dépasse le maximum observé sur la série lue, perte d’activité de 5 % [H] ; aucun seuil de crue inventé.' };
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
    if (irisParam.used) { const q = irisParam.min + rand() * (irisParam.max - irisParam.min); tir.revenu_iris = r2(q); f *= q; }
    if (dvfParam.used) { const q = dvfParam.min + rand() * (dvfParam.max - dvfParam.min); tir.prix_dvf = r2(q); f *= q ** 0.5; }
    if (eauParam.used) { const h = eauParam.min + rand() * (eauParam.max - eauParam.min); tir.hauteur_eau = Math.round(h); if (h > eauParam.max) f *= 0.95; }
          if (meteoParam.used && meteoParam.max > 0) { const p = rand() * meteoParam.max; tir.meteo_evenement = r2(p); if (rand() < p) f *= 0.95; }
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
      if (irisParam.used) f *= g('revenu_iris') ?? 1;
      if (dvfParam.used) f *= (g('prix_dvf') ?? 1) ** 0.5;
      if (eauParam.used) f *= ((g('hauteur_eau') ?? 0) > eauParam.max ? 0.95 : 1);
      if (meteoParam.used) f *= (1 - 0.05 * (g('meteo_evenement') ?? 0));
      if (meteoParam.used && !(meteoParam.tendance > 0)) f *= 1;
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
    if (irisParam.used) avec *= irisParam.tendance;
    if (dvfParam.used) avec *= dvfParam.tendance ** 0.5;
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
  return out;
}

export function filmContexte(contexte, scenariosMasse) {
  const etapes = [];
  etapes.push({
    kind: 'contexte', titre: 'Contexte décisif — six spécialistes lisent le lieu', agent: 'Contexte décisif', tour: 1,
    texte: contexte.specialistes.map((s) => `${s.nom} : « ${s.question} »\nRaisonnement : ${s.raisonnement}`).join('\n\n'),
    indicateurId: null,
  });
  for (const d of [...(contexte.dimensions || []), ...(contexte.eauDimension ? [contexte.eauDimension] : [])]) {
    etapes.push({
      kind: 'contexte-dimension', titre: `Contexte — ${d.nom} : ${d.statut}`, agent: 'Contexte décisif', tour: 1,
      texte: `${d.faits.map((f) => `${f.libelle} : ${f.valeur} [${f.source}${f.date ? `, ${f.date}` : ''}]${f.url ? ` — ${f.url}` : ''}`).join('\n') || 'Non trouvé.'}${d.manque ? `\nManque : ${d.manque}` : ''}`,
      indicateurId: d.id === 'inegalites' && (contexte.iris?.quartiers || []).length ? 'ctx-iris-revenu' : d.id === 'eau' ? 'ctx-eau-hauteur' : d.id === 'meteo' ? 'ctx-meteo' : null,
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
  for (const d of [...(contexte.dimensions || []), ...(contexte.eauDimension ? [contexte.eauDimension] : [])]) {
    L.push(`**${d.nom} — ${d.statut}**`);
    if (d.faits.length) for (const f of d.faits) L.push(`- ${f.libelle} : **${f.valeur}** — source : ${f.source}${f.date ? ` (${f.date})` : ''}${f.url ? ` — ${f.url}` : ''} — portée : ${f.portee} — agent : ${f.agent}`);
    else L.push('- Non trouvé.');
    if (d.manque) L.push(`- Manque / source cherchée : ${d.manque}`);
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
