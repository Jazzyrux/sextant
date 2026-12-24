// Agrégats statiques INSEE par département : population municipale (séries
// historiques, millésimes 2017-2024) et niveau de vie médian FiLoSoFi
// (base communale, millésimes 2017-2021). Un fichier par département, lu
// ensuite par l'équipe d'agents sans appel réseau supplémentaire.
// Sources officielles : API Melodi de l'INSEE et fichiers FiLoSoFi insee.fr.
import { mkdir, writeFile, access } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const OUT_DIR = join(process.cwd(), 'public/atlas/referentiels/insee');
const POP_YEARS = [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024];
const FILO_SOURCES = [
  { year: 2017, url: 'https://www.insee.fr/fr/statistiques/fichier/4507225/base-filosofi-2017_CSV.zip', entry: /cc_filosofi_2017_COM\.CSV$/i, col: /^MED17$/ },
  { year: 2018, url: 'https://www.insee.fr/fr/statistiques/fichier/5009236/base-cc-filosofi-2018_CSV_geo2021.zip', entry: /cc_filosofi_2018_COM-geo2021\.CSV$/i, col: /^MED18$/ },
  { year: 2019, url: 'https://www.insee.fr/fr/statistiques/fichier/6036907/indic-struct-distrib-revenu-2019-COMMUNES_csv.zip', entry: /FILO2019_DISP_COM\.csv$/i, col: /^Q219$/ },
  { year: 2020, url: 'https://www.insee.fr/fr/statistiques/fichier/6692392/base-cc-filosofi-2020_CSV.zip', entry: /cc_filosofi_2020_COM\.csv$/i, col: /^MED20$/ },
  { year: 2021, url: 'https://www.insee.fr/fr/statistiques/fichier/7756855/indic-struct-distrib-revenu-2021-COMMUNES_csv.zip', entry: /FILO2021_DISP_COM\.csv$/i, col: /^Q221$/ },
];
const args = process.argv.slice(2);
const force = args.includes('--force');
const skipFilo = args.includes('--skip-filo');
const deptsArg = (args.find((a) => a.startsWith('--depts=')) || '').replace('--depts=', '');
const deptsFiltre = deptsArg ? new Set(deptsArg.split(',').map((d) => d.trim().toUpperCase())) : null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = join(tmpdir(), 'atlas-insee-series');
await mkdir(tmp, { recursive: true });
await mkdir(OUT_DIR, { recursive: true });

function parseNumber(raw) {
  const s = String(raw ?? '').replace(',', '.').trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

async function loadFilosofi() {
  const byDept = new Map();
  for (const src of FILO_SOURCES) {
    const zip = join(tmp, `filo-${src.year}.zip`);
    let ok = false;
    try { await access(zip); ok = true; } catch { ok = false; }
    if (!ok) {
      const res = await fetch(src.url, { headers: { 'User-Agent': 'ATLAS/1.0 (agregats INSEE)' } });
      if (!res.ok) throw new Error(`FiLoSoFi ${src.year} HTTP ${res.status}`);
      await writeFile(zip, Buffer.from(await res.arrayBuffer()));
    }
    const list = execFileSync('unzip', ['-Z1', zip], { maxBuffer: 16 * 1024 * 1024 }).toString('utf8').split(/\r?\n/);
    const entry = list.find((name) => src.entry.test(name));
    if (!entry) throw new Error(`FiLoSoFi ${src.year} : fichier commune introuvable dans ${zip}`);
    const csv = execFileSync('unzip', ['-p', zip, entry], { maxBuffer: 512 * 1024 * 1024 }).toString('latin1');
    const lines = csv.split(/\r?\n/).filter(Boolean);
    const head = lines[0].split(';').map((h) => h.replace(/^\uFEFF/, '').trim());
    const idxCode = head.findIndex((h) => /^CODGEO$/i.test(h));
    const idxVal = head.findIndex((h) => src.col.test(h));
    if (idxCode < 0 || idxVal < 0) throw new Error(`FiLoSoFi ${src.year} : colonne CODGEO ou médiane absente (${head.slice(0, 8).join(',')})`);
    let n = 0;
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(';');
      const code = String(cols[idxCode] || '').trim().toUpperCase();
      if (!/^[0-9AB]{5}$/.test(code)) continue;
      const val = parseNumber(cols[idxVal]);
      if (val == null || val <= 0) continue;
      const dept = code.startsWith('97') ? code.slice(0, 3) : code.slice(0, 2);
      if (!byDept.has(dept)) byDept.set(dept, new Map());
      const m = byDept.get(dept);
      if (!m.has(code)) m.set(code, {});
      m.get(code)[src.year] = val;
      n += 1;
    }
    console.log(`FiLoSoFi ${src.year} : ${n} communes`);
  }
  return byDept;
}

