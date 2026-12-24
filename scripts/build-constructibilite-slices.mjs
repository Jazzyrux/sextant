// Étape 80 (suite) — passe longue du précalcul GPU par tranches, avec reprise sur cache.
// Chaque département est soit déjà précalculé (parcellaire + zonage) et sauté, soit traité puis
// écrit dans progression.json avec sa date et sa raison d'échec éventuelle. Un échec repasse à la
// tranche suivante. Les zones précalculées sont fusionnées dans le pack officiel du département.
// Usage : node scripts/build-constructibilite-slices.mjs --slice 0/8 [--concurrency 2] [--timeout-ms 270000]
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileP = promisify(execFile);
const args = process.argv.slice(2);
const arg = (nom, def = null) => { const i = args.indexOf(`--${nom}`); return i >= 0 && args[i + 1] ? args[i + 1] : def; };
const today = new Date().toISOString().slice(0, 10);
const nextPass = arg('next-pass', new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
const [sliceI, sliceN] = String(arg('slice', '0/8')).split('/').map(Number);
const CONC = Math.max(1, Math.min(4, Number(arg('concurrency', 2))));
const TIMEOUT = Math.max(30000, Number(arg('timeout-ms', 270000)));
const DIR_C = path.join('public', 'atlas', 'referentiels', 'constructibilite');
const DIR_O = path.join('public', 'atlas', 'referentiels', 'officiel');
const PROG = path.join(DIR_C, 'progression.json');

async function main() {
  if (!Number.isFinite(sliceI) || !Number.isFinite(sliceN) || sliceN < 1) throw new Error('tranche invalide');
  const files = (await fs.readdir(DIR_C)).filter((f) => /^agregat-.*\.json$/.test(f)).sort();
  const allDepts = files.map((f) => f.replace(/^agregat-|\.json$/g, '').toUpperCase());
  const depts = allDepts.filter((_, i) => i % sliceN === sliceI);
  let prog = { schema: 1, updatedAt: null, nextPass, tranches: sliceN, depts: {} };
  try { prog = { ...prog, ...JSON.parse(await fs.readFile(PROG, 'utf8')) }; prog.tranches = sliceN; } catch {}
  prog.tranchesFaites = prog.tranchesFaites || {};
  const sliceKey = String(sliceI);
  if (prog.tranchesFaites[sliceKey]?.slice === `${sliceI}/${sliceN}` && prog.tranchesFaites[sliceKey]?.doneAt) {
    console.log(JSON.stringify({ tranche: `${sliceI}/${sliceN}`, dejaFaite: true, doneAt: prog.tranchesFaites[sliceKey].doneAt, prochaineTranche: nextPass }));
    return;
  }
  const out = { tranche: `${sliceI}/${sliceN}`, date: today, depts: [] };
  let pos = 0;
  async function worker() {
    while (true) {
      const i = pos++; if (i >= depts.length) break;
      const dept = depts[i];
      const aggPath = path.join(DIR_C, `agregat-${dept}.json`);
      let agg = null; try { agg = JSON.parse(await fs.readFile(aggPath, 'utf8')); } catch {}
      const communes = agg?.communes ? Object.keys(agg.communes) : [];
      const zonesPubliees = communes.filter((c) => agg.communes[c]?.zones?.publie === true).length;
      const zonesCompletes = communes.length > 0 && communes.every((c) => agg.communes[c]?.zones != null);
      const deja = (prog.depts[dept]?.zones?.ok === true && communes.length > 0 && zonesPubliees > 0) || zonesCompletes;
      if (deja) {
        if (!prog.depts[dept]?.zones?.ok) {
          const entry0 = { ok: true, deja: true, fetchedAt: new Date().toISOString(), date: today, nextPass, communes: communes.length, zonesPubliees, raison: null, ms: 0 };
          prog.depts[dept] = { ...(prog.depts[dept] || {}), zones: entry0, updatedAt: new Date().toISOString() };
          prog.updatedAt = new Date().toISOString();
          await fs.writeFile(PROG, JSON.stringify(prog, null, 1));
        }
        out.depts.push({ dept, ok: true, deja: true, communes: communes.length, zonesPubliees });
        console.log(`${dept} OK (cache progression/agrégat) ${communes.length} communes, ${zonesPubliees} zonage(s)`);
        continue;
      }
      const t0 = Date.now();
      let ok = false, raison = null;
      try {
        // 1) parcellaire seul s'il manque totalement
        if (!communes.length) {
          await execFileP(process.execPath, ['scripts/atlas-constructibilite-build.mjs', '--dept', dept, '--sans-zones', '--concurrency', '10'], { timeout: TIMEOUT, maxBuffer: 16 * 1024 * 1024 });
        }
        // 2) zonage + parcellaires (script de build, reprend le fichier existant commune par commune)
        await execFileP(process.execPath, ['scripts/atlas-constructibilite-build.mjs', '--dept', dept, '--concurrency', '10'], { timeout: TIMEOUT, maxBuffer: 32 * 1024 * 1024 });
        agg = JSON.parse(await fs.readFile(aggPath, 'utf8'));
        const cs = Object.keys(agg.communes || {});
        const zp = cs.filter((c) => agg.communes[c]?.zones?.publie === true).length;
        ok = cs.length > 0;
        if (!ok) raison = 'agrégat vide après build';
        // 3) fusion des zones dans le pack officiel
        if (ok) {
          const packPath = path.join(DIR_O, `officiel-${dept}.json`);
          try {
            const pack = JSON.parse(await fs.readFile(packPath, 'utf8'));
            if (pack?.constructibilite?.communes) {
              for (const c of cs) if (pack.constructibilite.communes[c] && agg.communes[c]?.zones) pack.constructibilite.communes[c].zones = agg.communes[c].zones;
              await fs.writeFile(packPath, JSON.stringify(pack));
            }
          } catch (e) { raison = `fusion pack officiel impossible : ${String(e.message || e).slice(0, 150)}`; ok = false; }
        }
      } catch (e) {
        ok = false;
        raison = e?.killed ? `délai dépassé (${TIMEOUT} ms)` : String(e?.stderr?.slice(-240) || e?.message || e).replace(/\s+/g, ' ').slice(0, 260);
      }
      const cs2 = agg?.communes ? Object.keys(agg.communes) : [];
      const zp2 = cs2.filter((c) => agg.communes[c]?.zones?.publie === true).length;
      const entry = { ok, fetchedAt: new Date().toISOString(), date: today, nextPass, communes: cs2.length, zonesPubliees: zp2, raison: raison || null, ms: Date.now() - t0 };
      prog.depts[dept] = { ...(prog.depts[dept] || {}), zones: entry, updatedAt: new Date().toISOString() };
      prog.updatedAt = new Date().toISOString();
      await fs.writeFile(PROG, JSON.stringify(prog, null, 1));
      const sizeNow = (await fs.stat(PROG)).size;
      out.depts.push({ dept, ...entry, progressionBytes: sizeNow });
      console.log(`${dept} ${ok ? 'OK' : 'ECHEC'} ${cs2.length} communes, ${zp2} zonage(s) ${Math.round(entry.ms / 1000)} s, progression ${sizeNow} o${raison ? ` — ${raison.slice(0, 140)}` : ''}`);
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONC, depts.length) }, worker));
  const okN = out.depts.filter((x) => x.ok).length, koN = out.depts.filter((x) => !x.ok).length;
  prog.tranchesFaites[sliceKey] = { slice: `${sliceI}/${sliceN}`, doneAt: new Date().toISOString(), date: today, depts: out.depts.length, ok: okN, echecs: koN, prochaineTranche: nextPass };
  prog.updatedAt = new Date().toISOString();
  await fs.writeFile(PROG, JSON.stringify(prog, null, 1));
  const size = (await fs.stat(PROG)).size;
  console.log(JSON.stringify({ tranche: out.tranche, date: out.date, depts: out.depts.length, ok: okN, echecs: koN, prochaineTranche: nextPass, progressionBytes: size }));
}
await main();
