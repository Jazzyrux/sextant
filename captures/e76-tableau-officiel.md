# Étape 76 — sources officielles branchées et découverte hors France (prod 2026-12-24)

Site : `https://sextant-application-wgbp6l.freebuff.site` (siteId `3f9c2b14-7d6e-4a58-9c31-8b2f5d607a19`).
Prod unique : `atlas-etape76-prod-20261224a`, `published: true`, `deployed_at 2026-12-24T08:57:50.274Z`.
Assets : `20261224j` (étape 75 : `20261224i`, tête `0058dad4`). Base inchangée hors dépôt `Jazzyrux/idle-city`.

## 0. Ce qui change par rapport à l'étape 75 (build `20261224i` → `20261224j`)

- **Urbanisme** : presse datée seule → **PLU/GPU** (API Carto IGN, déjà dans le dossier) + **QPV 2024** (3 à Sedan, 9 à Lyon) avec polygones WGS84 posés sur la carte.
- **Chantiers** : presse seule → **OSM Overpass** (tags `construction`, gare la plus proche, durée/emprise « non publiées ») + **SNCF SIRI Lite / GTFS-RT Service Alerts** (0 alerte Sedan, 3 alertes Lyon).
- **Politique** : « non trouvé » → **RNE** (composition, parité, âge moyen, maire et date de mandat). Nuance politique et résultats par bureau toujours non lus, dits comme tels.
- **Eau** : hauteur Hub’Eau seule → **+ seuils de crue HydroPortail** datés (Sedan 557 cm activé 2014-06-18 ; Lyon 1 690 000 mm activé 2023-11-22, seuils antérieurs désactivés). Explore2 toujours bloqué.
- **Projections** : prolongement PMUN 5 ans seul → **Omphale 2026 scénario central** (département) + **PIB régional Eurostat 2023** (NUTS 2). Trafic et génie civil toujours sans flux local ouvert.
- **Saisonnalité** : normales mensuelles 1991-2020 déjà là, chargées depuis le référentiel officiel (1 sous-requête en moins) ; série mensuelle communale Sitadel2 explicitement bloquée.
- **Hors France** : Sydney et Barcelone trouvent seuls le pays, la région, la langue, Wikipédia locale, le catalogue Socrata, OSM, Open-Meteo et la presse locale ; aucun connecteur français n'est appliqué, aucune liste de pays en dur.

## 1. Appels réels en prod (2026-12-24, `POST /api/ai/contexte-decisif`)

| Lieu | HTTP | Temps contexte | Sous-requêtes | 50 000 tirages | Sources appelées (comptes prod) |
|---|---:|---:|---:|---|---|
| Sedan (08409) | 200 | 4 422 ms | **10 / 10** | oui (somme histogramme 50 000) | officiel-08 1, Open-Meteo 1, IRIS 02 1, Vigicrues 1, Hub’Eau stations 1, Hub’Eau obs. 1, HydroPortail seuils 1, Overpass principal 1 (**HTTP 521**), Overpass repli 1, SIRI 1 |
| Lyon (69123) | 200 | 3 493 ms | **10 / 10** | oui | même décomposition (officiel-69, IRIS 20) ; Overpass principal 521 puis repli |
| Sydney | 200 | 2 368 ms | **10 / 10** | oui | Open-Meteo 1, Overpass principal 2 (521), repli 2, Nominatim 1, Wikipédia 1, Socrata US 1, Socrata EU 1, Bing RSS 1 |
| Barcelone | 200 | 1 921 ms | **10 / 10** | oui | même décomposition ; Socrata EU retient 7 jeux sur 10 |

