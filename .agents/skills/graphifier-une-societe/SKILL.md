---
name: graphifier-une-societe
description: Écrire le graphe d’une société à partir de ce que le carnet et l’intel savent déjà, sans inventer un lien.
---
# Écrire le graphe d’une société à partir de ce que le carnet et l’intel savent déjà, sans inventer un lien.

chaque société du carnet doit avoir son graphe écrit et daté — secteur, ville, pays, dirigeant, produits, pairs proches, dimensions manquantes — au lieu d’être recalculé puis oublié à chaque écran

## Ce que le projet mesure

`graphs` vaut 0 aujourd’hui ; l’intention `graphify-societes` demande `>= 10`. Ce chiffre est lu dans l’état du projet, jamais estimé.

## Où c’est dans le code

`services/starnet/agents/companyGraph.js`

## Procédure

- `buildEntityGraph({ subject: { type: 'company', id } })` construit le graphe : il échoue si l’entreprise n’est pas dans le livre, et c’est voulu.
- le fichier est écrit dans `.gev/graphs/<id>.json` avec sa date : un graphe se relit, se compare et se cite.
- `nextUngraphed` ne renvoie qu’une entreprise sans fichier : le cartographe ne tourne pas en rond sur la même.
- un graphe n’est pas une preuve de relation : chaque nœud dit sa `basis` (`observed` ou non) et rien n’est déduit d’un texte.

## Ce qu’il ne faut pas faire

- inventer une valeur : une fiche sans source ne vaut pas une fiche.
- réécrire un chiffre pour faire passer l’intention : la mesure est relue à chaque passage.
