#!/usr/bin/env node
/**
 * Démonstration réelle de la chaîne « empreintes → volumes → image », sans Revit.
 *
 *   node mcp/sextant-3d/empreintes-demo.mjs                       # quartier de test
 *   node mcp/sextant-3d/empreintes-demo.mjs --entree export.geojson
 *   node mcp/sextant-3d/empreintes-demo.mjs --lod 2 --geojson artifacts/empreintes.geojson
 *
 * `--entree` accepte un export Overpass (`out geom;`), un FeatureCollection ou
 * un tableau de Features. Sans entrée, le quartier de test est synthétique et le
 * SVG porte `data-sources="fixture"` : ce n'est pas une ville réelle.
 *
 * Le script écrit le SVG, imprime un résumé JSON sur stdout et sort en erreur
 * si aucune empreinte ne porte de hauteur publiée — un rendu vide ne doit pas
 * passer pour un succès.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  extruderEmpreintes,
  quartierDeTest,
  versGeoJson3D,
} from './empreintes.mjs';
import { rendreIsometrique } from './projection.mjs';
import { rendrePng } from './rasteriser.mjs';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const RACINE = path.resolve(ICI, '..', '..');
const args = process.argv.slice(2);
const valeurDe = (drapeau, defaut) => {
  const index = args.indexOf(drapeau);
  return index >= 0 && args[index + 1] ? args[index + 1] : defaut;
};

const ENTREE = valeurDe('--entree', null);
const SORTIE = valeurDe('--sortie', 'artifacts/empreintes-3d.svg');
const GEOJSON = valeurDe('--geojson', null);
const PNG = valeurDe('--png', null);
const TITRE = valeurDe('--titre', 'Empreintes extrudées');
const LOD = Number(valeurDe('--lod', '1')) === 2 ? 2 : 1;
const LARGEUR = Number(valeurDe('--largeur', '1280'));
const HAUTEUR = Number(valeurDe('--hauteur', '900'));

function cheminDansLeDepot(relatif) {
  const cible = path.resolve(RACINE, relatif);
  if (cible !== RACINE && !cible.startsWith(RACINE + path.sep))
    throw new Error(`sortie hors du dépôt : ${relatif}`);
  return cible;
}

function ecrire(relatif, contenu) {
  const cible = cheminDansLeDepot(relatif);
  mkdirSync(path.dirname(cible), { recursive: true });
  writeFileSync(cible, contenu);
  return { chemin: path.relative(RACINE, cible).split(path.sep).join('/'), octets: Buffer.byteLength(contenu) };
}

const collection = ENTREE
  ? JSON.parse(readFileSync(path.resolve(RACINE, ENTREE), 'utf8'))
  : quartierDeTest();
const sources = [ENTREE ? `fichier:${ENTREE}` : 'fixture'];

const resultat = extruderEmpreintes(collection, { niveauDetail: LOD });
if (resultat.etat !== 'ok') {
  console.error(
    JSON.stringify(
      {
        etat: resultat.etat,
        sources,
        comptes: resultat.comptes,
        erreur:
          'aucune empreinte ne porte de hauteur publiée (height / building:height / building:levels) : aucun volume fabriqué',
      },
      null,
      2,
    ),
  );
  process.exit(1);
}

const svg = rendreIsometrique(resultat.primitives, {
  largeur: LARGEUR,
  hauteur: HAUTEUR,
  titre: TITRE,
  sources,
  note: ENTREE
    ? 'Volumes extrudés depuis des empreintes publiées ; hauteur jamais inventée.'
    : 'Quartier de test synthétique — pas une ville réelle.',
});
const fichierSvg = ecrire(SORTIE, svg.svg);
const sortie = {
  etat: 'ok',
  sources,
  svg: fichierSvg,
  primitives: svg.boites,
  polygones: svg.polygones,
  categories: svg.categories,
  niveaux: svg.niveaux,
  mesh: {
    sommets: resultat.maillage.vertices.length,
    faces: resultat.maillage.faces.length,
  },
  comptes: resultat.comptes,
  aireTotale: Math.round(resultat.aireTotale),
  hauteurMax: resultat.hauteurMax,
  origine: { lat: Number(resultat.origine.lat.toFixed(6)), lon: Number(resultat.origine.lon.toFixed(6)) },
};

if (GEOJSON) {
  const geo = versGeoJson3D(resultat);
  sortie.geojson = ecrire(GEOJSON, JSON.stringify(geo, null, 1));
}
if (PNG) {
  const png = rendrePng(resultat.primitives, { largeur: LARGEUR, hauteur: HAUTEUR });
  sortie.png = { ...ecrire(PNG, png.png), polygones: png.polygones };
}

console.log(JSON.stringify(sortie, null, 2));
