// Étape 77 — test de couverture France entière : 100 communes tirées au hasard (métropole + Outre-mer),
// appel réel POSÉ sur la route prod /api/ai/contexte-decisif, nbval par dimension, échecs par source avec code HTTP.
// Tirage reproductible (graine), aucune commune ni aucun résultat codé en dur.
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';

const args = process.argv.slice(2);
const arg = (nom, def) => { const i = args.indexOf(`--${nom}`); return i >= 0 && args[i + 1] ? args[i + 1] : def; };
const BASE = String(arg('base', process.env.ATLAS_BASE || 'https://sextant-application-wgbp6l.freebuff.site')).replace(/\/+$/, '');
const COUNT = Math.max(1, Number(arg('count', 100)));
const EXTRA_OM = Math.max(0, Number(arg('outre-mer-extra', 0)));
const ETAPE = Number(arg('etape', 78));
const SEED = Number(arg('seed', 20261224)) >>> 0;
const CONCURRENCY = Math.max(1, Math.min(8, Number(arg('concurrency', 4))));
const COMPARE = arg('compare', 'captures/e77-100-communes.json');
const OUT_JSON = arg('out', 'captures/e78-100-communes.json');
const OUT_MD = arg('md', OUT_JSON.replace(/\.json$/, '.md'));
const QUESTIONS = ['Ouvrir un commerce ?', 'Implanter un service de santé ?', 'Ouvrir un tiers-lieu ?'];

function mulberry32(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rand = mulberry32(SEED);
const shuffle = (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const isOutreMer = (dept) => !/^(0[1-9]|[1-8]\d|9[0-5]|2[AB])$/.test(String(dept || '').toUpperCase());
const nowIso = () => new Date().toISOString();

async function chargerCommunes() {
  const url = 'https://geo.api.gouv.fr/communes?fields=code,nom,centre,codeDepartement,population&format=json';
  const res = await fetch(url, { headers: { 'User-Agent': 'ATLAS/1.0 (test 100 communes étape 77)' } });
  if (!res.ok) throw new Error(`geo.api.gouv.fr HTTP ${res.status}`);
  const list = await res.json();
  const out = [];
  for (const c of list) {
    const lat = Number(c.centre?.coordinates?.[1]), lon = Number(c.centre?.coordinates?.[0]);
    const dept = String(c.codeDepartement || '').toUpperCase();
    if (!dept || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    out.push({ code: String(c.code), nom: c.nom || '', dept, lat, lon, pop: Number(c.population) || null });
  }
  return { url, total: out.length, list: out };
}

async function appelCommune(c, idx) {
  const t0 = Date.now();
  const dossier = {
    scenario: idx % 2 ? 'commerce' : 'sante', bestCode: c.code, dept: c.dept, nom: c.nom,
    rows: [{ code: c.code, dept: c.dept, nom: c.nom, pop: c.pop, commune: { code: c.code, nom: c.nom, centre: { lat: c.lat, lon: c.lon }, population: c.pop } }],
    equipe: { actualites: { articles: [] } },
  };
  const question = QUESTIONS[idx % QUESTIONS.length];
  const corps = JSON.stringify({ question, dossier, graine: SEED + idx });
  let status = 0, json = null, err = null, tentatives = 0;
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let essai = 1; essai <= 6; essai++) {
    tentatives = essai; status = 0; json = null; err = null;
    try {
      const res = await fetch(`${BASE}/api/ai/contexte-decisif`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: corps, signal: AbortSignal.timeout(90000) });
      status = res.status;
      const txt = await res.text();
      if ([429, 502, 503, 504].includes(status) && essai < 6) { await pause(5000 * essai); continue; }
      try { json = JSON.parse(txt); } catch { err = `JSON invalide (${txt.slice(0, 80)})`; }
      break;
    } catch (e) {
      err = String(e.message || e);
      if (essai < 6) { await pause(5000 * essai); continue; }
    }
  }
  const ms = Date.now() - t0;
  const ctx = json?.contexte || null;
  const dims = ctx ? [...(ctx.dimensions || []), ...(ctx.eauDimension ? [ctx.eauDimension] : []), ...(ctx.projectionsDimension ? [ctx.projectionsDimension] : [])] : [];
  const nbval = {}, statuts = {};
  for (const d of dims) { nbval[d.id] = Array.isArray(d.faits) ? d.faits.length : 0; statuts[d.id] = d.statut; }
  const sources = (ctx?.comptes?.parSource || []).map((s) => ({ source: s.source, appels: s.appels, echecs: s.echecs || [], ms: s.ms, agents: s.agents || [] }));
  const manques = Object.fromEntries(dims.map((d) => [d.id, { manque: d.manque || null, sourceCherchee: d.sourceCherchee || [] }]));
  const fallbackRevenu = ctx?.iris?.fallback ? { echelle: ctx.iris.fallback.echelle, libelle: ctx.iris.fallback.libelle, revenuMedian: ctx.iris.commune?.revenuMedian ?? null } : null;
  return {
    code: c.code, nom: c.nom, dept: c.dept, outreMer: isOutreMer(c.dept), question, lat: c.lat, lon: c.lon, pop: c.pop,
    ok: Boolean(json?.ok), httpStatus: status, tentatives, ms, erreur: err || (json && !json.ok ? (json.echecs || [json.texte?.slice(0, 160)]) : null),
    sousRequetes: ctx?.sousRequetes ?? json?.sousRequetes ?? null, plafond: ctx?.comptes?.plafond ?? 10,
    nbval, statuts, manques, fallbackRevenu, couverture: ctx?.couverture || null, sources,
    simulation: json?.scenariosMasse ? { n: json.scenariosMasse.n, mediane: json.scenariosMasse.mediane, tempsMs: json.scenariosMasse.tempsMs, graine: json.scenariosMasse.graine } : null,
    blocages: ctx?.blocages || [],
  };
}

async function pool(items, n, fn) {
  const out = new Array(items.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (true) { const i = next++; if (i >= items.length) break; out[i] = await fn(items[i], i); }
  }));
  return out;
}

