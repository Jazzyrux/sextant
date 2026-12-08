// The shell's map is the page.
//
// The stage is full-bleed: the Cesium canvas touches all four borders and every
// piece of chrome floats over it. This module puts the application's own globe
// into `#cesiumContainer`, with the same viewer, the same map stack and the same
// credit display the legacy document builds. Nothing here invents a second map
// path: it calls the same `createApplicationScene`, and keeps its cleanups, so
// the two cannot drift.
//
// The one rule this file exists for: the camera belongs to the operator. The
// stage is fitted once, then only ever *rescaled* — a resize keeps the heading,
// the pitch, the point under the camera and the operator's zoom, so nothing
// snaps back to the home view under a hand that is already using the map.
//
// The surface stays a plain CSS backdrop until the scene answers: a slow tile, an
// offline machine or a refused WebGL context leaves a readable stage instead of
// a black hole.
import { makeSettle } from './settle.js';
import { failLayers } from './layerState.js';
import { registerMapViewListener } from './mapView.js';
import * as Cesium from 'cesium';

import { createApplicationScene } from '../app/scene.js';
import { createApplicationRequestServices } from '../services/requests.js';

const EARTH_RADIUS = 6_378_137;

/** What the stage shows where there is no imagery: the shell's own map tone. */
const SKY_TONE = '#0a1519';
const GROUND_TONE = '#0e1c23';

/** Where the open view is framed: the Mediterranean, so both shores read. */
const VIEW_LONGITUDE = 8;
const VIEW_LATITUDE = 28;

/**
 * Share of the field the sphere may use. Below 1 so the limb never sits on a
 * border the glass panes also touch; the same value at every size, because the
 * fit is solved from pixels, not from a fixed altitude.
 */
const GLOBE_FIT = 0.86;

/**
 * The visible field the globe has to live in, in CSS pixels.
 *
 * The shell puts a zero-height `#map-fit` element at the top edge of whatever
 * owns the bottom of the screen — the sheet on a phone, the viewport itself on
 * a wide stage. Measuring it (instead of duplicating the breakpoint maths here)
 * is what keeps the globe clear of the pane that would otherwise cut it.
 */
function fieldOfView(container) {
  // The container, not Cesium's canvas: the canvas carries an inline size that
  // Cesium refreshes on its own schedule, so it reports the *previous* viewport
  // for a frame after a resize. The container is ours and always current.
  const rect = container.getBoundingClientRect();
  const marker = document.querySelector('#map-fit')?.getBoundingClientRect();
  // The band has two edges: the top of the stage and the top of whatever owns
  // the bottom of the screen. On a phone the shell also lifts the top edge
  // under the brand row, so the sphere sits between the chrome instead of
  // behind it; on a wide stage both edges are the viewport itself.
  const top = marker ? marker.top : Math.max(rect.top, 0);
  const bottom = marker ? marker.bottom : rect.bottom;
  return {
    width: rect.width || 1,
    height: Math.max(bottom - top, 1),
    canvasHeight: rect.height || 1,
  };
}

/**
 * Altitude at which the sphere fills `GLOBE_FIT` of the field.
 *
 * The silhouette's pixel radius is `focal * tan(asin(R / d))`; solving it for
 * the wanted diameter gives the distance, so one formula fits a phone, a
 * desktop and an ultrawide without a per-breakpoint camera.
 */
function fitAltitude(camera, field) {
  const { fov } = camera.frustum;
  // An orthographic (2D) frustum has no fov to fit: leave that view alone.
  if (!Number.isFinite(fov)) return null;
  // `frustum.fovy` is only refreshed when Cesium renders, so it still describes
  // the *previous* viewport for a frame after a resize. `fov` is the constant
  // the viewer was built with: Cesium applies it horizontally when the canvas is
  // wider than tall, vertically otherwise. Deriving the vertical angle from the
  // field we just measured keeps every refit on the viewport actually on screen.
  const aspect = field.width / field.canvasHeight;
  const vertical =
    aspect >= 1 ? 2 * Math.atan(Math.tan(fov / 2) / aspect) : fov;
  const focal = field.canvasHeight / 2 / Math.tan(vertical / 2);
  const diameter = GLOBE_FIT * Math.min(field.width, field.height);
  const half = Math.atan(diameter / 2 / focal);
  // Never below a low orbit: a tiny field must not put the camera inside the
  // atmosphere, where the limb fills the screen and tiles never settle.
  return Math.max(
    EARTH_RADIUS / Math.sin(half) - EARTH_RADIUS,
    EARTH_RADIUS * 0.6,
  );
}

