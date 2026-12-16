/* ATLAS — ordre de sélection unique pour un clic, un stylet ou un tap.
 *
 * Priorité : bâtiment 3D, puis entité ponctuelle ou linéaire, puis polygone
 * de la plus petite emprise. Un polygone de pays ne gagne jamais contre un
 * objet plus local, même si sa distance ou son ordre d'ajout le favorisait.
 */
(function (root) {
  'use strict';

  function kindOf(hit) {
    if (!hit || typeof hit !== 'object') return null;
    if (hit.kind === 'building' || hit.rankType === 'building') return 'building';
    const raw = String(hit.type || hit.kind || hit.geometry || hit.geometryType || '').toLowerCase();
    if (hit.isCountry || hit.countryPolygon || raw === 'borders' || raw === 'country' || raw === 'choropleth') {
      if (raw === 'borders' || raw === 'country' || hit.isCountry || hit.countryPolygon) return 'country';
    }
    if (raw === 'point' || raw === 'circle' || raw === 'marker' || raw === 'station' || raw === 'stations') return 'point';
    if (raw === 'line' || raw === 'lines' || raw === 'polyline' || raw === 'route' || raw === 'routes' ||
      raw === 'flow' || raw === 'flows' || raw === 'trajectory' || raw === 'trajectories') return 'line';
    if (raw === 'polygon' || raw === 'polygons' || raw === 'surface' || raw === 'parcel' || raw === 'parcels' ||
      raw === 'zone' || raw === 'zones' || raw === 'coverage' || raw === 'hexbin' || raw === 'columns' || raw === 'choropleth') return 'polygon';
    if (hit.area != null || hit.bounds || hit.rings) return 'polygon';
    return 'point';
  }

  function rankOf(hit) {
    const kind = kindOf(hit);
    if (kind === 'building') return 0;
    if (kind === 'point' || kind === 'line') return 1;
    if (kind === 'polygon') return 2;
    if (kind === 'country') return 3;
    return 4;
  }

  function score(hit) {
    const kind = kindOf(hit);
    const area = Number(hit?.area);
    const distance = Number(hit?.distance);
    return {
      kind,
      rank: Number.isFinite(Number(hit?.rank)) ? Number(hit.rank) : rankOf(hit),
      area: Number.isFinite(area) && area >= 0 ? area : Infinity,
      distance: Number.isFinite(distance) && distance >= 0 ? distance : Infinity,
    };
  }

  /** Renvoie un nombre négatif si a est plus prioritaire que b. */
  function compare(a, b) {
    const A = score(a);
    const B = score(b);
    if (A.rank !== B.rank) return A.rank - B.rank;
    if (A.rank === 1) {
      if (A.distance !== B.distance) return A.distance - B.distance;
      if (A.area !== B.area) return A.area - B.area;
      return 0;
    }
    if (A.area !== B.area) return A.area - B.area;
    if (A.distance !== B.distance) return A.distance - B.distance;
    return 0;
  }

  function choose(candidates, getter = value => value) {
    let best = null;
    let bestHit = null;
    for (const candidate of candidates || []) {
      if (!candidate) continue;
      const hit = getter(candidate);
      if (!hit) continue;
      if (!best || compare(hit, bestHit) < 0) {
        best = candidate;
        bestHit = hit;
      }
    }
    return best;
  }

  root.ATLAS_SELECTION_ORDER = { kindOf, rankOf, score, compare, choose };
})(typeof window !== 'undefined' ? window : globalThis);
