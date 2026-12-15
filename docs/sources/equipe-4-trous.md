# Équipe 4 — les trous des équipes 1 à 3

Relevé et branchement du **15 décembre 2026**, entre 01:16 et 02:10 UTC, dans le
dépôt `Jazzyrux/sextant` (branche `main`, tête de départ `f6041989`). Chaque
chiffre vient d'une commande réellement lancée depuis la VM de ce chat ; les
fichiers produits sont dans `public/atlas/referentiels/` et le script qui les
reconstruit est `scripts/build-terrain-layers.mjs` (sous-commandes `finess`,
`znieff`, `vigicrues`, `pharmacies`, `entreprises`).

Méthode commune : un fichier officiel trop lourd pour un seul chargement
navigateur est lu **en entier** par le script, simplifié quand c'est de la
géométrie (Douglas-Peucker, anneaux fermés), puis écrit en morceaux servis
statiquement. Le lecteur correspondant est ajouté dans `public/atlas/open-bases.js`
(section « référentiels officiels découpés côté dépôt ») et sa ligne apparaît
dans la liste unique `Couches`, sans menu séparé. Rien de `public/data/`, de
`services/pipeline/` ni de `public/atlas/connectors/` n'est touché.

## 1. FINESS — référentiel officiel des établissements de santé

