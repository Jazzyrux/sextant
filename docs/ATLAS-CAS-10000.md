# ATLAS — catalogue des 10 000 cas d'usage B2B (pièce 1)

Catalogue structuré de **10 000 cas d'usage B2B ATLAS** en français, sans doublon, lisible dans ATLAS (recherche texte, filtres, export CSV, panneau depuis le front). Cette pièce livre le catalogue et ses paramètres de simulation ; les **moteurs de simulation** (exécution réelle des 42 types) restent la pièce 2.

## Chiffres clés

| Indicateur | Valeur |
|---|---:|
| Cas exactement générés et vérifiés | **10 000** (ids `ATL-00001` à `ATL-10000`) |
| Clés d'unicité `secteur + décision + territoire + méthode` | **10 000 uniques**, 0 doublon |
| Familles | **20** (500 cas par famille) |
| Secteurs | **80** (4 secteurs par famille, 125 cas par secteur) |
| Archétypes de décision | **14** (5 décisions × 4 méthodes par secteur = 1 600 combinaisons) |
| Types de simulation paramétrables | **42** (tous couverts, de 181 à 278 cas) |
| Modes de rendu | **7** (`carte_choroplethe`, `isochrones`, `cercles`, `heatmap`, `reseau`, `tableau_classe`, `tournee`) |
| Sources / référentiels ATLAS | **52** (51 présentes dont 16 branches réelles, 1 non branchable chiffrée ; 5 à 6 sources par cas) |
| Territoires distincts | **205** dans **21 pays** |
| France métropolitaine | **6 634** cas (96 départements, 24 communes, 16 EPCI) |
| DOM | **488** cas (5 départements, 5 communes) |
| Étranger déjà couvert | **2 878** cas (20 pays, 59 régions) |
| Shards livrés | **10** fichiers `cases-01.json` … `cases-10.json` de 1 000 cas |
| Prix indicatifs | de **1 550 € HT** à **7 050 € HT** |
| Date de génération | 2026-12-17 (déterministe, sans aléatoire) |

Vérification complète :

```bash
npm run cases:verify
# ou : node scripts/verify-atlas-cases.mjs
```

La commande contrôle : exactement 10 000 cas, ids uniques et séquentiels, clés d'unicité uniques, champs obligatoires, 3 sources connues minimum, bloc `simulation` complet (type, zone, critère de score, seuils numériques, filtres, rendu), 42 types couverts, compteurs de l'index cohérents avec les shards, les 3 niveaux métropolitains, les DOM et les territoires étrangers. Code de sortie 1 au premier échec.

## Les trois tests par cas

Chaque cas du catalogue vérifie les trois critères du cahier des charges :

1. **Quelqu'un paie** : un `client` identifié (ex. « Président d’une coopérative de boulangers ») et un `prix_indicatif` en euros HT, calculé à partir de l'archétype, du secteur, de la méthode et du territoire (coefficient DOM 1,18, étranger 1,30, commune/Paris 1,10).
2. **Trois sources ou plus croisées sur un territoire** : chaque cas liste 5 ou 6 sources/référentiels ATLAS (minimum 3 contrôlé), tous présents dans l'index (51 `présente` dont 16 avec `layerId`, 1 `non branchable` chiffrée), appliqués à un territoire précis (département, commune, EPCI, DOM, région étrangère).
3. **Google Maps ne sait pas le faire** : `pourquoi_pas_maps` nomme la limite de la méthode, cite le territoire et les sources croisées que Google Maps ne fournit pas (ex. SIRENE + DVF + Cadastre + PLU, isochrones + IRIS + FINESS, etc.).
4. **Zéro cas gadget** : chaque sortie est un livrable métier exploitable (`sortie`, `livrable`) et un `simulation.type` parmi les 42 types paramétrables, avec zone, critère de score, seuils, filtres et rendu.

## Structure d'un cas

