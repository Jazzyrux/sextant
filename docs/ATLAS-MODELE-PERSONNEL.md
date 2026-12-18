# ATLAS — modèle personnel de politique d’appels d’outils

Modèle compact entraîné pour de vrai sur CPU à partir des catalogues réels du dépôt, branché dans le MCP maison (`mcp/sextant-3d/server.mjs`) et dans le chat agent (`/api/ai/chat`) avec repli propre. Aucune réponse n’est écrite en dur : le modèle lit des traits de la demande et des poids versionnés, et le serveur MCP / le Worker ne contiennent aucun identifiant de couche, de cas ou de lieu.

## 1. Audit chiffré (18 décembre 2026)

Machine de travail : 4 vCPU, 15 GiB de RAM, 29 GiB libres, pas de GPU (`nvidia-smi` absent). Python 3.12.3 avec pip 24, mais **aucun paquet d’apprentissage installé** (ni numpy, ni PyTorch, ni ONNX, ni scikit-learn). Node 24.22.1, gcc/g++ présents. Aucun téléchargement de modèle géant n’a été fait : le réseau n’était pas nécessaire.

Existant du dépôt : MCP maison `mcp/sextant-3d/server.mjs` (46 tests avant l’étape 46, 48 avec les tests du modèle), chat agent `/api/ai/chat` dans `scripts/site-worker.mjs`, runtime d’outils `scripts/atlas-ai-outils.mjs`, simulation `scripts/atlas-simulation.mjs`, catalogue de cas `public/atlas/catalogue-cas/` (10 000 cas, 20 familles, 52 sources), couches 207 (inventaire 148 + index 142 fusionnés, flux zone/WFS), 13 848 sources live en 70 shards, 239 skills (`atlas:*` inclus), 8 serveurs MCP, 6 connecteurs. Le corpus d’invention a été refondu sur `main` (`bebed74a`, `ea69c5bf`, rebasés sur `968cbc50`) : l’ancien corpus de 25 000 cas multilingues est remplacé par **3 200 cas français** `ATLX-000001` à `ATLX-003200` dans `data/atlas/invention/cases-pass-01.jsonl`, avec le référentiel `scripts/atlas-cases-metiers.mjs` (80 secteurs, 5 contraintes métier réelles par secteur, soit 400 contraintes). Le modèle, le jeu de données et la documentation ont été réentraînés et mis à jour sur ce corpus v2.

Options crédibles :
- Python/PyTorch : impossible sans installer de grosses dépendances et sans GPU pour un modèle de langage ; écarté.
- Petit modèle de politique en Node.js pur, sans dépendance : traits creux hachés + têtes linéaires softmax, SGD déterministe, poids JSON versionnés. C’est la voie retenue : réellement entraînée, reproductible, ~6,3 Mo, inférence en quelques millisecondes, utilisable dans le Worker sans `fs`.

## 2. Jeu de données (`scripts/atlas-modele-dataset.mjs`)

Généré dynamiquement depuis les référentiels réels, graine `20261218` :
- couches : `public/data/atlas-zones/inventory.json`, `public/data/layers/index.json`, catalogue IA et flux zone/WFS (routes de `AI_ROUTE_WHITELIST`, référentiels `ZONE_REFERENTIAL_NAMES`, calculs `COMPUTE_ROUTES`) ;
- cas : les 10 000 cas de `public/atlas/catalogue-cas/` (simulation et recherche de cas) et les 3 200 cas du corpus d’invention v2 de `data/atlas/invention/cases-pass-01.jsonl`, lus via `index.json` (version 2, passes déclarées, SHA-256) ; le lecteur conserve les champs du nouveau format (`acteur`, `secteur`, `type_demande`, `contrainte_determinante`, `contraintes_metier`, `zone`, `type_calcul`, `sortie_attendue`, `sources`, `difficulte`) et n’accepte que les cas français (`langue === 'fr'`) ;
- sources : 52 sources du catalogue des cas, connecteurs, serveurs MCP, 239 skills et un échantillon déterministe de 90 sources live (6 shards sur 70, pour éviter un corpus massif) ;
- découverte automatique de tout corpus JSON/JSONL supplémentaire sous `public/atlas/` (cas/corpus/usage) et sous `data/atlas/invention/`.

Résultat : **24 669 exemples** uniques (**21 053 train / 3 616 validation** strictement séparés), 311 doublons ignorés, 7 conflits écartés, 30 exemples de validation déplacés en train car étiquettes jamais vues en train. Les 21 outils sont couverts (simulation 15 395 dont 3 200 exemples `simulation-invention`, cas 10 000, recherche de cas 3 334, simulation-paramètres 2 195, affichage-zone 1 428, cadrage 820, recherche de couches 778, WFS zone 714, flux zone 714, géocodage 615, recherche de sources 478, skills 478, globe 410, fiche de lieu 410, lecture de couche 207, sélection 206, trajet 29, sources zone 21, itinéraire 18, MCP 8, connecteurs 6, calculs 4, liste de couches 4, référentiels 4). Les cibles et gabarits de paramètres sont dérivés des exemples (19 gabarits, 1 676 classes `cible` par outil, 439 classes `cible2`), aucune table de réponses n’est écrite en dur. Les identifiants `ATL-xxxxx` sont recopiés depuis la demande (mécanisme de copie générique, pas de liste de cas).

