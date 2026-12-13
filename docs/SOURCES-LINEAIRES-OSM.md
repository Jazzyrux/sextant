# Sources linéaires lues chez OpenStreetMap — relevé du 2026-12-13

Ce relevé date les lectures réelles de la couche `canals`, et le refus d'Overpass
observé depuis la machine de build. Il ne remplace pas une mesure : chaque
chiffre ci-dessous vient d'une commande exécutée le 2026-12-13.

## 1. Canaux — `public/data/layers/canals.json`

**Route de lecture.** Wikidata (classe `Q12284`, propriété `P402`) nomme les
canaux qui publient un objet OSM. L'API OSM 0.6 (`/relation/<id>/full.json`,
`/way/<id>/full.json`) rend ensuite l'objet **entier** : tous les membres, tous
les nœuds, tous les sommets. Aucune simplification, aucun échantillonnage,
aucun plafond d'objets. Les requêtes sont séquentielles (700 ms entre deux),
avec un agent nommé `Sextant/1.0`.

Commande : `node scripts/fetch-osm-canals.mjs`.

- Objets Wikidata avec `P402` : **1 228** (compte SPARQL, 2026-12-13).
- Lecture : voir le compte final ci-dessous ; un objet sans géométrie est
  compté et nommé dans `meta`/`skipped`, jamais retiré en silence.

**Cas de preuve.** Suez et Panama ont deux candidats : le `P402` de Wikidata et
l'objet que Nominatim nomme (`polygon_geojson=1`). Le plus long des deux est
retenu, et la fiche garde la route utilisée.

| Cas | Objet OSM retenu | Sommets | Tronçons | Longueur | Étendue lat. | Étendue lon. |
| --- | --- | --- | --- | --- | --- | --- |
| Canal de Suez (Q899) | `relation/7719838` via Nominatim → API OSM | 139 | 9 | 227,3 km | **1,345°** | 0,283° |
| Canal de Panama (Q7350) | `relation/7682094` via Wikidata `P402` | 424 | 56 | 188,2 km | 0,458° | 0,362° |

Le `P402` de Suez (`relation/7682094`) désigne un polygone d'eau de section :
62,3 km, 0,238° de latitude. La relation de voie (`7719838`) couvre le canal
entier : 227,3 km, 1,345° de latitude. Pour Panama, c'est l'inverse : le `P402`
donne les 188,2 km du canal, et l'objet Nominatim est un chemin de 9,1 km.

**Fait géographique à ne pas maquiller.** Le canal de Panama mesure 82 km et
court est-ouest : sa géométrie réelle ne couvre pas plusieurs degrés de
latitude (0,458° en latitude, 0,362° en longitude). Seul Suez traverse plus
d'un degré de latitude. Un contrôle qui exigerait « plusieurs degrés de
latitude » pour Panama échouerait sur la donnée vraie ; le garde-fou de la
couche doit donc porter sur le nombre de sommets et sur l'étendue du plus grand
axe, pas sur la seule latitude.

## 2. Overpass — refus mesuré des miroirs publics

Le lecteur prévu est `services/pipeline/geometry/overpass.mjs` : une requête par
emprise de pays (`FR`, `AU`), `out geom`, familles `canal`, `river`, `rail`,
`road`. Il tourne la liste des miroirs et rend la raison observée. Il n'a pas
servi à fabriquer les canaux : les miroirs publics refusent depuis cette machine
le 2026-12-13.

| Miroir | Code | Corps observé |
| --- | --- | --- |
| `overpass-api.de` | 200 | `{"error": "Your queries are permanently banned from overpass-api.de. Please install your own Overpass API or use a commercial service. Do not contact administrators or Fossgis about this ban! We have no bandwidth to spare."}` (225 o) |
| `overpass.kumi.systems` | 200 | `Error: runtime error: open64: 2 No such file or directory /opt/osm/db//osm3s_osm_base Unix_Socket::7` (634 o) |
| `overpass.private.coffee` | 200 | même erreur `open64 … osm3s_osm_base` (634 o) |
| `overpass.osm.ch` | 200 | `{"elements":[]}`, `timestamp_osm_base: "119147"` — base vide et horodatage absurde |

