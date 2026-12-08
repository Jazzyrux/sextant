---
volume: "05"
pages_source: "80-97"
statut: proposition
theme: "actions déductibles du texte, dépendances, risques"
---

# Tâches du volume 05

Chaque case correspond à une action réellement déductible du texte. La colonne « Origine » donne la section et la page. La colonne « Dépend de » renvoie à l'identifiant d'une autre tâche, ou « — ». Le risque est celui de l'action, pas celui du projet.

## Section 1 — Les six volumes et leur rôle (p. 80-81)

- [ ] **T01** Fixer le périmètre de consolidation des 200 M USD : même exercice, activités incluses, partenaires exclus par défaut.
  Origine : ouverture, p. 80 · Dépend de : — · Risque : élevé — un périmètre flou transforme un volume d'écosystème en chiffre d'affaires du groupe.
- [ ] **T02** Tenir le registre des documents, versions et décisions avec propriétaire, raison, parties affectées et date de réexamen.
  Origine : §1, p. 81 · Dépend de : — · Risque : moyen — sans registre, deux versions concurrentes deviennent des instructions contradictoires.
- [ ] **T03** Vérifier qu'une nouvelle version de modèle ne crée pas de promesse commerciale et qu'une nouvelle offre ne crée pas de droit sur de nouvelles données.
  Origine : §1, p. 81 · Dépend de : T02 · Risque : élevé — une promesse ou un droit implicite engage l'organisation sans décision.

## Section 2 — Intégration dans une instance Starnet réelle (p. 81-82)

- [ ] **T04** Inventorier orchestrateur, registre d'agents, mémoire, secrets, planification, files, observabilité, facturation et interfaces externes ; classer chaque service en testé, annoncé non vérifié ou à créer.
  Origine : §2, p. 81 · Dépend de : — · Risque : élevé — un service supposé inexistant bloque tout le programme.
- [ ] **T05** Remplir le tableau de correspondance besoin → intégration → test → données accessibles → coût.
  Origine : §2, p. 81 · Dépend de : T04 · Risque : moyen — une intégration sans test ni coût n'est pas pilotable.
- [ ] **T06** Vérifier séparément les permissions, conteneurs et accès réels d'OpenClaw, sans confondre espace de travail et bac à sable.
  Origine : §2, p. 81 · Dépend de : T04 · Risque : élevé — un espace de travail pris pour une isolation expose des données.
- [ ] **T07** Exécuter le pilote dans un espace dédié : identité, mandat de lecture, objet de test transmis à une deuxième équipe, trace de coût et de provenance.
  Origine : §2, p. 82 · Dépend de : T05 · Risque : moyen — sans trace, la circulation d'une mission n'est pas démontrée.
- [ ] **T08** Ajouter une action réversible puis une reprise après interruption ; ne publier en production qu'après démonstration du routage, des permissions, de la persistance et du retrait d'accès.
  Origine : §2, p. 82 · Dépend de : T07 · Risque : élevé — une mise en production sans retrait d'accès testé laisse un droit ouvert.

## Section 3 — Deux moteurs économiques (p. 82-83)

- [ ] **T09** Séparer les comptes, objectifs et droits de la plateforme et du réseau d'exploitation, tout en autorisant des services partagés.
  Origine : §3, p. 82 · Dépend de : T01 · Risque : élevé — la confusion des droits fait porter au produit les risques des activités.
- [ ] **T10** Donner à une cellule commerciale l'accès aux produits de données autorisés, sans les accès ni l'autorité de validation des équipes pays.
  Origine : §3, p. 83 · Dépend de : T09 · Risque : moyen — un accès hérité contourne la validation locale.
- [ ] **T11** Éliminer les revenus internes de la consolidation et ne pas les présenter comme des ventes externes.
  Origine : §3, p. 83 · Dépend de : T01 · Risque : élevé — un revenu interne compté deux fois gonfle artificiellement l'objectif.

## Section 4 — Agents permanents et mandats (p. 83-84)

- [ ] **T12** Écrire pour chaque agent permanent : identifiant stable, mission, responsable, espace de mémoire, accès et critères de réussite.
  Origine : §4, p. 83 · Dépend de : T09 · Risque : moyen — un agent sans responsable n'a pas d'autorité identifiable.
- [ ] **T13** Définir pour chaque mandat les ressources, le périmètre, les plafonds, la durée, les conditions d'arrêt et les actes à décision distincte, sur les cinq niveaux proposés.
  Origine : §4, p. 83 · Dépend de : T12 · Risque : élevé — un mandat sans plafond autorise une dépense illimitée.
