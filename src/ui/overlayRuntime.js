/**
 * Modal overlay runtime.
 *
 * The platform already knows how a modal behaves: focus moves into it, Tab
 * cycles inside it, Escape dismisses it, the page behind it is inert and does
 * not scroll, and focus returns to whatever opened it. Three dialogs were each
 * approximating that by hand; this module is the single contract they share.
 *
 * It is deliberately dependency-free and DOM-agnostic at import time: every
 * helper works on element-like objects, and `bind` takes the document it acts
 * on. That keeps the rules unit-testable without a browser.
 *
 * A real `<dialog>` opened with `showModal()` already gives focus containment,
 * Escape, `::backdrop` and the top layer for free; `bindNativeDialog` defers to
 * it instead of reimplementing it. The three surfaces here are `role="dialog"`
 * elements rendered by Vue, so they use `bind`.
 */

/** Elements the browser can move the tab focus to. */
export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button',
  'input:not([type="hidden"])',
  'select',
  'textarea',
  'summary',
  'audio[controls]',
  'video[controls]',
  'iframe',
  '[contenteditable]:not([contenteditable="false"])',
  '[tabindex]',
].join(',');

/** Background nodes that are never part of the page's tab order. */
const NON_RENDERED_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'LINK',
  'META',
  'TEMPLATE',
  'NOSCRIPT',
]);

const NOOP_BINDING = Object.freeze({
  element: null,
  close() {},
  destroy() {},
});

/**
 * Whether one node can take the focus.
 *
 * `disabled`, `hidden`, `aria-hidden="true"` and `tabindex="-1"` all remove a
 * node from the tab order, and a node with no client rect is not rendered.
 */
export function qualifiesAsFocusable(node) {
  if (!node || typeof node !== 'object') return false;
  if (node.disabled === true) return false;
  if (node.hidden === true) return false;
  if (node.getAttribute?.('aria-hidden') === 'true') return false;
  if (node.getAttribute?.('tabindex') === '-1') return false;
  if (
    typeof node.getClientRects === 'function' &&
    node.getClientRects().length === 0
  ) {
    return false;
  }
  return true;
}

/** The focusable nodes inside `root`, in document order. */
export function focusablesWithin(root) {
  const found = root?.querySelectorAll?.(FOCUSABLE_SELECTOR);
  if (!found) return [];
  return Array.from(found).filter(qualifiesAsFocusable);
}

/**
 * Where Tab has to land when the focus sits on an edge of the trap.
 *
 * @returns {number|null} the wrapped index, or null when the browser's own
 *   move stays inside the overlay.
 */
export function trapEdgeIndex(count, index, shift) {
  if (!Number.isInteger(count) || count <= 0) return null;
  const at = Number.isInteger(index) ? index : -1;
  // Focus outside the trap (a click on the scrim, a removed row): bring it
  // back to the near end instead of letting Tab escape to the page.
  if (at < 0) return shift ? count - 1 : 0;
  if (!shift && at >= count - 1) return 0;
  if (shift && at <= 0) return count - 1;
  return null;
}

/**
 * The page behind the overlay: every body child except the overlay itself,
 * the overlay's own ancestors, and nodes that never render.
 */
export function backgroundSiblings(children, overlay) {
  return Array.from(children ?? []).filter((node) => {
    if (!node || node === overlay) return false;
    const tag = String(node.tagName ?? '').toUpperCase();
    if (NON_RENDERED_TAGS.has(tag)) return false;
    // A Teleport target or a wrapper that contains the overlay is not a
    // sibling of it, and inerting it would inert the overlay too.
    if (
      typeof node.contains === 'function' &&
      overlay &&
      node.contains(overlay)
    ) {
      return false;
    }
    return true;
  });
}

/**
 * Inline styles that stop the page behind from scrolling without the layout
 * jumping by the width of the scrollbar that just disappeared.
 */
export function scrollLockStyles({ gap = 0 } = {}) {
  const styles = { overflow: 'hidden' };
  const width = Math.round(Number(gap) || 0);
  if (width > 0) styles.paddingRight = `${width}px`;
  return styles;
}

/** The scrollbar width the current document would remove when locked. */
export function scrollbarGap(doc) {
  const win = doc?.defaultView;
  const root = doc?.documentElement;
  if (!win || !root) return 0;
  const inner = Number(win.innerWidth) || 0;
  const client = Number(root.clientWidth) || 0;
  return Math.max(0, inner - client);
}

/**
 * Bind the modal contract to an overlay element.
 *
 * @param {object} overlay The overlay surface (the element holding the focus).
 * @param {object} [options]
 * @param {() => void} [options.onClose] Called on Escape.
 * @param {object} [options.doc] Document to act on; defaults to the overlay's.
 * @param {object} [options.initialFocus] Node to focus instead of the first.
 * @param {boolean} [options.restoreFocus=true] Refocus the trigger on close.
 * @returns {{ element: object|null, close(): void, destroy(): void }}
 */
