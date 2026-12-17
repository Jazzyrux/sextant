import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import test from 'node:test';

const LAYERS = 'public/data/layers';
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const PROOF_FIELDS = ['kind', 'url', 'excerpt', 'source', 'location', 'precision', 'path'];

test('étape 8 — france-georisques : manifeste restauré, 13 morceaux complets et fermés', () => {
  const manifest = readJson(`${LAYERS}/france-georisques.parts.json`);
  assert.equal(manifest.ok, true);
  assert.equal(manifest.id, 'france-georisques');
  assert.equal(manifest.count, 116206);
  assert.equal(manifest.parts.length, 13);
  assert.equal(manifest.totalBytes, 255228297);
  assert.equal(manifest.maxPartBytes, Math.max(...manifest.parts.map((p) => p.bytes)));
  assert.equal(manifest.parts.reduce((sum, p) => sum + p.objects, 0), 116206);
  assert.equal(manifest.parts.reduce((sum, p) => sum + p.bytes, 0), 255228297);
  const header = manifest.header;
  assert.equal(header.count, 116206);
  assert.equal(header.layers.length, 9);
  assert.equal(header.layers.reduce((sum, l) => sum + l.read, 0), 380033);
  assert.equal(header.layers.reduce((sum, l) => sum + l.objets, 0), 116206);
  assert.equal(header.byRisk.naturel + header.byRisk.technologique, 116206);
  assert.match(header.sourceUrl, /georisques\.gouv\.fr/);
  let objects = 0;
  let rings = 0;
  let vertices = 0;
  for (const part of manifest.parts) {
    const buf = fs.readFileSync(`${LAYERS}/${part.file}`);
    assert.equal(buf.byteLength, part.bytes, `${part.file} octets`);
    assert.equal(sha256(buf), part.sha256, `${part.file} sha256`);
    const payload = JSON.parse(buf.toString('utf8'));
    assert.equal(payload.features.length, part.objects, `${part.file} objets`);
    for (const feature of payload.features) {
      assert.equal(feature.geometry, 'polygon', `${part.file} géométrie`);
      assert.ok(Array.isArray(feature.parts) && feature.parts.length > 0, `${part.file} anneaux`);
      for (const ring of feature.parts) {
        assert.ok(Array.isArray(ring) && ring.length >= 4, `${part.file} anneau court`);
        assert.deepEqual(ring[0], ring.at(-1), `${part.file} anneau non fermé`);
        vertices += ring.length;
      }
      rings += feature.parts.length;
      objects += 1;
    }
  }
  assert.equal(objects, 116206);
  assert.equal(rings, 123676);
  assert.equal(vertices, 11516755);
});

