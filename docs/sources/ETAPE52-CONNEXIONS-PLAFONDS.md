# Étape 52 — Inventaire des connexions ATLAS et plafonds (AVANT → APRÈS)

Date des mesures : 18 décembre 2026. Toutes les valeurs ci-dessous viennent de requêtes réelles ou de tests locaux exécutés sur cette branche ; aucune donnée n’est simulée dans les couches ATLAS.

## 1. Inventaire réel des connexions publiques

Sonde des 64 URL publiques déclarées dans `public/atlas/open-bases*.js` et `public/atlas/place-layers.js` (`.gev/step52/probe-public-before.json`) :

- **53 / 64** répondent en 2xx ou 206 avant correction.
- **11 / 64** ne répondent pas en 2xx (dont 4 requêtes volontairement vides qui renvoient 400 côté serveur, pas des pannes applicatives).
- **5 / 64** répondent 200 mais dépassent 15 s (WAF/lenteur fournisseur).
- **6 / 6** serveurs MCP distants répondent 200 à `initialize` (dont `mcp.data.gouv.fr/mcp`, GET 406 normal) et **6 / 6** connecteurs sans clé testés répondent 200 (NWS, GDACS TC, GDACS FL, NIFC, Digitraffic AIS, USGS).
- **4 / 6** sources « taxis/VTC » du catalogue restent sans jeu VTC ouvert ; **0** source VTC ouverte.

### Connexions cassées mesurées AVANT

