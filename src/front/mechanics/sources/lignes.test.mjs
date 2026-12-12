import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compterParEtat,
  etatDe,
  famillesDe,
  filtrer,
  lignesDe,
  lignesDuRegistre,
} from './lignes.mjs';

const couche = (over = {}) => ({
  id: 'layer-a',
  kind: 'layer',
  label: 'Couche A',
  category: 'conflit',
  provider: 'Fournisseur A',
  license: 'Licence A',
  access: 'live',
  ...over,
});

test('les quatre états se lisent sur l’accès et le dernier relevé mesuré', () => {
  assert.equal(etatDe(couche({ probe: { http: 200 } })).id, 'live');
  assert.equal(etatDe(couche({ probe: { http: 503 } })).id, 'muet');
  assert.equal(etatDe(couche({ probe: { ok: false } })).id, 'muet');
  assert.equal(etatDe(couche()).id, 'jamais-lu');
  assert.equal(etatDe(couche({ access: 'key', reason: 'clé requise' })).id, 'fermee');
  assert.equal(etatDe(couche({ access: 'unavailable' })).id, 'fermee');
});

test('une source fermée ou muette porte sa raison, jamais un vide', () => {
  assert.equal(etatDe(couche({ access: 'key' })).raison, 'clé requise');
  assert.equal(
    etatDe(couche({ access: 'unavailable', reason: 'aucun flux public' })).raison,
    'aucun flux public',
  );
  assert.match(etatDe(couche({ probe: { http: 404 } })).raison, /HTTP 404/);
  assert.match(etatDe(couche({ probe: { ok: false } })).raison, /relevé/);
});

test('la liste est une seule : les couches puis les flux, jamais deux listes', () => {
  const lignes = lignesDe({
    summary: { measuredAt: '2026-12-11' },
    layers: [couche()],
    feeds: [
      {
        id: 'feed-a',
        kind: 'feed',
        label: 'Flux A',
        category: 'politics',
        access: 'live',
        probe: { http: 200 },
      },
    ],
  });
  assert.deepEqual(
    lignes.map((l) => [l.id, l.kind]),
    [
      ['layer-a', 'couche'],
      ['feed-a', 'flux'],
    ],
  );
  // La fraîcheur vient de la mesure, pas de la date du jour.
  assert.equal(lignes[0].fraicheur, '2026-12-11');
  assert.equal(lignes[0].entry.label, 'Couche A', 'la fiche garde l’entrée complète');
});

test('les filtres par état, famille, type et texte couvrent la table', () => {
  const lignes = lignesDe({
    layers: [
      couche({ id: 'a', probe: { http: 200 } }),
      couche({ id: 'b', category: 'militaire', access: 'key' }),
    ],
    feeds: [
      {
        id: 'c',
        kind: 'feed',
        label: 'Économie',
        category: 'economy',
        provider: 'Banque',
        access: 'live',
      },
    ],
  });
  assert.equal(filtrer(lignes, { etat: 'live' }).length, 1);
  assert.equal(filtrer(lignes, { etat: 'fermee' }).length, 1);
  assert.equal(filtrer(lignes, { etat: 'jamais-lu' }).length, 1);
  assert.equal(filtrer(lignes, { famille: 'militaire' }).length, 1);
  assert.equal(filtrer(lignes, { type: 'flux' }).length, 1);
  // Sans accent, « economie » trouve « Économie ».
  assert.equal(filtrer(lignes, { q: 'economie' }).length, 1);
  assert.deepEqual(famillesDe(lignes), ['conflit', 'economy', 'militaire']);
  assert.deepEqual(compterParEtat(lignes), {
    live: 1,
    muet: 0,
    'jamais-lu': 1,
    fermee: 1,
  });
});

test('les sources du registre live entrent dans la même liste, jamais à part', () => {
  const lignes = lignesDe(
    { layers: [couche()] },
    [
      {
        id: 'ais',
        name: 'AISStream',
        family: 'Maritime et ports',
        protocol: 'ws',
        logic: 'AIS muet depuis 6 h alors que le navire est en zone couverte',
        license: 'AISStream ToS',
        url: 'wss://stream.aisstream.io/v0/stream',
        probe: { ok: false },
      },
      {
        id: 'safecast',
        name: 'Safecast',
        family: 'Qualité de l’air',
        protocol: 'http',
        license: 'CC0',
      },
    ],
    '2026-12-11',
  );
  assert.equal(lignes.length, 3);
  assert.equal(lignes[1].kind, 'source');
  assert.equal(lignes[1].etat, 'muet');
  assert.match(lignes[1].raison, /muet depuis 6 h/);
  assert.equal(lignes[2].etat, 'jamais-lu');
  assert.equal(lignes[1].fraicheur, '2026-12-11');
  assert.equal(filtrer(lignes, { type: 'source' }).length, 2);
});
