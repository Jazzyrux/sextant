---
volume: "03"
pages_source: "44-59"
statut: proposition
theme: "actions déductibles du texte, dépendances, risques"
---

# Tâches du volume 03

Chaque case correspond à une action réellement déductible du texte. La colonne « Origine » donne la section et la page. La colonne « Dépend de » renvoie à l'identifiant d'une autre tâche, ou « — ». Le risque est celui de l'action, pas celui du projet.

## Section 1 — Mandat et périmètre (p. 44)

- [ ] **T01** Nommer un responsable humain pour chaque étude.
  Origine : §1, p. 44 · Dépend de : — · Risque : faible.
- [ ] **T02** Faire examiner toute conclusion décisive par une revue indépendante avant transmission.
  Origine : §1, p. 44 · Dépend de : T01 · Risque : moyen — une revue interne au producteur ne satisfait pas la règle.
- [ ] **T03** Inscrire le domaine d'usage autorisé sur chaque transmission.
  Origine : §1, p. 44 · Dépend de : — · Risque : faible.
- [ ] **T04** Tenir les données simulées et synthétiques dans des collections séparées, et exiger une étude distincte avant tout usage pour entraîner un modèle.
  Origine : §1, p. 44 · Dépend de : — · Risque : élevé — une donnée simulée prise pour une observation fausse la conclusion.

## Section 2 — Équipe permanente (p. 45-46)

- [ ] **T05** Nommer le responsable scientifique, un responsable d'étude par RB et les experts sectoriels requis.
  Origine : §2, p. 45 · Dépend de : T01 · Risque : moyen — sans expert, la réalité physique du cas n'est pas validée.
- [ ] **T06** Donner au red team le protocole, les données autorisées, les résultats et le périmètre, sans les notes de raisonnement de l'équipe.
  Origine : §2, p. 45 · Dépend de : T05 · Risque : moyen — un avis non indépendant donne une fausse confirmation.
- [ ] **T07** Exiger un avis sectoriel externe ou une seconde personne qualifiée quand l'auteur d'une étude conditionne une décision importante.
  Origine : §2, p. 46 · Dépend de : T02 · Risque : élevé — conflit d'intérêts sur une décision structurante.

## Section 3 — Choix de méthode (p. 46-47)

- [ ] **T08** Classer chaque question dans une famille de méthodes et déclarer la limite de cette famille.
  Origine : §3, p. 46 · Dépend de : T01 · Risque : faible.
- [ ] **T09** Conserver l'état exact du solveur, y compris « inconnu », et ne pas traiter une recherche interrompue comme une impossibilité.
  Origine : §3, p. 46 · Dépend de : T08 · Risque : moyen — une erreur d'état devient une conclusion fausse.
- [ ] **T10** Justifier le modèle le plus simple qui représente les mécanismes, et ne pas utiliser un modèle de langage comme oracle de probabilité.
  Origine : §3, p. 47 · Dépend de : T08 · Risque : moyen — complexité non validée et probabilités inventées.

## Section 4 — Parcours d'une étude (p. 47-48)

- [ ] **T11** Écrire le ResearchBrief : décision, options, population, horizon, conséquences d'une réponse erronée.
  Origine : §4, p. 47 · Dépend de : T08 · Risque : moyen — une question trop large ne produit aucune conclusion.
- [ ] **T12** Recenser les SourceCard et DatasetVersion avec ATL-DATA, avec droits, limites, dates et transformations, puis figer les jeux à la date de connaissance.
  Origine : §4, p. 47 · Dépend de : T11 · Risque : élevé — une donnée postérieure à la décision crée une fuite.
- [ ] **T13** Préenregistrer le protocole (hypothèse, critères, analyses, exclusions, valeurs manquantes, taille, arrêt) dans un registre horodaté.
  Origine : §4, p. 47 · Dépend de : T11, T12 · Risque : moyen — sans préenregistrement, l'analyse est choisie après les résultats.
- [ ] **T14** Réaliser un essai technique sur données synthétiques ou sous-ensemble explicitement exploratoire.
  Origine : §4, p. 47 · Dépend de : T13 · Risque : faible.
- [ ] **T15** Produire un ExperimentRun complet (versions, paramètres, graine, ressources, journaux, références) et conserver les essais abandonnés.
  Origine : §4, p. 47 · Dépend de : T14 · Risque : moyen — sans manifeste, l'étude n'est pas reproductible.
- [ ] **T16** Faire rejouer les indicateurs décisifs par ATL-LAB-REPRO, puis statuer : recevable, à corriger, indéterminé ou arrêté.
  Origine : §4, p. 47 · Dépend de : T15 · Risque : élevé — une divergence masquée invalide la livraison.
