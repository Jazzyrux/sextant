# Audit de fidélité à la vision — ATLAS / Starnet

**Périmètre :** lecture du dépôt `Jazzyrux/sextant`, `main` figé sur `a2e47abd984a15f0dc46bf48549992433dce1eb5`, le 9 décembre 2026. Lecture de `AGENTS.md`, `obsidian/CONTEXTE.md`, `INDEX.md`, puis des notes ciblées via `coffre_lire_note` du MCP local. Cette note complète l’audit technique ; elle ne prétend pas observer un serveur de production ni ses données privées. Aucun fichier du dépôt n’a été modifié par cet audit.

## Conclusion principale

La vision est déjà beaucoup mieux formulée que son exécution. Le coffre sait distinguer observation, capacité, faisabilité, coordination et réalisation ; la nouvelle extension décrit aussi les relations, les scénarios, le laboratoire, les modèles, l’économie et le transfert entre contextes. Le dépôt livre des composants réels d’observation et de provenance. Le parcours récent W01/W02, en revanche, démontre principalement des réponses lexicales sur des épaves australiennes et des liens de société fictifs. C’est une preuve technique utile mais étroite, qui ne traverse pas la promesse ATLAS.

La faiblesse la plus importante n’est donc pas un manque de documents ni d’idées. C’est l’absence de liaison prouvée entre une intention produit, des composants opérationnels, une décision utile et un résultat observé. Le prochain cadrage doit faire produire cette liaison, pas une nouvelle couche de plans génériques.

Le nautisme est une tranche possible, choisie pour éprouver le système. Il ne définit pas tout ATLAS. Les autres domaines, le laboratoire, l’intelligence du monde et Starnet restent dans l’architecture cible ; chacun doit entrer par un besoin, un contrat et une preuve.

## 1. Ce qui est bien aligné

### 1.1 Une vision qui dépasse la carte

Le volume 01 décrit cinq niveaux : connaissance, disponibilité, faisabilité, coordination, réalisation. Il juge une mission par le travail humain restant, les dépendances résolues, les engagements obtenus et le résultat livré. Il ne prétend pas que la richesse visuelle du globe constitue à elle seule cette différenciation.

