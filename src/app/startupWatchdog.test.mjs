import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  STARTUP_RETRY_LABEL,
  STARTUP_STUCK_MESSAGE,
  armStartupWatchdog,
} from './startupWatchdog.js';

/** Un écran de chargement minimal : les classes, le statut, les enfants. */
function fakeScreen() {
  const classes = new Set();
  const children = [];
  const button = {
    type: '',
    className: '',
    textContent: '',
    listeners: new Map(),
    addEventListener(name, handler) {
      this.listeners.set(name, handler);
    },
    click() {
      this.listeners.get('click')?.();
    },
  };
  const status = { textContent: 'Restoring shared view...' };
  const screen = {
    classList: {
      add: (name) => classes.add(name),
      contains: (name) => classes.has(name),
    },
    dataset: {},
    children,
    appendChild(child) {
      children.push(child);
      return child;
    },
    querySelector(selector) {
      if (selector === '.loader-status') return status;
      if (selector === '.loader-retry')
        return children.find((child) => child.className === 'loader-retry') || null;
      return null;
    },
    ownerDocument: {
      createElement: () => button,
    },
  };
  return { screen, status, button, classes };
}

test('après le délai, un message clair et un bouton de reprise', () => {
  const { screen, status, button } = fakeScreen();
  let fire = null;
  let reloads = 0;
  armStartupWatchdog({
    loadingScreen: screen,
    status,
    timeoutMs: 20000,
    reload: () => {
      reloads += 1;
    },
    setTimer: (fn) => {
      fire = fn;
      return 1;
    },
    clearTimer: () => {},
  });

  assert.equal(typeof fire, 'function');
  assert.equal(status.textContent, 'Restoring shared view...');
  fire();

  assert.equal(status.textContent, STARTUP_STUCK_MESSAGE);
  assert.equal(screen.dataset.startupStuck, 'true');
  assert.equal(button.textContent, STARTUP_RETRY_LABEL);
  assert.equal(screen.children.length, 1);

  button.click();
  assert.equal(reloads, 1, 'le bouton recharge la page');
});

test('un écran retiré avant le délai ne reçoit rien', () => {
  const { screen, status } = fakeScreen();
  let fire = null;
  armStartupWatchdog({
    loadingScreen: screen,
    status,
    setTimer: (fn) => {
      fire = fn;
      return 1;
    },
    clearTimer: () => {},
  });

  screen.classList.add('hidden');
  fire();
  assert.equal(status.textContent, 'Restoring shared view...');
  assert.equal(screen.children.length, 0);
  assert.equal(screen.dataset.startupStuck, undefined);
});

test('le garde-fou s’annule sans laisser de bouton', () => {
  const { screen, status } = fakeScreen();
  let cleared = 0;
  const stop = armStartupWatchdog({
    loadingScreen: screen,
    status,
    setTimer: () => 1,
    clearTimer: () => {
      cleared += 1;
    },
  });
  stop();
  assert.equal(cleared, 1);
  assert.equal(status.textContent, 'Restoring shared view...');
});

test('le message passe par la langue de la page quand elle est fournie', () => {
  const { screen, status } = fakeScreen();
  let fire = null;
  armStartupWatchdog({
    loadingScreen: screen,
    status,
    translate: (text) => `[fr] ${text}`,
    setTimer: (fn) => {
      fire = fn;
      return 1;
    },
    clearTimer: () => {},
  });
  fire();
  assert.equal(status.textContent, `[fr] ${STARTUP_STUCK_MESSAGE}`);
  assert.equal(screen.children[0].textContent, '[fr] Try again');
});
