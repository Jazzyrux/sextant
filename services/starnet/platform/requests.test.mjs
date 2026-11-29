import test from 'node:test';
import assert from 'node:assert/strict';
import {
  openRequestStore,
  REQUEST_KINDS,
  REQUEST_STATUSES,
} from './requests.js';

const store = () => openRequestStore({ file: ':memory:' });

test('a request is created new, with one vote and the declared kind', () => {
  const requests = store();
  const created = requests.create({
    kind: 'connector',
    title: 'Ajouter le registre italien',
    detail: 'Registro Imprese, par province.',
    requester: 'équipe commerciale',
  });
  assert.equal(created.status, 'new');
  assert.equal(created.votes, 1);
  assert.equal(created.kind, 'connector');
  assert.equal(created.requester, 'équipe commerciale');
  assert.ok(REQUEST_KINDS.includes(created.kind));
  requests.close();
});

test('a blank title, an unknown kind and an oversized field are refused or cut', () => {
  const requests = store();
  assert.throws(() => requests.create({ title: '   ' }), /titre/);
  assert.throws(
    () => requests.create({ title: 'x', kind: 'spaceship' }),
    /inconnu/,
  );
  const created = requests.create({ title: 't', detail: 'x'.repeat(5000) });
  assert.equal(created.detail.length, 4000);
  requests.close();
});

test('voting increments once per call and survives the list ordering', () => {
  const requests = store();
  const first = requests.create({ title: 'A' });
  const second = requests.create({ title: 'B' });
  requests.vote(first.id);
  requests.vote(first.id);
  const rows = requests.list();
  const voted = rows.find((row) => row.id === first.id);
  assert.equal(voted.votes, 3);
  assert.equal(rows.length, 2);
  assert.equal(requests.vote(second.id).votes, 2);
  assert.equal(requests.vote('nope'), null);
  requests.close();
});

test('the pipeline moves forward and refuses an illegal jump', () => {
  const requests = store();
  const created = requests.create({ title: 'Ajouter les Pays-Bas' });
  assert.throws(
    () => requests.transition(created.id, 'shipped'),
    (error) => error.code === 'BAD_TRANSITION' && error.from === 'new',
  );
  assert.equal(requests.transition(created.id, 'triaged').status, 'triaged');
  assert.equal(requests.transition(created.id, 'planned').status, 'planned');
  assert.equal(requests.transition(created.id, 'building').status, 'building');
  const shipped = requests.transition(created.id, 'shipped', 'livré en v0.4');
  assert.equal(shipped.status, 'shipped');
  assert.equal(shipped.note, 'livré en v0.4');
  assert.throws(() => requests.transition(created.id, 'nope'), /titre|Statut/);
  requests.close();
});

test('a building request is listed before a shipped one, and stats add up', () => {
  const requests = store();
  const shipped = requests.create({ title: 'Livré' });
  requests.transition(shipped.id, 'triaged');
  requests.transition(shipped.id, 'planned');
  requests.transition(shipped.id, 'building');
  requests.transition(shipped.id, 'shipped');
  requests.create({ title: 'Nouveau' });
  assert.equal(requests.list()[0].title, 'Nouveau');
  const stats = requests.stats();
  const total = stats.reduce((sum, row) => sum + row.total, 0);
  assert.equal(total, 2);
  assert.ok(REQUEST_STATUSES.includes(stats[0].status));
  requests.close();
});
