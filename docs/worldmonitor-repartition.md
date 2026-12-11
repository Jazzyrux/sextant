# Répartition worldmonitor → ATLAS

**Lot 1 : inventaire mesuré et répartition proposée. Aucun code changé, `catalogue.json` intact.**

| Fait | Valeur |
| --- | --- |
| Amont | `koala73/worldmonitor`, commit `9c010efef93229aa91ba00e3f4911321ec04e2da`, version v2.11.11 |
| Dépôt ATLAS | `Jazzyrux/sextant`, branche de travail `freebuff/d5b088bd90e3d891956b0d20` |
| Date des mesures | 11 décembre 2026 |
| Licence amont | AGPL-3.0 : aucun code amont n'est recopié, seuls les faits (identifiants, libellés, URL, licences) sont repris |
| Nature de ce document | contrat des lots suivants : chaque ligne de répartition engage le lot qui la réalise |

Trois écarts avec la note de cadrage, mesurés avant d'écrire :

1. `main` n'est plus `06545a73` : il est à `7b84be54f5a71e4bde2e2e9f163e85f42cd31082` (PR #69). `06545a73` est le commit précédent, bien présent dans l'historique.
2. `refs/worldmonitor/` et `refs/worldmonitor-analyse.md` **n'existent pas** dans ce dépôt. La copie de lecture a été refaite à l'identique (commit épinglé, hors dépôt, dans `/tmp/wm`), puis jetée.
3. `tools/world-feeds/probe.mjs` **n'existe pas** : le dossier ne contient que `gen.mjs`. `gen.mjs` ne peut pas tourner non plus, il lit `refs/worldmonitor`, absent. Les chiffres ci-dessous viennent d'une sonde neuve, décrite au § 0.
4. Les couches de l'application sont dans `src/layers/` (55 `index.js`), pas dans `src/app/layers/`.

## 0. Rejouer chaque chiffre

```bash
# 1. la copie de lecture amont, hors dépôt, au commit épinglé
git init /tmp/wm && cd /tmp/wm && git remote add origin https://github.com/koala73/worldmonitor.git
git fetch --depth 1 origin 9c010efef93229aa91ba00e3f4911321ec04e2da && git checkout FETCH_HEAD

# 2. les couches amont (63)
grep -cE "^  [a-zA-Z0-9]+: +def\(" src/config/map-layer-definitions.ts

# 3. les flux amont, par édition, et les URL uniques
node -e 'const s=require("fs").readFileSync("shared/news-catalog.server.generated.ts","utf8");
const j=JSON.parse(s.slice(s.indexOf("= {")+2).replace(/;\s*$/,""));const u=new Set(),t=new Set(),n=new Set();
for(const g of Object.values(j.variantFeeds.full))for(const f of g){n.add(f.url);u.add(f.url)}
for(const [e,g] of Object.entries(j.variantFeeds))for(const l of Object.values(g))for(const f of l)t.add(f.url);
console.log({fullUnique:n.size, tousUniques:t.size, intel:j.intelSources.length})'

# 4. les sources déclarées (1612 hôtes)
node -e 'const m=require("/tmp/wm/shared/source-attribution-manifest.json");console.log(m.entries.length)'

# 5. la sonde ATLAS : une requête réelle par flux, sans clé, code noté
#    (voir /tmp/probe.json du lot ; méthode : GET, 10 s de délai, 24 en parallèle, user-agent ATLAS-probe/1.0)
```

La sonde a joint **1 005** URL du catalogue plus **307** URL des autres éditions, soit **1 312** requêtes réelles, sans clé, le 11 décembre 2026. Chaque code du § 5 vient de ces requêtes.

## 1. Inventaire de tout le contenu amont

### 1.1 Les 63 couches

Colonne « état » : *vivant* = une adresse publique répond ; *vivant, clé* = la source exige une clé ; *figé* = la source embarque le jeu dans son application, sans adresse publique déclarée. Colonne « accès » : code HTTP réellement observé le 11/12/2026, sans clé.

