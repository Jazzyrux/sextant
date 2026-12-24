// Agrégats statiques du zonage ARS des médecins généralistes par département.
// Source ouverte : data.gouv.fr — « Zonages des professionnels de santé libéraux »
// (DataSanté / Atlasanté, Licence Ouverte 2.0), table t_zonages_com.csv.
// Chaque commune porte son niveau de zonage médecins (zmed_niveau) et la date de
// l'arrêté régional (zmed_date_arrete). Aucun seuil n'est inventé : le niveau est
// celui publié par l'ARS, avec son millésime.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const DATASET_API = 'https://www.data.gouv.fr/api/1/datasets/zonages-des-professionnels-de-sante-liberaux/';
const OUT_DIR = join(process.cwd(), 'public/atlas/referentiels/zonage-ars');
const args = process.argv.slice(2);
const local = (args.find((a) => a.startsWith('--csv=')) || '').replace('--csv=', '') || null;

function parseCsvLine(line) {
  const cells = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; } else quoted = false;
      } else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { cells.push(cur); cur = ''; }
    else cur += ch;
  }
  cells.push(cur);
  return cells;
}

function deptOf(code) {
  const c = String(code || '').toUpperCase();
  if (/^97[1-6]/.test(c)) return c.slice(0, 3);
  if (/^2[AB]/.test(c)) return c.slice(0, 2);
  return c.slice(0, 2);
}

async function main() {
  let csv;
  let resourceUrl = null;
  let dataset = null;
  if (local) {
    const { readFile } = await import('node:fs/promises');
    csv = await readFile(local, 'utf8');
  } else {
    const rep = await fetch(DATASET_API, { headers: { Accept: 'application/json', 'User-Agent': 'ATLAS/1.0 (agregats zonage ARS)' } });
    if (!rep.ok) throw new Error(`data.gouv.fr HTTP ${rep.status}`);
    dataset = await rep.json();
    const res = (dataset.resources || []).find((r) => /t[-_]zonages[-_]com\.csv/i.test(r.title || ''));
    if (!res?.url) throw new Error('ressource t-zonages-com.csv introuvable');
    resourceUrl = res.url;
    const dl = await fetch(resourceUrl, { headers: { 'User-Agent': 'ATLAS/1.0 (agregats zonage ARS)' } });
    if (!dl.ok) throw new Error(`t-zonages-com.csv HTTP ${dl.status}`);
    csv = await dl.text();
  }
  const lines = csv.split(/\r?\n/).filter((l) => l.trim());
  const head = parseCsvLine(lines[0]).map((h) => h.replace(/^\uFEFF/, '').trim());
  const idx = Object.fromEntries(head.map((h, i) => [h, i]));
  for (const col of ['com_code', 'com_lib', 'tvs_code', 'tvs_lib', 'tvs_dpt', 'zmed_niveau', 'zmed_date_arrete', 'date_maj']) {
    if (idx[col] == null) throw new Error(`colonne ${col} absente de t_zonages_com.csv`);
  }
  const byDept = new Map();
  let n = 0;
  let dateMaj = null;
  const niveaux = {};
  for (let i = 1; i < lines.length; i++) {
    const c = parseCsvLine(lines[i]);
    const code = String(c[idx.com_code] || '').trim().toUpperCase();
    if (!/^[0-9AB]{5}$/.test(code)) continue;
    const niveau = String(c[idx.zmed_niveau] || '').trim();
    const dateArrete = String(c[idx.zmed_date_arrete] || '').trim() || null;
    const dept = deptOf(code);
    const tvsDpt = String(c[idx.tvs_dpt] || '').trim() || dept;
    if (!dateMaj) dateMaj = String(c[idx.date_maj] || '').trim() || null;
    if (!byDept.has(dept)) byDept.set(dept, {});
    byDept.get(dept)[code] = {
      niveau,
      dateArrete,
      libelle: String(c[idx.com_lib] || '').trim() || null,
      tvsCode: String(c[idx.tvs_code] || '').trim() || null,
      tvsLib: String(c[idx.tvs_lib] || '').trim() || null,
    };
    niveaux[niveau] = (niveaux[niveau] || 0) + 1;
    n += 1;
  }
  await mkdir(OUT_DIR, { recursive: true });
  const ecritLe = new Date().toISOString().slice(0, 10);
  const source = {
    nom: 'Zonages des professionnels de santé libéraux — DataSanté / Atlasanté (data.gouv.fr)',
    producteur: 'Atlasanté (projet mutualisé des ARS) — zonages arrêtés par chaque directeur général d’ARS',
    datasetUrl: 'https://www.data.gouv.fr/datasets/zonages-des-professionnels-de-sante-liberaux',
    resourceUrl,
    licence: 'Licence Ouverte 2.0',
    dateMaj,
  };
  let files = 0;
  for (const [dept, communes] of [...byDept.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const payload = {
      dept,
      ecritLe,
      source,
      niveauxMedecins: {
        '1_ZIP': 'Zone d’intervention prioritaire (ZIP) — la plus fragile',
        '2_ZAC': 'Zone d’action complémentaire (ZAC)',
        '3_HZ': 'Hors zonage',
        '4_ZAR': 'Zone d’action régionale (ZAR)',
        NC: 'Non communiqué pour cette commune (NC)',
      },
      note: 'Le niveau est celui publié par l’ARS dans son arrêté régional (zmed_niveau) ; aucun seuil n’est calculé ni inventé par ATLAS. Une commune NC n’a pas de zonage communiqué dans la source à cette date.',
      communes,
    };
    await writeFile(join(OUT_DIR, `medecins-${dept}.json`), JSON.stringify(payload));
    files += 1;
  }
  console.log(`Zonage ARS médecins : ${n} communes, ${files} fichier(s) départementaux, niveaux ${JSON.stringify(niveaux)}, date_maj ${dateMaj}, source ${resourceUrl || local}`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
