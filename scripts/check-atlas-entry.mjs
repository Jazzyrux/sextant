import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { Script } from 'node:vm';

const required = ['app', 'live-layers', 'live-catalogue', 'live-datasets', 'directory', 'studio', 'coordination'];
export async function checkEntry(read) {
  const html = await read('/');
  for (const id of ['earth', 'overlay']) {
    assert.match(html, new RegExp('<canvas\\b[^>]*\\bid=["\\\']' + id + '["\\\']'), 'Missing canvas ' + id);
  }
  const files = [...html.matchAll(/<script\b[^>]*\bsrc=["'](\/atlas\/[\w.-]+\.js(?:\?[^"']*)?)["']/g)].map(m => m[1]);
  const names = files.map(file => file.split('?')[0]);
  assert.equal(new Set(names).size, names.length, 'Duplicate ATLAS script');
  for (const name of required) assert.ok(names.includes('/atlas/' + name + '.js'), 'Missing ATLAS script ' + name);
  const code = [];
  for (const file of files) {
    const source = await read(file);
    assert.ok(source.trim(), 'Empty script ' + file);
    new Script(source, { filename: file });
    code.push(source);
  }
  new Script(code.join('\n;\n'), { filename: 'ATLAS shared page scope' });
  return files.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const origin = process.argv[2];
  const count = await checkEntry(async path => {
    if (!origin) return readFile(path === '/' ? 'index.html' : 'public' + path.split('?')[0], 'utf8');
    const response = await fetch(new URL(path, origin), { signal: AbortSignal.timeout(15000), redirect: 'error' });
    assert.equal(response.status, 200, path);
    if (path !== '/') assert.match(response.headers.get('content-type') || '', /javascript/i, path);
    return response.text();
  });
  console.log('ATLAS root and ' + count + ' browser scripts checked');
}
