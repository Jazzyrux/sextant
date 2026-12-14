---
name: reparer-abidjan-fetch-failed
description: reseau : Abidjan: fetch failed
---
# Réparer reseau — recensement de CI

Écrit par le quart de nuit le 2026-11-27 08:28.

## Ce qui a été observé

- rôle : `recensement` de la faction `CI`
- message écrit par le rôle : « Abidjan: fetch failed »
- signature : `abidjan-fetch-failed`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `CI` et relire `recensement`. Tant que le message contient « Abidjan: fetch failed », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-27 08:28 — capacité chargée, rôle remis au travail

- 2026-11-27 16:05 — tentative 2 : capacité chargée (3 export(s))

- 2026-11-27 22:40 — tentative 3 : capacité chargée (3 export(s))
