/* ATLAS — export GeoJSON d'une simulation (pièce 2, étape 19).
 *
 * Module PUR : aucune donnée recalculée. Il traduit le modèle de rendu réel
 * (`result.rendu`) en FeatureCollection RFC 7946 : mailles en Polygons,
 * points, cercles, anneaux d'isochrones, arcs/nœuds de réseau et tournée
 * ordonnée en LineString + Points. Les blocages restent dans les métadonnées
 * (aucune géométrie inventée).
 */

function nombre(value, digits = 5) {
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  const factor = 10 ** digits;
  return Math.round(number * factor) / factor;
}

function proprietesCellule(cell) {
  const props = {
    id: cell.id || null,
    libelle: cell.libelle || cell.id || null,
    rang: cell.rang ?? null,
    score: cell.score ?? null,
    valeur: cell.valeur ?? null,
    classe: cell.classe ?? null,
    couleur: cell.couleur || null,
    conforme: cell.conforme === true ? true : cell.conforme === false ? false : null,
    metriques: cell.metriques || {},
  };
  if (Array.isArray(cell.exemples) && cell.exemples.length) props.exemples = cell.exemples.slice(0, 3);
  return props;
}

function pointFeature(lon, lat, properties) {
  const x = nombre(lon);
  const y = nombre(lat);
  if (x == null || y == null) return null;
  return { type: 'Feature', geometry: { type: 'Point', coordinates: [x, y] }, properties };
}

function cellulePolygonFeature(cell) {
  if (!Array.isArray(cell?.bbox) || cell.bbox.length !== 4) return null;
  const [w, s, e, n] = cell.bbox.map(Number);
  if (![w, s, e, n].every(Number.isFinite)) return null;
  return {
    type: 'Feature',
    geometry: {
      type: 'Polygon',
      coordinates: [[
        [nombre(w), nombre(s)],
        [nombre(e), nombre(s)],
        [nombre(e), nombre(n)],
        [nombre(w), nombre(n)],
        [nombre(w), nombre(s)],
      ]],
    },
    properties: { ...proprietesCellule(cell), forme: 'maille' },
  };
}

function cercleAnneau(lon, lat, rayonKm, segments = 32) {
  const r = Number(rayonKm);
  if (!Number.isFinite(r) || r <= 0) return null;
  const dLat = r / 111.32;
  const dLon = r / Math.max(1, 111.32 * Math.cos((Number(lat) * Math.PI) / 180));
  const ring = [];
  for (let i = 0; i <= segments; i += 1) {
    const angle = (i / segments) * Math.PI * 2;
    ring.push([nombre(Number(lon) + Math.cos(angle) * dLon), nombre(Number(lat) + Math.sin(angle) * dLat)]);
  }
  return ring;
}

