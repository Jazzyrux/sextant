---
name: reparer-hradec-kralove-the-operation-was-aborted-due-to-time
description: reseau : Hradec Králové: The operation was aborted due to timeout
---
# Réparer reseau — recensement de CZ

Écrit par le quart de nuit le 2026-11-27 16:25.

## Ce qui a été observé

- rôle : `recensement` de la faction `CZ`
- message écrit par le rôle : « Hradec Králové: The operation was aborted due to timeout »
- signature : `hradec-kralove-the-operation-was-aborted-due-to-time`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `CZ` et relire `recensement`. Tant que le message contient « Hradec Králové: The operation was aborted due to timeout », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-27 16:25 — capacité chargée, rôle remis au travail

- 2026-11-27 23:57 — tentative 2 : capacité chargée (3 export(s))

- 2026-11-28 06:01 — tentative 3 : capacité chargée (3 export(s))
