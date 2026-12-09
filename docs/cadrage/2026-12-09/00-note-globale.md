# Note globale — état des lieux et direction du programme ATLAS

**Date de cadrage : 9 décembre 2026. Dépôt : `Jazzyrux/sextant`. Référence auditée : `a2e47abd984a15f0dc46bf48549992433dce1eb5`.**

## 1. Diagnostic

Sextant contient un socle logiciel réel : globe Cesium, flux, proxys, ingestion, stockage, rapprochement d'entreprises, graphes, études, modèles spécialisés, files d'exécution, interfaces et tests. L'extension ATLAS/Starnet apporte une vision riche, des contrats, des vagues et un vaste réservoir d'idées. Ces actifs justifient une consolidation incrémentale.

La promesse centrale demeure insuffisamment démontrée : partir d'un monde documenté, comprendre ses relations et contraintes, comparer des possibilités, puis coordonner une action jusqu'à un résultat vérifiable. L'avancement récent se concentre sur un démonstrateur lexical d'épaves et sur sa présentation. Plusieurs mécanismes censés établir la confiance produisent des affirmations que leur implémentation ne permet pas de soutenir.

**Le risque principal est une progression mesurée avec des preuves inexactes.** Un travail qui échoue peut être compté réussi ; une absence de comparaison peut être présentée comme une stabilité historique ; un manque de couverture peut être appelé un gain ; des entrées de catalogue peuvent être prises pour des capacités en fonctionnement. Cela peut entraîner une extension rapide sur des bases insuffisantes.

Cette conclusion résulte de lectures croisées, d'une compilation locale réussie, de reproductions négatives et de contrôles GitHub. Elle n'est pas un audit exhaustif des 9 400 fichiers suivis, un audit de pénétration, ni une observation de toutes les stations personnelles et bases distantes. Les limites et commandes figurent dans [les preuves](10-preuves.md).

## 2. La vision de référence

Le dossier révisé décrit ATLAS comme un système qui observe, comprend, étudie les possibilités et coordonne. La carte sert d'accès au monde ; d'autres questions demandent un graphe, une chronologie, un dossier de preuves ou une simulation. Les fonctions de recherche et d'observation ont aussi une valeur autonome. Chaque consultation n'a pas à devenir une transaction commerciale.

Starnet constitue l'organisation d'exécution et d'apprentissage : fonctions partagées, cellules spécialisées, ressources et mandats explicites, retour des résultats. Le réseau d'activités économiques garde une comptabilité et des responsabilités distinguées de celles de la plateforme. Une découverte ne crée pas automatiquement une capacité disponible, un acheteur, un engagement ni un revenu.

Les six volumes et les 3 620 propositions couvrent une ambition beaucoup plus large que le nautisme. Cette amplitude est conservée. Le premier parcours sert à vérifier des mécanismes réutilisables, puis un second domaine éprouve le transfert. Les promesses globales se construisent capacité par capacité, avec leurs limites.

Sources : [synthèse révisée](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/obsidian/execution/01-synthese.md), [expérience cible](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/obsidian/execution/conception/experience-cible.md), [architecture incrémentale](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/obsidian/execution/conception/architecture-incrementale.md), [organisation des agents](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/obsidian/execution/conception/organisation-agents.md).

## 3. État des lieux qualifié

| Domaine | Ce qui est établi | Ce qui reste à établir |
| --- | --- | --- |
| Globe et interfaces | Application compilable, moteur cartographique, couches et panneaux ; publication Pages observée | Recette du parcours décisionnel complet, performance sur postes cibles, accès cohérent aux services |
| Collecte et données | Proxys, normalisateurs, stockage SQL, pipeline, gestion de dégradation dans plusieurs modules | Chaîne commune de provenance, dates, droits et versions jusque dans chaque sortie |
| Relations | Graphe d'entreprises, identités, alias et provenance par champ présents | Capacités et contraintes inter-domaines versionnées, propagation des corrections |
| W01/W02 nautique | Moteur déterministe, extrait daté de 67 épaves, fiches et fixtures explicites | Mission multiressource, historique effectivement comparé et cohérence du mode connecté |
| Missions ATLAS | Cockpit de lecture et fiche pilote proposée | Transitions persistées, engagements acceptés, preuve de résultat et recette utilisateur |
| Runtime Starnet | File SQLite, adaptateurs, équipes, horaires, concurrence, runs | Retours fiables, clôture protégée après reprise, orchestration complète et enveloppes effectives |
| Études et ML | Études quantitatives/qualitatives, graphes, classifieurs spécialisés, artefacts de modèles | Évaluation actuelle par usage, promotion indépendante, généralisation entre pays et domaines |
| Organisation | Six bureaux codés ; acquisition/source/nuit référencent des modules | Activité observée et responsabilité de livraison ; marketing/analyses/commerce déclarés futurs |
| Déploiement | CI main verte ; Pages correspond au SHA audité ; image web et recettes présentes | Instance complète web + services + runtime + données durables effectivement attestée |
| Économie | Hypothèses, architecture commerciale, instrumentation et fichiers de conception | Utilité répétée, coût complet, demande, livraison et revenu vérifiés sur un même périmètre |

