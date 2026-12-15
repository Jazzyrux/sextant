import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { checkEntry } from '../scripts/check-atlas-entry.mjs';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const fixture = (page, code = 'void 0') => path => path === '/' ? page : code;

test('shipping check recognizes ATLAS and rejects old or incomplete pages', async () => {
  assert.ok(await checkEntry(fixture(html)) >= 7);
  await assert.rejects(checkEntry(fixture('<div data-gev-view="business-chat"></div>')), /Missing canvas/);
  await assert.rejects(checkEntry(fixture(html.replace('/atlas/studio.js', '/atlas/retired.js'))), /Missing ATLAS script studio/);
  await assert.rejects(checkEntry(fixture(html, '<!doctype html>')), SyntaxError);
  await assert.rejects(checkEntry(fixture(html, 'const duplicatedBinding=1')), SyntaxError);
});

test('application exports retain the engine without deleted React modules', async () => {
  const manifest = JSON.parse(await readFile(new URL('../scripts/package-boundaries.json', import.meta.url), 'utf8'));
  const paths = new Set(manifest.application.modules);
  assert.ok(![...paths].some(path => path.startsWith('src/front/') && path.endsWith('.tsx')));
  assert.ok(paths.has('src/app/application.js'));
});
