import test from 'node:test';
import assert from 'node:assert/strict';
import {
  answerBusinessQuestion,
  parseBusinessQuestion,
  registerUnlockRequest,
} from './chat.js';
import { FIELD_MANDATES } from './swarm.js';

const store = {
  count: () => 3,
  query: () => [
    { country: 'FR', total: 12 },
    { country: 'DE', total: 4 },
  ],
};

test('bulk download questions are their own intent', async () => {
  assert.equal(
    parseBusinessQuestion('quels annuaires peut-on télécharger ?').intent,
    'bulk',
  );
  assert.equal(
    parseBusinessQuestion('les fichiers complets de registre').intent,
    'bulk',
  );
  const answer = await answerBusinessQuestion({
    message: 'télécharge les annuaires',
    store,
  });
  assert.equal(answer.intent, 'bulk');
  assert.ok(answer.stats.total >= 20);
  assert.ok(answer.stats.direct >= 10);
  assert.match(answer.answer, /scripts\/directories\.mjs/);
  assert.match(answer.answer, /licence/i);
});

test('register questions are their own intent, not a company search', () => {
  assert.equal(
    parseBusinessQuestion('quels registres couvrent le Kenya ?').intent,
    'registers',
  );
  assert.equal(
    parseBusinessQuestion('SIRENE, c’est ouvert ?').intent,
    'registers',
  );
  assert.equal(parseBusinessQuestion('lance la meute').intent, 'swarm');
  assert.equal(
    parseBusinessQuestion('je cherche les chocolatiers de ma ville').intent,
    'find',
  );
});

test('a named register gets its access model, fields and blocker', async () => {
  const answer = await answerBusinessQuestion({
    message: 'SIRENE, c’est ouvert ?',
    store,
  });
  assert.equal(answer.intent, 'registers');
  assert.equal(answer.stats.country, 'FR');
  assert.equal(answer.stats.access, 'open-api');
  assert.equal(answer.stats.blocked, false);
  assert.match(answer.answer, /SIRENE/);
  assert.match(answer.answer, /API/);
});

test('coverage answers name the gap between the book and machine access', async () => {
  const answer = await answerBusinessQuestion({
    message: 'où manque-t-il des sources ?',
    store,
  });
  assert.equal(answer.intent, 'registers');
  assert.ok(answer.stats.directory >= 60);
  assert.ok(answer.answer.includes('Allemagne'));
  assert.ok(answer.answer.includes('Plan de l’agent 1'));
});

test('an unlock question resolves to a register and its real blocker', () => {
  const portugal = registerUnlockRequest(
    'débloque l’accès au registre du Portugal',
  );
  assert.equal(portugal.country, 'PT');
  assert.equal(portugal.blocker, 'licence');
  assert.ok(portugal.title.includes('Portugal'));
  assert.ok(portugal.detail.includes('BRIS'));

  const germany = registerUnlockRequest('ouvre l’accès au Handelsregister');
  assert.equal(germany.country, 'DE');
  assert.equal(germany.blocker, 'no-machine-access');

  assert.equal(registerUnlockRequest('je cherche les chocolatiers'), null);
  assert.equal(
    registerUnlockRequest('je cherche les chocolatiers en France'),
    null,
  );
});

test('duplicate questions are answered from the book, without merging', async () => {
  const rows = [
    {
      id: 'a',
      name: 'SARL Boulangerie Martin',
      country: 'FR',
      city: 'Lyon',
      source: 'osm',
    },
    {
      id: 'b',
      name: 'Boulangerie Martin',
      country: 'FR',
      city: 'Lyon',
      source: 'sirene',
    },
  ];
  const answer = await answerBusinessQuestion({
    message: 'où sont les doublons ?',
    store: { ...store, search: () => rows },
  });
  assert.equal(answer.intent, 'duplicates');
  assert.equal(answer.stats.groups, 1);
  assert.equal(answer.stats.redundant, 1);
  assert.match(answer.answer, /Aucune fusion automatique/);
});

test('the swarm intent reports state or says how to start it', async () => {
  const idle = await answerBusinessQuestion({
    message: 'lance la meute',
    store,
    swarm: () => ({
      running: false,
      lanes: 6,
      stats: { processed: 0, filled: 0, failures: 0 },
      laneState: [],
      mandates: FIELD_MANDATES,
    }),
  });
  assert.equal(idle.intent, 'swarm');
  assert.match(idle.answer, /Meute prête/);
  assert.equal(idle.stats.pending, 3);

  const running = await answerBusinessQuestion({
    message: 'où en est la meute ?',
    store,
    swarm: () => ({
      running: true,
      lanes: 6,
      stats: { processed: 10, filled: 24, failures: 0 },
      laneState: [],
      mandates: FIELD_MANDATES,
    }),
  });
  assert.match(running.answer, /Meute active/);
  assert.equal(running.stats.processed, 10);
});

test('keyless sources are answered from the audited catalogue', async () => {
  assert.equal(
    parseBusinessQuestion('quelles sources marchent sans compte ?').intent,
    'keyless',
  );
  // "registres" must not steal the question: the account constraint decides.
  assert.equal(
    parseBusinessQuestion('des registres sans compte, ça existe ?').intent,
    'keyless',
  );
  const answer = await answerBusinessQuestion({
    message: 'quelles sources marchent sans compte ?',
    store,
  });
  assert.equal(answer.intent, 'keyless');
  assert.match(answer.answer, /GLEIF/);
  assert.match(answer.answer, /sans compte ni clé/);
  assert.ok(answer.stats.countries >= 15);
  assert.ok(answer.stats.total >= 20);
  assert.ok(answer.stats.accountRequired >= 5);
});