| Connexion | Preuve AVANT | Cause réelle | Action APRÈS | Preuve APRÈS |
|---|---|---|---|---|
| IRVE `open-bases-v2-irve.js` | HTTP **404** `text/html` 146 o sur `…/20261215-051053/consolidation-…-20261215.csv` | Ressource data.gouv supprimée le 18/12/2026 (nouvelle ressource 97 437 583 o) | Découverte dynamique dans l’API du jeu (`resources` CSV `Consolidation…`, hors documentation), repli URL statique 20261218 ; lecture ligne à ligne jusqu’à la fin | API **200** (692 ms, 18 712 o) ; CSV **200**, HEAD 512 ms ; **97 437 583 o**, **135 659 lignes**, **135 659 points géolocalisés**, 0 sans coordonnée ; métadonnées `count` corrigé de 171 167 à 135 659 |
| GTFS Normandie `open-bases-v8-gtfs-arrets-normandie.js` | HTTP **404** sur l’archive `20261208-091741/…-20261208-561-opendata.zip` | Ancienne archive retirée du jeu data.gouv (nouvelle archive 20261217) | Résolveur dynamique API data.gouv du jeu (`urlsArchiveDepuisDataset`) : ZIP GTFS, exclusion NeTEx, préférence titre GTFS, cache par jeu ; ancien `zipUrl` conservé en repli ; `stops.txt` seul lu en HTTP Range | API **200** (160 ms) ; ZIP **200**, **48 789 162 o** (HEAD 457 ms), sonde Range **206** `bytes 0-0/48789162` ; `stops.txt` **266 136 o** compressés / **1 074 841 o** bruts, **12 557 arrêts**, **12 512 posés** dans l’emprise, **45 hors emprise**, 0 doublon ; synthèse 8 régions ajustée à 248 516 lus / 247 962 posés |
| Relief `terrain-dem.js` | HTTP **404** `text/plain` sur `raw.githubusercontent.com/.../t11_1036_717.png` (Paris) | La branche `terrain-data` ne publie que certaines tuiles z11 (massifs), z9 et z7 ; l’ancien code demandait des tuiles non publiées | Manifeste dynamique : `GET /repos/Jazzyrux/sextant/git/ref/heads/terrain-data` puis `GET /git/trees/{sha}?recursive=1` ; base = SHA courant ; seules les tuiles publiées sont demandées ; cache `localStorage` 1 h ; repli z11→z9→z7 ; repli heuristique si API indisponible ; le manifeste local `/atlas/terrain-tiles.json` ajouté par l’étape 51 reste un préfiltre sans requête réseau (mêmes 1 702 tuiles, même SHA) | Branche `terrain-data` **200**, SHA `cf3b49e6f86eefc30934c9d435e01701276c55a2`, arbre **200** 2 189 entrées / **1 702 PNG** (z7 45, z9 527, z11 1 130) non tronqué ; tuile z11 Paris absente du manifeste (URL brute **404** confirmée, donc plus jamais demandée) ; z9 France **200** 128 078 o ; z11 publiée ex. `1013/747` **200** `image/png` 757 o |
| `le.taxi` / taxis | `ETAT` DNS **ENOTFOUND** ; service national suspendu le 12/06/2026 (Service-Public F22127) | Service public fermé ; aucun jeu VTC ouvert (Code transports L3120-2, réservation préalable) | Rien à rétablir côté fournisseur ; catalogue taxis ouvert existant conservé (OSM/ouvertures), blocage VTC chiffré, rayon de recherche déplafonné | Catalogue : **12** sources françaises + **4** étrangères, VTC **0 source / 0 point / 71 jeux examinés** ; route `/api/atlas/taxis` accepte un rayon jusqu’à **20 016 km** (demi-circonférence terrestre) |
| GeoIDE PPRN `open-bases-v4-pprn.js` | HTTP **500** sur **6 / 6** appels réels `GetFeature` testés (3 zones + 3 plans) | Serveur legacy en panne | Repli existant sur repères/fiches data.gouv conservé, aucun point inventé ; candidats de remplacement non câblés (Géoplateforme WFS `n_zone_reg_pprn_*`, Géorisques WFS `PPRN_COMMUNE_*`) | Limite fournisseur documentée ; pas de nouvelle source activée sans validation |
| Lille ODS | Réponse **HTML** au lieu de JSON | Portail ODS remplacé par GeoServer OGC API | Endpoint actuel identifié : `https://data.lillemetropole.fr/geoserver/ogc/features/v1/collections/ville_lille:stationnements_reserves_a_lille` ; jeu **mixte** (pas taxi-only), non retenu pour taxis | Limite documentée, aucune confusion taxi/parking |
| Anglet data.gouv | HTTP **404** ressource | Jeu retiré ou déplacé | Non rétabli dans cette étape | Faiblesse documentée |
| Planespotters | HTTP **403** sans `User-Agent` contact / `Referer` | Protection fournisseur ; le navigateur ne peut pas imposer `User-Agent` | Photo reste optionnelle avec échec propre existant ; pas de contournement | Faiblesse documentée |
| Sources lentes | `api.franceseisme.fr` **200** ~11,2 Mo > 15 s ; exports `data.education.gouv.fr` > 15 s ; Oùra GTFS **200** > 15 s ; ODS santé > 15 s | Débit/volume fournisseur | Non modifié (réponse réelle lente mais valide) | Faiblesse documentée |
| Connecteurs `open-bases.js` / `place-layers.js` | 400 sur Carto SQL, Wikidata SPARQL, WFS, Overpass FR/CH/RU, BAN reverse | Requêtes de sonde **vides** (pas de paramètre `query`/`data`) ; les vrais appels applicatifs passent | Aucun correctif nécessaire | Confirmé : 400 attendu sur requêtes vides |
| EONET | **200** JSON avec `Content-Type` RSS | En-tête fournisseur incorrect | Corps JSON déjà lu par le code | Non cassé |

## 2. Plafonds levés dans notre code (AVANT → APRÈS)

