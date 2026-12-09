---
id: "VERIF-W02"
title: "Vérification indépendante W02 — dates, corrections et origines"
type: "rapport_verification"
statut: "verifie"
date_creation: "2026-12-09"
verificateur: "agent distinct, n'a pas écrit la page ni le moteur"
---

# Vérification indépendante W02

Contrôle de la page nautique W02 sur l'arbre `w02/base` (tête `40faca6` plus les
changements W02). Je n'ai modifié aucun fichier de code, de donnée, de test ou de
catalogue. J'ai rejoué les questions, vérifié chaque date et chaque citation.

## Résultat d'ensemble

- Rejeu des questions : **29/29** (`node scripts/replay-questions-nautique.mjs`,
  20 dans le domaine, 9 hors domaine).
- Tests du moteur : **28/28**, 0 échec.
- Dates : 29/29 réponses ont une `answerDate` analysable ; 0 réponse n'affiche
  une date de donnée postérieure à sa date de réponse (`futureProof` faux partout).
- Origines : 0 réponse avec des affirmations et 0 origine ; aucune réponse à une
  seule origine n'est marquée `consensus`.
- Citations : 8/8 chemins locaux existent (extrait, `versions.json`,
  `corrections.json`, `register-fixture.js`, `chain/AU/dossier/AU-dossier.md`,
  `services/web/server.mjs`, rapport de vérification W01, `COMMANDES.md`).
- Non vérifié : les liens GitHub (runs 48267478589, 48267478614, PR #30) et les
  liens du rapport W02 vers `W02.md`, `IDEA-03`, `IDEA-04`, REAL-F04 n'ont pas
  été ouverts ici ; ils n'ont pas été contrôlés par lecture réseau.

## Questions contrôlées à la main

| Question | Verdict | Date donnée | Date réponse | Origines |
| --- | --- | --- | --- | --- |
| Q22 combien d'épaves | `compte` | 2026-12-09T07:47:19.877Z | 2026-12-09T09:30:00.000Z | 1 — Wikidata, pas un consensus |
| Q23 date de l'extrait | `compte` | 07:47:19.877Z | 09:30:00.000Z | 1 |
| Q24 origines du Batavia | `constat` | 07:47:19.877Z | 09:30:00.000Z | 1 |
| Q25 comparaison | `constat` | 07:47:19.877Z | 09:30:00.000Z | 1 (copie comprise) |
| Q26 correction lien | `constat` | 07:47:19.877Z | 09:30:00.000Z | 1 — rapport de vérification |
| Q27 correction ASIC | `constat` | 07:47:19.877Z | 09:30:00.000Z | 1 — rapport de vérification |
| Q12 météo | `hors-domaine` | 07:47:19.877Z | 09:30:00.000Z | 0 |
| Q28 PIB | `hors-domaine` | 07:47:19.877Z | 09:30:00.000Z | 0 |

Le comptage est correct : Q22 répond « 67 enregistrements, relevé le
9 décembre 2026 à 07:47 UTC » et précise que le compte porte sur l'extrait.
Ce n'est plus un navire inconnu.

Historique réel (Q25) : v1 07:47, 67 enregistrements, extrait hors ligne ;
v2 07:54, 7 979 enregistrements, route `/api/shipwrecks`. Le nom, l'identifiant
et la position du Batavia ne changent pas ; la couverture change, avec les deux
dates et les deux sources. La note dit « ce n'est pas une correction » et
« même origine Wikidata ». Aucune valeur n'est inventée.

## Échecs et imprécisions

### 1. Le compte d'origines compte une origine non probante — `src/nautique/engine.js:554`

`count = collapsed.size` compte le groupe `fixture` comme une origine. Pour la
conclusion décisive « lien navire-société », le résultat affiche
« **2 origines** — dont 1 origine non probante (Fixture de démonstration) — ce
n'est pas un consensus ». La consigne demande le nombre d'origines **qui
soutiennent** la conclusion : une seule, deux indépendantes, ou aucune. Une
fixture ne soutient pas. Le chiffre 2 se lit comme deux appuis.

Correction proposée : compter seulement les groupes probants et
indépendants (`count = independentIds.length`), afficher les groupes non
probants à part avec la mention « candidate non probante, ne compte pas », et
garder `consensus` faux.

### 2. La date de donnée d'une réponse de correction est celle de l'extrait — `src/nautique/engine.js:859` et `:878`

`dataDate` vaut toujours `dataState.fetchedAt`. Pour Q26 et Q27, la donnée est
le rapport de vérification W01, pas l'extrait. La page affiche donc
« Donnée : 9 décembre 2026 à 07:47 » alors que la correction est datée du
2026-12-09 (jour, sans heure). C'est une date réelle, mais ce n'est pas la date
de la donnée utilisée.

Correction proposée : pour une réponse de correction, prendre
`dataDate = correction.old.date` et afficher la date du rapport comme date de la
correction, ou ajouter un troisième badge « Source de la correction ».

### 3. Les deux corrections partagent la même date au jour — `data/nautique/corrections.json`

`old.date` et `new.date` valent `2026-12-09` pour CORR-W02-01 et CORR-W02-02.
L'ancienne et la nouvelle affirmation ne se distinguent que par le libellé, pas
par le temps. La page n'affiche plus « 00:00 » (vérifié dans `page.js:100`,
`hasTime`), mais un lecteur ne peut pas dire laquelle est antérieure.

