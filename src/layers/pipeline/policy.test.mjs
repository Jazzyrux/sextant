import assert from 'node:assert/strict';
import test from 'node:test';

import {
  PIPELINE_SOURCE_COLORS,
  pipelineColor,
  pipelineLabel,
  pipelinePixelSize,
  pipelineTitle,
} from './policy.js';

test('a pipeline point keeps the colour of the source that served it', () => {
  assert.equal(pipelineColor({ source: 'ckan' }), PIPELINE_SOURCE_COLORS.ckan);
  assert.equal(
    pipelineColor({ source: 'businesses' }),
    PIPELINE_SOURCE_COLORS.businesses,
  );
  assert.equal(pipelineColor({ source: 'unknown' }), PIPELINE_SOURCE_COLORS.pipeline);
  assert.equal(pipelineColor(null), PIPELINE_SOURCE_COLORS.pipeline);
});

test('a label never invents a measure', () => {
  assert.equal(pipelineLabel({ label: 'ACME' }), 'ACME');
  assert.equal(pipelineLabel({ name: 'Lyon' }), 'Lyon');
  assert.equal(pipelineLabel({ dataset: 'Companies' }), 'Companies');
  assert.equal(pipelineLabel({ source: 'ckan' }), 'ckan');
  assert.equal(pipelineLabel({}), 'Pipeline');
});

test('the title names the source and the row it came from', () => {
  assert.equal(
    pipelineTitle({
      source: 'ckan',
      label: 'ACME',
      dataset: 'Companies',
      portal: 'https://data.gov.uk',
    }),
    'ckan · ACME · Companies · https://data.gov.uk',
  );
  assert.equal(pipelineTitle({}), 'Pipeline');
});

test('pixel size is fixed', () => {
  assert.equal(pipelinePixelSize({ label: 'ACME' }), 6);
  assert.equal(pipelinePixelSize(null), 6);
});
