import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const shell = source.split(/<script\b/i, 1)[0];

test('ATLAS provides one scene and all interactive hosts before boot', () => {
  const ids = [...shell.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of [
    'scene', 'earth', 'overlay', 'layers', 'savedList', 'lenses', 'search',
    'results', 'time', 'countLabel', 'cards', 'panels', 'tooltip', 'toast',
  ]) assert.ok(ids.includes(id), 'missing ATLAS host ' + id);
  assert.match(shell, /<main id="scene">\s*<canvas id="earth"><\/canvas>\s*<canvas id="overlay"[^>]*aria-label="[^"]+"/);
  assert.match(shell, /<input id="search"[^>]*aria-label="[^"]+"/);
  assert.doesNotMatch(source, /data-gev-view|\/src\/main\.js/);
});

test('a loading message precedes the single ATLAS bootstrap and its dependencies', () => {
  assert.match(shell, /id="countLabel">Chargement de la scène…</);
  const scripts = [...source.matchAll(/<script\b[^>]*\bsrc="([^"?]+)/g)].map((m) => m[1]);
  assert.equal(new Set(scripts).size, scripts.length);
  const boot = scripts.indexOf('/atlas/app.js');
  assert.ok(boot >= 0);
  for (const dependency of ['/atlas/data.js', '/atlas/cartography-renderer.js']) {
    assert.ok(scripts.includes(dependency) && scripts.indexOf(dependency) < boot, dependency);
  }
  assert.ok(scripts.indexOf('/atlas/studio.js') > boot);
});