```json
{
  "id": "ATL-00001",
  "famille": "Commerce et distribution",
  "secteur": "Boulangerie-pâtisserie",
  "client": "Président d’une coopérative de boulangers",
  "decision": "Quelles zones et clientèles de boulangerie-pâtisserie cibler en priorité dans le département de l'Ain (01) selon « Prospection d'entreprises ciblées » ?",
  "sortie": "liste scorée d'entreprises de boulangerie-pâtisserie à contacter et carte des poches de prospection (carte choroplèthe).",
  "sources": ["DVF", "SIRENE", "Melodi", "BAN", "Actualités", "Trajets"],
  "pourquoi_pas_maps": "Google Maps affiche des lieux et des itinéraires, mais ne filtre ni code NAF, ni tranche d'effectif, ni ancienneté dans la base SIRENE (il liste seulement des commerces) ; pour le territoire « Département de l'Ain (01) », il ne croise pas DVF, SIRENE, Melodi et BAN.",
  "livrable": "Note de ciblage 10 p. avec segments priorisés et plan d'action ; liste de prospection scorée, carte des poches et argumentaire.",
  "prix_indicatif": "2 100 € HT",
  "territoire": "Département de l'Ain (01)",
  "territoire_code": "FR-DEP-01",
  "methode": "Prospection d'entreprises ciblées",
  "simulation": {
    "type": "prospection_entreprises",
    "parametres": {
      "zone": "Département de l'Ain (01)",
      "niveau": "departement",
      "critere_score": "score de pertinence des établissements de boulangerie-pâtisserie selon activité, taille, ancienneté et zone",
      "seuils": { "effectif_min": 43, "score_min": 70, "rayon_km": 16 },
      "filtres": { "activite": "boulangerie-pâtisserie", "taille": "TPE 1 à 19 salariés", "maille": "commune", "periode": "2021-2026" },
      "rendu": "carte_choroplethe"
    }
  }
}
```

Le prix, les seuils et le rendu varient de façon déterministe par cas (hash FNV-1a) : aucune valeur tirée au hasard à l'exécution.

## Familles et secteurs (20 familles, 80 secteurs)

| Famille | Secteurs |
|---|---|
| Commerce et distribution | Boulangerie-pâtisserie ; Restauration commerciale ; Grande distribution et proximité ; Franchise et réseaux de vente |
| Immobilier et construction | Promotion immobilière ; Bailleur social ; Agence immobilière et gestion locative ; Entreprise générale du bâtiment |
| Énergie et transition | Installateur photovoltaïque ; Réseau de chaleur et efficacité énergétique ; Mobilité électrique et recharge ; Méthanisation et énergies renouvelables |
| Santé et médico-social | Clinique et hôpital privé ; EHPAD et résidence autonomie ; Officine et réseau de proximité santé ; Maison de santé et télémédecine |
| Industrie et logistique | Entrepôt et plateforme logistique ; Industrie agroalimentaire ; Industrie manufacturière ; Transporteur et messagerie |
| Agriculture et alimentation | Coopérative agricole ; Viticulture et œnologie ; Élevage et filière animale ; Maraîchage et circuits courts |
| Mobilité et transports | Réseau de transport public ; Exploitation ferroviaire et gares ; Mobilité partagée et vélo ; Parking et mobilité urbaine |
| Collectivités et services publics | Commune et services municipaux ; Intercommunalité et EPCI ; Département et solidarités ; Gestion de l’eau et des déchets |
| Tourisme et loisirs | Hôtellerie et hébergement ; Camping et plein air ; Patrimoine et musées ; Parc de loisirs et événementiel |
| Banque, assurance et finance | Banque de détail et agences ; Assurance et gestion des risques ; Crédit immobilier et courtage ; Recouvrement et inclusion financière |
| Numérique et télécoms | Réseau fibre et télécoms ; Data center et cloud ; Cybersécurité et services numériques ; Média local et publicité |
| Éducation et formation | Réseau scolaire et périscolaire ; Enseignement supérieur et recherche ; Formation professionnelle et apprentissage ; Petite enfance et crèches |
| Environnement et eau | Assainissement et gestion de l’eau ; Économie circulaire et déchets ; Dépollution et sols ; Biodiversité et risques naturels |
| BTP et infrastructures | Travaux publics et voiries ; Réseaux électriques et télécoms ; Génie civil et ouvrages d’art ; Rénovation urbaine et démolition |
| Services aux entreprises | Conseil et ingénierie ; Comptabilité et expertise ; Nettoyage et facility management ; Sécurité privée et intérim |
| Sport et bien-être | Salle de sport et fitness ; Équipement et événement sportif ; Centre aquatique et thermal ; Santé et bien-être |
| Culture et médias | Cinéma et audiovisuel ; Théâtre et spectacle vivant ; Presse et radio locales ; Édition et médiathèques |
| Sécurité et urgences | Sapeurs-pompiers et secours ; Sécurité civile et gestion de crise ; Vidéoprotection et sûreté ; Protection des infrastructures critiques |
| Maritime et portuaire | Port de commerce et logistique ; Port de plaisance et capitainerie ; Pêche et aquaculture ; Chantier naval et réparation |
| Aéronautique et spatial | Aéroport et fret aérien ; Compagnie et maintenance aérienne ; Drone civil et formation ; Satellite et observation de la Terre |

