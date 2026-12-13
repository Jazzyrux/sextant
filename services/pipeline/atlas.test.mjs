import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  ATLAS_LAYERS,
  ATLAS_SOURCE_LAYERS,
  atlasCatalog,
  atlasLayer,
  atlasSourceLayer,
  businessRowsToGeojson,
  filterAtlasPoints,
  loadAtlasSnapshot,
  loadSourceSnapshot,
  matchingAtlasPoints,
  pointsByCountryFrom,
  pointsFromGeojson,
} from './atlas.mjs';

// Le test agrège des sources publiques sans jamais toucher le réseau : chaque
// URL connue rend sa fixture versionnée, avec le pays et le niveau réels. Une
// source absente de cette table fait échouer le test, pas le réseau.
const ATLAS_FIXTURES = [
  ['trafford_schools_and_colleges', 'trafford-schools.geojson'],
  ['trafford_electric_vehicle_charging_locations', 'trafford-ev-charging.geojson'],
  ['/100044/', 'basel-parking.geojson'],
  ['/100005/', 'basel-ev-charging.geojson'],
  ['citybikesstvg_entur', 'no-rogaland-bike-share.geojson'],
  ['etablissements-scolaires-ecoles-elementaires', 'fr-paris-schools.geojson'],
  ['stationnement-en-ouvrage', 'fr-paris-public-parking.geojson'],
];

function fixtureFetcher() {
  const served = [];
  const fetchImpl = async (url) => {
    const text = String(url);
    const hit = ATLAS_FIXTURES.find(([needle]) => text.includes(needle));
    if (!hit) throw new Error(`aucune fixture pour ${text}`);
    served.push(hit[1]);
    const body = fs.readFileSync(
      new URL(`./atlas.fixtures/${hit[1]}`, import.meta.url),
      'utf8',
    );
    return {
      ok: true,
      status: 200,
      headers: {
        get: (name) =>
          name === 'content-length' ? String(Buffer.byteLength(body)) : null,
      },
      text: async () => body,
    };
  };
  return { fetchImpl, served };
}

const layer = {
  id: 'test-layer',
  label: 'Couche de test',
  theme: 'test',
  country: 'GB',
  area: 'Trafford',
  dataset: 'Jeu de test',
  datasetUrl: 'https://example.test/dataset',
  resourceUrl: 'https://example.test/resource.geojson',
  licence: 'OGL',
  portal: 'https://example.test',
  fields: {
    name: ['name'],
    street: ['address'],
    locality: ['area_name'],
    postcode: ['postcode'],
    category: ['type'],
    notes: ['telephone'],
  },
};

test('un point publié garde ses coordonnées et ses champs', () => {
  const built = pointsFromGeojson(layer, {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [-2.35, 53.42] },
        properties: {
          name: 'Hôpital',
          address: '1 rue',
          area_name: 'Trafford',
          postcode: 'M16 0XX',
          type: 'Hospital',
          telephone: '0161',
        },
      },
    ],
  });
  assert.equal(built.points.length, 1);
  const [point] = built.points;
  assert.equal(point.lat, 53.42);
  assert.equal(point.lon, -2.35);
  assert.equal(point.name, 'Hôpital');
  assert.equal(point.postcode, 'M16 0XX');
  assert.equal(point.positionBasis, 'published-point');
  assert.equal(point.positionEstimated, false);
  assert.deepEqual(point.notes, ['telephone: 0161']);
});

test('un polygone est réduit à son centroïde, signalé comme estimé', () => {
  const built = pointsFromGeojson(layer, {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [0, 0],
              [2, 0],
              [2, 2],
              [0, 2],
              [0, 0],
            ],
          ],
        },
        properties: { name: 'Carré' },
      },
    ],
  });
  assert.equal(built.points.length, 1);
  assert.equal(built.points[0].positionBasis, 'polygon-centroid');
  assert.equal(built.points[0].positionEstimated, true);
  assert.ok(Math.abs(built.points[0].lon - 1) < 1e-9);
  assert.ok(Math.abs(built.points[0].lat - 1) < 1e-9);
});

test('un tracé linéaire est publié à son milieu, signalé estimé', () => {
  const built = pointsFromGeojson(layer, {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: [
            [0, 0],
            [2, 0],
            [2, 2],
          ],
        },
        properties: { name: 'Tracé' },
      },
    ],
  });
  assert.equal(built.points.length, 1);
  assert.equal(built.points[0].positionBasis, 'line-midpoint');
  assert.equal(built.points[0].positionEstimated, true);
  assert.ok(Math.abs(built.points[0].lon - 2) < 1e-9);
  assert.ok(Math.abs(built.points[0].lat - 0) < 1e-9);
});

