import { createSnapshotTimeline } from '../../time/snapshotTimeline.js';
import { worldClock } from '../../time/worldClock.js';

/**
 * Compose one aircraft layer (civil or military) with application-owned scene
 * services. `modules` supplies the family's own parts; the composition order
 * and the timeline wiring are the same for both.
 */
export function createAircraftFlightLayer({
  id,
  modules,
  source,
  services,
  resolveAsset = (url) => url,
  includeEnrichment = false,
  queryFromController = false,
} = {}) {
  const {
    createState,
    createRendering,
    createMotion,
    createTracking,
    createController,
    createLifecycle,
    createTesting,
    createQueries,
    createClockFollow,
    createIngestion,
    createSnapshotRenderer,
    createEnrichment,
    createEvidence,
  } = modules;

  const flightState = createState({ source, services });
  const parts = {};
  const layer = {};
  const context = { flightState, services, parts, layer, resolveAsset };
  parts.rendering = createRendering(context);
  parts.motion = createMotion(context);
  parts.tracking = createTracking(context);
  parts.controller = createController(context);
  if (includeEnrichment) {
    parts.enrichment = createEnrichment(context);
    parts.evidence = createEvidence(context);
  }
  parts.lifecycle = createLifecycle(context);
  parts.testing = createTesting(context);
  parts.queries = createQueries(context);
  parts.clockFollow = createClockFollow(context);
  const applySnapshot = createSnapshotRenderer({
    flightState,
    records: flightState.records,
    militaryRegistry: services.militaryRegistry,
    groundFloor: services.groundFloor,
    meshFloor: services.meshFloor,
    rendering: parts.rendering,
    tracking: parts.tracking,
    motion: parts.motion,
    enrichment: parts.enrichment,
    queries: parts.queries,
  });
  parts.ingestion = createIngestion({
    feed: flightState.feed,
    ...(queryFromController
      ? {
          getQuery: (viewer) =>
            parts.controller._flightQuery(viewer || flightState._viewer),
        }
      : {}),
    applySnapshot: (snapshot, viewer, options) => {
      if (options?.replace) parts.clockFollow.resetMotion();
      return applySnapshot(snapshot, viewer, options);
    },
    followsClock: () => flightState.timeline.active(),
    setSourceLabel: (source) => {
      layer.source = source;
    },
    applyPendingTrackingRestore: () =>
      parts.tracking._applyPendingTrackingRestore(),
  });

  // Contacts follow the world clock while the source declares a timeline.
  flightState.timeline = createSnapshotTimeline({
    id,
    clock: worldClock,
    source: () => flightState.feed._source,
    load: (atMs, { signal, replace }) =>
      parts.ingestion.methods.loadAt(atMs, { signal, replace }),
    clear: () => parts.clockFollow.clear(),
    resumeLive: () => {
      layer.update(flightState._viewer).catch(() => {});
    },
  });

  Object.assign(
    layer,
    parts.queries.methods,
    parts.lifecycle.methods,
    parts.ingestion.methods,
  );
  Object.defineProperty(layer, 'testing', { value: parts.testing });
  return layer;
}
