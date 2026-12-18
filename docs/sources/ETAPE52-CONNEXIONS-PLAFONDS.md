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
