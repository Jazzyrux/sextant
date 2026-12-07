---
name: reparer-vaduz-the-operation-was-aborted-due-to-timeout
description: reseau : Vaduz: The operation was aborted due to timeout
---
# Réparer reseau — recensement de LI

Écrit par le quart de nuit le 2026-11-23 04:48.

## Ce qui a été observé

- rôle : `recensement` de la faction `LI`
- message écrit par le rôle : « Vaduz: The operation was aborted due to timeout »
- signature : `vaduz-the-operation-was-aborted-due-to-timeout`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `LI` et relire `recensement`. Tant que le message contient « Vaduz: The operation was aborted due to timeout », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-23 04:48 — capacité chargée, rôle remis au travail
