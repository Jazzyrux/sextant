// Construit le référentiel compact des médecins généralistes par commune
// depuis l'extraction RPPS en libre accès (ps-libreacces-personne-activite.txt).
// Source : Annuaire Santé — data.gouv.fr. Aucune clé n'est requise.
//
// Usage : node scripts/build-rpps-generalistes.mjs [chemin-tsv-local]
// Sans argument, télécharge la dernière ressource depuis l'API data.gouv.fr.

import { createReadStream } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(ROOT, 'public/atlas/referentiels/rpps/generalistes-par-commune.json');
const DATASET_API = 'https://www.data.gouv.fr/api/1/datasets/annuaire-sante-extractions-des-donnees-en-libre-acces-des-professionnels-intervenant-dans-le-systeme-de-sante/';
const SPECIALITES = ['Spécialiste en Médecine Générale', 'Qualifié en Médecine Générale', 'Médecine Générale'];

async function sourceUrl() {
  const rep = await fetch(DATASET_API);
  if (!rep.ok) throw new Error(`data.gouv.fr HTTP ${rep.status}`);
  const data = await rep.json();
  const res = (data.resources || []).find((r) => r.title === 'ps-libreacces-personne-activite.txt');
  if (!res?.url) throw new Error('ressource ps-libreacces-personne-activite.txt introuvable');
  const millesime = (res.url.match(/\/(\d{4})(\d{2})(\d{2})-\d+\//) || []).slice(1, 4).join('-') || data.last_update?.slice(0, 10) || null;
  return { url: res.url, millesime, datasetUrl: DATASET_API };
}

async function main() {
  const local = process.argv[2] ? resolve(process.argv[2]) : null;
  const src = local ? { url: null, millesime: '2026-12-23', datasetUrl: DATASET_API } : await sourceUrl();
  let input;
  if (local) input = createReadStream(local);
  else {
    const rep = await fetch(src.url);
    if (!rep.ok || !rep.body) throw new Error(`téléchargement RPPS HTTP ${rep.status}`);
    input = Readable.fromWeb(rep.body);
  }
  const rl = createInterface({ input, crlfDelay: Infinity });
  let header = null;
  const idx = {};
  const parCommune = new Map();
  const vus = new Set();
  const personnes = new Set();
  let lignes = 0, retenues = 0;
  for await (const line of rl) {
    const cols = line.split('|');
    if (!header) {
      header = cols;
      for (const name of ['Identifiant PP', 'Libellé profession', 'Libellé savoir-faire', 'Code commune (coord. structure)']) idx[name] = header.indexOf(name);
      if (Object.values(idx).some((i) => i < 0)) throw new Error('colonnes RPPS attendues absentes');
      continue;
    }
    lignes += 1;
    const profession = cols[idx['Libellé profession']];
    if (profession !== 'Médecin') continue;
    const specialite = cols[idx['Libellé savoir-faire']];
    if (!SPECIALITES.includes(specialite)) continue;
    const code = String(cols[idx['Code commune (coord. structure)']] || '').trim();
    const pp = String(cols[idx['Identifiant PP']] || '').trim();
    if (!code || !pp) continue;
    retenues += 1;
    personnes.add(pp);
    const cle = `${code}|${pp}`;
    if (vus.has(cle)) continue;
    vus.add(cle);
    parCommune.set(code, (parCommune.get(code) || 0) + 1);
  }
  const out = {
    source: 'Annuaire Santé — RPPS (extraction en libre accès data.gouv.fr)',
    datasetUrl: src.datasetUrl,
    resourceUrl: src.url,
    ressource: 'ps-libreacces-personne-activite.txt',
    millesime: src.millesime,
    writtenAt: new Date().toISOString().slice(0, 10),
    definition: 'Médecins (Libellé profession = Médecin) dont le libellé de savoir-faire est une spécialité de médecine générale ; rattachés à la commune de la structure (Code commune coord. structure), personnes distinctes (Identifiant PP) par commune.',
    specialites: SPECIALITES,
    lignesLues: lignes,
    lignesRetenues: retenues,
    medecinsGeneralistes: personnes.size,
    communes: Object.fromEntries([...parCommune.entries()].sort((a, b) => a[0].localeCompare(b[0]))),
    note: 'Un médecin peut être rattaché à des structures dans plusieurs communes : la somme des communes peut dépasser le nombre de personnes distinctes. Aucun seuil de sous-dotation n’est fourni par cette source.',
  };
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, `${JSON.stringify(out)}\n`);
  console.log(`RPPS généralistes : ${out.communes ? Object.keys(out.communes).length : 0} communes, ${retenues} lignes retenues, ${personnes.size} personnes distinctes, écrit ${OUT}`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
