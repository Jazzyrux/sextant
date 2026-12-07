import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectGroupSnapshot,
  collectSnapshot,
  decodeGtfsRt,
  fetchOpenMeteo,
  fetchOsem,
  fetchSensorCommunity,
  gtfsRtFeatures,
  normalizeGeoJson,
  normalizeJmaQuakes,
  normalizeSmhiStations,
  normalizeRecords,
  normalizeStationReadings,
  normalizeStationSeries,
  protobufFields,
  readSse,
} from './adapters.mjs';
import {
  inferProtocol,
  isRealtime,
  refreshIntervalMs,
  requiresKey,
} from './protocols.mjs';

/* --------------------------- citizen + forecast -------------------------- */

test('Sensor.Community merges hardware rows by location and converts Pa', async () => {
  const payload = [
    {
      timestamp: '2026-12-02 22:45:00',
      sensor: { id: 1, sensor_type: { name: 'BME280' } },
      location: { id: 61317, latitude: '52.4998', longitude: '13.3046', country: 'DE' },
      sensordatavalues: [
        { value_type: 'temperature', value: '4.07' },
        { value_type: 'humidity', value: '90.00' },
        { value_type: 'pressure', value: '102490.31' },
      ],
    },
    {
      timestamp: '2026-12-02 22:50:00',
      sensor: { id: 2, sensor_type: { name: 'SDS011' } },
      location: { id: 61317, latitude: '52.4998', longitude: '13.3046', country: 'DE' },
      sensordatavalues: [
        { value_type: 'P1', value: '17.63' },
        { value_type: 'P2', value: '6.90' },
      ],
    },
    {
      timestamp: '2026-12-02 22:50:00',
      sensor: { id: 3, sensor_type: { name: 'SDS011' } },
      location: { id: 42, latitude: '52.51', longitude: '13.32', country: 'DE' },
      sensordatavalues: [{ value_type: 'P1', value: '9.5' }],
    },
    {
      sensor: { id: 4 },
      location: { id: 99, latitude: null, longitude: '13.3' },
      sensordatavalues: [],
    },
  ];
  const snapshot = await fetchSensorCommunity('https://sensor.test/box', {
    fetchImpl: async () => ({ ok: true, json: async () => payload }),
  });
  assert.equal(snapshot.features.length, 2);
  assert.equal(snapshot.meta.rows, 4);
  assert.equal(snapshot.meta.locations, 2);
  const [first, second] = snapshot.features;
  assert.equal(first.id, 'sc-42');
  assert.equal(second.id, 'sc-61317');
  assert.equal(second.props.temperature, 4.07);
  assert.equal(second.props.humidity, 90);
  assert.equal(second.props.pressure, 1024.9);
  assert.equal(second.props.pm10, 17.63);
  assert.equal(second.props.pm25, 6.9);
  assert.equal(second.at, '2026-12-02T22:50:00Z');
  assert.match(second.props.hardware, /BME280/);
  assert.match(second.props.hardware, /SDS011/);
});

test('Open-Meteo reads current fields and the +6 h hourly step', async () => {
  const start = Date.parse('2026-12-02T00:00:00Z');
  const times = Array.from({ length: 48 }, (_, index) =>
    new Date(start + index * 3_600_000).toISOString().slice(0, 16),
  );
  const hourly = times.map(() => 0);
  hourly[29] = 12.3;
  const rain = times.map(() => 0);
  rain[29] = 0.4;
  const payload = [
    {
      latitude: 52.5126,
      longitude: 13.4195,
      current: {
        time: '2026-12-02T22:45',
        temperature_2m: 4.5,
        relative_humidity_2m: 82,
        precipitation: 0,
        cloud_cover: 100,
        wind_speed_10m: 7.9,
        surface_pressure: 1025.3,
      },
      hourly: { time: times, temperature_2m: hourly, precipitation: rain },
    },
    {
      latitude: 48.85,
      longitude: 2.35,
      current: { time: '2026-12-02T22:45', temperature_2m: 7 },
    },
  ];
  const urls = [];
  const snapshot = await fetchOpenMeteo(
    {
      points: [
        { id: 'berlin', name: 'Berlin', lat: 52.52, lon: 13.405 },
        { id: 'paris', name: 'Paris', lat: 48.8566, lon: 2.3522 },
      ],
    },
    {
      fetchImpl: async (url) => {
        urls.push(url);
        return { ok: true, json: async () => payload };
      },
    },
  );
  assert.match(urls[0], /latitude=52.52%2C48.8566/);
  assert.equal(snapshot.features.length, 2);
  assert.equal(snapshot.meta.horizonHours, 6);
  const [berlin, paris] = snapshot.features;
  assert.equal(berlin.id, 'open-meteo-berlin');
  assert.equal(berlin.props.temperature, 4.5);
  assert.equal(berlin.props.pressure, 1025.3);
  assert.equal(berlin.props.temperature_6h, 12.3);
  assert.equal(berlin.props.precipitation_6h, 0.4);
  assert.equal(paris.props.temperature, 7);
  assert.equal(paris.props.temperature_6h, undefined);
});

