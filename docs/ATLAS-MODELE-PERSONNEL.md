# ATLAS — modèle personnel de politique d’appels d’outils

Modèle compact entraîné pour de vrai sur CPU à partir des catalogues réels du dépôt, branché dans le MCP maison (`mcp/sextant-3d/server.mjs`) et dans le chat agent (`/api/ai/chat`) avec repli propre. Aucune réponse n’est écrite en dur : le modèle lit des traits de la demande et des poids versionnés, et le serveur MCP / le Worker ne contiennent aucun identifiant de couche, de cas ou de lieu.

## 1. Audit chiffré (18 décembre 2026)

Machine de travail : 4 vCPU, 15 GiB de RAM, 29 GiB libres, pas de GPU (`nvidia-smi` absent). Python 3.12.3 avec pip 24, mais **aucun paquet d’apprentissage installé** (ni numpy, ni PyTorch, ni ONNX, ni scikit-learn). Node 24.22.1, gcc/g++ présents. Aucun téléchargement de modèle géant n’a été fait : le réseau n’était pas nécessaire.

Existant du dépôt : MCP maison `mcp/sextant-3d/server.mjs` (46 tests avant cette étape, passés à 48 avec les deux tests du modèle), chat agent `/api/ai/chat` dans `scripts/site-worker.mjs`, runtime d’outils `scripts/atlas-ai-outils.mjs`, simulation `scripts/atlas-simulation.mjs`, catalogue de cas `public/atlas/catalogue-cas/` (10 000 cas, 20 familles, 52 sources), couches 207 (inventaire 148 + index 142 fusionnés, flux zone/WFS), 13 848 sources live en 70 shards, 239 skills (`atlas:*` inclus), 8 serveurs MCP, 6 connecteurs. Le corpus d’invention `data/atlas/invention/` (20 000 cas, 4 passes JSONL, commit `3568ed00` du chat `96ab2fe4`) est arrivé sur `origin/main` pendant l’étape : il a été intégré au jeu et au second entraînement.

Options crédibles :
- Python/PyTorch : impossible sans installer de grosses dépendances et sans GPU pour un modèle de langage ; écarté.
- Petit modèle de politique en Node.js pur, sans dépendance : traits creux hachés + têtes linéaires softmax, SGD déterministe, poids JSON versionnés. C’est la voie retenue : réellement entraînée, reproductible, ~6,9 Mo, inférence en quelques millisecondes, utilisable dans le Worker sans `fs`.

## 2. Jeu de données (`scripts/atlas-modele-dataset.mjs`)

Généré dynamiquement depuis les référentiels réels, graine `20261218` :
- couches : `public/data/atlas-zones/inventory.json`, `public/data/layers/index.json`, catalogue IA et flux zone/WFS (routes de `AI_ROUTE_WHITELIST`, référentiels `ZONE_REFERENTIAL_NAMES`, calculs `COMPUTE_ROUTES`) ;
- cas : les 10 000 cas de `public/atlas/catalogue-cas/` (simulation et recherche de cas) et les 20 000 cas d’invention de `data/atlas/invention/cases-pass-01..04.jsonl` lus via `index.json` ;
- sources : 52 sources du catalogue des cas, connecteurs, serveurs MCP, 239 skills et un échantillon déterministe de 90 sources live (6 shards sur 70, pour éviter un corpus massif) ;
- découverte automatique de tout corpus JSON/JSONL supplémentaire sous `public/atlas/` (cas/corpus/usage) et sous `data/atlas/invention/`.

