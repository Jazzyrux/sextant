---
volume: 04
type: taches
taches: 126
statut: proposition
source: "pages PDF 60-77"
---

# Tâches — Volume 04

**126 tâches.** Une case par action réellement déductible d'une phrase du volume. Aucune action n'est ajoutée d'office ; aucune n'est tirée d'un autre volume.

- **Section** : section d'origine, avec la page.
- **Dépend de** : ce qui doit exister avant (`—` = aucune dépendance interne).
- **Risque** : `élevé` = engage la sûreté, les droits ou un engagement externe ; `moyen` = engage la qualité ou le coût ; `faible` = outillage ou documentation.

## Mandat et section 1 — Capacités vérifiables (p. 3-4)

- [ ] **T01** — Auditer l'infrastructure réelle de Starnet avant de raccorder un composant proposé. · p. 3 · dépend de : accès aux systèmes · risque : élevé (inconnue de départ)
- [ ] **T02** — Fixer, pour chacune des six capacités, le périmètre, les preuves et la mesure de qualité. · p. 3-4 · dépend de : — · risque : moyen
- [ ] **T03** — Rendre visible la couverture sur six axes : pays, langues, catégories d'entités, périodes, fréquence des observations, situations d'abstention. · p. 3 · dépend de : T02 · risque : moyen
- [ ] **T04** — Nommer les responsables humains identifiés des décisions de mise en production. · p. 3 · dépend de : — · risque : élevé (gouvernance)
- [ ] **T05** — Étiqueter chaque réponse selon les cinq natures : observation, déclaration d'un acteur, estimation, inférence, simulation. · p. 4 · dépend de : T02 · risque : moyen
- [ ] **T06** — Refuser qu'un score de confiance produit par un LLM soit traité comme une probabilité. · p. 4 · dépend de : T05 · risque : moyen
- [ ] **T07** — Spécifier chaque prévision par variable, horizon, unité, instant d'émission, intervalle et domaine de validité. · p. 4 · dépend de : T02 · risque : moyen

## Section 2 — Ensemble de modèles spécialisés (p. 4-6)

- [ ] **T08** — Tenir un graphe de connaissances où chaque affirmation porte source, période de validité, date de connaissance et droits. · p. 4 · dépend de : T01 · risque : élevé (socle de preuve)
- [ ] **T09** — Garder les contradictions consultables et l'historique des corrections pour l'audit. · p. 4 · dépend de : T08 · risque : moyen
- [ ] **T10** — Appliquer les droits du demandeur et la date de référence avant de sélectionner les éléments de recherche. · p. 4 · dépend de : T08, T25 · risque : élevé (fuite de droits)
- [ ] **T11** — Conserver les identifiants de preuve sur les passages proposés au modèle. · p. 4 · dépend de : T08 · risque : moyen
- [ ] **T12** — Établir les références simples de prévision : dernière valeur, moyenne saisonnière, régression adaptée. · p. 5 · dépend de : T31 · risque : faible
- [ ] **T13** — Vérifier les autorisations d'action hors du modèle, par des outils déterministes. · p. 5 · dépend de : T08 · risque : élevé (action non autorisée)
- [ ] **T14** — Implémenter le routeur qui choisit le composant le moins coûteux suffisant. · p. 5 · dépend de : T12, T41 · risque : moyen (coût et qualité)
- [ ] **T15** — Évaluer un encodeur sur les pays et capteurs pertinents avant adoption. · p. 5 · dépend de : T37 · risque : moyen
- [ ] **T16** — Enregistrer les conditions d'usage des composants séparément de celles des données brutes. · p. 5 · dépend de : T24 · risque : moyen
- [ ] **T17** — Comparer tout substitut de simulateur au simulateur et aux observations disponibles, en gardant l'origine des sorties. · p. 5-6 · dépend de : T08 · risque : moyen
- [ ] **T18** — Déclarer les changements de régime non représentés et les paramètres auxquels le résultat est sensible. · p. 6 · dépend de : T17 · risque : moyen

## Section 3 — Cinq rythmes de mise à jour (p. 6)

