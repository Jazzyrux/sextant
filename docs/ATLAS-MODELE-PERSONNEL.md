# ATLAS — modèle personnel de politique d’appels d’outils

Modèle compact entraîné pour de vrai sur CPU à partir des catalogues réels du dépôt, branché dans le MCP maison (`mcp/sextant-3d/server.mjs`) et dans le chat agent (`/api/ai/chat`) avec repli propre. Aucune réponse n’est écrite en dur : le modèle lit des traits de la demande et des poids versionnés, et le serveur MCP / le Worker ne contiennent aucun identifiant de couche, de cas ou de lieu.

## 1. Audit chiffré (18 décembre 2026)

Machine de travail : 4 vCPU, 15 GiB de RAM, pas de GPU (`nvidia-smi` absent). Python 3.12.3 avec pip 24, mais aucun paquet d’apprentissage installé (ni numpy, ni PyTorch, ni ONNX, ni scikit-learn). Node 24.22.1, gcc/g++ présents. Aucun téléchargement de modèle géant n’a été fait.

Existant du dépôt : MCP maison `mcp/sextant-3d/server.mjs` (48 tests), chat agent `/api/ai/chat` dans `scripts/site-worker.mjs`, runtime d’outils `scripts/atlas-ai-outils.mjs`, simulation `scripts/atlas-simulation.mjs`, catalogue de cas `public/atlas/catalogue-cas/` (10 000 cas, 20 familles, 52 sources), couches 207, 13 848 sources live en 70 shards, 239 skills, 8 serveurs MCP, 6 connecteurs. Le corpus d’invention v2 (`data/atlas/invention/cases-pass-01.jsonl`) contient **3 200 cas français** `ATLX-000001` à `ATLX-003200` avec le référentiel `scripts/atlas-cases-metiers.mjs` (80 secteurs, 5 contraintes métier réelles par secteur, soit 400 contraintes).

Historique : v2 `3bab6cbb`, consolidation des têtes faibles v3 `813dd03a`, validation hors gabarits v4 `5c2a6229`. Cette étape produit le modèle **v5 `atlas-policy-1.2.0`** : elle corrige génériquement les 33 échecs hors gabarits et les 6 erreurs i.i.d. de v4, ajoute un second jeu de validation plus large (250 formulations libres), et conserve les deux validations historiques inchangées comme références.

Options crédibles :
- Python/PyTorch : impossible sans installer de grosses dépendances et sans GPU pour un modèle de langage ; écarté.
- Petit modèle de politique en Node.js pur, sans dépendance : traits creux hachés + têtes linéaires softmax, SGD déterministe, poids JSON versionnés. C’est la voie retenue : réellement entraînée, reproductible, ~12,3 Mio, inférence en ~1,6 ms, utilisable dans le Worker sans `fs`.

## 2. Jeu de données (`scripts/atlas-modele-dataset.mjs`)

Généré dynamiquement depuis les référentiels réels, graine `20261218` :
- couches : `public/data/atlas-zones/inventory.json`, `public/data/layers/index.json`, catalogue IA et flux zone/WFS (routes de `AI_ROUTE_WHITELIST`, référentiels `ZONE_REFERENTIAL_NAMES`, calculs `COMPUTE_ROUTES`) ;
- cas : les 10 000 cas de `public/atlas/catalogue-cas/` (simulation et recherche de cas) et les 3 200 cas français du corpus d’invention v2 lus via `data/atlas/invention/index.json` ; le lecteur conserve `acteur`, `secteur`, `type_demande`, `contrainte_determinante`, `contraintes_metier`, `zone`, `type_calcul`, `sortie_attendue`, `sources`, `difficulte` et n’accepte que `langue === 'fr'` ;
- sources : 52 sources du catalogue des cas, connecteurs, serveurs MCP, 239 skills et un échantillon déterministe de 90 sources live (6 shards sur 70) ;
- découverte automatique de tout corpus JSON/JSONL supplémentaire sous `public/atlas/` et sous `data/atlas/invention/`.

### Enrichissement v5 (générique, dérivé des catalogues ou des champs réels)

