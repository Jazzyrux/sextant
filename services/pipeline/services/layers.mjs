/* Couche 3 — cas d'usage des couches servies (PIB, défibrillateurs, lieux). */

import {
  defibrillatorStatus,
  filterDefibrillatorPoints,
  loadDefibrillatorSnapshot,
} from '../defibrillators.mjs';
import { filterGdpPoints, gdpStatus, loadGdpSnapshot } from '../indicators.mjs';
import {
  filterPlacePoints,
  loadPlaceSnapshot,
  placeSource,
  placeStatus,
} from '../places.mjs';

export async function gdpStatusPayload() {
  return gdpStatus(await loadGdpSnapshot());
}

export async function gdpPointsPayload({ force, level, country, bbox, limit }) {
  const snapshot = await loadGdpSnapshot({ force });
  const points = filterGdpPoints(snapshot, { level, country, bbox, limit });
  return {
    ok: true,
    schema: 'layer-point/1',
    layerId: 'gdp',
    label: 'PIB',
    total: points.length,
    scanned: snapshot.count || 0,
    georeferenced: points.length,
    matching: points.length,
    plotted: points.length,
    truncated: points.length >= limit,
    points,
    status: gdpStatus(snapshot),
  };
}

export async function defibrillatorStatusPayload() {
  return defibrillatorStatus(await loadDefibrillatorSnapshot());
}

export async function defibrillatorPointsPayload({
  force,
  country,
  source,
  bbox,
  limit,
}) {
  const snapshot = await loadDefibrillatorSnapshot({ force });
  const points = filterDefibrillatorPoints(snapshot, {
    country,
    source,
    bbox,
    limit,
  });
  return {
    ok: true,
    schema: 'layer-point/1',
    layerId: 'defibrillators',
    label: 'Défibrillateurs',
    total: points.length,
    scanned: snapshot.count || 0,
    georeferenced: points.length,
    matching: points.length,
    plotted: points.length,
    truncated: points.length >= limit,
    points,
    status: defibrillatorStatus(snapshot),
  };
}

export async function placeStatusPayload(theme) {
  return placeStatus(await loadPlaceSnapshot(theme));
}

export async function placePointsPayload(theme, { force, category, bbox, limit }) {
  const snapshot = await loadPlaceSnapshot(theme, { force });
  const points = filterPlacePoints(snapshot, { category, bbox, limit });
  return {
    ok: true,
    schema: 'layer-point/1',
    layerId: theme,
    label: placeSource(theme)?.label || theme,
    total: points.length,
    scanned: snapshot.count || 0,
    georeferenced: points.length,
    matching: points.length,
    plotted: points.length,
    truncated: points.length >= limit,
    points,
    status: placeStatus(snapshot),
  };
}
