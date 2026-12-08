// `node:zlib` for the published Worker.
//
// GDELT exports are raw-deflate archives; Workerd ships `DecompressionStream`
// with the `deflate-raw` format, so `inflateRaw` keeps its callback contract
// and performs the real decompression — no stub, no empty table.
export function inflateRaw(input, callback) {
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
    new Response(stream)
      .arrayBuffer()
      .then((buffer) => done(null, new Uint8Array(buffer)), done);
  } catch (failure) {
    done(failure);
  }
}

export default { inflateRaw };