Le repli Overpass (HTTP 521 sur le principal en prod) est **compté** dans le plafond : le total reste exactement 10 / 10, sans dépassement ni `[BUDGET]`. Comptes par source et par agent dans `contexte.comptes`. Les normales viennent du fichier officiel (plus d'appel Open-Meteo Climate au moment de la demande).

## 2. Chaque dimension — source officielle, valeur, date, URL (Sedan et Lyon)

Valeurs et dates telles que renvoyées par la prod le **2026-12-24**. Sauf mention, la date de test de la source est le 2026-12-24.

| Dimension | Sedan (08) | Lyon (69) | Avant (étape 75) → après (étape 76) |
|---|---|---|---|
| **Urbanisme — PLU/GPU** | Zone **Ub (U)**, zone urbaine ; API Carto GPU (IGN) ; date dossier 2026-11-21 ; `https://apicarto.ign.fr/api/gpu/zone-urba` | Zone **Ua (U)**, zone urbaine ; API Carto GPU (IGN) ; 2026-11-21 ; même URL | PLU absent de la réponse contexte → lu et affiché |
| **Urbanisme — QPV 2024** | **3 QPV** : Torcy Cités, Torcy Centre, Le Lac - Centre Ancien ; data.gouv.fr (géométrie WGS84, 1 584 QPV au national) ; lu 2026-12-24 ; `https://www.data.gouv.fr/datasets/quartiers-prioritaires-de-la-politique-de-la-ville-qpv/` | **9 QPV** : Soeurs Janin, Cités Sociales Gerland, Moulin A Vent, Mermoz, Duchère, Gorge de Loup - La Vallonière, Le Vergoin, Moncey… ; même source/URL | Presse seule → polygones officiels sur la carte (`ctx-qpv`, 3 contours Sedan / 9 Lyon) |
| **Chantiers — OSM travaux** | 3 chantiers `construction=industrial` à 5,1 km ; durée/emprise **non publiées** ; Overpass ; `https://www.openstreetmap.org/way/1246088511` (autres : `…512`, `…514`) ; gare **Sedan** à 1,1 km (`https://www.openstreetmap.org/node/1873535542`), 2 gares < 15 km | **0 chantier** dans 6 km ; Overpass ; `https://overpass.openstreetmap.fr/api/interpreter` ; gare **Bellecour** à 0,2 km (5 gares < 15 km) ; `https://www.openstreetmap.org/node/5365148732` | Presse seule → OSM + gare |
| **Chantiers — SIRI/GTFS-RT** | **0 alerte** locale sur **458 alertes** actives nationales ; 2026-12-24 ; SNCF Open Data, proxy transport.data.gouv.fr ; `https://proxy.transport.data.gouv.fr/resource/sncf-siri-lite-situation-exchange` | **3 alertes** : Lyon-Annecy / Valence-Annecy 07:55→10:46 ; Lyon Perrache 08:05→11:26 ; Paris Gare de Lyon 09:04→12:21 (gravité slight) ; même source/URL | Pas de GTFS-RT → alertes temps réel lues ; horaires statiques non lus |
| **Météo** | Open-Meteo Forecast : **7,6 °C, 0 mm**, max/min 11,6 / -0,3 °C, pluie 3,6 mm sur 5 j ; 2026-12-24 ; normales dép. 08 (Charleville-Mézières) déc. **3,6 °C**, annuelle **10,4 °C** (MRI_AGCM3_2_S, 1991-2020, lu 2026-12-15) ; vigilance **bloquée** (voir §5) | Open-Meteo Forecast : **5,1 °C, 0 mm**, max/min 10,6 / 2,4 °C, pluie 0,7 mm sur 5 j ; 2026-12-24 ; normales dép. 69 (Lyon) déc. **4,4 °C**, annuelle **12,2 °C** ; vigilance **bloquée** | Prévision + normales conservées ; vigilance officielle toujours fermée, raison écrite |
| **Politique — RNE** | **33 conseillers**, **51,5 % de femmes**, âge moyen **57,2 ans**, maire **Didier HERBILLON** (mandat depuis **2026-03-15**) ; RNE Ministère de l’Intérieur, data.gouv, mise à jour **2026-12-16** (506 665 conseillers, 34 699 maires) ; `https://www.data.gouv.fr/datasets/repertoire-national-des-elus-1/` | **73 conseillers**, **49,3 % de femmes**, âge moyen **48,9 ans**, maire **Grégory DOUCET** (mandat depuis **2026-03-22**) ; même source/URL | « non trouvé » → trouvé ; nuance politique non publiée dans le RNE (dite), résultats par bureau non lus |
| **Saisonnalité** | Courbe 12 mois : jan 2,7 … juil 18,4 … déc 3,6 °C ; mois de la demande déc. 3,6 °C vs annuelle 10,4 °C ; Open-Meteo Climate API (MRI_AGCM3_2_S), lecture 2026-12-15 ; `https://open-meteo.com/en/docs/climate-api` | Courbe 12 mois : jan 3,6 … juil 21,4 … déc 4,4 °C ; annuelle 12,2 °C ; même source | **Partiel** : normales mensuelles seules ; série mensuelle Sitadel2 bloquée ; aucune saisonnalité commerciale inventée |
| **Inégalités — IRIS + QPV** | **11 IRIS** : plus riche **Fond de Givonne 22 560 €/an** (pauvreté 15 %, 1 576 hab., 1,9 km) ; plus pauvre **ZUP 1 14 060 €/an** (pauvreté 49 %, 1,2 km) ; commune **17 549 €/an**, pauvreté **32,3 %**, écart **1,6 ×** ; INSEE RP 2022 + FiLoSoFi 2021 ; `https://www.insee.fr/fr/statistiques/8229323` + 3 QPV | **185 IRIS** : plus riche **Les Belges (Lyon 6e) 41 640 €/an** (pauvreté 5 %, 2 107 hab.) ; plus pauvre **Viviani (Lyon 8e) 14 040 €/an** (pauvreté 49 %, 4,3 km) ; commune **25 884 €/an**, pauvreté **15,8 %**, écart **2,97 ×** ; même source + 9 QPV | IRIS seul → IRIS + QPV officiels ; activité par IRIS non lue |
| **Eau — Vigicrues + Hub’Eau** | Tronçon **LO17 · vert** à 0,2 km (2026-12-15) ; **La Meuse à Sedan (B502001001) : 288,8 cm (2 888 mm)** au 2026-12-24T08:30Z, min/max sur 200 obs. 286–289 cm, station à 0,3 km ; `https://hubeau.eaufrance.fr/api/v2/hydrometrie/observations_tr?code_entite=B502001001&grandeur_hydro=H&size=200&sort=desc` | Tronçon **RS14 · vert** à 0,3 km ; **La Saône à Couzon-au-Mont-d'Or (U471001003) : 319,1 cm (3 191 mm)** au 2026-12-24T08:00Z, min/max 312–343 cm, station à 9,6 km ; `https://hubeau.eaufrance.fr/api/v2/hydrometrie/observations_tr?code_entite=U471001003&grandeur_hydro=H&size=200&sort=desc` | Hauteur conservée |
| **Eau — seuils HydroPortail** | **5 570 mm (557 cm)** activé **2014-06-18** ; lu 2026-12-24 ; `https://www.hydro.eaufrance.fr/stationhydro/B502001001/seuils` | **2 823 000 mm** activé 2013-11-18, désactivé 2020-11-04 ; **1 450 000 mm** activé 2020-11-04, désactivé 2023-11-22 ; **1 690 000 mm (1 690 cm)** activé **2023-11-22** ; lu 2026-12-24 ; `https://www.hydro.eaufrance.fr/stationhydro/U471001003/seuils` | Seuils absents → lus, datés, et utilisés par le tirage (perte 10 % [H] au-dessus du seuil) |
| **Projections — Omphale** | Ardennes (08) : **266 milliers en 2023 → 255 en 2030 (-4,1 %) → 176 en 2070** ; scénario central ; Insee Omphale 2026 ; lu 2026-12-24 ; `https://www.insee.fr/fr/statistiques/9166468` | Rhône (69) : **1 915 milliers en 2023 → 1 954 en 2030 (+2 %) → 1 842 en 2070** ; scénario central ; même source | Prolongement PMUN 5 ans seul → paramètre officiel Omphale dans le tirage |
| **Projections — PIB** | Grand Est (NUTS 2 FRF) : **193 114 M€** courants 2023 ; Eurostat `nama_10r_2gdp`, série mise à jour 2026-02-10 ; `https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/nama_10r_2gdp?format=JSON&lang=FR&time=2023&unit=MIO_EUR` | Auvergne-Rhône-Alpes (NUTS 2 FRK) : **336 643 M€** courants 2023 ; même source/URL | PIB absent → lu et daté ; trafic/génie civil restent sans source locale |

## 3. Un scénario changé, chiffré avant/après, avec sensibilité

Même dossier, même graine, même moteur, 50 000 tirages. « Avant » = contexte de prod privé des seuls ajouts officiels de l’étape 76 (Omphale et seuils HydroPortail) ; « après » = contexte de prod complet.

| Scénario | Graine | Avant (sans Omphale ni seuils) | Après (étape 76, prod) | Écart médiane |
|---|---|---|---|---:|
| **Sedan — implantation** (base 1 600, population × 10 % [H]) | **760005** | médiane **1 691** ; P10 1 374 ; P90 2 010 ; avant/après contexte 1 600 → **1 718 (+7,4 %)** | médiane **1 641** ; **P10 1 333** ; **P90 1 952** ; pire 1 156 ; meilleur 2 137 ; avant/après 1 600 → **1 667 (+4,2 %)** | **-50 (-3,0 %)** |
| **Lyon — santé** (base 52 000, population × 10 % [H]) | **760004** | médiane **59 485** ; P10 35 699 ; P90 82 951 ; avant/après contexte 52 000 → **60 104 (+15,6 %)** | médiane **59 919** ; **P10 36 226** ; **P90 84 114** ; pire 29 770 ; meilleur 91 284 ; avant/après 52 000 → **60 981 (+17,3 %)** | **+434 (+0,7 %)** |

**Sensibilité après (prod)** :
- **Sedan** : Revenu IRIS **48,6 %** (0,80 → 1,29 ×) ; croissance population **4,9 %** (-0,62 → +0,32 %/an) ; prix DVF **4,8 %** (1 → 1,1 ×) ; **Omphale 2,1 %** (-0,78 → -0,38 %/an) ; météo **1 %** (0 → 0,2 proba/j) ; hauteur d’eau **0 %** (2 864 → 2 893 mm, sous le seuil de 5 570 mm). Travaux = inconnu, exclu.
- **Lyon** : Revenu IRIS **116,2 %** (0,54 → 1,61 ×) ; DVF **2,3 %** (1 → 1,04 ×) ; **Omphale 1,6 %** (0,15 → 0,42 %/an) ; population **0 %** ; hauteur d’eau **0 %** (3 119 → 3 432 mm, sous les seuils de 14 500 / 16 900 cm) ; météo **0 %**. Travaux = inconnu, exclu.

**Chronométrage des 50 000 scénarios** : `n = 50 000`, somme des 20 classes d’histogramme = 50 000 pour les 4 lieux. En prod le Worker renvoie `tempsMs: 0` (horloge arrondie à la milliseconde, donc < 1 ms, comme à l’étape 75) ; mesure locale Node sur le **même contexte de prod et la même graine** : **65,4 ms** à Sedan, **51,0 ms** à Lyon (aucun LLM par scénario, graine fixe rejouable).

## 4. Deux lieux hors France — sources trouvées seuls (aucune liste de pays en dur)

La découverte part du point géocodé : Nominatim inverse (sans `Accept-Language` forcé) rend le pays, la région et la langue via `extratags.wikipedia` ; le catalogue Socrata mondial est interrogé (US puis EU) avec un critère ville + État/pays ou domaine contenant la ville ; la presse Bing RSS suit la langue du lieu.

### Sydney (Australie) — graine 760006
- **Lieu découvert** : `pays: Australia`, `countryCode: au`, État `New South Wales`, langue `en`, Wikidata `Q3130` ; Nominatim `Sydney, New South Wales, Australia` ; Wikipédia **https://en.wikipedia.org/wiki/Sydney** (lu 2026-12-24) ; site `website: null`.
- **Socrata** : US **10 lus, 0 retenu, 10 rejetés** (filtre État/pays : les homonymes de Nouvelle-Écosse sont écartés) ; EU **4 lus, 0 retenu, 4 rejetés**. Aucun jeu local retenu → **chemin de remplacement écrit** : Wikipédia (en), Open-Meteo, OSM Overpass, presse locale Bing RSS (4 articles datés, 2026-12-03 → 2026-12-12).
- **Faits** : urbanisme = contexte Wikipédia local ; chantiers = **1 chantier OSM `construction=yes` à 2 km** (`https://www.openstreetmap.org/node/3250377345`, durée/emprise non publiées) + gare **Wynyard à 0,4 km** (5 gares < 15 km) ; météo Open-Meteo **15,2 °C, 0,9 mm** au 2026-12-24, max/min 26,4 / 14,3 °C, pluie 92,1 mm sur 5 j ; politique, saisonnalité, inégalités, eau, projections = non trouvé avec source cherchée adaptée au lieu.
- **50 000 tirages** : médiane **530 000**, P10 503 500, P90 530 000 ; seul paramètre sourcé = météo (sensibilité 3 %) ; population, IRIS, DVF, eau, travaux = inconnu exclus.

### Barcelone (Espagne / Catalogne) — graine 760009
- **Lieu découvert** : `pays: España`, `countryCode: es`, État `Catalunya`, langue `ca`, Wikidata `Q1492` ; Nominatim `Barcelona, Barcelonès, Barcelona, Catalunya, España` ; Wikipédia **https://ca.wikipedia.org/wiki/Barcelona** (2026-12-24) ; site **https://www.barcelona.cat/**.
- **Socrata** : US **0 lu** ; EU **10 lus, 7 retenus, 3 rejetés** → source locale officielle retenue, portail **`analisi.transparenciacatalunya.cat`**. Exemples retenus : Base cartogràfica del Pla territorial metropolità de Barcelona (`https://analisi.transparenciacatalunya.cat/d/mxhd-xt47`, maj 2026-03-04) ; Cens d’activitats municipal amb establiment GIA-DIBA (`https://analisi.transparenciacatalunya.cat/d/txvw-xc3g`, maj 2026-12-24) ; Resultats electorals de la Segona República (`…/iynu-8pmv`) ; Enquesta de condicions de vida (`…/p4eb-bcry`). Le jeu local retenu n’est pas électoral : politique reste non trouvé.
- **Faits** : urbanisme = Wikipédia (ca) + **jeu local découvert** « Base cartogràfica del Pla territorial metropolità » ; chantiers = **0 chantier OSM dans 6 km** + gare **Universitat à 0,4 km** (5 gares < 15 km) ; météo Open-Meteo **11,4 °C, 0 mm** au 2026-12-24, max/min 20,7 / 7,3 °C, pluie 6,9 mm sur 5 j ; presse locale en catalan (5 articles lus via Bing RSS `setlang=ca`) ; politique, saisonnalité, inégalités, eau, projections = non trouvé.
- **50 000 tirages** : médiane **170 000**, P10 161 500, P90 170 000 ; seul paramètre sourcé = météo (1 %) ; le reste inconnu exclu.

## 5. Ce qui reste fermé ou bloqué, source par source (test du 2026-12-24)

| Source / dimension | État exact | Raison exacte | Date du test |
|---|---|---|---|
| **Sitadel2** — logements autorisés et commencés, séries mensuelles communales (SDES / DiDo) — urbanisme + saisonnalité + locaux non résidentiels | **fermé** (HTTP 400) ; `https://data.statistiques.developpement-durable.gouv.fr/dido/api/v1/datafiles/577a8a66-4157-4787-b00a-031b61afea61/csv` | « Les données de ce millésime ne seront pas disponible avant **2026-12-30T07:45:00.000Z** » | 2026-12-24 |
| **Vigilance Météo-France** — API DonneesPubliquesVigilance, carte vigilance en cours | **fermé** (HTTP 401) ; `https://public-api.meteofrance.fr/public/DPVigilance/v1/cartevigilance/encours` | `{"code":"900902","message":"Missing Credentials","description":"Invalid Credentials. Make sure your API invocation call has a header: 'Authorization :…` — clé/OAuth requis | 2026-12-24 |
| **Explore2 / Drias** — projections hydrologiques | **fermé à l’accès anonyme** (portail HTTP 200) ; `https://www.drias-climat.fr/` | Portail joignable, mais données Explore2 (NetCDF) livrées **sur commande avec identifiant/mot de passe** ; aucune API ni téléchargement anonyme (vérifié) | 2026-12-24 |
| **ANRU / NPNRU** — quartiers et projets | **non branché** ; aucune URL de registre courant | Pas de registre national courant ouvert ; jeux data.gouv anciens ou partiels | 2026-12-24 |
| **Trafic et génie civil** — locaux non résidentiels / flux locaux | **non branché** ; aucune URL locale sans clé | Aucun flux officiel local sans clé trouvé (Cerema, SNCF Open Data, Sitadel2 locaux non résidentiels ; ce dernier est de plus bloqué ci-dessus) | 2026-12-24 |
| **Nuance politique** | **non publiée** dans le RNE | Le RNE ne porte pas la nuance : aucune couleur inventée ; RNE lu pour composition, âge, parité, maire | 2026-12-24 |
| **Résultats par bureau de vote** | **non lus** | Source cherchée : résultats électoraux ministère de l’Intérieur / data.gouv ; seul le RNE est branché | 2026-12-24 |
| **GTFS horaires statiques** | **non lus** | Seul SIRI Lite / GTFS-RT Service Alerts est lu ; durée et emprise des chantiers non publiées restent « non publiées », jamais extrapolées | 2026-12-24 |
| **Sydney — source locale officielle** | **aucun jeu Socrata retenu** | US 10 lus / 10 rejetés (homonymes), EU 4 lus / 4 rejetés ; remplacement écrit : Wikipédia, Open-Meteo, OSM, presse locale | 2026-12-24 |
| **Barcelone — politique / inégalités / eau / projections** | **non trouvé** | Jeu local Socrata trouvé mais non électoral ; aucun connecteur hydrométrique ni séries locales découvert pour ce lieu ; source cherchée écrite dans chaque dimension | 2026-12-24 |

## 6. Capture prod 390×844 et vérifications

- Capture principale : `captures/e76-sedan-contexte-390.png` (**390 × 844**) — prod `20261224j`, dossier « Maison de santé — Sedan », section **« Contexte décisif — 6 dimensions »**, QPV 2024 officiel (data.gouv.fr) et indicateur **« Quartiers prioritaires QPV 2024 — Sedan »** posé sur le globe.
- Capture complémentaire : `captures/e76-sedan-officiel-390.png` (390 × 844) — même dossier, carte **Politique — RNE** (33 conseillers, maire Didier HERBILLON, source data.gouv) et début de Saisonnalité.
- Tests ciblés : 39 tests verts (68, 71, 72, 73, 74, 75, 76), dont 5 tests étape 76 et 6 tests étape 75 ; `npm run lint:atlas` OK ; `npm run build` OK (244 assets, 13 848 sources ; warning préexistant `base` dupliqué dans `atlas-equipe-agents.mjs`).
- Commits de code : `69448709` (référentiels officiels), `7a1c9714` (contexte + route + tests), `9509d651` (écran QPV + assets `20261224j`) ; preuves dans le commit suivant.
- Aucun second déploiement : une seule republication prod (`atlas-etape76-prod-20261224a`).
