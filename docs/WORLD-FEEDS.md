# Monde en direct — catalogue worldmonitor repris

ATLAS reprend le **catalogue** du projet open source
[worldmonitor](https://github.com/koala73/worldmonitor) (`koala73/worldmonitor`,
version 2.11.11) : ses listes de couches, ses flux, ses fournisseurs, ses
attributions et les licences de ses sources.

**Aucun code de ce dépôt n'est repris.** Le clone amont n'entre jamais dans le
dépôt : il sert une fois à relever des faits (identifiant de couche, libellé,
adresse de flux, fournisseur, licence), puis il est supprimé. La lecture des
flux, le rendu sur le globe, la route d'API et le panneau sont écrits ici, avec
les modules d'ATLAS.

## Le registre et le relevé

`src/worldFeeds/catalogue.json` porte les faits de catalogue : **63 couches et
1 305 flux**, sha256 `5d48ba33…c064852e`. Il se régénère par
`WM_ROOT=/tmp/wm node tools/world-feeds/gen.mjs` depuis une copie de lecture
amont. `src/worldFeeds/measurements.json` porte le **relevé mesuré** : une
requête réelle par adresse, son code HTTP, sa taille, son échantillon borné et
le verdict qui en découle. `src/worldFeeds/registry.mjs` fusionne les deux, et
c'est la mesure qui décide de l'état d'accès, jamais le libellé de la couche.

| Champ | Sens |
| --- | --- |
| `id` | identifiant ATLAS, stable |
| `label` / `name` | libellé publié par la source |
| `category` | domaine de la couche ou rubrique du flux |
| `provider` | fournisseur de la donnée |
| `attribution` | mention à afficher avec la donnée |
| `license` | licence déclarée côté source |
| `access` | `live`, `key` ou `unavailable` |
| `reason` | pourquoi l'entrée n'est pas lisible ici (`key`, `unavailable`) |
| `sourceUrl` / `sources` | adresse(s) publique(s) lue(s) par ATLAS (`live` seulement) |
| `probe` | code HTTP et taille relevés, pour l'affichage du relevé |

Trois états, dits une fois :

- **`live`** — la source répond sans clé, et un lecteur d'ATLAS la lit.
- **`key`** — la source refuse la lecture sans clé ; `reason` dit laquelle, et
  le code HTTP observé est dans le relevé. Aucun appel réseau n'est fait.
- **`unavailable`** — aucune source publique lisible : jeu de données embarqué
  dans la source, source morte, réponse non bornée, ou rien à lire. `reason`
  dit pourquoi, et le relevé porte le code observé quand il y en a un.

## Le relevé mesuré

Sur 63 couches : **12 lisibles sans clé**, **10 avec clé**, **41 sans source
publique lisible**. Le détail, couche par couche, est dans
[WORLD-FEEDS-RELEVE.md](WORLD-FEEDS-RELEVE.md).

Les quatre couches que le lot précédent donnait pour seules à clé le restent
(`ais` et `live-tankers` : AISStream, `fires` : FIRMS `MAP_KEY`, `ucdp-events` :
jeton UCDP). Le relevé en a trouvé six de plus, mesurées : `protests` (ACLED,
403), `webcams` (Windy, 403), `outages` (Cloudflare Radar, 400), `cyber-threats`
(abuse.ch, 401), `no2-activity` (Copernicus, 401) et `resilience-score` (clé de
l'éditeur). Aucune couche à clé n'est présentée comme alimentée.

Deux couches répondent 200 mais ne se lisent pas honnêtement : `sanctions`
(129 168 826 octets, au-delà du plafond) et `displacement` (69 pages sans
total). Elles restent `unavailable`, avec le code et la taille observés.

## Les flux, six éditions

L'édition `full` donne 1 005 flux. Les cinq autres éditions (`tech`, `finance`,
`commodity`, `happy`, `energy`) ajoutent 300 flux que le catalogue ne portait
pas : **1 305 flux**, une URL une fois, chacun avec son champ `edition`. Une
rubrique d'une édition autre que `full` porte le nom de l'édition
(`tech-startups`, `finance-crypto`, `happy-nature`…).

Mesure du 2026-12-11, une requête réelle par URL sans clé puis une seconde chance
aux URL non-200 : **300 flux intégrés**, **7 écartés** avec leur code, listés
dans `tools/world-feeds/excluded-feeds.json` (2 × 403, 2 × 404, 1 × 405, 2 × 429).
Un flux écarté n'entre pas dans le catalogue : le registre ne liste que ce qu'il
peut lire.

Parmi les 1 305 flux du catalogue, **61 ont répondu non-200** au relevé :
33 × 403, 5 × 404, 1 × 406, 7 × 429, 2 × 502, 1 × 503, 2 × 520 et 10
injoignables. Le relevé porte leur code dans `measurements.json` ; le panneau
affiche `relevé HTTP 403` et la date du relevé, et la lecture de ce flux répond
`ok:false` avec le code observé, jamais un zéro.

## Les lecteurs, un par famille

