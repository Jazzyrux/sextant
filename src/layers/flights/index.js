import { createFlightSnapshotRenderer } from './snapshotRenderer.js';
import { createFlightState } from './state.js';
import { createRendering } from './rendering.js';
import { createMotion } from './motion.js';
import { createTracking } from './tracking.js';
import { createController } from './controller.js';
import { createEnrichment } from './enrichment.js';
import { createIngestion } from './ingestion.js';
import { createLifecycle } from './lifecycle.js';
import { createEvidence } from './evidence.js';
import { createTesting } from './testing.js';
import { createQueries } from './queries.js';
import { createClockFollow } from './clockFollow.js';
import { createAircraftFlightLayer } from '../aircraft/layer.js';

/** Compose one civil-flight layer with application-owned scene services. */
export function createCivilFlightLayer(options = {}) {
  return createAircraftFlightLayer({
    ...options,
    id: 'flights',
    includeEnrichment: true,
    queryFromController: true,
    modules: {
      createState: createFlightState,
      createRendering,
      createMotion,
      createTracking,
      createController,
      createLifecycle,
      createTesting,
      createQueries,
      createClockFollow,
      createIngestion,
      createSnapshotRenderer: createFlightSnapshotRenderer,
      createEnrichment,
      createEvidence,
    },
  });
}
export { TRACKED_MODEL_MAX_PX } from './policy.js';
