/**
 * Adaptateurs de collecte. Un seul contrat de sortie pour tous les protocoles :
 *
 *   { features: [{ id, lat, lon, at, props }], meta: { protocol, count, at } }
 *
 * Les protocoles poussés (SSE, WebSocket, MQTT) rendent la main par lots : la
 * couche Sextant ne lit jamais un flux sans borne, elle rafraîchit un instantané.
 */

const DEFAULT_UA = 'Sextant-live/1.0 (+https://sextant.local; live source)';

function deadline(ms, signal) {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new Error(`deadline ${ms}ms`)),
    ms,
  );
  if (signal)
    signal.addEventListener('abort', () => controller.abort(signal.reason), {
      once: true,
    });
  return { signal: controller.signal, done: () => clearTimeout(timer) };
}

function pointOf(feature) {
  const geometry = feature?.geometry;
  if (!geometry) return null;
  if (geometry.type === 'Point') {
    const [lon, lat] = geometry.coordinates || [];
    return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
  }
  // Polygons are plotted as perimeters, but the panel still needs one anchor:
  // the centroid of the outer ring is enough to fly to the feature.
  if (geometry.type === 'Polygon' || geometry.type === 'MultiPolygon') {
    const ring =
      geometry.type === 'Polygon'
        ? geometry.coordinates?.[0]
        : geometry.coordinates?.[0]?.[0];
    if (!Array.isArray(ring) || ring.length === 0) return null;
    const points = ring.filter(
      (pair) => Number.isFinite(pair?.[0]) && Number.isFinite(pair?.[1]),
    );
    if (!points.length) return null;
    const lon = points.reduce((sum, pair) => sum + pair[0], 0) / points.length;
    const lat = points.reduce((sum, pair) => sum + pair[1], 0) / points.length;
    return { lat, lon };
  }
  return null;
}

/** Normalise a GeoJSON FeatureCollection into the layer feature shape. */
export function normalizeGeoJson(payload, { idPrefix = 'f' } = {}) {
  const features = Array.isArray(payload?.features) ? payload.features : [];
  return features.map((feature, index) => {
    const point = pointOf(feature);
    const props = feature.properties || {};
    return {
      id: String(feature.id ?? props.id ?? `${idPrefix}-${index}`),
      lat: point?.lat ?? null,
      lon: point?.lon ?? null,
      at: props.timestamp || props.time || props.updated || null,
      props,
    };
  });
}

const LAT_KEY = /(^|_)(lat|latitude)$/i;
const LON_KEY = /(^|_)(lon|lng|longitude)$/i;
const NESTED_COORDINATE_KEYS = Object.freeze([
  'location',
  'position',
  'point',
  'coordinates',
  'geometry',
  'geom',
  'centroid',
]);

