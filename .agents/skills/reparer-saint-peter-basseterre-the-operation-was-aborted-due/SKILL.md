---
name: reparer-saint-peter-basseterre-the-operation-was-aborted-due
description: reseau : Saint Peter Basseterre: The operation was aborted due to timeout
---
# Réparer reseau — recensement de KN

Écrit par le quart de nuit le 2026-11-23 04:34.

## Ce qui a été observé

- rôle : `recensement` de la faction `KN`
- message écrit par le rôle : « Saint Peter Basseterre: The operation was aborted due to timeout »
- signature : `saint-peter-basseterre-the-operation-was-aborted-due`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `KN` et relire `recensement`. Tant que le message contient « Saint Peter Basseterre: The operation was aborted due to timeout », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-23 04:34 — capacité chargée, rôle remis au travail
