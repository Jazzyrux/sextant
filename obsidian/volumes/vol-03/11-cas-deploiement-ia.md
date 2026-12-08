---
volume: "03"
section: "11 — Cas travaillé du déploiement IA en entreprise"
pages_source: "52-53"
statut: proposition
theme: "cas fictif, précision et rappel, temps administratif, non-infériorité, partitions"
---

# 11 — Cas travaillé du déploiement IA en entreprise

> PDF p. 52-53 · document p. 11-12/18. Statut : proposition. L'exemple chiffré est explicitement fictif (p. 52).

## Ce que dit la page

La question est de savoir si une automatisation de suivi des demandes réduit le temps administratif « tout en préservant la qualité ». Le RB définit les demandes éligibles, le délai d'observation et ce qui constitue une tâche, un responsable, une échéance et une preuve de clôture. Les accès aux communications doivent être établis avant la collecte.

## Détail page par page

### p. 52 — Annotation, partitions, exemple de précision et rappel, temps

- **Idée.** Un système qui rate des tâches et en invente ne satisfait pas les objectifs, même avec une bonne précision apparente.
- **Annotation.** « Deux évaluateurs humains annotent un échantillon autorisé et résolvent les désaccords. » L'étude conserve leur taux d'accord et les ambiguïtés.
- **Partitions.** « Les conversations entières et les identités liées restent dans la même partition ; répartir des messages d'un même fil entre réglage et test ferait fuiter du contexte. » Les données d'une autre entreprise constituent « un test de transfert séparé ».
- **Chiffres (exemple fictif, verbatim).** Lot de 120 tâches validées. Le système propose 118 tâches, dont 111 correspondent au référentiel.
  - Précision : 111 / 118 ≈ **94,1 %**.
  - Rappel : 111 / 120 = **92,5 %**.
  - **Sept** propositions erronées, **neuf** tâches manquées.
  - Objectifs proposés : **97 %** de précision et **95 %** de rappel. Les résultats ne les satisfont pas et « conduisent à corriger puis réévaluer sur un nouveau lot ».
- **Temps.** « Passer de 120 à 85 minutes par 100 demandes représenterait une réduction descriptive de 29,2 %. » Cette comparaison fictive « ne démontre un effet causal que si le protocole permet une attribution crédible ». Complexité, habitudes des équipes et apprentissage doivent être traités.
- **Ce qui reste ouvert.** Le nouveau lot, la cause des sept erreurs et des neuf omissions, et le protocole d'attribution ne sont pas fournis.
- **Engagement créé.** Réévaluer sur un nouveau lot après correction ; ne pas présenter la baisse de temps comme causale.

### p. 53 — Protocole expérimental, non-infériorité, traces pour ATL-ML

- **Idée.** L'expérimentation doit être crédible et la décision de déployer reste hors du laboratoire.
- **Design proposé.** « L'expérimentation pourrait répartir les équipes ou périodes entre assistance et processus habituel, avec les précautions liées aux effets persistants. » Critère principal : le temps complet.
- **Qualité.** « Une marge de non-infériorité choisie avant l'étude », avec un traitement séparé des omissions critiques. « Un faible nombre de cas impose de conclure à l'incertitude plutôt que de certifier l'équivalence. »
- **Traces pour ATL-ML.** Elles portent les droits d'usage et la provenance des annotations. « Un résumé produit par l'agent ne devient pas automatiquement une vérité d'entraînement. » Le laboratoire livre les classes d'erreur, les résultats et les restrictions ; « la décision de déployer appartient au cockpit et à la gouvernance de l'entreprise concernée ».
- **Chiffres.** Aucun nouveau chiffre ; la marge de non-infériorité n'est pas fixée.
- **Ce qui reste ouvert.** Valeur de la marge, taille des équipes ou périodes, définition des omissions critiques.
- **Engagement créé.** Fixer la marge avant l'étude ; séparer le test de transfert ; ne pas transformer un résumé d'agent en vérité d'entraînement.

## Ce qui reste ouvert

- Marge de non-infériorité (p. 53).
- Nombre de cas minimal pour conclure (p. 53).
- Définition d'une omission critique (p. 53).

## Engagements créés

- Établir les accès avant la collecte (p. 52).
- Garder conversations et identités liées dans une même partition (p. 52).
- Corriger puis réévaluer sur un nouveau lot (p. 52).
- Choisir la marge de non-infériorité avant l'étude (p. 53).
- Laisser la décision de déploiement au cockpit et à la gouvernance (p. 53).