Le corpus d’invention v2 est intégré en français seulement : **3 200 exemples**, 80 secteurs, 400 contraintes métier réelles, 320 acteurs, 42 types de calcul, 14 archétypes de décision. Cible retenue pour chaque cas : l’outil `atlas_simulation` avec les paramètres `{ type: type_calcul, zone: zone }` du cas (le type de calcul et la zone sont lus dans le cas, jamais dans une table du script). L’acteur, les contraintes métier et la décision sont dans le texte de la demande ; le modèle apprend à associer la formulation d’un cas à son type de calcul et à sa zone. Empreintes SHA-256 : train `8f6a1e9f98fd2bfd3aa1a72b02d6212e7c224d9499dfe3f7d1bc23dddc0970ec`, validation `10eddfbc89d91ae76fa2c954164fe8a6a770bb1f8a98b5346299ca18920aefd3`.

## 3. Entraînement réel (`scripts/train-atlas-policy.mjs`)

Architecture : 5 têtes softmax linéaires sur traits creux hachés (unigrammes + bigrammes, dimension 384) — `outil` (21 classes), `couche` (207), `parametres`/gabarit (19), `cible` par outil (total 1 676), `cible2` par outil (total 439), soit 2 362 classes. Prior de copie générique sur `cible`/`cible2` : bonus 2,5 si l’étiquette normalisée apparaît dans la demande (les séparateurs `_` des étiquettes sont normalisés en espaces pour la copie lexicale générique, sans liste écrite en dur). SGD déterministe, lr initial 0,8, 30 époques, seuil de confiance 0,45.

Commande : `node scripts/train-atlas-policy.mjs` (génère le jeu, entraîne, réévalue le modèle sérialisé et relu). Durée mesurée : **75,5 s** sur 4 vCPU. Poids : `public/data/atlas-policy/policy-model.json` (6 329 304 octets, version `atlas-policy-1.0.0`, `entraineLe` 2026-12-18T03:28:13.074Z). Rapport : `public/data/atlas-policy/training-report.json`.

### Avant / après sur validation séparée (3 616 exemples)

| Mesure | Avant (poids nuls) | Après | Gain |
| --- | ---: | ---: | ---: |
| Exactitude outil | 13,69 % | 99,94 % | +86,25 pts |
| Exactitude couche | 0,22 % | 99,56 % | +99,34 pts |
| Exactitude gabarit | 0,03 % | 99,97 % | +99,94 pts |
| Paramètres exacts | 0,03 % | 99,00 % | +98,97 pts |
| Combinaison (outil + couche + paramètres) | 0,00 % | 99,00 % | +99,00 pts |

Courbe (validation, extrait) : époque 1 → outil 99,78 / couche 71,24 / paramètres 87,17 / combiné 85,87 ; époque 5 → 99,94 / 97,35 / 96,79 / 96,76 ; époque 10 → 99,94 / 98,89 / 97,93 / 97,93 ; époque 20 → 99,94 / 99,56 / 98,51 / 98,51 ; époque 30 → 99,94 / 99,56 / 99,00 / 99,00. `repli` signalé sur 153 exemples de validation (confiance sous 0,45), indépendamment du calcul de l’exactitude.

Détail par famille (n, outil %, paramètres %, combiné %) : simulation-cas 1 534 → 100/100/100 ; cas-recherche 495 → 100/100/100 ; simulation-invention 474 → 100/98,31/98,31 ; simulation-paramètres 283 → 100/100/100 ; affichage-zone 228 → 100/100/100 ; cadrage 104 → 100/100/100 ; recherche-couches 102 → 100/99,02/99,02 ; géocodage 82 → 100/100/100 ; recherche-sources 69 → 100/100/100 ; skill 66 → 100/65,15/65,15 ; action-carte 67 → 100/100/100 ; fiche-lieu 55 → 100/100/100 ; sélection-couche 32 → 100/100/100 ; lecture-couche 23 → 100/91,30/91,30 ; liste-couches 1 → 0/0/0 ; référentiels 1 → 0/0/0. Les familles `liste-couches` et `référentiels` n’ont qu’un exemple de validation chacune : leurs chiffres ne sont pas significatifs. `skill` (65,15 %), `lecture-couche` (91,30 %) et `simulation-invention` (98,31 %, surtout le type de calcul) sont les familles les plus fragiles.

## 4. Branchement

### MCP maison (`mcp/sextant-3d/server.mjs` + `modelePersonnel.mjs`)

