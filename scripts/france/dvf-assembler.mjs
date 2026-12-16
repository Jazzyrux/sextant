#!/usr/bin/env node
/**
 * Assemble la DVF de tous les millésimes lus en une seule couche posée.
 *
 * Entrées :
 *   public/data/layers/france/dvf/<annee>/par-departement.json   la mesure publiée
 *   .gev/france/dvf/<annee>/<dept>.grille.json                   la maille exacte du département
 *
 * Sorties :
 *   public/data/layers/fr-dvf-sales.json            la chaleur posée (compte + prix au m²)
 *   public/data/layers/france/dvf/index.json        un millésime par entrée, son compte, ses octets
 *   public/data/layers/france/dvf/par-departement.json  un département par entrée, tous millésimes
 *
 * Le prix au m² d'une maille est celui des ventes réelles de la maille : somme
 * des valeurs foncières divisée par la somme des surfaces bâties renseignées.
 * Une maille sans surface renseignée ne publie pas de prix, elle ne le devine
 * pas. Le compte de la couche est le nombre de ventes géolocalisées lues, jamais
 * le nombre de mailles.
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const RACINE = path.resolve(import.meta.dirname, '..', '..');
const PUBLIE = path.join(RACINE, 'public', 'data', 'layers');
const DVF = path.join(PUBLIE, 'france', 'dvf');
const MAGASIN = path.join(RACINE, '.gev', 'france', 'dvf');
const PAS = 0.05;

const lire = (chemin) => JSON.parse(readFileSync(chemin, 'utf8'));
const ecrire = (chemin, valeur) => {
  mkdirSync(path.dirname(chemin), { recursive: true });
  writeFileSync(chemin, `${JSON.stringify(valeur)}\n`);
};

const annees = readdirSync(DVF, { withFileTypes: true })
  .filter((entree) => entree.isDirectory() && /^\d{4}$/.test(entree.name))
  .map((entree) => entree.name)
  .sort();

if (!annees.length) {
  console.error('Aucun millésime publié sous', DVF);
  process.exitCode = 1;
  process.exit();
}

const grille = new Map();
const parAnnee = [];
const parDepartement = new Map();
let ventes = 0;
let lignes = 0;
let sansCoordonnee = 0;
let mutations = 0;
let octets = 0;
let departementsLus = 0;
const echecs = [];

for (const annee of annees) {
  const manifesteAnnee = lire(path.join(DVF, annee, 'par-departement.json'));
  const cellules = new Map();
  for (const mesure of manifesteAnnee.departements || []) {
    if (mesure.error) {
      echecs.push({ annee, code: mesure.code, error: mesure.error, luLe: mesure.luLe });
      continue;
    }
    const fichier = path.join(MAGASIN, annee, `${mesure.code}.grille.json`);
    if (!existsSync(fichier)) {
      echecs.push({
        annee,
        code: mesure.code,
        error: `maille absente du magasin : ${path.relative(RACINE, fichier)}`,
        luLe: mesure.luLe,
      });
      continue;
    }
    departementsLus += 1;
    ventes += mesure.geolocalisees || 0;
    lignes += mesure.lignes || 0;
    sansCoordonnee += mesure.sansCoordonnee || 0;
    mutations += mesure.mutations || 0;
    octets += mesure.octets || 0;
    const brut = lire(fichier);
    for (const [cle, valeur] of Object.entries(brut)) {
      const cellule = typeof valeur === 'number' ? { c: valeur, v: 0, s: 0 } : valeur;
      const cumul = cellules.get(cle) || { c: 0, v: 0, s: 0 };
      cumul.c += Number(cellule.c) || 0;
      cumul.v += Number(cellule.v) || 0;
      cumul.s += Number(cellule.s) || 0;
      cellules.set(cle, cumul);
      const national = grille.get(cle) || { c: 0, v: 0, s: 0 };
      national.c += Number(cellule.c) || 0;
      national.v += Number(cellule.v) || 0;
      national.s += Number(cellule.s) || 0;
      grille.set(cle, national);
    }
    const existant = parDepartement.get(mesure.code) || {
      code: mesure.code,
      ventes: 0,
      lignes: 0,
      sansCoordonnee: 0,
      mutations: 0,
      millesimes: {},
    };
    existant.ventes += mesure.geolocalisees || 0;
    existant.lignes += mesure.lignes || 0;
    existant.sansCoordonnee += mesure.sansCoordonnee || 0;
    existant.mutations += mesure.mutations || 0;
    existant.millesimes[annee] = mesure.geolocalisees || 0;
    parDepartement.set(mesure.code, existant);
  }
  parAnnee.push({
    annee,
    departements: (manifesteAnnee.departements || []).filter((m) => !m.error).length,
    lignes: manifesteAnnee.totaux?.lignes ?? null,
    ventes: manifesteAnnee.totaux?.geolocalisees ?? null,
    sansCoordonnee: manifesteAnnee.totaux?.sansCoordonnee ?? null,
    mutations: manifesteAnnee.totaux?.mutations ?? null,
    octets: manifesteAnnee.totaux?.octets ?? null,
    cellules: cellules.size,
    luLe: manifesteAnnee.luLe,
    sourceUrl: `${manifesteAnnee.listes || `https://files.data.gouv.fr/geo-dvf/latest/csv/${annee}/departements/`}`,
  });
}

/**
 * L'échelle publiée : les prix au m² réels des mailles, coupés aux percentiles
 * 5 et 95 pour que la légende reste lisible — une vente de 1 m² à 2 M€/m²
 * existe, elle ne doit pas écraser toute la palette. Les valeurs publiées
 * restent brutes.
 */