| Famille | Lecteur | Forme de la source |
| --- | --- | --- |
| NASA EONET | `eonet` | `events[].geometry`, dernière géométrie |
| GeoJSON / ArcGIS | `geojson` | `features[].geometry`, polygone au centre |
| DriveBC Open511 | `open511` | `events[].geography` |
| aéronefs | `adsb`, `adsb-military` | `ac[]`, `dbFlags` bit 0 pour le militaire |
| aéronefs en détresse | `adsb-emergency` | trois codes 7700, 7500, 7600 joints |
| Safecast | `safecast` | `[].latitude` / `longitude` / `value` |
| alertes canadiennes | `canada-alerts` | BC en GeoJSON, Saskatchewan en `entries[].point`, Alberta en Atom |
| OMS | `odata-count` | `@odata.count`, sans position |
| gpsjam.org | `gpsjam` | manifeste : le jour le plus récent et le compte publié par la source |
| WRI GPPD | `gppd` | CSV, centrales renouvelables avec position |
| CelesTrak | `array` | tableau JSON, compte seul |
| flux d'actualité | `feed` | RSS 2.0 ou Atom |

Un document qu'un lecteur ne sait pas lire lève une erreur nommée : il ne devient
jamais un zéro, et un point absent n'est jamais dessiné à `0, 0`.

## Les routes

| Route | Réponse |
| --- | --- |
| `GET /api/world/catalogue` | le registre complet et ses compteurs, sans réseau |
| `GET /api/world/read?id=<entree>` | une lecture maintenant : `count`, `points`, `readAt`, source, licence |

La route ne joint que les adresses du registre : le navigateur ne choisit jamais
une URL. Un délai de 15 s et un plafond de 8 Mo bornent la lecture ; une entrée
peut déclarer ses propres bornes (`maxBytes`, `timeoutMs`, `cacheMs`) dans le
relevé — c'est le cas du CSV du WRI, 12 Mo lus une fois toutes les 12 h. Le cache
est de 2 min pour une couche et de 5 min pour un flux.

Les adresses d'un même hôte sont lues à une seconde d'intervalle, toutes
familles confondues : adsb.lol a répondu 429 au relevé du 2026-12-11 quand les
six régions, les trois codes de détresse et les deux couches d'aéronefs
partaient dos à dos.

Le compte de `gps-jamming` est celui que la source publie dans son manifeste
(648 cellules le 2026-12-10), pas un compte de nos propres lignes : compter les
lignes du fichier du jour donnerait 3 275 sous le même nom.

Une source qui refuse est rapportée avec son statut observé (`ok:false` et
`reason`), jamais remplacée par un zéro ou une donnée inventée.

## Les relevés statiques

Un site hébergé est statique : il n'a pas de serveur, donc `/api/world/read`
y répond la page elle-même en `text/html`. Le build écrit donc un relevé par
couche lisible dans `public/data/layers/<id>.json` : le même contenu que la
route (points, fiches, compte, heure de lecture, licence, attribution), plus un
bloc `snapshot` qui nomme le fichier et sa date d'écriture. `index.json` liste
les relevés avec leur compte et leur poids.

Le catalogue suit la même règle, mais il n'a pas besoin du réseau : il vient du
registre local. `npm run build` écrit donc `public/data/catalogue.json`, le
corps de `/api/world/catalogue` (résumé, 63 couches, 1305 flux), par le même
gestionnaire de route ; le fichier n'est pas versionné, le build le refait. Le
panneau « MONDE EN DIRECT » le lit quand la route ne répond pas en JSON.

```bash
npm run layers:snapshot          # interroge chaque lecteur, écrit public/data/layers
npm run layers:snapshot:check     # vérifie les fichiers, sans réseau
node scripts/build-layer-snapshots.mjs --catalogue-seul  # seul le catalogue
```

Les fichiers sont versionnés ; `npm run build` les copie dans `dist/` sans
réseau. Une couche dont la source ne répond pas garde son relevé précédent :
un échec de lecture n'est jamais écrit à la place d'un relevé.

Côté page, `src/worldFeeds/readSource.js` est le seul lecteur : il essaie la
route, et lit le relevé quand la route ne rend pas du JSON. `readWorldEntry`
lit une couche, `readWorldCatalogue` lit le catalogue ; les deux passent par la
même fonction. Une réponse JSON de la route fait foi, refus compris ; un site
statique ne remplace donc jamais un refus par un vieux relevé. Un relevé absent
donne une phrase en français dans le panneau, jamais l'erreur du navigateur.

## Dans l'application

Le panneau **MONDE EN DIRECT** (`#world-feeds-panel`, rail des couches, onglet
« Couches » sur téléphone) liste les couches et les flux, filtre par nom,
fournisseur ou catégorie, et affiche pour l'entrée choisie : source,
fournisseur, licence, attribution, état, chiffre réel et heure de dernière
lecture. Une couche sans données affiche **clé requise** ou **source
indisponible**, avec la raison mesurée et le code observé. Elle ne casse ni la
page ni le globe : elle ne dessine aucun point.

Choisir une couche `live` active la couche `world-feeds` et dessine ses points.
Choisir un flux lit son compte d'articles. Une entrée `key` ou `unavailable`
reste visible avec sa raison.

## Ce qui reste à faire

Les 41 couches `unavailable` n'ont pas de flux public : pour l'essentiel, la
source embarque son jeu de données dans son propre code, et le reprendre ici
supposerait de recopier ses fichiers, avec une licence non déclarée. Une couche
`day-night` n'a rien à lire : le terminateur se calcule à l'horloge. Ces couches
resteront affichées avec leur raison tant qu'une source publique et licite
n'existe pas.

## Vérifier

```bash
node --test src/worldFeeds/*.test.mjs server/providers/worldFeeds.test.mjs
node tools/world-feeds/probe.mjs          # relevé réel, 63 couches
WM_ROOT=/tmp/wm node tools/world-feeds/gen.mjs   # régénère le catalogue
```
