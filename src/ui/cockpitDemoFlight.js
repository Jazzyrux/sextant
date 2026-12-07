/**
 * The demo flight — the contact the app itself flies when no live feed exists.
 *
 * The cockpit's entry is offered only while an aircraft, vessel or satellite is
 * tracked (see `syncEntry`), so a machine with no live data had no way into the
 * visor: a product gap, not a theme. The Context panel therefore offers a demo
 * contact. It is one Cesium entity — the model a live aircraft carries, the
 * metadata shape `readAircraftInfo` resolves, and the layer id the aircraft
 * paths expect — parked over the camera's ground point, so taking it behaves
 * exactly like clicking a tracked contact.
 */
import * as Cesium from 'cesium';

/** The entity's id: one demo at a time, replaced only by a live contact. */
export const DEMO_FLIGHT_ID = 'sextant-demo-flight';

/** Where the demo flies when the camera has no usable ground point. */
const FALLBACK = Object.freeze({ lat: 48.8566, lon: 2.3522 });

/** The aircraft the demo rides: the same record a live contact publishes. */
const DEMO_META = Object.freeze({
  icao24: 'demo0001',
  callsign: 'SX-DEMO',
  registration: 'F-DEMO',
  type: 'C172',
  altitudeM: 1200,
  speedMs: 62,
  heading: 90,
  track: 90,
  verticalRate: 0,
  layerId: 'flights',
});

/**
 * The demo contact an entity collection holds, if it can look one up.
 *
 * A host may supply its own viewer: the MCP panel and the standalone build both
 * hand the controller a collection that is not Cesium's. Looking an entity up
 * is optional on such a collection, so an absent `getById` means "no demo here"
 * rather than a crash on the way out of the cockpit.
 */
const demoEntity = (viewer, id = DEMO_FLIGHT_ID) => {
  const collection = viewer?.entities;
  return typeof collection?.getById === 'function'
    ? collection.getById(id)
    : null;
};

const groundPoint = (viewer) => {
  const carto = viewer?.camera?.positionCartographic;
  const lat = Cesium.Math.toDegrees(carto?.latitude ?? NaN);
  const lon = Cesium.Math.toDegrees(carto?.longitude ?? NaN);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return FALLBACK;
  return { lat, lon };
};

/**
 * Put the demo contact over the camera and take Cesium tracking on it.
 * @param {object} options Resolver inputs.
 * @param {object} options.viewer The Cesium viewer to fly in.
 * @returns {?object} The demo entity, or null without a viewer.
 */
export function startDemoFlight({ viewer } = {}) {
  if (!viewer?.entities) return null;
  const existing = demoEntity(viewer);
  if (existing) {
    viewer.trackedEntity = existing;
    return existing;
  }
  const { lat, lon } = groundPoint(viewer);
  const entity = viewer.entities.add({
    id: DEMO_FLIGHT_ID,
    position: Cesium.Cartesian3.fromDegrees(lon, lat, DEMO_META.altitudeM),
    model: { uri: '/models/c172.glb', minimumPixelSize: 24 },
    // The demo is a subject like any other: its id names the owner layer the
    // cockpit's exit path restores tracking from.
    gevTrackedId: `flights:${DEMO_META.icao24}`,
    gevDemoFlight: { ...DEMO_META, lat, lon },
  });
  viewer.trackedEntity = entity;
  return entity;
}

/**
 * Drop the demo contact and its tracking.
 * @param {object} options Resolver inputs.
 * @param {object} options.viewer The Cesium viewer it flew in.
 * @returns {boolean} Whether a demo contact was there to remove.
 */
export function stopDemoFlight({ viewer } = {}) {
  const entity = demoEntity(viewer);
  if (!entity) return false;
  if (viewer.trackedEntity === entity) viewer.trackedEntity = undefined;
  viewer.entities.remove(entity);
  return true;
}
