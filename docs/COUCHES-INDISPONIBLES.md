# Couches indisponibles — diagnostic

État au 12 décembre 2026, sur le catalogue servi de 57 couches : **9 lisibles**
(`live`), **9 qui demandent une clé** (`key`), **39 indisponibles**. Le chiffre
de 48 souvent cité compte aussi les 9 couches à clé : elles ne sont pas
indisponibles, elles attendent une clé.

Ce tableau est la seule source de vérité sur ces 39 couches. La colonne
« cause » reprend le motif mesuré et enregistré dans `src/worldFeeds/catalogue.json`
(champ `reason`) ; la colonne « déblocage » nomme la source publique qui
remplacerait le jeu embarqué, quand elle existe.

## Familles

| Famille | Nom | Compte |
|---|---|---:|
| A | Source morte ou changée de forme | 7 |
| B | Source qui exige une clé | 4 |
| C | Licence inacceptable | 0 |
| D | Données présentes mais lecteur absent (jeu embarqué chez la source) | 28 |
| E | Coordonnées absentes sans moyen de les dériver | 0 |
| F | Doublon d'une couche déjà servie | 0 |

Aucune couche n'est bloquée par une licence déclarée inacceptable : la licence
de ces jeux n'est simplement pas déclarée, ce qui suffit à les laisser fermés.

## Le tableau, couche par couche

