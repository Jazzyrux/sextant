import assert from 'node:assert/strict';
import test from 'node:test';
import { inflateRaw } from './node-zlib.js';

const deflate = async (text) =>
  new Uint8Array(
    await new Response(
      new Blob([new TextEncoder().encode(text)])
        .stream()
        .pipeThrough(new CompressionStream('deflate-raw')),
    ).arrayBuffer(),
  );

const inflate = (bytes, options) =>
  new Promise((resolve, reject) => {
    const callback = (failure, value) =>
      failure ? reject(failure) : resolve(value);
    if (options === undefined) inflateRaw(bytes, callback);
    else inflateRaw(bytes, options, callback);
  });

test('inflateRaw inflates a real raw-deflate body', async () => {
  const text = 'a,b,c\n1,2,3\n'.repeat(200);
  const out = await inflate(await deflate(text));
  assert.equal(new TextDecoder().decode(out), text);
});

test("inflateRaw accepts Node's (buffer, options, callback) form", async () => {
  // The news reader calls it with `maxOutputLength`; a shim that took that
  // object as the callback settled nothing and the whole section hung.
  const text = 'gdelt row\n'.repeat(50);
  const out = await inflate(await deflate(text), {
    maxOutputLength: 10 * 1024 * 1024,
  });
  assert.equal(new TextDecoder().decode(out), text);
});

test('inflateRaw refuses a body past maxOutputLength', async () => {
  const body = await deflate('x'.repeat(4096));
  await assert.rejects(() => inflate(body, { maxOutputLength: 64 }));
});
