/* Le décodage GTFS-Realtime, sans réseau.
 *
 * Le flux est fabriqué octet par octet dans le test : un en-tête horodaté, un
 * véhicule avec position, un véhicule sans position. Le test vérifie le point
 * publié, les identifiants, le compteur d'écartés et le refus d'un corps qui
 * n'est pas un FeedMessage.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { decodeFeed, LAYER, readGtfsRtFeed } from './gtfsrt.mjs';
import { fields, readVarint } from './protobuf.mjs';

/** Un varint protobuf, sans dépendance. */
function varint(value) {
  const bytes = [];
  let rest = BigInt(value);
  do {
    let byte = Number(rest & 0x7fn);
    rest >>= 7n;
    if (rest) byte |= 0x80;
    bytes.push(byte);
  } while (rest);
  return Buffer.from(bytes);
}

/** Un champ protobuf : clé, puis valeur. */
function field(number, wireType, value) {
  const key = varint((number << 3) | wireType);
  if (wireType === 0) return Buffer.concat([key, varint(value)]);
  if (wireType === 2) {
    const body = Buffer.isBuffer(value) ? value : Buffer.from(String(value), 'utf8');
    return Buffer.concat([key, varint(body.length), body]);
  }
  if (wireType === 5) {
    const body = Buffer.alloc(4);
    body.writeFloatLE(Number(value), 0);
    return Buffer.concat([key, body]);
  }
  throw new Error(`type ${wireType} non géré par le test`);
}

function message(...parts) {
  return Buffer.concat(parts);
}

function feedMessage({ timestamp = 1_766_000_000, entities = [] } = {}) {
  const header = message(field(1, 2, '2.0'), field(3, 0, timestamp));
  return message(field(1, 2, header), ...entities.map((entity) => field(2, 2, entity)));
}

function vehicleEntity({ id, tripId, routeId, lat, lon, bearing, speed, timestamp, vehicleId }) {
  const trip = message(field(1, 2, tripId), field(5, 2, routeId));
  const parts = [field(1, 2, trip)];
  if (vehicleId) parts.push(field(8, 2, message(field(1, 2, vehicleId))));
  if (Number.isFinite(lat) && Number.isFinite(lon)) {
    const position = message(
      field(1, 5, lat),
      field(2, 5, lon),
      ...(Number.isFinite(bearing) ? [field(3, 5, bearing)] : []),
      ...(Number.isFinite(speed) ? [field(5, 5, speed)] : []),
    );
    parts.push(field(2, 2, position));
  }
  if (Number.isFinite(timestamp)) parts.push(field(5, 0, timestamp));
  const vehicle = message(...parts);
  return message(field(1, 2, id), field(4, 2, vehicle));
}

test('un varint se relit octet par octet', () => {
  const buffer = varint(300);
  assert.deepEqual([...buffer], [0xac, 0x02]);
  assert.equal(readVarint(buffer).value, 300n);
  assert.equal(readVarint(buffer).offset, 2);
});

test('le flux rend un point par véhicule positionné, et compte les autres', () => {
  const buffer = feedMessage({
    timestamp: 1_766_000_123,
    entities: [
      vehicleEntity({
        id: 'e1',
        tripId: 'T1',
        routeId: 'R1',
        lat: 44.8378,
        lon: -0.5792,
        bearing: 90,
        speed: 7.5,
        timestamp: 1_766_000_100,
        vehicleId: 'V1',
      }),
      vehicleEntity({ id: 'e2', tripId: 'T2', routeId: 'R2' }),
    ],
  });
  const decoded = decodeFeed(buffer);
  assert.equal(decoded.entities, 2);
  assert.equal(decoded.skipped, 1);
  assert.equal(decoded.feedTimestamp, 1_766_000_123);
  assert.equal(decoded.features.length, 1);
  const [feature] = decoded.features;
  assert.equal(feature.geometry.type, 'Point');
  assert.ok(Math.abs(feature.geometry.coordinates[0] - -0.5792) < 1e-4);
  assert.ok(Math.abs(feature.geometry.coordinates[1] - 44.8378) < 1e-4);
  assert.equal(feature.properties.id, 'e1');
  assert.equal(feature.properties.vehicle_id, 'V1');
  assert.equal(feature.properties.trip_id, 'T1');
  assert.equal(feature.properties.route_id, 'R1');
  assert.equal(feature.properties.timestamp, 1_766_000_100);
  assert.ok(Math.abs(feature.properties.speed - 7.5) < 1e-4);
});

test('une position nulle ou hors bornes est écartée, jamais posée', () => {
  const buffer = feedMessage({
    entities: [
      vehicleEntity({ id: 'nul', tripId: 'T', routeId: 'R', lat: 0, lon: 0 }),
      vehicleEntity({ id: 'hors', tripId: 'T', routeId: 'R', lat: 120, lon: 2 }),
    ],
  });
  const decoded = decodeFeed(buffer);
  assert.equal(decoded.features.length, 0);
  assert.equal(decoded.skipped, 2);
});

test('un corps qui n’est pas un FeedMessage est refusé', () => {
  assert.throws(() => decodeFeed(Buffer.from([0x0a, 0x05, 0x01])), /tronqué/);
  assert.throws(() => decodeFeed(Buffer.alloc(0)), /non GTFS-RT/);
});

test('readGtfsRtFeed lit le flux par le fetch injecté', async () => {
  const body = feedMessage({
    entities: [vehicleEntity({ id: 'e1', tripId: 'T1', routeId: 'R1', lat: 49.1, lon: -1.2 })],
  });
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    headers: { get: () => String(body.length) },
    arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length),
  });
  const collection = await readGtfsRtFeed({ fetchImpl, url: 'https://example.test/gtfs-rt' });
  assert.equal(collection.type, 'FeatureCollection');
  assert.equal(collection.features.length, 1);
  assert.equal(collection.entities, 1);
  assert.equal(collection.bytes, body.length);
});

test('la couche nomme sa source et son plafond', () => {
  assert.equal(LAYER.id, 'fr-gtfsrt-vehicles');
  assert.equal(LAYER.country, 'FR');
  assert.equal(LAYER.licence, 'Licence Ouverte 2.0 (jeu transport.data.gouv.fr)');
  assert.ok(LAYER.resourceUrl.startsWith('https://proxy.transport.data.gouv.fr/'));
  assert.equal(typeof LAYER.read, 'function');
});