- [ ] **T19** — Contrôler schéma, source, droits, fraîcheur, doublons et anomalies à l'ingestion, et mettre les arrivées suspectes en quarantaine. · p. 6 · dépend de : T24 · risque : élevé (données contaminées)
- [ ] **T20** — Séparer l'invalidation des index du changement des poids du modèle de langage. · p. 6 · dépend de : T08 · risque : moyen
- [ ] **T21** — Journaliser et évaluer les changements de coefficients avant d'étendre l'apprentissage incrémental à un nouveau cas. · p. 6 · dépend de : T49 · risque : élevé (dérive silencieuse)
- [ ] **T22** — Exiger une preuve de lacune, un corpus autorisé, une cible mesurable et un budget complet avant tout préentraînement. · p. 6 · dépend de : T24, T41 · risque : élevé (investissement)
- [ ] **T23** — Exécuter des tests de rétention après toute adaptation de modèle. · p. 6 · dépend de : T48 · risque : élevé (perte de capacité)

## Section 4 — Données et droits (p. 6-7)

- [ ] **T24** — Établir une SourceCard par fournisseur, avec consultation, cache, affichage, enrichissement, redistribution, entraînement et usage commercial en champs distincts. · p. 6 · dépend de : — · risque : élevé (base juridique)
- [ ] **T25** — Conserver date et version des conditions applicables et déclencher une revue des versions dépendantes à chaque changement. · p. 7 · dépend de : T24 · risque : élevé
- [ ] **T26** — Produire une DatasetVersion listant SC et transformations d'origine, empreintes, politique de conservation et restrictions héritées. · p. 7 · dépend de : T24 · risque : moyen
- [ ] **T27** — Comptabiliser les données exclues avec leur motif. · p. 7 · dépend de : T26 · risque : faible
- [ ] **T28** — Étendre l'isolement client aux index, caches, journaux, évaluations et adaptateurs. · p. 7 · dépend de : T26 · risque : élevé (fuite entre clients)
- [ ] **T29** — Tenir une revue de confidentialité des réidentifications et informations indirectes avant tout transfert vers un jeu partagé. · p. 7 · dépend de : T28 · risque : élevé
- [ ] **T30** — Tenir un graphe de dépendances qui identifie documents, index, jeux, modèles et sorties touchés par un retrait de source. · p. 7 · dépend de : T08, T26 · risque : élevé

## Section 5 — Corpus fiable et temporellement correct (p. 7-8)

- [ ] **T31** — Normaliser unités, langues, fuseaux horaires et identifiants, en conservant le contenu original quand les droits le permettent. · p. 7 · dépend de : T26 · risque : moyen
- [ ] **T32** — Distinguer société, établissement, actif et personne dans la préparation. · p. 7 · dépend de : T31 · risque : moyen
- [ ] **T33** — Détecter les doublons exacts par empreinte et les quasi-doublons par similarité, et garder les groupes ensemble dans les séparations. · p. 7 · dépend de : T31 · risque : élevé (fuite train/test)
- [ ] **T34** — Imposer les deux temps event_time/valid_time et known_at sur les données historiques. · p. 7 · dépend de : T31 · risque : élevé (fuite temporelle)
- [ ] **T35** — Tester explicitement les deux dimensions temporelles, y compris après réimportation d'archives. · p. 7 · dépend de : T34 · risque : élevé
- [ ] **T36** — Prévoir une validation prospective après gel des composants pour toute preuve prédictive stricte, ou déclarer la limite. · p. 7-8 · dépend de : T34 · risque : moyen
- [ ] **T37** — Construire des partitions d'évaluation combinant temps, espace, entités et pays. · p. 8 · dépend de : T34 · risque : élevé
- [ ] **T38** — Exclure de l'adaptation les clients et organisations de l'évaluation de généralisation. · p. 8 · dépend de : T37, T28 · risque : élevé
- [ ] **T39** — Étiqueter les cinq natures (observation confirmée, annotation humaine, résultat opérationnel, estimation, production synthétique) et isoler contrefactuels et sorties d'autres modèles. · p. 8 · dépend de : T26 · risque : moyen
- [ ] **T40** — Appliquer les cinq mesures anti-empoisonnement : qualification des fournisseurs, anomalies, quarantaine, échantillonnage humain, séparation contenu/instructions. · p. 8 · dépend de : T19 · risque : élevé

## Section 6 — Références avant adaptation (p. 8-9)

