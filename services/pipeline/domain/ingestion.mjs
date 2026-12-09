/* Couche 2 — calcul pur sur l'état d'ingestion. Aucune entrée/sortie. */

/** Le débit se lit sur les lots réellement commités, pas sur une horloge. */
export function batchRate(file) {
  const batches = Array.isArray(file?.batches) ? file.batches : [];
  if (batches.length < 2) return { rowsPerSecond: 0, windowSeconds: 0 };
  const last = batches[batches.length - 1];
  const windowMs = 10 * 60_000;
  const cutoff = Date.parse(last.at || 0) - windowMs;
  const recent = batches.filter((batch) => Date.parse(batch.at || 0) >= cutoff);
  const first = recent[0] || batches[0];
  const seconds = (Date.parse(last.at || 0) - Date.parse(first.at || 0)) / 1000;
  const rows =
    Number(last.sourceRowsAfter || 0) - Number(first.sourceRowsAfter || 0);
  if (!(seconds > 0) || !(rows > 0)) return { rowsPerSecond: 0, windowSeconds: 0 };
  return { rowsPerSecond: rows / seconds, windowSeconds: seconds };
}
