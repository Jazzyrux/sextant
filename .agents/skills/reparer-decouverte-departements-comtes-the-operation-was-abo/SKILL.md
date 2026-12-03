---
name: reparer-decouverte-departements-comtes-the-operation-was-abo
description: reseau : Découverte Départements / comtés: The operation was aborted due to timeout
---
# Réparer reseau — recensement de DK

Écrit par le quart de nuit le 2026-11-22 17:51.

## Ce qui a été observé

- rôle : `recensement` de la faction `DK`
- message écrit par le rôle : « Découverte Départements / comtés: The operation was aborted due to timeout »
- signature : `decouverte-departements-comtes-the-operation-was-abo`
- tentative : 1

## La capacité existe-t-elle ?

`services/starnet/agents/fetchPublic.js` se charge pour de vrai : 3 export(s). L’échec ne vient donc pas d’un module absent.

## Le geste

rejouer la requête par le transport du projet (`fetchPublic.js`), et lire la cause (DNS, TLS, connexion fermée) avant de conclure que l’hôte est fermé.

## Comment savoir que c’est réparé

Relancer la faction `DK` et relire `recensement`. Tant que le message contient « Découverte Départements / comtés: The operation was aborted due to timeout », ce n’est pas réparé, quel que soit le nombre d’essais.

## Journal des tentatives

- 2026-11-22 17:51 — capacité chargée, rôle remis au travail

- 2026-11-23 00:21 — tentative 2 : capacité chargée (3 export(s))

- 2026-11-23 13:40 — tentative 3 : capacité chargée (3 export(s))