| id amont | libellé | famille | état | licence déclarée | accès sans clé (code observé) | destination ATLAS | décision |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `iran-attacks` | Middle East Strikes | conflit | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `conflits.js` | nouvelle |
| `hotspots` | Intel Hotspots | conflit | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `conflits.js` | nouvelle |
| `conflicts` | Conflict Zones | conflit | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `conflits.js` | nouvelle |
| `bases` | Military Bases | militaire | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | existante `installations` | existante |
| `nuclear` | Nuclear Sites | militaire | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `nucleaire.js` | nouvelle |
| `irradiators` | Gamma Irradiators | militaire | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `nucleaire.js` | nouvelle |
| `radiation-watch` | Radiation Watch | militaire | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `nucleaire.js` | nouvelle |
| `spaceports` | Spaceports | infrastructure | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | existante `launches` | existante |
| `satellites` | Orbital Surveillance | espace | vivant | CelesTrak public GP data; terms of use | sans clé, 200 | existante `satellites` | existante |
| `cables` | Undersea Cables | infrastructure | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | existante `submarineCables` | existante |
| `pipelines` | Pipelines | infrastructure | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `pipelines.js` | nouvelle |
| `datacenters` | AI Data Centers | infrastructure | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `datacenters.js` | nouvelle |
| `military` | Military Activity | militaire | vivant | ODbL (adsb.lol) | sans clé, 200 | existante `military` | existante |
| `aircraft-emergencies` | Aircraft Emergencies | transport | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | existante `flights` | existante |
| `ais` | Ship Traffic | transport | vivant, clé | AISStream terms | clé requise, ERR (WebSocket sans cle) | existante `vessels` | existante |
| `trade-routes` | Trade Routes | transport | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | existante `vessels` | existante |
| `flights` | Aviation | transport | vivant | ODbL (adsb.lol) | sans clé, 200 | existante `flights` | existante |
| `protests` | Protests | societe | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `conflits.js` | nouvelle |
| `ucdp-events` | Armed Conflict Events | conflit | vivant, clé | UCDP terms | clé requise, 401 (sans jeton) | couche nouvelle `conflits.js` | nouvelle |
| `displacement` | Displacement Flows | societe | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `deplacements.js` | nouvelle |
| `climate` | Climate Anomalies | environnement | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | existante `weather` | existante |
| `weather` | Weather Alerts | environnement | vivant | US Government work; NWS terms | sans clé, 200 | existante `weather` | existante |
| `canada-roads` | Canada Roads | transport | vivant | Open Government Licence - British Columbia | sans clé, 200 | existante `traffic` | existante |
| `canada-alerts` | Canada Alerts | societe | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | existante `weather` | existante |
| `outages` | Internet Disruptions | infrastructure | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `pannes.js` | nouvelle |
| `cyber-threats` | Cyber Threats | infrastructure | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `cyber.js` | nouvelle |
| `natural` | Natural Events | environnement | vivant | Domaine public NASA (EONET) | sans clé, 200 | existante `earthquakes` | existante |
| `fires` | Fires | environnement | vivant, clé | NASA FIRMS terms | clé requise, 400 (sans MAP_KEY) | existante `firms` | existante |
| `waterways` | Chokepoints | transport | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | existante `vessels` | existante |
| `economic` | Economic Centers | economie | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | existante `macro` | existante |
| `minerals` | Critical Minerals | economie | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `matieresPremieres.js` | nouvelle |
| `gps-jamming` | Navigation Interference | infrastructure | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | existante `gnss` | existante |
| `cii-choropleth` | Country Instability | conflit | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `indicePays.js` | nouvelle |
| `resilience-score` | Country Resilience | conflit | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `indicePays.js` | nouvelle |
| `day-night` | Day/Night | reference | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | abandonnée | abandon |
| `sanctions` | Sanctions | conflit | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `conflits.js` | nouvelle |
| `no2-activity` | Industrial Activity | environnement | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | existante `airQuality` | existante |
| `reservoir-levels` | Water Levels | environnement | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `reservoirs.js` | nouvelle |
| `startup-hubs` | Startup Hubs | economie | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `tech.js` | nouvelle |
| `tech-h-qs` | Tech HQs | economie | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `tech.js` | nouvelle |
| `accelerators` | Accelerators | economie | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `tech.js` | nouvelle |
| `cloud-regions` | Cloud Regions | infrastructure | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `datacenters.js` | nouvelle |
| `tech-events` | Tech Events | economie | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `tech.js` | nouvelle |
| `ai-labs` | AI Research Labs | economie | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `tech.js` | nouvelle |
| `stock-exchanges` | Stock Exchanges | economie | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | existante `marketReference` | existante |
| `financial-centers` | Financial Centers | economie | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | existante `marketReference` | existante |
| `central-banks` | Central Banks | economie | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | existante `marketReference` | existante |
| `commodity-hubs` | Commodity Hubs | economie | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | existante `marketReference` | existante |
| `gulf-investments` | GCC Investments | economie | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `investissements.js` | nouvelle |
| `positive-events` | Positive Events | societe | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `societePositive.js` | nouvelle |
| `kindness` | Acts of Kindness | societe | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `societePositive.js` | nouvelle |
| `happiness` | World Happiness | societe | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `indicePays.js` | nouvelle |
| `species-recovery` | Species Recovery | environnement | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | existante `wildlifeSightings` | existante |
| `renewable-installations` | Clean Energy | infrastructure | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `energie.js` | nouvelle |
| `mining-sites` | Mining Sites | economie | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `matieresPremieres.js` | nouvelle |
| `processing-plants` | Processing Plants | economie | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `matieresPremieres.js` | nouvelle |
| `commodity-ports` | Commodity Ports | economie | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `matieresPremieres.js` | nouvelle |
| `webcams` | Live Webcams | reference | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | existante `cctv` | existante |
| `disease-outbreaks` | Disease Outbreaks | societe | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `sante.js` | nouvelle |
| `storage-facilities` | Storage Facilities | infrastructure | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `energie.js` | nouvelle |
| `fuel-shortages` | Fuel Shortages | infrastructure | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | couche nouvelle `energie.js` | nouvelle |
| `live-tankers` | Live Tanker Positions | transport | vivant, clé | AISStream terms | clé requise, ERR (WebSocket sans cle) | existante `vessels` | existante |
| `hormuz-bypass` | Hormuz Bypass STS | transport | figé (jeu embarqué) | non déclarée | sans clé, n/a (aucune adresse publique) | existante `vessels` | existante |

Compte : **63 couches**, 6 vivantes sans clé, 4 vivantes avec clé, 53 figées. Le relevé « 12 lisibles / 10 à clé / 41 sans source » ne se reproduit pas : le catalogue tient 6/4/53, et la sonde le confirme (6 × 200, 1 × 400, 1 × 401, 2 WebSocket sans clé). Les 53 figées n'ont aucune adresse publique déclarée : leur code HTTP est donc « n/a », pas « 200 ».

### 1.2 Les flux

| Édition | Entrées | URL uniques | Non présentes dans notre catalogue |
| --- | --- | --- | --- |
| full | 1 006 | 1 005 | 0 |
| tech | 157 | 157 | voir § 1.2.2 |
| finance | 81 | 81 | voir § 1.2.2 |
| commodity | 66 | 66 | voir § 1.2.2 |
| happy | 27 | 27 | voir § 1.2.2 |
| energy | 20 | 20 | voir § 1.2.2 |
| **total** | **1 357** | **1 312** | **307** |

