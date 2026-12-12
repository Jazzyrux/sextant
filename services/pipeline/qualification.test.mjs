import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  API_STATUSES,
  FICHE_FIELDS,
  SHAPES,
  STATUSES,
  buildQualificationTask,
  checkStatusChange,
  describeSchema,
  normaliseFiche,
} from './domain/qualification.mjs';
import { createQualificationStore } from './repositories/qualification.mjs';
import { createQualificationService } from './services/qualification.mjs';

// La fiche de référence est celle d'une source déjà branchée : Trafford Data
// Lab publie les écoles et collèges du district en GeoJSON, sous OGL v3.0. Ce
// fichier sert d'exemple livré et de cas complet pour la validation.
const FIXTURE = path.join(
  path.dirname(new URL(import.meta.url).pathname),
  'qualification.fixtures',
  'trafford-schools.fiche.json',
);
const example = () => JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));

function tempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qualification-'));
  return { dir, store: createQualificationStore({ dir }) };
}

function invalidFiche(mutate) {
  const fiche = example();
  mutate(fiche);
  return normaliseFiche(fiche);
}

test('une fiche vide est refusée, champ par champ', () => {
  const verdict = normaliseFiche({});
  assert.equal(verdict.ok, false);
  assert.match(verdict.message, /refusée/i);
  const champs = new Set(verdict.errors.map((error) => error.champ.split('.')[0].split('[')[0]));
  for (const champ of ['source', 'mesure', 'forme', 'granularite', 'couverture', 'periode', 'cadence', 'licence', 'fraicheur', 'rendus', 'impossible', 'statut'])
    assert.ok(champs.has(champ), `le champ ${champ} doit être signalé`);
});

test('une forme inconnue est refusée avec la liste des formes', () => {
  const verdict = invalidFiche((fiche) => {
    fiche.forme = 'hologramme';
  });
  assert.equal(verdict.ok, false);
  const erreur = verdict.errors.find((error) => error.champ === 'forme');
  assert.ok(erreur);
  assert.match(erreur.message, /hologramme/);
  assert.match(erreur.message, /point/);
  assert.deepEqual(SHAPES.length, 7);
});

test('la maille doit être nommée, et seulement pour l’échelle maille', () => {
  const sansMaille = invalidFiche((fiche) => {
    fiche.granularite = { echelle: 'maille', maille: null };
  });
  assert.equal(sansMaille.ok, false);
  assert.ok(sansMaille.errors.some((error) => error.champ === 'granularite.maille'));

  const mailleEnTrop = invalidFiche((fiche) => {
    fiche.granularite = { echelle: 'adresse', maille: 'IRIS' };
  });
  assert.equal(mailleEnTrop.ok, false);
  assert.ok(mailleEnTrop.errors.some((error) => error.champ === 'granularite.maille'));

  const echelleInconnue = invalidFiche((fiche) => {
    fiche.granularite = { echelle: 'quartier', maille: null };
  });
  assert.ok(echelleInconnue.errors.some((error) => error.champ === 'granularite.echelle'));
});

test('un rendu sans « trahit » est refusé et nommé', () => {
  const verdict = invalidFiche((fiche) => {
    fiche.rendus = [{ mode: 'points', ajoute: 'La position.' }];
  });
  assert.equal(verdict.ok, false);
  assert.ok(verdict.errors.some((error) => error.champ === 'rendus[0].trahit'));
});

test('une liste de rendus vide est refusée', () => {
  const verdict = invalidFiche((fiche) => {
    fiche.rendus = [];
  });
  assert.equal(verdict.ok, false);
  assert.ok(verdict.errors.some((error) => error.champ === 'rendus'));
});

test('une fraîcheur non ISO est refusée', () => {
  const verdict = invalidFiche((fiche) => {
    fiche.fraicheur = { type: 'lu-le', valeur: 'hier' };
  });
  assert.equal(verdict.ok, false);
  assert.ok(verdict.errors.some((error) => error.champ === 'fraicheur.valeur'));

  const typeInconnu = invalidFiche((fiche) => {
    fiche.fraicheur = { type: 'peut-être', valeur: '2026-12-12' };
  });
  assert.ok(typeInconnu.errors.some((error) => error.champ === 'fraicheur.type'));
});

test('un statut inconnu est refusé', () => {
  const verdict = invalidFiche((fiche) => {
    fiche.statut = 'peut-être';
  });
  assert.equal(verdict.ok, false);
  assert.ok(verdict.errors.some((error) => error.champ === 'statut'));
  assert.deepEqual([...STATUSES], ['a-qualifier', 'qualifie', 'a-revoir', 'refuse']);
});

