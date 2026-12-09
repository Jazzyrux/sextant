/**
 * Calcul pur de l'écran de contrôle : une date, une heure, une pastille.
 *
 * Aucun accès aux données, aucun rendu, aucune dépendance React : ces
 * fonctions se testent seules.
 */

/** Une date ISO lisible en français ; une date illisible s'écrit « date inconnue ». */
export function quand(iso) {
  if (!iso) return 'date inconnue';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'date inconnue';
  return date.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
}

/** L'heure seule, pour l'horodatage du dernier succès. */
export function heure(date) {
  return date.toLocaleTimeString('fr-FR', { hour12: false });
}

/**
 * La taille d'un fichier en kilo-octets, telle que la carte des chaînes
 * l'écrit déjà ; une taille non finie ne s'invente pas.
 */
export function tailleKo(octets) {
  if (!Number.isFinite(Number(octets)) || octets === null || octets === '') return null;
  return `${Math.round(Number(octets) / 102.4) / 10} Ko`;
}

/**
 * La pastille d'une conclusion : verte sur une preuve de succès, rouge sur un
 * échec explicite, neutre sur tout le reste.
 */
export function pastille(valeur) {
  const v = String(valeur || '').toLowerCase();
  if (['success', 'vert'].includes(v)) return { variant: 'default', label: valeur || 'inconnu' };
  if (['failure', 'rouge', 'timed_out', 'cancelled'].includes(v))
    return { variant: 'destructive', label: valeur || 'inconnu' };
  return { variant: 'secondary', label: valeur || 'inconnu' };
}
