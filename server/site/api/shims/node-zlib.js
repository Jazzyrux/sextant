// `node:zlib` for the published Worker.
//
// GDELT exports are raw-deflate archives; Workerd ships `DecompressionStream`
// with the `deflate-raw` format, so `inflateRaw` keeps its callback contract
// and performs the real decompression — no stub, no empty table.
//
// Node's `inflateRaw` takes `(buffer, callback)` or `(buffer, options,
// callback)`; the news reader uses the second form with `maxOutputLength`.
// Ignoring that middle argument made the callback an object, so the promise
// never settled and the whole News section hung.
export function inflateRaw(input, options, callback) {
  if (typeof options === 'function') {
    callback = options;
    options = {};
  }
  const limit = Number(options?.maxOutputLength) || Infinity;
  const bytes =
    input instanceof Uint8Array ? input : new Uint8Array(input ?? []);
  let settled = false;
  const done = (failure, value) => {
    if (settled) return;
    settled = true;
    callback(failure, value);
  };
  try {
    const stream = new Blob([bytes])
      .stream()
      .pipeThrough(new DecompressionStream('deflate-raw'));
    new Response(stream).arrayBuffer().then((buffer) => {
      if (buffer.byteLength > limit) {
        const failure = new Error('inflated body over maxOutputLength');
        failure.code = 'ERR_BUFFER_TOO_LARGE';
        done(failure);
        return;
      }
      done(null, new Uint8Array(buffer));
    }, done);
  } catch (failure) {
    done(failure);
  }
}

export default { inflateRaw };
