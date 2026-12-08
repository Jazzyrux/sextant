/**
 * @module viz/viewSpan
 * @description La largeur réellement vue, mesurée à l'écran.
 *
 * La hauteur de caméra ne dit rien en vue aplatie (elle reste voisine du rayon
 * terrestre) et le rectangle vu peut revenir vide : les deux annonçaient
 * « monde » alors que l'on était entré dans un pays, et la couche restait donc
 * à la maille pays. Ce module mesure ce que l'écran montre vraiment : deux
 * points pris sur le canevas, posés sur l'ellipsoïde, et la distance entre eux.
 *
 * **Aucune classe Cesium n'est construite ici.** L'application charge Cesium
 * comme script global (`/cesium/Cesium.js`) : un `Cartesian2` venu du paquet
 * npm appartient à une autre copie et la scène refuse de le lire. Les positions
 * d'écran sont donc de simples `{x, y}`, que Cesium copie champ par champ, et
 * les distances se calculent en arithmétique.
 */

import { zoomFromSpan } from '../data/resolutionLadder.mjs';

/** Kilomètres par degré, méridien moyen. */
const KM_PER_DEGREE_LAT = 111.32;

/** Les trois coordonnées d'un point, ou `null`. */
function readXyz(value) {
  const x = Number(value?.x);
  const y = Number(value?.y);
  const z = Number(value?.z);
  return [x, y, z].every(Number.isFinite) ? { x, y, z } : null;
}

/**
 * Un point du canevas posé sur l'ellipsoïde.
 * @returns {{x:number,y:number,z:number}|null} `null` si le rayon ne touche rien
 */
export function pickPoint({ Cesium, scene, camera, x, y }) {
  if (!camera) return null;
  // Objet littéral volontaire : voir l'en-tête du module.
  const screen = { x, y };
  const ellipsoid = scene?.globe?.ellipsoid ?? Cesium?.Ellipsoid?.WGS84 ?? null;
  const attempts = [
    () => camera.pickEllipsoid?.(screen, ellipsoid),
    () => camera.pickEllipsoid?.(screen),
    () => scene?.globe?.pick?.(camera.getPickRay?.(screen), scene),
  ];
  for (const attempt of attempts) {
    let hit = null;
    try {
      hit = attempt();
    } catch {
      hit = null;
    }
    const point = readXyz(hit?.cartesian ?? hit);
    if (point) return point;
  }
  return null;
}

/** La distance en kilomètres entre deux points de l'ellipsoïde. */
function distanceKm(left, right) {
  return (
    Math.hypot(left.x - right.x, left.y - right.y, left.z - right.z) / 1000
  );
}

/** La latitude d'un point de l'ellipsoïde, en radians. */
function latitudeOf(point) {
  const radius = Math.hypot(point.x, point.y, point.z);
  if (!(radius > 0)) return null;
  const sin = point.z / radius;
  if (!Number.isFinite(sin)) return null;
  return Math.asin(Math.max(-1, Math.min(1, sin)));
}

/**
 * La partie du canevas réellement à l'écran, en coordonnées canevas.
 * Sans fenêtre (test, worker), le canevas entier fait foi.
 */
function visibleRect({ canvas, width, height }) {
  const fallback = { x: 0, y: 0, width, height };
  let box = null;
  try {
    box = canvas?.getBoundingClientRect?.() ?? null;
  } catch {
    box = null;
  }
  const viewWidth = Number(globalThis.window?.innerWidth);
  const viewHeight = Number(globalThis.window?.innerHeight);
  if (!box || !(viewWidth > 0) || !(viewHeight > 0)) return fallback;
  const boxLeft = Number(box.left) || 0;
  const boxTop = Number(box.top) || 0;
  const left = Math.max(0, boxLeft);
  const top = Math.max(0, boxTop);
  const right = Math.min(viewWidth, boxLeft + (Number(box.width) || width));
  const bottom = Math.min(viewHeight, boxTop + (Number(box.height) || height));
  const visibleWidth = right - left;
  const visibleHeight = bottom - top;
  if (!(visibleWidth > 0) || !(visibleHeight > 0)) return fallback;
  return {
    x: left - boxLeft,
    y: top - boxTop,
    width: Math.min(visibleWidth, width),
    height: Math.min(visibleHeight, height),
  };
}

