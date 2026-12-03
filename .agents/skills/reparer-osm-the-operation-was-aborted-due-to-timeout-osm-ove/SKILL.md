---
name: reparer-osm-the-operation-was-aborted-due-to-timeout-osm-ove
description: reseau : osm: The operation was aborted due to timeout · osm: Overpass injoignable — délai dépassé sur 4 miroirs · osm: Overpass injoignable — délai dépassé sur 4 miroirs · osm: The operation was aborted due to timeout
---
# Réparer reseau — collecte de TV

Écrit par le quart de nuit le 2026-11-26 13:04.

## Ce qui a été observé

- rôle : `collecte` de la faction `TV`
- message écrit par le rôle : « osm: The operation was aborted due to timeout · osm: Overpass injoignable — délai dépassé sur 4 miroirs · osm: Overpass injoignable — délai dépassé sur 4 miroirs · osm: The operation was aborted due to timeout »
- signature : `osm-the-operation-was-aborted-due-to-timeout-osm-ove`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `TV` et relire `collecte`. Tant que le message contient « osm: The operation was aborted due to timeout · osm: Overpass injoignable — déla », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-26 13:04 — capacité chargée, rôle remis au travail

- 2026-11-28 00:38 — tentative 2 : capacité chargée (3 export(s))
