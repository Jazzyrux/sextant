import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../scripts/site-worker.mjs';

const req = (path, options) => new Request('https://atlas.test' + path, options);

test('worker FIRMS : sans clé répond un JSON no_key, avec clé filtre au point et dans le rayon', async (t) => {
  const noKey = await worker.fetch(req('/api/firms?lat=43.44&lon=4.89&radius=150'), {});
  assert.equal(noKey.status, 503);
  assert.match(noKey.headers.get('content-type') || '', /json/);
  const noKeyBody = await noKey.json();
  assert.equal(noKeyBody.error, 'no_key');
  assert.deepEqual(noKeyBody.missing, ['NASA_FIRMS_MAP_KEY']);

  const now = new Date();
  const date = now.toISOString().slice(0, 10);
  const hhmm = String(now.getUTCHours()).padStart(2, '0') + String(now.getUTCMinutes()).padStart(2, '0');
  const near = `43.44100,4.89100,300,1,1,${date},${hhmm},N20,VIIRS,h,2.0NRT,280,12.5,N`;
  const far = `48.85660,2.35220,300,1,1,${date},${hhmm},N20,VIIRS,h,2.0NRT,280,12.5,N`;
  t.mock.method(globalThis, 'fetch', async () => new Response(
    'latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,instrument,confidence,version,bright_ti5,frp,daynight\n' +
    near + '\n' + far + '\n',
    { status: 200, headers: { 'Content-Type': 'text/csv' } },
  ));
  const ok = await worker.fetch(req('/api/firms?lat=43.44&lon=4.89&radius=50'), { NASA_FIRMS_MAP_KEY: 'test-key' });
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('content-type') || '', /json/);
  const body = await ok.json();
  // Le worker interroge trois sources ; chaque réponse simulée porte les deux lignes.
  assert.equal(body.count, 3);
  assert.equal(body.readCount, 6);
  assert.equal(body.fires[0].distanceKm, 0.1);
  assert.equal(body.fires[0].frp, 12.5);
  assert.ok(Number.isFinite(Date.parse(new Date(body.fetchedAt).toISOString())));
});

test('worker IA : status et /api/ai répondent en JSON, no_key puis NEEDS_CONFIG sans clé', async () => {
  for (const path of ['/api/ai/status', '/api/ai']) {
    const response = await worker.fetch(req(path), {});
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') || '', /json/);
    const body = await response.json();
    assert.equal(body.configured, false);
    assert.equal(body.error, 'no_key');
    assert.ok(body.missing.includes('DEEPSEEK_API_KEY'));
  }
  const post = await worker.fetch(req('/api/ai', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: 'Associe ce texte' }),
  }), {});
  assert.equal(post.status, 409);
  assert.match(post.headers.get('content-type') || '', /json/);
  const body = await post.json();
  assert.equal(body.code, 'NEEDS_CONFIG');
  assert.ok(body.missing.includes('OPENROUTER_API_KEY'));
});

test('worker actualités : Google News RSS lu et renvoyé en JSON avec l’URL de l’article', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(
    '<rss><channel><item><title>Cyclone Récent frappe la côte</title>' +
    '<link>https://exemple.invalid/article-cyclone</link>' +
    '<pubDate>Tue, 15 Dec 2026 10:00:00 GMT</pubDate><source>Exemple Info</source></item></channel></rss>',
    { status: 200, headers: { 'Content-Type': 'application/rss+xml' } },
  ));
  const response = await worker.fetch(req('/api/atlas/news?q=Cyclone%20R%C3%A9cent'), {});
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') || '', /json/);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.source, 'Google News RSS');
  assert.equal(body.articles[0].url, 'https://exemple.invalid/article-cyclone');
  assert.equal(body.articles[0].publishedAt, '2026-12-15T10:00:00.000Z');
});
