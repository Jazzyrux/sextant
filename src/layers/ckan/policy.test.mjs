import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CKAN_COLORS,
  ckanColor,
  ckanLabel,
  ckanPixelSize,
  ckanTitle,
} from './policy.js';

test('a portal keeps one palette colour whatever its dataset', () => {
  assert.equal(
    ckanColor({ portal: 'https://data.gov.uk' }),
    ckanColor({ portal: 'https://data.gov.uk', dataset: 'another' }),
  );
  assert.ok(CKAN_COLORS.includes(ckanColor({ portal: 'https://data.gov.uk' })));
  assert.ok(CKAN_COLORS.includes(ckanColor(null)));
});

test('a point is never labelled with a number', () => {
  assert.equal(ckanLabel({ label: 'ACME Ltd' }), 'ACME Ltd');
  assert.equal(
    ckanLabel({ dataset: 'Companies in Calderdale' }),
    'Companies in Calderdale',
  );
  assert.equal(
    ckanLabel({ portal: 'https://data.gov.uk' }),
    'https://data.gov.uk',
  );
  assert.equal(ckanLabel({}), 'CKAN');
});

test('the title names the row and its dataset without inventing one', () => {
  assert.equal(
    ckanTitle({
      label: 'ACME',
      dataset: 'Companies',
      portal: 'https://data.gov.uk',
    }),
    'ACME · Companies · https://data.gov.uk',
  );
  assert.equal(ckanTitle({}), 'CKAN');
});

test('pixel size is a fixed readable dot', () => {
  assert.equal(ckanPixelSize({ label: 'ACME' }), 7);
  assert.equal(ckanPixelSize(null), 7);
});