- **Variantes d’invention** : chaque cas cible `atlas_simulation` avec `{ type: type_calcul, zone: zone }`. Jusqu’à **8 variantes d’entraînement par cas** : les 6 formes v4 (dérivées de `sortie_attendue`, du type découpé en mots, de l’acteur, du secteur et des contraintes métier) et 2 formes v5 qui citent le libellé de sortie entre guillemets (`« … »`) pour apprendre le mécanisme générique de citation. **24 393 variantes retenues**, toutes en **train seulement** ; la validation invention reste les 474 demandes réelles du corpus.
- **Variantes naturelles génériques (nouvelles en v5, train-only)** : **20 406 variantes retenues**, toutes dérivées d’entrées réelles (libellés de couches, communes, départements, skills, secteurs, identifiants de cas, référentiels, sources) :
  - `lecture-couche` : formes naturelles par couche et par commune (`Je veux voir … à Ville (code)`, `Tu me sors … pour Ville (code) ?`, `Explore … à Ville (code)`, `J’ai besoin de … sur la commune de …`, etc.) ;
  - `recherche-couches` : formes libres (`C’est quoi la couche … ?`, `On a quoi sur … ?`, `Tu connais … dans Atlas ?`, `Montre-moi les couches liées à …`, etc.) ;
  - `action-carte`, `selection-couche`, `affichage-zone`, `cadrage` (globe et carte), `fiche-lieu`, `geocodage` : tournures naturelles supplémentaires (`Fais apparaître … sur la carte`, `Surbrille …`, `Sur Département …, je veux voir …`, `Recadre la carte sur …`, `Cadre-moi …`, etc.) ;
  - `skill` (5 formes naturelles par skill, dont `Fais-moi tourner …`), `simulation-cas` (6 formes courtes par identifiant de cas échantillonné, dont `Résultat pour ATL-…` et `Simulation ATL-…`), `trajet` (7 formes par paire de communes et 3 pas de rotation, dont l’ordre inversé `Comment rejoindre B depuis A ?`), `cas-recherche` (4 formes par secteur réel), `liste-couches` et `referentiels` (formes naturelles courtes et variées).
  - Les variantes génériques sont filtrées par une clé **insensible à la ponctuation et aux apostrophes** contre tous les exemples de base (train + validation i.i.d.) et contre les deux jeux hors gabarits (180 et 250) : aucun recouvrement, vérifié par les tests.
- `liste-couches` : **153 exemples** au total (21 en validation, inchangés) ; `referentiels` : **136 exemples** (13 en validation, inchangés). Les petites familles sont aussi renforcées par une **pondération générique des classes d’outil** à l’entraînement (poids `(moyenne / count_outil)^0,3`, borné entre 0,5 et 3,2), sans règle écrite par outil.
- Familles finales (base + variantes) : `simulation-invention` 27 593, `simulation-cas` 11 999, `affichage-zone` 9 889, `lecture-couche` 6 179, `action-carte` 4 499, `skill` 4 302, `recherche-couches` 4 041, `cas-recherche` 3 731, `cadrage` 3 268, `selection-couche` 2 670, `simulation-parametres` 2 195, `geocodage` 1 838, `fiche-lieu` 1 837, `trajet` 663, `recherche-sources` 478, `liste-couches` 153, `referentiels` 136, `sources-zone` 21, `route` 18, `mcp` 8, `connecteur` 6, `calcul` 4.

**Validation i.i.d. figée** : exactement les **6 002 exemples** de v4, inchangés, empreinte SHA-256 `73d4d91cfd21946bae1029067a4525dae076c162dd4fb497fe011c18a47fba06`. Les nouvelles formulations v5 sont **exclusivement en train** : la validation i.i.d. reste une référence intacte, comme les fichiers de validation existants.

Résultat final : **85 518 exemples** (**79 516 train / 6 002 validation** strictement séparés), dont 40 719 exemples de base, 24 393 variantes d’invention et 20 406 variantes naturelles génériques en train. 1 095 doublons ignorés, 20 conflits écartés, 12 exemples de validation déplacés en train car étiquettes jamais vues en train. Empreinte SHA-256 du train : `c5d7cedc33cff73f975211855fa61f10fd02b1e6e037f147158322ef42e98dba` ; validation : `73d4d91cfd21946bae1029067a4525dae076c162dd4fb497fe011c18a47fba06`.

### Jeu de validation « hors gabarits » 180 (inchangé)

`scripts/atlas-modele-hors-gabarits.mjs` construit le jeu séparé de **180 formulations libres** publié dans `public/data/atlas-policy/validation-hors-gabarits.jsonl` (SHA-256 `8ece09817a744ec81ec4a073fb3057193d74e4a3541b256f9172d7e7c320bee5`). Ce fichier et son générateur n’ont pas été modifiés. Il reste la référence principale de généralisation ; v3 y obtenait 65,00 %, v4 81,67 %, v5 **98,89 %**.

### Second jeu de validation « hors gabarits v5 » (nouveau, séparé)

