---
volume: "03"
section: "10 — Cas travaillé des croisières pour quarante personnes"
pages_source: "51-52"
statut: proposition
theme: "cas fictif, optimisation sous contraintes, capacité, budget, port"
---

# 10 — Cas travaillé des croisières pour quarante personnes

> PDF p. 51-52 · document p. 10-11/18. Statut : proposition. **Toutes les capacités, disponibilités et valeurs sont fictives** (p. 51).

## Ce que dit la page

L'étude demande « quel ensemble de ressources peut accueillir 40 personnes pour deux heures, avec départ souhaité à 14 heures et budget maximal de 3 000 AUD ». Elle étudie la composition et ses limites, « sans réserver une prestation ».

## Détail page par page

### p. 51 — Question, table des bateaux, calcul de faisabilité

- **Idée.** Un problème de contraintes explicites montre qu'une combinaison moins chère peut être infaisable à cause d'une fenêtre de préparation.
- **Chiffres (fictifs, verbatim).**

| Ressource | Capacité et fenêtre d'utilisation | Coût hypothétique |
|---|---|---|
| Bateau A | 25 personnes de 13 h 30 à 17 h | 1 500 AUD |
| Bateau B | 20 personnes de 13 h 30 à 16 h 15 | 1 100 AUD |
| Bateau C | 15 personnes de 14 h à 17 h 30 | 900 AUD |

- **Règles du modèle.** 30 minutes de préparation avant départ et 15 minutes après retour. Une prestation à 14 heures occupe donc chaque bateau de 13 h 30 à 16 h 15.
- **Résultats.** A et B couvrent la fenêtre, offrent 45 places et coûtent 2 600 AUD. A et C coûtent 2 400 AUD et offrent 40 places, mais C n'est pas disponible pendant la préparation : « Cette combinaison est infaisable pour ce départ selon les contraintes posées. »
- **Décidé / proposé.** Le cas est une démonstration de méthode, pas une offre commerciale.
- **Ouvert.** Les équipages, postes d'embarquement, conditions d'utilisation et autonomie validée des actifs ne sont pas renseignés à ce stade.
- **Engagement créé.** Ne pas présenter une disponibilité théorique comme une confirmation commerciale.

### p. 52 — Départ à 14 h 30, méthodes en chaîne, critère et pilote

- **Idée.** Le modèle explique quel changement rend une solution possible, et à quel prix méthodologique.
- **Résultat.** Si l'organisateur accepte un départ à 14 h 30, la fenêtre devient 14 heures à 16 h 45 ; A et C deviennent compatibles dans ce modèle. « Le résultat explique ainsi le changement de préférence qui rend une solution possible, sans attribuer à une disponibilité théorique la valeur d'une confirmation commerciale. »
- **Ce que le RB doit encore couvrir.** Équipages, postes d'embarquement, conditions d'utilisation, autonomie validée des actifs. Deux départs simultanés nécessitent des ressources de quai compatibles. Les capacités réelles et exigences d'exploitation « seraient renseignées par les professionnels habilités ». « Une donnée inconnue reste une condition à vérifier. »
- **Chaîne de méthodes.** Optimisation déterministe d'abord, puis modèle à événements discrets pour tester retards et files ; Monte Carlo pour les durées « lorsque des distributions défendables existent ». Les scénarios de perturbation commune restent corrélés. Le protocole prévoit cas impossibles, ressources manquantes et une limite de calcul donnant un état inconnu.
- **Critère proposé.** « Zéro violation de contrainte ferme dans une suite indépendante de cas contrôlés. » Le rapport distingue ensuite temps de résolution, travail humain et sensibilité aux données périmées.
- **Chiffre d'exploration.** « Trente dossiers historiques pourraient servir d'exploration initiale si disponibles ; ce nombre n'établit aucune puissance statistique. »
- **Passage au pilote.** Il exige « les confirmations métier et une revue des cas d'échec ».
- **Ce qui reste ouvert.** Données réelles, équipages, quai, autonomie, distributions de retard.
- **Engagement créé.** Tester les cas impossibles et l'état inconnu ; obtenir les confirmations métier avant tout pilote.

## Ce qui reste ouvert

- Validité des trente dossiers historiques (p. 52).
- Conditions réelles d'exploitation et de quai (p. 52).
- Seuil de temps de résolution acceptable (p. 52).

## Engagements créés

- Modéliser préparation et retour dans la fenêtre d'occupation (p. 51).
- Vérifier la disponibilité de chaque ressource sur toute la fenêtre (p. 51).
- Traiter une donnée inconnue comme condition à vérifier (p. 52).
- Exiger une revue des cas d'échec avant le pilote (p. 52).
