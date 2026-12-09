---
id: "IDEA-11"
title: "Copilote parallèle sans pouvoir d’engagement"
type: "innovation"
statut: "proposition_nouvelle"
date_creation: "2026-12-09"
depends_on: ["IDEA-01", "IDEA-02"]
vague: "W06"
depends_on_enrichi: ["IDEA-08"]
vagues_observation: ["W01", "W02"]
---

# Copilote parallèle sans pouvoir d’engagement

Proposition nouvelle. Un gain sur des exemples préparés ne démontre pas que le système aide dans un flux réel, et lui donner immédiatement le contrôle crée des conséquences difficiles à attribuer.

## Idée

Faire traiter des demandes autorisées au candidat en parallèle du processus existant, sans exécuter ses décisions. Comparer propositions, erreurs, corrections humaines, temps complet et coût sur les mêmes tâches ; définir ensuite un pilote borné si les preuves le justifient.

## Résultat visible attendu

Le responsable peut comparer le travail proposé par ATLAS au traitement habituel et voir les désaccords avant de déléguer une action.

## Hypothèse à éprouver

Le mode observation révélera les défauts de contexte et de coût qui n’apparaissent pas dans le benchmark.

## Expérience minimale

Utiliser un petit lot de demandes autorisées et figées, faire traiter les deux voies séparément puis arbitrer les différences. Une observation prospective pourra suivre sous périmètre accepté ; aucun accès d’écriture n’est nécessaire au premier essai.

## Mesure et seuil proposés

Temps complet incluant corrections, qualité et omissions critiques, coût par résultat accepté ; les marges et effectifs seront fixés avant comparaison, avec statut indéterminé possible.

## Condition d’arrêt

Ne pas passer au canari si un gain de vitesse repose sur plus d’omissions critiques, si le coût total augmente sans utilité ou si la restauration n’est pas définie.

## Coût de complexité et compromis

L’observation ne mesure pas tous les effets d’une utilisation réelle des recommandations ; elle prépare un pilote plutôt qu’une preuve causale définitive.

## Vague

[W06](../../vagues/W06.md)

## Dépendances entre idées

- [IDEA-01](IDEA-01.md)
- [IDEA-02](IDEA-02.md)

## Travaux nouveaux

- [IDEA-11-T01](taches/IDEA-11-T01.md)
- [IDEA-11-T02](taches/IDEA-11-T02.md)

## Ancrage dans les volumes

- [V03-E04-T02](../../volumes/03-laboratoire/taches/V03-E04-T02.md)
- [V04-E06-T01](../../volumes/04-intelligence/taches/V04-E06-T01.md)
- [V04-E06-T02](../../volumes/04-intelligence/taches/V04-E06-T02.md)

## Statut des seuils

Les tailles de jeux et critères ci-dessous sont proposés pour de petits essais techniques ou d’usage. Ils doivent être fixés avant l’essai, n’établissent pas une puissance statistique et ne valent pas preuve de généralisation. Les coûts seront mesurés dans l’environnement réel. Aucun prix ni calendrier de livraison n’est présumé.

## Essai précoce possible

Un mode réduit en lecture seule peut être observé dès W01 ou W02, avec les preuves, droits et le protocole comparatif nécessaires. Le passage W06 concerne la version enrichie, le transfert et une éventuelle préparation de canari ; le journal des engagements et la prévision ne bloquent pas l’observation initiale si le cas ne les utilise pas.