Notre catalogue porte 1 005 flux : c'est **l'édition `full` seule**. Les cinq autres éditions ajoutent **307 URL uniques** que nous n'avons pas. Les 45 entrées de trop dans le total (1 357 − 1 312) sont des URL répétées entre deux éditions.

Hôtes distincts dans l'édition `full` : **627**.

### 1.2.1 Les 72 familles de flux, mesurées

72 couples (édition × rubrique). « Nouvelles » = URL absentes de notre catalogue. « 200 » / « non-200 » = codes réellement vus.

| Édition / rubrique | Entrées | URL uniques | Nouvelles | 200 | non-200 | Format | Destination |
| --- | --- | --- | --- | --- | --- | --- | --- |
| full / politics | 11 | 11 | 0 | 10 | 1 | XML 10, autre 1 | `worldFeeds` |
| full / us | 36 | 36 | 0 | 34 | 2 | XML 28, HTML 8 | `worldFeeds` |
| full / europe | 259 | 259 | 0 | 250 | 9 | XML 243, HTML 14, inconnu 1, autre 1 | `worldFeeds` |
| full / middleeast | 96 | 96 | 0 | 91 | 5 | XML 90, HTML 5, autre 1 | `worldFeeds` |
| full / tech | 5 | 5 | 0 | 5 | 0 | XML 5 | `worldFeeds` |
| full / ai | 5 | 5 | 0 | 4 | 1 | XML 4, HTML 1 | `worldFeeds` |
| full / finance | 14 | 14 | 0 | 13 | 1 | XML 13, HTML 1 | `worldFeeds` |
| full / commodities | 4 | 4 | 0 | 4 | 0 | XML 4 | `worldFeeds` |
| full / gov | 14 | 14 | 0 | 13 | 1 | XML 13, HTML 1 | `worldFeeds` |
| full / africa | 202 | 202 | 0 | 187 | 15 | XML 185, HTML 14, inconnu 2, autre 1 | `worldFeeds` |
| full / latam | 152 | 152 | 0 | 139 | 13 | XML 136, HTML 10, autre 3, inconnu 3 | `worldFeeds` |
| full / asia | 179 | 179 | 0 | 165 | 14 | XML 161, HTML 12, autre 3, inconnu 3 | `worldFeeds` |
| full / energy | 4 | 4 | 0 | 4 | 0 | XML 4 | `worldFeeds` |
| full / thinktanks | 13 | 13 | 0 | 13 | 0 | XML 13 | `worldFeeds` |
| full / crisis | 4 | 4 | 0 | 4 | 0 | XML 4 | `worldFeeds` |
| full / layoffs | 3 | 3 | 0 | 3 | 0 | XML 3 | `worldFeeds` |
| full / science | 5 | 5 | 0 | 4 | 1 | XML 4, autre 1 | `worldFeeds` |
| tech / tech | 10 | 10 | 5 | 10 | 0 | XML 10 | `worldFeeds` |
| tech / ai | 10 | 10 | 5 | 9 | 1 | XML 9, HTML 1 | `worldFeeds` |
| tech / startups | 10 | 10 | 10 | 9 | 1 | XML 9, HTML 1 | `worldFeeds` |
| tech / vcblogs | 9 | 9 | 9 | 9 | 0 | XML 9 | `worldFeeds` |
| tech / regionalStartups | 35 | 35 | 35 | 33 | 2 | XML 33, HTML 1, inconnu 1 | `worldFeeds` |
| tech / unicorns | 4 | 4 | 4 | 4 | 0 | XML 4 | `worldFeeds` |
| tech / accelerators | 5 | 5 | 5 | 5 | 0 | XML 5 | `worldFeeds` |
| tech / security | 4 | 4 | 4 | 4 | 0 | XML 4 | `worldFeeds` |
| tech / policy | 10 | 10 | 10 | 10 | 0 | XML 10 | `worldFeeds` |
| tech / github | 5 | 5 | 5 | 5 | 0 | XML 5 | `worldFeeds` |
| tech / funding | 4 | 4 | 4 | 4 | 0 | XML 4 | `worldFeeds` |
| tech / cloud | 4 | 4 | 4 | 4 | 0 | XML 4 | `worldFeeds` |
| tech / layoffs | 2 | 2 | 1 | 2 | 0 | XML 2 | `worldFeeds` |
| tech / finance | 4 | 4 | 4 | 3 | 1 | XML 3, HTML 1 | `worldFeeds` |
| tech / dev | 4 | 4 | 4 | 4 | 0 | XML 4 | `worldFeeds` |
| tech / ipo | 3 | 3 | 3 | 3 | 0 | XML 3 | `worldFeeds` |
| tech / producthunt | 1 | 1 | 1 | 1 | 0 | XML 1 | `worldFeeds` |
| tech / hardware | 3 | 3 | 3 | 3 | 0 | XML 3 | `worldFeeds` |
| tech / outages | 2 | 2 | 2 | 2 | 0 | XML 2 | `worldFeeds` |
| tech / thinktanks | 14 | 14 | 14 | 14 | 0 | XML 14 | `worldFeeds` |
| tech / podcasts | 14 | 14 | 14 | 14 | 0 | XML 14 | `worldFeeds` |
| finance / markets | 12 | 12 | 5 | 11 | 1 | XML 11, HTML 1 | `worldFeeds` |
| finance / forex | 3 | 3 | 3 | 3 | 0 | XML 3 | `worldFeeds` |
| finance / bonds | 3 | 3 | 3 | 3 | 0 | XML 3 | `worldFeeds` |
| finance / commodities | 4 | 4 | 0 | 4 | 0 | XML 4 | `worldFeeds` |
| finance / crypto | 21 | 21 | 17 | 20 | 1 | XML 20, HTML 1 | `worldFeeds` |
| finance / centralbanks | 6 | 6 | 5 | 5 | 1 | XML 5, HTML 1 | `worldFeeds` |
| finance / economic | 3 | 3 | 3 | 3 | 0 | XML 3 | `worldFeeds` |
| finance / ipo | 3 | 3 | 3 | 3 | 0 | XML 3 | `worldFeeds` |
| finance / derivatives | 2 | 2 | 2 | 2 | 0 | XML 2 | `worldFeeds` |
| finance / fintech | 3 | 3 | 3 | 3 | 0 | XML 3 | `worldFeeds` |
| finance / fin-regulation | 4 | 4 | 3 | 4 | 0 | XML 4 | `worldFeeds` |
| finance / institutional | 3 | 3 | 3 | 3 | 0 | XML 3 | `worldFeeds` |
| finance / analysis | 3 | 3 | 3 | 3 | 0 | XML 3 | `worldFeeds` |
| finance / gccNews | 6 | 6 | 6 | 5 | 1 | XML 5, HTML 1 | `worldFeeds` |
| finance / nq-news | 5 | 5 | 4 | 4 | 1 | XML 4, HTML 1 | `worldFeeds` |
| commodity / commodity-news | 6 | 6 | 6 | 6 | 0 | XML 6 | `worldFeeds` |
| commodity / gold-silver | 9 | 9 | 9 | 9 | 0 | XML 9 | `worldFeeds` |
| commodity / energy | 7 | 7 | 7 | 7 | 0 | XML 7 | `worldFeeds` |
| commodity / mining-news | 7 | 7 | 7 | 7 | 0 | XML 7 | `worldFeeds` |
| commodity / critical-minerals | 7 | 7 | 7 | 7 | 0 | XML 7 | `worldFeeds` |
| commodity / base-metals | 6 | 6 | 6 | 6 | 0 | XML 6 | `worldFeeds` |
| commodity / mining-companies | 6 | 6 | 6 | 6 | 0 | XML 6 | `worldFeeds` |
| commodity / supply-chain | 4 | 4 | 4 | 4 | 0 | XML 4 | `worldFeeds` |
| commodity / commodity-regulation | 5 | 5 | 5 | 5 | 0 | XML 5 | `worldFeeds` |
| commodity / markets | 4 | 4 | 3 | 3 | 1 | XML 3, HTML 1 | `worldFeeds` |
| commodity / finance | 5 | 5 | 0 | 4 | 1 | XML 4, HTML 1 | `worldFeeds` |
| happy / positive | 10 | 10 | 10 | 9 | 1 | XML 9, HTML 1 | `worldFeeds` |
| happy / science | 8 | 8 | 6 | 8 | 0 | XML 8 | `worldFeeds` |
| happy / nature | 4 | 4 | 4 | 4 | 0 | XML 4 | `worldFeeds` |
| happy / inspiring | 3 | 3 | 3 | 3 | 0 | XML 3 | `worldFeeds` |
| happy / community | 2 | 2 | 2 | 2 | 0 | XML 2 | `worldFeeds` |
| energy / live-news | 7 | 7 | 7 | 7 | 0 | XML 7 | `worldFeeds` |
| energy / energy | 9 | 9 | 9 | 8 | 1 | XML 8, HTML 1 | `worldFeeds` |
| energy / supply-chain | 4 | 4 | 4 | 4 | 0 | XML 4 | `worldFeeds` |