| Couche / route | Plafond AVANT | Plafond APRÈS | Preuve / test |
|---|---|---|---|
| Front zone — tournée `public/atlas/zone-results.js` | `MAX_TOUR_POINTS = 50` : bandeau, refus et **aucun appel** au-delà de 50 points | `Number.MAX_SAFE_INTEGER` ; sélection complète, appel matrice envoyé pour 51+ points, plus de bandeau « plafond » | `tests/atlas-etape12-zone-results.test.mjs` : 51 points → appel `zone-travel` avec 51 points, résultat affiché |
| Route `/api/atlas/zone-flux` (`scripts/atlas-zone-flux.mjs`) | Défauts `franceIgn` : 20 000 objets, 20 pages, 32 Mo, 32 communes, géocodage 20 000, 100 000 objets WFS | `SANS_PLAFOND = Number.MAX_SAFE_INTEGER` par défaut + paramètres URL validés `maxObjects`, `maxPages`, `maxBytes`, `maxCommunes`, `maxGeocode` ; bornes basses refusées en 400 | `tests/atlas-etape10-zone-flux.test.mjs`, `atlas-etape11-zone-business.test.mjs` (routes) ; `atlas-etape12-zone-results.test.mjs` |
| Route `/api/atlas/zone-travel` (`scripts/atlas-zone-flux.mjs`) | `maxPoints` 50 par défaut | `SANS_PLAFOND` par défaut ; `maxPoints` URL accepté ≥ 2 | tests etape10/11/12 |
| Taxis `scripts/atlas-taxis.mjs` | `MAX_RADIUS_KM = 100` | `Math.ceil(Math.PI × 6371.0088)` = **20 016 km** (validation géométrique seule) | `tests/atlas-taxis-live.test.mjs`, `tests/atlas-etape52-connexions.test.mjs` |
| Séismes `public/atlas/place-services.js` | Rayon fixe **500 km** | `Math.ceil(Math.PI × 6371)` = **20 017 km** (globe entier) ; les libellés suivent | `node --check`, tests ciblés place-services |
| IRVE `public/atlas/open-bases-v2-irve.js` | URL statique 20261215 (404), compteur 171 167 | URL dynamique + repli 20261218, compteur réel **135 659** | test etape52 + sonde réelle |
| GTFS Normandie | Archive 20261208 (404), compteur 12 503 | Résolveur API + archive 20261217, compteur réel **12 512** posés / 12 557 lus | test etape52 + lecture ZIP réelle |
| Relief `public/atlas/terrain-dem.js` | Tuiles demandées à l’aveugle (404 sur z11 Paris) | Manifeste SHA + seules tuiles publiées, zéro 404 attendu | `tests/atlas-etape52-connexions.test.mjs`, `tests/atlas-etape36-rendu-relief.test.mjs`, `tests/atlas-etape38-accueil-allege.test.mjs`, `src/terrainDemDom.test.mjs` |

Versions d’assets mises à jour pour forcer le rechargement : `terrain-dem.js` / `open-bases-v2-irve.js` / `open-bases-v8.js` → `20261218a` dans `boot-deferred.js` (`index.html` → `boot-deferred.js?v=20261218a`) ; `zone-results.js?v=20261218a` dans `index.html`.

## 3. Limites fournisseur (preuve + repli automatique)