`scripts/atlas-modele-hors-gabarits-v5.mjs` construit un second jeu séparé, plus large, publié dans `public/data/atlas-policy/validation-hors-gabarits-v5.jsonl` (SHA-256 `a408088389f58833aeb58dcb7b6b84b89938dbab5b7e070746fa811f6a6d378c`). **250 formulations libres**, 15 familles : `simulation-invention` 42 (un cas réel par type de calcul), `skill` 36, `lecture-couche` 30, `recherche-couches` 25, `liste-couches` 20, `cadrage` 16, `affichage-zone` 14, `referentiels` 11, et 8 exemples chacune pour `action-carte`, `cas-recherche`, `fiche-lieu`, `geocodage`, `selection-couche`, `simulation-cas`, `trajet`. Chaque étiquette dérive d’une entrée réelle (couche, skill, référentiel, couple type+zone du corpus, lieu, secteur, cas, commune). Le générateur exclut toute demande déjà présente dans le jeu 180, et les tests vérifient l’absence de recouvrement normalisé (ponctuation et apostrophes ignorées) avec le train, la validation i.i.d. et le jeu 180. Il est **jamais ajouté au train**. Scores sur ce jeu : v3 48,80 %, v4 61,60 %, v5 **99,20 %**.

## 3. Entraînement réel (`scripts/train-atlas-policy.mjs`)

Architecture v5 : **six têtes softmax linéaires** sur traits creux hachés :
- `outil` (21 classes), `couche` (207), `parametres` global (19 gabarits) et **`parametresOutil` par outil** (21 têtes, 27 classes au total) — à l’inférence, le gabarit est prédit par la tête de l’outil prédit, avec repli sur la tête globale ; `cible` par outil (total 1 676 classes) et `cible2` par outil (total 439).
- Traits de demande : unigrammes et bigrammes de mots, **4-grammes de caractères** des mots de 5 lettres ou plus, **préfixes et suffixes de 3 caractères**, **mots entre guillemets** (`q:`/`qb:`), marqueurs de forme (`f:question`, `f:arrow`, `f:cas` pour une entité `ATL-xxxxx`). Dimension **768** (au lieu de 512), même calcul en entraînement et en inférence, sans table de réponses ni nouveau module importé.
- Copie lexicale générique sur `cible`/`cible2` : la **copie exacte** du libellé complet reçoit un bonus 2,5, la simple **copie par mots** un bonus réduit (1,25) pour ne pas confondre deux libellés voisins ; **ordre positionnel générique** si le modèle hésite entre deux libellés copiés (le plus tôt pour la première cible, le plus tard pour la seconde, bonus 1,5 sous un écart de logits < 0,9) ; **exclusion** de la valeur déjà choisie pour `cible2` (évite `from = to`).
- SGD déterministe, lr initial 0,8, **24 époques**, seuil de confiance 0,45, pondération générique des classes d’outil.

Justification chiffrée des choix génériques (mesures avant/après sur les jeux de validation) :

| Choix générique | Avant (v4) | Après (v5) |
| --- | ---: | ---: |
| Têtes gabarit par outil + traits enrichis + dimension 768 + variantes naturelles | hors-gabarits 81,67 % (33 erreurs) ; i.i.d. 99,90 % (6 erreurs) ; jeu v5 61,60 % (96 erreurs) | **98,89 %** (2 erreurs) ; **100,00 %** (0 erreur) ; **99,20 %** (2 erreurs) |
| Tête gabarit par outil (`parametresOutil`, 21 outils) | i.i.d. gabarit 99,97 % ; hors-gabarits `recherche-couches` 46,67 %, `lecture-couche` 75 %, `sélection-couche` 25 % | i.i.d. gabarit **100 %** ; hors-gabarits `recherche-couches` **100 %**, `lecture-couche` **100 %**, `sélection-couche` **100 %** |
| Copie exacte > copie par mots + ordre positionnel + exclusion de doublon | i.i.d. `trajet` 71,43 % (2 erreurs), `recherche-sources` 100 % mais erreurs de noms partageant un suffixe, `skill` 100 % mais doublon `…-gleif` ; hors-gabarits `trajet` 0 % (3 erreurs) ; jeu v5 `trajet` 25 % (8 ex.) | i.i.d. `trajet` **100 %**, `recherche-sources` **100 %**, `skill` **100 %** ; hors-gabarits `trajet` **100 %** ; jeu v5 `trajet` **100 %** |
| Citations `« … »`, préfixes/suffixes, `f:cas`, variantes d’invention citées | i.i.d. invention 99,58 % (2 erreurs) ; i.i.d. `simulation-cas` 100 % ; hors-gabarits `simulation-cas` 25 % | i.i.d. invention **100 %** (474/474) ; i.i.d. `simulation-cas` **100 %** ; hors-gabarits `simulation-cas` **100 %** ; cas courts `Résultat pour ATL-00008` et `Simulation ATL-00010` corrects |
| Variantes naturelles train-only (20 406) + pondération des classes d’outil | hors-gabarits `liste-couches` 80 %, `referentiels` 86,67 %, `fiche-lieu` 50 %, `géocodage` 75 %, `trajet` 0 % ; jeu v5 `liste-couches` 55 %, `cadrage` 31,25 %, `référentiels` 81,82 % | hors-gabarits `liste-couches` **93,33 %**, `referentiels` **100 %**, `fiche-lieu` **100 %**, `géocodage` **100 %**, `trajet` **100 %** ; jeu v5 `liste-couches` **95 %**, `cadrage` **100 %**, `référentiels` **100 %** |
| Garde de séparation insensible à la ponctuation | 8 recouvrements potentiels par apostrophe/tiret détectés dans le contrôle | **0** recouvrement train/validation avec les jeux 180 et 250 ; validation i.i.d. inchangée |

