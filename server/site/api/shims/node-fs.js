// `node:fs` for the published Worker, where there is no filesystem.
//
// The only reads in the `/api` graph are the two Natural Earth packs the News
// outlines need. They are source files, so they travel inside the bundle; a
// path that is not one of them still fails as a missing file, which is what a
// caller of `readFileSync` expects.
import countries from '../../../../src/data/local_data/natural_earth/countries.json';
import disputed from '../../../../src/data/local_data/natural_earth/disputed_areas.json';

function packOf(target) {
  const name = String(target);
  if (name.includes('disputed_areas.json')) return disputed;
  if (name.includes('countries.json')) return countries;
  return null;
}

export function readFileSync(target, encoding) {
  const pack = packOf(target);
  if (!pack) {
    const failure = new Error(`ENOENT: no such file or directory, '${target}'`);
    failure.code = 'ENOENT';
    throw failure;
  }
  return encoding ? JSON.stringify(pack) : Buffer.from(JSON.stringify(pack));
}

export function existsSync(target) {
  return packOf(target) !== null;
}

export default { readFileSync, existsSync };
