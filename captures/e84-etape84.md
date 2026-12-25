# Étape 84 — outre-mer couvert par la donnée (2026-12-25)

## Ce qui est branché, découvert sans table en dur

Découverte générique (`scripts/build-outre-mer.mjs`) : territoires = codes INSEE à 3 caractères dérivés de `geo.api.gouv.fr/communes`, puis pour chacun recherche ArcGIS Online, inspection des schémas de couches (commune + surface + géométrie), lecture paginée ; portail SITE découvert depuis sa page de cartographie (Mapfiles `site_polygone`, `type_site` 1 = inscrit, 2 = classé, entités sans nom ignorées) ; jeux « patrimoine » de data.gouv.nc recoupés avec les communes officielles du territoire, et recherche data.gouv.fr.

- **Cadastre Nouvelle-Calédonie (988)** : `cadastre_centroide` FeatureServer (ArcGIS Online, `TZcrgU6CIbqWt9Qv`), champs `commune`, `surf_cad` (ha/a/ca), `nic`, point WGS84. **77 113 parcelles lues, 30/33 communes** (Lifou, Maré, Ouvéa non publiées par la source). Pack par commune dans `public/atlas/referentiels/cadastre-outre-mer/988xx.json`.
- **Cadastre Polynésie française (987)** : `CAD_parcelles_open/FeatureServer/0` (ArcGIS Online, `L4H4rU26VyhEF588`), champs `commune`, `surface_m2`, `iu_parcelle`, géométrie transformée en centroïde publié. **177 343 parcelles lues, 47/48 communes** (Rapa non publiée). Packs `987xx.json`.
- **Cadastre national (971–976)** : les archives/WFS Etalab existants restent la source (aucune régression).
- **Sites classés/inscrits** : portail SITE (MTE), WFS `site_polygone` par Mapfile découvert. Packs : **971 : 9 sites, 972 : 30 sites (788 polygones techniques sans nom ignorés), 973 : 17 sites, 976 : 0 site (source publiée vide)**.
- **Monuments Nouvelle-Calédonie (988)** : inventaire « patrimoine historique et culturel de la province Sud » (data.gouv.nc), **6 notices géolocalisées**. Couverture **partielle (Province Sud seulement)** écrite et datée dans le pack, la réponse et les blocages.

### Blocages datés avec URL testée, statut HTTP et raison

- **974 La Réunion — sites** : `WFS site_polygone` du `Site_Mapfile_Reunion` → HTTP 200 + `ServiceException` SQL PostGIS (`msPostGISLayerGetItems(): Query error`), aucun pack `sites-974.json`.
- **986 Wallis-et-Futuna** : cadastre = aucun service ArcGIS (recherches HTTP 200, 0 candidat), archive Etalab HTTP 404 ; sites = aucun Mapfile SITE, recherche data.gouv.fr HTTP 200 ; monuments = aucun jeu géolocalisé.
- **987 Polynésie française** : monuments = aucun jeu publié (data.gouv.nc/data.gouv.fr HTTP 200, 0) ; sites = aucun Mapfile SITE ; cadastre Rapa non publié.
- **988 Nouvelle-Calédonie** : sites = aucun Mapfile SITE, recherche data.gouv.fr HTTP 200 ; monuments partiels Province Sud ; Lifou/Maré/Ouvéa absents du cadastre publié.
- **989 Clipperton** : `detail-989.json` et `progression-detail.json` datés **2026-12-25** : aucune commune dans `officiel-989.json`, aucun service cadastral, aucun Mapfile SITE, aucun jeu patrimoine ; URLs testées consignées.
- **975 Saint-Pierre-et-Miquelon** : Mapfile `Site_Mapfile_Stpierre` sondé à la main → 0 objet ; non échantillonné dans la mesure.

Toutes les URL testées, statuts et objets lus : `captures/e84-services.json` et `public/atlas/referentiels/contraintes/sources-outre-mer.json`.

## Mesure à froid — 130 communes (100 tirées + 30 DROM-COM)

- Base : `https://sextant-application-wgbp6l.freebuff.site` ; **2026-12-25T01:18:56Z** ; graine neuve **202612264** ; concurrence 1 ; cache effacé ; délai 600 ms ; retries 1.
- **0 échec de requête** ; **budget max 9/10**, moyenne 1,51, 0 dépassement.
- `nbval` par dimension sur 130 : commune **130**, parcellaire **128**, zonage **130**, ppr **130**, monuments **126**, sites **115**, verdicts **128**, budget **130** ; nbval moyen 7,82 ; 115/130 à 8/8.
- Preuve : `captures/e84-130-30.json` (contient `nbvalParDimension`, `territoiresSansSource`, `communesSansSource`, `echecsDetail: []`) et `captures/e84-130-30.md`.

