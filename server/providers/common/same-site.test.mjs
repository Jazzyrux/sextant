import assert from 'node:assert/strict';
import test from 'node:test';

import { sameSiteGated, selfOriginGated } from './same-site.js';

/** The minimum a gate touches: headers, a socket address, and a response. */
function request(headers, address = '127.0.0.1') {
  return { method: 'POST', url: '/', headers, socket: { remoteAddress: address } };
}

function response() {
  return {
    statusCode: 200,
    headers: {},
    body: '',
    setHeader(name, value) {
      this.headers[String(name).toLowerCase()] = value;
    },
    end(body) {
      this.body = String(body || '');
    },
  };
}

const PREVIEW = 'https://pv-sextant.example';

/** The app's own page as the tunnel delivers it: the forwarding headers the
 * proxy adds, `Host` rewritten to the machine it forwards to, and the browser's
 * same-origin testimony. A same-origin GET carries no `Origin`. */
const TUNNELED_GET = {
  host: '10.90.0.7:3003',
  referer: `${PREVIEW}/?admin=connections`,
  'sec-fetch-site': 'same-origin',
  'sec-fetch-mode': 'cors',
  'x-forwarded-proto': 'https',
  'x-forwarded-for': '203.0.113.7',
  'cf-connecting-ip': '203.0.113.7',
};

/** A write from that same page: the browser adds `Origin`. */
const TUNNELED_POST = {
  ...TUNNELED_GET,
  origin: PREVIEW,
};

function run(gate, headers) {
  const res = response();
  let called = false;
  gate(() => {
    called = true;
    return undefined;
  })(request(headers), res);
  return { called, res };
}

test('the app own page through the tunnel reaches the action', () => {
  const read = run(selfOriginGated, TUNNELED_GET);
  assert.equal(read.called, true);
  assert.equal(read.res.body, '');
  assert.equal(read.res.statusCode, 200);

  const write = run(selfOriginGated, TUNNELED_POST);
  assert.equal(write.called, true);
});

test('a cross-site, same-site or originless proxied call never reaches it', () => {
  const crossSite = run(selfOriginGated, {
    ...TUNNELED_GET,
    'sec-fetch-site': 'cross-site',
  });
  assert.equal(crossSite.called, false);
  assert.equal(crossSite.res.statusCode, 403);
  assert.match(crossSite.res.body, /Proxied requests are not accepted/);

  const sibling = run(selfOriginGated, {
    ...TUNNELED_GET,
    'sec-fetch-site': 'same-site',
  });
  assert.equal(sibling.called, false);
  assert.equal(sibling.res.statusCode, 403);

  // A tool past the tunnel with no browser testimony at all.
  const originless = run(selfOriginGated, {
    host: TUNNELED_GET.host,
    'x-forwarded-proto': 'https',
    'x-forwarded-for': TUNNELED_GET['x-forwarded-for'],
  });
  assert.equal(originless.called, false);
  assert.equal(originless.res.statusCode, 403);
});

test('an opaque, malformed or contradictory origin is refused', () => {
  const opaque = run(selfOriginGated, {
    ...TUNNELED_POST,
    origin: 'null',
  });
  assert.equal(opaque.called, false);
  assert.equal(opaque.res.statusCode, 403);

  const malformed = run(selfOriginGated, {
    ...TUNNELED_POST,
    origin: 'pas une origine',
  });
  assert.equal(malformed.called, false);
  assert.equal(malformed.res.statusCode, 403);

  const contradictory = run(selfOriginGated, {
    ...TUNNELED_POST,
    origin: 'https://evil.example',
  });
  assert.equal(contradictory.called, false, 'Origin disagrees with Referer');
  assert.equal(contradictory.res.statusCode, 403);
});

test('the stricter gate still refuses the same tunnelled call', () => {
  const { called, res } = run(sameSiteGated, TUNNELED_GET);
  assert.equal(called, false, 'cost-bearing routes keep their proxy refusal');
  assert.equal(res.statusCode, 403);
});

test('a loopback tool with no browser headers still passes both gates', () => {
  const plain = { host: '127.0.0.1:4180' };
  assert.equal(run(selfOriginGated, plain).called, true);
  assert.equal(run(sameSiteGated, plain).called, true);
});

test('a real cross-origin request is refused even without proxy headers', () => {
  const { called, res } = run(selfOriginGated, {
    host: '127.0.0.1:4180',
    origin: 'https://evil.example',
    'sec-fetch-site': 'cross-site',
  });
  assert.equal(called, false);
  assert.equal(res.statusCode, 403);
});
