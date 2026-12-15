import { readStylesheet } from './testSupport/readStylesheet.mjs';
import { _selectContextMode } from './ui/contextTransactions.js';
import { _initGlobalContextPanel } from './ui/contextBindings.js';
import { clearSelectedLayers } from './ui/contextActions.js';
import { readFileSync as readRadioSource } from 'node:fs';
const radioBindings = readRadioSource(
  new URL('./ui/radioBindings.js', import.meta.url),
  'utf8',
);
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = readStylesheet(new URL('../style.css', import.meta.url));

test('ATLAS trays participate in the ordinary Tab sequence', () => {
  const triggers = [...html.matchAll(/<button class="trigger"([^>]*)>([\s\S]*?)<\/button>/g)];
  assert.equal(triggers.length, 4);
  for (const [, attrs, label] of triggers) {
    assert.match(attrs, /aria-expanded="false"/);
    assert.doesNotMatch(attrs, /tabindex="-1"|\bdisabled\b/);
    assert.match(label.replace(/<[^>]*>/g, ''), /[A-Z]+/);
  }
});

test('Context activation and Clear All never native-disable tabs and guard repeated clicks', () => {
  const init = _initGlobalContextPanel.toString();
  const select = _selectContextMode.toString();
  const clear = clearSelectedLayers.toString();
  assert.equal(
    (
      init.match(
        /if \(\s*this\.destroyed\s*\|\|\s*this\._contextModeChanging\s*\|\|\s*this\._clearSelectedLayersPromise\s*\)\s*return;/g,
      ) || []
    ).length,
    2,
  );
  assert.doesNotMatch(
    select,
    /_globalContext(?:Flights|Missions)Btn\.disabled\s*=\s*true/,
  );
  assert.doesNotMatch(
    clear,
    /_globalContext(?:Flights|Missions)Btn\.disabled\s*=\s*true/,
  );
});

test('Context tablist retains Left, Right, Home, and End keyboard navigation', () => {
  const initSource = _initGlobalContextPanel.toString();
  assert.match(initSource, /event\.key === 'ArrowRight'/);
  assert.match(initSource, /event\.key === 'ArrowLeft'/);
  assert.match(initSource, /event\.key === 'Home'/);
  assert.match(initSource, /event\.key === 'End'/);
  assert.match(
    initSource,
    /contextTabs\[nextIndex\]\.focus\(\{ preventScroll: true \}\)/,
  );
  assert.match(initSource, /contextTabs\[nextIndex\]\.click\(\)/);
});

test('Context tabs draw a visible keyboard-focus outline including active tabs', () => {
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  const focusRule = rules.find(
    ([, selector, body]) =>
      selector.trim().endsWith('.context-mode-button:focus-visible') &&
      /outline:\s*2px solid var\(--text-primary\)/.test(body),
  );
  assert.ok(
    focusRule,
    'Context focus-visible rule must draw a two-pixel outline',
  );
  assert.match(focusRule[2], /outline-offset:\s*-3px/);

  const activeRule = rules.find(([, selector]) =>
    selector.trim().endsWith('.context-mode-button.active'),
  );
  assert.ok(activeRule, 'Context active-state rule is missing');
  assert.doesNotMatch(activeRule[2], /outline:\s*none/);
});

