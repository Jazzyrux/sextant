import test from 'node:test';
import assert from 'node:assert/strict';
import { planTour } from './tour.js';
import { haversineKm } from '../agents/sectors.js';

const stops = [
  { id: '1', name: 'A', lat: 48.8566, lon: 2.3522 },
  { id: '2', name: 'B', lat: 48.87, lon: 2.36 },
  { id: '3', name: 'C', lat: 48.845, lon: 2.34 },
  { id: '4', name: 'D', lat: 48.9, lon: 2.4 },
];

function length(order) {
  let total = 0;
  for (let index = 1; index < order.length; index += 1)
    total += haversineKm(
      order[index - 1].lat,
      order[index - 1].lon,
      order[index].lat,
      order[index].lon,
    );
  return total;
}

test('every located stop is visited exactly once', () => {
  const tour = planTour(stops);
  assert.equal(tour.stops.length, 4);
  assert.deepEqual(new Set(tour.stops.map((stop) => stop.name)).size, 4);
  assert.equal(tour.legs.length, 3);
  assert.equal(tour.basis, 'estimated');
  assert.ok(tour.km > 0);
});

test('the route is no longer than the input order', () => {
  const tour = planTour(stops);
  const planned = tour.stops.map((stop) => ({ lat: stop.lat, lon: stop.lon }));
  assert.ok(length(planned) <= length(stops) + 1e-6);
});

test('the start point opens the route and the return leg closes it', () => {
  const tour = planTour([...stops].slice(0, 2), {
    start: { lat: 48.85, lon: 2.3, name: 'Dépôt' },
    returnToStart: true,
    speedKmH: 30,
  });
  assert.equal(tour.stops[0].name, 'Dépôt');
  assert.equal(tour.legs.at(-1).return, true);
  assert.equal(tour.speedKmH, 30);
  assert.ok(tour.minutes > 0);
});

test('stops without coordinates are dropped and an empty plan says so', () => {
  const tour = planTour([
    { name: 'Sans adresse', lat: 1, lon: null },
    ...stops.slice(0, 1),
  ]);
  assert.equal(tour.stops.length, 1);
  const empty = planTour([{ name: 'Sans adresse' }]);
  assert.equal(empty.stops.length, 0);
  assert.equal(empty.km, 0);
});

test('maxStops caps the number of visits', () => {
  const tour = planTour(stops, { maxStops: 2 });
  assert.equal(tour.stops.length, 2);
});
