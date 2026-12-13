#!/usr/bin/env node
/**
 * Écrit la couverture mesurée du cadastre dans les deux fiches, et l'empreinte
 * de l'index de qualification. Une seule source pour les deux copies.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const MESURE =
  "Mesure nationale du 2026-12-13 : 102 départements, 13 065 750 289 o d'archives " +
  'publiées, 85 274 915 parcelles annoncées sur les 87 départements dont le WFS donne ' +
  'le compte (01 à 09 et 971 à 976 rendent 0 au filtre code_dep). La France entière ' +
  "n'est pas publiée : voir docs/france/CADASTRE.md, blocage daté.";

for (const fichier of [
  'data/qualification/fr-cadastre-parcels.json',
  'services/pipeline/qualification.fiches/fr-cadastre-parcels.json',
]) {
  const fiche = JSON.parse(readFileSync(fichier, 'utf8'));
  if (!fiche.couverture.includes('Mesure nationale du 2026-12-13')) {
    fiche.couverture = `${fiche.couverture.replace(/\.$/, '.')} ${MESURE}`;
  }
  writeFileSync(fichier, `${JSON.stringify(fiche, null, 2)}\n`);
}

const indexPath = 'data/qualification/index.json';
const index = JSON.parse(readFileSync(indexPath, 'utf8'));
const texte = readFileSync('data/qualification/fr-cadastre-parcels.json', 'utf8');
index.sources.find((row) => row.source === 'fr-cadastre-parcels').sha256 = createHash('sha256')
  .update(texte)
  .digest('hex');
index.generatedAt = new Date().toISOString();
writeFileSync(indexPath, `${JSON.stringify(index, null, 2)}\n`);

console.log(JSON.stringify({ ok: true, generatedAt: index.generatedAt }));
