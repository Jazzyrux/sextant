import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

// ATLAS uses native glyphs and system fonts. Check every script and stylesheet
// loaded by the page, including dynamically rendered controls in those scripts.
test('the shipped interface renders without a remote icon font or unresolved ligatures', () => {
  assert.match(html, /font(?:-ui)?:[^;}]*system-ui/);
  const paths = [...html.matchAll(/(?:src|href)="(\/atlas\/[^"?]+\.(?:css|js))(?=[?"])/g)]
    .map((match) => match[1]);
  assert.ok(paths.includes('/atlas/app.js'));
  assert.ok(paths.some((path) => path.endsWith('.css')));
  const forbidden = /fonts\.(?:googleapis|gstatic)\.com|material[- ](?:symbols|icons)\b/i;
  assert.doesNotMatch(html, forbidden);
  for (const path of paths) {
    const source = readFileSync(new URL('../public' + path, import.meta.url), 'utf8');
    assert.doesNotMatch(source, forbidden, path);
  }
});

test('the unused Material Icons Round family is not loaded', () => {
  assert.doesNotMatch(html, /Material\+Icons\+Round/);
});
