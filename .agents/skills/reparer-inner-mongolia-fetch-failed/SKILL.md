---
name: reparer-inner-mongolia-fetch-failed
description: reseau : Inner Mongolia: fetch failed
---
# Réparer reseau — recensement de CN

Écrit par le quart de nuit le 2026-11-27 23:00.

## Ce qui a été observé

- rôle : `recensement` de la faction `CN`
- message écrit par le rôle : « Inner Mongolia: fetch failed »
- signature : `inner-mongolia-fetch-failed`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `CN` et relire `recensement`. Tant que le message contient « Inner Mongolia: fetch failed », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-27 23:00 — capacité chargée, rôle remis au travail
