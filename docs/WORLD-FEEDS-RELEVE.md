# Relevé mesuré du catalogue worldmonitor

Une requête réelle par adresse, sans clé, depuis l'environnement ATLAS, le 2026-12-11.
La colonne « relevé » est le code HTTP écrit dans `src/worldFeeds/measurements.json`.
La colonne « mesure » est la réponse obtenue en rejouant le relevé par la route de
production. Les octets sont ceux du corps décompressé. « - » veut dire : aucune
adresse publique à joindre.

Rejouer :

```bash
node tools/world-feeds/probe.mjs            # les 63 couches
node tools/world-feeds/probe.mjs gps-jamming natural
```

Code de sortie 1 si une couche `live` ne repond plus.

| couche | etat | releve | mesure | octets | lecture |
| --- | --- | --- | --- | --- | --- |
| `iran-attacks` | unavailable | - | - | - | Aucun flux public : la source produit cet evenement elle-meme (relais Telegram + GDELT), et sa graine a ete retiree du depot amont. |
| `hotspots` | unavailable | - | - | - | Jeu de donnees embarque dans la source (liste curee), aucun flux public. |
| `conflicts` | unavailable | - | - | - | Jeu de donnees embarque dans la source (zones de conflit curees), aucun flux public. |
| `bases` | unavailable | - | - | - | Jeu de donnees embarque dans la source (table des bases), aucun flux public. |
| `nuclear` | unavailable | - | - | - | Jeu de donnees embarque dans la source (sites nucleaires), aucun flux public. |
| `irradiators` | unavailable | - | - | - | Jeu de donnees embarque dans la source (extrait AIEA DIIF), aucun flux public. |
| `radiation-watch` | live | 200 | 200 | 8209 | 25 mesures · 25 points |
| `spaceports` | unavailable | - | - | - | Jeu de donnees embarque dans la source (table des cosmodromes), aucun flux public. |
| `satellites` | live | 200 | 200 | 7603 | 18 objets · 0 points |
| `cables` | unavailable | - | - | - | Jeu de donnees embarque dans la source (traces de cables), aucun flux public. |
| `pipelines` | unavailable | - | - | - | Jeu de donnees embarque dans la source (table des oleoducs), import GEM hors ligne, aucune API sans cle. |
| `datacenters` | unavailable | - | - | - | Jeu de donnees embarque dans la source (table des centres de donnees), aucun flux public. |
| `military` | live | 200 | 200 | 323227 | 28 aeronefs · 28 points |
| `aircraft-emergencies` | live | 200 | 200 | 101 | 0 aeronefs · 0 points |
| `ais` | key | 400 | - | - | Cle AISStream requise (WebSocket) : la source refuse la connexion sans abonnement. |
| `trade-routes` | unavailable | - | - | - | Jeu de donnees embarque dans la source (registre de detroits), aucun flux public. |
| `flights` | live | 200 | 429 | 20 | 1453 aeronefs · 1453 points |
| `protests` | key | 403 | 403 | 53 | Jeton ACLED requis : api.acleddata.com repond 403 sans jeton. |
| `ucdp-events` | key | 401 | 401 | 65 | Jeton UCDP requis : l'API repond 401 sans en-tete x-ucdp-access-token. |
| `displacement` | unavailable | 200 | 200 | 885 | La source repond 200 mais pagine 69 pages sans total : aucun chiffre borne sans cle. |
| `climate` | unavailable | - | - | - | La couche lit un cache seme par la source (Open-Meteo) ; aucun jeu d'anomalies public sans cle. |
| `weather` | live | 200 | 200 | 191229 | 7 alertes · 7 points |
| `canada-roads` | live | 200 | 200 | 129426 | 50 evenements · 50 points |
| `canada-alerts` | live | 200 | 200 | 45067 | 20 alertes · 20 points |
| `outages` | key | 400 | 400 | 141 | Jeton Cloudflare Radar requis : l'API repond 400 sans en-tete d'authentification (code 9106). |
| `cyber-threats` | key | 401 | 401 | 25 | Cle abuse.ch requise : urlhaus-api.abuse.ch repond 401 sans Auth-Key. |
| `natural` | live | 200 | 200 | 131308 | 41 evenements · 41 points |
| `fires` | key | 400 | 400 | 16 | Cle MAP_KEY FIRMS requise : la source repond 400 "Invalid MAP_KEY". |
| `waterways` | unavailable | - | - | - | Jeu de donnees embarque dans la source (detroits strategiques), aucun flux public. |
| `economic` | unavailable | - | - | - | Jeu de donnees embarque dans la source (centres economiques), aucun flux public. |
| `minerals` | unavailable | - | - | - | Jeu de donnees embarque dans la source (mineraux critiques), aucun flux public. |
| `gps-jamming` | live | 200 | 200 | 60940 | 3275 cellules · 0 points |
| `cii-choropleth` | unavailable | - | - | - | Indice calcule par la source elle-meme ; aucun flux public. |
| `resilience-score` | key | - | - | - | Cle de l'editeur requise : l'indice est lu avec WORLDMONITOR_API_KEY depuis api.worldmonitor.app. |
| `day-night` | unavailable | - | - | - | Aucune source : le terminateur nuit/jour se calcule a l'horloge, il n'y a rien a lire. |
| `sanctions` | unavailable | 200 | 200 | 129168 | 826  La source repond 200 avec 129 168 826 octets : au-dela du plafond de 8 Mo, la lecture est refusee plutot que tronquee. |
| `no2-activity` | key | 401 | 405 | 39 | Identifiants Copernicus requis : le jeton repond 401 invalid_client. |
| `reservoir-levels` | unavailable | - | - | - | Les niveaux passent par un POST SlideRule par reservoir ; aucun flux de niveaux a lire. |
| `startup-hubs` | unavailable | - | - | - | Jeu de donnees embarque dans la source (hubs de startups), aucun flux public. |
| `tech-h-qs` | unavailable | - | - | - | Jeu de donnees embarque dans la source (sieges tech), aucun flux public. |
| `accelerators` | unavailable | - | - | - | Jeu de donnees embarque dans la source (accelerateurs), aucun flux public. |
| `cloud-regions` | unavailable | - | - | - | Jeu de donnees embarque dans la source (regions cloud), aucun flux public. |
| `tech-events` | unavailable | - | - | - | Jeu de donnees embarque dans la source (agenda tech), aucun flux public. |
| `ai-labs` | unavailable | - | - | - | Jeu de donnees embarque dans la source (laboratoires d'IA), aucun flux public. |
| `stock-exchanges` | unavailable | - | - | - | Jeu de donnees embarque dans la source (places boursieres), aucun flux public. |
| `financial-centers` | unavailable | - | - | - | Jeu de donnees embarque dans la source (centres financiers), aucun flux public. |
| `central-banks` | unavailable | - | - | - | Jeu de donnees embarque dans la source (banques centrales), aucun flux public. |
| `commodity-hubs` | unavailable | - | - | - | Jeu de donnees embarque dans la source (hubs de matieres premieres), aucun flux public. |
| `gulf-investments` | unavailable | - | - | - | Jeu de donnees embarque dans la source (investissements du Golfe), aucun flux public. |
| `positive-events` | unavailable | - | - | - | La source sert une charge semee dans son propre stockage ; aucun flux public. |
| `kindness` | unavailable | - | - | - | Liste derivee de titres d'actualite curees par la source ; aucun flux public. |
| `happiness` | unavailable | - | - | - | Jeu de donnees embarque dans la source (World Happiness Report 2025), aucun flux public. |
| `species-recovery` | unavailable | - | - | - | Jeu de donnees cure embarque dans la source, aucun flux public. |
| `renewable-installations` | live | 200 | 200 | 119733 | 85   24794 centrales · 2000 points |
| `mining-sites` | unavailable | - | - | - | Jeu de donnees embarque dans la source (sites miniers), aucun flux public. |
| `processing-plants` | unavailable | - | - | - | Jeu de donnees embarque dans la source (usines de transformation), aucun flux public. |
| `commodity-ports` | unavailable | - | - | - | Jeu de donnees embarque dans la source (ports de matieres premieres), aucun flux public. |
| `webcams` | key | 403 | 403 | 96 | Cle Windy requise : api.windy.com repond 403 sans en-tete x-windy-api-key. |
| `disease-outbreaks` | live | 200 | 200 | 197 | 3211 avis · 0 points |
| `storage-facilities` | unavailable | - | - | - | Registre seme cote source ; le stockage europeen (GIE AGSI) demande une cle. |
| `fuel-shortages` | unavailable | - | - | - | Jeu de donnees embarque dans la source (penuries de carburant), aucun flux public. |
| `live-tankers` | key | 400 | - | - | Cle AISStream requise (WebSocket) : la source refuse la connexion sans abonnement. |
| `hormuz-bypass` | unavailable | 200 | 200 | 69792 | La source ne publie qu'une page HTML (200, 69 793 o), aucun JSON a lire. |
