import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import vm from 'node:vm';

/*
 * Couches des flux poussés (équipe 2) : un fichier par couche logique, points
 * posés, tracés complets, repli sur l'instantané mesuré, liste unique.
 */

const index = JSON.parse(readFileSync('public/atlas/connectors/index.json', 'utf8'));

test('un fichier par couche logique, index cohérent, aucun plafond silencieux', () => {
  const files = readdirSync('public/atlas/connectors').filter((f) => f.endsWith('.json') && f !== 'index.json').sort();
  const ids = index.layers.map((l) => l.id).sort();
  assert.deepEqual(files, ids.map((id) => `${id}.json`));
  assert.equal(index.count, 6);
  for (const id of ids) {
    const layer = JSON.parse(readFileSync(`public/atlas/connectors/${id}.json`, 'utf8'));
    assert.equal(layer.id, id);
    assert.ok(layer.points.length > 0, `${id} a des points`);
    assert.ok(layer.license && layer.attribution, `${id} porte licence et attribution`);
    assert.ok(layer.measured && layer.measured.status === 200, `${id} porte son relevé mesuré`);
    if (layer.geometry === 'points') assert.equal(layer.lines.length, 0);
    else assert.ok(layer.lines.length > 0, `${id} trace ses lignes`);
    if (layer.closed) for (const ring of layer.lines) assert.ok(ring.length >= 3, `${id} anneau fermé`);
    if (layer.geometry === 'lines') for (const line of layer.lines) assert.ok(line.length >= 2, `${id} polyligne complète`);
  }
});

test('cyclone : la trace complète est chaînée, pas une seule ligne perdue', () => {
  const layer = JSON.parse(readFileSync('public/atlas/connectors/cyclone.json', 'utf8'));
  assert.equal(layer.points.length, 7);
  // 55 + 13 segments sources : chaque segment est présent, chaîné par portions contiguës.
  assert.equal(layer.lines.length, layer.snapshot.tracks.reduce((n, t) => n + t.polylines, 0));
  assert.ok(layer.lines.length >= 2 && layer.lines.length <= 68);
  const vertices = layer.lines.reduce((n, l) => n + l.length, 0);
  assert.ok(vertices >= 80, `trace de cyclone complète (${vertices} sommets)`);
  for (const line of layer.lines) assert.ok(line.length >= 2);
});

test('incendie et alertes : polygones complets et point dérivé posé', () => {
  for (const id of ['incendie', 'alertes-meteo']) {
    const layer = JSON.parse(readFileSync(`public/atlas/connectors/${id}.json`, 'utf8'));
    assert.equal(layer.closed, true);
    assert.ok(layer.points.length > 0, `${id} point dérivé`);
    assert.ok(layer.lines.length > 0, `${id} contours`);
  }
  const incendie = JSON.parse(readFileSync('public/atlas/connectors/incendie.json', 'utf8'));
  // Les 32 périmètres de l'instantané ont un point dérivé, même les 2 anneaux dégénérés.
  assert.equal(incendie.points.length, 32);
});

