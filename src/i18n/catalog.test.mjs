import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  checkCatalog,
  extractMessages,
  findUnmarked,
  markedTemplate,
  readCatalog,
  shippedLocales,
  unmarkedMarkup,
  unmarkedScript,
} from '../../scripts/i18n.mjs';
import { LOCALES } from './locale.js';
import { unreviewedMarkup } from '../../scripts/i18n/extract.mjs';

const messages = extractMessages();

test('every catalog file is a shipped locale and every non-English locale has a catalog', () => {
  assert.deepEqual(
    shippedLocales().sort(),
    LOCALES.filter((locale) => locale !== 'en').sort(),
  );
});

// The source text is the key, so a key with no entry in a locale is not a
// failure: t() shows the source text and the page reads as written, in the
// language the code was written in. What would break the page is a broken
// entry — one with nothing to show, placeholders that no longer match, a
// plural set that misses one of the locale's categories, or an English text
// left in place by mistake. Those stay hard failures, and so does a catalog
// that is not a shipped locale (above).
//
// `npm run i18n` still reports both counts; only translations a human decides
// to write land in the catalogs, and `npm run i18n -- --prune` drops entries
// whose text the code no longer produces (feed and register names are composed
// at runtime, so a catalog entry for one is kept, not pruned).
for (const locale of shippedLocales()) {
  test(`${locale} catalog has no broken entry (npm run i18n)`, () => {
    const { errors } = checkCatalog(locale, readCatalog(locale), messages);
    assert.deepEqual(errors, []);
  });
}

test('an untranslated key shows its source text, never the lookup key', async () => {
  const { setLocale, t } = await import('./index.js');
  const { default: overrides } = await import('./overrides.json', {
    with: { type: 'json' },
  });
  const catalog = readCatalog('ru');
  // A key the override file carries is translated by the application, so the
  // fallback case is a key neither the catalog nor the overrides hold.
  const untranslated = checkCatalog('ru', catalog, messages).missing.find(
    (text) =>
      !text.includes('|') &&
      !Object.hasOwn(catalog, text) &&
      !Object.hasOwn(overrides.ru ?? {}, text),
  );
  assert.ok(untranslated, 'expected at least one key ru has no entry for');
  try {
    assert.equal(setLocale('ru'), 'ru');
    assert.equal(t(untranslated), untranslated);
  } finally {
    setLocale('en');
  }
});

test('every UI string is marked for translation or kept on purpose (npm run i18n)', () => {
  assert.deepEqual(
    findUnmarked().map(({ where, text }) => `${where}  ${text}`),
    [],
  );
});

test('checkCatalog reports missing, stale, placeholder and plural problems', () => {
  const fixture = new Map([
    ['Saved {name}', { plural: false }],
    ['{count} keys', { plural: true, one: '{count} key' }],
    ['Untranslated', { plural: false }],
  ]);
  const result = checkCatalog(
    'ru',
    {
      'Saved {name}': 'Сохранено {nmae}',
      '{count} keys': {
        one: '{count} ключ',
        few: '{count} ключа',
        many: '{count} ключей',
      },
      Removed: 'Удалено',
    },
    fixture,
  );
  assert.deepEqual(result.missing, ['Untranslated']);
  assert.deepEqual(result.stale, ['Removed']);
  assert.equal(result.errors.length, 2);
});

test('checkCatalog reports a translation left in English unless it is allowed', () => {
  const fixture = new Map([
    ['Bloom', { plural: false }],
    ['HDG', { plural: false }],
    ['voice|READY', { plural: false }],
    ['{state} · {source}', { plural: false }],
  ]);
  const catalog = {
    Bloom: 'Bloom',
    HDG: 'HDG',
    'voice|READY': 'READY',
    '{state} · {source}': '{state} · {source}',
  };
  const errors = (allowed) =>
    checkCatalog('es', catalog, fixture, new Set(allowed)).errors;
  assert.deepEqual(
    errors([]).map((error) => error.split(' is still English')[0]),
    ['"Bloom"', '"HDG"', '"voice|READY"'],
  );
  assert.deepEqual(errors(['Bloom', 'HDG', 'voice|READY']), []);
});

test('unmarkedMarkup finds text and attributes without data-i18n*', () => {
  const texts = (html) => unmarkedMarkup('f.html', html).map((f) => f.text);
  assert.deepEqual(texts('<span>Close</span>'), ['Close']);
  assert.deepEqual(texts('<span data-i18n>Close</span>'), []);
  assert.deepEqual(texts('<button title="Pin it">x</button>'), [
    'title="Pin it"',
  ]);
  assert.deepEqual(
    texts('<button title="Pin it" data-i18n-title>x</button>'),
    [],
  );
  assert.deepEqual(
    texts('<select translate="no"><option>0.9 dB</option></select>'),
    [],
  );
  assert.deepEqual(texts('<b data-i18n-runtime><i>OFF</i></b>'), []);
  assert.deepEqual(
    texts('<span class="material-symbols-outlined">public</span>'),
    [],
  );
  assert.deepEqual(texts('<!-- Note --><span>— 42 —</span>'), []);
});

