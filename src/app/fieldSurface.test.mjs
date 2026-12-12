/* La surface d'un champ, sans globe : une couche simulée qui compte ses
 * lectures et rend un état comme la vraie.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createFieldSurface } from './fieldSurface.js';

const VARIABLES = [
  { id: 'vent', label: 'Vent', unit: 'm/s', interval: 5, defaultRender: 'fleches', renders: ['fleches', 'particules', 'isolignes', 'aires'] },
  { id: 'temperature', label: 'Température', unit: '°C', interval: 5, defaultRender: 'isolignes', renders: ['isolignes', 'aires'] },
  { id: 'pressure', label: 'Pression', unit: 'hPa', interval: 4, defaultRender: 'isolignes', renders: ['isolignes', 'aires'] },
];

/** Une couche simulée : le champ est lu une fois, puis les rendus tournent. */
function fakeLayer({
  nodes = 12,
  withTemperature = true,
  withPressure = true,
  empty = false,
} = {}) {
  const counters = { reads: 0, setParams: 0, getRenderStats: 0 };
  const state = { render: 'fleches', variable: 'vent', interval: 5 };
  counters.reads = 1; // la couche a lu le champ à l'ouverture
  const drawn = () => {
    if (empty || !nodes) return 0;
    if (state.render === 'fleches') return 12;
    if (state.render === 'particules') return 400;
    if (state.render === 'isolignes') return 37;
    return 6;
  };
  const layer = {
    source: 'NOAA NCEP GFS (domaine public)',
    getStats() {
      counters.getRenderStats += 1;
      return {
        count: empty ? 0 : nodes,
        resolution: empty ? null : '90° × 90°',
        cycle: empty ? null : '2026-12-12T00:00:00Z',
        validTime: empty ? null : '2026-12-12T06:00:00Z',
      };
    },
    getRenderStats() {
      counters.getRenderStats += 1;
      const variables = withPressure
        ? VARIABLES
        : withTemperature
          ? VARIABLES.slice(0, 2)
          : VARIABLES.slice(0, 1);
      const unit =
        state.variable === 'temperature'
          ? '°C'
          : state.variable === 'pressure'
            ? 'hPa'
            : 'm/s';
      return {
        mode: state.render,
        variable: state.variable,
        unit,
        interval: state.interval,
        nodes: empty ? 0 : nodes,
        drawn: drawn(),
        note:
          state.render === 'isolignes'
            ? `9 isolignes toutes les ${state.interval} m/s · 37 segments`
            : null,
        scale: empty
          ? null
          : { min: 0, max: 49, flat: false },
        variables,
        source: empty ? null : 'NOAA NCEP GFS',
        resolution: empty ? null : '90° × 90°',
        cycle: empty ? null : '2026-12-12T00:00:00Z',
        validTime: empty ? null : '2026-12-12T06:00:00Z',
      };
    },
    setParams(params = {}) {
      counters.setParams += 1;
      if (params.variable && params.variable !== state.variable) {
        state.variable = params.variable;
        // Comme la vraie couche : chaque variable reprend son intervalle.
        state.interval =
          VARIABLES.find((entry) => entry.id === params.variable)?.interval ?? 5;
      }
      if (params.render) state.render = params.render;
      if (params.interval) state.interval = params.interval;
    },
  };
  return { layer, counters, state };
}

test('la surface ne relit pas le champ quand on change de rendu', () => {
  const { layer, counters } = fakeLayer();
  const surface = createFieldSurface({ layer, licence: 'Domaine public (NOAA)' });
  surface.open();
  surface.setRender('particules');
  surface.setVariable('temperature');
  surface.setRender('aires');
  assert.equal(counters.reads, 1, 'une seule lecture du champ');
});

test('la provenance vient du champ lu, pas d’une constante recopiée', () => {
  const { layer } = fakeLayer();
  const surface = createFieldSurface({ layer, licence: 'Domaine public (NOAA)' });
  const state = surface.open();
  assert.equal(state.provenance.resolution, '90° × 90°');
  assert.equal(state.provenance.cycle, '2026-12-12T00:00:00Z');
  assert.equal(state.provenance.validTime, '2026-12-12T06:00:00Z');
  assert.equal(state.provenance.licence, 'Domaine public (NOAA)');
});

test('un champ absent ne laisse pas une surface muette', () => {
  const { layer } = fakeLayer({ empty: true });
  const surface = createFieldSurface({ layer });
  const state = surface.open();
  assert.equal(state.measure, null, 'aucun chiffre inventé');
  assert.match(state.message, /Aucun champ lu/);
  assert.equal(state.nodes, 0);
});

test('changer de variable tient sur le champ déjà en mémoire', () => {
  const { layer } = fakeLayer();
  const surface = createFieldSurface({ layer });
  surface.open();
  const state = surface.setVariable('temperature');
  assert.equal(state.variable, 'temperature');
  assert.equal(state.unit, '°C');
  assert.equal(state.measure.primitives, 37, 'repli sur les isolignes');
});

