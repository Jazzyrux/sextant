/**
 * Isometric projection: boxes in, geometry out.
 *
 * Pure arithmetic, no dependency, no canvas, no browser. The camera looks down
 * the +x/+y/+z diagonal, so the three visible faces of a box are its top, its
 * +x face and its +y face, and painting them far-to-near is enough for massing.
 *
 * Output is deterministic: same primitives, same bytes. Colours come from the
 * category order, never from a clock or a hash seed.
 *
 * `geometrieProjetee` is the shared step: the SVG writer below and the PNG
 * rasteriser both paint exactly those polygons, so the two renders of one model
 * cannot disagree.
 */

const COS30 = Math.cos(Math.PI / 6);
const SIN30 = Math.sin(Math.PI / 6);

export const PALETTE = Object.freeze([
  '#4f8cff', '#59d0a6', '#f2b455', '#e2708a', '#a98bff', '#6fc9e8', '#c9d15a', '#9aa7b8',
]);

export function projeterPoint([x, y, z]) {
  return [(x - y) * COS30, (x + y) * SIN30 - z];
}

function facesDe(primitive) {
  const [x0, y0, z0] = primitive.min;
  const [x1, y1, z1] = primitive.max;
  return [
    { cle: [x0 + (x1 - x0) / 2, y0 + (y1 - y0) / 2, z1], points: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]] },
    { cle: [x1, y0 + (y1 - y0) / 2, z0 + (z1 - z0) / 2], points: [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]] },
    { cle: [x0 + (x1 - x0) / 2, y1, z0 + (z1 - z0) / 2], points: [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]] },
  ];
}

const arrondi = (valeur) => Math.round(valeur * 100) / 100;

export function echapper(texte) {
  return String(texte).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

/**
 * Projected polygons in device pixels, far faces first.
 * @returns {{faces: {points: number[][], couleur: string, id: string}[], largeur: number, hauteur: number, boites: number, niveaux: string[], categories: string[]}}
 */
export function geometrieProjetee(primitives, options = {}) {
  const largeur = Math.max(240, Math.round(options.largeur ?? 1280));
  const hauteur = Math.max(200, Math.round(options.hauteur ?? 900));
  const marge = Math.max(8, Math.round(options.marge ?? 48));
  const boites = Array.isArray(primitives) ? primitives : [];
  const categories = [...new Set(boites.map((b) => String(b.categorie ?? 'Sans catégorie')))].sort();
  const niveaux = [...new Set(boites.map((b) => b.niveau).filter((n) => n !== null && n !== undefined).map(String))].sort();

  const faces = [];
  for (const [index, boite] of boites.entries()) {
    const couleur = PALETTE[categories.indexOf(String(boite.categorie ?? 'Sans catégorie')) % PALETTE.length];
    for (const face of facesDe(boite)) {
      faces.push({ ...face, couleur, id: boite.id ?? index, profondeur: face.cle[0] + face.cle[1] + face.cle[2] });
    }
  }
  // Far faces first: along +x/+y/+z a larger sum is nearer the camera.
  faces.sort((a, b) => a.profondeur - b.profondeur);

  const pointsProjetes = faces.flatMap((face) => face.points.map(projeterPoint));
  let boite = { minX: 0, maxX: largeur, minY: 0, maxY: hauteur };
  if (pointsProjetes.length) {
    boite = pointsProjetes.reduce((acc, [x, y]) => ({
      minX: Math.min(acc.minX, x), maxX: Math.max(acc.maxX, x),
      minY: Math.min(acc.minY, y), maxY: Math.max(acc.maxY, y),
    }), { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity });
  }
  const reserveHaut = 78;
  const reserveBas = 64;
  const largeurUtile = Math.max(1, largeur - marge * 2);
  const hauteurUtile = Math.max(1, hauteur - marge * 2 - reserveHaut - reserveBas);
  const largeurModele = Math.max(1e-6, boite.maxX - boite.minX);
  const hauteurModele = Math.max(1e-6, boite.maxY - boite.minY);
  const echelle = Math.min(largeurUtile / largeurModele, hauteurUtile / hauteurModele);
  const decalageX = marge + (largeurUtile - largeurModele * echelle) / 2 - boite.minX * echelle;
  const decalageY = marge + reserveHaut + (hauteurUtile - hauteurModele * echelle) / 2 - boite.minY * echelle;

  return {
    faces: faces.map((face) => ({
      id: String(face.id),
      couleur: face.couleur,
      points: face.points.map((point) => projeterPoint(point).map((valeur, axe) => arrondi(valeur * echelle + (axe === 0 ? decalageX : decalageY)))),
    })),
    largeur,
    hauteur,
    marge,
    boites: boites.length,
    niveaux,
    categories,
  };
}

/** @returns {{svg: string, polygones: number, boites: number, niveaux: string[], categories: string[]}} */
export function rendreIsometrique(primitives, options = {}) {
  const geometrie = geometrieProjetee(primitives, options);
  const { largeur, hauteur, marge, faces, categories, niveaux } = geometrie;
  const titre = String(options.titre ?? 'Rendu 3D — maquette');
  const sources = Array.isArray(options.sources) && options.sources.length ? options.sources : ['fixture'];
  const note = options.note ?? 'Volumes tels que publiés — aucune coordonnée inventée.';

  const corps = faces.map((face) => {
    const points = face.points.map(([x, y]) => `${x},${y}`).join(' ');
    return `    <polygon points="${points}" fill="${face.couleur}" fill-opacity="0.82" stroke="#0b0f14" stroke-width="0.8" data-element="${echapper(face.id)}"/>`;
  }).join('\n');

  const legende = categories.map((categorie, index) => {
    const x = marge + index * 170;
    return `    <rect x="${x}" y="${hauteur - 46}" width="12" height="12" rx="3" fill="${PALETTE[index % PALETTE.length]}"/>\n    <text x="${x + 18}" y="${hauteur - 35}" fill="#c8d2e0" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12">${echapper(categorie)}</text>`;
  }).join('\n');

  const sousTitre = `${geometrie.boites} volume(s) · ${faces.length} face(s) · ${niveaux.length} niveau(x) · source : ${sources.join(', ')}`;

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${largeur}" height="${hauteur}" viewBox="0 0 ${largeur} ${hauteur}" role="img" aria-label="${echapper(titre)}" data-sources="${echapper(sources.join(','))}">
  <rect width="${largeur}" height="${hauteur}" fill="#0b0f14"/>
  <text x="${marge}" y="${marge + 12}" fill="#eef4ff" font-family="ui-sans-serif, system-ui, sans-serif" font-size="20" font-weight="600">${echapper(titre)}</text>
  <text x="${marge}" y="${marge + 34}" fill="#8fa3bd" font-family="ui-sans-serif, system-ui, sans-serif" font-size="13">${echapper(sousTitre)}</text>
  <g>
${corps}
  </g>
${legende}
  <text x="${marge}" y="${hauteur - 12}" fill="#6f8095" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11">${echapper(note)}</text>
</svg>
`;
  return { svg, polygones: faces.length, boites: geometrie.boites, niveaux, categories, boite: geometrie };
}
