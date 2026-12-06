/**
 * Revit geometry → 3D primitives → an orthographic projection, with no DOM.
 *
 * A `revit-mcp` bridge publishes element extents only when its `get_geometry`
 * tool returns them (`min`/`max` in the project's units, or a level elevation).
 * Everything here follows the project's rule about Revit data: nothing is
 * invented. An element without a published extent is counted as ignored, a
 * bridge that publishes no geometry answers `sans-geometrie`, and a unit this
 * module cannot convert keeps the geometry out instead of guessing a scale.
 *
 * The projection is the one part of the 3D view a test can check without a
 * browser or WebGL: it returns sorted, shaded polygons in viewport pixels, and
 * the Cesium scene draws the very same primitives.
 */

/** No element carries a published extent: nothing may be drawn. */
export const SANS_GEOMETRIE = 'sans-geometrie';
/** The bridge publishes extents in units this module cannot scale. */
export const UNITES_INCONNUES = 'unites-inconnues';

/** Factors to metres, keyed by the spellings a bridge publishes. */
const FACTEURS = Object.freeze({
  millimetres: 0.001,
  millimetre: 0.001,
  millimeters: 0.001,
  millimeter: 0.001,
  mm: 0.001,
  centimetres: 0.01,
  centimetre: 0.01,
  centimeters: 0.01,
  centimeter: 0.01,
  cm: 0.01,
  metres: 1,
  metre: 1,
  meters: 1,
  meter: 1,
  m: 1,
});

/**
 * Metres per project unit, or null when the unit is not one this module knows.
 * A wrong scale silently shrinks a building to a dot, so an unknown unit is a
 * refusal, not a default.
 * @param {unknown} units
 * @returns {number|null}
 */
export function facteurVersMetres(units) {
  const key = String(units ?? '')
    .trim()
    .toLowerCase();
  if (!key) return null;
  return Object.hasOwn(FACTEURS, key) ? FACTEURS[key] : null;
}

