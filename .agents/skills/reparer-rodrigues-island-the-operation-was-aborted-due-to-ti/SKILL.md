---
name: reparer-rodrigues-island-the-operation-was-aborted-due-to-ti
description: reseau : Rodrigues Island: The operation was aborted due to timeout
---
# Réparer reseau — recensement de MU

Écrit par le quart de nuit le 2026-11-22 19:16.

## Ce qui a été observé

- rôle : `recensement` de la faction `MU`
- message écrit par le rôle : « Rodrigues Island: The operation was aborted due to timeout »
- signature : `rodrigues-island-the-operation-was-aborted-due-to-ti`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `MU` et relire `recensement`. Tant que le message contient « Rodrigues Island: The operation was aborted due to timeout », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-22 19:16 — capacité chargée, rôle remis au travail

- 2026-11-23 05:03 — tentative 2 : capacité chargée (3 export(s))
