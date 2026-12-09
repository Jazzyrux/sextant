import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TEXTE_INJOIGNABLE,
  messageIndisponible,
  pastilleDeMode,
  texteAjour,
  texteHorsLigne,
  texteNouvelleVersion,
} from './etat-vue.mjs';

const MIDI = new Date('2026-12-09T12:00:00Z');

test('pastilleDeMode suit le mode de chargement', () => {
  assert.deepEqual(pastilleDeMode('ok', 'à jour'), { variant: 'default', label: 'à jour' });
  assert.deepEqual(pastilleDeMode('alerte', TEXTE_INJOIGNABLE), {
    variant: 'destructive',
    label: TEXTE_INJOIGNABLE,
  });
  assert.deepEqual(pastilleDeMode('attente', 'connexion…'), {
    variant: 'secondary',
    label: 'connexion…',
  });
  assert.deepEqual(pastilleDeMode('neuf', 'nouvelle version'), {
    variant: 'secondary',
    label: 'nouvelle version',
  });
});

test('les textes d’horodatage portent l’heure locale', () => {
  assert.match(texteAjour(MIDI), /^à jour · \d{2}:\d{2}:\d{2}$/);
  assert.match(texteNouvelleVersion(MIDI), /^nouvelle version · \d{2}:\d{2}:\d{2}$/);
  assert.match(texteHorsLigne(MIDI), /^hors ligne · dernier succès \d{2}:\d{2}:\d{2}$/);
});

test('messageIndisponible garde la cause et le délai de reprise', () => {
  assert.equal(
    messageIndisponible('HTTP 503'),
    'Les données ne sont pas joignables (HTTP 503). La page réessaie seule toutes les 30 s.',
  );
});
