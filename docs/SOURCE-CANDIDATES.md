# Sources candidates pour les autres couches

Les six agents de recherche du 2026-11-12 ont balayé, au-delà des annuaires
d’entreprises, les données qui pourraient rejoindre la carte. Ce document est un
**catalogue de candidats**, pas une liste de promesses : chaque ligne dit ce que
la source permet, comment y accéder, sous quelle licence, et si elle est déjà
branchée.

Règle de tri : une source sans licence compatible avec un usage commercial n’est
pas intégrée, même si elle est techniquement accessible. Une source non
commerciale peut alimenter une démonstration locale, jamais un produit payant.

## Risque, sanctions et propriété

| Source                       | Accès                   | Licence                                    | Verdict                                                                               |
| ---------------------------- | ----------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------- |
| OpenSanctions (bulk + API)   | CSV/JSON, API avec clé  | CC BY-NC 4.0 ; licence commerciale payante | **Candidat sérieux**, mais uniquement avec licence payante pour un produit commercial |
| OFAC SDN / consolidated      | XML/CSV, deltas         | domaine public US                          | **Prêt** pour un calque sanctions, aucune clé                                         |
| EU Financial Sanctions Files | CSV/XML + RSS           | réutilisation UE avec attribution          | **Prêt** pour l’UE                                                                    |
| UK PSC snapshot              | JSON quotidien, 33 ZIP  | OGL v3.0                                   | **Prêt**, meilleur calque de bénéficiaires effectifs gratuit                          |
| OpenOwnership / BODS         | bulk CSV/SQLite/Parquet | ODC-BY 1.0                                 | **Prêt** pour UK/DK/SK/LV, pas mondial                                                |
| ICIJ Offshore Leaks          | CSV/Neo4j               | ODbL + CC BY-SA                            | **Prêt** en snapshot statique, citer ICIJ                                             |
| OCCRP Aleph                  | API publique            | pas de licence commerciale                 | **Recherche uniquement**, pas de calque commercial                                    |

## Argent public

| Source                           | Accès               | Licence           | Verdict                           |
| -------------------------------- | ------------------- | ----------------- | --------------------------------- |
| TED — appels d’offres UE         | API + XML quotidien | réutilisation UE  | **Prêt**, géographie NUTS         |
| USAspending                      | API v2 + bulk       | domaine public US | **Prêt**, contrats et subventions |
| Contracts Finder / Find a Tender | OCDS API + CSV      | OGL v3.0          | **Prêt** pour le Royaume-Uni      |
| Open Contracting Registry        | bulk JSON/CSV       | par jeu           | **Prêt** pour harmoniser          |
| EU Financial Transparency System | bulk                | réutilisation UE  | **Prêt** pour subventions         |
| EU State Aid Transparency        | recherche web       | conditions UE     | À vérifier avant calque           |

## Propriété intellectuelle et finance

| Source                        | Accès           | Licence                 | Verdict                         |
| ----------------------------- | --------------- | ----------------------- | ------------------------------- |
| EPO OPS                       | API avec clé    | conditions EPO          | Clé d’organisation à ouvrir     |
| USPTO PatentsView / Open Data | API + bulk      | domaine public US       | **Prêt**                        |
| EUIPO eSearch                 | web ; API OAuth | conditions EUIPO        | API sur demande                 |
| SEC EDGAR submissions / XBRL  | ZIP + API       | domaine public US       | **Déjà dans le catalogue bulk** |
| GDELT                         | API + BigQuery  | ouvert avec attribution | **Prêt** pour le calque news    |

## Mobilité et observation

