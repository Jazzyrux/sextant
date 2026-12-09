/**
 * Accès aux sources de couches — couche 1 : HTTP, fichier, SQL.
 *
 * Le service de couches décide quel genre lire ; ce dépôt sait seulement
 * comment le lire et rend un corps déjà prêt à envoyer.
 */

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { DATA_DIR } from '../config.mjs';
import { runSql } from './sqlite.mjs';

export async function fetchHttpLayer(connection, layer) {
  const base = connection?.baseUrl || '';
  const url = new URL(layer.path || layer.url, base || undefined).toString();
  const response = await fetch(url, {
    headers: { Accept: 'application/json', ...(layer.headers || {}) },
    signal: AbortSignal.timeout(Number(layer.timeoutMs || 20_000)),
  });
  if (!response.ok) throw new Error(`amont ${response.status}`);
  return {
    contentType: response.headers.get('content-type') || 'application/json',
    body: await response.text(),
  };
}

export function queryLayerRows(connection, layer) {
  return runSql(connection, layer.sql, layer.params || []);
}

export function readFileLayer(layer) {
  const file = resolve(DATA_DIR, layer.file);
  if (!file.startsWith(resolve(DATA_DIR))) throw new Error('chemin hors du dossier de données');
  if (!existsSync(file)) throw new Error(`fichier absent : ${layer.file}`);
  return {
    contentType: layer.contentType || 'application/geo+json; charset=utf-8',
    body: readFileSync(file, 'utf8'),
  };
}
