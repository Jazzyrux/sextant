#!/usr/bin/env node
/**
 * Fusionne un manifeste de Release dans l'index publié.
 *
 *   node scripts/france/cadastre-index-release.mjs <url-manifeste> [...]
 *
 * Chaque département du manifeste remplace son entrée dans `index.json` : ses
 * morceaux portent leur URL HTTPS de Release et gardent leur `sha256`. Les
 * mailles viennent du manifeste, et la couche de points est réécrite par la
 * même logique que la passe locale (`cadastre-index.mjs`).
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DEPARTEMENTS_PAR_DEFAUT } from './cadastre-departement.mjs';
import { chemins, ecrireCouche, ecrireEtat } from './cadastre-index.mjs';

const RACINE = path.resolve(import.meta.dirname, '..', '..');
const FICHIERS = chemins(RACINE);
const urls = process.argv.slice(2);
if (!urls.length) {
  console.error('usage : node scripts/france/cadastre-index-release.mjs <url-manifeste> [...]');
  process.exit(2);
}

const index = JSON.parse(await readFile(FICHIERS.index, 'utf8'));
index.mailles ||= {};
index.departments ||= [];

for (const url of urls) {
  const reponse = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!reponse.ok) throw new Error(`manifeste HTTP ${reponse.status} : ${url}`);
  const manifeste = await reponse.json();
  if (!Array.isArray(manifeste.departments))
    throw new Error(`manifeste sans départements : ${url}`);
  for (const entree of manifeste.departments) {
    const { maillesDetail, ...departement } = entree;
    if (maillesDetail) index.mailles[entree.code] = maillesDetail;
    const position = index.departments.findIndex((d) => d.code === entree.code);
    if (position >= 0) index.departments[position] = departement;
    else index.departments.push(departement);
    console.log(
      `${entree.code} ${entree.parcelles} parcelles, ${entree.parts.length} morceaux, ` +
        `${entree.bytes} o — ${entree.parts[0]?.url || 'sans URL'}`,
    );
  }
}

index.departments.sort((a, b) => a.code.localeCompare(b.code));
index.count = index.departments.reduce((somme, d) => somme + d.parcelles, 0);
index.restants = DEPARTEMENTS_PAR_DEFAUT.filter(
  (code) => !index.departments.some((d) => d.code === code),
);
index.updatedAt = new Date().toISOString();
await writeFile(FICHIERS.index, `${JSON.stringify(index, null, 1)}\n`);
await ecrireCouche(index, {
  layer: FICHIERS.layer,
  catalogue: FICHIERS.catalogue,
  total: DEPARTEMENTS_PAR_DEFAUT.length,
});
await ecrireEtat(index, { etat: FICHIERS.etat, total: DEPARTEMENTS_PAR_DEFAUT.length });
console.log(JSON.stringify({
  departements: index.departments.length,
  parcelles: index.count,
  octets: index.departments.reduce((somme, d) => somme + d.bytes, 0),
  avecUrl: index.departments.filter((d) => d.parts.every((p) => /^https:/.test(p.url || ''))).length,
}, null, 1));