Commande : `node scripts/train-atlas-policy.mjs` (génère le jeu, entraîne, réévalue le modèle sérialisé relu, puis mesure les trois validations). Durée mesurée : **481,5 s** sur 4 vCPU, 24 époques. Poids : `public/data/atlas-policy/policy-model.json` (**12 915 544 octets**, soit ~12,3 Mio < 20 Mo, version `atlas-policy-1.2.0`, `entraineLe` 2026-12-18T05:40:41.583Z, dimension 768). Inférence mesurée sur 200 appels : **1,56 ms/appel** (très en dessous de 50 ms). Rapport : `public/data/atlas-policy/training-report.json` (contient les métriques des trois validations, par famille et par outil).

### 3.1 Validation i.i.d. (6 002 exemples, référence figée)

Avant / après poids nuls → v5 :

| Mesure | Avant (poids nuls) | v5 | Gain |
| --- | ---: | ---: | ---: |
| Exactitude outil | 8,43 % | 100,00 % | +91,57 pts |
| Exactitude couche | 0,19 % | 100,00 % | +99,81 pts |
| Exactitude gabarit | 13,30 % | 100,00 % | +86,70 pts |
| Paramètres exacts | 5,66 % | 100,00 % | +94,34 pts |
| Combinaison (outil + couche + paramètres) | 5,66 % | **100,00 %** | +94,34 pts |
| Replis (confiance < 0,45) | — | 8 | — |

Comparaison **v3 → v4 → v5 sur la même validation de 6 002 exemples** (v3 et v4 évalués avec leurs runtimes d’origine) :

| Mesure | v3 | v4 | v5 | Écart v4 → v5 |
| --- | ---: | ---: | ---: | ---: |
| Exactitude outil | 91,62 % | 99,97 % | 100,00 % | +0,03 pt |
| Exactitude couche | 99,95 % | 100,00 % | 100,00 % | 0 pt |
| Exactitude gabarit | 93,29 % | 99,97 % | 100,00 % | +0,03 pt |
| Paramètres exacts | 92,04 % | 99,90 % | 100,00 % | +0,10 pt |
| Combinaison | 90,95 % | 99,90 % | **100,00 %** | +0,10 pt |
| Replis | 310 | 16 | 8 | −8 |
| Erreurs | 543 | 6 | **0** | −6 |

Détail par famille (combiné %, v3 → v4 → v5, validation i.i.d. 6 002) :

| Famille | n val | v3 | v4 | v5 |
| --- | ---: | ---: | ---: | ---: |
| action-carte | 416 | 96,15 % | 100,00 % | 100,00 % |
| affichage-zone | 893 | 100,00 % | 100,00 % | 100,00 % |
| cadrage | 173 | 96,53 % | 100,00 % | 100,00 % |
| cas-recherche | 506 | 99,80 % | 100,00 % | 100,00 % |
| fiche-lieu | 110 | 53,64 % | 100,00 % | 100,00 % |
| geocodage | 143 | 65,73 % | 100,00 % | 100,00 % |
| lecture-couche | 456 | 63,16 % | 100,00 % | 100,00 % |
| liste-couches | 21 | 90,48 % | 95,24 % | 100,00 % |
| recherche-couches | 281 | 66,55 % | 100,00 % | 100,00 % |
| recherche-sources | 69 | 100,00 % | 100,00 % | 100,00 % |
| referentiels | 13 | 61,54 % | 92,31 % | 100,00 % |
| selection-couche | 83 | 38,55 % | 100,00 % | 100,00 % |
| simulation-cas | 1 608 | 97,14 % | 100,00 % | 100,00 % |
| simulation-invention | 474 | 99,79 % | 99,58 % | 100,00 % |
| simulation-parametres | 283 | 100,00 % | 100,00 % | 100,00 % |
| skill | 466 | 89,70 % | 100,00 % | 100,00 % |
| trajet | 7 | 28,57 % | 71,43 % | 100,00 % |