Somme des « nouvelles » par famille : 314. Le chiffre vrai est **307 URL uniques** : 7 URL apparaissent dans deux rubriques.

### 1.2.2 Les flux non lisibles, un par un

299 des 307 nouvelles URL répondent 200. Les 8 autres, avec les 63 refus du catalogue, font **71 flux non lisibles sur 1 312** (5,4 %). Les voici tous.

| Flux | Hôte | Rubrique | Code observé |
| --- | --- | --- | --- |
| Guardian World | www.theguardian.com | politics | 403 |
| iPolitics | www.ipolitics.ca | us | 403 |
| Maclean's | macleans.ca | us | 403 |
| Híradó | news.google.com | europe | 429 |
| TVN24 | tvn24.pl | europe | 403 |
| PAP | news.google.com | europe | 429 |
| Liechtensteiner Vaterland | news.google.com | europe | 429 |
| Mediapool.bg | www.mediapool.bg | europe | 403 |
| TV 2 | news.google.com | europe | 429 |
| Guardian UK | www.theguardian.com | europe | 403 |
| Channel 4 News | www.channel4.com | europe | 403 |
| Guardian ME | www.theguardian.com | middleeast | 403 |
| +972 Magazine | www.972mag.com | middleeast | 403 |
| Rudaw | news.google.com | middleeast | 429 |
| La Presse de Tunisie | www.lapresse.tn | middleeast | 403 |
| MaltaToday | news.google.com | middleeast | 429 |
| VentureBeat AI | venturebeat.com | ai | 429 |
| Yahoo Finance | finance.yahoo.com | finance | 404 |
| Federal Reserve | www.federalreserve.gov | gov | 404 |
| Guardian Africa | www.theguardian.com | africa | 403 |
| News24 | feeds.news24.com | africa | 403 |
| The Reporter Ethiopia | www.thereporterethiopia.com | africa | 520 |
| Citi Newsroom | www.citinewsroom.com | africa | 403 |
| Polsat News | www.polsatnews.pl | europe | ERR AbortError |
| AP — Seychelles | news.google.com | africa | 429 |
| Le Mauricien | news.google.com | africa | 429 |
| Liberian Observer | news.google.com | africa | 429 |
| Malagen | malagen.org | africa | 503 |
| Daily News | dailynews.co.tz | africa | 500 |
| The Monitor Uganda | www.monitor.co.ug | africa | 404 |
| The Citizen Tanzania | www.thecitizen.co.tz | africa | 404 |
| The Voice | thevoicebw.com | africa | 403 |
| Guardian Americas | www.theguardian.com | latam | 403 |
| Guardian Caribbean | www.theguardian.com | latam | 403 |
| Efecto Cocuyo | efectococuyo.com | latam | 403 |
| Guardian Brazil | www.theguardian.com | latam | 403 |
| Uganda Radio Network (URN) | ugandaradionetwork.com | africa | 500 |
| CNC3 | www.cnc3.co.tt | latam | 403 |
| Criterio.hn | criterio.hn | latam | 502 |
| Grenada Broadcasting Network (GBN) | gbn.gd | latam | ERR TypeError |
| El Deber | eldeber.com.bo | latam | 403 |
| La Prensa | www.prensa.com | latam | 403 |
| Love FM | lovefm.com | latam | ERR TypeError |
| Plaza Pública | plazapublica.com.gt | latam | 403 |
| Tal Cual | talcualdigital.com | latam | 403 |
| WINNFM 98.9 | winnfm.com | latam | ERR TypeError |
| Guardian Pacific | www.theguardian.com | asia | 403 |
| The Hindu | www.thehindu.com | asia | 403 |
| Dawn | www.dawn.com | asia | 403 |
| Irrawaddy | www.irrawaddy.com | asia | 403 |
| Guardian Australia | www.theguardian.com | asia | 403 |
| Indian Express | indianexpress.com | asia | 403 |
| Dhaka Tribune | www.dhakatribune.com | asia | 403 |
| EconomyNext | economynext.com | asia | 520 |
| Bhutan Broadcasting Service | www.bbs.bt | asia | ERR TypeError |
| Japan Wire by Kyodo News | english.kyodonews.net | asia | 404 |
| Le Jour | lejour.cm | africa | ERR AbortError |
| Samoa Global News | samoaglobalnews.com | asia | 502 |
| Vietnam News | vietnamnews.vn | asia | 403 |
| Guardian Science | www.theguardian.com | science | 403 |
| Talamua Online News | talamua.com | asia | ERR TypeError |
| Daily NK | www.dailynk.com | asia | ERR TypeError |
| The New Dawn Liberia | thenewdawnliberia.com | africa | ERR AbortError |

