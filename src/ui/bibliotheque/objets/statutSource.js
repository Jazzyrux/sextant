/**
 * Le statut d'une source ou d'une couche, en un mot et une tonalité.
 *
 * Quatre états seulement : une source dessine, elle est chargée mais ne dessine
 * rien, elle a échoué, ou le serveur qui la sert n'est pas là. Aucun état
 * « inconnu » : une entrée sans statut n'en a pas, et le composant n'affiche
 * alors rien plutôt qu'un point gris qui ne veut rien dire.
 */
import { defineObjet } from './objet.js';

export default defineObjet({
  nom: 'statutSource',
  description: 'État d’une source : actif, vide, erreur ou serveur absent.',
  champs: [
    {
      nom: 'etat',
      type: 'enum',
      valeurs: ['actif', 'vide', 'erreur', 'absent'],
      requis: true,
    },
    { nom: 'texte', type: 'string' },
    { nom: 'ton', type: 'enum', valeurs: ['neutre', 'positif', 'negatif'] },
    { nom: 'detail', type: 'string' },
  ],
});

const TEXTES = Object.freeze({
  actif: 'Active',
  vide: 'Aucune donnée',
  erreur: 'Échec',
  absent: 'Serveur requis',
});

const TONS = Object.freeze({
  actif: 'positif',
  vide: 'neutre',
  erreur: 'negatif',
  absent: 'neutre',
});

/** Le statut d'une ligne, déduit de ce qu'elle publie — jamais supposé. */
export function statutDeLigne(ligne) {
  const entree = ligne && typeof ligne === 'object' ? ligne : {};
  const etat = entree.erreur
    ? 'erreur'
    : entree.absent
      ? 'absent'
      : Number(entree.points) > 0
        ? 'actif'
        : 'vide';
  return {
    etat,
    texte: TEXTES[etat],
    ton: TONS[etat],
    detail: entree.erreur || '',
  };
}
