// Vérification du site à chaque poussée (CI). Lit le dépôt en local, sans réseau,
// et reconstruit l'état avec les mêmes fonctions que le Worker.
// Sortie 0 = le site peut être publié ; sortie 1 = rouge.

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { lireApi, lireCoffre, lireChaine, lireSources, etatDuDossier, lireJson } from './worker.js';

const ROOT = process.argv[2] || '.';
const erreurs = [];

function marche(dir, base = dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) marche(p, base, out);
    else if (e.isFile()) {
      out.push({ path: relative(ROOT, p).split(/[\\/]/).join('/'), size: statSync(p).size });
    }
  }
  return out;
}

const fichiers = marche(join(ROOT, 'obsidian'))
  .concat(marche(join(ROOT, 'chain')))
  .concat(marche(join(ROOT, 'services/registers')))
  .map((f) => ({ path: f.path, type: 'blob', size: f.size }));

const lit = (p) => { try { return readFileSync(join(ROOT, p), 'utf8'); } catch { return null; } };

const api = lireApi(lireJson(lit('services/registers/openapi.json'), null));
const coffre = lireCoffre(fichiers, lit('obsidian/TACHES-GLOBALES.md'));
const sources = lireSources(lireJson(lit('data/sources/layers.json'), null));
const ao = lireChaine(fichiers, 'AO', 'Angola');
const au = lireChaine(fichiers, 'AU', 'Australie');
const etatAO = etatDuDossier(lireJson(lit('chain/AO/step3-dossier.json'), null));
const etatAU = etatDuDossier(lireJson(lit('chain/AU/step3-dossier.json'), null));

if (!api.nombre) erreurs.push('openapi.json illisible ou sans chemin');
if (!coffre.notes_total) erreurs.push('aucune note de volume trouvée');
if (!sources.retenues.length) erreurs.push('aucune couche retenue dans layers.json');
if (!ao.present) erreurs.push('chaîne AO absente');
if (!au.present) erreurs.push('chaîne AU absente');

console.log('--- site : état reconstruit depuis le dépôt ---');
console.log('endpoints        :', api.nombre);
console.log('notes (volumes)  :', coffre.notes_total, '· racine :', coffre.notes_racine);
console.log('tâches globales  :', coffre.taches.total, '· cochées :', coffre.taches.faites);
console.log('apprentissages   :', coffre.apprentissages);
console.log('couches retenues :', sources.retenues.length, '/ écartées :', sources.ecartees.length);
console.log('AO  maillons     :', ao.maillons.map((m) => m.n + (m.fait ? ' fait' : ' ouvert')).join(', '), '· état :', etatAO.atteint || 'aucun', '· plafond :', etatAO.plafond_atteint || '—');
console.log('AU  maillons     :', au.maillons.map((m) => m.n + (m.fait ? ' fait' : ' ouvert')).join(', '), '· état :', etatAU.atteint || 'aucun', '· plafond :', etatAU.plafond_atteint || '—');

if (erreurs.length) {
  console.error('ROUGE :', erreurs.join(' ; '));
  process.exit(1);
}
console.log('VERT : la page peut lire toutes ses sections.');