/** Frame the whole sphere in the field, looking straight down at the view. */
function frameGlobe(viewer, container) {
  const { camera } = viewer.scene;
  const altitude = fitAltitude(camera, fieldOfView(container));
  if (altitude === null) return null;
  camera.setView({
    destination: Cesium.Cartesian3.fromDegrees(
      VIEW_LONGITUDE,
      VIEW_LATITUDE,
      altitude,
    ),
    orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 },
  });
  return altitude;
}

const altitudeOf = (viewer) => viewer.scene.camera.positionCartographic.height;

/**
 * Publish what the camera is doing on the container, for the shell's own
 * browser checks and for anyone debugging a view from the console. Written on
 * move end rather than per frame: it is a readout, not a render input.
 */
function publishCamera(viewer, fit) {
  const { container } = viewer;
  const { camera } = viewer.scene;
  const position = camera.positionCartographic;
  const readout = [
    Cesium.Math.toDegrees(position.longitude).toFixed(2),
    Cesium.Math.toDegrees(position.latitude).toFixed(2),
    Math.round(position.height),
    Cesium.Math.toDegrees(camera.heading).toFixed(2),
    Cesium.Math.toDegrees(camera.pitch).toFixed(2),
  ];
  container.dataset.camera = readout.join(',');
  if (Number.isFinite(fit)) container.dataset.mapFit = String(Math.round(fit));
}

/**
 * Refit when the stage changes shape, without ever taking the camera away.
 *
 * The target is computed from the container measured in the observer itself, so
 * a busy tile queue cannot leave the refit a frame behind. The camera eases to
 * it, and the first pointerdown, wheel or touchstart cancels the ease.
 */
function followStageSize(viewer, container, defer) {
  const { camera } = viewer.scene;
  const canvas = viewer.scene.canvas;
  const ease = makeSettle({
    camera: viewer.scene.camera,
    container: viewer.container,
  });
  let operatorMoved = false;
  let fitHeight = null;
  // How much the operator has zoomed, as a multiple of the fit. One number,
  // captured whenever the camera settles, so a resize can never lose it.
  let zoom = 1;

  const surrenderCamera = () => {
    operatorMoved = true;
    ease.interrupt();
    // While a gesture is driven on the map, the floating panes stop taking new
    // contacts: the second finger of a pinch has to reach the scene instead of
    // landing on a pane that would swallow it.
    document.documentElement.dataset.mapGesture = '1';
  };
  const endGesture = () => {
    delete document.documentElement.dataset.mapGesture;
  };
  for (const type of ['pointerdown', 'wheel', 'touchstart']) {
    canvas.addEventListener(type, surrenderCamera, { passive: true });
    defer(() =>
      canvas.removeEventListener(type, surrenderCamera, { passive: true }),
    );
  }
  for (const type of [
    'pointerup',
    'pointercancel',
    'touchend',
    'touchcancel',
  ]) {
    window.addEventListener(type, endGesture, true);
    defer(() => window.removeEventListener(type, endGesture, true));
  }

  const observer = new ResizeObserver(() => {
    try {
      const altitude = fitAltitude(camera, fieldOfView(container));
      if (altitude === null) return;
      // The operator's zoom is a multiple of the fit, so a resize rescales the
      // stage and never re-aims it: 0.25 in stays 0.25 in.
      const target = altitude * zoom;
      fitHeight = altitude;
      ease.settle(target);
      publishCamera(viewer, altitude);
    } catch (error) {
      // A refit must never wedge the stage: report it and keep the view.
      document.documentElement.dataset.mapError = String(
        error && error.message ? error.message : error,
      ).slice(0, 200);
    }
  });
  // Observe the container: it is the element that owns the stage's size.
  observer.observe(container);

  const publish = () => {
    // Our own ease ends in a move end too; only a real hand sets the intent.
    if (!ease.animating && fitHeight > 0) {
      zoom = Math.min(30, Math.max(0.02, altitudeOf(viewer) / fitHeight));
    }
    publishCamera(viewer, fitHeight);
  };
  camera.moveEnd.addEventListener(publish);
  defer(() => {
    observer.disconnect();
    camera.moveEnd.removeEventListener(publish);
    ease.dispose();
    delete document.documentElement.dataset.mapGesture;
  });
  return {
    publishCamera: publish,
    get fitHeight() {
      return fitHeight;
    },
    set fitHeight(value) {
      fitHeight = value;
    },
  };
}