test('la fiche réelle de trafford-schools est acceptée et garde ses douze champs', () => {
  const verdict = normaliseFiche(example());
  assert.equal(verdict.ok, true, JSON.stringify(verdict.errors));
  for (const champ of FICHE_FIELDS) assert.ok(champ in verdict.fiche, champ);
  assert.equal(verdict.fiche.source, 'trafford-schools');
  assert.equal(verdict.fiche.forme, 'point');
  assert.equal(verdict.fiche.fraicheur.type, 'lu-le');
  assert.equal(verdict.fiche.rendus.length, 5);
  assert.ok(verdict.fiche.impossible.length >= 1);
});

test('« qualifié » ne se pose pas à la main, les autres états si', () => {
  assert.equal(checkStatusChange('qualifie').ok, false);
  for (const statut of API_STATUSES) assert.equal(checkStatusChange(statut).ok, true, statut);
  assert.equal(checkStatusChange('inconnu').ok, false);
});

test('la file entre à qualifier, la fiche valide qualifie, un changement d’état la suit', () => {
  const { store } = tempStore();
  const service = createQualificationService({ store });

  const enqueued = service.enqueue({ source: 'trafford-schools' });
  assert.equal(enqueued.ok, true);
  assert.equal(enqueued.entree.statut, 'a-qualifier');
  assert.equal(enqueued.connue, true);
  assert.equal(store.listEntries().length, 1);
  assert.equal(store.readFiche('trafford-schools'), null);

  const refused = service.submitFiche({ source: 'trafford-schools' });
  assert.equal(refused.ok, false);
  assert.equal(refused.status, 422);
  assert.equal(store.readFiche('trafford-schools'), null);
  assert.equal(store.entryFor('trafford-schools').statut, 'a-qualifier');

  const accepted = service.submitFiche(example());
  assert.equal(accepted.ok, true);
  assert.equal(store.entryFor('trafford-schools').statut, 'qualifie');
  assert.ok(fs.existsSync(store.fichePath('trafford-schools')));
  assert.equal(store.readFiche('trafford-schools').statut, 'qualifie');

  const review = service.changeStatus({
    source: 'trafford-schools',
    statut: 'a-revoir',
    motif: 'capacité vide sur trois lignes',
  });
  assert.equal(review.ok, true);
  assert.equal(review.entree.statut, 'a-revoir');
  assert.equal(review.entree.motif, 'capacité vide sur trois lignes');
  assert.equal(store.readFiche('trafford-schools').statut, 'a-revoir');

  const manual = service.changeStatus({ source: 'trafford-schools', statut: 'qualifie' });
  assert.equal(manual.ok, false);
  assert.equal(manual.status, 409);

  const missing = service.changeStatus({ source: 'inconnue', statut: 'refuse' });
  assert.equal(missing.ok, false);
  assert.equal(missing.status, 404);
});

test('la file se relit depuis le disque et garde un état par source', () => {
  const { dir, store } = tempStore();
  const service = createQualificationService({ store });
  service.enqueue({ source: 'trafford-schools' });
  service.submitFiche(example());
  service.enqueue({ source: 'trafford-ev-charging' });

  const reread = createQualificationStore({ dir });
  assert.equal(reread.listEntries().length, 2);
  assert.equal(reread.entryFor('trafford-schools').statut, 'qualifie');
  assert.equal(reread.entryFor('trafford-ev-charging').statut, 'a-qualifier');
  assert.equal(reread.readFiche('trafford-schools').source, 'trafford-schools');
  assert.equal(reread.readFiche('trafford-ev-charging'), null);
});

test('le contrat d’entrée ne prend qu’une source et découpe les grosses sources', () => {
  const multi = buildQualificationTask({ source: ['a', 'b'] });
  assert.equal(multi.ok, false);
  assert.match(multi.message, /une seule source/);

  const parties = Array.from({ length: 9 }, (_, index) => `partie-${index + 1}`);
  const split = buildQualificationTask({
    source: 'ckan-au',
    parties,
    maxPartiesParTache: 4,
  });
  assert.equal(split.ok, true);
  assert.equal(split.task.taches.length, 3);
  assert.ok(split.task.taches.every((tache) => tache.source === 'ckan-au'));
  assert.deepEqual(
    split.task.taches.map((tache) => tache.parties.length),
    [4, 4, 1],
  );

  const whole = buildQualificationTask({ source: 'ckan-au' });
  assert.equal(whole.task.taches.length, 1);
  assert.equal(whole.task.taches[0].parties, null);
});

test('le schéma publié décrit les douze champs et les sept formes', () => {
  const schema = describeSchema();
  assert.equal(schema.version, 'qualification-fiche/1');
  assert.deepEqual(
    schema.champs.map((champ) => champ.nom),
    [...FICHE_FIELDS],
  );
  assert.deepEqual(
    schema.formes.map((forme) => forme.id),
    [...SHAPES],
  );
  assert.equal(normaliseFiche(schema.exemple).ok, true);
});
