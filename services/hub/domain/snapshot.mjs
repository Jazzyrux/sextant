/**
 * Calcul pur — couche 2 : un instantané est-il périmé ?
 *
 * Aucune lecture de fichier, aucun réseau : on compare deux dates.
 */

import { SNAPSHOT_TTL_MS } from '../config.mjs';

export function isStale(snapshot) {
  if (!snapshot?.builtAt) return true;
  return Date.now() - Date.parse(snapshot.builtAt) > SNAPSHOT_TTL_MS;
}
