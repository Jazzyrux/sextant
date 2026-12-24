// Étape 82 — packs « détail lourd » par département, par tranches avec reprise (progression-detail.json).
// Regroupe ce que la construction de détail demande au-delà du zonage : PPR/inondation, sites classés/inscrits,
// monuments (contenu stable déjà précalculé par département). Le dynamique (DVF, WFS cadastre) reste appelé à la demande.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const args = process.argv.slice(2);
const arg = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const OUT = 'public/atlas/referentiels/contraintes';
const PROG = arg('progression', 'public/atlas/referentiels/constructibilite/progression-detail.json');
const SLICE = arg('slice', '');
const TODAY = new Date().toISOString().slice(0, 10);

const allDepts = fs.readdirSync('public/atlas/referentiels/officiel')
  .map((f) => f.match(/^officiel-(.+)\.json$/)?.[1]).filter(Boolean).sort();
const prog = fs.existsSync(PROG) ? JSON.parse(fs.readFileSync(PROG, 'utf8')) : { date: TODAY, tranchesFaites: {}, depts: {} };
prog.depts ||= {}; prog.tranchesFaites ||= {};
const slices = 8;
const idx = SLICE ? Number(SLICE.split('/')[0]) : null;
const list = idx == null ? allDepts : allDepts.filter((_, i) => Math.floor(i * slices / allDepts.length) === idx);
if (idx != null && prog.tranchesFaites[String(idx)]) { console.log(JSON.stringify({ tranche: SLICE, deja: true, progressionBytes: fs.statSync(PROG).size })); process.exit(0); }
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
let ok = 0, echecs = [];
for (const d of list) {
  const dest = path.join(OUT, `detail-${d}.json`);
  try {
    const ppr = readJson(path.join(OUT, `ppr-${d}.json`));
    const sites = readJson(path.join(OUT, `sites-${d}.json`));
    const monuments = readJson(path.join(OUT, `monuments-${d}.json`));
    if (!ppr && !sites && !monuments) throw new Error('aucune source de détail précalculée');
    const pack = { dept: d, date: TODAY, source: 'Packs de détail précalculés ATLAS (PPR, sites classés/inscrits, monuments)', ppr, sites, monuments };
    await fsp.writeFile(dest, JSON.stringify(pack));
    prog.depts[d] = { ok: true, date: TODAY, bytes: fs.statSync(dest).size, sources: { ppr: !!ppr, sites: !!sites, monuments: !!monuments } };
    ok += 1;
  } catch (e) {
    echecs.push({ dept: d, date: TODAY, raison: String(e.message || e).slice(0, 160) });
    prog.depts[d] = { ok: false, date: TODAY, raison: String(e.message || e).slice(0, 160) };
  }
  fs.writeFileSync(PROG, JSON.stringify(prog, null, 1));
}
if (idx != null) prog.tranchesFaites[String(idx)] = { date: TODAY, depts: list.length, ok, echecs: echecs.length };
fs.writeFileSync(PROG, JSON.stringify(prog, null, 1));
const out = { tranche: SLICE || 'tout', date: TODAY, depts: list.length, ok, echecs, progressionBytes: fs.statSync(PROG).size };
console.log(list.length ? JSON.stringify(out) : JSON.stringify({ tranche: SLICE || 'tout', depts: 0, progressionBytes: fs.statSync(PROG).size }));
