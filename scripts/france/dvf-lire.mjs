#!/usr/bin/env node
/**
 * Lit la DVF entière, département par département, et pose les ventes sur la carte.
 *
 * Usage : node scripts/france/dvf-lire.mjs [--only 01,2A] [--annee 2025] [--force]
 *
 * Chaque fichier départemental est lu jusqu'à sa dernière ligne : aucune ligne
 * n'est écartée, aucune page n'est coupée. Une ligne sans coordonnée publiée est
 * comptée (`sansCoordonnee`) et n'est jamais posée à (0, 0). Un département en
 * échec est nommé avec son statut HTTP et les autres continuent.
 *
 * Ce que le script écrit :
 *   .gev/france/dvf/<annee>/<dept>.jsonl.gz         les points exacts, non versionnés
 *   .gev/france/dvf/<annee>/<dept>.resultat.json    la mesure du département
 *   .gev/france/dvf/<annee>/<dept>.grille.json      la maille du département
 *   public/data/layers/france/dvf/<annee>/par-departement.json  la mesure publiée
 *   public/data/layers/fr-dvf-sales.json            la couche posée sur la carte
 *
 * Le script est reprenable : un département déjà mesuré est relu depuis son
 * résultat et n'est pas retéléchargé, sauf `--force`.
 */
import { createGunzip } from 'node:zlib';
import { once } from 'node:events';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  statSync,
} from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

const RACINE = path.resolve(import.meta.dirname, '..', '..');
const ANNEE_PAR_DEFAUT = '2025';
const PAS_MAILLE = 0.05;
const DEBUT = Date.now();

const args = process.argv.slice(2);
const lireOption = (nom) => {
  const index = args.indexOf(nom);
  return index >= 0 ? args[index + 1] : null;
};
const ANNEE = lireOption('--annee') || ANNEE_PAR_DEFAUT;
const FICHIER_NATIONAL = lireOption('--fichier');
const CODE_NATIONAL = 'FXX';
const FORCE = args.includes('--force');
const BASE_URL = 'https://files.data.gouv.fr/geo-dvf/latest/csv';

const MAGASIN = path.join(RACINE, '.gev', 'france', 'dvf', ANNEE);
const PUBLIE = path.join(RACINE, 'public', 'data', 'layers');

/** Les fichiers départementaux réellement publiés pour le millésime. */
export async function listerDepartements(annee = ANNEE) {
  const url = `${BASE_URL}/${annee}/departements/`;
  const reponse = await fetch(url);
  if (!reponse.ok) {
    throw new Error(`Liste ${annee} indisponible : HTTP ${reponse.status}`);
  }
  const html = await reponse.text();
  const codes = new Set();
  for (const trouve of html.matchAll(/>([0-9]{1,3}[AB]?)\.csv\.gz</g)) {
    codes.add(trouve[1]);
  }
  return { url, codes: [...codes].sort() };
}

/** Découpe une ligne CSV en respectant les guillemets. */
function decouperLigne(ligne) {
  const champs = [];
  let champ = '';
  let entreGuillemets = false;
  for (let i = 0; i < ligne.length; i += 1) {
    const c = ligne[i];
    if (entreGuillemets) {
      if (c === '"') {
        if (ligne[i + 1] === '"') {
          champ += '"';
          i += 1;
        } else entreGuillemets = false;
      } else champ += c;
    } else if (c === '"') entreGuillemets = true;
    else if (c === ',') {
      champs.push(champ);
      champ = '';
    } else champ += c;
  }
  champs.push(champ);
  return champs;
}

const nombre = (texte) => {
  if (texte === undefined || texte === null || texte === '') return null;
  const valeur = Number(texte);
  return Number.isFinite(valeur) ? valeur : null;
};

/** Une cellule de grille, que la forme lue soit l'ancienne (compte seul) ou la neuve. */
export function normaliserCellule(brut) {
  if (typeof brut === 'number') return { c: brut, v: 0, s: 0 };
  return { c: Number(brut?.c) || 0, v: Number(brut?.v) || 0, s: Number(brut?.s) || 0 };
}

/** Clé de maille et centre de la cellule. */
export function cellulesDe(lon, lat, pas = PAS_MAILLE) {
  const ix = Math.floor(lon / pas);
  const iy = Math.floor(lat / pas);
  const cle = `${ix}:${iy}`;
  const centre = [Number(((ix + 0.5) * pas).toFixed(6)), Number(((iy + 0.5) * pas).toFixed(6))];
  return { cle, centre };
}