- [ ] **T41** — Monter le premier benchmark à trois bras (recherche à règles, modèle à poids accessibles, service substituable), avec versions, prompts, outils, index et budgets figés. · p. 8 · dépend de : T26, T37 · risque : élevé (base de toutes les décisions)
- [ ] **T42** — Faire la revue de licence des modèles à poids accessibles : usages commerciaux, obligations de diffusion, compatibilité d'hébergement. · p. 8 · dépend de : T24 · risque : élevé
- [ ] **T43** — Attribuer chaque résultat à une version précise, jamais à un nom de famille de modèles. · p. 8 · dépend de : T41 · risque : faible
- [ ] **T44** — Ne franchir M0 (qualité de récupération, absence de fuite temporelle) qu'après démonstration sur données contrôlées. · p. 8 · dépend de : T35, T41 · risque : élevé
- [ ] **T45** — N'engager LoRA que si les erreurs restantes relèvent d'une compétence apprenable, jamais pour compenser une source manquante ou un moteur défaillant. · p. 9 · dépend de : T44 · risque : moyen (coût inutile)
- [ ] **T46** — À M4, comparer préentraînement complémentaire et entraînement depuis zéro à l'adaptation, avec estimation de la totalité des expériences. · p. 9 · dépend de : T45 · risque : élevé (investissement)

## Section 7 — Dossier d'entraînement supervisé (p. 9-10)

- [ ] **T47** — Exiger un ResearchBrief du laboratoire ou une demande produit documentée pour ouvrir une campagne. · p. 9 · dépend de : — · risque : faible
- [ ] **T48** — Constituer le dossier : DV figée, instructions d'annotation, accords entre annotateurs, jeu de développement, test indépendant, ensemble de rétention. · p. 9 · dépend de : T26, T39 · risque : moyen
- [ ] **T49** — Enregistrer chaque ExperimentRun : code, environnement, hyperparamètres, graines, matériel, durées, consommation, résultats. · p. 9 · dépend de : T48 · risque : moyen
- [ ] **T50** — Produire un manifeste qui rend la préparation reproductible. · p. 9 · dépend de : T48 · risque : moyen
- [ ] **T51** — Vérifier la compatibilité du format de conversation et du gabarit avant adaptation. · p. 9 · dépend de : T48 · risque : moyen
- [ ] **T52** — Rejeter un dossier sur les sept motifs : preuve postérieure, droits absents, données d'un autre client, entité contaminante, déclaration devenue fait, causalité non démontrée, citation non justificative. · p. 10 · dépend de : T48 · risque : élevé
- [ ] **T53** — Faire contrôler les cas sensibles par deux évaluateurs, avec arbitrage des désaccords. · p. 10 · dépend de : T48 · risque : moyen
- [ ] **T54** — Tenir l'échantillon de test hors des outils d'annotation générative et des prompts d'entraînement. · p. 10 · dépend de : T48 · risque : élevé
- [ ] **T55** — Garder identifiés les exemples synthétiques acceptés pour mesurer leur effet séparément. · p. 10 · dépend de : T39 · risque : moyen

## Section 8 — Évaluation de la qualité et des limites (p. 10-11)

- [ ] **T56** — Séparer le test final (ATL-TRUST) du travail de développement (ATL-ML). · p. 10 · dépend de : T66 · risque : élevé (indépendance)
- [ ] **T57** — Publier avec chaque résultat la taille d'échantillon, l'intervalle d'incertitude, la fréquence des cas et le coût. · p. 10 · dépend de : T49 · risque : faible
- [ ] **T58** — Mesurer par pays, par langue et par catégorie commerciale importante, jamais en moyenne globale seule. · p. 10 · dépend de : T37 · risque : moyen
- [ ] **T59** — Mesurer rappel des preuves, précision des citations, taux d'affirmations non soutenues, exactitude des identités, respect du périmètre temporel. · p. 10 · dépend de : T11 · risque : moyen
- [ ] **T60** — Exiger au rejeu deux réponses : l'état connu à l'époque et l'état révisé aujourd'hui, avec leur différence expliquée. · p. 11 · dépend de : T34 · risque : élevé
- [ ] **T61** — Conserver les prédictions avant l'observation du résultat. · p. 11 · dépend de : T12 · risque : moyen
- [ ] **T62** — Évaluer la calibration au-delà de l'exactitude, avec un score adapté à la tâche (erreur absolue, Brier, quantiles, intervalles). · p. 11 · dépend de : T61 · risque : moyen
- [ ] **T63** — Mesurer ensemble couverture et taux d'erreur, pour qu'une abstention massive ne passe pas pour un succès. · p. 11 · dépend de : T03 · risque : moyen
- [ ] **T64** — Tenir les quatre objectifs initiaux : 100 % des sorties de test traçables, aucune fuite de client, aucune preuve future dans les cas historiques, au moins 95 % de précision des citations sur le pilote. · p. 11 · dépend de : T56 · risque : élevé
- [ ] **T65** — Définir avant l'essai le gain minimal de promotion, par exemple 10 % de baisse du défaut sans régression supérieure à un point. · p. 11 · dépend de : T56 · risque : moyen

