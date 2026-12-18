import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fetchPermisCsvStreamed } from '../src/layers/franceIgn/zoneBusiness.js';
import { resolveCommunes } from '../src/layers/franceIgn/zoneFlux.js';
import { withGeopfApiKey } from '../src/layers/franceIgn/wfsFlux.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('étape 57 — CSV permis lu en flux : le texte complet n’est jamais demandé', async () => {
  const csv = [
    '"COMM";"DEP";"TYPE_DAU";"NUM_DAU"',
    '"57001";"57";"PC";"001"',
    '"57002";"57";"DP";"002"',
  ].join('\n') + '\n';
  let textCalled = false;
  const bytes = new TextEncoder().encode(csv);
  const cuts = [0, 31, 32, 57, 90, bytes.length];
  const body = new ReadableStream({
    start(controller) {
      for (let i = 0; i < cuts.length - 1; i += 1) controller.enqueue(bytes.slice(cuts[i], cuts[i + 1]));
      controller.close();
    },
  });
  const response = {
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'text/csv' }),
    body,
    text() {
      textCalled = true;
      throw new Error('le texte complet ne doit pas être matérialisé');
    },
  };
  const res = await fetchPermisCsvStreamed('https://exemple.test/permis.csv', {
    fetchImpl: async () => response,
    clock: () => Date.now(),
    layer: 'permis',
    provider: 'permis',
    resource: { communeColumn: 'COMM' },
    depColumn: 'DEP',
    strict: true,
  });
  assert.equal(res.ok, true);
  assert.equal(res.parsed, true);
  assert.equal(res.rows.length, 2);
  assert.equal(res.rows[0].COMM, '57001');
  assert.equal(res.rows[1].TYPE_DAU, 'DP');
  assert.equal(textCalled, false);
  assert.ok(res.bytes > 0);
});

test('étape 57 — le code streaming n’appelle pas response.text() pour un CSV valide', () => {
  const business = read('src/layers/franceIgn/zoneBusiness.js');
  const start = business.indexOf('export async function fetchPermisCsvStreamed');
  const end = business.indexOf('function permisRowColumn', start);
  assert.ok(start > 0 && end > start);
  const fn = business.slice(start, end);
  assert.match(fn, /response\.body\.getReader\(\)/);
  assert.match(fn, /reader\.read\(\)/);
  assert.match(fn, /parser\.pushLine\(/);
  const okPath = fn.slice(fn.indexOf('const parser = createPermisCsvLineParser'));
  assert.doesNotMatch(okPath.slice(0, okPath.indexOf('} else {')), /response\.text\(\)/);
  assert.match(business, /bytes \+= value\.byteLength/);
});

test('étape 57 — Géoplateforme 401 : resolveCommunes bascule sur geo.api.gouv.fr', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.includes('data.geopf.fr')) {
      return new Response('{"message":"Unauthorized"}', { status: 401, headers: { 'content-type': 'application/json' } });
    }
    if (u.startsWith('https://geo.api.gouv.fr/communes?lat=')) {
      return new Response(JSON.stringify([{ codeDepartement: '57', codeRegion: '44' }]), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (u.includes('codeRegion=44')) {
      return new Response(JSON.stringify([
        { code: '57001', nom: 'Aboncourt', centre: { coordinates: [6.35, 49.25] }, codeDepartement: '57' },
        { code: '57999', nom: 'Hors zone', centre: { coordinates: [4.0, 45.0] }, codeDepartement: '57' },
      ]), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const resolved = await resolveCommunes({
    bbox: [5.9182, 48.5686, 7.5961, 49.504],
    fetchImpl,
    clock: () => 1_700_000_000_000,
    maxCommunes: 100,
  });
  assert.equal(resolved.discovery.provider, 'geo.api.gouv.fr');
  assert.equal(resolved.discovery.fallbackWfs, true);
  assert.deepEqual(resolved.discovery.departments, ['57']);
  assert.equal(resolved.communes.length, 1);
  assert.equal(resolved.communes[0].code, '57001');
  assert.equal(resolved.communes[0].department, '57');
  assert.ok(calls.some((u) => u.includes('data.geopf.fr')));
  assert.ok(calls.some((u) => u.includes('geo.api.gouv.fr/communes?lat=')));
});

test('étape 57 — clé Géoplateforme optionnelle en en-tête X-Key, jamais dans l’URL', async () => {
  const seen = [];
  const base = async (url, init) => {
    seen.push({ url: String(url), headers: init?.headers });
    return new Response('{}', { status: 200 });
  };
  const wrapped = withGeopfApiKey(base, 'cle-test');
  await wrapped('https://data.geopf.fr/wfs/ows?SERVICE=WFS', { headers: { Accept: 'application/xml' } });
  await wrapped('https://geo.api.gouv.fr/communes?lat=49&lon=6', { headers: { Accept: 'application/json' } });
  const geopfHeaders = new Headers(seen[0].headers);
  assert.equal(geopfHeaders.get('X-Key'), 'cle-test');
  assert.equal(geopfHeaders.get('Accept'), 'application/xml');
  assert.equal(String(seen[0].url).includes('cle-test'), false);
  const geoHeaders = new Headers(seen[1].headers);
  assert.equal(geoHeaders.get('X-Key'), null);
  assert.equal(withGeopfApiKey(base, ''), base);
  const zoneRoute = read('scripts/atlas-zone-flux.mjs');
  assert.match(zoneRoute, /withGeopfApiKey\(baseFetch, options\.geopfApiKey \?\? env\?\.GEOPF_API_KEY\)/);
  assert.match(read('scripts/atlas-wfs-zone.mjs'), /env\?\.GEOPF_API_KEY/);
  assert.match(read('scripts/atlas-simulation.mjs'), /env\?\.GEOPF_API_KEY/);
});