/* --------------------------- protobuf helpers --------------------------- */

function varint(value) {
  const bytes = [];
  let rest = value;
  while (rest > 0x7f) {
    bytes.push((rest & 0x7f) | 0x80);
    rest = Math.floor(rest / 128);
  }
  bytes.push(rest);
  return Buffer.from(bytes);
}

const tag = (field, wire) => varint((field << 3) | wire);
const delimited = (field, payload) =>
  Buffer.concat([tag(field, 2), varint(payload.length), payload]);
const floatField = (field, value) => {
  const buffer = Buffer.alloc(5);
  buffer[0] = (field << 3) | 5;
  buffer.writeFloatLE(value, 1);
  return buffer;
};
const uintField = (field, value) =>
  Buffer.concat([tag(field, 0), varint(value)]);
const stringField = (field, value) =>
  delimited(field, Buffer.from(value, 'utf8'));

test('un message GTFS-RT minimal rend une position de véhicule', () => {
  const position = Buffer.concat([
    floatField(1, 48.8566),
    floatField(2, 2.3522),
    floatField(4, 12.5),
  ]);
  const descriptor = stringField(1, 'bus-42');
  const vehicle = Buffer.concat([
    delimited(2, position),
    uintField(5, 1_764_000_000),
    delimited(7, descriptor),
  ]);
  const entity = Buffer.concat([stringField(1, 'e1'), delimited(4, vehicle)]);
  const feed = delimited(2, entity);

  const decoded = decodeGtfsRt(feed);
  assert.equal(decoded.vehicles.length, 1);
  const [first] = decoded.vehicles;
  assert.equal(first.id, 'e1');
  assert.ok(Math.abs(first.lat - 48.8566) < 0.001);
  assert.ok(Math.abs(first.lon - 2.3522) < 0.001);
  assert.equal(first.at, 1_764_000_000);

  const { features, meta } = gtfsRtFeatures(decoded);
  assert.equal(features[0].id, 'e1');
  assert.equal(meta.protocol, 'gtfs-rt');
});

test('le lecteur protobuf refuse un type de champ inconnu', () => {
  const broken = Buffer.from([0x0f, 0x00]);
  assert.throws(() => protobufFields(broken), /protobuf/);
});

/* ------------------------------ GeoJSON -------------------------------- */

test('un FeatureCollection est normalisée en points tracables', () => {
  const payload = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        id: 'a',
        geometry: { type: 'Point', coordinates: [2.35, 48.85] },
        properties: { mag: 4.1 },
      },
      {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [] },
        properties: {},
      },
    ],
  };
  const features = normalizeGeoJson(payload);
  assert.equal(features.length, 2);
  assert.equal(features[0].lat, 48.85);
  assert.equal(features[0].lon, 2.35);
  // A polygon keeps an anchor at the centroid of its outer ring.
  assert.equal(features[1].lat, null);
});

test('un polygone garde un point d’ancrage au centroïde de son anneau', () => {
  const payload = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [2, 48],
              [4, 48],
              [4, 50],
              [2, 50],
              [2, 48],
            ],
          ],
        },
        properties: { feu: 'x' },
      },
    ],
  };
  const [feature] = normalizeGeoJson(payload);
  assert.equal(feature.lat, 48.8);
  assert.equal(feature.lon, 2.8);
});

test('des enregistrements à latitude/longitude variables sont acceptés', () => {
  const rows = normalizeRecords([
    { stationId: 's1', latitude: '50.1', longitude: '4.2' },
  ]);
  assert.equal(rows[0].lat, 50.1);
  assert.equal(rows[0].lon, 4.2);
});

/* -------------------------------- SSE ----------------------------------- */

test('un flux SSE rend ses messages JSON dans l’ordre', async () => {
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('data: {"a":1}\n\n'));
      controller.enqueue(
        new TextEncoder().encode('event: x\ndata: {"b":2}\n\n'),
      );
      controller.close();
    },
  });
  const fetchImpl = async () =>
    new Response(stream, {
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
    });
  const events = await readSse('https://example.org/stream', {
    fetchImpl,
    timeoutMs: 2_000,
  });
  assert.deepEqual(events, [{ a: 1 }, { b: 2 }]);
});

/* ----------------------------- protocoles ------------------------------- */

