import assert from 'node:assert/strict';
import test from 'node:test';

import {
  aireSignee,
  anneauExterieur,
  decouperOreilles,
  extruderEmpreintes,
  hauteurPubliee,
  origineDe,
  versGeoJson3D,
  versMetres,
} from './empreintes.mjs';

const ORIGINE = { lat: 48, lon: 2 };

/** Un carré de ~83 m² à la latitude 48, avec les étiquettes OSM voulues. */
function carre(properties = {}, { taille = 0.0001, decalage = 0 } = {}) {
  const lon = ORIGINE.lon + decalage;
  const lat = ORIGINE.lat + decalage;
  const ring = [
    [lon, lat],
    [lon + taille, lat],
    [lon + taille, lat + taille],
    [lon, lat + taille],
    [lon, lat],
  ];
  return {
    type: 'Feature',
    properties,
    geometry: { type: 'Polygon', coordinates: [ring] },
  };
}

const collection = (...features) => ({ type: 'FeatureCollection', features });

test('une hauteur étiquetée fait foi, sinon les niveaux la donnent', () => {
  assert.deepEqual(
    hauteurPubliee({ 'building:levels': 2 }, { hauteurNiveau: 3 }),
    { hauteur: 6, source: 'niveaux', niveaux: 2 },
  );
  assert.deepEqual(
    hauteurPubliee({ 'building:levels': 2, height: 12 }, { hauteurNiveau: 3 }),
    { hauteur: 12, source: 'hauteur', niveaux: 2 },
  );
  assert.equal(hauteurPubliee({}, {}).hauteur, null);
  // « 12 m » n'est pas un nombre : la valeur est ignorée, pas convertie au hasard.
  assert.equal(hauteurPubliee({ height: '12 m' }, {}).hauteur, null);
  assert.deepEqual(
    hauteurPubliee({}, { hauteurDefaut: 9 }),
    { hauteur: 9, source: 'défaut', niveaux: null },
  );
});

test('aucune hauteur inventée : une empreinte nue ne devient aucun volume', () => {
  const resultat = extruderEmpreintes(collection(carre({}), carre({}, { decalage: 0.001 })));
  assert.equal(resultat.etat, 'vide');
  assert.equal(resultat.comptes.empreintes, 2);
  assert.equal(resultat.comptes.sansHauteur, 2);
  assert.equal(resultat.comptes.retenues, 0);
  assert.deepEqual(resultat.primitives, []);
  assert.deepEqual(resultat.maillage.vertices, []);
});

test('un volume extrudé porte la hauteur publiée et une vraie surface', () => {
  const resultat = extruderEmpreintes(collection(carre({ 'building:levels': 2 })));
  assert.equal(resultat.etat, 'ok');
  const [volume] = resultat.primitives;
  assert.equal(volume.hauteur, 6);
  assert.equal(volume.hauteurSource, 'niveaux');
  assert.equal(volume.min[2], 0);
  assert.equal(volume.max[2], 6);
  // ~11,13 m × ~7,45 m à la latitude 48 : la surface suit la projection, elle
  // n'est pas la surface en degrés².
  assert.ok(Math.abs(resultat.aireTotale - 82.9) < 3, `aire ${resultat.aireTotale}`);
  assert.equal(resultat.hauteurMax, 6);
  assert.equal(resultat.maillage.vertices.length, 8);
});

test('le maillage est un prisme fermé, pas une boîte : sol, toit, murs', () => {
  const resultat = extruderEmpreintes(collection(carre({ height: 10 })));
  const { vertices, faces } = resultat.maillage;
  assert.equal(vertices.length, 8);
  // 2 triangles de sol + 2 de toit + 4 murs = 8 faces.
  assert.equal(faces.length, 8);
  assert.deepEqual(
    faces.map((face) => face.length).sort(),
    [3, 3, 3, 3, 4, 4, 4, 4],
  );
  for (const [, , z] of vertices) assert.ok(z === 0 || z === 10, `z=${z}`);
  for (const face of faces)
    for (const indice of face) assert.ok(vertices[indice], `sommet ${indice}`);
});

test('un anneau concave (parcelle en L) est triangulé sans sortir de l’empreinte', () => {
  const ring = [
    [2, 48],
    [2.0002, 48],
    [2.0002, 48.0001],
    [2.0001, 48.0001],
    [2.0001, 48.0002],
    [2, 48.0002],
    [2, 48],
  ];
  const { triangles, methode, sommets } = decouperOreilles(ring);
  assert.equal(methode, 'oreilles');
  assert.deepEqual(sommets.length, 6);
  assert.equal(triangles.length, 4);
  const aireAnneau = Math.abs(aireSignee(ring));
  const aireTriangles = triangles.reduce(
    (somme, [a, b, c]) =>
      somme +
      Math.abs(
        aireSignee([ring[a], ring[b], ring[c]]),
      ),
    0,
  );
  assert.ok(Math.abs(aireTriangles - aireAnneau) < 1e-12);
});

