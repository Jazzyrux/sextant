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

/** Normalise an array of records carrying latitude/longitude-ish fields. */
export function normalizeRecords(
  rows,
  { latKeys = ['lat', 'latitude'], lonKeys = ['lon', 'lng', 'longitude'] } = {},
) {
  if (!Array.isArray(rows)) return [];
  return rows.map((row, index) => {
    const lat = latKeys
      .map((key) => row?.[key])
      .find((value) => Number.isFinite(Number(value)));
    const lon = lonKeys
      .map((key) => row?.[key])
      .find((value) => Number.isFinite(Number(value)));
    return {
      id: String(row?.id ?? row?.stationId ?? index),
      lat: lat === undefined ? null : Number(lat),
      lon: lon === undefined ? null : Number(lon),
      at: row?.timestamp || row?.time || null,
      props: row || {},
    };
  });
}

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

/** The optional MQTT package name, opaque to the bundler on purpose. */
const MQTT_PACKAGE = 'mqtt';

/**
 * MQTT over WebSocket. The `mqtt` package is optional: the catalogue must stay
 * installable without it, but a broker source is honest about what it needs.
 */
export async function mqttSample(
  url,
  {
    topics = ['#'],
    maxMessages = 5,
    timeoutMs = 15_000,
    username,
    password,
  } = {},
) {
  let mqtt;
  try {
    // Kept out of Vite's static analysis: the package is optional, so a build
    // must not fail when it is absent. The error below is the designed path.
    mqtt = await import(/* @vite-ignore */ MQTT_PACKAGE);
  } catch {
    throw new Error('MQTT requiert le paquet « mqtt » : npm install mqtt');
  }
  const client = mqtt.connect(url, {
    username,
    password,
    reconnectPeriod: 0,
    connectTimeout: timeoutMs,
  });
  const messages = [];
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, timeoutMs);
      client.on('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
      client.on('connect', () => client.subscribe(topics, { qos: 0 }));
      client.on('message', (topic, payload) => {
        messages.push({
          topic,
          payload: payload.toString('utf8').slice(0, 2_000),
        });
        if (messages.length >= maxMessages) {
          clearTimeout(timer);
          resolve();
        }
      });
    });
  } finally {
    (await client.endAsync?.().catch?.(() => {})) ?? client.end(true);
  }
  return messages;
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
  const urls = Array.isArray(entry.urls) ? entry.urls : [];
  const members = [];
  let cursor = 0;
  let ok = 0;
  let failed = 0;
  let tripUpdates = 0;
  let alerts = 0;
  const timeoutMs = Math.min(options.timeoutMs ?? 15_000, 15_000);
  async function worker() {
    while (cursor < urls.length) {
      const url = urls[cursor];
      cursor += 1;
      try {
        const snapshot = await collectSnapshot(
          { ...entry, urls: undefined, url },
          { ...options, timeoutMs },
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
  const pool = Math.min(8, Math.max(1, urls.length));
  await Promise.all(Array.from({ length: pool }, worker));
  return {
    features: members,
    meta: {
      protocol: entry.protocol,
      grouped: true,
      members: urls.length,
      answered: ok,
      failed,
      tripUpdates,
      alerts,
    },
  };
}

/** Collect one snapshot for an entry, whatever its protocol. */
export async function collectSnapshot(entry, options = {}) {
  if (Array.isArray(entry.urls) && entry.urls.length) {
    return collectGroupSnapshot(entry, options);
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
