import test from 'node:test';
import assert from 'node:assert/strict';

import { createLimiter } from './limiter.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));

test('deux appelants partagent un seul travail pour la même clé', async () => {
  const limiter = createLimiter({ timeoutMs: 5_000 });
  let runs = 0;
  const work = async () => {
    runs += 1;
    await tick();
    return 'png';
  };
  const first = new AbortController();
  const second = new AbortController();
  const [a, b] = await Promise.all([
    limiter.shared('image:radar', work, first.signal),
    limiter.shared('image:radar', work, second.signal),
  ]);
  assert.equal(runs, 1);
  assert.equal(a, 'png');
  assert.equal(b, 'png');
  await tick();
  assert.equal(limiter.has('image:radar'), false);
});

test('une clé différente relance un travail', async () => {
  const limiter = createLimiter({ timeoutMs: 5_000 });
  let runs = 0;
  const work = async () => {
    runs += 1;
    return runs;
  };
  const client = new AbortController();
  await limiter.shared('a', work, client.signal);
  await limiter.shared('b', work, client.signal);
  assert.equal(runs, 2);
});

test('le travail s’arrête quand le dernier appelant abandonne', async () => {
  const limiter = createLimiter({ timeoutMs: 5_000 });
  const client = new AbortController();
  let aborted = false;
  const pending = limiter.shared(
    'image:clouds',
    (signal) =>
      new Promise((resolve) => {
        signal.addEventListener(
          'abort',
          () => {
            aborted = true;
            resolve(null);
          },
          { once: true },
        );
      }),
    client.signal,
  );
  await tick();
  client.abort();
  await assert.rejects(pending);
  await tick();
  assert.equal(aborted, true);
  assert.equal(limiter.has('image:clouds'), false);
});

test('un appelant déjà annulé ne lance aucun travail', async () => {
  const limiter = createLimiter({ timeoutMs: 5_000 });
  const client = new AbortController();
  client.abort();
  let runs = 0;
  await assert.rejects(
    limiter.shared(
      'x',
      async () => {
        runs += 1;
      },
      client.signal,
    ),
  );
  assert.equal(runs, 0);
});