## Types de simulation (42)

Chaque type est un contrat paramétrable : `zone`, `critere_score`, `seuils` (bornes numériques), `filtres` (`activite`, `taille`, `maille`, `periode`), `rendu`. Les seuils sont exprimés en unités métier propres au type.

| Type (`simulation.type`) | Libellé | Cas | Rendus possibles |
|---|---|---:|---|
| `implantation_point` | Score d'implantation multi-critères | 248 | `carte_choroplethe`, `cercles`, `tableau_classe` |
| `chalandise_captive` | Zone de chalandise et captation | 249 | `isochrones`, `cercles`, `heatmap` |
| `densite_concurrentielle` | Densité et pression concurrentielle | 248 | `cercles`, `heatmap`, `carte_choroplethe` |
| `isochrones_acces` | Accessibilité isochrone | 259 | `isochrones`, `carte_choroplethe`, `tableau_classe` |
| `tournee_terrain` | Tournée de terrain optimisée | 247 | `tournee`, `tableau_classe` |
| `reseau_logistique` | Réseau logistique et flux | 250 | `reseau`, `carte_choroplethe`, `tableau_classe` |
| `stress_foncier` | Pression et disponibilité foncière | 252 | `carte_choroplethe`, `cercles`, `tableau_classe` |
| `potentiel_solaire_toiture` | Potentiel solaire sur toiture | 190 | `carte_choroplethe`, `heatmap`, `tableau_classe` |
| `risque_site` | Exposition aux risques d'un site | 259 | `carte_choroplethe`, `heatmap`, `tableau_classe` |
| `franchise_maillage` | Maillage de franchise et cannibalisation | 187 | `cercles`, `carte_choroplethe`, `tableau_classe` |
| `prospection_entreprises` | Prospection d'entreprises ciblées | 255 | `cercles`, `tableau_classe`, `carte_choroplethe` |
| `zap_artificialisation` | Veille artificialisation et ZAN | 255 | `carte_choroplethe`, `tableau_classe` |
| `permis_pipeline` | Pipeline de permis et projets | 261 | `tableau_classe`, `carte_choroplethe`, `heatmap` |
| `vacance_logement` | Repérage de vacance et potentiel | 207 | `carte_choroplethe`, `cercles`, `tableau_classe` |
| `mixite_locative` | Équilibre et mixité locative | 216 | `carte_choroplethe`, `tableau_classe` |
| `mobilite_employes` | Accessibilité emploi et bassin de main-d’œuvre | 249 | `isochrones`, `cercles`, `tableau_classe` |
| `charge_voirie` | Charge de voirie et accès livraisons | 189 | `heatmap`, `reseau`, `carte_choroplethe` |
| `acces_sante` | Accès aux soins et offre médicale | 242 | `isochrones`, `carte_choroplethe`, `cercles` |
| `resilience_approvisionnement` | Résilience d'approvisionnement | 254 | `reseau`, `tableau_classe`, `carte_choroplethe` |
| `foncier_agricole` | Foncier agricole et friches | 210 | `carte_choroplethe`, `tableau_classe`, `cercles` |
| `contraintes_patrimoine` | Contraintes patrimoniales et environnementales | 252 | `carte_choroplethe`, `tableau_classe` |
| `reconversion_friche` | Reconversion de friche ou site | 207 | `carte_choroplethe`, `cercles`, `tableau_classe` |
| `tarification_zoned` | Tarification zonée | 221 | `carte_choroplethe`, `tableau_classe` |
| `maintenance_parc` | Maintenance et tournées de parc | 242 | `tournee`, `reseau`, `tableau_classe` |
| `couverture_equipements` | Couverture en équipements et services | 243 | `heatmap`, `cercles`, `carte_choroplethe` |
| `scoring_risque` | Scoring territorial de risque | 243 | `tableau_classe`, `carte_choroplethe`, `cercles` |
| `benchmark_territoires` | Benchmark et classement de territoires | 254 | `tableau_classe`, `carte_choroplethe`, `cercles` |
| `simulation_choc` | Simulation de choc et scénarios | 256 | `tableau_classe`, `carte_choroplethe`, `heatmap` |
| `allocation_budget` | Allocation budgétaire multi-territoires | 211 | `tableau_classe`, `carte_choroplethe` |
| `calibrage_rh` | Calibrage RH et vivier local | 246 | `cercles`, `tableau_classe`, `isochrones` |
| `veille_concurrentielle` | Veille concurrentielle et ouvertures | 248 | `reseau`, `cercles`, `tableau_classe` |
| `flux_frequentation` | Estimation de fréquentation | 249 | `heatmap`, `cercles`, `isochrones` |
| `accessibilite_pmr` | Accessibilité PMR et mobilité réduite | 243 | `isochrones`, `cercles`, `tableau_classe` |
| `batiments_vacants` | Détection de bâtiments vacants | 226 | `carte_choroplethe`, `cercles`, `tableau_classe` |
| `dynamique_prix` | Dynamique des prix immobiliers | 257 | `carte_choroplethe`, `tableau_classe` |
| `ciblage_renovation` | Ciblage rénovation énergétique | 221 | `carte_choroplethe`, `tableau_classe`, `cercles` |
| `stress_hydrique` | Stress hydrique et eau | 247 | `carte_choroplethe`, `tableau_classe`, `heatmap` |
| `dernier_km` | Logistique du dernier kilomètre | 248 | `isochrones`, `reseau`, `heatmap` |
| `veille_marches` | Veille marchés publics et actualités | 256 | `tableau_classe`, `carte_choroplethe` |
| `tourisme_flux` | Flux touristiques et saisonnalité | 181 | `heatmap`, `carte_choroplethe`, `cercles` |
| `controle_urbanisme` | Contrôle réglementaire et urbanisme | 244 | `carte_choroplethe`, `tableau_classe` |
| `reseau_partenaires` | Réseau de partenaires et fournisseurs | 278 | `reseau`, `tableau_classe`, `cercles` |

