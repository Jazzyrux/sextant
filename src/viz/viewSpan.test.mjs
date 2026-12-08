import test from 'node:test';
import assert from 'node:assert/strict';

import {
  frustumZoom,
  pickPoint,
  screenSpanDegrees,
  screenZoom,
} from './viewSpan.js';

/**
 * Une scène de 1000 × 800 px dont chaque rayon touche l'ellipsoïde.
 * Les points sont exprimés en mètres : 500 m par pixel d'écran.
 */
function stubScene({ metresPerPixel = 500, blind = false } = {}) {
  const camera = {
    pickEllipsoid: (screen) =>
      blind
        ? null
        : { x: screen.x * metresPerPixel, y: screen.y * metresPerPixel, z: 0 },
    getPickRay: () => null,
  };
  const scene = {
    canvas: { clientWidth: 1000, clientHeight: 800 },
    globe: { ellipsoid: {}, pick: () => null },
    camera,
  };
  return { scene, camera };
}

test('the width seen is measured between two screen points', () => {
  const { scene, camera } = stubScene();
  const measured = screenSpanDegrees({ scene, camera });
  assert.equal(measured.source, 'horizontal');
  // 300 px × 500 m/px = 150 km entre les deux points, sur 0,3 de la largeur.
  const expected = 150 / 111.32 / 0.3;
  assert.ok(Math.abs(measured.span - expected) < 1e-6, String(measured.span));
});

test('the zoom follows the measured span', () => {
  const { scene, camera } = stubScene();
  const zoomed = screenZoom({ scene, camera });
  const span = 150 / 111.32 / 0.3;
  assert.ok(Math.abs(zoomed.zoom - Math.log2(360 / span)) < 1e-9);
  assert.equal(zoomed.source, 'horizontal');
});

test('a blind scene answers nothing rather than a fake world view', () => {
  const { scene, camera } = stubScene({ blind: true });
  assert.equal(pickPoint({ scene, camera, x: 10, y: 10 }), null);
  assert.equal(screenSpanDegrees({ scene, camera }), null);
  assert.equal(screenZoom({ scene, camera }), null);
});

test('a vertical pair stands in when the horizontal one leaves the globe', () => {
  const { scene, camera } = stubScene();
  // Seuls les rayons hors de la ligne médiane touchent.
  camera.pickEllipsoid = (screen) =>
    screen.y === 400 ? null : { x: 0, y: screen.y * 500, z: 0 };
  const measured = screenSpanDegrees({ scene, camera });
  assert.equal(measured.source, 'vertical');
  // 240 px × 500 m = 120 km sur 0,3 de la hauteur, ramené à la largeur.
  const expected = (120 / 111.32 / 0.3) * (1000 / 800);
  assert.ok(Math.abs(measured.span - expected) < 1e-6, String(measured.span));
});

test('a flat view is measured by its frustum, in metres', () => {
  const flat = frustumZoom({
    camera: {
      frustum: { left: -1_000_000, right: 1_000_000 },
      positionCartographic: { latitude: 0 },
    },
  });
  assert.equal(flat.source, 'frustum');
  assert.ok(Math.abs(flat.span - 2000 / 111.32) < 1e-9, String(flat.span));
  assert.ok(Math.abs(flat.zoom - Math.log2(360 / (2000 / 111.32))) < 1e-9);
});

test('a perspective frustum publishes no left/right, so nothing is claimed', () => {
  assert.equal(frustumZoom({ camera: { frustum: { fovy: 1 } } }), null);
  assert.equal(frustumZoom({}), null);
});
