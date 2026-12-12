import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  AU_ANCHORS,
  AU_ATTRIBUTION,
  AU_FORBIDDEN_SOURCE_IDS,
  AU_LAYER_SPECS,
  AU_PERSONAL_DATA_BAN,
  AU_UNTESTED_LIMITS,
  auCadenceLabel,
  auCitableSourceIds,
  auForbiddenSourceIds,
  auLayerFiche,
  auLayerPoint,
  auRowInfo,
  auSource,
  auSummary,
  isAuCitationAllowed,
} from './policy.js';
import { buildAuRecords } from './records.js';

const COUNTRIES = JSON.parse(
  readFileSync(new URL('../../data/local_data/natural_earth/countries.json', import.meta.url), 'utf8'),
);

/** Décode la géométrie Natural Earth du projet : coordonnées ×1000, deltas. */
function decodeAustralia() {
  const features = COUNTRIES.features || COUNTRIES;
  const feature = features.find((entry) => entry.iso === 'AUS');
  assert.ok(feature, 'la géométrie Natural Earth de l’Australie existe');
  return feature.polygons.map((raw) => {
    const flat = Array.isArray(raw[0]) ? raw.flat(Infinity) : raw;
    const points = [];
    let lon = 0;
    let lat = 0;
    for (let index = 0; index < flat.length; index += 2) {
      lon += flat[index];
      lat += flat[index + 1];
      points.push([lon / 1000, lat / 1000]);
    }
    return points;
  });
}

function centroid(rings) {
  let area = 0;
  let weightedLat = 0;
  let weightedLon = 0;
  for (const ring of rings) {
    let twiceArea = 0;
    let cx = 0;
    let cy = 0;
    for (let index = 0; index < ring.length - 1; index += 1) {
      const [x1, y1] = ring[index];
      const [x2, y2] = ring[index + 1];
      const cross = x1 * y2 - x2 * y1;
      twiceArea += cross;
      cx += (x1 + x2) * cross;
      cy += (y1 + y2) * cross;
    }
    const signed = twiceArea / 2;
    if (Math.abs(signed) < 1e-9) continue;
    weightedLon += (cx / (6 * signed)) * Math.abs(signed);
    weightedLat += (cy / (6 * signed)) * Math.abs(signed);
    area += Math.abs(signed);
  }
  return { lat: weightedLat / area, lon: weightedLon / area, area };
}

test('les points dérivés sont recalculés depuis la forme du pays, pas saisis au hasard', () => {
  const rings = decodeAustralia();
  const whole = centroid(rings);
  assert.ok(Math.abs(whole.lat - AU_ANCHORS['country-centre'].lat) < 1e-6);
  assert.ok(Math.abs(whole.lon - AU_ANCHORS['country-centre'].lon) < 1e-6);

  const largest = rings
    .map((ring) => ({ ring, area: centroid([ring]).area }))
    .sort((left, right) => right.area - left.area)[0];
  const mainland = centroid([largest.ring]);
  assert.ok(Math.abs(mainland.lat - AU_ANCHORS['mainland-centre'].lat) < 1e-6);
  assert.ok(Math.abs(mainland.lon - AU_ANCHORS['mainland-centre'].lon) < 1e-6);
});

test('chaque couche AU pose un point dérivé, dans la forme du pays', () => {
  assert.equal(AU_LAYER_SPECS.length, 4);
  const ids = new Set();
  for (const spec of AU_LAYER_SPECS) {
    assert.ok(!ids.has(spec.id), `id unique : ${spec.id}`);
    ids.add(spec.id);
    const point = auLayerPoint(spec);
    assert.equal(point.derived, true);
    assert.equal(point.coordinatePublished, false);
    assert.match(point.derivation, /centre/);
    assert.ok(point.lat > -44 && point.lat < -10, 'latitude dans le pays');
    assert.ok(point.lon > 112 && point.lon < 154, 'longitude dans le pays');
  }
  assert.deepEqual(
    [...ids].sort(),
    ['au-abn-bulk', 'au-abn-lookup', 'au-asic-companies', 'au-asic-gazette'],
  );
});

test('les sources interdites ne portent aucune fiche et ne sont jamais citées', () => {
  assert.deepEqual(auForbiddenSourceIds(), ['AU-S03', 'AU-S13']);
  assert.deepEqual([...AU_FORBIDDEN_SOURCE_IDS], ['AU-S03', 'AU-S13']);
  for (const spec of AU_LAYER_SPECS) {
    for (const id of spec.sourceIds) {
      assert.ok(!AU_FORBIDDEN_SOURCE_IDS.includes(id), `${spec.id} ne cite pas ${id}`);
      assert.equal(isAuCitationAllowed(id), true, `${id} est citable`);
      assert.ok(auSource(id), `${id} existe dans la table de preuve`);
    }
  }
  assert.equal(isAuCitationAllowed('AU-S03'), false);
  assert.equal(isAuCitationAllowed('AU-S13'), false);
  assert.equal(isAuCitationAllowed('AU-S99'), false);
});

test('28 sources citables, dont la fiche ABN Lookup, et 2 sources interdites', () => {
  const citable = auCitableSourceIds();
  assert.equal(citable.length, 28);
  assert.ok(citable.includes('AU-S15'), 'la fiche BHP est citable');
  assert.ok(citable.includes('AU-S19'), 'AU-S19 est utilisable, non citée');
  assert.ok(!citable.includes('AU-S03'));
  assert.ok(!citable.includes('AU-S13'));
  assert.equal(auSource('AU-S19').citation, 'usable-not-cited');
  assert.equal(auSource('AU-S19').claim_ids.length, 0);
});

