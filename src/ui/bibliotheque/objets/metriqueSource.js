/**
 * Une mesure affichée dans une fiche : un libellé, une valeur déjà mise en
 * forme, et son unité quand la source en publie une.
 *
 * `valeur` est une chaîne : la fiche affiche ce que la source a publié, sans
 * reformatage qui donnerait l'illusion d'une précision supplémentaire.
 */
import { defineObjet } from './objet.js';

export default defineObjet({
  nom: 'metriqueSource',
  description: 'Une mesure publiée : libellé, valeur affichable, unité.',
  champs: [
    { nom: 'libelle', type: 'string', requis: true },
    { nom: 'valeur', type: 'string', requis: true },
    { nom: 'unite', type: 'string' },
    { nom: 'cle', type: 'string' },
  ],
});
