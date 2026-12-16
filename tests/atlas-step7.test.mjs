import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const LAYERS = 'public/data/layers';
const readLayer = (id) => JSON.parse(fs.readFileSync(`${LAYERS}/${id}.json`, 'utf8'));
const PROOF_FIELDS = ['kind', 'text', 'url', 'source', 'geocoder', 'matched', 'precision', 'excerpt'];
const validPoint = (point) =>
  Number.isFinite(point?.lat) && Number.isFinite(point?.lon) &&
  Math.abs(point.lat) <= 90 && Math.abs(point.lon) <= 180 &&
  (Math.abs(point.lat) > 0.0001 || Math.abs(point.lon) > 0.0001);
const WHO_TITLES = [
  '1997 - Transmissible spongiform encephalopathies (TSEs)',
  'Severe acute respiratory syndrome - Multi-country',
  '1997 - Surveillance Standards',
  'Avian influenza – epidemiology of human H5N1 cases reported to WHO',
];
const MINERAL_RESOLVED = ['10040117', '10223636', '10247734', '10248348', '10272357', '10400136', '10400179', '10400204', '10400221'];
const MINERAL_BLOCKED = ['10400236', '10400237'];

function assertProof(proof, label) {
  assert.ok(proof && typeof proof === 'object', `${label} proof`);
  for (const field of PROOF_FIELDS) {
    assert.ok(typeof proof[field] === 'string' && proof[field].length > 0, `${label} proof.${field}`);
  }
  assert.ok(typeof proof.reasoning === 'string' && proof.reasoning.length > 0, `${label} proof.reasoning`);
}

function nbval(id, points, { proofs = false } = {}) {
  let seed = [...id].reduce((sum, char) => sum + char.charCodeAt(0), 0) >>> 0;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < 100; i += 1) {
    const point = points[Math.floor(random() * points.length)];
    assert.ok(validPoint(point), `${id} coordonnée ${JSON.stringify(point)}`);
    if (proofs) {
      assert.ok(point.proof && typeof point.proof === 'object', `${id} proof`);
      assert.ok(Array.isArray(point.proofs) && point.proofs.length > 0, `${id} proofs`);
      for (const field of PROOF_FIELDS) {
        assert.ok(typeof point.proof[field] === 'string' && point.proof[field].length > 0, `${id} proof.${field}`);
      }
    }
  }
}

test('étape 7 — OMS : les 4 avis bloqués sont posés avec preuve complète, zéro blocage', () => {
  const layer = readLayer('disease-outbreaks');
  assert.equal(layer.count, 3212);
  assert.equal(layer.drawn, 3212);
  assert.equal(layer.points.length, 201);
  assert.equal(layer.derived.total, 3212);
  assert.equal(layer.derived.placed, 3212);
  assert.equal(layer.derived.unmatched, 0);
  assert.equal(layer.derived.blocked.count, 0);
  assert.equal(layer.derived.blocked.entries.length, 0);
  assert.deepEqual(layer.derived.unplacedTitles, []);
  assert.equal(layer.derived.placed + layer.derived.blocked.count, layer.derived.total);

  const allProofs = layer.points.flatMap((point) => (point.proofs?.length ? point.proofs : [point.proof]));
  const step7Proofs = allProofs.filter((proof) => String(proof?.step7Key || '').startsWith('step7:who:'));
  assert.equal(step7Proofs.length, 7);
  for (const proof of step7Proofs) assertProof(proof, proof.step7Key);
  for (const title of WHO_TITLES) {
    assert.ok(step7Proofs.some((proof) => proof.text === title), title);
  }

  const geneva = layer.points.find((point) => /^geneva$/i.test(String(point.label || '')));
  assert.ok(geneva && validPoint(geneva));
  assert.ok(geneva.proofs.some((proof) => proof.step7Key === 'step7:who:tse'));
  assert.ok(geneva.proofs.some((proof) => proof.step7Key === 'step7:who:surveillance'));
  assert.ok(geneva.proofs.some((proof) => proof.step7Key === 'step7:who:h5n1'));
  assert.ok(geneva.proofs.some((proof) => proof.url.includes('iris.who.int/handle/10665/65503')));
  assert.ok(geneva.proofs.some((proof) => proof.url.includes('iris.who.int/handle/10665/65517')));
  assert.ok(geneva.proofs.some((proof) => proof.url.includes('who-wer-8126-249-257')));
  for (const title of [WHO_TITLES[0], WHO_TITLES[2], WHO_TITLES[3]]) assert.ok(geneva.titles.includes(title), title);
  assert.ok(geneva.proofs.some((proof) => /Geneva/.test(proof.matched)));

  const sars = layer.points.filter((point) => point.proofs?.some((proof) => String(proof.step7Key).startsWith('step7:who:sars:')));
  assert.equal(sars.length, 4);
  assert.deepEqual(sars.map((point) => point.iso3).sort(), ['CAN', 'CHN', 'SGP', 'VNM']);
  for (const point of sars) {
    assert.ok(validPoint(point));
    assert.ok(point.titles.includes(WHO_TITLES[1]), `${point.iso3} titre SARS`);
    const proof = point.proofs.find((item) => item.step7Key === `step7:who:sars:${point.iso3}`);
    assertProof(proof, `sars:${point.iso3}`);
    assert.ok(proof.url.includes('2003DON157'));
    assert.ok(proof.consultedUrls.some((url) => url.includes('2003DON156')));
    assert.ok(proof.reasoning.includes('2003DON156'));
  }
  nbval('disease-outbreaks', layer.points);
});