test('le protocole est déduit sans réécrire l’URL historique', () => {
  assert.equal(inferProtocol({ url: 'https://x/wms?SERVICE=WMS' }), 'ogc');
  assert.equal(inferProtocol({ url: 'https://x/feed.geojson' }), 'geojson');
  assert.equal(inferProtocol({ url: 'https://x/data.csv' }), 'http-text');
  assert.equal(
    inferProtocol({ url: 'https://x/api?format=json' }),
    'http-json',
  );
  assert.equal(inferProtocol({ url: 'wss://x', protocol: 'ws' }), 'ws');
});

test('la cadence pilote le caractère temps réel et l’intervalle', () => {
  assert.equal(isRealtime({ cadence: 'temps réel' }), true);
  assert.equal(isRealtime({ cadence: '10 s' }), true);
  assert.equal(isRealtime({ cadence: 'mensuel' }), false);
  assert.equal(refreshIntervalMs({ cadence: 'temps réel' }), 15_000);
  assert.equal(refreshIntervalMs({ cadence: '5 min' }), 300_000);
  assert.equal(refreshIntervalMs({ cadence: 'quotidien' }), 86_400_000);
});

test('l’accès libre ne réclame pas de clé, le reste si', () => {
  assert.equal(requiresKey({ auth: 'Libre' }), false);
  assert.equal(requiresKey({ auth: 'Libre (User-Agent)' }), false);
  assert.equal(requiresKey({ auth: 'Clé gratuite' }), true);
});

test('an openSenseMap box becomes one point with its last sensor values', async () => {
  const box = {
    _id: 'box-1',
    name: 'Jardin',
    lastMeasurementAt: '2026-12-02T06:00:00.000Z',
    currentLocation: { type: 'Point', coordinates: [2.35, 48.86] },
    sensors: [
      { title: 'Temperatur', lastMeasurement: { value: '12.5' } },
      { title: 'rel. Feuchte', lastMeasurement: { value: '80' } },
      { title: 'PM2.5', lastMeasurement: { value: 'n/a' } },
    ],
  };
  const snapshot = await fetchOsem('https://api.opensensemap.org/boxes/box-1', {
    fetchImpl: async () => ({ ok: true, json: async () => box }),
  });
  assert.equal(snapshot.features.length, 1);
  assert.equal(snapshot.features[0].lat, 48.86);
  assert.equal(snapshot.features[0].lon, 2.35);
  assert.equal(snapshot.features[0].props.Temperatur, 12.5);
  assert.equal(snapshot.features[0].props.sensors, 2);
  assert.equal(snapshot.meta.protocol, 'osem');
});

test('nested, prefixed and string coordinates are all read', () => {
  const rows = normalizeRecords([
    { id: 'a', location: { latitude: '49.956', longitude: '8.636' } },
    { id: 'b', point: '[-0.214323,51.465613]' },
    { id: 'c', station_latitude: '50.947', station_longitude: '2.716' },
    { id: 'd', geometry: { type: 'Point', coordinates: [4.35, 50.85] } },
    { id: 'e', name: 'no point', latitude: null, longitude: null },
  ]);
  assert.deepEqual(
    rows.map((row) => [row.lat, row.lon]),
    [
      [49.956, 8.636],
      [51.465613, -0.214323],
      [50.947, 2.716],
      [50.85, 4.35],
      [null, null],
    ],
  );
});

test('a tabular payload with a header row is read as records', () => {
  const rows = normalizeRecords([
    ['station_name', 'station_latitude', 'station_longitude'],
    ['Alveringem', '50.9470143731168', '2.71632534672038'],
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].props.station_name, 'Alveringem');
  assert.equal(rows[0].lat, 50.9470143731168);
  assert.equal(rows[0].lon, 2.71632534672038);
});

test('NEA readings are joined to their station catalogue', () => {
  const features = normalizeStationReadings({
    metadata: {
      reading_unit: 'deg C',
      stations: [
        {
          id: 'S106',
          name: 'Jalan Noordin (Pulau Ubin)',
          location: { latitude: 1.4168, longitude: 103.9673 },
        },
        { id: 'S80', location: { latitude: 1.35, longitude: 103.7 } },
      ],
    },
    items: [
      {
        timestamp: '2026-12-02T17:50:00+08:00',
        readings: [
          { station_id: 'S106', value: 31 },
          { station_id: 'S80', value: 32 },
        ],
      },
    ],
  });
  assert.equal(features.length, 2);
  assert.equal(features[0].props.value, 31);
  assert.equal(features[0].props.unit, 'deg C');
  assert.equal(features[0].lat, 1.4168);
});

