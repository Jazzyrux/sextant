/**
 * Calcul pur du bandeau de périmètre : les deux exemples retenus de chaque
 * côté. Aucun rendu, aucune dépendance.
 */

export const STRIP_ITEMS = 2;

/** Les exemples affichés par le bandeau : ce qui est traité, ce qui ne l'est pas. */
export function stripItems(domain) {
  return {
    handles: (domain?.handles || []).slice(0, STRIP_ITEMS),
    rejects: (domain?.rejects || []).slice(0, STRIP_ITEMS),
  };
}
