#!/usr/bin/env node
/**
 * Relit les sources DVF et garde les ventes sans coordonnée publiée.
 *
 *   node scripts/france/dvf-sans-coordonnee.mjs --annees 2021,2022,2023,2024,2025
 *
 * Le magasin des ventes géolocalisées ne porte que les lignes posées à une
 * coordonnée. Ces lignes-ci ne sont ni posées à (0,0) ni jetées : elles sortent
 * avec leurs colonnes réelles (commune, code commune, date, prix, surface,
 * type, pièces, mutation) dans `sans-coordonnee/<annee>.jsonl`, puis en
 * morceaux publiés sous 20 Mio avec un index et un sha256 par morceau.
 */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, readdirSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { createGunzip } from 'node:zlib';
import { departementDe } from './dvf-decouper-national.mjs';

const RACINE = path.resolve(import.meta.dirname, '..', '..');
const STORE = path.join(RACINE, '.gev', 'france', 'dvf');
const SANS = path.join(STORE, 'sans-coordonnee');
const OUT = path.join(RACINE, 'public', 'data', 'layers', 'france-dvf');
const BASE = 'https://files.data.gouv.fr/geo-dvf/latest/csv';
const MAX_MORCEAU = 20 * 1024 * 1024;
// La marge couvre l'en-tête du morceau : un morceau doit tenir sous 20 Mio,
// en-tête compris.
const LIMITE_TAMPON = MAX_MORCEAU - 4096;

const args = process.argv.slice(2);
const option = (nom) => {
  const i = args.indexOf(nom);
  return i >= 0 ? args[i + 1] : null;
};
const annees = (option('--annees') || '2021,2022,2023,2024,2025')
  .split(',')
  .map((a) => a.trim())
  .filter(Boolean);

const nombre = (texte) => {
  const brut = String(texte ?? '').trim();
  if (!brut) return null;
  const valeur = Number(brut.replace(',', '.'));
  return Number.isFinite(valeur) ? valeur : null;
};

function decouperLigne(ligne) {
  const champs = [];
  let courant = '';
  let entreGuillemets = false;
  for (let i = 0; i < ligne.length; i += 1) {
    const c = ligne[i];
    if (entreGuillemets) {
      if (c === '"' && ligne[i + 1] === '"') {
        courant += '"';
        i += 1;
      } else if (c === '"') entreGuillemets = false;
      else courant += c;
    } else if (c === '"') entreGuillemets = true;
    else if (c === ',') {
      champs.push(courant);
      courant = '';
    } else courant += c;
  }
  champs.push(courant);
  return champs;
}

/** Les départements lus pour un millésime : ceux du magasin. */
function departementsDe(annee) {
  const dossier = path.join(STORE, annee);
  if (!existsSync(dossier)) return [];
  return readdirSync(dossier)
    .filter((nom) => /\.jsonl\.gz$/.test(nom) && !nom.startsWith('FXX'))
    .map((nom) => nom.replace(/\.jsonl\.gz$/, ''))
    .sort();
}

/** Lit un CSV départemental et écrit ses lignes sans coordonnée. */
async function lireDepartement(annee, dept, sortie) {
  const url = `${BASE}/${annee}/departements/${dept}.csv.gz`;
  const reponse = await fetch(url, { signal: AbortSignal.timeout(600_000) });
  if (!reponse.ok || !reponse.body) throw new Error(`${dept}-${annee} : HTTP ${reponse.status}`);
  const gunzip = createGunzip();
  let entete = false;
  let colonnes = null;
  let sans = 0;
  let lignes = 0;
  let reste = '';

  const consommer = (async () => {
    for await (const bloc of gunzip) {
      reste += bloc.toString('utf8');
      const lignesBloc = reste.split('\n');
      reste = lignesBloc.pop() ?? '';
      for (const ligne of lignesBloc) {
        if (!ligne) continue;
        if (!entete) {
          entete = true;
          colonnes = new Map(
            decouperLigne(ligne.replace(/^\uFEFF/, '')).map((nom, index) => [nom, index]),
          );
          continue;
        }
        lignes += 1;
        const champs = decouperLigne(ligne);
        const valeur = (nom) => {
          const index = colonnes.get(nom);
          return index === undefined ? '' : (champs[index] ?? '');
        };
        const lon = nombre(valeur('longitude'));
        const lat = nombre(valeur('latitude'));
        if (lon !== null && lat !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) continue;
        sans += 1;
        const code = valeur('code_commune');
        const ligneSans = JSON.stringify({
          commune: valeur('nom_commune') || null,
          codeCommune: code || null,
          departement: departementDe(code),
          date: valeur('date_mutation') || null,
          nature: valeur('nature_mutation') || null,
          prix: nombre(valeur('valeur_fonciere')),
          surface: nombre(valeur('surface_reelle_bati')),
          type: valeur('type_local') || null,
          pieces: nombre(valeur('nombre_pieces_principales')),
          mutation: valeur('id_mutation') || null,
        });
        if (!sortie.write(`${ligneSans}\n`)) await once(sortie, 'drain');
      }
    }
  })();

  for await (const morceau of reponse.body) {
    if (!gunzip.write(Buffer.from(morceau))) await once(gunzip, 'drain');
  }
  gunzip.end();
  await consommer;
  return { lignes, sans };
}