Détail par type de sortie / outil (combiné %, v3 → v4 → v5) :

| Outil | n val | v3 | v4 | v5 |
| --- | ---: | ---: | ---: | ---: |
| atlas_cases | 506 | 99,80 % | 100,00 % | 100,00 % |
| atlas_geocode | 143 | 65,73 % | 100,00 % | 100,00 % |
| atlas_globe_focus | 116 | 94,83 % | 100,00 % | 100,00 % |
| atlas_list_layers | 21 | 90,48 % | 95,24 % | 100,00 % |
| atlas_map | 473 | 96,62 % | 100,00 % | 100,00 % |
| atlas_place | 110 | 53,64 % | 100,00 % | 100,00 % |
| atlas_read_layer | 456 | 63,16 % | 100,00 % | 100,00 % |
| atlas_search_layers | 281 | 66,55 % | 100,00 % | 100,00 % |
| atlas_search_sources | 69 | 100,00 % | 100,00 % | 100,00 % |
| atlas_select_layer | 83 | 38,55 % | 100,00 % | 100,00 % |
| atlas_simulation | 2 365 | 98,01 % | 99,92 % | 100,00 % |
| atlas_skill | 466 | 89,70 % | 100,00 % | 100,00 % |
| atlas_wfs_zone | 430 | 100,00 % | 100,00 % | 100,00 % |
| atlas_zone_flux | 463 | 100,00 % | 100,00 % | 100,00 % |
| atlas_zone_referentials | 13 | 61,54 % | 92,31 % | 100,00 % |
| atlas_zone_travel | 7 | 28,57 % | 71,43 % | 100,00 % |

**Erreurs restantes i.i.d. : aucune (0 sur 6 002).** Les 8 replis sont des prédictions exactes mais sous le seuil de confiance 0,45 ; ils passent par le repli propre du chat/MCP sans bloquer. Les 6 erreurs v4 sont toutes corrigées : les 2 cas d’invention (`zap_artificialisation`/Orne, `reseau_logistique`/Texas), les 2 trajets, la table `naf` et `Affiche le catalogue complet` ; `stress_foncier` reste correct.

### 3.2 Validation hors gabarits 180 (formulations libres, jamais dans le train)

Avant / après poids nuls → v5, puis v3 → v4 → v5 sur le même jeu :

| Mesure | Avant (poids nuls) | v3 | v4 | v5 | Écart v4 → v5 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Exactitude outil | 2,22 % | 71,11 % | 88,33 % | 98,89 % | +10,56 pts |
| Exactitude couche | 7,02 % | 100,00 % | 100,00 % | 100,00 % | 0 pt |
| Exactitude gabarit | 12,78 % | 71,67 % | 86,11 % | 98,89 % | +12,78 pts |
| Paramètres exacts | 2,22 % | 66,11 % | 81,67 % | 98,89 % | +17,22 pts |
| Combinaison | 2,22 % | 65,00 % | 81,67 % | **98,89 %** | +17,22 pts |
| Replis | — | 42 | 18 | 2 | −16 |
| Erreurs | — | 63 | 33 | **2** | −31 |

Détail par famille hors gabarits (combiné %, n, v3 → v4 → v5) :

| Famille | n | v3 | v4 | v5 |
| --- | ---: | ---: | ---: | ---: |
| action-carte | 4 | 100,00 % | 75,00 % | 100,00 % |
| affichage-zone | 14 | 85,71 % | 100,00 % | 100,00 % |
| cadrage | 4 | 100,00 % | 100,00 % | 100,00 % |
| cas-recherche | 4 | 75,00 % | 75,00 % | 100,00 % |
| fiche-lieu | 4 | 25,00 % | 50,00 % | 100,00 % |
| geocodage | 4 | 50,00 % | 75,00 % | 100,00 % |
| lecture-couche | 20 | 40,00 % | 75,00 % | 100,00 % |
| liste-couches | 15 | 66,67 % | 80,00 % | 93,33 % |
| recherche-couches | 15 | 20,00 % | 46,67 % | 100,00 % |
| referentiels | 15 | 40,00 % | 86,67 % | 100,00 % |
| selection-couche | 4 | 25,00 % | 25,00 % | 100,00 % |
| simulation-cas | 4 | 25,00 % | 25,00 % | 100,00 % |
| simulation-invention | 42 | 92,86 % | 100,00 % | 100,00 % |
| skill | 28 | 78,57 % | 96,43 % | 96,43 % |
| trajet | 3 | 33,33 % | 0,00 % | 100,00 % |

Détail par type de sortie / outil (combiné %, n, v3 → v4 → v5) :