export function toSimulationGeoJson(result, { date = new Date() } = {}) {
  const rendu = result?.rendu || {};
  const mode = rendu.mode || 'tableau_classe';
  const features = [];
  const cells = Array.isArray(rendu.cellules) ? rendu.cellules : [];

  if (mode === 'carte_choroplethe' || mode === 'heatmap') {
    for (const cell of cells) {
      const feature = cellulePolygonFeature(cell);
      if (feature) features.push(feature);
    }
  } else if (mode === 'tableau_classe') {
    for (const cell of cells) {
      const feature = pointFeature(cell.lon, cell.lat, { ...proprietesCellule(cell), forme: 'point' });
      if (feature) features.push(feature);
    }
  } else if (mode === 'cercles') {
    const cercles = Array.isArray(rendu.cercles) && rendu.cercles.length ? rendu.cercles : cells;
    for (const circle of cercles) {
      const feature = pointFeature(circle.lon, circle.lat, {
        ...proprietesCellule(circle),
        forme: 'cercle',
        rayon_relatif: circle.rayon_relatif ?? null,
      });
      if (feature) features.push(feature);
    }
  } else if (mode === 'isochrones' && rendu.isochrones?.centre) {
    const iso = rendu.isochrones;
    const centre = iso.centre;
    const centreFeature = pointFeature(centre.lon, centre.lat, {
      role: 'centre', id: centre.id || 'centre', libelle: centre.libelle || 'Centre',
      forme: 'point',
    });
    if (centreFeature) features.push(centreFeature);
    for (const ring of iso.anneaux || []) {
      const coords = cercleAnneau(centre.lon, centre.lat, ring.rayon_km);
      if (!coords) continue;
      features.push({
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [coords] },
        properties: {
          role: 'anneau', forme: 'cercle', minutes: ring.minutes ?? null,
          rayon_km: ring.rayon_km ?? null, nombre: ring.nombre ?? 0,
          mailles: Array.isArray(ring.points) ? ring.points : [],
          source: iso.source || null,
        },
      });
    }
    for (const point of iso.points || []) {
      const feature = pointFeature(point.lon, point.lat, {
        role: 'point', id: point.id || null, libelle: point.libelle || point.id || null,
        forme: 'point', anneau: point.anneau ?? null, minutes: point.minutes ?? null,
        distance_km: point.distance_km ?? null,
      });
      if (feature) features.push(feature);
    }
    if (!features.length) {
      for (const cell of cells) {
        const feature = pointFeature(cell.lon, cell.lat, { ...proprietesCellule(cell), forme: 'point' });
        if (feature) features.push(feature);
      }
    }
  } else if (mode === 'reseau' && rendu.reseau) {
    const noeuds = new Map();
    for (const node of rendu.reseau.noeuds || []) {
      noeuds.set(String(node.id), node);
      const feature = pointFeature(node.lon, node.lat, {
        role: 'noeud', forme: 'point', id: node.id, libelle: node.libelle || node.id,
        valeur: node.valeur ?? null, degre: node.degre ?? null, centralite: node.centralite ?? null,
      });
      if (feature) features.push(feature);
    }
    for (const arc of rendu.reseau.arcs || []) {
      const a = noeuds.get(String(arc.de));
      const b = noeuds.get(String(arc.vers));
      if (!a || !b) continue;
      features.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: [[nombre(a.lon), nombre(a.lat)], [nombre(b.lon), nombre(b.lat)]] },
        properties: { role: 'arc', forme: 'ligne', id: arc.id || null, de: arc.de, vers: arc.vers, distance_km: arc.distance_km ?? null },
      });
    }
  } else if (mode === 'tournee' && rendu.tournee) {
    const stops = rendu.tournee.arrets || [];
    const lineCoords = stops
      .map((stop) => [nombre(stop.lon), nombre(stop.lat)])
      .filter((coords) => coords[0] != null && coords[1] != null);
    if (lineCoords.length > 1) {
      features.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: lineCoords },
        properties: {
          role: 'tournee', forme: 'ligne',
          arrets: stops.map((stop) => stop.id),
          distance_km: rendu.tournee.distance_km ?? null,
          duree_min: rendu.tournee.duree_min ?? null,
          methode: rendu.tournee.methode || null,
          source: rendu.tournee.source || null,
        },
      });
    }
    for (const stop of stops) {
      const feature = pointFeature(stop.lon, stop.lat, {
        role: 'arret', forme: 'point', id: stop.id || null, libelle: stop.libelle || stop.id || null, ordre: stop.ordre ?? null,
      });
      if (feature) features.push(feature);
    }
  } else {
    for (const cell of cells) {
      const feature = pointFeature(cell.lon, cell.lat, { ...proprietesCellule(cell), forme: 'point' });
      if (feature) features.push(feature);
    }
  }

  const bbox = Array.isArray(result?.bbox) && result.bbox.length === 4 && result.bbox.every((value) => Number.isFinite(Number(value)))
    ? result.bbox.map(Number)
    : null;
  const isoDate = date instanceof Date && Number.isFinite(date.getTime()) ? date.toISOString() : new Date().toISOString();
  const collection = {
    type: 'FeatureCollection',
    name: `ATLAS simulation ${result?.cas?.id || result?.type || 'simulation'} · ${mode}`,
    ...(bbox ? { bbox } : {}),
    features,
    atlas: {
      cas: result?.cas?.id || null,
      client: result?.cas?.client || null,
      decision: result?.cas?.decision || null,
      sortie: result?.cas?.sortie || null,
      type: result?.type || null,
      libelle: result?.libelle || null,
      statut: result?.statut || (result?.ok === false ? 'bloque' : null),
      rendu: mode,
      score: result?.score || null,
      origine: result?.origine || null,
      etranger: result?.etranger || null,
      parametres: result?.parametres || null,
      seuils: result?.totaux?.seuils || result?.rendu?.seuils || null,
      sources: Array.isArray(result?.sources) ? result.sources : [],
      blocages: Array.isArray(result?.blocages) ? result.blocages : [],
      generatedAt: isoDate,
      attribution: 'ATLAS — données réelles des routes ATLAS, aucun chiffre inventé',
    },
  };
  return collection;
}
