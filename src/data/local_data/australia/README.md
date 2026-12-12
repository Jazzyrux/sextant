# Paquets de géographie — Australie

Trois paquets, écrits par `scripts/build-australia-geography.mjs` seulement. Aucune
coordonnée n'est recopiée à la main ; les empreintes et les comptes sont dans le
`meta` de chaque fichier.

| Fichier | Source | Licence | Découpe |
|---|---|---|---|
| `states.json` | Natural Earth admin-1 (`ne_10m_admin_1_states_provinces`), pack déjà validé du dépôt, révision `ca96624a56bd078437bca8184e78163e5039ad19` | domaine public | `iso2 = AU`, puis les neuf unités retenues : six États, Territoire du Nord, Territoire de la capitale, Territoire de la baie de Jervis. Les trois îles éloignées du pack sont écartées (Ashmore et Cartier, Lord Howe, Macquarie). |
| `cities.json` | Natural Earth populated places (`ne_10m_populated_places_simple`), même révision, sha256 vérifié | domaine public | `adm0_a3 = AUS` et `pop_max >= 100 000` |
| `mines.json` | USGS MRDS (`https://mrdata.usgs.gov/mrds/mrds.csv`, 137 239 557 octets) | domaine public américain | `country = Australia`, latitude et longitude publiées |

**Les ports n'ont pas de paquet.** Leur couche est une sélection de la couche
`world-ports` : même service du World Port Index (NGA), même lecteur, filtre unique
défini dans `src/layers/australia/geography.js`.

## Régénérer

```
curl -o .au-raw/places.geojson \
  https://raw.githubusercontent.com/nvkelso/natural-earth-vector/ca96624a56bd078437bca8184e78163e5039ad19/geojson/ne_10m_populated_places_simple.geojson
curl -o .au-raw/mrds.csv https://mrdata.usgs.gov/mrds/mrds.csv
node scripts/build-australia-geography.mjs
```

`.au-raw/` n'est pas suivi par git. Le script refuse un fichier `places.geojson` dont
le sha256 diffère de celui publié à la révision épinglée. Le CSV MRDS n'a pas
d'empreinte publiée : c'est celle du fichier lu qui est écrite dans `mines.json`.

## Ce que les paquets ne disent pas

- `states.json` : la géométrie suit Natural Earth, pas un arrêté officiel au mètre
  près ; aucune population ni capitale par unité.
- `cities.json` : `pop_max` est une estimation d'agglomération, d'année variable ;
  aucune limite municipale.
- `mines.json` : MRDS mélange gisements, mines et usines ; la fraîcheur de chaque fiche
  n'est pas dans l'extrait ; aucun site n'est vérifié sur le terrain.