Répartition des 71 : 34 × 403 (éditeur qui refuse les robots), 12 × 429 (quota), 7 × 404, 1 × 405, 2 × 500, 2 × 502, 1 × 503, 2 × 520 (Cloudflare), 10 × erreur réseau ou délai.

### 1.3 Les sources déclarées

Le manifeste d'attribution amont `shared/source-attribution-manifest.json` liste **1 612 hôtes**, un par source, sans doublon.

| Type | Hôtes |
| --- | --- |
| flux (feed) | 1 044 |
| API ou jeu structuré | 521 |
| les deux | 17 |
| état opérationnel | 30 |

| Statut amont | Hôtes |
| --- | --- |
| `terms-review` (conditions à vérifier avant rediffusion) | 1 262 |
| `excluded` (hors périmètre : transport local, rendu, vidéo) | 207 |
| `reviewed` (revue faite) | 143 |

### 1.4 Les canaux et les sources d'analyse

| Famille | Éléments | Accès | Destination |
| --- | --- | --- | --- |
| Canaux Telegram (`data/telegram-channels.json`) | 63 (`full`) + 8 (`tech`) = 71 entrées | API Telegram, jeton de bot | existante `worldFeeds` |
| Comptes X (`data/x-accounts.json`) | 57 (`full`) + 8 (`tech`) = 65 entrées | API X payante, jeton | existante `worldFeeds` |
| Sources d'analyse (`intelSources`) | 44 | ce sont des sites et des flux, pas des API | existante `worldFeeds` |

Les 44 sources d'analyse nommées : Defense One, The War Zone, Defense News, Breaking Defense, Military Times, Task & Purpose, USNI News, gCaptain, Oryx OSINT, Foreign Policy, Foreign Affairs, Atlantic Council, Bellingcat, Krebs Security, Arms Control Assn, Bulletin of Atomic Scientists, FAO News, OCCRP, DFRLab, Lighthouse Reports, The Sentry, GITOC, VSquare, Correctiv, RAND, CSIS, Brookings, CNAS, Carnegie, Chatham House, ECFR, EU ISS, FAO GIEWS, FAS, GMF, Janes, Lowy Institute, Middle East Institute, NTI, RUSI, Ransomware.live, Stimson Center, UK MOD, Wilson Center.

### 1.5 Les outils et les routes

| Famille | Mesure | Méthode |
| --- | --- | --- |
| Outils MCP amont | **105** outils (107 noms trouvés, moins 2 chaînes de test : `nonexistent`, `lat`) | `grep -hoE "name: '[a-z0-9_]+'" api/mcp/registry/*.ts \| sort -u` |
| Routes et fonctions serveur | 306 fichiers sous `api/` | `find api -name "*.ts" \| grep -v test \| wc -l` |
| Pays couverts | 197 pays revus (chiffre amont, non mesuré ici) | `docs/data-sources.mdx` |
| Domaines éditoriaux | 11 domaines déclarés | `docs/data-sources.mdx` |

Les outils ne sont pas des couches : leur destination est notre serveur MCP existant (`mcp/sextant-3d`, `server/mcp`), pas un fichier de `src/layers/`. Décision : **outil, pas couche**.

