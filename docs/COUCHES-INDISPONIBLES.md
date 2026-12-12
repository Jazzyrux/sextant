# Couches indisponibles — diagnostic

État au 12 décembre 2026, mesuré sur le registre (`src/worldFeeds/registry.mjs`)
et non sur le libellé du catalogue.

Le catalogue worldmonitor porte **63 couches et 1 305 flux**. Six couches y
doublonnent une couche de l'application : le catalogue servi en compte donc
**57**, dont **24 lisibles** ici et **33 non lues** (24 sans flux public, 9 qui
demandent une clé). Ce document décrit ces 36 lignes, moins les deux dont la
famille est déjà servie sous un autre identifiant (`commodity-ports`,
`mining-sites`) : **31 couches réellement indisponibles**.

La colonne « motif » reprend la mesure enregistrée dans
`src/worldFeeds/measurements.json` (relevé du 2026-12-11). La colonne
« remplacement » ne nomme une source que si elle a été ouverte et lue ; sinon
elle dit « aucune vérifiée ».

## Les couches, une par ligne

| Identifiant | État | Motif mesuré | Remplacement vérifié |
|---|---|---|---|
| `iran-attacks` | sans flux | La source produit l'événement elle-même (relais Telegram + GDELT) ; sa graine a été retirée du dépôt. | Aucune vérifiée : GDELT 2.1 Events n'a pas été rouvert le 2026-12-12. |
| `hotspots` | sans flux | Liste curée à la main dans la source, aucun flux. | Aucune vérifiée. |
| `conflicts` | sans flux | Zones de conflit curées dans la source. | Aucune vérifiée : UCDP GED exige un jeton, ACLED aussi. |
| `irradiators` | sans flux | Extrait du registre AIEA DIIF embarqué. | Aucune : le DIIF n'a pas de flux public. |
| `pipelines` | sans flux | Table des oléoducs importée de Global Energy Monitor hors ligne, aucune API sans clé. | Aucune vérifiée. |
| `climate` | sans flux | La couche lit un cache semé par la source (Open-Meteo) ; aucun jeu d'anomalies public sans clé. | Aucune vérifiée. |
| `economic` | sans flux | Centres économiques embarqués. | Aucune : GaWC ne publie qu'un PDF. |
| `cii-choropleth` | sans flux | Indice calculé par la source elle-même ; aucun flux public. | Aucune : l'indice n'existe que chez elle. |
| `day-night` | sans flux | Aucune source : le terminateur nuit/jour se calcule à l'horloge. | Aucune, et il n'en faut pas : ce n'est pas une donnée à lire. |
| `reservoir-levels` | sans flux | Les niveaux passent par un POST SlideRule, réservoir par réservoir ; aucun flux de niveaux. | Aucune. |
| `cloud-regions` | sans flux | Régions cloud embarquées. | Aucune : AWS, GCP et Azure publient des pages, pas un flux unique. |
| `tech-events` | sans flux | Agenda tech embarqué. | Aucune : les agendas publics sont propriétaires. |
| `ai-labs` | sans flux | Laboratoires d'IA embarqués. | Aucune, vérifié le 2026-12-12 : Q4801036 est une page d'homonymie, sans objet géolocalisé. |
| `commodity-hubs` | sans flux | Hubs de matières premières embarqués. | Aucune. |
| `gulf-investments` | sans flux | Investissements du Golfe embarqués. | Aucune : les fonds souverains ne publient pas de coordonnées. |
| `positive-events` | sans flux | La source sert une charge semée dans son propre stockage, aucun flux public. | Aucune : GDACS est public, mais le périmètre « événement positif » n'est pas défini. |
| `kindness` | sans flux | Liste dérivée de titres d'actualité curés par la source ; aucun flux public. | Aucune ; retrait recommandé. |
| `species-recovery` | sans flux | Jeu curé embarqué dans la source, aucun flux public. | Aucune : IUCN Red List demande une clé et sa licence limite la rediffusion. |
| `processing-plants` | sans flux | Usines de transformation embarquées. | Aucune : pas de registre public mondial. |
| `storage-facilities` | sans flux | Registre semé côté source ; le stockage européen (GIE AGSI) demande une clé. | Aucune : AGSI+ est gratuit mais reste une clé. |
| `fuel-shortages` | sans flux | Pénuries de carburant embarquées. | Aucune. |
| `hormuz-bypass` | sans flux | La source ne publie qu'une page HTML (200, 69 793 o), aucun JSON à lire. | Aucune. |
| `ais` | à clé | Clé AISStream requise (WebSocket) : la source refuse la connexion sans abonnement. | Aucune alternative ouverte au 2026-12-12 (13 décembre à Melbourne) : l'AIS mondial est vendu, pas publié. |
| `protests` | à clé | Jeton ACLED requis : `api.acleddata.com` répond 403 sans jeton. | Aucune : ACLED exige un jeton, GDELT 2.1 est écarté (source morte au relevé). |
| `ucdp-events` | à clé | Jeton UCDP requis : l'API répond 401 sans en-tête `x-ucdp-access-token`. | Aucune : l'API UCDP ne répond pas sans jeton (échec de connexion le 2026-12-12). |
| `outages` | à clé | Jeton Cloudflare Radar requis : l'API répond 400 sans en-tête d'authentification (code 9106). | Aucune : IODA est écarté pour licence, Radar et les autres exigent un jeton. |
| `cyber-threats` | à clé | Clé abuse.ch requise : `urlhaus-api.abuse.ch` répond 401 sans `Auth-Key`. | Partielle : CISA KEV, ouverte — 1 826 vulnérabilités exploitées au 2026-12-12 — mais ce sont des vulnérabilités, pas des URL malveillantes. |
| `resilience-score` | à clé | Clé de l'éditeur requise : l'indice est lu avec `WORLDMONITOR_API_KEY`. | Aucune alternative ouverte au 2026-12-12 : l'indice est propriétaire. |
| `no2-activity` | à clé | Identifiants Copernicus requis : le POST de jeton répond 401 `invalid_client` sans identifiants CDSE. | Aucune : Copernicus et Sentinel-5P exigent des identifiants. |
| `webcams` | à clé | Clé Windy requise : `api.windy.com` répond 403 sans en-tête `x-windy-api-key`. | Aucune mondiale : des réseaux nationaux publics existent, aucun catalogue ouvert ne les réunit. |
| `live-tankers` | à clé | Clé AISStream requise (WebSocket), même condition que `ais`. | Aucune alternative ouverte au 2026-12-12, même raison que `ais`. |

