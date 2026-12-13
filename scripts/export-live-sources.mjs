#!/usr/bin/env node
/**
 * Écrit le registre des flux vivants en paquets, à la demande.
 *
 * La page `/sources/` lisait `LIVE_SOURCES` par un import : le registre, ses
 * quatre JSON et leurs dépendances partaient donc dans le paquet JavaScript de
 * la page, 5,8 Mo d'un bloc, chargés avant le premier pixel. Le registre fait
 * pourtant des données, pas du code.
 *
 * Ce script écrit ces données dans `public/data/live-sources/` : un index et
 * des paquets de 200 entrées, chacun nettement sous 600 ko. Le build copie le
 * dossier tel quel, la page lit l'index au premier rendu puis les paquets ; le
 * paquet JavaScript ne porte plus que le code. Une seule source de vérité
 * reste `src/live/registry.mjs` — le relevé en est la copie, pas une seconde
 * liste : chaque entrée et chaque identifiant y est, dans l'ordre du registre.
 *
 * Usage :
 *   node scripts/export-live-sources.mjs           # écrit l'index et les paquets
 *   node scripts/export-live-sources.mjs --check   # vérifie qu'ils sont à jour
 */
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

import {
  LIVE_SOURCES,
  LIVE_SOURCE_AUDIT_DATE,
} from '../src/live/registry.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const dir = resolve(root, 'public/data/live-sources');
/** Le nombre d'entrées d'un paquet : 200 tient à ~170 ko, loin de 600 ko. */
const PAR_PAQUET = 200;

/** Le nom d'un paquet, trié : `live-sources/part-001`. */
function nomDuPaquet(index) {
  return `live-sources/part-${String(index + 1).padStart(3, '0')}`;
}

/**
 * L'index et les paquets du relevé. Chaque paquet porte ses entrées entières,
 * dans l'ordre du registre ; l'index porte le compte de chacun.
 * @returns {{index: object, paquets: Array<{nom: string, texte: string}>}}
 */
export function releveDesFlux() {
  const paquets = [];
  for (let debut = 0; debut < LIVE_SOURCES.length; debut += PAR_PAQUET) {
    const nom = nomDuPaquet(paquets.length);
    const sources = LIVE_SOURCES.slice(debut, debut + PAR_PAQUET);
    paquets.push({ nom, sources, texte: `${JSON.stringify({ nom, sources })}\n` });
  }
  return {
    index: {
      version: 1,
      auditDate: LIVE_SOURCE_AUDIT_DATE,
      count: LIVE_SOURCES.length,
      parPaquet: PAR_PAQUET,
      shards: paquets.map((paquet) => ({
        nom: paquet.nom,
        entrees: paquet.sources.length,
        octets: Buffer.byteLength(paquet.texte),
      })),
    },
    paquets,
  };
}

async function ecrire() {
  const { index, paquets } = releveDesFlux();
  await mkdir(dir, { recursive: true });
  for (const nom of await readdir(dir)) {
    if (nom.endsWith('.json')) await rm(resolve(dir, nom));
  }
  let octets = 0;
  let plusGros = 0;
  for (const paquet of paquets) {
    const fichier = `${paquet.nom.split('/')[1]}.json`;
    await writeFile(resolve(dir, fichier), paquet.texte);
    octets += Buffer.byteLength(paquet.texte);
    plusGros = Math.max(plusGros, Buffer.byteLength(paquet.texte));
  }
  await writeFile(resolve(dir, 'index.json'), `${JSON.stringify(index)}\n`);
  console.log(
    `relevé des flux écrit : ${index.count} entrées · ${paquets.length} paquets · ${octets} octets · plus gros paquet ${plusGros} octets · ${dir}`,
  );
}

async function verifier() {
  const { index, paquets } = releveDesFlux();
  let present = null;
  try {
    present = JSON.parse(await readFile(resolve(dir, 'index.json'), 'utf8'));
  } catch {
    present = null;
  }
  if (!present || JSON.stringify(present) !== JSON.stringify(index)) {
    console.error(
      `index des flux périmé ou absent : ${index.count} entrées attendues — lancer npm run live:sources`,
    );
    process.exit(1);
  }
  for (const paquet of paquets) {
    const fichier = `${paquet.nom.split('/')[1]}.json`;
    let texte = '';
    try {
      texte = await readFile(resolve(dir, fichier), 'utf8');
    } catch {
      texte = '';
    }
    if (texte !== paquet.texte) {
      console.error(`paquet périmé : ${fichier} — lancer npm run live:sources`);
      process.exit(1);
    }
  }
  const plusGros = Math.max(...paquets.map((p) => Buffer.byteLength(p.texte)));
  console.log(
    `relevé des flux à jour : ${index.count} entrées · ${paquets.length} paquets · plus gros ${plusGros} octets`,
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) await verifier();
  else await ecrire();
}
