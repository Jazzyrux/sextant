/**
 * Une ligne du catalogue live, telle que la liste la rend.
 *
 * L'objet ne calcule rien : il nomme les champs, fixe leur type et refuse
 * d'inventer ce que la source ne publie pas. `accent` et `glyphe` viennent du
 * registre de données ; `erreur` reste vide tant qu'aucune n'est connue.
 */
import { defineObjet } from './objet.js';

export default defineObjet({
  nom: 'entreeInventaire',
  description: 'Une source live dans la liste : identité, famille, protocole.',
  champs: [
    { nom: 'id', type: 'string', requis: true },
    { nom: 'nom', type: 'string', requis: true },
    { nom: 'famille', type: 'string' },
    { nom: 'protocole', type: 'string' },
    { nom: 'url', type: 'string' },
    { nom: 'accent', type: 'string' },
    { nom: 'glyphe', type: 'string' },
    { nom: 'dessinee', type: 'boolean' },
    { nom: 'erreur', type: 'string' },
  ],
});