| Fournisseur | Limite mesurée / documentée | Preuve | Repli automatique implémenté | Ce qui reste impossible |
|---|---|---|---|---|
| **AISStream** | Limite tierce retenue : **400 deg²/flux**, **2 flux/clé**, **50 msg/s** ; documentation officielle AISStream montre aussi **3 connexions/compte** et un exemple mondial ; inscriptions suspendues, API annoncée dépréciée au **31/12/2026** | Sans clé locale, l’API AISStream n’a pas pu être testée en direct ; documentation officielle + sources tierces consultées | `server/providers/vessels/ais-live.js` : `bornerBoitesAis()` découpe les boîtes > 400 deg² et n’en garde que 2, expose `limitesFournisseur` et `souscription` (boîtes ignorées et surface ignorée chiffrées) dans `/api/vessels` ; défaut 2 boîtes France + approches atlantiques (800 deg²) ; `AISSTREAM_BOUNDING_BOXES` surchargeable ; **sans clé ou flux AIS en échec → repli Digitraffic AIS** (Finlande) | Couverture AISStream mondiale impossible avec 2 flux/400 deg² ; le repli Digitraffic ne couvre que la Finlande ; pas de test live AISStream sans clé |
| **Digitraffic AIS (repli)** | Flux ouvert sans clé, Finlande uniquement | GET `https://meri.digitraffic.fi/api/ais/v1/locations` → **200**, **417 990 o**, **96 ms**, **1 003 features** | Réponse `/api/vessels` **200** avec `status: live`, `fallback: digitraffic-keyless`, `couverture.limite` explicite ; lignes normalisées `mmsi/lat/lon/speed/course/heading/last_position_epoch` ; en-tête `X-Feed-Source` | Pas de positions Françaises ; un échec Digitraffic est renvoyé explicitement (jamais de 200 vide inventé) |
| **Token Harbor** | Compte gratuit : **60 requêtes/minute** et **1 800/heure** ; compte avec Pass/recharge : pas de limite RPM/h selon `https://tokenharbor.ai/docs/api/rate-limits` | GET `https://tokenharbor.ai/v1/models` sans clé → **401** (161 o, 144 ms) ; limites officielles dans la doc ; tests locaux 429 avec `Retry-After` | `src/services/aiProviders.js` exporte `AI_TOKENHARBOR_LIMITS` et `AI_KEYLESS_PROVIDERS` ; `server/providers/ai.js` `/api/ai/insight` : sur 429 (ou autre échec / clé absente), tente **Kilo Gateway puis APIAIFree sans clé** ; succès → **200** `fallback: keyless` avec tentatives chiffrées ; échec → **429 enrichi** (`error` non vide, `Retry-After`, `limitesFournisseur`, `tentativesRepli`, `fallback.attempted`) jamais nu | Le Worker publié (`scripts/site-worker.mjs`) retourne encore 429 dès le premier fournisseur à clé (voir §5) ; sans clé Token Harbor, la limite 60/1800 ne s’applique pas au repli keyless |
| **Sources « clé exigée »** | AISStream, FIRMS, Mapillary, OpenSky, Token Harbor, etc. exigent une clé ou un identifiant | Endpoints sans clé → 401/403/missing-key mesurés ; pas de clés dans l’environnement de cette session | AIS et Token Harbor ont un repli ouvert automatique ; les autres gardent leur message de clé manquante existant | Impossible de prouver les appels authentifiés sans clés locales |
| **Taxis / VTC** | `le.taxi` suspendu le 12/06/2026 (F22127) ; aucun jeu VTC ouvert (L3120-2) | DNS `ETAT` `ENOTFOUND` ; recherche web Service-Public F22127 ; catalogue 0 VTC / 71 jeux | Catalogue taxis ouvert conservé et rayon porté à 20 016 km ; VTC bloqué chiffré | Pas de source VTC ouverte ; stationnements Lille MEL mélangés (parking + taxis) non intégrés |

## 4. Plafonds conservés dans les fichiers interdits / non modifiés

### `src/layers/franceIgn/` (interdit par le brief)
- `zoneFlux.js` : défauts directs `ZONE_FLUX_MAX_OBJECTS = 20_000`, `ZONE_FLUX_MAX_PAGES = 20`, `ZONE_FLUX_MAX_BYTES = 32 Mo`, `ZONE_FLUX_MAX_COMMUNES = 32` ; `layerDefaults` (ligne ~3100) ne s’appliquent que si la valeur reçue égale exactement le défaut ; la route passe désormais `Number.MAX_SAFE_INTEGER` et les surcharges URL, donc ces défauts ne s’appliquent plus aux appels route.
- `zoneBusiness.js` : `DEFAULT_MAX_GEOCODE = 20_000` et `DEFAULT_MAX_MATRIX_POINTS = 50` (surchargés par la route) ; restent **non levés** : `BAN_INDEX_MAX_OBJECTS = 10_000`, `BAN_INDEX_MAX_PAGES = 8`, `BAN_INDEX_MAX_BYTES = 16 Mo` (index BAN lieu-dit), régulation Melodi **30 req/min** (1 requête toutes les 2 s), et découpage par département de l’API Recherche d’Entreprises quand le rayon requis dépasse son `maxRadiusKm` découvert (souvent 50 km dans l’OpenAPI, maximum borné à 50 km par repli).
- `wfsFlux.js` : `FLUX_MAX_OBJECTS = 100_000`, `FLUX_MAX_PAGES = 100`, `FLUX_MAX_BYTES = 64 Mo` ; **`WFS_STREAM_MAX_PAGES = 18` est borné par `Math.min(18, …)`** dans `queryWfsStream` (ligne ~1597), impossible à lever sans modifier ce fichier ; le curseur/tranches existant permet de lire la suite, à documenter dans l’UI plutôt qu’à tronquer.
- Aucun fichier de `src/layers/franceIgn/` n’a été édité.

