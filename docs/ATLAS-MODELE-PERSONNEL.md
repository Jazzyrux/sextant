# ATLAS — modèle personnel de politique d’appels d’outils

Modèle compact entraîné pour de vrai sur CPU à partir des catalogues réels du dépôt, branché dans le MCP maison (`mcp/sextant-3d/server.mjs`) et dans le chat agent (`/api/ai/chat`) avec repli propre. Aucune réponse n’est écrite en dur : le modèle lit des traits de la demande et des poids versionnés, et le serveur MCP / le Worker ne contiennent aucun identifiant de couche, de cas ou de lieu.

## 1. Audit chiffré (18 décembre 2026)

Machine de travail : 4 vCPU, 15 GiB de RAM, 29 GiB libres, pas de GPU (`nvidia-smi` absent). Python 3.12.3 avec pip 24, mais **aucun paquet d’apprentissage installé** (ni numpy, ni PyTorch, ni ONNX, ni scikit-learn). Node 24.22.1, gcc/g++ présents. Aucun téléchargement de modèle géant n’a été fait : le réseau n’était pas nécessaire.

Existant du dépôt : MCP maison `mcp/sextant-3d/server.mjs` (48 tests), chat agent `/api/ai/chat` dans `scripts/site-worker.mjs`, runtime d’outils `scripts/atlas-ai-outils.mjs`, simulation `scripts/atlas-simulation.mjs`, catalogue de cas `public/atlas/catalogue-cas/` (10 000 cas, 20 familles, 52 sources), couches 207, 13 848 sources live en 70 shards, 239 skills, 8 serveurs MCP, 6 connecteurs. Le corpus d’invention v2 (`data/atlas/invention/cases-pass-01.jsonl`) contient **3 200 cas français** `ATLX-000001` à `ATLX-003200` avec le référentiel `scripts/atlas-cases-metiers.mjs` (80 secteurs, 5 contraintes métier réelles par secteur, soit 400 contraintes). Historique : v2 `3bab6cbb`, consolidation des têtes faibles v3 `813dd03a`. Cette étape produit le modèle v4 et mesure pour la première fois la généralisation sur des formulations libres hors gabarits.

Options crédibles :
- Python/PyTorch : impossible sans installer de grosses dépendances et sans GPU pour un modèle de langage ; écarté.
- Petit modèle de politique en Node.js pur, sans dépendance : traits creux hachés + têtes linéaires softmax, SGD déterministe, poids JSON versionnés. C’est la voie retenue : réellement entraînée, reproductible, ~8,7 Mo, inférence en quelques millisecondes, utilisable dans le Worker sans `fs`.

## 2. Jeu de données (`scripts/atlas-modele-dataset.mjs`)

Généré dynamiquement depuis les référentiels réels, graine `20261218` :
- couches : `public/data/atlas-zones/inventory.json`, `public/data/layers/index.json`, catalogue IA et flux zone/WFS (routes de `AI_ROUTE_WHITELIST`, référentiels `ZONE_REFERENTIAL_NAMES`, calculs `COMPUTE_ROUTES`) ;
- cas : les 10 000 cas de `public/atlas/catalogue-cas/` (simulation et recherche de cas) et les 3 200 cas français du corpus d’invention v2 lus via `data/atlas/invention/index.json` ; le lecteur conserve `acteur`, `secteur`, `type_demande`, `contrainte_determinante`, `contraintes_metier`, `zone`, `type_calcul`, `sortie_attendue`, `sources`, `difficulte` et n’accepte que `langue === 'fr'` ;
- sources : 52 sources du catalogue des cas, connecteurs, serveurs MCP, 239 skills et un échantillon déterministe de 90 sources live (6 shards sur 70) ;
- découverte automatique de tout corpus JSON/JSONL supplémentaire sous `public/atlas/` et sous `data/atlas/invention/`.

