// Stage the built bundle for Freebuff Sites.
//
// The site is the application: `dist/index.html` at the root, with the chunks,
// Cesium runtime and public/ files it references — the real front end, the one
// with the BI bar, the agent dock, the presets and the views. The layout
// prototype (`dist/shell.html`) keeps its own path `/shell/`, so the design
// work stays reachable without ever standing in front of the product.
//
// The worker answers `/api/*` itself: this hosting is static, and the SPA
// fallback would otherwise hand the application an HTML page where it expects
// JSON. A 503 with an explicit body says "the services are not exposed here"
// instead of failing inside a parser.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { planCatalog } from '../server/billing/plans.js';

const dist = `${process.cwd()}/dist`;
const out = `${dist}/site`;
const site = `${out}/site`;

if (!existsSync(`${dist}/index.html`) || !existsSync(`${dist}/shell.html`)) {
  throw new Error(
    'build first: dist/index.html and dist/shell.html are missing',
  );
}

// The prototype document carries no icon of its own: its tab would ask for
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

// 3. The layout prototype, one level down. Its document and CSS reference
// `/assets/…` absolutely, so it works unchanged from a subdirectory.
await mkdir(`${site}/shell`, { recursive: true });
await writeFile(
  `${site}/shell/index.html`,
  withTabIcon(await readFile(`${dist}/shell.html`, 'utf8')),
);

// 4. The worker: assets first, the API answers that are pure content served
// from the same source the live server reads (`server/billing/plans.js`), and a
// JSON answer for the services this static host cannot reach. The catalogue is
// compiled here, so a price cannot say one thing on the page and another in the
// API.
const PLANS = JSON.stringify({
  plans: planCatalog(),
  currency: 'EUR',
  configured: false,
});

await writeFile(
  `${out}/worker.js`,
  `// Served by Freebuff Sites: static assets, the content API, and an explicit
// answer for the routes that need the live services.
const ROUTES = {
  '/api/billing/plans': ${PLANS},
  '/api/openai/hud-summary/status': { configured: false },
};

const OFFLINE = {
  error: 'offline',
  detail:
    'This static deployment does not expose the Sextant services (StarNet, La Source, hub). Run them locally and open the app from there.',
};

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      const body = ROUTES[pathname.replace(/\\/+$/, '')];
      if (body === undefined) return json(OFFLINE, 503);
      if (request.method !== 'GET')
        return json({ error: 'Method not allowed' }, 405);
      return json(body, 200);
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
  ['shell/index.html', `${site}/shell/index.html`],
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
  `staged app at / · prototype at /shell/ (${refs} refs verified) · ${files} files · ${(bytes / 1e6).toFixed(1)} MB`,
);