- [ ] **T17** Ouvrir un DecisionRecord, versionner toute modification de méthode et étiqueter « exploratoire » toute analyse ajoutée après les résultats.
  Origine : §4, p. 48 · Dépend de : T16 · Risque : moyen — une analyse tardive présentée comme prévue trompe le décideur.

## Section 5 — Fiche d'étude (p. 48-49)

- [ ] **T18** Adopter la fiche RB à douze champs et refuser un brief sans décision identifiable, indicateur interprétable et stratégie de données.
  Origine : §5, p. 48 · Dépend de : T11 · Risque : faible.
- [ ] **T19** Remplacer toute simulation à paramètres inventés par une étude de collecte lorsque les données manquent.
  Origine : §5, p. 48 · Dépend de : T12, T18 · Risque : élevé — des paramètres inventés produisent une réponse fausse.
- [ ] **T20** Documenter, pour une étude terrain, le recrutement, les questions, les non-réponses, les droits de conservation et les risques de sélection.
  Origine : §5, p. 49 · Dépend de : T19 · Risque : élevé — un entretien volontaire ne mesure pas un taux national.

## Section 6 — Provenance et fuites (p. 49)

- [ ] **T21** Conserver `event_time`, `valid_time` et `known_at` pour chaque donnée pertinente.
  Origine : §4, p. 47 (champs) et §6, p. 49 (distinction des dates) · Dépend de : T12 · Risque : élevé — une base corrigée après coup n'est pas admissible dans une prévision passée.
- [ ] **T22** Construire les partitions temporelles et spatiales, avec intervalle entre fenêtres et zone tampon justifiés avant l'analyse.
  Origine : §6, p. 49 · Dépend de : T21 · Risque : élevé — le choix de la partition d'après le résultat est interdit.
- [ ] **T23** Publier la carte des partitions et le contrôle des identités communes.
  Origine : §6, p. 49 · Dépend de : T22 · Risque : moyen — une partition non publiée n'est pas contrôlable.
- [ ] **T24** Geler le jeu de test et ne pas le réutiliser comme jeu de réglage.
  Origine : §6, p. 49 · Dépend de : T22 · Risque : moyen.

## Section 7 — Expérimentation et causalité (p. 49-50)

- [ ] **T25** Définir l'effet recherché, les acteurs concernés, l'alternative de comparaison et les variables de confusion.
  Origine : §7, p. 49 · Dépend de : T11 · Risque : moyen.
- [ ] **T26** Justifier l'identification causale avant de choisir un estimateur.
  Origine : §7, p. 49 · Dépend de : T25 · Risque : élevé — un estimateur sans identification ne mesure pas un effet.
- [ ] **T27** Fixer la stratégie de comparaisons multiples (correction confirmatoire ou contrôle du taux de fausses découvertes) et compter toutes les analyses par pays, segment et fenêtre.
  Origine : §7, p. 49-50 · Dépend de : T13 · Risque : élevé — la multiplicité fabrique des résultats.
- [ ] **T28** Calculer la taille d'échantillon (effet utile minimal, variabilité, unité d'affectation, dépendances) et prévoir une règle d'arrêt séquentielle.
  Origine : §7, p. 50 · Dépend de : T27 · Risque : moyen.

## Section 8 — Incertitude et calibration (p. 50)

- [ ] **T29** Documenter distributions, corrélations, bornes et leur justification pour chaque entrée incertaine.
  Origine : §8, p. 50 · Dépend de : T15 · Risque : élevé — des tirages indépendants sous-estiment les incidents communs.
- [ ] **T30** Remplacer toute probabilité sans distribution défendable par des scénarios bornés.
  Origine : §8, p. 50 · Dépend de : T29 · Risque : moyen — une probabilité décorative donne une fausse précision.
- [ ] **T31** Figer les prévisions probabilistes avant observation, publier le score de Brier contre une référence simple et les courbes de calibration.
  Origine : §8, p. 50 · Dépend de : T15 · Risque : moyen — le Brier ne mesure pas seulement la calibration.
- [ ] **T32** Inscrire une revue de non-stationnarité et enregistrer le niveau de diffusion des recommandations.
  Origine : §8, p. 50 · Dépend de : T17 · Risque : moyen — l'étude peut saturer l'offre qu'elle prévoit.

## Section 9 — Contrat de simulateur (p. 51)

- [ ] **T33** Écrire un contrat versionné par simulateur : question, résolutions, unités, entrées, sorties, paramètres, domaine, phénomènes hors modèle, contraintes invariantes et tolérances.
  Origine : §9, p. 51 · Dépend de : T15 · Risque : élevé — sans domaine déclaré, le simulateur est utilisé hors de sa validité.