/** Écrit les morceaux publiés : un index, des morceaux sous 20 Mio, un sha256. */
async function publier() {
  const morceaux = [];
  let tampon = [];
  let taille = 0;
  let total = 0;
  const parAnnee = {};
  const parDepartement = {};

  const ecrire = () => {
    if (!tampon.length) return;
    const numero = String(morceaux.length + 1).padStart(2, '0');
    const nom = `sans-coordonnee.part-${numero}.json`;
    const buffer = Buffer.from(
      `{"objects":${tampon.length},"features":[${tampon.join(',')}]}`,
    );
    if (buffer.byteLength > MAX_MORCEAU) throw new Error(`${nom} dépasse 20 Mio`);
    writeFileSync(path.join(OUT, nom), buffer);
    morceaux.push({
      file: nom,
      objects: tampon.length,
      bytes: buffer.byteLength,
      sha256: createHash('sha256').update(buffer).digest('hex'),
    });
    tampon = [];
    taille = 0;
  };

  for (const annee of annees) {
    const fichier = path.join(SANS, `${annee}.jsonl`);
    if (!existsSync(fichier)) continue;
    // Un fichier écrit par une version précédente peut être gzippé : on lit
    // les deux octets de tête et on décompresse si besoin.
    const tete = await readFile(fichier).then((b) => b.subarray(0, 2));
    const flux = createReadStream(fichier).pipe(
      tete[0] === 0x1f && tete[1] === 0x8b ? createGunzip() : new PassThrough(),
    );
    let reste = '';
    for await (const bloc of flux) {
      reste += bloc.toString('utf8');
      const lignes = reste.split('\n');
      reste = lignes.pop() ?? '';
      for (const ligne of lignes) {
        if (!ligne) continue;
        const objet = JSON.parse(ligne);
        objet.annee = annee;
        total += 1;
        parAnnee[annee] = (parAnnee[annee] || 0) + 1;
        const dept = objet.departement || 'inconnu';
        parDepartement[dept] = (parDepartement[dept] || 0) + 1;
        const texte = JSON.stringify(objet);
        // Le compte est en octets, pas en caractères : un nom de commune
        // accentué pèse deux octets et ferait déborder le morceau.
        const octets = Buffer.byteLength(texte) + 1;
        if (taille + octets > LIMITE_TAMPON) ecrire();
        tampon.push(texte);
        taille += octets;
      }
    }
  }
  ecrire();

  const index = {
    ok: total > 0,
    id: 'france-dvf-sans-coordonnee',
    label: 'Ventes DVF sans coordonnée publiée',
    count: total,
    parts: morceaux,
    totalBytes: morceaux.reduce((somme, m) => somme + m.bytes, 0),
    parAnnee,
    parDepartement,
    note:
      'Ces ventes n’ont pas de coordonnée publiée : elles ne sont jamais posées à (0,0). ' +
      'Elles restent lisibles par commune, avec leur date, leur prix, leur surface et leur type.',
    sourceUrl: 'https://files.data.gouv.fr/geo-dvf/latest/csv/',
    licence: 'Licence Ouverte 2.0',
    updatedAt: new Date().toISOString(),
  };
  await writeFile(path.join(OUT, 'sans-coordonnee.parts.json'), `${JSON.stringify(index, null, 1)}\n`);
  return index;
}

async function principal() {
  await mkdir(SANS, { recursive: true });
  for (const annee of annees) {
    const fichier = path.join(SANS, `${annee}.jsonl`);
    if (existsSync(fichier)) {
      console.log(`${annee} déjà relu`);
      continue;
    }
    const sortie = createWriteStream(fichier);
    // Le fichier s'écrit en clair : c'est un journal de travail, relu par
    // `publier()` et jamais servi tel quel.
    const gzip = new PassThrough();
    gzip.pipe(sortie);
    let sans = 0;
    let lignes = 0;
    for (const dept of departementsDe(annee)) {
      try {
        const r = await lireDepartement(annee, dept, gzip);
        sans += r.sans;
        lignes += r.lignes;
      } catch (error) {
        console.log(`${dept}-${annee} ÉCHEC : ${String(error?.message || error).slice(0, 160)}`);
      }
    }
    // Le flux de sortie se ferme par le pipe : le fermer deux fois lève.
    await new Promise((fini, echec) => gzip.end((e) => (e ? echec(e) : fini())));
    await once(sortie, 'finish');
    console.log(`${annee} : ${lignes} lignes lues, ${sans} sans coordonnée`);
  }
  const index = await publier();
  console.log(
    JSON.stringify({ ventes: index.count, morceaux: index.parts.length, octets: index.totalBytes }, null, 1),
  );
}

await principal();