| Étape | Mesure |
| --- | --- |
| Fichier source | `static.data.gouv.fr/resources/open-finess/20250327-210757/finess-enrichi.csv`, `content-length` 39 674 772 o |
| Téléchargé | 39 674 772 o (37,84 Mo) |
| Lignes lues | **89 551** (ligne d'en-tête exclue, 48 colonnes) |
| Lignes avec longitude et latitude valides | **89 551** (100 %) |
| Points posés sur la carte | **89 551** |
| Découpage | **92 fichiers départementaux** (`finess/finess-<dept>.json`) + `finess/index.json` |
| Poids | 14 008 000 o pour l'ensemble (13,35 Mo) |

Le fichier ne contient aucun établissement sans coordonnée : les 89 551 fiches
sont géolocalisées par la source et posées telles quelles. Le département est lu
sur le code postal (3 chiffres pour l'outre-mer). La fiche de la couche porte le
nom, la catégorie, le code postal et la commune de chaque établissement.

Couche : `ouv-fr-finess` (santé, 89 551 établissements). **Verdict : branché et
vérifié en ligne**, `drawn == total == 89 551` (voir §5).

## 2. ZNIEFF 1, ZNIEFF 2, Natura 2000 SIC et ZPS

Les quatre types WFS `patrinat_*` sont lus en entier (pagination `COUNT=200` +
`STARTINDEX` jusqu'à `numberMatched`), chaque anneau est simplifié par
Douglas-Peucker puis arrondi à 4 décimales (11 m), refermé sur son premier
sommet. **Aucun objet n'est retiré** : le nombre d'objets avant et après
simplification est identique, seule la géométrie change.

| Couche (id) | Objets annoncés | Objets posés avant → après | Sommets avant → après | Géométrie brute lue | Fichier écrit | Seuil DP |
| --- | --- | --- | --- | --- | --- | --- |
| ZNIEFF type 1 (`ouv-fr-znieff1`) | 17 626 | 17 626 → **17 626** | 4 455 268 → 406 060 | 118,39 Mo | `znieff1.json` **8 849 285 o** (8,44 Mo) | 0,0012° |
| ZNIEFF type 2 (`ouv-fr-znieff2`) | 2 271 | 2 271 → **2 271** | 3 799 826 → 185 310 | 95,74 Mo | `znieff2.json` **3 436 283 o** (3,28 Mo) | 0,0025° |
| Natura 2000 SIC (`ouv-fr-natura2000-sic`) | 1 355 | 1 355 → **1 355** | 4 145 901 → 188 885 | 104,55 Mo | `natura2000-sic.json` **3 410 370 o** (3,25 Mo) | 0,0015° |
| Natura 2000 ZPS (`ouv-fr-natura2000-zps`) | 407 | 407 → **407** | 1 015 424 → 57 540 | 25,64 Mo | `natura2000-zps.json` **1 027 224 o** (0,98 Mo) | 0,0015° |
| **Total** | **21 659** | **21 659 → 21 659** | **13 416 419 → 837 795** | **344,32 Mo** | **16,72 Mo** | |

Tous les anneaux sont fermés (`premier sommet == dernier sommet`). Les quatre
lignes sont dans `Couches` ; la fiche de chacune écrit le seuil, les sommets
avant/après et le volume brut. **Verdict : branché et vérifié en ligne**,
`drawn == total` pour les quatre (17 626, 2 271, 1 355, 407).

## 3. Vigicrues et les autres sources refusées pour le CORS

**Vigicrues** (`InfoVigiCru.geojson`, 337 tronçons) : la source renvoie `302` vers
`/services/InfoVigiCru.geojson` puis `200`, **sans aucun en-tête
`Access-Control-Allow-Origin`** (mesuré avec `Origin:
https://sextant-application-wgbp6l.freebuff.site`). Le relais du site
(`/api/catalogue/asset?url=`) n'accepte, lui, que les URL
`github.com/Jazzyrux/sextant/releases/download/…` : il refuse une URL Vigicrues
en `400`. D'où le **relevé versionné** :

| Mesure | Valeur |
| --- | --- |
| Objets reçus | 337 |
| Tronçons écrits | **337** en polylignes complètes (jamais un point) |
| Sommets | 56 110 |
| Fichier | `public/atlas/referentiels/vigicrues.json`, **1 085 959 o** (1,04 Mo) |
| Couche | `ouv-fr-vigicrues`, `geometry: 'line'`, couleur bleue |

**Autre source refusée pour le CORS : MagOSM** (même WFS que les hôpitaux dont
le navigateur avait bloqué la réponse). Le WFS répond maintenant
`Access-Control-Allow-Origin: *` à la sonde, mais la réponse des pharmacies
pèse 22 009 973 o : elle est traitée comme Vigicrues, par relevé versionné.

| Mesure | Valeur |
| --- | --- |
| Objets reçus | 19 157 |
| Pharmacies posées | **19 157** (un point par officine) |
| Réponse brute | 22 009 973 o (20,99 Mo) |
| Fichier | `public/atlas/referentiels/pharmacies.json`, **1 591 545 o** (1,52 Mo) |
| Couche | `ouv-fr-pharmacies-magosm` |

**Verdict : branché et vérifié en ligne**, Vigicrues `drawn == total == 337`,
pharmacies `drawn == total == 19 157`. Aucun autre refus des équipes 1 à 3 ne
portait la seule cause CORS.

## 4. Entreprises — SIRENE géolocalisé par l'INSEE

Aucune API de recherche (elles plafonnent le décalage). La source retenue est le
fichier officiel INSEE de **géolocalisation des établissements du répertoire
SIRENE** (millésime novembre 2026, remplaçant en avril 2026 le jeu
« SIRENE géolocalisée par la BAN »).

| Étape | Mesure |
| --- | --- |
| Ressource data.gouv.fr | `geolocalisation-des-etablissements-du-repertoire-sirene-pour-les-etudes-statistiques/20261123-063835/geoloc-…-csv.zip` |
| ZIP | 1 225 529 963 o (1,14 Gio) |
| CSV décompressé | 4 260 349 247 o (3,97 Gio) |
| **Lignes lues** | **38 136 337** (séparateur `;`, colonnes `y_latitude` et `x_longitude`) |
| Établissements géolocalisés | **38 136 337** (100 %) |
| Départements couverts | 98 |
| Maillage écrit | **445 146 mailles de 0,01°** (1,1 km × 0,8 km), 98 368 581 mailles vides non écrites |
| Fichier | `public/atlas/referentiels/entreprises.json`, **16 884 152 o** (16,10 Mo) |
| Couche | `ouv-fr-entreprises-sirene`, compteur = 38 136 337 |

Chaque ligne du fichier porte une latitude et une longitude : les 38 136 337
établissements sont localisés et regroupés en mailles, comme la BAN (26 056 276
adresses en 1 242 127 mailles de 0,0045°) et DVF. La fiche de la couche écrit la
méthode et le chiffre réel : 38 136 337 lignes lues, 38 136 337 géolocalisées,
445 146 mailles. **Verdict : branché et vérifié en ligne**, `drawn == total ==
445 146`.

## 5. Rendu — une capture par famille dans le navigateur publié

Navigateur complet sur `https://sextant-application-wgbp6l.freebuff.site`, après
republication. Pour chaque famille, la lentille est passée en « Carte » (tous
les points ont `z = 1`), chaque couche est allumée par `ATLAS_LIVE.toggle(id,
true)`, puis `ATLAS_LIVE.progress(id)` est lu jusqu'à `done`. `drawn` est le
nombre d'objets réellement peints, `total` le nombre d'objets chargés.

| Famille | Couche | Objets lus | `drawn` | `total` | `drawn == total` | Capture |
| --- | --- | --- | --- | --- | --- | --- |
| Énergie | `ouv-fr-lignes-electriques` | 14 486 | 14 486 | 14 486 | oui | `_equipe4/energie.png` |
| Énergie | `ouv-fr-postes-transformation` | 4 133 | 4 133 | 4 133 | oui | |
| Énergie | `ouv-fr-parc-production` | 143 665 | 104 | 104 | oui | |
| Risques | `ouv-fr-vigicrues` | 337 | 337 | 337 | oui | `_equipe4/risques.png` |
| Risques | `ouv-fr-seismes-renass` | 20 000 | 20 000 | 20 000 | oui | |
| Eau | `ouv-fr-nappes` | — | — | — | **non : échec HTTP 400** | `_equipe4/eau.png` |
| Eau | `rivers` | 1 454 | 1 454 | 1 454 | oui | |
| Eau | `lakes` | 1 355 | 1 355 | 1 355 | oui | |
| Transport | `ouvert-postgis-railways` | 25 413 | 25 413 | 25 413 | oui | `_equipe4/transport.png` |
| Transport | `ouv-monde-aeroports` | 86 529 | 86 529 | 86 529 | oui | |
| Biodiversité | `ouv-fr-znieff1` | 17 626 | 17 626 | 17 626 | oui | `_equipe4/biodiversite.png` |
| Biodiversité | `ouv-fr-znieff2` | 2 271 | 2 271 | 2 271 | oui | |
| Biodiversité | `ouv-fr-natura2000-sic` | 1 355 | 1 355 | 1 355 | oui | |
| Biodiversité | `ouv-fr-natura2000-zps` | 407 | 407 | 407 | oui | |
| Biodiversité | `ouv-fr-reserves-naturelles` | 189 | 189 | 189 | oui | |
| Santé | `ouv-fr-finess` | 89 551 | 89 551 | 89 551 | oui | `_equipe4/sante.png` |
| Santé | `ouv-fr-hopitaux` | 49 286 | 49 286 | 49 286 | oui | |
| Santé | `ouv-fr-pharmacies-magosm` | 19 157 | 19 157 | 19 157 | oui | |
| Démographie | `ouv-fr-communes` | 34 969 | 34 969 | 34 969 | oui | `_equipe4/demographie.png` |
| Éducation | `ouv-fr-ecoles` | 68 549 | 68 549 | 68 549 | oui | `_equipe4/education.png` |
| Marchés publics | `ouv-fr-marches-publics` | 1 736 403 | 106 | 106 | oui | `_equipe4/marches-publics.png` |
| Entreprises | `ouv-fr-entreprises-sirene` | 38 136 337 | 445 146 | 445 146 | oui | `_equipe4/entreprises.png` |

Les captures sont dans `docs/sources/_equipe4/` (un PNG par famille, plus
`entreprises.png`).

### 5.1 Un blocage chiffré — stations de nappes Hubeau (`ouv-fr-nappes`)

La couche de l'équipe 1 ne se charge pas dans le navigateur :
`GET https://hubeau.eaufrance.fr/api/v1/niveaux_nappes/stations?format=json&size=10000&page=3`
→ **HTTP 400**, corps `{"code":"InvalidRequest","field_errors":[{"code":"ValidatePageDepth","message":"… `page` * `size` … can not be more than 20000"}]}`.
La source annonce `count` **23 416** stations mais refuse toute page au-delà de
20 000 résultats : **20 000 stations lisibles au maximum, 3 416 inaccessibles**
par cette pagination. La page 3 fait échouer le lecteur entier, donc la couche
reste à l'état « échec » et ne dessine rien. Le lecteur appartient à l'équipe 1
(`public/atlas/open-bases.js`, lignes de `readNappesPiezometriques`) et n'a pas
été modifié ici. Correction possible : lire `size=1000&page=1..20` (plafond dur
20 000) et déclarer les 3 416 restantes comme blocage, ou passer par un relevé
versionné comme Vigicrues.

### 5.2 État de `npm test`

`npm test`, `npm run build` et `npm run check:boundaries` finissent à 0 pour le
build et les frontières ; `npm run build` → `ATLAS assets checked: 222 sources:
13848`, code 0 ; `npm run check:boundaries` → code 0.

`npm test` n'est **pas à 0 sur la tête de départ `f6041989`**, avant toute
écriture de cette session : 14 549 tests, 14 346 passent, 198 échouent, 5 sont
ignorés (`skipped`, pas de test supprimé ni ignoré par cette équipe). Les échecs
sont dans les tests d'interface du cockpit et des panneaux (`src/cockpitMarkup.test.mjs`,
`src/contextTabKeyboard.test.mjs`, `src/ui/awarenessPanel.test.mjs`,
`src/ui/missionPanels.test.mjs`, `src/ui/radioPanel.test.mjs`,
`src/ui/radioPanelActions.test.mjs`), vérifiés en remettant `open-bases.js` de
côté (`git stash`) : `node --test src/cockpitMarkup.test.mjs
src/contextTabKeyboard.test.mjs` → `pass 0, fail 2` fichiers ; `node --test
src/ui/awarenessPanel.test.mjs` → `tests 1, pass 0, fail 1`. Aucun test ne
touche `public/atlas/referentiels/` ni les lecteurs ajoutés ici.

## 6. Commits poussés sur `main`

| Commit | Trous fermés |
| --- | --- |
| `9959bc62` | FINESS entier, 89 551 établissements, 92 fichiers départementaux |
| `7c6a816c` | ZNIEFF 1, ZNIEFF 2, Natura 2000 SIC et ZPS, tous les objets simplifiés |
| `987eeec5` | Vigicrues (337 tronçons) et pharmacies MagOSM par relevé versionné |
| `d2ecd836` | SIRENE géolocalisé INSEE entier, 38 136 337 établissements lus |
| note `equipe-4-trous.md` | ce document et les captures |

Chaque commit a été poussé sur `ssh://git@github.com/Jazzyrux/sextant.git`
(`main`) puis republié sur le site de production, avec une seule vérification en
ligne par lot.