### `scripts/site-worker.mjs` (interdit par le brief, édité en parallèle par le chat `91c05484`)
- `/api/ai/chat` (~ligne 3976) et `/api/ai/insight` (~ligne 4085) : `if (result.code === 'RATE_LIMITED') return json(429, …)` interrompt la boucle avant les fournisseurs sans clé. **Correctif à porter lors d’une publication autorisée** : sur `RATE_LIMITED`, pousser la tentative puis `continue` ; après épuisement seulement, renvoyer 429 avec `Retry-After`, `error` non vide, `limitesFournisseur` et `attempts` (y compris les fournisseurs sans clé tentés). Le test `tests/atlas-etape29-tokenharbor.test.mjs` attend le comportement actuel du Worker et devra être mis à jour en même temps.
- `AI_KEYLESS_PROVIDERS` est dupliqué dans le Worker (~ligne 1188) au lieu d’importer `AI_KEYLESS_PROVIDERS` depuis `src/services/aiProviders.js` ; à unifier lors de la prochaine édition autorisée.
- Plafonds Worker intacts : `radiusKm` par défaut **25 km** pour `/api/atlas/air` (~ligne 214) et `FIRMS_MAX_RADIUS_KM = 500` (~ligne 1001) ; non contournables sans toucher au Worker.
- `scripts/site-worker.mjs` non modifié ; aucun fichier `public/atlas/ai-workspace.*` modifié.

### Autres faiblesses restantes
- GeoIDE PPRN 500 (6/6) : remplacement non câblé.
- Anglet data.gouv 404 et Planespotters 403 : non rétablis.
- Sources lentes > 15 s : non accélérées.
- AISStream et Token Harbor n’ont pas pu être testés authentifiés (aucune clé locale).
- `tests/atlas-etape29-tokenharbor.test.mjs` conserve les attentes du Worker tant que le correctif Worker n’est pas appliqué.

---

# Étape 53 — Plafonds internes levés et dernières sources mortes (suite)

Date des mesures : **18 décembre 2026** (UTC). Cette section remplace les faiblesses encore listées au §4 de l’étape 52 ; aucun site n’a été publié, `scripts/site-worker.mjs`, `public/atlas/ai-workspace.js` et `site-deploy.json` n’ont pas été modifiés.

## 1. Plafonds internes de `src/layers/franceIgn/` — AVANT → APRÈS

