// Stage the built bundle for Freebuff Sites.
//
// The site is the application: `dist/index.html` is served at the root, with
// the chunks, Cesium runtime and public/ files it references. The shell that
// the layout work produced keeps its own path (`/shell/`), so both documents
// stay reachable from one deployment and neither shadows the other.
//
// The worker answers `/api/*` itself: this hosting is static, and the SPA
// fallback would otherwise hand the application an HTML page where it expects
// JSON. A 503 with an explicit body says "the services are not exposed here"
// instead of failing inside a parser.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const dist = `${process.cwd()}/dist`;
const out = `${dist}/site`;
const site = `${out}/site`;

if (!existsSync(`${dist}/index.html`) || !existsSync(`${dist}/shell.html`)) {
  throw new Error(
    'build first: dist/index.html and dist/shell.html are missing',
  );
}

await rm(out, { recursive: true, force: true });
await mkdir(site, { recursive: true });

// 1. Everything the application loads: its modules, the Cesium runtime, the
// icons, the 3D models and the event fixtures.
for (const dir of ['assets', 'cesium', 'events', 'icons', 'models']) {
  await cp(`${dist}/${dir}`, `${site}/${dir}`, { recursive: true });
}

// 2. The files public/ emits at the root. They are referenced as `/name`, so
// they have to sit next to the document that asks for them.
const ROOT_FILES = [
  'index.html',
  'logo.svg',
  'location.svg',
  'mic.svg',
  'pin.svg',
  'visual-presets.svg',
  'manifest.webmanifest',
  'business-snapshot.json',
  'quebec-cameras.json',
];
for (const name of ROOT_FILES) {
  if (!existsSync(`${dist}/${name}`)) continue;
  await cp(`${dist}/${name}`, `${site}/${name}`);
}

// 3. The shell, one level down. Its document and CSS reference `/assets/…`
// absolutely, so it works unchanged from a subdirectory.
await mkdir(`${site}/shell`, { recursive: true });
await cp(`${dist}/shell.html`, `${site}/shell/index.html`);

// 4. The worker: assets first, and a JSON answer where the static host has no
// service to proxy to.
await writeFile(
  `${out}/worker.js`,
  `// Served by Freebuff Sites: static assets, plus an explicit answer for the
// API routes this hosting cannot provide.
const OFFLINE = {
  error: 'offline',
  detail:
    'This static deployment does not expose the Sextant services (StarNet, La Source, hub). Run them locally and open the app from there.',
};

export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      return new Response(JSON.stringify(OFFLINE), {
        status: 503,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
        },
      });
    }
    return env.ASSETS.fetch(request);
  },
};
`,
);

await writeFile(
  `${out}/manifest.json`,
  `${JSON.stringify(
    {
      entrypoint: 'worker.js',
      compatibilityDate: '2026-11-01',
      modules: [{ name: 'worker.js', type: 'esm', path: './worker.js' }],
      assetsDirectory: './site',
      spa: true,
    },
    null,
    2,
  )}\n`,
);

// 5. A receipt: the document references must exist, or the deployment serves a
// page whose first module is a 404.
const html = await readFile(`${dist}/index.html`, 'utf8');
const refs = [...html.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g)].map(
  (m) => m[1],
);
const missing = refs.filter((ref) => !existsSync(`${site}${ref}`));
if (missing.length)
  throw new Error(`index.html references missing files: ${missing.join(', ')}`);

const { execSync } = await import('node:child_process');
const files = Number(
  execSync(`find ${site} -type f | wc -l`).toString().trim(),
);
const bytes = Number(execSync(`du -sb ${site} | cut -f1`).toString().trim());
console.log(
  `staged app at / (${refs.length} refs verified) · shell at /shell/ · ${files} files · ${(bytes / 1e6).toFixed(1)} MB`,
);
