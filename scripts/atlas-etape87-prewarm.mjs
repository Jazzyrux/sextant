// Étape 87 — préchauffage du cache partagé par tranches, avec reprise et journal.
// Concurrence 1 côté Worker ; une seule requête par tranche ; pause entre tranches.
// Le journal local permet de reprendre sans rejouer les tranches déjà faites.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
const args = process.argv.slice(2);
const arg = (nom, def) => { const i = args.indexOf(`--${nom}`); return i >= 0 && args[i + 1] ? args[i + 1] : def; };
const BASE = String(arg('base', process.env.ATLAS_BASE || 'https://sextant-application-wgbp6l.freebuff.site')).replace(/\/+$/, '');
const LIMITE = Math.max(1, Math.min(5, Number(arg('limite', 2))));
const TRANCHES = Math.max(1, Number(arg('tranches', 2)));
const PAUSE_MS = Math.max(0, Number(arg('pause-ms', 1500)));
const PAUSE_COMMUNE_MS = Math.max(0, Number(arg('pause-commune-ms', 800)));
const RAFRAICHIR = args.includes('--rafraichir');
const JOURNAL = arg('journal', 'captures/e87-prewarm-journal.json');
let doc = { etape: 87, base: BASE, debut: new Date().toISOString(), limites: { limite: LIMITE, pauseMs: PAUSE_MS, pauseCommuneMs: PAUSE_COMMUNE_MS, rafraichir: RAFRAICHIR }, tranches: [] };
if (existsSync(JOURNAL)) { try { const old = JSON.parse(readFileSync(JOURNAL, 'utf8')); if (old?.base === BASE) doc = { ...old, ...doc, debut: old.debut, tranches: old.tranches || [] }; } catch { /* journal neuf */ } }
for (let i = 0; i < TRANCHES; i++) {
  if (doc.tranches.length && PAUSE_MS) await new Promise((r) => setTimeout(r, PAUSE_MS));
  const t0 = Date.now();
  const res = await fetch(`${BASE}/api/ai/prechauffage`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ limite: LIMITE, pauseMs: PAUSE_COMMUNE_MS, rafraichir: RAFRAICHIR }), signal: AbortSignal.timeout(120000) });
  const j = await res.json().catch(() => null);
  const entree = { numeroLocal: doc.tranches.length + 1, heureUtc: new Date().toISOString(), rafraichir: RAFRAICHIR, statusHttp: res.status, ms: Date.now() - t0, ok: res.ok && j?.ok !== false, reponse: j };
  doc.tranches.push(entree);
  mkdirSync(JOURNAL.replace(/\/[^/]+$/, ''), { recursive: true });
  writeFileSync(JOURNAL, JSON.stringify(doc, null, 1));
  console.log(JSON.stringify({ tranche: entree.numeroLocal, statusHttp: res.status, ms: entree.ms, reponse: j }, null, 2));
  if (!entree.ok) break;
}