async function lireDepartement(code) {
  const url = FICHIER_NATIONAL || `${BASE_URL}/${ANNEE}/departements/${code}.csv.gz`;
  const dossierDepartement = MAGASIN;
  const fichierResultat = path.join(dossierDepartement, `${code}.resultat.json`);
  const fichierStore = path.join(dossierDepartement, `${code}.jsonl.gz`);
  const fichierGrille = path.join(dossierDepartement, `${code}.grille.json`);

  if (!FORCE && existsSync(fichierResultat) && existsSync(fichierStore) && existsSync(fichierGrille)) {
    const mesure = JSON.parse(readFileSync(fichierResultat, 'utf8'));
    const grille = JSON.parse(readFileSync(fichierGrille, 'utf8'));
    return { mesure, grille, dejaLu: true };
  }

  const debut = Date.now();
  const reponse = await fetch(url);
  if (!reponse.ok) {
    const mesure = {
      code,
      url,
      http: reponse.status,
      error: `HTTP ${reponse.status} ${reponse.statusText || ''}`.trim(),
      luLe: new Date().toISOString(),
    };
    writeFileSync(fichierResultat, `${JSON.stringify(mesure, null, 2)}\n`);
    return { mesure, grille: {}, dejaLu: false };
  }

  const gunzip = createGunzip();
  const lignes = createInterface({ input: gunzip, crlfDelay: Infinity });

  let octets = 0;
  let lignesLues = 0;
  let geolocalisees = 0;
  let sansCoordonnee = 0;
  let entete = null;
  let colonnes = null;
  const mutations = new Set();
  const grille = new Map();
  const points = [];

  const consommer = (async () => {
    for await (const ligne of lignes) {
      if (!ligne) continue;
      if (!entete) {
        entete = ligne;
        colonnes = new Map(
          decouperLigne(ligne.replace(/^\uFEFF/, '')).map((nom, index) => [nom, index]),
        );
        continue;
      }
      lignesLues += 1;
      const champs = decouperLigne(ligne);
      const valeur = (nom) => {
        const index = colonnes.get(nom);
        return index === undefined ? '' : (champs[index] ?? '');
      };
      const idMutation = valeur('id_mutation');
      if (idMutation) mutations.add(idMutation);
      const lon = nombre(valeur('longitude'));
      const lat = nombre(valeur('latitude'));
      if (lon === null || lat === null || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
        sansCoordonnee += 1;
        continue;
      }
      geolocalisees += 1;
      const prix = nombre(valeur('valeur_fonciere'));
      const surface = nombre(valeur('surface_reelle_bati'));
      const { cle, centre } = cellulesDe(lon, lat);
      // La cellule garde son compte, et la somme des prix et des surfaces des
      // ventes qui portent les deux : le prix au mètre carré publié est celui
      // des ventes réelles de la cellule, jamais une moyenne de moyennes.
      const cellule = grille.get(cle) || { c: 0, v: 0, s: 0 };
      cellule.c += 1;
      if (prix !== null && surface !== null && surface > 0) {
        cellule.v += prix;
        cellule.s += surface;
      }
      grille.set(cle, cellule);
      points.push([
        Number(lon.toFixed(6)),
        Number(lat.toFixed(6)),
        valeur('date_mutation'),
        valeur('nature_mutation'),
        prix,
        valeur('nom_commune'),
        valeur('code_commune'),
        valeur('type_local'),
        surface,
        nombre(valeur('nombre_pieces_principales')),
      ]);
    }
  })();

  for await (const morceau of reponse.body) {
    octets += morceau.byteLength;
    if (!gunzip.write(Buffer.from(morceau))) await once(gunzip, 'drain');
  }
  gunzip.end();
  await consommer;

  const lignesStore = points.map((point) => JSON.stringify(point));
  const gzip = (await import('node:zlib')).gzipSync(Buffer.from(lignesStore.join('\n')), { level: 6 });
  writeFileSync(fichierStore, gzip);

  const mesure = {
    code,
    url,
    http: reponse.status,
    contentType: reponse.headers.get('content-type') || null,
    octets,
    entete: entete ? entete.replace(/^\uFEFF/, '') : null,
    lignes: lignesLues,
    geolocalisees,
    sansCoordonnee,
    mutations: mutations.size,
    storeBytes: gzip.byteLength,
    seconds: Math.round((Date.now() - debut) / 100) / 10,
    luLe: new Date().toISOString(),
    error: null,
  };
  writeFileSync(fichierResultat, `${JSON.stringify(mesure, null, 2)}\n`);
  writeFileSync(fichierGrille, `${JSON.stringify(Object.fromEntries(grille))}\n`);
  return { mesure, grille: Object.fromEntries(grille), dejaLu: false };
}