test('Context async action buttons remain focused while busy', () => {
  const init = _initGlobalContextPanel.toString();
  const radio = radioBindings.slice(
    radioBindings.indexOf('const toggleRadio = async (trigger) => {'),
    radioBindings.indexOf('this._storeToken = this.store?.connect?.('),
  );
  const radioPanel = readFileSync(
    new URL('./ui/views/panels/RadioPanel.vue', import.meta.url),
    'utf8',
  );
  const clear = clearSelectedLayers.toString();

  assert.match(init, /if \(this\._installationsSearchBusy\) return;/);
  assert.doesNotMatch(init, /\.disabled\s*=\s*true/);
  assert.match(radio, /trigger\.getAttribute\('aria-busy'\) === 'true'/);
  assert.doesNotMatch(radio, /trigger\.disabled\s*=\s*true/);
  const cockpitRadio = readFileSync(
    new URL('./ui/views/panels/CockpitUtilityControls.vue', import.meta.url),
    'utf8',
  );
  const cockpitEnable = cockpitRadio.match(
    /<UiButton id="cockpit-radio-enable-btn"[^>]*>/,
  )?.[0];
  assert.ok(cockpitEnable, 'Cockpit Radio Enable button is missing');
  assert.doesNotMatch(cockpitEnable, /disabled(?!=")|:disabled/);
  assert.match(cockpitEnable, /:aria-busy=/);
  // The Radio view never disables its Enable button; it marks it busy.
  const enable = radioPanel.match(
    /<UiButton[\s\S]*?\s+id="radio-enable-btn"[^>]*>/,
  )?.[0];
  assert.ok(enable, 'Radio Enable button is missing');
  assert.doesNotMatch(enable, /\sdisabled=/);
  assert.match(enable, /aria-busy=/);
  assert.match(clear, /this\.setClearBusy\(true\)/);
  // The globe actions view marks the clear button busy, never disabled.
  const globeActions = readFileSync(
    new URL('./ui/views/panels/GlobeActions.vue', import.meta.url),
    'utf8',
  );
  const clearButton = globeActions.match(
    /<(?:button|UiButton) id="clear-selected-layers"[^>]*>/,
  )?.[0];
  assert.ok(clearButton, 'Clear selected layers button is missing');
  assert.doesNotMatch(clearButton, /disabled(?!=")|:disabled=/);
  assert.match(clearButton, /:aria-busy=/);
});

test('ATLAS tray headers have one native trigger and expose the toggled state', () => {
  const app = readFileSync(new URL('../public/atlas/app.js', import.meta.url), 'utf8');
  for (const edge of ['edgeLayers', 'edgeUser', 'edgeViews', 'edgeAction']) {
    const header = html.split('id="' + edge + '">')[1]?.split('<div class="tray">')[0];
    assert.ok(header, edge);
    assert.match(header, /^<button class="trigger"[^>]*>[\s\S]*?<\/button>\s*$/);
    assert.equal(header.match(/<button\b/g).length, 1);
  }
  assert.match(app, /classList\.toggle\('open'\);b\.setAttribute\('aria-expanded',o\)/);
});

test('Context reads as one segmented control with legible type and no halo', () => {
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  const clean = (selector) =>
    selector
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\s+/g, ' ')
      .trim();
  const rule = (selector) =>
    rules.find(([, s]) => clean(s) === selector)?.[2] || '';
  const px = (body, prop) =>
    Number(
      body.match(new RegExp(`${prop}:[^;]*?(\\d+(?:\\.\\d+)?)px`))?.[1] || 0,
    );

  assert.match(rule('#global-context-panel .panel-glow'), /display:\s*none/);
  const modes = rule('.global-context-modes');
  assert.match(modes, /border:\s*1px solid/);
  assert.match(modes, /padding:\s*2px/);
  assert.ok(
    px(rule('.context-mode-button'), 'font') >= 10,
    'mode labels must stay at least 10px',
  );
  assert.doesNotMatch(rule('.context-mode-button.active'), /box-shadow/);
  const standby = rule('.context-mode-standby');
  assert.ok(
    px(standby, 'font') >= 10,
    'standby guidance must stay at least 10px',
  );
  assert.doesNotMatch(standby, /dashed/);
  assert.ok(
    px(rule('.global-context-actions .panel-layer-toggle'), 'font-size') >= 10,
  );
  // The shared rail title colour (brighter than --text-secondary) keeps the
  // open Context title legible; no Context-only rule dims it again.
  assert.equal(
    rule(
      ":root:not([data-ui-theme='cyber']) #global-context-panel:not(.collapsed) .panel-title",
    ),
    '',
  );
});
