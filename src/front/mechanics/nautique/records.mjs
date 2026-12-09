/**
 * Calcul pur de la lecture des données du parcours nautique : ce qui, dans une
 * charge utile, est un enregistrement utilisable. L'accès réseau et les
 * fichiers restent dans `data/`.
 */

/** Un enregistrement utilisable : un identifiant et deux coordonnées finies. */
export function isRecord(value) {
  return (
    Boolean(value) &&
    typeof value.id === 'string' &&
    Number.isFinite(value.lat) &&
    Number.isFinite(value.lon)
  );
}

/** Les enregistrements d'une charge utile, sans filtre : forme brute. */
export function recordsOf(payload) {
  return Array.isArray(payload?.records) ? payload.records : [];
}

/** Les enregistrements utilisables d'une charge utile. */
export function usableRecords(payload) {
  return recordsOf(payload).filter(isRecord);
}

/** La date de lecture d'une charge utile, en ISO, ou `null`. */
export function fetchedAtOf(payload) {
  return Number.isFinite(payload?.fetchedAt) ? new Date(payload.fetchedAt).toISOString() : null;
}
