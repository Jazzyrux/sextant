import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CLIENT_ONLY_SITE,
  NO_SERVER_CODE,
  noteServerAbsent,
  noteServerPresent,
  onServerPresenceChange,
  presenceReady,
  probeServerPresence,
  resetServerPresence,
  serverAbsenceReason,
  serverIsAbsent,
  serverReplyIsClientOnly,
} from './serverPresence.js';

const jsonResponse = (payload, status = 200) => ({
  status,
  ok: status >= 200 && status < 300,
  json: async () => payload,
});

const htmlResponse = (status = 200) => ({
  status,
  ok: true,
  json: async () => {
    throw new SyntaxError('Unexpected token <');
  },
});

/** A reply whose body and type are readable, like a real Response. */
const textResponse = (body, contentType = 'application/json') => ({
  status: 200,
  ok: true,
  headers: { get: (name) => (String(name).toLowerCase() === 'content-type' ? contentType : null) },
  text: async () => body,
});

test('only an explicit client-only answer is trusted', () => {
  assert.equal(serverReplyIsClientOnly({ code: NO_SERVER_CODE }), true);
  assert.equal(serverReplyIsClientOnly({ site: CLIENT_ONLY_SITE }), true);
  assert.equal(serverReplyIsClientOnly({ code: 'OTHER' }), false);
  assert.equal(serverReplyIsClientOnly({ error: 'boom' }), false);
  assert.equal(serverReplyIsClientOnly(null), false);
  assert.equal(serverReplyIsClientOnly('NO_SERVER'), false);
});

test('presence changes notify subscribers until they unsubscribe', () => {
  resetServerPresence();
  const seen = [];
  const off = onServerPresenceChange((presence) => seen.push(presence));
  noteServerAbsent('client only');
  assert.equal(serverIsAbsent(), true);
  assert.equal(serverAbsenceReason(), 'client only');
  noteServerAbsent('client only'); // unchanged, no duplicate notification
  noteServerPresent();
  off();
  noteServerAbsent('after unsubscribe');
  assert.deepEqual(
    seen.map((entry) => entry.absent),
    [true, false],
  );
  resetServerPresence();
});

test('a throwing subscriber cannot stop the others', () => {
  resetServerPresence();
  let reached = 0;
  const offBad = onServerPresenceChange(() => {
    throw new Error('subscriber bug');
  });
  const offGood = onServerPresenceChange(() => {
    reached += 1;
  });
  noteServerAbsent('x');
  offBad();
  offGood();
  resetServerPresence();
  assert.equal(reached, 1);
});

test('probe: the static host publishes NO_SERVER', async () => {
  resetServerPresence();
  const result = await probeServerPresence({
    fetchImpl: async () =>
      jsonResponse({ error: 'client only', code: NO_SERVER_CODE }, 503),
  });
  assert.deepEqual(result, {
    checked: true,
    absent: true,
    reason: 'client only',
  });
  assert.equal(serverIsAbsent(), true);
  resetServerPresence();
});

test('probe: the health site name alone is enough', async () => {
  resetServerPresence();
  const result = await probeServerPresence({
    fetchImpl: async () => jsonResponse({ ok: true, site: CLIENT_ONLY_SITE }),
  });
  assert.equal(result.absent, true);
  resetServerPresence();
});

test('presence: a health reply is judged on its body, not its status', async () => {
  // 1. The static host sends its own page, in 200 text/html.
  resetServerPresence();
  const page = await probeServerPresence({
    fetchImpl: async () =>
      textResponse('<!doctype html><html><body>app</body></html>', 'text/html; charset=utf-8'),
  });
  assert.deepEqual(page, { checked: true, absent: true, reason: '' });
  assert.equal(serverIsAbsent(), true);

  // 1b. Same verdict on the body alone, without a usable content type.
  resetServerPresence();
  const bare = await probeServerPresence({
    fetchImpl: async () => textResponse('<html><body>app</body></html>', ''),
  });
  assert.equal(bare.absent, true);

  // 2. The host publishes the NO_SERVER code, in 200.
  resetServerPresence();
  const code = await probeServerPresence({
    fetchImpl: async () =>
      textResponse(JSON.stringify({ code: NO_SERVER_CODE, error: 'client only' })),
  });
  assert.deepEqual(code, { checked: true, absent: true, reason: 'client only' });

  // 3. A health JSON object means the server is there.
  resetServerPresence();
  noteServerAbsent('stale');
  const health = await probeServerPresence({
    fetchImpl: async () => textResponse(JSON.stringify({ ok: true, uptimeS: 12 })),
  });
  assert.deepEqual(health, { checked: true, absent: false });
  assert.equal(serverIsAbsent(), false);
  resetServerPresence();
});

test('probe: json-only stubs still work', async () => {
  resetServerPresence();
  noteServerAbsent('stale');
  const result = await probeServerPresence({
    fetchImpl: async () => jsonResponse({ ok: true }),
  });
  assert.equal(result.absent, false);
  resetServerPresence();
});

test('probe: a failed request keeps the previous answer', async () => {
  resetServerPresence();
  noteServerAbsent('known');
  const result = await probeServerPresence({
    fetchImpl: async () => {
      throw new TypeError('Failed to fetch');
    },
  });
  assert.deepEqual(result, { checked: false, absent: true });
  assert.equal(serverAbsenceReason(), 'known');
  resetServerPresence();
});

test('probe: no fetch implementation is a no-op, not a claim', async () => {
  resetServerPresence();
  const result = await probeServerPresence({ fetchImpl: null });
  assert.deepEqual(result, { checked: false, absent: false });
  resetServerPresence();
});

test('presenceReady shares one probe between callers', async () => {
  resetServerPresence();
  const previous = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return textResponse(JSON.stringify({ code: NO_SERVER_CODE }));
  };
  try {
    const [first, second] = await Promise.all([presenceReady(), presenceReady()]);
    assert.equal(calls, 1, 'one probe for every caller');
    assert.equal(first.absent, true);
    assert.equal(second.absent, true);
    assert.equal(serverIsAbsent(), true);
  } finally {
    globalThis.fetch = previous;
    resetServerPresence();
  }
});

test('presenceReady waits for the probe before answering', async () => {
  resetServerPresence();
  const previous = globalThis.fetch;
  globalThis.fetch = async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
    return textResponse(JSON.stringify({ code: NO_SERVER_CODE }));
  };
  try {
    const started = Date.now();
    const answer = await presenceReady();
    assert.ok(Date.now() - started >= 25, 'the caller waited for the probe');
    assert.equal(answer.absent, true);
  } finally {
    globalThis.fetch = previous;
    resetServerPresence();
  }
});