## Doublons retirés du tableau

Sept lignes décrivaient une couche que le registre sert déjà ; deux autres
décrivent une famille servie sous un autre identifiant. Elles quittent le
tableau, avec leur raison :

- `bases` — servie par l'entrée locale Wikidata (Q245016, point `P625`).
- `nuclear` — servie par la couche `nuclear`, qui lit le Global Power Plant
  Database du WRI et garde la filière « Nuclear ». C'est la lecture qui fait
  foi : `nuclear`, réacteurs, CC BY 4.0. L'autre lecture porte désormais son
  propre identifiant, `nuclear-plants` (Wikidata Q134447, centrales, CC0), et
  se lit comme une couche distincte : deux identifiants, jamais deux lectures
  sous le même nom.
- `spaceports` — servie par l'entrée locale Wikidata (Q194188, point `P625`).
- `central-banks` — servie par l'entrée locale Wikidata (Q66344, point `P625`).
- `financial-centers` — servie par l'entrée locale Wikidata (Q1345691, point `P625`).
- `stock-exchanges` — servie par l'entrée locale Wikidata (Q11691, point `P625`).
- `tech-h-qs` — servie par l'entrée locale Wikidata (sièges d'entreprise, `P625`).
- `commodity-ports` — famille déjà servie par la couche `world-ports` (World Port
  Index de la NGA, 3 807 ports, commit `52122eaf`) ; l'identifiant du catalogue
  n'est pas celui de la couche qui la sert.
- `mining-sites` — famille déjà servie par la couche `minerals`, qui lit le USGS
  MRDS, le registre des sites miniers.

## Ce que ce document ne porte plus

- **Plus de colonne « Famille ».** Les lettres A à F ne correspondaient à aucune
  mesure : le résumé annonçait 28 couches de famille D alors qu'aucune ligne ne
  portait ce code. Une ligne = une couche, son état, son motif ; c'est tout.
- **Plus de compte « 39 ».** Le catalogue mesure 39 lignes indisponibles ; le
  registre en sert quelques-unes et en perd d'autres. Le compte utile est ici :
  34 couches réellement indisponibles, 9 d'entre elles à clé.

## Déblocages du 12 décembre 2026

Lecture faite le 2026-12-12, sans clé. Wikidata ne publie pas de date de mise à
jour : les deux fiches portent « lu le 2026-12-12 » et le disent.

