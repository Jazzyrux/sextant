import { PLANE_MODEL_URL } from './policy.js';
import { createAircraftLifecycle } from '../aircraft/lifecycle.js';

/**
 * Session extras the civil layer owns for one init/destroy cycle: the ambient
 * enrichment budget and its queues, the display-floor memory and the focus
 * evidence set. The military state has none of these fields, so it passes no
 * session at all.
 */
const session = {
  seed(flightState, parts) {
    // Fresh session — full bucket, anchor re-seeded on the first sweep.
    flightState._enrichAmbientBudget =
      parts.enrichment._ambientBudgetKnobs().ceil;
    flightState._enrichAmbientRefillAnchorMs = 0;
  },

  onDestroyStart(flightState) {
    flightState._enrichActive = 0;
    flightState._enrichLastDispatchMs = 0;
  },

  clearMemory(flightState) {
    flightState._displayFloorState.clear();
    flightState._enrichQueue.length = 0;
    flightState._enrichSeen.clear();
    flightState._enrichRetryAfter.clear();
    if (flightState._enrichDripTimer) {
      clearTimeout(flightState._enrichDripTimer);
      flightState._enrichDripTimer = null;
    }
  },

  onDestroyEnd(flightState) {
    flightState._focusEvidenceIds.clear();
  },
};

/** Compose the civil-flight lifecycle: same sequence as military, civil owners. */
export function createLifecycle(options) {
  const { services } = options;
  return createAircraftLifecycle({
    ...options,
    variant: {
      id: 'flights',
      focusId: 'flights',
      // i18n-ignore: English log tag, same as the [Data:Flights] acquisition log
      label: 'Flights',
      modelUrl: PLANE_MODEL_URL,
      coverage: 'worldwide upstream snapshot',
      session,
      subscribeRegistryToggle: (handler) =>
        services.militaryRegistry.onMilitaryLayerActiveChange(handler),
      setRegistryActive: null,
      restoreSpritesOnEnable: (viewer) =>
        services.sprites.restoreSpriteOrderOnEnable('flights', viewer),
      destroyExtras: (feed) => ({ coverage: feed._lastCoverage }),
    },
  });
}