- [ ] **T34** Tenir un manifeste par ER (versions, empreintes DV, paramètres, graines, matériel, durée, coût, statut).
  Origine : §9, p. 51 · Dépend de : T33 · Risque : moyen.
- [ ] **T35** Passer l'acceptation : cas limites, unités, comparaison à une solution simple, convergence et réplications, plus examen sectoriel des mécanismes.
  Origine : §9, p. 51 · Dépend de : T33, T34 · Risque : élevé — la vérification du code ne valide pas les mécanismes.
- [ ] **T36** Appliquer le cycle d'états du paquet (brouillon à transmissible, puis déprécié) sans le confondre avec l'autorisation de production.
  Origine : §9, p. 51 · Dépend de : T35 · Risque : moyen.

## Section 10 — Cas croisières (p. 51-52)

- [ ] **T37** Compléter le RB croisière avec équipages, postes d'embarquement, conditions d'utilisation, autonomie validée et ressources de quai.
  Origine : §10, p. 52 · Dépend de : T18 · Risque : élevé — une capacité théorique n'est pas une confirmation commerciale.
- [ ] **T38** Enchaîner optimisation déterministe, événements discrets et Monte Carlo corrélé, avec cas impossibles, ressources manquantes et état inconnu.
  Origine : §10, p. 52 · Dépend de : T37 · Risque : moyen.
- [ ] **T39** Fixer le critère « zéro violation de contrainte ferme » sur une suite indépendante et organiser la revue des cas d'échec avant tout pilote.
  Origine : §10, p. 52 · Dépend de : T38 · Risque : élevé — un pilote sans revue d'échec reproduit les défauts.

## Section 11 — Cas déploiement IA (p. 52-53)

- [ ] **T40** Faire annoter un échantillon autorisé par deux évaluateurs, conserver leur accord, garder conversations et identités liées dans une même partition et traiter l'autre entreprise comme un test de transfert séparé.
  Origine : §11, p. 52 · Dépend de : T12 · Risque : élevé — un fil réparti entre réglage et test fuit du contexte.
- [ ] **T41** Corriger les erreurs, réévaluer sur un nouveau lot et fixer la marge de non-infériorité avant l'étude.
  Origine : §11, p. 52-53 · Dépend de : T40 · Risque : élevé — un faible nombre de cas impose l'incertitude, pas l'équivalence.
- [ ] **T42** Livrer à ATL-ML les classes d'erreur, les droits d'usage et la provenance des annotations, sans transformer un résumé d'agent en vérité d'entraînement.
  Origine : §11, p. 53 · Dépend de : T17 · Risque : moyen.

## Section 12 — Cas port (p. 53-54)

- [ ] **T43** Inventorier les inconnues du port et faire définir le modèle électrique et ses hypothèses par un ingénieur qualifié.
  Origine : §12, p. 53 · Dépend de : T18 · Risque : élevé — une moyenne d'un autre port ne remplace pas une mesure locale.
- [ ] **T44** Livrer un plan d'instrumentation et des bornes de faisabilité, avec les mesures qui changeraient la décision et leur coût, si les données manquent.
  Origine : §12, p. 54 · Dépend de : T43 · Risque : moyen.
- [ ] **T45** Exiger des paramètres documentés, une validation sur cycles réservés et une revue sectorielle avant toute poursuite.
  Origine : §12, p. 54 · Dépend de : T44 · Risque : élevé.

## Section 13 — Cas portefeuille (p. 54-55)

- [ ] **T46** Écrire le RB portefeuille, conserver la filiation des clones, garder les offres sans vente et compter toutes les stratégies, variantes et générations essayées.
  Origine : §13, p. 54 · Dépend de : T11 · Risque : élevé — la sélection après coup biaise le portefeuille.
- [ ] **T47** Appliquer le walk-forward (réglage passé, gel, évaluation suivante), purger les fenêtres chevauchantes et réserver une période finale intacte.
  Origine : §13, p. 54 · Dépend de : T46 · Risque : élevé — une période finale réutilisée n'est plus un test.
- [ ] **T48** Inclure frais, écart achat-vente, glissement, financement, emprunt, latence et impact de marché lorsque les données le permettent, et documenter les dépendances communes.
  Origine : §13, p. 54-55 · Dépend de : T46 · Risque : moyen — une performance nette simulée n'est pas un revenu encaissé.