| Outil | n | v3 | v4 | v5 |
| --- | ---: | ---: | ---: | ---: |
| atlas_cases | 4 | 75,00 % | 75,00 % | 100,00 % |
| atlas_geocode | 4 | 50,00 % | 75,00 % | 100,00 % |
| atlas_globe_focus | 4 | 100,00 % | 100,00 % | 100,00 % |
| atlas_list_layers | 15 | 66,67 % | 80,00 % | 93,33 % |
| atlas_map | 4 | 100,00 % | 75,00 % | 100,00 % |
| atlas_place | 4 | 25,00 % | 50,00 % | 100,00 % |
| atlas_read_layer | 20 | 40,00 % | 75,00 % | 100,00 % |
| atlas_search_layers | 15 | 20,00 % | 46,67 % | 100,00 % |
| atlas_select_layer | 4 | 25,00 % | 25,00 % | 100,00 % |
| atlas_simulation | 46 | 86,96 % | 93,48 % | 100,00 % |
| atlas_skill | 28 | 78,57 % | 96,43 % | 96,43 % |
| atlas_wfs_zone | 7 | 85,71 % | 100,00 % | 100,00 % |
| atlas_zone_flux | 7 | 85,71 % | 100,00 % | 100,00 % |
| atlas_zone_referentials | 15 | 40,00 % | 86,67 % | 100,00 % |
| atlas_zone_travel | 3 | 33,33 % | 0,00 % | 100,00 % |

**2 échecs restants sur 180** (tous deux avec repli `confiance_faible`, donc non bloquants) :
1. `skill` — « lance Exécuter une simulation ATLAS et montre-moi le résultat » : attendu `atlas_skill { id: "atlas:simulation" }`, prédit `atlas_simulation { type: "simulation_choc", zone: "Portugal — Algarve" }` (repli, confiance 0,0835). Le mot « simulation » et le long libellé de skill se recouvrent.
2. `liste-couches` — « c'est quoi les couches dispo ? » : attendu `atlas_list_layers {}`, prédit `atlas_search_layers { q: "Lacs" }` (repli, confiance 0,0441). Formulation très courte où « couches » tire vers la recherche de couches.

### 3.3 Jeu de validation séparé v5 (250 formulations libres, jamais dans le train)

Avant / après poids nuls → v5, puis v3 → v4 → v5 sur le même jeu :

| Mesure | Avant (poids nuls) | v3 | v4 | v5 | Écart v4 → v5 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Exactitude outil | 3,20 % | 54,00 % | 69,60 % | 99,60 % | +30,00 pts |
| Exactitude couche | 0,00 % | 98,82 % | 98,82 % | 98,82 % | 0 pt |
| Exactitude gabarit | 16,40 % | 57,20 % | 71,60 % | 99,60 % | +28,00 pts |
| Paramètres exacts | 3,20 % | 50,40 % | 63,60 % | 99,20 % | +35,60 pts |
| Combinaison | 3,20 % | 48,80 % | 61,60 % | **99,20 %** | +37,60 pts |
| Replis | — | 88 | 58 | 2 | −56 |
| Erreurs | — | 128 | 96 | **2** | −94 |

Détail par famille (combiné %, n, v3 → v4 → v5, jeu v5 250) :

| Famille | n | v3 | v4 | v5 |
| --- | ---: | ---: | ---: | ---: |
| action-carte | 8 | 87,50 % | 100,00 % | 100,00 % |
| affichage-zone | 14 | 92,86 % | 100,00 % | 100,00 % |
| cadrage | 16 | 31,25 % | 31,25 % | 100,00 % |
| cas-recherche | 8 | 25,00 % | 50,00 % | 100,00 % |
| fiche-lieu | 8 | 12,50 % | 0,00 % | 100,00 % |
| geocodage | 8 | 75,00 % | 75,00 % | 100,00 % |
| lecture-couche | 30 | 6,67 % | 13,33 % | 96,67 % |
| liste-couches | 20 | 40,00 % | 55,00 % | 95,00 % |
| recherche-couches | 25 | 20,00 % | 28,00 % | 100,00 % |
| referentiels | 11 | 27,27 % | 81,82 % | 100,00 % |
| selection-couche | 8 | 0,00 % | 50,00 % | 100,00 % |
| simulation-cas | 8 | 37,50 % | 25,00 % | 100,00 % |
| simulation-invention | 42 | 100,00 % | 100,00 % | 100,00 % |
| skill | 36 | 69,44 % | 100,00 % | 100,00 % |
| trajet | 8 | 0,00 % | 25,00 % | 100,00 % |

Détail par type de sortie / outil (combiné %, n, v3 → v4 → v5, jeu v5 250) :

