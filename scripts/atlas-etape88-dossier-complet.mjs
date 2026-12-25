// Étape 88 — dossier instantané : 100 communes tirées au hasard, mêmes graine et échantillon,
// cache froid puis cache chaud. Mesure séparément le premier écran utile (événement `coeur`) et le
// dossier complet (événement `final`). Aucune commune, aucun code INSEE, aucun département, aucune
// liste de métiers en dur. Tirage reproductible Fisher-Yates + mulberry32.
import { writeFileSync, mkdirSync } from 'node:fs';

const args = process.argv.slice(2);
const arg = (nom, def) => { const i = args.indexOf(`--${nom}`); return i >= 0 && args[i + 1] ? args[i + 1] : def; };
const BASE = String(arg('base', process.env.ATLAS_BASE || 'https://sextant-application-wgbp6l.freebuff.site')).replace(/\/+$/, '');
const COUNT = Math.max(1, Number(arg('count', 100)));
const SEED = Number(arg('seed', 0)) >>> 0;
if (!SEED) throw new Error('--seed obligatoire (graine écrite et rejouable)');
const DELAY_MS = Math.max(0, Math.min(5000, Number(arg('delay-ms', 600))));
const RETRIES = Math.max(1, Math.min(3, Number(arg('retries', 2))));
const PASSES = String(arg('passes', 'froid,chaud')).split(',').map((s) => s.trim().toLowerCase()).filter((s) => ['froid', 'chaud'].includes(s));
const OUT_PREFIX = arg('out-prefix', 'captures/e88-dossier-complet');
const QUESTION = "Implanter un entrepôt logistique de 3 000 m² au moins";
const SEUIL = 3000;
const nowIso = () => new Date().toISOString();
const r2 = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n) * 100) / 100 : null);
const percentile = (valeurs, p) => { const a = [...valeurs].filter(Number.isFinite).sort((x, y) => x - y); if (!a.length) return null; const k = Math.ceil((p / 100) * a.length) - 1; return a[Math.max(0, Math.min(a.length - 1, k))]; };
const stats = (vals) => { const a = vals.filter(Number.isFinite); if (!a.length) return { n: 0, min: null, p50: null, p95: null, max: null, moyenne: null }; return { n: a.length, min: Math.min(...a), p50: percentile(a, 50), p95: percentile(a, 95), max: Math.max(...a), moyenne: r2(a.reduce((s, v) => s + v, 0) / a.length) }; };

function mulberry32(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rand = mulberry32(SEED);
const fisherYates = (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

async function chargerCommunes() {
  const res = await fetch('https://geo.api.gouv.fr/communes?fields=code,nom,centre,codeDepartement,population&format=json', { headers: { 'User-Agent': 'ATLAS/1.0 (test 100 communes étape 88)' }, signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`geo.api.gouv.fr HTTP ${res.status}`);
  const out = [];
  for (const c of await res.json()) {
    const lat = Number(c.centre?.coordinates?.[1]), lon = Number(c.centre?.coordinates?.[0]);
    const dept = String(c.codeDepartement || '').toUpperCase();
    if (dept && Number.isFinite(lat) && Number.isFinite(lon)) out.push({ code: String(c.code), nom: c.nom || '', dept, population: Number(c.population) || 0, lat, lon });
  }
  return out;
}

function classerCause(e, status, corps) {
  if (e) {
    const t = String(e.message || e);
    if (e.name === 'AbortError' || e.name === 'TimeoutError' || /timeout|aborted|délai/i.test(t)) return { code: 'timeout_requete', libelle: `délai dépassé côté client (${t.slice(0, 120)})` };
    if (/fetch failed|ECONN|ENOTFOUND|socket|network|terminated/i.test(t)) return { code: 'reseau', libelle: `échec réseau ou flux interrompu (${t.slice(0, 120)})` };
    if (/flux SSE terminé sans événement final/i.test(t)) return { code: 'flux_incomplet', libelle: 'flux SSE fermé sans événement final (connexion coupée avant la fin)' };
    if (/erreur du flux SSE/i.test(t)) return { code: 'erreur_flux', libelle: t.slice(0, 160) };
    return { code: 'erreur_client', libelle: t.slice(0, 160) };
  }
  if (status === 429) return { code: 'debit_limite_429', libelle: 'HTTP 429 — débit limité' };
  if (status === 502 || status === 503 || status === 504) return { code: `service_indisponible_${status}`, libelle: `HTTP ${status} — service amont indisponible ou lent${corps ? ` : ${String(corps).slice(0, 140)}` : ''}` };
  if (status === 500) return { code: 'erreur_serveur_500', libelle: `HTTP 500 — erreur serveur${corps ? ` : ${String(corps).slice(0, 140)}` : ''}` };
  if (status >= 400) return { code: `http_${status}`, libelle: `HTTP ${status}${corps ? ` : ${String(corps).slice(0, 140)}` : ''}` };
  if (!status) return { code: 'flux_incomplet', libelle: 'flux SSE terminé sans dossier final' };
  return null;
}

async function lireFlux(response, onEvent) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary = buffer.indexOf('\n\n');
    while (boundary >= 0) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      let eventName = 'message';
      const dataLines = [];
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) eventName = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
      }
      if (dataLines.length) { try { onEvent(eventName, JSON.parse(dataLines.join('\n')), Date.now()); } catch { /* trame incomplète */ } }
      boundary = buffer.indexOf('\n\n');
    }
  }
}

