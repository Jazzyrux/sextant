import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resetTaxisCatalogCache } from '../scripts/atlas-taxis.mjs';
import worker, { ADSB_SOURCES, normalizeAdsbOpenSkyRow, resetAdsbState } from '../scripts/site-worker.mjs';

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

test('worker ADS-B : candidats essayés dans l’ordre, repli adsb.fi, unités converties et catégorie hélicoptère', async (t) => {
  resetAdsbState();
  const seen = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    const target = String(url);
    seen.push(target);
    if (target.includes('api.adsb.lol')) return new Response('unavailable', { status: 503 });
    if (target.includes('opendata.adsb.fi')) {
      return new Response(JSON.stringify({ now: 1797400000, ac: [
        { hex: 'ABC123', flight: 'AFR1 ', lat: 45.73, lon: 5.08, alt_baro: 35000, gs: 450, track: 90, baro_rate: 1000, category: 'A5', seen_pos: 1, seen: 2, r: 'F-GABC', t: 'A320', squawk: '1234' },
        { hex: 'HELI01', flight: 'FHT', lat: 45.72, lon: 5.09, alt_baro: 'ground', gs: 5, track: 180, category: 'A7', seen_pos: 2, seen: 3 },
        { hex: 'bad', lat: 45.7, lon: 5.1 },
      ] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response('not found', { status: 404 });
  });
  const response = await worker.fetch(req('/api/atlas/air?kind=adsb&op=states&lat=45.7256&lon=5.0811&radiusKm=40'), {});
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.provider.id, 'adsb.fi');
  assert.equal(body.radiusKm, 40);
  assert.equal(body.radiusNm, 22);
  assert.equal(body.rawRead, 3);
  assert.equal(body.count, 2);
  assert.equal(body.attempts.length, 2);
  assert.equal(body.attempts[0].id, 'adsb.lol');
  assert.equal(body.attempts[0].ok, false);
  assert.equal(body.attempts[0].status, 503);
  assert.equal(body.attempts[1].id, 'adsb.fi');
  assert.equal(body.attempts[1].ok, true);
  assert.ok(seen[0].startsWith('https://api.adsb.lol/v2/point/45.7256/5.0811/22'));
  assert.ok(seen[1].startsWith('https://opendata.adsb.fi/api/v2/lat/45.7256/lon/5.0811/dist/22'));
  const plane = body.aircraft.find(item => item.icao24 === 'abc123');
  assert.ok(Math.abs(plane.altitudeM - 35000 * 0.3048) < 1e-6);
  assert.ok(Math.abs(plane.velocityMs - 450 * 0.514444) < 1e-6);
  assert.equal(plane.category, 6);
  assert.equal(plane.helicopter, false);
  assert.equal(plane.registration, 'F-GABC');
  const heli = body.aircraft.find(item => item.icao24 === 'heli01');
  assert.equal(heli.onGround, true);
  assert.equal(heli.altitudeM, 0);
  assert.equal(heli.category, 8);
  assert.equal(heli.helicopter, true);
  assert.equal((await worker.fetch(req('/api/atlas/air?kind=adsb&op=states&lat=999&lon=5'), {})).status, 400);
  assert.equal((await worker.fetch(req('/api/atlas/air?kind=adsb&op=nope&lat=45&lon=5'), {})).status, 400);
});

test('worker ADS-B : tous candidats en échec rend un 504 chiffré avec la liste des tentatives', async (t) => {
  resetAdsbState();
  t.mock.method(globalThis, 'fetch', async (url) => {
    const target = String(url);
    if (target.includes('api.adsb.lol')) throw new DOMException('timeout', 'TimeoutError');
    if (target.includes('opendata.adsb.fi')) return new Response('forbidden', { status: 403 });
    return new Response('boom', { status: 500 });
  });
  const response = await worker.fetch(req('/api/atlas/air?kind=adsb&op=states&lat=45.7256&lon=5.0811&radiusKm=40'), {});
  assert.equal(response.status, 504);
  const body = await response.json();
  assert.equal(body.ok, false);
  assert.equal(body.error, 'amont_delai');
  assert.equal(body.attempts.length, ADSB_SOURCES.length);
  assert.equal(body.attempts[0].status, 504);
  assert.equal(body.attempts[1].status, 403);
  assert.ok(body.attempts.slice(2).every(item => item.status === 500));
  assert.match(body.reason, /0 source ADS-B joignable sur 7 candidat\(s\)/);
  assert.match(body.reason, /adsb\.lol/);
  assert.match(body.reason, /airplanes\.live/);
  assert.equal(body.sources.length, ADSB_SOURCES.length);
  const adsbFi = body.sources.find(source => source.id === 'adsb.fi');
  assert.equal(adsbFi.lastStatus, 403);
  assert.equal(adsbFi.quarantined, true);
  assert.ok(adsbFi.quarantinedUntil);
  assert.equal(body.lastSuccessAt, null);
});

test('worker ADS-B : cache 45 s partagé par zone, requêtes simultanées indépendantes et âge des positions', async (t) => {
  resetAdsbState();
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls += 1;
    await new Promise(resolve => setTimeout(resolve, 10));
    return new Response(JSON.stringify({ now: 1797400000, ac: [
      { hex: 'ABC123', flight: 'AFR1 ', lat: 45.73, lon: 5.08, alt_baro: 35000, gs: 450, track: 90, category: 'A5', seen_pos: 1 },
    ] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  const first = await worker.fetch(req('/api/atlas/air?kind=adsb&op=states&lat=45.7256&lon=5.0811&radiusKm=40'), {});
  assert.equal(first.status, 200);
  const firstBody = await first.json();
  assert.equal(firstBody.provider.id, 'adsb.lol');
  assert.equal(firstBody.cached, false);
  assert.equal(firstBody.stale, false);
  assert.equal(firstBody.ageSeconds, 0);
  assert.equal(calls, 1);
  const second = await worker.fetch(req('/api/atlas/air?kind=adsb&op=states&lat=45.72561&lon=5.0811&radiusKm=40'), {});
  const secondBody = await second.json();
  assert.equal(second.status, 200);
  assert.equal(secondBody.cached, true);
  assert.equal(secondBody.stale, false);
  assert.equal(secondBody.ageSeconds, 0);
  assert.equal(secondBody.provider.id, 'adsb.lol');
  assert.equal(secondBody.count, 1);
  assert.equal(calls, 1);
  const [a, b] = await Promise.all([
    worker.fetch(req('/api/atlas/air?kind=adsb&op=states&lat=48.8566&lon=2.3522&radiusKm=40'), {}),
    worker.fetch(req('/api/atlas/air?kind=adsb&op=states&lat=48.8566&lon=2.3522&radiusKm=40'), {}),
  ]);
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  const bBody = await b.json();
  assert.equal(bBody.provider.id, 'adsb.lol');
  assert.equal(bBody.deduped, undefined, 'aucune promesse inter-requêtes : pas de réponse dédupliquée');
  assert.equal(calls, 3, 'deux requêtes simultanées appellent chacune la source, sans partager de promesse');
});

test('worker ADS-B : quarantaine 429/403, dernier succès conservé avec âge et diagnostic des sources', async (t) => {
  resetAdsbState();
  t.mock.timers.enable({ apis: ['Date'], now: 1797400000000 });
  let phase = 'ok';
  const calls = new Map();
  t.mock.method(globalThis, 'fetch', async (url) => {
    const target = String(url);
    const id = target.includes('api.adsb.lol') ? 'adsb.lol' : target.includes('opendata.adsb.fi') ? 'adsb.fi' : target.includes('avioadsb.org') ? 'avioadsb' : target.includes('opensky-network.org') ? 'opensky' : target.includes('planedata.io') ? 'planedata' : target.includes('airplanes.live') ? 'airplanes.live' : 'adsb.one';
    calls.set(id, (calls.get(id) || 0) + 1);
    if (phase === 'ok') {
      return new Response(JSON.stringify({ now: 1797400000, ac: [
        { hex: 'ABC123', flight: 'AFR1 ', lat: 45.73, lon: 5.08, alt_baro: 35000, gs: 450, track: 90, category: 'A5', seen_pos: 1 },
      ] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (id === 'adsb.lol' || id === 'adsb.fi') return new Response('quota', { status: 429, headers: { 'Retry-After': '120' } });
    return new Response('boom', { status: 500 });
  });
  const first = await worker.fetch(req('/api/atlas/air?kind=adsb&op=states&lat=45.7256&lon=5.0811&radiusKm=40'), {});
  assert.equal(first.status, 200);
  assert.equal((await first.json()).provider.id, 'adsb.lol');
  t.mock.timers.tick(10_000);
  const cached = await worker.fetch(req('/api/atlas/air?kind=adsb&op=states&lat=45.7256&lon=5.0811&radiusKm=40'), {});
  const cachedBody = await cached.json();
  assert.equal(cachedBody.cached, true);
  assert.equal(cachedBody.ageSeconds, 10);
  assert.equal(calls.get('adsb.lol'), 1);
  phase = 'fail';
  t.mock.timers.tick(50_000);
  const stale = await worker.fetch(req('/api/atlas/air?kind=adsb&op=states&lat=45.7256&lon=5.0811&radiusKm=40'), {});
  assert.equal(stale.status, 200);
  const staleBody = await stale.json();
  assert.equal(staleBody.ok, true);
  assert.equal(staleBody.cached, true);
  assert.equal(staleBody.stale, true);
  assert.equal(staleBody.ageSeconds, 60);
  assert.equal(staleBody.provider.id, 'adsb.lol');
  assert.equal(staleBody.count, 1);
  assert.equal(staleBody.aircraft.length, 1);
  assert.match(staleBody.reason, /dernière réponse connue conservée/);
  assert.ok(staleBody.sources.every(source => typeof source.lastStatus === 'number' || source.lastStatus === null));
  const sourceLol = staleBody.sources.find(source => source.id === 'adsb.lol');
  assert.equal(sourceLol.lastStatus, 429);
  assert.equal(sourceLol.quarantined, true);
  assert.ok(sourceLol.lastSuccessAt);
  const lolBefore = calls.get('adsb.lol');
  const fiBefore = calls.get('adsb.fi');
  const noCache = await worker.fetch(req('/api/atlas/air?kind=adsb&op=states&lat=48.8566&lon=2.3522&radiusKm=40'), {});
  const noCacheBody = await noCache.json();
  assert.equal(noCache.status, 502);
  assert.equal(noCacheBody.ok, false);
  assert.equal(calls.get('adsb.lol'), lolBefore);
  assert.equal(calls.get('adsb.fi'), fiBefore);
  assert.equal(noCacheBody.attempts.find(item => item.id === 'adsb.lol').skipped, true);
  assert.equal(noCacheBody.attempts.find(item => item.id === 'adsb.fi').quarantined, true);
  assert.equal(noCacheBody.sources.find(source => source.id === 'adsb.lol').lastSuccessAt, new Date(1797400000000).toISOString());
  assert.ok(noCacheBody.lastSuccessAt);
});

test('worker ADS-B : OpenSky normalisé et clé OAuth envoyée seulement si elle existe', async (t) => {
  resetAdsbState();
  const seen = [];
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    const target = String(url);
    seen.push({ target, auth: options.headers?.Authorization || '' });
    if (target.includes('auth.opensky-network.org')) {
      return new Response(JSON.stringify({ access_token: 'jeton-test', expires_in: 300 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (target.includes('api.adsb.lol') || target.includes('opendata.adsb.fi') || target.includes('avioadsb.org')) {
      return new Response('unavailable', { status: 503 });
    }
    if (target.includes('opensky-network.org/api/states/all')) {
      return new Response(JSON.stringify({ time: 1797400000, states: [
        ['abc123', 'AFR1 ', 'France', 1797399990, 1797399995, 5.08, 45.73, 10668, false, 231.5, 90, 1.5, null, 10700, '1234', false, 0, 6],
      ] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response('boom', { status: 500 });
  });
  const response = await worker.fetch(req('/api/atlas/air?kind=adsb&op=states&lat=45.7256&lon=5.0811&radiusKm=40'), { OPENSKY_CLIENT_ID: 'client-test', OPENSKY_CLIENT_SECRET: 'secret-test' });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.provider.id, 'opensky');
  assert.equal(body.count, 1);
  const plane = body.aircraft[0];
  assert.equal(plane.icao24, 'abc123');
  assert.equal(plane.callsign, 'AFR1');
  assert.equal(plane.category, 6);
  assert.equal(plane.helicopter, false);
  assert.equal(plane.onGround, false);
  assert.ok(Math.abs(plane.altitudeM - 10668) < 1e-9);
  const tokenCall = seen.find(item => item.target.includes('auth.opensky-network.org'));
  assert.ok(tokenCall);
  const openSkyCall = seen.find(item => item.target.includes('opensky-network.org/api/states/all'));
  assert.equal(openSkyCall.auth, 'Bearer jeton-test');
  const row = normalizeAdsbOpenSkyRow(['heli01', 'HELI', 'France', 1, 2, 5.08, 45.73, 100, false, 20, 90, 0, null, 100, '', false, 0, 8]);
  assert.equal(row.helicopter, true);
  assert.equal(row.category, 8);
});

test('worker vols : API publique Lyon Aéroports normalisée, site hors allowlist ignoré, replis 401/429/504 chiffrés', async (t) => {
  const seen = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    const target = String(url);
    seen.push(target);
    if (target.startsWith('https://www.lyonaeroports.com/api/flights/list?direction=D')) {
      return new Response(JSON.stringify([
        { CLETRF: '1', NUMVOL: 'AF1234', NUMOACI: 'AFR1234', HORAIRE: '2026-12-16 07:00:00', SENS: 'D', STATUTF: 'RETARD', HORAIREHR: '07:00', CIE_LIBELLE: 'Air France', CODEESC1: 'CDG', AERO_SLIBELLE: 'Paris CDG', TERMINAL: 'T1', PORTE: 'A12', EOBT_DTH: '16/12/2026 07:15' },
        { CLETRF: '2', NUMVOL: 'AF999', NUMOACI: 'AFR999', HORAIRE: '2026-12-16 08:00:00', SENS: 'A', STATUTF: '' },
      ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (target.includes('opensky-network.org/api/flights/')) {
      return new Response(JSON.stringify([{ icao24: 'abc123', callsign: 'AFR1', firstSeen: 100, lastSeen: 200, estDepartureAirport: 'LFLL', estArrivalAirport: 'LFPO' }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response('', { status: 404 });
  });
  const site = encodeURIComponent('https://www.lyonaeroports.com/');
  const response = await worker.fetch(req(`/api/atlas/air?kind=flights&op=departure&airport=LFLL&begin=1797393600&end=1797415200&site=${site}`), {});
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.provider.id, 'lyon-aeroports');
  assert.equal(body.attempts[0].id, 'site-officiel');
  assert.equal(body.attempts[0].ok, true);
  assert.equal(body.read, 2);
  assert.equal(body.count, 1);
  const item = body.items[0];
  assert.equal(item.callsign, 'AFR1234');
  assert.equal(item.scheduledTime, '07:00');
  assert.equal(item.city, 'Paris CDG');
  assert.equal(item.terminal, 'T1');
  assert.equal(item.gate, 'A12');
  assert.equal(item.status, 'RETARD');
  assert.equal(item.delayMinutes, 15);
  assert.equal(item.endTime, item.time + 15 * 60);
  assert.ok(seen[0].startsWith('https://www.lyonaeroports.com/api/flights/list?direction=D'));

  // Site inconnu : aucune requête vers l’hôte non allowlisté, repli OpenSky.
  seen.length = 0;
  const badSite = await worker.fetch(req(`/api/atlas/air?kind=flights&op=departure&airport=LFLL&begin=1000&end=2000&site=${encodeURIComponent('https://exemple.invalid/')}`), {});
  assert.equal(badSite.status, 200);
  const badBody = await badSite.json();
  assert.equal(badBody.provider.id, 'opensky');
  assert.ok(!seen.some(url => url.includes('exemple.invalid')));
  assert.ok(seen.some(url => url.includes('opensky-network.org/api/flights/departure')));

  for (const bad of [
    '/api/atlas/air?kind=flights&op=nope&airport=LFLL&begin=1&end=2',
    '/api/atlas/air?kind=flights&op=departure&airport=LF&begin=1&end=2',
    '/api/atlas/air?kind=flights&op=departure&airport=LFLL&begin=2&end=1',
  ]) assert.equal((await worker.fetch(req(bad), {})).status, 400, bad);
});

test('worker vols : site 401 puis OpenSky 429 ou délai dépassé rendent le blocage chiffré', async (t) => {
  let mode = '429';
  t.mock.method(globalThis, 'fetch', async (url) => {
    const target = String(url);
    if (target.includes('lyonaeroports.com/api/flights/list')) return new Response('non autorisé', { status: 401 });
    if (mode === '429') return new Response('Too many requests', { status: 429, headers: { 'x-rate-limit-retry-after-seconds': '3600' } });
    throw new DOMException('timeout', 'TimeoutError');
  });
  const site = encodeURIComponent('https://www.lyonaeroports.com/');
  const path = `/api/atlas/air?kind=flights&op=arrival&airport=LFLL&begin=1000&end=2000&site=${site}`;
  const r429 = await worker.fetch(req(path), {});
  assert.equal(r429.status, 429);
  const body429 = await r429.json();
  assert.equal(body429.attempts.length, 2);
  assert.equal(body429.attempts[0].status, 401);
  assert.equal(body429.attempts[1].status, 429);
  assert.match(body429.reason, /quota amont épuisé/);
  assert.match(body429.reason, /3600 s/);
  mode = 'timeout';
  const r504 = await worker.fetch(req(path), {});
  assert.equal(r504.status, 504);
  const body504 = await r504.json();
  assert.equal(body504.ok, false);
  assert.equal(body504.attempts.length, 2);
  assert.equal(body504.attempts[0].status, 401);
  assert.equal(body504.attempts[1].status, 504);
  assert.match(body504.reason, /délai dépassé/);
});

test('worker taxis : catalogue ouvert distinct taxis/VTC, filtre par rayon, sources en erreur et blocages chiffrés', async () => {
  const catalog = JSON.parse(readFileSync('public/atlas/taxis/sources.json', 'utf8'));
  const env = { ASSETS: { fetch: async () => Response.json(catalog) } };
  const global = await worker.fetch(req('/api/atlas/taxis'), env);
  assert.equal(global.status, 200);
  const all = await global.json();
  assert.equal(all.ok, true);
  assert.equal(all.totals.sources, 16);
  assert.equal(all.totals.points, 4138);
  assert.equal(all.totals.taxis.sources, 16);
  assert.equal(all.totals.taxis.points, 4138);
  assert.equal(all.totals.foreign.sources, 4);
  assert.equal(all.totals.foreign.points, 709);
  assert.equal(all.sources.filter(source => !source.foreign).length, 12);
  assert.equal(all.sources.filter(source => !source.foreign).reduce((sum, source) => sum + source.pointsCount, 0), 3429);
  assert.equal(all.totals.derived, 34);
  assert.equal(all.totals.errors, 1);
  assert.equal(all.totals.blockedSources, 5);
  assert.equal(all.totals.liftedSources, 1);
  assert.equal(all.taxis.sources.length, 16);
  assert.equal(all.taxis.points.length, 4138);
  assert.equal(all.vtc.sources.length, 0);
  assert.equal(all.vtc.points.length, 0);
  assert.equal(all.vtc.examinedDatasets, 71);
  assert.equal(all.vtc.blocker.detail, '0 source ouverte, 0 point, 71 jeux examinés');
  assert.match(all.blockers.map(blocker => blocker.detail).join(' '), /Anglet \(HTTP 404/);
  assert.equal(all.errors[0].name, "Stations de taxis sur la commune d'Anglet");
  assert.equal(all.errors[0].reason, 'HTTP 404');
  const sourceByName = new Map(all.taxis.sources.map(source => [source.name, source]));
  assert.equal(sourceByName.get('Stations de taxi OpenStreetMap (France)').pointsCount, 1626);
  assert.equal(sourceByName.get('Stations de taxi en France').pointsCount, 914);
  assert.equal(sourceByName.get('Stations de taxi').pointsCount, 420);
  assert.equal(sourceByName.get('Stations Taxi de la Métropole de Lyon').pointsCount, 111);
  assert.equal(sourceByName.get('Stations de taxi sur le territoire du SMMAG').pointsCount, 92);
  assert.equal(sourceByName.get('Marseille - Localisation des stations de taxis').pointsCount, 82);
  assert.equal(sourceByName.get('Stations de taxis Métropole Rouen Normandie').pointsCount, 49);
  assert.equal(sourceByName.get('Emplacements taxis').pointsCount, 42);
  assert.equal(sourceByName.get('Emplacements de stationnement réservé Naolib de Nantes Métropole').pointsCount, 34);
  assert.equal(sourceByName.get('Emplacements de stationnement réservé Naolib de Nantes Métropole').derivedCount, 34);
  assert.equal(sourceByName.get('Places de stationnement réservé sur Rennes Métropole').pointsCount, 27);
  assert.equal(sourceByName.get('Places de stationnement "Taxi"').pointsCount, 24);
  assert.equal(sourceByName.get('Stations de taxi à Antibes Juan-les-Pins').pointsCount, 8);
  assert.equal(sourceByName.get('Stations de taxi Suisse (GeoJSON) -- ALPHA').pointsCount, 415);
  assert.equal(sourceByName.get('Taxi Rank Locations').pointsCount, 199);
  assert.equal(sourceByName.get('Taxi Ranks').pointsCount, 77);
  assert.equal(sourceByName.get('Taxi / Hackney Carriage Ranks').pointsCount, 18);

  // Paris centre, rayon 30 km : seules les sources franciliennes sont dans le rayon, VTC reste bloqué.
  const paris = await worker.fetch(req('/api/atlas/taxis?lat=48.8566&lon=2.3522&radiusKm=30'), env);
  assert.equal(paris.status, 200);
  const body = await paris.json();
  assert.equal(body.center.lat, 48.8566);
  assert.equal(body.radiusKm, 30);
  assert.ok(body.taxis.total > 0 && body.taxis.total < 3429);
  assert.equal(body.taxis.points.length, body.taxis.total);
  assert.ok(body.taxis.points.every(point => point.category === 'taxi' && point.distanceKm <= 30));
  assert.equal(body.vtc.total, 0);
  assert.equal(body.vtc.blocker.detail, '0 source ouverte, 0 point, 71 jeux examinés');
  assert.equal(body.totals.errors, 1);
  assert.ok(body.sources.some(source => source.inZone > 0 && source.pointsCount === 420));

  // Zone vide : blocage taxis chiffré, sources et erreurs toujours chiffrées.
  const empty = await worker.fetch(req('/api/atlas/taxis?lat=0&lon=0&radiusKm=10'), env);
  assert.equal(empty.status, 200);
  const emptyBody = await empty.json();
  assert.equal(emptyBody.taxis.total, 0);
  assert.equal(emptyBody.vtc.total, 0);
  const emptyBlocker = emptyBody.blockers.find(blocker => blocker.kind === 'taxis');
  assert.ok(emptyBlocker && emptyBlocker.count === 0);
  assert.match(emptyBlocker.detail, /0 station dans 10 km/);
  assert.match(emptyBlocker.detail, /4 138 point\(s\) sur 16 source\(s\) ouvertes/);
  assert.equal(emptyBody.blockers.find(blocker => blocker.kind === 'errors').count, 1);

  // Validation des paramètres et méthode.
  for (const bad of [
    '/api/atlas/taxis?lat=999&lon=2',
    '/api/atlas/taxis?lat=45',
    '/api/atlas/taxis?lat=45&lon=5&radiusKm=0',
    '/api/atlas/taxis?lat=45&lon=5&radiusKm=999999',
  ]) assert.equal((await worker.fetch(req(bad), env)).status, 400, bad);
  assert.equal((await worker.fetch(req('/api/atlas/taxis', { method: 'POST' }), env)).status, 405);
  resetTaxisCatalogCache();
  const missing = await worker.fetch(req('/api/atlas/taxis'), { ASSETS: { fetch: async () => new Response('absent', { status: 404 }) } });
  assert.equal(missing.status, 503);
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