Autres miroirs essayés : `overpass.openstreetmap.ru` (connexion fermée),
`overpass.nchc.org.tw` et `overpass.osm.jp` (HTTP 000), `z.overpass-api.de` et
`lz4.overpass-api.de` (même refus que `overpass-api.de`).

**Conséquence, datée.** Les couches OSM « pays entier » par Overpass (routes,
voies ferrées, cours d'eau d'Australie) ne peuvent pas être produites depuis
cette machine aujourd'hui. Ce n'est pas une limite de la couche : c'est un
service qui refuse. La lecture reste possible dès qu'un miroir répond, sans
changement de code.

## 3. Trajets — aucune paire départ/arrivée publiée

La couche `trade-routes` ne peut pas être réalimentée par des tracés dérivés :
la requête Wikidata des objets qui publient à la fois un point de départ
(`P1427`) et un point d'arrivée (`P1428`) rend **0 ligne** le 2026-12-13 :

```sparql
SELECT (COUNT(*) AS ?n) WHERE { ?item wdt:P1427 ?a; wdt:P1428 ?b. }
# → 0
```

Aucun fichier `trade-routes.json` n'a donc été écrit : inventer des paires
serait fabriquer une donnée que la source ne publie pas. La couche reste ce
qu'elle est tant qu'une source réelle de paires n'est pas trouvée ; sa raison
d'être en points doit être écrite à côté d'elle.

## 4. Ce qui a répondu

| Source | Usage | Preuve |
| --- | --- | --- |
| Wikidata SPARQL | liste `Q12284` + `P402`, étiquettes, `P1427`/`P1428` | 200, JSON, 1 228 canaux listés |
| API OSM 0.6 | géométrie complète d'un objet | 200, `full.json`, ex. `relation/385398` : 112 nœuds, 6 chemins |
| Nominatim | nommer l'objet OSM de Suez et Panama | 200, `osm_type`/`osm_id`, puis API OSM pour la géométrie |

## 5. Ce que deviennent `waterways` et `trade-routes`

- `waterways` (canaux) : la couche du catalogue est remplacée par
  `lignes-canaux`, qui lit `canals.json` — la géométrie OSM entière de
  1 217 canaux, lue par l'API OSM. Ce n'est plus un point par canal.
- `trade-routes` (détroits) : la couche reste en points, et voici la raison
  écrite, source à l'appui. Wikidata ne publie aucune paire départ/arrivée :
  la requête `?item wdt:P1427 ?a; wdt:P1428 ?b` rend **0 ligne** le
  2026-12-13 (query.wikidata.org, HTTP 200). Un détroit (Q37901) n'a pas de
  tracé. Les trajets visibles sont donc la couche `lignes-trajets`, alimentée
  par OpenFlights (36 907 paires d'aéroports) : chaque arc est dérivé des deux
  extrémités et la fiche le dit.

## 6. Règle de stockage des volumes lourds (décidée le 2026-12-13)

Le dépôt porte le code, pas les téraoctets.

- Une géométrie lourde — routes de France (20 569 083 tronçons, 9,6 Go
  estimés), cours d'eau (155 748 objets, 1,35 Go), plans d'eau (992 259
  objets, 1,21 Go) — **ne sera jamais commitée**.
- Elle va dans un stockage objet hors du dépôt. Le dépôt garde seulement son
  empreinte : URL, taille en octets, `sha256`, et un lecteur capable de la
  télécharger, de vérifier l'empreinte et de la servir.
- Aucune donnée n'est coupée pour tenir dans le dépôt. Elle est lue depuis la
  source, ou depuis le stockage objet, en entier.

Les cinq relevés légers déjà versionnés (rivières 6,4 Mo, lacs 4,3 Mo, canaux
11,2 Mo, rail 71,0 Mo, trajets 69,2 Mo) restent dans le dépôt : ils sont sous
le plafond d'un fichier GitHub et le garde-fou les lit directement.

## 7. Australie — arrêt sur refus, 2026-12-13

Overpass refuse cette machine (voir le tableau du §2). Aucune couche
australienne n'est produite par cette route. Le constat est daté et clos ici :
on n'insiste pas sur les miroirs, et on ne fabrique pas de tracé de
remplacement.
