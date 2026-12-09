/**
 * Calcul pur de l'écran de contrôle : du mode de chargement au texte affiché
 * et à la pastille de l'en-tête. Le hook `use-etat.ts` n'écrit plus aucun
 * message ; un composant n'en contient aucun.
 */
import { heure } from './format.mjs';

export const TEXTE_CONNEXION = 'connexion…';
export const TEXTE_INJOIGNABLE = 'connexion impossible';

/** La pastille d'état de l'en-tête : une variante et un texte, rien de plus. */
export function pastilleDeMode(mode, texte) {
  if (mode === 'ok') return { variant: 'default', label: texte };
  if (mode === 'alerte') return { variant: 'destructive', label: texte };
  return { variant: 'secondary', label: texte };
}

export function texteAjour(date) {
  return `à jour · ${heure(date)}`;
}

export function texteNouvelleVersion(date) {
  return `nouvelle version · ${heure(date)}`;
}

export function texteHorsLigne(date) {
  return `hors ligne · dernier succès ${heure(date)}`;
}

/** Le message d'erreur quand aucune donnée n'a encore été lue. */
export function messageIndisponible(message) {
  return `Les données ne sont pas joignables (${message}). La page réessaie seule toutes les 30 s.`;
}
