---
name: reparer-la-rioja-the-operation-was-aborted-due-to-timeout
description: reseau : La Rioja: The operation was aborted due to timeout
---
# Réparer reseau — recensement de AR

Écrit par le quart de nuit le 2026-11-24 01:08.

## Ce qui a été observé

- rôle : `recensement` de la faction `AR`
- message écrit par le rôle : « La Rioja: The operation was aborted due to timeout »
- signature : `la-rioja-the-operation-was-aborted-due-to-timeout`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `AR` et relire `recensement`. Tant que le message contient « La Rioja: The operation was aborted due to timeout », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-24 01:08 — capacité chargée, rôle remis au travail