## Section 9 — Équipes permanentes (p. 11-12)

- [ ] **T66** — Doter chaque équipe d'identité, mandat, mémoire, files de travail et accès isolés, avec exécutions éphémères. · p. 11 · dépend de : T01 · risque : moyen
- [ ] **T67** — Nommer le responsable humain attendu des treize équipes du tableau. · p. 12 · dépend de : T66 · risque : élevé (accountability)
- [ ] **T68** — Empêcher l'orchestrateur ATL-ML de déclarer ses propres résultats validés. · p. 12 · dépend de : T56 · risque : élevé

## Section 10 — Interfaces et livrables (p. 12-13)

- [ ] **T69** — Imposer la chaîne SC → DV → ER → MC → REL pour tout objet du programme. · p. 12 · dépend de : T24, T26, T49 · risque : moyen
- [ ] **T70** — Porter sur chaque objet les onze champs communs : project_id, owner_agent_id, version, statut, preuves, droits, pays, langue, dates, coût, prochaine revue. · p. 12 · dépend de : T69 · risque : moyen
- [ ] **T71** — Relier chaque MC à son modèle de base, ses DV, ses ER et son rapport d'évaluation ; inclure dans la REL code, prompt, outils, schémas, index et configuration. · p. 12 · dépend de : T69 · risque : moyen
- [ ] **T72** — Appliquer les quatre critères d'acceptation : aucun DV sans manifeste, aucun ER sans configuration reproductible, aucun MC sans comparaison à une référence, aucune REL sans droits, test indépendant et restauration. · p. 13 · dépend de : T50, T56 · risque : élevé
- [ ] **T73** — Mettre en quarantaine tout objet à interface invalide, avec un motif exploitable par l'équipe d'origine. · p. 13 · dépend de : T72 · risque : faible
- [ ] **T74** — Relier chaque observation d'exploitation à une mission, une cellule, une date et une méthode de mesure. · p. 13 · dépend de : T69 · risque : moyen
- [ ] **T75** — Lors du clonage d'une cellule, copier procédures et composants approuvés sans copier données privées ni adaptateurs entraînés sur elles. · p. 13 · dépend de : T28 · risque : élevé
- [ ] **T76** — Geler les résultats des tests avant de sélectionner les activités à développer. · p. 13 · dépend de : T74 · risque : moyen

## Section 11 — Promotion et incidents (p. 13-14)

- [ ] **T77** — Tenir un registre champion/challenger avec versions, liens de filiation, métriques et décisions. · p. 13 · dépend de : T69 · risque : moyen
- [ ] **T78** — Faire passer tout challenger en mode observation, sans piloter les décisions des utilisateurs. · p. 13 · dépend de : T77, T72 · risque : élevé
- [ ] **T79** — Limiter le canari à une fraction du trafic (par exemple 5 %) dans le seul périmètre testé, et conditionner la montée au volume et à des critères préétablis. · p. 13 · dépend de : T78 · risque : élevé
- [ ] **T80** — Construire le paquet de retour arrière : modèle, adaptateur, routeur, prompts, index compatible, schémas. · p. 14 · dépend de : T69 · risque : élevé
- [ ] **T81** — Classer chaque incident dans les neuf classes et corriger d'abord la cause. · p. 14 · dépend de : T80 · risque : moyen
- [ ] **T82** — Alimenter un jeu de régression avec les corrections validées, après contrôle des droits, sans entrée automatique dans l'entraînement. · p. 14 · dépend de : T25 · risque : moyen
- [ ] **T83** — Écrire une post-analyse : étendue, cause, remède, versions touchées, mesure de non-récurrence. · p. 14 · dépend de : T81 · risque : faible
- [ ] **T84** — Conserver les candidats refusés pour ne pas répéter des expériences déjà infirmées. · p. 14 · dépend de : T49 · risque : faible

## Section 12 — Cadences et proactivité (p. 14)

