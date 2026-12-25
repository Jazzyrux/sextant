// Étape 88 — profil local des durées par étape (mêmes actifs publics, mêmes sources).
// Usage : node scripts/atlas-etape88-profil.mjs [--seed 2026122599] [--count 4] [--r2-ms 80]
// Aucune commune ni aucun département en dur : tirage aléatoire sur geo.api.gouv.fr.
import fs from 'node:fs';
import readline from 'node:readline';
import { repondreConstructibilite } from './atlas-constructibilite.mjs';

const args = process.argv.slice(2);
const arg = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const SEED = Number(arg('seed', 2026122599));
const COUNT = Math.max(1, Math.min(10, Number(arg('count', 4))));
const R2MS = Math.max(0, Number(arg('r2-ms', 80)));
const PACKS_SEULEMENT = args.includes('--packs-seulement');
const OUT = arg('out', 'captures/e88-profil-avant.json');
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
function mulberry32(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

async function communes() {
  const res = await fetch('https://geo.api.gouv.fr/communes?fields=nom,code,codeDepartement,population,centre&format=json', { signal: AbortSignal.timeout(60000) });
  const all = await res.json();
  const rnd = mulberry32(SEED);
  for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
  return all.slice(0, COUNT);
}
function fakeR2() {
  const store = new Map();
  return {
    async get(k) { await pause(R2MS); if (!store.has(k)) return null; const v = store.get(k); return { text: async () => v }; },
    async put(k, v) { await pause(R2MS); store.set(k, v); },
    async delete(k) { await pause(R2MS); store.delete(k); },
    async list({ prefix } = {}) { await pause(R2MS); return { objects: [...store.keys()].filter((k) => k.startsWith(prefix || '')).map((key) => ({ key })), truncated: false }; },
  };
}
const env = {
  ASSETS: { fetch: async (req) => { const p = new URL(req.url).pathname; const f = `public${p}`; if (!fs.existsSync(f)) return new Response('not found', { status: 404 }); return new Response(fs.readFileSync(f), { status: 200, headers: { 'content-type': 'application/json' } }); } },
  AI_SESSIONS: fakeR2(),
};
const cs = await communes();
const out = { etape: 88, mesure: 'profil local, actifs publics, latence R2 simulée', mode: PACKS_SEULEMENT ? 'packs/repli daté (sans calcul direct)' : 'calcul direct', seed: SEED, r2Ms: R2MS, date: new Date().toISOString(), resultats: [] };
for (const c of cs) {
  const t0 = Date.now();
  const events = [];
  const dossier = { bestCode: c.code, rows: [{ code: c.code, nom: c.nom, dept: c.codeDepartement, population: c.population, centre: { lat: c.centre?.coordinates?.[1], lon: c.centre?.coordinates?.[0] } }] };
  const r = await repondreConstructibilite({ question: 'Implanter un entrepôt logistique de 3 000 m² au moins', dossier, seuil: 3000 }, { env, requestUrl: 'https://atlas.local/', autoriserDirect: !PACKS_SEULEMENT, onEvent: (nom, data) => { if (nom === 'coeur' || nom === 'final') events.push({ nom, ms: Date.now() - t0 }); } });
  const res = { code: c.code, nom: c.nom, dept: c.codeDepartement, msClient: Date.now() - t0, ok: r.ok !== false, coeurMs: events.find((e) => e.nom === 'coeur')?.ms ?? null, finalMs: events.find((e) => e.nom === 'final')?.ms ?? null, etapes: r.etapes || null, sousRequetes: r.sousRequetes, cache: r.cache || null, classementAvant: (r.classementAvant || []).length, verdicts: (r.classementAvant || []).map((x) => x.verdict?.statut), repliVerdicts: r.repliVerdicts || null, budgetJournal: r.comptes?.journal?.map((x) => ({ libelle: x.libelle, ok: x.ok, url: x.url || x.path || null })) || [] };
  out.resultats.push(res);
  console.log(JSON.stringify({ code: c.code, nom: c.nom, dept: c.codeDepartement, coeurMs: res.coeurMs, finalMs: res.finalMs, etapes: res.etapes }));
  await pause(600);
}
fs.mkdirSync(OUT.replace(/\/[^/]+$/, ''), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
