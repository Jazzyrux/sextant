---
name: reparer-gleif-fetch-failed-osm-overpass-injoignable-delai-de
description: reseau : gleif: fetch failed · osm: Overpass injoignable — délai dépassé sur 4 miroirs
---
# Réparer reseau — collecte de LI

Écrit par le quart de nuit le 2026-11-26 12:24.

## Ce qui a été observé

- rôle : `collecte` de la faction `LI`
- message écrit par le rôle : « gleif: fetch failed · osm: Overpass injoignable — délai dépassé sur 4 miroirs »
- signature : `gleif-fetch-failed-osm-overpass-injoignable-delai-de`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `LI` et relire `collecte`. Tant que le message contient « gleif: fetch failed · osm: Overpass injoignable — délai dépassé sur 4 miroirs », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-26 12:24 — capacité chargée, rôle remis au travail

- 2026-11-27 22:00 — tentative 2 : capacité chargée (3 export(s))
