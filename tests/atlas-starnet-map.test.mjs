import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const script = readFileSync(
  new URL('../public/atlas/starnet.js', import.meta.url),
  'utf8',
);

function fakeCard() {
  const created = [];
  const hero = {
    after(node) {
      created.push(node);
    },
  };
  let warning = null;
  const article = {
    querySelector(selector) {
      if (selector === '.ic-warning') return warning;
      if (selector === '.ic-hero') return hero;
      return null;
    },
    insertBefore(node) {
      warning = node;
    },
    ownerDocument: {
      createElement() {
        const node = { className: '', textContent: '' };
        warning = node;
        return node;
      },
    },
  };
  const el = {
    ownerDocument: article.ownerDocument,
    querySelector(selector) {
      if (selector === '.atlas-infocard') return article;
      return null;
    },
  };
  return { el, created, warning: () => warning };
}

test('starnet charge la carte et ajoute la position estimée à la fiche', async () => {
  const points = [
    {
      category: 'entity',
      entityId: 'AO-ENT-01',
      name: 'SONANGOL',
      lat: -12.2,
      lon: 17.5,
      positionEstimated: true,
      positionBasis: 'polygon-centroid',
      positionNote: 'Centroïde du polygone Angola (Natural Earth).',
    },
  ];
  const calls = [];
  const listeners = {};
  const window = {
    ATLAS_LIVE: {
      setExternal(id, rows, options) {
        calls.push(['external', id, rows.length, options.label]);
        return rows.length;
      },
    },
  };
  const document = {
    readyState: 'loading',
    addEventListener(type, fn) {
      listeners[type] = fn;
    },
  };
  const ctx = {
    window,
    document,
    fetch: async (url) => {
      calls.push(['fetch', url]);
      return { ok: true, status: 200, json: async () => ({ points, layer: { id: 'starnet', label: 'StarNet' } }) };
    },
    console,
  };
  vm.runInNewContext(script, ctx);
  const card = fakeCard();
  window.atlasInfoCard = (point) => {
    calls.push(['card', point.entityId]);
    return card.el;
  };
  listeners.DOMContentLoaded();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(calls[0], ['fetch', '/api/starnet/map']);
  assert.deepEqual(calls[1], ['external', 'starnet', 1, 'StarNet']);
  const hit = {
    name: 'SONANGOL',
    kind: 'live',
    nature: 'real',
    attributes: {
      positionEstimated: true,
      positionBasis: 'polygon-centroid',
      positionNote: 'Centroïde du polygone Angola (Natural Earth).',
    },
  };
  window.atlasInfoCard(hit);
  assert.match(card.warning().textContent, /Position estimée/);
  assert.match(card.warning().textContent, /polygon-centroid/);
  assert.match(card.warning().textContent, /Natural Earth/);
  window.atlasInfoCard({ name: 'Paris', attributes: { positionEstimated: false } });
  assert.equal(card.warning().textContent, 'Position estimée (polygon-centroid) : Centroïde du polygone Angola (Natural Earth).');
});
