import test from 'node:test';
import assert from 'node:assert/strict';
import { radiusForShare, sectorize, territoryGaps } from './territory.js';

const rows = [
  {
    id: 'a',
    name: 'A',
    city: 'Paris',
    country: 'FR',
    lat: 48.8566,
    lon: 2.3522,
    sector: 'food',
    revenue: 100,
  },
  {
    id: 'b',
    name: 'B',
    city: 'Paris',
    country: 'FR',
    lat: 48.857,
    lon: 2.353,
    sector: 'food',
    revenue: 50,
  },
  {
    id: 'c',
    name: 'C',
    city: 'Lyon',
    country: 'FR',
    lat: 45.764,
    lon: 4.8357,
    sector: 'retail',
    employees: 10,
  },
  {
    id: 'd',
    name: 'D',
    city: 'Lyon',
    country: 'FR',
    lat: null,
    lon: null,
    sector: 'retail',
  },
];

test('cells aggregate what is located and count what is not', () => {
  const grid = sectorize(rows, { cellKm: 2 });
  assert.equal(grid.total, 3);
  assert.equal(grid.located, 3);
  assert.equal(grid.unlocated, 1);
  assert.equal(grid.cells.length, 2);
  const paris = grid.cells.find((cell) => cell.samples.includes('A'));
  assert.equal(paris.count, 2);
  assert.equal(paris.revenue, 150);
  assert.equal(paris.dominantSector, 'food');
  assert.ok(paris.share > 0.6);
});

test('a single cell is fully concentrated', () => {
  const grid = sectorize([rows[0]], { cellKm: 5 });
  assert.equal(grid.hhi, 1);
  assert.equal(grid.concentration, 'concentrée');
});

test('the cell key is stable for the same place and size', () => {
  const first = sectorize(rows, { cellKm: 3 }).cells[0].key;
  const second = sectorize([...rows].reverse(), { cellKm: 3 }).cells.find(
    (cell) => cell.count === 2,
  ).key;
  assert.equal(first, second);
});

test('gaps name the reference cities with no record, and rank the covered ones', () => {
  const gaps = territoryGaps({ rows, sector: null, country: 'FR' });
  assert.equal(gaps.coveredCities, 2);
  assert.ok(gaps.emptyCities.includes('Marseille'));
  assert.ok(!gaps.emptyCities.includes('Paris'));
  assert.ok(gaps.comparison.rows.length >= 2);
  assert.ok(gaps.comparison.rows.some((row) => row.name === 'Paris'));
});

test('the core radius grows with the share it must contain', () => {
  const narrow = radiusForShare(rows, 0.5);
  const wide = radiusForShare(rows, 1);
  assert.ok(wide.radiusKm >= narrow.radiusKm);
  assert.equal(radiusForShare([{ lat: null, lon: null }]), null);
});
