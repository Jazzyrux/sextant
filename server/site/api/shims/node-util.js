// `node:util` for the published Worker: only `promisify` is used, over the
// callback-style decompression below.
export function promisify(fn) {
  return (...args) =>
    new Promise((resolve, reject) => {
      fn(...args, (failure, value) =>
        failure ? reject(failure) : resolve(value),
      );
    });
}

export default { promisify };
