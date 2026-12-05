import assert from 'node:assert/strict';
import test from 'node:test';

import {
  FOCUSABLE_SELECTOR,
  backgroundSiblings,
  bind,
  bindNativeDialog,
  focusablesWithin,
  qualifiesAsFocusable,
  scrollLockStyles,
  scrollbarGap,
  trapEdgeIndex,
} from './overlayRuntime.js';

/* ---------------------------------------------------------------- fixtures */

function node(tagName, overrides = {}) {
  const attributes = new Map();
  return {
    tagName,
    inert: false,
    disabled: false,
    hidden: false,
    focused: false,
    style: {},
    getAttribute(name) {
      return attributes.has(name) ? attributes.get(name) : null;
    },
    setAttribute(name, value) {
      attributes.set(name, String(value));
    },
    removeAttribute(name) {
      attributes.delete(name);
    },
    getClientRects() {
      return [{}];
    },
    focus() {
      this.focused = true;
    },
    ...overrides,
  };
}

function fakeDocument() {
  const focusableA = node('BUTTON');
  const focusableB = node('INPUT');
  const background = node('DIV', { contains: () => false });
  const script = node('SCRIPT');
  const overlay = node('SECTION', {
    querySelectorAll: () => [focusableA, focusableB],
    contains: () => true,
    addEventListener(type, handler) {
      this.handlers ??= {};
      this.handlers[type] = handler;
    },
    removeEventListener(type) {
      if (this.handlers) delete this.handlers[type];
    },
  });
  const trigger = node('BUTTON');
  const body = node('BODY', { children: [background, overlay, script] });
  const documentElement = node('HTML', { clientWidth: 1200, style: {} });
  const doc = {
    activeElement: trigger,
    body,
    documentElement,
    defaultView: { innerWidth: 1215 },
  };
  overlay.ownerDocument = doc;
  return { doc, overlay, trigger, background, script, focusableA, focusableB };
}

/* ------------------------------------------------------------ focusability */

test('a plain enabled control is focusable', () => {
  assert.equal(qualifiesAsFocusable(node('BUTTON')), true);
});

test('disabled, hidden, aria-hidden and tabindex=-1 are not focusable', () => {
  assert.equal(qualifiesAsFocusable(node('BUTTON', { disabled: true })), false);
  assert.equal(qualifiesAsFocusable(node('BUTTON', { hidden: true })), false);
  const aria = node('BUTTON');
  aria.setAttribute('aria-hidden', 'true');
  assert.equal(qualifiesAsFocusable(aria), false);
  const negative = node('BUTTON');
  negative.setAttribute('tabindex', '-1');
  assert.equal(qualifiesAsFocusable(negative), false);
});

test('a node with no client rect is not focusable', () => {
  const hiddenByLayout = node('BUTTON', { getClientRects: () => [] });
  assert.equal(qualifiesAsFocusable(hiddenByLayout), false);
  assert.equal(qualifiesAsFocusable(null), false);
});

test('focusablesWithin filters the selector result', () => {
  const disabled = node('BUTTON', { disabled: true });
  const enabled = node('INPUT');
  const root = {
    querySelectorAll: (selector) => {
      assert.equal(selector, FOCUSABLE_SELECTOR);
      return [disabled, enabled];
    },
  };
  assert.deepEqual(focusablesWithin(root), [enabled]);
  assert.deepEqual(focusablesWithin(null), []);
});

/* -------------------------------------------------------------------- trap */

test('Tab wraps at the end, Shift+Tab wraps at the start', () => {
  assert.equal(trapEdgeIndex(3, 2, false), 0);
  assert.equal(trapEdgeIndex(3, 0, true), 2);
  assert.equal(trapEdgeIndex(3, 1, false), null);
  assert.equal(trapEdgeIndex(3, 1, true), null);
  assert.equal(trapEdgeIndex(0, 0, false), null);
});

test('an unknown focus position still wraps in the shift direction', () => {
  assert.equal(trapEdgeIndex(2, -1, false), 0);
  assert.equal(trapEdgeIndex(2, -1, true), 1);
});

/* -------------------------------------------------------------- background */

test('background siblings exclude the overlay, its ancestors and scripts', () => {
  const wrapper = node('DIV', { contains: () => true });
  const sibling = node('DIV', { contains: () => false });
  const script = node('SCRIPT');
  const overlay = node('SECTION');
  const result = backgroundSiblings(
    [wrapper, sibling, overlay, script],
    overlay,
  );
  assert.deepEqual(result, [sibling]);
});

/* ------------------------------------------------------------ scroll lock */

test('the lock hides overflow and pads the lost scrollbar', () => {
  assert.deepEqual(scrollLockStyles({ gap: 15 }), {
    overflow: 'hidden',
    paddingRight: '15px',
  });
  assert.deepEqual(scrollLockStyles({ gap: 0 }), { overflow: 'hidden' });
  assert.deepEqual(scrollLockStyles(), { overflow: 'hidden' });
});

