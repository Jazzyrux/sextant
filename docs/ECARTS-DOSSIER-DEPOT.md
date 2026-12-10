# Écarts entre le dossier ATLAS/STARNET et le dépôt

**Date de la confrontation :** 8 décembre 2026
**Dépôt :** `Jazzyrux/sextant`, branche `main`, commit `ee9b529` du 7 décembre 2026 (11:42 UTC).
**Dossier confronté :** `ATLAS_STARNET_Dossier_complet 1.pdf`, 25 novembre 2026, six volumes, 114 pages. Le texte extrait du dépôt est `docs/ATLAS-STARNET-DOSSIER.txt` (303 357 octets).
**Nature du travail :** lecture seule. Aucun code, test ou donnée modifié. Le seul fichier ajouté est celui-ci.

## Comment lire cette note

Chaque affirmation porte une marque :

| Marque | Sens |
| --- | --- |
| **[M]** | Mesuré sur le dépôt au commit `ee9b529` : commande, import de module ou lecture de fichier. La commande est en annexe. |
| **[D]** | Déclaré dans un fichier du dépôt, avec son chemin et un extrait. Le chiffre n'a pas été re-mesuré : il vaut ce que vaut sa source. |
| **[NV]** | Non vérifié : absent du checkout, non reproductible ici, ou annoncé sans trace retrouvée. |

**Limite de lecture.** Aucune application n'a été lancée et aucun test n'a été exécuté. Un module présent ne prouve pas qu'il fonctionne. Les états d'exécution (`.gev/`, `.starnet-workspace/`) ne sont pas dans le checkout : les chiffres d'agents, de runs et de livrables sont donc **[NV]**.

---

## 0. Résumé en huit lignes

1. Le socle d'observation existe : globe, couches, registres d'entreprises, sources live, agents, facturation, modèle local. **[M]**
2. Le cœur du dossier — compiler une mission, obtenir des engagements, vérifier des preuves — n'existe pas en code. Le registre des engagements est vide. **[M]**
3. Le cockpit ATLAS existe, mais il est explicitement en lecture seule et affiche surtout la couverture de données. **[M]**
4. La feuille de route du dépôt dit elle-même qu'un seul point P0 est `live` : l'inventaire. Les trois autres sont `ready`. **[M]**
5. Le dépôt se contredit sur ses propres compteurs : 67 registres dans trois documents, 85 entrées dans le code ; 169 compétences déclarées, 232 dossiers réels. **[M]**
6. Le laboratoire et la chaîne ML du dossier (RB, ER, MC, REL, solveur, calibration) n'ont aucune trace en code. **[M]**
7. Les cellules `VEN-XX`, l'économie à 100 M USD et le multi-compte n'existent pas ; le produit vendu aujourd'hui est un abonnement Sextant en euros. **[M][D]**
8. Deux avancées annoncées dans le brief — le coffre Obsidian et les catalogues AL, D, AD — ne sont pas retrouvées dans le checkout. **[NV]**

---

## 1. Volume par volume

### Volume 01 — Vision produit et programme de validation (PDF p. 1–19)

**Couvert par le dépôt**

| Élément du dossier | Preuve | Extrait |
| --- | --- | --- |
| Une carte du monde avec des observations multi-couches | `README.md`, section « What's on the Globe » ; `src/layers/` | « Twenty-three layers and map sources. **Twenty-one have a keyless path.** » **[M]** |
| Les entreprises et établissements comme objets distincts du registre | `services/starnet/agents/worldRegisters.js` ; `docs/WORLD-REGISTERS.md` | « One entry per country. `fields` lists what the register itself publishes beyond legal identity » **[M]** |
| Un espace « mission » avec objectif, portée, budget, critères et conditions d'arrêt | `data/atlas/missions.json` | `"status": "proposal"`, `"Aucune mission n’est vendue ni réalisée."`, mission `a-decider` **[M]** |
| Un cockpit à quatre espaces (observations, capacités, projets, engagements) | `services/starnet/core/atlasCockpit.js` | « The cockpit is deliberately read-only. A mission is a proposal until a human accepts it » (l. 10) **[M]** |
| La discipline « une absence reste une absence » | `docs/ROADMAP.md` | « un fichier présent ne compte jamais comme un item livré » **[D]** |
| Une couverture datée, avec sources complètes, tronquées, bloquées ou absentes | `docs/dataset-coverage.json` | `generatedAt 2026-11-29T15:52:57.806Z`, 40 sources, 13 complètes, 4 tronquées, 3 bloquées, 9 absentes **[M]** |
| Une offre commerciale existante | `docs/COMMERCIAL.md` ; `server/billing/plans.js` | 5 plans, dont Solo 39 €/mois et Business 149 €/mois (l. 34–35) **[D]** |