test('branchement : points, lignes et repli sur instantané quand le direct échoue', async () => {
  let liveOk = false;
  let fetchEmpty = false;
  const placed = new Map();
  const toasts = [];
  const tray = { children: [], append(el) { this.children.push(el); } };
  const document = {
    readyState: 'loading',
    visibilityState: 'visible',
    addEventListener() {},
    getElementById() { return null; },
    querySelector(sel) { return sel === '#edgeLayers .tray' ? tray : null; },
    createElement() { return { innerHTML: '', querySelectorAll() { return []; } }; }
  };
  const logger = [];
  const fetch = async (url) => {
    if (url.endsWith('/atlas/connectors/index.json')) return Response.json(index);
    if (url.endsWith('/atlas/connectors/seisme.json')) {
      const file = JSON.parse(readFileSync('public/atlas/connectors/seisme.json', 'utf8'));
      return Response.json({ ...file, points: [{ lat: 10, lon: 20 }], lines: [], live: { parser: 'usgs', endpoint: 'https://example.test/quakes' } });
    }
    if (url.endsWith('/atlas/connectors/cyclone.json')) {
      return Response.json({
        id: 'cyclone', label: 'Cyclones', color: '#e8665f', closed: false, live: null,
        points: [{ lat: -17, lon: 67 }], lines: [[[67.5, -16], [67.7, -15]]]
      });
    }
    if (url === 'https://example.test/quakes') {
      if (!liveOk) throw new Error('réseau coupé');
      if (fetchEmpty) return Response.json({ type: 'FeatureCollection', features: [] });
      return Response.json({ type: 'FeatureCollection', features: [
        { geometry: { coordinates: [11, 12, 5] }, properties: { mag: 4.2, place: 'Ici', time: 1 } },
        { geometry: { coordinates: [21, 22, 6] }, properties: { mag: 3.1, place: 'Là', time: 2 } }
      ] });
    }
    return Response.error();
  };
  const window = {
    fetch,
    ATLAS_LIVE: {
      setExternal(id, points, options = {}) {
        placed.set(id, { points, options });
        logger.push({ id, points: points.length, lines: options.lines?.length || 0, closed: Boolean(options.closed) });
        return points.length + (options.lines?.length || 0);
      }
    },
    toast: (m) => toasts.push(m),
    render() {}
  };
  const code = readFileSync('public/atlas/connectors-layers.js', 'utf8');
  vm.runInNewContext(code, {
    window, document, fetch, console, Intl, URL, performance,
    setTimeout, clearTimeout, setInterval, clearInterval, AbortController
  });
  const api = window.ATLAS_CONNECTORS;
  await api.load();
  assert.equal(api.count(), 6);
  // Seisme : le direct échoue -> instantané du fichier (1 point), état honnête.
  const fallback = await api.toggle('seisme', true);
  assert.equal(fallback.source, 'instantané');
  assert.match(fallback.liveError, /réseau coupé/);
  assert.equal(placed.get('seisme').points.length, 1);
  assert.equal(placed.get('seisme').points[0].lat, 10);
  assert.equal(placed.get('seisme').points[0].lon, 20);
  // Seisme : le direct répond -> 2 points du GeoJSON, sans fichier.
  liveOk = true;
  const direct = await api.refresh('seisme');
  assert.equal(direct.source, 'direct');
  assert.equal(placed.get('seisme').points.length, 2);
  assert.equal(placed.get('seisme').points[0].name, 'Ici');
  // Réponse directe valide mais vide : vrai zéro, pas retour à l'instantané périmé.
  fetchEmpty = true;
  const empty = await api.refresh('seisme');
  assert.equal(empty.source, 'direct');
  assert.equal(empty.points, 0);
  assert.equal(placed.get('seisme').points.length, 0);
  fetchEmpty = false;
  // Cyclone : point + tracé complet transmis à la projection.
  const cyc = await api.toggle('cyclone', true);
  assert.equal(cyc.lines, 1);
  assert.equal(placed.get('cyclone').options.lines[0].length, 2);
  // Extinction : rien ne reste posé, aucun minuteur ne traîne.
  await api.toggle('cyclone', false);
  assert.equal(placed.get('cyclone').points.length, 0);
  assert.equal(api.isOn('cyclone'), false);
  await api.toggle('seisme', false);
  assert.equal(api.isOn('seisme'), false);
  assert.equal(api.placed().length, 0);
});

test('live-layers : setExternal accepte les tracés et les dessine en entier', async () => {
  const strokes = [];
  let moves = 0;
  let lines = 0;
  const ctx = {
    globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1, lineJoin: '', lineCap: '',
    beginPath() {}, arc() {}, fill() {}, moveTo() { moves++; }, lineTo() { lines++; }, stroke() { strokes.push(1); },
    drawImage() {}, setTransform() {}
  };
  const document = {
    readyState: 'loading', addEventListener() {}, getElementById() { return null; },
    querySelector() { return null; },
    createElement() { return { getContext: () => ctx }; }
  };
  const window = {};
  const fetch = async (url) => (url.endsWith('index.json') ? Response.json({ layers: [] }) : Response.error());
  const code = readFileSync('public/atlas/live-layers.js', 'utf8');
  vm.runInNewContext(code, {
    window, document, fetch, console, Intl, URL, performance, setTimeout,
    innerWidth: 1200, innerHeight: 800
  });
  const api = window.ATLAS_LIVE;
  const n = api.setExternal('cyclone', [{ lat: 0, lon: 0 }], {
    color: '#e8665f', lines: [[[0, 0], [1, 1], [2, 2], [3, 3]]], closed: false
  });
  assert.equal(n, 2);
  assert.equal(api.externalCount(), 2);
  assert.match(api.label(), /2 éléments posés/);
  api.draw(ctx);
  assert.equal(strokes.length, 1, 'une polyligne tracée');
  assert.ok(moves >= 1 && lines >= 3, `tous les sommets projetés (${moves} move, ${lines} lineTo)`);
  // Anneau fermé : le tracé revient au premier point.
  lines = 0;
  api.setExternal('incendie', [], { color: '#ff8a4c', closed: true, lines: [[[0, 0], [1, 0], [1, 1], [0, 1]]] });
  api.draw(ctx);
  assert.ok(lines >= 4, `anneau fermé (${lines} lineTo)`);
  // Retirer une couche ne laisse qu'elle hors du magasin externe.
  api.setExternal('incendie', [], { lines: [] });
  assert.equal(api.externalCount(), 2);
  api.setExternal('cyclone', [], {});
  assert.equal(api.externalCount(), 0);
});
