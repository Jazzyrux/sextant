---
name: prouver-un-item
description: Charger pour de vrai un module de la feuille de route et consigner ce qui s’est passé, au lieu de compter un fichier comme une fonctionnalité.
---
# Charger pour de vrai un module de la feuille de route et consigner ce qui s’est passé, au lieu de compter un fichier comme une fonctionnalité.

un item de la feuille de route n’est pas livré parce qu’un fichier existe : la sentinelle doit charger le module déclaré, vérifier ce qu’il expose et écrire la preuve

## Ce que le projet mesure

`roadmapUnproven` vaut 26 aujourd’hui ; l’intention `preuve-executee` demande `== 0`. Ce chiffre est lu dans l’état du projet, jamais estimé.

## Où c’est dans le code

`services/starnet/agents/roadmapProbe.js`

## Procédure

- chaque item peut déclarer `proof.probe.module` : la sentinelle l’importe dans un processus à part et lit la preuve.
- un module qui sort tout seul (`process.exit`) ou qui casse à l’import est un item `broken`, pas un item livré.
- `loaded` ne compte pas comme livré : seul `shipped`, prouvé par une mesure, entre dans le pourcentage.
- la preuve est écrite dans `.gev/roadmap/evidence.json` avec sa date ; un item jamais chargé reste `present`.

## Ce qu’il ne faut pas faire

- inventer une valeur : une fiche sans source ne vaut pas une fiche.
- réécrire un chiffre pour faire passer l’intention : la mesure est relue à chaque passage.
