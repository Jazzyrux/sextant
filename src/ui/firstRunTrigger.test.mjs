/* Le choix de vue, rouvert depuis la barre d'actions.
 *
 * La carte ne s'ouvre plus sur une modale ; ce registre est le seul chemin qui
 * rouvre la carte. Un test court : poser, ouvrir, retirer — et jamais deux
 * cartes demandées par un bouton qui ne fait rien.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  firstRunCanOpen,
  installFirstRunOpener,
  openFirstRun,
} from './firstRunTrigger.js';

test('sans ouverture branchée, le bouton ne prétend rien', () => {
  const detach = installFirstRunOpener(null);
  assert.equal(firstRunCanOpen(), false);
  assert.equal(openFirstRun(), false);
  detach();
});

test('l’ouverture branchée est appelée une fois par clic', () => {
  let calls = 0;
  const detach = installFirstRunOpener(() => {
    calls += 1;
    return true;
  });
  assert.equal(firstRunCanOpen(), true);
  assert.equal(openFirstRun(), true);
  assert.equal(openFirstRun(), true);
  assert.equal(calls, 2);
  detach();
  assert.equal(firstRunCanOpen(), false);
});

test('retirer une autre ouverture ne casse pas celle qui est posée', () => {
  const second = installFirstRunOpener(() => true);
  const first = installFirstRunOpener(() => true);
  // `second` n'est plus celui qui est posé : son détachement ne fait rien.
  second();
  assert.equal(openFirstRun(), true);
  first();
  assert.equal(openFirstRun(), false);
});
