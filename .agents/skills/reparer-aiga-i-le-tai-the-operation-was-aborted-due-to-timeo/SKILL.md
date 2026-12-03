---
name: reparer-aiga-i-le-tai-the-operation-was-aborted-due-to-timeo
description: reseau : Aiga-i-le-Tai: The operation was aborted due to timeout
---
# Réparer reseau — recensement de WS

Écrit par le quart de nuit le 2026-11-26 04:20.

## Ce qui a été observé

- rôle : `recensement` de la faction `WS`
- message écrit par le rôle : « Aiga-i-le-Tai: The operation was aborted due to timeout »
- signature : `aiga-i-le-tai-the-operation-was-aborted-due-to-timeo`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `WS` et relire `recensement`. Tant que le message contient « Aiga-i-le-Tai: The operation was aborted due to timeout », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-26 04:20 — capacité chargée, rôle remis au travail

- 2026-11-26 12:04 — tentative 2 : capacité chargée (3 export(s))