- Outil `atlas_modele_personnel { demande, seuil_confiance? }` : lit `public/data/atlas-policy/policy-model.json` (ou `ATLAS_POLICY_MODEL`), rend `{ etat:'ok', disponible, repli, raison, proposition:{ outil, couche, parametres, confiance:{ globale, outil, couche, parametres, cible }, alternatives }, modele:{ nom, version, chemin, fiche }, conseil?, source, path }`.
- Si le fichier est absent, illisible ou invalide : `etat:'ok'`, `disponible:false`, `repli:true`, `raison:'modele_indisponible'`, `proposition:null`, `conseil` vers les outils ordinaires ; l’erreur MCP (`isError`) n’est pas déclenchée, le reste du serveur continue.
- Si la confiance est sous le seuil : `proposition` rendue quand même, `repli:true`, `raison:'confiance_faible'`, `conseil` de vérification.
- Ressource `atlas://modele-personnel` : fiche JSON (version, architecture, classes, métriques avant/après, chemins, usage). En cas de modèle absent : contenu `indisponible` honnête.

### Chat agent (`scripts/site-worker.mjs`)

- Outil déclaré dans le catalogue `aiToolCatalog`, dans `aiChatToolDefinitions` (donc filtrable par `enabledTools`) et exécuté par `aiModelePersonnelExecuter` via le runtime pur `scripts/atlas-ai-outils.mjs` (aucun `fs` dans le Worker : lecture de l’asset `/data/atlas-policy/policy-model.json` par `env.ASSETS.fetch`).
- Provenance par défaut `atlas_modele_personnel` → `/data/atlas-policy/policy-model.json`.
- Même contrat de repli que le MCP : `ok:true` avec `disponible:false` / `repli:true` et `conseil` si le modèle manque ou si la confiance est faible ; le chat poursuit normalement, l’outil n’est jamais bloquant.
- Le prompt système invite à appeler `atlas_modele_personnel` pour une demande complexe, puis à poursuivre avec `atlas_search_layers` et les outils ordinaires si `repli:true`.

## 5. Tests et vérifications

- `tests/atlas-modele-personnel.test.mjs` : génération déterministe, séparation train/validation, couverture des 21 outils, lecture du corpus d’invention v2 (3 200 cas français uniquement, 400 contraintes métier, 42 types, 14 décisions, un exemple par cas avec cible `{type, zone}` exacte), cibles issues du catalogue réel, zéro identifiant hardcodé dans le runtime/l’entraînement/le MCP/le générateur, poids et métriques versionnés, inférence réelle (WFS Landes, flux zone DVF Landes, simulation avec copie `ATL-00001`, cas d’invention v2 avec type et zone prédits), repli confiance faible / modèle absent, outil et ressource MCP, outil chat en SSE avec modèle présent puis absent.
- `mcp/sextant-3d/server.test.mjs` : liste d’outils mise à jour (`atlas_modele_personnel`), appel réel, ressource `atlas://modele-personnel`, repli modèle absent (`ATLAS_POLICY_MODEL`) et confiance faible.
- Vérifications exécutées à l’état final le 18 décembre 2026 : ciblés `tests/atlas-modele-personnel.test.mjs` 4/4 ; MCP `node --test mcp/sextant-3d/*.test.mjs` 48/48 ; suite complète `node scripts/run-unit-tests.mjs` : 36/36 lots, 15 088 tests, 15 083 pass, 0 échec, 5 ignorés, code de sortie 0 ; `npm run lint`, `npm run lint:atlas`, `npm run check:boundaries`, `npm run build` tous verts ; un apprentissage est écrit dans le coffre via `coffre_apprendre` et `apprentissages-index.mjs --check` est à jour.

## 6. Limites et restes honnêtes

- Ce n’est **pas un modèle de langage** : c’est un petit classifieur linéaire de politique d’appels d’outils entraîné sur les formulations et le vocabulaire du générateur. Les 99 % de validation mesurent des exemples i.i.d. du même générateur, pas la robustesse à des paraphrases libres.
- Exemple de limite observée : « Affiche les routes du département des Landes » (sans le libellé exact du catalogue ni le code `(40)`) donne bien `atlas_wfs_zone` / `lignes-france-roads` / place Landes, mais avec une confiance globale de 0,2812 → `repli:true` (`confiance_faible`). C’est le comportement voulu : le chat vérifie alors avec les outils ordinaires au lieu de faire confiance à l’aveugle.
- Le type de calcul des cas d’invention reste la cible la plus fragile (98,31 % sur 474 exemples de validation, 6 erreurs de type et 2 de zone dans les exemples listés) : certains libellés de sortie ne partagent pas de mot avec le code du type (`Pression et disponibilité foncière` → `stress_foncier`, `Accessibilité isochrone` → `isochrones_acces`) ; le modèle doit apprendre l’association sur le train. `skill` reste à 65,15 %, `lecture-couche` à 91,30 %, `recherche-couches` à 99,02 %.
- Seules 90 sources live (6 shards sur 70) et 52 sources du catalogue de cas sont représentées comme cibles ; les 13 848 sources ne sont pas toutes individualisées dans le jeu.
- Le corpus v2 est plus petit (3 200 cas français uniques, sans déclinaisons multilingues) : la validation séparée contient donc 474 exemples d’invention, et non 19 583. Les familles `liste-couches` et `référentiels` n’ont qu’un exemple de validation chacune.
- Pas de GPU, pas de PyTorch/ONNX ; aucun appel réseau pour l’entraînement, aucun téléchargement de modèle, `site-deploy.json`, `public/atlas/` et le corpus d’invention non modifiés, site non publié.
