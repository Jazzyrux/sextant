---
id: "VERIF-W02-P2"
title: "Vérification indépendante W02 — seconde passe"
type: "rapport_verification"
statut: "verifie"
date_creation: "2026-12-09"
verificateur: "agent distinct, n'a pas écrit la page ni le moteur"
---

# Vérification indépendante W02 — seconde passe

Contrôle de reprise sur `w02/base` (tête `40faca6` plus les changements W02).
Je n'ai modifié aucun fichier de code, de donnée, de test ou de catalogue.
Cette passe contrôle les quatre constats de la [première passe](verification-W02.md).

## Contrôles rejoués

- Tests du moteur : **28/28**, 0 échec.
- Rejeu des questions : **29/29** (20 dans le domaine, 9 hors domaine).
- Build de la page : `npx vite build --config vite.nautique.config.js` → code 0.
- Dates : chaque `dataDate` analysable est soutenue par un fichier de l'arbre
  (`data/nautique/australia-wrecks.json` pour 07:47:19.877Z,
  `data/nautique/versions.json` pour 07:54:00Z, `data/nautique/corrections.json`
  pour les jours de correction). Aucune réponse n'affiche une date de donnée
  postérieure à sa date de réponse (`futureProof` faux partout).

## Les quatre constats de la passe 1

| # | Constat | État | Preuve |
| --- | --- | --- | --- |
| 1 | Le compte d'origines comptait la fixture | **corrigé** | `engine.js:586` `counts: Boolean(group.independent)` ; le compte ne retient que les groupes probants. Lien navire-société : **1 origine**, « ne compte pas comme origine : Fixture de démonstration », `consensus` faux. |
| 2 | La date de donnée d'une correction était celle de l'extrait | **corrigé en partie** | `page.js:286-296` ajoute la note `dates-correction-note` : la date de l'extrait n'est pas la date de la correction, et chaque valeur corrigée porte sa propre date. Voir la réserve ci-dessous. |
| 3 | Ancienne et nouvelle correction partageaient la même date au jour | **corrigé** | `corrections.json` : `old.pass 1` / `new.pass 2`, `reading` « première lecture (passe 1) » et « correction (passe 2) » ; `page.js:351,358` les affiche. Aucune heure inventée. |
| 4 | Texte de preuve périmé (21/21) | **corrigé** | `catalogue.js:39` et `:153` disent « 29/29 après W02 (21/21 à W01) ». |

## Questions contrôlées à la main

Appel avec `records`, `register`, `dataState` et `now` fixé au 2026-12-09T09:40Z.

| Question | Verdict | Date donnée | Date réponse | Origines |
| --- | --- | --- | --- | --- |
| Combien d'épaves compte l'extrait ? | `compte` | 2026-12-09T07:47:19.877Z | 09:40:00.000Z | 1 — Wikidata, pas un consensus |
| Quelle est la date de l'extrait ? | `compte` | 07:47:19.877Z | 09:40:00.000Z | 1 — Wikidata |
| Combien d'origines pour l'identité du Batavia ? | `constat` | 07:47:19.877Z | 09:40:00.000Z | 1 — Wikidata |
| Comparaison de deux versions | `constat` | 07:47:19.877Z | 09:40:00.000Z | 1 — Wikidata (copie comprise), route non probante |
| Correction lien navire-société | `constat` | 07:47:19.877Z | 09:40:00.000Z | 1 — rapport de vérification W01 |
| Correction registre ASIC | `constat` | 07:47:19.877Z | 09:40:00.000Z | 1 — rapport de vérification W01 |
| Lien navire-société du Batavia | `lie` | 07:47:19.877Z | 09:40:00.000Z | 1 — Wikidata, fixture exclue |
| PIB de l'Australie | `hors-domaine` | 07:47:19.877Z | 09:40:00.000Z | 0 — aucune source |

Historique (comparaison) : v1 07:47, 67 enregistrements, extrait hors ligne ;
v2 07:54, 7 979 enregistrements, route `/api/shipwrecks`. Le nom et la position
ne changent pas ; seule la couverture change. Les deux versions portent leur
date et leur route.

Corrections : l'ancienne valeur et sa date restent visibles, la nouvelle valeur
porte sa date et le sha `9640cff`, la tâche est nommée
(`lien-societe-reelle`, `registre-asic-reel`). Les deux traces existent dans
`obsidian/execution/catalogue/rapport-verification-W01.md`.

## Réserve restante (imprécision, pas échec bloquant)

- **`src/nautique/engine.js:859`** : `dataDate` reste la date de l'extrait pour
  une réponse de correction (`CORR-W02-01`, `CORR-W02-02`). La page le dit
  maintenant explicitement, mais un lecteur pressé voit d'abord 07:47 alors que
  la donnée décisive est le rapport de vérification. Correctif possible : donner
  à ces réponses une `dataDate` égale à la date de la correction, ou un champ
  `sourceDate`.
- **`src/nautique/engine.js`** : une réponse qui touche une correction liste
  toutes les corrections connues. La question de propriété affiche aussi
  `CORR-W02-02` (registre ASIC), qui ne la concerne pas. Correctif possible :
  filtrer sur la tâche citée dans la question.

## Deux conclusions décisives

| Conclusion | Origines probantes | Affiché | Correct ? |
| --- | --- | --- | --- |
| Identité et position du Batavia | 1 (Wikidata) | 1, pas un consensus | oui |
| Lien navire-société du Batavia | 1 (Wikidata) | 1, fixture « ne compte pas » | oui |

## Ce qui reste non prouvé

- La page n'a pas été vue dans un navigateur. Le rendu est contrôlé par lecture
  de `page.js` et par build, pas à l'œil.
- Les liens GitHub (runs `48267478589`, `48267478614`, PR #30) n'ont pas été
  ouverts ici.
- L'historique porte sur deux relevés datés de la même origine, pas sur une
  chronologie complète ni sur des poids de modèle.
- Aucun jeu ASIC réel : aucun lien navire-société réel, les ACN restent une
  fixture.
- Le masquage des données non redistribuables reste prouvé par test seulement.

[Vague W02](../../vagues/W02.md) · [Registre](../../conception/registre-verite.md) ·
[Rapport W02](../../catalogue/rapport-W02.md)