/**
 * Degrés de longitude couverts par la largeur du canevas.
 *
 * La paire horizontale est préférée : c'est la largeur que l'œil lit. Si elle
 * sort de l'ellipsoïde (vue rasante, ciel), la paire verticale est ramenée à la
 * largeur par le rapport d'aspect. `null` quand aucune paire ne répond — la
 * couche retombe alors sur un autre signal, explicitement.
 *
 * @returns {{span:number, source:'horizontal'|'vertical'}|null}
 */
export function screenSpanDegrees({
  Cesium,
  scene,
  camera,
  from = 0.35,
  to = 0.65,
} = {}) {
  const canvas = scene?.canvas;
  const width = Number(canvas?.clientWidth);
  const height = Number(canvas?.clientHeight);
  if (!scene || !camera || !(width > 0) || !(height > 0)) return null;
  const fraction = to - from;
  if (!(fraction > 0)) return null;
  // Le canevas peut être plus haut que la fenêtre (il suit le document) : une
  // paire prise à 90 % de sa hauteur sort de l'écran et rate le globe. On
  // échantillonne donc autour du centre **visible**.
  const rect = visibleRect({ canvas, width, height });

  const horizontal = () => {
    const left = pickPoint({
      Cesium,
      scene,
      camera,
      x: rect.x + rect.width * from,
      y: rect.y + rect.height / 2,
    });
    const right = pickPoint({
      Cesium,
      scene,
      camera,
      x: rect.x + rect.width * to,
      y: rect.y + rect.height / 2,
    });
    if (!left || !right) return null;
    const km = distanceKm(left, right);
    if (!(km > 0)) return null;
    // Un degré de longitude vaut 111,32 km × cos(latitude) : sans cette
    // correction, le Canada paraîtrait plus zoomé que la France au même cadrage.
    const known = [latitudeOf(left), latitudeOf(right)].filter((lat) =>
      Number.isFinite(lat),
    );
    const meanLat = known.length
      ? known.reduce((sum, lat) => sum + lat, 0) / known.length
      : 0;
    const kmPerDegree = Math.max(1, KM_PER_DEGREE_LAT * Math.cos(meanLat));
    return km / kmPerDegree / fraction;
  };

  const vertical = () => {
    const top = pickPoint({
      Cesium,
      scene,
      camera,
      x: rect.x + rect.width / 2,
      y: rect.y + rect.height * from,
    });
    const bottom = pickPoint({
      Cesium,
      scene,
      camera,
      x: rect.x + rect.width / 2,
      y: rect.y + rect.height * to,
    });
    if (!top || !bottom) return null;
    const km = distanceKm(top, bottom);
    if (!(km > 0)) return null;
    const degreesAcrossHeight = km / KM_PER_DEGREE_LAT / fraction;
    return degreesAcrossHeight * (rect.width / rect.height);
  };

  const wide = horizontal();
  if (Number.isFinite(wide) && wide > 0)
    return { span: wide, source: 'horizontal' };
  const tall = vertical();
  if (Number.isFinite(tall) && tall > 0)
    return { span: tall, source: 'vertical' };
  return null;
}

/**
 * Le zoom d'une caméra orthographique — la vue aplatie.
 *
 * En vue plate la hauteur de caméra ne bouge plus (elle reste voisine du rayon
 * terrestre) et les rayons peuvent ne rien toucher : c'est le frustum qui porte
 * la largeur vue, en mètres.
 * @returns {{zoom:number, span:number, source:'frustum'}|null}
 */
export function frustumZoom({ camera } = {}) {
  const frustum = camera?.frustum;
  const left = Number(frustum?.left);
  const right = Number(frustum?.right);
  if (!Number.isFinite(left) || !Number.isFinite(right)) return null;
  const metres = Math.abs(right - left);
  if (!(metres > 0)) return null;
  const meanLat = Number(camera?.positionCartographic?.latitude);
  const kmPerDegree = Math.max(
    1,
    KM_PER_DEGREE_LAT * Math.cos(Number.isFinite(meanLat) ? meanLat : 0),
  );
  const span = metres / 1000 / kmPerDegree;
  return { zoom: zoomFromSpan(span), span, source: 'frustum' };
}

/**
 * Le zoom d'échelle mesuré à l'écran.
 * @returns {{zoom:number, span:number, source:string}|null}
 */
export function screenZoom(options = {}) {
  const measured = screenSpanDegrees(options);
  if (!measured) return null;
  return {
    zoom: zoomFromSpan(measured.span),
    span: measured.span,
    source: measured.source,
  };
}
