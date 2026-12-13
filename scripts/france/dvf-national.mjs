#!/usr/bin/env node
/**
 * Lit un CSV DVF national et le range en deux tas : les ventes géolocalisées,
 * découpées par département dans le magasin, et les ventes sans coordonnée
 * publiée, gardées à part avec leurs colonnes réelles.
 *
 *   node scripts/france/dvf-national.mjs --annee 2026 --url <csv.gz>
 *
 * Une ligne sans coordonnée n'est jamais posée à (0,0) et jamais jetée : elle
 * part dans `sans-coordonnee/<annee>.jsonl`, avec commune, date, prix, surface
 * et type. Le magasin départemental garde le format à dix champs que lit
 * `dvf-morceaux.mjs`.
 */
import { createWriteStream, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createGunzip, createGzip } from 'node:zlib';
import { once } from 'node:events';
import path from 'node:path';
import { departementDe } from './dvf-decouper-national.mjs';

const RACINE = path.resolve(import.meta.dirname, '..', '..');
const STORE = path.join(RACINE, '.gev', 'france', 'dvf');
const SANS = path.join(RACINE, '.gev', 'france', 'dvf', 'sans-coordonnee');

const args = process.argv.slice(2);
const option = (nom) => {
  const i = args.indexOf(nom);
  return i >= 0 ? args[i + 1] : null;
};
const annee = String(option('--annee') || '2026');
const url = option('--url');

/** Un nombre, ou `null` : une case vide n'est pas zéro. */
const nombre = (texte) => {
  const brut = String(texte ?? '').trim();
  if (!brut) return null;
  const valeur = Number(brut.replace(',', '.'));
  return Number.isFinite(valeur) ? valeur : null;
};

/** Les champs d'une ligne CSV, guillemets compris. */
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

async function principal() {
  const source = url || JSON.parse(readFileSync(path.join(STORE, annee, 'manifeste.json'), 'utf8')).listes;
  if (!source) throw new Error(`pas d'URL pour ${annee}`);
  mkdirSync(path.join(STORE, annee), { recursive: true });
  mkdirSync(SANS, { recursive: true });

  const reponse = await fetch(source, { signal: AbortSignal.timeout(1_800_000) });
  if (!reponse.ok || !reponse.body) throw new Error(`CSV national HTTP ${reponse.status}`);

  const gunzip = createGunzip();
  const sorties = new Map();
  const comptes = new Map();
  const sans = createWriteStream(path.join(SANS, `${annee}.jsonl`));
  let lignes = 0;
  let sansCoordonnee = 0;
  let entete = false;
  let colonnes = null;

  const sortieDe = (dept) => {
    let flux = sorties.get(dept);
    if (!flux) {
      const fichier = createWriteStream(path.join(STORE, annee, `${dept}.jsonl.gz`));
      flux = createGzip();
      flux.pipe(fichier);
      sorties.set(dept, flux);
      comptes.set(dept, 0);
    }
    return flux;
  };

  const consommer = (async () => {
    let reste = '';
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
        const code = valeur('code_commune');
        if (lon === null || lat === null || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
          sansCoordonnee += 1;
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
          if (!sans.write(`${ligneSans}\n`)) await once(sans, 'drain');
          continue;
        }
        const dept = departementDe(code);
        if (!dept) throw new Error(`ligne ${lignes} : code commune illisible « ${code} »`);
        const flux = sortieDe(dept);
        comptes.set(dept, comptes.get(dept) + 1);
        const point = JSON.stringify([
          Number(lon.toFixed(6)),
          Number(lat.toFixed(6)),
          valeur('date_mutation'),
          valeur('nature_mutation'),
          nombre(valeur('valeur_fonciere')),
          valeur('nom_commune'),
          code,
          valeur('type_local'),
          nombre(valeur('surface_reelle_bati')),
          nombre(valeur('nombre_pieces_principales')),
        ]);
        if (!flux.write(`${point}\n`)) await once(flux, 'drain');
      }
    }
  })();

  for await (const morceau of reponse.body) {
    if (!gunzip.write(Buffer.from(morceau))) await once(gunzip, 'drain');
  }
  gunzip.end();
  await consommer;
  await new Promise((fini, echec) => sans.end((e) => (e ? echec(e) : fini())));
  await Promise.all(
    [...sorties.values()].map(
      (flux) => new Promise((fini, echec) => flux.end((e) => (e ? echec(e) : fini()))),
    ),
  );

  const geolocalisees = [...comptes.values()].reduce((somme, n) => somme + n, 0);
  console.log(
    JSON.stringify(
      {
        ok: geolocalisees + sansCoordonnee === lignes,
        annee,
        lignes,
        geolocalisees,
        sansCoordonnee,
        departements: comptes.size,
      },
      null,
      1,
    ),
  );
}

await principal();