## Territoires (205 dans 21 pays)

| Périmètre | Cas | Détail |
|---|---:|---|
| France métropolitaine | 6 634 | 96 départements, 24 communes, 16 EPCI |
| DOM | 488 | Guadeloupe, Martinique, Guyane, La Réunion, Mayotte (départements et communes) |
| Étranger | 2 878 | 59 régions dans 20 pays déjà couverts |

Niveaux : `departement` 4 927 cas, `region` (étranger) 2 878, `commune` 1 415, `epci` 780.

Pays étrangers (cas) : Espagne 196, Allemagne 195, États-Unis 195, Italie 195, Suisse 195, Australie 194, Pologne 147, Royaume-Uni 147, Belgique 146, Canada 146, Irlande 146, Norvège 146, Pays-Bas 146, Portugal 146, Argentine 98, Autriche 98, Brésil 98, Suède 98, Danemark 97, Luxembourg 49.

L'attribution des territoires est déterministe (curseur global, pas 73 modulo 205, premier avec 205) : chaque territoire reçoit environ 49 cas, sans doublon de territoire dans une même combinaison secteur/décision/méthode. Les cas étrangers n'utilisent que des sources de portée non-France.

## Sources et référentiels (52)

- **51 sources présentes** : les 35 sources déjà branchées (DVF, BAN, Cadastre, Géorisques, IGN routes, IGN limites, Rail, Permis de construire, SIRENE, Melodi, PLU, Trajets, Actualités, OSM/WFS, IRIS, FINESS, RPPS, ZNIEFF/Natura 2000, Vigicrues, GTFS, GBFS, Covoiturage, IRVE, ICPE, Forêts, Parcs, Patrimoine, Taxis, ADS-B, AIS, FIRMS, Satellites, Météo, Annuaire UE, Registres monde) et les 16 sources branchées à l'étape 17 avec une couche publiée réelle.
- **0 source « à brancher »**.
- **1 source non branchable** : Enquête terrain — `0 API publique, 0 jeu de données ouvert, 0 valeur localisable` (relevés terrain et enquêtes de fréquentation propriétaires). Aucune fausse couche n'est publiée.

