import { createApplicationCatalogFromDefaults } from '../app/catalogComposition.js';
export { createStandaloneReferenceSources } from '../app/layerSources.js';

/** Create fresh layer instances using the application's default source choices. */
export function createStandaloneCatalog(options = {}) {
  return createApplicationCatalogFromDefaults(options);
}

// Direct compatibility callers share one catalog; application startup supplies its own.
let compatibilityCatalog;
export function getStandaloneCatalog() {
  return (compatibilityCatalog ||= createStandaloneCatalog());
}
