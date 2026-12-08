---
volume: "03"
section: "4 — Le parcours complet d'une étude"
pages_source: "47-48"
statut: proposition
theme: "ResearchBrief, données, protocole, ExperimentRun, revue, DecisionRecord"
---

# 4 — Le parcours complet d'une étude

> PDF p. 47-48 · document p. 6-7/18. Statut : proposition.

## Ce que dit la page

Chaque question entre dans un **ResearchBrief (RB)**. Le parcours enchaîne : cadrage de la décision, recensement des données avec ATL-DATA, protocole préenregistré, essai technique, expérience principale (ExperimentRun), revue indépendante et rejeu, décision de recevabilité, rapport et DecisionRecord. Les essais abandonnés restent inscrits.

## Détail page par page

### p. 47 — RB, SourceCard/DatasetVersion, protocole, essai, ER, revue

- **Idée.** Une étude est une chaîne traçable, du cadrage à la décision, avec des objets nommés.
- **Chiffres et identifiants.** Objets : RB, SC, DV, ER, DR. Champs communs listés : `project_id`, `owner_agent_id`, `version`, `statut`, `evidence_refs`, droits d'usage, périmètre pays et langue, `created_at`, coût, prochaine revue, ainsi que `event_time`, `valid_time` et `known_at` lorsque pertinents. Référence [9] Center for Open Science.
- **Définition — ResearchBrief.** Il précise « une décision, des options, une population, un horizon et les conséquences d'une réponse erronée ». Exemple de reformulation : « Comprendre le marché mondial » doit devenir une question dont le périmètre permet une observation et une conclusion.
- **Données.** Le responsable recense les données disponibles avec ATL-DATA et les équipes pays. Chaque SourceCard (SC) et DatasetVersion (DV) conserve droits, limites, dates et transformations. Les jeux nécessaires sont « figés à la date de connaissance prévue par le protocole ».
- **Protocole.** Il définit l'hypothèse principale, les critères de jugement, les analyses prévues, les exclusions, le traitement des données manquantes, la taille d'échantillon visée et les règles d'arrêt.
- **Définition — préenregistrement.** « Le préenregistrement consiste à fixer ce plan avant d'examiner les résultats concernés. » Le Center for Open Science décrit la distinction entre analyses prévues et exploratoires. Pour ATLAS, « un registre interne horodaté suffit au premier stade ; aucune publication externe n'est présumée » [9].
- **Essai technique.** L'équipe réalise d'abord un essai avec des données synthétiques ou un sous-ensemble « explicitement exploratoire ». Il vérifie unités, code, erreurs de lecture et sorties.
- **Expérience principale.** Elle produit un ExperimentRun (ER) avec versions, paramètres, graine aléatoire, ressources consommées, journaux et références de données. « Les essais abandonnés restent inscrits. »
- **Revue.** Une revue indépendante contrôle résultats, explications alternatives et portée des conclusions. ATL-LAB-REPRO rejoue les indicateurs décisifs. Le responsable scientifique décide si le dossier est recevable, doit être corrigé, reste indéterminé ou doit être arrêté. « Une divergence n'est pas résolue en sélectionnant seulement l'analyse favorable. »
- **Décidé / proposé.** Le parcours et ses objets sont proposés ; l'inscription des essais abandonnés et l'interdiction de choisir l'analyse favorable sont posées comme règles.
- **Ouvert.** Aucun délai, aucun format de fichier, aucun outil de registre n'est spécifié.
- **Engagement créé.** Figer les DV à la date de connaissance, enregistrer chaque ER, faire rejouer les indicateurs décisifs.

### p. 48 — Rapport, DecisionRecord, versionnement

- **Idée.** La livraison relie explicitement résultats et décision.
- **Contenu du rapport.** « La question, les méthodes, les résultats, les incertitudes, les limites et une recommandation motivée. »
- **DecisionRecord (DR).** Il « relie cette livraison à la décision prise ».
- **Versionnement.** « Toute modification ultérieure de méthode crée une version ; une analyse ajoutée après connaissance des résultats reste étiquetée exploratoire. »
- **Chiffres.** Aucun.
- **Ce qui reste ouvert.** Le texte ne dit pas qui tient le DR ni comment une décision non prise est enregistrée.
- **Engagement créé.** Toute analyse ajoutée après résultats porte l'étiquette « exploratoire » ; toute modification de méthode crée une version.

## Ce qui reste ouvert

- Outil et format du registre interne (p. 47).
- Délais de revue et de rejeu (p. 47-48).
- Rôle du DR lorsque la décision est reportée ou refusée (p. 48).

## Engagements créés

- Écrire un RB avec décision, options, population, horizon et conséquences d'erreur (p. 47).
- Recenser et figer les données avec ATL-DATA (p. 47).
- Préenregistrer le protocole avant de regarder les résultats (p. 47).
- Produire un ER complet et conserver les essais abandonnés (p. 47).
- Faire rejouer les indicateurs décisifs par ATL-LAB-REPRO (p. 47).
- Relier la livraison à un DecisionRecord (p. 48).
