import assert from 'node:assert/strict';
import test from 'node:test';

import {
  noteServerAbsent,
  noteServerPresent,
  resetServerPresence,
  serverIsAbsent,
} from '../mechanics/serverPresence.js';
import { lireApi } from './lire-api.ts';
import { PHRASE_SANS_SERVEUR, PHRASE_SERVEUR_MUET } from '../front/lib/releve.ts';

const reponse = (body, contentType = 'application/json', ok = true) => ({
  ok,
  headers: { get: (name) => (String(name).toLowerCase() === 'content-type' ? contentType : null) },
  text: async () => body,
});

test('serveur absent : aucune requête ne part et le refus porte la phrase', async () => {
  resetServerPresence();
  noteServerAbsent('hôte statique');
  let touched = 0;
  const lecture = await lireApi('/api/businesses/factions', {
    fetchImpl: async () => {
      touched += 1;
      return reponse('{}');
    },
  });
  assert.deepEqual(lecture, {
    ok: false,
    motif: 'sans-serveur',
    phrase: PHRASE_SANS_SERVEUR,
  });
  assert.equal(touched, 0, 'le fetch ne doit pas être appelé');
  resetServerPresence();
});

test('serveur présent : la donnée revient', async () => {
  resetServerPresence();
  noteServerPresent();
  const lecture = await lireApi('/api/terrain/heights', {
    fetchImpl: async () => reponse(JSON.stringify({ heights: [12] })),
  });
  assert.deepEqual(lecture, { ok: true, data: { heights: [12] } });
  resetServerPresence();
});

test('une page en 200 vaut « pas de serveur » et le retient', async () => {
  resetServerPresence();
  noteServerPresent();
  const lecture = await lireApi('/api/cctv/health', {
    fetchImpl: async () => reponse('<!doctype html><html></html>', 'text/html; charset=utf-8'),
  });
  assert.equal(lecture.ok, false);
  assert.equal(lecture.motif, 'sans-serveur');
  assert.equal(lecture.phrase, PHRASE_SANS_SERVEUR);
  assert.equal(serverIsAbsent(), true);
  resetServerPresence();
});

test('un échec réseau garde la phrase serveur muet', async () => {
  resetServerPresence();
  noteServerPresent();
  const lecture = await lireApi('/api/businesses/factions', {
    fetchImpl: async () => {
      throw new TypeError('Failed to find host');
    },
  });
  assert.deepEqual(lecture, { ok: false, motif: 'echec', phrase: PHRASE_SERVEUR_MUET });
  resetServerPresence();
});

test('un chemin hors /api est refusé avant le réseau', async () => {
  resetServerPresence();
  noteServerPresent();
  let touched = 0;
  const lecture = await lireApi('/health', {
    fetchImpl: async () => {
      touched += 1;
      return reponse('{}');
    },
  });
  assert.equal(lecture.ok, false);
  assert.equal(touched, 0);
  resetServerPresence();
});