**N'existe qu'en intention**

- Le **compilateur de projets** du §3 : aucune trace de moteur de contraintes, de plan candidat ou d'explication d'échec. Aucune dépendance solveur dans `package.json` (17 dépendances, aucune de contrainte). **[M]**
- Les **engagements conditionnels** du §4 : `data/atlas/engagements.json` contient `"items": []`. **[M]**
- Le **noyau capacité / permission / engagement / preuve** du §12 : les quatre mots n'apparaissent ensemble dans aucun module. Les seules occurrences sont dans `docs/ATLAS-STARNET-MEMORY.md`. **[M]**
- La **valeur de l'information** du §6, la **mémoire des interventions** du §7, la **valeur des options** du §8, les **effets de marché** du §9, l'**incubateur / maison mère** du §10, la **démonstration nautique** du §14 et l'**économie par mission** du §16 (commission 150 AUD, contribution 35 AUD) : aucun code, aucune donnée. **[M]**
- Le **pilote de 90 jours** du §15 : la feuille de route du dépôt en garde les phases, pas les missions. **[M]**

**Contredit le dépôt, ou diverge**

- Le dossier fait d'**ATLAS Missions** le premier produit (§1 et §18). Le dépôt vend un **observatoire d'entreprises par abonnement**, en euros, avec des quotas de sociétés, de questions et d'études. Les deux modèles ne peuvent pas être présentés comme le même produit lancé. **[D]** (`docs/COMMERCIAL.md`, plans ; `data/atlas/missions.json`, `status: proposal`)
- Le §13 propose PostgreSQL/PostGIS comme candidat. Le stockage principal du dépôt est **SQLite**, avec `pg` 8.23.1 en dépendance optionnelle et aucun usage de PostGIS dans le code applicatif. Ce n'est pas une faute — le dossier disait « candidat » — mais ce n'est pas l'état du dépôt. **[M]**
- Le §13 cite A2A, UCP et AP2. Aucun de ces trois protocoles n'apparaît dans le code ou les docs hors dossier. **[M]**
- Le §2 (OpenClaw comme candidat d'orchestration, volume 02 §1) n'a **aucune** occurrence hors dossier. Le dépôt utilise le harness StarNet et NVIDIA NIM. **[M]**

---

### Volume 02 — Équipes permanentes et déploiement mondial (PDF p. 20–40)

**Couvert par le dépôt**

| Élément du dossier | Preuve | Extrait |
| --- | --- | --- |
| Inventaire StarNet et matrice des responsabilités (P0, §12) | `docs/STARNET.md` ; `services/starnet/core/chantier.js` | « Le dernier passage mesure **14/14 contrôles verts** » **[D]** — non rejoué ici **[NV]** |
| Cellules pays et rôles permanents (§2, §5) | `docs/STARNET.md` | « Chefs de cellule pays | 220 », « Rôles métier des factions (9 × 220) | 1 980 » **[D]** — état runtime absent **[NV]** |
| Annuaire des registres (§5, §7) | `services/starnet/agents/worldRegisters.js` | 85 entrées importées, de `FR` à `TL` **[M]** |
| Découverte MCP (§6) | `services/starnet/agents/mcpDiscovery.js` ; `docs/MCP-DISCOVERY.md` | « lit `GET https://registry.modelcontextprotocol.io/v0.1/servers` » et conserve des **candidats** **[M]** |
| Chaîne de données et qualité (§7) | `services/starnet/agents/registerScout.js`, `bulkDirectories.js` ; `docs/dataset-coverage.json` | 40 sources, 13 complètes **[M]** |
| Équipes d'intégration et playbook (§8) | `docs/INTEGRATION-ARMY.md` ; `.agents/skills/` | « une équipe par pays », 4 rôles, aucun passage automatique à `integrated` **[D]** ; 232 `SKILL.md` **[M]** |
| File durable et exploitation (§9, §10) | `services/starnet/runtime/` ; `docs/RUNTIME.md` ; `Dockerfile`, `compose.yaml`, `deploy/` | « une file SQLite avec baux, des équipes et des plages horaires » **[D]** |
| Cockpit à quatre espaces (§3) | `services/starnet/core/atlasCockpit.js` | lecture seule, quatre espaces nommés **[M]** |

**N'existe qu'en intention**

- Le **contrat de couche `LS`** (§3.1) avec droits, fraîcheur, couverture et dates : zéro occurrence de `LayerSpec` hors dossier. **[M]**
- Le **portefeuille de seize familles de couches** (§4) : les couches existent une par une, mais aucun registre de familles avec droits et rythme. **[M]**
- Les fiches **`SC`, `CC`, `DV`** et la **machine d'états** Découvert → Qualifié → Bac à sable → Pilote → Production → Déprécié (§6.2) : la découverte MCP s'arrête au statut de candidat. **[M]**
- Le modèle de **coûts par mission et par pays**, et `ATL-FINOPS` (§11) : zéro occurrence de `finops` hors dossier. **[M]**
- Le **backlog P0/P1/P2** et les jalons 30/90/180 jours (§12) : remplacés dans le dépôt par `P0–P4`, avec un seul `live`. **[M]**

**Contredit le dépôt**

- Le dossier prévoit une **cellule pays de cinq rôles** (§5.1). Le dépôt en documente **neuf** par pays (`veille`, `recensement`, `collecte`, `enrichissement`, `juridictions`, `sources`, `macro`, `controle`, `connecteurs`). **[D]** (`docs/STARNET.md`, l. 26 ; `docs/ATLAS-STARNET-MEMORY.md`, §3)
- Le dossier dit qu'**« aucune spécification technique existante de Starnet n'a été retrouvée »** (vol. 02, §1). Le dépôt contient aujourd'hui `docs/STARNET.md`, `docs/RUNTIME.md` et `services/starnet/` avec une architecture détaillée. La prémisse du dossier est périmée. **[M]**
- **Le dépôt se contredit lui-même sur les registres.** `README.md` (l. 6), `docs/VISION.md` (l. 34) et `docs/WORLD-REGISTERS.md` annoncent **67 juridictions**. L'import de `WORLD_REGISTERS` renvoie **85 entrées**. Mieux : la répartition déclarée dans `WORLD-REGISTERS.md` — 3 + 18 + 25 + 17 + 3 — fait **66**, pas 67. **[M]**
- **Le dépôt se contredit sur les compétences.** `docs/STARNET.md` (l. 355) déclare « 169 (dernier relevé) » ; `.agents/skills/` contient **232** dossiers avec `SKILL.md`. **[M]**

---

### Volume 03 — Laboratoire, études, recherches et simulations (PDF p. 41–58)

**Couvert par le dépôt**

| Élément du dossier | Preuve | Extrait |
| --- | --- | --- |
| Des études quantitatives et qualitatives persistées | `docs/INTELLIGENCE.md` ; `services/starnet/intel/studyModel.js` | « Quantitative : comptages, effectifs, revenus… Qualitative : profils déclarés » **[D]** |
| Un contexte par sujet, versionné | `services/starnet/intel/graph.js` ; `docs/INTELLIGENCE.md` | « Re-running a study bumps its `revision` instead of overwriting it » **[D]** |
| La recherche de candidats de sources | `services/starnet/agents/researchCandidates.js` | module présent **[M]**, comportement non exécuté **[NV]** |

**N'existe qu'en intention**

- `ResearchBrief`, `ExperimentRun`, `DecisionRecord` : zéro occurrence hors dossier. **[M]**
- Les méthodes du §3 : OR-Tools, SimPy, Mesa, DoWhy — zéro occurrence hors dossier. **[M]**
- Le parcours complet du §4 (brief, protocole préenregistré, essai technique, revue indépendante, rejeu) et le contrat de simulateur du §9 : aucun code. **[M]**
- Les seuils du §16 (traçabilité 100 %, zéro fuite critique, couverture 85–95 %, précision/rappel 97 %/95 %) : aucun tableau de bord ne les calcule. **[M]**
- La répartition 60 % / 25 % / 15 % du §14 : absente. **[M]**

**Contredit le dépôt**

- Le mot **« étude »** ne désigne pas le même objet. Dans le dossier, une étude est un protocole avec hypothèse, revue et rejeu. Dans le dépôt, `POST /api/intel/studies` produit une **agrégation descriptive** de champs observés. `docs/INTELLIGENCE.md` le dit : « No model is trained; similarity and features are deterministic. » Utiliser le mot du dossier pour ce module donnerait un avancement faux. **[D]**
- Le laboratoire suppose des **données figées par version**, des partitions et une revue contradictoire. Le dépôt n'a ni `DV`, ni partition, ni revue. **[M]**

---

### Volume 04 — Intelligence du monde et apprentissage continu (PDF p. 59–76)

**Couvert par le dépôt**

| Élément du dossier | Preuve | Extrait |
| --- | --- | --- |
| Un graphe par société, avec caractéristiques et emplacements de labels | `services/starnet/intel/graph.js` ; `docs/INTELLIGENCE.md` | « `ml.features`… `labelSlots`… stay empty » **[D]** |
| Une boucle traces → dataset → modèle → mesure | `services/starnet/agents/trainingSet.js`, `localModel.js` ; `docs/ROADMAP.md` | modèle bayésien naïf, précision « 97,6 % sur 168 validation » **[D]** |
| Des modèles sectoriels et spécialistes | `services/starnet/agents/models/specialists.json`, `sector-model.json` ; `npm run train:sector`, `train:specialists` | fichiers et scripts présents **[M]** |
| La séparation entre observation, estimation et simulation | `docs/INTELLIGENCE.md`, `docs/ROADMAP.md` | « Aucune valeur manquante n'est extrapolée » ; statuts `shipped`/`partial`/`blocked` **[D]** |

**N'existe qu'en intention**

- RAG, embeddings, `ModelCandidate`, `ReleaseBundle`, évaluation indépendante, calibration, rétention, canari : zéro occurrence hors dossier. Aucun dossier `vectors/` ni `embeddings.js` dans `services/`. **[M]**
- Les jalons **M0–M4** du §6 et les seuils du §8 (95 % de précision des citations, zéro preuve future) : absents. **[M]**
- Les équipes `ATL-ML-*` et `ATL-TRUST-*` du §9 : absentes. **[M]**

**Contredit le dépôt**

- Le dossier décrit un programme de modèles **évalués sur des domaines**, avec test indépendant. Le dépôt a un modèle statistique local qui prédit **quel agent a écrit une trace**, sur des traces « très stéréotypées » ; `docs/ROADMAP.md` le dit lui-même : « ce n'est pas une preuve de généralisation à des agents inconnus ». Présenter ce modèle comme le début du volume 04 serait un abus. **[D]**
- `docs/ROADMAP.md` cite un module `vectors/embeddings.js` dans la phase 6. Ce chemin n'existe pas. **[M]** Le document décrit donc une brique non livrée.

---

### Volume 05 — Starnet et commercialisation (PDF p. 77–96)

**Couvert par le dépôt**

| Élément du dossier | Preuve | Extrait |
| --- | --- | --- |
| Des offres, des quotas et un encaissement | `server/billing/plans.js` ; `docs/COMMERCIAL.md` | « the page cannot advertise a price or a quota the API does not enforce » **[D]** |
| Stripe Checkout, portail, webhook signé | `server/billing/stripe.js` ; `docs/COMMERCIAL.md` | routes `/api/billing/*` **[D]** |
| Un site commercial séparé | supprimé | l'offre est servie par l'application (`/api/billing/plans`), une seule publication **[D]** |
| Un serveur MCP pour l'outil | `mcp/sextant-3d` | dossier présent **[M]** |
| Des mandats et une autonomie bornée | `docs/STARNET.md` | rôles, roster, revue humaine **[D]** |

**N'existe qu'en intention**

- La trajectoire **100 M USD**, les trois scénarios, les cohortes, le CAC, les 12 000 clients, les rôles `ATL-GTM-*`, les objets `Opportunity` et `Account` : absents. **[M]**
- La consolidation des ventes internes et le registre de revenus : absents. **[M]**
- Le manifeste de programme `STN.ATLAS` du §21 : absent. **[M]**

**Contredit le dépôt**

- Le dossier chiffre en **USD** (Business 300 USD/mois, Enterprise 250 000 USD/an). Le dépôt affiche des plans en **euros** (39, 149, 490 €). Les deux tableaux ne peuvent pas servir la même promesse commerciale sans décision. **[D]**
- Le scénario à 12 000 clients suppose du **multi-compte**. Le dépôt dit l'inverse : « this build has **one account per deployment** » et « Multi-tenancy is the next step before selling self-serve at scale ». La cible du volume 05 n'est donc pas atteignable avec l'architecture actuelle, même si le chiffre est hypothétique. **[D]** (`docs/COMMERCIAL.md`)

---

### Volume 06 — Réseau indépendant d'exploitation (PDF p. 97–114)

**Couvert par le dépôt**

| Élément du dossier | Preuve | Extrait |
| --- | --- | --- |
| Des cellules avec identité, mémoire et quota | `docs/STARNET.md` | « 224 cellules : 220 cellules pays, 2 cellules internationales, la cellule `nuit` et la cellule `FORGE` » **[D]** |
| Une allocation de travail par cellule | `services/starnet/core/city.js` ; `services/starnet/runtime/` | modules présents **[M]** |

**N'existe qu'en intention**

- Les cellules **`VEN-XX`**, `STN-VENTURES`, `STN-CAPITAL`, l'incubateur, la maison mère, les enveloppes budgétaires, la réplication, les huit rôles par cellule et le trading : zéro occurrence de `VEN-` hors `data/starnet/roadmap.json`. **[M]**
- Les scénarios à 1 M USD par cellule (services, commerce, données) et le portefeuille à 100 M USD : absents. **[M]**

**Contredit le dépôt**

- **Le mot « cellule » est un homonyme.** Dans le dépôt, une cellule est une **cellule pays d'agents** (220 pays + 4 cellules spéciales). Dans le dossier, une cellule `VEN-XX` est une **unité économique** avec clients, comptes et budget. Compter les 224 cellules du dépôt comme les cellules du volume 06 serait une erreur de lecture. **[D]**
- Le dossier prévoit **huit rôles** par cellule d'activité et 680 identités à 85 cellules. Le dépôt n'a aucun de ces rôles. **[M]**

---

## 2. Écarts classés par importance

### E1 — Critique : le moteur de mission n'existe pas

Le dossier définit le produit par la compilation d'une demande en opérations, puis par des engagements conditionnels et des preuves (§3, §4, §12). Le dépôt n'a ni solveur, ni capacité, ni permission, ni engagement, ni preuve.
**Preuve :** `data/atlas/engagements.json` → `"items": []` ; `data/atlas/missions.json` → `"status": "proposal"`, `"engagements": []`, `"evidence": []` ; zéro occurrence de `LayerSpec`, `ResearchBrief`, `ExperimentRun`, `ModelCandidate`, `ReleaseBundle`, `DecisionRecord` hors dossier ; aucune dépendance de contrainte parmi les 17 de `package.json`. **[M]**

### E2 — Critique : le produit vendu n'est pas celui du dossier

Le dossier fait d'ATLAS Missions le premier produit. Le dépôt vend un abonnement d'observatoire, en euros, avec des quotas de données. Aucune mission n'est vendue ni réalisée.
**Preuve :** `docs/COMMERCIAL.md` (plans 0/39/149/490 €, l. 34–35) ; `data/atlas/missions.json` (« Aucune mission n'est vendue ni réalisée »). **[D][M]**

### E3 — Critique : la feuille de route se lit comme plus avancée qu'elle ne l'est

Un lecteur pressé peut voir « P0 inventaire live » et conclure que le programme est lancé. Le dépôt dit l'inverse : un seul point est `live`, trois sont `ready`, P1–P4 sont `planned`. Le dossier lui-même dit que le pilote de 90 jours n'est pas une promesse.
**Preuve :** `data/starnet/roadmap.json` (`inventaire-starnet: live`, `mission-pilote: ready`, `premiere-chaine-pays: planned`) ; `docs/STARNET.md` (« Le seul point P0 mesuré `live` est l'inventaire (`14/14`) »). **[M][D]**

### E4 — Élevé : les compteurs documentés contredisent le code

Trois documents disent 67 registres ; le code en a 85. Un document dit 169 compétences ; le dossier en contient 232. La répartition publiée des 67 fait 66. Ces écarts sont petits, mais ils minent la règle « chaque chiffre a une source ».
**Preuve :** `README.md` l. 6 ; `docs/VISION.md` l. 34 ; `docs/WORLD-REGISTERS.md` ; import de `WORLD_REGISTERS` → 85 ; `docs/STARNET.md` l. 355 ; `find .agents/skills -name SKILL.md` → 232. **[M]**

### E5 — Élevé : le laboratoire et la chaîne ML du dossier sont absents

Les volumes 03 et 04 reposent sur des objets (`RB`, `ER`, `MC`, `REL`), des méthodes (OR-Tools, SimPy, Mesa, DoWhy), une revue indépendante et une calibration. Rien de cela n'existe. Les « études » du dépôt sont des agrégations descriptives ; le modèle local prédit l'auteur d'une trace, pas l'état du monde.
**Preuve :** zéro occurrence des objets et des méthodes hors dossier ; `docs/INTELLIGENCE.md` (« No model is trained ») ; `docs/ROADMAP.md` (précision 97,6 % sur 168 traces, non généralisable). **[M][D]**

### E6 — Élevé : l'état d'exécution n'est pas reproductible depuis le dépôt

Les chiffres qui impressionnent — 3 534 agents, 220 factions, 14/14 contrôles, 23 runs — viennent de `.gev/` et `.starnet-workspace/`, absents du checkout. Ils ne peuvent pas être vérifiés ici. La note ne les reprend donc pas comme des faits acquis.
**Preuve :** `ls -d .gev .starnet-workspace` → absents ; `docs/STARNET.md` et `docs/ATLAS-STARNET-MEMORY.md` les déclarent à une date donnée. **[M][NV]**

### E7 — Moyen : le second moteur économique et le multi-compte sont hors d'atteinte

Les cellules `VEN-XX`, les budgets d'activité et le scénario à 100 M USD n'ont aucune trace. Le produit est mono-compte par déploiement. Le volume 06 ne peut donc pas être « déjà couvert » par les 224 cellules pays.
**Preuve :** `VEN-` uniquement dans `data/starnet/roadmap.json` ; `docs/COMMERCIAL.md` (« one account per deployment »). **[M][D]**

### E8 — Moyen : deux avancées annoncées ne sont pas dans le dépôt

Le brief cite un **coffre Obsidian** et des **catalogues de registres AL, D, AD livrés**. Le checkout ne contient ni occurrence d'« Obsidian », ni entrée `AL` ou `AD` dans `WORLD_REGISTERS` (l'entrée allemande est `DE`), ni dossier de catalogue par pays.
**Preuve :** `grep -ril obsidian` → 0 ; import de `WORLD_REGISTERS` → pas de `AL`, pas de `AD`, `DE` présent ; aucun dossier `catalogues/` ou `registres/`. **[M][NV]** — ces éléments peuvent exister hors dépôt (vault local, état runtime). Ils ne peuvent pas être comptés comme livrés ici.

---

## 3. Cinq prochaines actions

L'ordre va du moins risqué au plus structurant. Chaque action a un périmètre fermé, un résultat attendu et une vérification.

### A1 — Figer un état de référence mesuré, et corriger les compteurs documentés

**Périmètre :** `README.md`, `docs/VISION.md`, `docs/WORLD-REGISTERS.md`, `docs/STARNET.md`. Documents seulement. Aucun code.
**Résultat attendu :** chaque chiffre publié porte sa commande et sa date ; 67 devient 85 (ou la liste est réduite à 85 expliqués) ; 169 devient 232 ; la répartition des labels totalise le bon nombre ; les chiffres runtime sont marqués « relevé daté, non reproductible ».
**Vérification :** relancer les commandes de l'annexe A et comparer aux textes. `node -e "import('./services/starnet/agents/worldRegisters.js').then(m=>console.log(m.WORLD_REGISTERS.length))"` doit afficher 85 ; `find .agents/skills -name SKILL.md | wc -l` doit afficher 232.

### A2 — Écrire trois fiches de mission candidates, sans engagement

**Périmètre :** `data/atlas/missions.json` et un nouveau `docs/MISSION-PILOTE.md`. Aucun appel externe, aucune donnée réelle de client.
**Résultat attendu :** trois candidats (nautisme, automatisation B2B, autre) avec pour chacun : demande, couche, sources, mandant, budget, échéance, critère d'acceptation, condition d'arrêt. `engagements` et `evidence` restent vides. Le statut reste `a-decider` jusqu'au choix de Jules.
**Vérification :** `node -e "JSON.parse(require('fs').readFileSync('data/atlas/missions.json'))"` passe ; le cockpit en lecture seule affiche `missions: 3` et `openEngagements: 0` ; aucune fiche ne contient d'engagement.

### A3 — Poser le noyau capacité → permission → engagement → preuve, en lecture seule

**Périmètre :** un module de validation et un schéma, sans écriture externe, sans paiement, sans réservation. Les quatre objets du dossier §12, avec leurs champs obligatoires et leurs statuts.
**Résultat attendu :** un engagement sans preuve est refusé ; une capacité déclarée n'est pas une réservation ; une permission expirée est refusée. Le registre reste vide tant qu'aucun humain n'a accepté.
**Vérification :** un test unitaire refuse les trois cas ci-dessus et accepte un engagement complet ; `atlasCockpitSnapshot().summary.openEngagements` reste `0` sur les données actuelles.

### A4 — Formaliser le contrat de couche et l'appliquer à trois couches du pilote

**Périmètre :** un document de contrat `LS` et trois fichiers de couche (une couche géographique, une couche entreprises, une couche disponibilité). Pas de nouvelle source, pas de nouvelle licence.
**Résultat attendu :** chaque couche déclare source, licence, couverture, fraîcheur, dates `valid_time` et `known_at`, droits par usage et comportement en cas de source absente. Le cockpit cite la version de chaque couche.
**Vérification :** un validateur refuse une couche sans licence ou sans date de connaissance ; les trois couches passent ; le rapport de couverture affiche la version employée.

### A5 — Rendre l'état d'exécution reproductible par un instantané daté

**Périmètre :** un export en lecture seule des compteurs utiles (agents, cellules, runs, livrables, sources) vers un fichier daté, avec la commande et l'heure. Aucune donnée privée, aucun secret.
**Résultat attendu :** un fichier `docs/ETAT-2026-12-XX.md` (ou JSON) qui permet de refaire la mesure, et des documents qui le citent au lieu de répéter des chiffres sans date.
**Vérification :** régénérer l'instantané deux fois donne les mêmes compteurs à la même heure ; un chiffre sans source dans les docs est signalé par une recherche simple.

---

## 4. Décisions qui n'appartiennent qu'à Jules

Ces choix ne peuvent pas être tranchés par le dépôt ni par un agent. Ils conditionnent les cinq actions.

1. **Produit principal.** ATLAS Missions (coordination vendue à la mission), Sextant (abonnement d'observatoire) ou les deux avec un ordre explicite ? Le dépôt vend aujourd'hui Sextant ; le dossier propose Missions.
2. **Mission pilote.** Quel pays, quelle verticale (nautisme ou automatisation), quel mandant, quel budget, quelle échéance ? Le dossier laisse l'Australie et le nautisme en hypothèse ; `data/atlas/missions.json` laisse le statut `a-decider`.
3. **Abandons.** Quelles briques du dossier sont abandonnées ou reportées : OpenClaw, cellules `VEN-XX`, trading, laboratoire, cible 100 M USD, multi-compte ? Un abandon écrit vaut mieux qu'une intention qui traîne.
4. **Coffre Obsidian.** Est-il une source de vérité du projet, un espace privé hors dépôt, ou un ancien chantier ? Faut-il l'importer, le citer ou l'oublier ?
5. **Cellules pays.** Garder 220 cellules d'agents, les réduire à quelques pays, ou les séparer des cellules économiques ? Le coût de calcul et de revue dépend de cette réponse.
6. **Tarification et multi-compte.** Garder les plans en euros, passer à un modèle par mission, ou financer le multi-compte avant toute vente à l'échelle ?
7. **Priorité.** Accepter l'ordre A1 → A5, ou imposer un autre ordre (par exemple A2 avant A1) ? Cela fixe ce qui est retardé.
8. **Responsable humain.** Qui accepte une mission, qui signe un engagement et qui tient la revue indépendante ? Le dossier l'exige ; le dépôt laisse la place vide.

---

## Annexe A — Mesures reproduites

Toutes les commandes ont été lancées dans `/workspace/chats/4ef52a70b885c9d82fd789b2`, sur `main` au commit `ee9b529`.

| Mesure | Commande | Résultat |
| --- | --- | --- |
| Taille du dépôt | `git ls-tree -r --name-only origin/main \| wc -l` | 4 155 fichiers |
| Dernier commit | `git log -1 --format='%ci %h %s' origin/main` | `2026-12-07 11:42:07 +0000 ee9b529 fix(i18n)…` |
| Registres | `node -e "import('./services/starnet/agents/worldRegisters.js').then(m=>console.log(m.WORLD_REGISTERS.length))"` | 85 |
| Pays AL / AD / DE | `grep -c "country: 'AL'" …` | 0 / 0 / 1 (`DE`) |
| Compétences | `find .agents/skills -name SKILL.md \| wc -l` | 232 |
| Flux live | `node -e "…sources.json…"` | 1 135 flux + 12 712 capteurs = 13 847 |
| Couverture | `docs/dataset-coverage.json` | 40 sources, 13 complètes, 4 tronquées, 3 bloquées, 9 absentes ; 59 823 837 lignes au recensement ; 59 454 896 au carnet ; 384 555 localisées |
| Missions | `data/atlas/missions.json` | 1 mission, `a-decider`, 0 engagement, 0 preuve |
| Engagements | `data/atlas/engagements.json` | `items: []` |
| Jalons P0 | `data/starnet/roadmap.json` | 1 `live`, 3 `ready`, P1–P4 `planned` |
| Phases roadmap | `data/roadmap/*.json` | 8 phases, 98 items |
| Dépendances | `package.json` | 17 dépendances, `pg` 8.23.1, aucun solveur |
| Objets du dossier | `grep -rIl LayerSpec\|ResearchBrief\|…` | 0 occurrence hors dossier |
| OpenClaw | `grep -rIl OpenClaw` | 0 hors dossier |
| `VEN-` | `grep -rIl 'VEN-'` | 1 fichier : `data/starnet/roadmap.json` |
| Obsidian | `grep -ril obsidian` | 0 |
| État runtime | `ls -d .gev .starnet-workspace` | absents |

**Note sur les chiffres du dépôt.** Les compteurs de `docs/dataset-coverage.json` sont datés du 29 novembre 2026. Ils sont lus dans le fichier, pas recalculés. Ils peuvent avoir changé depuis.

## Annexe B — Ce qui reste non vérifié

- Le fonctionnement réel de l'application, des couches, du cockpit et de la facturation : aucun serveur lancé, aucun test exécuté.
- Les 3 534 agents, 220 factions, 224 cellules, 14/14 contrôles, 23 runs et 97,6 % de précision : déclarés dans `docs/STARNET.md` et `docs/ROADMAP.md`, non reproductibles sans `.gev/` et `.starnet-workspace/`.
- Le coffre Obsidian et les catalogues AL, D, AD annoncés dans le brief : non retrouvés dans le checkout. Ils peuvent exister hors dépôt.
- La conformité du texte joint au PDF du dépôt : les deux versions existent (305 516 octets pour le texte joint, 303 357 pour `docs/ATLAS-STARNET-DOSSIER.txt`) ; aucune comparaison caractère par caractère n'a été faite.
- Les prix, marges, budgets et scénarios du dossier : ce sont des hypothèses de conception, explicitement fictives ou proposées. Ils ne sont pas des engagements.