function nbvalDe(cb, c) {
  const pprLu = Boolean(cb.ppr?.lu);
  const verdicts = (cb.classementAvant || []).map((x) => x.verdict?.statut).filter(Boolean);
  const dims = {
    commune: cb.commune?.code === c.code && cb.commune?.lat != null && cb.commune?.lon != null,
    parcellaire: Number.isFinite(Number(cb.parcelles?.total)),
    zonage: typeof cb.zones?.publie === 'boolean',
    ppr: pprLu && typeof cb.ppr?.couchesDecouvertes?.length === 'number',
    monuments: (cb.sourcesContraintes || []).some((s) => /Mérimée|monument|patrimoine/i.test(s.nom || '') && !!s.date && (s.publie !== false || s.ok === true)),
    sites: (cb.sourcesContraintes || []).some((s) => /sites/i.test(s.nom || '') && !!s.date && (s.publie !== false || s.ok === true)),
    verdicts: verdicts.length > 0 && verdicts.every((v) => ['constructible', 'constructible_sous_conditions', 'bloquee', 'contraintes_non_publiees'].includes(v)),
    budget: Number.isFinite(Number(cb.sousRequetes)) && Number(cb.sousRequetes) <= Number(cb.comptes?.plafond || 10),
  };
  return { dims, nbval: Object.values(dims).filter(Boolean).length };
}