const t0 = Date.now();
const communes = await chargerCommunes();
const metro = shuffle(communes.list.filter((c) => !isOutreMer(c.dept)));
const om = shuffle(communes.list.filter((c) => isOutreMer(c.dept)));
const wantOm = COUNT >= 20 ? Math.max(1, Math.round(COUNT * 0.15)) : Math.max(1, Math.min(om.length, Math.round(COUNT * 0.15)));
const wantMetro = Math.min(metro.length, COUNT - Math.min(wantOm, Math.max(0, COUNT - 1)));
const tirage = [...metro.slice(0, wantMetro), ...om.slice(0, Math.min(wantOm, COUNT - wantMetro))];
if (tirage.length < COUNT) { const rest = shuffle(communes.list).filter((c) => !tirage.some((x) => x.code === c.code)); tirage.push(...rest.slice(0, COUNT - tirage.length)); }
const echantillon = tirage.slice(0, COUNT);
const extraOm = EXTRA_OM > 0 ? shuffle(om.filter((c) => !echantillon.some((x) => x.code === c.code))).slice(0, EXTRA_OM) : [];
const listeAppels = [...echantillon.map((c) => ({ ...c, _extraOm: false })), ...extraOm.map((c) => ({ ...c, _extraOm: true }))];
const debutAppels = Date.now();
const resultats = await pool(listeAppels, CONCURRENCY, async (c, i) => ({ ...(await appelCommune(c, i)), extraOm: c._extraOm }));
const dureeRequetesMs = Date.now() - debutAppels;

