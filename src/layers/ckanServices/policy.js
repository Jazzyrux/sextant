/**
 * CKAN service layer presentation.
 *
 * The layer drapes the WMS/ArcGIS services the CKAN catalog publishes. It
 * names a service from its own fields; it never invents a layer name or an
 * endpoint when the resource has none.
 */

export const CKAN_SERVICES_LAYER_ID = 'ckan-services';

export const CKAN_SERVICE_COLORS = Object.freeze({
  wms: '#7fe3ff',
  wfs: '#ffd166',
  arcgis: '#8fe388',
});

export function ckanServiceKind(service) {
  return String(service?.kind || '').toLowerCase();
}

export function ckanServiceColor(service) {
  return CKAN_SERVICE_COLORS[ckanServiceKind(service)] || '#b8a4ff';
}

export function ckanServiceLabel(service) {
  for (const value of [service?.name, service?.dataset, service?.format]) {
    const text = String(value || '').trim();
    if (text) return text.slice(0, 80);
  }
  return ckanServiceKind(service) || 'CKAN service';
}

export function ckanServiceTitle(service) {
  const parts = [service?.kind, service?.name, service?.dataset, service?.url]
    .map((value) =>
      value === null || value === undefined ? '' : String(value).trim(),
    )
    .filter(Boolean);
  return parts.length ? parts.join(' · ').slice(0, 200) : 'CKAN service';
}

/**
 * A CKAN WMS resource is often published as a GetCapabilities URL. Cesium
 * appends GetMap parameters; carrying `request=GetCapabilities` into those
 * requests returns an XML document instead of a tile. Keep the service URL and
 * its layer names, drop the discovery request.
 */
export function ckanWmsServiceUrl(value) {
  const source = String(value || '');
  try {
    const parsed = new URL(source);
    const params = new URLSearchParams();
    for (const [key, entry] of parsed.searchParams) {
      if (!['request', 'service'].includes(key.toLowerCase()))
        params.append(key, entry);
    }
    params.set('service', 'WMS');
    parsed.search = params.toString();
    return parsed.href;
  } catch {
    return source;
  }
}

/** A WMS layer name can come from the URL's `layers` query; else its name. */
export function ckanWmsLayers(service) {
  const url = String(service?.url || '');
  try {
    const parsed = new URL(url);
    for (const key of ['layers', 'LAYERS', 'layer', 'LAYER']) {
      const value = parsed.searchParams.get(key);
      if (value && value.trim()) return value.trim();
    }
  } catch {
    // An unreadable URL is not a layer name.
  }
  const name = String(service?.name || '').trim();
  return name || null;
}