### Territoires / communes sans source publiée (nommés, exacts)

- **Parcellaire** : `986 Wallis-et-Futuna` (Uvea 98613). Territoires couverts mais commune sans parcelle publiée : `988 Maré (98815)` (Lifou/Ouvéa aussi absentes de la source) ; `987 Rapa (98741)`.
- **Verdicts** : `986 Uvea (98613)` et `988 Maré (98815)` (aucune parcelle lue → aucun verdict).
- **Monuments** : `986 Wallis-et-Futuna` (Uvea) et `987 Polynésie française` (Raivavae, Teva I Uta, Taiarapu-Ouest tirées) ; `989 Clipperton` hors échantillon, bloqué daté.
- **Sites** : `986 Wallis-et-Futuna`, `987 Polynésie française`, `988 Nouvelle-Calédonie`, `989 Clipperton` sans source publiée ; `974 La Réunion` source publiée mais WFS en échec (SQL) → bloqué daté ; `976 Mayotte` source publiée vide. Communes tirées concernées : 1 en 986, 3 en 987, 7 en 988, 4 en 974.
- **Zonage / PPR / budget / commune** : 130/130.

## Écran 390×844 sur le site publié (source et date réelles)

- **Outre-mer — Dumbéa (98805), prospection commerciale** (commune et métier jamais faits en capture) : `https://sextant-application-wgbp6l.freebuff.site/?t=e84dumbea5`, **2026-12-25T01:27:49Z**. Décision `98805-6655-110000` (66 340 000 m²) ; carte : 8 points, retenue + 7 écartées, source `cadastre_centroide (ArcGIS Feature Service)` et date 2026-12-25 ; fiche : source, date, verdict `contraintes_non_publiees` (source de contraintes non publiée) ; chat : blocages datés monuments (couverture partielle Province Sud) et sites (aucun Mapfile, URL testée HTTP 200). Captures : `captures/e84-live/dumbea-prospection-chat.png`, `-carte.png`, `-fiche.png`, JSON `dumbea-prospection.json`.
- **Métropole — Quimper (29232), franchise** (non-régression) : `https://sextant-application-wgbp6l.freebuff.site/?t=e84quimper`, **2026-12-25T01:28:34Z**. Décision `292320000F0365` (30 843 m²) ; carte : 12 points et 25 contraintes, source Etalab/DGFiP et date ; fiche : source, date, verdict `constructible`. Captures : `captures/e84-live/quimper-franchise-chat.png`, `-carte.png`, `-fiche.png`, JSON `quimper-franchise.json`.

## Contrôles et outil

- `npm run lint:atlas` : OK (ATLAS root and 24 browser scripts checked).
- `npm run build` : OK (ATLAS assets checked: 244 sources: 13848).
- Tests ciblés `node --test tests/atlas-etape79-constructibilite.test.mjs tests/atlas-etape80-contraintes-investissement.test.mjs` : **12/12** verts.
- **Échec MCP préexistant traité le 2026-12-25** : `node mcp/sextant-3d/apprentissages-index.mjs --check` signalait l’index non à jour ; index régénéré (`130 entrée(s), 22 fichier(s) ignoré(s)`), puis `node --test mcp/sextant-3d/*.test.mjs` : **48/48** verts ; `--check` OK. `obsidian/apprentissages/00-index.md` commité.

## Publications (une seule par changement d’écran, quota non martelé)

1. `atlas-e84-deploy-20261225a` — production, 2026-12-25T01:09:58Z → 01:10:01Z : packs cadastre/sites/monuments outre-mer, lecteur générique, sources datées, index services. Mesure 130 faite sur ce déploiement.
2. `atlas-e84-source-cadastre-reelle-20261225b` — production, 2026-12-25T01:27:20Z → 01:27:22Z : la carte et la fiche affichent la source cadastrale réelle (ex. `cadastre_centroide`) au lieu du libellé Etalab par défaut. Captures finales prises sur ce déploiement ; mesure 130 non relancée (changement d’affichage seul, pas de logique).

Site publié : `https://sextant-application-wgbp6l.freebuff.site` (inspect : `published: true`).
