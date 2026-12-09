---
id: "NOTE-V04-03"
title: "Droits hérités, isolement des clients et retrait"
type: "note_operationnelle"
statut: "proposition"
date_creation: "2026-12-09"
volume: "V04"
pages_pdf: [65, 66, 72, 76]
---

# Droits hérités, isolement des clients et retrait

## Droits par composant
Une SourceCard devra distinguer consultation, cache, affichage, enrichissement, redistribution, entraînement et usage commercial. Un accès API ou une page publique ne règle pas l’ensemble de ces usages. Les modèles de base, embeddings, adaptateurs, annotations et jeux synthétiques possèdent également des conditions à examiner.

La DatasetVersion hériterait des restrictions des sources et transformations. Les versions et dates des conditions d’utilisation seraient conservées. Les champs inconnus resteraient identifiés ; ils ne vaudraient pas permission implicite. Les décisions relatives aux données personnelles et aux transferts relèveraient des responsables compétents, soutenus par un inventaire technique.

## Isolement
Le périmètre client couvrirait données, index, caches, journaux, évaluations et adaptateurs. Retirer un nom ou supposer une anonymisation ne suffirait pas à autoriser un partage. Le clonage d’une cellule économique copierait uniquement les procédures et composants dont la réutilisation est approuvée, sans transfert automatique des dossiers ou secrets.

## Retrait et dépendances
Lorsqu’un droit change, un graphe de dépendances doit permettre d’identifier documents, index, DV, ER, modèles et sorties touchés. Retirer un document d’un index ne prouve pas son effacement dans les poids d’un modèle entraîné. La réponse envisagée peut donc inclure suspension, restriction, remplacement ou nouvelle campagne après analyse. Les journaux de retrait devront conserver preuve, portée et décision, sans promettre un effacement technique non démontré.

## Sources

[PDF p. 65](../../../sources/pdf/p065.md), [PDF p. 66](../../../sources/pdf/p066.md), [PDF p. 72](../../../sources/pdf/p072.md), [PDF p. 76](../../../sources/pdf/p076.md)

## Navigation

[Accueil de l’exécution](../../../README.md) · [V04](../README.md)