| Couche | Source lue | Licence | Objets réellement dessinés | Fiche |
|---|---|---|---|---|
| `accelerators` | Wikidata, classe Q1132207 « incubateur d'entreprises », point `P625` | CC0 1.0 | **51 points** ; 47 objets géolocalisés sur 169 dans la classe | `accelerators.json` |
| `startup-hubs` | Wikidata, classe Q28689074 « hub d'innovation », point `P625` | CC0 1.0 | **5 points** ; 5 objets géolocalisés sur 16 dans la classe | `startup-hubs.json` |
| `trade-routes` | Wikidata, classe Q37901 « détroit », point `P625` | CC0 1.0 | **2 000 points** (plafond de la requête) ; 4 854 coordonnées pour 4 791 détroits | `trade-routes.json` |
| `waterways` | Wikidata, classe Q12284 « canal », point `P625` | CC0 1.0 | **2 000 points** (plafond) ; 51 394 coordonnées pour 66 148 canaux | `waterways.json` |
| `sanctions` | OFAC SDN, export XML du Trésor américain (29,7 Mo) | domaine public américain | **19 635 fiches**, aucun point : la source ne publie pas de coordonnée | `sanctions.json` |

## Refus du 2026-12-12 — les sept autres couches sans flux

Décision prise le 2026-12-12 pour les sept couches sans flux restantes. Ce qui
a été ouvert est nommé ; ce qui n'a pas été ouvert ne l'est pas.

| Couche | Motif | Ce qui a été cherché le 2026-12-12 |
|---|---|---|
| `iran-attacks` | La source produit l'événement elle-même (Telegram + GDELT) ; sa graine a été retirée. | GDELT 2.1, déjà écarté au relevé (source morte) ; aucune autre source ouverte. |
| `pipelines` | Table GEM importée hors ligne, aucune API sans clé. | La page du Global Gas Infrastructure Tracker répond 200, mais ne lie aucun export direct (ni CSV, ni XLSX, ni ZIP). |
| `climate` | La couche lit un cache semé (Open-Meteo), aucun jeu d'anomalies public. | NASA GISTEMP et Berkeley Earth répondent 200, mais publient une moyenne mondiale : une série, aucun lieu à poser. |
| `reservoir-levels` | POST SlideRule par réservoir, aucun flux de niveaux. | Aucune source ouverte. |
| `ai-labs` | Laboratoires d'IA embarqués. | Wikidata : Q4801036 est une page d'homonymie, sans objet géolocalisé. |
| `species-recovery` | Jeu curé embarqué. | IUCN Red List : clé exigée et licence qui limite la rediffusion. Reste fermée par décision. |
| `storage-facilities` | Registre semé côté source. | AGSI+ : gratuit mais c'est une clé. Reste fermée. |

## Refus du 2026-12-12 — les quinze autres couches du lot

Décision prise le 2026-12-12 pour les quinze couches examinées et laissées
fermées. Le motif de mesure reste celui du relevé du 2026-12-11. La dernière
colonne dit ce qui a été réellement interrogé aujourd'hui, pas ce qui est
supposé : la plupart de ces motifs viennent du relevé, pas d'une nouvelle
sonde.

| Couche | Motif | Source cherchée | Ouvert aujourd'hui |
|---|---|---|---|
| `hotspots` | Liste curée dans la source, aucun flux. | Aucune équivalente. | non |
| `conflicts` | Zones de conflit curées dans la source. | UCDP GED et ACLED exigent un jeton. | non |
| `irradiators` | Extrait du registre AIEA DIIF embarqué. | Aucune : le DIIF n'a pas de flux public. | non |
| `economic` | Centres économiques embarqués. | GaWC ne publie qu'un PDF. | non |
| `cii-choropleth` | Indice calculé par la source elle-même. | Aucune : l'indice n'existe que chez elle. | non |
| `cloud-regions` | Régions cloud embarquées. | AWS, GCP, Azure : des pages, pas un flux unique. | non |
| `tech-events` | Agenda tech embarqué. | Aucune ouverte. | non |
| `commodity-hubs` | Hubs de matières premières embarqués. | Aucune. | non |
| `gulf-investments` | Investissements du Golfe embarqués. | Aucune : les fonds ne publient pas de coordonnées. | non |
| `positive-events` | Charge semée dans le stockage de la source. | GDACS est public, mais le périmètre n'est pas défini. | non |
| `kindness` | Liste dérivée de titres curés. | Aucune ; retrait recommandé. | non |
| `processing-plants` | Usines de transformation embarquées. | Aucun registre public mondial. | non |
| `fuel-shortages` | Pénuries de carburant embarquées. | Aucune. | non |
| `hormuz-bypass` | Page HTML (69 793 o), aucun JSON. | Aucune. | non |
| `day-night` | Rien à lire : le terminateur se calcule à l'horloge. | Aucune, et il n'en faut pas. | non |
