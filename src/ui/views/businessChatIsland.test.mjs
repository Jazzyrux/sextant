// Retained Vue entry point delegates to the single ATLAS interface.
import '../../testSupport/registerDom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from 'vue';
import BusinessChatView from './BusinessChatView.vue';

test('BusinessChatView offers one accessible link and releases it on unmount', () => {
  const host = document.createElement('div');
  const app = createApp(BusinessChatView);
  app.mount(host);
  const links = host.querySelectorAll('a[href]');
  assert.equal(links.length, 1);
  assert.equal(links[0].getAttribute('href'), '/#Missions');
  assert.equal(links[0].textContent.trim(), 'Ouvrir les missions ATLAS');
  assert.equal(host.querySelector('button, canvas, iframe'), null);
  app.unmount();
  assert.equal(host.querySelector('a'), null);
});
