/**
 * CKAN GeoJSON layer presentation.
 *
 * The layer draws the features the pipeline merged from the portal's GeoJSON
 * resources. A feature keeps its own properties; the layer adds only its
 * source names, never a fabricated measure.
 */

export const CKAN_GEOJSON_LAYER_ID = 'ckan-geojson';

export const CKAN_GEOJSON_STROKE = '#ffd166';
export const CKAN_GEOJSON_FILL = '#ffd166';

export function ckanGeoFeatureLabel(feature) {
  const properties = feature?.properties || {};
  for (const value of [
    properties.name,
    properties.title,
    properties.label,
    properties.ckanResource,
  ]) {
    const text = String(value || '').trim();
    if (text) return text.slice(0, 80);
  }
  return String(feature?.geometry?.type || 'GeoJSON').slice(0, 80);
}

export function ckanGeoFeatureTitle(feature) {
  const properties = feature?.properties || {};
  const parts = [
    ckanGeoFeatureLabel(feature),
    properties.ckanDataset,
    properties.ckanResource,
  ]
    .map((value) =>
      value === null || value === undefined ? '' : String(value).trim(),
    )
    .filter(Boolean);
  return parts.length ? parts.join(' · ').slice(0, 200) : 'GeoJSON';
}
