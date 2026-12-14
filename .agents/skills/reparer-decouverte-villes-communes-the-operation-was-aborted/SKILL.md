---
name: reparer-decouverte-villes-communes-the-operation-was-aborted
description: reseau : Découverte Villes / communes: The operation was aborted due to timeout
---
# Réparer reseau — recensement de MF

Écrit par le quart de nuit le 2026-11-22 11:18.

## Ce qui a été observé

- rôle : `recensement` de la faction `MF`
- message écrit par le rôle : « Découverte Villes / communes: The operation was aborted due to timeout »
- signature : `decouverte-villes-communes-the-operation-was-aborted`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `MF` et relire `recensement`. Tant que le message contient « Découverte Villes / communes: The operation was aborted due to timeout », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-22 11:18 — capacité chargée, rôle remis au travail

- 2026-11-22 19:16 — tentative 2 : capacité chargée (3 export(s))

- 2026-11-23 05:03 — tentative 3 : capacité chargée (3 export(s))
