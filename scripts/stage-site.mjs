// Stage the built bundle for Freebuff Sites.
//
// The refonte is the site: `dist/shell.html` is served at the root, with the
// chunks, Cesium runtime and public/ files it references. The application it
// replaces (`dist/index.html`) keeps its own path `/app/`, so the old front end
// stays reachable — to compare, or to fall back — without ever standing in
// front of the redesign on the public URL.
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

// The shell document carries no icon of its own: the tab would ask for
// `/favicon.ico` and get a 404. One inline SVG keeps the promise.
function withTabIcon(html) {
  const icon = `<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#0a0a0a"/><circle cx="16" cy="16" r="9" fill="none" stroke="#e5e5e5" stroke-width="1.6"/><circle cx="16" cy="16" r="2.4" fill="#e5e5e5"/></svg>',
  )}">`;
  return html.replace(
    /<meta charset="UTF-8" \/>/,
    `<meta charset="UTF-8" />\n    ${icon}`,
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

// 3. Two documents, one set of assets: both reference `/assets/…` absolutely,
// so they can live at different depths. The refonte takes the root — it is the
// front end this work delivered — and the application it replaces sits at
// `/app/`, reachable but never in front of the redesign.
await writeFile(
  `${site}/index.html`,
  withTabIcon(await readFile(`${dist}/shell.html`, 'utf8')),
);
await mkdir(`${site}/app`, { recursive: true });
await cp(`${dist}/index.html`, `${site}/app/index.html`);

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

// 5. A receipt: every document reference must exist, or the deployment serves a
// page whose first module is a 404.
const DOCUMENTS = [
  ['index.html', `${site}/index.html`],
  ['app/index.html', `${site}/app/index.html`],
];
let refs = 0;
for (const [label, document] of DOCUMENTS) {
  const html = await readFile(document, 'utf8');
  const found = [...html.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g)].map(
    (m) => m[1],
  );
  refs += found.length;
  const missing = found.filter((ref) => !existsSync(`${site}${ref}`));
  if (missing.length)
    throw new Error(`${label} references missing files: ${missing.join(', ')}`);
}

const { execSync } = await import('node:child_process');
const files = Number(
  execSync(`find ${site} -type f | wc -l`).toString().trim(),
);
const bytes = Number(execSync(`du -sb ${site} | cut -f1`).toString().trim());
console.log(
  `staged refonte at / · app at /app/ (${refs} refs verified) · ${files} files · ${(bytes / 1e6).toFixed(1)} MB`,
);
