/**
 * Phone shell for narrow viewports (≤720px). One grid owns the screen
 * (styles/app-grid.css): four tabs in its `tabs` row open one sheet at a time
 * in its `sheet` row, and the dock is a row inside that sheet. A sheet shows
 * existing panels from the rails and the dock; it never moves them. Desktop
 * never sees the class or the sheet state.
 *
 * Sheets borrow panels: the panels a sheet expands are put back exactly as
 * they were when the sheets close, and nothing a sheet does is persisted or
 * treated as the user's own panel choice.
 *
 * Adapted from the phone tab-shell proposed in public PR #203 by blearymoth.
 */

import { EXCLUSIVE_SURFACE_CLASSES } from '../exclusiveSurfaces.js';
import { msg } from '../i18n/index.js';
import {
  prefersCollapsed as prefersStateCollapsed,
  readPanelState,
} from './rail/panelState.js';

export const MOBILE_SHELL_MEDIA_QUERY = '(max-width: 720px)';
export const MOBILE_SHELL_CLASS = 'mobile-shell';
export const MOBILE_SHEET_ATTR = 'data-mobile-sheet';
/** The grabber drawn at the top edge of the open sheet (PhoneTabBar). */
export const MOBILE_SHEET_HANDLE_ID = 'mobile-sheet-handle';
/** Drag distance, in CSS pixels, after which the sheet is dismissed. */
export const MOBILE_SHEET_DRAG_THRESHOLD_PX = 64;
/** Live drag offset, read by styles/mobile-shell.css while dragging. */
export const MOBILE_SHEET_DRAG_VAR = '--mobile-sheet-drag';
export const MOBILE_SHEET_DRAGGING_CLASS = 'mobile-sheet-dragging';
/** Longest drag the sheet follows, so a hard pull cannot slide it away. */
const MOBILE_SHEET_DRAG_MAX_PX = 240;

/**
 * Panels each sheet expands. A sheet also shows its rail's other panels
 * collapsed (Scenes under Layers), per styles/mobile-shell.css.
 */
export const MOBILE_SHEET_PANELS = Object.freeze({
  // The 24/7 agents panel lives in the same rail as the data layers: on a
  // phone it belongs to the Layers sheet, or the panel is unreachable.
  layers: Object.freeze([
    'data-panel',
    'live-sources-panel',
    'world-feeds-panel',
    'agent-ops-panel',
  ]),
  // The cameras panels share the Rendering sheet: four tabs, and no panel
  // loses its phone access because its own tab went away.
  context: Object.freeze([
    'global-context-panel',
    'cctv-panel',
    'street-level-panel',
  ]),
  search: Object.freeze(['location-bar']),
  more: Object.freeze(['control-panel', 'pp-toggles']),
});

/**
 * The four phone tabs, in reading order. Each one opens exactly one sheet of
 * the grid's `sheet` row; a tab without a sheet is a dead control, so the
 * test refuses that.
 */
export const MOBILE_TABS = Object.freeze([
  Object.freeze({ sheet: 'search', label: msg('Place'), icon: 'search' }),
  Object.freeze({ sheet: 'layers', label: msg('Layers'), icon: 'layers' }),
  Object.freeze({ sheet: 'context', label: msg('Rendering'), icon: 'radar' }),
  Object.freeze({ sheet: 'more', label: msg('Admin'), icon: 'more_horiz' }),
]);

/**
 * Surfaces that own the screen close the open sheet and keep sheets closed.
 * Scene playback is the exception: its STOP control lives in the Scenes panel
 * (Layers sheet), and a phone has no Escape key to stop it otherwise.
 */
const SHEET_BLOCKING_CLASSES = Object.freeze(
  EXCLUSIVE_SURFACE_CLASSES.filter((name) => name !== 'scene-playback-mode'),
);

/** Every panel any sheet borrows; the dock trays close each other. */
const BORROWED_PANELS = Object.freeze([
  ...new Set(Object.values(MOBILE_SHEET_PANELS).flat()),
]);

const BORROW_OPTIONS = Object.freeze({ persist: false, syncShare: false });

/**
 * @param {string} panelId
 * @returns {string|null} The sheet that presents `panelId`.
 */
