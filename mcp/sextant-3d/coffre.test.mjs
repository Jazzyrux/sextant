import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { chercher, enteteYaml, lireContexte, lireIndex, lireNote, listerNotes, listerTachesGlobales } from './coffre.mjs';

function coffreDeTest() {
  const racine = mkdtempSync(path.join(tmpdir(), 'coffre-'));
  const ecrire = (relatif, texte) => {
    const cible = path.join(racine, 'obsidian', relatif);
    mkdirSync(path.dirname(cible), { recursive: true });
    writeFileSync(cible, texte, 'utf8');
  };
  ecrire('CONTEXTE.md', '---\ntitre: "Contexte"\nstatut: proposition\n---\n\n# Contexte\n\nLe projet ATLAS.\n');
  ecrire('INDEX.md', '---\ntitre: "Index"\n---\n\n# Index global\n\n- [[CONTEXTE]]\n');
  ecrire(
    'TACHES-GLOBALES.md',
    '---\ntitre: "Tâches globales"\n---\n\n# Tâches globales\n\n## A. Autorisation et mandats\n\n- [ ] **A1** Règle d’autorité. — V01 T13, p. 5\n- [ ] **A2** Mandat de portefeuille.\n\n## B. Connaître l\'existant\n\n- [ ] **B1** Auditer Starnet.\n',
  );
  ecrire(
    'volumes/vol-05/08-commercialisation-evolue-produit.md',
    '---\ntitre: "Commercialisation"\nvolume: 5\npages_source: "85"\nstatut: proposition\n---\n\n# Commercialisation\n\nLe modèle évolue. La GUE suit le contrat.\n',
  );
  ecrire('volumes/vol-05/06-equipes-commerciales.md', '---\ntitre: "Équipes commerciales"\n---\n\n# Équipes\n\nUne équipe par pays.\n');
  return racine;
}

test('liste les notes du coffre, triées', () => {
  const racine = coffreDeTest();
  const notes = listerNotes(racine);
  assert.equal(notes.length, 5);
  assert.equal(notes.at(-1), 'volumes/vol-05/08-commercialisation-evolue-produit.md');
});

test('lit CONTEXTE.md comme point d’entrée', () => {
  const lu = lireContexte(coffreDeTest());
  assert.equal(lu.etat, 'ok');
  assert.equal(lu.document, 'obsidian/CONTEXTE.md');
  assert.equal(lu.entete.titre, 'Contexte');
  assert.match(lu.texte, /Le projet ATLAS/);
});

test('lit INDEX.md', () => {
  const lu = lireIndex(coffreDeTest());
  assert.equal(lu.etat, 'ok');
  assert.match(lu.texte, /Index global/);
});

test('un coffre absent ne lève pas, il est déclaré absente', () => {
  const racine = mkdtempSync(path.join(tmpdir(), 'coffre-vide-'));
  assert.deepEqual(lireContexte(racine), { etat: 'absente', document: 'obsidian/CONTEXTE.md', texte: null });
  assert.deepEqual(listerNotes(racine), []);
});

test('lit une note par chemin, avec ou sans .md et sans casse', () => {
  const racine = coffreDeTest();
  const lu = lireNote(racine, { note: 'volumes/vol-05/08-commercialisation-evolue-produit' });
  assert.equal(lu.etat, 'ok');
  assert.equal(lu.note, 'volumes/vol-05/08-commercialisation-evolue-produit.md');
  assert.equal(lu.entete.volume, '5');
  assert.match(lu.texte, /La GUE suit le contrat/);
});

test('une note inconnue est refusée avec des suggestions', () => {
  const racine = coffreDeTest();
  const lu = lireNote(racine, { note: 'volumes/vol-05/commercialisation' });
  assert.equal(lu.etat, 'inconnu');
  assert.ok(lu.suggestions.includes('volumes/vol-05/08-commercialisation-evolue-produit.md'));
});

test('un chemin hors du coffre est refusé', () => {
  const racine = coffreDeTest();
  assert.equal(lireNote(racine, { note: '../secret.md' }).etat, 'refus');
  assert.equal(lireNote(racine, { note: '/etc/passwd' }).etat, 'refus');
});

test('cherche sans tenir compte de la casse ni des accents', () => {
  const racine = coffreDeTest();
  const gue = chercher(racine, { requete: 'gue' });
  assert.equal(gue.etat, 'ok');
  assert.equal(gue.occurrences, 1);
  assert.equal(gue.resultats[0].note, 'volumes/vol-05/08-commercialisation-evolue-produit.md');

  const sigle = chercher(racine, { requete: 'gue', motEntier: true });
  assert.equal(sigle.occurrences, 1);
  assert.equal(chercher(racine, { requete: 'ue', motEntier: true }).occurrences, 0);

  const accents = chercher(racine, { requete: 'equipes' });
  assert.equal(accents.occurrences, 2);
  assert.equal(accents.notes_touchees, 1);
  assert.deepEqual(accents.volumes_touches, ['vol-05']);
  assert.match(accents.resultats[0].extrait, /Équipes/);
});

test('cherche dans un seul volume et plafonne les résultats', () => {
  const racine = coffreDeTest();
  const borne = chercher(racine, { requete: 'commercial', limite: 1 });
  assert.equal(borne.notes_fouillees, 5);
  assert.equal(borne.resultats.length, 1);
  assert.equal(borne.tronque, borne.occurrences > 1);
  assert.equal(borne.notes_touchees, 2, 'les comptes ne dépendent pas de la limite');
  assert.deepEqual(borne.volumes_touches, ['vol-05']);
  const volume = chercher(racine, { requete: 'commercial', volume: 'vol-05' });
  assert.equal(volume.notes_fouillees, 2);
});

test('une requête vide est refusée', () => {
  assert.equal(chercher(coffreDeTest(), { requete: '  ' }).etat, 'refus');
});

test('liste les actions globales par thème', () => {
  const racine = coffreDeTest();
  const tout = listerTachesGlobales(racine);
  assert.equal(tout.etat, 'ok');
  assert.equal(tout.total_actions, 3);
  assert.deepEqual(tout.themes.map((theme) => theme.code), ['A', 'B']);

  const a = listerTachesGlobales(racine, { theme: 'a' });
  assert.equal(a.etat, 'ok');
  assert.equal(a.actions.length, 2);
  assert.equal(a.actions[0].code, 'A1');

  const parTitre = listerTachesGlobales(racine, { theme: "Connaître l'existant" });
  assert.equal(parTitre.etat, 'ok');
  assert.equal(parTitre.actions[0].code, 'B1');

  assert.equal(listerTachesGlobales(racine, { theme: 'Z' }).etat, 'inconnu');
});

test('lit un en-tête YAML simple, ou rend null', () => {
  assert.deepEqual(enteteYaml('---\ntitre: "X"\nstatut: proposition\n---\ncorps'), {
    titre: 'X',
    statut: 'proposition',
  });
  assert.equal(enteteYaml('# sans en-tête'), null);
});