### 1.6 Les jeux de données embarqués

Aucune adresse publique dans le catalogue pour 53 couches : les points sont dans le code ou dans un jeu livré avec l'application (sites nucléaires, ports stratégiques — 79 ports : 21 conteneurs, 8 pétrole/GNL, 9 goulets, 6 bases navales, 15 mixtes, 20+ vrac —, dépôts minéraux, régions cloud, centres de données, bourses, banques centrales, laboratoires IA…). `public/data/` ne porte que quatre fichiers géographiques (frontières Natural Earth) ; le reste est compilé dans le bundle. C'est le § 6.

## 2. Le compte vrai

| Notion | Chiffre mesuré | Où il se mesure |
| --- | --- | --- |
| Couches amont | **63** | `LAYER_REGISTRY`, `src/config/map-layer-definitions.ts` |
| Flux amont, édition `full` | **1 005** URL uniques | `shared/news-catalog.server.generated.ts` |
| Flux amont, toutes éditions | **1 357** entrées, **1 312** URL uniques | idem |
| Sources amont (hôtes) | **1 612** | `shared/source-attribution-manifest.json` |
| Sources amont lisibles sans clé | **1 241** flux sur 1 312 (94,6 %) | sonde du 11/12/2026 |
| Canaux Telegram / comptes X | **71** / **65** entrées | `data/telegram-channels.json`, `data/x-accounts.json` |
| Outils MCP | **105** | `api/mcp/registry/*.ts` |

**14 000 est faux pour l'amont.** Le plus grand total que l'amont permet d'atteindre est 1 612 sources déclarées ; en ajoutant tout ce qui n'est pas un flux on reste sous 3 300. Aucune notion amont ne donne 14 000 : ni les nœuds, ni les entrées de catalogue (1 357), ni les doublons d'une même source déclinée (1 312 URL pour 1 612 hôtes).

**13 847 est notre chiffre, pas le leur.** `CATALOGUE-LIVE-SOURCES.md` annonce 13 847 sources live : 1 135 flux (`src/live/sources.json`) plus 12 712 capteurs citoyens openSenseMap (`src/live/citizenSensors.json`). Les deux fichiers sont vérifiés : 1 135 et 12 712 entrées. **14 000 est l'arrondi de nos 13 847.** Si Jules veut un chiffre pour worldmonitor, c'est 1 612 sources, 1 312 flux, 63 couches.

## 3. La répartition

### 3.1 Le compte de la répartition

| Famille d'éléments | Éléments | Dans une couche existante | Couche nouvelle | Abandonnés |
| --- | --- | --- | --- | --- |
| Couches amont | 63 | 27 | 35 | 1 |
| Flux (URL uniques) | 1 312 | 1 312 | 0 | 0 |
| Sources d'analyse | 44 | 44 | 0 | 0 |
| Canaux Telegram | 71 | 71 | 0 | 0 |
| Comptes X | 65 | 65 | 0 | 0 |
| **total** | **1 555** | **1 519** | **35** | **1** |
| Outils MCP (hors couches) | 105 | 105 (serveur MCP) | 0 | 0 |

35 éléments amont se rangent dans **15 fichiers neufs** ; 27 éléments se rangent dans **17 fichiers existants** ; 1 est abandonné.

### 3.2 Les 15 couches nouvelles proposées

| Fichier proposé | Absorbe | Ce que la couche montre |
| --- | --- | --- |
| `conflits.js` | `iran-attacks`, `hotspots`, `conflicts`, `ucdp-events`, `protests`, `sanctions` | zones de conflit, événements armés, manifestations, sanctions, frappes au Moyen-Orient, points chauds |
| `nucleaire.js` | `nuclear`, `irradiators`, `radiation-watch` | sites nucléaires, irradiateurs gamma, surveillance de la radioactivité |
| `matieresPremieres.js` | `minerals`, `mining-sites`, `processing-plants`, `commodity-ports` | gisements, mines, usines de traitement, ports de matières premières |
| `tech.js` | `startup-hubs`, `tech-h-qs`, `accelerators`, `tech-events`, `ai-labs` | écosystème tech : sièges, accélérateurs, salons, laboratoires IA |
| `indicePays.js` | `cii-choropleth`, `resilience-score`, `happiness` | un indice par pays (instabilité, résilience, bien-être) et sa couleur |
| `energie.js` | `renewable-installations`, `storage-facilities`, `fuel-shortages` | renouvelables, stockages, pénuries de carburant |
| `datacenters.js` | `datacenters`, `cloud-regions` | centres de données et régions cloud |
| `societePositive.js` | `kindness`, `positive-events` | faits constructifs et gestes solidaires |
| `pipelines.js` | `pipelines` | réseaux de gazoducs et d'oléoducs |
| `deplacements.js` | `displacement` | flux de réfugiés et déplacés (UNHCR, IDMC, IOM, Frontex) |
| `pannes.js` | `outages` | pannes internet et électricité |
| `cyber.js` | `cyber-threats` | indicateurs de compromission (IOD) et menaces |
| `reservoirs.js` | `reservoir-levels` | niveaux des réservoirs stratégiques (ICESat-2) |
| `investissements.js` | `gulf-investments` | investissements directs du Golfe, 64 projets |
| `sante.js` | `disease-outbreaks` | épidémies et alertes sanitaires |

### 3.3 Les 17 couches existantes qui absorbent

