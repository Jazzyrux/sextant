import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('étape 55 — cours d’eau : relais WFS brut streamé comme les routes, sans plafond de dessin', () => {
  const route = read('scripts/atlas-wfs-zone.mjs');
  assert.match(route, /\[['"]roads['"],\s*['"]waterways['"]\]\.includes\(spec\?\.key\)/);
  assert.doesNotMatch(route, /waterways[^\n]*slicePages/);
  const flux = read('src/layers/franceIgn/wfsFlux.js');
  assert.match(flux, /queryZoneRaw/);
  assert.match(read('public/atlas/wfs-flux.js'), /rawRelay|nextStartIndex/);
});

test('étape 55 — permis : géocodage BAN par lots en département et découpage par pages sans plafond', () => {
  const business = read('src/layers/franceIgn/zoneBusiness.js');
  assert.match(business, /geocodeBanCsvBatch\(/);
  assert.match(business, /permis\|brut\|/);
  assert.match(business, /const chunkPageSize = Number\.isFinite\(sliceDemandee\)/);
  assert.match(business, /chunked,\n\s+startPage: requestedPage,\n\s+nextPage,/);
  const flux = read('public/atlas/zone-flux.js');
  assert.match(flux, /'fr-permis-construire': \{[\s\S]*?cursor: true/);
  assert.doesNotMatch(business, /DEFAULT_MAX_GEOCODE\s*=\s*[0-9]+/);
});

test('étape 55 — bouton simulation : casId objet et cadrage même quand la simulation est bloquée', () => {
  const workspace = read('public/atlas/ai-workspace.js');
  assert.match(workspace, /casId: casLabel/);
  assert.match(workspace, /result\.cas\?\.id/);
  const simulation = read('public/atlas/simulation.js');
  assert.match(simulation, /bboxOf\(result\) \|\| \(Array\.isArray\(result\.parametres\?\.bbox\)/);
  assert.match(simulation, /showOnGlobe\(\);\n\s+return result;/);
  assert.match(simulation, /Zone de la simulation cadrée \(simulation bloquée\)/);
});

test('étape 55 — sources département : repli Géoplateforme IGN quand la découverte générique ne trouve rien', () => {
  const discovery = read('src/layers/franceIgn/zoneDiscovery.js');
  assert.match(discovery, /data\.geopf\.fr\/wfs/);
  assert.match(discovery, /!sources\.length/);
  assert.match(discovery, /data\\\.gouv/);
  const worker = read('scripts/site-worker.mjs');
  assert.match(worker, /resoudreZoneAffichage\(placeName, options\)/);
  assert.match(worker, /atlas_zone_sources/);
});

test('étape 55 — ADS-B : Planedata en repli global et point, en-têtes navigateur, délais bornés', () => {
  const proxy = read('scripts/atlas-live-proxy.mjs');
  assert.match(proxy, /planedata\.io\/api\/states\/all/);
  assert.match(proxy, /Accept-Language/);
  assert.match(proxy, /trySource\('Planedata', PLANEDATA_URL, \(data, at\) => normalizeOpenSky\(data, at, 'Planedata'\)\)/);
  assert.match(proxy, /const kept = plan\.aircraft\.filter/);
  assert.match(proxy, /trySource = async \(source, url, normalize, timeoutMs = 7000\)/);
  assert.equal((proxy.match(/trySource\('Planedata', PLANEDATA_URL/g) || []).length, 2);
});