Enrichissement v4 (toujours dérivé des catalogues ou des champs réels, aucune table écrite à la main) :
- `simulation-invention` : chaque cas cible `atlas_simulation` avec `{ type: type_calcul, zone: zone }`. Jusqu’à **6 variantes d’entraînement par cas** (dérivées de `sortie_attendue`, du type découpé en mots, de l’acteur, du secteur et des libellés/effets des contraintes métier). La sixième variante, nouvelle en v4, ajoute les mots des contraintes métier (libellé, effet, autres contraintes) pour relier le vocabulaire du métier au type de calcul. Ces variantes vont **uniquement au train** : la validation invention reste les 474 demandes réelles du corpus. **17 996 variantes** retenues.
- `skill` : 13 formulations déterministes par skill (239 skills), dont 5 formes naturelles sans le mot « skill » (`Exécute …`, `Lance …`, `Applique …`, `Utilise …`, `Déclenche …`) → **3 107 exemples** (466 en validation).
- `lecture-couche` : 8 formulations × 2 communes réelles par couche (207 couches) → **3 296 exemples** (456 en validation), dont `Montre les données … pour …`, `Sors les données … sur …`, `Donne-moi … à …`.
- `recherche-couches` : 9 formulations par couche + variante géométrie → **2 014 exemples** (281 en validation).
- `affichage-zone` : formulations `Affiche … dans …`, `Montre … sur …`, `Affiche la couche … sur …`, `Affiche <court> dans le <département sans code>` pour les couches WFS/flux → **5 656 exemples** (893 en validation).
- `action-carte` : **2 856 exemples** (416 en validation) ; `cadrage` : **1 230** (173) ; `geocodage` : **1 025** (143) ; `fiche-lieu` : **820** (110) ; `selection-couche` : **618** (83) ; `cas-recherche` : **3 414** (506) ; `simulation-cas` : **10 500** (1 608) ; `trajet` : **58** (7).
- `liste-couches` : **115 formulations** (**21 en validation**) ; `referentiels` : 40 formulations × 2 référentiels réels (`naf`, `effectif`) = **80 exemples** (**13 en validation**). Ces deux familles ont maintenant plusieurs formulations réelles de validation chacune.

Résultat final : **58 715 exemples** (**52 713 train / 6 002 validation** strictement séparés), dont 40 719 exemples de base et 17 996 variantes d’invention en train. 1 095 doublons ignorés, 20 conflits écartés, 12 exemples de validation déplacés en train car étiquettes jamais vues en train. Les 21 outils sont couverts, avec 19 gabarits, 1 676 classes `cible` par outil (dont 42 pour `atlas_simulation`) et 439 classes `cible2`. Les identifiants `ATL-xxxxx` sont recopiés depuis la demande (mécanisme de copie générique).

Empreintes SHA-256 : train `756d38caed8066e782dc6adc4f59248d956d3757f6905f32256dc7d1a0e5fb35`, validation `73d4d91cfd21946bae1029067a4525dae076c162dd4fb497fe011c18a47fba06`.

### Jeu de validation « hors gabarits »

`scripts/atlas-modele-hors-gabarits.mjs` construit un jeu séparé de **180 formulations libres** (français naturel, abréviations, ordres variés, noms réels de couches, de skills, de départements, de communes et de référentiels), publié dans `public/data/atlas-policy/validation-hors-gabarits.jsonl` (SHA-256 `8ece09817a744ec81ec4a073fb3057193d74e4a3541b256f9172d7e7c320bee5`). Aucune table de réponses n’est écrite à la main : chaque étiquette est dérivée de l’entrée réelle choisie dans le catalogue, le corpus d’invention ou les référentiels (outil, couche, paramètres). Le jeu couvre 15 familles : `simulation-invention` 42 (un cas réel par type de calcul), `skill` 28, `lecture-couche` 20, `liste-couches` 15, `recherche-couches` 15, `referentiels` 15, `affichage-zone` 14, et 4 ou 3 exemples pour `action-carte`, `cadrage`, `cas-recherche`, `fiche-lieu`, `geocodage`, `selection-couche`, `simulation-cas`, `trajet`. Il est **jamais ajouté au train** ni à la validation i.i.d. ; les tests vérifient l’absence de recouvrement normalisé avec le train et la validation i.i.d.