- [ ] **T85** — Surveiller en continu schémas, fraîcheur, erreurs, quotas, disponibilité des sources et incidents de sécurité. · p. 14 · dépend de : T19 · risque : moyen
- [ ] **T86** — Regrouper les alertes par cause pour éviter les missions identiques en double. · p. 14 · dépend de : T85 · risque : faible
- [ ] **T87** — Tenir les trois revues : quotidienne (exemples difficiles, échecs de recherche, corrections), hebdomadaire (qualité par segment, coût par tâche, candidats), mensuelle (entraînements, retraits, écarts de couverture). · p. 14 · dépend de : T85 · risque : moyen
- [ ] **T88** — Ne déclencher un entraînement que sur besoin mesuré, labels qualifiés suffisants et budget disponible. · p. 14 · dépend de : T48, T97 · risque : moyen
- [ ] **T89** — Interrompre les boucles sans progrès après le nombre d'essais défini dans l'ER. · p. 14 · dépend de : T49 · risque : faible

## Section 13 — Budget par unités mesurables (p. 14-15)

- [ ] **T90** — Séparer le coût en ingestion, stockage, recherche, calcul spécialisé, inférence, intervention humaine. · p. 14 · dépend de : — · risque : moyen
- [ ] **T91** — Rapporter le coût à la réponse acceptée ou à la mission achevée, reprises et erreurs comprises. · p. 14 · dépend de : T90 · risque : moyen
- [ ] **T92** — Appliquer la formule de service : missions × tokens entrants et sortants aux tarifs effectifs, plus outils, calcul, stockage et temps humain. · p. 14 · dépend de : T90 · risque : moyen
- [ ] **T93** — Pour un modèle hébergé, mesurer temps GPU, utilisation, lots, débit et disponibilité réservée. · p. 14 · dépend de : T90 · risque : faible
- [ ] **T94** — Comparer les options à qualité minimale et charge égales. · p. 14 · dépend de : T41 · risque : moyen
- [ ] **T95** — Budgéter les entraînements en GPU-heures : tarif réservé, préparation, annotations, stockage, évaluations, essais ratés, personnel, puis réserve de capacité. · p. 15 · dépend de : T49 · risque : moyen
- [ ] **T96** — Faire un petit essai avant chaque campagne : mémoire, débit, longueur des séquences, coût d'évaluation. · p. 15 · dépend de : T48 · risque : faible
- [ ] **T97** — Fixer des plafonds par ER, par équipe, par client et par mois, avec alertes sur dépense, progrès et volume utile. · p. 15 · dépend de : T91 · risque : élevé (dérive de coût)
- [ ] **T98** — Arrêter une expérience dont le coût marginal dépasse le gain accessible ou dont les erreurs restantes viennent des données. · p. 15 · dépend de : T97 · risque : moyen
- [ ] **T99** — Garder une base de modèles interchangeable pour renégocier l'hébergement sans reconstruire les contrats de tâches. · p. 15 · dépend de : T69 · risque : moyen

## Section 14 — Backlog et trajectoire (p. 15-16)

- [ ] **T100** — Livrer les trois P0 : inventaire des droits et sources pilotes, benchmark M0 avec jeux historiques, contrats SC/DV/ER/MC/REL. · p. 15 · dépend de : T24, T41, T69 · risque : élevé (préalables)
- [ ] **T101** — Livrer les P1 : graphe et RAG temporel du premier domaine, registre et retour arrière, références de prévision. · p. 15 · dépend de : T100, T80 · risque : élevé
- [ ] **T102** — Livrer les P2 : premier adaptateur supervisé, extension pays et langues avec mesures de transfert et d'abstention. · p. 15 · dépend de : T101, T45 · risque : élevé
- [ ] **T103** — Livrer P3 (recherche multimodale) puis P4 (dossier de modèle fondation spécialisé). · p. 15 · dépend de : T102, T46 · risque : élevé
- [ ] **T104** — Atteindre le jalon 30 jours : domaine choisi, inventaire d'accès réel, conventions temporelles, corpus pilote autorisé, benchmark M0. · p. 16 · dépend de : T100 · risque : élevé
- [ ] **T105** — Atteindre le jalon 90 jours : service pilote, registre, chaîne d'évaluation indépendante, exercice de restauration réussi. · p. 16 · dépend de : T104, T77 · risque : élevé
- [ ] **T106** — Atteindre le jalon 180 jours, conditionnel : domaine expert stabilisé, plusieurs pays si les sources le permettent, première comparaison multimodale, mesures de coût et d'utilité. · p. 16 · dépend de : T105 · risque : élevé
- [ ] **T107** — Étendre les pays avec leurs propres sources, annotations et tests, sans se limiter à traduire l'interface. · p. 16 · dépend de : T102 · risque : élevé (fausse couverture)