test('une coordonnée nulle ou absente est comptée, jamais placée', () => {
  const built = pointsFromGeojson(layer, {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [0, 0] },
        properties: { name: 'Nulle' },
      },
      {
        type: 'Feature',
        // Null island at metre scale: the SUBE export put every terminal here.
        geometry: { type: 'Point', coordinates: [-0.000528, -0.000311] },
        properties: { name: 'Quasi nulle' },
      },
      {
        type: 'Feature',
        geometry: null,
        properties: { name: 'Sans géométrie' },
      },
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [200, 10] },
        properties: { name: 'Hors bornes' },
      },
    ],
  });
  assert.equal(built.points.length, 0);
  assert.equal(built.skipped['coordonnée nulle'], 2);
  assert.equal(built.skipped['sans géométrie exploitable'], 1);
  assert.equal(built.skipped['coordonnée hors bornes'], 1);
});

test('le réseau climat de Bâle est découpé par pays source', () => {
  const features = [
    {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [7.553681, 47.581168] },
      properties: { name_custom: 'Saint-Louis', name_original: '034003AB' },
    },
    {
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [7.5985499475578, 47.5994809271],
      },
      properties: { name_custom: 'Weil am Rhein', name_original: '0340A001' },
    },
    {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [7.59328, 47.5614] },
      properties: { name_custom: 'Bâle', name_original: '03200242' },
    },
  ];
  const collection = { type: 'FeatureCollection', features };
  const split = new Map([
    ['basel-climate', 'CH'],
    ['basel-climate-de', 'DE'],
    ['basel-climate-fr', 'FR'],
  ]);
  let total = 0;
  for (const [id, country] of split) {
    const built = pointsFromGeojson(atlasSourceLayer(id), collection);
    assert.equal(built.points.length, 1, id);
    assert.equal(built.points[0].country, country, id);
    assert.equal(
      built.points[0].countryLabel,
      { CH: 'Suisse', DE: 'Allemagne', FR: 'France' }[country],
    );
    total += built.points.length;
  }
  assert.equal(total, features.length);
});

test('le carnet StarNet produit un point par entreprise localisée', () => {
  const built = businessRowsToGeojson(
    [
      {
        id: 'b1',
        name: 'ACME',
        address: '1 rue Test',
        city: 'Paris',
        postal_code: '75001',
        sector: 'services',
        status: 'active',
        registration: '123',
        source: 'annuaire',
        website: 'https://acme.test',
        registry_url: 'https://registry.test/b1',
        lat: 48.86,
        lon: 2.35,
      },
      { id: 'b2', name: 'Sans coordonnées', lat: null, lon: null },
      { id: 'b3', name: 'Hors bornes', lat: 99, lon: 2 },
    ],
    { id: 'fr-starnet-companies' },
  );
  assert.equal(built.features.length, 2);
  assert.equal(built.features[0].properties.name, 'ACME');
  assert.equal(built.features[0].properties.uri, 'https://registry.test/b1');
  assert.deepEqual(built.features[0].geometry.coordinates, [2.35, 48.86]);
});

test('les indicateurs sont mondiaux et agrègent leurs sources par pays', () => {
  const ev = atlasLayer('ev-charging');
  assert.equal(ev.country, 'WORLD');
  assert.deepEqual(ev.members, ['trafford-ev-charging', 'basel-ev-charging']);
  assert.equal(atlasSourceLayer('trafford-ev-charging').country, 'GB');
  assert.equal(atlasSourceLayer('basel-ev-charging').country, 'CH');
  assert.equal(atlasLayer('trafford-ev-charging'), null);
  assert.equal(atlasLayer('basel-ev-charging'), null);

  // Companies are the live business book, not a second atlas snapshot.
  assert.equal(atlasLayer('companies'), null);
  assert.equal(atlasSourceLayer('fr-starnet-companies'), null);

  // Plusieurs niveaux territoriaux dans UNE couche, pas trois couches.
  const population = atlasLayer('population');
  assert.deepEqual(population.members, [
    'us-boston-population-city',
    'au-cities',
    'us-boston-population-neighborhoods',
    'us-boston-population-tracts',
  ]);
  assert.deepEqual(
    population.levelList.map((entry) => entry.value),
    [1, 2, 3],
  );
  assert.equal(atlasLayer('us-boston-population-city'), null);
  assert.equal(atlasSourceLayer('us-boston-population-city').level, 1);
  assert.equal(atlasSourceLayer('us-boston-population-tracts').level, 3);

  const planning = atlasSourceLayer('au-kingston-planning');
  assert.equal(planning.indicator, 'planning-applications');
  assert.equal(planning.resourceUrls.length, 2);
});

