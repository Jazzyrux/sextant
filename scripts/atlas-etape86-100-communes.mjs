// Étape 86 — 100 communes tirées au hasard parmi toutes les communes publiées
// par geo.api.gouv.fr. Aucune commune, aucun code INSEE, aucun département,
// aucune liste de métiers en dur. Tirage reproductible (mulberry32 + Fisher-Yates).
// Route mesurée : POST /api/ai/constructibilite (dossier complet 8 dimensions).
import { writeFileSync, mkdirSync } from 'node:fs';

const args = process.argv.slice(2);
const arg = (nom, def) => { const i = args.indexOf(`--${nom}`); return i >= 0 && args[i + 1] ? args[i + 1] : def; };
const BASE = String(arg('base', process.env.ATLAS_BASE || 'https://sextant-application-wgbp6l.freebuff.site')).replace(/\/+$/, '');
const COUNT = Math.max(1, Number(arg('count', 100)));
const SEED = Number(arg('seed', 0)) >>> 0;
if (!SEED) throw new Error('--seed obligatoire (graine écrite et rejouable)');
const CONCURRENCY = Math.max(1, Math.min(8, Number(arg('concurrency', 1))));
const EFFACER = args.includes('--effacer-cache');
const RETRIES = Math.max(1, Math.min(5, Number(arg('retries', 1))));
const DELAY_MS = Math.max(0, Math.min(5000, Number(arg('delay-ms', 0))));
const OUT_JSON = arg('out', 'captures/e86-100-communes.json');
const OUT_MD = arg('md', OUT_JSON.replace(/\.json$/, '.md'));
const QUESTION = "Implanter un entrepôt logistique de 3 000 m² au moins";
const SEUIL = 3000;
const nowIso = () => new Date().toISOString();
const r2 = (n) => Math.round(n * 100) / 100;

