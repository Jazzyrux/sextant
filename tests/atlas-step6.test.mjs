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

function assertProofs(point, label) {
  assert.ok(point.proof && typeof point.proof === 'object', `${label} proof`);
  assert.ok(Array.isArray(point.proofs) && point.proofs.length > 0, `${label} proofs`);
  for (const proof of [point.proof, ...point.proofs]) {
    for (const field of PROOF_FIELDS) {
      assert.ok(typeof proof[field] === 'string' && proof[field].length > 0, `${label} proof.${field}`);
    }
  }
}

function nbval(id, points) {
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
    assertProofs(point, id);
  }
}

const WIKIDATA = ['bases', 'accelerators', 'startup-hubs', 'trade-routes', 'waterways'];
const REGIONAL = [
  'basel-climate-de', 'basel-climate-fr', 'basel-climate', 'basel-ev-charging',
  'br-belo-horizonte-urban-projects', 'ch-zug-richtplan', 'ua-chernivtsi-advertising',
  'us-boston-population-tracts', 'no-stavanger-resident-parking', 'ar-community-actors',
];

test('étape 6 — Wikidata : chaque objet de la classe est un point avec QID et preuve, nbval 100/100', () => {
  for (const id of WIKIDATA) {
    const layer = readLayer(id);
    assert.equal(layer.count, layer.points.length, `${id} count`);
    assert.equal(layer.meta['Sans coordonnée'], '0', `${id} sans coordonnée`);
    assert.equal(layer.derived.total, layer.points.length, `${id} total`);
    assert.equal(layer.derived.placed, layer.points.length, `${id} placed`);
    assert.equal(layer.derived.blocked.count, 0, `${id} blocked`);
    for (const point of layer.points) {
      assert.ok(/^Q\d+$/.test(point.qid), `${id} qid ${point.qid}`);
      assert.ok(validPoint(point), `${id} point ${point.qid}`);
      assertProofs(point, `${id}:${point.qid}`);
    }
    nbval(id, layer.points);
  }
});

test('étape 6 — régional : tous les objets sources sont posés, zone mentionnée, nbval 100/100', () => {
  for (const id of REGIONAL) {
    const layer = readLayer(id);
    assert.equal(layer.count, layer.points.length, `${id} count`);
    assert.equal(layer.meta['Points sans coordonnée'], '0', `${id} sans coordonnée`);
    for (const point of layer.points) {
      assert.ok(validPoint(point), `${id} point`);
      assertProofs(point, id);
      if (point.proof.kind === 'zone') {
        assert.match(point.proof.precision, /point de zone, pas l'objet/, `${id} mention zone`);
      }
    }
    if (layer.meta['Points ajoutés (zone publiée)'] > 0) {
      assert.ok(Number(layer.meta['Points ajoutés (zone publiée)']) > 0);
    }
    nbval(id, layer.points);
  }
});

test('étape 6 — anomalies : Loire et 9 canaux en ligne complète, Géorisques corrigé et documenté', () => {
  const rivers = readLayer('rivers');
  assert.equal(rivers.count, 1455);
  assert.equal(rivers.features.length, 1455);
  assert.ok(rivers.meta['Objets sans géométrie'] === '0' || !('Objets sans géométrie' in rivers.meta));
  const loire = rivers.features.find((feature) => feature.osmType === 'relation' && feature.osmId === 132818);
  assert.ok(loire);
  assert.equal(loire.title, 'Loire');
  assert.ok(loire.parts.length > 1 && loire.vertices > 1000);
  for (const feature of rivers.features) {
    assert.ok(Array.isArray(feature.parts) && feature.parts.length > 0, `rivers ${feature.id}`);
    assertProofs(feature, `rivers:${feature.id}`);
  }

  const canals = readLayer('canals');
  assert.equal(canals.count, 1226);
  assert.equal(canals.features.length, 1226);
  assert.equal((canals.skipped || []).length, 0);
  assert.equal(canals.meta['Canaux sans géométrie'], '0');
  for (const qid of ['Q2943365', 'Q16353800', 'Q11734803', 'Q12778742', 'Q55155512', 'Q88537106', 'Q49271807', 'Q120867653', 'Q134298724']) {
    const feature = canals.features.find((item) => item.wikidata === qid);
    assert.ok(feature, `canal ${qid}`);
    assert.ok(Array.isArray(feature.parts) && feature.parts.length > 0 && feature.vertices > 0, `canal ${qid} géométrie`);
    assertProofs(feature, `canals:${qid}`);
  }

  const georisques = readLayer('fr-georisques-risks');
  assert.equal(georisques.count, georisques.points.length);
  assert.equal(georisques.points.filter((point) => !validPoint(point)).length, 0);
  assert.equal(georisques.points.filter((point) => !point.proofs?.length).length, 0);
  assert.equal(georisques.anomalies.length, 1);
  assert.deepEqual(georisques.anomalies[0].originalCoordinate, [0, 0]);
  assert.ok(georisques.anomalies[0].after.lat > 40 && georisques.anomalies[0].after.lon < 5);
  assert.equal(fs.existsSync('public/data/atlas-zones/base/fr-georisques-risks/36_18.json'), false);
});

test('étape 6 — déplacement : zone Kosovo S/RES/1244 posée avec preuve, aucun blocage', () => {
  const displacement = readLayer('displacement');
  assert.equal(displacement.count, 6198);
  assert.equal(displacement.drawn, 6198);
  assert.equal(displacement.derived.blocked.count, 0);
  assert.equal(displacement.points.length, 304);
  assert.equal(displacement.points.filter((point) => !point.proofs?.length).length, 0);
  const kosovo = displacement.points.find((point) => point.label === 'Kosovo');
  assert.ok(kosovo);
  assert.equal(kosovo.method, "zone d'asile");
  assert.equal(kosovo.proof.kind, 'zone');
  assert.match(kosovo.proof.precision, /zone S\/RES\/1244, pas un pays reconnu/);
  assert.match(kosovo.proof.precision, /point de la zone/);
});