| Élément | AVANT | APRÈS | Preuve réelle datée / test |
|---|---|---|---|
| `zoneBusiness.js` — index BAN (`BAN_INDEX_MAX_OBJECTS`, `BAN_INDEX_MAX_PAGES`, `BAN_INDEX_MAX_BYTES`) | 10 000 objets, 8 pages, 16 Mo appliqués dans `loadBanIndexForZone` | Constantes supprimées ; `queryBanIndex` et `loadBanIndexForZone` relaient `maxObjects/maxPages/maxBytes` et le curseur `startIndex/slicePages` ; aucun plafond par défaut | BAN Paris (`bbox=2.25,48.81,2.42,48.90`) : AVANT la correction, l’appel par défaut s’arrêtait à `maxObjects: 20000` avec `matched: 195423`, `objectsRead: 5000`, 1 page, 3 395 271 o. APRÈS : `queryZoneFlux({layerId:'ban', bbox:[2.32,48.84,2.36,48.88]})` rend **26 656 / 26 656** objets, **6 pages**, **18 102 702 o**, `complete:true`, latence 5 271 ms (6 686 ms au total) ; au-delà des anciens 20 000 et 10 000. Curseur réel sur `[2.335,48.85,2.365,48.87]` : 12 828 objets en **3 tranches** (`startIndex` 0 → 5000 → 10000, `done:true`), 3 443 ms, 8 709 315 o. Tests `atlas-etape10` (curseur BAN 12 objets en 2 tranches) et `atlas-etape32` |
| `zoneBusiness.js` — Melodi | 30 requêtes/minute (1 toutes les 2 s) codées en dur et non surchargeables par la route | Limite **fournisseur** conservée : **30 interrogations/minute en anonyme**, source INSEE `https://www.insee.fr/fr/information/1302169` (et `https://www.data.gouv.fr/dataservices/api-melodi`) ; surchargée par `melodiMinIntervalMs` (route `/api/atlas/zone-flux?melodiMinIntervalMs=0`, défaut 2000 ms), métadonnées `melodi.providerLimit` exposées | Appel réel Paris : `queryZoneFlux({layerId:'population', bbox:[2.33,48.85,2.36,48.87], melodiMinIntervalMs:0})` → 1 commune, 1 page, 854 o, `complete:true`, latence 193 ms (4 719 ms avec découverte), `minIntervalMs:0`, `maxRequestsPerMinute:null`, `providerLimit:30`. Test par défaut : 3 communes espacées de ≥ 2 000 ms, `maxRequestsPerMinute:30` ; test étape 53 : surcharge 0 sans attente |
| `wfsFlux.js` — `WFS_STREAM_MAX_PAGES` | 18 pages borné par `Math.min(18, …)` | `Number.MAX_SAFE_INTEGER`, plus de `Math.min` ; lecture en flux adaptative jusqu’à épuisement ; curseur `startIndex/slicePages` des couches linéaires servi par `queryZoneRaw` via la route `wfs-zone` | Fichier nettoyé (`rg 'Math.min\(WFS_STREAM_MAX_PAGES|WFS_STREAM_MAX_PAGES = 18'` vide) ; tests `atlas-etape21` (flux adaptatif), `atlas-etape9` (flux réel 100/100), `atlas-etape32` (curseur brut et générique) |
| `wfsFlux.js` — `FLUX_MAX_OBJECTS/PAGES/BYTES` | 100 000 objets, 100 pages, 64 Mo | `Number.MAX_SAFE_INTEGER` (défauts), surchargeables ; `queryZone` accepte `startIndex/slicePages` et renvoie `chunked/nextStartIndex/done` ; route `wfs-zone` transmet le curseur | Test étape 53 : `queryZone` sur 5 003 entités en 2 tranches (5 000 + 3), `complete:true`, `matched:5003` ; test étape 30 : relais brut multi-pages ; constantes vérifiées |
| `zoneFlux.js` — défauts `ZONE_FLUX_MAX_*` | 20 000 objets, 20 pages, 32 Mo, 32 communes ; `layerDefaults` entreprises/permis | `Number.MAX_SAFE_INTEGER` par défaut ; `layerDefaults` retiré ; curseur `queryBanIndex` exposé ; `resolveCommunes` sans plafond interne | Test étape 10 : curseur BAN ; test étape 12 : `queryZoneFlux({layerId:'permis'})` 105 autorisations, `geocoding.limit = Number.MAX_SAFE_INTEGER` |
| `zoneBusiness.js` — autres défauts | `DEFAULT_MAX_GEOCODE=20 000` ; entreprises 200 000 / 2 000 / 256 Mo ; permis 500 000 / 1 000 / 512 Mo ; `.slice(0, 4)` départements ; `resolveCommunes` 32 / 12 pages / 64 Mo | Tous les défauts passent à `Number.MAX_SAFE_INTEGER` (ou suppression du plafond) ; valeurs explicites de test toujours respectées ; découpage département sans limite à 4 | Tests ciblés et suite concernée : **158 / 158** (voir §5) |

## 2. GeoIDE PPRN — paramètre réellement valide

