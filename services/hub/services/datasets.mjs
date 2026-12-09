/**
 * Cas d'usage « jeux de données » — couche 3 : assembler le catalogue.
 *
 * Chaque nombre vient d'un COUNT mesuré. Les instantanés périmés se relancent
 * en tâche de fond ; la réponse dit toujours ce qui est prêt et ce qui pend.
 */

import { DATA_DIR, SNAPSHOT_TTL_MS } from '../config.mjs';
import { cachedSnapshot, registry } from '../repositories/files.mjs';
import { building, buildSnapshot } from '../repositories/snapshots.mjs';
import { runSql } from '../repositories/sqlite.mjs';
import { isStale } from '../domain/snapshot.mjs';
import { connectionById } from './connections.mjs';

export function aggregateValue(entry) {
  const failed = (error) => ({
    id: entry.id,
    label: entry.label,
    country: entry.country || null,
    connection: entry.connection || null,
    unit: entry.unit || null,
    licence: entry.licence || null,
    url: entry.url || null,
    value: null,
    error: String(error?.message || error),
  });
  if (!entry.sql) return failed('aucune requête déclarée');
  const connection = connectionById(entry.connection);
  if (!connection) return failed(`connexion inconnue : ${entry.connection}`);
  try {
    const rows = runSql(connection, entry.sql, entry.params || []);
    const row = rows[0] || {};
    const value = Number(row[entry.valueColumn || 'value']);
    if (!Number.isFinite(value)) return failed('la requête ne renvoie pas de valeur numérique');
    return {
      id: entry.id,
      label: entry.label,
      country: entry.country || null,
      connection: connection.id,
      unit: entry.unit || row.unit || null,
      licence: entry.licence || row.licence || null,
      url: entry.url || row.url || null,
      asOf: row.as_of || row.asOf || null,
      publishedAt: row.published_at || row.publishedAt || null,
      value,
      note: entry.note || row.note || null,
      sql: entry.sql,
    };
  } catch (error) {
    return failed(error);
  }
}

export function listAggregates() {
  const { sources } = registry();
  return {
    generatedAt: new Date().toISOString(),
    aggregates: sources
      .filter((entry) => (entry.kind || 'register') === 'aggregate')
      .map(aggregateValue),
  };
}

export function buildDatasets({ wait = false } = {}) {
  const { connections, sources } = registry();
  const sqlite = connections.filter((connection) => connection.kind === 'sqlite');
  const snapshots = new Map();
  let building_any = false;

  for (const connection of sqlite) {
    const snapshot = cachedSnapshot(connection.id);
    snapshots.set(connection.id, snapshot);
    if (!snapshot || isStale(snapshot)) {
      if (snapshot) {
        buildSnapshot(connection).catch(() => {});
        building_any = true;
      } else if (wait) {
        /* first call may block: the page is not worth a wrong zero */
      } else {
        buildSnapshot(connection).catch(() => {});
        building_any = true;
      }
    }
  }

  const books = sqlite.map((connection) => {
    const snapshot = snapshots.get(connection.id);
    return {
      id: connection.id,
      label: connection.label || connection.id,
      path: connection.path,
      rows: snapshot ? snapshot.total : null,
      sources: snapshot ? snapshot.sources.length : null,
      bytes: snapshot ? snapshot.bytes : null,
      builtAt: snapshot?.builtAt || null,
      building: !snapshot || building_any,
      error: snapshot?.error || null,
      note: connection.note || null,
    };
  });

  const rows = new Map();
  for (const [id, snapshot] of snapshots)
    if (snapshot?.sources) for (const entry of snapshot.sources) rows.set(entry.id, entry.rows);

  const catalog = sources.map((entry) => {
    const base = {
      id: entry.id,
      label: entry.label || entry.id,
      country: entry.country || null,
      operator: entry.operator || null,
      connection: entry.connection || null,
      kind: entry.kind || 'register',
      licence: entry.licence || null,
      url: entry.url || null,
      note: entry.note || null,
      importedAt: entry.importedAt || null,
    };
    if (base.kind !== 'register') return base;
    const present = rows.has(entry.id);
    return {
      ...base,
      rows: present ? rows.get(entry.id) : 0,
      present,
      share: null,
    };
  });

  for (const book of books) {
    const total = book.rows || 0;
    if (!total) continue;
    for (const entry of catalog)
      if (entry.connection === book.id && entry.rows != null)
        entry.share = entry.rows / total;
  }

  const aggregates = sources
    .filter((entry) => (entry.kind || 'register') === 'aggregate')
    .map(aggregateValue);

  const pending = [...building.keys()];
  return {
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    ready: building_any === false && books.every((book) => book.rows !== null),
    pending,
    hub: {
      dataDir: DATA_DIR,
      connections: connections.length,
      sources: sources.length,
      layers: registry().layers.length,
      snapshotTtlMs: SNAPSHOT_TTL_MS,
      method:
        'Chaque nombre est un COUNT exécuté par le hub sur la connexion déclarée ; ' +
        'aucune valeur n’est écrite dans le code. Un agrégat officiel est une requête ' +
        'nommée sur une table de référence datée.',
    },
    books,
    sources: catalog,
    aggregates,
  };
}
