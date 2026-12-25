# Étape 85 — les derniers trous fermés ou prouvés fermés (2026-12-25)

## 1. Sources branchées par découverte générique

- **974 La Réunion — sites classés/inscrits** : le WFS SITE `Site_Mapfile_Reunion` reste en erreur SQL PostGIS côté serveur. Découverte générique : organisation DEAL sur data.gouv.fr → hôte Lizmap candidat `https://deal974.lizmap.com/` (page d'accueil avec liens WFS) → GetCapabilities WFS `00cartogenerale/deal_reunion` (243 couches) → couche `Sites_Classes_-_Inscrits` → GetFeature GeoJSON `SRSNAME=EPSG:4326`. **7 sites lus** (5 classés, 2 inscrits), dates 1973–1996, polygones WGS84. Pack : `public/atlas/referentiels/contraintes/sites-974.json`.
- **987 Polynésie française — monuments** : recherche ArcGIS Online `patrimoine` sur la bbox du territoire → `Articles_Tahiti_Heritage_vue/FeatureServer/0` (Tefenua / Tahiti Heritage, `services.arcgis.com/L4H4rU26VyhEF588`). 2469 points lus, recoupement avec les 48 communes officielles, filtre catégories monuments/bâti/archéologie/religieux → **949 points retenus** dans `public/atlas/referentiels/contraintes/monuments-987.json`. Source explicitement qualifiée d’**inventaire culturel, pas registre légal des protections**.
- **976 Mayotte — sites** : la source SITE publiée `Site_Mapfile_Mayotte` répond HTTP 200 avec **0 objet**. Autres pistes testées : `deal976.lizmap.com` HTTP 200 page Lizmap Cloud sans projet WFS, data.gouv.fr 0 jeu, ArcGIS Online 0 couche. Pack `sites-976.json` supprimé ; statut `vide`, preuve datée dans `sources-outre-mer.json` et `couverture.json`.
- Aucun cas spécial par département, aucune URL de portail ni commune en dur : `scripts/build-outre-mer.mjs` découvre par données (organisation → hôte Lizmap → capacités → titre de couche ; recherche ArcGIS + bbox + recoupement communes) et `scripts/build-couverture.mjs` rejoue les preuves manquantes.

## 2. Trous bloqués, datés et sourcés (URL testée, HTTP, réponse)

Tous dans `public/atlas/referentiels/couverture.json` (servi à `https://sextant-application-wgbp6l.freebuff.site/atlas/referentiels/couverture.json`, HTTP 200, 353 784 octets, md5 identique au local) et `sources-outre-mer.json` :

- **987 sites** : aucun registre de sites classés/inscrits publié (data.gouv.fr HTTP 200 0 jeu, ArcGIS ne retourne que l’inventaire culturel Tahiti Heritage, SITE aucun Mapfile). Bloqué daté ; l’inventaire culturel n’est pas transformé en registre légal.
- **988 sites**, **986 sites**, **984 sites**, **989 sites** : aucun inventaire publié (SITE aucun Mapfile, data.gouv.fr HTTP 200 0 jeu, ArcGIS Online 0 couche).
- **986 Uvea parcellaire** : archive cadastre Etalab HTTP 404 ; recherche ArcGIS « Wallis et Futuna parcelles cadastrales » HTTP 200 0 candidat ; Fugamotu (GeoNode) sans portail public ni couche foncière ouverte.
- **988 Maré, Lifou, Ouvéa parcellaire** : `cadastre_centroide` ArcGIS HTTP 200 `count=0` pour Maré ; `BDLOC` HTTP 200 `count=0` ; 30/33 communes couvertes.
- **987 Rapa parcellaire** : `CAD_parcelles_open` ArcGIS HTTP 200 `count=0` ; 47/48 communes couvertes.
- **986 monuments, 984 monuments, 989 monuments** : data.gouv.fr HTTP 200 0 jeu ; recherche ArcGIS Online sur bbox HTTP 200 0 couche ; data.gouv.nc limité à la Nouvelle-Calédonie.
- **988 monuments** : statut **partiel** — inventaire Province Sud seulement (6 points géolocalisés, 1 seule commune couverte : Nouméa) ; les 32 autres communes sont listées non couvertes avec statut `partiel`, URL data.gouv.nc testée HTTP 200, raison et date.
- **989 Clipperton** : commune officielle 98901 existe (`geo.api.gouv.fr` HTTP 200), aucun référentiel publié (Etalab 404, SITE aucun Mapfile, data.gouv.fr 0, ArcGIS 0, data.gouv.nc limité NC). `detail-989.json` et `progression-detail.json` portent le blocage structuré (statut, urlTestee, codeHttp, reponseServeur, raison, date, preuves) ; `couverture.json` reprend ces preuves.

## 3. Inventaire de couverture et écran du dossier

`public/atlas/referentiels/couverture.json` — date 2026-12-25, 7 dimensions :

| Dimension | Territoires couverts | Unités non couvertes |
|---|---|---|
| commune | 12/13 | 1 (989) |
| zonage | 12/13 | 1 (989) |
| ppr | 12/13 | 1 (989) |
| parcellaire | 6/13 | 16 (975, 977, 984, 986, 987, 988, 989) |
| verdicts | 6/13 | 16 (idem parcellaire) |
| monuments | 9/13 | 41 (984, 986, 988 partiel ×32, 989) |
| sites | 4/13 | 111 (975, 976 vide, 977, 978, 984, 986, 987, 988, 989) |

Chaque entrée non couverte porte `statut` (`bloque`, `vide` ou `partiel`), `urlTestee`, `codeHttp`, `reponseServeur`, `raison`, `date`, plus `preuves` détaillées.

**Écran** : `scripts/atlas-investissement.mjs` charge `couverture.json` via `env.ASSETS`, calcule la ligne pour la commune demandée (`couverturePour(code, dept)`) et la renvoie dans `couverture` et dans `texte`. `public/atlas/dossier-atelier.js` affiche `<p data-adp-couverture>` en tête de la décision d’investissement. La route `/api/ai/chat` charge désormais l’écran du dossier pour une mission d’investissement (`type: map`, `action: dossier`, `ecran`) : l’onglet **Dossier** affiche la ligne de couverture, y compris quand un trou existe. Vérifié en production : `98901` → `commune ✗ · zonage ✗ · PPR ✗ · parcellaire ✗ · verdicts ✗ · monuments ✗ · sites ✗` avec raison datée ; `974` → 7 ✓ ; métropole → 7 ✓.

## 4. Mesure 130 communes + 30 DROM-COM (une seule, sur la publication 1)

- Base : `https://sextant-application-wgbp6l.freebuff.site` ; **2026-12-25T02:09:59.335Z** ; **graine neuve 2026122565** (écrite dans le JSON/MD) ; concurrence **1** ; **cache effacé** ; délai 600 ms ; retries 1.
- **130 communes** : 100 tirées (99 métropole + 1 Outre-mer) + 30 DROM-COM supplémentaires = **31 DROM-COM**, 99 métropole.
- **0 échec de requête** ; **budget max 6/10**, moyenne 1,43, 0 dépassement.
- `nbval` par dimension sur 130 : commune **130**, parcellaire **125**, zonage **130**, ppr **130**, monuments **127**, sites **113**, verdicts **125**, budget **130** ; nbval moyen 7,77 ; 113/130 à 8/8.
- **Métropole : aucune régression** — 99/99 communes ont les 8 dimensions (commune, parcellaire, zonage, ppr, monuments, sites, verdicts, budget).
- **Unités manquantes nommées avec leur blocage daté** : `resume.unitesNonCouvertes` dans `captures/e85-130-30.json` (36 entrées de dimension : 5 parcellaire, 5 verdicts, 9 monuments, 17 sites), chacune avec `statut`, `urlTestee`, `codeHttp`, `reponseServeur`, `raison`, `date` depuis `couverture.json`. L’échantillon contient notamment : 984 Crozet/Terre-Adélie (parcellaire/monuments/sites), 986 Uvea (parcellaire/verdicts/monuments/sites), 988 Maré (parcellaire/verdicts/sites + monuments partiel), 987 Rapa (parcellaire/verdicts/sites ; monuments couverts), 976 Chiconi (sites vide).
- **Progrès constatés** : 974 Saint-Louis (97414) et L’Étang-Salé (97404) = 8/8 grâce aux sites Lizmap ; 987 monuments couverts (Rapa, Huahine, etc.) grâce à l’inventaire Tahiti Heritage ; 988 monuments incluent les communes partielles (Farino, Hienghène, Maré, Ouégoa, Poindimié, Touho).
- **Note de lecture** : le `nbval` de la dimension `monuments` compte comme renseignée une source publiée et datée, même partielle (inventaire Province Sud 988). La couverture et la ligne du dossier marquent ces 32 communes comme non couvertes (`partiel`) avec raison datée ; les unités concernées figurent dans `unitesNonCouvertes` et dans `captures/e85-130-30.md`.
- Preuves : `captures/e85-130-30.json`, `captures/e85-130-30.md`.

## 5. Preuves d’écran 390×844 sur le site publié (publication 3)

- **Territoire nouvellement couvert (974 La Réunion), commune et métier jamais faits** : **L’Étang-Salé (97404), reprise/M&A (mna)** — `https://sextant-application-wgbp6l.freebuff.site/?t=e85etangsale`, **2026-12-25T02:27:41.892Z**.
  - Chat : ligne `État de couverture : Couverture 2026-12-25 — territoire 974 : commune ✓ · zonage ✓ · PPR ✓ · parcellaire ✓ · verdicts ✓ · monuments ✓ · sites ✓ — aucune unité manquante`.
  - Dossier : `data-adp-couverture` affiche la même ligne dans l’onglet Dossier (`loaded: true`).
  - Carte : 21 points, source `Etalab / DGFiP — cadastre, archive communale des parcelles… date 2026-12-25`, 13 contraintes réelles (PPR, zonage).
  - Fiche : parcelle `97404000AB0008` (1 184 500 m²), verdict `bloquee`, contraintes PPR Etang Salé / littoraux datées 2016-01-26 et 2017-03-16, source et date affichées.
  - Captures : `captures/e85-live/etang-sale-mna-chat.png`, `-dossier.png`, `-carte.png`, `-fiche.png` ; JSON `captures/e85-live/etang-sale-mna.json`.
- **Métropole (non-régression)** : **Bayonne (64102), tournée commerciale (tournee)** — `https://sextant-application-wgbp6l.freebuff.site/?t=e85bayonne`, **2026-12-25T02:28:22.292Z**.
  - Chat et dossier : `État de couverture : Couverture 2026-12-25 (métropole) : commune ✓ · zonage ✓ · PPR ✓ · parcellaire ✓ · verdicts ✓ · monuments ✓ · sites ✓ — aucune unité manquante`.
  - Carte : 29 points, 21 contraintes réelles (PPR, monuments, sites, zonage), source Etalab/DGFiP et date 2026-12-25.
  - Fiche : parcelle `64102000ZA0060` (295 494 m²), verdict `bloquee`, PPRi Bayonne daté 2012-07-23.
  - Captures : `captures/e85-live/bayonne-tournee-chat.png`, `-dossier.png`, `-carte.png`, `-fiche.png` ; JSON `captures/e85-live/bayonne-tournee.json`.

## 6. Contrôles et outil

- `npm run lint:atlas` : OK (ATLAS root and 24 browser scripts checked).
- `npm run build` : OK (ATLAS assets checked: 244 sources: 13848).
- Tests ciblés `node --test tests/atlas-etape79-constructibilite.test.mjs tests/atlas-etape79-vigilance-apikey.test.mjs tests/atlas-etape80-contraintes-investissement.test.mjs` : **16/16** verts.
- `node --test mcp/sextant-3d/*.test.mjs` : **48/48** verts ; `node mcp/sextant-3d/apprentissages-index.mjs --check` : OK.
- JSON des services testés : `captures/e85-services.json` (61 entrées : URLs, statuts, objets, notes).

## 7. Publications et tête `main`

- Commit poussé `main` : **`4d284caa`** (sites 974, monuments 987, `couverture.json`, ligne dossier, `detail-989`, preuves) ; commit de clôture E85 : celui qui contient ce fichier (parent `4d284caa`).
- **Publication 1** `e85-20261225-deploy-01` — production, 2026-12-25T02:00:47Z → 02:00:50Z : sources 974/987, couverture.json, ligne dossier. **La mesure 130+30 a été faite sur cette publication** (2026-12-25T02:09:59Z).
- **Publication 2** `e85-20261225-dossier-couverture-02` — production, 02:24:23Z → 02:24:25Z : la route chat charge l’écran du dossier (premier essai sans `type: map` → l’onglet Dossier restait vide ; corrigé en publication 3).
- **Publication 3** `e85-20261225-dossier-couverture-03` — production, 02:25:43Z → 02:25:45Z : `type: map, action: dossier` pour charger le dossier ; raison : l’écran du dossier devient lisible avec la ligne de couverture. Captures finales prises sur cette publication ; mesure non relancée (changement de routage/affichage uniquement, aucune logique de constructibilité modifiée).
- Site publié : `https://sextant-application-wgbp6l.freebuff.site` (inspect : `published: true`). Clé SSH et `.ssh-github/` supprimées après le push.
