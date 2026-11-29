---
name: reparer-manicaland-the-operation-was-aborted-due-to-timeout
description: reseau : Manicaland: The operation was aborted due to timeout
---
# Réparer reseau — recensement de ZW

Écrit par le quart de nuit le 2026-11-26 04:34.

## Ce qui a été observé

- rôle : `recensement` de la faction `ZW`
- message écrit par le rôle : « Manicaland: The operation was aborted due to timeout »
- signature : `manicaland-the-operation-was-aborted-due-to-timeout`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `ZW` et relire `recensement`. Tant que le message contient « Manicaland: The operation was aborted due to timeout », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-26 04:34 — capacité chargée, rôle remis au travail