async function fetchPopulation(dept) {
  const url = `https://api.insee.fr/melodi/data/DS_POPULATIONS_HISTORIQUES?GEO=DEP-${encodeURIComponent(dept)}%2ACOM&POPREF_MEASURE=PMUN&maxResult=10000`;
  for (let essai = 0; essai < 3; essai++) {
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'ATLAS/1.0 (agregats INSEE)' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const out = new Map();
      for (const obs of data?.observations || []) {
        const dims = obs?.dimensions || {};
        const geo = String(dims.GEO || '');
        const code = geo.split('COM-').pop()?.toUpperCase();
        const year = Number(dims.TIME_PERIOD);
        const val = Number(obs?.measures?.OBS_VALUE_NIVEAU?.value);
        if (!code || !/^[0-9AB]{5}$/.test(code) || !POP_YEARS.includes(year) || !Number.isFinite(val) || val <= 0) continue;
        if (!out.has(code)) out.set(code, {});
        out.get(code)[year] = Math.round(val);
      }
      return out;
    } catch (error) {
      if (essai === 2) throw error;
      await sleep(2500 * (essai + 1));
    }
  }
  return new Map();
}

const filo = skipFilo ? new Map() : await loadFilosofi();
const depts = deptsFiltre ? [...deptsFiltre].sort() : [...filo.keys()].sort();
console.log(`Départements à écrire : ${depts.length}`);
let done = 0;
for (const dept of depts) {
  const file = join(OUT_DIR, `series-${dept}.json`);
  try {
    if (!force) { await access(file); continue; }
  } catch { /* fichier absent : à écrire */ }
  let popMap;
  try {
    popMap = await fetchPopulation(dept);
  } catch (error) {
    console.error(`Population ${dept} en échec : ${error.message}`);
    popMap = new Map();
  }
  const income = filo.get(dept) || new Map();
  const codes = new Set([...income.keys(), ...popMap.keys()]);
  const communes = {};
  for (const code of [...codes].sort()) {
    const pop = popMap.get(code) || null;
    const rev = income.get(code) || null;
    if (!pop && !rev) continue;
    const entry = {};
    if (pop) entry.pop = Object.fromEntries(Object.entries(pop).sort((a, b) => Number(a[0]) - Number(b[0])));
    if (rev) entry.rev = Object.fromEntries(Object.entries(rev).sort((a, b) => Number(a[0]) - Number(b[0])));
    communes[code] = entry;
  }
  const payload = {
    dept,
    ecritLe: new Date().toISOString().slice(0, 10),
    source: {
      population: 'INSEE — DS_POPULATIONS_HISTORIQUES (population municipale, API Melodi), millésimes 2017-2024',
      revenu: 'INSEE-DGFiP-Cnaf-Cnav-CCMSA — FiLoSoFi base communale (niveau de vie médian, €/an par UC), millésimes 2017-2021',
    },
    millesimes: { population: POP_YEARS, revenu: FILO_SOURCES.map((s) => s.year) },
    communes,
  };
  await writeFile(file, JSON.stringify(payload));
  done += 1;
  console.log(`${dept} : ${Object.keys(communes).length} communes, ${popMap.size} avec population`);
  await sleep(2100);
}
console.log(`Terminé : ${done} fichier(s) écrit(s) dans ${OUT_DIR}`);