const echecsParSource = new Map();
for (const r of resultats) for (const s of r.sources) for (const e of s.echecs) {
  const code = String(e || 'INCONNU');
  const key = `${s.source}||${code}`;
  const cur = echecsParSource.get(key) || { source: s.source, code, communes: 0, exemples: [] };
  cur.communes += 1; if (cur.exemples.length < 3) cur.exemples.push(`${r.nom} (${r.dept})`);
  echecsParSource.set(key, cur);
}
const echecsRequete = resultats.filter((r) => !r.ok).map((r) => ({ code: r.code, nom: r.nom, dept: r.dept, httpStatus: r.httpStatus, erreur: r.erreur }));
const dimIds = [...new Set(resultats.flatMap((r) => Object.keys(r.nbval)))];
const parDimension = {};
for (const id of dimIds) {
  const vals = resultats.map((r) => r.nbval[id] ?? 0);
  const avec = vals.filter((v) => v > 0).length;
  parDimension[id] = { nbvalTotal: vals.reduce((s, v) => s + v, 0), nbvalMedian: vals.sort((a, b) => a - b)[Math.floor(vals.length / 2)] ?? 0, communesAvecValeur: avec, communesSansValeur: resultats.length - avec };
}
const baseCent = resultats.filter((r) => !r.extraOm);
const parDimensionBase = {};
for (const id of dimIds) {
  const vals = baseCent.map((r) => r.nbval[id] ?? 0);
  const avec = vals.filter((v) => v > 0).length;
  parDimensionBase[id] = { nbvalTotal: vals.reduce((s, v) => s + v, 0), nbvalMedian: vals.sort((a, b) => a - b)[Math.floor(vals.length / 2)] ?? 0, communesAvecValeur: avec, communesSansValeur: baseCent.length - avec };
}
let comparaison = null;
if (COMPARE && existsSync(COMPARE)) {
  try {
    const prev = JSON.parse(readFileSync(COMPARE, 'utf8'));
    comparaison = { source: COMPARE, date: prev.resume?.date || null, graine: prev.resume?.graine ?? null, parDimension: {} };
    for (const id of dimIds) {
      const a = prev.resume?.parDimension?.[id] || null; const b = parDimensionBase[id];
      comparaison.parDimension[id] = { avant: a, apres: b, ecartNbval: a ? b.nbvalTotal - a.nbvalTotal : null, ecartCommunesAvecValeur: a ? b.communesAvecValeur - a.communesAvecValeur : null };
    }
  } catch { comparaison = null; }
}
const fallbackRevenus = resultats.filter((r) => r.fallbackRevenu);
const fallbackParEchelle = {};
for (const r of fallbackRevenus) { const e = r.fallbackRevenu.echelle; fallbackParEchelle[e] = (fallbackParEchelle[e] || 0) + 1; }
const plafondRespecte = resultats.every((r) => r.sousRequetes == null || r.sousRequetes <= 10);
const resume = {
  etape: ETAPE, date: nowIso(), base: BASE, graine: SEED, communesDemandees: COUNT, communesExtraOm: EXTRA_OM, communesTirees: resultats.length,
  methodeTirage: `geo.api.gouv.fr (${communes.total} communes) ; ${echantillon.filter((c) => !isOutreMer(c.dept)).length} métropole + ${echantillon.filter((c) => isOutreMer(c.dept)).length} Outre-mer (graine ${SEED}, mulberry32, Fisher-Yates) + ${extraOm.length} communes DROM-COM supplémentaires`,
  dureeRequetesMs, dureeSecondes: Math.round(((Date.now() - t0) / 1000) * 10) / 10, requetesReussies: resultats.filter((r) => r.ok).length, requetesEchouees: resultats.filter((r) => !r.ok).length,
  sousRequetesMax: Math.max(0, ...resultats.map((r) => Number(r.sousRequetes) || 0)), plafondRespecte, parDimension, parDimensionBase, comparaison, fallbackRevenus: { total: fallbackRevenus.length, parEchelle: fallbackParEchelle, exemples: fallbackRevenus.slice(0, 8).map((r) => `${r.nom} (${r.dept}) : ${r.fallbackRevenu.libelle}`) }, echecsParSource: [...echecsParSource.values()].sort((a, b) => b.communes - a.communes), echecsRequete,
};
const sortie = { resume, resultats };
mkdirSync(OUT_JSON.replace(/\/[^/]+$/, '') || '.', { recursive: true });
writeFileSync(OUT_JSON, JSON.stringify(sortie, null, 2));

