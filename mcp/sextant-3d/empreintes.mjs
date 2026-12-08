/**
 * Empreintes → volumes : la reconstruction 3D qui ne demande pas Revit.
 *
 * Un pont Revit ne sert que lorsqu'un modèle existe. Ce qui existe toujours,
 * c'est l'empreinte publique d'un bâtiment (OpenStreetMap, cadastre, export
 * Overpass) et, parfois, sa hauteur publiée. Ce module fabrique donc la seule
 * chose qu'on puisse fabriquer honnêtement sans Revit : un volume extrudé par
 * empreinte, à la hauteur **publiée** — jamais devinée.
 *
 * Règles, tenues par les tests :
 *
 *  - une hauteur vient de `height` / `building:height`, sinon de
 *    `building:levels` × `hauteurNiveau` ; sans l'une ou l'autre l'empreinte est
 *    comptée `sansHauteur` et ne devient aucun volume, sauf si l'appelant passe
 *    explicitement `hauteurDefaut` (alors `hauteurSource: 'défaut'`) ;
 *  - une géométrie non fermée ou de moins de trois points est comptée
 *    `sansGeometrie`, jamais complétée ;
 *  - tout est déterministe : mêmes empreintes, mêmes octets ;
 *  - l'unité est le mètre, dans un repère local équirectangulaire posé sur
 *    l'origine des empreintes (`origine`), et chaque résultat la publie.
 *
 * Sorties, toutes lisibles :
 *
 *  - `primitives` — des boîtes `{id, categorie, niveau, min, max}`, la forme que
 *    `projection.mjs` sait déjà projeter ;
 *  - `maillage` — sommets + faces (triangles de toit/sol, quadrilatères de
 *    murs), la vraie géométrie extrudée et pas seulement sa boîte ;
 *  - `versGeoJson3D()` — les mêmes faces en GeoJSON 3D (MultiPolygon de
 *    coordonnées [lon, lat, z]), pour un consommateur cartographique.
 *
 * Aucune dépendance : `node:` et de l'arithmétique.
 */

const RAYON_TERRE = 6_378_137; // mètres, WGS84
const RAD = Math.PI / 180;
const EPAISSEUR_DALLE = 0.3;

const nombre = (valeur) => {
  if (typeof valeur === 'number') return Number.isFinite(valeur) ? valeur : null;
  if (typeof valeur !== 'string') return null;
  const propre = valeur.trim().replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(propre)) return null;
  const lu = Number(propre);
  return Number.isFinite(lu) ? lu : null;
};

/** L'anneau extérieur d'une géométrie, ou null si elle n'en a pas. */
export function anneauExterieur(geometry) {
  if (!geometry || typeof geometry !== 'object') return null;
  const propre = (ring) =>
    Array.isArray(ring) && ring.length >= 4
      ? ring.filter(
          (point) =>
            Array.isArray(point) &&
            point.length >= 2 &&
            Number.isFinite(point[0]) &&
            Number.isFinite(point[1]),
        )
      : [];
  if (geometry.type === 'Polygon') {
    const ring = propre(geometry.coordinates?.[0]);
    return ring.length >= 3 ? ring : null;
  }
  if (geometry.type === 'MultiPolygon') {
    // Un bâtiment en plusieurs parties : la plus grande porte le volume, les
    // autres resteraient des annexes non extrudées — mieux vaut le dire que
    // d'inventer un assemblage.
    let meilleur = null;
    let aire = -Infinity;
    for (const polygone of geometry.coordinates || []) {
      const ring = propre(polygone?.[0]);
      if (ring.length < 3) continue;
      const surface = Math.abs(aireSignee(ring));
      if (surface > aire) {
        aire = surface;
        meilleur = ring;
      }
    }
    return meilleur;
  }
  return null;
}

/** Aire signée d'un anneau, en degrés² puis convertie par l'appelant. */
export function aireSignee(points = []) {
  let somme = 0;
  for (let index = 0; index < points.length; index += 1) {
    const [x1, y1] = points[index];
    const [x2, y2] = points[(index + 1) % points.length];
    somme += x1 * y2 - x2 * y1;
  }
  return somme / 2;
}