test('markedTemplate rejects data-i18n* attributes in a Vue template', () => {
  const view = [
    '<script setup>',
    "const note = 'data-i18n';",
    '</script>',
    '<template>',
    '  <!-- no data-i18n here -->',
    '  <span data-i18n>Normal</span>',
    '  <b title="Explains data-i18n" data-i18n-title>{{ t(\'Go\') }}</b>',
    '  <i :data-i18n="true" />',
    '</template>',
  ].join('\n');
  assert.deepEqual(markedTemplate('View.vue', view), [
    { where: 'View.vue:6', text: 'data-i18n: use t() in a Vue template' },
    { where: 'View.vue:7', text: 'data-i18n-title: use t() in a Vue template' },
    { where: 'View.vue:8', text: 'data-i18n: use t() in a Vue template' },
  ]);
  assert.deepEqual(
    markedTemplate(
      'View.vue',
      '<template><b :title="t(\'Pin\')">x</b></template>',
    ),
    [],
  );
});

test('unmarkedScript finds literals that reach the page without t/tn/msg', () => {
  const texts = (js) => unmarkedScript('f.js', js).map((f) => f.text);
  assert.deepEqual(texts("el.textContent = 'Saved';"), ['Saved']);
  assert.deepEqual(texts("el.textContent = t('Saved');"), []);
  assert.deepEqual(texts("el.textContent = on ? 'On air' : 'Off air';"), [
    'On air',
    'Off air',
  ]);
  assert.deepEqual(texts("el.setAttribute('aria-label', `Open ${name}`);"), [
    'Open',
  ]);
  assert.deepEqual(
    texts("const row = { label: msg('Wind'), id: 'wind' };"),
    [],
  );
  assert.deepEqual(texts("const row = { label: 'Wind' };"), ['Wind']);
  assert.deepEqual(texts("el.textContent = labelFor('flights');"), []);
  assert.deepEqual(texts("el.className = 'is-active';"), []);
  assert.deepEqual(texts("el.title = mode === 'Auto mode' ? a : b;"), []);
  assert.deepEqual(texts("// el.textContent = 'Old copy';"), []);
  assert.deepEqual(
    texts("// i18n-ignore: product name\nel.textContent = 'OpenSky';"),
    [],
  );
});

test('unmarkedScript sees toasts behind optional calls and private helpers', () => {
  const texts = (js) => unmarkedScript('f.js', js).map((f) => f.text);
  assert.deepEqual(texts("showToast?.('North up');"), ['North up']);
  assert.deepEqual(texts("this._showToast('Search failed');"), [
    'Search failed',
  ]);
  assert.deepEqual(texts("this.showToast('Link copied');"), ['Link copied']);
  assert.deepEqual(texts("this.actions.showToast?.('Tilted view');"), [
    'Tilted view',
  ]);
  assert.deepEqual(texts("showToast?.(t('North up'));"), []);
  assert.deepEqual(texts("this._showToast(t('Search failed'));"), []);
});

test('unmarkedScript sees status text assigned to layer errors and labels', () => {
  const texts = (js) => unmarkedScript('f.js', js).map((f) => f.text);
  assert.deepEqual(texts("layerState._error = 'live feed unavailable';"), [
    'live feed unavailable',
  ]);
  assert.deepEqual(
    texts("this._error = err?.message || 'TeleGeography load failed';"),
    ['TeleGeography load failed'],
  );
  assert.deepEqual(texts("_error = 'Route request failed';"), [
    'Route request failed',
  ]);
  assert.deepEqual(texts("error ??= 'Feed closed';"), ['Feed closed']);
  assert.deepEqual(texts('stats.error = `${name} fetch error`;'), [
    'fetch error',
  ]);
  assert.deepEqual(texts("loadingLabel = 'loading coverage...';"), [
    'loading coverage...',
  ]);
  assert.deepEqual(texts("state._loadingLabel = 'Loading cables';"), [
    'Loading cables',
  ]);
  assert.deepEqual(texts("stats.statusMessage = 'Add a key in Settings';"), [
    'Add a key in Settings',
  ]);
  assert.deepEqual(texts("this.status = 'Scene not saved';"), [
    'Scene not saved',
  ]);
  assert.deepEqual(
    texts("layerState._error = msg('live feed unavailable');"),
    [],
  );
  assert.deepEqual(texts("stats.error = t('GBFS fetch error');"), []);
  // Machine values, comparisons and local scratch variables are not UI text.
  assert.deepEqual(texts("status = 'missing-key';"), []);
  assert.deepEqual(texts("if (error === 'Feed closed') stop();"), []);
  assert.deepEqual(texts("const error = log() || 'Unknown shader error';"), []);
  assert.deepEqual(texts('stats.error = new Error(`HTTP ${code}`);'), []);
});

