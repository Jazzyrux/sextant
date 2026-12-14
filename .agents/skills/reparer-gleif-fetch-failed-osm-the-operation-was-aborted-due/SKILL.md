---
name: reparer-gleif-fetch-failed-osm-the-operation-was-aborted-due
description: reseau : gleif: fetch failed · osm: The operation was aborted due to timeout · osm: Overpass injoignable — délai dépassé sur 4 miroirs
---
# Réparer reseau — collecte de MK

Écrit par le quart de nuit le 2026-11-26 12:44.

## Ce qui a été observé

- rôle : `collecte` de la faction `MK`
- message écrit par le rôle : « gleif: fetch failed · osm: The operation was aborted due to timeout · osm: Overpass injoignable — délai dépassé sur 4 miroirs »
- signature : `gleif-fetch-failed-osm-the-operation-was-aborted-due`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `MK` et relire `collecte`. Tant que le message contient « gleif: fetch failed · osm: The operation was aborted due to timeout · osm: Overp », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-26 12:44 — capacité chargée, rôle remis au travail
