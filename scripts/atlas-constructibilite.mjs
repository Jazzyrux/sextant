// Étape 79 — constructibilité parcellaire : réponse de métier (précalcul par commune, détail
// parcellaire à la demande avec cache R2, contraintes réelles sourcées et datées, classement
// d'implantation qui change quand une contrainte exclut la meilleure parcelle).
// Zéro hardcode : code commune, département, géométries et sources viennent du dossier et des
// référentiels découverts ; aucune URL de portail figée pour une commune.
import fs from 'node:fs';

const WFS_GPU = 'https://data.geopf.fr/wfs/ows';
const CADASTRE = (code) => { const d = code.startsWith('97') ? code.slice(0, 3) : code.slice(0, 2); return `https://cadastre.data.gouv.fr/data/etalab-cadastre/latest/geojson/communes/${d}/${code}/cadastre-${code}-parcelles.json.gz`; };
// Étape 87 — cache partagé par commune et par dimension, TTL explicite, fraîcheur lisible.
// Une clé déterministe par commune et par dimension ; aucune donnée d'une commune ne peut être
// servie à une autre (code et dimension vérifiés dans l'enveloppe).
export const CACHE_VERSION = 'v87';
export const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const CACHE_DIMENSIONS = ['commune', 'parcellaire', 'zonage', 'ppr', 'monuments', 'sites', 'verdicts'];
const DIM_KEY = (code, dim) => `atlas-constructibilite/${CACHE_VERSION}/${String(code)}/${dim}.json`;
const DEMANDE_KEY = (code) => `atlas-constructibilite/${CACHE_VERSION}/demandes/${String(code)}.json`;
const PRECHO_KEY = `atlas-constructibilite/${CACHE_VERSION}/prechauffage/journal.json`;
const DIM_COUVERTE = ['commune', 'zonage', 'ppr', 'parcellaire', 'verdicts', 'monuments', 'sites'];
const LABEL_COUVERTE = { commune: 'commune', zonage: 'zonage', ppr: 'PPR', parcellaire: 'parcellaire', verdicts: 'verdicts', monuments: 'monuments', sites: 'sites' };
export function couverturePourLocal(couverture, code, dept) {
  if (!couverture?.dimensions) return { ligne: null, dimensions: null, date: couverture?.date || null, source: '/atlas/referentiels/couverture.json' };
  const d = String(dept || '').toUpperCase();
  const c = String(code || '');
  const tokens = []; const details = []; const dims = {};
  for (const key of DIM_COUVERTE) {
    const dim = couverture.dimensions[key];
    if (!dim) { dims[key] = { couvert: null }; tokens.push(`${LABEL_COUVERTE[key] || key} ✗`); continue; }
    const gap = (dim.nonCouverts || []).find((x) => String(x.territoire) === d && (!x.code || String(x.code) === c));
    const label = LABEL_COUVERTE[key] || key;
    if (gap) {
      tokens.push(`${label} ✗`);
      dims[key] = { couvert: false, statut: gap.statut, urlTestee: gap.urlTestee || null, codeHttp: gap.codeHttp ?? null, reponseServeur: gap.reponseServeur || null, raison: gap.raison || null, date: gap.date || couverture.date };
      details.push(`${label} : ${gap.statut} — ${gap.raison} (${gap.date || couverture.date})`);
    } else { tokens.push(`${label} ✓`); dims[key] = { couvert: true }; }
  }
  const metro = !/^\d{3}$/.test(d);
  const ligne = `Couverture ${couverture.date}${metro ? ' (métropole)' : ` — territoire ${d}`} : ${tokens.join(' · ')}${details.length ? ` — ${details.join(' ; ')}` : ' — aucune unité manquante'}`;
  return { ligne, dimensions: dims, date: couverture.date, source: '/atlas/referentiels/couverture.json' };
}
const infoCache = (info, now = Date.now(), extra = {}) => {
  if (!info) return null;
  const lu = info.luLe ? Date.parse(info.luLe) : NaN;
  return { ...info, ageMs: Number.isFinite(lu) ? Math.max(0, now - lu) : info.ageMs ?? null, ...extra };
};
async function lireDimension(cacheR2, code, dim, now = Date.now(), valider = null) {
  const cle = DIM_KEY(code, dim);
  const base = { cle, ttlMs: CACHE_TTL_MS, frais: false, origine: 'R2', date: null, luLe: null, ageMs: null };
  if (!cacheR2 || typeof cacheR2.get !== 'function') return { ok: false, raison: 'cache R2 non lié', cle, info: { ...base, etat: 'absent' } };
  try {
    const obj = await cacheR2.get(cle);
    if (!obj) return { ok: false, raison: 'entrée absente', cle, info: { ...base, etat: 'absent' } };
    const env = JSON.parse(await obj.text());
    if (!env || env.schema !== `atlas-constructibilite-cache-${CACHE_VERSION}` || String(env.code) !== String(code) || env.dimension !== dim) {
      return { ok: false, raison: 'clé ou enveloppe non conforme (commune ou dimension)', cle, info: { ...base, etat: 'refusee' } };
    }
    const ttlMs = Number(env.ttlMs) > 0 ? Number(env.ttlMs) : CACHE_TTL_MS;
    const fetchedMs = Date.parse(env.fetchedAt || '');
    const info = { cle, luLe: env.fetchedAt || null, ageMs: Number.isFinite(fetchedMs) ? Math.max(0, now - fetchedMs) : null, ttlMs, frais: Number.isFinite(fetchedMs) && (now - fetchedMs) <= ttlMs, origine: 'R2', date: env.date || null, etat: 'present' };
    if (!Number.isFinite(fetchedMs)) return { ok: false, raison: 'date de lecture absente ou invalide', cle, info: { ...info, frais: false } };
    if (now - fetchedMs > ttlMs) return { ok: false, expiree: true, raison: `cache périmé (âge ${Math.round((now - fetchedMs) / 1000)} s > TTL ${Math.round(ttlMs / 1000)} s) : relecture`, cle, info: { ...info, frais: false, relecture: true } };
    if (valider && !valider(env.value)) return { ok: false, raison: 'valeur en cache invalide ou incomplète : relecture', cle, info: { ...info, frais: false, relecture: true } };
    return { ok: true, value: env.value, cle, info };
  } catch (e) { return { ok: false, raison: String(e.message || e), cle, info: { ...base, etat: 'illisible' } }; }
}
async function ecrireDimension(cacheR2, code, dim, value, now = Date.now(), date = todayIso()) {
  const cle = DIM_KEY(code, dim);
  const luLe = new Date(now).toISOString();
  if (!cacheR2 || typeof cacheR2.put !== 'function') return { cle, luLe, ageMs: 0, ttlMs: CACHE_TTL_MS, frais: false, origine: 'calcul (R2 non lié)', date, etat: 'non_ecrit' };
  try {
    await cacheR2.put(cle, JSON.stringify({ schema: `atlas-constructibilite-cache-${CACHE_VERSION}`, code: String(code), dimension: dim, ttlMs: CACHE_TTL_MS, fetchedAt: luLe, date, value }), { httpMetadata: { contentType: 'application/json' } });
    return { cle, luLe, ageMs: 0, ttlMs: CACHE_TTL_MS, frais: true, origine: 'calcul', date, etat: 'ecrit' };
  } catch (e) { return { cle, luLe, ageMs: 0, ttlMs: CACHE_TTL_MS, frais: false, origine: 'calcul (écriture refusée)', date, etat: 'erreur', erreur: String(e.message || e) }; }
}
export async function effacerCacheConstructibilite(env, code) {
  const cacheR2 = env?.AI_SESSIONS;
  if (!cacheR2 || typeof cacheR2.delete !== 'function') return { ok: false, effacees: 0 };
  const keys = [...CACHE_DIMENSIONS.map((d) => DIM_KEY(code, d)), `atlas-constructibilite/e80v5/${code}.json`, ...Array.from({ length: 10 }, (_, i) => `atlas-constructibilite/tuiles/${code}/page-${i}.json`)];
  let effacees = 0;
  await Promise.allSettled(keys.map(async (k) => { try { await cacheR2.delete(k); effacees += 1; } catch { /* clé absente ou cache indisponible */ } }));
  return { ok: true, effacees, clefs: keys };
}
async function enregistrerDemande(cacheR2, commune, date) {
  if (!cacheR2 || typeof cacheR2.put !== 'function' || !commune?.code) return;
  try { await cacheR2.put(DEMANDE_KEY(commune.code), JSON.stringify({ code: String(commune.code), nom: commune.nom || '', dept: commune.dept || '', lat: commune.lat ?? null, lon: commune.lon ?? null, derniereDemande: new Date().toISOString(), date }), { httpMetadata: { contentType: 'application/json' } }); } catch { /* journal de demande best-effort */ }
}
async function listeDemandes(cacheR2) {
  if (!cacheR2 || typeof cacheR2.list !== 'function') return [];
  try {
    const out = []; let cursor;
    do {
      const page = await cacheR2.list({ prefix: `atlas-constructibilite/${CACHE_VERSION}/demandes/`, cursor });
      for (const obj of page.objects || []) {
        const m = String(obj.key || '').match(/\/demandes\/([^/]+)\.json$/);
        if (!m) continue;
        const up = obj.uploaded ? new Date(obj.uploaded).getTime() : 0;
        out.push({ code: m[1], key: obj.key, uploaded: up });
      }
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    // Les plus récemment demandées d'abord (métadonnée de liste, sans relire chaque marqueur).
    return out.sort((a, b) => (b.uploaded || 0) - (a.uploaded || 0));
  } catch { return []; }
}
export async function prechaufferTranche(env, options = {}) {
  const cacheR2 = env?.AI_SESSIONS;
  const limite = Math.max(1, Math.min(5, Number(options.limite) || 2));
  const pauseMs = Math.max(0, Math.min(5000, Number(options.pauseMs) || 800));
  const started = Date.now();
  const demandes = await listeDemandes(cacheR2);
  let journal = null;
  if (cacheR2?.get) { try { const obj = await cacheR2.get(PRECHO_KEY); if (obj) journal = JSON.parse(await obj.text()); } catch { journal = null; } }
  if (!journal || journal.schema !== `atlas-prechauffage-${CACHE_VERSION}`) journal = { schema: `atlas-prechauffage-${CACHE_VERSION}`, tranches: 0, traitees: [], entrees: [], debut: new Date().toISOString() };
  const faites = new Set((journal.traitees || []).map(String));
  // Les communes réellement demandées d'abord (les plus récentes en tête), puis reprise de la file.
  const file = [...demandes.map((d) => d.code), ...(journal.file || [])].filter((c, i, a) => c && a.indexOf(c) === i);
  const restantes = file.filter((c) => !faites.has(String(c)));
  const tranche = restantes.slice(0, limite);
  const debutTranche = Date.now();
  const resultats = [];
  for (let i = 0; i < tranche.length; i++) {
    const code = tranche[i];
    let d = demandes.find((x) => String(x.code) === String(code)) || { code };
    if (cacheR2?.get) { try { const obj = await cacheR2.get(DEMANDE_KEY(code)); if (obj) d = { ...d, ...JSON.parse(await obj.text()) }; } catch { /* marqueur absent : repli code/département */ } }
    d = { ...d, nom: d.nom || '', dept: d.dept || (String(code).startsWith('97') ? String(code).slice(0, 3) : String(code).slice(0, 2)) };
    const t0 = Date.now();
    const r = await repondreConstructibilite({ question: 'Préchauffage du dossier instantané', dossier: { bestCode: code, rows: [{ code, nom: d.nom || '', dept: d.dept || '', centre: { lat: d.lat ?? null, lon: d.lon ?? null } }] }, prechauffage: true, effacerCache: !!options.rafraichir }, { env, fetchImpl: options.fetchImpl, requestUrl: options.requestUrl, maxNet: 10 });
    const ms = Date.now() - t0;
    const ok = r?.ok !== false;
    resultats.push({ code, ok, ms, cache: r?.cache || null, premierEcranMs: r?.premierEcranMs ?? null, date: r?.date || todayIso() });
    journal.traitees.push(String(code));
    journal.entrees.push({ tranche: (journal.tranches || 0) + 1, code, ok, ms, cache: r?.cache || null, debut: new Date(t0).toISOString(), fin: new Date().toISOString() });
    if (i + 1 < tranche.length && pauseMs) await new Promise((res) => setTimeout(res, pauseMs));
  }
  journal.tranches = (journal.tranches || 0) + 1;
  journal.file = restantes.slice(tranche.length);
  journal.derniereTranche = { tranche: journal.tranches, debut: new Date(debutTranche).toISOString(), fin: new Date().toISOString(), dureeMs: Date.now() - debutTranche, communes: resultats };
  journal.resume = { demandes: demandes.length, traitees: journal.traitees.length, restantes: Math.max(0, file.length - journal.traitees.length) };
  if (cacheR2?.put) { try { await cacheR2.put(PRECHO_KEY, JSON.stringify(journal), { httpMetadata: { contentType: 'application/json' } }); } catch { /* journal */ } }
  return { ok: true, tranche: journal.tranches, limite, dureeMs: Date.now() - debutTranche, resultats, restantes: journal.resume.restantes, journal: { cle: PRECHO_KEY, traitees: journal.resume.traitees, demandes: journal.resume.demandes }, date: todayIso() };
}
const norm = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, ' ').replace(/\s+/g, ' ').trim();
const todayIso = () => new Date().toISOString().slice(0, 10);
const r1 = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n) * 10) / 10 : null);
const r2 = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n) * 100) / 100 : null);
const fmtInt = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n)).toLocaleString('fr-FR') : '?');
function haversine(a, b) {
  const R = 6371, rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function pointInRing(pt, ring) {
  let inside = false; const [x, y] = pt;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if (((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
}
function pointInPolygon(pt, geometry) {
  if (!geometry) return false;
  if (geometry.type === 'Polygon') return pointInRing(pt, geometry.coordinates[0]) && !geometry.coordinates.slice(1).some((h) => pointInRing(pt, h));
  if (geometry.type === 'MultiPolygon') return geometry.coordinates.some((poly) => pointInRing(pt, poly[0]) && !poly.slice(1).some((h) => pointInRing(pt, h)));
  return false;
}
function ringCentroid(ring) {
  if (!Array.isArray(ring) || ring.length < 3) return null;
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < ring.length - 1; i++) { const [x0, y0] = ring[i], [x1, y1] = ring[i + 1]; const c = x0 * y1 - x1 * y0; a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c; }
  if (Math.abs(a) < 1e-14) { const n = ring.length - 1; let sx = 0, sy = 0; for (let i = 0; i < n; i++) { sx += ring[i][0]; sy += ring[i][1]; } return [sx / n, sy / n]; }
  return [cx / (3 * a), cy / (3 * a)];
}
function centroidOfGeometry(g) {
  if (!g) return null;
  if (g.type === 'Point') return g.coordinates;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  let best = null, bestArea = -1;
  for (const poly of polys) {
    const ring = poly?.[0]; if (!Array.isArray(ring) || ring.length < 4) continue;
    let area = 0; for (let i = 0; i < ring.length - 1; i++) area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
    area = Math.abs(area) / 2; const c = ringCentroid(ring); if (c && area > bestArea) { best = c; bestArea = area; }
  }
  return best;
}
function bboxOfGeometry(g) {
  let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
  const walk = (v) => { if (!Array.isArray(v)) return; if (typeof v[0] === 'number' && typeof v[1] === 'number') { const [x, y] = v; if (Number.isFinite(x) && Number.isFinite(y)) { if (x < minLon) minLon = x; if (x > maxLon) maxLon = x; if (y < minLat) minLat = y; if (y > maxLat) maxLat = y; } return; } for (const z of v) walk(z); };
  walk(g?.coordinates); return Number.isFinite(minLon) ? [minLon, minLat, maxLon, maxLat] : null;
}
function median(values) { const a = values.filter(Number.isFinite).sort((x, y) => x - y); if (!a.length) return null; const m = Math.floor(a.length / 2); return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; }
function normZone(t) {
  const u = String(t || '').toUpperCase();
  if (u.startsWith('AU')) return 'AU';
  if (u.startsWith('U')) return 'U';
  if (u.startsWith('A')) return 'A';
  if (u.startsWith('N')) return 'N';
  return 'autre';
}
function signatureConstraint(c) { return `${c.type}|${c.libelle}|${c.code || ''}`; }
function dateFrToIso(v) {
  const m = String(v || '').trim().match(/^(\d{2})-(\d{2})-(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : (String(v || '').slice(0, 10) || null);
}
async function decompressGzip(buffer) {
  const u8 = new Uint8Array(buffer);
  if (u8[0] !== 0x1f || u8[1] !== 0x8b) return Buffer.from(u8).toString('utf8');
  if (typeof DecompressionStream === 'undefined') throw new Error('décompression gzip indisponible dans ce runtime');
  const stream = new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

function lieuDe(dossier) {
  const rows = dossier?.rows || dossier?.resultats || dossier?.candidats || [];
  const best = rows.find((r) => String(r.code || r.commune?.code || '') === String(dossier?.bestCode || '')) || rows[0] || {};
  const commune = best.commune || best || {};
  const centre = commune.centre || best.centre || {};
  const code = String(commune.code || best.code || dossier?.bestCode || dossier?.code || dossier?.commune?.code || '').trim();
  const dept = String(commune.dept || best.dept || commune.codeDepartement || dossier?.dept || (code ? (code.startsWith('97') ? code.slice(0, 3) : code.slice(0, 2)) : '')).toUpperCase();
  const nom = commune.nom || best.nom || dossier?.commune?.nom || dossier?.nom || '';
  const lat = Number(centre.lat ?? centre.coordinates?.[1] ?? dossier?.lat);
  const lon = Number(centre.lon ?? centre.coordinates?.[0] ?? dossier?.lon);
  return { code, dept, nom, lat: Number.isFinite(lat) ? lat : null, lon: Number.isFinite(lon) ? lon : null, population: commune.population ?? best.population ?? null };
}

function parseCadastre(geojson, seuil = 0, codeCommune = null) {
  const parcelles = [];
  for (const f of geojson?.features || []) {
    const p = f.properties || {};
    if (codeCommune && p.code_insee && String(p.code_insee) !== String(codeCommune)) continue;
    const contenance = Number(p.contenance);
    const centroid = centroidOfGeometry(f.geometry) || [NaN, NaN];
    const bbox = bboxOfGeometry(f.geometry);
    if (!bbox) continue;
    const gardeGeom = !Number.isFinite(contenance) || contenance >= Number(seuil || 0);
    parcelles.push({
      id: String(p.id || p.idu || `${p.code_dep || ''}${p.code_com || ''}${p.section || ''}${p.numero || ''}`),
      section: p.section || null, numero: p.numero || null,
      contenance: Number.isFinite(contenance) ? Math.round(contenance) : null,
      lat: centroid[1], lon: centroid[0], bbox, geometry: gardeGeom ? f.geometry : undefined,
    });
  }
  return parcelles;
}
function statsParcelles(parcelles, seuil) {
  const surfaces = parcelles.map((p) => p.contenance).filter(Number.isFinite);
  const totalM2 = surfaces.reduce((s, v) => s + v, 0);
  return {
    total: parcelles.length, medianeM2: median(surfaces) != null ? Math.round(median(surfaces)) : null,
    maxM2: surfaces.length ? Math.max(...surfaces) : null, totalM2: Math.round(totalM2),
    auDessusSeuil: surfaces.filter((v) => v >= seuil).length, seuil,
    surfaceMediane: median(surfaces) != null ? Math.round(median(surfaces)) : null,
  };
}

async function fetchZones(bbox, fetchImpl = fetch) {
  if (!bbox) return { publie: false, raison: 'emprise parcellaire absente', zones: [], url: null };
  const [w, s, e, n] = bbox; const pad = 0.002;
  const url = `${WFS_GPU}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAME=${encodeURIComponent('wfs_du:zone_urba')}&SRSNAME=EPSG:4326&outputFormat=application/json&COUNT=1000&bbox=${[w - pad, s - pad, e + pad, n + pad].join(',')},EPSG:4326`;
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(45000), headers: { Accept: 'application/json', 'User-Agent': 'ATLAS/1.0 (constructibilite)' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = await res.json(); const feats = Array.isArray(j.features) ? j.features : [];
  const zones = feats.map((f) => ({
    libelle: f.properties?.libelle || f.properties?.typezone || '?', libelleLong: f.properties?.libelong || null,
    typezone: String(f.properties?.typezone || '').toUpperCase() || null, type: normZone(f.properties?.typezone),
    partition: f.properties?.partition || null,
    date: f.properties?.datvalid ? String(f.properties.datvalid).replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3') : (String(f.properties?.gpu_timestamp || '').slice(0, 10) || null),
    geometry: f.geometry, bbox: bboxOfGeometry(f.geometry),
  })).filter((z) => z.geometry && z.bbox);
  return { publie: zones.length > 0, zones, url, tronque: feats.length >= 1000, date: zones.map((z) => z.date).filter(Boolean).sort().at(-1) || null };
}
function zoneDe(point, zones) {
  let best = null;
  for (const z of zones || []) {
    const [w, s, e, n] = z.bbox;
    if (point[0] < w || point[0] > e || point[1] < s || point[1] > n) continue;
    if (!pointInPolygon(point, z.geometry)) continue;
    if (!best) best = z;
  }
  return best;
}

function buildText(out) {
  const L = [];
  L.push(`## Constructibilité parcellaire — ${out.commune.nom || out.commune.code} (${out.commune.dept})`);
  const p = out.parcelles;
  L.push('### Parcellaire (précalcul hors requête)');
  if (p?.total) {
    L.push(`- ${fmtInt(p.total)} parcelle(s) cadastrale(s) ; surface médiane ${fmtInt(p.medianeM2)} m² ; plus grand tènement ${fmtInt(p.maxM2)} m² ; ${fmtInt(p.auDessusSeuil)} parcelle(s) au-dessus du seuil de ${fmtInt(p.seuil || 3000)} m².`);
    L.push(`- Échelle : parcelle cadastrale (Etalab / DGFiP, archive communale) ; source : ${p.source || 'Etalab cadastre'} ; date : ${p.date || '?'} ; ${p.url || ''}`);
  } else {
    L.push(`- Aucun parcellaire exploitable : ${p?.error || p?.raison || 'agrégat absent'}${p?.date ? ` (constat du ${p.date})` : ''}.`);
  }
  const z = out.zones;
  if (z?.publie) {
    const rep = z.repartition || {};
    L.push(`### Zonage PLU/GPU publié (échelle : zone de règlement)`);
    L.push(`- ${fmtInt(z.parcellesAssignees || 0)} parcelle(s) rattachée(s) à une zone ; répartition : ` + ['U', 'AU', 'A', 'N'].map((k) => `${k} ${fmtInt(rep[k]?.parcelles || 0)} (${fmtInt(rep[k]?.surfaceM2 || 0)} m²)`).join(' · ') + '.');
    L.push(`- Source : ${z.source || 'API Carto GPU (IGN) — WFS zone_urba'} ; date : ${z.date || '?'} ; ${z.url || ''}${z.tronque ? ' ; ATTENTION : plus de 1 000 polygones renvoyés, lecture tronquée (blocage daté).' : ''}`);
  } else {
    L.push('### Zonage PLU/GPU');
    L.push(`- Zonage non publié pour cette commune : ${z?.raison || 'aucun polygone zone_urba retourné par le GPU dans l’emprise'}${z?.url ? ` — ${z.url}` : ''}${z?.date ? ` — constat du ${z.date}` : ''}.`);
    if (z?.repli) L.push(`- Repli : ${z.repli}.`);
  }
  L.push('### Contraintes réelles sourcées et datées');
  if (out.contraintes?.length) {
    for (const c of out.contraintes.slice(0, 12)) {
      L.push(`- **${c.type}** : ${c.libelle}${c.distanceM != null ? ` (${fmtInt(c.distanceM)} m)` : ''} — source : ${c.source} — date : ${c.date || '?'}${c.chemin ? ` — chemin : ${c.chemin}` : ''}${c.parcelles?.length ? ` — parcelles : ${c.parcelles.slice(0, 4).join(', ')}` : ''}${c.geometrie ? ' — géométrie posée sur la carte' : ' — rattachée au centre de la commune'}.`);
    }
  } else {
    L.push(`- Aucune contrainte trouvée dans les référentiels interrogés (${(out.sourcesContraintes || []).map((s) => s.nom).join(' ; ') || 'aucun'}).`);
  }
  if (out.contraintesCommune?.length) L.push(`- Risques communaux (Géorisques GASPAR, liste sans géométrie parcellaire, rattachés au centre) : ${out.contraintesCommune.slice(0, 8).map((r) => r.libelle).join(' · ')} — source : ${out.contraintesCommune[0].source} — date : ${out.contraintesCommune[0].date || '?'} — chemin : ${out.contraintesCommune[0].chemin}.`);
  if (out.ppr) L.push(`- PPR et inondation (${out.ppr.lu ? `pack précalculé, couches ${out.ppr.couche || '?'}` : 'pack précalculé absent ou en échec'}) : ${out.ppr.note || out.ppr.raison || '?'}${out.ppr.nextPass ? ` ; prochain passage ${out.ppr.nextPass}` : ''}${out.ppr.url ? ` — source ${out.ppr.url}` : ''} — date ${out.ppr.date || '?'}.`);
  if (out.classement?.length) {
    for (const c of out.classement.slice(0, 5)) L.push(`- Verdict ${c.id} : **${c.verdict?.libelle || 'contraintes non publiées'}**${c.verdict?.raison ? ` — ${c.verdict.raison}` : ''}.`);
  }
  L.push('### Candidats au seuil et classement');
  if (out.classementAvant?.length) {
    L.push('- Avant contrainte (classement par surface, zone U/AU privilégiée) : ' + out.classementAvant.slice(0, 5).map((c, i) => `${i + 1}. ${c.id} ${fmtInt(c.contenance)} m² ${c.zone || 'zone ?'}`).join(' · ') + '.');
  } else L.push(`- Aucune parcelle au-dessus de ${fmtInt(out.seuil)} m² dans le parcellaire lu.`);
  if (out.classement?.length) {
    L.push('- Après exclusion : ' + out.classement.slice(0, 5).map((c, i) => `${i + 1}. ${c.id} ${fmtInt(c.contenance)} m² ${c.zone || 'zone ?'}`).join(' · ') + '.');
  } else if (out.classementAvant?.length) L.push('- Après exclusion : aucune parcelle éligible.');
  if (out.changement) {
    L.push(`### Changement de décision`);
    L.push(`- La meilleure parcelle **${out.changement.avant.id}** (${fmtInt(out.changement.avant.contenance)} m²) est exclue : ${out.changement.raison}. ${out.changement.apres ? `Le choix se porte sur **${out.changement.apres.id}** (${fmtInt(out.changement.apres.contenance)} m², ${out.changement.apres.zone || 'zone ?'}).` : 'Aucune parcelle de repli éligible.'}`);
  }
  if (out.blocages?.length) {
    L.push('### Limites et blocages datés');
    for (const b of out.blocages) L.push(`- ${b.source || b.type} : ${b.raison}${b.date ? ` — ${b.date}` : ''}${b.url ? ` — ${b.url}` : ''}`);
  }
  L.push(`_Sous-requêtes : ${out.sousRequetes} / ${out.comptes?.plafond || 10} ; cache détail : ${out.cache || 'non'} ; date de réponse : ${out.date}._`);
  return L.join('\n');
}

export async function repondreConstructibilite(payload = {}, options = {}) {
  const { env } = options;
  const base = options.requestUrl || 'https://atlas.internal/';
  const fetchImpl = options.fetchImpl || ((...a) => fetch(...a));
  const LIMIT = Math.max(1, Math.min(10, Number(options.maxNet) || 10));
  let used = 0; const journal = [];
  const net = async (url, libelle, { timeoutMs = 45000, headers = {} } = {}) => {
    if (used >= LIMIT) { journal.push({ libelle, url, ok: false, raison: 'budget atteint' }); const e = new Error('budget de sous-requêtes atteint'); e.code = 'BUDGET'; throw e; }
    used += 1;
    try {
      const res = await fetchImpl(url, { headers: { Accept: 'application/json, */*', 'User-Agent': 'ATLAS/1.0 (constructibilite)', ...headers }, signal: AbortSignal.timeout(timeoutMs), redirect: 'follow' });
      if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.status = res.status; throw e; }
      journal.push({ libelle, url, ok: true });
      return res;
    } catch (e) { journal.push({ libelle, url, ok: false, raison: String(e.message || e) }); throw e; }
  };
  // Les packs précalculés (asset statique) ne consomment pas le budget de sous-requêtes réseau (10) :
  // le détail lourd stable est servi par les packs par département ; seul le dynamique (WFS cadastre) compte.
  const asset = async (path, libelle) => {
    if (!env?.ASSETS?.fetch) throw new Error('actifs statiques non reliés');
    try {
      const res = await env.ASSETS.fetch(new Request(new URL(path, base), { method: 'GET' }));
      if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.status = res.status; throw e; }
      journal.push({ libelle: libelle || path, path, ok: true });
      return await res.json();
    } catch (e) { journal.push({ libelle: libelle || path, path, ok: false, raison: String(e.message || e) }); throw e; }
  };
  const t0 = Date.now();
  const today = todayIso();
  const startedAt = Number(options.startedAt) || t0;
  const emit = typeof options.onEvent === 'function' ? options.onEvent : null;
  const event = (nom, data) => { if (!emit) return; try { emit(nom, data); } catch { /* flux fermé */ } };
  const cacheR2 = env?.AI_SESSIONS;
  const cacheDims = {};
  const staleDims = new Set();
  const pendingWrites = [];
  const etatDims = Object.fromEntries(CACHE_DIMENSIONS.map((d) => [d, 'en_cours']));
  const dimEnCours = (id, extra = {}) => event('dimension', { id, etat: 'en_cours', debut: new Date(startedAt).toISOString(), debutDim: new Date().toISOString(), ecouleMs: Date.now() - startedAt, ...extra });
  const dimEtat = (id, etat, extra = {}) => { etatDims[id] = etat; event('dimension', { id, etat, heure: new Date().toISOString(), ecouleMs: Date.now() - startedAt, ...extra }); };
  const dimOk = (id, extra = {}) => dimEtat(id, 'ok', extra);
  try {
    const dossier = payload.dossier || null;
    const commune = lieuDe(dossier);
    const question = String(payload.question || '');
    if (!commune.code) {
      return { ok: false, texte: '## Constructibilité parcellaire — commune absente\nAucun code commune dans le dossier : aucune donnée inventée.', sousRequetes: used, comptes: { plafond: LIMIT, utilises: used }, date: today };
    }
    const seuilMatch = question.match(/(?:seuil|au moins|superficie|surface|minimum|>=|≥)\D{0,12}(\d[\d\s]{1,7})\s*m(?:²|2)?/i);
    const seuil = Number(payload.seuil || (seuilMatch ? seuilMatch[1].replace(/\s/g, '') : 3000)) || 3000;
    const blocages = [];
    const sourcesContraintes = [];
    event('meta', { cacheVersion: CACHE_VERSION, ttlMs: CACHE_TTL_MS, date: today, dimensions: CACHE_DIMENSIONS });
    for (const d of CACHE_DIMENSIONS) dimEnCours(d);
    // Invalidation propre avant toute lecture : dimensions de la commune, ancien détail et tuiles.
    if (payload.effacerCache) { const inv = await effacerCacheConstructibilite(env, commune.code); journal.push({ libelle: 'invalidation cache', ok: true, effacees: inv.effacees }); }
    // --- Premier écran utile : commune + couverture + synthèse parcellaire précalculée, avant le détail lourd.
    const communeBase = { code: commune.code, nom: commune.nom || '', dept: commune.dept || '', lat: r2(commune.lat), lon: r2(commune.lon), population: commune.population ?? null };
    let communeAffichee = { ...communeBase };
    let couverture = null;
    let agregat = null, agregatMeta = null, packOfficiel = null, cadastrePackCore = null;
    let coreResume = null;
    // Premier écran : lire les deux dimensions du coeur et leurs actifs en parallèle (commune + synthèse parcellaire).
    const nowCore = Date.now();
    const [catCommune, catParc] = await Promise.all([
      lireDimension(cacheR2, commune.code, 'commune', nowCore, (v) => !!v && v.commune?.code === commune.code),
      lireDimension(cacheR2, commune.code, 'parcellaire', nowCore, (v) => !!v && typeof v === 'object' && !!v.resume),
    ]);
    const covPromise = catCommune.ok ? Promise.resolve(null) : asset('/atlas/referentiels/couverture.json', 'couverture publiée').catch((e) => ({ __erreur: String(e.message || e) }));
    const packPromise = catParc.ok ? Promise.resolve(null) : (async () => {
      if (!commune.dept) return null;
      try {
        // Agrégat départemental léger d'abord (même forme communes[code]), pack officiel complet en repli.
        const agr = await asset(`/atlas/referentiels/constructibilite/agregat-${commune.dept}.json`, `agrégat constructibilité ${commune.dept}`);
        return { packOfficiel: null, agregat: agr?.communes?.[commune.code] || null, agregatMeta: agr?.meta || null };
      } catch {
        try {
          const off = await asset(`/atlas/referentiels/officiel/officiel-${commune.dept}.json`, `pack officiel ${commune.dept}`);
          return { packOfficiel: off, agregat: off?.constructibilite?.communes?.[commune.code] || null, agregatMeta: off?.constructibilite?.meta || off?.meta?.constructibilite || null };
        } catch (e) { blocages.push({ source: 'pack officiel', raison: `lecture impossible (${e.message})`, date: today }); return null; }
      }
    })();
    const [covAsset, packAsset] = await Promise.all([covPromise, packPromise]);
    if (catCommune.ok) {
      communeAffichee = { ...communeAffichee, ...catCommune.value.commune };
      couverture = catCommune.value.couverture || null;
      cacheDims.commune = infoCache(catCommune.info);
    } else {
      if (catCommune.expiree) { staleDims.add('commune'); cacheDims.commune = infoCache(catCommune.info, Date.now(), { relecture: true }); }
      if (covAsset && !covAsset.__erreur) couverture = couverturePourLocal(covAsset, commune.code, commune.dept);
      else couverture = { ligne: null, dimensions: null, date: today, source: '/atlas/referentiels/couverture.json', erreur: covAsset?.__erreur || 'couverture indisponible' };
      const nowC = Date.now();
      cacheDims.commune = { cle: DIM_KEY(commune.code, 'commune'), luLe: new Date(nowC).toISOString(), ageMs: 0, ttlMs: CACHE_TTL_MS, frais: true, origine: 'calcul', date: today, etat: 'ecrit', ...(staleDims.has('commune') ? { relecture: true } : {}) };
      pendingWrites.push(ecrireDimension(cacheR2, commune.code, 'commune', { commune: communeAffichee, couverture }, nowC, today));
    }
    if (catParc.ok) { coreResume = catParc.value.resume; cacheDims.parcellaire = infoCache(catParc.info); }
    else {
      if (catParc.expiree) { staleDims.add('parcellaire'); cacheDims.parcellaire = infoCache(catParc.info, Date.now(), { relecture: true }); }
      if (packAsset) { packOfficiel = packAsset.packOfficiel; agregat = packAsset.agregat; agregatMeta = packAsset.agregatMeta; }
      if (agregat?.parcelles) coreResume = { ...agregat.parcelles };
      if (!coreResume) {
        try {
          cadastrePackCore = await asset(`/atlas/referentiels/cadastre-outre-mer/${commune.code}.json`, `cadastre publié ${commune.code}`);
          const rows = Array.isArray(cadastrePackCore?.parcelles) ? cadastrePackCore.parcelles : [];
          if (rows.length) {
            const ps = rows.filter((r) => Array.isArray(r) && r.length >= 4).map((r) => ({ id: String(r[0]), contenance: Math.round(Number(r[1])), lat: Number(r[2]), lon: Number(r[3]) }));
            coreResume = { ...statsParcelles(ps, seuil), source: cadastrePackCore.source?.nom || 'source cadastrale publiée', date: cadastrePackCore.date || today, url: cadastrePackCore.source?.url || null, echelle: cadastrePackCore.source?.echelle || 'centroïde de parcelle publié', chemin: `/atlas/referentiels/cadastre-outre-mer/${commune.code}.json` };
          }
        } catch { /* le détail lira la source ou écrira le blocage daté */ }
      }
      if (!coreResume) coreResume = { total: null, seuil, statut: 'en_cours', message: 'parcellaire en cours de lecture', echelle: 'commune' };
      const nowP = Date.now();
      cacheDims.parcellaire = { cle: DIM_KEY(commune.code, 'parcellaire'), luLe: new Date(nowP).toISOString(), ageMs: 0, ttlMs: CACHE_TTL_MS, frais: true, origine: 'calcul', date: today, etat: 'ecrit', ...(staleDims.has('parcellaire') ? { relecture: true } : {}) };
      pendingWrites.push(ecrireDimension(cacheR2, commune.code, 'parcellaire', { resume: coreResume, complet: false }, nowP, today));
    }
    if (!payload.prechauffage) enregistrerDemande(cacheR2, commune, today).catch(() => {});
    const premierEcranMs = Date.now() - startedAt;
    const coeur = {
      ok: true, commune: communeAffichee, couverture, parcelles: coreResume, seuil,
      dimensions: CACHE_DIMENSIONS.map((d) => ({ id: d, etat: d === 'commune' ? 'ok' : 'en_cours', ...(d === 'commune' ? { cache: cacheDims.commune } : d === 'parcellaire' ? { cache: cacheDims.parcellaire, resume: coreResume } : {}) })),
      cacheDimensions: { commune: cacheDims.commune, parcellaire: cacheDims.parcellaire },
      premierEcranMs, heure: new Date().toISOString(), cacheVersion: CACHE_VERSION, ttlMs: CACHE_TTL_MS,
    };
    event('coeur', coeur);
    dimOk('commune', { commune: communeAffichee, couverture, cache: cacheDims.commune });
    event('dimension', { id: 'parcellaire', etat: 'en_cours', resume: coreResume, cache: cacheDims.parcellaire, message: 'synthèse précalculée affichée ; détail cadastral en cours', ecouleMs: Date.now() - startedAt });
    let detail = null, cache = 'absent';
    // 2. Détail complet : lecture des dimensions en cache (chacune avec sa date de lecture et son âge).
    const dimsRestantes = ['zonage', 'ppr', 'monuments', 'sites', 'verdicts'];
    const lectures = Object.fromEntries(await Promise.all(dimsRestantes.map(async (d) => [d, await lireDimension(cacheR2, commune.code, d, Date.now(), d === 'verdicts' ? ((v) => !!v && v.detail?.commune?.code === commune.code) : ((v) => !!v && typeof v === 'object'))])));
    for (const d of dimsRestantes) if (!lectures[d].ok && lectures[d].expiree) { staleDims.add(d); cacheDims[d] = infoCache(lectures[d].info, Date.now(), { relecture: true }); }
    if (catCommune.ok && catParc.ok && catParc.value?.complet && dimsRestantes.every((d) => lectures[d].ok) && !staleDims.size) {
      const v = (d) => lectures[d].value;
      cacheDims.zonage = infoCache(lectures.zonage.info);
      cacheDims.ppr = infoCache(lectures.ppr.info);
      cacheDims.monuments = infoCache(lectures.monuments.info);
      cacheDims.sites = infoCache(lectures.sites.info);
      cacheDims.verdicts = infoCache(lectures.verdicts.info);
      detail = v('verdicts').detail;
      cache = 'R2 (lecture)';
      const pprCache = v('ppr').ppr || null;
      const pprLuCache = pprCache?.lu !== false && (pprCache != null || detail.ppr != null);
      dimEtat('ppr', pprLuCache ? 'ok' : 'bloque', { ppr: pprCache, source: detail.ppr?.source || pprCache?.source || null, date: detail.ppr?.date || pprCache?.date || null, raison: pprLuCache ? null : (detail.ppr?.raison || pprCache?.raison || 'PPR non publié'), cache: cacheDims.ppr });
      const monCache = v('monuments'); const srcMonCache = monCache.sources || []; const monOkCache = srcMonCache.length ? srcMonCache.some((x) => x.ok !== false && x.publie !== false) : detail.monuments != null;
      dimEtat('monuments', monOkCache ? 'ok' : 'bloque', { sources: srcMonCache, source: srcMonCache[0]?.nom || null, date: monCache.date || null, raison: monOkCache ? null : (srcMonCache[0]?.raison || 'source monuments absente'), cache: cacheDims.monuments });
      const siteCache = v('sites'); const srcSiteCache = siteCache.sources || []; const siteOkCache = siteCache.sites != null || (srcSiteCache.length > 0 && srcSiteCache.some((x) => x.ok !== false && x.publie !== false));
      dimEtat('sites', siteOkCache ? 'ok' : 'bloque', { sites: siteCache.sites || null, sources: srcSiteCache, source: srcSiteCache[0]?.nom || null, date: detail.sites?.date || siteCache.date || null, raison: siteOkCache ? null : (srcSiteCache[0]?.raison || 'source sites absente'), cache: cacheDims.sites });
      dimOk('zonage', { zones: v('zonage').zones || null, source: detail.zones?.source || null, date: detail.zones?.date || null, cache: cacheDims.zonage });
      dimOk('parcellaire', { parcelles: detail.parcelles, cache: cacheDims.parcellaire });
      dimOk('verdicts', { verdicts: detail.verdicts || {}, contraintes: (detail.contraintes || []).length, classement: detail.classement || [], changement: detail.changement || null, cache: cacheDims.verdicts });
    }
    if (!detail) {
      // 1. Agrégat précalculé : si le premier écran n'a pas déjà lu le pack officiel.
      if (!agregat && commune.dept) {
        if (!packOfficiel) {
          try {
            packOfficiel = await asset(`/atlas/referentiels/officiel/officiel-${commune.dept}.json`, `pack officiel ${commune.dept}`);
            agregat = packOfficiel?.constructibilite?.communes?.[commune.code] || null;
            agregatMeta = packOfficiel?.constructibilite?.meta || packOfficiel?.meta?.constructibilite || null;
          } catch (e) { blocages.push({ source: 'pack officiel', raison: `lecture impossible (${e.message})`, date: today }); }
        }
        if (!agregat) {
          try {
            const file = await asset(`/atlas/referentiels/constructibilite/agregat-${commune.dept}.json`, `agrégat constructibilité ${commune.dept}`);
            agregat = file?.communes?.[commune.code] || null;
            agregatMeta = file?.meta || agregatMeta;
          } catch (e) { blocages.push({ source: 'agrégat constructibilité', raison: `commune absente du pack et du fichier départemental (${e.message})`, date: today }); }
        }
      }
      const urls = { cadastre: CADASTRE(commune.code) };
      let parcelles = [], erreurCadastre = null, zones = null, monuments = null, sites = null, risques = null, ppr = null;
      // 1) PPR et inondation : lecture exclusive du pack de détail départemental (précalculé par tranches), repli pack PPR.
      let detailPack = null;
      if (commune.dept) {
        try { detailPack = await asset(`/atlas/referentiels/contraintes/detail-${commune.dept}.json`, `pack de détail ${commune.dept}`); } catch { detailPack = null; }
      }
      let pprPack = detailPack?.ppr || null, pprIndex = null, pprErr = null;
      if (!pprPack && commune.dept) {
        try { pprPack = await asset(`/atlas/referentiels/contraintes/ppr-${commune.dept}.json`, `pack PPR/inondation ${commune.dept}`); }
        catch (e) { pprErr = e; }
      }
      if (!pprPack?.ok) {
        try { pprIndex = await asset('/atlas/referentiels/contraintes/ppr-index.json', 'index des packs PPR'); } catch (e) { /* index absent : raison datée plus bas */ }
      }
      const nextPass = pprPack?.nextPass || pprIndex?.nextPass || null;
      if (pprPack?.ok) {
        const risquesSet = [...new Set((pprPack.features || []).map((f) => f.risque).filter(Boolean))];
        ppr = {
          lu: true, source: pprPack.source?.nom || 'Packs PPR précalculés (source Géorisques)', url: pprPack.source?.url || null,
          couche: (pprPack.layers || []).join(', '), couchesDecouvertes: pprPack.layers || [],
          features: pprPack.features || [], communes: new Set((pprPack.features || []).map((f) => f.codeCommune).filter(Boolean)).size,
          risques: risquesSet, date: pprPack.date || String(pprPack.fetchedAt || today).slice(0, 10), recupereLe: pprPack.fetchedAt || null,
          note: `${pprPack.count ?? (pprPack.features || []).length} emprise(s) PPR/inondation du pack départemental ppr-${commune.dept}.json (récupérées le ${String(pprPack.fetchedAt || pprPack.date || '?').slice(0, 10)}${nextPass ? ` ; prochain passage ${nextPass}` : ''})`,
          nextPass, chemin: `/atlas/referentiels/contraintes/ppr-${commune.dept}.json`,
        };
        sourcesContraintes.push({ nom: ppr.source, ok: true, publie: true, date: ppr.date, chemin: `/atlas/referentiels/contraintes/ppr-${commune.dept}.json (${ppr.features.length} emprise(s) précalculées)` });
      } else {
        const why = pprPack ? `pack PPR du département ${commune.dept} en échec (${pprPack.raison || 'raison non écrite dans le pack'})` : `département ${commune.dept} absent du pack PPR précalculé`;
        const raison = `${why} ; prochain passage prévu le ${nextPass || 'date non planifiée'}`;
        ppr = { lu: false, source: 'Packs PPR précalculés (hors Worker, source Géorisques)', url: pprPack?.source?.url || pprIndex?.source?.url || null, features: [], raison, note: raison, nextPass, date: today, couche: null, couchesDecouvertes: [], chemin: `/atlas/referentiels/contraintes/ppr-${commune.dept}.json` };
        blocages.push({ source: 'PPR précalculé', raison, date: today, prochainPassage: nextPass, chemin: `/atlas/referentiels/contraintes/ppr-${commune.dept}.json` });
        sourcesContraintes.push({ nom: ppr.source, ok: false, publie: false, date: today, raison, chemin: `/atlas/referentiels/contraintes/ppr-${commune.dept}.json` });
      }
      // 2) Parcellaire : source publiée découverte pour le territoire (pack cadastre-outre-mer issu de la
      //    découverte ArcGIS/ODS), sinon tuiles WFS cadastrale avec cache R2 par tuile, puis archive communale.
      const wfsCfg = pprPack?.cadastreWfs || pprIndex?.cadastreWfs || null;
      if (ppr) {
        cacheDims.ppr = cacheDims.ppr || { cle: DIM_KEY(commune.code, 'ppr'), luLe: new Date().toISOString(), ageMs: 0, ttlMs: CACHE_TTL_MS, frais: true, origine: 'calcul', date: ppr.date || today, etat: 'ecrit', ...(staleDims.has('ppr') ? { relecture: true } : {}) };
        dimOk('ppr', { ppr: { lu: ppr.lu, source: ppr.source, date: ppr.date || today, features: (ppr.features || []).length, couches: ppr.couchesDecouvertes || [], note: ppr.note || ppr.raison || null, raison: ppr.raison || null }, source: ppr.source || null, date: ppr.date || today, cache: cacheDims.ppr });
      }
      let cadastrePack = cadastrePackCore || null;
      if (!cadastrePack) {
        try { cadastrePack = await asset(`/atlas/referentiels/cadastre-outre-mer/${commune.code}.json`, `cadastre publié ${commune.code}`); }
        catch (e) { if (!String(e.message || '').includes('404')) journal.push({ libelle: 'cadastre publié (pack alternatif)', ok: false, raison: String(e.message || e).slice(0, 120) }); }
      }
      if (cadastrePack && Array.isArray(cadastrePack.parcelles)) {
        for (const row of cadastrePack.parcelles) {
          if (!Array.isArray(row) || row.length < 4) continue;
          const [id, contenance, lat, lon, section, numero] = row;
          const la = Number(lat), lo = Number(lon), surf = Number(contenance);
          if (!Number.isFinite(la) || !Number.isFinite(lo) || !Number.isFinite(surf)) continue;
          const d = Math.max(0.00005, Math.sqrt(Math.max(0, surf)) / 2 / 111000);
          parcelles.push({ id: String(id), section: section || null, numero: numero || null, contenance: Math.round(surf), lat: la, lon: lo, bbox: [lo - d, la - d, lo + d, la + d] });
        }
        journal.push({ libelle: `cadastre publié ${commune.code} (source découverte)`, path: `/atlas/referentiels/cadastre-outre-mer/${commune.code}.json`, ok: true });
        if (cadastrePack.erreur) blocages.push({ source: 'cadastre', raison: `lecture partielle de la source publiée ${cadastrePack.source?.nom || ''} : ${String(cadastrePack.erreur).slice(0, 160)}`, date: today, url: cadastrePack.source?.url || null, chemin: `/atlas/referentiels/cadastre-outre-mer/${commune.code}.json` });
        else if (!parcelles.length) blocages.push({ source: 'cadastre', raison: `0 parcelle publiée par ${cadastrePack.source?.nom || 'la source'} pour ${commune.nom} (${commune.dept}) au ${cadastrePack.date || today}`, date: today, url: cadastrePack.source?.url || null, chemin: `/atlas/referentiels/cadastre-outre-mer/${commune.code}.json` });
        if (cadastrePack.tronque) blocages.push({ source: 'cadastre', raison: `lecture plafonnée à ${cadastrePack.parcelles.length} parcelles (limite de pagination de la source) — lecture non exhaustive, datée`, date: today, url: cadastrePack.source?.url || null });
      }
      if (!cadastrePack && wfsCfg && commune.lat != null && commune.lon != null) {
        // La source GeoPF refuse bbox + CQL_FILTER ensemble (HTTP 500 « mutually exclusive ») :
        // on lit la commune par CQL code_insee et on pagine par startIndex (page = tuile de cache R2).
        // Si la source expose un jour la section, la clé de page reste le cache par tuile.
        const totalEst = Number(agregat?.parcelles?.total || 0);
        const pagesMax = Math.max(1, Math.min(10, Math.ceil(totalEst / 5000) || 1));
        let tuilesOk = 0, tuilesKo = 0, page = 0, tronque = false;
        while (page < pagesMax && !tronque) {
          const key = `atlas-constructibilite/tuiles/${commune.code}/page-${page}.json`;
          let cached = null;
          if (cacheR2 && typeof cacheR2.get === 'function') { try { const obj = await cacheR2.get(key); if (obj) cached = JSON.parse(await obj.text()); } catch (e) { journal.push({ libelle: 'cache tuile', ok: false, raison: String(e.message || e) }); } }
          if (cached?.ok && cached.seuil === seuil && Array.isArray(cached.parcelles)) { parcelles.push(...cached.parcelles); tuilesOk++; if (!cached.tronque) break; page++; continue; }
          const url = `${wfsCfg.url}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAME=${encodeURIComponent(wfsCfg.couche)}&SRSNAME=EPSG:4326&outputFormat=application/json&COUNT=5000&startIndex=${page * 5000}&CQL_FILTER=${encodeURIComponent(`${wfsCfg.champCommune || 'code_insee'}='${commune.code}'${seuil > 0 ? ` AND contenance >= ${Math.floor(seuil)}` : ''}`)}`;
          let ok = false, lastErr = null;
          for (let essai = 1; essai <= 3; essai++) {
            if (used >= LIMIT) { lastErr = new Error('budget atteint'); break; }
            try {
              const res = await net(url, `cadastre WFS tuile page ${page} (essai ${essai})`, { timeoutMs: 60000, headers: { Accept: 'application/json' } });
              const j = await res.json();
              const feats = Array.isArray(j.features) ? j.features : [];
              const parsed = parseCadastre(j, seuil, commune.code);
              tronque = feats.length >= 5000;
              if (tronque) blocages.push({ source: 'cadastre WFS tuile', raison: `page ${page} plafonnée à 5 000 entités (lecture non exhaustive, datée) ; page suivante demandée`, date: today, tuile: key });
              if (cacheR2 && typeof cacheR2.put === 'function') { try { await cacheR2.put(key, JSON.stringify({ ok: true, fetchedAt: new Date().toISOString(), seuil, count: parsed.length, tronque, parcelles: parsed }), { httpMetadata: { contentType: 'application/json' } }); } catch (e) { journal.push({ libelle: 'cache tuile écriture', ok: false, raison: String(e.message || e) }); } }
              parcelles.push(...parsed); ok = true; tuilesOk++; break;
            } catch (e) { lastErr = e; if (e.code === 'BUDGET') break; await new Promise((r) => setTimeout(r, 250 * essai)); }
          }
          if (!ok) { tuilesKo++; blocages.push({ source: 'cadastre WFS tuile', raison: `tuile page ${page} non lue après 3 essais (${String(lastErr?.message || 'erreur').slice(0, 120)}) : entrée de cache manquante, nouvel essai au prochain appel`, date: today, tuile: key }); break; }
          // Une page incomplète (< 5 000 entités) est la dernière : inutile d'interroger les pages suivantes.
          // Évite les pages vides et la consommation du budget sur les communes à très gros parcellaire.
          if (!tronque) break;
          page++;
        }
        if (tuilesKo) blocages.push({ source: 'cadastre WFS', raison: `${tuilesKo} page(s) manquante(s) pour ${commune.code} — cache tuile incomplet, prochain appel réessaie`, date: today });
        if (!parcelles.length && tuilesOk === 0) erreurCadastre = `aucune page cadastre WFS lue (${tuilesKo} en échec)`;
      }
      if (!cadastrePack && !parcelles.length && used < LIMIT) {
        try {
          const res = await net(urls.cadastre, 'cadastre Etalab — archive communale (repli)', { timeoutMs: 90000, headers: { Accept: 'application/json, application/gzip, */*' } });
          const txt = await decompressGzip(await res.arrayBuffer());
          parcelles = parseCadastre(JSON.parse(txt), seuil, commune.code);
        } catch (e) { erreurCadastre = erreurCadastre || String(e.message || e); }
      }
      if (!cadastrePack && erreurCadastre && !parcelles.length) {
        let decouverte = '';
        try {
          const srcIdx = await asset('/atlas/referentiels/contraintes/sources-outre-mer.json', 'index des sources outre-mer testées');
          const rec = (srcIdx.cadastre || []).find((x) => String(x.dept) === String(commune.dept));
          if (rec) {
            const teste = (rec.urlsTestees || []).map((u) => `${u.libelle || 'requête'} ${u.url} → HTTP ${u.statut}${u.raison ? ` (${u.raison})` : ''}`).join(' ; ');
            decouverte = ` — découverte de service au ${today} : ${rec.raison || 'aucune couche publiée'}${teste ? ` ; URL testées : ${teste}` : ''}`;
          }
        } catch { /* index absent : la raison HTTP reste seule */ }
        blocages.push({ source: 'cadastre', raison: `${erreurCadastre.slice(0, 200)}${decouverte}`, date: today, url: urls.cadastre, chemin: wfsCfg ? `WFS ${wfsCfg.couche} par tuiles + cache R2, puis archive communale` : 'archive communale Etalab' });
      }
      // 3) Monuments et sites : packs départementaux uniquement.
      const [monRes, siteRes] = await Promise.allSettled([
        detailPack?.monuments ? Promise.resolve(detailPack.monuments) : (async () => commune.dept ? await asset(`/atlas/referentiels/contraintes/monuments-${commune.dept}.json`, `monuments historiques ${commune.dept}`) : null)(),
        detailPack?.sites ? Promise.resolve(detailPack.sites) : (async () => commune.dept ? await asset(`/atlas/referentiels/contraintes/sites-${commune.dept}.json`, `sites classés/inscrits ${commune.dept}`) : null)(),
      ]);
      {
        const lu = new Date().toISOString();
        const srcMon = sourcesContraintes.filter((x) => /Mérimée|monument|patrimoine/i.test(x.nom || ''));
        const srcSite = sourcesContraintes.filter((x) => /Sites/i.test(x.nom || ''));
        const blMon = blocages.filter((b) => /monument|patrimoine|Mérimée/i.test(String(b.source || '')));
        const blSite = blocages.filter((b) => /^sites/i.test(String(b.source || '')));
        cacheDims.monuments = cacheDims.monuments || { cle: DIM_KEY(commune.code, 'monuments'), luLe: lu, ageMs: 0, ttlMs: CACHE_TTL_MS, frais: true, origine: 'calcul', date: srcMon[0]?.date || today, etat: 'ecrit', ...(staleDims.has('monuments') ? { relecture: true } : {}) };
        cacheDims.sites = cacheDims.sites || { cle: DIM_KEY(commune.code, 'sites'), luLe: lu, ageMs: 0, ttlMs: CACHE_TTL_MS, frais: true, origine: 'calcul', date: sites?.readAt || today, etat: 'ecrit', ...(staleDims.has('sites') ? { relecture: true } : {}) };
        const monOk = !!(monRes.status === 'fulfilled' && monRes.value);
        const siteOk = !!(siteRes.status === 'fulfilled' && siteRes.value);
        etatDims.monuments = 'ok'; etatDims.sites = 'ok';
        event('dimension', { id: 'monuments', etat: monOk ? 'ok' : 'bloque', sources: srcMon, source: srcMon[0]?.nom || null, date: srcMon[0]?.date || today, raison: monOk ? null : (srcMon[0]?.raison || blMon[0]?.raison || 'source monuments absente'), cache: cacheDims.monuments, heure: lu, ecouleMs: Date.now() - startedAt });
        event('dimension', { id: 'sites', etat: siteOk ? 'ok' : 'bloque', sites: siteOk ? { total: (sites?.sites || []).length, perimetres: (sites?.sites || []).filter((x) => Array.isArray(x.rings) && x.rings.length).length, source: 'Sites classés et inscrits (ministère de la Transition écologique / data.gouv.fr)', date: sites?.readAt || today } : null, sources: srcSite, source: srcSite[0]?.nom || null, date: sites?.readAt || today, raison: siteOk ? null : (srcSite[0]?.raison || blSite[0]?.raison || 'source sites absente'), cache: cacheDims.sites, heure: lu, ecouleMs: Date.now() - startedAt });
      }
      // Zonage : emprise réelle des parcelles lues (ou centre du lieu), lecture WFS GPU comptée au budget.
      let bboxZones = null;
      if (parcelles.length) {
        let w = Infinity, s2 = Infinity, e2 = -Infinity, n2 = -Infinity;
        for (const p of parcelles) { const [x0, y0, x1, y1] = p.bbox; if (x0 < w) w = x0; if (x1 > e2) e2 = x1; if (y0 < s2) s2 = y0; if (y1 > n2) n2 = y1; }
        bboxZones = [w, s2, e2, n2];
      } else if (commune.lat != null && commune.lon != null) bboxZones = [commune.lon - 0.06, commune.lat - 0.05, commune.lon + 0.06, commune.lat + 0.05];
      if (agregat?.zones?.publie === true && agregat.zones.repartition) {
        // Zonage déjà précalculé dans le pack : aucun appel WFS GPU live.
        zones = { publie: true, precalcule: true, pack: true, source: 'Pack constructibilité précalculé (API Carto GPU / IGN)', url: agregat.zones.url || null, date: agregat.zones.date || agregatMeta?.date || today, zones: [], tronque: !!agregat.zones.tronque, repartitionPack: agregat.zones.repartition, parcellesAssigneesPack: agregat.zones.parcellesAssignees ?? null };
        journal.push({ libelle: 'zonage GPU (pack précalculé)', ok: true, path: `/atlas/referentiels/officiel/officiel-${commune.dept}.json` });
      } else if (used >= LIMIT) { journal.push({ libelle: 'WFS GPU zone_urba', ok: false, raison: 'budget atteint' }); zones = { publie: false, raison: 'budget de sous-requêtes atteint avant la lecture du zonage', zones: [], url: null, date: today }; }
      else {
        used += 1;
        try { zones = await fetchZones(bboxZones, fetchImpl); journal.push({ libelle: 'WFS GPU zone_urba', url: zones.url, ok: true }); }
        catch (e) { journal.push({ libelle: 'WFS GPU zone_urba', url: `${WFS_GPU}?TYPENAME=wfs_du:zone_urba`, ok: false, raison: String(e.message || e) }); zones = { publie: false, raison: `WFS GPU zone_urba : ${String(e.message || e).slice(0, 160)}`, zones: [], url: `${WFS_GPU}?TYPENAME=wfs_du:zone_urba&bbox=emprise communale`, date: today }; }
      }
      let srcOutreMer = null;
      try { srcOutreMer = await asset('/atlas/referentiels/contraintes/sources-outre-mer.json', 'index des sources outre-mer testées'); } catch { srcOutreMer = null; }
      const recMon = (srcOutreMer?.monuments || []).find((x) => String(x.dept) === String(commune.dept));
      const recSite = (srcOutreMer?.sites?.records || []).find((x) => String(x.dept) === String(commune.dept));
      const detailTeste = (rec) => (rec?.urlsTestees || []).map((u) => `${u.libelle || 'requête'} ${u.url} → HTTP ${u.statut}${u.ok === false && u.raison ? ` (${u.raison})` : u.raison ? ` (${u.raison})` : ''}`).join(' ; ');
      if (monRes.status === 'fulfilled' && monRes.value) {
        monuments = monRes.value;
        const nomMon = monRes.value.source || 'Base Mérimée (POP, ministère de la Culture)';
        sourcesContraintes.push({ nom: nomMon, ok: true, publie: true, date: monRes.value.readAt || monRes.value.writtenAt || today, chemin: `/atlas/referentiels/contraintes/monuments-${commune.dept}.json` });
        if (monRes.value.couverture) blocages.push({ source: 'monuments historiques — couverture', raison: `${monRes.value.source} : couverture ${monRes.value.couverture} (${monRes.value.points?.length ?? 0} point(s) publié(s), source lue le ${monRes.value.readAt || today})`, date: today, url: monRes.value.url || null, chemin: `/atlas/referentiels/contraintes/monuments-${commune.dept}.json` });
      } else {
        const detail = recMon ? ` — source publiée absente au ${today} : ${recMon.raison || 'aucun jeu publié'}${detailTeste(recMon) ? ` ; URL testées : ${detailTeste(recMon)}` : ''}` : '';
        const raisonMon = `référentiel monuments départemental absent ou illisible pour ${commune.dept} (${String(monRes.reason?.message || 'absent').slice(0, 120)}) — aucun monument publié pour ce territoire à la date du ${today}${detail}`;
        blocages.push({ source: 'monuments historiques', raison: raisonMon, date: today });
        sourcesContraintes.push({ nom: recMon ? `Inventaire du patrimoine publié par la collectivité (${recMon.nom})` : 'Base Mérimée (POP, ministère de la Culture)', ok: false, publie: false, date: today, raison: raisonMon, chemin: `/atlas/referentiels/contraintes/monuments-${commune.dept}.json` });
      }
      if (siteRes.status === 'fulfilled' && siteRes.value) {
        sites = siteRes.value;
        sourcesContraintes.push({ nom: sites.source || 'Sites classés et inscrits (ministère de la Transition écologique)', ok: true, publie: true, date: sites.readAt || today, chemin: `/atlas/referentiels/contraintes/sites-${commune.dept}.json` });
      } else {
        const detail = recSite ? ` — source publiée absente ou en échec au ${today} : ${recSite.raison || 'aucun périmètre publié'}${detailTeste(recSite) ? ` ; URL testées : ${detailTeste(recSite)}` : ''}` : '';
        const absent404 = String(siteRes.reason?.message || '').includes('404');
        const raisonSite = absent404
          ? `aucun périmètre « sites classés ou inscrits » publié ou exploitable pour le département ${commune.dept} au ${today} (HTTP 404 sur contraintes/sites-${commune.dept}.json)${detail}`
          : `référentiel sites départemental absent ou illisible pour ${commune.dept} (${String(siteRes.reason?.message || 'absent').slice(0, 120)}) — aucun site publié pour ce territoire à la date du ${today}${detail}`;
        blocages.push({ source: 'sites classés/inscrits', raison: raisonSite, date: today });
        sourcesContraintes.push({ nom: recSite?.source?.nom || 'Sites classés et inscrits (ministère de la Transition écologique)', ok: false, publie: false, date: today, raison: raisonSite, chemin: `/atlas/referentiels/contraintes/sites-${commune.dept}.json` });
      }
      // GASPAR n'est plus appelé par le Worker (aucun appel Géorisques à la demande) : la liste communale reste absente et datée.

      const parcellesStats = parcelles.length ? statsParcelles(parcelles, seuil) : null;
      if (parcelles.length) {
        let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
        for (const p of parcelles) { const [w, s, e, n] = p.bbox; if (w < minLon) minLon = w; if (e > maxLon) maxLon = e; if (s < minLat) minLat = s; if (n > maxLat) maxLat = n; }
        parcellesStats.bbox = [minLon, minLat, maxLon, maxLat];
      }
      // Zonage : rattachement des parcelles aux polygones publiés.
      let zonesOut = null;
      const zonePoly = zones?.zones || [];
      const repartition = { U: { parcelles: 0, surfaceM2: 0 }, AU: { parcelles: 0, surfaceM2: 0 }, A: { parcelles: 0, surfaceM2: 0 }, N: { parcelles: 0, surfaceM2: 0 }, autre: { parcelles: 0, surfaceM2: 0 } };
      if (zones?.publie && zones.precalcule) {
        for (const k of Object.keys(repartition)) { repartition[k] = { parcelles: Number(zones.repartitionPack?.[k]?.parcelles || 0), surfaceM2: Number(zones.repartitionPack?.[k]?.surfaceM2 || 0) }; }
        zonesOut = { publie: true, precalcule: true, source: zones.source, url: zones.url, date: zones.date || today, tronque: !!zones.tronque, zonesCount: zones.repartitionPack ? Object.keys(zones.repartitionPack).length : null, parcellesAssignees: Number(zones.parcellesAssigneesPack || 0), repartition, echelle: 'zone de règlement GPU (agrégat précalculé dans le pack)' };
      } else if (zones?.publie) {
        for (const p of parcelles) {
          const z = zoneDe([p.lon, p.lat], zonePoly);
          p.zone = z?.libelle || null; p.zoneType = z?.type || null; p.zoneTypezone = z?.typezone || null; p.zoneLibelleLong = z?.libelleLong || null;
          const k = p.zoneType || 'autre'; repartition[k].parcelles += 1; repartition[k].surfaceM2 += p.contenance || 0;
        }
        zonesOut = { publie: true, source: 'API Carto GPU (IGN) — WFS wfs_du:zone_urba', url: zones.url, date: zones.date || today, tronque: !!zones.tronque, zonesCount: zones.zones.length, parcellesAssignees: parcelles.filter((p) => p.zone).length, repartition, echelle: 'zone de règlement GPU (polygones publiés)' };
      } else {
        zonesOut = { publie: false, raison: zones?.raison || 'aucun polygone zone_urba retourné par le GPU dans l’emprise communale', url: zones?.url || null, date: zones?.date || today, parcellesAssignees: 0, repartition, repli: 'aucun PLU/GPU publié pour cette commune : la réponse reste parcellaire (cadastre) et le dit ; le PLU intercommunal/GPU n’est utilisé que s’il est publié au GPU.' };
      }
      // Contraintes : monuments (abords 500 m), sites (polygone), risques communaux (GASPAR).
      const seuilCandidats = parcelles.filter((p) => p.contenance != null && p.contenance >= seuil);
      const mhPoints = monuments?.points || [];
      const siteList = sites?.sites || [];
      // Préconversion unique [lat,lon] → [lon,lat] + bbox des sites : évite de refaire 50 000 sommets par parcelle.
      const sitePolygones = siteList.filter((s) => Array.isArray(s.rings) && s.rings.length).map((s) => {
        const ringsLonLat = s.rings.map((ring) => { const ll = ring.map(([la, lo]) => [lo, la]); if (ll.length) ll.push(ll[0]); return ll; }).filter((r) => r.length >= 4);
        let w = Infinity, so = Infinity, e = -Infinity, n = -Infinity;
        for (const r of ringsLonLat) for (const [x, y] of r) { if (x < w) w = x; if (x > e) e = x; if (y < so) so = y; if (y > n) n = y; }
        const centre = ringsLonLat[0] ? [ringsLonLat[0].reduce((n, q) => n + q[0], 0) / ringsLonLat[0].length, ringsLonLat[0].reduce((n, q) => n + q[1], 0) / ringsLonLat[0].length] : [null, null];
        return { ...s, ringsLonLat, bbox: [w, so, e, n], lat: r2(centre[1]), lon: r2(centre[0]) };
      }).filter((s) => s.ringsLonLat.length && Number.isFinite(s.bbox[0]));
      // Index spatial des monuments (cellules 0,01° ≈ 1 km) : évite O(parcelles × monuments) sur les communes lourdes.
      const mhGrid = new Map();
      for (const m of mhPoints) {
        const la = Number(m[0]), lo = Number(m[1]);
        if (!Number.isFinite(la) || !Number.isFinite(lo)) continue;
        const k = `${Math.floor(la * 100)}:${Math.floor(lo * 100)}`;
        if (!mhGrid.has(k)) mhGrid.set(k, []);
        mhGrid.get(k).push(m);
      }
      const computeConstraints = (p) => {
        const out = [];
        if (mhPoints.length && Number.isFinite(p.lat) && Number.isFinite(p.lon)) {
          let nearest = null;
          const gy = Math.floor(p.lat * 100), gx = Math.floor(p.lon * 100);
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            const cell = mhGrid.get(`${gy + dy}:${gx + dx}`);
            if (!cell) continue;
            for (const m of cell) {
              const d = haversine({ lat: p.lat, lon: p.lon }, { lat: Number(m[0]), lon: Number(m[1]) });
              if (!nearest || d < nearest.km) nearest = { km: d, lat: Number(m[0]), lon: Number(m[1]), label: m[2] };
            }
          }
          if (nearest && nearest.km <= 0.5) out.push({ type: 'monument_abords', libelle: nearest.label, distanceM: Math.round(nearest.km * 1000), lat: r2(nearest.lat), lon: r2(nearest.lon), rayonM: 500, source: 'Base Mérimée (POP, ministère de la Culture)', date: monuments?.writtenAt || '2026-12-15', chemin: `/atlas/referentiels/contraintes/monuments-${commune.dept}.json (rayon 500 m, distance ${Math.round(nearest.km * 1000)} m)`, geometrie: false, bloquant: true });
        }
        for (const s of sitePolygones) {
          const [sw, ss, se, sn] = s.bbox;
          if (p.lon < sw || p.lon > se || p.lat < ss || p.lat > sn) continue;
          const inside = s.ringsLonLat.some((ring) => pointInRing([p.lon, p.lat], ring));
          if (inside) out.push({ type: 'site_classe_inscrit', libelle: s.libelle, code: s.code, protection: s.protection, date: s.date, lat: s.lat, lon: s.lon, source: 'Sites classés et inscrits (ministère de la Transition écologique / data.gouv.fr)', url: s.url || null, dataset: s.source || null, chemin: `/atlas/referentiels/contraintes/sites-${commune.dept}.json (polygone du site, centroïde de parcelle)`, geometrie: true, bloquant: true });
        }
        for (const f of ppr?.features || []) {
          if (!f.bbox || !f.geometry) continue;
          const [w2, s2, e2, n2] = f.bbox;
          if (p.lon < w2 || p.lon > e2 || p.lat < s2 || p.lat > n2) continue;
          if (!pointInPolygon([p.lon, p.lat], f.geometry)) continue;
          out.push({ type: f.type, libelle: f.libelle, code: f.code, date: f.date, lat: r2((f.bbox[1] + f.bbox[3]) / 2), lon: r2((f.bbox[0] + f.bbox[2]) / 2), source: f.source, url: f.url, chemin: f.chemin, geometrie: true, bloquant: f.bloquant !== false });
        }
        return out;
      };
      for (const p of seuilCandidats) p.contraintes = computeConstraints(p);
      // Classement avant : zone U/AU prioritaire puis surface ; après : hors contraintes excluantes.
      const score = (p) => (p.contenance || 0) + (p.zoneType === 'U' ? 1e9 : p.zoneType === 'AU' ? 5e8 : 0);
      const avant = [...seuilCandidats].sort((a, b) => score(b) - score(a) || String(a.id).localeCompare(String(b.id)));
      const eligibles = avant.filter((p) => !(p.contraintes || []).length && (!zonesOut.publie || zonesOut.precalcule || p.zoneType === 'U' || p.zoneType === 'AU'));
      const exclus = avant.filter((p) => (p.contraintes || []).length);
      const gap = (n) => (Math.abs(n) >= 1e9 ? 'U' : Math.abs(n) >= 5e8 ? 'AU' : 'hors U/AU');
      const sourcesCompletes = !!(monRes.status === 'fulfilled' && monRes.value && siteRes.status === 'fulfilled' && siteRes.value && ppr?.lu);
      const verdictDe = (p) => {
        const cs = p.contraintes || [];
        if (cs.some((c) => c.bloquant !== false)) return { statut: 'bloquee', libelle: 'bloquée', raison: cs.filter((c) => c.bloquant !== false).map((c) => `${c.type} : ${c.libelle} — ${c.source} — ${c.date || '?'} — ${c.chemin || ''}`).join(' ; '), sources: cs.map((c) => ({ type: c.type, source: c.source, date: c.date || null, chemin: c.chemin || null, geometrie: !!c.geometrie })) };
        if (cs.length) return { statut: 'constructible_sous_conditions', libelle: 'constructible sous conditions', raison: cs.map((c) => `${c.type} : ${c.libelle} — ${c.source} — ${c.date || '?'} — ${c.chemin || ''}`).join(' ; '), sources: cs.map((c) => ({ type: c.type, source: c.source, date: c.date || null, chemin: c.chemin || null, geometrie: !!c.geometrie })) };
        if (!sourcesCompletes) return { statut: 'contraintes_non_publiees', libelle: 'contraintes non publiées', raison: 'aucune contrainte trouvée, mais au moins une source de contraintes n’est pas publiée ou lisible (monuments, sites classés/inscrits ou PPR) : jamais « libre » par défaut', sources: [{ source: 'sources de contraintes', date: today, chemin: null, geometrie: false }] };
        return { statut: 'constructible', libelle: 'constructible', raison: 'aucune contrainte dans les sources publiées lues (monuments, sites, PPR)', sources: [] };
      };
      const packCand = (p) => ({
        id: p.id, section: p.section, numero: p.numero, contenance: p.contenance,
        lat: r2(p.lat), lon: r2(p.lon), surface: p.contenance, zone: p.zone || p.zoneType || null, zoneType: p.zoneType || null, zoneLibelleLong: p.zoneLibelleLong || null,
        contraintes: (p.contraintes || []).map((c) => ({ type: c.type, libelle: c.libelle, distanceM: c.distanceM ?? null, source: c.source, date: c.date || null, chemin: c.chemin || null, geometrie: !!c.geometrie, bloquant: c.bloquant !== false, url: c.url || null })),
        exclue: (p.contraintes || []).length > 0,
        verdict: verdictDe(p),
        polygone: p.geometry ? (p.geometry.type === 'Polygon' ? p.geometry.coordinates[0] : p.geometry.coordinates?.[0]?.[0]) : null,
      });
      const classementAvant = avant.slice(0, 8).map(packCand);
      const classement = eligibles.slice(0, 8).map(packCand);
      const verdicts = classementAvant.length ? { [classementAvant[0].id]: classementAvant[0].verdict?.statut || null } : {};
      const changement = exclus.length && avant.length && (avant[0].contraintes || []).length ? {
        avant: packCand(avant[0]),
        raison: avant[0].contraintes.map((c) => `${c.type}${c.libelle ? ` : ${c.libelle}` : ''}${c.distanceM != null ? ` (${c.distanceM} m, rayon ${c.rayonM || 500} m)` : ''} — ${c.source} — ${c.date || '?'}`).join(' ; '),
        apres: eligibles[0] ? packCand(eligibles[0]) : null,
        scoreAvant: gap(score(avant[0])), rangApres: eligibles.length,
      } : null;
      // Contraintes agrégées pour la carte et le texte.
      const agg = new Map();
      for (const p of seuilCandidats) for (const c of p.contraintes || []) {
        const key = signatureConstraint(c);
        if (!agg.has(key)) agg.set(key, { ...c, parcelles: [] });
        agg.get(key).parcelles.push(p.id);
      }
      const contraintes = [...agg.values()];
      const risquesDetail = [];
      const parcellesBase = parcelles.length ? parcellesStats : (agregat?.parcelles || parcellesStats);
      detail = {
        ok: true, commune: { code: commune.code, nom: commune.nom, dept: commune.dept, lat: r2(commune.lat), lon: r2(commune.lon), population: commune.population ?? null },
        date: today, seuil,
        parcelles: parcellesBase ? { ...parcellesBase, source: cadastrePack ? (cadastrePack.source?.nom || 'source cadastrale publiée') : (parcellesBase.source || 'Etalab / DGFiP — cadastre, archive communale des parcelles'), url: cadastrePack ? (cadastrePack.source?.url || null) : (parcellesBase.url || urls.cadastre), date: cadastrePack ? (cadastrePack.date || today) : (parcellesBase.date || today), echelle: cadastrePack ? (cadastrePack.source?.echelle || 'centroïde de parcelle publié') : (parcellesBase.echelle || 'parcelle cadastrale'), chemin: cadastrePack ? `/atlas/referentiels/cadastre-outre-mer/${commune.code}.json` : parcelles.length ? 'archive communale Etalab lue et décompressée dans l’invocation' : 'agrégat précalculé', ...(erreurCadastre ? { error: erreurCadastre } : {}) } : { total: 0, error: erreurCadastre || 'aucune parcelle', url: urls.cadastre, date: today, seuil },
        zones: zonesOut,
        ppr: ppr ? { lu: ppr.lu, source: ppr.source, url: ppr.url, couche: ppr.couche, couchesDecouvertes: ppr.couchesDecouvertes || [], features: (ppr.features || []).length, communes: ppr.communes || 0, risques: ppr.risques || [], note: ppr.note || ppr.raison || null, raison: ppr.raison || null, date: ppr.date || today, recupereLe: ppr.recupereLe || null, nextPass: ppr.nextPass || null, chemin: ppr.chemin || null } : null,
        contraintes, contraintesCommune: risquesDetail, sourcesContraintes,
        sites: sites ? { source: 'Sites classés et inscrits (ministère de la Transition écologique / data.gouv.fr)', date: sites.readAt || today, total: siteList.length, perimetres: sitePolygones.length, echantillon: siteList.slice(0, 25).map((s) => ({ nom: s.libelle || s.code || 'site', code: s.code || null, date: s.date || sites.readAt || today, sourceUrl: s.url || null, dataset: s.source || null, protection: s.protection || null, perimetre: Array.isArray(s.rings) && s.rings.length > 0, sommets: (s.rings || []).reduce((n, r) => n + r.length, 0) })) } : null,
        classementAvant, classement, verdicts, exclus: exclus.slice(0, 8).map(packCand), changement,
        polygones: {
          zones: zones?.publie ? zonePoly.slice(0, 80).map((z) => ({ libelle: z.libelle, type: z.type, typezone: z.typezone, geometry: z.geometry })) : [],
          parcelles: avant.slice(0, 8).map(packCand),
        },
        detailComplet: parcelles.length > 0, parcellesLues: parcelles.length,
        blocages,
      };
      const nowShard = Date.now(); const luShard = new Date(nowShard).toISOString();
      const mkMeta = (dim, date) => ({ cle: DIM_KEY(commune.code, dim), luLe: luShard, ageMs: 0, ttlMs: CACHE_TTL_MS, frais: true, origine: 'calcul', date, etat: 'ecrit', ...(staleDims.has(dim) ? { relecture: true } : {}) });
      const srcMon = sourcesContraintes.filter((x) => /Mérimée|monument|patrimoine/i.test(x.nom || ''));
      const srcSite = sourcesContraintes.filter((x) => /Sites/i.test(x.nom || ''));
      const blMon = blocages.filter((b) => /monument|patrimoine|Mérimée/i.test(String(b.source || '')));
      const blSite = blocages.filter((b) => /^sites/i.test(String(b.source || '')));
      cacheDims.commune = mkMeta('commune', couverture?.date || today);
      cacheDims.parcellaire = mkMeta('parcellaire', detail.parcelles?.date || today);
      cacheDims.zonage = mkMeta('zonage', detail.zones?.date || today);
      cacheDims.ppr = mkMeta('ppr', detail.ppr?.date || today);
      cacheDims.monuments = mkMeta('monuments', srcMon[0]?.date || today);
      cacheDims.sites = mkMeta('sites', detail.sites?.date || today);
      cacheDims.verdicts = mkMeta('verdicts', today);
      const shards = [
        ['commune', { commune: detail.commune, couverture }, couverture?.date || today],
        ['parcellaire', { resume: detail.parcelles, complet: true, detailComplet: detail.detailComplet, parcellesLues: detail.parcellesLues }, detail.parcelles?.date || today],
        ['zonage', { zones: detail.zones }, detail.zones?.date || today],
        ['ppr', { ppr: detail.ppr }, detail.ppr?.date || today],
        ['monuments', { sources: srcMon, blocages: blMon, date: srcMon[0]?.date || today }, srcMon[0]?.date || today],
        ['sites', { sites: detail.sites, sources: srcSite, blocages: blSite, date: detail.sites?.date || today }, detail.sites?.date || today],
        ['verdicts', { detail }, today],
      ];
      if (cacheR2 && typeof cacheR2.put === 'function') {
        const metas = await Promise.all(shards.map(async ([dim, val, dt]) => { const m = await ecrireDimension(cacheR2, commune.code, dim, val, nowShard, dt); return [dim, { ...m, ...(staleDims.has(dim) ? { relecture: true } : {}) }]; }));
        for (const [dim, meta] of metas) cacheDims[dim] = meta;
        cache = 'R2 (écriture)';
      } else cache = 'absent (liaison R2 AI_SESSIONS non liée)';
      dimOk('parcellaire', { parcelles: detail.parcelles, cache: cacheDims.parcellaire });
      dimOk('zonage', { zones: detail.zones, source: detail.zones?.source || null, date: detail.zones?.date || null, cache: cacheDims.zonage });
      dimOk('verdicts', { verdicts: detail.verdicts || {}, contraintes: (detail.contraintes || []).length, classement: detail.classement || [], changement: detail.changement || null, cache: cacheDims.verdicts });
    }
    const out = { ...detail, cache, sousRequetes: used, comptes: { plafond: LIMIT, utilises: used, journal }, ms: Date.now() - t0 };
    if (!out.sites && commune.dept) {
      try {
        const sp = await asset(`/atlas/referentiels/contraintes/sites-${commune.dept}.json`, `sites classés/inscrits ${commune.dept}`);
        const sl = sp?.sites || [];
        const perims = sl.filter((x) => Array.isArray(x.rings) && x.rings.length).length;
        out.sites = { source: 'Sites classés et inscrits (ministère de la Transition écologique / data.gouv.fr)', date: sp?.readAt || today, total: sl.length, perimetres: perims, echantillon: sl.slice(0, 25).map((x) => ({ nom: x.libelle || x.code || 'site', code: x.code || null, date: x.date || sp?.readAt || today, sourceUrl: x.url || null, dataset: x.source || null, protection: x.protection || null, perimetre: Array.isArray(x.rings) && x.rings.length > 0, sommets: (x.rings || []).reduce((n, r) => n + r.length, 0) })) };
        out.sousRequetes = used; out.comptes = { plafond: LIMIT, utilises: used, journal };
      } catch { /* le pack sites absent reste un blocage daté déjà écrit */ }
    }
    out.texte = buildText(out);
    out.film = [
      { etape: 'agrégat précalculé', fait: 'parcellaire lu dans le pack officiel', echelle: 'commune / parcelle' },
      { etape: 'détail parcellaire', fait: `${fmtInt(out.parcelles?.total || 0)} parcelle(s), ${fmtInt(out.parcelles?.auDessusSeuil || 0)} au-dessus de ${fmtInt(out.seuil)} m²`, cache },
      { etape: 'zonage', fait: out.zones?.publie ? `zonage publié, ${fmtInt(out.zones.parcellesAssignees)} parcelle(s) rattachée(s)` : `zonage non publié (${out.zones?.raison || '?'})` },
      { etape: 'contraintes', fait: `${out.contraintes?.length || 0} contrainte(s) parcellaire(s), ${out.contraintesCommune?.length || 0} risque(s) communal(aux)` },
      { etape: 'décision', fait: out.changement ? `la meilleure parcelle ${out.changement.avant.id} est exclue ; repli sur ${out.changement.apres?.id || 'aucune'}` : `meilleure parcelle ${out.classement?.[0]?.id || 'aucune'}` },
    ];
    out.indicateurs = [
      ...(out.classementAvant || []).slice(0, 4).map((c) => ({ type: 'parcelle_candidate', lat: c.lat, lon: c.lon, label: `Parcelle ${c.id} — ${fmtInt(c.contenance)} m²${c.exclue ? ' (exclue)' : ''}`, exclusive: c.exclue, zone: c.zone })),
      ...(out.contraintes || []).map((c) => ({ type: c.type, lat: c.lat ?? out.commune.lat, lon: c.lon ?? out.commune.lon, label: c.libelle, rayonM: c.rayonM || null, source: c.source, date: c.date || null, parcelles: c.parcelles || [] })),
      ...(out.contraintesCommune || []).slice(0, 4).map((r) => ({ type: 'risque_commune', lat: r.lat, lon: r.lon, label: r.libelle, source: r.source, date: r.date })),
    ];
    out.cacheDimensions = cacheDims;
    out.cacheTtlMs = CACHE_TTL_MS;
    out.cacheVersion = CACHE_VERSION;
    out.premierEcranMs = premierEcranMs;
    out.totalMs = Date.now() - startedAt;
    out.mesure = { premierEcranMs, totalMs: out.totalMs, heure: new Date().toISOString(), cacheVersion: CACHE_VERSION, ttlMs: CACHE_TTL_MS, cache };
    etatDims.budget = 'ok';
    event('dimension', { id: 'budget', etat: 'ok', sousRequetes: out.sousRequetes, plafond: out.comptes?.plafond || LIMIT, cache: null, heure: new Date().toISOString(), ecouleMs: Date.now() - startedAt });
    if (pendingWrites.length) await Promise.allSettled(pendingWrites);
    return out;
  } catch (error) {
    const raison = String(error?.message || error).slice(0, 180);
    for (const [id, etat] of Object.entries(etatDims)) if (etat === 'en_cours') event('dimension', { id, etat: 'erreur', raison, date: today, heure: new Date().toISOString(), ecouleMs: Date.now() - startedAt });
    event('erreur', { raison, date: today, heure: new Date().toISOString() });
    return { ok: false, texte: `## Constructibilité parcellaire — indisponible\nLa passe n’a pas pu s’exécuter (${raison}) : aucun chiffre inventé.`, sousRequetes: used, comptes: { plafond: LIMIT, utilises: used, journal }, date: today, echecs: [raison], premierEcranMs: typeof premierEcranMs === 'number' ? premierEcranMs : null };
  }
}

// Dimension statique pour le contexte décisif : zéro sous-requête réseau, lecture du pack officiel.
export function dimensionConstructibilite(pack, code) {
  const c = pack?.constructibilite?.communes?.[String(code || '')] || null;
  const meta = pack?.constructibilite?.meta || pack?.meta?.constructibilite || null;
  if (!c) return null;
  const p = c.parcelles || null, z = c.zones || null;
  if (!p && !z) return null;
  const rep = z?.repartition || null;
  return {
    dimension: 'constructibilite', ok: !!(p?.total || z?.publie),
    resume: [
      p?.total ? `${fmtInt(p.total)} parcelles, médiane ${fmtInt(p.medianeM2)} m², max ${fmtInt(p.maxM2)} m², ${fmtInt(p.auDessusSeuil)} ≥ ${fmtInt(p.seuil)} m²` : 'parcellaire absent',
      z?.publie ? `zonage publié U ${fmtInt(rep?.U?.parcelles || 0)} / AU ${fmtInt(rep?.AU?.parcelles || 0)} / A ${fmtInt(rep?.A?.parcelles || 0)} / N ${fmtInt(rep?.N?.parcelles || 0)}` : `zonage non publié (${z?.raison || 'non précalculé'})`,
    ].join(' ; '),
    parcelles: p ? { total: p.total, medianeM2: p.medianeM2, maxM2: p.maxM2, auDessusSeuil: p.auDessusSeuil, seuil: p.seuil, source: p.source || null, date: p.date || null, url: p.url || null, echelle: 'parcelle cadastrale (précalcul hors requête)' } : null,
    zones: z ? { publie: z.publie, raison: z.raison || null, repartition: rep, parcellesAssignees: z.parcellesAssignees ?? null, source: z.source || null, date: z.date || null, url: z.url || null, echelle: 'zone de règlement GPU' } : null,
    source: meta?.source || 'Etalab cadastre + API Carto GPU (IGN)', date: meta?.date || p?.date || null,
  };
}
