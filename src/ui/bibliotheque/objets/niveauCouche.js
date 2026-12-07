/**
 * Une couche live dans la liste des couches.
 *
 * `mode` est la représentation réellement demandée au globe — points exacts ou
 * champ de densité — et `mesure` la clé de la mesure de chaleur, vide quand la
 * couche n'en publie pas. Une couche désactivée garde son mode : elle reste
 * décrite, elle n'est simplement plus dessinée.
 */
import { defineObjet } from './objet.js';

export default defineObjet({
  nom: 'niveauCouche',
  description: 'Une couche live : identité, mode de rendu, mesure, volume.',
  champs: [
    { nom: 'id', type: 'string', requis: true },
    { nom: 'nom', type: 'string', requis: true },
    { nom: 'famille', type: 'string' },
    { nom: 'mode', type: 'enum', valeurs: ['points', 'heat'] },
    { nom: 'mesure', type: 'string' },
    { nom: 'mesureB', type: 'string' },
    { nom: 'active', type: 'boolean' },
    { nom: 'points', type: 'number' },
    { nom: 'accent', type: 'string' },
    { nom: 'glyphe', type: 'string' },
    { nom: 'erreur', type: 'string' },
  ],
});
