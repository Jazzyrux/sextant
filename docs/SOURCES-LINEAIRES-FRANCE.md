# Couches linéaires de France — source, mesure et blocages (2026-12-13)

Source unique : **IGN Géoplateforme, BD TOPO, WFS sans clé**
(`https://data.geopf.fr/wfs/ows`), GeoJSON en `CRS:84` (longitude, latitude).
Licence Ouverte 2.0 (Etalab). Attribution obligatoire : « BD TOPO® — IGN,
Licence Ouverte 2.0 (Etalab) ».

Lecture : `scripts/fetch-france-lines.mjs`. Une couche est lue **entière**,
page par page (`count=5000&startIndex=k`), jusqu'au `numberMatched` annoncé par
la source. Chaque objet garde **tous ses sommets et tous ses tronçons** ; seules
les propriétés sont réduites aux champs de la fiche. Aucune simplification,
aucun échantillonnage, aucun plafond d'objets. Une page qui manque lève une
erreur : le relevé partiel n'est jamais écrit sous le nom de la source.

## Ce qui est livré

`public/data/layers/france-rail.json` — **voies ferrées, France entière**.

| Mesure | Valeur |
| --- | --- |
| Objets annoncés par la source | 104 400 |
| Objets écrits | 104 400 |
| Sommets conservés | 1 179 755 |
| Longueur cumulée | 43 667,892 km |
| Taille du fichier | 70 950 344 octets (67,7 Mio) |
| Emprise | −61,6327 … 55,6209 lon ; −21,0939 … 51,0763 lat (métropole et outre-mer) |
| Objets à moins de 2 sommets | 0 |

## Blocages datés (2026-12-13), mesurés, non livrés

La règle du dépôt et de la demande : une couche n'est jamais livrée tronquée
sous le nom de sa source. Ces trois couches dépassent la limite de fichier
raisonnable pour un relevé versionné (120 Mo). La mesure est réelle : une page
de 500 objets est lue avec la géométrie complète et les propriétés de la fiche,
puis multipliée par le `numberMatched` de la source.

| Couche WFS | Objets | Octets/objet | Total mesuré | Verdict |
| --- | ---: | ---: | ---: | --- |
| `BDTOPO_V3:cours_d_eau` | 155 748 | 9 103 | 1 417 738 533 o (1 352,1 Mo) | **blocage** : 11,3 × la limite |
| `BDTOPO_V3:surface_hydrographique` | 992 259 | 1 279 | 1 269 200 471 o (1 210,4 Mo) | **blocage** : 10,1 × la limite |
| `BDTOPO_V3:troncon_de_route` | 20 569 083 | 489 | 10 049 560 296 o (9 584 Mo) | **blocage** : 79,9 × la limite |

- **Cours d'eau (France)** : la couche nommée entière pèse 1,35 Go. Les cours
  d'eau de France restent donc servis par la couche mondiale Natural Earth
  (`rivers`), qui ne porte pas la finesse BD TOPO. Le relevé complet exige un
  magasin hors dépôt (comme la BAN), pas un fichier JSON versionné.
- **Plans d'eau (France)** : 992 259 surfaces (bassins, retenues, mares) pèsent
  1,21 Go. Le contour des lacs de France vient de la couche mondiale Natural
  Earth (`lakes`), pas de cette table.
- **Routes (France)** : 20,57 millions de tronçons, 9,58 Go de géométrie. Aucun
  découpage n'est « la France entière » : la couche n'est pas livrée.

Alternative OSM France : l'extrait Geofabrik France dépasse 4 Go et demande un
lecteur PBF ; il ne réduit pas le volume de la géométrie. Il n'est pas retenu.

## Ce qu'il faudrait pour lever ces blocages

Un magasin de géométrie hors dépôt, servi par fenêtre (le modèle déjà employé
pour la BAN : `store`, `store`-backed query, maille publiée), et non un fichier
`public/data/layers/*.json`. Tant que ce magasin n'existe pas, ces trois
couches restent des blocages datés, pas des « limites » assumées.

## Mise à jour étape 18 (17 décembre 2026)

Les limites administratives françaises sont servies par le flux WFS par zone
(`/api/atlas/wfs-zone`) en quatre niveaux linéaires : région, département,
EPCI et commune (Admin Express découvert par titre, `asLines: true`). Voir
`docs/france/FLUX-WFS.md`. Les trois gros jeux BD TOPO (cours d'eau, plans
d'eau, routes) restent hors dépôt faute de magasin de géométrie serveur ;
leur lecture par zone reste disponible via `/api/atlas/wfs-zone`.
