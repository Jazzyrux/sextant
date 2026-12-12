#!/usr/bin/env node
/**
 * Contrôle reproductible du modèle « une couche mondiale par indicateur ».
 *
 * Vérifie, sans navigateur :
 *  - que les identifiants exposés sont ceux des indicateurs, pas des sources ;
 *  - qu'aucune couche exposée n'est une couche pays ;
 *  - que chaque source appartient à un seul indicateur ;
 *  - que les trois nouvelles sources Paris ont bien atterri dans leur couche
 *    mondiale, avec un seul layerId et plusieurs pays/licences par couche.
 *
 *   node scripts/atlas-global-model-check.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

import {
  ATLAS_LAYERS,
  ATLAS_SOURCE_LAYERS,
  readCachedSnapshot,
} from '../services/pipeline/atlas.mjs';
import { ATLAS_LAYERS as CLIENT_LAYERS } from '../src/layers/atlas/registry.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const REPORT = path.join(ROOT, '.gev-logs/atlas-global-model-check.json');
const additions = Object.freeze({
  schools: ['fr-paris-schools'],
  'public-parking': ['fr-paris-public-parking'],
  'bike-share': ['no-rogaland-bike-share'],
});
// After consolidation: the atlas no longer publishes the duplicate
// `companies` snapshot (15 sources, ~52k points). The live business book is
// the single company source, so the remaining atlas keeps 49 indicators.
const expectedBefore = Object.freeze({ layers: 49, sources: 84, points: 90000 });

const exposedIds = ATLAS_LAYERS.map((layer) => layer.id);
const sourceIds = ATLAS_SOURCE_LAYERS.map((source) => source.id);
const sourceSet = new Set(sourceIds);
const exposedSet = new Set(exposedIds);
const clientIds = CLIENT_LAYERS.map((layer) => layer.id).sort();

const sourceCollisions = exposedIds.filter((id) => sourceSet.has(id));
const duplicateExposed = exposedIds.filter(
  (id, index) => exposedIds.indexOf(id) !== index,
);
const nonWorldLayers = ATLAS_LAYERS.filter(
  (layer) => layer.country !== 'WORLD',
).map((layer) => layer.id);
const clientMismatch =
  JSON.stringify(clientIds) !== JSON.stringify([...exposedIds].sort());

const sourceOwnership = new Map();
for (const source of ATLAS_SOURCE_LAYERS)
  sourceOwnership.set(source.id, source.indicator);

const sourceOutsideIndicator = ATLAS_SOURCE_LAYERS.filter(
  (source) => !exposedSet.has(source.indicator),
).map((source) => source.id);

const indicatorResults = {};
let totalPoints = 0;
for (const layer of ATLAS_LAYERS) {
  const snapshot = readCachedSnapshot(layer.id);
  const points = Array.isArray(snapshot?.points) ? snapshot.points : [];
  totalPoints += points.length;
  const bySource = {};
  const byCountry = {};
  for (const point of points) {
    const sourceId = point.sourceLayerId || '(absent)';
    bySource[sourceId] = (bySource[sourceId] || 0) + 1;
    const country = point.country || '(absent)';
    byCountry[country] = (byCountry[country] || 0) + 1;
  }
  indicatorResults[layer.id] = {
    sources: Object.keys(bySource),
    countries: Object.keys(byCountry),
    points: points.length,
    sourceCount: layer.members.length,
  };
}

const additionResults = {};
for (const [indicatorId, sourceIdsToAdd] of Object.entries(additions)) {
  const layer = ATLAS_LAYERS.find((entry) => entry.id === indicatorId);
  if (!layer) throw new Error(`indicateur absent : ${indicatorId}`);
  const snapshot = readCachedSnapshot(indicatorId);
  const points = snapshot?.points || [];
  const sourcePoints = points.filter((point) =>
    sourceIdsToAdd.includes(point.sourceLayerId),
  );
  const wrongLayer = points
    .filter((point) => point.layerId !== indicatorId)
    .map((point) => point.layerId);
  const countries = [...new Set(points.map((point) => point.country))].sort();
  const licences = [...new Set(points.map((point) => point.licence))].sort();
  const requiredFields = [
    'country',
    'source',
    'licence',
    'level',
    'levelLabel',
    'sourceLayerId',
  ];
  const missingFields = points
    .filter((point) =>
      requiredFields.some(
        (field) => point[field] === undefined || point[field] === null,
      ),
    )
    .slice(0, 5);
  if (missingFields.length)
    throw new Error(`${indicatorId} : provenance incomplète sur un point`);
  const result = {
    indicator: indicatorId,
    addedSources: sourceIdsToAdd,
    total: snapshot?.count || 0,
    addedPoints: sourcePoints.length,
    layerIds: [...new Set(points.map((point) => point.layerId))],
    sourceLayerIds: [...new Set(points.map((point) => point.sourceLayerId))],
    countries,
    licences,
    missingFields: missingFields.length,
    wrongLayer: wrongLayer.slice(0, 5),
  };
  if (result.total <= 0) throw new Error(`${indicatorId} vide`);
  if (result.addedPoints <= 0)
    throw new Error(`${indicatorId} ne contient pas les points ajoutés`);
  if (result.layerIds.length !== 1 || result.layerIds[0] !== indicatorId)
    throw new Error(`${indicatorId} fuit vers une autre couche`);
  if (result.sourceLayerIds.length < 2)
    throw new Error(`${indicatorId} n'a pas deux sources`);
  if (countries.length < 2)
    throw new Error(`${indicatorId} n'a pas deux pays`);
  additionResults[indicatorId] = result;
}

if (sourceCollisions.length)
  throw new Error(
    `des sources sont exposées comme couches : ${sourceCollisions.join(', ')}`,
  );
if (duplicateExposed.length)
  throw new Error(`couches dupliquées : ${duplicateExposed.join(', ')}`);
if (nonWorldLayers.length)
  throw new Error(`couches non mondiales : ${nonWorldLayers.join(', ')}`);
if (clientMismatch)
  throw new Error('registre client et registre serveur divergent');
if (sourceOutsideIndicator.length)
  throw new Error(
    `sources sans indicateur exposé : ${sourceOutsideIndicator.join(', ')}`,
  );
if (ATLAS_LAYERS.length !== expectedBefore.layers)
  throw new Error(
    `le nombre de couches a changé : ${ATLAS_LAYERS.length} (attendu ${expectedBefore.layers})`,
  );
if (ATLAS_SOURCE_LAYERS.length < expectedBefore.sources)
  throw new Error('des sources ont disparu');
if (totalPoints <= expectedBefore.points)
  throw new Error('le total de points n’a pas augmenté');

const report = {
  generatedAt: new Date().toISOString(),
  schema: 'atlas-global-model/1',
  before: expectedBefore,
  after: {
    layers: ATLAS_LAYERS.length,
    sources: ATLAS_SOURCE_LAYERS.length,
    points: totalPoints,
  },
  layerDelta: ATLAS_LAYERS.length - expectedBefore.layers,
  sourceDelta: ATLAS_SOURCE_LAYERS.length - expectedBefore.sources,
  pointDelta: totalPoints - expectedBefore.points,
  checks: {
    exposedLayers: exposedIds.length,
    sourceCollisions: 0,
    countryLayers: 0,
    duplicateLayers: 0,
    clientServerMismatch: false,
    sourcesWithoutIndicator: 0,
  },
  additions: additionResults,
  indicatorsWithMultipleSources: Object.entries(indicatorResults)
    .filter(([, result]) => result.sourceCount > 1)
    .map(([id, result]) => ({
      id,
      sources: result.sourceCount,
      countries: result.countries.length,
    })),
  sourceOwnership: Object.fromEntries(
    [...sourceOwnership.entries()].filter(([id]) =>
      Object.values(additions).flat().includes(id),
    ),
  ),
};

fs.mkdirSync(path.dirname(REPORT), { recursive: true });
fs.writeFileSync(REPORT, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  `modèle mondial OK · ${report.after.layers} couches (delta ${report.layerDelta}) · ` +
    `${report.after.sources} sources (+${report.sourceDelta}) · ` +
    `${report.after.points} points (+${report.pointDelta}) · ` +
    `${report.additions ? Object.keys(report.additions).length : 0} indicateurs étendus · ` +
    `0 couche pays`,
);