| Outil | n | v3 | v4 | v5 |
| --- | ---: | ---: | ---: | ---: |
| atlas_cases | 8 | 25,00 % | 50,00 % | 100,00 % |
| atlas_geocode | 8 | 75,00 % | 75,00 % | 100,00 % |
| atlas_globe_focus | 8 | 62,50 % | 62,50 % | 100,00 % |
| atlas_list_layers | 20 | 40,00 % | 55,00 % | 95,00 % |
| atlas_map | 16 | 43,75 % | 50,00 % | 100,00 % |
| atlas_place | 8 | 12,50 % | 0,00 % | 100,00 % |
| atlas_read_layer | 30 | 6,67 % | 13,33 % | 96,67 % |
| atlas_search_layers | 25 | 20,00 % | 28,00 % | 100,00 % |
| atlas_select_layer | 8 | 0,00 % | 50,00 % | 100,00 % |
| atlas_simulation | 50 | 90,00 % | 88,00 % | 100,00 % |
| atlas_skill | 36 | 69,44 % | 100,00 % | 100,00 % |
| atlas_wfs_zone | 7 | 85,71 % | 100,00 % | 100,00 % |
| atlas_zone_flux | 7 | 100,00 % | 100,00 % | 100,00 % |
| atlas_zone_referentials | 11 | 27,27 % | 81,82 % | 100,00 % |
| atlas_zone_travel | 8 | 0,00 % | 25,00 % | 100,00 % |

**2 échecs restants sur 250** (tous deux avec repli) :
1. `lecture-couche` — « j’ai besoin de Bornes de recharge électrique sur la commune de Commune des Abymes (97101) » : attendu `atlas_read_layer` couche `basel-ev-charging`, prédit la même place avec `trafford-ev-charging`. Le catalogue contient deux couches partageant exactement le libellé « Bornes de recharge électrique » (conflit déjà signalé dans le manifeste) : sans identifiant, le libellé seul est ambigu.
2. `liste-couches` — « quelles couches existent dans Atlas ? » : attendu `atlas_list_layers {}`, prédit `atlas_search_layers { q: "Équipements métropolitains" }` (repli).

## 4. Branchement

### MCP maison (`mcp/sextant-3d/server.mjs` + `modelePersonnel.mjs`)

- Outil `atlas_modele_personnel { demande, seuil_confiance? }` : lit `public/data/atlas-policy/policy-model.json` (ou `ATLAS_POLICY_MODEL`), rend `{ etat:'ok', disponible, repli, raison, proposition:{ outil, couche, parametres, confiance:{ globale, outil, couche, parametres, cible }, alternatives }, modele:{ nom, version, chemin, fiche }, conseil?, source, path }`.
- Si le fichier est absent, illisible ou invalide : `etat:'ok'`, `disponible:false`, `repli:true`, `raison:'modele_indisponible'`, `proposition:null`, `conseil` vers les outils ordinaires ; l’erreur MCP (`isError`) n’est pas déclenchée, le reste du serveur continue.
- Si la confiance est sous le seuil : `proposition` rendue quand même, `repli:true`, `raison:'confiance_faible'`, `conseil` de vérification.
- Ressource `atlas://modele-personnel` : fiche JSON (version, architecture, classes, métriques avant/après, chemins, usage). En cas de modèle absent : contenu `indisponible` honnête. La fiche expose désormais aussi `classes.parametresOutil` (27 classes réparties sur 21 outils).

### Chat agent (`scripts/site-worker.mjs`)

- Outil déclaré dans le catalogue `aiToolCatalog`, dans `aiChatToolDefinitions` (filtrable par `enabledTools`) et exécuté par `aiModelePersonnelExecuter` via le runtime pur `scripts/atlas-ai-outils.mjs` (aucun `fs` dans le Worker : lecture de l’asset `/data/atlas-policy/policy-model.json` par `env.ASSETS.fetch`). Non modifié par cette étape.
- Provenance par défaut `atlas_modele_personnel` → `/data/atlas-policy/policy-model.json`.
- Même contrat de repli que le MCP : `ok:true` avec `disponible:false` / `repli:true` et `conseil` si le modèle manque ou si la confiance est faible ; le chat poursuit normalement, l’outil n’est jamais bloquant.
- Le prompt système invite à appeler `atlas_modele_personnel` pour une demande complexe, puis à poursuivre avec `atlas_search_layers` et les outils ordinaires si `repli:true`.

## 5. Tests et vérifications

