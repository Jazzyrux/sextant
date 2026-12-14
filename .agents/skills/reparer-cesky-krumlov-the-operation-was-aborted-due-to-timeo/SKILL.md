---
name: reparer-cesky-krumlov-the-operation-was-aborted-due-to-timeo
description: reseau : Český Krumlov: The operation was aborted due to timeout
---
# Réparer reseau — recensement de CZ

Écrit par le quart de nuit le 2026-11-21 07:05.

## Ce qui a été observé

- rôle : `recensement` de la faction `CZ`
- message écrit par le rôle : « Český Krumlov: The operation was aborted due to timeout »
- signature : `cesky-krumlov-the-operation-was-aborted-due-to-timeo`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `CZ` et relire `recensement`. Tant que le message contient « Český Krumlov: The operation was aborted due to timeout », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-21 07:05 — capacité chargée, rôle remis au travail