/** A finite number, or null. Strings from a bridge are accepted only if numeric. */
function nombre(value) {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/** `[x, y, z]` from an array or `{x, y, z}` object, or null. */
function point(value) {
  if (Array.isArray(value) && value.length >= 3) {
    const [x, y, z] = value.map(nombre);
    return x === null || y === null || z === null ? null : [x, y, z];
  }
  if (value && typeof value === 'object') {
    const x = nombre(value.x);
    const y = nombre(value.y);
    const z = nombre(value.z);
    return x === null || y === null || z === null ? null : [x, y, z];
  }
  return null;
}

/**
 * The published extent of one element, in metres, or null.
 *
 * `min`/`max` is what a bridge can answer cheaply for any element, so it is the
 * shape this module reads. A level elevation alone is not an extent: it says
 * where a storey starts, not how big anything on it is.
 */
function boiteMetres(element, facteur) {
  const min = point(element?.min);
  const max = point(element?.max);
  if (!min || !max) return null;
  const bas = [
    Math.min(min[0], max[0]),
    Math.min(min[1], max[1]),
    Math.min(min[2], max[2]),
  ];
  const haut = [
    Math.max(min[0], max[0]),
    Math.max(min[1], max[1]),
    Math.max(min[2], max[2]),
  ];
  const taille = haut.map((value, index) => value - bas[index]);
  if (taille.some((value) => value <= 0)) return null;
  const centre = haut.map(
    (value, index) => bas[index] + (value - bas[index]) / 2,
  );
  return {
    centre: centre.map((value) => value * facteur),
    taille: taille.map((value) => value * facteur),
  };
}

/**
 * Normalise a `get_geometry` payload into primitives in metres.
 *
 * @param {{units?: unknown, levels?: unknown[], elements?: unknown[]}|null} geometrie
 * @returns {{
 *   primitives: Array<{elementId: unknown, categorie: string, niveau: string|null,
 *     centre: number[], taille: number[]}>,
 *   niveaux: Array<{nom: string, elevation: number|null}>,
 *   motif: string|null,
 *   ignorees: number,
 *   facteur: number|null,
 * }}
 */
export function primitivesDepuisGeometrie(geometrie) {
  const elements = Array.isArray(geometrie?.elements) ? geometrie.elements : [];
  if (elements.length === 0)
    return {
      primitives: [],
      niveaux: [],
      motif: SANS_GEOMETRIE,
      ignorees: 0,
      facteur: null,
    };

  const facteur = facteurVersMetres(geometrie?.units);
  if (facteur === null)
    return {
      primitives: [],
      niveaux: [],
      motif: UNITES_INCONNUES,
      ignorees: elements.length,
      facteur: null,
    };

  const primitives = [];
  let ignorees = 0;
  for (const element of elements) {
    const boite = boiteMetres(element, facteur);
    if (!boite) {
      ignorees += 1;
      continue;
    }
    primitives.push({
      elementId: element?.elementId ?? null,
      categorie: String(element?.category ?? 'Inconnue'),
      niveau: element?.level == null ? null : String(element.level),
      centre: boite.centre,
      taille: boite.taille,
    });
  }

  const niveaux = (Array.isArray(geometrie?.levels) ? geometrie.levels : [])
    .map((level) => {
      const elevation = nombre(level?.elevation);
      return {
        nom: String(level?.name ?? level?.nom ?? ''),
        elevation: elevation === null ? null : elevation * facteur,
      };
    })
    .filter((level) => level.nom);

  return {
    primitives,
    niveaux,
    motif: primitives.length === 0 ? SANS_GEOMETRIE : null,
    ignorees,
    facteur,
  };
}

/** The bounding box of primitives, in metres: `{centre, taille}` or null. */
export function enveloppe(primitives) {
  if (!Array.isArray(primitives) || primitives.length === 0) return null;
  const bas = [Infinity, Infinity, Infinity];
  const haut = [-Infinity, -Infinity, -Infinity];
  for (const primitive of primitives) {
    for (let axis = 0; axis < 3; axis += 1) {
      const demi = primitive.taille[axis] / 2;
      bas[axis] = Math.min(bas[axis], primitive.centre[axis] - demi);
      haut[axis] = Math.max(haut[axis], primitive.centre[axis] + demi);
    }
  }
  return {
    bas,
    haut,
    centre: bas.map((value, axis) => value + (haut[axis] - value) / 2),
    taille: haut.map((value, axis) => value - bas[axis]),
  };
}

/** The eight corners of one primitive's box. */
function coins(primitive) {
  const [cx, cy, cz] = primitive.centre;
  const [dx, dy, dz] = primitive.taille;
  const hx = dx / 2;
  const hy = dy / 2;
  const hz = dz / 2;
  return [
    [cx - hx, cy - hy, cz - hz],
    [cx + hx, cy - hy, cz - hz],
    [cx + hx, cy + hy, cz - hz],
    [cx - hx, cy + hy, cz - hz],
    [cx - hx, cy - hy, cz + hz],
    [cx + hx, cy - hy, cz + hz],
    [cx + hx, cy + hy, cz + hz],
    [cx - hx, cy + hy, cz + hz],
  ];
}

/** The six quads of a box, each with its outward normal and corner indices. */
const FACES = Object.freeze([
  { indices: [4, 5, 6, 7], normale: [0, 0, 1] },
  { indices: [0, 3, 2, 1], normale: [0, 0, -1] },
  { indices: [5, 1, 2, 6], normale: [1, 0, 0] },
  { indices: [0, 4, 7, 3], normale: [-1, 0, 0] },
  { indices: [3, 7, 6, 2], normale: [0, 1, 0] },
  { indices: [0, 1, 5, 4], normale: [0, -1, 0] },
]);

const produit = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Camera basis from a yaw (`azimut`, degrees) and a pitch (`elevation`, degrees). */
export function baseCamera(azimut = 35, elevation = 28) {
  const a = (azimut * Math.PI) / 180;
  const e = (elevation * Math.PI) / 180;
  const avant = [
    Math.cos(e) * Math.cos(a),
    Math.cos(e) * Math.sin(a),
    -Math.sin(e),
  ];
  const droite = [-Math.sin(a), Math.cos(a), 0];
  const haut = [
    Math.sin(e) * Math.cos(a),
    Math.sin(e) * Math.sin(a),
    Math.cos(e),
  ];
  return { avant, droite, haut };
}

/** Light from above and to the left: a fixed shading term, not a light source claim. */
const LUMIERE = Object.freeze(
  (() => {
    const v = [-0.4, -0.5, 0.77];
    const n = Math.hypot(...v);
    return v.map((value) => value / n);
  })(),
);

/**
 * Project primitives orthographically into a viewport.
 *
 * Faces pointing away are dropped, the rest are shaded 0.42..1 by their normal
 * against a fixed light, and polygons come back painter-sorted: farthest first,
 * so an SVG can draw them in order.
 *
 * @param {Array<{centre: number[], taille: number[], categorie?: string, niveau?: string|null, elementId?: unknown}>} primitives
 * @param {{azimut?: number, elevation?: number, largeur?: number, hauteur?: number, marge?: number}} [options]
 */
export function projectionOrthographique(
  primitives,
  {
    azimut = 35,
    elevation = 28,
    largeur = 800,
    hauteur = 600,
    marge = 24,
  } = {},
) {
  const liste = Array.isArray(primitives) ? primitives : [];
  const boite = enveloppe(liste);
  if (!boite) return { polygones: [], largeur, hauteur, echelle: 0 };

  const { avant, droite, haut } = baseCamera(azimut, elevation);
  const brute = [];
  for (const primitive of liste) {
    const sommets = coins(primitive);
    for (const face of FACES) {
      // Back-face culling: a face whose outward normal points away cannot be seen.
      if (produit(face.normale, avant) >= 0) continue;
      const points3d = face.indices.map((index) => sommets[index]);
      const profondeur =
        points3d.reduce((total, p) => total + produit(p, avant), 0) /
        points3d.length;
      const eclat = 0.42 + 0.58 * Math.max(0, produit(face.normale, LUMIERE));
      brute.push({
        points3d,
        profondeur,
        eclat,
        categorie: primitive.categorie ?? 'Inconnue',
        niveau: primitive.niveau ?? null,
        elementId: primitive.elementId ?? null,
      });
    }
  }

  // Fit the projected extent into the viewport. Depth does not enter the fit.
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const polygon of brute) {
    for (const p of polygon.points3d) {
      const x = produit(p, droite);
      const y = produit(p, haut);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  const largeurUtile = Math.max(1, largeur - 2 * marge);
  const hauteurUtile = Math.max(1, hauteur - 2 * marge);
  const echelle = Math.min(
    largeurUtile / Math.max(1e-6, maxX - minX),
    hauteurUtile / Math.max(1e-6, maxY - minY),
  );
  const centreX = (minX + maxX) / 2;
  const centreY = (minY + maxY) / 2;

  const polygones = brute
    .sort((a, b) => b.profondeur - a.profondeur)
    .map((polygon) => ({
      points: polygon.points3d.map((p) => [
        Math.round(
          (largeur / 2 + (produit(p, droite) - centreX) * echelle) * 100,
        ) / 100,
        // Screen y grows downwards; the projection's y grows upwards.
        Math.round(
          (hauteur / 2 - (produit(p, haut) - centreY) * echelle) * 100,
        ) / 100,
      ]),
      profondeur: Math.round(polygon.profondeur * 1000) / 1000,
      eclat: Math.round(polygon.eclat * 100) / 100,
      categorie: polygon.categorie,
      niveau: polygon.niveau,
      elementId: polygon.elementId,
    }));

  return {
    polygones,
    largeur,
    hauteur,
    echelle: Math.round(echelle * 100) / 100,
  };
}
