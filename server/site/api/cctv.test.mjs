import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from './cctv.js';

const BASE = 'https://site.test';

function call(path, init) {
  const url = new URL(`${BASE}${path}`);
  return handle(new Request(url, init), url);
}

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

function withFetch(impl, run) {
  const original = globalThis.fetch;
  globalThis.fetch = impl;
  return Promise.resolve()
    .then(run)
    .finally(() => {
      globalThis.fetch = original;
    });
}

test('the catalog lists the image-backedregistered cameras only', async () => {
  const response = await call('/api/cctv/sources');
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.ok(Array.isArray(body.sources));
  assert.ok(body.sources.length > 1000, 'real catalogs, not an empty list');
  const packs = new Set(body.sources.map((source) => source.pack));
  assert.ok(packs.has('tallinn'));
  assert.ok(packs.has('world'));
  for (const source of body.sources) {
    assert.equal(typeof source.id, 'string');
    assert.ok(Number.isFinite(source.lat) && Number.isFinite(source.lon));
    assert.ok(
      ['image', 'hls', 'mp4', 'mjpeg', 'webm'].includes(source.feedType),
    );
    assert.ok(!/sample|gtv-videos/.test(source.sourceUrl || ''), source.id);
  }
  const world = body.sources.filter((source) => source.pack === 'world');
  for (const source of world) {
    assert.ok(
      source.sourceUrl.startsWith('https://www.tripcheck.com/') ||
        source.sourceUrl.startsWith('https://cam.river.go.jp/'),
      source.sourceUrl,
    );
  }
});

test('a frame is relayed from the registered URL, never from a query', async () => {
  let seen = null;
  await withFetch(
    async (target) => {
      seen = String(target);
      return new Response(JPEG, {
        status: 200,
        headers: { 'content-type': 'image/jpeg' },
      });
    },
    async () => {
      const response = await call(
        '/api/cctv/frame/tln-103?label=x&lat=1&lon=2&ts=3',
      );
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), 'image/jpeg');
      assert.equal(response.headers.get('x-cctv-source'), 'upstream-image');
      const bytes = new Uint8Array(await response.arrayBuffer());
      assert.deepEqual(bytes, JPEG);
    },
  );
  assert.equal(seen, 'https://ristmikud.tallinn.ee/last/cam103.jpg');
});

test('a redirect is refused instead of followed', async () => {
  await withFetch(
    async () =>
      new Response(null, {
        status: 302,
        headers: { location: 'https://elsewhere.test/x.jpg' },
      }),
    async () => {
      const response = await call('/api/cctv/media/tln-103');
      assert.equal(response.status, 502);
      assert.equal((await response.json()).error, 'camera_redirect_refused');
    },
  );
});

test('a non-image upstream answer is not passed off as a frame', async () => {
  await withFetch(
    async () =>
      new Response('<html>maintenance</html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      }),
    async () => {
      const response = await call('/api/cctv/frame/tln-103');
      assert.equal(response.status, 502);
      assert.equal((await response.json()).error, 'camera_frame_unavailable');
    },
  );
});

test('an oversized frame is refused', async () => {
  await withFetch(
    async () =>
      new Response(JPEG, {
        status: 200,
        headers: {
          'content-type': 'image/jpeg',
          'content-length': String(9 * 1024 * 1024),
        },
      }),
    async () => {
      const response = await call('/api/cctv/frame/tln-103');
      assert.equal(response.status, 502);
      assert.equal((await response.json()).error, 'camera_frame_too_large');
    },
  );
});

test('an upstream failure is a 502 with its reason', async () => {
  await withFetch(
    async () => {
      throw new Error('network down');
    },
    async () => {
      const response = await call('/api/cctv/frame/tln-103');
      assert.equal(response.status, 502);
      assert.equal((await response.json()).error, 'camera_unreachable');
    },
  );
});

test('a video camera is listed but its media says why it cannot be cut', async () => {
  const sources = await (await call('/api/cctv/sources')).json();
  const video = sources.sources.find((source) => source.feedType === 'hls');
  assert.ok(video, 'the HLS camera stays in the catalog');
  const response = await call(
    `/api/cctv/media/${encodeURIComponent(video.id)}`,
  );
  assert.equal(response.status, 415);
  assert.equal(
    (await response.json()).error,
    'video_feed_requires_node_server',
  );
});

test('health reports what this isolate really served', async () => {
  await withFetch(
    async () =>
      new Response(JPEG, {
        status: 200,
        headers: { 'content-type': 'image/jpeg' },
      }),
    async () => {
      await call('/api/cctv/frame/tln-103');
    },
  );
  const body = await (await call('/api/cctv/health')).json();
  const entry = body.cameras.find((camera) => camera.id === 'tln-103');
  assert.ok(entry);
  assert.equal(entry.status, 'online');
  assert.ok(entry.updatedAt > 0);
});

test('an unknown camera is a 404, and another prefix is left alone', async () => {
  const missing = await call('/api/cctv/frame/nope');
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).error, 'unknown_camera');
  assert.equal(await call('/api/weather'), null);
});