- [ ] **T14** Refuser toute extension de mandat provenant d'un texte Internet, d'un document client ou d'un message entre agents.
  Origine : §4, p. 83 · Dépend de : T13 · Risque : élevé — une instruction externe détourne l'autorité du mandat.
- [ ] **T15** Suivre les actions longues comme des processus durables et réconcilier un résultat externe inconnu avant toute relance.
  Origine : §4, p. 84 · Dépend de : T13 · Risque : élevé — une relance aveugle crée un engagement non voulu.

## Section 5 — Objets qui relient les équipes (p. 84)

- [ ] **T16** Adopter les huit familles d'objets avec propriétaire, statut, références de preuve, périmètre de droits et lien vers la prochaine action.
  Origine : §5, p. 84 · Dépend de : T02 · Risque : moyen — un objet sans propriétaire ni droits ne circule pas de façon contrôlable.
- [ ] **T17** Transmettre des références et des droits adaptés plutôt que les documents sensibles, et dédupliquer les événements par identifiant, version et date de connaissance.
  Origine : §5, p. 84 · Dépend de : T16 · Risque : élevé — un ancien état traité comme une nouveauté fausse la décision.

## Section 6 — Équipes commerciales (p. 85)

- [ ] **T18** Instituer les douze agents ATL-GTM avec leur mandat et leur indicateur, sous responsabilité humaine pour les contrats, les comptes importants et la comptabilité.
  Origine : §6, p. 85 · Dépend de : T12 · Risque : moyen — un agent commercial sans responsable humain engage l'organisation.
- [ ] **T19** Soumettre toute promesse publique à CLAIMS et tenir un catalogue des capacités réellement disponibles, distinct de la feuille de route.
  Origine : §6, p. 85 · Dépend de : T18 · Risque : élevé — une promesse non étayée crée un risque contractuel et de réputation.
- [ ] **T20** Conserver pour chaque campagne l'audience autorisée, le message, le canal, le budget, la mesure d'attribution et la règle d'arrêt ; n'activer aucun envoi sans décision.
  Origine : §6, p. 85 · Dépend de : T19 · Risque : moyen — une campagne sans règle d'arrêt continue après la preuve d'échec.

## Section 7 — Offres à tester (p. 86)

- [ ] **T21** Lancer d'abord une seule offre limitée ; n'étendre le catalogue que lorsque livraison, support et mesure du coût sont reproductibles.
  Origine : §7, p. 86 · Dépend de : T18 · Risque : élevé — quatre offres lancées ensemble dégradent la qualité et le support.
- [ ] **T22** Définir le périmètre Business et mesurer les dépassements d'utilisateurs, connecteurs, données et calcul.
  Origine : §7, p. 86 · Dépend de : T21 · Risque : moyen — un dépassement non mesuré détruit la marge de l'offre.
- [ ] **T23** Faire correspondre les obligations de service Enterprise à une infrastructure et une équipe financées, et séparer les travaux ponctuels des revenus récurrents.
  Origine : §7, p. 86 · Dépend de : T21 · Risque : élevé — une obligation de service non financée devient une perte contractuelle.
- [ ] **T24** Inscrire les quotas et la mesure de consommation au contrat API ; refuser revente, export ou entraînement sur la seule visibilité d'une donnée.
  Origine : §7, p. 86 · Dépend de : T21 · Risque : élevé — un droit d'usage implicite autorise un usage non prévu.
- [ ] **T25** Exclure du calcul des frais additionnels les prestations déjà incluses dans un abonnement, et préciser le résultat contrôlable des missions.
  Origine : §7, p. 86 · Dépend de : T21 · Risque : moyen — une double facturation ou une promesse floue déclenche un litige.

## Section 8 — Commercialisation et évolution du produit (p. 86-87)

- [ ] **T26** Documenter chaque demande commerciale dans un dossier Opportunity : problème, clients, preuves, alternatives, disposition à payer testée, coût de livraison estimé.
  Origine : §8, p. 86 · Dépend de : T16 · Risque : moyen — une demande sans preuve devient un investissement non justifié.
- [ ] **T27** Évaluer les demandes selon l'utilité transversale, la faisabilité, la qualité des données, les droits, le coût de maintenance et la valeur d'apprentissage.
  Origine : §8, p. 87 · Dépend de : T26 · Risque : moyen — une fonctionnalité de gros client peut déséquilibrer la plateforme.
- [ ] **T28** Appliquer la répartition 60/25/15 de la capacité de développement et enregistrer toute modification par décision.
  Origine : §8, p. 87 · Dépend de : T27 · Risque : moyen — une répartition implicite favorise la demande au détriment de la fiabilité.
