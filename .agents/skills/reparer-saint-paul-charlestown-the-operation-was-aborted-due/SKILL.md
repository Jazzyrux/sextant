---
name: reparer-saint-paul-charlestown-the-operation-was-aborted-due
description: reseau : Saint Paul Charlestown: The operation was aborted due to timeout
---
# Réparer reseau — recensement de KN

Écrit par le quart de nuit le 2026-11-23 03:37.

## Ce qui a été observé

- rôle : `recensement` de la faction `KN`
- message écrit par le rôle : « Saint Paul Charlestown: The operation was aborted due to timeout »
- signature : `saint-paul-charlestown-the-operation-was-aborted-due`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `KN` et relire `recensement`. Tant que le message contient « Saint Paul Charlestown: The operation was aborted due to timeout », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-23 03:37 — capacité chargée, rôle remis au travail