/** Le centre d'une collection d'empreintes : l'origine du repère local. */
export function origineDe(collection) {
  const points = [];
  for (const feature of featuresDe(collection)) {
    const ring = anneauExterieur(feature?.geometry);
    if (!ring) continue;
    for (const [lon, lat] of ring) points.push([lon, lat]);
  }
  if (!points.length) return { lat: 0, lon: 0, points: 0 };
  const somme = points.reduce(
    (acc, [lon, lat]) => [acc[0] + lon, acc[1] + lat],
    [0, 0],
  );
  return {
    lat: somme[1] / points.length,
    lon: somme[0] / points.length,
    points: points.length,
  };
}

/** Projection locale équirectangulaire : lon/lat → mètres autour de l'origine. */
export function versMetres([lon, lat], origine) {
  const x = (lon - origine.lon) * RAD * RAYON_TERRE * Math.cos(origine.lat * RAD);
  const y = (lat - origine.lat) * RAD * RAYON_TERRE;
  return [x, y];
}

function featuresDe(collection) {
  if (!collection) return [];
  if (collection.type === 'FeatureCollection')
    return Array.isArray(collection.features) ? collection.features : [];
  if (collection.type === 'Feature') return [collection];
  if (Array.isArray(collection)) return collection.flatMap((entry) => featuresDe(entry));
  if (collection.type === 'Polygon' || collection.type === 'MultiPolygon')
    return [{ type: 'Feature', geometry: collection, properties: {} }];
  return [];
}

function pointDansTriangle(point, a, b, c) {
  const signe = (p1, p2, p3) =>
    (p1[0] - p3[0]) * (p2[1] - p3[1]) - (p2[0] - p3[0]) * (p1[1] - p3[1]);
  const d1 = signe(point, a, b);
  const d2 = signe(point, b, c);
  const d3 = signe(point, c, a);
  const negatif = d1 < -1e-12 || d2 < -1e-12 || d3 < -1e-12;
  const positif = d1 > 1e-12 || d2 > 1e-12 || d3 > 1e-12;
  return !(negatif && positif);
}

/**
 * Triangulation d'un anneau simple par découpe d'oreilles.
 *
 * Un anneau concave est le cas normal (une parcelle en L), donc un éventail
 * autour du premier sommet produirait des faces hors de l'empreinte. Si la
 * découpe n'aboutit pas (anneau auto-intersecté), l'éventail est utilisé et la
 * méthode est publiée : le rendu dit ce qu'il a fait.
 */
