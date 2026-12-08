---
volume: "03"
section: "8 — Incertitude, calibration et évolution du contexte"
pages_source: "50"
statut: proposition
theme: "incertitude aléatoire et de connaissance, Monte Carlo, Brier, non-stationnarité"
---

# 8 — Incertitude, calibration et évolution du contexte

> PDF p. 50 · document p. 9/18. Statut : proposition.

## Ce que dit la page

Le laboratoire sépare l'incertitude aléatoire de l'incertitude de connaissance, propage des hypothèses explicites, compare les conclusions sous plusieurs valeurs plausibles et évalue ses prévisions probabilistes avec le score de Brier et des courbes de calibration. Il doit aussi mesurer ses propres effets sur le contexte.

## Détail page par page

### p. 50 — Deux incertitudes, Monte Carlo, calibration, dérive

- **Idée.** La précision d'échantillonnage dans le modèle n'est pas la justesse du modèle.
- **Définitions.**
  - **Incertitude aléatoire** : « la variabilité représentée dans le phénomène, comme des durées d'embarquement différentes ».
  - **Incertitude de connaissance** : « les paramètres, données ou mécanismes insuffisamment établis ».
  - Leur séparation « dépend du modèle choisi : améliorer la mesure peut réduire une part de ce qui semblait auparavant aléatoire ».
- **Monte Carlo.** Il propage des hypothèses explicites vers des sorties. Les dépendances comptent : « un épisode de mauvais temps peut affecter plusieurs bateaux simultanément ». Tirer les indisponibilités indépendamment « peut sous-estimer les incidents communs ». Le laboratoire documente distributions, corrélations, bornes et justification de chacune.
- **Chiffre clé (verbatim).** « À titre mathématique, pour 10 000 répétitions indépendantes et une proportion simulée proche de 50 %, l'erreur type Monte Carlo est environ 0,5 point de pourcentage. » Ce calcul mesure « la précision de l'échantillonnage dans le modèle ». Il ne mesure « ni la justesse du modèle ni la probabilité réelle de réussite ». « Ajouter des répétitions ne corrige pas une hypothèse fausse. »
- **Sensibilité.** Elle compare les conclusions sous plusieurs valeurs plausibles, puis recherche « les paramètres qui changent la décision ». Quand aucune distribution défendable n'existe, « des scénarios bornés sont préférables à une probabilité décorative ». Le rapport distingue robustesse aux scénarios testés et probabilité d'un résultat futur.
- **Prévisions probabilistes.** Elles sont figées avant observation. Pour un événement binaire, « le score de Brier est la moyenne de (probabilité annoncée moins résultat observé) au carré ». Il est comparé à une référence simple. Les courbes de calibration confrontent probabilités prévues et fréquences observées ; « le score de Brier ne mesure pas uniquement la calibration » [7].
- **Non-stationnarité.** Revue prévue : saison différente, nouveau concurrent, modification des prix ou changement d'usage.
- **Effets propres d'ATLAS.** « Recommander le même créneau à de nombreux clients peut saturer l'offre et invalider les prévisions initiales. » Les études enregistrent le niveau de diffusion des recommandations et évitent de traiter cet environnement transformé comme un contexte inchangé.
- **Ce qui reste ouvert.** Aucune distribution de référence, aucun seuil de dérive, aucune fréquence de revue de calibration.
- **Engagement créé.** Figer les probabilités avant observation, publier la calibration et les dépendances, enregistrer la diffusion des recommandations.

## Ce qui reste ouvert

- Choix des distributions et des bornes par étude (p. 50).
- Seuil de dérive déclenchant une révision (p. 50, voir aussi p. 55).
- Mesure de l'effet propre des recommandations (p. 50).

## Engagements créés

- Documenter distributions, corrélations et bornes (p. 50).
- Ne pas présenter une probabilité sans distribution défendable (p. 50).
- Figer les prévisions probabilistes avant observation (p. 50).
- Comparer le score de Brier à une référence simple et publier la calibration (p. 50).
- Enregistrer le niveau de diffusion des recommandations (p. 50).