test('une variable absente du champ est dite, sans vider l’écran', () => {
  const { layer } = fakeLayer({ withTemperature: false });
  const surface = createFieldSurface({ layer });
  surface.open();
  const before = surface.setRender('isolignes');
  const after = surface.setVariable('nuages');
  assert.match(after.message, /n’est pas dans le champ lu/);
  assert.equal(after.measure.primitives, before.measure.primitives);
  assert.equal(after.render, 'isolignes', 'le rendu précédent reste');
});

test('un rendu non dessinable est dit à la place du chiffre', () => {
  const { layer } = fakeLayer();
  const surface = createFieldSurface({ layer });
  surface.open();
  surface.setVariable('temperature');
  const state = surface.setRender('fleches');
  assert.match(state.message, /pas dessinable/);
  assert.equal(state.measure, null);
});

test('le retour à un rendu déjà vu redonne le même compte', () => {
  const { layer } = fakeLayer();
  const surface = createFieldSurface({ layer });
  surface.open();
  const first = surface.setRender('isolignes').measure.primitives;
  surface.setRender('aires');
  const back = surface.setRender('isolignes').measure.primitives;
  assert.equal(back, first);
});

test('l’image chiffrée porte les primitives, les millisecondes et l’échelle', () => {
  let time = 100;
  const { layer } = fakeLayer();
  const surface = createFieldSurface({
    layer,
    clock: () => {
      time += 7;
      return time;
    },
  });
  surface.open();
  const state = surface.setRender('isolignes');
  assert.equal(state.measure.primitives, 37);
  assert.equal(state.measure.ms, 7);
  assert.deepEqual(state.measure.scale, { min: 0, max: 49, flat: false });
});

test('trois variables, une seule lecture, et la pression en isolignes', () => {
  const { layer, counters } = fakeLayer();
  const surface = createFieldSurface({ layer });
  surface.open();
  const state = surface.setVariable('pressure');
  assert.deepEqual(
    state.variables.map((entry) => entry.id),
    ['vent', 'temperature', 'pressure'],
  );
  assert.equal(state.render, 'isolignes', 'rendu par défaut de la pression');
  assert.equal(state.interval, 4, 'isobares tous les 4 hPa');
  assert.equal(state.unit, 'hPa');
  assert.equal(counters.reads, 1);
});

test('sans pression, la surface le dit et garde les deux autres variables', () => {
  const { layer } = fakeLayer({ withPressure: false });
  const surface = createFieldSurface({ layer });
  surface.open();
  const before = surface.setRender('isolignes');
  const after = surface.setVariable('pressure');
  assert.match(after.message, /n’est pas dans le champ lu/);
  assert.equal(after.variables.length, 2, 'vent et température restent');
  assert.equal(after.measure.primitives, before.measure.primitives);
});

test('l’intervalle par défaut est propre à chaque variable', () => {
  const { layer } = fakeLayer();
  const surface = createFieldSurface({ layer });
  surface.open();
  assert.equal(surface.snapshot().interval, 5, 'vent : 5 m/s');
  assert.equal(surface.setVariable('temperature').interval, 5, 'température : 5 °C');
  assert.equal(surface.setVariable('pressure').interval, 4, 'pression : 4 hPa');
  assert.equal(surface.setVariable('vent').interval, 5, 'retour au vent : 5 m/s');
});

test('une seule section porte tout ce que les deux panneaux montraient', () => {
  const { layer } = fakeLayer();
  const surface = createFieldSurface({
    layer,
    licence: 'Domaine public (NOAA)',
    rendus: [
      {
        mode: 'isolignes',
        ajoute: 'Des lignes à intervalle réglable.',
        trahit: 'Une isoligne lisse un champ.',
      },
    ],
  });
  const state = surface.open();
  const shown = surface.setRender('isolignes');
  // Ce qui était dans la fiche et dans la surface, dans un seul état.
  assert.equal(shown.variables.length, 3);
  assert.deepEqual(shown.renders, [
    'fleches',
    'particules',
    'isolignes',
    'aires',
  ]);
  assert.equal(shown.interval, 5);
  assert.ok(shown.scale.max > shown.scale.min);
  assert.equal(shown.measure.primitives, 37);
  assert.equal(shown.ajoute, 'Des lignes à intervalle réglable.');
  assert.equal(shown.trahit, 'Une isoligne lisse un champ.');
  assert.equal(shown.provenance.resolution, '90° × 90°');
  assert.equal(shown.provenance.licence, 'Domaine public (NOAA)');
  assert.equal(state.variables.length, 3, 'le premier état est déjà complet');
});

test('l’intervalle réglé change la note et le dessin', () => {
  const { layer } = fakeLayer();
  const surface = createFieldSurface({ layer });
  surface.open();
  surface.setRender('isolignes');
  const state = surface.setInterval(10);
  assert.equal(state.interval, 10);
  assert.match(state.note, /toutes les 10 m\/s/);
});