- [ ] **T49** Définir hors laboratoire un mandat distinct (enveloppe, limites, responsable, conditions d'arrêt) pour tout essai réel.
  Origine : §13, p. 55 · Dépend de : T48 · Risque : élevé — aucun ordre ni essai réel n'est exécuté par ce document.

## Section 14 — Cadence (p. 55)

- [ ] **T50** Répartir la capacité 60 / 25 / 15, réviser les proportions chaque mois, classer les briefs chaque semaine sur cinq dimensions et dater la prochaine revue de chaque étude.
  Origine : §14, p. 55 · Dépend de : T65 · Risque : moyen — une allocation décidée sans responsables nommés reste théorique.
- [ ] **T51** Traiter chaque déclencheur proactif par un RB, sans lancer enquête, achat de données ou expérience externe hors mandat.
  Origine : §14, p. 55 · Dépend de : T50 · Risque : moyen — une action externe hors mandat engage des tiers.

## Section 15 — Backlog (p. 56)

- [ ] **T52** Livrer les trois P0 pendant la phase 0-30 jours : registre RB/ER/DR, politique des données observées et simulées, protocole de gel temporel.
  Origine : §15, p. 56 et §18, p. 58 · Dépend de : T12, T17, T21 · Risque : élevé — un P1 sans ces fondations produit des études non traçables.
- [ ] **T53** Lancer les trois P1 (croisière, qualité du suivi IA, catalogue de méthodes) avec un agent nommé et un responsable humain par livrable.
  Origine : §15, p. 56 · Dépend de : T52 · Risque : moyen.
- [ ] **T54** Cadrer les deux P2 (électrification portuaire, réplication géographique) après les P1.
  Origine : §15, p. 56 · Dépend de : T53 · Risque : moyen.

## Section 16 — Qualité (p. 56-57)

- [ ] **T55** Instrumenter les huit mesures (traçabilité, fuite, reproduction, contraintes, précision, couverture, qualité IA, budget) et publier incertitude et largeur d'intervalle.
  Origine : §16, p. 56-57 · Dépend de : T52 · Risque : moyen — une couverture sans largeur d'intervalle ne renseigne pas le décideur.
- [ ] **T56** Garder visibles les performances par pays, saison et type de client, et maintenir le statut « données insuffisantes » quand l'échantillon ne permet pas de conclure.
  Origine : §16, p. 57 · Dépend de : T55 · Risque : moyen.

## Section 17 — Budget (p. 57-58)

- [ ] **T57** Décomposer chaque budget en préparation, collecte, calcul, revue et conservation, et suivre les unités de charge listées.
  Origine : §17, p. 57 · Dépend de : T11 · Risque : faible.
- [ ] **T58** Mesurer la charge par un essai réduit avant toute campagne intensive ; ne pas déduire une durée de la somme des heures CPU.
  Origine : §17, p. 57 · Dépend de : T57 · Risque : moyen — une extrapolation sans parallélisme fausse le délai.
- [ ] **T59** Réévaluer à 80 % du budget et décider explicitement : réduire le périmètre, demander une enveloppe ou arrêter.
  Origine : §17, p. 58 · Dépend de : T57 · Risque : moyen.

## Section 18 — Progression (p. 58)

- [ ] **T60** P0, 0-30 jours : auditer les interfaces Starnet, nommer les responsables, adopter les fiches, produire un dossier reproductible sur données fictives, avec revue indépendante et données séparées.
  Origine : §18, p. 58 · Dépend de : T05, T18, T52 · Risque : élevé — sans séparation des données, la phase suivante part sur une base fausse.
- [ ] **T61** P1, 31-90 jours : mener une seule étude principale dans le premier pays, avec données autorisées, référence simple, protocole et limites.
  Origine : §18, p. 58 · Dépend de : T60 · Risque : élevé — une équipe réduite qui disperse ses efforts ne conclut rien.
- [ ] **T62** P2, 3-6 mois : répliquer les études utiles vers trois à cinq pays en examinant comparabilité, langue, mécanismes et incertitudes.
  Origine : §18, p. 58 · Dépend de : T61 · Risque : élevé — cinq études superficielles ne valent pas une réplication solide.

## Section 19 — Interfaces et arrêt (p. 58-59)

- [ ] **T63** Documenter chaque arrêt avec ce que l'étude a appris et la condition précise qui permettrait de la reprendre.
  Origine : §19, p. 58 · Dépend de : T16 · Risque : faible.
- [ ] **T64** Ne pas modifier les poids d'un modèle de production, ne pas publier de ReleaseBundle et ne pas déclencher un entraînement sur simple ingestion.
  Origine : §19, p. 58 · Dépend de : T17 · Risque : élevé — le laboratoire n'a pas l'autorité de mise en production.
- [ ] **T65** Trancher les premières décisions humaines : cas prioritaire, responsables scientifiques et sectoriels, revue indépendante, budgets et accès.
  Origine : §19, p. 58 · Dépend de : — · Risque : élevé — sans ces décisions, aucune phase ne peut démarrer.

## Contrôle

- Tâches : 65.
- Chaque tâche renvoie à une section et une page du volume.
- Aucune tâche n'est reprise d'un autre volume du dossier.