- [ ] **T29** Réexaminer chaque trimestre la vision, les couches, les modèles et les marchés, et enregistrer les suppressions ou sorties.
  Origine : §8, p. 87 · Dépend de : T02 · Risque : faible.

## Section 9 — Trajectoire vers 100 millions USD (p. 87-88)

- [ ] **T30** Construire le scénario central avec les quatre flux et les règles de comptage : équivalents année pleine, prix nets, achats supplémentaires seuls, missions non facturées deux fois.
  Origine : §9, p. 87 · Dépend de : T25 · Risque : élevé — une addition de lignes non exclusives gonfle le chiffre d'affaires.
- [ ] **T31** Mesurer les paramètres du modèle avant d'investir dans une distribution internationale et une capacité de support supérieure au pilote.
  Origine : §9, p. 88 · Dépend de : T30 · Risque : élevé — un investissement précoce fige des hypothèses non testées.

## Section 10 — Chiffre d'affaires et autres mesures (p. 88)

- [ ] **T32** Distinguer au tableau de bord le chiffre d'affaires reconnu, l'ARR, les commandes signées, les encaissements, le volume de transactions et le résultat.
  Origine : §10, p. 88 · Dépend de : T30 · Risque : élevé — une commande de fin d'année présentée comme revenu réalisé trompe le pilotage.
- [ ] **T33** Faire définir la reconnaissance du chiffre d'affaires par un professionnel comptable compétent, selon IFRS 15 et l'analyse principal ou agent.
  Origine : §10, p. 88 · Dépend de : T32 · Risque : élevé — un traitement comptable improvisé fausse les comptes et la consolidation.
- [ ] **T34** Tenir par contrat l'identité du client, les obligations, le prix, le calendrier de service et les liens vers factures, avoirs et paiements ; marquer les éléments internes au groupe.
  Origine : §10, p. 88 · Dépend de : T32 · Risque : moyen — un contrat sans pièces rattachées n'est pas auditable.

## Section 11 — Trois scénarios (p. 88-89)

- [ ] **T35** Calculer les scénarios limité, central et expansion forte, suivre les variables sensibles et ne leur attribuer aucune probabilité.
  Origine : §11, p. 88-89 · Dépend de : T30 · Risque : moyen — un scénario présenté comme prévision oriente à tort les investissements.

## Section 12 — Acquisition et rétention par cohortes (p. 89)

- [ ] **T36** Mesurer par cohorte les dépenses d'acquisition, le délai jusqu'au premier usage utile, les revenus, les avoirs, les coûts de livraison et les renouvellements.
  Origine : §12, p. 89 · Dépend de : T32 · Risque : moyen — une moyenne globale masque une cohorte non rentable.
- [ ] **T37** Calculer chaque mois le parc initial, les activations, les départs, les périodes facturées et les avoirs, puis résoudre l'écart entre 12 000 et 13 500 équivalents année pleine.
  Origine : §12, p. 89 · Dépend de : T36 · Risque : élevé — un funnel non rapproché du calendrier produit une prévision de revenu fausse.
- [ ] **T38** Attribuer chaque canal séparément, compter un contact multi-canal comme un seul compte et analyser les causes de départ.
  Origine : §12, p. 89 · Dépend de : T36 · Risque : moyen — une double attribution gonfle le coût ou le crédit d'un canal.

## Section 13 — Coûts à couvrir (p. 90-91)

- [ ] **T39** Suivre les quatre plafonds de coût direct : 90 USD par compte Business et par mois, 87 500 USD par compte Enterprise et par an, 24 000 USD par contrat API et par an, 65 USD par mission additionnelle.
  Origine : §13, p. 90 · Dépend de : T30 · Risque : élevé — un dépassement non vu rend la marge cible fictive.
- [ ] **T40** Faire évoluer prix, périmètre ou production si les premières cohortes dépassent les plafonds, avant d'accélérer les ventes.
  Origine : §13, p. 90 · Dépend de : T39 · Risque : élevé — accélérer avec un coût non maîtrisé multiplie la perte.
- [ ] **T41** Rapprocher funnel, CAC et revenu dans un modèle mensuel unique, et ne pas ajouter deux fois les salaires et campagnes déjà inclus dans le CAC.
  Origine : §13, p. 90 · Dépend de : T37, T39 · Risque : élevé — deux modèles séparés produisent deux vérités budgétaires.
- [ ] **T42** Instrumenter le modèle de coûts ATLAS et associer les dépenses aux projets, clients, pays, équipes et missions.
  Origine : §13, p. 91 · Dépend de : T39 · Risque : moyen — sans instrumentation, la marge par offre reste déclarative.

## Section 14 — Financer la croissance (p. 91)