async function tester(c, idx, passe) {
  const froid = passe === 'froid';
  const t0 = Date.now(); const heure = nowIso();
  const dossier = { bestCode: c.code, rows: [{ code: c.code, nom: c.nom, dept: c.dept, population: c.population, centre: { lat: c.lat, lon: c.lon } }] };
  let status = 0, erreur = null, exception = null, essais = 0, corps = null;
  let firstEventMs = null, coeurMs = null, totalMs = null, finalData = null, coeurData = null, erreurEvent = null;
  const eventsDims = {};
  let okFinal = false;
  for (let essai = 0; essai < RETRIES; essai++) {
    essais += 1; status = 0; erreur = null; exception = null; corps = null; finalData = null; coeurData = null; coeurMs = null; totalMs = null; firstEventMs = null; erreurEvent = null;
    try {
      const res = await fetch(`${BASE}/api/ai/constructibilite`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', Connection: 'close' },
        body: JSON.stringify({ question: QUESTION, dossier, seuil: SEUIL, effacerCache: froid, stream: true }),
        signal: AbortSignal.timeout(120000),
      });
      status = res.status;
      if (!res.ok) { corps = (await res.text()).slice(0, 300); }
      else {
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('text/event-stream')) { corps = (await res.text()).slice(0, 300); status = 0; throw new Error('réponse non SSE'); }
        await lireFlux(res, (ev, data, now) => {
          if (firstEventMs == null) firstEventMs = now - t0;
          if (ev === 'coeur' && coeurMs == null) { coeurMs = now - t0; coeurData = data; }
          if (ev === 'dimension' && data?.id) {
            if (!eventsDims[data.id] && ['ok', 'bloque', 'erreur'].includes(data.etat)) eventsDims[data.id] = now - t0;
          }
          if (ev === 'final') { totalMs = now - t0; finalData = data; }
          if ((ev === 'erreur' || ev === 'error') && !erreurEvent) erreurEvent = data;
        });
        if (!finalData) throw new Error(erreurEvent ? `erreur du flux SSE : ${String(erreurEvent.raison || erreurEvent.error || JSON.stringify(erreurEvent)).slice(0, 180)}` : 'flux SSE terminé sans événement final');
        if (finalData.ok === false) corps = String(finalData.texte || finalData.error || 'ok=false').slice(0, 300);
      }
    } catch (e) { exception = e; }
    const cause = classerCause(exception, status, corps);
    const ok = status === 200 && !cause && finalData?.ok !== false;
    if (ok) { okFinal = true; erreur = null; break; }
    erreur = cause?.libelle || 'échec inconnu';
    // Réessaie une fois les coupures/erreurs transitoires (réseau, 429/5xx, flux fermé avant final) ;
    // une erreur métier explicite (ok=false) reste un échec visible et n'est pas masquée.
    const transitoire = Boolean(exception) || [429, 500, 502, 503, 504].includes(status);
    if (!transitoire) break;
    if (essai + 1 < RETRIES) await new Promise((r) => setTimeout(r, 1200 * (essai + 1)));
  }
  let cause = classerCause(exception, status, corps);
  if (!cause && erreurEvent && !okFinal) cause = { code: 'erreur_flux', libelle: `erreur du flux SSE : ${String(erreurEvent.raison || erreurEvent.error || JSON.stringify(erreurEvent)).slice(0, 180)}` };
  const ok = okFinal;
  const cb = finalData || {};
  const { dims, nbval } = ok ? nbvalDe(cb, c) : { dims: Object.fromEntries(['commune', 'parcellaire', 'zonage', 'ppr', 'monuments', 'sites', 'verdicts', 'budget'].map((d) => [d, false])), nbval: 0 };
  const cacheDims = cb.cacheDimensions || coeurData?.cacheDimensions || {};
  const cacheResume = Object.fromEntries(Object.entries(cacheDims).map(([k, v]) => [k, v ? { origine: v.origine, luLe: v.luLe, ageMs: v.ageMs, ttlMs: v.ttlMs, frais: v.frais, relecture: !!v.relecture, cle: v.cle } : null]));
  const budget = Number(cb.sousRequetes ?? cb.comptes?.utilises ?? NaN);
  const coeurComplet = Boolean(coeurData?.commune?.nom && coeurData?.commune?.code === c.code && coeurData?.commune?.population != null && Number.isFinite(Number(coeurData?.commune?.lat)) && Number.isFinite(Number(coeurData?.commune?.lon)) && Number.isFinite(Number(coeurData?.parcelles?.total)) && coeurData?.couverture?.ligne);
  if (DELAY_MS) await new Promise((r) => setTimeout(r, DELAY_MS));
  return {
    idx: idx + 1, passe, code: c.code, nom: c.nom, dept: c.dept, population: c.population, heure,
    ok, statusHttp: status, essais, cause, erreur, corpsErreur: corps, erreurFlux: erreurEvent || null, msPremierEvenement: firstEventMs, msPremierEcran: coeurMs, msTotal: totalMs,
    premierEcran: coeurData ? { commune: coeurData.commune, parcelles: coeurData.parcelles ? { total: coeurData.parcelles.total, auDessusSeuil: coeurData.parcelles.auDessusSeuil, source: coeurData.parcelles.source || null, date: coeurData.parcelles.date || null } : null, couverture: coeurData.couverture?.ligne || null, dimensions: coeurData.dimensions || null, premierEcranMs: coeurData.premierEcranMs ?? null } : null,
    coeurComplet, dimensionsRecuesMs: eventsDims, nbval, dims,
    parcelles: cb.parcelles ? { total: cb.parcelles.total, auDessusSeuil: cb.parcelles.auDessusSeuil, source: cb.parcelles.source || null, error: cb.parcelles.error || null } : null,
    ppr: cb.ppr ? { lu: cb.ppr.lu, features: cb.ppr.features ?? 0, couchesDecouvertes: (cb.ppr.couchesDecouvertes || []).length, date: cb.ppr.date || null, source: cb.ppr.source || null, raison: cb.ppr.raison || null } : null,
    sourcesContraintes: (cb.sourcesContraintes || []).map((s) => ({ nom: s.nom, ok: s.ok, publie: s.publie, date: s.date || null, raison: s.raison ? String(s.raison).slice(0, 220) : null })),
    contraintes: Array.isArray(cb.contraintes) ? cb.contraintes.length : 0,
    verdicts: (cb.classementAvant || []).map((x) => x.verdict?.statut).filter(Boolean),
    budget: Number.isFinite(budget) ? budget : null, plafond: cb.comptes?.plafond ?? 10,
    cache: cb.cache || null, cacheDimensions: cacheResume,
    blocages: (cb.blocages || []).map((b) => ({ source: b.source || null, raison: String(b.raison || '').slice(0, 300), date: b.date || null, url: b.url || null })),
    premierEcranMsServeur: cb.premierEcranMs ?? null, totalMsServeur: cb.totalMs ?? null,
    etapes: cb.etapes || null, repliVerdicts: cb.repliVerdicts || null, repli: !!cb.repli,
  };
}

