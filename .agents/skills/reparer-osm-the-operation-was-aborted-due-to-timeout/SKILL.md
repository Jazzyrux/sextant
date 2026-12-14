---
name: reparer-osm-the-operation-was-aborted-due-to-timeout
description: reseau : osm: The operation was aborted due to timeout
---
# Réparer reseau — collecte de GL

Écrit par le quart de nuit le 2026-11-28 07:57.

## Ce qui a été observé

- rôle : `collecte` de la faction `GL`
- message écrit par le rôle : « osm: The operation was aborted due to timeout »
- signature : `osm-the-operation-was-aborted-due-to-timeout`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `GL` et relire `collecte`. Tant que le message contient « osm: The operation was aborted due to timeout », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-28 07:57 — capacité chargée, rôle remis au travail