Le score du modèle v3 (`813dd03a`) a été mesuré sur ce jeu **avant toute modification** du modèle ou du runtime : **65,00 % de combinaisons exactes**, 71,11 % outil, 66,11 % paramètres, 42 replis. C’est la référence honnête de généralisation.

## 3. Entraînement réel (`scripts/train-atlas-policy.mjs`)

Architecture : 5 têtes softmax linéaires sur traits creux hachés (unigrammes + bigrammes + **4-grammes de caractères des mots de 5 lettres ou plus**, dimension **512**), soit `outil` (21 classes), `couche` (207), `parametres`/gabarit (19), `cible` par outil (total 1 676), `cible2` par outil (total 439), soit 2 362 classes. Les n-grammes de caractères sont calculés de la même façon en entraînement et en inférence (`scripts/atlas-ai-outils.mjs`) : ils partagent des traits entre variantes lexicales, pluriels et fautes légères, sans table en dur. Prior de copie générique sur `cible`/`cible2` : bonus 2,5 si la forme normalisée de l’étiquette (ou sa partie après un préfixe `repo:`, `atlas:`…) est dans la demande, ou si tous ses mots significatifs y sont (pluriel simple et préfixe de mot acceptés). SGD déterministe, lr initial 0,8, 30 époques, seuil de confiance 0,45.

Commande : `node scripts/train-atlas-policy.mjs` (génère le jeu, entraîne, réévalue le modèle sérialisé et relu, puis mesure les deux validations). Durée mesurée : **456,0 s** sur 4 vCPU. Poids : `public/data/atlas-policy/policy-model.json` (8 668 053 octets, version `atlas-policy-1.1.0`, `entraineLe` 2026-12-18T04:35:13.806Z). Rapport : `public/data/atlas-policy/training-report.json` (contient les métriques des deux validations).

### Validation i.i.d. (6 002 exemples, même générateur que le train)

Avant / après poids nuls → v4 :

| Mesure | Avant (poids nuls) | v4 | Gain |
| --- | ---: | ---: | ---: |
| Exactitude outil | 8,43 % | 99,97 % | +91,54 pts |
| Exactitude couche | 0,19 % | 100,00 % | +99,81 pts |
| Exactitude gabarit | 0,35 % | 99,97 % | +99,62 pts |
| Paramètres exacts | 0,35 % | 99,90 % | +99,55 pts |
| Combinaison (outil + couche + paramètres) | 0,00 % | **99,90 %** | +99,90 pts |
| Replis (confiance < 0,45) | — | 16 | — |

Comparaison directe **sur cette même validation de 6 002 exemples** entre le modèle v3 (`813dd03a`, évalué avec son runtime d’origine) et le modèle v4 :

| Mesure | Modèle v3 | Modèle v4 | Écart |
| --- | ---: | ---: | ---: |
| Exactitude outil | 91,62 % | 99,97 % | +8,35 pts |
| Exactitude couche | 99,95 % | 100,00 % | +0,05 pt |
| Exactitude gabarit | 93,29 % | 99,97 % | +6,68 pts |
| Paramètres exacts | 92,04 % | 99,90 % | +7,86 pts |
| Combinaison | 90,95 % | **99,90 %** | +8,95 pts |
| Replis | 310 | 16 | −294 |

Le modèle v3 faisait 99,98 % sur l’ancienne validation de 5 092 exemples ; la validation v4 est plus grande et contient de nouvelles formulations naturelles (formes libres de `skill`, `lecture-couche`, `recherche-couches`, `liste-couches`, `referentiels`, etc.). La comparaison v3 → v4 ci-dessus est donc faite sur le même jeu élargi.

Détail par famille (combiné %, v3 → v4, validation i.i.d. 6 002) :

