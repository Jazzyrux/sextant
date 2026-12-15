// Retained Vue entry point delegates to the single ATLAS interface.
import '../../testSupport/registerDom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from 'vue';
import ContextView from './ContextView.vue';

test('ContextView offers one accessible link and releases it on unmount', () => {
  const host = document.createElement('div');
  const app = createApp(ContextView);
  app.mount(host);
  const links = host.querySelectorAll('a[href]');
  assert.equal(links.length, 1);
  assert.equal(links[0].getAttribute('href'), '/#Sources');
  assert.equal(links[0].textContent.trim(), 'Consulter les sources ATLAS');
  assert.equal(host.querySelector('button, canvas, iframe'), null);
  app.unmount();
  assert.equal(host.querySelector('a'), null);
});
