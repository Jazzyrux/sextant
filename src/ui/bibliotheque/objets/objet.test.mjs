import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defineObjet } from './objet.js';
import entreeInventaire from './entreeInventaire.js';
import { normaliserFiltre, resumeFiltre } from './filtreSource.js';
import { statutDeLigne } from './statutSource.js';

test('un champ absent reste absent : rien n’est inventé', () => {
  const entree = entreeInventaire.creer({ id: 'osm', nom: 'OSM' });
  assert.deepEqual(Object.keys(entree).sort(), ['id', 'nom']);
});

test('les types sont appliqués sans transformer une valeur absente en zéro', () => {
  const objet = defineObjet({
    nom: 'essai',
    champs: [
      { nom: 'points', type: 'number' },
      { nom: 'actif', type: 'boolean' },
      { nom: 'mode', type: 'enum', valeurs: ['a', 'b'] },
      { nom: 'quand', type: 'date' },
      { nom: 'liste', type: 'array' },
    ],
  });
  const vide = objet.creer({});
  assert.deepEqual(vide, {});
  const plein = objet.creer({
    points: '12',
    actif: 'true',
    mode: 'a',
    quand: '2026-12-06',
    liste: [1, 2],
  });
  assert.equal(plein.points, 12);
  assert.equal(plein.actif, true);
  assert.equal(plein.mode, 'a');
  assert.ok(plein.quand instanceof Date);
  assert.deepEqual(plein.liste, [1, 2]);
});

test('une valeur hors énumération n’est pas retenue', () => {
  const objet = defineObjet({
    nom: 'essai',
    champs: [{ nom: 'mode', type: 'enum', valeurs: ['points', 'heat'] }],
  });
  // Une valeur hors énumération n'est pas convertie en une autre valeur : le
  // champ n'est pas retenu, et rien ne prend sa place.
  assert.deepEqual(objet.creer({ mode: 'inconnu' }), {});
  assert.equal(objet.valider({ mode: 'inconnu' }).ok, false);
  assert.equal(objet.valider({ mode: 'heat' }).ok, true);
});

test('valider nomme le champ fautif', () => {
  const { ok, erreurs } = entreeInventaire.valider({ id: 'a' });
  assert.equal(ok, false);
  assert.match(erreurs.join(' · '), /« nom » est requis/);
});

test('un objet refuse un type inconnu au lieu de le deviner', () => {
  assert.throws(
    () => defineObjet({ nom: 'x', champs: [{ nom: 'a', type: 'geometrie' }] }),
    /type inconnu/,
  );
});

test('le filtre distingue « vide » de « posé »', () => {
  assert.deepEqual(resumeFiltre({}), { actif: false, count: 0, criteres: [] });
  const resume = resumeFiltre({ recherche: 'port', dessinees: true });
  assert.equal(resume.actif, true);
  assert.equal(resume.count, 2);
  assert.deepEqual(normaliserFiltre({ famille: null }), {
    recherche: '',
    famille: '',
    protocole: '',
    dessinees: false,
  });
});

test('le statut se déduit de ce qui est publié', () => {
  assert.equal(statutDeLigne({ points: 3 }).etat, 'actif');
  assert.equal(statutDeLigne({ points: 0 }).etat, 'vide');
  assert.equal(statutDeLigne({ erreur: 'HTTP 503' }).etat, 'erreur');
  assert.equal(statutDeLigne({ absent: true }).etat, 'absent');
  assert.equal(statutDeLigne({ erreur: 'x', points: 9 }).ton, 'negatif');
});