const L = [];
L.push(`# Étape ${ETAPE} — test ${resultats.length} communes (métropole + Outre-mer${EXTRA_OM ? ` + ${extraOm.length} DROM-COM` : ''})`);
L.push('');
L.push(`- **Date** : ${resume.date} — **base** : ${BASE} — **graine** : ${SEED}`);
L.push(`- **Tirage** : ${resume.methodeTirage}`);
L.push(`- **Temps** : ${resume.dureeSecondes} s pour ${resultats.length} appels (concurrence ${CONCURRENCY}), ${resume.dureeRequetesMs} ms cumulés de requêtes parallèles.`);
L.push(`- **Réussite** : ${resume.requetesReussies}/${resultats.length} invocations ok ; ${resume.requetesEchouees} échec(s) de requête.`);
L.push(`- **Budget** : max ${resume.sousRequetesMax}/10 sous-requêtes par invocation ; plafond respecté : ${resume.plafondRespecte ? 'oui' : 'NON'}.`);
L.push('');
L.push('## nbval par dimension (nombre de faits/valeurs trouvés)');
L.push('');
L.push('| Dimension | nbval total | nbval médian / commune | communes avec valeur | communes sans valeur |');
L.push('|---|---:|---:|---:|---:|');
for (const [id, d] of Object.entries(parDimension)) L.push(`| ${id} | ${d.nbvalTotal} | ${d.nbvalMedian} | ${d.communesAvecValeur} | ${d.communesSansValeur} |`);
L.push('');
const extraBase = resultats.filter((r) => r.extraOm);
if (extraBase.length) {
  L.push(`## Les ${extraBase.length} communes DROM-COM supplémentaires`);
  L.push('');
  L.push('| Dimension | nbval total | communes avec valeur | sur |');
  L.push('|---|---:|---:|---:|');
  for (const id of dimIds) { const vals = extraBase.map((r) => r.nbval[id] ?? 0); const avec = vals.filter((v) => v > 0).length; L.push(`| ${id} | ${vals.reduce((s, v) => s + v, 0)} | ${avec} | ${extraBase.length} |`); }
  L.push('');
}
L.push('## Repli de revenu (échelle publiée écrite à l’écran)');
L.push('');
L.push(`- **${fallbackRevenus.length} communes** sur ${resultats.length} utilisent une échelle de repli FiLoSoFi : ${Object.entries(fallbackParEchelle).map(([k, v]) => `${k} ${v}`).join(', ') || 'aucune'}.`);
for (const ex of resume.fallbackRevenus.exemples) L.push(`- ${ex}`);
L.push('');
if (comparaison) {
  L.push(`## Comparaison avec l’étape précédente (${comparaison.source}, graine ${comparaison.graine}, ${comparaison.date})`);
  L.push('');
  L.push('| Dimension | nbval avant | nbval après (100 communes) | écart | communes avec valeur avant | après | écart |');
  L.push('|---|---:|---:|---:|---:|---:|---:|');
  for (const [id, c] of Object.entries(comparaison.parDimension)) L.push(`| ${id} | ${c.avant?.nbvalTotal ?? '?'} | ${c.apres.nbvalTotal} | ${c.ecartNbval != null && c.ecartNbval >= 0 ? '+' : ''}${c.ecartNbval ?? '?'} | ${c.avant?.communesAvecValeur ?? '?'} | ${c.apres.communesAvecValeur} | ${c.ecartCommunesAvecValeur != null && c.ecartCommunesAvecValeur >= 0 ? '+' : ''}${c.ecartCommunesAvecValeur ?? '?'} |`);
  L.push('');
}
L.push('## Ce qui reste « non trouvé » (source essayée et raison)');
L.push('');
for (const id of dimIds) {
  const sans = resultats.filter((r) => !(r.nbval[id] > 0));
  if (!sans.length) continue;
  L.push(`### ${id} — ${sans.length} commune(s) sans valeur`);
  for (const r of sans.slice(0, 12)) { const m = r.manques?.[id]; L.push(`- ${r.nom} (${r.dept}${r.extraOm ? ', DROM-COM' : ''}) : ${String(m?.manque || 'raison non fournie').replace(/\s+/g, ' ').slice(0, 260)} — sources : ${(m?.sourceCherchee || []).join(', ')}`); }
  if (sans.length > 12) L.push(`- … et ${sans.length - 12} autre(s) dans le JSON.`);
  L.push('');
}
L.push('## Échecs par source et code HTTP (comptes du Worker)');
L.push('');
if (!resume.echecsParSource.length) L.push('Aucun échec de source dans les comptes.');
else {
  L.push('| Source | Code | Communes concernées | Exemples |');
  L.push('|---|---|---:|---|');
  for (const e of resume.echecsParSource) L.push(`| ${e.source} | ${e.code} | ${e.communes} | ${e.exemples.join(', ')} |`);
}
L.push('');
if (resume.echecsRequete.length) { L.push('## Échecs d’invocation'); L.push(''); for (const e of resume.echecsRequete) L.push(`- ${e.nom} (${e.dept}) : HTTP ${e.httpStatus} — ${String(e.erreur || '').slice(0, 200)}`); L.push(''); }
L.push('## Détail par commune');
L.push('');
L.push('| # | Code | Commune | Dept | OM | ok | HTTP | essais | sous-req | ms | nbval (urb/ch/met/pol/sai/ineg/con/eau/proj) |');
L.push('|---:|---|---|---|---|---|---:|---:|---:|---:|---|');
resultats.forEach((r, i) => {
  const nb = ['urbanisme', 'chantiers', 'meteo', 'politique', 'saisonnalite', 'inegalites', 'constructibilite', 'eau', 'projections'].map((k) => r.nbval[k] ?? 0).join('/');
  L.push(`| ${i + 1} | ${r.code} | ${r.nom} | ${r.dept} | ${r.outreMer ? 'oui' : 'non'} | ${r.ok ? 'oui' : 'non'} | ${r.httpStatus} | ${r.tentatives ?? 1} | ${r.sousRequetes ?? '?'} | ${r.ms} | ${nb} |`);
});
L.push('');
writeFileSync(OUT_MD, L.join('\n'));
console.log(JSON.stringify({ ...resume, sortieJson: OUT_JSON, sortieMd: OUT_MD }, null, 2));
