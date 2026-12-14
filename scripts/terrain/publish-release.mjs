#!/usr/bin/env node
/**
 * terrain-publish — envoie les tuiles d'altitude dans la Release du tag fixe.
 *
 *   node scripts/terrain/publish-release.mjs terrain-2026-12 .tiles-cache
 *
 * Le jeton est celui d'Actions (`GH_TOKEN`), jamais un jeton personnel.
 * Les fichiers sont nommés à plat dans la Release : t<zoom>_<x>_<y>.png,
 * pour que le relais puisse les servir sans arborescence :
 *   /api/catalogue/asset?url=https://github.com/Jazzyrux/sextant/releases/download/terrain-2026-12/t9_260_180.png
 *
 * Une tuile déjà envoyée n'est pas renvoyée (comparaison des tailles), et
 * l'envoi se fait par paquets de 40 fichiers pour rester sous la limite gh.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const TAG = process.argv[2] || 'terrain-2026-12';
const DOSSIER = process.argv[3] || '.tiles-cache';

function gh(args, options = {}) {
  return execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options });
}

/** Liste des assets déjà publiés : nom -> taille. */
function assetsPublies() {
  try {
    const json = JSON.parse(gh(['release', 'view', TAG, '--json', 'assets']));
    const map = new Map();
    for (const a of json.assets || []) map.set(a.name, a.size);
    return map;
  } catch (error) {
    return null; // la Release n'existe pas encore
  }
}

function creerRelease() {
  try {
    gh(['release', 'view', TAG]);
    process.stdout.write(`Release ${TAG} déjà là\n`);
  } catch (error) {
    gh(['release', 'create', TAG, '--title', `Terrain ${TAG}`,
      '--notes', 'Tuiles d\'altitude ATLAS (RGE ALTI IGN, encodage 16 bits). Générées par terrain-release.yml.']);
    process.stdout.write(`Release ${TAG} créée\n`);
  }
}

const fichiers = [];
if (fs.existsSync(DOSSIER)) {
  for (const z of fs.readdirSync(DOSSIER)) {
    const d = path.join(DOSSIER, z);
    if (!fs.statSync(d).isDirectory()) continue;
    for (const f of fs.readdirSync(d)) {
      if (f.endsWith('.png')) fichiers.push({ chemin: path.join(d, f), nom: `t${z}_${f}` });
    }
  }
}
if (!fichiers.length) {
  process.stdout.write('aucune tuile à publier\n');
  process.exit(0);
}

creerRelease();
const deja = assetsPublies() || new Map();
const aEnvoyer = fichiers.filter((f) => {
  const taille = deja.get(f.nom);
  return taille === undefined || taille !== fs.statSync(f.chemin).size;
});

process.stdout.write(`${fichiers.length} tuile(s) sur le disque, ${aEnvoyer.length} à envoyer\n`);

let envoyees = 0;
for (let i = 0; i < aEnvoyer.length; i += 40) {
  const paquet = aEnvoyer.slice(i, i + 40);
  try {
    gh(['release', 'upload', TAG, ...paquet.map((f) => f.chemin), '--clobber'], { stdio: ['ignore', 'ignore', 'pipe'] });
    envoyees += paquet.length;
    process.stdout.write(`${envoyees} tuile(s) envoyée(s) · ${TAG}\n`);
  } catch (error) {
    process.stdout.write(`échec d'envoi (${paquet.length} fichiers) : ${String(error.stderr || error.message).slice(0, 400)}\n`);
  }
}

process.stdout.write(`\n${envoyees} tuile(s) publiée(s) sur ${fichiers.length} · Release ${TAG}\n`);
