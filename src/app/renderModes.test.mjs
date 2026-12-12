import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  cellKmFromMode,
  defaultChoice,
  kindOfMode,
  renderChoices,
} from './renderModes.js';

const RENDUS = [
  { mode: 'points', ajoute: 'La position.', trahit: 'Rien de la taille.' },
  { mode: 'points + taille', ajoute: 'La capacité.', trahit: 'La capacité n’est pas une surface.' },
  { mode: 'maille 10 km (compte de ports par carré)', ajoute: 'La densité.', trahit: 'Le compte quitte le point.' },
  { mode: 'chaleur de densité', ajoute: 'La concentration.', trahit: 'Les noms disparaissent.' },
];

test('les quatre rendus d’une fiche de points sont reconnus', () => {
  const choices = renderChoices(RENDUS);
  assert.deepEqual(
    choices.map((choice) => choice.kind),
    ['points', 'taille', 'maille', 'chaleur'],
  );
  assert.equal(choices[2].cellKm, 10);
  assert.equal(choices[2].label, 'Maille 10 km');
  assert.equal(choices[1].trahit, 'La capacité n’est pas une surface.');
});

test('un rendu que la couche ne sait pas dessiner est laissé de côté', () => {
  const choices = renderChoices([
    { mode: 'surface de rayon fixe', ajoute: 'Une aire.', trahit: 'Le rayon est inventé.' },
    { mode: 'points', ajoute: 'La position.', trahit: 'Rien.' },
  ]);
  assert.deepEqual(choices.map((choice) => choice.kind), ['points']);
});

test('un mode répété n’apparaît qu’une fois', () => {
  const choices = renderChoices([
    { mode: 'points', ajoute: 'a', trahit: 'b' },
    { mode: 'points + étiquette au survol', ajoute: 'c', trahit: 'd' },
  ]);
  assert.equal(choices.length, 1);
});

test('la taille de maille se lit en mètres comme en kilomètres', () => {
  assert.equal(cellKmFromMode('maille 500 m (compte)'), 0.5);
  assert.equal(cellKmFromMode('maille 1 km'), 1);
  assert.equal(cellKmFromMode('maille'), 1);
  assert.equal(cellKmFromMode('maille 2,5 km'), 2.5);
});

test('le mode par défaut est le plus fidèle', () => {
  assert.equal(defaultChoice(renderChoices(RENDUS)).kind, 'points');
  assert.equal(defaultChoice([]), null);
});

test('kindOfMode ne confond pas un point et une maille', () => {
  assert.equal(kindOfMode('points + couleur par pays'), 'points');
  assert.equal(kindOfMode('maille 25 km'), 'maille');
  assert.equal(kindOfMode('chaleur de densité'), 'chaleur');
  assert.equal(kindOfMode('texte'), null);
});