function mulberry32(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rand = mulberry32(SEED);
function fisherYates(arr) { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

async function chargerCommunes() {
  const res = await fetch('https://geo.api.gouv.fr/communes?fields=code,nom,centre,codeDepartement,population&format=json', { headers: { 'User-Agent': 'ATLAS/1.0 (test 100 communes étape 86)' }, signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`geo.api.gouv.fr HTTP ${res.status}`);
  const out = [];
  for (const c of await res.json()) {
    const lat = Number(c.centre?.coordinates?.[1]), lon = Number(c.centre?.coordinates?.[0]);
    const dept = String(c.codeDepartement || '').toUpperCase();
    if (dept && Number.isFinite(lat) && Number.isFinite(lon)) out.push({ code: String(c.code), nom: c.nom || '', dept, population: Number(c.population) || 0, lat, lon });
  }
  return out;
}

const toutes = await chargerCommunes();
const echantillon = fisherYates(toutes).slice(0, Math.min(COUNT, toutes.length));

function classerCause(e, status, json, corps) {
  if (e) {
    const t = String(e.message || e);
    if (e.name === 'AbortError' || e.name === 'TimeoutError' || /timeout|aborted|délai/i.test(t)) return { code: 'timeout_requete', libelle: `délai dépassé côté client (${t.slice(0, 120)})` };
    if (/fetch failed|ECONN|ENOTFOUND|socket|network/i.test(t)) return { code: 'reseau', libelle: `échec réseau (${t.slice(0, 120)})` };
    return { code: 'erreur_client', libelle: t.slice(0, 160) };
  }
  if (status === 429) return { code: 'debit_limite_429', libelle: 'HTTP 429 — débit limité' };
  if (status === 502 || status === 503 || status === 504) return { code: `service_indisponible_${status}`, libelle: `HTTP ${status} — service amont indisponible ou lent${corps ? ` : ${String(corps).slice(0, 140)}` : ''}` };
  if (status === 500) return { code: 'erreur_serveur_500', libelle: `HTTP 500 — erreur serveur${corps ? ` : ${String(corps).slice(0, 140)}` : ''}` };
  if (status >= 400) return { code: `http_${status}`, libelle: `HTTP ${status}${corps ? ` : ${String(corps).slice(0, 140)}` : ''}` };
  if (!json) return { code: 'reponse_non_json', libelle: `réponse non JSON${corps ? ` : ${String(corps).slice(0, 140)}` : ''}` };
  if (json.ok === false) return { code: `ok_false_${json.code || 'metier'}`, libelle: String(json.error || json.texte || 'ok=false').slice(0, 180) };
  return null;
}

async function tester(c, idx) {
  const t0 = Date.now(); const heure = nowIso(); const route = '/api/ai/constructibilite';
  const dossier = { bestCode: c.code, rows: [{ code: c.code, nom: c.nom, dept: c.dept, centre: { lat: c.lat, lon: c.lon } }] };
  let status = 0, json = null, erreur = null, essais = 0, corpsErreur = null, msRequete = 0, exception = null;
  for (let essai = 0; essai < RETRIES; essai++) {
    essais += 1; status = 0; json = null; exception = null; corpsErreur = null;
    const tr = Date.now();
    try {
      const res = await fetch(`${BASE}${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', Connection: 'close' }, body: JSON.stringify({ question: QUESTION, dossier, seuil: SEUIL, effacerCache: EFFACER && essai === 0 }), signal: AbortSignal.timeout(120000) });
      status = res.status;
      const txt = await res.text();
      msRequete = Date.now() - tr;
      try { json = JSON.parse(txt); } catch { json = null; corpsErreur = txt.slice(0, 300); }
      if (!res.ok) { corpsErreur = corpsErreur || txt.slice(0, 300); }
    } catch (e) { msRequete = Date.now() - tr; exception = e; }
    const cause = classerCause(exception, status, json, corpsErreur);
    if (!cause && json?.ok !== false) { erreur = null; break; }
    erreur = cause?.libelle || 'échec inconnu';
    // Ne réessaye que les erreurs transitoires ; une erreur métier ou 4xx n'est pas masquée.
    if (!exception && ![429, 500, 502, 503, 504].includes(status)) break;
    if (essai + 1 < RETRIES) await new Promise((r) => setTimeout(r, 1200 * (essai + 1)));
  }
  const cause = classerCause(exception, status, json, corpsErreur);
  const cb = json || {};
  const pprLu = Boolean(cb.ppr?.lu);
  const verdicts = (cb.classementAvant || []).map((x) => x.verdict?.statut).filter(Boolean);
  // nbval : 8 dimensions renseignées et valides (0..8), mêmes règles que l'écran.
  const dims = {
    commune: cb.commune?.code === c.code && cb.commune?.lat != null && cb.commune?.lon != null,
    parcellaire: Number.isFinite(cb.parcelles?.total),
    zonage: typeof cb.zones?.publie === 'boolean',
    ppr: pprLu && typeof cb.ppr?.couchesDecouvertes?.length === 'number',
    monuments: (cb.sourcesContraintes || []).some((s) => /Mérimée|monument|patrimoine/i.test(s.nom || '') && !!s.date && (s.publie !== false || s.ok === true)),
    sites: (cb.sourcesContraintes || []).some((s) => /sites/i.test(s.nom || '') && !!s.date && (s.publie !== false || s.ok === true)),
    verdicts: verdicts.length > 0 && verdicts.every((v) => ['constructible', 'constructible_sous_conditions', 'bloquee', 'contraintes_non_publiees'].includes(v)),
    budget: Number.isFinite(Number(cb.sousRequetes)) && Number(cb.sousRequetes) <= Number(cb.comptes?.plafond || 10),
  };
  const nbval = Object.values(dims).filter(Boolean).length;
  const budget = Number(cb.sousRequetes ?? cb.comptes?.utilises ?? NaN);
  if (DELAY_MS) await new Promise((r) => setTimeout(r, DELAY_MS));
  return {
    idx: idx + 1, code: c.code, nom: c.nom, dept: c.dept, population: c.population,
    heure, route, statusHttp: status, essais, ok: status === 200 && !cause && json?.ok !== false, erreur, cause, corpsErreur,
    msRequete, msTotal: Date.now() - t0, nbval, dims,
    parcelles: cb.parcelles ? { total: cb.parcelles.total, auDessusSeuil: cb.parcelles.auDessusSeuil, source: cb.parcelles.source || null, error: cb.parcelles.error || null } : null,
    zonesPublie: cb.zones?.publie ?? null,
    ppr: cb.ppr ? { lu: cb.ppr.lu, couche: cb.ppr.couche || null, features: cb.ppr.features ?? 0, couchesDecouvertes: (cb.ppr.couchesDecouvertes || []).length, note: cb.ppr.note || null } : null,
    sourcesContraintes: (cb.sourcesContraintes || []).map((s) => ({ nom: s.nom, ok: s.ok, publie: s.publie, date: s.date || null, raison: s.raison ? String(s.raison).slice(0, 220) : null })),
    contraintes: Array.isArray(cb.contraintes) ? cb.contraintes.length : 0,
    verdicts,
    classes: (cb.classementAvant || []).slice(0, 3).map((x) => ({ id: x.id, contenance: x.contenance, verdict: x.verdict?.statut, raison: x.verdict?.raison || null })),
    budget: Number.isFinite(budget) ? budget : null, plafond: cb.comptes?.plafond ?? 10,
    cache: cb.cache || null,
    blocages: (cb.blocages || []).map((b) => ({ source: b.source || null, raison: String(b.raison || '').slice(0, 300), date: b.date || null, url: b.url || null })),
  };
}

const resultats = new Array(echantillon.length);
let next = 0;
async function worker() { while (true) { const i = next++; if (i >= echantillon.length) break; resultats[i] = await tester(echantillon[i], i); } }
await Promise.all(Array.from({ length: Math.min(CONCURRENCY, echantillon.length) }, worker));

const DIMS = ['commune', 'parcellaire', 'zonage', 'ppr', 'monuments', 'sites', 'verdicts', 'budget'];
const nbvalParDimension = Object.fromEntries(DIMS.map((d) => [d, resultats.filter((r) => r.dims[d]).length]));
const percentile = (valeurs, p) => { const a = [...valeurs].filter(Number.isFinite).sort((x, y) => x - y); if (!a.length) return null; const k = Math.ceil((p / 100) * a.length) - 1; return a[Math.max(0, Math.min(a.length - 1, k))]; };
const latences = resultats.map((r) => r.msRequete).filter(Number.isFinite);
const latenceMs = {
  methode: 'nearest-rank sur msRequete (POST /api/ai/constructibilite, réponse lue), délai inter-requête exclu',
  n: latences.length, min: latences.length ? Math.min(...latences) : null, p50: percentile(latences, 50), p95: percentile(latences, 95),
  max: latences.length ? Math.max(...latences) : null, moyenne: latences.length ? r2(latences.reduce((a, b) => a + b, 0) / latences.length) : null,
};
const echecs = resultats.filter((r) => !r.ok);
const causesEchec = {};
for (const r of echecs) { const k = r.cause?.code || 'inconnu'; if (!causesEchec[k]) causesEchec[k] = { code: k, libelle: r.cause?.libelle || null, nb: 0, communes: [] }; causesEchec[k].nb += 1; causesEchec[k].communes.push(`${r.nom} (${r.code})`); }
const sansSource = Object.fromEntries(DIMS.map((d) => {
  const m = new Map();
  for (const r of resultats.filter((x) => !x.dims[d])) {
    if (!m.has(r.dept)) m.set(r.dept, { dept: r.dept, communes: [], nbCommunes: 0 });
    const e = m.get(r.dept); e.communes.push(`${r.nom} (${r.code})`); e.nbCommunes += 1;
  }
  return [d, [...m.values()]];
}));
const budgets = resultats.map((r) => r.budget).filter(Number.isFinite);

// Couverture publiée : chaque unité manquante de l'échantillon est nommée avec son statut daté.
let couverture = null;
try { const r = await fetch(`${BASE}/atlas/referentiels/couverture.json`, { headers: { Accept: 'application/json', 'User-Agent': 'ATLAS/1.0 (étape 86)' }, signal: AbortSignal.timeout(30000) }); if (r.ok) couverture = await r.json(); } catch { /* signalé dans le JSON */ }
const codesEchantillon = new Set(resultats.map((r) => r.code));
const unitesNonCouvertes = {};
for (const dim of DIMS) {
  const d = couverture?.dimensions?.[dim] || {};
  unitesNonCouvertes[dim] = (d.nonCouverts || []).filter((x) => codesEchantillon.has(String(x.code))).map((x) => ({
    code: String(x.code), unite: x.unite || x.unité || x.nom || String(x.code), territoire: x.territoire,
    statut: x.statut || null, urlTestee: x.urlTestee || null, codeHttp: x.codeHttp ?? null, reponseServeur: x.reponseServeur || null, raison: x.raison || null, date: x.date || couverture?.date || null,
  }));
}
const resume = {
  etape: 86, date: nowIso(), base: BASE, route: '/api/ai/constructibilite', graine: SEED, effacerCache: EFFACER, retries: RETRIES, concurrence: CONCURRENCY, delaiMs: DELAY_MS, communesDemandees: COUNT, communesTirees: resultats.length,
  methodeTirage: `geo.api.gouv.fr (${toutes.length} communes publiées avec centre) ; permutation de Fisher-Yates avec mulberry32 (graine ${SEED}) ; les ${resultats.length} premières — aucune commune choisie à la main, aucun code INSEE, aucun département, aucune liste de métiers dans le harnais`,
  nbvalParDimension, nbvalMoyen: r2(resultats.reduce((s, r) => s + r.nbval, 0) / resultats.length),
  nbvalDistribution: Object.fromEntries(Array.from({ length: 9 }, (_, i) => [i, resultats.filter((r) => r.nbval === i).length])),
  latenceMs,
  echecsRequete: echecs.length, echecsDetail: echecs.map((r) => ({ commune: r.nom, code: r.code, dept: r.dept, statusHttp: r.statusHttp, essais: r.essais, cause: r.cause, erreur: r.erreur, corpsErreur: r.corpsErreur, heure: r.heure, msRequete: r.msRequete })),
  causesEchec: Object.values(causesEchec),
  budget: { max: budgets.length ? Math.max(...budgets) : null, moyenne: budgets.length ? r2(budgets.reduce((a, b) => a + b, 0) / budgets.length) : null, plafond: 10, depassements: resultats.filter((r) => r.budget != null && r.budget > Number(r.plafond || 10)).length },
  communesSansSource: sansSource,
  unitesNonCouvertes,
  couverture: couverture ? { url: `${BASE}/atlas/referentiels/couverture.json`, date: couverture.date || null, unitesNonCouvertesDansEchantillon: Object.fromEntries(DIMS.map((d) => [d, unitesNonCouvertes[d].length])) } : { url: `${BASE}/atlas/referentiels/couverture.json`, date: null, erreur: 'couverture.json indisponible' },
  petitesCommunes: resultats.filter((r) => r.population > 0 && r.population < 500).length,
  communesOutreMer: resultats.filter((r) => String(r.dept).length === 3).length,
};
const doc = { resume, resultats };
mkdirSync(OUT_JSON.replace(/\/[^/]+$/, ''), { recursive: true });
writeFileSync(OUT_JSON, JSON.stringify(doc, null, 1));

const L = [
  `# Étape 86 — 100 communes tirées au hasard (${resultats.length} publiées, graine ${SEED})`, '',
  `- **Date UTC** : ${resume.date} — **base** : ${BASE} — **route** : ${resume.route}`,
  `- **Tirage** : ${resume.methodeTirage}`,
  `- **Réglages** : concurrence ${CONCURRENCY}, cache ${EFFACER ? 'effacé' : 'conservé'}, délai ${DELAY_MS} ms, retries ${RETRIES}`,
  `- **Échecs de requête** : ${resume.echecsRequete} / ${resultats.length} — **dépassements de budget** : ${resume.budget.depassements}`,
  `- **Budget** : max ${resume.budget.max}/10, moyenne ${resume.budget.moyenne}/10`,
  `- **nbval par dimension** : ${DIMS.map((d) => `${d} ${nbvalParDimension[d]}/${resultats.length}`).join(' · ')}`,
  `- **nbval moyen** : ${resume.nbvalMoyen}/8 — distribution : ${Object.entries(resume.nbvalDistribution).filter(([, n]) => n).map(([k, n]) => `${k}→${n}`).join(' ')}`,
  `- **Latences ms (requête seule, délai exclu)** : p50 ${latenceMs.p50} · p95 ${latenceMs.p95} · min ${latenceMs.min} · max ${latenceMs.max} · moyenne ${latenceMs.moyenne}`,
  `- **Échantillon** : ${resume.petitesCommunes} commune(s) < 500 habitants · ${resume.communesOutreMer} commune(s) de département à 3 caractères (outre-mer)`,
  '',
  '| # | code | commune | dept | pop | nbval | PPR | sites | monuments | verdicts | contraintes | budget | ms | échec / cause |',
  '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|',
];
for (const r of resultats) L.push(`| ${r.idx} | ${r.code} | ${r.nom} | ${r.dept} | ${r.population} | ${r.nbval}/8 | ${r.ppr?.lu ? `${r.ppr.couche || 'lu'} (${r.ppr.features})` : 'non'} | ${r.dims.sites ? 'ok' : 'non'} | ${r.dims.monuments ? 'ok' : 'non'} | ${r.verdicts.join(',') || '—'} | ${r.contraintes} | ${r.budget ?? '?'}/${r.plafond} | ${r.msRequete} | ${r.ok ? '—' : `${r.cause?.code || 'échec'} : ${r.erreur || ''}`} |`);
if (echecs.length) L.push('', '## Échecs et causes', ...Object.values(causesEchec).map((c) => `- **${c.code}** (${c.nb}) : ${c.libelle} — ${c.communes.join(', ')}`));
L.push('', "## Unités manquantes de l'échantillon (statut daté de couverture.json)", '');
if (resume.couverture.date) L.push(`Source : ${resume.couverture.url} — date ${resume.couverture.date} — ${Object.values(resume.couverture.unitesNonCouvertesDansEchantillon).reduce((a, b) => a + b, 0)} entrée(s) de dimension.`);
for (const dim of DIMS) {
  const arr = unitesNonCouvertes[dim];
  if (!arr.length) { L.push(`- **${dim}** : aucune unité non couverte dans l'échantillon.`); continue; }
  L.push(`- **${dim}** : ${arr.length} unité(s) — ` + arr.map((x) => `${x.unite} (${x.code}) [${x.statut} le ${x.date} · HTTP ${x.codeHttp} · ${x.raison}]`).join(' ; '));
}
L.push('', 'Note : le `nbval` de `monuments` compte une source publiée datée même partielle (inventaire Province Sud 988). La couverture et l’écran marquent les communes partielles non couvertes ; elles sont listées ci-dessus.');
writeFileSync(OUT_MD, L.join('\n') + '\n');
console.log(JSON.stringify(resume, null, 2));
