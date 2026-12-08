---
volume: 04
section: 8
section_titre: "Évaluer la qualité et les limites"
pages_source: [69, 70]
pages_internes: "10-11"
statut: proposition
theme: "mesures, calibration, objectifs et seuil de promotion"
---

# 08 — Évaluer la qualité et les limites

> Pages PDF 69 (fin) et 70 (début). Section annoncée page 10 au sommaire.

## PDF 69 (p. 10/18) — Séparation des rôles et mesures

**Ce que dit la page**

- Répartition proposée : « ATL-TRUST définirait le test final et ATL-ML travaillerait sur le développement ».
- Les résultats publiés incluent « taille des échantillons, intervalles d'incertitude, fréquence des cas et coût ».
- Interdiction de moyenne masquante : « Une moyenne globale ne masquerait pas l'échec d'un pays, d'une langue ou d'une catégorie commerciale importante ».
- Mesures pour la recherche et les réponses : « rappel des preuves pertinentes, précision des citations, taux d'affirmations non soutenues, exactitude des identités et respect du périmètre temporel ».
- Définition d'une citation valide : « à la fois accessible au demandeur, pertinente et réellement justificative ». « Le nombre de liens insérés ne serait pas une mesure de fiabilité ».

**Chiffres, noms, définitions** : quatre éléments de restitution ; cinq mesures de recherche ; trois conditions d'une citation valide.

**Décidé / proposé** : test final chez ATL-TRUST, développement chez ATL-ML.

**Ouvert** : aucun objectif chiffré n'apparaît encore sur cette page (il vient page 11).

**Engagement créé** : les résultats sont publiés avec taille d'échantillon, intervalle, fréquence et coût.

## PDF 70 (p. 11/18) — Rejeu, prévisions, objectifs, seuil, puis section 9

**Ce que dit la page**

- Rejeu : scénarios contenant « publications tardives, corrections rétroactives, fuseaux horaires et suppressions de source ». Le test demande deux réponses : « l'état tel qu'il était connu à l'époque et l'état révisé aujourd'hui » ; leur différence « devrait être expliquée sans confondre les deux ».
- Prévisions : les prédictions sont conservées « avant observation du résultat ». Scores adaptés à la tâche : « erreur absolue, score de Brier pour des événements binaires, qualité des quantiles ou des intervalles ».
- Calibration : elle mesure « l'accord entre probabilités annoncées et fréquences observées » ; les travaux de Guo et collègues montrent pourquoi elle doit être évaluée au-delà de l'exactitude de classification [10]. « Une calibration apprise sur un domaine ne serait pas supposée valable partout ».
- Explications : évaluées sur la « fidélité aux sources, calculs et hypothèses ». Les évaluations causales « appartiendraient à des expériences distinctes », avec « hypothèses d'identification et analyses de sensibilité ». Le système ne serait pas récompensé « pour une narration plus affirmative que les preuves disponibles ».
- Généralisation : tests sur « pays peu documentés, nouvelles catégories, changements de fournisseurs et entrées hors distribution ». Une abstention utile « préciserait l'inconnue et la prochaine vérification possible ». « Il faudrait mesurer conjointement couverture et taux d'erreur » : refuser presque toutes les demandes n'est pas un succès produit.
- Objectifs initiaux proposés : « 100 % des sorties de test avec versions et preuves traçables » ; « aucune fuite de client dans la suite dédiée » ; « aucune utilisation d'une preuve future dans les cas historiques contrôlés » ; « au moins 95 % de précision des citations sur le périmètre pilote ». Ces résultats seraient « accompagnés de tailles d'échantillon ». « Zéro incident observé ne prouverait pas un risque nul ».
- Seuil de promotion : gain minimal défini avant l'essai, « par exemple une baisse relative de 10 % du défaut ciblé sans régression supérieure à un point sur une capacité critique ». Ces nombres seraient ajustés « au métier et à la puissance statistique ».
- Même décision : « Latence au 95e percentile, disponibilité, taux de reprise humaine et coût par résultat accepté ».
- Section 9 commence en bas de page : agents avec « identité, mandat, mémoire, files de travail et accès isolés » ; « Une organisation initiale peut réunir plusieurs rôles chez un humain ; l'indépendance de l'évaluation et de la promotion doit néanmoins être préservée ».

**Chiffres et noms** : 100 %, 95 %, 10 %, un point de régression, 95e percentile ; score de Brier ; référence [10] Guo et collègues.

**Décidé / proposé** : quatre objectifs initiaux, un seuil de promotion à deux conditions, une décision de service incluant latence, disponibilité, reprise humaine et coût.

**Ouvert** : la puissance statistique n'est pas calculée (non vérifié) ; les tailles d'échantillon ne sont pas données.

**Engagement créé** : une calibration n'est pas présumée valable hors de son domaine ; aucune preuve future dans les cas historiques contrôlés.

**À retenir** : mesure par segment, quatre objectifs initiaux (100 %, 95 %), promotion sur gain de 10 % sans régression.