test('le détail 2 ajoute un plancher par niveau publié, et rien de plus', () => {
  const avecNiveaux = extruderEmpreintes(
    collection(carre({ 'building:levels': 3 })),
    { niveauDetail: 2 },
  );
  assert.equal(avecNiveaux.primitives.length, 4);
  assert.ok(avecNiveaux.primitives.slice(1).every((boite) => boite.categorie === 'Planchers'));
  // Une hauteur seule ne dit pas combien d'étages : aucun plancher inventé.
  const avecHauteur = extruderEmpreintes(
    collection(carre({ height: 9 })),
    { niveauDetail: 2 },
  );
  assert.equal(avecHauteur.primitives.length, 1);
});

test('une empreinte invalide est comptée, jamais complétée', () => {
  const casse = {
    type: 'Feature',
    properties: { height: 8 },
    geometry: { type: 'Polygon', coordinates: [[[2, 48], [2.0001, 48]]] },
  };
  const resultat = extruderEmpreintes(collection(casse));
  assert.equal(resultat.etat, 'vide');
  assert.equal(resultat.comptes.sansGeometrie, 1);
  assert.equal(anneauExterieur(casse.geometry), null);
});

test('une MultiPolygon garde la plus grande partie et le dit', () => {
  const petite = [[[2, 48], [2.00001, 48], [2.00001, 48.00001], [2, 48.00001], [2, 48]]];
  const grande = [[[2, 48], [2.0002, 48], [2.0002, 48.0002], [2, 48.0002], [2, 48]]];
  const feature = {
    type: 'Feature',
    properties: { height: 7 },
    geometry: { type: 'MultiPolygon', coordinates: [petite, grande] },
  };
  const ring = anneauExterieur(feature.geometry);
  assert.equal(ring.length, 5);
  assert.ok(Math.abs(ring[1][0] - 2.0002) < 1e-9);
  const resultat = extruderEmpreintes(collection(feature));
  assert.equal(resultat.comptes.retenues, 1);
});

test('le GeoJSON 3D reprend exactement les faces du maillage', () => {
  const resultat = extruderEmpreintes(
    collection(
      carre({ height: 12, '@id': 'osm:1' }),
      carre({ 'building:levels': 2, '@id': 'osm:2' }, { decalage: 0.001 }),
    ),
  );
  const geo = versGeoJson3D(resultat);
  assert.equal(geo.type, 'FeatureCollection');
  assert.equal(geo.features.length, 2);
  for (const feature of geo.features) {
    assert.equal(feature.geometry.type, 'MultiPolygon');
    assert.ok(feature.geometry.coordinates.length >= 8);
    for (const polygon of feature.geometry.coordinates)
      for (const [lon, lat, z] of polygon[0]) {
        assert.ok(Math.abs(lon - 2) < 0.01, `lon ${lon}`);
        assert.ok(Math.abs(lat - 48) < 0.01, `lat ${lat}`);
        assert.ok(z >= 0 && z <= 12.01, `z ${z}`);
      }
  }
  const premier = geo.features[0];
  assert.equal(premier.properties.hauteur, 12);
  assert.equal(premier.id, 'osm:1');
  const facesTotal = geo.features.reduce(
    (somme, feature) => somme + feature.geometry.coordinates.length,
    0,
  );
  assert.equal(facesTotal, resultat.maillage.faces.length);
});

test('deux exécutions rendent le même JSON, octet pour octet', () => {
  const entree = collection(
    carre({ height: 15 }, { decalage: 0.002 }),
    carre({ 'building:levels': 4 }),
  );
  assert.equal(
    JSON.stringify(extruderEmpreintes(entree)),
    JSON.stringify(extruderEmpreintes(entree)),
  );
});

test('l’origine et la projection publient le repère utilisé', () => {
  const entree = collection(carre({ height: 6 }), carre({ height: 6 }, { decalage: 0.001 }));
  const origine = origineDe(entree);
  assert.ok(Math.abs(origine.lat - 48.0005) < 1e-4, `origine ${origine.lat}`);
  const [x, y] = versMetres([origine.lon, origine.lat], origine);
  assert.ok(Math.abs(x) < 1e-6 && Math.abs(y) < 1e-6);
  const resultat = extruderEmpreintes(entree);
  assert.ok(resultat.metresParDegre.latitude > 111_000);
  assert.ok(resultat.metresParDegre.longitude < resultat.metresParDegre.latitude);
});