| Source                   | Accès                 | Licence                                                 | Verdict                                                           |
| ------------------------ | --------------------- | ------------------------------------------------------- | ----------------------------------------------------------------- |
| CelesTrak GP (OMM)       | JSON/CSV              | usage libre, limites strictes                           | **Déjà branché** via les calques satellites                       |
| NOAA MarineCadastre AIS  | bulk annuel           | domaine public US                                       | **Prêt** en historique, pas de live mondial                       |
| OpenSky                  | API                   | **non commercial sans accord**                          | Déjà utilisé en démonstration ; licence à clarifier avant produit |
| ADS-B Exchange           | API avec clé          | non commercial sans accord                              | Pas de collecte sans contrat                                      |
| GTFS / GTFS-RT           | par agence            | variable                                                | Déjà branché via les flux transport                               |
| 511 / DOT cameras        | API avec clé gratuite | variable                                                | Candidats par État, pas de flux mondial                           |
| Ontario traffic cameras  | KML public            | OGL Ontario                                             | **Prêt** pour l’Ontario                                           |
| Open-Meteo               | API                   | gratuit non commercial ; clé payante pour le commercial | Calque météo existant à vérifier selon l’usage                    |
| NOAA NWS / MRMS / NEXRAD | API + S3              | domaine public US                                       | **Prêt** pour les États-Unis                                      |
| NASA FIRMS               | API avec clé gratuite | open data NASA                                          | **Déjà branché** (clé existante)                                  |
| USGS earthquakes         | GeoJSON               | domaine public                                          | **Déjà branché**                                                  |
| NDBC buoys               | texte temps réel      | domaine public                                          | **Prêt** pour l’océan                                             |
| Copernicus Marine        | API après inscription | licence Copernicus                                      | Clé gratuite à ouvrir                                             |
| OpenAQ                   | API avec clé          | licence par station, filtre `commercialUseAllowed`      | **Prêt** avec filtre                                              |
| ENTSO-E                  | API avec jeton        | conditions Transparency Platform                        | Clé gratuite à ouvrir                                             |
| RIPEstat / RIS           | API + MRT             | conditions RIPE                                         | **Prêt** pour l’Internet                                          |

## Imagerie et lieux

| Source                   | Accès                  | Licence                              | Verdict                                      |
| ------------------------ | ---------------------- | ------------------------------------ | -------------------------------------------- |
| Overture Buildings       | S3 anonyme             | ODbL                                 | **Prêt**, attention au partage à l’identique |
| Overture Places          | S3 anonyme             | CDLA Permissive 2.0                  | **Prêt**, très permissif                     |
| OpenStreetMap / Overpass | API                    | ODbL                                 | **Déjà branché**                             |
| Mapillary                | API avec jeton gratuit | CC BY-SA + conditions                | Déjà branché via Street Level                |
| Panoramax                | API                    | ouverte                              | Déjà branché                                 |
| Google Street View       | API payante            | conditions Google                    | Uniquement clé payante, jamais de scraping   |
| WorldPop                 | GeoTIFF                | généralement CC BY 4.0               | **Prêt** après vérification par jeu          |
| Radio Browser            | API                    | logiciel libre, métadonnées variable | **Déjà branché**                             |

## Ce que les agents n’ont pas trouvé

- Un flux **AIS mondial live** gratuit et commercialement réutilisable : il
  n’existe pas. Les offres gratuites sont historiques (NOAA) ou contractuelles.
- Un flux **ADS-B mondial** gratuit pour un produit commercial : OpenSky et
  ADS-B Exchange réservent le live commercial à un accord.
- Un **trafic routier mondial** keyless : TomTom/HERE sont payants ; les API
  d’États sont locales et à clé.
- Un **registre mondial de bénéficiaires effectifs** : l’UE a restreint l’accès
  public depuis l’arrêt CJUE de 2022 ; le Royaume-Uni reste l’exception ouverte.
- Un **bulk gratuit** pour l’Italie, Hong Kong, la Suisse, la Californie et
  l’Inde : les produits existent, mais payants ou sous contrat.

## Comment une source entre dans la carte

1. Une fiche dans le catalogue (URL, licence, accès, champs, date de sonde).
2. Une sonde qui prouve le statut, pas une capture d’écran.
3. Un connecteur qui garde la provenance et la licence par enregistrement.
4. Une couche qui lit le connecteur, sans réimplémenter la source.
5. Un test qui vérifie l’échec propre : une source tombée ne casse pas la carte.