Résultat : **41 052 exemples** uniques (**34 965 train / 6 087 validation** strictement séparés), 728 doublons ignorés (dont 417 demandes d’invention identiques en texte et zone mais avec un `type_calcul` différent), 7 conflits écartés, 30 exemples de validation déplacés en train car étiquettes jamais vues en train. Les 21 outils sont couverts (simulation 31 778 dont 19 583 exemples `simulation-invention`, cas 10 000, recherche de cas 3 334, carte 836, recherche de couches 778, WFS zone 714, flux zone 714, géocodage 615, recherche de sources 478, skills 478, globe/place 410 chacun, lecture de couche 207, sélection 206, trajet 29, sources zone 21, itinéraire 18, MCP 8, connecteurs 6, calculs 4, liste de couches 4, référentiels 4). Les cibles et gabarits de paramètres sont dérivés des exemples (20 gabarits, 1 881 classes `cible` par outil, 439 classes `cible2`), aucune table de réponses n’est écrite en dur. Les identifiants `ATL-xxxxx` sont recopiés depuis la demande (mécanisme de copie générique, pas de liste de cas).

Cible retenue pour les cas d’invention : outil `atlas_simulation` + paramètre `zone` (copie de la zone réelle). Le `type_calcul` du corpus n’a pas été retenu comme cible : un essai réel mesuré l’a montré peu apprenable depuis le seul texte de la demande (11,71 % d’exactitude sur 2 945 exemples de validation, paramètres globaux tombés à 56,74 %) parce que le générateur d’invention tire la méthode indépendamment de l’archétype rédigé ; la zone, elle, est explicitement nommée dans la demande. Le corpus reste la source de vérité pour un futur modèle qui recevrait aussi le contexte structuré (`type_demande`, `sources`, `contraintes`).

Empreintes SHA-256 : train `c688f89e…2eec9c`, validation `c24f60a9…a29f2`.

## 3. Entraînement réel (`scripts/train-atlas-policy.mjs`)

Architecture : 5 têtes softmax linéaires sur traits creux hachés (unigrammes + bigrammes, dimension 384) — `outil` (21 classes), `couche` (207), `parametres`/gabarit (20), `cible` par outil (total 1 881), `cible2` par outil (total 439), soit 2 568 classes. Prior de copie générique sur `cible`/`cible2` : bonus 2,5 si l’étiquette normalisée apparaît dans la demande. SGD déterministe, lr initial 0,8, 30 époques, seuil de confiance 0,45.

Commande : `node scripts/train-atlas-policy.mjs` (génère le jeu, entraîne, réévalue le modèle sérialisé et relu). Durée mesurée : **231,1 s** sur 4 vCPU. Poids : `public/data/atlas-policy/policy-model.json` (6 910 187 octets, version `atlas-policy-1.0.0`, `entraineLe` 2026-12-18T01:53:52.694Z). Rapport : `public/data/atlas-policy/training-report.json`.

### Avant / après sur validation séparée (6 087 exemples)

| Mesure | Avant (poids nuls) | Après | Gain |
| --- | ---: | ---: | ---: |
| Exactitude outil | 8,13 % | 99,95 % | +91,82 pts |
| Exactitude couche | 0,22 % | 99,34 % | +99,12 pts |
| Exactitude gabarit | 0,02 % | 99,97 % | +99,95 pts |
| Paramètres exacts | 0,02 % | 99,47 % | +99,45 pts |
| Combinaison (outil + couche + paramètres) | 0,00 % | 99,47 % | +99,47 pts |

Courbe (validation, extrait) : époque 5 → outil 99,95 / couche 96,68 / paramètres 98,23 / combiné 98,14 ; époque 10 → 99,95 / 99,12 / 98,85 / 98,85 ; époque 20 → 99,95 / 99,56 / 99,23 / 99,23 ; époque 30 → 99,95 / 99,34 / 99,47 / 99,47. `repli` signalé sur 118 exemples de validation (confiance sous 0,45), indépendamment du calcul de l’exactitude.