const toutes = await chargerCommunes();
const echantillon = fisherYates(toutes).slice(0, Math.min(COUNT, toutes.length));
const DIMS = ['commune', 'parcellaire', 'zonage', 'ppr', 'monuments', 'sites', 'verdicts', 'budget'];

let couverture = null;
try { const r = await fetch(`${BASE}/atlas/referentiels/couverture.json`, { headers: { Accept: 'application/json', 'User-Agent': 'ATLAS/1.0 (étape 88)' }, signal: AbortSignal.timeout(30000) }); if (r.ok) couverture = await r.json(); } catch { /* signalé */ }
const codesEchantillon = new Set(echantillon.map((c) => c.code));
const unitesNonCouvertes = {};
for (const dim of DIMS) {
  const d = couverture?.dimensions?.[dim] || {};
  unitesNonCouvertes[dim] = (d.nonCouverts || []).filter((x) => codesEchantillon.has(String(x.code))).map((x) => ({
    code: String(x.code), unite: x.unite || x['unité'] || x.nom || String(x.code), territoire: x.territoire,
    statut: x.statut || null, urlTestee: x.urlTestee || null, codeHttp: x.codeHttp ?? null, reponseServeur: x.reponseServeur || null, raison: x.raison || null, date: x.date || couverture?.date || null,
  }));
}