| Famille | n val | v3 | v4 |
| --- | ---: | ---: | ---: |
| skill | 466 | 89,70 % | 100,00 % |
| lecture-couche | 456 | 63,16 % | 100,00 % |
| recherche-couches | 281 | 66,55 % | 100,00 % |
| liste-couches | 21 | 90,48 % | 95,24 % |
| référentiels | 13 | 61,54 % | 92,31 % |
| simulation-invention | 474 | 99,79 % | 99,58 % |
| affichage-zone | 893 | 100,00 % | 100,00 % |
| action-carte | 416 | 96,15 % | 100,00 % |
| géocodage | 143 | 65,73 % | 100,00 % |
| fiche-lieu | 110 | 53,64 % | 100,00 % |
| sélection-couche | 83 | 38,55 % | 100,00 % |
| cadrage | 173 | 96,53 % | 100,00 % |
| cas-recherche | 506 | 99,80 % | 100,00 % |
| simulation-cas | 1 608 | 97,14 % | 100,00 % |
| trajet | 7 | 28,57 % | 71,43 % |
| simulation-parametres | 283 | 100,00 % | 100,00 % |
| recherche-sources | 69 | 100,00 % | 100,00 % |

Il reste **6 erreurs sur 6 002** : 2 cas d’invention réels (`zap_artificialisation` prédit `tarification_zoned` sur l’Orne ; `reseau_logistique` prédit `reseau_partenaires` au Texas), 1 formulation de référentiel (`C’est quoi comme table naf ?`), 2 formulations de trajet (`Trajet de … à …`, `Itinéraire de … vers …`) et 1 formulation de liste (`Affiche le catalogue complet`). La dernière erreur v3 connue, `stress_foncier` sur le cas d’Aveyron, est corrigée (type et zone exacts, sans repli). En revanche, la famille invention passe de 99,79 % à 99,58 % : une erreur corrigée, deux nouvelles erreurs, à signaler honnêtement.

### Validation hors gabarits (180 formulations libres, jamais dans le train)

Avant / après poids nuls → v4, puis comparaison v3 → v4 sur le même jeu :

| Mesure | Avant (poids nuls) | Modèle v3 | Modèle v4 | Écart v3 → v4 |
| --- | ---: | ---: | ---: | ---: |
| Exactitude outil | 2,22 % | 71,11 % | 88,33 % | +17,22 pts |
| Exactitude couche | 7,02 % | 100,00 % | 100,00 % | 0 pt |
| Exactitude gabarit | 8,33 % | 71,67 % | 86,11 % | +14,44 pts |
| Paramètres exacts | 8,33 % | 66,11 % | 81,67 % | +15,56 pts |
| Combinaison | 0,00 % | 65,00 % | **81,67 %** | +16,67 pts |
| Replis | — | 42 | 18 | −24 |

Détail par famille hors gabarits (combiné %, v3 → v4) :

| Famille | n | v3 | v4 |
| --- | ---: | ---: | ---: |
| simulation-invention | 42 | 92,86 % | 100,00 % |
| skill | 28 | 78,57 % | 96,43 % |
| lecture-couche | 20 | 40,00 % | 75,00 % |
| recherche-couches | 15 | 20,00 % | 46,67 % |
| liste-couches | 15 | 66,67 % | 80,00 % |
| référentiels | 15 | 40,00 % | 86,67 % |
| affichage-zone | 14 | 85,71 % | 100,00 % |
| action-carte | 4 | 100,00 % | 75,00 % |
| cadrage | 4 | 100,00 % | 100,00 % |
| cas-recherche | 4 | 75,00 % | 75,00 % |
| fiche-lieu | 4 | 25,00 % | 50,00 % |
| géocodage | 4 | 50,00 % | 75,00 % |
| sélection-couche | 4 | 25,00 % | 25,00 % |
| simulation-cas | 4 | 25,00 % | 25,00 % |
| trajet | 3 | 33,33 % | 0,00 % |