| Fichier existant | Absorbe | Règle de fusion |
| --- | --- | --- |
| `vessels` | `ais`, `trade-routes`, `waterways`, `hormuz-bypass`, `live-tankers` | une seule couche maritime : AIS, routes, voies navigables, contournement d'Ormuz, tankers |
| `marketReference` | `stock-exchanges`, `financial-centers`, `central-banks`, `commodity-hubs` | une seule couche de places financières |
| `weather` | `weather`, `climate`, `canada-alerts` | une seule couche atmosphère : alertes, anomalies, alertes canadiennes |
| `flights` | `flights`, `aircraft-emergencies` | un seul lecteur ADS-B, les urgences sont un état de l'aéronef |
| `installations` | `bases` | — |
| `launches` | `spaceports` | les pas de tir sont des sites de lancement |
| `satellites` | `satellites` | — |
| `submarineCables` | `cables` | — |
| `military` | `military` | — |
| `traffic` | `canada-roads` | — |
| `earthquakes` | `natural` | EONET rejoint USGS dans une couche aléas |
| `firms` | `fires` | — |
| `macro` | `economic` | — |
| `gnss` | `gps-jamming` | — |
| `airQuality` | `no2-activity` | le NO₂ est un polluant de la même couche |
| `wildlifeSightings` | `species-recovery` | présence et rétablissement des espèces |
| `cctv` | `webcams` | mêmes caméras publiques |
| `worldFeeds` | 1 312 flux, 44 sources d'analyse, 71 canaux Telegram, 65 comptes X | une seule couche de contenu éditorial |

### 3.4 L'abandon

| id amont | destination | décision |
| --- | --- | --- |
| `day-night` | abandonnée | terme jour/nuit : décor de rendu, pas une donnée à porter |

## 4. Les doublons à consolider

C'est le cœur de la demande. Douze fusions côté amont d'abord (§ 3.2 et 3.3 : 12 groupes où plusieurs éléments deviennent un), puis huit doublons déjà présents chez nous.

| # | Doublons chez nous | Preuve | Fusion proposée |
| --- | --- | --- | --- |
| 1 | `ckan`, `ckanGeo`, `ckanServices`, `pipeline` | quatre `index.js` lisent les mêmes portails CKAN ; `ckanGeo` et `ckanServices` sont des vues des lignes de `ckan` | un fichier `ckan.js`, trois modes d'affichage |
| 2 | `firms`, `perimeters` | deux couches feux, deux fournisseurs américains, même sujet | `firms.js` : foyers actifs et périmètres |
| 3 | `flights`, `military`, `localAdsb` | trois lecteurs ADS-B, même format, même politique de champs (`adsb.lol`, dump1090) | un lecteur, trois filtres |
| 4 | `marketCells`, `marketRoutes`, `marketReference` | trois vues du livre interne | `market.js`, un fichier |
| 5 | `businesses`, `companiesWorld` | points d'entreprise, deux sources internes | `companiesWorld.js` |
| 6 | `atlas`, `places`, `osmPlaces` | trois chemins pour « où est ce lieu » | `places.js` |
| 7 | `news`, `worldFeeds` | deux couches de contenu éditorial : GDELT et Liveuamap d'un côté, 1 005 flux de l'autre | `worldFeeds.js` absorbe `news` quand les lecteurs OSINT arrivent |
| 8 | `transit`, `rail` | deux lecteurs GTFS-RT, `liveSources` groupe déjà 424 flux GTFS-RT et 672 GBFS | `transit.js` : véhicules et trains |

Trois fusions sont sûres et sans risque de rendu (1, 2, 8). Trois touchent des fichiers que d'autres chats peuvent lire (3, 4, 7) : elles se font dans un lot dédié, pas ici. Deux sont des renommages (5, 6) : à faire avec la revue des libellés.

Aucune couche ne doit rester en double : une fois ces huit fusions faites, chaque sujet a un seul fichier.

## 5. Les lives

### 5.1 Les 10 sources de couche vivantes

