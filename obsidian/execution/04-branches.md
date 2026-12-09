---
id: "EXEC-BRANCHES"
title: "Branches Git, périmètres et intégration"
type: "procedure_git"
statut: "documente"
date_creation: "2026-12-09"
---

# Branches Git, périmètres et intégration

Dépôt choisi par l’utilisateur : [Jazzyrux/sextant](https://github.com/Jazzyrux/sextant), public. Branche d’intégration de cette livraison : docs/atlas-starnet-vault-20261209. La création distante et le commit publié sont consignés dans le compte rendu de livraison ; le présent plan ne sert pas de preuve de publication.

| Volume | Branche | Périmètre principal |
| --- | --- | --- |
| V01 | atlas/volume-01-vision | obsidian/execution/volumes/01-vision/ |
| V02 | atlas/volume-02-conception | obsidian/execution/volumes/02-conception/ |
| V03 | atlas/volume-03-laboratoire | obsidian/execution/volumes/03-laboratoire/ |
| V04 | atlas/volume-04-intelligence | obsidian/execution/volumes/04-intelligence/ |
| V05 | atlas/volume-05-commercialisation | obsidian/execution/volumes/05-commercialisation/ |
| V06 | atlas/volume-06-exploitation | obsidian/execution/volumes/06-exploitation/ |

Une branche transverse atlas/conception-evolution porte le travail de vérité, d’idéation et de séquencement. Les sept branches thématiques partent du même commit de cette livraison : elles conservent le contexte commun, mais ont des périmètres de contribution distincts. Une branche Git n’est pas un dossier isolé ni une équipe déjà lancée.

## Procédure de contribution proposée

1. Actualiser la branche d’intégration à partir de la référence revue.
2. Sélectionner une tâche et annoncer les fichiers visés dans son compte rendu.
3. Créer une branche de mission courte depuis le socle commun ou depuis la branche thématique à jour.
4. Modifier la capacité ou la documentation autorisée et conserver la preuve.
5. Exécuter les vérifications pertinentes ; ouvrir une PR avec résultat attendu et limites.
6. Résoudre les dépendances communes dans l’intégration avant de reporter la mise à jour aux branches concernées.
7. Fermer la tâche à partir du résultat revu, sans inventer un pourcentage d’avancement.

Éviter les branches thématiques éternellement divergentes : synchroniser les contrats partagés à chaque livraison acceptée. Ne pas fusionner les mêmes modifications plusieurs fois. Les chemins historiques du coffre restent protégés par les instructions du dépôt.

## Import du ZIP

Le ZIP contient un vault complet. Pour une lecture locale, ouvrir son dossier Sextant-ATLAS-Starnet comme coffre Obsidian. Pour contribuer au dépôt, placer son contenu sous obsidian/ seulement après comparaison avec la branche cible. Ne pas écraser les apprentissages créés depuis l’export. Le ZIP ne contient pas l’historique Git ; les branches distantes sont accessibles par le dépôt.