/**
 * Cesium's own sky is a demo sky: a star box, a sun disc and a moon disc. In a
 * product the chrome is the shell's, so the three go, the clear colour becomes
 * the stage tone, and the ground under unloaded tiles stops being Cesium blue.
 * The atmosphere rim stays: it is the edge of the globe, not decoration.
 */
function soberScene(viewer) {
  const { scene } = viewer;
  scene.backgroundColor = Cesium.Color.fromCssColorString(SKY_TONE);
  scene.globe.baseColor = Cesium.Color.fromCssColorString(GROUND_TONE);
  // Each of the three is typed `| undefined`: the viewer builds a custom sky
  // box today, and a viewer built without one must not throw here.
  if (scene.skyBox) scene.skyBox.show = false;
  if (scene.sun) scene.sun.show = false;
  if (scene.moon) scene.moon.show = false;
}

/**
 * Move the scene's required attribution from the document corner into the
 * shell's credit pane, so the fixed legacy rule cannot cover the chrome. The
 * static line the pane starts with is the fallback and leaves with it.
 */
function adoptCredits() {
  const slot = document.querySelector('#shell-credits');
  const credits = document.querySelector('#cesium-credits');
  if (!slot || !credits) return;
  slot.append(credits);
  document.querySelector('#shell-credit-fallback')?.remove();
}

/** Start the globe on the shell's stage. Resolves to the scene, or null. */
export async function mountMapScene() {
  const container = document.querySelector('#cesiumContainer');
  if (!container) return null;

  // The scene writes its progress into a loader element. The shell has no
  // loading screen, so it writes into a detached one instead of failing.
  const loaderStatus = document.createElement('p');
  loaderStatus.hidden = true;
  document.body.append(loaderStatus);

  const controller = new AbortController();
  const finalizers = [];
  const defer = (finalize) => {
    finalizers.push(finalize);
    return finalize;
  };

  document.documentElement.dataset.mapState = 'loading';
  try {
    // The shell composes the scene itself: `src/standalone` is the legacy
    // document's composition root, and a reusable module may not depend on it.
    const scene = await createApplicationScene({
      requestServices: createApplicationRequestServices({
        signal: controller.signal,
      }),
      signal: controller.signal,
      defer,
      loaderStatus,
      cesiumToken: import.meta.env.CESIUM_ION_TOKEN,
      googleApiKey: import.meta.env.GOOGLE_MAPS_API_KEY,
    });

    soberScene(scene.viewer);
    const stage = followStageSize(scene.viewer, container, defer);
    stage.fitHeight = frameGlobe(scene.viewer, container);
    stage.publishCamera();
    // A named view request moves this same camera, never a second one: the
    // scale selector, the country→region zoom and the operator's gestures are
    // untouched. Invalid requests were already refused by the seam.
    defer(
      registerMapViewListener(window, (view) => {
        scene.viewer.scene.camera.setView({
          destination: Cesium.Cartesian3.fromDegrees(
            view.longitude,
            view.latitude,
            view.altitude,
          ),
          orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 },
        });
        stage.publishCamera();
      }),
    );
    adoptCredits();
    document.documentElement.dataset.mapState = 'ready';
    // The Couches switches drive the application's own catalog. It is its own
    // chunk, loaded after the globe is on screen so the first paint never
    // carries it; a failure shows in the sheet, not the console.
    void import('./layers.js')
      .then(({ mountLayerControls }) =>
        mountLayerControls({
          viewer: scene.viewer,
          mapStackController: scene.mapStackController,
          surface: scene.operations?.surface,
          signal: controller.signal,
          defer,
        }),
      )
      .catch(failLayers);
    return scene;
  } catch (error) {
    // The CSS surface stays; the reason is reported once, not hidden.
    document.documentElement.dataset.mapState = 'failed';
    document.documentElement.dataset.mapError = String(
      error && error.message ? error.message : error,
    ).slice(0, 200);
    console.error('The map scene did not start:', error);
    controller.abort();
    for (const finalize of finalizers.reverse()) {
      try {
        finalize();
      } catch {
        /* cleanup is best effort */
      }
    }
    return null;
  }
}
