import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { SECTIONS, verifierFichier, verifierNote } from './profondeur.mjs';

const bon = `---
type: note_de_profondeur
volume: 01
---

# 1 · La frontière concurrentielle à dépasser

## 1. Idée
Le dossier pose une frontière concurrentielle et fixe quatre mesures.

## 2. Chiffres
Aucun chiffre de marché n'est donné (p. 2).

## 3. Définitions
« Terrain concurrentiel actif » (p. 2) : voir [[GLOSSAIRE]].

## 4. Décisions
La différenciation se juge sur une mission complète.

## 5. Points ouverts
Aucune mesure de la concurrence.

## 6. Engagements
Produire les quatre mesures.

## 7. Page par page
Page 2 : la frontière.

## 8. Citations exactes
- « L'ambition se juge sur ces dimensions avant de se juger sur la richesse du globe. » (p. 2)
- « Google a annoncé Ask Maps, une expérience conversationnelle avec Gemini, en mars 2026. » (p. 2)
- « Une étude de marché et de propriété intellectuelle resterait nécessaire avant d'affirmer une nouveauté exclusive. » (p. 2)

## 9. Ce que la page affirme sans le prouver
La supériorité d'ATLAS.

## 10. Tensions
[[volumes/vol-01/01-la-frontiere-concurrentielle|V01 §1]] contre
[[volumes/vol-02/01-mandat-et-decisions|V02 §1, p. 3]].

## 11. Conséquences produit et exploitation
L'écran de mission affiche les quatre mesures.

## 12. Questions à trancher par Jules Riva
Quelle mission pilote ?
`;

test('la note modèle passe les douze sections, trois citations, deux volumes et le glossaire', () => {
  const resultat = verifierNote(bon);
  assert.equal(resultat.etat, 'ok', JSON.stringify(resultat.manques));
  assert.equal(resultat.citations, 4, 'trois citations en section 8, une définition citée en section 3');
  assert.deepEqual(resultat.volumes, ['vol-01', 'vol-02']);
});

test('une section manquante est nommée', () => {
  const texte = bon.replace('## 11. Conséquences produit et exploitation', '## Conséquences');
  const resultat = verifierNote(texte);
  assert.equal(resultat.etat, 'incomplet');
  assert.ok(resultat.manques.includes('section manquante : Conséquences produit et exploitation'));
});

test('une section hors ordre est refusée', () => {
  const coupe = SECTIONS.map((section) => bon.slice(bon.indexOf(`## 1. `)));
  assert.ok(coupe.length > 0);
  const inversee = bon
    .replace('## 2. Chiffres', '## TEMP')
    .replace('## 4. Décisions', '## 2. Chiffres')
    .replace('## TEMP', '## 4. Décisions');
  const resultat = verifierNote(inversee);
  assert.equal(resultat.etat, 'incomplet');
  assert.ok(resultat.manques.some((manque) => manque.startsWith('section hors ordre')));
});

test('moins de trois citations, un seul volume ou pas de glossaire : refusé', () => {
  const sansCitations = verifierNote(bon.replace(/^- « .*$/gm, ''));
  assert.equal(sansCitations.etat, 'incomplet');
  assert.ok(sansCitations.manques.some((manque) => manque.startsWith('citations exactes')));

  const unVolume = verifierNote(bon.replace('[[volumes/vol-02/01-mandat-et-decisions|V02 §1, p. 3]]', '[[INDEX]]'));
  assert.ok(unVolume.manques.some((manque) => manque.startsWith('liens croisés')));

  const sansGlossaire = verifierNote(bon.replace('[[GLOSSAIRE]]', 'le glossaire'));
  assert.ok(sansGlossaire.manques.includes('lien vers le glossaire : [[GLOSSAIRE]] manquant'));
});

test('une citation sans page ne compte pas', () => {
  const sansPage = verifierNote(
    bon
      .replace(/« L'ambition se juge[^\n]*\n/, '- « L’ambition se juge sur ces dimensions. »\n')
      .replace(/« Google a annoncé[^\n]*\n/, '- « Google a annoncé Ask Maps. »\n')
      .replace(/« Une étude de marché[^\n]*\n/, '- « Une étude de marché resterait nécessaire. »\n'),
  );
  assert.equal(sansPage.citations, 1, 'seule la définition citée de la section 3 porte une page');
  assert.equal(sansPage.etat, 'incomplet');
});

test('verifierFichier refuse un chemin hors du dépôt et une note absente', () => {
  const racine = mkdtempSync(path.join(tmpdir(), 'profondeur-'));
  writeFileSync(path.join(racine, 'note.md'), bon, 'utf8');
  assert.equal(verifierFichier(racine, 'note.md').etat, 'ok');
  assert.equal(verifierFichier(racine, '../note.md').etat, 'refus');
  assert.equal(verifierFichier(racine, 'absente.md').etat, 'refus');
});