Les sources détaillées sont regroupées dans les [annexes vision](annexes/audit-vision.md), [données](annexes/audit-donnees.md) et [runtime](annexes/audit-runtime.md). « Présent dans le code », « testé localement », « observé en environnement » et « utile pour un utilisateur » sont quatre états différents.

## 4. Ce qui ne va pas, dans l'ordre de gravité pour le programme

### 4.1 La preuve d'exécution peut être fausse

Une commande qui termine avec le code 7 produit un job `done` et un run `succeeded`. Un processus interrompu par le délai maximum peut produire `exitCode: 0`. La reproduction locale confirme ces deux chemins. Un succès du scheduler ne constitue donc pas encore une preuve fiable de travail accompli.

Les reprises comportent un second défaut : après expiration du bail et reprise par un autre worker, l'ancien peut clôturer le job. Le test obtient un job terminé pendant que le nouveau run reste actif. Le bail par défaut de 120 secondes est inférieur à plusieurs délais configurés de 240 à 300 secondes, sans renouvellement appelé par le scheduler. Une exécution qui réussit techniquement devra également produire une preuve métier ; ces deux niveaux doivent être conservés séparément.

Sources : [adaptateur](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/runtime/harness.mjs#L124-L166), [scheduler](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/runtime/scheduler.mjs#L86-L108), [clôture en base](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/runtime/db.mjs#L454-L515). Diagnostic : [sortie reproduite](preuves/audit-runtime-resultats.json).

### 4.2 Les garanties de provenance et d'historique se contredisent

Le parcours australien peut charger tout `/api/shipwrecks`, qui réunit plusieurs sources et régions. Il continue de qualifier ces enregistrements d'épaves australiennes et d'attribuer des origines à Wikidata. Une entrée synthétique EMODnet aux coordonnées 50, −2 permet de reproduire l'erreur.

La fonction d'historique reçoit un seul record courant. Elle range ses champs dans « inchangé », puis compare une taille courante au compteur figé 7 979. Les deux fiches de métadonnées ne sont pas deux snapshots de valeurs comparés. Le titre « comparaison de versions » annonce une capacité que cette fonction ne démontre pas.

Sources : [chargement](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/nautique/page.js#L215-L235), [couverture](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/nautique/engine.js#L650-L669), [historique](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/nautique/engine.js#L760-L794).

### 4.3 Le masquage annoncé laisse la donnée dans d'autres sorties

Le contrôle de droits enlève `claim.value`, mais laisse la valeur dans le texte de l'affirmation, la réponse et l'objet navire. Sur une entrée synthétique dont la redistribution est « non établi », le résultat conserve « Position connue : 50, -2 ». Le contrôle doit s'appliquer avant toutes les projections, y compris carte, historique et export. Cette observation porte sur le mécanisme ; aucune fuite privée de production n'a été constatée.

Sources : [masquage](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/nautique/engine.js#L494-L505), [sortie](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/nautique/engine.js#L1196-L1229), [reproduction](preuves/audit-donnees-resultats.json).

### 4.4 L'amélioration automatique est créditée avant d'être démontrée

La boucle d'évolution donne à `coverageDelta` le nombre de lignes manquantes. Un delta positif peut conduire à la promotion d'un SKILL générique sans correction exécutée, sans mesure avant/après et sans revue indépendante. La sortie écrite appelle ce manque un « gain mesuré ». La détection de dette est utile ; elle doit ouvrir un travail. La promotion nécessite un résultat évalué.

Sources : [signal](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/runtime/coverageSignal.js#L80-L112), [critère et promotion](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/runtime/evolutionLoop.js#L23-L115).

### 4.5 Le premier parcours ne traverse pas encore la valeur d'ATLAS

Les épaves forment un banc utile pour l'identité et la provenance. La vision demande aussi des moyens mobilisables, des contraintes, des disponibilités, des options et des engagements. Aucun de ces niveaux ne peut être déduit de la seule présence d'une fiche d'épave ou d'une entreprise dans un registre.

Le fichier versionné des missions reste `proposal`/`a-decider` ; ses engagements et ses preuves sont vides. Le cockpit qui le lit ne démontre pas un workflow opérationnel. Cela décrit le dépôt ouvert, sans préjuger d'activités personnelles hors dépôt.

Sources : [livraison W01](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/obsidian/execution/vagues/W01-livraison.md), [mission](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/data/atlas/missions.json), [engagements](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/data/atlas/engagements.json).

### 4.6 La boucle de validation et le démarrage restent incomplets

Le chemin HTTP de notation `/api/starnet/city/rate` renvoie 405, intercepté par une route montée avant son handler. Les recettes ouvertes ne composent pas explicitement tous les éléments nécessaires à une exécution autonome : scheduler, harness externe, services et données durables. Le répertoire externe `starnet-harness` n'est pas dans le clone ; sa présence sur la station réelle reste à inventorier.

Le chemin de « production » des cellules rédige actuellement une fiche de 180 mots avec instruction de n'appeler aucun outil. Un texte produit est une catégorie de résultat valide ; il ne prouve pas une opération terrain exécutée.

Sources : [routage](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/server.mjs#L249-L428), [configuration runtime](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/config/runtime.json), [watchdog](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/scripts/watchdog.mjs#L30-L71), [production d'une fiche](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/migrations/driveCity.mjs#L220-L258).

### 4.7 La fraîcheur et les compteurs demandent un sens exact

Le registre contient 13 848 entrées sources, dont 12 712 boîtes openSenseMap, regroupées dans 43 couches. La confirmation de ces boîtes dérive d'un sondage historique de 150 boîtes. Ces nombres ne désignent pas autant d'intégrations individuellement vérifiées aujourd'hui. Une mesure ancienne et vide peut ressortir comme zéro ; une collecte récente n'est pas une mesure récente.

Les 59 454 896 lignes entreprises et 384 555 localisées appartiennent au rapport commité du 29 novembre. Ils ne représentent pas un comptage de l'instance actuelle. Plusieurs interfaces les qualifient déjà comme historiques : cette prudence est à conserver et à généraliser.

Sources : [registre](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/live/registry.mjs#L91-L116), [seed](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/live/citizenSensors.json), [adaptateur](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/live/adapters.mjs#L432-L465), [rapport de couverture](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/docs/dataset-coverage.json).

### 4.8 Le contrôle de livraison mesure encore plusieurs choses différentes

Les cinq workflows main examinés sont verts au SHA audité. Cela établit l'issue de ces contrôles. `deploy-image` construit et teste une image ; il ne déploie pas. Pages est une publication statique, dont le code annonce explicitement l'absence des services API. L'image web unique ne lance pas à elle seule hub, pipeline, StarNet et scheduler.

La branche main était non protégée et la liste de rulesets vide au contrôle. La publication Pages et la configuration Render ne dépendent pas du succès du workflow `ci`. La PR #32, encore séparée de main lors de l'audit, ajoute React/Tailwind/shadcn et une installation sans lockfile du sous-projet. Ses résultats visuels doivent être évalués séparément de la justesse des moteurs qu'elle conserve.

Enfin, le tableau de statut publié conserve quatre workflows « in_progress » issus de son build, alors que GitHub les annonce terminés avec succès. Un bandeau utilise la tête main comme « version publiée » ; ces deux identités peuvent diverger. Il faut montrer le commit construit, celui effectivement servi et le verdict daté de chaque capacité.

Sources : [CI](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/.github/workflows/ci.yml), [publication](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/.github/workflows/site.yml), [Render](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/render.yaml), [bandeau](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/site/app/statique.js#L111-L126), [instantanés](preuves/), [PR #32](https://github.com/Jazzyrux/sextant/pull/32).

## 5. Ce qui va et doit être conservé

Le build local réussit. La CI couvre construction, lint et tests. Les tests ciblés runtime, nautique/adaptateurs et MCP sont verts. Les défauts trouvés signalent des trous de contrat et de recette ; ils n'annulent pas l'utilité de ces tests.

Le rapprochement d'entreprises possède déjà des identités, des alias et de la provenance par champ. Le graphe distingue des relations observées, dérivées et déclarées. Les études quantitatives et qualitatives existent. Les classifieurs locaux et spécialisés existent aussi ; leurs métriques enregistrées demandent une qualification par usage, pas une affirmation d'absence générale de ML.

Le coffre distingue correctement propositions, observations, tests et résultats. Son ancien contexte doit rester une source historique. L'extension récente sait déjà corriger certaines interprétations périmées. La direction doit transformer ces règles en comportements transverses.

Sources : [fusion](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/agents/merge.js#L476-L516), [graphe](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/intel/graph.js#L266-L369), [études](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/intel/studyModel.js), [preuves du coffre](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/obsidian/execution/05-etat-et-preuves.md).

## 6. Priorités et ordre de dépendance

**P000 est un résultat de programme. P0 désigne ses défauts bloquants. P1 construit le pilote utile. P2 autorise le transfert et l'échelle.** Cette convention évite d'appeler tout le backlog « urgent ».

| Rang | Résultat | Condition de passage |
| --- | --- | --- |
| P000 | Cycle ATLAS complet vérifié | Observation → relations → options → décision → mission/résultat, avec preuves et limites |
| P0, lot A | Vérité des exécutions | Échec, timeout, annulation, reprise et fin obsolète correctement traités |
| P0, lot B | Vérité des affirmations | Périmètre, origine, droits et comparaison historique conformes aux données |
| P0, lot C | Validation et compteurs fidèles | Route atteignable ; manque distingué du gain ; statut lié à sa preuve |
| P1, lot D | Contrat commun et parcours | Trois familles de faits raccordées ; deux options comparées ; contraintes et inconnus visibles |
| P1, lot E | Mission persistée et instance complète | Reprise, journal, engagement, reçu ; environnement et version attestés |
| P1, lot F | Usage assisté mesuré | Un utilisateur distinct de l'implémentation rejoue et juge un cas utile |
| P2 | Second domaine puis extension | Réutilisation du noyau, coût/qualité maintenus et limites documentées |

Le [backlog opérationnel](09-backlog.json) relie ces travaux aux IDs déjà présents dans les volumes. Les 108 tâches de volume encore `a_qualifier` ne sont pas toutes rouvertes à zéro : Freebuff rapproche les réalisations et signale les divergences.

## 7. Organisation de la livraison

Les six volumes restent le référentiel d'ambition. Les six chantiers de ce dossier organisent l'exécution : runtime, données, produit, laboratoire, Starnet/économie et livraison/recette. Ils se rattachent aux fonctions déjà codées au lieu de créer six systèmes concurrents.

ChatGPT tient le cadrage, l'ordre, les critères et la revue des livrables. Freebuff implémente par petits lots. Un vérificateur distinct de l'auteur rejoue les preuves critiques. Jules arbitre les changements de finalité, les engagements externes et les dépenses sortant d'un mandat existant. Le travail réversible et la préparation déjà demandés se poursuivent sans nouvelle demande d'autorisation générale.

Limiter le travail simultané à deux lots de code indépendants et une file de revue. Chaque lot nomme son propriétaire de fichiers et son interface. Une dépendance bloquante remonte avec une proposition concrète, pendant que les travaux indépendants avancent.

## 8. Décisions de direction

1. Conserver le socle ; localiser les défauts et compléter les contrats.
2. Réparer en premier les preuves et états incorrects déjà présentés par le produit.
3. Conserver le banc d'épaves comme test de données ; construire la recette de coordination sur des capacités et contraintes adaptées.
4. Employer un calcul déterministe explicite pour la première comparaison de scénarios ; faire entrer le ML lorsque son avantage est mesuré.
5. Exiger un reçu lié au commit, aux versions de données et au run pour chaque clôture.
6. Conserver la différence entre démonstration contrôlée, usage assisté observé, opération réelle et résultat économique.
7. Évaluer la PR #32 pour ses apports et risques propres ; aucune refonte visuelle ne ferme les tickets de fiabilité inchangés dans ses moteurs.
8. Faire croître les pays, couches et cellules sur la base d'une capacité éprouvée, d'une demande et d'un coût mesuré.

Le dossier fournit des instructions exécutables. Il n'atteste pas que Freebuff les a reçues dans sa propre session, ni que les corrections sont réalisées. La première réponse attendue de l'exécutant est le relevé de référence, les reproductions et le lot de correction commencé, selon [l'ordre de travail](08-ordre-freebuff.md).
