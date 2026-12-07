/**
 * L'état des filtres du catalogue, et sa lecture.
 *
 * Un filtre vide vaut « toutes les sources » : c'est l'absence de valeur, pas
 * une valeur par défaut qui ressemblerait à une sélection. `actif` dit si un
 * filtre réduit la liste, `resume` compte les critères posés.
 */
import { defineObjet } from './objet.js';

const filtre = defineObjet({
  nom: 'filtreSource',
  description: 'Recherche, famille, protocole et « dessinées » du catalogue.',
  champs: [
    { nom: 'recherche', type: 'string' },
    { nom: 'famille', type: 'string' },
    { nom: 'protocole', type: 'string' },
    { nom: 'dessinees', type: 'boolean' },
  ],
});

export default filtre;

/** Ce que le bouton « Effacer les filtres » doit annoncer. */
export function resumeFiltre(source) {
  const filtre = normaliserFiltre(source);
  const criteres = [
    filtre.recherche ? `« ${filtre.recherche} »` : '',
    filtre.famille,
    filtre.protocole,
    filtre.dessinees ? 'dessinées' : '',
  ].filter(Boolean);
  return { actif: criteres.length > 0, count: criteres.length, criteres };
}

export function normaliserFiltre(source) {
  const entree = filtre.creer(source);
  return {
    recherche: entree.recherche || '',
    famille: entree.famille || '',
    protocole: entree.protocole || '',
    dessinees: entree.dessinees === true,
  };
}