test('étape 8 — france-rail et trajets : lignes françaises complètes, sourceUrl et preuves', () => {
  const rail = readJson(`${LAYERS}/france-rail.parts.json`);
  assert.match(rail.header.sourceUrl, /typeNames=BDTOPO_V3:troncon_de_voie_ferree$/);
  assert.doesNotMatch(rail.header.sourceUrl, /cours_d_eau/);
  assert.equal(rail.count, 104400);
  assert.equal(rail.parts.reduce((sum, p) => sum + p.objects, 0), 104400);
  assert.equal(rail.parts.reduce((sum, p) => sum + p.bytes, 0), rail.totalBytes);
  let railObjects = 0;
  for (const part of rail.parts) {
    const buf = fs.readFileSync(`${LAYERS}/${part.file}`);
    assert.equal(buf.byteLength, part.bytes);
    assert.equal(sha256(buf), part.sha256);
    const payload = JSON.parse(buf.toString('utf8'));
    assert.equal(payload.features.length, part.objects);
    for (const feature of payload.features) {
      assert.equal(feature.geometry, 'line');
      assert.ok(Array.isArray(feature.parts) && feature.parts.length > 0);
      const sum = feature.parts.reduce((n, p) => {
        assert.ok(Array.isArray(p) && p.length >= 2, `${feature.id} tronçon court`);
        assert.ok(Number.isFinite(p[0][0]) && Number.isFinite(p[0][1]));
        assert.ok(Number.isFinite(p.at(-1)[0]) && Number.isFinite(p.at(-1)[1]));
        return n + p.length;
      }, 0);
      assert.equal(sum, feature.vertices, `${feature.id} sommets`);
      railObjects += 1;
    }
  }
  assert.equal(railObjects, 104400);

  const trajets = readJson(`${LAYERS}/trajets.parts.json`);
  assert.equal(trajets.parts.reduce((sum, p) => sum + p.objects, 0), trajets.count);
  assert.equal(trajets.parts.reduce((sum, p) => sum + p.bytes, 0), trajets.totalBytes);
  assert.equal(trajets.header.meta['Aéroports complétés'], '4');
  assert.equal(trajets.header.meta['Lignes localisées par complément'], '31');
  const completions = readJson('data/france/trajets-completions.json');
  assert.deepEqual(completions.airports.map((a) => a.code).sort(), ['CFK', 'MCM', 'MLH', 'TZL']);
  for (const airport of completions.airports) {
    for (const field of PROOF_FIELDS) {
      assert.ok(typeof airport.proof[field] === 'string' && airport.proof[field].length > 0, `${airport.code} proof.${field}`);
    }
    assert.ok(Number.isFinite(airport.lat) && Number.isFinite(airport.lon), airport.code);
  }
  let total = 0;
  let french = 0;
  let completedArcs = 0;
  for (const part of trajets.parts) {
    const buf = fs.readFileSync(`${LAYERS}/${part.file}`);
    assert.equal(buf.byteLength, part.bytes);
    assert.equal(sha256(buf), part.sha256);
    const payload = JSON.parse(buf.toString('utf8'));
    assert.equal(payload.features.length, part.objects);
    for (const feature of payload.features) {
      total += 1;
      if (!(feature.airports || []).some((a) => /^France$/i.test(a.country || ''))) continue;
      french += 1;
      assert.equal(feature.geometry, 'line');
      assert.equal(feature.derived, true);
      assert.equal(feature.vertices, 33);
      assert.ok(Array.isArray(feature.parts) && feature.parts.length === 1);
      assert.equal(feature.parts[0].length, 33);
      if (feature.proof) {
        if (feature.completedAirport) completedArcs += 1;
        for (const field of PROOF_FIELDS) {
          assert.ok(typeof feature.proof[field] === 'string' && feature.proof[field].length > 0, `${feature.id} proof.${field}`);
        }
      }
    }
  }
  assert.equal(total, trajets.count);
  assert.equal(french, 2102, 'arcs français');
  assert.equal(completedArcs, 25, 'arcs français appuyés sur un aéroport complété');
  const index = readJson(`${LAYERS}/index.json`).layers.find((l) => l.id === 'trajets');
  assert.equal(index.count, trajets.count);
  assert.equal(index.features, trajets.count);
  assert.equal(index.vertices, trajets.header.vertices);
  assert.equal(index.bytes, trajets.totalBytes);
  assert.equal(index.parts, trajets.parts.length);
});

test('étape 8 — DVF : index ok, millésimes 2021–2026, sans-coordonnée complets', () => {
  const index = readJson(`${LAYERS}/france-dvf/index.json`);
  assert.equal(index.ok, true);
  assert.deepEqual(index.millesimes, ['2021', '2022', '2023', '2024', '2025', '2026']);
  assert.equal(index.departments.length, 582);
  assert.equal(index.ventes, 21588439);
  assert.equal(index.departments.reduce((sum, d) => sum + d.ventes, 0), 21588439);
  assert.equal(index.departments.reduce((sum, d) => sum + d.parts.length, 0), 582);
  for (const d of index.departments) {
    for (const p of d.parts) assert.ok(fs.existsSync(`${LAYERS}/france-dvf/${p.file}`), p.file);
  }
  const layer = readJson(`${LAYERS}/fr-dvf-sales.json`);
  assert.equal(layer.count, 21588439);
  assert.equal(layer.points.length, 25839);
  assert.equal(layer.points.reduce((sum, p) => sum + p.count, 0), 21588439);
  for (const point of layer.points) {
    assert.doesNotMatch(point.meta, /2014/);
    assert.match(point.meta, /DVF 2021–2026/);
  }
  const sans = readJson(`${LAYERS}/france-dvf/sans-coordonnee.parts.json`);
  assert.equal(sans.count, 492418);
  assert.equal(sans.derived, 492418);
  assert.equal(sans.missingCommunes.count, 0);
  assert.equal(sans.derivedMethod, 'commune-center');
  assert.ok(sans.parts.length >= 5);
  assert.equal(sans.parts.reduce((sum, p) => sum + p.objects, 0), 492418);
  for (const p of sans.parts) {
    assert.ok(fs.existsSync(`${LAYERS}/france-dvf/${p.file}`), p.file);
  }
});