export function bind(overlay, options = {}) {
  if (!overlay || typeof overlay !== 'object') return NOOP_BINDING;
  const doc =
    options.doc ??
    overlay.ownerDocument ??
    (typeof document === 'undefined' ? null : document);
  if (!doc) return NOOP_BINDING;

  const onClose =
    typeof options.onClose === 'function' ? options.onClose : null;
  const previousActive = doc.activeElement ?? null;
  const inerted = [];
  const locked = [];
  let addedTabIndex = false;
  let destroyed = false;

  // 1. The page behind the overlay leaves the tab order and the a11y tree.
  for (const node of backgroundSiblings(doc.body?.children, overlay)) {
    inerted.push({
      node,
      inert: node.inert ?? false,
      ariaHidden: node.getAttribute?.('aria-hidden') ?? null,
    });
    node.inert = true;
    node.setAttribute?.('aria-hidden', 'true');
  }

  // 2. The page behind does not scroll, and does not shift by a scrollbar.
  const gap = scrollbarGap(doc);
  const patch = scrollLockStyles({ gap });
  for (const node of [doc.documentElement, doc.body]) {
    if (!node?.style) continue;
    locked.push({
      node,
      overflow: node.style.overflow,
      paddingRight: node.style.paddingRight,
    });
    node.style.overflow = patch.overflow;
    if (patch.paddingRight) node.style.paddingRight = patch.paddingRight;
  }

  // 3. Focus enters the overlay.
  const initial =
    (options.initialFocus &&
      qualifiesAsFocusable(options.initialFocus) &&
      options.initialFocus) ||
    focusablesWithin(overlay)[0] ||
    null;
  if (initial) {
    initial.focus?.({ preventScroll: true });
  } else {
    const previousTabIndex = overlay.getAttribute?.('tabindex') ?? null;
    overlay.setAttribute?.('tabindex', '-1');
    addedTabIndex = previousTabIndex === null;
    overlay.focus?.({ preventScroll: true });
  }

  // 4. Escape closes, Tab cycles inside.
  function onKeyDown(event) {
    if (!event) return;
    if (event.key === 'Escape') {
      event.preventDefault?.();
      event.stopPropagation?.();
      onClose?.();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusables = focusablesWithin(overlay);
    if (!focusables.length) {
      event.preventDefault?.();
      overlay.focus?.({ preventScroll: true });
      return;
    }
    const index = focusables.indexOf(doc.activeElement);
    const target = trapEdgeIndex(
      focusables.length,
      index,
      Boolean(event.shiftKey),
    );
    if (target === null) return;
    event.preventDefault?.();
    focusables[target]?.focus?.({ preventScroll: true });
  }

  overlay.addEventListener?.('keydown', onKeyDown, true);

  return {
    element: overlay,
    get active() {
      return !destroyed;
    },
    close() {
      onClose?.();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      overlay.removeEventListener?.('keydown', onKeyDown, true);
      for (const entry of inerted) {
        const { node } = entry;
        if (!node) continue;
        node.inert = entry.inert;
        if (entry.ariaHidden === null) node.removeAttribute?.('aria-hidden');
        else node.setAttribute?.('aria-hidden', entry.ariaHidden);
      }
      for (const entry of locked) {
        if (!entry.node?.style) continue;
        entry.node.style.overflow = entry.overflow ?? '';
        entry.node.style.paddingRight = entry.paddingRight ?? '';
      }
      if (addedTabIndex) overlay.removeAttribute?.('tabindex');
      if (options.restoreFocus === false) return;
      const target = previousActive;
      if (
        target &&
        target.isConnected !== false &&
        typeof target.focus === 'function'
      ) {
        target.focus({ preventScroll: true });
      }
    },
  };
}

/**
 * Use the platform's own modal when the element is a `<dialog>`: focus
 * containment, Escape, `::backdrop` and the top layer are the browser's job.
 *
 * @param {object} dialog A `<dialog>` element.
 * @param {{ onClose?: () => void }} [options]
 */
export function bindNativeDialog(dialog, options = {}) {
  if (!dialog || typeof dialog !== 'object') return NOOP_BINDING;
  const onClose =
    typeof options.onClose === 'function' ? options.onClose : null;
  const isModal = typeof dialog.showModal === 'function';
  if (typeof dialog.open !== 'boolean' || !dialog.open) {
    if (isModal) dialog.showModal();
    else dialog.setAttribute?.('open', '');
  }
  let closing = false;
  const handleClose = () => {
    if (closing) return;
    closing = true;
    onClose?.();
  };
  dialog.addEventListener?.('close', handleClose);
  dialog.addEventListener?.('cancel', handleClose);
  return {
    element: dialog,
    get active() {
      return Boolean(dialog.open);
    },
    close() {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute?.('open');
      handleClose();
    },
    destroy() {
      dialog.removeEventListener?.('close', handleClose);
      dialog.removeEventListener?.('cancel', handleClose);
    },
  };
}
