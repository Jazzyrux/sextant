// Étape 80 — 100 communes tirées au hasard (graine neuve) + 30 DROM-COM sur la route prod
// /api/ai/constructibilite : nbval par dimension, 0 échec de requête, budget ≤ 10/10.
// Tirage reproductible (mulberry32 + Fisher-Yates), aucune commune ni résultat codé en dur.
import { writeFileSync, mkdirSync } from 'node:fs';

const args = process.argv.slice(2);
const arg = (nom, def) => { const i = args.indexOf(`--${nom}`); return i >= 0 && args[i + 1] ? args[i + 1] : def; };
const BASE = String(arg('base', process.env.ATLAS_BASE || 'https://sextant-application-wgbp6l.freebuff.site')).replace(/\/+$/, '');
const COUNT = Math.max(1, Number(arg('count', 100)));
const EXTRA_OM = Math.max(0, Number(arg('outre-mer-extra', 30)));
const SEED = Number(arg('seed', 20261225)) >>> 0;
const CONCURRENCY = Math.max(1, Math.min(8, Number(arg('concurrency', 4))));
const EFFACER = args.includes('--effacer-cache');
const RETRIES = Math.max(1, Math.min(5, Number(arg('retries', 1))));
const DELAY_MS = Math.max(0, Math.min(5000, Number(arg('delay-ms', 0))));
const OUT_JSON = arg('out', 'captures/e80-100-communes.json');
const OUT_MD = arg('md', OUT_JSON.replace(/\.json$/, '.md'));
const nowIso = () => new Date().toISOString();
const isOm = (dept) => !/^(0[1-9]|[1-8]\d|9[0-5]|2[AB])$/.test(String(dept || '').toUpperCase());
function mulberry32(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rand = mulberry32(SEED);
const shuffle = (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

async function chargerCommunes() {
  const res = await fetch('https://geo.api.gouv.fr/communes?fields=code,nom,centre,codeDepartement,population&format=json', { headers: { 'User-Agent': 'ATLAS/1.0 (test 100 communes étape 80)' }, signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`geo.api.gouv.fr HTTP ${res.status}`);
  const out = [];
  for (const c of await res.json()) {
    const lat = Number(c.centre?.coordinates?.[1]), lon = Number(c.centre?.coordinates?.[0]);
    const dept = String(c.codeDepartement || '').toUpperCase();
    if (dept && Number.isFinite(lat) && Number.isFinite(lon)) out.push({ code: String(c.code), nom: c.nom || '', dept, lat, lon });
  }
  return out;
}

const toutes = await chargerCommunes();
const metropole = toutes.filter((c) => !isOm(c.dept));
const om = toutes.filter((c) => isOm(c.dept));
const tirées = shuffle(toutes).slice(0, Math.min(COUNT, toutes.length));
const omTirées = shuffle(om).slice(0, Math.min(EXTRA_OM, om.length));
const echantillon = [...tirées, ...omTirées.filter((c) => !tirées.some((x) => x.code === c.code))];

async function tester(c, idx) {
  const t0 = Date.now(); const heure = nowIso(); const route = '/api/ai/constructibilite';
  const dossier = { bestCode: c.code, rows: [{ code: c.code, nom: c.nom, dept: c.dept, centre: { lat: c.lat, lon: c.lon } }] };
  let status = 0, json = null, erreur = null, essais = 0, corpsErreur = null, msRequete = 0;
  for (let essai = 0; essai < RETRIES; essai++) {
    essais += 1; status = 0; json = null; erreur = null; corpsErreur = null;
    const tr = Date.now();
    try {
      const res = await fetch(`${BASE}${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', Connection: 'close' }, body: JSON.stringify({ question: 'Implanter un entrepôt logistique de 3 000 m² au moins', dossier, seuil: 3000, effacerCache: EFFACER && essai === 0 }), signal: AbortSignal.timeout(120000) });
      status = res.status; msRequete = Date.now() - tr;
      const txt = await res.text();
      try { json = JSON.parse(txt); } catch { json = null; }
      if (!res.ok) { corpsErreur = txt.slice(0, 300); erreur = `HTTP ${res.status}${corpsErreur ? ` — ${corpsErreur}` : ''}`; }
      else if (!json) { corpsErreur = txt.slice(0, 300); erreur = 'réponse non JSON'; }
      else if (json?.ok === false) { erreur = json.error || json.texte || 'ok=false'; corpsErreur = JSON.stringify(json).slice(0, 300); }
    } catch (e) { msRequete = Date.now() - tr; erreur = String(e.message || e); }
    if (!erreur) break;
    if (![429, 500, 502, 503, 504].includes(status) && !/timeout|abort|fetch failed/i.test(erreur)) break;
    if (essai + 1 < RETRIES) await new Promise((r) => setTimeout(r, 1200 * (essai + 1)));
  }
  const cb = json || {};
  const pprLu = Boolean(cb.ppr?.lu);
  const contraintes = Array.isArray(cb.contraintes) ? cb.contraintes.length : 0;
  const verdicts = (cb.classementAvant || []).map((x) => x.verdict?.statut).filter(Boolean);
  // nbval : nombre de dimensions réellement renseignées et valides (0..8).
  const dims = {
    commune: cb.commune?.code === c.code && cb.commune?.lat != null && cb.commune?.lon != null,
    parcellaire: Number.isFinite(cb.parcelles?.total),
    zonage: typeof cb.zones?.publie === 'boolean',
    ppr: pprLu && typeof cb.ppr?.couchesDecouvertes?.length === 'number',
    monuments: (cb.sourcesContraintes || []).some((s) => /Mérimée|monument|patrimoine/i.test(s.nom || '') && !!s.date && (s.publie !== false || s.ok === true)),
    sites: (cb.sourcesContraintes || []).some((s) => /sites/i.test(s.nom || '') && !!s.date && (s.publie !== false || s.ok === true)),
    verdicts: verdicts.length > 0 && verdicts.every((v) => ['constructible', 'constructible_sous_conditions', 'bloquee', 'contraintes_non_publiees'].includes(v)),
    budget: Number(cb.sousRequetes) <= Number(cb.comptes?.plafond || 10),
  };
  const nbval = Object.values(dims).filter(Boolean).length;
  const budget = Number(cb.sousRequetes ?? cb.comptes?.utilises ?? NaN);
  if (DELAY_MS) await new Promise((r) => setTimeout(r, DELAY_MS));
  return {
    idx: idx + 1, code: c.code, nom: c.nom, dept: c.dept, dromCom: isOm(c.dept),
    heure, route, statusHttp: status, messageErreur: erreur, corpsErreur, msRequete,
    status, essais, ok: status === 200 && !erreur, erreur, ms: Date.now() - t0,
    nbval, dims,
    parcelles: cb.parcelles ? { total: cb.parcelles.total, auDessusSeuil: cb.parcelles.auDessusSeuil, source: cb.parcelles.source || null } : null,
    zonesPublie: cb.zones?.publie ?? null,
    ppr: cb.ppr ? { lu: cb.ppr.lu, couche: cb.ppr.couche || null, features: cb.ppr.features ?? 0, couchesDecouvertes: (cb.ppr.couchesDecouvertes || []).length, note: cb.ppr.note || null } : null,
    sourcesContraintes: (cb.sourcesContraintes || []).map((s) => ({ nom: s.nom, ok: s.ok, publie: s.publie, date: s.date || null })),
    contraintes, verdicts,
    classes: (cb.classementAvant || []).slice(0, 3).map((x) => ({ id: x.id, contenance: x.contenance, verdict: x.verdict?.statut, raison: x.verdict?.raison || null })),
    budget: Number.isFinite(budget) ? budget : null, plafond: cb.comptes?.plafond ?? 10,
    cache: cb.cache || null, blocages: cb.blocages || [],
  };
}

const resultats = new Array(echantillon.length);
let next = 0;
async function worker() { while (true) { const i = next++; if (i >= echantillon.length) break; resultats[i] = await tester(echantillon[i], i); } }
await Promise.all(Array.from({ length: Math.min(CONCURRENCY, echantillon.length) }, worker));

const DIMS = ['commune', 'parcellaire', 'zonage', 'ppr', 'monuments', 'sites', 'verdicts', 'budget'];
const nbvalParDimension = Object.fromEntries(DIMS.map((d) => [d, resultats.filter((r) => r.dims[d]).length]));
const nomTerritoires = Object.fromEntries([...new Map(toutes.map((c) => [c.dept, c.dept])).entries()]);
const sansSource = Object.fromEntries(DIMS.map((d) => {
  const m = new Map();
  for (const r of resultats.filter((x) => !x.dims[d])) {
    if (!m.has(r.dept)) m.set(r.dept, { dept: r.dept, communes: [], nbCommunes: 0 });
    const e = m.get(r.dept); e.communes.push(`${r.nom} (${r.code})`); e.nbCommunes += 1;
  }
  return [d, [...m.values()]];
}));
// Territoires sans source : tous les communes tirées du département échouent sur la dimension ;
// sinon le département a une source et seules les communes listées dans communesSansSource manquent.
const territoiresSansSource = Object.fromEntries(DIMS.map((d) => {
  const depts = [...new Set(resultats.filter((x) => !x.dims[d]).map((x) => x.dept))];
  return [d, depts.filter((dep) => resultats.filter((x) => x.dept === dep).every((x) => !x.dims[d])).map((dep) => ({ dept: dep, communesTirees: resultats.filter((x) => x.dept === dep).map((x) => `${x.nom} (${x.code})`) }))];
}));
const echecsRequete = resultats.filter((r) => !r.ok);
const budgets = resultats.map((r) => r.budget).filter(Number.isFinite);
const resume = {
  etape: 80, date: nowIso(), base: BASE, graine: SEED, effacerCache: EFFACER, retries: RETRIES, concurrence: CONCURRENCY, delaiMs: DELAY_MS, communesDemandees: COUNT, communesExtraOm: EXTRA_OM, communesTirees: resultats.length,
  methodeTirage: `geo.api.gouv.fr (${toutes.length} communes) ; ${tirées.filter((c) => !isOm(c.dept)).length} métropole + ${tirées.filter((c) => isOm(c.dept)).length} Outre-mer sur ${tirées.length} tirées (graine ${SEED}, mulberry32, Fisher-Yates) + ${echantillon.length - tirées.length} DROM-COM supplémentaires`,
  nbvalParDimension, nbvalMoyen: Math.round((resultats.reduce((s, r) => s + r.nbval, 0) / resultats.length) * 100) / 100,
  nbvalDistribution: Object.fromEntries(Array.from({ length: 9 }, (_, i) => [i, resultats.filter((r) => r.nbval === i).length])),
  territoiresSansSource,
  communesSansSource: sansSource,
  nbTerritoiresSansSourceParDimension: Object.fromEntries(Object.entries(territoiresSansSource).map(([d, arr]) => [d, arr.length])),
  echecsRequete: echecsRequete.length, echecsDetail: echecsRequete.map((r) => ({ commune: r.nom, code: r.code, dept: r.dept, route: r.route, statusHttp: r.statusHttp, messageErreur: r.messageErreur, corpsErreur: r.corpsErreur, heure: r.heure, msRequete: r.msRequete })),
  budget: { max: budgets.length ? Math.max(...budgets) : null, moyenne: budgets.length ? Math.round((budgets.reduce((a, b) => a + b, 0) / budgets.length) * 100) / 100 : null, plafond: 10, depassements: resultats.filter((r) => r.budget != null && r.budget > 10).length },
  nbCommuneAvecPPRLu: resultats.filter((r) => r.ppr?.lu).length,
  nbCommuneAvecContraintes: resultats.filter((r) => r.contraintes > 0).length,
  nbCommuneAvecDromCom: resultats.filter((r) => r.dromCom).length,
  debutsSansSource: Object.fromEntries(Object.entries(sansSource).map(([d, arr]) => [d, arr.flatMap((x) => x.communes.map((c) => `${x.dept} ${c}`))])),
};
const doc = { resume, resultats };
mkdirSync(OUT_JSON.replace(/\/[^/]+$/, ''), { recursive: true });
writeFileSync(OUT_JSON, JSON.stringify(doc, null, 1));
const L = [`# Étape 80 — test prod ${resultats.length} communes (${resume.communesTirees - (echantillon.length - tirées.length)} tirées + ${echantillon.length - tirées.length} DROM-COM)`, '', `- **Date** : ${resume.date} — **base** : ${BASE} — **graine** : ${SEED}`, `- **Tirage** : ${resume.methodeTirage}`, `- **Échecs de requête** : ${resume.echecsRequete}`, `- **Budget** : moyenne ${resume.budget.moyenne} / 10, max ${resume.budget.max} / 10, dépassements ${resume.budget.depassements}`, `- **nbval par dimension** : ${DIMS.map((d) => `${d} ${nbvalParDimension[d]}/${resultats.length}`).join(' · ')}`, `- **nbval moyen** : ${resume.nbvalMoyen} / 8 — distribution : ${Object.entries(resume.nbvalDistribution).filter(([, n]) => n).map(([k, n]) => `${k}→${n}`).join(' ')}`, `- **PPR WFS lu** : ${resume.nbCommuneAvecPPRLu}/${resultats.length} · **communes avec contrainte parcellaire** : ${resume.nbCommuneAvecContraintes}/${resultats.length} · **DROM-COM** : ${resume.nbCommuneAvecDromCom}`, '', '| # | code | commune | dept | DROM-COM | nbval | PPR | sites | monuments | verdicts | contraintes | budget | ms |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|'];
for (const r of resultats) L.push(`| ${r.idx} | ${r.code} | ${r.nom} | ${r.dept} | ${r.dromCom ? 'oui' : 'non'} | ${r.nbval}/8 | ${r.ppr?.lu ? `${r.ppr.couche || 'lu'} (${r.ppr.features})` : 'non'} | ${r.dims.sites ? 'ok' : 'non'} | ${r.dims.monuments ? 'ok' : 'non'} | ${r.verdicts.join(',') || '—'} | ${r.contraintes} | ${r.budget ?? '?'}/${r.plafond} | ${r.ms} |`);
if (echecsRequete.length) { L.push('', '## Échecs', ...echecsRequete.map((r) => `- ${r.code} ${r.nom} (${r.dept}) : HTTP ${r.status} — ${r.erreur}`)); }
writeFileSync(OUT_MD, L.join('\n') + '\n');
console.log(JSON.stringify(resume, null, 2));
