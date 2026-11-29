import { createPipelineLayer } from '../../layers/pipeline/index.js';
import { overlayHost } from './overlayHost.js';

/** Wire the pipeline MCP layer catalog to the application overlay host. */
export function createApplicationPipeline() {
  return createPipelineLayer({ overlayHost });
}
