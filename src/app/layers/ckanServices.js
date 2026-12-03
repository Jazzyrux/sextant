import { createCkanServicesLayer } from '../../layers/ckanServices/index.js';

/** Wire the CKAN WMS/ArcGIS services to the viewer through the pipeline. */
export function createApplicationCkanServices() {
  return createCkanServicesLayer();
}