export function decouperOreilles(points = []) {
  const nettoyes = [];
  for (const point of points) {
    const dernier = nettoyes[nettoyes.length - 1];
    if (!dernier || dernier[0] !== point[0] || dernier[1] !== point[1])
      nettoyes.push(point);
  }
  if (
    nettoyes.length > 1 &&
    nettoyes[0][0] === nettoyes[nettoyes.length - 1][0] &&
    nettoyes[0][1] === nettoyes[nettoyes.length - 1][1]
  )
    nettoyes.pop();
  const n = nettoyes.length;
  if (n < 3) return { triangles: [], methode: 'aucune', sommets: nettoyes };

  const orientation = aireSignee(nettoyes) >= 0 ? 1 : -1;
  const restants = Array.from({ length: n }, (_, index) => index);
  const triangles = [];
  let garde = n * n;

  while (restants.length > 3 && garde > 0) {
    garde -= 1;
    let coupe = false;
    for (let index = 0; index < restants.length; index += 1) {
      const i0 = restants[(index + restants.length - 1) % restants.length];
      const i1 = restants[index];
      const i2 = restants[(index + 1) % restants.length];
      const a = nettoyes[i0];
      const b = nettoyes[i1];
      const c = nettoyes[i2];
      const croix =
        (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (orientation * croix <= 1e-12) continue; // sommet réflexe ou aligné
      let contient = false;
      for (const autre of restants) {
        if (autre === i0 || autre === i1 || autre === i2) continue;
        if (pointDansTriangle(nettoyes[autre], a, b, c)) {
          contient = true;
          break;
        }
      }
      if (contient) continue;
      triangles.push([i0, i1, i2]);
      restants.splice(index, 1);
      coupe = true;
      break;
    }
    if (!coupe) break;
  }

  if (restants.length === 3) triangles.push([restants[0], restants[1], restants[2]]);
  if (restants.length > 3) {
    const eventail = [];
    for (let index = 1; index < restants.length - 1; index += 1)
      eventail.push([restants[0], restants[index], restants[index + 1]]);
    return { triangles: eventail, methode: 'eventail', sommets: nettoyes };
  }
  return { triangles, methode: 'oreilles', sommets: nettoyes };
}

/** Boîte englobante d'un anneau projeté, en mètres. */
export function bornesDe(points = []) {
  if (!points.length) return null;
  return points.reduce(
    (acc, [x, y]) => ({
      minX: Math.min(acc.minX, x),
      maxX: Math.max(acc.maxX, x),
      minY: Math.min(acc.minY, y),
      maxY: Math.max(acc.maxY, y),
    }),
    { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity },
  );
}

/**
 * Hauteur publiée d'une empreinte, ou la raison de son absence.
 * @returns {{hauteur: number, source: string, niveaux: number|null}|{hauteur: null, source: string}}
 */
export function hauteurPubliee(properties = {}, { hauteurNiveau = 3, hauteurDefaut = null } = {}) {
  const brute =
    nombre(properties.height) ??
    nombre(properties['building:height']) ??
    nombre(properties.hauteur) ??
    nombre(properties['height:m']);
  const hauteur = brute !== null && brute > 0 ? brute : null;
  const niveaux =
    nombre(properties['building:levels']) ??
    nombre(properties.levels) ??
    nombre(properties.niveaux);
  if (hauteur !== null)
    return { hauteur, source: 'hauteur', niveaux: niveaux && niveaux > 0 ? niveaux : null };
  if (niveaux !== null && niveaux > 0)
    return {
      hauteur: niveaux * hauteurNiveau,
      source: 'niveaux',
      niveaux,
    };
  if (hauteurDefaut !== null && Number.isFinite(hauteurDefaut) && hauteurDefaut > 0)
    return { hauteur: hauteurDefaut, source: 'défaut', niveaux: null };
  return { hauteur: null, source: 'absente' };
}

function hauteurMinimale(properties = {}) {
  const brute = nombre(properties.min_height) ?? nombre(properties['building:min_height']);
  return brute !== null && brute >= 0 ? brute : 0;
}

/**
 * Fabrique les volumes de toutes les empreintes d'une collection.
 *
 * @param {object|object[]} collection GeoJSON FeatureCollection, Feature,
 *   Polygon, MultiPolygon, ou tableau de ces objets.
 * @param {{hauteurNiveau?: number, hauteurDefaut?: number|null,
 *   niveauDetail?: 1|2, categorieDefaut?: string, origine?: {lat: number, lon: number}}} options
 */
export function extruderEmpreintes(collection, options = {}) {
  const hauteurNiveau = Number.isFinite(options.hauteurNiveau) && options.hauteurNiveau > 0
    ? options.hauteurNiveau
    : 3;
  const hauteurDefaut =
    Number.isFinite(options.hauteurDefaut) && options.hauteurDefaut > 0
      ? options.hauteurDefaut
      : null;
  const niveauDetail = options.niveauDetail === 2 ? 2 : 1;
  const categorieDefaut = options.categorieDefaut || 'Bâtiment';
  const features = featuresDe(collection);
  const origine = options.origine ?? origineDe(collection);

  const primitives = [];
  const batiments = [];
  const maillage = { vertices: [], faces: [] };
  const comptes = {
    empreintes: features.length,
    retenues: 0,
    sansGeometrie: 0,
    sansHauteur: 0,
    hauteurDefaut: 0,
    triangulationEventail: 0,
  };
  let aireTotale = 0;
  let hauteurMax = 0;

  for (const [index, feature] of features.entries()) {
    const ring = anneauExterieur(feature?.geometry);
    if (!ring) {
      comptes.sansGeometrie += 1;
      continue;
    }
    const properties = feature.properties || {};
    const hauteur = hauteurPubliee(properties, { hauteurNiveau, hauteurDefaut });
    if (hauteur.hauteur === null) {
      comptes.sansHauteur += 1;
      continue;
    }
    if (hauteur.source === 'défaut') comptes.hauteurDefaut += 1;

    const id = String(
      properties['@id'] ??
        properties.id ??
        properties.osm_id ??
        feature.id ??
        `empreinte-${index + 1}`,
    );
    const ringEnMetres = ring.map((point) => versMetres(point, origine));
    const bornes = bornesDe(ringEnMetres);
    if (!bornes) {
      comptes.sansGeometrie += 1;
      continue;
    }
    const z0 = hauteurMinimale(properties);
    const z1 = z0 + hauteur.hauteur;
    const categorie = String(
      properties.building || properties.categorie || categorieDefaut,
    );
    const surface = Math.abs(aireSignee(ring)) * (RAYON_TERRE * RAD) ** 2 *
      Math.cos(origine.lat * RAD);
    aireTotale += surface;
    hauteurMax = Math.max(hauteurMax, z1);

    const { triangles, methode, sommets } = decouperOreilles(ringEnMetres);
    if (methode === 'eventail') comptes.triangulationEventail += 1;

    const base = maillage.vertices.length;
    const debutFace = maillage.faces.length;
    const sommets3D = sommets.map(([x, y]) => [x, y, z0]);
    const haut3D = sommets.map(([x, y]) => [x, y, z1]);
    maillage.vertices.push(...sommets3D, ...haut3D);
    const faces = [];
    for (const [a, b, c] of triangles) faces.push([c, b, a]);
    for (const [a, b, c] of triangles) faces.push([a + sommets.length, b + sommets.length, c + sommets.length]);
    for (let index = 0; index < sommets.length; index += 1) {
      const suivant = (index + 1) % sommets.length;
      faces.push([
        index,
        suivant,
        suivant + sommets.length,
        index + sommets.length,
      ]);
    }
    for (const face of faces)
      maillage.faces.push(face.map((indice) => indice + base));
    const finFace = maillage.faces.length;

    primitives.push({
      id,
      categorie,
      niveau: null,
      min: [bornes.minX, bornes.minY, z0],
      max: [bornes.maxX, bornes.maxY, z1],
      hauteur: hauteur.hauteur,
      hauteurSource: hauteur.source,
      niveaux: hauteur.niveaux,
    });

    // LOD 2 : un plancher par niveau **publié** — la hauteur seule ne dit pas
    // combien d'étages, donc elle ne fabrique pas de niveaux.
    if (niveauDetail === 2 && hauteur.niveaux && hauteur.niveaux > 0) {
      for (let etage = 1; etage <= hauteur.niveaux; etage += 1) {
        const z = z0 + (hauteur.hauteur * etage) / hauteur.niveaux;
        primitives.push({
          id: `${id}-niveau-${etage}`,
          categorie: 'Planchers',
          niveau: `Niveau ${etage}`,
          min: [bornes.minX, bornes.minY, Math.max(z0, z - EPAISSEUR_DALLE)],
          max: [bornes.maxX, bornes.maxY, Math.min(z1, z)],
          hauteur: EPAISSEUR_DALLE,
          hauteurSource: 'niveaux',
          niveaux: hauteur.niveaux,
        });
      }
    }

    batiments.push({
      id,
      categorie,
      hauteur: hauteur.hauteur,
      hauteurSource: hauteur.source,
      niveaux: hauteur.niveaux,
      z0,
      z1,
      surface,
      methodeTriangulation: methode,
      debutFace,
      finFace,
      sommets: sommets.length,
      faces: faces.length,
    });
    comptes.retenues += 1;
  }

  return {
    etat: comptes.retenues > 0 ? 'ok' : 'vide',
    origine,
    // Repère local : mètres par degré au latitude de l'origine, publié pour que
    // le consommateur puisse revenir aux coordonnées géographiques.
    metresParDegre: {
      longitude: RAYON_TERRE * RAD * Math.cos(origine.lat * RAD),
      latitude: RAYON_TERRE * RAD,
    },
    options: { hauteurNiveau, hauteurDefaut, niveauDetail, categorieDefaut },
    primitives,
    maillage,
    batiments,
    comptes,
    aireTotale,
    hauteurMax,
  };
}

/**
 * Un quartier de test : des étiquettes OSM réalistes, une géométrie inventée.
 * Il sert au serveur MCP et à la démonstration quand aucune empreinte réelle
 * n'est fournie ; ses rendus portent `fixture` comme source.
 */
export function quartierDeTest() {
  const base = { lat: 48.8566, lon: 2.3522 };
  const bloc = (dx, dy, largeur, profondeur, properties, id) => {
    const lon = base.lon + dx;
    const lat = base.lat + dy;
    const ring = [
      [lon, lat],
      [lon + largeur, lat],
      [lon + largeur, lat + profondeur],
      [lon, lat + profondeur],
      [lon, lat],
    ];
    return {
      type: 'Feature',
      id,
      properties,
      geometry: { type: 'Polygon', coordinates: [ring] },
    };
  };
  return {
    type: 'FeatureCollection',
    features: [
      bloc(0, 0, 0.0004, 0.0003, { building: 'apartments', 'building:levels': 5, '@id': 'demo:a' }, 'demo:a'),
      bloc(0.0006, 0, 0.0003, 0.0003, { building: 'office', height: 24, '@id': 'demo:b' }, 'demo:b'),
      bloc(0.0006, 0.00045, 0.00035, 0.00025, { building: 'retail', 'building:levels': 2, '@id': 'demo:c' }, 'demo:c'),
      bloc(0, 0.00045, 0.0004, 0.0002, { building: 'school', 'building:levels': 3, height: 14, '@id': 'demo:d' }, 'demo:d'),
      // Sans hauteur ni niveaux publiés : comptée, jamais extrudée.
      bloc(0.0011, 0.00045, 0.0002, 0.0002, { building: 'garage', '@id': 'demo:e' }, 'demo:e'),
    ],
  };
}

/**
 * Les mêmes volumes en GeoJSON 3D : une MultiPolygon par bâtiment, une face par
 * polygone, coordonnées [lon, lat, z] en mètres. Lisible par un client
 * cartographique, sans maillage propriétaire.
 */
export function versGeoJson3D(resultat, { origine } = {}) {
  const base = origine ?? resultat?.origine ?? { lat: 0, lon: 0 };
  const cos = Math.cos(base.lat * RAD);
  const versLonLat = ([x, y, z]) => [
    base.lon + x / (RAYON_TERRE * RAD * cos),
    base.lat + y / (RAYON_TERRE * RAD),
    z,
  ];
  const { vertices = [], faces = [] } = resultat?.maillage || {};
  const features = [];
  for (const batiment of resultat?.batiments || []) {
    const propres = faces.slice(batiment.debutFace, batiment.finFace);
    features.push({
      type: 'Feature',
      id: batiment.id,
      properties: {
        categorie: batiment.categorie,
        hauteur: batiment.hauteur,
        hauteurSource: batiment.hauteurSource,
        niveaux: batiment.niveaux,
        surface: batiment.surface,
        methodeTriangulation: batiment.methodeTriangulation,
      },
      geometry: {
        type: 'MultiPolygon',
        // Une face = un polygone ; le sol, le toit et les murs d'un même
        // bâtiment restent dans une seule MultiPolygon.
        coordinates: propres.map((face) => [face.map((indice) => versLonLat(vertices[indice]))]),
      },
    });
  }
  return { type: 'FeatureCollection', features };
}
