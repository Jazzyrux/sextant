import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const registrySource = await readFile(new URL('../public/atlas/map-registry.js', import.meta.url), 'utf8');
const searchSource = await readFile(new URL('../public/atlas/layers-search.js', import.meta.url), 'utf8');
const shellSource = await readFile(new URL('../public/atlas/experience-shell.js', import.meta.url), 'utf8');
const actionsSource = await readFile(new URL('../public/atlas/menu-actions.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

async function loadRegistry() {
  const enabledLive = new Set(['fr-dvf-sales']);
  const directState = {
    enabled: ['flights'],
    layers: { flights: { status: 'ready', count: 6473, time: '2026-12-26T10:55:00Z' } },
  };
  const panels = [];
  const toggles = [];
  let demoChecked = true;
  const window = {
    ATLAS_DATA: {
      categories: [
        ['city', 'Villes', '#9fe0c0'],
        ['energy', 'Énergie', '#f0c060'],
      ],
      points: [{ kind: 'city' }, { kind: 'city' }, { kind: 'energy' }],
    },
    ATLAS_LIVE: {
      enabledIds: () => [...enabledLive],
      toggle: async (id, on) => {
        toggles.push(['live', id, on]);
        if (enabledLive.has(id)) enabledLive.delete(id);
        else enabledLive.add(id);
      },
    },
    ATLAS_LIVE_WORLD: {
      layers: [
        {
          id: 'flights',
          label: 'Avions ADS-B',
          source: 'OpenSky Network',
          coverage: 'monde',
          license: 'ODbL',
          defaultOn: true,
        },
      ],
      toggle: (id) => {
        toggles.push(['direct', id]);
        const at = directState.enabled.indexOf(id);
        if (at >= 0) directState.enabled.splice(at, 1);
        else directState.enabled.push(id);
      },
      getState: () => directState,
    },
    ATLAS_LIVE_SOURCES: {
      entries: () => [
        {
          id: 'aisstream',
          name: 'AISStream (AIS mondial)',
          family: 'Maritime et ports',
          region: 'monde',
          protocol: 'ws',
          url: 'wss://stream.aisstream.io/v0/stream',
          tracks: 'Positions AIS de navires',
          license: 'ouverture',
          lat: 48,
          lon: 2,
          probe: { checked_at: '2026-12-02' },
        },
      ],
      isOn: () => false,
      toggle: (id) => toggles.push(['source', id]),
    },
    ATLAS_PROGRESSIVE_GEOMETRY: {
      status: (id) => (id === 'fr-dvf-sales' ? '1 / 2 zones chargées · 1 706 points au total · en cours de chargement' : ''),
    },
    panel: (key, title, content) => {
      const el = {
        key,
        title,
        html: content,
        querySelector: (selector) => (selector === '.body' ? el : null),
      };
      panels.push(el);
      return el;
    },
    ATLAS_REDRAW: () => {},
  };
  window.window = window;
  const checkbox = {
    checked: demoChecked,
    dispatchEvent(event) {
      demoChecked = this.checked;
      window.__change = event.type;
    },
  };
  const document = {
    readyState: 'complete',
    querySelector: (selector) => (selector === '#layers input[data-kind="energy"]' ? checkbox : null),
    querySelectorAll: () => [],
    addEventListener() {},
    createElement: () => ({ style: {}, append() {}, querySelectorAll: () => [], addEventListener() {} }),
    head: { append() {} },
    body: {},
  };
  const sandbox = {
    window,
    document,
    console,
    setTimeout,
    clearTimeout,
    Event: class {
      constructor(type) {
        this.type = type;
      }
    },
    fetch: async () => ({
      ok: true,
      json: async () => ({
        layers: [
          {
            id: 'fr-dvf-sales', label: 'DVF ventes', unit: 'ventes', count: 120, points: 120, records: 0, readAt: 1797035079728,
            position: 'Île-de-France : position lue dans la livraison',
            contour: 'Île-de-France : géométrie livrée — Etalab (100m) : MultiPolygon, 1706 points',
          },
        ],
      }),
    }),
  };
  vm.runInNewContext(registrySource, sandbox, { filename: 'map-registry.js' });
  const registry = window.ATLAS_MAP_REGISTRY;
  await registry.load();
  return { registry, window, panels, toggles, checkbox };
}

test('registre unique : une couche, un direct et une source partagent le même schéma dérivé des données', async () => {
  const { registry } = await loadRegistry();
  const all = registry.all();
  assert.equal(all.length, 5);
  for (const entry of all) {
    for (const key of registry.schema) assert.ok(key in entry, `${entry.id} porte ${key}`);
    assert.equal(typeof entry.onMap, 'boolean');
    assert.equal(typeof entry.typeLabel, 'string');
  }
  const byId = Object.fromEntries(all.map((entry) => [entry.id, entry]));
  assert.equal(byId['demo:energy'].type, 'layer');
  assert.equal(byId['layer:fr-dvf-sales'].type, 'layer');
  assert.equal(byId['layer:fr-dvf-sales'].geometryLabel, 'Points');
  assert.equal(byId['layer:fr-dvf-sales'].onMap, true);
  assert.equal(byId['direct:flights'].type, 'direct');
  assert.equal(byId['direct:flights'].source, 'OpenSky Network');
  assert.equal(byId['direct:flights'].onMap, true);
  assert.equal(byId['source:aisstream'].type, 'source');
  assert.equal(byId['source:aisstream'].geometryLabel, 'Points');
  assert.match(byId['source:aisstream'].source, /Maritime et ports/);
});

test('registre unique : la recherche lit le nom et le contenu affiché de chaque entrée', async () => {
  const { registry } = await loadRegistry();
  assert.equal(registry.search('dvf').map((entry) => entry.id).join(), 'layer:fr-dvf-sales');
  assert.equal(registry.search('opensky').map((entry) => entry.id).join(), 'direct:flights');
  assert.equal(registry.search('maritime').map((entry) => entry.id).join(), 'source:aisstream');
  assert.equal(registry.search('energie').map((entry) => entry.id).join(), 'demo:energy');
  assert.equal(registry.search('aucun-mot-ici').length, 0);
});

test('registre unique : afficher ou masquer passe par le contrôleur existant de chaque entrée', async () => {
  const { registry, toggles, checkbox } = await loadRegistry();
  const live = await registry.toggle('layer:fr-dvf-sales');
  assert.equal(live.onMap, false);
  assert.deepEqual(toggles[0], ['live', 'fr-dvf-sales', true]);
  const direct = await registry.toggle('direct:flights');
  assert.equal(direct.onMap, false);
  await registry.toggle('source:aisstream');
  assert.deepEqual(toggles.at(-1), ['source', 'aisstream']);
  const demo = await registry.toggle('demo:energy');
  assert.equal(checkbox.checked, false);
  assert.equal(demo.onMap, false);
});

test('registre unique : une seule fiche, mêmes champs pour tous les types', async () => {
  const { registry, panels } = await loadRegistry();
  for (const id of ['layer:fr-dvf-sales', 'direct:flights', 'source:aisstream', 'demo:energy']) {
    registry.card(id);
  }
  assert.equal(panels.length, 4);
  for (const panel of panels) {
    for (const field of ['Type', 'Géométrie', 'Fraîcheur', 'Source', 'État sur la carte', 'Identifiant']) {
      assert.ok(panel.html.includes(`<span>${field}</span>`), `${panel.key} montre ${field}`);
    }
  }
  // La fiche d'une couche dit le chemin suivi pour la position et pour le contour.
  assert.ok(panels.find((panel) => panel.key === 'map-entry-layer:fr-dvf-sales').html.includes('<span>Contour</span>'));
  assert.ok(panels.find((panel) => panel.key === 'map-entry-layer:fr-dvf-sales').html.includes('géométrie livrée'));
  // La fiche dit le nombre de points total et l'état de chargement progressif.
  assert.ok(panels.find((panel) => panel.key === 'map-entry-layer:fr-dvf-sales').html.includes('<span>Chargement</span>'));
  assert.match(panels.find((panel) => panel.key === 'map-entry-layer:fr-dvf-sales').html, /1 706 points au total/);
  assert.match(panels.find((panel) => panel.key === 'map-entry-layer:fr-dvf-sales').html, /en cours de chargement/);
});

test('interface : recherche cliquable sur le registre et menus groupés par usage', () => {
  assert.match(searchSource, /ATLAS_MAP_REGISTRY/);
  assert.match(searchSource, /data-map-entry=/);
  assert.match(searchSource, /aria-pressed=/);
  assert.match(searchSource, /registry\.toggle\(/);
  assert.match(searchSource, /map-entry-result/);
  assert.equal(html.includes('onclick='), false, 'aucun gestionnaire inline bloqué par la CSP');
  assert.match(actionsSource, /data-atlas-action/);
  assert.match(actionsSource, /ATLAS_MENU_ACTIONS/);
  for (const group of ['Voir la carte', 'Choisir ce qui s’affiche', 'Parler à l’assistant', 'Mesurer']) {
    assert.ok(shellSource.includes(`group:'${group}'`), `groupe ${group} présent dans le menu`);
  }
  assert.match(shellSource, /GROUP_ORDER=\['Voir la carte','Choisir ce qui s’affiche','Parler à l’assistant','Mesurer'\]/);
  assert.match(shellSource, /ex-command-group-heading/);
  assert.match(html, /data-atlas-action="ai"/);
  assert.match(html, /Choisir ce qui s'affiche/);
  assert.match(html, /Voir la carte/);
  assert.match(html, /Parler à l'assistant/);
  assert.match(html, /Mesurer/);
});
