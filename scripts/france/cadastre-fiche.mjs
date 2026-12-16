#!/usr/bin/env node
/**
 * Écrit la couverture mesurée du cadastre dans les deux fiches, et l'empreinte
 * de l'index de qualification. Une seule source pour les deux copies : les
 * comptes publiés dans `france-cadastre/index.json` et `etat.json`.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const lire = (chemin) => JSON.parse(readFileSync(chemin, 'utf8'));
const fmt = (nombre) => String(nombre).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

const indexCadastre = lire('public/data/layers/france-cadastre/index.json');
const etat = lire('public/data/layers/france-cadastre/etat.json');
const departements = indexCadastre.departments || [];
const nbDepartements = departements.length;
const parcelles = departements.reduce((somme, d) => somme + (Number(d.parcelles) || 0), 0);
const sansGeometrie = departements.reduce((somme, d) => somme + (Number(d.sansGeometrie) || 0), 0);
const morceaux = departements.reduce((somme, d) => somme + (d.parts?.length || 0), 0);
const octets = Number(etat.octets) || departements.reduce((somme, d) => somme + (Number(d.bytes) || 0), 0);

const COUVERTURE =
  `La France entière publiée : ${fmt(nbDepartements)} départements, ${fmt(parcelles)} parcelles ` +
  `posées avec leur géométrie complète (${fmt(sansGeometrie)} sans géométrie), ` +
  `${fmt(octets)} octets de géométrie en ${fmt(morceaux)} morceaux dans les assets de Release, ` +
  'chaque morceau portant son sha256 dans index.json. Saint-Pierre-et-Miquelon (975) ne reçoit ' +
  `aucune archive Etalab (HTTP 404) : les ${fmt(nbDepartements)} départements publiés sont tous là. ` +
  'Le lecteur relit chaque morceau et vérifie son empreinte avant de dessiner.';

const fiche = lire('services/pipeline/qualification.fiches/fr-cadastre-parcels.json');
fiche.couverture = COUVERTURE;
for (const fichier of [
  'data/qualification/fr-cadastre-parcels.json',
  'services/pipeline/qualification.fiches/fr-cadastre-parcels.json',
]) {
  writeFileSync(fichier, `${JSON.stringify(fiche, null, 2)}\n`);
}

const indexPath = 'data/qualification/index.json';
const index = lire(indexPath);
const texte = readFileSync('data/qualification/fr-cadastre-parcels.json', 'utf8');
index.sources.find((row) => row.source === 'fr-cadastre-parcels').sha256 = createHash('sha256')
  .update(texte)
  .digest('hex');
index.generatedAt = new Date().toISOString();
writeFileSync(indexPath, `${JSON.stringify(index, null, 1)}\n`);

console.log(JSON.stringify({ ok: true, generatedAt: index.generatedAt, nbDepartements, parcelles, morceaux, octets }));