test('a USGS geomagnetic series collapses to its observatory', () => {
  const features = normalizeStationSeries({
    metadata: {
      intermagnet: {
        imo: {
          iaga_code: 'BOU',
          name: 'Boulder',
          coordinates: [-105.237, 40.137, 1682],
        },
      },
      generated: '2026-12-02T09:53:29Z',
    },
    values: [{ id: 'X' }, { id: 'Y' }, { id: 'Z' }],
  });
  assert.equal(features.length, 1);
  assert.equal(features[0].lat, 40.137);
  assert.equal(features[0].lon, -105.237);
  assert.equal(features[0].props.name, 'Boulder');
  assert.equal(features[0].props.elements, 'X · Y · Z');
});

test('JMA quakes publish their epicentre through cod', () => {
  const features = normalizeJmaQuakes([
    {
      eid: '20261202030627',
      cod: '+40.9+142.1-50000/',
      anm: '青森県東方沖',
      en_anm: 'Off the east Coast of Aomori Prefecture',
      mag: '3.5',
      maxi: '1',
      at: '2026-12-02T03:06:00+09:00',
    },
    { eid: 'no-extremity', cod: '' },
  ]);
  assert.equal(features.length, 2);
  assert.equal(features[0].lat, 40.9);
  assert.equal(features[0].lon, 142.1);
  assert.equal(
    features[0].props.name,
    'Off the east Coast of Aomori Prefecture',
  );
  assert.equal(features[0].props.magnitude, 3.5);
  assert.equal(features[0].props.depthKm, 50);
  assert.equal(features[0].props.maxIntensity, '1');
  assert.equal(features[1].lat, null);
});

test('the JMA layer collects drawable points through the shared adapter', async () => {
  const snapshot = await collectSnapshot(
    {
      id: 'jma-quake',
      family: 'Météo et aléas',
      protocol: 'http-json',
      url: 'https://www.jma.go.jp/bosai/quake/data/list.json',
    },
    {
      fetchImpl: async () => ({
        ok: true,
        json: async () => [
          { eid: 'a', cod: '+35.0+139.0-10000/', mag: '4.1', anm: 'Test' },
        ],
      }),
    },
  );
  assert.equal(snapshot.features.length, 1);
  assert.equal(snapshot.features[0].lat, 35);
  assert.equal(snapshot.features[0].lon, 139);
  assert.equal(snapshot.meta.shape, 'jma-quake');
});

test('a grouped layer polls only its sampled window, not every member', async () => {
  const seen = [];
  const snapshot = await collectGroupSnapshot(
    {
      protocol: 'osem',
      sample: 3,
      updateIntervalMs: 300_000,
      urls: Array.from(
        { length: 10 },
        (_, index) => `https://example.test/${index}`,
      ),
    },
    {
      fetchImpl: async (url) => {
        seen.push(url);
        return {
          ok: true,
          json: async () => ({
            _id: url,
            currentLocation: { coordinates: [0, 0] },
            sensors: [],
          }),
        };
      },
    },
  );
  assert.equal(seen.length, 3);
  assert.equal(new Set(seen).size, 3);
  assert.equal(snapshot.meta.members, 3);
  assert.equal(snapshot.meta.available, 10);
  assert.equal(snapshot.meta.sampled, true);
});

test('SMHI station sets join into one weather reading per station', () => {
  const temperature = {
    station: [
      {
        key: '188790',
        name: 'Abisko Aut',
        latitude: 68.3538,
        longitude: 18.8164,
        value: [
          { date: 1796212800000, value: '-2.4' },
          { date: 1796216400000, value: '-1.7' },
        ],
      },
      {
        key: '999999',
        name: 'No coordinates',
        latitude: null,
        longitude: null,
        value: [{ date: 1796216400000, value: '3' }],
      },
    ],
  };
  const precipitation = {
    station: [
      {
        key: '188790',
        name: 'Abisko Aut',
        latitude: 68.3538,
        longitude: 18.8164,
        value: [{ date: 1796216400000, value: '1.6' }],
      },
    ],
  };
  const cloud = {
    station: [
      {
        key: '188790',
        name: 'Abisko Aut',
        latitude: 68.3538,
        longitude: 18.8164,
        // One station reporting octas 6 (75 %) and one "not observable" 9.
        value: [{ date: 1796216400000, value: '6' }],
      },
      {
        key: '188790',
        name: 'Abisko Aut',
        latitude: 68.3538,
        longitude: 18.8164,
        value: [{ date: 1796216500000, value: '9' }],
      },
    ],
  };
  const snapshot = normalizeSmhiStations({ temperature, precipitation, cloud });
  assert.equal(snapshot.features.length, 1);
  const feature = snapshot.features[0];
  assert.equal(feature.id, 'smhi-188790');
  assert.equal(feature.lat, 68.3538);
  assert.deepEqual(feature.props, {
    station: 'Abisko Aut',
    temperature: -1.7,
    precipitation: 1.6,
    cloud_cover: 75,
  });
  assert.equal(snapshot.meta.count, 1);
});