test('scrollbarGap measures the difference, never negative', () => {
  assert.equal(
    scrollbarGap({
      defaultView: { innerWidth: 1215 },
      documentElement: { clientWidth: 1200 },
    }),
    15,
  );
  assert.equal(
    scrollbarGap({
      defaultView: { innerWidth: 1200 },
      documentElement: { clientWidth: 1200 },
    }),
    0,
  );
  assert.equal(scrollbarGap(null), 0);
});

/* -------------------------------------------------------------------- bind */

test('bind makes the page inert, locks scroll and focuses the first control', () => {
  const { doc, overlay, focusableA, background, script, trigger } =
    fakeDocument();
  const binding = bind(overlay, { doc, onClose() {} });

  assert.equal(binding.active, true);
  assert.equal(background.inert, true);
  assert.equal(background.getAttribute('aria-hidden'), 'true');
  assert.equal(script.inert, false, 'a script tag is not a background surface');
  assert.equal(doc.documentElement.style.overflow, 'hidden');
  assert.equal(doc.body.style.paddingRight, '15px');
  assert.equal(focusableA.focused, true);

  binding.destroy();
  assert.equal(binding.active, false);
  assert.equal(background.inert, false);
  assert.equal(background.getAttribute('aria-hidden'), null);
  assert.equal(doc.documentElement.style.overflow, '');
  assert.equal(doc.body.style.paddingRight, '');
  assert.equal(trigger.focused, true, 'focus returns to the trigger');
});

test('Escape calls onClose once and never twice', () => {
  const { doc, overlay } = fakeDocument();
  let closes = 0;
  const binding = bind(overlay, { doc, onClose: () => (closes += 1) });
  const escape = { key: 'Escape', preventDefault() {}, stopPropagation() {} };
  overlay.handlers.keydown(escape);
  binding.close();
  assert.equal(closes, 2, 'the binding forwards close and Escape');
  binding.destroy();
  overlay.handlers?.keydown?.(escape);
  assert.equal(closes, 2, 'a destroyed binding is silent');
});

test('Tab wraps from the last control to the first, Shift+Tab back', () => {
  const { doc, overlay, focusableA, focusableB } = fakeDocument();
  const binding = bind(overlay, { doc });
  let prevented = 0;
  doc.activeElement = focusableB;
  overlay.handlers.keydown({
    key: 'Tab',
    shiftKey: false,
    preventDefault: () => (prevented += 1),
  });
  assert.equal(focusableA.focused, true);
  doc.activeElement = focusableA;
  overlay.handlers.keydown({
    key: 'Tab',
    shiftKey: true,
    preventDefault: () => (prevented += 1),
  });
  assert.equal(focusableB.focused, true);
  assert.equal(prevented, 2);
  binding.destroy();
});

test('a Tab move inside the trap is left to the browser', () => {
  const { doc, overlay, focusableA } = fakeDocument();
  const binding = bind(overlay, { doc });
  let prevented = 0;
  doc.activeElement = focusableA;
  overlay.handlers.keydown({
    key: 'Tab',
    shiftKey: false,
    preventDefault: () => (prevented += 1),
  });
  assert.equal(prevented, 0);
  binding.destroy();
});

test('an overlay with no control takes the focus itself', () => {
  const { doc, overlay } = fakeDocument();
  overlay.querySelectorAll = () => [];
  const binding = bind(overlay, { doc });
  assert.equal(overlay.getAttribute('tabindex'), '-1');
  assert.equal(overlay.focused, true);
  binding.destroy();
  assert.equal(overlay.getAttribute('tabindex'), null);
});

test('restoreFocus:false leaves the trigger alone', () => {
  const { doc, overlay, trigger } = fakeDocument();
  const binding = bind(overlay, { doc, restoreFocus: false });
  binding.destroy();
  assert.equal(trigger.focused, false);
});

test('an initial focus target wins over the first control', () => {
  const { doc, overlay, focusableB } = fakeDocument();
  const binding = bind(overlay, { doc, initialFocus: focusableB });
  assert.equal(focusableB.focused, true);
  binding.destroy();
});

test('bind without an element or document is a no-op', () => {
  const empty = bind(null, {});
  assert.equal(empty.element, null);
  empty.destroy();
});

/* ----------------------------------------------------------- native dialog */

test('a native dialog uses showModal and forwards its close event', () => {
  let shown = 0;
  let closes = 0;
  const dialog = {
    open: false,
    showModal() {
      shown += 1;
      this.open = true;
    },
    close() {
      this.open = false;
    },
    addEventListener(type, handler) {
      this.handlers ??= {};
      this.handlers[type] = handler;
    },
    removeEventListener() {},
  };
  const binding = bindNativeDialog(dialog, { onClose: () => (closes += 1) });
  assert.equal(shown, 1);
  assert.equal(binding.active, true);
  dialog.handlers.close();
  assert.equal(closes, 1);
  dialog.handlers.cancel();
  assert.equal(closes, 1, 'cancel before close does not double-fire');
  binding.destroy();
});