Détail par famille (n, outil %, paramètres %, combiné %) : simulation-invention 2 945 → 99,97/99,90/99,90 ; simulation-cas 1 534 → 100/100/100 ; cas-recherche 495 → 100/100/100 ; simulation-paramètres 283 → 100/100/100 ; affichage-zone 228 → 99,56/99,56/99,56 ; cadrage 104 → 100/100/100 ; recherche-couches 102 → 100/99,02/99,02 ; géocodage 82 → 100/100/100 ; recherche-sources 69 → 100/100/100 ; action-carte 67 → 100/98,51/98,51 ; skill 66 → 100/65,15/65,15 ; fiche-lieu 55 → 100/100/100 ; sélection-couche 32 → 100/100/100 ; lecture-couche 23 → 100/91,30/91,30 ; liste-couches 1 → 0/0/0 ; référentiels 1 → 100/100/100. Les familles `liste-couches` et `référentiels` n’ont qu’un exemple de validation chacune : leurs chiffres ne sont pas significatifs ; `skill` (65,15 %) est la famille la plus fragile.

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

- `tests/atlas-modele-personnel.test.mjs` : génération déterministe, séparation train/validation, couverture des 21 familles, couverture des 20 000 cas d’invention (dont demandes multilingues et cible `zone`), cibles issues du catalogue réel, zéro identifiant hardcodé dans le runtime/l’entraînement/le MCP/le générateur, poids et métriques versionnés, inférence réelle (WFS Landes, flux zone DVF Landes, simulation avec copie `ATL-00001`), repli confiance faible / modèle absent, outil et ressource MCP, outil chat en SSE avec modèle présent puis absent.
- `mcp/sextant-3d/server.test.mjs` : liste d’outils mise à jour (`atlas_modele_personnel`), appel réel, ressource `atlas://modele-personnel`, repli modèle absent (`ATLAS_POLICY_MODEL`) et confiance faible.
- Vérifications exécutées à l’état final le 18 décembre 2026 : ciblés `atlas-modele-personnel` + chat agent 19/19 ; MCP `node --test mcp/sextant-3d/*.test.mjs` 48/48 ; suite complète `node scripts/run-unit-tests.mjs` : 36/36 lots, 15 087 tests, 15 082 pass, 0 échec, 5 ignorés, code de sortie 0 ; `npm run lint`, `npm run lint:atlas`, `npm run check:boundaries`, `npm run build` tous verts ; `coffre_apprendre` a écrit les apprentissages `obsidian/apprentissages/2026-12-18-modele-personnel-atlas-classifieur-lineaire-compact-entraine.md` puis `obsidian/apprentissages/2026-12-18-modele-personnel-atlas-integration-du-corpus-d-invention-20-.md`, et `apprentissages-index.mjs --check` est à jour.

## 6. Limites et restes honnêtes

- Ce n’est **pas un modèle de langage** : c’est un petit classifieur linéaire de politique d’appels d’outils entraîné sur les formulations et le vocabulaire du générateur. Les 99,9 % de validation mesurent des exemples i.i.d. du même générateur, pas la robustesse à des paraphrases libres.
- Exemple de limite observée : « Affiche les routes du département des Landes » (sans le libellé exact du catalogue ni le code `(40)`) donne bien `atlas_wfs_zone` / `lignes-france-roads` / place Landes, mais avec une confiance globale de 0,2812 → `repli:true` (`confiance_faible`). C’est le comportement voulu : le chat vérifie alors avec les outils ordinaires au lieu de faire confiance à l’aveugle.
- Le `type_calcul` des cas d’invention n’est pas prédit depuis le texte (essai mesuré à 11,71 % sur `simulation-invention`, écarté du modèle final) ; `skill` reste à 65,15 %, `lecture-couche` à 91,30 %, `action-carte` à 98,51 %, `affichage-zone` à 99,56 %.
- Seules 90 sources live (6 shards sur 70) et 52 sources du catalogue de cas sont représentées comme cibles ; les 13 848 sources ne sont pas toutes individualisées dans le jeu.
- 417 demandes d’invention identiques en texte et zone (mais de `type_calcul` différent) ont été dédupliquées ; le jeu retient 19 583 exemples d’invention sur 20 000 lignes lues.
- Pas de GPU, pas de PyTorch/ONNX ; aucun appel réseau pour l’entraînement, aucun téléchargement de modèle, `site-deploy.json` et `public/atlas/` non modifiés, site non publié.
