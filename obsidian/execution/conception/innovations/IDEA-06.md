---
id: "IDEA-06"
title: "Le plus petit changement qui rend un plan faisable"
type: "innovation"
statut: "proposition_nouvelle"
date_creation: "2026-12-09"
depends_on: ["IDEA-05"]
vague: "W03"
---

# Le plus petit changement qui rend un plan faisable

Proposition nouvelle. Un résultat impossible explique rarement quelles préférences pourraient être ajustées pour ouvrir une solution.

## Idée

Comparer des variations bornées et consenties d’horaire, budget, capacité ou durée, puis montrer le changement minimal qui satisfait les contraintes connues. Séparer contraintes fermes, préférences négociables et informations manquantes ; conserver le statut inconnu du solveur.

## Résultat visible attendu

L’utilisateur voit par exemple que décaler le départ rend une composition compatible dans le modèle, avec la liste des confirmations encore nécessaires.

## Hypothèse à éprouver

Un diagnostic de contraintes expliquées permettra à l’utilisateur de reformuler son besoin plus utilement qu’une simple absence de résultat.

## Expérience minimale

Reprendre le cas nautique fictif A/B/C du volume 03 avec un solveur ou une énumération minimale. Vérifier manuellement les fenêtres incluant préparation et retour ; tester refus explicite de déplacer une contrainte ferme.

## Mesure et seuil proposés

Tous les plans retenus respectent les contraintes fermes de la fixture ; chaque changement annoncé est nécessaire dans l’ensemble de variantes examiné et explicitement limité à cet ensemble.

## Condition d’arrêt

Ne pas parler de minimum global si l’espace de recherche est tronqué ; arrêter le diagnostic si une inconnue critique suffit à invalider les variantes.

## Coût de complexité et compromis

La proposition peut réduire le confort ou déplacer le coût ; elle doit montrer l’arbitrage sans modifier automatiquement la demande.

## Vague

[W03](../../vagues/W03.md)

## Dépendances entre idées

- [IDEA-05](IDEA-05.md)

## Travaux nouveaux

- [IDEA-06-T01](taches/IDEA-06-T01.md)
- [IDEA-06-T02](taches/IDEA-06-T02.md)

## Ancrage dans les volumes

- [V03-E04-T01](../../volumes/03-laboratoire/taches/V03-E04-T01.md)
- [V03-E03-T02](../../volumes/03-laboratoire/taches/V03-E03-T02.md)

## Statut des seuils

Les tailles de jeux et critères ci-dessous sont proposés pour de petits essais techniques ou d’usage. Ils doivent être fixés avant l’essai, n’établissent pas une puissance statistique et ne valent pas preuve de généralisation. Les coûts seront mesurés dans l’environnement réel. Aucun prix ni calendrier de livraison n’est présumé.

## Définir le plus petit changement

Demander l’ordre de priorité de l’utilisateur entre coût, temps, capacité et autres contraintes. Utiliser un ordre lexicographique explicite ou présenter les options non dominées. Ne pas annoncer un optimum unique sans unité ou règle d’arbitrage ; le résultat reste limité aux variantes effectivement examinées.
