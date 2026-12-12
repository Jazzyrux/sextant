import assert from 'node:assert/strict';
import test from 'node:test';

import { createAustraliaLayers } from './index.js';
import {
  AU_CITY_POPULATION_THRESHOLD,
  AU_GEO_SPECS,
  AU_PORTS_PARENT_LAYER,
  auGeographyFiche,
  auGeographyRowInfo,
  australiaPolygons,
  selectAustralianPorts,
} from './geography.js';

function host() {
  const calls = { visible: [], entries: [], cleared: [] };
  return {
    calls,
    setVisible(id, value) {
      calls.visible.push([id, value]);
    },
    setEntries(id, entries) {
      calls.entries.push([id, entries]);
    },
    clearSource(id) {
      calls.cleared.push(id);
    },
  };
}

function fakeViewer() {
  return {
    dataSources: {
      add() {},
      remove() {},
    },
    scene: {
      primitives: { add() {}, remove() {} },
      requestRender() {},
    },
  };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

/** Deux ports en Australie (Sydney, et 5 km au large) et deux ailleurs. */
const PORTS = [
  { lat: -33.86, lon: 151.21, title: 'Sydney', meta: 'WPI 1' },
  { lat: -33.83, lon: 151.4, title: 'Sydney offshore', meta: 'WPI 2' },
  { lat: -36.84, lon: 174.76, title: 'Auckland', meta: 'WPI 3' },
  { lat: -6.1, lon: 106.8, title: 'Jakarta', meta: 'WPI 4' },
];

test('les huit couches AU se montent : quatre de géographie, quatre de registre', () => {
  const layers = createAustraliaLayers({ overlayHost: host() });
  assert.equal(layers.length, 8);
  assert.deepEqual(
    layers.map((layer) => layer.id),
    [
      'au-states',
      'au-cities',
      'au-mines',
      'au-ports',
      'au-asic-companies',
      'au-abn-bulk',
      'au-abn-lookup',
      'au-asic-gazette',
    ],
  );
  for (const layer of layers) {
    assert.equal(layer.getStats().count, 0);
    assert.equal(layer.getStats().countLabel, '', 'éteinte, rien n’est annoncé');
    assert.doesNotMatch(
      layer.getRowControls().info,
      /Dessiné/,
      'éteinte, la fiche n’annonce aucun objet dessiné',
    );
    assert.deepEqual(layer.getAnalystRecords(), []);
    const info = layer.getRowControls().info;
    assert.match(info, /AU-S03, AU-S13/);
    assert.match(info, /Privacy Act 1988/);
  }
});

test('les États dessinent neuf aires, les villes quatorze points, les mines mille cent quatre-vingt-quinze', async () => {
  const overlayHost = host();
  const layers = createAustraliaLayers({ overlayHost });
  const viewer = fakeViewer();
  for (const layer of layers) layer.init(viewer);

  const states = layers.find((layer) => layer.id === 'au-states');
  const cities = layers.find((layer) => layer.id === 'au-cities');
  const mines = layers.find((layer) => layer.id === 'au-mines');

  states.enable();
  cities.enable();
  mines.enable();
  await tick();
  await tick();

  assert.equal(states.getStats().count, 9, 'neuf unités dessinées');
  assert.equal(states.getStats().polygons, 29, 'vingt-neuf polygones ajoutés');
  assert.equal(cities.getStats().count, 14, 'quatorze villes dessinées');
  assert.equal(mines.getStats().count, 1195, 'mille cent quatre-vingt-quinze sites');

  // La fiche des États porte la table demandée : nom, code, superficie.
  const statesFiche = states.getFiche();
  assert.equal(statesFiche.counts.units.length, 9);
  const nsw = statesFiche.counts.units.find((unit) => unit.code === 'AU-NSW');
  assert.equal(nsw.name, 'New South Wales');
  assert.ok(nsw.areaKm2 > 800_000);
  // MRDS ne publie pas toujours le minerai : la fiche le dit.
  const minesFiche = mines.getFiche();
  assert.equal(minesFiche.counts.withoutCommodity, 43);
  assert.match(minesFiche.limits.join(' '), /sans minerai publié/);

  assert.equal(states.getAnalystRecords().length, 9);
  assert.equal(cities.getAnalystRecords().length, 14);
  assert.equal(mines.getAnalystRecords(2000).length, 1195);

  // Chaque aire a sa fiche : forme, rendus, licence, cadence, limites.
  for (const layer of [states, cities, mines]) {
    const fiche = layer.getFiche();
    assert.ok(fiche.shape);
    assert.ok(fiche.renders.length >= 1);
    assert.ok(fiche.licence);
    assert.ok(fiche.attribution);
    assert.ok(fiche.cadence);
    assert.ok(fiche.limits.length >= 2);
    assert.ok(fiche.untested.length >= 1);
    assert.equal(fiche.countryNumber, 6);
    assert.equal(fiche.state, 'documented');
    const info = layer.getRowControls().info;
    assert.match(info, /points non testés/);
    assert.match(info, /Licence/);
  }

  assert.match(states.getStats().countLabel, /9 unités/);
  assert.match(cities.getStats().countLabel, /14 villes/);
  assert.doesNotMatch(cities.getStats().countLabel, /mensuel|temps réel/);

  states.disable();
  assert.equal(states.getStats().count, 0);
  assert.equal(states.getStats().countLabel, '');
});

test('la couche des ports est une sélection de world-ports, filtrée sur la forme du pays', async () => {
  const overlayHost = host();
  const layers = createAustraliaLayers({
    overlayHost,
    readPorts: async () => ({ points: PORTS, meta: { 'Date de lecture': '2026-12-12' } }),
  });
  const ports = layers.find((layer) => layer.id === 'au-ports');
  ports.init(fakeViewer());
  ports.enable();
  await tick();
  await tick();
  assert.equal(ports.getStats().count, 2, 'Sydney et le point au large seulement');
  const fiche = ports.getFiche();
  assert.equal(fiche.selectionOf, AU_PORTS_PARENT_LAYER);
  assert.match(ports.getStats().countLabel, /sélection de world-ports/);
  assert.match(ports.getRowControls().info, /world-ports/);

  const polygons = await australiaPolygons();
  const selected = selectAustralianPorts(PORTS, polygons);
  assert.deepEqual(
    selected.points.map((point) => point.title),
    ['Sydney', 'Sydney offshore'],
  );
  assert.equal(selected.keptCount, 2);
  assert.deepEqual(
    selected.dropped.map((point) => point.title),
    ['Auckland', 'Jakarta'],
  );
});

test('la fiche de chaque couche nomme sa source, sa licence et sa cadence réelle', () => {
  for (const spec of AU_GEO_SPECS) {
    const fiche = auGeographyFiche(spec, { count: 1, detail: 'test' });
    assert.match(fiche.licence, /Domaine public/);
    assert.ok(fiche.source.name);
    assert.doesNotMatch(fiche.cadence, /mensuel|temps réel|horaire/);
    const info = auGeographyRowInfo(spec, { count: 1 });
    assert.match(info, /Privacy Act 1988/);
    assert.match(info, /AU-S03, AU-S13/);
  }
  const states = AU_GEO_SPECS.find((spec) => spec.id === 'au-states');
  const cities = AU_GEO_SPECS.find((spec) => spec.id === 'au-cities');
  assert.match(cities.limits.join(' '), /100 000/);
  assert.equal(
    cities.renders.some((rendu) => /Taille/.test(rendu.mode)),
    true,
    'la taille selon la population est un rendu annoncé',
  );
  assert.match(states.shape, /polygone/i);
  assert.equal(AU_CITY_POPULATION_THRESHOLD, 100_000);
});
