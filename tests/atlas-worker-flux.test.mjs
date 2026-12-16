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

test('worker IA : sans clé, status et /api/ai rendent une analyse JSON via un fournisseur keyless', async (t) => {
  const requested = [];
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    requested.push(String(url));
    if (String(url).endsWith('/models')) {
      return new Response(JSON.stringify({ data: [{ id: 'meta/muse-ember-1.1:free' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    const body = JSON.parse(options.body || '{}');
    assert.equal(body.messages?.[0]?.role, 'system');
    return new Response(JSON.stringify({
      model: 'test-model',
      choices: [{ message: { content: JSON.stringify({
        name: 'Toulon', type: 'commune', lat: 43.12, lon: 5.93,
        justification: 'ville citée par le contexte', confidence: 82,
        source: 'NASA EONET', sourceUrl: 'https://exemple.invalid/evenement',
      }) } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  for (const path of ['/api/ai/status', '/api/ai']) {
    const response = await worker.fetch(req(path), {});
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') || '', /json/);
    const body = await response.json();
    assert.equal(body.configured, true);
    assert.equal(body.mode, 'keyless');
    assert.equal(body.state, 'keyless');
    assert.equal(body.provider, 'kilo-gateway');
    assert.equal(body.error, null);
  }
  const post = await worker.fetch(req('/api/ai/insight', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: 'Associe ce texte', context: { sourcesLues: [{ url: 'https://exemple.invalid/evenement' }] } }),
  }), {});
  assert.equal(post.status, 200);
  assert.match(post.headers.get('content-type') || '', /json/);
  const body = await post.json();
  assert.equal(body.ok, true);
  assert.equal(body.mode, 'keyless');
  assert.equal(body.state, 'keyless');
  assert.equal(body.provider, 'kilo-gateway');
  assert.equal(body.analysis.name, 'Toulon');
  assert.equal(body.analysis.type, 'commune');
  assert.equal(body.analysis.confidence, 82);
  assert.equal(body.analysis.sourceUrl, 'https://exemple.invalid/evenement');
  assert.ok(requested.some((url) => url.includes('ai-gateway.kilo.ai')));
});

test('worker IA : lecture tolérante du JSON, validation stricte et échec écrit si sortie non conforme', async (t) => {
  let call = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    call += 1;
    let content;
    if (call === 1) {
      content = 'Voici le résultat :\n```json\n{"name":"Fos-sur-Mer","type":"commune","lat":null,"lon":null,"justification":"commune citée","confidence":60,"source":"aucune source lue","sourceUrl":null}\n```\nFin.';
    } else if (call <= 4) {
      content = 'Je ne peux pas répondre en JSON.';
    } else {
      content = JSON.stringify({ name: 'Ailleurs', type: 'village', lat: 1, lon: 2, justification: 'type interdit', confidence: 150, source: 'test', sourceUrl: null });
    }
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  const post = (body) => worker.fetch(req('/api/ai', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }), {});
  const tolerant = await post({ prompt: 'x', context: {} });
  assert.equal(tolerant.status, 200);
  const tolerantBody = await tolerant.json();
  assert.equal(tolerantBody.extraction, 'tolérante');
  assert.equal(tolerantBody.analysis.name, 'Fos-sur-Mer');
  assert.equal(tolerantBody.analysis.lat, null);

  const freeText = await post({ prompt: 'x', context: {} });
  assert.equal(freeText.status, 502);
  const failed = await freeText.json();
  assert.equal(failed.ok, false);
  assert.equal(failed.code, 'INVALID_OUTPUT');
  assert.ok(Array.isArray(failed.attempts) && failed.attempts.length >= 1 && failed.attempts.every((entry) => !entry.ok));

  const invalidSchema = await post({ prompt: 'x', context: {} });
  assert.equal(invalidSchema.status, 502);
  const invalid = await invalidSchema.json();
  assert.equal(invalid.ok, false);
  assert.equal(invalid.code, 'INVALID_OUTPUT');
});

test('worker IA : une clé posée reste prioritaire, état key, et le secret ne sort jamais', async (t) => {
  const seen = [];
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    seen.push({ url: String(url), auth: options.headers?.Authorization || options.headers?.authorization || null });
    if (String(url).endsWith('/models')) {
      return new Response(JSON.stringify({ data: [{ id: 'deepseek-chat' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ name: 'Paris', type: 'commune', lat: 48.8566, lon: 2.3522, justification: 'capitale', confidence: 95, source: 'connaissance', sourceUrl: null }) } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  const status = await worker.fetch(req('/api/ai/status'), { DEEPSEEK_API_KEY: 'test-secret' });
  const statusBody = await status.json();
  assert.equal(statusBody.configured, true);
  assert.equal(statusBody.mode, 'key');
  assert.equal(statusBody.state, 'key');
  assert.equal(statusBody.provider, 'deepseek');
  const post = await worker.fetch(req('/api/ai', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: 'Paris', context: {} }),
  }), { DEEPSEEK_API_KEY: 'test-secret' });
  const body = await post.json();
  assert.equal(body.mode, 'key');
  assert.equal(body.state, 'key');
  assert.equal(body.provider, 'deepseek');
  assert.equal(body.analysis.name, 'Paris');
  assert.ok(seen.some((entry) => entry.url.includes('api.deepseek.com') && entry.auth === 'Bearer test-secret'));
  assert.ok(!JSON.stringify(body).includes('test-secret'));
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

test('worker air : stations aviation, états et vols OpenSky relayés, paramètres refusés', async (t) => {
  const seen = [];
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    const target = String(url);
    seen.push(target);
    if (target.includes('aviationweather.gov')) {
      return new Response(JSON.stringify([{ icaoId: 'LFPG', iataId: 'CDG', site: 'Paris/Charles de Gaulle Arpt', lat: 49.01, lon: 2.55 }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (target.includes('/states/all')) {
      return new Response(JSON.stringify({ time: 1797394546, states: [['440118', 'TAY3PO  ', 'Austria', 1, 1, 2.5, 49.01, null, true, 0, 84, null, null, null, null, false, 0, 0]] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify([{ icao24: 'abc123', callsign: 'AFR1', estDepartureAirport: 'LFPG', estArrivalAirport: 'LFPO', firstSeen: 100, lastSeen: 200 }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  const stations = await worker.fetch(req('/api/atlas/air?kind=stations&lat=49&lon=2.5&radiusKm=25'), {});
  assert.equal(stations.status, 200);
  const stationsBody = await stations.json();
  assert.equal(stationsBody[0].icaoId, 'LFPG');
  assert.ok(seen.some(url => url.includes('aviationweather.gov/api/data/stationinfo?bbox=')));

  const states = await worker.fetch(req('/api/atlas/air?kind=opensky&op=states&lat=48.86&lon=2.35&radiusKm=40'), {});
  assert.equal(states.status, 200);
  const statesBody = await states.json();
  assert.equal(statesBody.states[0][0], '440118');
  assert.ok(seen.some(url => url.includes('opensky-network.org/api/states/all?lamin=') && url.includes('extended=1')));

  const dep = await worker.fetch(req('/api/atlas/air?kind=opensky&op=departure&airport=lfpg&begin=1000&end=2000'), {});
  assert.equal(dep.status, 200);
  const depBody = await dep.json();
  assert.equal(depBody[0].callsign, 'AFR1');
  assert.ok(seen.some(url => url.includes('/api/flights/departure?airport=LFPG&begin=1000&end=2000')));

  for (const bad of [
    '/api/atlas/air?kind=nope',
    '/api/atlas/air?kind=opensky&op=states&lat=999&lon=2',
    '/api/atlas/air?kind=opensky&op=states&lat=48&lon=2&radiusKm=9999',
    '/api/atlas/air?kind=opensky&op=departure&airport=LF&begin=1&end=2',
    '/api/atlas/air?kind=opensky&op=arrival&airport=LFPG&begin=2000&end=1000',
    '/api/atlas/air?kind=opensky&op=arrival&airport=LFPG&begin=1&end=999999999',
  ]) {
    const response = await worker.fetch(req(bad), {});
    assert.equal(response.status, 400, bad);
  }
  const post = await worker.fetch(req('/api/atlas/air?kind=stations&lat=48&lon=2', { method: 'POST' }), {});
  assert.equal(post.status, 405);
});

test('worker air : quota OpenSky 429 non JSON rendu en 429 chiffré avec délai de réessai', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('Too many requests', { status: 429, headers: { 'x-rate-limit-retry-after-seconds': '3600' } }));
  const response = await worker.fetch(req('/api/atlas/air?kind=opensky&op=departure&airport=LFPG&begin=1000&end=2000'), {});
  assert.equal(response.status, 429);
  const body = await response.json();
  assert.equal(body.ok, false);
  assert.equal(body.status, 429);
  assert.match(body.reason, /quota amont épuisé/);
  assert.match(body.reason, /3600 s/);
});

test('worker routes : relais des données routières publiques allowlistées et refus du reste', async (t) => {
  const seen = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    seen.push(String(url));
    return new Response('<d2LogicalModel>ok</d2LogicalModel>', { status: 200, headers: { 'Content-Type': 'application/xml' } });
  });
  const resource = 'https://transport.data.gouv.fr/resources/79174/download';
  const ok = await worker.fetch(req('/api/atlas/roads?url=' + encodeURIComponent(resource)), {});
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('content-type') || '', /xml/);
  assert.match(await ok.text(), /d2LogicalModel/);
  const tipi = 'https://tipi.bison-fute.gouv.fr/bison-fute-ouvert/publicationsDIR/QTV-DIR/qtvDir.xml';
  const ok2 = await worker.fetch(req('/api/atlas/roads?url=' + encodeURIComponent(tipi)), {});
  assert.equal(ok2.status, 200);
  for (const bad of [
    'https://exemple.invalid/x.xml',
    'https://transport.data.gouv.fr/datasets/abc',
    'https://tipi.bison-fute.gouv.fr/bison-fute-ouvert/publicationsDIR/../../secret',
    'http://tipi.bison-fute.gouv.fr/bison-fute-ouvert/publicationsDIR/QTV-DIR/qtvDir.xml',
  ]) {
    const response = await worker.fetch(req('/api/atlas/roads?url=' + encodeURIComponent(bad)), {});
    assert.equal(response.status, 400, bad);
  }
  const post = await worker.fetch(req('/api/atlas/roads?url=' + encodeURIComponent(resource), { method: 'POST' }), {});
  assert.equal(post.status, 405);
});

test('worker air : un délai amont dépassé est rendu en 504 chiffré avec le délai', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError'); });
  const response = await worker.fetch(req('/api/atlas/air?kind=opensky&op=states&lat=45.7256&lon=5.0811&radiusKm=40'), {});
  assert.equal(response.status, 504);
  const body = await response.json();
  assert.equal(body.ok, false);
  assert.equal(body.error, 'amont_delai');
  assert.equal(body.status, 504);
  assert.match(body.reason, /délai dépassé après 12 s/);
});

test('worker GTFS statique : ZIP SNCF découvert relayé, hôtes et chemins refusés', async (t) => {
  const seen = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    seen.push(String(url));
    return new Response(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), { status: 200, headers: { 'Content-Type': 'application/zip' } });
  });
  const resource = 'https://eu.ftp.opendatasoft.com/sncf/plandata/Export_OpenData_SNCF_GTFS_NewTripId.zip';
  const ok = await worker.fetch(req('/api/atlas/gtfs?url=' + encodeURIComponent(resource)), {});
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('content-type') || '', /zip/);
  assert.equal((await ok.arrayBuffer()).byteLength, 4);
  assert.ok(seen.includes(resource));
  for (const bad of [
    'https://exemple.invalid/x.zip',
    'https://eu.ftp.opendatasoft.com/autre/x.zip',
    'http://eu.ftp.opendatasoft.com/sncf/plandata/x.zip',
    'https://www.data.gouv.fr/datasets/abc',
  ]) {
    const response = await worker.fetch(req('/api/atlas/gtfs?url=' + encodeURIComponent(bad)), {});
    assert.equal(response.status, 400, bad);
  }
  const post = await worker.fetch(req('/api/atlas/gtfs?url=' + encodeURIComponent(resource), { method: 'POST' }), {});
  assert.equal(post.status, 405);
});