## Section 15 — Fiches opérationnelles (p. 16-17)

- [ ] **T108** — Établir la fiche DV : identité, collecte, droits par usage, temps double, partitions, qualité, exploitation. · p. 16 · dépend de : T26 · risque : moyen
- [ ] **T109** — Établir la fiche MC : tâche, base, licence, adaptateur, DV, ER, limites, résultats, décision de promotion. · p. 16 · dépend de : T69 · risque : moyen
- [ ] **T110** — Établir la fiche ER : question, hypothèse, métriques, référence, budget, durée maximale, condition d'arrêt, artefacts. · p. 17 · dépend de : T49 · risque : moyen
- [ ] **T111** — Établir la fiche REL : versions compatibles, périmètre, quotas, métriques surveillées, canari, astreinte, restauration. · p. 17 · dépend de : T80 · risque : élevé
- [ ] **T112** — Renseigner les champs inconnus comme inconnus et les associer à une action. · p. 16 · dépend de : T108 · risque : faible

## Section 16 — Risques d'arrêt ou de révision (p. 17)

- [ ] **T113** — Suspendre données et versions sur rupture des droits d'usage, jusqu'à clarification. · p. 17 · dépend de : T25 · risque : élevé
- [ ] **T114** — Arrêter le périmètre affecté sur fuite entre clients et lancer l'analyse de propagation. · p. 17 · dépend de : T28 · risque : élevé
- [ ] **T115** — Invalider un résultat de benchmark sur fuite temporelle et refaire la séparation des données avant toute conclusion de progrès. · p. 17 · dépend de : T35, T37 · risque : élevé
- [ ] **T116** — Remplacer une prévision décalibrée ou hors distribution par une référence simple ou une réponse sans probabilité. · p. 17 · dépend de : T62 · risque : moyen
- [ ] **T117** — Ne jamais remplacer une source inaccessible par un souvenir du modèle. · p. 17 · dépend de : T08 · risque : élevé
- [ ] **T118** — Suspendre les entraînements en cas de hausse durable du coût sans amélioration des résultats. · p. 17 · dépend de : T97 · risque : moyen
- [ ] **T119** — Ne jamais présenter une auto-relecture comme une validation indépendante. · p. 17 · dépend de : T56 · risque : élevé
- [ ] **T120** — Afficher la couverture dans le cockpit et financer les annotations manquantes, ou limiter explicitement la promesse. · p. 17 · dépend de : T03 · risque : élevé (promesse produit)
- [ ] **T121** — Tenir un registre de décisions DR pour arbitrer arrêts et révisions. · p. 17 · dépend de : T04 · risque : moyen

## Section 17 — Décisions de lancement (p. 17-18)

- [ ] **T122** — Trancher les cinq décisions prioritaires : premier domaine, premier pays, tâches à erreur acceptable, sources réellement accessibles, responsable de l'évaluation indépendante. · p. 17 · dépend de : T01, T24 · risque : élevé (bloque P0)
- [ ] **T123** — Trancher le second lot : isolement des clients, politique de réutilisation des retours, capacité de calcul, budgets d'annotation. · p. 17 · dépend de : T122 · risque : élevé
- [ ] **T124** — Laisser ouverts, jusqu'aux premières mesures, le fournisseur de modèle, l'outil de registre et le stockage. · p. 17 · dépend de : T122 · risque : faible
- [ ] **T125** — Fixer tôt les contrats de tâches, identifiants, versions, droits et preuves, car ils conditionnent la comparaison et le remplacement des composants. · p. 17 · dépend de : — · risque : élevé
- [ ] **T126** — Figer par version les documentations évolutives citées, au moment de l'implémentation. · p. 18 · dépend de : — · risque : faible

## Contrôle

- Tâches : 126 lignes `- [ ]`, numérotées T01 à T126 sans trou.
- Répartition : S1 7, S2 11, S3 5, S4 7, S5 10, S6 6, S7 9, S8 10, S9 3, S10 8, S11 8, S12 5, S13 10, S14 8, S15 5, S16 9, S17 5.
- Aucune tâche n'est datée ni chiffrée au-delà de ce que le volume écrit : le volume ne fixe ni budget, ni effectif, ni date d'exécution.