export function sheetForPanelId(panelId) {
  for (const [sheet, ids] of Object.entries(MOBILE_SHEET_PANELS)) {
    if (ids.includes(panelId)) return sheet;
  }
  return null;
}

/**
 * The sheet after a tab press: the same tab closes its sheet, another opens.
 * @param {string|null} current
 * @param {string|null} pressed
 * @returns {string|null}
 */
export function nextSheet(current, pressed) {
  if (!pressed || !Object.hasOwn(MOBILE_SHEET_PANELS, pressed)) return null;
  return current === pressed ? null : pressed;
}

/**
 * A tab's count badge, drawn only from a count the shell already publishes.
 * No count is derived here: an absent or non-positive count renders nothing.
 * @param {{count?: number}} [tab]
 * @returns {string} `""`, `"1"`…`"99"`, or `"99+"`.
 */
export function tabCountBadge(tab) {
  const count = tab?.count;
  if (typeof count !== 'number' || !Number.isFinite(count) || count < 1)
    return '';
  return count > 99 ? '99+' : String(Math.floor(count));
}

function sheetBlocked(body) {
  return SHEET_BLOCKING_CLASSES.some((name) => body.classList.contains(name));
}

function currentSheetOf(body) {
  const value = body.getAttribute(MOBILE_SHEET_ATTR);
  return value && Object.hasOwn(MOBILE_SHEET_PANELS, value) ? value : null;
}

/**
 * Wires the phone shell: the media gate, tab bar, backdrop, Escape, focus,
 * and closing for full-screen modes. The shell publishes its tabs, whether it
 * is on and which sheet is open; Core's dock renders the tab bar and the
 * backdrop at the end of the page from its first publish until it is
 * destroyed, and the shell takes their clicks from the document.
 * @param {object} input
 * @param {(panelId: string, collapsed: boolean, options?: object) => void} input.setPanelCollapsed
 * @param {Document} [input.documentRef]
 * @param {(query: string) => MediaQueryList} [input.matchMedia]
 * @param {typeof MutationObserver} [input.MutationObserverImpl]
 * @param {typeof ResizeObserver} [input.ResizeObserverImpl]
 * @param {(panel: Element) => object} [input.readPanel] A panel's state as its
 *   owner presented it; its classes by default.
 * @param {(callback: () => void) => number} [input.requestFrame]
 * @param {() => void} [input.onSheetsClosed] Runs after the last sheet closes
 *   and its panels are put back (e.g. to refresh the share link).
 * @param {(sheet: string) => void} [input.onTabOpened] Runs only when the user
 *   opens a sheet from its tab, never on close or programmatic presentation.
 * @param {(view: ?{enabled: boolean, sheet: string|null, tabs: typeof MOBILE_TABS}) => void} [input.publish]
 *   Receives the tab bar: whether the shell is on, the open sheet and the
 *   tabs; null once the shell is destroyed.
 * @param {(callback: () => void) => void} [input.afterPublish] Runs a callback
 *   once a publish has rendered, so focus returns to a tab whose state is
 *   already current.
 * @returns {{ destroy: () => void, setSheet: (sheet: string|null) => void, getSheet: () => string|null, sharedCollapsed: (panelId: string) => boolean|undefined }}
 */
