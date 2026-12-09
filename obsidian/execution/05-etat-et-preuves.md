---
id: "EXEC-STATUTS"
title: "États, preuves et règles de vérité"
type: "reference"
statut: "proposition"
date_creation: "2026-12-09"
---

# États, preuves et règles de vérité

Chaque affirmation doit pouvoir être distinguée d’une idée, d’un résultat de test et d’un résultat réel. Les statuts ci-dessous sont une convention proposée pour l’exécution. Ils ne convertissent pas les notes historiques.

| État | Sens | Preuve nécessaire avant progression |
| --- | --- | --- |
| idee_a_qualifier | Piste du catalogue ou de l’atelier | Usage, besoin, source et expérience minimale |
| a_qualifier | Travail proposé ; état réel à rapprocher du code | Audit limité, périmètre, personne responsable |
| prete | Entrées et mandat suffisants | Dépendances résolues, critères de fin définis |
| en_cours | Exécution effectivement commencée | Journal ou branche de travail |
| bloquee | Une condition explicite manque | Blocage, responsable, prochaine décision |
| a_revoir | Livrable produit, revue attendue | Artefact, commande ou mesure reproductible |
| terminee | Critères et revue satisfaits | Preuve datée liée à la version exacte |
| abandonnee | Piste arrêtée pour une raison explicite | Motif, coûts engagés et enseignement |

Le champ YAML statut décrit la nature documentaire ; execution_status suit l’avancement d’une tâche. Les cases de navigation sont des aides et ne suffisent pas à prouver une livraison. Une tâche nouvelle ne doit pas être rejouée si le code satisfait déjà ses critères : produire alors une preuve et proposer son rapprochement avec la tâche historique.

## Échelle des preuves

1. Source historique : ce que le dossier dit, sans validation actuelle.
2. Observation du dépôt : fichier, symbole et commit présents. Cela ne démontre pas une exécution.
3. Test local : commande, version, données, résultat et limites.
4. Observation en environnement : service, identité, horodatage et périmètre.
5. Résultat utilisateur : décision ou mission réelle et comparaison.
6. Résultat économique : revenu reconnu et coûts attribuables selon la politique retenue.

## Résoudre un conflit

Conserver l’affirmation originale et sa provenance ; ajouter une correction datée ; exposer la preuve et le périmètre ; relier les tâches touchées. Si la preuve manque, écrire non vérifié. Ne pas transformer un manque d’accès en preuve d’absence.

## Séparer les limites

L’accès public à une donnée ne prouve ni le droit de redistribution ni le droit d’apprentissage. Un score de modèle ne constitue pas une probabilité calibrée. Une simulation ne garantit pas le résultat d’une intervention. Une interface visible ne démontre pas un service financé et exploitable. Une cellule d’agents n’a pas d’autorité au-delà de son mandat.

[Modèle de preuve](templates/TPL-PREUVE.md) · [Registre des corrections](conception/registre-verite.md)