test('le registre expose les mêmes indicateurs et ne perd aucune source', () => {
  const ids = new Set();
  const sources = new Set();
  for (const entry of ATLAS_LAYERS) {
    assert.ok(entry.id);
    assert.ok(entry.label);
    assert.equal(entry.country, 'WORLD');
    assert.ok(entry.members.length > 0);
    assert.ok(!ids.has(entry.id), `doublon : ${entry.id}`);
    ids.add(entry.id);
    assert.equal(atlasLayer(entry.id).id, entry.id);
    for (const source of entry.members) {
      assert.ok(!sources.has(source), `source reliée deux fois : ${source}`);
      sources.add(source);
    }
  }
  assert.equal(atlasCatalog().length, ATLAS_LAYERS.length);
  assert.equal(sources.size, ATLAS_SOURCE_LAYERS.length);
  for (const source of ATLAS_SOURCE_LAYERS) {
    assert.ok(source.country);
    assert.ok(source.indicator);
    assert.ok(
      source.snapshotFile ||
        source.resourceUrl.startsWith('https://') ||
        (source.businessCountry &&
          source.resourceUrl === `business://${source.businessCountry}`),
    );
  }
});

test('une couche mondiale agrège ses sources sans perdre leur pays ni leur niveau', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-global-'));
  const { fetchImpl, served } = fixtureFetcher();
  try {
    const ev = await loadAtlasSnapshot('ev-charging', {
      cacheFile: path.join(dir, 'ev.json'),
      fetchImpl,
      force: true,
    });
    assert.equal(ev.country, 'WORLD');
    // Le total reste la somme de ce que chaque source publie, chacune comptée
    // une fois ; il ne vient plus d'un chiffre figé sur les données du jour.
    let evPublished = 0;
    for (const source of ev.sources)
      evPublished += (
        await loadSourceSnapshot(source.id, {
          fetchImpl,
          cacheFile: path.join(dir, `${source.id}.json`),
          force: true,
        })
      ).points.length;
    assert.equal(ev.count, evPublished);
    assert.ok(ev.count >= 20, `ev-charging : ${ev.count}`);
    assert.equal(ev.sources.length, 2);
    assert.deepEqual(ev.countries, ['CH', 'GB']);
    assert.ok(ev.points.every((point) => point.level === 3));
    assert.ok(ev.points.every((point) => point.sourceLayerId));
    assert.equal(new Set(ev.points.map((point) => point.country)).size, 2);

    // Deux indicateurs auparavant mono-source servent maintenant deux pays
    // dans UNE seule couche ; aucune couche pays n'est créée.
    for (const [id, sourceIds] of [
      ['schools', ['trafford-schools', 'fr-paris-schools']],
      ['public-parking', ['basel-parking', 'fr-paris-public-parking']],
    ]) {
      const snapshot = await loadAtlasSnapshot(id, {
        cacheFile: path.join(dir, `${id}.json`),
        fetchImpl,
        force: true,
      });
      assert.equal(snapshot.sources.length, sourceIds.length, id);
      assert.equal(snapshot.countries.length, 2, id);
      assert.deepEqual(
        snapshot.sources.map((source) => source.id).sort(),
        [...sourceIds].sort(),
        id,
      );
      assert.deepEqual(
        [...new Set(snapshot.points.map((point) => point.layerId))],
        [id],
        id,
      );
      assert.equal(
        new Set(snapshot.points.map((point) => point.sourceLayerId)).size,
        sourceIds.length,
        id,
      );
      assert.equal(
        new Set(snapshot.points.map((point) => point.country)).size,
        2,
        id,
      );
      // Le total n'est pas un chiffre figé sur les données du jour : c'est la
      // somme de ce que chaque source publie, chacune comptée une fois. Un
      // point compté deux fois, ou une source oubliée, casse cette égalité.
      // Les sources publiques, elles, bougent : Paris a gagné une station
      // depuis que ce test annonçait 1 781 points.
      const published = [];
      for (const sourceId of sourceIds) {
        const part = await loadSourceSnapshot(sourceId, {
          fetchImpl,
          cacheFile: path.join(dir, `${sourceId}.json`),
          force: true,
        });
        assert.ok(
          part.points.length >= 10,
          `${sourceId} : ${part.points.length}`,
        );
        published.push(part.points.length);
      }
      assert.equal(
        snapshot.count,
        published.reduce((sum, count) => sum + count, 0),
        id,
      );
      assert.equal(snapshot.points.length, snapshot.count, id);
      assert.equal(
        new Set(snapshot.points.map((point) => point.id)).size,
        snapshot.count,
        `doublon d'agrégation : ${id}`,
      );
    }
    // Aucune requête n'est sortie du dépôt : tout vient d'une fixture.
    assert.ok(served.length > 0);
    assert.ok(served.every((name) => name.endsWith('.geojson')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('le compte par pays lit le même snapshot que la couche', () => {
  // La table pays et la répartition par thème partagent cette fonction : un
  // snapshot absent ne compte pas, un `count` publié prime sur la longueur.
  const totals = pointsByCountryFrom((id) => {
    if (id === 'fr-paris-schools') return { count: 362, points: new Array(362) };
    if (id === 'fr-paris-public-parking') return { points: new Array(125) };
    if (id === 'fr-dvf-sales') return { count: 7390, points: new Array(7390) };
    // Plus de plafond de dessin : ce qui est lu est posé. `stored` et `count`
    // disent le même total.
    if (id === 'fr-ban-adresses')
      return { count: 53091, stored: 53091, points: new Array(53091) };
    return null;
  });
  assert.equal(totals.FR, 362 + 125 + 7390 + 53091);
  assert.equal(totals.CH, undefined);
  assert.equal(pointsByCountryFrom(() => null).FR, undefined);
});

test('le filtre applique pays, thème et bbox sans inventer de point', () => {
  const snapshot = {
    points: [
      {
        id: 'a',
        country: 'GB',
        theme: 'sante',
        category: 'x',
        lat: 53,
        lon: -2,
      },
      {
        id: 'b',
        country: 'CH',
        theme: 'mobilite',
        category: 'y',
        lat: 47,
        lon: 7,
      },
    ],
  };
  assert.equal(filterAtlasPoints(snapshot, { country: 'GB' }).length, 1);
  assert.equal(filterAtlasPoints(snapshot, { theme: 'mobilite' })[0].id, 'b');
  assert.equal(
    filterAtlasPoints(snapshot, { bbox: [6, 46, 8, 48] })[0].id,
    'b',
  );
  assert.equal(filterAtlasPoints(snapshot, { category: 'z' }).length, 0);
});

test('aucun plafond : une couche de 250 000 points se lit entière', () => {
  // Les 200 000 points de l'ancien plafond ne doivent plus couper la couche.
  const points = new Array(250_000).fill(null).map((_, index) => ({
    id: `p${index}`,
    country: 'FR',
    theme: 'test',
    category: 'x',
    lat: 48 + (index % 100) / 1000,
    lon: 2 + (index % 100) / 1000,
  }));
  const snapshot = { count: points.length, points };
  const all = filterAtlasPoints(snapshot);
  assert.equal(all.length, points.length);
  assert.equal(all.at(-1).id, 'p249999');
  assert.equal(matchingAtlasPoints(snapshot).length, points.length);
});

test('la pagination rend toutes les pages, jamais un sous-ensemble', () => {
  const total = 50_000;
  const snapshot = {
    count: total,
    points: new Array(total).fill(null).map((_, index) => ({
      id: `p${index}`,
      country: index % 2 ? 'GB' : 'FR',
      theme: 'test',
      category: 'x',
      lat: 50,
      lon: 0,
    })),
  };
  const pageSize = 5_000;
  const matching = matchingAtlasPoints(snapshot, { country: 'GB' }).length;
  const seen = [];
  let offset = 0;
  for (;;) {
    const page = filterAtlasPoints(snapshot, {
      country: 'GB',
      limit: pageSize,
      offset,
    });
    seen.push(...page);
    const hasMore = offset + page.length < matching;
    if (!hasMore) break;
    offset += page.length;
    assert.ok(page.length > 0, 'une page vide ne peut pas annoncer la suite');
  }
  assert.equal(seen.length, matching);
  assert.equal(new Set(seen.map((point) => point.id)).size, matching);
  // Au-delà de la dernière page : une page vide qui dit la fin, pas une erreur.
  const beyond = filterAtlasPoints(snapshot, {
    country: 'GB',
    limit: pageSize,
    offset: matching,
  });
  assert.equal(beyond.length, 0);
  assert.equal(matching, total / 2);
});

test('limit absente ou nulle ne cache aucune taille de page par défaut', () => {
  const snapshot = {
    count: 3,
    points: [
      { id: 'a', lat: 1, lon: 1 },
      { id: 'b', lat: 2, lon: 2 },
      { id: 'c', lat: 3, lon: 3 },
    ],
  };
  assert.deepEqual(
    filterAtlasPoints(snapshot, { limit: 0 }).map((point) => point.id),
    ['a', 'b', 'c'],
  );
  assert.deepEqual(
    filterAtlasPoints(snapshot, { limit: 2 }).map((point) => point.id),
    ['a', 'b'],
  );
  assert.deepEqual(
    filterAtlasPoints(snapshot, { limit: 2, offset: 2 }).map((p) => p.id),
    ['c'],
  );
});
