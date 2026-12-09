/**
 * Cas d'usage « couches » — couche 3 : catalogue et données servies.
 *
 * La couche déclare son genre ; le service choisit le dépôt qui sait le lire
 * et ne renvoie jamais un corps vide pour une couche absente.
 */

import { featureCollectionBody } from '../domain/features.mjs';
import { registry } from '../repositories/files.mjs';
import {
  fetchHttpLayer,
  queryLayerRows,
  readFileLayer,
} from '../repositories/layer-source.mjs';
import { connectionById } from './connections.mjs';

export function findLayer(id) {
  return registry().layers.find((layer) => layer.id === id) || null;
}

export function listLayers() {
  const { layers, connections } = registry();
  return {
    generatedAt: new Date().toISOString(),
    layers: layers.map((layer) => ({
      id: layer.id,
      label: layer.label || layer.id,
      kind: layer.kind,
      connection: layer.connection || null,
      licence: layer.licence || null,
      country: layer.country || null,
      note: layer.note || null,
      available: connections.some((connection) => connection.id === layer.connection),
      source: layer.kind === 'http' ? layer.path || layer.url : layer.sql || layer.file,
    })),
  };
}

export async function layerPayload(layer) {
  if (layer.kind === 'http') {
    const connection = connectionById(layer.connection);
    return fetchHttpLayer(connection, layer);
  }
  if (layer.kind === 'sql') {
    const connection = connectionById(layer.connection);
    if (!connection) throw new Error(`connexion inconnue : ${layer.connection}`);
    const rows = queryLayerRows(connection, layer);
    return {
      contentType: 'application/geo+json; charset=utf-8',
      body: featureCollectionBody(rows),
    };
  }
  if (layer.kind === 'file') return readFileLayer(layer);
  throw new Error(`type de couche inconnu : ${layer.kind}`);
}
