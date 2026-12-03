import { createCkanGeoLayer } from '../../layers/ckanGeo/index.js';

/** Wire the CKAN GeoJSON resources to the viewer through the pipeline. */
export function createApplicationCkanGeo() {
  return createCkanGeoLayer();
}
