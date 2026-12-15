import { renderApplicationHtml } from './testSupport/applicationHtml.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = await renderApplicationHtml('<div class="gev-view" data-gev-view="display-controls"></div><div class="gev-view" data-gev-view="welcome"></div>');
const parameters = readFileSync(new URL('./ui/styleParameters.js', import.meta.url), 'utf8');

// Focused markup guards; actual computed names are checked in Chromium.
// Native labels and hidden inputs must not be treated as missing aria-labels.
test('Display sliders have descriptive explicit names', () => {
  for (const [id, name] of [
    ['scope-feather-slider', 'Scope edge feather'],
    ['bloom-intensity-slider', 'Bloom intensity'],
    ['sharpen-intensity-slider', 'Sharpen intensity'],
  ]) {
    const input = html.match(new RegExp(`<input\\b[^>]*\\bid="${id}"[^>]*>`))?.[0];
    assert.ok(input, `${id} exists`);
    assert.ok(input.includes(`aria-label="${name}"`), `${id} has its descriptive name`);
  }
});

test('the first-run checkbox keeps its native visible label', () => {
  // The span may carry a data-i18n extraction attribute; the native wrapping
  // label contract is what this guards.
  assert.match(html, /<label\b[^>]*class="first-run-suppress"[^>]*>\s*<input type="checkbox" data-first-run-suppress\s*\/?>\s*<span\b[^>]*>Don't show this again<\/span>\s*<\/label>/);
});

test('generated style sliders use the visible parameter label as their name', () => {
  assert.match(parameters, /label:\s*t\(metadata\.label\),/);
  assert.match(parameters, /h\('span', \{ class: 'param-label' \}, row\.label\)/);
  assert.match(parameters, /'aria-label': row\.label,/);
});

test('ATLAS search and timeline have explicit names', () => {
  const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(page, /<input id="search"[^>]*aria-label="Recherche globale"/);
  assert.match(page, /<input id="time"[^>]*aria-label="Mois de référence"[^>]*type="range"/);
});
