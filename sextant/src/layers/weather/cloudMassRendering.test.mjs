import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CLOUD_MASS_MAX_CAMERA_HEIGHT_M,
  createCloudMassRendering,
} from './cloudMassRendering.js';
import * as Cesium from 'cesium';

function event() {
  const listeners = new Set();
  return {
    addEventListener(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    emit() {
      for (const fn of [...listeners]) fn();
    },
  };
}

function canvas() {
  const surface = {
    width: 0,
    height: 0,
    getContext() {
      return {
        clearRect() {},
        beginPath() {},
        arc() {},
        fill() {},
        createRadialGradient() {
          return { addColorStop() {} };
        },
        drawImage() {},
        getImageData(x, y, width, height) {
          const data = new Uint8ClampedArray(width * height * 4);
          data.fill(230);
          return { width, height, data };
        },
      };
    },
    toDataURL() {
      return 'data:image/png;base64,cloud';
    },
  };
  return surface;
}

class BillboardCollection {
  constructor() {
    this.items = [];
    this.show = true;
  }
  add(options) {
    const billboard = { ...options };
    this.items.push(billboard);
    return billboard;
  }
  removeAll() {
    this.items = [];
  }
  get(index) {
    return this.items[index];
  }
  get length() {
    return this.items.length;
  }
  destroy() {
    this.destroyed = true;
  }
}

function harness() {
  const preRender = event();
  const primitives = {
    items: [],
    add(item) {
      this.items.push(item);
    },
    contains(item) {
      return this.items.includes(item);
    },
    remove(item) {
      this.items = this.items.filter((entry) => entry !== item);
      item.destroyed = true;
    },
  };
  const viewer = {
    camera: { positionCartographic: { height: 20_000 } },
    scene: {
      preRender,
      primitives,
      requestRender() {},
    },
  };
  return { viewer, preRender, primitives };
}

test('cloud masses render as capped in-metre billboards', () => {
  const h = harness();
  const rendering = createCloudMassRendering({
    viewer: h.viewer,
    cesium: { ...Cesium, BillboardCollection },
    createCanvas: canvas,
  });
  rendering.setField(canvas(), {
    west: -10,
    south: 40,
    east: 10,
    north: 50,
  });
  const diagnostics = rendering.getDiagnostics();
  assert.ok(diagnostics.puffs > 0);
  assert.ok(diagnostics.puffs <= 300);
  assert.equal(diagnostics.visible, true);
  assert.equal(diagnostics.derived, 'observed-infrared-raster');
  const collection = h.primitives.items[0];
  assert.equal(collection.items.length, diagnostics.puffs);
  assert.ok(collection.items.every((item) => item.sizeInMeters === true));
  assert.ok(collection.items.every((item) => item.width >= 15_000));
  assert.ok(collection.items.every((item) => item.height > 0));
  rendering.destroy();
  assert.equal(h.primitives.items.length, 0);
});

test('cloud masses hide at global zoom, on demand, and clear with the layer', () => {
  const h = harness();
  const rendering = createCloudMassRendering({
    viewer: h.viewer,
    cesium: { ...Cesium, BillboardCollection },
    createCanvas: canvas,
  });
  rendering.setField(canvas(), {
    west: -10,
    south: 40,
    east: 10,
    north: 50,
  });
  const collection = h.primitives.items[0];
  h.viewer.camera.positionCartographic.height =
    CLOUD_MASS_MAX_CAMERA_HEIGHT_M + 1;
  rendering.setHidden(false);
  assert.equal(collection.show, false);
  h.viewer.camera.positionCartographic.height = 20_000;
  rendering.setHidden(false);
  assert.equal(collection.show, true);
  rendering.setHidden(true);
  assert.equal(collection.show, false);
  rendering.clear();
  assert.equal(collection.items.length, 0);
  assert.equal(rendering.getDiagnostics().puffs, 0);
});

test('cloud mass opacity follows the weather-layer alpha', () => {
  const h = harness();
  const rendering = createCloudMassRendering({
    viewer: h.viewer,
    cesium: { ...Cesium, BillboardCollection },
    createCanvas: canvas,
  });
  rendering.setField(canvas(), {
    west: -10,
    south: 40,
    east: 10,
    north: 50,
  });
  const collection = h.primitives.items[0];
  const before = collection.items[0].color.alpha;
  rendering.setAlpha(0.25);
  const after = collection.items[0].color.alpha;
  assert.ok(after < before);
  rendering.destroy();
});
