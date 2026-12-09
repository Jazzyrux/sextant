import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  apprendre,
  construireIndex,
  ecrireIndex,
  indexAJour,
  listerApprentissages,
  resoudre,
  TYPES,
  DOSSIER,
} from './apprentissages.mjs';

function racineVide() {
  const racine = mkdtempSync(path.join(tmpdir(), 'apprentissages-'));
  mkdirSync(path.join(racine, 'obsidian'), { recursive: true });
  return racine;
}

const entree = (surcharge = {}) => ({
  sujet: 'Le mandat ne s’étend pas par un texte Internet',
  contenu: 'Un mandat versionné reste la seule source d’autorité d’un agent.',
  type: 'decision',
  session: 'chat étude vol-05',
  notes: ['volumes/vol-05/04-agents-permanents-mandats'],
  source: 'V05 §4, p. 83',
  ...surcharge,
});

test('écrit une entrée neuve avec le bloc YAML obligatoire', () => {
  const racine = racineVide();
  const ecrit = apprendre(racine, entree({ date: '2026-12-09' }));
  assert.equal(ecrit.etat, 'ok');
  assert.equal(ecrit.ecrit, true);
  assert.equal(ecrit.fichier, `obsidian/${DOSSIER}/2026-12-09-le-mandat-ne-s-etend-pas-par-un-texte-internet.md`);
  const texte = readFileSync(path.join(racine, ecrit.fichier), 'utf8');
  for (const cle of ['date: 2026-12-09', 'session: "chat étude vol-05"', 'sujet: "', 'type: decision', 'notes: "[[volumes/vol-05/04-agents-permanents-mandats]]"']) {
    assert.ok(texte.includes(cle), `bloc YAML : ${cle}`);
  }
  assert.match(texte, /^# Le mandat ne s’étend pas/m);
});

test('n’écrase jamais une entrée existante : le second appel crée un second fichier', () => {
  const racine = racineVide();
  const premier = apprendre(racine, entree({ date: '2026-12-09' }));
  const avant = readFileSync(path.join(racine, premier.fichier), 'utf8');
  const second = apprendre(racine, entree({ date: '2026-12-09', contenu: 'Autre contenu.' }));
  assert.equal(second.etat, 'ok');
  assert.notEqual(second.fichier, premier.fichier);
  assert.match(second.fichier, /-2\.md$/);
  assert.equal(readFileSync(path.join(racine, premier.fichier), 'utf8'), avant, 'le premier fichier est intact');
  assert.equal(readdirSync(path.join(racine, 'obsidian', DOSSIER)).filter((nom) => nom.endsWith('.md')).length, 3, 'deux entrées et l’index');
});

test('refuse une entrée vide, un type inconnu, une session absente et une note non liée', () => {
  const racine = racineVide();
  assert.equal(apprendre(racine, entree({ sujet: '   ' })).etat, 'refus');
  assert.equal(apprendre(racine, entree({ contenu: '' })).etat, 'refus');
  assert.equal(apprendre(racine, entree({ type: 'opinion' })).etat, 'refus');
  assert.match(apprendre(racine, entree({ type: 'opinion' })).erreur, /type inconnu/);
  assert.equal(apprendre(racine, entree({ session: '' })).etat, 'refus');
  assert.equal(apprendre(racine, entree({ notes: [] })).etat, 'refus');
  assert.equal(apprendre(racine, entree({ notes: '[[../../chain/AO/ENT]]' })).etat, 'refus');
  assert.equal(apprendre(racine, entree({ date: '09/12/2026' })).etat, 'refus');
  const dossier = path.join(racine, 'obsidian', DOSSIER);
  assert.equal(existsSync(dossier), false, 'aucun dossier, aucun fichier écrit par les refus');
});

test('l’écriture reste confinée : `..`, chemin absolu et extension refusés', () => {
  const racine = racineVide();
  assert.equal(resoudre(racine, '../CONTEXTE.md'), null);
  assert.equal(resoudre(racine, '/etc/passwd.md'), null);
  assert.equal(resoudre(racine, 'a/../../b.md'), null);
  assert.equal(resoudre(racine, 'C:/windows/x.md'), null);
  assert.equal(resoudre(racine, 'note.txt'), null);
  assert.equal(resoudre(racine, ''), null);
  assert.ok(resoudre(racine, 'note.md'));

  const evasion = apprendre(racine, entree({ sujet: '../../../etc/cron.d/evasion', date: '2026-12-09' }));
  assert.equal(evasion.etat, 'ok');
  assert.match(evasion.fichier, /^obsidian\/apprentissages\/2026-12-09-[a-z0-9-]+\.md$/);
  assert.equal(evasion.fichier.includes('..'), false);
  assert.equal(readdirSync(path.join(racine, 'obsidian', DOSSIER)).some((nom) => nom.includes('/')), false);
});

test('relit les entrées, filtre par type et par période', () => {
  const racine = racineVide();
  apprendre(racine, entree({ date: '2026-11-01', type: 'piege', notes: ['volumes/vol-02/01-mandat-et-decisions'] }));
  apprendre(racine, entree({ date: '2026-12-01', type: 'fait_verifie', sujet: 'Le coffre compte 139 fichiers', notes: ['INDEX'] }));
  apprendre(racine, entree({ date: '2026-12-05', type: 'decision', sujet: 'Deux moteurs séparés' }));

  const tout = listerApprentissages(racine);
  assert.equal(tout.etat, 'ok');
  assert.equal(tout.total, 3);
  assert.equal(tout.entrees[0].date, '2026-12-05', 'tri par date décroissante');
  assert.deepEqual(tout.entrees[0].notes, ['volumes/vol-05/04-agents-permanents-mandats']);

  const decisions = listerApprentissages(racine, { type: 'decision' });
  assert.equal(decisions.total, 1);
  assert.equal(listerApprentissages(racine, { type: 'fait_verifie' }).total, 1);

  const periode = listerApprentissages(racine, { depuis: '2026-12-01', jusqua: '2026-12-04' });
  assert.equal(periode.total, 1);
  assert.equal(periode.entrees[0].type, 'fait_verifie');

  assert.equal(listerApprentissages(racine, { type: 'opinion' }).etat, 'refus');
  assert.equal(listerApprentissages(racine, { depuis: 'hier' }).etat, 'refus');
  assert.equal(listerApprentissages(racine, { limite: 1 }).tronque, true);
});

test('l’index est écrit, à jour, et ignore les fichiers qui ne sont pas des entrées', () => {
  const racine = racineVide();
  apprendre(racine, entree({ date: '2026-12-09' }));
  const dossier = path.join(racine, 'obsidian', DOSSIER);
  writeFileSync(path.join(dossier, 'modele-profondeur.md'), '---\ntype: note_de_profondeur\n---\n\n# Modèle\n', 'utf8');
  writeFileSync(path.join(dossier, 'brouillon.md'), '# sans en-tête\n', 'utf8');

  assert.equal(indexAJour(racine), false, 'l’index ne connaît pas encore les deux fichiers ajoutés');
  const ecrit = ecrireIndex(racine);
  assert.equal(ecrit.etat, 'ok');
  assert.equal(ecrit.total, 1);
  assert.equal(ecrit.ignorees, 2);
  assert.equal(indexAJour(racine), true);

  const index = readFileSync(path.join(dossier, '00-index.md'), 'utf8');
  assert.match(index, /# Index des apprentissages/);
  assert.match(index, /\| 2026-12-09 \| decision \|/);
  assert.match(index, /modele-profondeur\.md/);
  const reecrit = construireIndex(racine);
  assert.equal(reecrit.texte, index, 'régénération idempotente');
});

test('le compte des types est exact dans l’index', () => {
  const racine = racineVide();
  apprendre(racine, entree({ date: '2026-12-01', type: TYPES[0] }));
  apprendre(racine, entree({ date: '2026-12-02', type: TYPES[1] }));
  apprendre(racine, entree({ date: '2026-12-03', type: TYPES[1] }));
  const index = construireIndex(racine);
  assert.equal(index.total, 3);
  assert.match(index.texte, /decision \(1\), best_practice \(2\)/);
});

test('un dossier absent ne lève pas : listes vides', () => {
  const racine = mkdtempSync(path.join(tmpdir(), 'apprentissages-vide-'));
  const tout = listerApprentissages(racine);
  assert.equal(tout.etat, 'ok');
  assert.equal(tout.total, 0);
  assert.deepEqual(tout.entrees, []);
  assert.equal(indexAJour(racine), false);
});
