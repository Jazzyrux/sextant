#!/usr/bin/env node
/**
 * Découpe un millésime DVF lu en un seul fichier national en fichiers
 * départementaux, pour que `dvf-morceaux.mjs` le publie comme les autres.
 *
 *   node scripts/france/dvf-decouper-national.mjs --annee 2026
 *
 * Le fichier national s'appelle `FXX.jsonl.gz` : le lecteur DVF ne connaît pas
 * de département pour un fichier qui les porte tous. Chaque ligne garde son
 * `code_commune` ; le département est ses deux premiers caractères, ou trois
 * pour l'outre-mer (971 à 976). Aucune ligne n'est jetée : une ligne sans code
 * commune lisible s'arrête avec son numéro.
 */
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { createGunzip, createGzip } from 'node:zlib';

const RACINE = path.resolve(import.meta.dirname, '..', '..');
const STORE = path.join(RACINE, '.gev', 'france', 'dvf');

const args = process.argv.slice(2);
const option = (nom) => {
  const i = args.indexOf(nom);
  return i >= 0 ? args[i + 1] : null;
};
const annee = String(option('--annee') || '2026');

/** Le département d'un code commune : deux chiffres, ou trois pour l'outre-mer. */
export function departementDe(code) {
  const texte = String(code || '').toUpperCase();
  if (/^2[AB]/.test(texte)) return texte.slice(0, 2);
  if (/^97[1-6]/.test(texte)) return texte.slice(0, 3);
  if (/^\d{2}/.test(texte)) return texte.slice(0, 2);
  return null;
}

async function principal() {
  const source = path.join(STORE, annee, 'FXX.jsonl.gz');
  if (!existsSync(source)) {
    console.log(JSON.stringify({ ok: false, raison: `pas de fichier national pour ${annee}` }));
    return;
  }
  await mkdir(path.join(STORE, annee), { recursive: true });
  const flux = createReadStream(source).pipe(createGunzip());
  const sorties = new Map();
  const comptes = new Map();
  let lignes = 0;

  const sortieDe = (dept) => {
    let sortie = sorties.get(dept);
    if (!sortie) {
      // Le magasin est gzippé comme la source : le lecteur des morceaux attend
      // un `.jsonl.gz`, pas du texte brut.
      sortie = createWriteStream(path.join(STORE, annee, `${dept}.jsonl.gz`));
      const gzip = createGzip();
      gzip.pipe(sortie);
      sortie = gzip;
      sorties.set(dept, sortie);
      comptes.set(dept, 0);
    }
    return sortie;
  };

  for await (const ligne of createInterface({ input: flux, crlfDelay: Infinity })) {
    if (!ligne) continue;
    lignes += 1;
    const champs = JSON.parse(ligne);
    const dept = departementDe(champs[6]);
    if (!dept) throw new Error(`ligne ${lignes} : code commune illisible « ${champs[6]} »`);
    const sortie = sortieDe(dept);
    comptes.set(dept, comptes.get(dept) + 1);
    if (!sortie.write(`${ligne}\n`)) await new Promise((fini) => sortie.once('drain', fini));
  }
  await Promise.all(
    [...sorties.values()].map(
      (sortie) => new Promise((fini, echec) => sortie.end((e) => (e ? echec(e) : fini()))),
    ),
  );
  const total = [...comptes.values()].reduce((somme, n) => somme + n, 0);
  console.log(
    JSON.stringify(
      {
        ok: total === lignes,
        annee,
        lignes,
        departements: comptes.size,
        ecrit: total,
        plusGros: [...comptes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3),
      },
      null,
      1,
    ),
  );
}

// Le module s'importe sans effet de bord : `dvf-national.mjs` lui prend
// `departementDe` sans relancer un découpage.
const lanceDirectement =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (lanceDirectement) await principal();
