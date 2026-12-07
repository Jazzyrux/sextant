/**
 * Un élément d'un modèle Revit, tel qu'un pont MCP le publie.
 *
 * Le pont rend une ligne par élément réellement présent dans le modèle ouvert :
 * identité, catégorie, famille, type, niveau. Aucun champ n'est dérivé, aucune
 * coordonnée n'est ajoutée — un élément sans étendue publiée reste sans étendue,
 * et c'est l'objet de la géométrie (`boiteMetres`) qui le dit, pas cet objet.
 */
import { defineObjet } from './objet.js';

export default defineObjet({
  nom: 'elementRevit',
  description:
    "Un élément du modèle Revit : identité, catégorie, famille, type, niveau, et s'il a une étendue publiée.",
  champs: [
    { nom: 'elementId', type: 'string', requis: true, libelle: 'Id' },
    { nom: 'categorie', type: 'string', libelle: 'Catégorie' },
    { nom: 'famille', type: 'string', libelle: 'Famille' },
    { nom: 'type', type: 'string', libelle: 'Type' },
    { nom: 'niveau', type: 'string', libelle: 'Niveau' },
    { nom: 'workset', type: 'string', libelle: 'Workset' },
    { nom: 'dessine', type: 'boolean', libelle: 'Étendue publiée' },
  ],
});

/**
 * La ligne de pont (`category`, `family`, `level`, …) vers cet objet.
 *
 * `dessine` vient de la géométrie : il vaut vrai seulement si le pont a publié
 * une étendue pour cet élément. Un élément sans étendue reste dans la liste et
 * n'entre pas dans la scène — il n'est ni caché ni complété.
 *
 * @param {object} ligne
 * @param {Set<string>} dessines identifiants des éléments qui ont une étendue
 */
export function depuisPont(ligne, dessines = new Set()) {
  const id = ligne?.elementId ?? ligne?.uniqueId ?? '';
  return {
    elementId: String(id),
    categorie: ligne?.category ?? '',
    famille: ligne?.family ?? '',
    type: ligne?.type ?? '',
    niveau: ligne?.level ?? '',
    workset: ligne?.workset ?? '',
    dessine: dessines.has(String(id)),
  };
}