test('étape 7 — minerais : 9 lignes résolues avec preuve, 2 blocages nommés, compteurs justes', () => {
  const header = readLayer('minerals');
  assert.equal(header.count, 304630);
  assert.equal(header.drawn, 304630);
  assert.equal(header.derived.total, 304632);
  assert.equal(header.derived.placed, 304630);
  assert.equal(header.derived.unmatched, 2);
  assert.equal(header.derived.blocked.count, 2);
  assert.equal(header.derived.placed + header.derived.blocked.count, header.derived.total);
  assert.equal(header.derived.derivedPoints, 17);
  assert.equal(header.meta['Points dérivés'], '17');
  assert.equal(header.meta.Bloqués, '2');
  assert.equal(header.meta['Sans coordonnée'], '19');
  assert.deepEqual(header.derived.blocked.entries.map((entry) => entry.key).sort(), MINERAL_BLOCKED);
  assert.deepEqual([...header.derived.unplacedTitles].sort(), MINERAL_BLOCKED);
  for (const entry of header.derived.blocked.entries) {
    assert.match(entry.cause, /sans nom, pays ni coordonnée publiés/);
    assert.match(entry.cause, /ArcGIS/);
    assert.match(entry.cause, /WBFERGUS/);
  }
  assert.equal(header.derived.blocked.causes.length, 2);

  const points = [];
  for (const part of header.parts) {
    const payload = JSON.parse(fs.readFileSync(`${LAYERS}/${part.file}`, 'utf8'));
    assert.equal(payload.points.length, part.count, part.file);
    assert.equal(payload.count, header.count, part.file);
    assert.equal(payload.drawn, header.drawn, part.file);
    assert.equal(payload.derived.blocked.count, 2, part.file);
    assert.equal(payload.meta['Points dérivés'], '17', part.file);
    points.push(...payload.points);
  }
  assert.equal(points.length, header.count);
  const derived = points.filter((point) => point.derived === true);
  assert.equal(derived.length, 17);

  const step7 = points.filter((point) => point.proof?.step7Key?.startsWith('step7:mineral:'));
  assert.equal(step7.length, 9);
  assert.deepEqual(step7.map((point) => point.proof.step7Key.replace('step7:mineral:', '')).sort(), [...MINERAL_RESOLVED].sort());
  const byKey = new Map(step7.map((point) => [point.proof.step7Key.replace('step7:mineral:', ''), point]));
  for (const [id, point] of byKey) {
    assert.ok(validPoint(point), id);
    assert.equal(point.derived, true, id);
    assert.ok(point.proofs.some((proof) => proof.step7Key === `step7:mineral:${id}`), id);
    assertProof(point.proof, id);
    if (point.proof.kind === 'zone') {
      assert.match(point.proof.precision, /point de zone, pas l'objet/, id);
    }
  }
  assert.ok(byKey.get('10400136').proof.url.includes('PorCuTX2008.txt'));
  assert.ok(Math.abs(byKey.get('10400136').lat - -14.18333333) < 1e-6);
  assert.ok(Math.abs(byKey.get('10400136').lon - -75.14833333) < 1e-6);
  assert.ok(byKey.get('10400204').proof.url.includes('PorCuTX2008.txt'));
  assert.ok(byKey.get('10400221').proof.url.includes('PorCuTX2008.txt'));
  assert.ok(byKey.get('10400179').proof.url.includes('10400180'));
  assert.ok(byKey.get('10040117').proof.url.includes('westernmininghistory.com/mine-detail/10040117'));
  assert.ok(byKey.get('10248348').proof.url.includes('10082070'));
  assert.ok(byKey.get('10223636').proof.url.includes('10082070'));
  assert.ok(byKey.get('10247734').proof.url.includes('10082070'));
  assert.equal(byKey.get('10247734').proof.kind, 'zone');
  assert.equal(byKey.get('10272357').proof.kind, 'zone');
  assert.ok(byKey.get('10272357').proof.url.includes('2025_gaz_counties_36.txt'));
  assert.ok(byKey.get('10272357').proof.precision.includes('St. Lawrence County'));
  for (const id of MINERAL_BLOCKED) assert.equal(byKey.has(id), false, id);
  assert.equal(points.filter((point) => MINERAL_BLOCKED.includes(point.title)).length, 0);
  nbval('minerals', points);
});