- [ ] **T43** Suivre la trésorerie séparément du résultat et fonder le budget sur des encaissements plausibles et des échéances, pas seulement sur les factures émises.
  Origine : §14, p. 91 · Dépend de : T32 · Risque : élevé — une croissance rentable peut épuiser la trésorerie.
- [ ] **T44** Exiger pour chaque proposition d'enveloppe le montant, la durée, les dépendances, les critères de poursuite, la perte maximale prévue et le coût d'arrêt.
  Origine : §14, p. 91 · Dépend de : T43 · Risque : élevé — une enveloppe sans perte maximale ni coût d'arrêt ne peut être bornée.
- [ ] **T45** Suivre le temps humain par mission et le coût des essais infructueux ; arrêter un entraînement, une source ou une expansion dont la valeur attendue ne justifie plus la dépense.
  Origine : §14, p. 91 · Dépend de : T42 · Risque : moyen — un coût caché fausse la comparaison des offres.

## Section 15 — Boucle découverte-revenu (p. 91-92)

- [ ] **T46** Déclencher pour chaque découverte une expérience, un changement de produit ou un rejet documenté, en conservant version, preuves, droits et coût à chaque passage.
  Origine : §15, p. 91-92 · Dépend de : T16 · Risque : moyen — une découverte non suivie reste une veille sans valeur.

## Section 16 — Cockpit de gouvernance (p. 92-93)

- [ ] **T47** Tenir les sept tableaux de bord avec un responsable nommé et afficher le dénominateur de chaque taux.
  Origine : §16, p. 92-93 · Dépend de : T42 · Risque : moyen — un taux sans dénominateur ne permet aucune décision.
- [ ] **T48** Tenir les revues quotidienne, hebdomadaire, mensuelle et trimestrielle avec les objets prévus.
  Origine : §16, p. 93 · Dépend de : T47 · Risque : faible.

## Section 17 — Rythme de livraison commun (p. 93-94)

- [ ] **T49** Produire une sortie identifiée à chaque cadence, exiger utilité, usage et budget pour toute mission proposée, et laisser un DecisionRecord à chaque changement de priorité.
  Origine : §17, p. 93-94 · Dépend de : T02 · Risque : moyen — une priorité changée sans trace désorganise les autres équipes.

## Section 18 — Étapes commerciales et preuves (p. 94)

- [ ] **T50** Exiger la preuve de la phase avant de passer à la suivante et ne pas utiliser l'horizon de cinq à sept ans comme prévision.
  Origine : §18, p. 94 · Dépend de : T37, T48 · Risque : élevé — un passage de phase sans preuve engage des dépenses non validées.

## Section 19 — Premières missions (p. 94-95)

- [ ] **T51** Créer les neuf missions après inventaire et attribution des mandats, avec responsable et critère d'acceptation ; tenir les jalons de 30, 90 et 180 jours.
  Origine : §19, p. 94-95 · Dépend de : T04, T13 · Risque : élevé — une mission sans mandat ni critère consomme du budget sans preuve.

## Section 20 — Ressources humaines (p. 95-96)

- [ ] **T52** Nommer l'équipe de lancement, garder distinctes la revue indépendante et les accès, donner un propriétaire humain de recours à chaque cellule pays et mesurer le temps humain réel.
  Origine : §20, p. 95-96 · Dépend de : T12 · Risque : élevé — une personne qui cumule production et revue supprime le contrôle.

## Section 21 — Manifeste de programme (p. 96)

- [ ] **T53** Raccorder `budget_policy_ref` et `identity_adapter_ref`, puis utiliser les fiches Opportunity et DecisionRecord pour séparer idée, hypothèse et décision.
  Origine : §21, p. 96 · Dépend de : T05, T13 · Risque : moyen — un manifeste non raccordé donne une fausse impression d'exécution.

## Section 22 — Décisions ouvertes et expansion (p. 97)

- [ ] **T54** Arrêter les cinq décisions initiales — service d'exécution, première mission payante, budget initial, responsables humains, pays à accès exploitable — avant l'hébergement, les modèles et les contrats.
  Origine : §22, p. 97 · Dépend de : T04, T44 · Risque : élevé — sans ces choix, l'architecture et les contrats sont figés sur des hypothèses.
- [ ] **T55** Vérifier en ligne les six références primaires avant de les citer comme validation externe.
  Origine : §22, p. 97 · Dépend de : — · Risque : moyen — une référence non vérifiée peut être citée à tort.

## Contrôle

- Tâches : 55.
- Chaque tâche renvoie à une section et une page du volume.
- Aucune tâche n'est reprise d'un autre volume du dossier.
- Les montants cités sont recopiés du texte, avec leur page ; aucun revenu n'est calculé.
