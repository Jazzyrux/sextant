---
id: "IDEA-03"
title: "Deux passés côte à côte"
type: "innovation"
statut: "proposition_nouvelle"
date_creation: "2026-12-09"
depends_on: ["IDEA-02"]
vague: "W02"
---

# Deux passés côte à côte

Proposition nouvelle. Une base corrigée aujourd’hui peut fabriquer une explication trompeuse de ce qu’un utilisateur savait hier.

## Idée

Offrir deux vues synchronisées : état documentaire connu à la date choisie et état révisé aujourd’hui. Un panneau de différences explique publication tardive, correction, retrait ou changement de définition. La limite concernant les connaissances du LLM reste visible.

## Résultat visible attendu

Une décision passée peut être relue avec ses preuves contemporaines, puis comparée à ce que les informations ultérieures ont changé.

## Hypothèse à éprouver

La comparaison explicite des deux temporalités rendra visibles des erreurs que masque une chronologie unique.

## Expérience minimale

Créer un petit dossier contenant une fermeture apprise tardivement, une réservation corrigée et une source retirée. Utiliser des requêtes et règles déterministes avant toute adaptation de modèle.

## Mesure et seuil proposés

Aucune preuve future dans les réponses historiques du jeu contrôlé ; toutes les différences attendues sont expliquées par leur version et leur date de connaissance.

## Condition d’arrêt

Limiter le livrable à une vue d’archives si known_at manque ; ne pas présenter le résultat comme une reconstruction de l’ignorance historique du modèle.

## Coût de complexité et compromis

La conservation des versions et des corrections augmente le coût documentaire ; le rejeu demeure borné aux preuves disponibles.

## Vague

[W02](../../vagues/W02.md)

## Dépendances entre idées

- [IDEA-02](IDEA-02.md)

## Travaux nouveaux

- [IDEA-03-T01](taches/IDEA-03-T01.md)
- [IDEA-03-T02](taches/IDEA-03-T02.md)

## Ancrage dans les volumes

- [V04-E02-T03](../../volumes/04-intelligence/taches/V04-E02-T03.md)
- [V04-E03-T02](../../volumes/04-intelligence/taches/V04-E03-T02.md)

## Statut des seuils

Les tailles de jeux et critères ci-dessous sont proposés pour de petits essais techniques ou d’usage. Ils doivent être fixés avant l’essai, n’établissent pas une puissance statistique et ne valent pas preuve de généralisation. Les coûts seront mesurés dans l’environnement réel. Aucun prix ni calendrier de livraison n’est présumé.