| Identifiant | Famille | Cause exacte | Ce qu'il faudrait pour débloquer |
|---|---|---|---|
| `iran-attacks` | A | La source produit l'événement elle-même (relais Telegram + GDELT) ; sa graine a été retirée du dépôt. | Lire GDELT 2.1 Events (public, CC BY) et filtrer sur l'Iran, ou ACLED (clé). |
| `hotspots` | A | Liste curée à la main dans la source, aucun flux. | Aucune source publique équivalente ; recoupement manuel. |
| `conflicts` | A | Zones de conflit curées dans la source. | UCDP GED (CC BY 4.0, téléchargement annuel) ; ACLED si une clé est acceptée. |
| `bases` | A | Table des bases embarquée dans le code de la source. | Wikidata : `P31/P279*` base militaire + `P625` (CC0). |
| `nuclear` | A | Liste des sites nucléaires embarquée. | Wikidata : centrale nucléaire + `P625` ; l'AIEA PRIS n'a pas de flux ouvert. |
| `irradiators` | A | Extrait du registre AIEA DIIF embarqué. | Le DIIF n'a pas de flux public ; rien à lire. |
| `spaceports` | A | Table des cosmodromes embarquée. | Wikidata : cosmodrome + `P625` (CC0) — voie déjà éprouvée par `tech-h-qs`. |
| `pipelines` | B | Import GEM hors ligne ; aucune API sans clé. | Global Energy Monitor publie ses CSV en téléchargement direct : à vérifier avant usage. |
| `trade-routes` | A | Registre de détroits curé. | MarineRegions (CSV, CC BY) ou OSM (`natural=strait`). |
| `displacement` | A | La source répond 200 mais pagine 69 pages sans total : aucun chiffre borné sans clé. | API IDMC : pagination avec total, ou fichier annuel. |
| `climate` | B | La couche lit un cache semé par la source (Open-Meteo) ; aucun jeu d'anomalies public sans clé. | NASA GISTEMP ou Berkeley Earth (CSV public) ; Open-Meteo n'exige pas de clé, mais pas d'anomalie. |
| `waterways` | A | Détroits stratégiques embarqués. | Même voie que `trade-routes` : MarineRegions ou OSM. |
| `economic` | A | Centres économiques embarqués. | Aucun flux public ; GaWC publie un PDF. |
| `minerals` | A | Liste des minéraux critiques embarquée. | USGS Mineral Commodity Summaries (pas de coordonnées : famille E). |
| `cii-choropleth` | A | Indice calculé par la source elle-même. | Aucun flux ; l'indice n'existe que chez elle. |
| `day-night` | A | Aucune source : le terminateur se calcule à l'horloge. | Ce n'est pas une donnée à lire : à rendre côté client, pas en couche. |
| `sanctions` | A | La source répond 200 avec 129 168 826 octets, au-delà du plafond de 8 Mo : lecture refusée plutôt que tronquée. | OFAC publie le SDN en XML et par programme, chaque fichier sous le plafond. |
| `reservoir-levels` | B | Niveaux obtenus par POST SlideRule, réservoir par réservoir ; aucun flux de niveaux. | Aucun flux ouvert sans clé. |
| `startup-hubs` | A | Hubs de startups embarqués. | Dealroom demande une clé ; sinon Wikidata (hubs d'innovation). |
| `tech-h-qs` | F | Jeu embarqué chez la source, mais **déjà servi** par notre entrée locale (Wikidata, 6 128 sièges, 2 000 points). | Rien : la couche est lisible, la marque `unavailable` décrit la source amont, pas notre relevé. |
| `accelerators` | A | Accélérateurs embarqués. | Wikidata : incubateur d'entreprises + `P625` (CC0). |
| `cloud-regions` | A | Régions cloud embarquées. | AWS, GCP et Azure publient des pages HTML, pas un flux unique. |
| `tech-events` | A | Agenda tech embarqué. | Aucun flux ouvert ; les agendas publics sont propriétaires. |
| `ai-labs` | A | Laboratoires d'IA embarqués. | Wikidata : laboratoire de recherche en IA + `P625`. |
| `stock-exchanges` | A | Places boursières embarquées. | Wikidata : bourse + `P625`. |
| `financial-centers` | A | Centres financiers embarqués. | Wikidata : centre financier + `P625`. |
| `central-banks` | A | Banques centrales embarquées. | Wikidata : banque centrale + `P625`. |
| `commodity-hubs` | A | Hubs de matières premières embarqués. | Aucun flux public. |
| `gulf-investments` | A | Investissements du Golfe embarqués. | Aucun flux public ; les fonds souverains ne publient pas de coordonnées. |
| `positive-events` | A | La source sert une charge semée dans son propre stockage. | GDACS (public) pour les événements positifs ? À instruire : le périmètre est flou. |
| `kindness` | A | Liste dérivée de titres d'actualité curés par la source. | Aucun flux ; retrait recommandé. |
| `happiness` | A | World Happiness Report 2025 embarqué. | Le rapport publie un CSV public, avec un point par pays : dérivable proprement. |
| `species-recovery` | A | Jeu curé embarqué. | IUCN Red List demande une clé et sa licence limite la rediffusion. |
| `mining-sites` | A | Sites miniers embarqués. | USGS MRDS (public) ou OSM `landuse=quarry`. |
| `processing-plants` | A | Usines de transformation embarquées. | Aucun registre public mondial. |
| `commodity-ports` | A | Ports de matières premières embarqués. | World Port Index (NGA, domaine public), CSV avec coordonnées. |
| `storage-facilities` | B | Registre semé côté source ; le stockage européen (GIE AGSI) demande une clé. | AGSI+ : clé gratuite mais clé ; reste fermé. |
| `fuel-shortages` | A | Pénuries de carburant embarquées. | Aucun flux ouvert. |
| `hormuz-bypass` | A | La source ne publie qu'une page HTML (69 793 o), aucun JSON. | Aucun flux ; à retirer si aucune source publiée n'apparaît. |

## Ce que dit ce tableau

- La famille la plus nombreuse est **D, 28 couches** : le jeu est embarqué chez la
  source amont, qui ne publie aucun flux. Elle ne se débloque pas d'un coup : il
  faut **une source de remplacement par couche**, choisie et vérifiée une par une.
- Une seule voie couvre plusieurs couches d'un coup : **Wikidata + `P625`**
  (`bases`, `nuclear`, `spaceports`, `accelerators`, `ai-labs`,
  `stock-exchanges`, `financial-centers`, `central-banks`) — 8 couches, licence
  CC0, pas de clé, coordonnées publiées par la source. C'est la voie déjà
  éprouvée pour `tech-h-qs`.
- Les couches à clé (B, 4) et la couche à licence limitée (`species-recovery`)
  restent fermées : elles sont notées ici et remontées, pas débloquées en douce.

## Déblocages du 12 décembre 2026

Lecture faite le 2026-12-12, sans clé. Wikidata ne publie pas de date de mise à
jour : les deux fiches portent « lu le 2026-12-12 » et le disent.

| Couche | Source lue | Licence | Objets réellement dessinés | Fiche |
|---|---|---|---|---|
| `accelerators` | Wikidata, classe Q1132207 « incubateur d'entreprises », point `P625` | CC0 1.0 | **51 points** ; 47 objets géolocalisés sur 169 dans la classe | `accelerators.json` |
| `startup-hubs` | Wikidata, classe Q28689074 « hub d'innovation », point `P625` | CC0 1.0 | **5 points** ; 5 objets géolocalisés sur 16 dans la classe | `startup-hubs.json` |

### Refusées, avec leur motif

- `ai-labs` — aucune classe Wikidata ne rassemble les laboratoires d'IA :
  Q4801036 est une page d'homonymie, sans objet géolocalisé. Reste fermée.
- `mining-sites` — doublon : la couche `minerals` lit déjà le USGS MRDS
  (domaine public), qui est le registre des sites miniers. Pas de seconde couche.
- `commodity-ports` — déjà servi : la couche `world-ports` lit le World Port
  Index de la NGA (3 807 ports, commit `52122eaf`). La ligne du tableau plus haut
  est périmée.

### Écarts constatés le 2026-12-12

- Le tableau plus haut ne porte **aucune ligne « D »**, alors que le résumé en
  compte 28 : les lettres de la colonne « Famille » sont périmées, et la liste
  des 28 ne se lit pas dans ce tableau.
- Sept lignes décrivent encore une couche que le registre sert déjà : `bases`,
  `nuclear`, `spaceports`, `central-banks`, `financial-centers`,
  `stock-exchanges`, `tech-h-qs`. `src/worldFeeds/registry.mjs` est la source de
  vérité, pas ce tableau.
- Le catalogue worldmonitor porte **57 couches et 1 305 flux**
  (`catalogueSummary()`), et non 170 couches.
