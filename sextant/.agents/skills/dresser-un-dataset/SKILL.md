---
name: dresser-un-dataset
description: Écrire un dataset de fine-tuning depuis les traces réelles du carnet, et refuser d’écrire du vide.
---
# Écrire un dataset de fine-tuning depuis les traces réelles du carnet, et refuser d’écrire du vide.

le dataset de fine-tuning doit être écrit par le quart lui-même à partir des traces de collecte, des tâches terminées et des compétences — pas par un script lancé à la main

## Ce que le projet mesure

`datasets` vaut 0 aujourd’hui ; l’intention `dataset-finetune` demande `>= 1`. Ce chiffre est lu dans l’état du projet, jamais estimé.

## Où c’est dans le code

`services/starnet/agents/trainingSet.js`

## Procédure

- les traces viennent de `agent_log`, les résultats de `harvest_tasks` (seulement celles qui ont tourné), les compétences de `.agents/skills`.
- le dataset est refusé s’il ne contient aucune trace ni aucun résultat : un dataset vide n’entraîne rien et fait croire que si.
- les fichiers sont `.gev/training/train.jsonl` et `validation.jsonl`, avec un `manifest.json` qui dit ce qui est entré et en quelle quantité.
- aucun exemple n’est inventé pour atteindre un compte : les nombres écrits sont ceux lus dans le carnet.

## Ce qu’il ne faut pas faire

- inventer une valeur : une fiche sans source ne vaut pas une fiche.
- réécrire un chiffre pour faire passer l’intention : la mesure est relue à chaque passage.
