# Livraisons de données

Le pipeline découvre un ou plusieurs dossiers de livraison et publie leurs mesures sur la carte
ATLAS comme une couche unique et ordinaire (`deliveries`), dans le même registre que les couches,
les directs et les sources (`public/atlas/map-registry.js`).

Rien n'est spécifique à un producteur dans le code : un dossier de livraison est un dossier de
livraison parmi les autres sources.

## Où le pipeline lit

`GEV_DELIVERIES_DIR` : une liste de dossiers séparés par le séparateur de chemins, ou par défaut
`data/deliveries`. Le module parcourt récursivement chaque dossier et lit les fichiers `*.json`.

En production, `deploy/compose.yaml` monte le volume de données de la ville (`atlas_donnees`) en
lecture seule dans le service `pipeline`, et règle `GEV_DELIVERIES_DIR` sur son dossier
`atlas/idle-it`.

## Format `atlas-delivery/1`

Un fichier porte une mesure :

```json
{
  "schema": "atlas-delivery/1",
  "id": "idle-analyses-pharmacies-it-18-20261216",
  "theme": "sante",
  "zone": { "country": "IT", "region": "18", "label": "Calabria" },
  "value": 772,
  "unit": "pharmacies",
  "measuredAt": "2026-12-16T15:06:34.863Z",
  "writtenAt": "2026-12-26T12:00:00.000Z",
  "source": { "name": "Idle City", "dataset": "Ministero della Salute · ISTAT", "licence": "IODL 2.0" },
  "bureau": { "id": "analyses", "label": "Bureau des analyses et des cartes" },
  "agent": { "id": "hubu", "name": "Hubu", "role": "Ministère des données" },
  "task": { "id": 4, "titre": "Produire les données de la ville pour ATLAS." }
}
```

Une livraison invalide est ignorée et comptée dans `errors` ; elle n'est jamais publiée.
Pour un même `id`, la livraison la plus récente (`writtenAt`) gagne.

## Géocodage et contours

La position d'un point suit ce chemin, dans cet ordre :

1. coordonnées `zone.lat` / `zone.lon` ou `zone.geometry` lues dans la livraison (`position lue dans la livraison`) ;
2. **nom de lieu** de la zone — ville, province, région, puis libellé (`zonePlace`) — géocodé par
   Nominatim / OpenStreetMap (`cataloguePoint.nominatimGeocoder`, filtre pays, biais centre du pays,
   `polygon_geojson`, `polygon_threshold=0.02`) : le point est posé au lieu reconnu (`position
   géocodée : Nominatim (OpenStreetMap) — <libellé reconnu>`) ;
3. repli documenté : le centre du pays (`countryCentre`) avec le motif dans la preuve, écrit dans
   la fiche « position dérivée : centre du pays ».

Le contour suit une règle propre. Quand la livraison porte `zone.geometry` en `Polygon` ou
`MultiPolygon`, cette géométrie est servie **entière**, sans simplification ni plafond de points,
telle qu'elle vient du fichier de livraison. Le géocodage simplifié n'est utilisé que si la géométrie
manque : le contour rendu par Nominatim est alors servi. Chaque zone reçoit un `contour` en clair
(`géométrie livrée — <dataset> (<niveau>) : MultiPolygon, N points` ou `contour géocodé simplifié :
Nominatim (OpenStreetMap) — <libellé>`), repris dans la fiche de la couche (ligne `Contour`).

La couche `/api/pipeline/deliveries/layer` ne porte jamais la géométrie complète : une feature
légère par livraison donne l'identifiant, la zone, la valeur, l'unité, la source, l'agent, la date,
`contourSource`, `geometryPoints`, la boîte englobante `bbox`, le `center` et un lien `geometryUrl`
vers `/api/pipeline/deliveries/geometry?zone=…`. Une livraison dont la zone n'a pas de contour
(country, ville, pays sans géométrie) garde sa feature avec `noContour: true`, `geometryUrl: null`,
`geometryPoints: 0` et `contour: "aucun contour"`. La géométrie complète de la zone (ou d'un petit
groupe de zones, ou de livraisons par `?ids=…`) est servie à la demande par cette route, avec
cache HTTP (`Cache-Control` public et `ETag`). Elle est relue dans le fichier de livraison au
moment de la demande, sans simplification ni arrondi.

## Mémoire et cache

Le pipeline ne garde jamais les géométries en mémoire pour construire la couche : chaque fichier
est lu seul, un résumé léger (identité, valeur, zone, boîte, nombre de points, chemin du fichier)
est mis en cache par fichier, puis les coordonnées sont relâchées. Le répertoire est parcouru à
chaque passage et l'empreinte (liste des fichiers, taille, date, cache de géocodage) invalide la
vue dès qu'une livraison arrive. Une vue est reconstruite sans relire les fichiers inchangés ; un
fichier en cours d'écriture est ignoré le temps d'un passage et relu au suivant. La route
`/layer` répond 200 même quand la base bouge, et la borne `NODE_OPTIONS=--max-old-space-size=512`
dans `deploy/compose.yaml` empêche une route fautive de consommer toute la mémoire du conteneur. La carte charge les contours progressivement :
niveau région pour les zones visibles à l'arrivée, détail d'une zone au zoom ou à l'ouverture de
sa fiche ; ce qui n'est pas encore chargé est en cours de chargement, sans troncature, et la fiche
donne le nombre de points total. Toute livraison dont le fichier porte une géométrie a donc sa
feature légère dans la couche ; les fichiers de livraison sont relus à chaque passage, jamais
attendus.

Le code ne contient aucune liste de lieux ni table de contours. Un code numérique (`region: "18"`),
un code pays ou une zone de portée `ville` (libellé du producteur, pas un lieu) ne sont pas géocodés.
Les résultats sont mis en cache (`GEV_DELIVERIES_GEOCODE_CACHE`, par défaut
`.gev/deliveries-geocode.json`) ; un échec réseau n'est pas mis en cache. Une zone non géocodable
n'invente pas de point : elle reste comptée dans `unlocated`.

La fiche de la couche (registre ATLAS) affiche la ligne `Position` : la zone et le chemin suivi avec
sa source (`Nominatim (OpenStreetMap)`, `Natural Earth 1:10m (country-centre)` ou la livraison), et
la ligne `Contour` : comment le contour a été obtenu.

## Routes

| Route | Réponse |
| --- | --- |
| `GET /api/pipeline/deliveries` | livraisons lues, non géocodées, erreurs |
| `GET /api/pipeline/deliveries/catalog` | entrée de catalogue de la couche (source, fraîcheur, agent producteur, URL) |
| `GET /api/pipeline/deliveries/layer?id=deliveries` | couche `layer-point/1` légère : points, valeurs, zones, sources, agents, `position`, une feature par livraison sans coordonnées (`contourSource`, `geometryPoints`, `bbox`, `center`, `geometryUrl`, `noContour`) |
| `GET /api/pipeline/deliveries/geometry?zone=…` | géométrie complète et entière d'une zone ou d'un petit groupe (`zone` répété, max 16 ; `ids` de livraisons, max 32), cache HTTP et `ETag` |
| `GET /health` et `GET /healthz` | même état du service (`ok`, version, commit, uptime) pour les sondes |

Le site ATLAS lit le catalogue et la couche à travers ces routes (`/api/pipeline/...`) ; le
registre de carte affiche la couche avec sa source, sa fraîcheur (`measuredAt`) et l'agent
producteur. Les géométries sont chargées à la demande par la carte (`progressive-geometry.js`).
