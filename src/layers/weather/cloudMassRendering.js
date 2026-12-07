/**
 * Soft, readable cloud masses for the globe host.
 *
 * These billboards are a derived presentation of the observed infrared cloud
 * raster, not an observed 3D volume. They are drawn only while the official
 * raster is the active weather frame, only on the globe host, and only when the
 * camera is close enough for a cloud mass to read as a mass instead of noise.
 */
import { sampleCloudMassField } from './cloudMassField.js';

/** Above this camera height the whole globe is visible: keep the raster only. */
export const CLOUD_MASS_MAX_CAMERA_HEIGHT_M = 1_800_000;
/** Re-evaluate visibility at most this often while the camera moves. */
export const CLOUD_MASS_VISIBILITY_MS = 250;

function defaultCanvas() {
  return globalThis.document?.createElement?.('canvas');
}

/** One shared, soft multi-lobe texture: no per-puff image upload. */
function buildPuffTexture(createCanvas) {
  const canvas = createCanvas();
  if (!canvas) return null;
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.clearRect(0, 0, 128, 128);
  const lobes = [
    [64, 66, 46, 0.62],
    [38, 74, 31, 0.4],
    [91, 75, 30, 0.36],
    [55, 48, 29, 0.38],
    [79, 51, 25, 0.32],
  ];
  for (const [x, y, radius, alpha] of lobes) {
    const gradient = context.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, `rgba(255,255,255,${alpha})`);
    gradient.addColorStop(0.55, `rgba(255,255,255,${alpha * 0.55})`);
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = gradient;
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
  }
  return canvas.toDataURL?.('image/png') || null;
}

/**
 * @param {{viewer:object,cesium:object,createCanvas?:Function}} options
 * @returns {object} renderer with setField/setAlpha/setHidden/clear/destroy
 */
export function createCloudMassRendering({
  viewer,
  cesium,
  createCanvas = defaultCanvas,
}) {
  // Test hosts and non-WebGL environments may not carry Cesium primitives.
  if (
    !viewer?.scene?.primitives ||
    typeof cesium?.BillboardCollection !== 'function' ||
    typeof cesium?.Cartesian3?.fromDegrees !== 'function'
  ) {
    return noopRenderer();
  }

  let collection = null;
  let puffs = [];
  let alpha = 1;
  let hidden = false;
  let visible = false;
  let lastVisibilityCheck = -Infinity;
  let offPreRender = null;
  let texture = null;

  function ensureCollection() {
    if (collection) return collection;
    const options = {};
    if (cesium.BlendOption?.TRANSLUCENT !== undefined)
      options.blendOption = cesium.BlendOption.TRANSLUCENT;
    collection = new cesium.BillboardCollection(options);
    collection.show = false;
    viewer.scene.primitives.add(collection);
    return collection;
  }

  function cameraHeight() {
    return Number(viewer?.camera?.positionCartographic?.height) || 0;
  }

  function updateVisibility(force = false) {
    const now = globalThis.performance?.now?.() ?? Date.now();
    if (!force && now - lastVisibilityCheck < CLOUD_MASS_VISIBILITY_MS) return;
    lastVisibilityCheck = now;
    const next =
      !hidden &&
      puffs.length > 0 &&
      cameraHeight() < CLOUD_MASS_MAX_CAMERA_HEIGHT_M;
    if (next === visible) return;
    visible = next;
    if (collection) collection.show = visible;
    viewer.scene.requestRender?.();
  }

  function applyPuff(puff) {
    return {
      position: cesium.Cartesian3.fromDegrees(puff.lon, puff.lat, puff.heightM),
      image: texture,
      width: puff.sizeM,
      height: puff.sizeM * puff.aspect,
      sizeInMeters: true,
      rotation: puff.rotation,
      alignedAxis: cesium.Cartesian3.ZERO,
      horizontalOrigin: cesium.HorizontalOrigin?.CENTER,
      verticalOrigin: cesium.VerticalOrigin?.CENTER,
      color: new cesium.Color(1, 1, 1, puff.opacity * alpha),
      disableDepthTestDistance: 0,
    };
  }

  function rebuild() {
    const target = ensureCollection();
    target.removeAll();
    if (!texture) {
      target.show = false;
      visible = false;
      return;
    }
    for (const puff of puffs) target.add(applyPuff(puff));
    updateVisibility(true);
  }

  function setField(source, bounds) {
    const field = sampleCloudMassField(source, bounds, { createCanvas });
    puffs = field.puffs;
    if (!texture) texture = buildPuffTexture(createCanvas);
    rebuild();
  }

  function setAlpha(value) {
    const next = Math.max(0, Math.min(1, Number(value) || 0));
    if (next === alpha) return;
    alpha = next;
    if (!collection) return;
    for (let i = 0; i < collection.length; i++) {
      const billboard = collection.get(i);
      const puff = puffs[i];
      if (billboard && puff)
        billboard.color = new cesium.Color(1, 1, 1, puff.opacity * alpha);
    }
    viewer.scene.requestRender?.();
  }

  function setHidden(value) {
    hidden = Boolean(value);
    updateVisibility(true);
  }

  function clear() {
    puffs = [];
    visible = false;
    if (collection) {
      collection.removeAll();
      collection.show = false;
    }
    viewer.scene.requestRender?.();
  }

  function destroy() {
    clear();
    if (offPreRender) {
      offPreRender();
      offPreRender = null;
    }
    if (collection) {
      const primitives = viewer.scene.primitives;
      if (primitives.contains?.(collection)) primitives.remove(collection);
      else collection.destroy?.();
      collection = null;
    }
    texture = null;
  }

  offPreRender = viewer.scene.preRender?.addEventListener(() => {
    updateVisibility();
  });

  function getDiagnostics() {
    return {
      puffs: puffs.length,
      visible,
      cameraHeightM: cameraHeight(),
      alpha,
      hidden,
      derived: 'observed-infrared-raster',
    };
  }

  return {
    setField,
    setAlpha,
    setHidden,
    clear,
    destroy,
    getDiagnostics,
  };
}

function noopRenderer() {
  return {
    setField() {},
    setAlpha() {},
    setHidden() {},
    clear() {},
    destroy() {},
    getDiagnostics() {
      return {
        puffs: 0,
        visible: false,
        cameraHeightM: 0,
        alpha: 1,
        hidden: true,
        derived: 'observed-infrared-raster',
      };
    },
  };
}
