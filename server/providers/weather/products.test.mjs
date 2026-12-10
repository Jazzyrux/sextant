import test from 'node:test';
import assert from 'node:assert/strict';

import { PRODUCTS, weatherProductCatalog } from './products.js';
import { createWeatherHandler } from './handler.js';

function fakeResponse() {
  return {
    status: 0,
    headers: null,
    body: '',
    writeHead(status, headers) {
      this.status = status;
      this.headers = headers;
    },
    end(chunk) {
      this.body += String(chunk ?? '');
    },
    once() {},
    removeListener() {},
  };
}

const service = {
  products: () => weatherProductCatalog(),
  manifest: async () => ({ schemaVersion: 1 }),
  image: async () => Buffer.alloc(0),
};

test('le catalogue reprend les quatre produits déclarés, sans rien inventer', () => {
  const catalog = weatherProductCatalog();
  assert.equal(catalog.schemaVersion, 1);
  assert.deepEqual(
    catalog.products.map((product) => product.id),
    Object.keys(PRODUCTS),
  );
  for (const product of catalog.products) {
    const spec = PRODUCTS[product.id];
    assert.equal(product.title, spec.title);
    assert.equal(product.coverage, spec.coverage);
    assert.equal(product.description, spec.description);
    assert.deepEqual(product.image, spec.image);
    assert.equal(typeof product.attribution, 'string');
  }
});

test('la route de catalogue répond 200 avec le catalogue', async () => {
  const handler = createWeatherHandler(service);
  const res = fakeResponse();
  await handler({ method: 'GET', url: '/products' }, res);
  assert.equal(res.status, 200);
  const body = JSON.parse(res.body);
  assert.deepEqual(
    body.products.map((product) => product.id),
    Object.keys(PRODUCTS),
  );
});

test('la route de catalogue refuse tout paramètre', async () => {
  const handler = createWeatherHandler(service);
  const res = fakeResponse();
  await handler({ method: 'GET', url: '/products?product=radar' }, res);
  assert.equal(res.status, 400);
  assert.equal(JSON.parse(res.body).error, 'invalid_weather_query');
});

test('une route inconnue reste 404', async () => {
  const handler = createWeatherHandler(service);
  const res = fakeResponse();
  await handler({ method: 'GET', url: '/catalog' }, res);
  assert.equal(res.status, 404);
  assert.equal(JSON.parse(res.body).error, 'not_found');
});