Portée : France 35, Monde 16, Europe 1. Chaque cas cite 5 ou 6 sources ; au moins 3 sont contrôlées par le script de vérification, toutes connues de l'index.

### Sources branchées à l'étape 17 (16 couches réelles)

Chaque connecteur découvre le jeu par l'API/catalogue public (data-fair ADEME, data.gouv.fr, OpenDataSoft, transport.data.gouv.fr, Socrata, Planning Data, NHS ODS, Open-Meteo, INSEE BDM, Hub’Eau, geo.api.gouv.fr), lit les vraies valeurs et écrit **toutes** les lignes valides (aucun plafond à 100). Le rapport chiffré est dans `public/data/atlas-sources-branch.json` ; la vérification tire un échantillon aléatoire reproductible de **100 `nbval` par couche (1 600 valeurs)** et contrôle tous les fichiers.

| Source | Identifiant de couche | Jeu réel lu | Valeurs `nbval` | Unité |
|---|---|---|---:|---|
| DPE | `dpe-ademe` | ADEME data-fair, DPE logements existants depuis 2021-07 | 447 points | kWh/m²/an |
| Hub’Eau | `hubeau-nappes` | Hub’Eau niveaux des nappes, 500 stations lues | 485 points | mesures piézométriques |
| Bruit | `bruit-paris` | Open Data Paris, évolution annuelle des indicateurs aux stations | 314 fiches | dB (Lden / Ln) |
| Qualité de l’air | `air-qualite` | 120 communes geo.api.gouv.fr → Open-Meteo CAMS PM2.5 | 120 points | µg/m³ |
| Déchets | `dechets-dechetteries` | ADEME data-fair déchèteries (SINOE), 500 lignes lues | 500 points | déchèteries |
| Réseaux énergie | `reseaux-energie-iris` | ODRÉ consommation annuelle par IRIS, 495 lignes retenues | 495 points | MWh |
| Marchés publics | `marches-publics-boamp` | BOAMP (DILA), 500 avis lus, centre du département | 491 points | avis |
| Subventions | `subventions-associations` | data.gouv.fr, subventions associations (CSV 593 montants > 0) | 593 fiches | EUR |
| Sécurité | `securite-ssmsi` | SSMSI DEP 2025, 18 180 lignes lues, 1 812 séries positives | 1 812 points | faits enregistrés |
| Prix indices | `prix-indices-insee` | INSEE BDM, 4 séries Notaires-INSEE (518 observations) | 518 fiches | indice base 100 |
| Écoles | `ecoles-education` | data.education.gouv.fr annuaire, 500 établissements localisés | 500 points | établissements |
| GTFS local | `gtfs-local` | transport.data.gouv.fr, GTFS Agen (`agen-gtfs-urbain`) | 1 329 points | arrêts |
| Cadastre local | `cadastre-local-pluto` | NYC Open Data PLUTO (`64uk-42ks`), 400 parcelles | 400 points | pi² lotarea |
| Foncier local | `foncier-local-nyc` | NYC Open Data ventes (`w2pb-icbu`), 309 ventes localisées | 309 points | USD |
| Urbanisme local | `urbanisme-local-uk` | Planning Data UK, `conservation-area` (500 entités) | 500 points | zones |
| Santé locale | `sante-locale-nhs` | NHS ODS 300 organisations + géocodage postcodes.io | 298 points | organisations |