function numeric(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/**
 * Coordinates from any published dialect: a GeoJSON-ish `[lon, lat]` array, a
 * `{coordinates: [...]}` geometry, a `{lat, lon}` object, or TfL's `point`
 * string `"[-0.21,51.46]"`. Kept here rather than per source because every open
 * data portal picks one of these shapes.
 */
function coordinatePair(value, depth = 0) {
  if (value === null || value === undefined || depth > 3) return null;
  if (Array.isArray(value)) {
    if (value.length < 2) return null;
    const lon = numeric(value[0]);
    const lat = numeric(value[1]);
    return lon === null || lat === null ? null : { lat, lon };
  }
  if (typeof value === 'string') {
    if (!value.trim().startsWith('[')) return null;
    try {
      return coordinatePair(JSON.parse(value), depth + 1);
    } catch {
      return null;
    }
  }
  if (typeof value !== 'object') return null;
  if (Array.isArray(value.coordinates))
    return coordinatePair(value.coordinates, depth + 1);
  const lat = numeric(value.lat ?? value.latitude);
  const lon = numeric(value.lon ?? value.lng ?? value.longitude);
  return lat === null || lon === null ? null : { lat, lon };
}

/**
 * KiWIS and several CKAN exports answer an array of arrays whose first row is
 * the header. Reading it as records keeps the coordinates the header names
 * (`station_latitude`, `station_longitude`) usable by the same projection.
 */
function tabularRecords(rows) {
  if (!Array.isArray(rows) || rows.length < 2) return rows;
  const [header, ...rest] = rows;
  if (
    !Array.isArray(header) ||
    !header.every((cell) => typeof cell === 'string')
  )
    return rows;
  if (!Array.isArray(rest[0])) return rows;
  return rest.map((cells) =>
    Object.fromEntries(header.map((key, index) => [key, cells[index]])),
  );
}

/** Normalise an array of records carrying latitude/longitude-ish fields. */
export function normalizeRecords(
  rows,
  { latKeys = ['lat', 'latitude'], lonKeys = ['lon', 'lng', 'longitude'] } = {},
) {
  if (!Array.isArray(rows)) return [];
  return tabularRecords(rows).map((row, index) => {
    let lat = latKeys.map((key) => numeric(row?.[key])).find((v) => v !== null);
    let lon = lonKeys.map((key) => numeric(row?.[key])).find((v) => v !== null);
    if (lat === undefined || lon === undefined) {
      for (const key of NESTED_COORDINATE_KEYS) {
        const pair = coordinatePair(row?.[key]);
        if (!pair) continue;
        if (lat === undefined) lat = pair.lat;
        if (lon === undefined) lon = pair.lon;
        if (lat !== undefined && lon !== undefined) break;
      }
    }
    if (lat === undefined || lon === undefined) {
      // Flattened or prefixed columns (`station_latitude`), still selected by
      // what the name means rather than by a per-source list.
      for (const [key, value] of Object.entries(row || {})) {
        if (value !== null && typeof value === 'object') continue;
        if (lat === undefined && LAT_KEY.test(key)) lat = numeric(value) ?? lat;
        if (lon === undefined && LON_KEY.test(key)) lon = numeric(value) ?? lon;
      }
    }
    return {
      id: String(
        row?.id ??
          row?.stationId ??
          row?.station_id ??
          row?.station_no ??
          index,
      ),
      lat: lat === undefined ? null : lat,
      lon: lon === undefined ? null : lon,
      at: row?.timestamp || row?.time || null,
      props: row || {},
    };
  });
}

/**
 * NEA (Singapore) environment endpoints separate the catalogue from the
 * readings: `metadata.stations` carries each station's point, `items[].readings`
 * the values. Joining them here is one shared dialect for all four NEA feeds.
 */
export function normalizeStationReadings(payload) {
  const catalogue = payload?.metadata?.stations;
  const stations = Array.isArray(catalogue)
    ? catalogue
    : Object.values(catalogue || {});
  const latest = Array.isArray(payload?.items) ? payload.items.at(-1) : null;
  const readings = Array.isArray(latest?.readings) ? latest.readings : [];
  const byStation = new Map(readings.map((row) => [row?.station_id, row]));
  return stations
    .map((station) => {
      const pair = coordinatePair(station?.location || station);
      if (!pair) return null;
      const reading = byStation.get(station?.id);
      return {
        id: String(station?.id ?? station?.device_id ?? ''),
        lat: pair.lat,
        lon: pair.lon,
        at: latest?.timestamp || null,
        props: {
          name: station?.name || station?.id || '',
          value: reading?.value ?? null,
          unit: payload?.metadata?.reading_unit || '',
        },
      };
    })
    .filter(Boolean);
}

/**
 * USGS geomagnetic data publishes one series per element at a shared station
 * point (`metadata.intermagnet.imo.coordinates` = [lon, lat, altitude]).
 * Collapsing the series to its station keeps the observatory on the globe.
 */
export function normalizeStationSeries(payload) {
  const imo = payload?.metadata?.intermagnet?.imo;
  const pair = coordinatePair(imo?.coordinates);
  if (!pair) return [];
  const elements = (payload?.values || [])
    .map((series) => series?.metadata?.element || series?.id)
    .filter(Boolean);
  return [
    {
      id: String(imo.iaga_code || imo.code || imo.name || 'station'),
      lat: pair.lat,
      lon: pair.lon,
      at: payload?.metadata?.generated || null,
      props: {
        name: imo.name || imo.iaga_code || '',
        code: imo.iaga_code || '',
        elements: elements.join(' · '),
      },
    },
  ];
}

/**
 * JMA Bosai quakes carry the epicentre in `cod` (`+40.9+142.1-50000/`: degrees
 * and metres of depth) instead of lat/lon fields, so the flat-record reader
 * would produce points-less rows. Parsing that one published field is what
 * makes the Japanese layer drawable.
 */
export function normalizeJmaQuakes(rows) {
  if (!Array.isArray(rows)) return [];
  return rows.map((row, index) => {
    const match =
      /^\s*([+-]\d+(?:\.\d+)?)\s*([+-]\d+(?:\.\d+)?)\s*([+-]\d+)?/.exec(
        String(row?.cod || ''),
      );
    const lat = match ? Number(match[1]) : null;
    const lon = match ? Number(match[2]) : null;
    const depthM = match?.[3] === undefined ? null : Number(match[3]);
    return {
      id: String(row?.eid ?? row?.json ?? `jma-quake-${index}`),
      lat,
      lon,
      at: row?.at || row?.rdt || null,
      props: {
        name: row?.en_anm || row?.anm || row?.en_ttl || row?.ttl || '',
        magnitude: Number.isFinite(Number(row?.mag)) ? Number(row.mag) : null,
        // JMA publishes depth below sea level as a negative metre count.
        depthKm: depthM === null ? null : Math.abs(depthM) / 1000,
        maxIntensity: row?.maxi ?? null,
        at: row?.at || null,
      },
    };
  });
}

const JMA_QUAKE_URL = /jma\.go\.jp\/bosai\/quake/i;

export async function fetchJson(
  url,
  { fetchImpl = globalThis.fetch, timeoutMs = 12_000, signal, headers } = {},
) {
  const guard = deadline(timeoutMs, signal);
  try {
    const response = await fetchImpl(url, {
      signal: guard.signal,
      headers: {
        'user-agent': DEFAULT_UA,
        accept: 'application/json',
        ...headers,
      },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status} ${url}`);
    return await response.json();
  } finally {
    guard.done();
  }
}

export async function fetchText(
  url,
  { fetchImpl = globalThis.fetch, timeoutMs = 12_000, signal, headers } = {},
) {
  const guard = deadline(timeoutMs, signal);
  try {
    const response = await fetchImpl(url, {
      signal: guard.signal,
      headers: { 'user-agent': DEFAULT_UA, ...headers },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status} ${url}`);
    return await response.text();
  } finally {
    guard.done();
  }
}

export async function fetchGeoJson(url, options = {}) {
  const payload = await fetchJson(url, {
    ...options,
    headers: {
      accept: 'application/geo+json, application/json',
      ...options.headers,
    },
  });
  return { features: normalizeGeoJson(payload), meta: { protocol: 'geojson' } };
}

/**
 * Read a Server-Sent Events stream until `maxEvents` messages or the deadline.
 * Wikimedia EventStreams and most CAP/notification feeds speak this dialect.
 */
export async function readSse(
  url,
  {
    fetchImpl = globalThis.fetch,
    timeoutMs = 20_000,
    maxEvents = 25,
    signal,
  } = {},
) {
  const guard = deadline(timeoutMs, signal);
  const events = [];
  try {
    const response = await fetchImpl(url, {
      signal: guard.signal,
      headers: { 'user-agent': DEFAULT_UA, accept: 'text/event-stream' },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status} ${url}`);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (events.length < maxEvents) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let boundary = buffer.indexOf('\n\n');
      while (boundary !== -1) {
        const chunk = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const data = chunk
          .split('\n')
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trim())
          .join('\n');
        if (data) {
          try {
            events.push(JSON.parse(data));
          } catch {
            events.push({ raw: data });
          }
        }
        boundary = buffer.indexOf('\n\n');
        if (events.length >= maxEvents) break;
      }
    }
    await reader.cancel().catch(() => {});
    return events;
  } finally {
    guard.done();
  }
}

/**
 * Open a WebSocket and collect up to `maxMessages` frames, then close.
 * Node 24 ships a global WebSocket, so no dependency is required.
 */
export async function sampleWebSocket(
  url,
  { maxMessages = 5, timeoutMs = 15_000, protocols } = {},
) {
  const messages = [];
  await new Promise((resolve, reject) => {
    const socket = new WebSocket(url, protocols);
    const timer = setTimeout(() => {
      socket.close();
      resolve();
    }, timeoutMs);
    socket.addEventListener('message', (event) => {
      try {
        messages.push(JSON.parse(event.data));
      } catch {
        messages.push({ raw: String(event.data).slice(0, 500) });
      }
      if (messages.length >= maxMessages) {
        clearTimeout(timer);
        socket.close();
        resolve();
      }
    });
    socket.addEventListener('error', () => {
      clearTimeout(timer);
      socket.close();
      reject(new Error(`WebSocket en échec: ${url}`));
    });
    socket.addEventListener('close', () => {
      clearTimeout(timer);
      resolve();
    });
  });
  return messages;
}

/**
 * MQTT over WebSocket needs the `mqtt` package, which this repository does not
 * ship: an optional dependency would be a second way to collect the same
 * broker, and the module checker refuses the computed import that would keep it
 * out of the bundle. A broker source therefore stops here with an actionable
 * message instead of pretending to collect.
 */
export function mqttSample() {
  throw new Error(
    "MQTT n'est pas branché : le paquet « mqtt » n'est pas une dépendance du dépôt",
  );
}

/* --------------------------------------------------------- openSenseMap  */

/** One openSenseMap box: its point and the last value of each sensor. */
export async function fetchOsem(url, options = {}) {
  const box = await fetchJson(url, options);
  const coordinates = box?.currentLocation?.coordinates;
  const values = {};
  const titles = [];
  for (const sensor of box?.sensors || []) {
    if (sensor?.title) titles.push(sensor.title);
    const value = Number(sensor?.lastMeasurement?.value);
    if (!sensor?.title || !Number.isFinite(value)) continue;
    values[sensor.title] = value;
  }
  const features =
    Array.isArray(coordinates) &&
    Number.isFinite(coordinates[0]) &&
    Number.isFinite(coordinates[1])
      ? [
          {
            id: String(box._id || url),
            lat: coordinates[1],
            lon: coordinates[0],
            at: box.lastMeasurementAt || null,
            props: {
              name: box.name || '',
              sensors: Object.keys(values).length,
              titles: titles.join(' · '),
              ...values,
            },
          },
        ]
      : [];
  return {
    features,
    meta: { protocol: 'osem', sensors: Object.keys(values).length },
  };
}

/* -------------------------------------------------- Sensor.Community (citizen) */

/**
 * Sensor.Community publishes one row per hardware sensor, so a single box can
 * appear several times (BME280 + SDS011). The layer needs one point per
 * location with all its readings: merge by location id, keep the latest
 * timestamp, and translate the published value types into the panel's measure
 * vocabulary (P1 = PM10, P2 = PM2.5, P0 = PM1, pressure in Pa → hPa).
 */
export async function fetchSensorCommunity(entry, options = {}) {
  const url = typeof entry === 'string' ? entry : entry.url;
  const rows = await fetchJson(url, options);
  const byLocation = new Map();
  const valueKeys = Object.freeze({
    P0: 'pm1',
    P1: 'pm10',
    P2: 'pm25',
    temperature: 'temperature',
    humidity: 'humidity',
    pressure: 'pressure',
  });
  // Volunteer hardware occasionally publishes a disconnected probe's sentinel
  // (-146 °C, 475 hPa). Those readings are not measurements of the place; keep
  // them out of the layer's ranges instead of painting them as extremes.
  const plausible = (key, value) => {
    if (key === 'temperature') return value >= -90 && value <= 80;
    if (key === 'humidity') return value >= 0 && value <= 100;
    if (key === 'pressure') return value >= 800 && value <= 1100;
    if (key === 'pm1' || key === 'pm10' || key === 'pm25')
      return value >= 0 && value <= 2000;
    return true;
  };
  for (const row of Array.isArray(rows) ? rows : []) {
    const location = row?.location || {};
    const lat = numeric(location.latitude);
    const lon = numeric(location.longitude);
    if (lat === null || lon === null) continue;
    const id = String(location.id ?? row?.sensor?.id ?? row?.id ?? '');
    if (!id) continue;
    let bucket = byLocation.get(id);
    if (!bucket) {
      bucket = {
        id,
        lat,
        lon,
        at: null,
        country: location.country || '',
        hardware: new Set(),
        values: {},
      };
      byLocation.set(id, bucket);
    }
    const sensor = row?.sensor?.sensor_type?.name;
    if (sensor) bucket.hardware.add(sensor);
    if (row?.timestamp) {
      const at = String(row.timestamp).replace(' ', 'T');
      const iso = at.endsWith('Z') ? at : `${at}Z`;
      if (!bucket.at || iso > bucket.at) bucket.at = iso;
    }
    for (const value of row?.sensordatavalues || []) {
      const key = valueKeys[value?.value_type];
      if (!key) continue;
      const number = numeric(value.value);
      if (number === null) continue;
      const converted =
        key === 'pressure' && number > 2000
          ? Math.round((number / 100) * 10) / 10
          : number;
      if (plausible(key, converted)) bucket.values[key] = converted;
    }
  }
  const features = [...byLocation.values()]
    .map((bucket) => ({
      id: `sc-${bucket.id}`,
      lat: bucket.lat,
      lon: bucket.lon,
      at: bucket.at,
      props: {
        name: `Capteur ${bucket.id}`,
        country: bucket.country,
        hardware: [...bucket.hardware].join(' · '),
        ...bucket.values,
      },
    }))
    .sort((left, right) => left.id.localeCompare(right.id));
  return {
    features,
    meta: {
      protocol: 'sensor-community',
      rows: Array.isArray(rows) ? rows.length : 0,
      locations: features.length,
    },
  };
}

/* ------------------------------------------------------- Open-Meteo forecast */

const OPEN_METEO_CURRENT = Object.freeze([
  'temperature_2m',
  'relative_humidity_2m',
  'precipitation',
  'cloud_cover',
  'wind_speed_10m',
  'surface_pressure',
]);
const OPEN_METEO_HOURLY = Object.freeze([
  'temperature_2m',
  'relative_humidity_2m',
  'precipitation',
  'cloud_cover',
  'wind_speed_10m',
  'surface_pressure',
]);
const OPEN_METEO_HISTORY = Object.freeze({
  temperature_2m: 'temperature',
  relative_humidity_2m: 'humidity',
  precipitation: 'precipitation',
  cloud_cover: 'cloud_cover',
  wind_speed_10m: 'wind',
  surface_pressure: 'pressure',
});
const OPEN_METEO_PAST_DAYS = 4;
const OPEN_METEO_HORIZON_HOURS = 6;

/**
 * Open-Meteo answers one object per requested coordinate. The layer asks for
 * today's current conditions plus the same fields at +6 h, so a forecast can be
 * crossed with the present in the bivariate view. Coordinates live in the
 * registry row (`points`), not in code.
 */
export async function fetchOpenMeteo(entry, options = {}) {
  const points = Array.isArray(entry?.points) ? entry.points : [];
  if (!points.length) throw new Error('Open-Meteo needs at least one point');
  const params = new URLSearchParams({
    latitude: points.map((point) => point.lat).join(','),
    longitude: points.map((point) => point.lon).join(','),
    current: OPEN_METEO_CURRENT.join(','),
    hourly: OPEN_METEO_HOURLY.join(','),
    past_days: String(OPEN_METEO_PAST_DAYS),
    forecast_days: '2',
    timezone: 'GMT',
  });
  const payload = await fetchJson(
    `https://api.open-meteo.com/v1/forecast?${params}`,
    options,
  );
  const rows = Array.isArray(payload) ? payload : [payload];
  const features = rows
    .map((row, index) => {
      const point = points[index] || {};
      const lat = numeric(row?.latitude) ?? numeric(point.lat);
      const lon = numeric(row?.longitude) ?? numeric(point.lon);
      if (lat === null || lon === null) return null;
      const current = row?.current || {};
      const currentTime =
        typeof current.time === 'string'
          ? current.time.length === 16
            ? `${current.time}:00Z`
            : `${current.time}Z`
          : null;
      const props = {
        name: point.name || point.id || `Point ${index + 1}`,
        temperature: numeric(current.temperature_2m),
        humidity: numeric(current.relative_humidity_2m),
        precipitation: numeric(current.precipitation),
        cloud_cover: numeric(current.cloud_cover),
        wind: numeric(current.wind_speed_10m),
        pressure: numeric(current.surface_pressure),
      };
      const times = Array.isArray(row?.hourly?.time) ? row.hourly.time : [];
      const stamps = times.map((time) => Date.parse(`${time}Z`));
      const base = Date.parse(currentTime || '');
      if (times.length && Number.isFinite(base)) {
        let currentIndex = 0;
        let currentBest = Infinity;
        stamps.forEach((stamp, position) => {
          if (!Number.isFinite(stamp)) return;
          const distance = Math.abs(stamp - base);
          if (distance < currentBest) {
            currentBest = distance;
            currentIndex = position;
          }
        });
        const target = base + OPEN_METEO_HORIZON_HOURS * 3_600_000;
        let index = -1;
        let best = Infinity;
        stamps.forEach((stamp, position) => {
          if (!Number.isFinite(stamp)) return;
          const distance = Math.abs(stamp - target);
          if (distance < best) {
            best = distance;
            index = position;
          }
        });
        const history = { time: times, currentIndex };
        for (const [field, prop] of Object.entries(OPEN_METEO_HISTORY)) {
          history[prop] = times.map((_, position) =>
            numeric(row.hourly?.[field]?.[position]),
          );
        }
        props.history = history;
        if (index >= 0) {
          for (const [field, prop] of Object.entries(OPEN_METEO_HISTORY)) {
            props[`${prop}_6h`] = numeric(row.hourly?.[field]?.[index]);
          }
        }
      }
      for (const key of Object.keys(props)) {
        if (props[key] === null) delete props[key];
      }
      return {
        id: `open-meteo-${point.id || index}`,
        lat,
        lon,
        at: currentTime,
        props,
      };
    })
    .filter(Boolean);
  return {
    features,
    meta: {
      protocol: 'open-meteo',
      points: features.length,
      horizonHours: OPEN_METEO_HORIZON_HOURS,
    },
  };
}

/* ------------------------------------------------------------------- GBFS  */

/**
 * GBFS: a discovery document names the feeds, `station_information` carries the
 * coordinates and `station_status` the live counts. One adapter serves every
 * system in the catalogue — no per-source code, only the published feeds.
 */
export async function fetchGbfs(url, options = {}) {
  const discovery = await fetchJson(url, options);
  const data = discovery?.data ?? {};
  const feeds = Array.isArray(data.feeds)
    ? data.feeds
    : (Object.values(data).find((value) => Array.isArray(value?.feeds))
        ?.feeds ?? []);
  const feedUrl = (name) => feeds.find((feed) => feed?.name === name)?.url;
  const informationUrl = feedUrl('station_information');
  if (!informationUrl)
    throw new Error(`GBFS without station_information: ${url}`);
  const information = await fetchJson(informationUrl, options);
  const stations = information?.data?.stations ?? [];
  let statuses = new Map();
  const statusUrl = feedUrl('station_status');
  if (statusUrl) {
    const status = await fetchJson(statusUrl, options);
    statuses = new Map(
      (status?.data?.stations ?? []).map((station) => [
        station.station_id,
        station,
      ]),
    );
  }
  const features = stations
    .filter(
      (station) =>
        Number.isFinite(station?.lat) && Number.isFinite(station?.lon),
    )
    .map((station) => {
      const live = statuses.get(station.station_id) || {};
      return {
        id: String(station.station_id),
        lat: station.lat,
        lon: station.lon,
        at: live.last_reported ?? null,
        props: {
          name: station.name,
          capacity: station.capacity ?? null,
          bikes: live.num_bikes_available ?? null,
          docks: live.num_docks_available ?? null,
          disabled: live.is_installed === false || live.is_disabled === true,
        },
      };
    });
  return {
    features,
    meta: {
      protocol: 'gbfs',
      stations: stations.length,
      withStatus: statuses.size,
    },
  };
}

/* ------------------------------------------------------------------ GTFS-RT */

function varint(buffer, offset) {
  let result = 0;
  let shift = 0;
  let cursor = offset;
  for (;;) {
    const byte = buffer[cursor];
    if (byte === undefined) throw new Error('varint tronqué');
    cursor += 1;
    result += (byte & 0x7f) * 2 ** shift;
    if ((byte & 0x80) === 0) break;
    shift += 7;
    if (shift > 63) throw new Error('varint trop long');
  }
  return [result, cursor];
}

/** Walk the protobuf wire format of one message level. */
export function protobufFields(buffer, start = 0, end = buffer.length) {
  const fields = [];
  let cursor = start;
  while (cursor < end) {
    const [tag, afterTag] = varint(buffer, cursor);
    cursor = afterTag;
    const field = tag >> 3;
    const wire = tag & 7;
    if (wire === 0) {
      const [value, next] = varint(buffer, cursor);
      cursor = next;
      fields.push({ field, wire, value });
    } else if (wire === 1) {
      fields.push({ field, wire, double: buffer.readDoubleLE(cursor) });
      cursor += 8;
    } else if (wire === 5) {
      fields.push({ field, wire, float: buffer.readFloatLE(cursor) });
      cursor += 4;
    } else if (wire === 2) {
      const [length, next] = varint(buffer, cursor);
      cursor = next;
      fields.push({
        field,
        wire,
        bytes: buffer.subarray(cursor, cursor + length),
      });
      cursor += length;
    } else {
      throw new Error(`type de champ protobuf non géré: ${wire}`);
    }
  }
  return fields;
}

const text = (bytes) => (bytes ? bytes.toString('utf8') : '');

function first(fields, field) {
  return fields.find((entry) => entry.field === field);
}

/**
 * Decode the three GTFS-RT messages we actually plot: vehicle positions,
 * trip updates and service alerts. No dependency: the wire format is small.
 */
export function decodeGtfsRt(buffer) {
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const out = { header: {}, vehicles: [], tripUpdates: 0, alerts: 0 };
  for (const field of protobufFields(bytes)) {
    if (field.field !== 2 || field.wire !== 2) continue;
    const entity = protobufFields(field.bytes);
    const id = text(first(entity, 1)?.bytes);
    const vehicle = first(entity, 4);
    const tripUpdate = first(entity, 3);
    const alert = first(entity, 5);
    if (tripUpdate) out.tripUpdates += 1;
    if (alert) out.alerts += 1;
    if (!vehicle) continue;
    const parts = protobufFields(vehicle.bytes);
    const position = first(parts, 2);
    const coordinates = position ? protobufFields(position.bytes) : [];
    const descriptor = first(parts, 7);
    const descriptorFields = descriptor ? protobufFields(descriptor.bytes) : [];
    out.vehicles.push({
      id: id || text(first(descriptorFields, 1)?.bytes) || null,
      lat: first(coordinates, 1)?.float ?? null,
      lon: first(coordinates, 2)?.float ?? null,
      bearing: first(coordinates, 3)?.float ?? null,
      speed: first(coordinates, 4)?.float ?? null,
      at: first(parts, 5)?.value ?? null,
    });
  }
  return out;
}

export const gtfsRtFeatures = (decoded) => ({
  features: decoded.vehicles.map((vehicle, index) => ({
    id: vehicle.id || `vehicle-${index}`,
    lat: vehicle.lat,
    lon: vehicle.lon,
    at: vehicle.at,
    props: vehicle,
  })),
  meta: {
    protocol: 'gtfs-rt',
    tripUpdates: decoded.tripUpdates,
    alerts: decoded.alerts,
  },
});

/**
 * A grouped layer reads many member endpoints and merges what they return.
 *
 * Members are polled with a small pool and a per-request deadline: one operator
 * answering 500 must not cost the whole world layer its snapshot. The meta
 * reports how many members answered, so the panel can show partial coverage
 * instead of pretending the layer is complete.
 */
export async function collectGroupSnapshot(entry, options = {}) {
  const all = Array.isArray(entry.urls) ? entry.urls : [];
  const wanted =
    Number(entry.sample) > 0 ? Math.min(entry.sample, all.length) : all.length;
  // A layer whose membership is larger than one refresh can honour polls a
  // rotating window: the slice moves by its own size each interval, so every
  // member is visited in turn and one snapshot stays bounded.
  let urls = all;
  if (wanted < all.length) {
    const interval = Math.max(Number(entry.updateIntervalMs) || 300_000, 1);
    const offset = (Math.floor(Date.now() / interval) * wanted) % all.length;
    urls = Array.from(
      { length: wanted },
      (_, index) => all[(offset + index) % all.length],
    );
  }
  const members = [];
  let cursor = 0;
  let ok = 0;
  let failed = 0;
  let tripUpdates = 0;
  let alerts = 0;
  const timeoutMs = Math.min(options.timeoutMs ?? 8_000, 8_000);
  // A layer with hundreds of members must not hold the panel in ENABLING for a
  // minute when a few boxes are slow: the collector stops at a fixed budget and
  // reports the unanswered members as failed instead of blocking the toggle.
  const budget = deadline(
    Math.min(Number(options.groupBudgetMs) || 12_000, 30_000),
    options.signal,
  );
  async function worker() {
    while (cursor < urls.length) {
      const url = urls[cursor];
      cursor += 1;
      try {
        const snapshot = await collectSnapshot(
          { ...entry, urls: undefined, url },
          { ...options, timeoutMs, signal: budget.signal },
        );
        ok += 1;
        members.push(...(snapshot?.features || []));
        tripUpdates += snapshot?.meta?.tripUpdates || 0;
        alerts += snapshot?.meta?.alerts || 0;
      } catch {
        failed += 1;
      }
    }
  }
  const pool = Math.min(12, Math.max(1, urls.length));
  try {
    await Promise.all(Array.from({ length: pool }, worker));
  } finally {
    budget.done();
  }
  return {
    features: members,
    meta: {
      protocol: entry.protocol,
      grouped: true,
      members: urls.length,
      available: all.length,
      sampled: wanted < all.length,
      answered: ok,
      failed,
      tripUpdates,
      alerts,
    },
  };
}

/** Collect one snapshot for an entry, whatever its protocol. */
/* ------------------------------------------------------- SMHI observations */

/**
 * SMHI publishes one JSON document per parameter, not one row per station.
 * Cloud cover, precipitation and temperature therefore arrive as three
 * separate station sets that must be joined on the station key: reading the
 * catalogue URL alone (the previous configuration) produced zero features.
 */
export const SMHI_PARAMETERS = Object.freeze({
  temperature: 1,
  precipitation: 7,
  cloud: 31,
});

function smhiLatest(station) {
  const values = Array.isArray(station?.value) ? station.value : [];
  let best = null;
  for (const reading of values) {
    const date = Number(reading?.date);
    const value = Number(reading?.value);
    if (!Number.isFinite(date) || !Number.isFinite(value)) continue;
    if (!best || date > best.date) best = { date, value };
  }
  if (!best) return null;
  // 9 is SMHI's "sky not observable" code, not nine octas.
  if (best.value === 9) return null;
  return best;
}

/** Join SMHI's per-parameter station sets into one feature per station. */
export function normalizeSmhiStations({
  temperature,
  precipitation,
  cloud,
} = {}) {
  const stations = new Map();
  const collect = (payload, key, convert) => {
    for (const station of Array.isArray(payload?.station)
      ? payload.station
      : []) {
      const id = String(station?.key ?? '');
      if (!id) continue;
      const latest = smhiLatest(station);
      if (!latest) continue;
      const entry = stations.get(id) || {
        id,
        name: station.name || `SMHI ${id}`,
        lat: numeric(station.latitude),
        lon: numeric(station.longitude),
        at: null,
        props: {},
      };
      if (!Number.isFinite(entry.lat) || !Number.isFinite(entry.lon)) continue;
      entry.props[key] = convert ? convert(latest.value) : latest.value;
      const at = new Date(latest.date).toISOString();
      if (!entry.at || at > entry.at) entry.at = at;
      stations.set(id, entry);
    }
  };
  collect(temperature, 'temperature');
  collect(precipitation, 'precipitation');
  // Octas (0–8) become a percentage so the field and its legend read like
  // every other measure.
  collect(cloud, 'cloud_cover', (octas) => Math.round((octas / 8) * 1000) / 10);
  const features = [];
  for (const station of stations.values()) {
    if (!Object.keys(station.props).length) continue;
    features.push({
      id: `smhi-${station.id}`,
      lat: station.lat,
      lon: station.lon,
      at: station.at,
      props: { station: station.name, ...station.props },
    });
  }
  return { features, meta: { protocol: 'http-json', count: features.length } };
}

async function fetchSmhiStations(baseUrl, options = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const guard = deadline(options.timeoutMs ?? 25_000, options.signal);
  try {
    const read = async (parameter) => {
      const response = await fetchImpl(
        `${baseUrl}/parameter/${parameter}/station-set/all/period/latest-hour/data.json`,
        { signal: guard.signal },
      );
      if (!response.ok)
        throw new Error(`HTTP ${response.status} SMHI parameter ${parameter}`);
      return response.json();
    };
    const [temperature, precipitation, cloud] = await Promise.all([
      read(SMHI_PARAMETERS.temperature),
      read(SMHI_PARAMETERS.precipitation),
      read(SMHI_PARAMETERS.cloud),
    ]);
    const snapshot = normalizeSmhiStations({
      temperature,
      precipitation,
      cloud,
    });
    return {
      ...snapshot,
      meta: {
        ...snapshot.meta,
        at: new Date().toISOString(),
        parameters: SMHI_PARAMETERS,
      },
    };
  } finally {
    guard.done();
  }
}

export async function collectSnapshot(entry, options = {}) {
  if (Array.isArray(entry.urls) && entry.urls.length) {
    return collectGroupSnapshot(entry, options);
  }
  // Sources whose published JSON is not a flat record list use a named
  // adapter while staying ordinary HTTP JSON in the registry.
  if (entry.adapter === 'sensor-community') {
    return fetchSensorCommunity(entry, options);
  }
  if (entry.adapter === 'open-meteo') {
    return fetchOpenMeteo(entry, options);
  }
  if (entry.adapter === 'smhi-stations') {
    return fetchSmhiStations(entry.url, options);
  }
  switch (entry.protocol) {
    case 'geojson':
      return fetchGeoJson(entry.url, options);
    case 'http-text':
      return {
        features: [],
        text: await fetchText(entry.url, options),
        meta: { protocol: 'http-text' },
      };
    case 'sse':
      return {
        features: [],
        events: await readSse(entry.url, options),
        meta: { protocol: 'sse' },
      };
    case 'ws':
      return {
        features: [],
        messages: await sampleWebSocket(entry.url, options),
        meta: { protocol: 'ws' },
      };
    case 'mqtt':
      return {
        features: [],
        messages: await mqttSample(entry.url, {
          username: 'everyone',
          password: 'everyone',
          ...options,
        }),
        meta: { protocol: 'mqtt' },
      };
    case 'gbfs':
      return fetchGbfs(entry.url, options);
    case 'osem':
      return fetchOsem(entry.url, options);
    case 'gtfs-rt': {
      const guard = deadline(options.timeoutMs ?? 15_000, options.signal);
      try {
        const response = await (options.fetchImpl ?? globalThis.fetch)(
          entry.url,
          { signal: guard.signal },
        );
        if (!response.ok)
          throw new Error(`HTTP ${response.status} ${entry.url}`);
        const decoded = decodeGtfsRt(Buffer.from(await response.arrayBuffer()));
        return {
          ...gtfsRtFeatures(decoded),
          meta: { ...gtfsRtFeatures(decoded).meta, header: decoded.header },
        };
      } finally {
        guard.done();
      }
    }
    default: {
      const payload = await fetchJson(entry.url, options);
      // A JSON endpoint may still answer a FeatureCollection (Digitraffic does):
      // read it as geometry before falling back to flat records.
      if (payload?.type === 'FeatureCollection')
        return {
          features: normalizeGeoJson(payload),
          meta: { protocol: 'http-json', shape: 'geojson' },
        };
      if (JMA_QUAKE_URL.test(entry.url))
        return {
          features: normalizeJmaQuakes(payload),
          meta: { protocol: 'http-json', shape: 'jma-quake' },
        };
      if (payload?.metadata?.stations)
        return {
          features: normalizeStationReadings(payload),
          meta: { protocol: 'http-json', shape: 'station-readings' },
        };
      if (payload?.metadata?.intermagnet?.imo)
        return {
          features: normalizeStationSeries(payload),
          meta: { protocol: 'http-json', shape: 'station-series' },
        };
      const rows = Array.isArray(payload)
        ? payload
        : payload?.features ||
          payload?.results ||
          payload?.data ||
          payload?.items ||
          [];
      return {
        features: normalizeRecords(rows),
        meta: { protocol: 'http-json' },
      };
    }
  }
}