Preuve : [V01 §1, lignes 32–48 et 70–74](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/obsidian/volumes/vol-01/01-la-frontiere-concurrentielle.md#L32-L48).

La synthèse du 9 décembre prolonge correctement ce noyau : observation, compréhension, comparaison de possibilités et coordination d’une action. La carte n’est qu’une vue. La réussite est un gain étayé pour un utilisateur, avec une méthode de référence, plutôt qu’un compteur de couches, d’agents ou de données.

Preuve : [Synthèse révisée](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/obsidian/execution/01-synthese.md).

### 1.2 Une doctrine de preuve déjà sérieuse

L’extension distingue six niveaux de preuves : source historique, observation du dépôt, test local, observation en environnement, résultat utilisateur, résultat économique. Elle prévoit des clôtures différentes pour le cadrage, le démonstrateur et l’utilité observée. Cette distinction évite de compter une fixture comme une validation commerciale.

Preuves : [États et preuves](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/obsidian/execution/05-etat-et-preuves.md), [W01](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/obsidian/execution/vagues/W01.md).

### 1.3 Des décisions d’architecture raisonnables

L’architecture révisée propose d’abord des responsabilités logiques et des contrats : archives, identités, versions, recherche, carte et relations. Elle n’impose ni une migration générale immédiate ni un nouveau moteur pour chaque capacité. Elle demande de mesurer les charges et d’examiner les chemins SQLite/PostgreSQL existants.

L’organisation d’agents proposée est aussi cohérente : des fonctions partagées, des cellules pays qui justifient leurs ressources, une extension liée à la file de travail et au coût. « Permanent » y désigne une responsabilité durable, pas un calcul permanent sans besoin.

Preuves : [Architecture incrémentale](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/obsidian/execution/conception/architecture-incrementale.md), [Organisation](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/obsidian/execution/conception/organisation-agents.md).

## 2. Ce qui ne va pas

### V-01 — Le premier parcours sélectionne une preuve commode, pas encore la promesse produit

W01 livre une page `/nautique.html`, un moteur lexical, des fiches de preuve et un corpus d’épaves. Le rapport explique lui-même qu’aucun lien réel navire–société n’est prouvé, qu’aucun registre ASIC n’est installé et qu’aucun ACN/ABN réel n’est utilisé. Le moteur répond à des questions sur un nom de navire connu ; il ne démontre pas la recherche de capacités disponibles, la comparaison de plans, les dépendances entre opérateurs ni une réalisation.

Cela ne rend pas W01 inutile. Les cartes de preuve, les inconnues, les droits et la séparation des dates peuvent servir au produit. Mais « nautique » est ici un thème documentaire ; ce n’est pas encore la coordination nautique proposée par la vision. Le risque est de poursuivre W03/W04 en enrichissant ce démonstrateur sans vérifier le besoin qui doit être servi.

Preuves : [Rapport W01, lignes 21–44 et 63–76](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/obsidian/execution/vagues/W01-livraison.md#L63-L76), [Moteur W01/W02](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/nautique/engine.js), [Questions de référence](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/nautique/questions.js).

**Conséquence de cadrage :** relier les capacités W01/W02 à un parcours décisionnel explicite. Leur réutilisation doit être prioritaire ; la poursuite automatique des vagues ne l’est pas.

### V-02 — La mission du dépôt demeure une proposition non renseignée

Le registre versionné contient une seule mission pilote, au statut `a-decider`, avec budget et échéance non définis, propriétaire logique `NOVA + ATL-COCKPIT`, engagements vides et preuves vides. Le registre d’engagements livré est vide. C’est la preuve de l’état du checkout ; elle ne permet pas d’affirmer que personne n’a réalisé une mission hors dépôt.

La fiche décrit pourtant exactement la chaîne à démontrer : demande → couche → données sourcées → capacité → engagement → preuve. Elle existe depuis le 29 novembre ; les derniers ajouts W01/W02 ne la mettent pas à jour.

Preuves : [Mission, lignes 3–16 et 44–55](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/data/atlas/missions.json#L3-L16), [Engagements](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/data/atlas/engagements.json).

**Conséquence :** choisir maintenant un cas d’acceptation technique, une métrique et un responsable de validation. Une future opération externe réelle demande des acteurs et données effectivement autorisés ; cette exigence n’empêche pas de terminer la préparation et la démonstration technique.

### V-03 — Le volume documentaire peut donner une illusion d’avancement

La livraison du 9 décembre annonce 132 tâches, 372 sous-tâches, 1 069 actions nouvelles et 3 620 idées de catalogue. Elle précise expressément que les validations sont documentaires, que l’application n’a pas été exécutée durant cette passe, et que le ZIP ne lance aucun réseau d’agents.

Lecture des six index `V01.jsonl` à `V06.jsonl` : 108 entrées de type `tache`, toutes avec `execution_status: a_qualifier`. Les lots, sous-tâches et actions des mêmes volumes sont également proposés. Cela ne prouve pas l’absence de travail dans le code ; cela prouve que ces index ne sont pas encore un registre opérationnel rapproché des livraisons.

Preuves : [Qualité, lignes 26–41](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/obsidian/execution/QUALITE.md#L26-L41), [Index V01](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/obsidian/execution/index/V01.jsonl) à [V06](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/obsidian/execution/index/V06.jsonl).

**Conséquence :** prendre un petit sous-ensemble de ces IDs, le relier à des commits, commandes et résultats, puis fermer ou corriger les tâches concernées. Une nouvelle taxonomie sans ce rapprochement aggraverait le problème.

### V-04 — Plusieurs descriptions historiques ne doivent plus servir d’état courant

`obsidian/CONTEXTE.md` rapporte « rien n’est déployé » dans le dossier historique. `docs/ECARTS-DOSSIER-DEPOT.md` décrit un ancien commit où Obsidian n’était pas trouvé. L’extension corrige déjà cette confusion : `DEMARRER-EXECUTION.md` demande de distinguer le contexte historique de l’état du logiciel.

Le bon traitement consiste à conserver ces sources datées et à faire du point d’entrée courant une vue synthétique générée ou vérifiée contre le commit audité. Réécrire les anciennes sources effacerait les raisons des décisions ; les lire comme le présent fabriquerait des lacunes déjà résolues.

Preuves : [Entrée](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/obsidian/DEMARRER-EXECUTION.md), [État ciblé du 9 décembre](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/obsidian/execution/conception/etat-reel.md), [Ancien audit](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/docs/ECARTS-DOSSIER-DEPOT.md).

### V-05 — Les branches thématiques sont des points de départ, pas des équipes prouvées

Lecture de l’API GitHub des branches le 9 décembre : les six branches `atlas/volume-01-vision` à `atlas/volume-06-exploitation`, `atlas/conception-evolution` et `docs/atlas-starnet-vault-20261209` pointent toutes sur `3afbec695513f1926bcd03549e56b2acdc755548`. C’est conforme à la procédure : elles ont été créées comme socle commun. D’autres branches Freebuff portent des travaux ultérieurs distincts.

Il serait faux d’interpréter les huit pointeurs identiques comme huit chantiers réellement actifs ou huit preuves indépendantes. Il serait aussi faux d’y voir automatiquement une panne : le document le prévoit. Le pilotage doit porter sur les tâches et livraisons actives, avec leur branche et leur preuve, et non sur le nombre de branches.

Preuves : [Branches API](https://api.github.com/repos/Jazzyrux/sextant/branches?per_page=100), [Procédure Git](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/obsidian/execution/04-branches.md).

### V-06 — La vision ne peut être réduite à son premier exemple

La révision de conception couvre l’exploration des territoires, les identités et désaccords, les options, les simulations, les missions et la boucle d’amélioration. Elle prévoit douze innovations transverses, dont la valeur de l’information, le changement minimal de contraintes, la propagation des corrections et les limites de transfert. Une livraison nautique réussie ne suffira donc pas à déclarer ATLAS accompli.

Inversement, la présence de ces ambitions ne justifie pas de lancer simultanément tous les pays, toutes les couches et tous les modèles. L’unité de progression doit être une capacité réutilisable reliée à un usage et une preuve.

Preuves : [Expérience cible](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/obsidian/execution/conception/experience-cible.md), [Innovations](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/obsidian/execution/conception/innovations/README.md).

## 3. Proposition de priorité absolue P000

> **Rendre démontrable un cycle ATLAS complet, de l’observation sourcée à une décision puis à son résultat, sur le socle Sextant existant.**

Le contrat canonique vision → capacité → composant → preuve → limite est la colonne vertébrale et le critère d’acceptation de ce cycle. Il n’est pas une livraison documentaire suffisante. Le premier cycle doit montrer des entités et relations utiles, les données disponibles, une question, deux possibilités comparables, des contraintes explicites, une décision enregistrée, puis un résultat ou une absence de résultat correctement qualifiée.

Pour la tranche nautique candidate, un exemple approprié serait préparer une prestation impliquant plusieurs ressources, disponibilités et contraintes. Le système doit pouvoir comparer deux compositions, dire pourquoi l’une échoue et quelles confirmations manquent. Les détails doivent être paramétrés ; les capacités réelles ne sont pas déduites des seuls registres légaux. Une simulation minimale peut être un calcul déterministe de scénarios avec hypothèses explicites. Elle ne nécessite pas de construire d’abord une intelligence générale du monde.

### Sorties qui permettent de clore P000

1. **Contrat de capacité versionné** : question exacte, cas couverts/refusés, données, limites et niveau de preuve visé.
2. **Parcours exécuté** : entrée utilisateur → observations → relations → options → contraintes → décision → journal ; même résultat depuis les mêmes versions.
3. **Échec utile** : manque de capacité, disponibilité inconnue, budget dépassé, source périmée, donnée contradictoire et annulation produisent des états compréhensibles et une prochaine vérification.
4. **Preuves et dates** : l’utilisateur ouvre les pièces d’une affirmation ; une correction laisse l’ancienne décision relisible et identifie les dossiers affectés.
5. **Mesure** : temps humain, erreurs, dépendances résolues, coût complet de l’essai et résultat observé. Chaque taux a son dénominateur.
6. **Revue distincte** : un vérificateur rejoue les cas et la démonstration sur le commit livré. Il ne se contente pas du texte écrit par l’exécutant.
7. **Statut honnête** : « démonstrateur contrôlé » tant que les acteurs, disponibilités et résultats réels ne sont pas observés. « Usage assisté observé » et « résultat réel » restent des passages distincts.

### Conditions techniques bloquantes parallèles

Les défauts que l’audit runtime identifie comme permettant un faux succès, une perte de données ou une exécution non maîtrisée bloquent les recettes qu’ils invalident. Leur correction est un chantier P0 nécessaire à P000. Ils ne justifient pas une réécriture générale du socle avant d’avoir localisé la défaillance.

## 4. Organisation proposée pour Freebuff

Conserver les six volumes comme référentiel d’ambition. Diriger l’exécution par chantiers transverses dont chacun produit quelque chose utilisé par le cycle P000.

| Chantier | Livrable immédiat | Recette |
| --- | --- | --- |
| Produit et direction | Cas d’acceptation, contrat, carte de preuves | Le cas traverse la promesse ATLAS et ses limites sont visibles |
| Identités, données et preuve | Objets et relations versionnés, source/date/droits, contradictions | Rejouer une réponse antérieure ; corriger sans effacer |
| Possibilités et contraintes | Deux scénarios et diagnostic explicite | Changer une contrainte change la conclusion de manière explicable |
| Mission et engagements | Dossier, transitions, journal et résultat | Une proposition, une confirmation et une réalisation restent distinguées |
| Runtime et exploitation | Exécution fidèle, limites, reprise et preuve de déploiement | Un échec n’est jamais compté comme succès ; reprise sans doublon |
| Vérification et économie | Rapport de recette et coût par résultat | Un tiers rejoue le parcours ; le coût inclut le temps humain |

La direction choisit le prochain résultat et tranche l’ordre. Freebuff livre des changements petits et intégrables. Chaque livraison doit indiquer : commit de base et commit livré, besoin, fichiers touchés, résultat observé, commandes, limites, incidents, IDs du backlog rapprochés et prochaine dépendance. Un relevé de fichiers ou un compte de tests ne remplace pas le résultat attendu.

Limiter les travaux simultanés à ce qui ne se bloque pas mutuellement : un contrat commun, des composants aux interfaces figées, une recette indépendante. Les branches par volume restent des aides documentaires ; les branches de mission courtes sont plus adaptées à l’intégration des capacités.

## 5. Décisions de cadrage à préserver

- Une première tranche n’est pas une réduction de la vision totale. Elle produit les contrats réutilisables qui autorisent l’expansion.
- Les épaves, fixtures et jeux lexicaux sont des matériaux de test identifiés ; ils ne deviennent pas la démonstration centrale de valeur pour ATLAS.
- Ajouter ASIC au démonstrateur ne suffirait pas à prouver la propriété d’un bateau, une disponibilité ni une capacité de prestation. Il faut la pièce et la relation appropriées à chaque affirmation.
- Les scénarios de chiffre d’affaires restent des hypothèses ; une multiplication d’agents ou de cellules n’établit ni demande ni marge.
- Le pilotage doit réutiliser les IDs existants et produire des preuves courtes, datées et liées au code. Le catalogue demeure un réservoir d’idées qualifiables.
- Une nouvelle note ne clôt pas une fonction. Un test sur fixture ne clôt pas un résultat réel. Un résultat réel isolé ne clôt pas une généralisation mondiale.


## Addendum — études, ML et bureaux réellement présents

Vérification complémentaire à la demande du coordinateur. Les formulations « aucun laboratoire », « aucun modèle », « aucune étude » seraient trop larges et trompeuses.

### Études et relations existantes

`services/starnet/intel/studyModel.js` contient des études quantitatives (comptages, sommes, moyennes, médianes, distributions et couverture) et qualitatives (textes déclarés, descriptions, produits, services, termes). Il exclut les lignes `demo`, expose les données manquantes et annonce que ces méthodes n’extrapolent pas les valeurs manquantes. `intel/graph.js`, `intel/store.js`, `intel/index.js` et `providers/intel.js` composent un socle de graphes par sujet, d’études persistées, de similarité, d’analyse territoriale et de tournées. Cela mérite d’être réutilisé pour les relations et scénarios de P000.

Ces composants ne suffisent pas à démontrer le laboratoire transversal V03 : protocoles préenregistrés, comparaison de méthodes, hypothèses causales, contrôle indépendant et validation contre résultats ultérieurs. La bonne qualification est **capacités analytiques spécialisées présentes ; laboratoire transversal et validation d’usage à établir**.

Sources : [studyModel.js](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/intel/studyModel.js#L1-L14), [documentation Intelligence](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/docs/INTELLIGENCE.md).

### ML réellement présent

Le code et les artefacts comprennent :

- `agents/sectorModel.js` et `models/sector-model.json` : classifieur sectoriel de noms d’entreprises norvégiennes, employé comme repli après des règles ;
- `agents/specialists.js` et `models/specialists.json` : dix détecteurs Naive Bayes spécialisés ;
- `agents/trainingSet.js` : préparation des traces d’entraînement et de validation ;
- `agents/localModel.js` : Naive Bayes qui apprend à nommer un agent depuis une trace et compare l’exactitude à la classe majoritaire ;
- `scripts/train-sector-model.mjs` et `scripts/train-specialists.mjs` : entraînements et rapports.

J’ai exécuté uniquement la lecture `specialistModelInfo()` et `sectorModelInfo()` sur le checkout. Résultat : les deux artefacts sont disponibles. Leurs métadonnées enregistrées datent du 12 novembre 2026 : 10 détecteurs, 5 portant l’étiquette interne `production`, classifieur sectoriel à 0,5054 d’exactitude et 0,4174 de macro-F1. **Ces scores sont lus dans les artefacts, pas réévalués dans cet audit.**

La promotion des détecteurs spécialisés repose sur le seuil codé `F1 >= 0.35`. Les métriques enregistrées des cinq détecteurs promus donnent des précisions de 0,412 à 0,568. Elles ne démontrent donc ni une classification sans erreur ni une généralisation à d’autres pays. L’étiquette `production` est ici une règle de catalogue locale ; elle ne vaut pas validation de la valeur commerciale ou du modèle de monde imaginé. Le code annonce également `billingConfigured: false` pour ce catalogue : présence d’un prix ne vaut pas revenu encaissé.

Sources : [specialists.js, chargement, score et promotion](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/agents/specialists.js#L1-L27), [artefact spécialisé](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/agents/models/specialists.json), [artefact sectoriel](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/agents/models/sector-model.json), [localModel.js, tâche et référence](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/agents/localModel.js#L1-L21).

**Priorité de cadrage :** qualifier tâche, corpus, pays/langue, date, seuil, abstention et coût de chaque modèle existant ; retenir seulement celui qui améliore le cas P000 face à une référence simple. La réplication mondiale des détecteurs et le grand modèle auto-améliorant ne sont pas établis par ces artefacts.

### Six bureaux exécutables distincts des six volumes

`services/starnet/core/offices.js` déclare six fonctions :

| Bureau dans le code | Rattachement réel déclaré | Qualification |
| --- | --- | --- |
| acquisition | armées pays, intégration, factions, scout, constructeur de connecteurs | Modules référencés ; état d’exécution à observer |
| source | catalogue, recensement, inventaire, bulk et keyless | Modules référencés ; état d’exécution à observer |
| nuit | steward, roadmap, codeSmith, réparations, intents, corpus, modèle local | Modules référencés ; état d’exécution à observer |
| marketing | liste `modules: []`, `future: true` | Fonction déclarée sans implémentation référencée ici |
| analytics | liste `modules: []`, `future: true` | Fonction déclarée sans implémentation référencée ici |
| commerce | liste `modules: []`, `future: true` | Fonction déclarée sans implémentation référencée ici |

Le module consulte les fichiers runtime pour qualifier `staffed`/`empty`. Leur absence dans un checkout propre n’est pas la preuve qu’une instance distante n’existe pas. Ces six fonctions n’ont pas la même sémantique que les six volumes documentaires V01–V06. Il faut une table de correspondance, puis une responsabilité de livraison par chantier ; le nombre identique de catégories ne constitue pas une organisation intégrée.

Preuve : [offices.js, lignes 23–97](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/core/offices.js#L23-L97).
