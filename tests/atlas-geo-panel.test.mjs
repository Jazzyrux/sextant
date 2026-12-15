import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../public/atlas/geo-files.js', import.meta.url), 'utf8');
const file = (name = 'Paris.geojson') => ({
  name, text: async () => JSON.stringify({ type: 'Point', coordinates: [2.35, 48.86] }),
});

function fixture() {
  const window = { ATLAS_LIVE: { setExternal() {} } };
  const moves = [];
  let body;
  function panel(id, title, html) {
    assert.equal(id, 'geofiles');
    const input = { value: 'picked' }, status = {}, alert = {}, list = {};
    const nodes = { input, '[role=status]': status, '[role=alert]': alert, '.geo-list': list };
    body = {
      input, status, alert, list, html, isConnected: true,
      querySelector: key => nodes[key],
      add(...files) {
        input.files = files;
        return input.onchange({ target: input });
      },
      action(op) {
        const geo = list.innerHTML.match(/data-geo="([^"]+)"/)[1];
        const row = { dataset: { geo } };
        const button = { dataset: { op }, closest: key => key === '[data-geo]' ? row : null };
        this.onclick({ target: { closest: key => key === '[data-op]' ? button : null } });
      },
    };
    return { querySelector: key => key === '.body' ? body : null };
  }
  vm.runInNewContext(source, { window, panel, esc: String, focus: p => moves.push(p.name) });
  const open = () => {
    window.atlasGeoFiles();
    return body;
  };
  return { window, open, moves, view: open() };
}

test('picker discloses local processing, accepted formats and empty state', () => {
  const { view } = fixture();
  assert.match(view.html, /type="file" multiple accept=".geojson,.json,.gpx"/);
  assert.match(view.html, /restent dans cet onglet/);
  assert.match(view.html, /role="status"/);
  assert.match(view.html, /role="alert"/);
  assert.equal(view.status.textContent, 'Aucun fichier chargé.');
});

test('reader resets the input and disables it only during processing', async () => {
  const { view } = fixture();
  const pending = view.add(file());
  assert.equal(view.input.value, '');
  assert.equal(view.input.disabled, true);
  assert.match(view.status.textContent, /Lecture/);
  await pending;
  assert.equal(view.input.disabled, false);
  assert.match(view.list.innerHTML, /1 point · 0 tracés · 0 contours/);
});

test('visibility survives reopening and updates the accessible toggle', async () => {
  const { view, open } = fixture();
  await view.add(file());
  assert.match(view.list.innerHTML, /aria-pressed="true">Masquer/);
  view.action('toggle');
  const next = open();
  assert.match(next.list.innerHTML, /aria-pressed="false">Afficher/);
  assert.equal(next.status.textContent, '0 / 1 visibles');
});

test('centering reveals a hidden layer and removing it clears its row', async () => {
  const { view, moves } = fixture();
  await view.add(file());
  view.action('toggle');
  view.action('center');
  assert.deepEqual(moves, ['Paris.geojson', 'Paris.geojson']);
  assert.equal(view.status.textContent, '1 / 1 visibles');
  view.action('remove');
  assert.equal(view.list.innerHTML, '');
  assert.equal(view.status.textContent, 'Aucun fichier chargé.');
});

test('map failure is announced and a subsequent successful pick clears it', async () => {
  const { window, view } = fixture();
  const live = window.ATLAS_LIVE;
  window.ATLAS_LIVE = null;
  await view.add(file());
  assert.match(view.alert.textContent, /Paris.geojson.*indisponible/);
  assert.equal(view.list.innerHTML, '');
  window.ATLAS_LIVE = live;
  await view.add(file());
  assert.equal(view.alert.textContent, '');
  assert.match(view.list.innerHTML, /Paris.geojson/);
});

test('a disconnected panel receives no late writes and reopening restores the result', async () => {
  const { view, open } = fixture();
  const pending = view.add(file());
  view.isConnected = false;
  await pending;
  assert.equal(view.list.innerHTML, '');
  assert.match(open().list.innerHTML, /Paris.geojson/);
});

test('batch centers once on the first successful item and announces failures separately', async () => {
  const { view, moves } = fixture();
  await view.add({ name: 'bad', text: async () => '' }, file('A'), file('B'));
  assert.deepEqual(moves, ['A']);
  assert.match(view.alert.textContent, /bad/);
  assert.equal(view.status.textContent, '2 / 2 visibles');
});
