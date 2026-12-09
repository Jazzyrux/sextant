/**
 * Cas d'usage « sources » — couche 3 : une entrée du registre, mesurée.
 *
 * Le détail répond depuis l'instantané ; les mesures lourdes (clés distinctes,
 * statuts) ne tournent que sur demande explicite.
 */

import { cachedSnapshot, registry } from '../repositories/files.mjs';
import { sourceQueries } from '../repositories/probes.mjs';
import { runInWorker } from '../repositories/sqlite.mjs';
import { connectionById } from './connections.mjs';

/* Le compteur vient de l'instantané déjà mesuré : pas de second balayage du
 * carnet pour une valeur qu'on possède. */
export async function sourceDetail(id, { live = false } = {}) {
  const { sources } = registry();
  const entry = sources.find((source) => source.id === id);
  if (!entry) return null;

  const connection = connectionById(entry.connection);
  const answer = { ...entry };
  if (connection?.kind !== 'sqlite') return answer;

  const measured = cachedSnapshot(connection.id)?.sources?.find((row) => row.id === id);
  if (measured) answer.liveRows = measured.rows;
  const queries = sourceQueries(connection, entry, {
    rows: !measured,
    live,
  });

  const started = Date.now();
  const result = await runInWorker(connection, queries);
  if (queries.length) answer.measuredMs = Date.now() - started;
  if (!result.ok) answer.error = result.error;
  else {
    if (result.results.rows) answer.liveRows = Number(result.results.rows[0]?.rows ?? 0);
    if (result.results.keys) answer.keyCount = Number(result.results.keys[0]?.keys ?? 0);
    if (result.results.statuses) answer.statuses = result.results.statuses;
  }
  return answer;
}