function echelleDes(points) {
  const prix = points
    .map((point) => point.prixM2)
    .filter((valeur) => typeof valeur === 'number' && valeur > 0)
    .sort((a, b) => a - b);
  const percentile = (part) => prix[Math.min(prix.length - 1, Math.floor(prix.length * part))] ?? null;
  const ventes = points.map((point) => point.count).sort((a, b) => a - b);
  return {
    champ: 'prixM2',
    unite: '€/m²',
    min: prix[0] ?? null,
    max: prix.at(-1) ?? null,
    p05: percentile(0.05),
    p95: percentile(0.95),
    maillesAvecPrix: prix.length,
    taille: {
      champ: 'count',
      unite: 'ventes',
      min: ventes[0] ?? null,
      max: ventes.at(-1) ?? null,
    },
  };
}

const points = [...grille.entries()]
  .map(([cle, cellule]) => {
    const [ix, iy] = cle.split(':').map(Number);
    const prixM2 = cellule.s > 0 ? Math.round((cellule.v / cellule.s) * 100) / 100 : null;
    return {
      lon: Number(((ix + 0.5) * PAS).toFixed(4)),
      lat: Number(((iy + 0.5) * PAS).toFixed(4)),
      count: cellule.c,
      prixM2,
      title:
        prixM2 === null
          ? `${cellule.c} vente${cellule.c > 1 ? 's' : ''}`
          : `${cellule.c} vente${cellule.c > 1 ? 's' : ''} · ${prixM2.toLocaleString('fr-FR')} €/m²`,
      meta:
        `DVF ${annees[0]}–${annees.at(-1)} · maille ${Math.round(PAS * 111000)} m` +
        (prixM2 === null ? ' · surface non renseignée' : ' · prix au m² des ventes de la maille'),
    };
  })
  .sort((a, b) => b.count - a.count);

const luLe = parAnnee
  .map((annee) => annee.luLe)
  .filter(Boolean)
  .sort()
  .at(-1);

const sommeMailles = points.reduce((somme, point) => somme + point.count, 0);
if (sommeMailles !== ventes) {
  console.error(
    `La maille porte ${sommeMailles} ventes, les départements en annoncent ${ventes}`,
  );
  process.exitCode = 1;
  process.exit();
}

const couche = {
  ok: echecs.length === 0,
  id: 'fr-dvf-sales',
  label: 'Ventes immobilières géolocalisées (DVF)',
  unit: 'points',
  count: ventes,
  sourceUrl: 'https://files.data.gouv.fr/geo-dvf/latest/csv/',
  license: 'Licence Ouverte 2.0',
  attribution:
    `Demandes de valeurs foncières géolocalisées — ${annees.length} millésimes ` +
    `(${annees[0]} à ${annees.at(-1)}), ${departementsLus} lectures départementales ` +
    `entières, ${ventes.toLocaleString('fr-FR')} ventes géolocalisées posées — ` +
    `https://www.data.gouv.fr ; la maille de ${PAS}° porte le compte de ses ventes réelles ` +
    `et leur prix au m² (valeur foncière ÷ surface bâtie renseignée)`,
  readAt: Date.parse(luLe),
  pas: PAS,
  maille: { pas: PAS, cellules: points.length },
  echelle: echelleDes(points),
  millesimes: parAnnee.map((annee) => ({
    annee: annee.annee,
    ventes: annee.ventes,
    cellules: annee.cellules,
    luLe: annee.luLe,
  })),
  points,
};

ecrire(path.join(PUBLIE, 'fr-dvf-sales.json'), couche);
ecrire(path.join(DVF, 'index.json'), {
  id: 'fr-dvf-sales',
  luLe,
  pas: PAS,
  millesimes: parAnnee,
  departementsLus,
  ventes,
  lignes,
  sansCoordonnee,
  mutations,
  octets,
  cellules: points.length,
  failed: echecs,
  sourceUrl: 'https://files.data.gouv.fr/geo-dvf/latest/csv/',
  licence: 'Licence Ouverte 2.0',
});
ecrire(path.join(DVF, 'par-departement.json'), {
  id: 'fr-dvf-sales',
  luLe,
  millesimes: annees,
  departements: [...parDepartement.values()].sort((a, b) =>
    a.code.localeCompare(b.code),
  ),
  ventes,
  lignes,
  sansCoordonnee,
  mutations,
});

console.log(
  JSON.stringify(
    {
      ok: echecs.length === 0,
      millesimes: annees,
      departementsLus,
      ventes,
      lignes,
      sansCoordonnee,
      mutations,
      octets,
      cellules: points.length,
      bytes: statSync(path.join(PUBLIE, 'fr-dvf-sales.json')).size,
      failed: echecs.length,
    },
    null,
    1,
  ),
);