mkdirSync(OUT_PREFIX.replace(/\/[^/]+$/, ''), { recursive: true });
const synthese = { etape: 88, graine: SEED, date: nowIso(), base: BASE, echantillonCodes: echantillon.map((c) => c.code), population: toutes.length, methodeTirage: `geo.api.gouv.fr (${toutes.length} communes publiées avec centre) ; Fisher-Yates + mulberry32 (graine ${SEED})`, passes: {} };
for (const passe of PASSES) {
  const resultats = new Array(echantillon.length);
  let next = 0;
  async function worker() { while (true) { const i = next++; if (i >= echantillon.length) break; resultats[i] = await tester(echantillon[i], i, passe); } }
  await Promise.all([worker()]);
  const nbvalParDimension = Object.fromEntries(DIMS.map((d) => [d, resultats.filter((r) => r.dims[d]).length]));
  const echecs = resultats.filter((r) => !r.ok);
  const causesEchec = {};
  for (const r of echecs) { const k = r.cause?.code || 'inconnu'; if (!causesEchec[k]) causesEchec[k] = { code: k, libelle: r.cause?.libelle || null, nb: 0, communes: [] }; causesEchec[k].nb += 1; causesEchec[k].communes.push(`${r.nom} (${r.code})`); }
  const budgets = resultats.map((r) => r.budget).filter(Number.isFinite);
  const latPremier = stats(resultats.map((r) => r.msPremierEcran));
  const latTotal = stats(resultats.map((r) => r.msTotal));
  const ETAPES_CLES = ['invalidationMs', 'coeurPrepaMs', 'premierEcranMs', 'dimsCacheMs', 'packMs', 'ecrituresMs', 'zonesReseauMs', 'totalMs'];
  const statsEtapes = Object.fromEntries(ETAPES_CLES.map((k) => [k, stats(resultats.map((r) => r.etapes?.[k]))]));
  const statsDims = Object.fromEntries(DIMS.map((d) => [d, stats(resultats.map((r) => r.dimensionsRecuesMs?.[d]))]));
  const statsAssets = {};
  for (const key of ['pack dossier', 'index packs dossier', 'agrégat constructibilité', 'index contraintes', 'pack de détail', 'cadastre WFS', 'couverture publiée']) {
    const vals = [];
    for (const r of resultats) for (const [k, v] of Object.entries(r.etapes?.assetsMs || {})) if (k.includes(key)) vals.push(Number(v));
    if (vals.length) statsAssets[key] = stats(vals);
  }
  for (const key of ['cadastre WFS', 'cadastre Etalab', 'WFS GPU']) {
    const vals = [];
    for (const r of resultats) for (const [k, v] of Object.entries(r.etapes?.reseauMs || {})) if (k.includes(key)) vals.push(Number(v));
    if (vals.length) statsAssets[key] = stats(vals);
  }
  const cacheStats = {};
  for (const r of resultats) for (const [d, info] of Object.entries(r.cacheDimensions || {})) {
    if (!info) continue;
    if (!cacheStats[d]) cacheStats[d] = { R2: 0, calcul: 0, autres: 0, frais: 0, perimes: 0, relecture: 0, agesMs: [] };
    if (info.origine === 'R2') cacheStats[d].R2 += 1; else if (String(info.origine || '').startsWith('calcul')) cacheStats[d].calcul += 1; else cacheStats[d].autres += 1;
    if (info.frais) cacheStats[d].frais += 1; else cacheStats[d].perimes += 1;
    if (info.relecture) cacheStats[d].relecture += 1;
    if (Number.isFinite(info.ageMs)) cacheStats[d].agesMs.push(info.ageMs);
  }
  for (const v of Object.values(cacheStats)) { v.ageMs = stats(v.agesMs); delete v.agesMs; }
  const ciblePremier = passe === 'froid' ? 1500 : 1000;
  const cibleTotalP95 = passe === 'froid' ? 1500 : 900;
  const cibleTotalMax = passe === 'froid' ? 2000 : null;
  const objectif = { cibleMs: ciblePremier, p95PremierEcranMs: latPremier.p95, cibleTotalP95Ms: cibleTotalP95, p95TotalMs: latTotal.p95, cibleTotalMaxMs: cibleTotalMax, maxTotalMs: latTotal.max, atteint: latPremier.p95 != null && latPremier.p95 < ciblePremier && latTotal.p95 != null && latTotal.p95 < cibleTotalP95 && (cibleTotalMax == null || latTotal.max < cibleTotalMax) };
  const resume = {
    etape: 88, passe, date: nowIso(), base: BASE, route: '/api/ai/constructibilite (SSE)', graine: SEED, effacerCache: passe === 'froid', concurrence: 1, delaiMs: DELAY_MS, retries: RETRIES, communesTirees: resultats.length,
    echantillonCodes: echantillon.map((c) => c.code), population: toutes.length, methodeTirage: synthese.methodeTirage,
    latencesParEtapeMs: statsEtapes, latencesParDimensionMs: statsDims, assetsEtReseauMs: statsAssets, replisDates: resultats.filter((r) => r.repli).length,
    latences: {
      premierEvenementMs: stats(resultats.map((r) => r.msPremierEvenement)),
      premierEcranMs: { ...latPremier, definition: 'requête → événement SSE coeur (commune, code, population, position, couverture, synthèse parcellaire)' },
      totalMs: { ...latTotal, definition: 'requête → événement SSE final (dossier complet 8 dimensions)' },
    },
    objectif, premiersEcransComplets: resultats.filter((r) => r.coeurComplet).length, premiersEcransSansCoeur: resultats.filter((r) => r.msPremierEcran == null).length,
    nbvalParDimension, nbvalMoyen: r2(resultats.reduce((s, r) => s + r.nbval, 0) / resultats.length),
    nbvalDistribution: Object.fromEntries(Array.from({ length: 9 }, (_, i) => [i, resultats.filter((r) => r.nbval === i).length])),
    echecsRequete: echecs.length,
    echecsDetail: echecs.map((r) => ({ commune: r.nom, code: r.code, dept: r.dept, statusHttp: r.statusHttp, essais: r.essais, cause: r.cause, erreur: r.erreur, corpsErreur: r.corpsErreur, heure: r.heure, msPremierEcran: r.msPremierEcran, msTotal: r.msTotal })),
    causesEchec: Object.values(causesEchec),
    budget: { max: budgets.length ? Math.max(...budgets) : null, moyenne: budgets.length ? r2(budgets.reduce((a, b) => a + b, 0) / budgets.length) : null, plafond: 10, depassements: resultats.filter((r) => r.budget != null && r.budget > Number(r.plafond || 10)).length },
    cacheParDimension: cacheStats,
    cacheDimensionsOrigine: Object.fromEntries(DIMS.map((d) => [d, { R2: cacheStats[d]?.R2 ?? 0, calcul: cacheStats[d]?.calcul ?? 0 }])),
    cacheTtlMs: 24 * 60 * 60 * 1000,
    unitesNonCouvertes,
    couverture: couverture ? { url: `${BASE}/atlas/referentiels/couverture.json`, date: couverture.date || null, unitesNonCouvertesDansEchantillon: Object.fromEntries(DIMS.map((d) => [d, unitesNonCouvertes[d].length])) } : { url: `${BASE}/atlas/referentiels/couverture.json`, date: null, erreur: 'couverture.json indisponible' },
    petitesCommunes: resultats.filter((r) => r.population > 0 && r.population < 500).length,
    communesOutreMer: resultats.filter((r) => String(r.dept).length === 3).length,
  };
  const doc = { resume, resultats };
  const fJson = `${OUT_PREFIX}-${passe}.json`; const fMd = `${OUT_PREFIX}-${passe}.md`;
  writeFileSync(fJson, JSON.stringify(doc, null, 1));
  const L = [
    `# Étape 88 — dossier instantané, passe ${passe} (${resultats.length} communes, graine ${SEED})`, '',
    `- **Date UTC** : ${resume.date} — **base** : ${BASE} — **route** : ${resume.route}`,
    `- **Tirage** : ${resume.methodeTirage} — échantillon : ${resume.communesTirees} communes (${resume.petitesCommunes} < 500 hab., ${resume.communesOutreMer} outre-mer)`,
    `- **Réglages** : concurrence 1, cache ${passe === 'froid' ? 'effacé avant chaque commune' : 'conservé (chaud)'}, délai ${DELAY_MS} ms, retries ${RETRIES}`,
    `- **Premier écran utile (coeur)** : p50 ${latPremier.p50} ms · p95 ${latPremier.p95} ms · min ${latPremier.min} ms · max ${latPremier.max} ms · moyenne ${latPremier.moyenne} ms — objectif < ${objectif.cibleMs} ms au p95 : ${objectif.atteint ? 'ATTEINT' : 'NON ATTEINT'}`,
    `- **Dossier complet (final)** : p50 ${latTotal.p50} ms · p95 ${latTotal.p95} ms · min ${latTotal.min} ms · max ${latTotal.max} ms · moyenne ${latTotal.moyenne} ms — objectif p95 < ${cibleTotalP95} ms${cibleTotalMax ? ` et max < ${cibleTotalMax} ms` : ''} : ${latTotal.p95 != null && latTotal.p95 < cibleTotalP95 && (cibleTotalMax == null || latTotal.max < cibleTotalMax) ? 'ATTEINT' : 'NON ATTEINT'}`,
    '', '| Étape (serveur) | p50 ms | p95 ms | max ms |', '|---|---:|---:|---:|', ...ETAPES_CLES.map((k) => `| ${k} | ${statsEtapes[k].p50 ?? '—'} | ${statsEtapes[k].p95 ?? '—'} | ${statsEtapes[k].max ?? '—'} |`),
    '', '| Dimension (arrivée SSE) | p50 ms | p95 ms | max ms |', '|---|---:|---:|---:|', ...DIMS.map((d) => `| ${d} | ${statsDims[d].p50 ?? '—'} | ${statsDims[d].p95 ?? '—'} | ${statsDims[d].max ?? '—'} |`),
    `- **Échecs de requête** : ${resume.echecsRequete} / ${resultats.length} — **dépassements de budget** : ${resume.budget.depassements}`,
    `- **Budget** : max ${resume.budget.max}/10, moyenne ${resume.budget.moyenne}/10`,
    `- **Premiers écrans complets** : ${resume.premiersEcransComplets}/${resultats.length} (commune, code, population, position, couverture, synthèse parcelles) — sans coeur : ${resume.premiersEcransSansCoeur}`,
    `- **nbval par dimension** : ${DIMS.map((d) => `${d} ${nbvalParDimension[d]}/${resultats.length}`).join(' · ')} — moyenne ${resume.nbvalMoyen}/8`,
    `- **Cache par dimension** : ${DIMS.map((d) => `${d} R2 ${cacheStats[d]?.R2 ?? 0}/calcul ${cacheStats[d]?.calcul ?? 0}/relecture ${cacheStats[d]?.relecture ?? 0}`).join(' · ')}`,
    '', '| # | code | commune | dept | pop | coeur ms | total ms | nbval | budget | cache | échec / cause |', '|---|---|---|---|---|---|---|---|---|---|---|',
  ];
  for (const r of resultats) L.push(`| ${r.idx} | ${r.code} | ${r.nom} | ${r.dept} | ${r.population} | ${r.msPremierEcran ?? '—'} | ${r.msTotal ?? '—'} | ${r.nbval}/8 | ${r.budget ?? '?'}/${r.plafond} | ${r.cache || '—'} | ${r.ok ? '—' : `${r.cause?.code || 'échec'} : ${r.erreur || ''}`} |`);
  if (echecs.length) L.push('', '## Échecs et causes', ...Object.values(causesEchec).map((c) => `- **${c.code}** (${c.nb}) : ${c.libelle} — ${c.communes.join(', ')}`));
  L.push('', "## Unités manquantes de l'échantillon (statut daté de couverture.json)", '');
  for (const dim of DIMS) {
    const arr = unitesNonCouvertes[dim];
    if (!arr.length) { L.push(`- **${dim}** : aucune unité non couverte dans l'échantillon.`); continue; }
    L.push(`- **${dim}** : ${arr.length} unité(s) — ` + arr.map((x) => `${x.unite} (${x.code}) [${x.statut} le ${x.date} · HTTP ${x.codeHttp} · ${x.raison}]`).join(' ; '));
  }
  writeFileSync(fMd, L.join('\n') + '\n');
  synthese.passes[passe] = { date: resume.date, objectif, latences: resume.latences, latencesParEtapeMs: statsEtapes, latencesParDimensionMs: statsDims, assetsEtReseauMs: statsAssets, replisDates: resume.replisDates, nbvalParDimension, nbvalMoyen: resume.nbvalMoyen, echecsRequete: resume.echecsRequete, budget: resume.budget, cacheDimensionsOrigine: resume.cacheDimensionsOrigine };
  console.log(JSON.stringify(resume, null, 2));
}
writeFileSync(`${OUT_PREFIX}-synthese.json`, JSON.stringify(synthese, null, 1));