Le jeu hors gabarits gagne **+16,67 points** de combinaison exacte et passe de 42 à 18 replis, avec 100 % en invention, affichage-zone et cadrage. Il reste **33 formulations en échec sur 180** (18,33 points) : surtout `recherche-couches` (8 échecs sur 15 : gabarit `q` confondu avec `layerId`/`place` ou outil `atlas_select_layer`), `lecture-couche` (5 sur 20 : formes naturelles sans le mot « couche » ou ordre inversé), `liste-couches` (3 sur 15), `référentiels` (2 sur 15), `trajet` (3 sur 3 : les deux extrémités `from` et `to` ne sont pas distinguées par la copie générique), `sélection-couche` (3 sur 4), `simulation-cas` (3 sur 4), `fiche-lieu` (2 sur 4), et 1 échec chacun pour `action-carte`, `cas-recherche`, `geocodage` et `skill`. Les effectifs de ces petites familles (3 ou 4 exemples) rendent leurs pourcentages très sensibles à une seule erreur.

## 4. Branchement

### MCP maison (`mcp/sextant-3d/server.mjs` + `modelePersonnel.mjs`)

- Outil `atlas_modele_personnel { demande, seuil_confiance? }` : lit `public/data/atlas-policy/policy-model.json` (ou `ATLAS_POLICY_MODEL`), rend `{ etat:'ok', disponible, repli, raison, proposition:{ outil, couche, parametres, confiance:{ globale, outil, couche, parametres, cible }, alternatives }, modele:{ nom, version, chemin, fiche }, conseil?, source, path }`.
- Si le fichier est absent, illisible ou invalide : `etat:'ok'`, `disponible:false`, `repli:true`, `raison:'modele_indisponible'`, `proposition:null`, `conseil` vers les outils ordinaires ; l’erreur MCP (`isError`) n’est pas déclenchée, le reste du serveur continue.
- Si la confiance est sous le seuil : `proposition` rendue quand même, `repli:true`, `raison:'confiance_faible'`, `conseil` de vérification.
- Ressource `atlas://modele-personnel` : fiche JSON (version, architecture, classes, métriques avant/après, chemins, usage). En cas de modèle absent : contenu `indisponible` honnête.

### Chat agent (`scripts/site-worker.mjs`)

- Outil déclaré dans le catalogue `aiToolCatalog`, dans `aiChatToolDefinitions` (filtrable par `enabledTools`) et exécuté par `aiModelePersonnelExecuter` via le runtime pur `scripts/atlas-ai-outils.mjs` (aucun `fs` dans le Worker : lecture de l’asset `/data/atlas-policy/policy-model.json` par `env.ASSETS.fetch`). Non modifié par cette étape.
- Provenance par défaut `atlas_modele_personnel` → `/data/atlas-policy/policy-model.json`.
- Même contrat de repli que le MCP : `ok:true` avec `disponible:false` / `repli:true` et `conseil` si le modèle manque ou si la confiance est faible ; le chat poursuit normalement, l’outil n’est jamais bloquant.
- Le prompt système invite à appeler `atlas_modele_personnel` pour une demande complexe, puis à poursuivre avec `atlas_search_layers` et les outils ordinaires si `repli:true`.

## 5. Tests et vérifications

