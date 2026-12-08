---
volume: 04
section: 13
section_titre: "Budgéter par unités mesurables"
pages_source: [73, 74]
pages_internes: "14-15"
statut: proposition
theme: "coût unitaire, budget d'entraînement, plafonds"
---

# 13 — Budgéter par unités mesurables

> Pages PDF 73 (fin) et 74 (début). Section annoncée page 14 au sommaire.

## PDF 73 (p. 14/18) — Postes de coût et formule de service

**Ce que dit la page**

- « Le coût de service serait séparé en ingestion, stockage, recherche, calcul spécialisé, inférence et intervention humaine ».
- « Le coût pertinent serait celui d'une réponse acceptée ou d'une mission achevée, en incluant reprises et erreurs ».
- « Les factures de modèles seules sous-estiment le coût du système ».
- Formule de base : « missions multipliées par tokens entrants et sortants, aux tarifs effectifs des versions utilisées, plus outils, calcul, stockage et temps humain ».
- Pour un modèle hébergé : on mesure « temps GPU, utilisation, lots, débit et disponibilité réservée ».
- « Les comparaisons utiliseraient la même qualité minimale et la même charge ».

**Chiffres, noms, définitions** : six postes de coût ; cinq mesures d'hébergement ; une formule de coût de service.

**Décidé / proposé** : coût rapporté à la réponse acceptée ou à la mission achevée.

**Ouvert** : aucun tarif n'est donné (non vérifié).

**Engagement créé** : toute comparaison de coût se fait à qualité minimale et charge égales.

## PDF 74 (p. 15/18) — Budget d'entraînement, exemple chiffré, plafonds

**Ce que dit la page**

- Formule du budget d'entraînement : « GPU-heures multipliées par tarif réservé effectif, plus préparation, annotations, stockage, évaluations, essais ratés et personnel ».
- Exemple « purement illustratif » : « dix essais de six heures sur deux GPU représentent 120 GPU-heures ; quatre évaluations de trois heures sur un GPU ajoutent 12 ; deux reprises de six heures sur deux GPU ajoutent 24. Total : 156 GPU-heures, avant marge de capacité ». « Une réserve de 20 % porterait l'enveloppe de planification à 187,2 GPU-heures ».
- « Aucun tarif ni temps réel d'entraînement n'est supposé par ce calcul ».
- Avant chaque campagne, « un petit essai mesurerait mémoire, débit, longueur des séquences et coût d'évaluation ». Les facteurs les plus incertains seraient documentés.
- « La taille du modèle ne suffirait pas à estimer le budget : contexte, résolution des images, optimiseur et stratégie de parallélisme comptent également ».
- ATL-FINOPS fixerait « des plafonds par ER, équipe, client et mois ». Les alertes compareraient « dépense, progrès et volume utile ».
- « Une expérience serait arrêtée si son coût marginal dépasse le gain accessible ou si les erreurs restantes sont dues aux données ».
- « Une base de modèles interchangeable permettrait de renégocier l'hébergement sans reconstruire les contrats de tâches ».

**Chiffres, noms, définitions**

- 10 essais × 6 h × 2 GPU = 120 GPU-heures ; 4 évaluations × 3 h × 1 GPU = 12 ; 2 reprises × 6 h × 2 GPU = 24 ; total 156 GPU-heures ; +20 % = 187,2 GPU-heures. Ces valeurs sont recopiées telles quelles ; le rapport 156 × 1,2 = 187,2 est cohérent.
- Quatre niveaux de plafond : ER, équipe, client, mois.

**Décidé / proposé** : budget calculé par GPU-heures avec marge de 20 % ; petit essai préalable obligatoire.

**Ouvert** : aucun tarif réservé réel n'est connu (non vérifié) ; la marge de 20 % est un exemple, pas une règle validée.

**Engagement créé** : une expérience dont le coût marginal dépasse le gain s'arrête.

**À retenir** : coût par réponse acceptée ; exemple 156 GPU-heures (+20 % = 187,2) ; plafonds FINOPS et arrêt sur coût marginal.