- **AVANT** : la sonde de l’étape 52 envoyait une URL dont `OUTPUTFORMAT`/`SRSNAME` et `map` étaient concaténés sans encodage complet, d’où **HTTP 500** sur 6/6 appels testés.
- **PARAMÈTRE VALIDE** : utiliser `map=<chemin .map>` encodé (`encodeURIComponent`) et construire `GetFeature` avec `URLSearchParams` (qui encode `OUTPUTFORMAT=application/gml+xml; version=3.2` en `application%2Fgml%2Bxml%3B+version%3D3.2` et `SRSNAME=EPSG:4326`). C’est déjà ce que fait `wfsUrl` dans `public/atlas/open-bases-v4.js`.
- **PREUVE APRÈS (18/12/2026)** :
  - Sonde des **502** entrées GeoIDE du plan PPRN avec l’URL exacte de `wfsUrl` : **381** réponses **200 avec `<wfs:member>`**, 120 réponses 200 sans membre (couche vide), 1 délai réseau ; aucune réponse 500.
  - Couche Normandie `ms:drealnorm_pprn_zone_reglementaire_s_r28` : `GET https://ogc.geo-ide.developpement-durable.gouv.fr/wxs?map=%2Fopt%2Fdata%2Fstack%2Fmapfiles%2F1.4%2Forg_4930752%2Fe4892a0e-0774-4878-8bf8-730f3c3fdf18.internet.map&SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=ms%3Adrealnorm_pprn_zone_reglementaire_s_r28&COUNT=10&STARTINDEX=0&OUTPUTFORMAT=application%2Fgml%2Bxml%3B+version%3D3.2&SRSNAME=EPSG%3A4326` → **200**, **45 834 o**, **855 ms**, **10 entités** parsées par `parseGmlFeatures`, polygones WGS 84 réels (premier anneau `[0.031604, 49.341899]`, `[0.032625, 49.34259]`), propriétés `id`, `id_gaspar`, `libelle`, `risque`, `codezone`. Aucun candidat de remplacement n’a été câblé ; le repli repères existant reste conservé.

## 3. Sources mortes ou bloquées — preuves

| Source | AVANT | APRÈS / état réel | Preuve datée |
|---|---|---|---|
| **Anglet data.gouv** | HTTP 404 ressource, non rétabli | **Blocage nommé conservé** : le jeu existe encore sur data.gouv mais ses 4 ressources pointent vers un domaine ODS supprimé | API data.gouv `https://www.data.gouv.fr/api/1/datasets/62a7d05f8c1669d39e364d92/` → **200** (15 948 o) ; page `https://www.data.gouv.fr/datasets/stations-de-taxis-sur-la-commune-danglet` → **200** HTML (130 801 o) ; les 4 ressources `anglet-opendatapaysbasque.opendatasoft.com/api/explore/v2.1/.../{csv,json,geojson,shp}` → **404** HTML 188 436 o « This domain could not be found - Huwise » ; `public/atlas/taxis/sources.json` porte `errors[0] = {name:"Stations de taxis sur la commune d'Anglet", reason:"HTTP 404", attempts:3}`. Aucune URL courante exploitable chez l’éditeur ; aucun point inventé |
| **Planespotters** | HTTP 403 sans `User-Agent` / `Referer` | **Rétabli** : en-têtes navigateur conformes et `User-Agent` applicatif dans `src/sources/live/standalone.js` ; l’API répond **200** avec `Access-Control-Allow-Origin: *` | Sans en-tête → **403** `A User-Agent header identifying your application is required` ; avec `User-Agent: Sextant-ATLAS/1.0 (https://github.com/Jazzyrux/sextant)` → **200** (95 ms, 1 photo, `access-control-allow-origin: *`) ; `User-Agent` navigateur + `Origin/Referer: https://sextant-atlas.pages.dev` → **200** (le navigateur ajoute automatiquement ces en-têtes) ; test `contract.test.mjs` et `flights.test.mjs` verts |
| **AISStream** | non testé, aucune clé locale | **Non testé, aucune clé locale** | `keys.env` joint et `.gev/step53/keys.env` ne contiennent que `TOKENHARBOR_API_KEY` ; aucune variable d’environnement `AIS*` présente |
| **Token Harbor** | testé sans clé à l’étape 52 | **Rétabli** avec la clé locale fournie (`TOKENHARBOR_API_KEY`, jamais affichée) | 18/12/2026 09:40:20 UTC : `GET https://tokenharbor.ai/v1/models` → **200**, 52 154 o, **100 modèles**, **4 `:free`** (`mimo-v2.5:free`, `deepseek-v4-flash:free`, `deepseek-v4.1-flash:free`, `mimo-v2.6-flash:free`) ; `POST /v1/chat/completions` modèle `deepseek-v4.1-flash:free` → **200**, réponse **« OK »**, 1 957 ms, aucun `Retry-After` |

