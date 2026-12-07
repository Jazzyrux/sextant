---
name: reparer-tarija-the-operation-was-aborted-due-to-timeout
description: reseau : Tarija: The operation was aborted due to timeout
---
# Réparer reseau — recensement de BO

Écrit par le quart de nuit le 2026-11-21 06:45.

## Ce qui a été observé

- rôle : `recensement` de la faction `BO`
- message écrit par le rôle : « Tarija: The operation was aborted due to timeout »
- signature : `tarija-the-operation-was-aborted-due-to-timeout`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `BO` et relire `recensement`. Tant que le message contient « Tarija: The operation was aborted due to timeout », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-21 06:45 — capacité chargée, rôle remis au travail

- 2026-11-22 01:58 — tentative 2 : capacité chargée (3 export(s))