export function initMobileShell({
  setPanelCollapsed,
  readPanel = readPanelState,
  documentRef = globalThis.document,
  matchMedia = globalThis.matchMedia?.bind(globalThis),
  MutationObserverImpl = globalThis.MutationObserver,
  ResizeObserverImpl = globalThis.ResizeObserver,
  requestFrame = globalThis.requestAnimationFrame?.bind(globalThis),
  onSheetsClosed = () => {},
  onTabOpened = () => {},
  publish = () => {},
  afterPublish = (callback) => callback(),
} = {}) {
  const body = documentRef.body;
  const viewport = documentRef.querySelector('meta[name="viewport"]');
  const viewportContent = viewport?.getAttribute('content') ?? null;
  const removers = [];
  const listen = (target, type, handler, options) => {
    target.addEventListener(type, handler, options);
    removers.push(() => target.removeEventListener(type, handler, options));
  };
  const element = (id) => documentRef.getElementById(id);
  const rails = ['left-panel-stack', 'right-context-rail']
    .map(element)
    .filter(Boolean);
  const dock = element('command-dock');
  const shown = (node) =>
    node && globalThis.getComputedStyle?.(node).display !== 'none';

  /**
   * Panel states from before the first sheet opened (`before`) and right after
   * the open sheet was set up (`applied`); null when closed.
   */
  let borrowed = null;
  let returnFocus = null;
  // Opening a sheet or destroying the shell cancels a pending focus return.
  let focusReturns = 0;
  let swipe = null;
  // The grabber's pointer drag; null unless a finger is on the handle.
  let drag = null;
  const written = new Map();

  const writeVar = (name, value) => {
    if (written.get(name) === value) return;
    written.set(name, value);
    body.style.setProperty(name, value);
  };
  const clearVar = (name) => {
    written.delete(name);
    body.style.removeProperty(name);
  };

  /**
   * Ends a grabber drag and removes its visual feedback. Called before any
   * sheet change so a drag cannot outlive the sheet it belongs to.
   */
  const endDrag = () => {
    drag = null;
    body.classList.remove(MOBILE_SHEET_DRAGGING_CLASS);
    clearVar(MOBILE_SHEET_DRAG_VAR);
  };

  /**
   * The phone top chrome stacks downward: the question bar, then the globe
   * actions row, then the corner chips. The theme layer owns `top` for those
   * two rows (theme/apple/chrome.css), and a components-layer rule cannot beat
   * it without `!important` — which the debt ceiling forbids. The shell is the
   * only owner that knows where the bar ends, so it places both rows from
   * measurement, and the rows can never end up inside the one above them.
   */
  let placed = [];
  const placeChrome = () => {
    if (!body.classList.contains(MOBILE_SHELL_CLASS)) return;
    const bar = documentRef.querySelector('#business-chat .bc-bar');
    const actions = documentRef.getElementById('top-center-actions');
    const corner = documentRef.getElementById('corner-actions');
    if (!bar || !actions) return;
    const top = Math.round(bar.getBoundingClientRect().bottom + 8);
    actions.style.top = `${top}px`;
    actions.style.right = '10px';
    actions.style.left = 'auto';
    placed = [actions];
    if (corner) {
      const height = Math.round(actions.getBoundingClientRect().height || 44);
      corner.style.top = `${top + height + 8}px`;
      corner.style.right = '10px';
      corner.style.bottom = 'auto';
      placed.push(corner);
    }
  };
  // The question bar is a Vue surface that can mount after the media switch:
  // observing it once at that instant missed it, so nothing re-measured after
  // its two rows settled and the actions row kept its old offset.
  let barFrames = 0;
  const attachBar = () => {
    if (!body.classList.contains(MOBILE_SHELL_CLASS)) return;
    const bar = documentRef.querySelector('#business-chat .bc-bar');
    if (bar) {
      resize?.observe(bar);
      measureSheet();
      return;
    }
    barFrames += 1;
    if (barFrames < 180 && typeof requestAnimationFrame === 'function')
      requestAnimationFrame(attachBar);
  };

  const unplaceChrome = () => {
    for (const node of placed.splice(0)) {
      for (const property of ['top', 'right', 'left', 'bottom'])
        node.style.removeProperty(property);
    }
  };

  /**
   * The bottom of the phone's top chrome: the question bar, then the globe
   * actions row and the corner chips it places underneath. The shell is the
   * only owner that can measure it, so it publishes the band bottom and every
   * surface below (the sheet, the HUD readout, the credit) clears it instead of
   * guessing an offset. Returns 0 when there is no chrome to reserve.
   */
  const measureChrome = () => {
    if (!body.classList.contains(MOBILE_SHELL_CLASS)) return 0;
    const nodes = [
      documentRef.querySelector('#business-chat .bc-bar'),
      documentRef.getElementById('top-center-actions'),
      documentRef.getElementById('corner-actions'),
      // The corner brand is the chrome of last resort: it is always mounted, so
      // a page without the question bar still reserves a band instead of
      // letting a sheet start at 8px under the logo.
      documentRef.getElementById('title-bar'),
    ].filter((node) => node && shown(node));
    if (!nodes.length) return 0;
    const bottom = Math.max(
      ...nodes.map((node) => node.getBoundingClientRect().bottom),
    );
    const band = Math.round(bottom + 8);
    writeVar('--mobile-chrome-bottom', `${band}px`);
    return band;
  };

  // The dock keeps its own row at the bottom, above the tab bar. A sheet never
  // floats over it and the dock never floats over a sheet: the shell publishes
  // the measured dock height and the sheet stops above it. The required map
  // attribution is placed from those same two vars, so it stays readable.
  const measureSheet = () => {
    if (!body.classList.contains(MOBILE_SHELL_CLASS)) return;
    placeChrome();
    measureChrome();
    const viewportHeight = globalThis.innerHeight || 0;
    const dockShown = Boolean(dock && shown(dock));
    const dockHeight = dockShown ? dock.getBoundingClientRect().height : 0;
    writeVar('--mobile-dock-height', `${Math.round(dockHeight)}px`);
    // The space the dock actually takes from the bottom edge: its height plus
    // whatever offset its owner gives it (the Apple theme pins it 78px up).
    // `More` is the exception: there the dock sits above the rail, so a band
    // measured from the bottom would depend on the rail it is placed against.
    const dockBand =
      dockShown && currentSheetOf(body) !== 'more'
        ? Math.max(0, viewportHeight - dock.getBoundingClientRect().top)
        : dockHeight;
    writeVar('--mobile-dock-cover', `${Math.round(dockBand)}px`);
    const height = Math.max(
      0,
      ...rails.map((rail) =>
        shown(rail) ? rail.getBoundingClientRect().height : 0,
      ),
    );
    writeVar('--mobile-sheet-height', `${Math.round(height)}px`);
    const cover = Math.max(
      0,
      ...[...rails, currentSheetOf(body) ? dock : null]
        .filter(shown)
        .map((node) => viewportHeight - node.getBoundingClientRect().top),
    );
    writeVar('--mobile-sheet-cover', `${Math.round(cover)}px`);
  };

  const resize =
    typeof ResizeObserverImpl === 'function'
      ? new ResizeObserverImpl(measureSheet)
      : null;
  removers.push(() => resize?.disconnect());

  const isCollapsed = (panelId) => {
    const panel = element(panelId);
    return panel ? readPanel(panel).collapsed : true;
  };
  // The user's preference, as share links record it.
  const prefersCollapsed = (panelId) => {
    const panel = element(panelId);
    return panel ? prefersStateCollapsed(readPanel(panel)) : true;
  };

  const panelStates = () =>
    new Map(
      BORROWED_PANELS.map((panelId) => [panelId, prefersCollapsed(panelId)]),
    );

  // Undo only what opening the sheet did (including side effects, such as dock
  // trays closing each other). A panel the user changed since stays as they
  // left it, and becomes the state later sheets put back.
  const restoreBorrowed = () => {
    if (!borrowed) return;
    for (const [panelId, before] of borrowed.before) {
      const now = prefersCollapsed(panelId);
      if (now !== borrowed.applied.get(panelId))
        borrowed.before.set(panelId, now);
      else if (now !== before)
        setPanelCollapsed(panelId, before, BORROW_OPTIONS);
    }
  };

  const publishChrome = () =>
    publish({
      enabled: body.classList.contains(MOBILE_SHELL_CLASS),
      sheet: currentSheetOf(body),
      tabs: MOBILE_TABS,
    });

  const present = (sheet) => {
    if (sheet) body.setAttribute(MOBILE_SHEET_ATTR, sheet);
    else body.removeAttribute(MOBILE_SHEET_ATTR);
    // A sheet opens at its own top. The rails keep their scroll position
    // between sheets, so reopening Layers landed mid-list (the first card sat
    // 681px above the sheet's top edge) and the sheet looked like it had lost
    // its first panels.
    if (sheet) {
      const resetScroll = () => {
        for (const rail of rails) if (rail) rail.scrollTop = 0;
      };
      resetScroll();
      // The rails were just made visible: the scroll offset is only applied
      // once the sheet has a layout box, hence the second pass.
      globalThis.requestAnimationFrame?.(resetScroll);
    }
    publishChrome();
    measureSheet();
  };

  /** The first visible control of the sheet's first panel, for focus on open. */
  const sheetFocusTarget = (sheet) => {
    if (sheet === 'search') return element('location-search');
    const panel = element(MOBILE_SHEET_PANELS[sheet][0]);
    const controls =
      panel?.querySelectorAll?.(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ) ?? [];
    // Sheets hide some panel chrome (tray toggles, pins) that stays in the
    // DOM, and a panel's own collapse control is a poor first stop.
    return (
      [...controls].find(
        (control) =>
          control.getClientRects().length > 0 &&
          !control.matches?.('.panel-collapse-btn'),
      ) ?? null
    );
  };

  const setSheet = (requested) => {
    swipe = null;
    endDrag();
    if (!body.classList.contains(MOBILE_SHELL_CLASS)) return;
    const sheet = sheetBlocked(body) ? null : requested;
    const previous = currentSheetOf(body);
    if (previous === sheet) return;
    if (!previous) {
      focusReturns += 1;
      borrowed = { before: panelStates(), applied: panelStates() };
      returnFocus = documentRef.activeElement ?? null;
    } else {
      if (previous === 'search') element('location-search')?.blur?.();
      restoreBorrowed();
    }
    present(sheet);
    if (!sheet) {
      borrowed = null;
      onSheetsClosed();
      const focus = returnFocus;
      returnFocus = null;
      // Focus that moved elsewhere meanwhile stays where it went.
      const closedWith = documentRef.activeElement;
      const pending = ++focusReturns;
      afterPublish(() => {
        if (pending !== focusReturns) return;
        if (documentRef.activeElement !== closedWith) return;
        if (focus && focus !== body && body.contains?.(focus)) focus.focus?.();
      });
      return;
    }
    for (const panelId of MOBILE_SHEET_PANELS[sheet])
      if (isCollapsed(panelId))
        setPanelCollapsed(panelId, false, BORROW_OPTIONS);
    borrowed.applied = panelStates();
    // Rail layout settles on a later frame; what it does is part of opening.
    const opening = (borrowed.opening ?? 0) + 1;
    borrowed.opening = opening;
    const opened = borrowed;
    requestFrame?.(() => {
      if (borrowed === opened && opened.opening === opening)
        opened.applied = panelStates();
    });
    measureSheet();
    sheetFocusTarget(sheet)?.focus?.();
  };

  const tabFor = (sheet) =>
    [
      ...(element('mobile-tab-bar')?.querySelectorAll('[data-mobile-sheet]') ??
        []),
    ].find((button) => button.dataset.mobileSheet === sheet);

  const onMedia = (matches) => {
    if (matches) {
      body.classList.add(MOBILE_SHELL_CLASS);
      // Lets the page draw under the notch and system bars; the shell's CSS
      // keeps its chrome clear of them.
      if (viewport && !/viewport-fit\s*=/.test(viewportContent || ''))
        viewport.setAttribute(
          'content',
          `${viewportContent || ''}, viewport-fit=cover`,
        );
      for (const node of [
        ...rails,
        dock,
        documentRef.getElementById('top-center-actions'),
        documentRef.getElementById('corner-actions'),
      ].filter(Boolean))
        resize?.observe(node);
      attachBar();
      publishChrome();
      measureSheet();
    } else {
      // Crossing to desktop closes the sheet, which puts its panels back.
      setSheet(null);
      body.classList.remove(MOBILE_SHELL_CLASS);
      present(null);
      resize?.disconnect();
      unplaceChrome();
      if (viewport && viewportContent !== null)
        viewport.setAttribute('content', viewportContent);
    }
  };

  const media =
    typeof matchMedia === 'function'
      ? matchMedia(MOBILE_SHELL_MEDIA_QUERY)
      : null;
  onMedia(Boolean(media?.matches));
  const onChange = (event) => onMedia(event.matches);
  if (media?.addEventListener) {
    media.addEventListener('change', onChange);
    removers.push(() => media.removeEventListener('change', onChange));
  } else if (media?.addListener) {
    // Safari before 14 only offers the legacy listener API.
    media.addListener(onChange);
    removers.push(() => media.removeListener(onChange));
  }

  listen(documentRef, 'click', (event) => {
    const target = event.target;
    if (target?.id === 'mobile-sheet-backdrop') {
      setSheet(null);
      return;
    }
    const button = target?.closest?.('[data-mobile-sheet]');
    if (!button || !element('mobile-tab-bar')?.contains(button)) return;
    event.preventDefault();
    const sheet = nextSheet(currentSheetOf(body), button.dataset.mobileSheet);
    // Closing from the tab bar returns focus to the tab that was pressed.
    if (!sheet) returnFocus = button;
    setSheet(sheet);
    if (sheet && currentSheetOf(body) === sheet) onTabOpened(sheet);
  });
  // Touch events let native scrolling continue until a downward pull at the
  // top is intentional. Pointer capture/touch-action:none would also seize
  // ordinary vertical scrolling inside the borrowed panels.
  const sheetRoot = (target, sheet) => {
    const roots =
      sheet === 'layers'
        ? [element('left-panel-stack')]
        : sheet === 'search'
          ? [dock]
          : sheet === 'more'
            ? [element('right-context-rail'), dock]
            : [element('right-context-rail')];
    return roots.find((root) => root?.contains(target));
  };
  const scrolled = (target, root) => {
    for (let node = target; node; node = node.parentElement) {
      if (node.scrollTop > 0) return true;
      if (node === root) break;
    }
    return false;
  };
  /**
   * The grabber owns its own gesture (touch-action: none), so the content
   * swipe below must leave it alone or both would dismiss the same pull.
   */
  const onHandle = (target) =>
    Boolean(target?.closest?.(`#${MOBILE_SHEET_HANDLE_ID}`));

  // Pointer events give the grabber a deterministic drag with feedback; the
  // sheet follows the finger through MOBILE_SHEET_DRAG_VAR and closes once the
  // pull passes the threshold. Scrolling inside the panel body is untouched:
  // only the handle opts out of native touch actions (styles/mobile-shell.css).
  listen(
    documentRef,
    'pointerdown',
    (event) => {
      if (event.isPrimary === false || (event.button ?? 0) > 0) return;
      const sheet = currentSheetOf(body);
      if (!sheet || !body.classList.contains(MOBILE_SHELL_CLASS)) return;
      const handle = onHandle(event.target)
        ? event.target.closest(`#${MOBILE_SHEET_HANDLE_ID}`)
        : null;
      if (!handle) return;
      drag = { sheet, id: event.pointerId, y: event.clientY };
      try {
        handle.setPointerCapture?.(event.pointerId);
      } catch {
        // A synthetic event or a detached handle cannot capture; the document
        // listeners below still receive the move and the release.
      }
    },
    { passive: true },
  );
  listen(
    documentRef,
    'pointermove',
    (event) => {
      if (!drag || event.pointerId !== drag.id) return;
      if (currentSheetOf(body) !== drag.sheet) {
        endDrag();
        return;
      }
      const dy = event.clientY - drag.y;
      if (dy <= 0) {
        body.classList.remove(MOBILE_SHEET_DRAGGING_CLASS);
        clearVar(MOBILE_SHEET_DRAG_VAR);
        return;
      }
      // Non-passive: the pull is ours once the handle was grabbed, and the
      // synthetic click at the end of a dismissal is suppressed.
      if (event.cancelable) event.preventDefault();
      body.classList.add(MOBILE_SHEET_DRAGGING_CLASS);
      writeVar(
        MOBILE_SHEET_DRAG_VAR,
        `${Math.round(Math.min(dy, MOBILE_SHEET_DRAG_MAX_PX))}px`,
      );
    },
    { passive: false },
  );
  const releaseDrag = (event) => {
    const pull = drag;
    if (!pull || event.pointerId !== pull.id) return;
    const dy = event.clientY - pull.y;
    endDrag();
    if (currentSheetOf(body) !== pull.sheet) return;
    if (dy < MOBILE_SHEET_DRAG_THRESHOLD_PX) return;
    returnFocus = tabFor(pull.sheet) ?? returnFocus;
    setSheet(null);
  };
  listen(documentRef, 'pointerup', releaseDrag, { passive: true });
  listen(
    documentRef,
    'pointercancel',
    (event) => {
      if (drag && event.pointerId === drag.id) endDrag();
    },
    { passive: true },
  );
  listen(
    documentRef,
    'touchstart',
    (event) => {
      swipe = null;
      const sheet = currentSheetOf(body);
      const target = event.target;
      if (
        !sheet ||
        !body.classList.contains(MOBILE_SHELL_CLASS) ||
        event.defaultPrevented ||
        event.touches.length !== 1 ||
        onHandle(target) ||
        target?.closest?.(
          'button, a, input, select, textarea, label, [contenteditable]:not([contenteditable="false"]), [role="slider"], [role="button"]',
        )
      )
        return;
      const root = sheetRoot(target, sheet);
      if (!root || scrolled(target, root)) return;
      const touch = event.touches[0];
      swipe = {
        sheet,
        target,
        root,
        id: touch.identifier,
        x: touch.clientX,
        y: touch.clientY,
        claimed: false,
      };
    },
    { passive: true },
  );
  listen(
    documentRef,
    'touchmove',
    (event) => {
      if (!swipe) return;
      const touch = event.touches[0];
      if (
        event.defaultPrevented ||
        event.touches.length !== 1 ||
        touch.identifier !== swipe.id ||
        currentSheetOf(body) !== swipe.sheet ||
        scrolled(swipe.target, swipe.root)
      ) {
        swipe = null;
        return;
      }
      const dx = touch.clientX - swipe.x;
      const dy = touch.clientY - swipe.y;
      if (!swipe.claimed) {
        // Claim direction before the browser crosses its native scroll slop.
        // Android can make the next move non-cancelable after a ~9px first move.
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 4) return;
        if (dy <= Math.abs(dx) * 1.25 || !event.cancelable) {
          swipe = null;
          return;
        }
        swipe.claimed = true;
      }
      // Cancelling only the claimed pull leaves taps, sliders and normal scroll
      // native, and suppresses the synthetic click at the end of a dismissal.
      event.preventDefault();
    },
    { passive: false },
  );
  listen(
    documentRef,
    'touchend',
    (event) => {
      const pull = swipe;
      swipe = null;
      if (!pull?.claimed || event.touches.length) return;
      const touch = [...event.changedTouches].find(
        (item) => item.identifier === pull.id,
      );
      if (!touch || currentSheetOf(body) !== pull.sheet) return;
      const dx = Math.abs(touch.clientX - pull.x);
      const dy = touch.clientY - pull.y;
      if (dy < 64 || dy <= dx * 1.25) return;
      returnFocus = tabFor(pull.sheet) ?? returnFocus;
      setSheet(null);
    },
    { passive: true },
  );
  listen(
    documentRef,
    'touchcancel',
    () => {
      swipe = null;
    },
    { passive: true },
  );
  // Bubble phase, so fields cancelling an edit, lightboxes, viewers and tools
  // take Escape first; panels yield it to the sheet (PanelChrome), and an open
  // dialog keeps its own native close.
  listen(documentRef, 'keydown', (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    const sheet = currentSheetOf(body);
    if (!sheet || documentRef.querySelector('dialog[open]')) return;
    event.preventDefault();
    returnFocus = tabFor(sheet) ?? returnFocus;
    setSheet(null);
  });

  if (typeof MutationObserverImpl === 'function') {
    const observer = new MutationObserverImpl(() => {
      if (currentSheetOf(body) && sheetBlocked(body)) setSheet(null);
    });
    observer.observe(body, { attributes: true, attributeFilter: ['class'] });
    removers.push(() => observer.disconnect());
  }

  return {
    setSheet,
    getSheet: () => currentSheetOf(body),
    /**
     * The collapsed state to share for a panel a sheet borrowed: its state
     * before the sheets, or the user's own change since. Undefined otherwise.
     */
    sharedCollapsed(panelId) {
      if (!borrowed?.before.has(panelId)) return undefined;
      const now = prefersCollapsed(panelId);
      return now !== borrowed.applied.get(panelId)
        ? now
        : borrowed.before.get(panelId);
    },
    destroy() {
      setSheet(null);
      endDrag();
      focusReturns += 1;
      for (const remove of removers.splice(0)) remove();
      body.classList.remove(MOBILE_SHELL_CLASS);
      unplaceChrome();
      body.removeAttribute(MOBILE_SHEET_ATTR);
      body.style.removeProperty('--mobile-sheet-height');
      body.style.removeProperty('--mobile-sheet-cover');
      body.style.removeProperty('--mobile-chrome-top');
      body.style.removeProperty('--mobile-chrome-bottom');
      body.style.removeProperty('--mobile-dock-height');
      body.style.removeProperty('--mobile-dock-cover');
      if (viewport && viewportContent !== null)
        viewport.setAttribute('content', viewportContent);
      publish(null);
    },
  };
}