test('unmarkedScript sees human-readable status, loadingLabel and statusMessage fields', () => {
  const texts = (js) => unmarkedScript('f.js', js).map((f) => f.text);
  assert.deepEqual(
    texts("return { status: 'Scene not saved — storage unavailable' };"),
    ['Scene not saved — storage unavailable'],
  );
  assert.deepEqual(
    texts("return { status: ok ? 'Ready' : 'Source unavailable' };"),
    ['Ready', 'Source unavailable'],
  );
  assert.deepEqual(texts("return { loadingLabel: 'Loading feeds' };"), [
    'Loading feeds',
  ]);
  assert.deepEqual(texts("return { statusMessage: 'connect a receiver' };"), [
    'connect a receiver',
  ]);
  assert.deepEqual(texts("return { status: 'streaming', code: 'ok' };"), []);
  assert.deepEqual(texts("return { status: 'auth-failed' };"), []);
  assert.deepEqual(texts("return { status: msg('Source unavailable') };"), []);
});

// The Layers panel shows `stats.error || stats.lastError`, so a
// lastError is status text like error.
test('unmarkedScript sees status text assigned to lastError', () => {
  const texts = (js) => unmarkedScript('f.js', js).map((f) => f.text);
  assert.deepEqual(
    texts(
      "state.coverage.lastError = error?.message || 'Coverage tile failed';",
    ),
    ['Coverage tile failed'],
  );
  assert.deepEqual(texts("layerState._lastError = 'CelesTrak unreachable';"), [
    'CelesTrak unreachable',
  ]);
  assert.deepEqual(
    texts(
      "state.coverage.lastError = error?.message || msg('Coverage tile failed');",
    ),
    [],
  );
  assert.deepEqual(texts('this._lastError = message;'), []);
});

test('unmarkedScript skips default values and ternary branches, not later assignments', () => {
  const texts = (js) => unmarkedScript('f.js', js).map((f) => f.text);
  // A default value in a parameter list or destructuring is a local's.
  assert.deepEqual(texts("function f(error = 'Feed went away') {}"), []);
  assert.deepEqual(texts("const f = (status = 'Not ready', x) => x;"), []);
  assert.deepEqual(
    texts("function f(\n  status = 'Not ready',\n  x,\n) {}"),
    [],
  );
  assert.deepEqual(texts("const { status = 'Ready now' } = options;"), []);
  assert.deepEqual(
    texts("const {\n  error = 'No data yet',\n} = options;"),
    [],
  );
  assert.deepEqual(
    texts("for (const [id, status = 'Waiting'] of rows) {}"),
    [],
  );
  // A name right after `?` is a ternary branch, not a `status:` property.
  assert.deepEqual(texts("const s = ok ? status : 'Source unavailable';"), []);
  assert.deepEqual(texts("const s = ok\n  ? title\n  : 'Untitled view';"), []);
  // …while the property itself still is.
  assert.deepEqual(texts("return { title: x ? title : 'Untitled view' };"), [
    'Untitled view',
  ]);
  // A later assignment is checked even when the name is a declared local:
  // a layer keeps its status in `let error` (wind, AIS watchdog) and builds
  // `loadingLabel` in a `let` before returning it (FIRMS).
  assert.deepEqual(
    texts(
      "function f() {\n  let error = null;\n  if (x) error = 'Feed closed';\n}",
    ),
    ['Feed closed'],
  );
  assert.deepEqual(
    texts(
      "let loadingLabel = '';\nif (x) {\n  loadingLabel = 'KEY REQUIRED';\n}",
    ),
    ['KEY REQUIRED'],
  );
  assert.deepEqual(texts("let a = 1,\n  error = 'Feed closed';"), [
    'Feed closed',
  ]);
});

test('ATLAS French copy is approved only in its own document and language', () => {
  const shell = '<html lang="fr"><body><button>Explorer</button></body></html>';
  assert.deepEqual(unreviewedMarkup('index.html', shell), []);
  assert.ok(unreviewedMarkup('index.html', shell.replace('"fr"', '"en"')).length);
  assert.ok(unreviewedMarkup('src/ui/views/Other.vue', shell).length);
  const changed = shell.replace('</body>', '<button title="New label">Explorer</button></body>');
  assert.deepEqual(
    unreviewedMarkup('index.html', changed).map(({ text }) => text),
    ['title="New label"', 'Explorer'],
  );
  const link = '<a href="/">Ouvrir le globe ATLAS</a>';
  assert.deepEqual(unreviewedMarkup('src/ui/views/SceneChromeView.vue', link), []);
  assert.equal(unreviewedMarkup('src/ui/views/ContextView.vue', link).length, 1);
});
