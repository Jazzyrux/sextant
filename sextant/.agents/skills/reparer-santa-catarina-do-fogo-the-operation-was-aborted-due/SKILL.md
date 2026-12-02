---
name: reparer-santa-catarina-do-fogo-the-operation-was-aborted-due
description: reseau : Santa Catarina do Fogo: The operation was aborted due to timeout
---
# Réparer reseau — recensement de CV

Écrit par le quart de nuit le 2026-11-27 11:00.

## Ce qui a été observé

- rôle : `recensement` de la faction `CV`
- message écrit par le rôle : « Santa Catarina do Fogo: The operation was aborted due to timeout »
- signature : `santa-catarina-do-fogo-the-operation-was-aborted-due`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `CV` et relire `recensement`. Tant que le message contient « Santa Catarina do Fogo: The operation was aborted due to timeout », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-27 11:00 — capacité chargée, rôle remis au travail

- 2026-11-27 17:05 — tentative 2 : capacité chargée (3 export(s))

- 2026-11-27 23:36 — tentative 3 : capacité chargée (3 export(s))