test('la cadence écrite est hebdomadaire du mardi, jamais mensuelle ni temps réel', () => {
  assert.equal(auCadenceLabel('weekly-tuesday'), 'hebdomadaire (mardi)');
  for (const spec of AU_LAYER_SPECS) {
    const fiche = auLayerFiche(spec);
    const text = JSON.stringify(fiche).toLowerCase();
    assert.ok(!/mensuel|monthly|temps réel|temps reel|real-time/.test(text), `${spec.id} sans fausse cadence`);
  }
  const weekly = AU_LAYER_SPECS.filter((spec) => spec.cadence === 'weekly-tuesday');
  assert.equal(weekly.length, 3);
  assert.deepEqual(
    weekly.map((spec) => spec.id).sort(),
    ['au-abn-bulk', 'au-asic-companies', 'au-asic-gazette'],
  );
  assert.equal(auCadenceLabel('monthly'), 'non publiée (fiche consultée à la demande)');
});

test('les deux jeux CC BY 3.0 AU portent une attribution visible', () => {
  for (const id of ['au-asic-companies', 'au-abn-bulk']) {
    const spec = AU_LAYER_SPECS.find((entry) => entry.id === id);
    assert.equal(spec.licence, 'CC BY 3.0 AU');
    assert.match(spec.attribution, /CC BY 3\.0 AU/);
    assert.match(auLayerFiche(spec).attributionNotice, /CC BY 3\.0 AU/);
  }
  assert.match(AU_ATTRIBUTION, /ASIC/);
  assert.match(AU_ATTRIBUTION, /ABR\/ATO/);
});

test('les limites sont écrites dans chaque fiche, pas seulement au dossier', () => {
  assert.equal(AU_UNTESTED_LIMITS.length, 8);
  assert.match(AU_PERSONAL_DATA_BAN, /Privacy Act 1988/);
  for (const spec of AU_LAYER_SPECS) {
    const fiche = auLayerFiche(spec);
    assert.equal(fiche.untested.length, 8);
    assert.deepEqual(fiche.forbiddenCitations, ['AU-S03', 'AU-S13']);
    assert.equal(fiche.personalDataBan, AU_PERSONAL_DATA_BAN);
    assert.ok(fiche.limits.length >= 2);
  }
});

test('les chiffres des fiches sont ceux du dossier AU', () => {
  const asic = AU_LAYER_SPECS.find((spec) => spec.id === 'au-asic-companies');
  const metrics = Object.fromEntries(asic.metrics.map((m) => [m.label, m.value]));
  assert.equal(metrics['lignes du fichier'], 4_468_610);
  assert.equal(metrics['ABN renseignés et valides'], 2_759_312);
  assert.equal(asic.sizes.csvOctets, 401_762_684);
  assert.equal(asic.sizes.zipOctets, 79_509_098);

  const abn = AU_LAYER_SPECS.find((spec) => spec.id === 'au-abn-bulk');
  assert.equal(abn.sizes.zip1Octets, 502_737_384);
  assert.equal(abn.sizes.zip2Octets, 502_491_387);

  const lookup = AU_LAYER_SPECS.find((spec) => spec.id === 'au-abn-lookup');
  assert.equal(lookup.entity.abn, '49 004 028 077');
  assert.equal(lookup.entity.name, 'BHP GROUP LIMITED');
  assert.equal(lookup.sizes.htmlOctets, 16_674);

  const gazette = AU_LAYER_SPECS.find((spec) => spec.id === 'au-asic-gazette');
  assert.equal(gazette.sizes.pdfOctets, 6_685_446);
});

test('la gazette est un exemplaire lu, pas une date de publication inventée', () => {
  const gazette = AU_LAYER_SPECS.find((spec) => spec.id === 'au-asic-gazette');
  assert.equal(gazette.cadence, 'weekly-tuesday');
  assert.equal(gazette.lastPublication, null);
  assert.match(gazette.issue, /A44\/26/);
  assert.equal(auLayerFiche(gazette).lastPublication, null);
  assert.match(auLayerFiche(gazette).issue, /4 novembre 2026/);
});

test('la ligne du panneau montre les limites, pas seulement le compte', () => {
  const info = auRowInfo(AU_LAYER_SPECS[0]);
  assert.match(info, /1\) .*2\) .*3\) /, 'les limites sont numérotées');
  assert.match(info, /AU-S03, AU-S13/);
  assert.match(info, /CC BY 3\.0 AU/);
  assert.match(info, /hebdomadaire \(mardi\)/);
  assert.match(info, /Privacy Act 1988/);
});

test('le résumé annonce quatre couches, quatre points dérivés et zéro coordonnée publiée', () => {
  const summary = auSummary();
  assert.equal(summary.layers, 4);
  assert.equal(summary.points, 4);
  assert.equal(summary.derivedPoints, 4);
  assert.equal(summary.citedSources, 27);
  assert.equal(summary.citableSources, 28);
  assert.equal(summary.forbiddenSources, 2);
  assert.equal(summary.untestedLimits, 8);
  assert.deepEqual(summary.cadences.sort(), [
    'hebdomadaire (mardi)',
    'non publiée (fiche consultée à la demande)',
  ]);
  const records = buildAuRecords();
  assert.equal(records.length, 4);
  for (const record of records) assert.equal(record.derived, true);
});
