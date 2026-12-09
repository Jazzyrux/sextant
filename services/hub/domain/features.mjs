/**
 * Calcul pur — couche 2 : lignes SQL vers collection GeoJSON.
 *
 * Une géométrie déjà écrite gagne ; sinon un couple lat/lon suffit. Aucune
 * entrée/sortie, aucun accès à la base.
 */

export function toFeatureCollection(rows) {
  const features = [];
  for (const row of rows) {
    const { geometry, lat, latitude, lon, lng, longitude, ...properties } = row;
    let shape = null;
    if (geometry) {
      try {
        shape = typeof geometry === 'string' ? JSON.parse(geometry) : geometry;
      } catch {
        shape = null;
      }
    }
    if (!shape) {
      const latitudeValue = Number(lat ?? latitude);
      const longitudeValue = Number(lon ?? lng ?? longitude);
      if (Number.isFinite(latitudeValue) && Number.isFinite(longitudeValue))
        shape = { type: 'Point', coordinates: [longitudeValue, latitudeValue] };
    }
    if (!shape) continue;
    features.push({ type: 'Feature', geometry: shape, properties });
  }
  return { type: 'FeatureCollection', features };
}

/** La collection prête à envoyer, sérialisée une seule fois. */
export function featureCollectionBody(rows) {
  return JSON.stringify(toFeatureCollection(rows));
}