test('étape 8 — fiches de qualification France synchronisées, index et textes à jour', () => {
  const index = readJson('data/qualification/index.json');
  const ids = ['fr-ban-adresses', 'fr-cadastre-parcels', 'fr-gtfsrt-vehicles', 'fr-georisques-risks'];
  const expected = {
    'fr-ban-adresses': [/26 056 276/, /102 fichiers/, /1 242 127/, /91 041 955/, /501 m/],
    'fr-cadastre-parcels': [/94 796 585/, /101 départements/, /1 447 morceaux/, /29 374 007 656/, /975/],
    'fr-gtfsrt-vehicles': [/28 véhicules/, /2026-12-12T23:11:23Z/, /187/],
    'fr-georisques-risks': [/54 439 mailles/, /380 033/, /263 827/, /france-georisques\.parts\.json/],
  };
  const forbidden = [
    /France entière n'est pas publiée/,
    /12 000 adresses/,
    /5 000 parcelles/,
    /187 véhicules positionnés à la lecture du 2026-12-12T17:40Z/,
  ];
  for (const id of ids) {
    const published = fs.readFileSync(`data/qualification/${id}.json`, 'utf8');
    const versioned = fs.readFileSync(`services/pipeline/qualification.fiches/${id}.json`, 'utf8');
    assert.equal(published, versioned, `${id} : copies différentes`);
    const row = index.sources.find((entry) => entry.source === id);
    assert.equal(sha256(Buffer.from(published)), row.sha256, `${id} : sha256`);
    const fiche = JSON.parse(published);
    for (const pattern of expected[id]) assert.match(fiche.couverture, pattern, `${id} couverture`);
    for (const pattern of forbidden) assert.doesNotMatch(fiche.couverture, pattern, `${id} texte ancien`);
    assert.ok(fiche.couverture.length <= 800, `${id} couverture > 800`);
  }
  const geoDoc = fs.readFileSync('docs/france/GEORISQUES.md', 'utf8');
  assert.doesNotMatch(geoDoc, /`count` = 380 033/);
  assert.match(geoDoc, /`count` = 54 439/);
  const scriptCadastre = fs.readFileSync('scripts/france/cadastre-fiche.mjs', 'utf8');
  assert.doesNotMatch(scriptCadastre, /n'est pas publiée/);
  const scriptDvf = fs.readFileSync('scripts/france/dvf-assembler.mjs', 'utf8');
  assert.doesNotMatch(scriptDvf, /DVF 2014/);
  const scriptRail = fs.readFileSync('scripts/fetch-france-lines.mjs', 'utf8');
  assert.doesNotMatch(scriptRail, /const SOURCE_URL/);
  assert.match(scriptRail, /sourceUrlFor\(typeName\)/);
  const audit = fs.readFileSync('docs/france/AUDIT-ETAPE-8.md', 'utf8');
  for (const name of ['france-waterways', 'france-lakes', 'france-roads', '155 748', '992 259', '20 569 083']) {
    assert.ok(audit.includes(name), `audit : ${name}`);
  }
});

test('étape 8 — nbval 100/100 : points France valides et 100 lignes françaises complètes', () => {
  const points = [];
  for (const id of ['fr-paris-schools', 'fr-paris-public-parking', 'fr-gtfsrt-vehicles', 'fr-georisques-risks', 'fr-dvf-sales']) {
    for (const p of readJson(`${LAYERS}/${id}.json`).points) points.push({ ...p, source: id });
  }
  for (const part of readJson(`${LAYERS}/fr-ban-adresses.json`).parts) {
    const payload = readJson(`${LAYERS}/${part.file}`);
    for (const p of payload.points) points.push({ ...p, source: 'fr-ban-adresses' });
  }
  let seed = 0x8f3a21;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  let validPoints = 0;
  for (let i = 0; i < 100; i += 1) {
    const point = points[Math.floor(random() * points.length)];
    assert.ok(Number.isFinite(point.lat) && Math.abs(point.lat) <= 90, `${point.source} lat`);
    assert.ok(Number.isFinite(point.lon) && Math.abs(point.lon) <= 180, `${point.source} lon`);
    assert.ok(Math.abs(point.lat) > 0.0001 || Math.abs(point.lon) > 0.0001, `${point.source} 0,0`);
    if (point.proof) {
      assert.ok(typeof point.proof === 'object');
      for (const field of ['kind', 'url', 'source', 'precision']) {
        assert.ok(typeof point.proof[field] === 'string' && point.proof[field].length > 0, `${point.source} proof.${field}`);
      }
    }
    validPoints += 1;
  }
  assert.equal(validPoints, 100);
  const lineFeatures = [];
  for (const id of ['rivers', 'canals']) {
    for (const f of readJson(`${LAYERS}/${id}.json`).features) lineFeatures.push({ ...f, source: id });
  }
  let validLines = 0;
  for (let i = 0; i < 100; i += 1) {
    const feature = lineFeatures[Math.floor(random() * lineFeatures.length)];
    assert.equal(feature.geometry, 'line', `${feature.source}:${feature.id}`);
    assert.ok(Array.isArray(feature.parts) && feature.parts.length > 0);
    const sum = feature.parts.reduce((n, part) => {
      assert.ok(Array.isArray(part) && part.length >= 2, `${feature.source}:${feature.id} tronçon`);
      return n + part.length;
    }, 0);
    assert.equal(sum, feature.vertices, `${feature.source}:${feature.id} vertices`);
    validLines += 1;
  }
  assert.equal(validLines, 100);
});