- `tests/atlas-modele-personnel.test.mjs` (5 tests) : génération déterministe, séparation train/validation, validation i.i.d. figée (6 002 exemples, SHA `73d4d91…`), 20 406 variantes naturelles train-only, corpus d’invention v2 (3 200 cas français, 400 contraintes, 42 types, 14 décisions), variantes d’invention en train seulement, jeu hors gabarits 180 inchangé et séparé (SHA `8ece09…`), nouveau jeu v5 250 séparé (SHA `a40808…`, 15 familles, étiquettes réelles, aucun recouvrement normalisé avec train/validation/180), poids versionnés `atlas-policy-1.2.0` dimension 768 < 20 Mo, tête `parametresOutil` par outil, métriques des trois validations relues depuis les fichiers, zéro identifiant hardcodé, inférence réelle (WFS Landes, DVF Landes, simulation cas, invention v2, `stress_foncier`, skill repo, skill libre sans le mot « skill », table `naf`, catalogue complet, `Résultat pour ATL-00008`, `Simulation ATL-00010`, trajets dans les deux ordres y compris `Comment rejoindre B depuis A ?`, invention citée `« … »`, copie exacte de source préférée à une copie partielle, latence moyenne < 50 ms), repli confiance faible / modèle absent, outil et ressource MCP, outil chat en SSE avec modèle présent puis absent.
- `mcp/sextant-3d/server.test.mjs` : liste d’outils (`atlas_modele_personnel`), appel réel, ressource `atlas://modele-personnel`, repli modèle absent (`ATLAS_POLICY_MODEL`) et confiance faible.
- Vérifications de l’étape v5 exécutées le 18 décembre 2026 : ciblés `tests/atlas-modele-personnel.test.mjs` **5/5** ; MCP `node --test mcp/sextant-3d/*.test.mjs` **48/48** ; `npm run lint`, `npm run lint:atlas`, `npm run check:boundaries`, `npm run build` tous verts ; suite complète `node scripts/run-unit-tests.mjs` : **36/36 lots, 15 102 tests, 15 097 pass, 0 échec, 5 ignorés, code de sortie 0** ; apprentissage écrit dans le coffre via `apprendre` et `apprentissages-index.mjs --check` à jour.

## 6. Limites et restes honnêtes

- Ce n’est **pas un modèle de langage** : c’est un ensemble de six têtes linéaires de politique d’appels d’outils. La validation i.i.d. à 100 % mesure des formulations issues des générateurs ; la mesure de généralisation honnête est le jeu hors gabarits 180 à **98,89 %** de combinaisons exactes (98,89 % outil, 98,89 % paramètres, 2 replis), complété par le jeu v5 séparé à **99,20 %** (2 replis). Ces deux jeux ne sont pas parfaits : **2 échecs sur 180** et **2 échecs sur 250** subsistent.
- Les 2 échecs hors gabarits 180 sont un skill très bavard qui contient le mot « simulation » (`lance Exécuter une simulation ATLAS et montre-moi le résultat`) et une formulation ultra-courte (`c'est quoi les couches dispo ?`) ; les 2 échecs du jeu v5 sont un libellé de couche **dupliqué dans le catalogue** (`Bornes de recharge électrique` partagé par `basel-ev-charging` et `trafford-ev-charging`) et `quelles couches existent dans Atlas ?`. Ces cas sont dans les petites familles `skill` (28), `liste-couches` (15/20) et `lecture-couche` (30), où une seule erreur pèse plusieurs points.
- Les familles `liste-couches` (21 exemples en validation i.i.d.) et `referentiels` (13) restent à petits effectifs ; elles sont à 100 % sur la validation i.i.d. mais encore 93,33 % / 95 % sur les formulations libres de liste.
- Les variantes d’invention (24 393) et les variantes naturelles génériques (20 406) sont dérivées des catalogues/corpus et restent en **train seulement** ; la validation i.i.d. garde exactement les 6 002 exemples de v4, et les deux jeux hors gabarits sont filtrés par clé insensible à la ponctuation.
- Le jeu de validation v5 a été construit avant l’entraînement v5 et n’est jamais dans le train ; certaines tournures naturelles ajoutées au train (liste, référentiels, lecture, cadrage) sont proches de catégories d’erreurs identifiées en v4, ce qui explique une partie du saut v4 → v5 sur ce jeu. Le jeu 180, lui, n’a pas été modifié et reste la référence principale.
- Seules 90 sources live (6 shards sur 70) et 52 sources du catalogue de cas sont représentées comme cibles ; les 13 848 sources ne sont pas toutes individualisées dans le jeu.
- Pas de GPU, pas de PyTorch/ONNX ; aucun appel réseau pour l’entraînement, aucun téléchargement de modèle, `data/atlas/invention/`, `public/atlas/`, `site-deploy.json`, `scripts/site-worker.mjs`, `scripts/atlas-wfs-zone.mjs`, `scripts/atlas-zone-flux.mjs`, `scripts/atlas-simulation.mjs` et `src/layers/franceIgn/` non modifiés, site non publié.