Correction proposée : ajouter un champ `pass: "2e passe"` (ou une heure réelle
si elle est consignée). Ne pas inventer d'heure.

### 4. Texte de preuve périmé — `src/nautique/catalogue.js:39`

La preuve de `question-bornee` dit « 21/21 au moment de W01 ». Le rejeu rend
maintenant 29/29. Mettre à jour le texte, sans changer le statut.

## Deux conclusions décisives

| Conclusion | Origines déclarées | Origines probantes | Affiché | Correct ? |
| --- | --- | --- | --- | --- |
| Identité et position du Batavia (Q24) | 1 (Wikidata) | 1 | 1, pas un consensus | oui |
| Lien navire-société du Batavia (Q10) | 2 (Wikidata + fixture) | 1 | 2, dont 1 non probante | non, voir §1 |

## Corrections : contrôle de traçabilité

- CORR-W02-01 → `obsidian/execution/catalogue/rapport-verification-W01.md:133`
  (échec « propriété actuelle ») et `:150`. Ancienne valeur gardée avec sa
  source `register-fixture.js` ; nouvelle valeur datée avec sha `9640cff` ;
  tâche `lien-societe-reelle` nommée. Conforme à `registre-verite.md`.
- CORR-W02-02 → `rapport-verification-W01.md:46-52` (`chain/AU` présent,
  dossier seul). Ancienne valeur « chain/au absent » gardée, nouvelle datée,
  sha `9640cff`, tâche `registre-asic-reel`. Conforme.
- Aucune correction inventée : les deux traces existent dans le rapport W01.

## Ce qui reste non prouvé

- La page n'a pas été vue dans un navigateur : je n'ai pas de serveur ni de
  capture. Le rendu (dates, origines, historique, corrections) est vérifié par
  lecture de `page.js`, pas à l'œil.
- Les liens GitHub (runs, PR, sha) n'ont pas été ouverts.
- L'historique porte sur deux relevés de la même origine, pas sur la chronologie
  complète ni sur les poids d'un modèle.
- Aucun jeu ASIC réel, donc aucun lien navire-société réel ; les ACN restent une
  fixture.
- Le masquage des données non redistribuables reste prouvé par test seulement.

[Vague W02](../../vagues/W02.md) · [Registre](../../conception/registre-verite.md) ·
[Rapport W02](../../catalogue/rapport-W02.md)
