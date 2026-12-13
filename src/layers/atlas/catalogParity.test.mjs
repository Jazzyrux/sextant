import test from 'node:test';
import assert from 'node:assert/strict';

import { ATLAS_INDICATORS } from './indicators.js';
import { BUSINESSES_LAYER_ID } from '../businesses/policy.js';
import { REGISTER_COVERAGE_LAYER_ID } from '../registerCoverage/policy.js';
import { ATLAS_LAYERS } from '../../../services/pipeline/atlas.mjs';
import {
  BUSINESS_LAYER_CATALOG,
  REGISTER_COVERAGE_LAYER_CATALOG,
  buildPublishedLayerCatalog,
} from '../../data/publishedLayerCatalog.js';

const normalize = (value) =>
  String(value ?? '')
    .trim()
    .toLocaleLowerCase('fr');
const catalog = buildPublishedLayerCatalog({ updated: 'test' });

test('client and server atlas catalogs agree on ids, labels and domains', () => {
  const client = new Map(
    ATLAS_INDICATORS.map((indicator) => [indicator.id, indicator]),
  );
  const server = new Map(ATLAS_LAYERS.map((layer) => [layer.id, layer]));

  assert.deepEqual(
    [...server.keys()].sort(),
    [...client.keys()].sort(),
    'the server atlas must expose exactly the client indicators',
  );

  for (const [id, indicator] of client) {
    const layer = server.get(id);
    assert.ok(layer, `server atlas is missing ${id}`);
    assert.equal(layer.label, indicator.label, `${id}: label`);
    assert.equal(layer.theme, indicator.theme, `${id}: theme`);
    assert.equal(layer.panelGroup, indicator.panelGroup, `${id}: domain`);
  }
});

test('no published layer label is duplicated', () => {
  const labels = [
    ...catalog.atlas.indicators.map((indicator) => indicator.label),
    catalog.business.label,
    catalog.registerCoverage.label,
  ].map(normalize);

  assert.equal(
    new Set(labels).size,
    labels.length,
    `duplicate layer label: ${labels.join(', ')}`,
  );
});

test('the company book is one source and coverage stays separate', () => {
  assert.equal(catalog.atlas.companiesLayer, false);
  assert.equal(catalog.atlas.macroCompanyPoints, false);
  assert.equal(catalog.business.id, BUSINESS_LAYER_CATALOG.id);
  assert.equal(catalog.business.id, BUSINESSES_LAYER_ID);
  assert.equal(catalog.business.companySourceCount, 1);
  assert.equal(catalog.registerCoverage.id, REGISTER_COVERAGE_LAYER_CATALOG.id);
  assert.equal(catalog.registerCoverage.id, REGISTER_COVERAGE_LAYER_ID);
  assert.notEqual(catalog.business.id, catalog.registerCoverage.id);
  assert.equal(
    catalog.atlas.indicators.some((indicator) => indicator.id === 'companies'),
    false,
  );
  assert.equal(
    catalog.atlas.indicators.some(
      (indicator) => indicator.domain === 'Entreprises',
    ),
    false,
  );
  for (const view of catalog.business.derivedViews) {
    assert.equal(
      catalog.atlas.indicators.some((indicator) => indicator.id === view),
      false,
      `${view} is a derived view, not an atlas layer`,
    );
  }
});

test('the published distribution is the six announced domains', () => {
  // 55 : 50 indicateurs, plus les cinq sources françaises (adresses, ventes,
  // cadastre, risques, véhicules GTFS-RT).
  assert.equal(catalog.atlas.indicatorCount, 56);
  // 91 : 83 avant (le jeu Vélib’ Paris figé est parti, le flux GBFS le
  // remplace), plus les cinq sources françaises, plus les trois sources
  // australiennes (États, villes, mines).
  assert.equal(catalog.atlas.sourceCount, 92);
  assert.equal(catalog.atlas.domainCount, 6);
  assert.deepEqual(
    catalog.atlas.domains.map(({ label, count }) => [label, count]),
    [
      ['Santé & secours', 7],
      ['Éducation & culture', 5],
      ['Mobilité & énergie', 18],
      ["Environnement & urbanisme", 19],
      ['Observations transversales', 1],
      ['Société & administrations', 6],
    ],
  );
  assert.equal(
    catalog.atlas.domains.some(({ label }) => label === 'Autres indicateurs'),
    false,
  );
});
