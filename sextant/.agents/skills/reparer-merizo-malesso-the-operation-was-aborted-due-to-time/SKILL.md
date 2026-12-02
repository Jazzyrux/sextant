---
name: reparer-merizo-malesso-the-operation-was-aborted-due-to-time
description: reseau : Merizo (Malesso): The operation was aborted due to timeout
---
# Réparer reseau — recensement de GU

Écrit par le quart de nuit le 2026-11-21 07:23.

## Ce qui a été observé

- rôle : `recensement` de la faction `GU`
- message écrit par le rôle : « Merizo (Malesso): The operation was aborted due to timeout »
- signature : `merizo-malesso-the-operation-was-aborted-due-to-time`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

aucune réparation mécanique : il faut une clé, une licence ou une décision humaine. Le rôle reste bloqué, et c’est la vérité.

## Comment savoir que c’est réparé

Relancer la faction `GU` et relire `recensement`. Tant que le message contient « Merizo (Malesso): The operation was aborted due to timeout », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-21 07:23 — capacité chargée, rôle remis au travail
