---
name: reparer-formosa-the-operation-was-aborted-due-to-timeout
description: reseau : Formosa: The operation was aborted due to timeout
---
# Réparer reseau — recensement de AR

Écrit par le quart de nuit le 2026-11-21 06:19.

## Ce qui a été observé

- rôle : `recensement` de la faction `AR`
- message écrit par le rôle : « Formosa: The operation was aborted due to timeout »
- signature : `formosa-the-operation-was-aborted-due-to-timeout`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

aucune réparation mécanique : il faut une clé, une licence ou une décision humaine. Le rôle reste bloqué, et c’est la vérité.

## Comment savoir que c’est réparé

Relancer la faction `AR` et relire `recensement`. Tant que le message contient « Formosa: The operation was aborted due to timeout », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-21 06:19 — capacité chargée, rôle remis au travail

- 2026-11-22 01:39 — tentative 2 : capacité chargée (3 export(s))
