import { createPipelinesLayer } from '../../layers/pipelines/index.js';

/** Wire the pipelines layer for this application. */
export function createApplicationPipelines(options) {
  return createPipelinesLayer(options);
}