function ecrireJson(chemin, valeur) {
  mkdirSync(path.dirname(chemin), { recursive: true });
  writeFileSync(chemin, `${JSON.stringify(valeur, null, 2)}\n`);
}

function poidsDossier(dossier) {
  let octets = 0;
  let fichiers = 0;
  for (const nom of readdirSync(dossier)) {
    const stats = statSync(path.join(dossier, nom));
    if (stats.isFile()) {
      octets += stats.size;
      fichiers += 1;
    }
  }
  return { octets, fichiers };
}

async function principal() {
  mkdirSync(MAGASIN, { recursive: true });
  if (FICHIER_NATIONAL) {
    const { mesure } = await lireDepartement(CODE_NATIONAL);
    const toutes = [mesure];
    const totaux = {
      departements: 1,
      departementsLus: mesure.error ? 0 : 1,
      lignes: mesure.lignes || 0,
      geolocalisees: mesure.geolocalisees || 0,
      sansCoordonnee: mesure.sansCoordonnee || 0,
      mutations: mesure.mutations || 0,
      octets: mesure.octets || 0,
      storeBytes: mesure.storeBytes || 0,
      secondes: Math.round((Date.now() - DEBUT) / 1000),
    };
    const luLe = new Date().toISOString();
    const manifeste = {
      ok: !mesure.error,
      id: 'fr-dvf-sales',
      annee: ANNEE,
      pas: PAS_MAILLE,
      luLe,
      listes: FICHIER_NATIONAL,
      fichierNational: true,
      cellules: 0,
      departements: toutes,
      failed: mesure.error ? [{ code: CODE_NATIONAL, error: mesure.error, luLe }] : [],
      totaux,
      magasin: poidsDossier(MAGASIN),
    };
    ecrireJson(path.join(MAGASIN, 'manifeste.json'), manifeste);
    ecrireJson(path.join(PUBLIE, 'france', 'dvf', ANNEE, 'par-departement.json'), {
      ...manifeste,
      sourceUrl: FICHIER_NATIONAL,
      licence: 'Licence Ouverte 2.0',
    });
    console.log(
      JSON.stringify(
        {
          ok: !mesure.error,
          annee: ANNEE,
          fichier: FICHIER_NATIONAL,
          lignes: mesure.lignes,
          geolocalisees: mesure.geolocalisees,
          sansCoordonnee: mesure.sansCoordonnee,
          mutations: mesure.mutations,
          octets: mesure.octets,
          secondes: totaux.secondes,
        },
        null,
        2,
      ),
    );
    return;
  }
  const listed = await listerDepartements(ANNEE);
  const only = lireOption('--only');
  const codes = only
    ? only.split(',').map((code) => code.trim()).filter(Boolean)
    : listed.codes;
  console.log(`${ANNEE} : ${listed.codes.length} départements publiés, ${codes.length} à lire`);

  const mesures = [];
  const grille = new Map();
  for (const code of codes) {
    try {
      const { mesure, grille: grilleDepartement, dejaLu } = await lireDepartement(code);
      mesures.push(mesure);
      for (const [cle, brut] of Object.entries(grilleDepartement)) {
        const cellule = normaliserCellule(brut);
        const cumul = grille.get(cle) || { c: 0, v: 0, s: 0 };
        cumul.c += cellule.c;
        cumul.v += cellule.v;
        cumul.s += cellule.s;
        grille.set(cle, cumul);
      }
      if (mesure.error) console.log(`${code} échec : ${mesure.error}`);
      else
        console.log(
          `${code} ${dejaLu ? 'déjà lu' : `${mesure.seconds}s`} : ${mesure.lignes} lignes, ` +
            `${mesure.geolocalisees} posées, ${mesure.sansCoordonnee} sans coordonnée, ` +
            `${mesure.mutations} mutations, ${(mesure.octets / 1024 / 1024).toFixed(1)} Mo`,
        );
    } catch (error) {
      const mesure = {
        code,
        error: String(error?.message || error).slice(0, 300),
        luLe: new Date().toISOString(),
      };
      mesures.push(mesure);
      writeFileSync(
        path.join(MAGASIN, `${code}.resultat.json`),
        `${JSON.stringify(mesure, null, 2)}\n`,
      );
      console.log(`${code} échec : ${mesure.error}`);
    }
  }

  // On relit les mesures de tous les départements déjà faits, pour que la
  // publication soit toujours celle de la passe complète, même après `--only`.
  const toutes = [];
  for (const code of listed.codes) {
    const fichier = path.join(MAGASIN, `${code}.resultat.json`);
    if (!existsSync(fichier)) continue;
    toutes.push(JSON.parse(readFileSync(fichier, 'utf8')));
    const fichierGrille = path.join(MAGASIN, `${code}.grille.json`);
    if (existsSync(fichierGrille) && !codes.includes(code)) {
      for (const [cle, brut] of Object.entries(JSON.parse(readFileSync(fichierGrille, 'utf8')))) {
        const cellule = normaliserCellule(brut);
        const cumul = grille.get(cle) || { c: 0, v: 0, s: 0 };
        cumul.c += cellule.c;
        cumul.v += cellule.v;
        cumul.s += cellule.s;
        grille.set(cle, cumul);
      }
    }
  }

  const ok = toutes.filter((mesure) => !mesure.error);
  const failed = toutes.filter((mesure) => mesure.error);
  const totaux = {
    departements: toutes.length,
    departementsLus: ok.length,
    lignes: ok.reduce((somme, mesure) => somme + (mesure.lignes || 0), 0),
    geolocalisees: ok.reduce((somme, mesure) => somme + (mesure.geolocalisees || 0), 0),
    sansCoordonnee: ok.reduce((somme, mesure) => somme + (mesure.sansCoordonnee || 0), 0),
    mutations: ok.reduce((somme, mesure) => somme + (mesure.mutations || 0), 0),
    octets: ok.reduce((somme, mesure) => somme + (mesure.octets || 0), 0),
    storeBytes: ok.reduce((somme, mesure) => somme + (mesure.storeBytes || 0), 0),
    secondes: Math.round((Date.now() - DEBUT) / 1000),
  };
  const luLe = new Date().toISOString();

  const magasin = poidsDossier(MAGASIN);
  const manifeste = {
    ok: failed.length === 0,
    id: 'fr-dvf-sales',
    annee: ANNEE,
    pas: PAS_MAILLE,
    luLe,
    listes: listed.url,
    cellules: grille.size,
    departements: toutes,
    failed: failed.map((mesure) => ({ code: mesure.code, error: mesure.error, luLe: mesure.luLe })),
    totaux,
    magasin,
  };
  ecrireJson(path.join(MAGASIN, 'manifeste.json'), manifeste);
  ecrireJson(path.join(PUBLIE, 'france', 'dvf', ANNEE, 'par-departement.json'), {
    ...manifeste,
    sourceUrl: `${BASE_URL}/${ANNEE}/departements/`,
    licence: 'Licence Ouverte 2.0',
  });

  const points = [...grille.entries()]
    .map(([cle, brut]) => {
      const [ix, iy] = cle.split(':').map(Number);
      const cellule = normaliserCellule(brut);
      const prixM2 =
        cellule.s > 0 ? Math.round((cellule.v / cellule.s) * 100) / 100 : null;
      return {
        lon: Number(((ix + 0.5) * PAS_MAILLE).toFixed(4)),
        lat: Number(((iy + 0.5) * PAS_MAILLE).toFixed(4)),
        count: cellule.c,
        titreParDefaut: null,
        prixM2,
        title: `${cellule.c} vente${cellule.c > 1 ? 's' : ''}`,
        meta:
          `DVF ${ANNEE} · maille ${Math.round(PAS_MAILLE * 111000)} m` +
          (prixM2 === null ? ' · prix au m² non publié' : ` · ${prixM2} €/m²`),
      };
    })
    .sort((a, b) => b.count - a.count);

  ecrireJson(path.join(PUBLIE, 'fr-dvf-sales.json'), {
    ok: failed.length === 0,
    id: 'fr-dvf-sales',
    label: 'Ventes immobilières géolocalisées (DVF)',
    unit: 'points',
    count: totaux.geolocalisees,
    sourceUrl: `${BASE_URL}/${ANNEE}/departements/`,
    license: 'Licence Ouverte 2.0',
    attribution:
      `Demandes de valeurs foncières géolocalisées — millésime ${ANNEE}, ` +
      `${ok.length} départements publiés lus en entier — https://www.data.gouv.fr ; ` +
      `la maille de ${PAS_MAILLE}° est comptée sur les ${totaux.geolocalisees} ventes géolocalisées réelles`,
    readAt: Date.parse(luLe),
    pas: PAS_MAILLE,
    maille: { pas: PAS_MAILLE, cellules: points.length },
    points,
  });

  console.log(
    JSON.stringify(
      {
        ok: failed.length === 0,
        annee: ANNEE,
        departementsLus: ok.length,
        lignes: totaux.lignes,
        geolocalisees: totaux.geolocalisees,
        sansCoordonnee: totaux.sansCoordonnee,
        mutations: totaux.mutations,
        octets: totaux.octets,
        cellules: points.length,
        failed: manifeste.failed,
        secondes: totaux.secondes,
        magasin,
      },
      null,
      2,
    ),
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  principal().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
