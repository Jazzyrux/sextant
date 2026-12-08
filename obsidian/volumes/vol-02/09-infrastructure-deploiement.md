---
volume: 02
section: 9
titre: "Infrastructure et déploiement"
pages_source: [16, 17]
pages_pdf: "35, 36"
statut: proposition
theme: "Quatre plans techniques, environnements, chaîne de livraison, sauvegarde, publication"
---

# 9 — Infrastructure et déploiement

Pages 16 (à partir du titre « 9 Infrastructure et déploiement ») et 17 (jusqu'au titre « 10 Exploitation et procédures d'incident »).

## Page 16 (PDF 35) — quatre plans, socle prototype, environnements, CI/CD

**Idée.** La page sépare quatre plans techniques, propose un socle de prototype minimal, liste six environnements et décrit la chaîne de livraison.

**Chiffres et noms.** Quatre plans : contrôle, données, exécution, présentation. Socle prototype : « une base PostgreSQL et PostGIS, un stockage d'objets, une file durable et des services conteneurisés ». Six environnements : découverte, développement, bac à sable connecteur, préproduction, pilote, production. Références [5] (OpenClaw, sandboxing) et [9] (SLSA).

**Définitions.**
- Plan de contrôle : identités, politiques, budgets, registre des objets. Plan de données : « stockage versionné, base géospatiale et index ». Plan d'exécution : « travailleurs isolés et connecteurs ». Plan de présentation : « API produit et cockpit ». « Ces ensembles sont des frontières de responsabilité ; ils ne nécessitent pas immédiatement quatre plateformes complexes. »
- Socle : « Le choix précis attend l'inventaire de Starnet. » « Une séparation plus forte des régions, clients ou groupes de risques intervient lorsque les contrats, la charge ou l'exposition le justifient. » « Les données partagées publiables restent distinctes des informations privées d'un compte. »
- OpenClaw : « précise que le répertoire de travail n'est pas une frontière de sécurité ». Sa documentation de sandbox « décrit l'isolation de l'exécution des outils, indique qu'elle n'est pas parfaite et que le processus Gateway reste sur l'hôte ». Conséquence : ATLAS doit « tester les montages, le réseau, les secrets et les possibilités de sortie du bac à sable ; une option de configuration seule ne démontre pas la séparation entre clients ».
- Environnements : découverte « lit des métadonnées » ; développement « utilise des données synthétiques ou autorisées » ; bac à sable connecteur « exécute les composants candidats » ; préproduction « reproduit les contrats techniques de production sans reprendre ses secrets » ; pilote « limite utilisateurs, couches et volumes » ; production « accueille uniquement les versions promues ». « Les permissions sont provisionnées pour chaque environnement, avec une preuve de révocation. »
- CI/CD : « intégration et livraison continues ». Elle « contrôle le code et les schémas, exécute les tests pertinents, construit un artefact immuable, puis rassemble sa provenance ». Le REL contient « versions, dépendances, résultats de recette, migration, politique de droits et plan de retour arrière ». SLSA « fournit un cadre documenté de niveaux et d'attestations » ; ATLAS peut « s'en inspirer sans revendiquer un niveau atteint avant audit ».

**Décidé.** Quatre plans comme frontières de responsabilité, sans obligation de quatre plateformes. Six environnements nommés, chacun avec des permissions propres et une preuve de révocation. L'artefact livré est immuable.

**Ouvert.** L'inventaire de Starnet n'est pas fait : le socle exact reste donc une hypothèse. Le niveau SLSA visé n'est pas revendiqué. Les modalités de séparation par région ou par client ne sont pas fixées.

**Engagement.** Aucune promotion sans artefact immuable, provenance et plan de retour arrière. Aucune séparation de clients présumée à partir d'une option de configuration.

## Page 17 (PDF 36) — canari, schéma, sauvegarde, publication

**Idée.** La page décrit la promotion progressive, le changement de schéma, la sauvegarde avec ses objectifs, et les conditions de publication.

**Chiffres et noms.** Canari : « une petite part définie des usages ». Objectifs de reprise : « vingt-quatre heures de perte et quatre heures de restauration » pour une carte exploratoire ; « quinze minutes et une heure » pour des engagements opérationnels.

**Définitions.**
- Promotion : « La promotion commence par un canari, soit une petite part définie des usages. Les comparaisons portent sur erreurs, coût, latence, justesse et violations de politique. »
- Changement de schéma : « Un changement de schéma suit une phase compatible : ajout, migration contrôlée, vérification, puis retrait de l'ancien champ. » Avertissement : « Un retour de code ne répare pas une transformation destructive déjà appliquée aux données ; ce cas exige une reconstruction ou une migration inverse éprouvée. »
- Sauvegarde : elle « couvre données, configurations, catalogue, identités de service et références des secrets ». Elle est « chiffrée et séparée du compte qui exploite les services ». La conservation « suit les droits applicables ». « Un exercice de restauration mesure la durée réelle et vérifie qu'une mission peut être reconstruite, plutôt que de vérifier uniquement l'existence d'un fichier. »
- Objectifs de reprise : « Ce sont des objectifs à financer et tester, pas des garanties. Aucun service n'annonce de disponibilité ou de reprise avant mesure représentative. »
- Publication : elle exige « propriétaire, budget, droits valides, tests critiques réussis, surveillance, restauration et retrait ». « Un échec de séparation des comptes, une écriture non autorisée ou une perte de provenance bloque la promotion. » « Les fonctionnalités non essentielles peuvent attendre ; les garanties qui définissent le produit ne sont pas reportées après sa vente. »

**Décidé.** Toute promotion passe par un canari. La publication a sept conditions. Les objectifs de reprise sont des hypothèses de dimensionnement, explicites et différentes selon l'usage.

**Ouvert.** Les valeurs de 24 h / 4 h et 15 min / 1 h ne sont pas validées par une mesure. Le périmètre exact du canari n'est pas défini.

**Engagement.** Mesurer la restauration sur une mission réelle, puis financer les objectifs retenus. Ne pas vendre une garantie non mesurée.

## Ce que la section laisse à faire

- Faire l'inventaire Starnet avant de figer le socle technique (p16).
- Tester le bac à sable OpenClaw : montages, réseau, secrets, sorties (p16).
- Provisionner les permissions des six environnements avec preuve de révocation (p16).
- Exécuter un exercice de restauration et mesurer la durée réelle (p17).
- Écrire la procédure de migration de schéma en quatre phases (p17).