Localisation dérivée explicite : BOAMP et SSMSI sont rattachés au centre du département (commune la plus peuplée, geo.api.gouv.fr), marqué `derived: true` et `basis: 'departement-centre'` ; les points DPE/Hub’Eau/écoles/déchets/ODRÉ/PLUTO/ventes/GTFS sont les coordonnées publiées par la source.

### Source non branchable (raison chiffrée)

| Source | Raison |
|---|---|
| Enquête terrain | **0** API publique, **0** jeu de données ouvert, **0** valeur localisable : relevés terrain et enquêtes de fréquentation propriétaires. |

Régénération et contrôle :

```bash
node scripts/atlas-sources-branch.mjs   # découvre, lit, publie les 16 couches + rapport chiffré
npm run cases:build                      # met à jour index.json/shards (statut présente + layerId)
npm run cases:verify                     # 10 000 cas + 16 couches + 16 × 100 nbval aléatoires
```

## Lecture dans ATLAS

### Dans le front

1. Ouvrir ATLAS (`index.html`), puis le bouton **Outils** (ou `Alt + J`).
2. Groupe **Catalogue B2B** → **Catalogue des cas B2B**.
3. Le panneau `#panel-catalogue-cas` permet : recherche texte (insensible aux accents, casse et ponctuation), filtres **Famille**, **Secteur**, **Type de simulation**, **Source**, pagination (20 cas par page) et **Exporter CSV** (filtres actifs appliqués).
4. Depuis la console ou un autre script : `window.atlasCatalogueCas()` ou `window.ATLAS_CASE_CATALOGUE.open()`.

Fichiers front : `public/atlas/catalogue-cas.js`, `public/atlas/catalogue-cas.css`, entrée dans `public/atlas/hub.js`, chargement dans `index.html`.

### Route Worker / HTTP

`GET|HEAD /api/atlas/catalogue-cas` (branchée dans `scripts/site-worker.mjs` et `scripts/atlas-http.mjs`). Les assets `/atlas/catalogue-cas/*.json` sont lus via `env.ASSETS.fetch` et mis en cache par objet `ASSETS`.

Paramètres : `q`, `famille`, `secteur`, `type`, `source`, `page` (défaut 1), `limit` (défaut 40, max 200), `format=json|csv`.

```bash
# 20 premiers cas
curl 'http://localhost:5173/api/atlas/catalogue-cas'

# Recherche + filtre type + source
curl 'http://localhost:5173/api/atlas/catalogue-cas?q=boulangerie&type=isochrones_acces&source=DVF'

# Export CSV filtré (BOM UTF-8, CRLF, en-tête de 21 colonnes)
curl -OJ 'http://localhost:5173/api/atlas/catalogue-cas?famille=Commerce%20et%20distribution&format=csv'
```

