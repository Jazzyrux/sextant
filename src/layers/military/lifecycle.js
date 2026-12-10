import { JET_MODEL_URL } from './policy.js';
import { createAircraftLifecycle } from '../aircraft/lifecycle.js';

/**
 * Compose the military-flight lifecycle: same sequence as civil, its own
 * owners and its own model. It announces the military layer as active instead
 * of subscribing to that toggle, and keeps no enrichment session.
 */
export function createLifecycle(options) {
  const { services } = options;
  return createAircraftLifecycle({
    ...options,
    variant: {
      id: 'military',
      focusId: 'militaryFlights',
      // i18n-ignore: English log tag, same as the [Data:Military] acquisition log
      label: 'Military',
      modelUrl: JET_MODEL_URL,
      coverage: null,
      session: null,
      subscribeRegistryToggle: null,
      setRegistryActive: (active) =>
        services.militaryRegistry.setMilitaryLayerActive(active),
      restoreSpritesOnEnable: (viewer) =>
        services.sprites.restoreSpriteOrder(viewer),
      destroyExtras: null,
    },
  });
}