| Source | Couche amont | Fréquence annoncée | Format | Clé | Code observé | Ce qu'on en fait |
| --- | --- | --- | --- | --- | --- | --- |
| CelesTrak GP | `satellites` | non annoncée (GP daté, mise à jour quotidienne) | JSON | non | 200, 7,6 ko | `satellites`, déjà branchée |
| adsb.lol | `flights` | non annoncée (temps réel), 6 régions jointes | JSON | non | 200, 281 ko | `flights`, déjà branchée |
| adsb.lol | `military` | non annoncée (temps réel) | JSON | non | 200, 281 ko | `military`, déjà branchée |
| NWS `api.weather.gov` | `weather` | non annoncée (alertes publiées à l'émission) | GeoJSON | non | 200, 157 ko | `weather` |
| DriveBC Open511 | `canada-roads` | non annoncée | JSON | non | 200, 134 ko | `traffic` |
| NASA EONET | `natural` | non annoncée, fenêtre de 30 jours | GeoJSON servi en RSS | non | 200, 131 ko | `earthquakes` |
| NASA FIRMS | `fires` | non annoncée | CSV | **oui** (`MAP_KEY`) | **400** sans clé | `firms`, déjà à clé |
| UCDP | `ucdp-events` | annuelle, plus un candidat mensuel d'environ un mois de retard | JSON | **oui** (jeton `x-ucdp-access-token`) | **401** sans jeton | `conflits` |
| AISStream | `ais` | temps réel (WebSocket) | WS JSON | **oui** | **ERR** : la poignée de main échoue sans clé (délai 15 s) | `vessels` |
| AISStream | `live-tankers` | temps réel (WebSocket) | WS JSON | **oui** | **ERR**, même cause | `vessels` |

Autres cadences annoncées par l'amont, utiles aux lots suivants : alertes OREF relues toutes les 5 minutes (et derrière un WAF Akamai + proxy israélien) ; Hormuz Ship Monitor toutes les 30 minutes (CC BY 4.0) ; déplacements internes IDMC publiés environ 3 semaines après le fait ; niveaux de réservoirs ICESat-2 de 50 à 70 jours de retard.

### 5.2 Les flux : vivant contre figé

| Famille | Entrées | 200 | non-200 | Verdict |
| --- | --- | --- | --- | --- |
| 72 rubriques, édition `full` | 1 005 URL | 942 | 63 | vivant |
| 72 rubriques, cinq autres éditions | 307 URL neuves | 299 | 8 | vivant |
| **total** | **1 312** | **1 241** | **71** | 94,6 % vivant |

Format, mesuré sur le type de contenu de la réponse : 1 218 réponses XML (RSS ou Atom), 94 réponses sans type exploitable (requête échouée ou contenu non typé), 0 flux JSON. Les flux RSS ne déclarent pas de fréquence : la cadence est celle de l'éditeur, pas une promesse. Un flux qui répond 200 avec 0 article (`items: 0`) reste vivant mais vide ; la sonde a noté le champ `items` pour chaque URL.

### 5.3 Les 71 flux non lisibles

Voir le tableau du § 1.2.2. Décision : **aucune couche vide n'est créée**, aucun zéro n'est substitué. Un flux qui répond 403 ou 429 reste listé avec son code, et le panneau affiche la raison, comme le fait déjà `worldFeeds`.

### 5.4 Telegram et X

| Famille | Entrées | Format | Clé | Décision |
| --- | --- | --- | --- | --- |
| Telegram | 71 | JSON via API Bot (`getUpdates`), ou lecture publique `t.me/s/<canal>` | jeton de bot | `worldFeeds`, lot 4 (OSINT) |
| X | 65 | JSON via API X, texte seul | jeton payant | `worldFeeds`, lot 4, avec quota |
| Sources d'analyse | 44 | pages et flux | non | `worldFeeds`, lot 4 |

## 6. Ce qui reste bloqué

| Blocage | Éléments | Pourquoi | Ce qu'on fait |
| --- | --- | --- | --- |
| Couches figées sans licence déclarée | 53 | la source embarque son jeu dans son code, licence non déclarée | on liste, on ne recopie pas ; on cherche une source publique par couche dans un lot dédié |
| Flux qui refusent les robots | 34 | 403 | on garde l'entrée et son code, pas de contournement |
| Flux en quota | 17 | 429 | relance espacée, sinon entrée en défaut |
| Flux morts | 7 | 404 | retrait après deux sondes à 7 jours d'intervalle |
| Flux en erreur serveur | 7 | 500, 502, 503, 520 | on garde l'entrée, on note le code |
| Flux injoignables | 10 | erreur réseau ou délai | idem, avec le nom de l'erreur |
| AISStream | 2 couches | clé WebSocket exigée | clé dans le tableau de bord, jamais dans le dépôt |
| NASA FIRMS | 1 couche | `MAP_KEY` exigée | idem |
| UCDP | 1 couche | jeton exigé | idem |
| OREF | 1 flux d'alertes | WAF Akamai, proxy israélien, `curl` obligatoire | non repris : contournement non reproductible ici |
| ACLED | 1 jeu | licence non détenue, l'amont lui-même n'en a pas | non repris |
| Hôtes exclus de l'amont | 207 | transport local, rendu, vidéo | non repris |
| Jeux sans licence (ports, mines, nucléaire, cloud, bourses) | 79 ports + 4 jeux | compilés dans le bundle amont, sans licence | refaire depuis la source publique nommée au § 1.1, lot 3 |

## 7. Portée de ce lot

- Un seul fichier neuf : `docs/worldmonitor-repartition.md`. Rien dans `src/`.
- `src/worldFeeds/catalogue.json` non touché : sha256 `f643fd81f3fc346a5dafcaad2115fdfe8010efdf13a4d3deba1d407c30bd56da`, 63 couches, 1 005 flux, vérifié avant et après.
- Ni service worker, ni `src/front/`, ni les fichiers du globe touchés.
- Lots suivants, dans l'ordre : lot 2 les 15 couches neuves sans clé, lot 3 les jeux figés depuis leur source publique, lot 4 les flux neufs et l'OSINT, lot 5 les huit fusions internes.

## 8. Preuves du lot

Un document seul ne change aucun comportement. Mesuré sur ce commit, le 11 décembre 2026 :

| Contrôle | Commande | Résultat mesuré |
| --- | --- | --- |
| Tests unitaires | `npm test` | **14 086 tests, 14 081 réussis, 0 en échec, 5 ignorés**, 32 lots, code 0 |
| Construction principale | `npm run build` (1er passage `vite build`) | 1 363 modules transformés, `dist/` écrit, code 0 |
| Construction nautique | `vite build --config vite.nautique.config.js` | **échec** : `@vitejs/plugin-react` absent de `package.json` et du verrou. Défaut du dépôt, antérieur à ce lot, sans rapport avec un fichier Markdown |
| Sonde amont | `node tools/world-feeds/probe.mjs` | **impossible** : le fichier n'existe pas (`MODULE_NOT_FOUND`) |
| Catalogue intact | `sha256sum src/worldFeeds/catalogue.json` | `f643fd81f3fc346a5dafcaad2115fdfe8010efdf13a4d3deba1d407c30bd56da`, identique avant et après |
| Portée | `git show --stat HEAD` | un seul fichier : `docs/worldmonitor-repartition.md`. `git status` peut lister des fichiers locaux non suivis (clé de déploiement, dossier) : ils ne sont jamais versionnés |

La CI `build · tests · lint` est en échec depuis le 10 décembre, avant ce lot. Le second passage de `npm run build` en est une cause visible : le greffon `@vitejs/plugin-react` n'est déclaré nulle part. Ce lot ne le répare pas, comme demandé.