## 4. Sources lentes — temps réels mesurés (18/12/2026)

| Source | URL testée | HTTP | En-têtes | Temps total | Octets | Décision |
|---|---|---|---|---|---|---|
| `franceseisme` (RÉNaSS) | `https://api.franceseisme.fr/fdsnws/event/1/query?format=json&limit=20000&orderby=time` | 200 | 5 193 ms | **6 739 ms** | 11 166 887 | Sous 15 s ; cache `force-cache` déjà en place, documenté |
| Éducation — annuaire | `https://data.education.gouv.fr/api/explore/v2.1/catalog/datasets/fr-en-annuaire-education/exports/json?select=nom_etablissement%2Ctype_etablissement%2Cstatut_public_prive%2Clatitude%2Clongitude` | 200 | 1 165 ms | **8 832 ms** | 13 305 164 | Sous 15 s ; cache `force-cache`, documenté |
| ODS santé | `https://public.opendatasoft.com/api/explore/v2.1/catalog/datasets/osm-france-healthcare/exports/json?select=name%2Ctype%2Coperator%2Cmeta_name_dep%2Cmeta_geo_point` | 200 | 1 012 ms | **4 934 ms** | 8 802 472 | Sous 15 s ; cache `force-cache`, documenté |
| Éducation — export RES | `https://data.education.gouv.fr/api/explore/v2.1/catalog/datasets/data-es-recensement-des-equipements-sportifs-et-lieux-de-pratique-complet/exports/csv` | 200 | 1 823 ms | **141 278 ms** | 354 417 084 | Lent fournisseur (>15 s) ; export CSV de 354 Mo lu en flux sans plafond, mesuré et documenté |
| Oùra GTFS | `https://api.oura3.cityway.fr/dataflow/offre-tc/download?provider=OURA&dataFormat=GTFS&dataProfil=OPENDATA` | 200 | 972 ms | **64 021 ms** | 110 252 628 | Lent fournisseur (>15 s) ; l’application ne lit que `stops.txt` en flux dans l’archive (607 027 o compressés / 2 470 074 o décompressés, ~30 319 arrêts), sans stocker les 110 Mo ; mesuré et documenté |

Aucun endpoint alternatif ni accélération artificielle n’a été inventé : les temps réels ci-dessus sont la référence ; les lectures applicatives restent en flux/cache quand elles existaient déjà.

## 5. Contrôles exécutés (18/12/2026)

- `npm run lint` : OK, 0 avertissement.
- `npm run lint:atlas` : OK, « ATLAS root and 22 browser scripts checked ».
- `npm run build` : OK (catalogue IA 239 skills / 6 connecteurs / 8 MCP / 27 couches, 57 couches / 1 305 flux, builds Vite et intégrité 244 sources).
- MCP : `node --test mcp/sextant-3d/*.test.mjs` → **48 / 48**.
- Tests ciblés + suite concernée (`etape9`, `10`, `11`, `12`, `13`, `18`, `21`, `30`, `32`, `33`, `44`, `atlas-taxis-live`, `contract`, `flights`) → **158 / 158**, 0 échec, 104 590 ms.

## 6. Ce qui reste bloqué / hors périmètre

- **Anglet data.gouv** : ressources distantes supprimées (404 Huwise) ; seul le blocage nommé et chiffré subsiste, aucune donnée inventée.
- **AISStream** : non testé, aucune clé locale dans `keys.env` ni l’environnement.
- **Oùra GTFS / export RES** : temps fournisseur > 15 s (64 s et 141 s) documentés, non accélérés côté serveur.
- **`scripts/site-worker.mjs`**, **`public/atlas/ai-workspace.js`**, **`site-deploy.json`** : non modifiés ; le repli keyless sur 429 dans le Worker publié reste à faire par le chat de publication, comme prévu.