Réponse JSON : `ok`, `total` (10 000), `filtered`, `page`, `limit`, `pages`, `cases`, `filters`, `facets` (familles, secteurs, types, sources, territoires), `meta` (version, date, shards lus, octets lus). En cas d'assets manquants : HTTP 503 avec `blocked` chiffré (`reason`, `index`, `shardsRead`, `shardsTotal`, `bytes`, `chemin`, `erreur`).

La logique pure (clé d'unicité, normalisation, recherche, filtres, pagination, CSV) est dans `src/layers/atlas/caseCatalogue.js` ; le Worker, le panneau et les tests la partagent, sans duplication.

## Régénérer et vérifier

```bash
# Régénère index.json + 10 shards (déterministe, sans aléatoire)
npm run cases:build

# Vérifie les 10 000 cas et affiche le rapport chiffré
npm run cases:verify

# Tests ciblés
node --test src/layers/atlas/caseCatalogue.test.mjs tests/atlas-cas-10000.test.mjs
node --test tests/atlas-entry.test.mjs tests/atlas-http.test.mjs

# Gates du dépôt
npm run lint:atlas
npm run check:boundaries
npm run build
node --test mcp/sextant-3d/*.test.mjs
node mcp/sextant-3d/apprentissages-index.mjs --check
```

Fichiers du catalogue :

- `scripts/atlas-cases-sources.mjs` (52 sources), `scripts/atlas-cases-territoires.mjs` (205 territoires), `scripts/atlas-cases-methodes.mjs` (42 types), `scripts/atlas-cases-archetypes.mjs` (14 archétypes), `scripts/atlas-cases-familles.mjs` (20 familles / 80 secteurs), `scripts/atlas-cases-build.mjs` (générateur), `scripts/verify-atlas-cases.mjs` (vérification), `scripts/atlas-case-catalogue.mjs` (route).
- `public/atlas/catalogue-cas/index.json` + `cases-01.json` … `cases-10.json`.
- `src/layers/atlas/caseCatalogue.js` (+ test), `tests/atlas-cas-10000.test.mjs`, `public/atlas/catalogue-cas.js`, `public/atlas/catalogue-cas.css`.

## Ce qui reste pour la pièce 2 : les moteurs de simulation

La pièce 1 livre le catalogue complet, les contrats paramétrables (`simulation.type` + `parametres`) et leur lecture dans ATLAS. Elle **n'exécute pas** les simulations et ne produit aucune carte, tournée ou score réel. Restent à construire :

1. **Moteurs des 42 types** : calculs réels (isochrones et accessibilité, chalandise, tournées, réseau logistique, risque, foncier, solaire, etc.) à partir des sources branchées, avec seuils et filtres du cas.
2. **Rendu cartographique** des 7 modes (`carte_choroplethe`, `isochrones`, `cercles`, `heatmap`, `reseau`, `tableau_classe`, `tournee`) sur le globe ATLAS.
3. **Sources** : 16 sources sur 17 sont branchées avec des couches réelles (étape 17, voir tableau ci-dessus) ; seule « Enquête terrain » reste non branchable (0 API publique, 0 jeu ouvert), sans fausse couche. Les licences sont documentées dans chaque couche (`license`, `attribution`, `sourceUrl`).
4. **Génération des livrables** (notes, classements, listes de prospection, argumentaires) et export réel depuis le panneau.
5. **Contrôles de qualité d'exécution** : vérité terrain par territoire, reproductibilité des scores, coûts et délais par cas.

Tant que la pièce 2 n'est pas livrée, un cas du catalogue est un **cas d'usage structuré et vérifié**, pas un résultat de simulation promis.