- `tests/atlas-modele-personnel.test.mjs` : génération déterministe, séparation train/validation, couverture des 21 outils, lecture du corpus d’invention v2 (3 200 cas français uniquement, 400 contraintes métier, 42 types, 14 décisions, cible `{type, zone}` exacte), variantes d’invention en train seulement rattachées à des couples type+zone réels, couverture élargie de `skill`, `lecture-couche`, `recherche-couches`, `liste-couches`, `referentiels` (total et validation, 21 et 13 exemples de validation), jeu hors gabarits déterministe et séparé (aucun recouvrement normalisé avec le train ni la validation i.i.d., étiquettes dérivées des catalogues/corpus réels), métriques des deux validations dans le modèle et le rapport, zéro identifiant hardcodé, poids et métriques versionnés, inférence réelle (WFS Landes, flux zone DVF Landes, simulation avec copie `ATL-00001`, cas d’invention v2, `stress_foncier` d’Aveyron corrigé, skill repo copié génériquement, formulation libre de skill sans le mot « skill », paraphrase libre « Affiche les routes du département des Landes » résolue), repli confiance faible / modèle absent, outil et ressource MCP, outil chat en SSE avec modèle présent puis absent.
- `mcp/sextant-3d/server.test.mjs` : liste d’outils (`atlas_modele_personnel`), appel réel, ressource `atlas://modele-personnel`, repli modèle absent (`ATLAS_POLICY_MODEL`) et confiance faible.
- Vérifications de l’étape v4 exécutées le 18 décembre 2026 : ciblés `tests/atlas-modele-personnel.test.mjs` 5/5 ; MCP `node --test mcp/sextant-3d/*.test.mjs` 48/48 ; suite complète `node scripts/run-unit-tests.mjs` : 36/36 lots, 15 102 tests, 15 097 pass, 0 échec, 5 ignorés, code de sortie 0 ; `npm run lint`, `npm run lint:atlas`, `npm run check:boundaries`, `npm run build` tous verts ; apprentissage écrit dans le coffre via `coffre_apprendre` et `apprentissages-index.mjs --check` à jour.

## 6. Limites et restes honnêtes

- Ce n’est **pas un modèle de langage** : c’est un petit classifieur linéaire de politique d’appels d’outils. La validation i.i.d. à 99,90 % mesure des formulations issues des générateurs ; la mesure de généralisation honnête est le jeu hors gabarits à **81,67 %** de combinaisons exactes (88,33 % outil, 81,67 % paramètres), encore loin de 100 %.
- **33 formulations libres sur 180 échouent** : le classifieur linéaire ne comprend pas les paraphrases hors vocabulaire quand le mot-clé de l’outil disparaît ou change d’ordre. Les points faibles sont `recherche-couches` (46,67 %), `trajet` (0 % sur 3 exemples, confusion `from`/`to`), `sélection-couche` et `simulation-cas` (25 % sur 4 exemples chacun), `fiche-lieu` (50 %), `lecture-couche` (75 %), `liste-couches` (80 %) et `référentiels` (86,67 %).
- La dernière erreur `stress_foncier` est corrigée, mais la famille invention reste à **99,58 %** sur la validation i.i.d. (2 erreurs sur 474 au lieu de 1) : `zap_artificialisation` et `reseau_logistique` sont confondus avec des types proches sur un texte où plusieurs mots du métier se recouvrent. L’amélioration n’est donc pas monotone sur cette famille.
- Les familles `liste-couches` (21 exemples de validation) et `référentiels` (13) ont désormais plusieurs formulations de validation, mais leurs effectifs restent petits : une erreur pèse 4,8 à 7,7 points. Elles ne sont pas à 100 % sur la validation élargie (95,24 % et 92,31 %).
- Les variantes d’invention (17 996) sont des formulations dérivées du corpus et restent dans le train ; la validation invention garde les 474 demandes réelles d’origine.
- La paraphrase libre « Affiche les routes du département des Landes » reste résolue avec confiance (sans repli) ; le repli `confiance_faible` reste testé sur des demandes hors sujet (`bonjour`, seuil 0,99) et le repli `modele_indisponible` sur un asset absent.
- Seules 90 sources live (6 shards sur 70) et 52 sources du catalogue de cas sont représentées comme cibles ; les 13 848 sources ne sont pas toutes individualisées dans le jeu.
- Pas de GPU, pas de PyTorch/ONNX ; aucun appel réseau pour l’entraînement, aucun téléchargement de modèle, `site-deploy.json`, `public/atlas/`, `scripts/site-worker.mjs`, les scripts de flux et le corpus d’invention non modifiés, site non publié.
