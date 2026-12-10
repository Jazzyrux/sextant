import { createMilitarySnapshotRenderer } from './snapshotRenderer.js';
import { createFlightState } from './state.js';
import { createRendering } from './rendering.js';
import { createMotion } from './motion.js';
import { createTracking } from './tracking.js';
import { createController } from './controller.js';
import { createIngestion } from './ingestion.js';
import { createLifecycle } from './lifecycle.js';
import { createTesting } from './testing.js';
import { createQueries } from './queries.js';
import { createClockFollow } from './clockFollow.js';
import { createAircraftFlightLayer } from '../aircraft/layer.js';

/** Compose one military-flight layer with application-owned scene services. */
export function createMilitaryFlightLayer(options = {}) {
  return createAircraftFlightLayer({
    ...options,
    id: 'military',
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
      createSnapshotRenderer: createMilitarySnapshotRenderer,
    },
  });
}
export { TRACKED_MODEL_MAX_PX } from './policy.js';
