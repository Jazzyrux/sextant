# ATLAS — missions d'entrepreneur de A à Z

Plan de mission, pas compte rendu : huit journées de travail d'entrepreneur dans ATLAS, 64 cas numérotés. Chaque cas donne la demande prête à taper, les couches et outils réels, les chiffres et champs attendus avec source et millésime, la décision de métier et le piège.

## Socle de vérité

Relevé dans le dépôt au commit `ca6d39f5` (branche `main` distante récupérée le 23 décembre 2026, étape 63 en cours). Aucune couche ni capacité n'est citée sans avoir été lue dans le dépôt.

- **Catalogue** : `public/data/atlas-zones/inventory.json` (148 entrées : 126 catalogue, 21 référentiels, 1 live ; 20 lourdes, 19 zonables), `public/data/layers/index.json` (142 couches), `public/atlas/ai/catalog.json` (6 connecteurs, 8 MCP, 27 couches MCP, 239 skills), `public/data/live-sources/index.json` (13 848 sources, 70 paquets, audit 2026-12-02), `scripts/atlas-ai-outils.mjs`.
- **Outils du chat** (`docs/AI-AGENT.md`, `scripts/site-worker.mjs`) : `atlas_search_layers`, `atlas_search_sources`, `atlas_list_layers`, `atlas_read_layer`, `atlas_zone_flux`, `atlas_wfs_zone`, `atlas_zone_sources`, `atlas_zone_travel`, `atlas_zone_referentials`, `atlas_geocode`, `atlas_place`, `atlas_simulation`, `atlas_cases`, `atlas_route`, `atlas_compute`, `atlas_connector`, `atlas_mcp`, `atlas_skill`, `atlas_globe_focus`, `atlas_select_layer`, `atlas_map`, plus `atlas_plan` (étape 50).
- **Dossier métier déterministe** (`scripts/atlas-dossier-metier.mjs`) : branché dans `/api/ai/chat` avant la boucle agent (ligne 4360 de `scripts/site-worker.mjs`). Budget 18 sous-requêtes, 22 s par appel réseau, six scénarios (M&A, implantation, prospection, tournée, santé, logistique). Lit l'API Recherche d'Entreprises, `geo.api.gouv.fr`, les fichiers DVF locaux `/data/layers/france-dvf/{dept}-{année}.part-01.json` (2024 et 2025), et les référentiels locaux Géorisques, pharmacies, FINESS, centres de santé, RPPS. Une passe, outil `atlas_dossier_metier` en SSE.
- **Flux par zone** (`src/layers/franceIgn/zoneFlux.js`) : 7 couches `ban`, `cadastre`, `dvf`, `georisques`, `entreprises`, `population`, `permis` (cette dernière hors inventaire). `georisques` lit 9 familles du WFS (sismique, cavités, mouvements, nucléaire, pollueurs, gaz, hydrocarbures, produits chimiques, TRI) et rend le détail par famille. **WFS** (`wfsFlux.js`) : `waterways`, `lakes`, `roads`, `limites`, `limitesRegions`, `limitesEpci`, `limitesCommunes`.
- **Simulation** (`src/layers/atlas/simulationEngine.js`) : 42 types, dont `chalandise_captive`, `densite_concurrentielle`, `prospection_entreprises`, `franchise_maillage`, `flux_frequentation`, `mobilite_employes`, `risque_site`, `stress_hydrique`, `reseau_logistique`, `stress_foncier`, `reconversion_friche`, `foncier_agricole`, `contraintes_patrimoine`, `potentiel_solaire_toiture`, `ciblage_renovation`, `tournee_terrain`, `charge_voirie`.
- **Référentiels France présents** : IRIS population (INSEE RP 2022, 49 276 mailles), profils (âge, CSP, familles, revenu) et revenus (FiLoSoFi 2021), contours IRIS 2024, écrits le 2026-12-15 ; FINESS (89 551 établissements, open-finess enrichi data.gouv.fr du 2025-03-27) ; RPPS (1 747 269 points, Annuaire Santé ANS, relevé 2026-12-15, **sans spécialité par point**) ; pharmacies MagOSM/OSM (19 157 officines, 2026-12-15) ; centres de santé CNAM Ameli (3 625, 2026-12-15) ; SIRENE géolocalisée (38 136 337 établissements, INSEE, 2026-12-15) ; BAN (26 056 276 adresses, 102 départements) ; cadastre (94 796 585 parcelles, 101 départements) ; DVF (`fr-dvf-sales` 21 588 439 ventes ; fichiers locaux 2021-2026 pour 101 départements) ; Géorisques local (`/atlas/referentiels/georisques-cellules.json`, 54 439 cellules, maille 0,02°, relevé 2026-12-16 ; `fr-georisques-risks` 263 827 points ; `france-georisques` 116 206 zonages) ; ZNIEFF 1/2 (17 626 / 2 271), Natura 2000 SIC/ZPS (1 355 / 407), Vigicrues (337 tronçons, 2026-12-15), Hub'Eau nappes (485 stations), DPE ADEME (447 points), normales Open-Meteo 1991-2020 (101 chefs-lieux), prix logements INSEE (518 points), marchés publics BOAMP (491 avis), énergie IRIS ODRÉ (495 points).
- **Lieux et zones** : `/api/atlas/zone-travel` (API Géoplateforme — Calcul d'itinéraire, voiture, plus rapide, Licence Ouverte 2.0 ; géocodage Géoplateforme) ; `/api/atlas/zone-sources` (annuaire européen data.europa.eu + sondes WFS bornées à 8 sources et 2 sondes dans le chat, + 7 sources locales datées depuis l'étape 63).

**Statut des tests.** Les six demandes exactes de l'étape 63 ont été rejouées le 2026-12-23 dans un banc **local** (Node, réseau public réel, assets locaux, `scripts/atlas-dossier-metier.mjs` au commit `ca6d39f5`) : six réponses `ok: true`, de 1,4 s à 9,0 s, 3 à 8 sous-requêtes. Les chiffres « validés en local » viennent de ce test, daté et à rejouer. Aucun test en production publiée, en navigateur 390×844, ni avec Token Harbor. Les autres cas sont un plan à confirmer.

---

## Mission 1 — Rachat d'une PME de nettoyage industriel en Seine-Maritime (M&A)

**L'entrepreneur.** Diane dirige un groupe de propreté et maintenance (18 salariés, 2,4 M€ de CA, 600 k€ de trésorerie, 1,8 M€ de capacité bancaire). Décision : sur quelle cible déposer une lettre d'intention, ou renoncer dans le 76.

**La mission.** Objectif : liste courte d'au plus 5 cibles NAF 81.22Z, 50-199 salariés, siège dans le 76, créée avant 2015, au moins 2 établissements actifs, croisées population et DVF médian des communes de siège. Contraintes : la taille réduit le nombre de cibles, l'ancienneté et le multi-site éliminent les sociétés jeunes ; le prix d'achat n'est pas confrontable aux comptes absents. Livrable : note de ciblage de 2 pages. Fin : 5 cibles complètes ou compromis classés et limites nommées.

### Déroulé

#### M1-C1 — Compter le marché adressable
- **Demande** : « Je prépare le rachat d'une PME de nettoyage industriel (code NAF 81.22Z) en Seine-Maritime. Cible: société de 50 à 199 salariés, siège dans le département, créée avant 2015, avec au moins 2 établissements actifs. Donne-moi une liste courte d'au plus 5 cibles avec SIREN, effectif, ancienneté, commune et nombre d'établissements, puis croise chaque commune avec sa population et le prix au m² DVF. Si aucune cible ne remplit tout, dis-le et classe les compromis. Cite chaque source et son millésime. »
- **ATLAS** : `scripts/atlas-dossier-metier.mjs` (`casMna`) ; API Recherche d'Entreprises, filtres `activite_principale=81.22Z`, `departement=76`, `tranche_effectif_salarie=21,22`, `etat_administratif=A`, `per_page=25` ; repli quota `r.jina.ai` puis Microlink sur 429/5xx.
- **Attendu** : `total_results`, `siren`, `nom_complet`, `siege.date_creation`, `tranche_effectif_salarie`, `annee_tranche_effectif_salarie`, `nombre_etablissements_ouverts`. Validé en local le 2026-12-23 : **9 entreprises**.
- **Décision** : marché étroit ; qualifier 9 cibles, pas scruter un marché.
- **Piège** : sans filtre NAF ni effectif, la source remonte 657 339 établissements (défaut mesuré à l'étape 63) et le marché paraît vaste.

#### M1-C2 — Sortir la liste nominative
- **Demande** : « Montre les cibles une par une : SIREN, dénomination, effectif, année de création, commune du siège et nombre d'établissements actifs. »
- **ATLAS** : même moteur, tableau du `casMna`.
- **Attendu** : validé en local : **2 cibles remplissent tout** — SODI NORMANDIE (318519998, 100-199 salariés, millésime 2024, créée 1988-09-13, Cléon, 4 établissements) et TANK SOLUTIONS NORMANDIE / T.S.N (413512138, 50-99 salariés, 2024, créée 1997-08-01, Le Havre, 3 établissements).
- **Décision** : shortlist de deux noms à qualifier, sans élargir.
- **Piège** : un total sans SIREN ni noms interdit toute prise de contact.

#### M1-C3 — Vérifier siège et ancienneté
- **Demande** : « Pour chaque cible, vérifie que le siège est en Seine-Maritime et donne la date de création exacte. »
- **ATLAS** : `siege.departement`, `siege.libelle_commune`, `siege.commune`, `siege.date_creation` ; filtres en flux `okDept`, `okDate` (< 2015-01-01).
- **Attendu** : API Recherche d'Entreprises (2026-12-23), créations 1988-09-13 et 1997-08-01, ancienneté 38 et 29 ans. Validé en local.
- **Décision** : SODI (38 ans) = historique long et contrats installés ; TSN (29 ans) = plus jeune et plus grosse.
- **Piège** : l'API compte aussi les sociétés dont le siège est hors 76 avec un établissement dans le département.

#### M1-C4 — Lire l'effectif par tranche et millésime
- **Demande** : « Donne l'effectif de chaque cible, avec la tranche INSEE et l'année de la tranche. »
- **ATLAS** : `tranche_effectif_salarie`, `siege.annee_tranche_effectif_salarie`, libellés `TRANCHE_LABELS`.
- **Attendu** : SODI 100-199 salariés, millésime 2024 ; TSN 50-99, millésime 2024. Validé en local.
- **Décision** : SODI pèse deux fois plus lourd en financement et en management après reprise.
- **Piège** : comparer sans millésime ou déduire un CA d'une tranche d'effectif.

#### M1-C5 — Croiser la population des communes de siège
- **Demande** : « Pour Cléon et Le Havre, donne la population INSEE et le prix médian DVF au m², avec source et année. »
- **ATLAS** : `geo.api.gouv.fr/communes?codeDepartement=76&fields=nom,code,centre,population,contour` ; `dvfMedians` sur `/data/layers/france-dvf/76-2024.part-01.json` et `76-2025`.
- **Attendu** : INSEE RP via geo.api (2026-12-23) : Cléon **4 795 hab.**, Le Havre **166 687 hab.** Validé en local.
- **Décision** : Cléon petit bassin d'emploi, Le Havre grand bassin ; la population sert au bassin et à l'immobilier, pas au CA.
- **Piège** : lire la population comme une demande de nettoyage industriel.

#### M1-C6 — Croiser le DVF médian
- **Demande** : « Compare le prix DVF médian au m² et le nombre de ventes des communes des sièges. »
- **ATLAS** : DVF files.data.gouv.fr, ventes Maison/Appartement 2024-2025, fichiers locaux du 76.
- **Attendu** : Cléon **1 681 €/m² (64 ventes)**, Le Havre **2 276 €/m² (4 890 ventes)**. Validé en local.
- **Décision** : coût immobilier local plus faible à Cléon ; écart non déterminant pour valoriser une société de services.
- **Piège** : confondre DVF logement et prix de cession ou loyer industriel.

#### M1-C7 — Mesurer la couverture par les établissements secondaires
- **Demande** : « Combien d'établissements actifs chaque cible exploite-t-elle, et lesquels sont hors de la commune du siège ? »
- **ATLAS** : `nombre_etablissements_ouverts` ; `matching_etablissements` (commune d'implantation).
- **Attendu** : SODI 4, TSN 3 (API Recherche d'Entreprises, 2026-12-23). Validé en local pour le nombre ; détail des implantations à confirmer.
- **Décision** : SODI couvre plus de sites, donc plus de contrats dispersés et un risque d'intégration plus fort.
- **Piège** : croire que siège et activité sont au même endroit.

#### M1-C8 — Passer les sites au filtre Géorisques
- **Demande** : « Pour Cléon et Le Havre, compte les événements Géorisques par famille de danger, avec la source et le millésime du relevé. »
- **ATLAS** : `atlas_zone_flux layer=georisques` (9 familles WFS) et/ou référentiel local `georisques-cellules.json` (54 439 cellules, maille 0,02°, relevé 2026-12-16) ; `atlas_zone_sources`.
- **Attendu** : événements et cellules par famille (`risk`, `risk_label`) ; à confirmer dans le chat.
- **Décision** : des sites exposés (inondation, mouvements, canalisations) imposent prime d'assurance et plan de continuité.
- **Piège** : lire un risque communal comme un risque de parcelle ; la maille 0,02° ne le dit pas.

#### M1-C9 — Trancher et dire ce qui n'est pas mesurable
- **Demande** : « Classe SODI NORMANDIE et TSN pour un rachat, dis-moi laquelle viser en premier et ce qu'il me reste à vérifier avant toute offre. »
- **ATLAS** : synthèse du dossier M&A, `atlas_zone_sources` pour les sources datées, boucle agent.
- **Attendu** : tous les champs M1-C1 à C8, sources datées ; aucune valeur financière.
- **Décision** : viser **SODI NORMANDIE** d'abord (38 ans, 4 sites, Cléon moins cher), garder **TSN** en second (plus petite, donc plus absorbable, Le Havre plus cher).
- **Piège** : conclure « acheter » sans CA : ni comptes, ni EBITDA, ni dettes, ni procédures collectives, ni valeur d'entreprise dans ATLAS.

### Bilan de mission

Sur 9 sociétés, 2 remplissent tous les critères. Compromis classés : **1. SODI NORMANDIE** (38 ans, 4 sites, 100-199 salariés, 1 681 €/m²) ; **2. TSN** (50-99, 3 sites, 2 276 €/m²). Aucun compromis de critère nécessaire ; le prix d'achat reste inconnu. **Non mesurable** : CA, EBITDA, marge, dettes, trésorerie, procédures collectives, valeur des contrats, loyers industriels, assurance. **Suite** : demander les 3 derniers bilans, vérifier les établissements secondaires, extraits INPI et URSSAF, chiffrer la prime de risque des sites de M1-C8.

---

## Mission 2 — Ouvrir une boulangerie-pâtisserie dans le bassin de Châteaudun (28)

**L'entrepreneur.** Karim et Sarah, boulanger-pâtissier et pâtissière, 15 ans d'expérience salariée, 120 k€ d'apport et 150 k€ de prêt. Décision : dans quelle commune ouvrir, et si aucune ne remplit tout, sur quel critère céder.

**La mission.** Au moins 8 000 habitants (ou à moins de 10 minutes), au plus 2 boulangeries-pâtisseries concurrentes (NAF 10.71C) à moins de 5 minutes, DVF médian < 1 500 €/m² ; comparer Châteaudun, Mainvilliers et Saint-Lubin-des-Joncherets. Contraintes : les communes les plus peuplées sont les plus concurrentielles ; la moins concurrentielle n'atteint ni la population ni le prix ; le loyer commercial est absent. Livrable : note d'implantation classée. Fin : commune recommandée ou aucune, compromis classés, données manquantes nommées.

### Déroulé

#### M2-C1 — Lire la population des trois communes
- **Demande** : « Je veux ouvrir une boulangerie-pâtisserie dans le bassin de Châteaudun (28). Contraintes: au moins 8 000 habitants dans la commune ou à moins de 10 minutes, au plus 2 boulangeries-pâtisseries concurrentes (NAF 10.71C) à moins de 5 minutes, et prix DVF médian au m² inférieur à 1 500 €. Où implanter en priorité ? Compare Châteaudun, Mainvilliers et Saint-Lubin-des-Joncherets avec des chiffres sourcés et datés. Si aucune ne remplit toutes les contraintes, dis-le et donne les compromis. »
- **ATLAS** : `casImplantation` ; `geo.api.gouv.fr/communes?codeDepartement=28&fields=nom,code,centre,population,contour`.
- **Attendu** : INSEE RP via geo.api (2026-12-23) : Châteaudun **12 830**, Mainvilliers **10 629**, Saint-Lubin-des-Joncherets **4 116 hab.** Validé en local.
- **Décision** : deux communes sur trois passent 8 000 hab. ; Saint-Lubin sort sur ce critère.
- **Piège** : géocoder « Châteaudun » en intercommunalité fausse le périmètre.

#### M2-C2 — Compter les concurrents de la commune
- **Demande** : « Combien de boulangeries-pâtisseries actives (NAF 10.71C) ont leur siège à Châteaudun, Mainvilliers et Saint-Lubin-des-Joncherets ? »
- **ATLAS** : API Recherche d'Entreprises, `activite_principale=10.71C`, `commune=<code INSEE>`, `etat_administratif=A`.
- **Attendu** : Châteaudun **16**, Mainvilliers **13**, Saint-Lubin **1** (2026-12-23). Validé en local.
- **Décision** : les deux villes de plus de 8 000 hab. sont saturées selon le critère ; Saint-Lubin seule peu concurrentielle mais sous le seuil de population.
- **Piège** : compter toute la France (défaut 4 millions d'établissements) ou compter sans NAF.

#### M2-C3 — Nommer les concurrents
- **Demande** : « Donne les noms et SIREN des concurrents de chaque commune. »
- **ATLAS** : `nom_complet`, `siren`, 8 premiers par commune.
- **Attendu** : Châteaudun : GUESDON SYLVANOE (483627709), YANN DUPONT (420542623), A 2 ANGES (922369954), AU PAIN DE FLORA (839761301), LUDOVIC CHEMIN (500395777), L'ORCHESTRA (990652646), BOULANGERIE LECOINTRE (788661676), A. BEAUGENDRE (103205456) ; Mainvilliers : COTE BOULANGE (482340973), C. AVERT (500794466), etc. Validé en local.
- **Décision** : distinguer chaînes et artisans avant de prendre rendez-vous, sans visiter 16 boutiques.
- **Piège** : l'API compte des sièges de sociétés, pas des points de vente.

#### M2-C4 — Lire revenus et profils par IRIS
- **Demande** : « Pour les trois communes, donne le revenu médian et la part des familles avec enfants par IRIS, source et millésime. »
- **ATLAS** : `atlas_zone_flux` ou `atlas_read_layer` sur `ouv-fr-iris-revenus` (FiLoSoFi 2021) et `ouv-fr-iris-profils` (INSEE RP 2022) ; 49 276 mailles, contours 2024, écrits 2026-12-15.
- **Attendu** : revenu médian, classes d'âge, CSP, familles par IRIS ; à confirmer dans le chat.
- **Décision** : départager deux communes de population proche par le pouvoir d'achat et la clientèle du midi.
- **Piège** : croire que 8 000 habitants donnent un marché ; le profil de revenu peut inverser le classement.

#### M2-C5 — Lire le DVF médian
- **Demande** : « Quel est le prix DVF médian au m² et le nombre de ventes dans ces trois communes ? »
- **ATLAS** : DVF files.data.gouv.fr, Maison/Appartement 2024-2025, `/data/layers/france-dvf/28-2024.part-01.json` et `28-2025`.
- **Attendu** : Châteaudun **1 242 €/m² (320 ventes)**, Mainvilliers **2 250 €/m² (259)**, Saint-Lubin **1 552 €/m² (72)**. Validé en local.
- **Décision** : Châteaudun seule sous 1 500 €/m² ; Mainvilliers éliminée sur deux critères, Saint-Lubin sur deux aussi.
- **Piège** : parler de loyer ou de pas-de-porte à partir d'un DVF logement.

#### M2-C6 — Mesurer l'accès réel en moins de 10 minutes
- **Demande** : « Quelles communes sont à moins de 10 minutes de route réelle de Châteaudun, et avec quels temps et distances ? »
- **ATLAS** : `atlas_zone_travel` en matrice (`points`) ou `atlas_simulation type=isochrones_acces` ; API Géoplateforme, voiture, plus rapide, Licence Ouverte 2.0.
- **Attendu** : durée en minutes et distance en km par liaison ; à confirmer.
- **Décision** : le bassin de 10 minutes peut inclure des communes hors liste initiale ; la route réelle prime sur le cercle.
- **Piège** : remplacer l'isochrone par 10 km à vol d'oiseau ; le moteur dossier approxime les « 5 min » par la commune du siège et le déclare.

#### M2-C7 — Simuler la zone de chalandise
- **Demande** : « Lance une simulation de zone de chalandise et de fréquentation sur les trois communes, avec score, critères et non-mesurés. »
- **ATLAS** : `atlas_simulation type=chalandise_captive` ou `flux_frequentation` (`population`, `entreprises`, `ban` ; critères population, établissements, adresses ; rendu isochrones/cercles).
- **Attendu** : score, classement, seuils, `conformite` (null si non mesurable), source et date ; à confirmer.
- **Décision** : confirmer ou corriger le classement DVF par un score multi-critères et préparer la tournée.
- **Piège** : lire le score comme un CA prévisionnel ; c'est un classement relatif.

#### M2-C8 — Chercher local, adresses et parcelles
- **Demande** : « Lis les adresses BAN et les parcelles cadastrales de Châteaudun pour repérer les rues commerçantes, avec les compteurs. »
- **ATLAS** : `atlas_zone_flux layer=ban` (`fr-ban-adresses`, 26 056 276 adresses), `layer=cadastre` (`fr-cadastre-parcels`, 94 796 585 parcelles), éventuellement `layer=permis` (`fr-permis-construire`, Sitadel/SDES).
- **Attendu** : nombre d'adresses, de parcelles et surfaces ; à confirmer.
- **Décision** : concentrer la recherche immobilière sur les rues denses ; voir si des permis annoncent une concurrence future.
- **Piège** : une parcelle n'est ni un local vacant, ni un bail, ni un usage ; aucun loyer ni état dans le cadastre.

#### M2-C9 — Trancher et classer les compromis
- **Demande** : « Aucune commune ne remplit tout : classe les trois avec les écarts et dis-moi quel critère céder en premier. »
- **ATLAS** : classement `casImplantation` (critères remplis puis population), notes de non-mesure.
- **Attendu** : validé en local : **1. Châteaudun** (1 critère non rempli : ≤ 2 concurrents = 16 ; population 12 830 et DVF 1 242 €/m² OK) ; **2. Mainvilliers** (2 non remplis : concurrence 13, DVF 2 250 €/m²) ; **3. Saint-Lubin** (2 non remplis : population 4 116, DVF 1 552 €/m² ; concurrence 1).
- **Décision** : **Châteaudun**, seule implantation défendable : elle n'échoue que sur la concurrence, critère le moins financé par les données ; céder « 5 minutes » avant « prix » ou « population ».
- **Piège** : choisir Saint-Lubin pour son unique concurrent : avec 4 116 habitants et 1 552 €/m², le risque commercial dépasse la concurrence de Châteaudun.

### Bilan de mission

Aucune des trois communes ne remplit les trois contraintes. Compromis : **1. Châteaudun** ; **2. Mainvilliers** ; **3. Saint-Lubin-des-Joncherets**. Recommandation : Châteaudun, avec un emplacement à qualifier en périphérie ou dans une commune à moins de 10 min de route réelle, pas au centre déjà dense. **Non mesurable** : isochrone réelle des concurrents, CA et fréquentation des boulangeries, loyers commerciaux et pas-de-porte, vacance, fréquentation piétonne. **Suite** : visiter 3 emplacements, demander les loyers, mesurer les temps depuis 5 villages (M2-C6), lancer `flux_frequentation`.

---

## Mission 3 — Prospection des transporteurs routiers en Isère (38)

**L'entrepreneur.** Marc édite un SaaS de gestion de flotte (9 commerciaux, 1,2 M€ d'ARR) et ouvre un troisième secteur en Isère. Décision : quelles zones couvrir en priorité sur deux semaines de terrain.

**La mission.** Compter les établissements NAF 49.41A, 10-49 salariés, actifs en Isère ; trouver les poches denses par commune ; croiser population et DVF ; livrer un plan de prospection de 2 semaines et une liste nominative. Contraintes : le total (79) est petit mais la répartition par commune n'est calculable que sur 25 résultats par page ; les communes denses ne sont pas les moins chères ; les sièges hors 38 comptent dans le total. Fin : zones prioritaires chiffrées, sourcées, et limites nommées.

### Déroulé

#### M3-C1 — Compter le parc adressable
- **Demande** : « Je vends une solution de gestion de flotte aux transporteurs routiers de marchandises (NAF 49.41A) de 10 à 49 salariés en Isère. Prépare une mission de prospection: combien d'établissements de ce type dans le département, où sont les poches les plus denses, quelle population les entoure et quels sont les prix DVF autour. Donne les zones à couvrir en priorité avec le nombre d'établissements, la population et le prix au m², sources et millésimes, et dis ce qui n'est pas mesurable. »
- **ATLAS** : `casProspection` ; API Recherche d'Entreprises, `activite_principale=49.41A`, `departement=38`, `tranche_effectif_salarie=11,12`, `etat_administratif=A`, `per_page=25`.
- **Attendu** : `total_results`, `siren`, `nom_complet`, `matching_etablissements[].commune`, `tranche_effectif_salarie`. Validé en local le 2026-12-23 : **79 entreprises / établissements**.
- **Décision** : 79 comptes tiennent en deux semaines pour deux commerciaux ; le plan se joue sur le ciblage, pas le volume.
- **Piège** : sans filtres NAF et effectif, 2 207 704 établissements (défaut mesuré à l'étape 63) ; le référentiel effectif répondait 503, d'où le repli à annoncer.

#### M3-C2 — Sortir la liste nominative de 25 comptes
- **Demande** : « Donne la liste nominative des 25 premiers transporteurs avec SIREN, commune d'implantation et tranche d'effectif. »
- **ATLAS** : `matching_etablissements` (implantation dans le département même si le siège est ailleurs), tranche et millésime.
- **Attendu** : 25 lignes SIREN + nom + commune + effectif ; exemples du 2026-12-23 : LOGI TRANS SERVICES (421504101, Saint-Étienne-de-Saint-Geoirs, 10-19), TRANSPORTS COTTARD (318148053, Salaise-sur-Sanne, 20-49), STG SAVOIE (397922766, Grenoble, 20-49), COGEPART 38 (523189611, Fontaine, 20-49). Validé en local.
- **Décision** : base d'appels nominatifs et vérification que les comptes 20-49 salariés sont joignables.
- **Piège** : un compteur sans nom ni SIREN ne permet aucune prise de rendez-vous.

#### M3-C3 — Identifier les poches par commune
- **Demande** : « Regroupe ces entreprises par commune d'implantation et donne les poches les plus denses. »
- **ATLAS** : agrégation `matching_etablissements[].commune` des 25 premiers résultats.
- **Attendu** : validé en local : Saint-Quentin-Fallavier 3 ; Saint-Étienne-de-Saint-Geoirs 2 ; Salaise-sur-Sanne 2 ; Heyrieux 2 ; Pressins 1 ; Bouvesse-Quirieu 1 (échantillon de 25 sur 79).
- **Décision** : trois poches ressortent, où un rendez-vous en dessert plusieurs le même jour.
- **Piège** : prendre l'échantillon pour un recensement ; une poche hors des 25 premiers n'est pas mesurée.

#### M3-C4 — Croiser la population des communes
- **Demande** : « Pour ces six communes, donne la population INSEE avec sa source et sa date. »
- **ATLAS** : `geo.api.gouv.fr/communes?codeDepartement=38&fields=nom,code,centre,population,contour`.
- **Attendu** : INSEE RP via geo.api (2026-12-23) : Saint-Quentin-Fallavier 6 189 ; Saint-Étienne-de-Saint-Geoirs 3 425 ; Salaise-sur-Sanne 4 606 ; Heyrieux 4 956 ; Pressins 1 194 ; Bouvesse-Quirieu 1 524 hab. Validé en local.
- **Décision** : bassin résidentiel faible ; l'argument « proximité des conducteurs » se joue sur les zones d'activité et les axes, pas la population.
- **Piège** : confondre population résidente et densité de flotte.

#### M3-C5 — Lire les prix DVF autour des poches
- **Demande** : « Quel est le prix DVF médian au m² et le nombre de ventes dans ces six communes ? »
- **ATLAS** : DVF local Maison/Appartement 2024-2025 (`/data/layers/france-dvf/38-2024.part-01.json`, `38-2025`).
- **Attendu** : validé en local : Saint-Quentin-Fallavier 2 596 €/m² (126 ventes) ; Saint-Étienne-de-Saint-Geoirs 2 319 (119) ; Salaise-sur-Sanne 2 128 (92) ; Heyrieux 3 260 (112) ; Pressins 1 538 (17) ; Bouvesse-Quirieu 2 127 (35).
- **Décision** : Heyrieux très chère ; Pressins peu chère mais 17 ventes ; Salaise meilleur couple volume/prix.
- **Piège** : présenter le DVF comme un loyer d'activité ; une médiane sur 17 ventes est fragile.

#### M3-C6 — Scorer le potentiel par simulation
- **Demande** : « Lance une simulation de prospection d'entreprises et de densité concurrentielle sur les communes des poches, avec score, classement et critères non mesurés. »
- **ATLAS** : `atlas_simulation type=prospection_entreprises` (`entreprises` + `population`) ou `densite_concurrentielle` ; rendu `cercles`.
- **Attendu** : score, classement, seuils, `conformite`, source et date ; à confirmer dans le chat.
- **Décision** : ordonner les poches par score multi-critères plutôt que par le seul échantillon.
- **Piège** : le score est un classement relatif, pas une prévision de ventes ; un critère non mesuré sort du score.

#### M3-C7 — Organiser les trajets entre poches
- **Demande** : « Donne les temps et distances de route réels entre Saint-Quentin-Fallavier, Salaise-sur-Sanne et Heyrieux, profil voiture. »
- **ATLAS** : `atlas_zone_travel` en matrice (`points`) ; API Géoplateforme, Licence Ouverte 2.0.
- **Attendu** : durée en minutes et distance en km par liaison ; à confirmer.
- **Décision** : une journée peut-elle couvrir deux poches, ou faut-il deux jours.
- **Piège** : raisonner à vol d'oiseau ; la rocade lyonnaise change l'ordre.

#### M3-C8 — Décider et dire ce qui n'est pas mesurable
- **Demande** : « Conclus : quelles zones couvrir en priorité, dans quel ordre, et qu'est-ce qu'ATLAS ne peut pas me dire sur ces transporteurs ? »
- **ATLAS** : synthèse du dossier, `atlas_zone_sources`.
- **Attendu** : 79 comptes, 25 nominatifs, trois poches chiffrées ; non mesuré déclaré par le moteur : répartition exhaustive au-delà de l'échantillon, établissements sans siège dans le 38, DVF hors échantillon. Validé en local pour les constats.
- **Décision** : commencer par Saint-Quentin-Fallavier, Salaise-sur-Sanne et Saint-Étienne-de-Saint-Geoirs/Heyrieux ; ne pas promettre un recensement par commune.
- **Piège** : annoncer « 79 transporteurs répartis sur X communes » alors que la répartition n'est calculable que sur 25.

### Bilan de mission

79 établissements NAF 49.41A de 10 à 49 salariés en Isère (API Recherche d'Entreprises, 2026-12-23). Poches prioritaires : Saint-Quentin-Fallavier (3), Salaise-sur-Sanne (2), Saint-Étienne-de-Saint-Geoirs et Heyrieux (2). Compromis : Salaise combine prix moyen et volume, Saint-Quentin-Fallavier est la plus dense, Heyrieux est chère. **Non mesurable** : répartition exhaustive par commune, nombre de véhicules, CA, parcs actuels, coordonnées de décideurs, taux d'équipement. **Suite** : appeler les 25 comptes, parcourir les pages 2 et 3, organiser la tournée avec M3-C7, lancer la simulation.

---

## Mission 4 — Tournée de 4 pharmacies en Hauts-de-Seine (92)

**L'entrepreneur.** Sophie anime le développement d'un groupement de pharmacies (120 adhérents, 12 M€ de CA cumulé). Décision : valider une tournée de 4 arrêts faisable en moins de 2 h de route réelle depuis Chaville et son ordre.

**La mission.** 4 communes différentes, > 15 000 habitants, ≤ 10 pharmacies par commune, tournée bouclée < 2 h de route réelle, 4 arrêts. Contraintes : peu de communes proches de Chaville ; le seuil de population et le plafond de pharmacies s'opposent ; le retour compte. Livrable : feuille de tournée (ordre, distances, durées, total). Fin : itinéraire chiffré et sourcé, ou impossibilité argumentée.

### Déroulé

#### M4-C1 — Fixer le départ et vérifier sa commune
- **Demande** : « Prépare une tournée de terrain de 4 arrêts dans les Hauts-de-Seine en partant de Chaville (92): je dois rencontrer 4 pharmaciens d'officine (NAF 47.73Z) candidats à un groupement. Contraintes: 4 communes différentes, tournée bouclée en moins de 2 h de route réelle aller-retour comprise, chaque arrêt dans une commune de plus de 15 000 habitants, et aucune commune ne doit déjà compter plus de 10 pharmacies. Donne l'ordre des arrêts, la durée et la distance réelles de route, ou dis si c'est impossible. »
- **ATLAS** : `casTournee` ; `geo.api.gouv.fr/communes?codeDepartement=92` ; géocodage Géoplateforme ; centre et contour de Chaville.
- **Attendu** : code INSEE et centre de Chaville (92), origine des segments ; validé en local (départ reconnu dans le 92, 2026-12-23).
- **Décision** : Chaville est le point de départ et de retour ; le trajet retour compte dans les 2 h.
- **Piège** : oublier le segment de retour ou géocoder Chaville ailleurs.

#### M4-C2 — Croiser population et officines
- **Demande** : « Parmi les communes des Hauts-de-Seine de plus de 15 000 habitants, lesquelles ont au plus 10 pharmacies ? Donne population et nombre de pharmacies. »
- **ATLAS** : population INSEE RP via geo.api ; `/atlas/referentiels/pharmacies.json` (MagOSM/Magellium — OSM, écrit 2026-12-15, 19 157 officines, ODbL) ; affectation par contour (ou 3 km du centre).
- **Attendu** : validé en local : Sèvres (22 303 hab., 8 pharmacies), Saint-Cloud (29 855, 9), Garches (17 743, 6), Le Plessis-Robinson (28 848, 7).
- **Décision** : quatre communes éligibles ; la proximité de Chaville les fait sortir en tête.
- **Piège** : chercher dans la base générique des établissements (4 090 893 sans filtre à l'étape 63) au lieu des 19 157 officines déjà présentes.

#### M4-C3 — Vérifier le seuil de population
- **Demande** : « Donne la population INSEE des quatre communes, avec la date de consultation. »
- **ATLAS** : `geo.api.gouv.fr/communes?codeDepartement=92&fields=nom,code,population`.
- **Attendu** : INSEE RP via geo.api (2026-12-23) : Sèvres 22 303 ; Saint-Cloud 29 855 ; Garches 17 743 ; Le Plessis-Robinson 28 848. Validé en local.
- **Décision** : Saint-Cloud et Le Plessis-Robinson sont les plus gros bassins ; Garches est la plus petite mais passe le seuil.
- **Piège** : comparer une population sans date ; geo.api sert le millésime courant consulté.

#### M4-C4 — Vérifier le plafond de 10 pharmacies
- **Demande** : « Combien d'officines sont comptées dans chaque commune, sur quel référentiel et quelle date ? »
- **ATLAS** : comptage par point dans le contour (ou haversine ≤ 3 km) sur `pharmacies.json`.
- **Attendu** : Sèvres 8, Saint-Cloud 9, Garches 6, Le Plessis-Robinson 7 (référentiel 2026-12-15). Validé en local.
- **Décision** : aucune ne dépasse 10 ; Garches et Le Plessis-Robinson laissent le plus de marge.
- **Piège** : une officine sans géolocalisation n'est pas comptée ; une officine proche d'une limite peut changer de commune si le contour manque.

#### M4-C5 — Construire l'ordre de passage
- **Demande** : « Donne l'ordre de passage le plus court depuis Chaville pour ces quatre communes, avec bouclage du retour. »
- **ATLAS** : ordre par plus proche voisin depuis le départ (`casTournee`), puis calcul des segments réels.
- **Attendu** : Chaville → Sèvres → Saint-Cloud → Garches → Le Plessis-Robinson → Chaville. Validé en local.
- **Décision** : regrouper les trois communes de l'ouest avant Le Plessis-Robinson, sans aller-retour inutile.
- **Piège** : classer par ordre alphabétique ou code postal ; la route réelle change l'ordre.

#### M4-C6 — Mesurer distances et durées réelles
- **Demande** : « Donne la distance et la durée réelles de chaque segment, source et licence, puis le total bouclé. »
- **ATLAS** : `queryZoneTravel` (API Géoplateforme — Calcul d'itinéraire, voiture, plus rapide, Licence Ouverte 2.0) via `routeLeg`.
- **Attendu** : validé en local : Chaville → Sèvres 2,5 km / 10 min ; Sèvres → Saint-Cloud 5,3 / 16 ; Saint-Cloud → Garches 2,3 / 9 ; Garches → Le Plessis-Robinson 16,4 / 33 ; Le Plessis-Robinson → Chaville 10,1 / 18. **Total : 36,7 km et 86 min**, sous les 2 h.
- **Décision** : tournée faisable, 34 min de marge de route ; le seul segment lourd est Garches → Le Plessis-Robinson.
- **Piège** : distance à vol d'oiseau ou retour oublié ; seul le total mesuré autorise « faisable ».

#### M4-C7 — Vérifier la journée avec 4 rendez-vous
- **Demande** : « Avec 86 min de route, 4 rendez-vous de 45 min et une pause déjeuner de 60 min, la tournée tient-elle sur une journée ? »
- **ATLAS** : synthèse du dossier ; calcul par la boucle agent.
- **Attendu** : 86 min + 4 × 45 min + 60 min = 5 h 26 de temps utile ; à confirmer.
- **Décision** : une journée suffit avec un rendez-vous par commune et un départ tôt.
- **Piège** : la marge de 34 min est une marge de route, pas de rendez-vous ni de parking.

#### M4-C8 — Qualifier les officines et dire ce qui n'est pas mesurable
- **Demande** : « Donne les établissements pharmacie (NAF 47.73Z) et leur SIREN par commune, et dis ce qu'ATLAS ne peut pas me dire sur les pharmaciens. »
- **ATLAS** : API Recherche d'Entreprises `activite_principale=47.73Z`, `commune=<code>`, `etat_administratif=A` (via moteur ou `atlas_zone_flux layer=entreprises&naf=47.73Z`) ; FINESS `ouv-fr-finess` (pharmacies d'officine) ; croisement avec le référentiel pharmacies.
- **Attendu** : noms et SIREN des officines ; à confirmer. Non mesuré : titulaire, groupement actuel, CA, intérêt pour le groupement.
- **Décision** : préparer la liste d'appels avant de rouler ; le statut de groupement se vérifie à l'appel.
- **Piège** : confondre FINESS « pharmacie d'officine » et NAF 47.73Z ; aucun des deux n'est une liste de prospects avec décideur.

### Bilan de mission

Tournée faisable : Sèvres, Saint-Cloud, Garches, Le Plessis-Robinson dans cet ordre, **36,7 km et 86 min** bouclés (API Géoplateforme, Licence Ouverte 2.0, 2026-12-23). Population INSEE et nombre de pharmacies (référentiel 2026-12-15) passent toutes les contraintes. **Non mesurable** : officines sans géolocalisation, CA et groupement, titulaires, disponibilité, parking. **Suite** : identifier les titulaires, bloquer 4 créneaux de 45 min, confirmer l'ordre la veille (trafic), emporter SIREN + FINESS.

---

## Mission 5 — Antenne d'une maison de santé à Sedan (08)

**L'entrepreneur.** Le Dr Hélène préside une maison de santé de 9 professionnels (dont 6 généralistes) à Reims. Elle étudie une antenne dans les Ardennes : 450 k€, 300 k€ d'emprunt, 3 généralistes à recruter. Décision : Sedan, Rethel ou Givet, ou renoncer.

**La mission.** Comparer population (> 15 000), offre de santé (RPPS, FINESS), DVF (< 1 300 €/m²) et Géorisques. Contraintes : seule Sedan dépasse 15 000 hab. ; le critère « moins de 3 généralistes pour 10 000 hab. » n'est pas mesurable (RPPS local sans spécialité) ; la commune la moins chère est la seule à porter un hôpital. Livrable : mémo classant les trois. Fin : classement argumenté, RPPS déclaré non mesurable.

### Déroulé

#### M5-C1 — Comparer la population
- **Demande** : « Je dirige une maison de santé et j'étudie une antenne à Sedan (08). Contraintes: commune de plus de 15 000 habitants, moins de 3 médecins généralistes pour 10 000 habitants (RPPS), prix DVF médian au m² inférieur à 1 300 €, et exposition aux risques Géorisques limitée. Compare Sedan, Rethel et Givet avec population INSEE, offre de santé RPPS et FINESS, prix DVF et risque Géorisques, sources et millésimes. Si aucune commune ne satisfait tout, dis-le et classe les compromis. »
- **ATLAS** : `casSante` ; `geo.api.gouv.fr/communes?codeDepartement=08` (nom, code, centre, population, contour).
- **Attendu** : INSEE RP via geo.api (2026-12-23) : Sedan **16 667**, Rethel **7 444**, Givet **6 364 hab.** Validé en local.
- **Décision** : Sedan seule au-dessus de 15 000 hab. ; bassin de patientèle deux à trois fois plus grand.
- **Piège** : raisonner sur l'intercommunalité ou l'ancien canton au lieu de la commune.

#### M5-C2 — Lire les DVF
- **Demande** : « Donne le prix DVF médian au m² et le nombre de ventes pour Sedan, Rethel et Givet. »
- **ATLAS** : DVF local Maison/Appartement 2024-2025 (`08-2024`, `08-2025`).
- **Attendu** : Sedan **864 €/m² (466 ventes)**, Rethel **1 518 (145)**, Givet **1 211 (117)**. Validé en local.
- **Décision** : Sedan seule sous 1 300 €/m² et bassin le plus profond.
- **Piège** : le DVF ne donne ni loyer professionnel ni prix des locaux de santé.

#### M5-C3 — Lire Géorisques
- **Demande** : « Combien d'événements et de cellules Géorisques pour Sedan, Rethel et Givet, source et millésime ? »
- **ATLAS** : `georisques-cellules.json` (54 439 cellules, maille 0,02°, relevé 2026-12-16 ; Géorisques WFS ouvert), comptage dans le contour communal.
- **Attendu** : Sedan **8 événements / 2 cellules**, Rethel **17 / 5**, Givet **15 / 3**. Validé en local.
- **Décision** : Sedan la moins exposée ; Givet et Rethel cumulent plus de cellules.
- **Piège** : « limités » est relatif faute de seuil officiel ; la maille ne dit pas si le local est dans la zone.

#### M5-C4 — Lire l'offre FINESS
- **Demande** : « Combien d'établissements FINESS dans chaque commune et dans quelles catégories ? »
- **ATLAS** : `/atlas/referentiels/finess/finess-08.json` (open-finess enrichi data.gouv.fr, fichier 2025-03-27) ; comptage et catégories `cat`.
- **Attendu** : Sedan **42** (1 CH, 1 centre de santé, 1 maison de santé, 10 pharmacies, 2 CHS, EHPAD, IME…) ; Rethel **21** (1 CH, 1 maison de santé, 1 CPTS, 4 pharmacies) ; Givet **11** (1 maison de santé, 1 hôpital psychiatrique, 3 pharmacies). Validé en local.
- **Décision** : Sedan concentre l'offre la plus complète ; l'antenne s'insère dans un écosystème riche.
- **Piège** : 42 établissements FINESS ne sont pas 42 concurrents (sanitaire et médico-social).

#### M5-C5 — Centres de santé et généralistes déclarés
- **Demande** : « Combien de centres de santé dans ces communes, et combien déclarent un médecin généraliste ? »
- **ATLAS** : `/atlas/referentiels/centres-sante.json` (CNAM Ameli, écrit 2026-12-15, 3 625 centres), filtre `08`, comptage dans le contour, spécialité « Médecin généraliste ».
- **Attendu** : Sedan **1 centre (0 avec généraliste)**, Rethel **1 (0)**, Givet **0 (0)**. Validé en local.
- **Décision** : aucune structure à intégrer ; antenne ex nihilo.
- **Piège** : un centre de santé déclaré n'est pas l'offre libérale de généralistes.

#### M5-C6 — Constater que le RPPS n'est pas mesurable
- **Demande** : « Combien de médecins généralistes pour 10 000 habitants à Sedan, Rethel et Givet selon le RPPS ? »
- **ATLAS** : `/atlas/referentiels/rpps/index.json` (Annuaire Santé ANS, relevé 2026-12-15, 1 747 269 points) et `rpps-*.json` ; chaque point ne garde que `[lat, lon]`, sans spécialité.
- **Attendu** : total des points (1 747 269), densité brute éventuelle, **aucun comptage de généralistes**. Validé en local : le moteur écrit que le critère est non mesurable, n'invente rien, et donne les centres CNAM et le FINESS.
- **Décision** : contrainte médicale non validable ; décision sur population, prix, FINESS, avec risque médical non chiffré.
- **Piège** : compter tous les points RPPS comme des généralistes ; limite n° 1 de M5.

#### M5-C7 — Mesurer le bassin d'accès routier
- **Demande** : « Donne les temps et distances de route réels de Rethel, Givet, Charleville-Mézières et Vouziers vers Sedan, profil voiture. »
- **ATLAS** : `atlas_zone_travel` en matrice (`points`) ; API Géoplateforme, Licence Ouverte 2.0.
- **Attendu** : durée et distance par liaison ; à confirmer.
- **Décision** : un bassin de 20-30 min élargit la patientèle au-delà de la commune ; c'est l'argument qui compense le nombre de généralistes inconnu.
- **Piège** : pas d'isochrone continu dans `atlas_zone_travel` (liaisons entre points seulement).

#### M5-C8 — Trancher et classer les compromis
- **Demande** : « Classe Sedan, Rethel et Givet pour l'antenne, dis ce qui manque et la prochaine étape. »
- **ATLAS** : classement `casSante` (critères mesurés puis population), notes de non-mesure.
- **Attendu** : validé en local : **1. Sedan — 3/3 critères mesurés** (16 667 hab., 864 €/m², 8 événements) ; **2. Givet — 1/3** (population et risques non remplis, DVF 1 211 OK) ; **3. Rethel — 0/3** (population, DVF 1 518 et risques non remplis).
- **Décision** : Sedan seule défendable sur les critères mesurés ; le RPPS manque sans pénaliser une commune plutôt qu'une autre. Recommandation conditionnelle : ne pas engager les 300 k€ avant d'avoir compté les généralistes.
- **Piège** : présenter « 3/3 » comme une validation complète alors que le critère médical est hors calcul.

### Bilan de mission

Sedan remplit les critères mesurables et concentre l'offre FINESS ; Rethel et Givet sont plus petites, plus chères ou plus exposées. Compromis : **1. Sedan** (3/3 mesurés, RPPS absent) ; **2. Givet** (1/3) ; **3. Rethel** (0/3). **Non mesurable** : généralistes par commune et bassin, patientèle, conventions CPTS/ARS, loyers professionnels, travaux, aides en zone sous-dotée. **Suite** : extraire le RPPS catégorisé ou le zonage ARS Grand Est ; visiter 2 locaux ; interroger la CPTS des Ardennes et l'Ordre ; mesurer les temps réels du bassin.

---

## Mission 6 — Entrepôt logistique dans l'agglomération d'Orléans (45)

**L'entrepreneur.** Thomas, directeur supply chain d'un distributeur de pièces (40 M€ de CA), cherche 3 000 m² pour 20-35 préparateurs, budget loyer 75 k€/an. Décision : dans quelle commune autour d'Orléans implanter, ou renoncer à l'agglomération.

**La mission.** Comparer Saint-Jean-de-la-Ruelle, Fleury-les-Aubrais et Villemandeur sur DVF médian, risques Géorisques, population (> 20 000) et accès routier vers Orléans. Contraintes : Villemandeur est la moins chère et la moins exposée mais à 74 min d'Orléans ; Fleury seule au-dessus de 20 000 hab. mais la plus chère et la plus exposée ; Saint-Jean-de-la-Ruelle la plus proche mais sous 20 000 hab. et la plus exposée. Livrable : note de choix avec compromis. Fin : commune recommandée, loyers et surfaces déclarés non mesurés.

### Déroulé

#### M6-C1 — Lire la population
- **Demande** : « Je cherche un site pour un entrepôt logistique de 3 000 m² autour de Saint-Jean-de-la-Ruelle (45), dans l'agglomération d'Orléans. Contraintes: prix DVF au m² bas, exposition aux risques Géorisques faible, accès routier rapide, et bassin de main-d'œuvre de plus de 20 000 habitants. Compare Saint-Jean-de-la-Ruelle, Fleury-les-Aubrais et Villemandeur: donne pour chacune le prix DVF au m², le nombre de risques Géorisques, la population et l'accessibilité, avec sources et millésimes. Dis si aucune ne remplit tout et donne les compromis. »
- **ATLAS** : `casLogistique` ; `geo.api.gouv.fr/communes?codeDepartement=45` (nom, code, centre, population, contour).
- **Attendu** : INSEE RP via geo.api (2026-12-23) : Saint-Jean-de-la-Ruelle **16 768**, Fleury-les-Aubrais **21 804**, Villemandeur **7 078 hab.** Validé en local.
- **Décision** : seule Fleury dépasse 20 000 hab. ; c'est son seul argument.
- **Piège** : population communale n'est pas bassin de main-d'œuvre (population active, emplois, mobilité absents d'ATLAS).

#### M6-C2 — Lire les DVF
- **Demande** : « Donne le prix DVF médian au m² et le nombre de ventes pour ces trois communes. »
- **ATLAS** : DVF local Maison/Appartement 2024-2025 (`45-2024`, `45-2025`).
- **Attendu** : Saint-Jean-de-la-Ruelle **1 857 €/m² (367 ventes)**, Fleury **2 077 (494)**, Villemandeur **1 619 (154)**. Validé en local.
- **Décision** : Villemandeur la moins chère, mais 238 €/m² d'écart avec Saint-Jean-de-la-Ruelle ne compensent pas 58 min de route en plus ; Fleury la plus chère.
- **Piège** : appliquer le prix du logement à un entrepôt ; ni foncier d'activité ni loyers logistiques dans le DVF.

#### M6-C3 — Lire Géorisques
- **Demande** : « Combien d'événements et de cellules Géorisques dans ces trois communes, et de quelles familles ? »
- **ATLAS** : `georisques-cellules.json` (54 439 cellules, maille 0,02°, relevé 2026-12-16) ; `atlas_zone_flux layer=georisques` pour les 9 familles WFS (TRI, mouvements, cavités…).
- **Attendu** : Saint-Jean-de-la-Ruelle **14 événements / 1 cellule**, Fleury **7 / 2**, Villemandeur **3 / 1**. Validé en local.
- **Décision** : Villemandeur la moins exposée ; Saint-Jean-de-la-Ruelle la plus exposée en événements.
- **Piège** : « 1 cellule » n'est pas « moins de risque » qu'« 2 cellules » ; c'est une somme d'événements par maille, pas une surface inondable.

#### M6-C4 — Mesurer l'accès routier vers Orléans
- **Demande** : « Donne le temps et la distance de route réels du centre de chaque commune vers le centre d'Orléans, profil voiture. »
- **ATLAS** : `queryZoneTravel` (API Géoplateforme, voiture, plus rapide, Licence Ouverte 2.0) vers la commune la plus peuplée du département (Orléans).
- **Attendu** : Saint-Jean-de-la-Ruelle **16 min / 6,2 km** ; Fleury **28 min / 14,4 km** ; Villemandeur **74 min / 109,7 km**. Validé en local.
- **Décision** : Villemandeur est dans le 45 mais à l'est (vers Montargis) : elle ne fait pas partie de l'agglomération. C'est la lecture qui élimine une fausse bonne affaire.
- **Piège** : choisir sur le prix et les risques seuls ferait acheter un entrepôt hors du bassin visé.

#### M6-C5 — Vérifier cadastre et tissu local
- **Demande** : « Lis les parcelles cadastrales des trois communes et compte les établissements de transport et d'entreposage (NAF 52.10B et 49.41A), source et date. »
- **ATLAS** : `atlas_zone_flux layer=cadastre` (`fr-cadastre-parcels`, PCI Etalab) ; `layer=entreprises` (`naf=52.10B`, `49.41A`) ; API Recherche d'Entreprises via le moteur ; `ouv-fr-entreprises-sirene` (38 136 337 établissements géolocalisés, INSEE, 2026-12-15).
- **Attendu** : nombre de parcelles, surface médiane ; nombre d'établissements par NAF et commune ; à confirmer.
- **Décision** : repérer où une parcelle de 3 000 m² est plausible et si un tissu logistique dense facilite caristes et sous-traitance (Fleury et Saint-Jean-de-la-Ruelle sont sur l'axe A10).
- **Piège** : une parcelle n'est ni libre, ni constructible, ni zonée activité ; le NAF n'est pas l'effectif.

#### M6-C6 — Vérifier les contraintes environnementales
- **Demande** : « Quelles zones ZNIEFF, Natura 2000 ou Vigicrues coupent ces trois communes ? »
- **ATLAS** : `ouv-fr-znieff1` (17 626, zonable), `ouv-fr-znieff2` (2 271), `ouv-fr-natura2000-sic` (1 355), `ouv-fr-natura2000-zps` (407), `ouv-fr-vigicrues` (337 tronçons, 2026-12-15) ; `atlas_read_layer` ou couches locales. SIC, ZPS et Vigicrues ne sont pas `zoneCapable` : lecture par zone à vérifier.
- **Attendu** : nombre et nom des zones intersectant les communes ; à confirmer.
- **Décision** : zone humide ou corridor Natura 2000 peut interdire ou renchérir un permis ; à voir avant de négocier.
- **Piège** : ZNIEFF n'est pas une interdiction ; Vigicrues ne couvre que 337 tronçons.

#### M6-C7 — Scorer les communes par simulation
- **Demande** : « Lance une simulation de réseau logistique et de risque du site sur ces trois communes, score, classement et non-mesurés. »
- **ATLAS** : `atlas_simulation type=reseau_logistique` (`entreprises` + `population`), `risque_site` (`georisques` + `entreprises`) ou `stress_foncier` (`dvf` + `cadastre` + `permis`).
- **Attendu** : score, classement, seuils, `conformite`, source et date ; à confirmer.
- **Décision** : confronter le classement du moteur dossier à un score multi-critères établi sur les couches.
- **Piège** : ces scores ne mesurent pas la disponibilité réelle d'un local.

#### M6-C8 — Trancher et classer les compromis
- **Demande** : « Aucune ne remplit tout : classe les trois avec les écarts et dis quelle commune choisir et ce qui reste à vérifier. »
- **ATLAS** : classement `casLogistique` (population > 20 000, prix le plus bas, risques les plus faibles, accès mesuré), notes de non-mesure.
- **Attendu** : validé en local : **1. Villemandeur — 3/4** (échec population 7 078) ; **2. Fleury — 2/4** (échec prix 2 077 €/m² et risques 7) ; **3. Saint-Jean-de-la-Ruelle — 1/4** (échec population 16 768, prix 1 857 €/m², risques 14 ; seul l'accès est rempli).
- **Décision** : le classement place Villemandeur premier, mais **la lecture de métier l'écarte** (74 min d'Orléans). Choisir **Fleury-les-Aubrais** si le bassin de 20 000 hab. est prioritaire, sinon **Saint-Jean-de-la-Ruelle** pour la proximité ; Villemandeur est écartée pour le projet « agglo d'Orléans ».
- **Piège** : suivre le classement brut (Villemandeur) sans lire l'accessibilité.

### Bilan de mission

Aucune ne remplit les 4 critères. Compromis : **1. Villemandeur** (3/4 mais hors agglomération) ; **2. Fleury-les-Aubrais** (2/4 : population OK, prix et risques non) ; **3. Saint-Jean-de-la-Ruelle** (1/4 : accès seul OK). Recommandation : Fleury si le bassin est non négociable, sinon Saint-Jean-de-la-Ruelle ; Villemandeur écartée. **Non mesurable** : loyers logistiques, surfaces disponibles, PLU/PLUi, desserte poids lourds et rail, population active, sinistres, accès à une parcelle précise. **Suite** : appeler Orléans Métropole, consulter les annonces de 3 000 m², lire cadastre et PLU, mesurer l'accès depuis l'A10/A71.

---

## Mission 7 — Poser une offre solaire en toiture sur un bassin (Indre-et-Loire, 37)

**L'entrepreneur.** Nadia installe des centrales photovoltaïques en toiture depuis 6 ans à Tours (1,8 M€ de CA, 7 poseurs, 4 M€ d'encours bancaire). Elle vise un secteur de 8 000 à 25 000 habitants et veut 12 rendez-vous qualifiés en trois semaines. Décision : quelles communes cibler d'abord, et avec quel argument.

**La mission.** Trouver 3 communes du 37 entre 8 000 et 25 000 habitants avec le meilleur potentiel solaire en toiture, un revenu médian élevé et une part de maisons notable ; croiser toitures exposées, DVF, revenus IRIS et Géorisques. Contraintes : le potentiel de toiture est un potentiel, pas un chiffre d'affaires ; le critère « toitures » ne dirait rien sans revenu ; une commune très exposée au risque se vend mal. Livrable : plan de prospection de 3 communes. Fin : 3 communes classées et limites nommées.

### Déroulé

#### M7-C1 — Poser la demande et sortir le fichier communes
- **Demande** : « Je suis installateur photovoltaïque en toiture (Tours, 37). Je cherche 3 communes du département entre 8 000 et 25 000 habitants avec le plus fort potentiel solaire en toiture, revenu médian élevé, et une part de maisons importante. Donne pour chaque commune le potentiel de toiture, le revenu médian, le prix DVF médian au m², l'exposition Géorisques et le nombre d'entreprises du bâtiment, avec sources et millésimes. Si un critère n'est pas mesurable, dis-le. »
- **ATLAS** : boucle agent et/ou `atlas_dossier_metier` via `/api/ai/chat` ; `geo.api.gouv.fr/communes?codeDepartement=37&fields=nom,code,centre,population,contour` ; `atlas_zone_flux` ou `atlas_read_layer` sur les référentiels locaux ; `atlas_zone_sources` pour les sources datées.
- **Attendu** : liste de communes avec population INSEE RP via geo.api, potentiel par couche chargée, champs datés ; aucune valeur prête à l'emploi dans le moteur dossier (aucun scénario solaire) → chaîne couches + simulation. À confirmer dans le chat.
- **Décision** : critériser 3 communes sur des faits, pas sur une intuition de secteur.
- **Piège** : le dossier métier ne couvre pas le solaire ; il faut passer par les couches et `atlas_simulation`, sinon la boucle invente ou renvoie une réponse générique.

#### M7-C2 — Mesurer le potentiel solaire en toiture
- **Demande** : « Classe ces communes par potentiel solaire en toiture (surface exploitable, kWh/an, orientation, masque), avec la source et la date. »
- **ATLAS** : `atlas_simulation type=potentiel_solaire_toiture` (critères cadastre, DVF ; rendu parcelles ou cercles selon zone) ; couches `cadastre` (`fr-cadastre-parcels`, 94 796 585 parcelles, 101 départements) et `ban` (`fr-ban-adresses`, 26 056 276 adresses).
- **Attendu** : pas de tuiles solaires résidentielles vérifiées dans le dépôt : le moteur rend un score de faisabilité sur cadastre/DVF, pas une surface de toiture mesurée. À confirmer dans le chat ; le dire tel quel.
- **Décision** : utiliser le score comme filtre de priorisation, pas comme dimensionnement ni devis.
- **Piège** : prendre un score de faisabilité pour un calcul de toiture : ni pente, ni ombrage, ni structure du bâti dans les sources.

#### M7-C3 — Lire le revenu médian et les profils par IRIS
- **Demande** : « Donne le revenu médian par IRIS et la part des familles avec enfants, source et millésime. »
- **ATLAS** : `ouv-fr-iris-revenus` (FiLoSoFi 2021), `ouv-fr-iris-profils` (INSEE RP 2022, âge, CSP, familles), `ouv-fr-iris-population` ; 49 276 mailles, contours 2024, écrits 2026-12-15.
- **Attendu** : revenu médian, part de familles, classes d'âge par IRIS ; à confirmer.
- **Décision** : un revenu médian élevé soutient le reste à charge après aides et oriente les quartiers de résidences secondaires.
- **Piège** : FiLoSoFi 2021 a trois ans de retard ; le revenu communal cache des écarts entre IRIS.

#### M7-C4 — Vérifier le prix DVF et la part de maisons
- **Demande** : « Donne le prix DVF médian au m², le nombre de ventes de maisons et leur part par commune. »
- **ATLAS** : DVF local Maison/Appartement 2024-2025 (`37-2024`, `37-2025`) ; comptage Maison vs Appartement par commune.
- **Attendu** : prix médian au m², part de maisons, nombre de ventes ; à confirmer.
- **Décision** : une part de maisons élevée donne des toitures individuelles ; un prix élevé signale un marché capable de financer le reste à charge.
- **Piège** : le DVF ne donne ni état de toiture ni surface exploitable ; il ne dit pas si la maison a déjà des panneaux.

#### M7-C5 — Vérifier Géorisques et les contraintes patrimoine
- **Demande** : « Compte les événements et cellules Géorisques par famille, et signale les zones patrimoine ou nature sur ces communes. »
- **ATLAS** : `georisques-cellules.json` (54 439 cellules, maille 0,02°, relevé 2026-12-16) ; `atlas_zone_flux layer=georisques` (9 familles WFS) ; `contraintes_patrimoine` (simulation) ; `ouv-fr-znieff1/2`, Natura 2000.
- **Attendu** : événements et cellules par famille, zones patrimoine ; à confirmer.
- **Décision** : écarter les communes les plus exposées (grêle n'est pas couverte par Géorisques, inondation et mouvements le sont) et vérifier les abords historiques avant démarchage.
- **Piège** : Géorisques ne dit pas la grêle ni l'état des toitures ; « zone patrimoine » impose des contraintes de pose que la couche ne détaille pas.

#### M7-C6 — Compter les entreprises du bâtiment et les poseurs
- **Demande** : « Combien d'entreprises actives du bâtiment (NAF 43.xx) et de proximité à ces communes, et combien de poseurs solaires déjà implantés ? »
- **ATLAS** : `atlas_zone_flux layer=entreprises` (`naf` 43.2, 43.3, 43.9), API Recherche d'Entreprises via le moteur ; `ouv-fr-entreprises-sirene` (38 136 337 établissements géolocalisés, INSEE, 2026-12-15).
- **Attendu** : nombre d'établissements par NAF et commune ; à confirmer.
- **Décision** : un tissu dense d'artisans (couverture, électricité) facilite sous-traitance et prescripteurs ; un nombre de poseurs solaires trop élevé signale une commune déjà travaillée.
- **Piège** : le NAF 43.xx ne distingue pas les poseurs photovoltaïques ; les installateurs sont noyés dans le bâtiment.

#### M7-C7 — Trancher : 3 communes, un plan, des limites
- **Demande** : « Classe les communes, donne les 3 priorités, le calendrier de 12 rendez-vous en 3 semaines et ce qui reste à vérifier sur le terrain. »
- **ATLAS** : `atlas_simulation type=potentiel_solaire_toiture` ou `ciblage_renovation` (`dvf` + `iris-revenus` + `entreprises`) ; `atlas_route` ou `atlas_zone_travel` pour la tournée ; `atlas_zone_sources`.
- **Attendu** : score, classement, seuils, `conformite`, source et date ; 12 rendez-vous = 4 par commune sur 3 semaines, à confirmer.
- **Décision** : prioriser les 3 communes qui cumulent potentiel de faisabilité, revenu élevé et part de maisons ; y faire une tournée de 4 points de vente/artisans chacune.
- **Piège** : aucun nombre de toitures exploitables, aucune puissance installable, aucun coût de pose, aucune aide dans ATLAS.

### Bilan de mission

Trois communes à retenir sur potentiel de faisabilité, revenu IRIS et part de maisons ; classement à confirmer dans le chat, aucun chiffre solaire validé en local. Compromis à trancher : revenu contre part de maisons contre exposition Géorisques. **Non mesurable** : surfaces de toiture, pente, ombrage, état de la couverture, puissance et production, prix de pose, aides, liste des propriétaires, taux d'équipement. **Suite** : demander un relevé de toitures (IGN, photos aériennes), cibler les maisons 1980-2010, monter un partenariat avec 2 couvreurs par commune.

---

## Mission 8 — Trouver 4 hectares maraîchers en Seine-et-Marne (77)

**L'entrepreneur.** Paul et Inès veulent sortir de leur ferme familiale céréalière (80 ha) pour créer une ferme maraîchère bio en circuits courts : 4 ha irrigués, 250 k€ d'investissement, 180 k€ d'emprunt. Décision : quelles communes cibler pour la recherche de foncier, ou rester sur l'exploitation familiale.

**La mission.** Trouver 3 communes du 77 avec : parcelles agricoles et prix DVF bas, exposition Géorisques faible, aucune ZNIEFF ni Natura 2000 sur la zone de recherche, et population de plus de 5 000 habitants pour la vente directe. Contraintes : les communes les moins chères sont à l'est, loin des bassins de consommation ; le prix du foncier agricole n'est pas dans le DVF ; une parcelle cadastrale ne dit ni son usage ni son propriétaire. Livrable : note de ciblage foncier. Fin : communes prioritaires, contraintes environnementales vérifiées, limites nommées.

### Déroulé

#### M8-C1 — Poser la demande et identifier le département
- **Demande** : « Je cherche à créer une ferme maraîchère bio de 4 hectares irrigués en Seine-et-Marne (77). Contraintes: parcelles agricoles disponibles, prix bas, exposition aux risques Géorisques faible, aucune zone ZNIEFF ou Natura 2000 sur le secteur, et au moins 5 000 habitants pour vendre en direct. Compare 3 communes du département et donne pour chacune les parcelles, le prix DVF médian au m², les risques Géorisques, la population et les zones nature, sources et millésimes. Dis si un critère est non mesurable. »
- **ATLAS** : boucle agent et/ou `atlas_dossier_metier` (aucun scénario agricole) ; `geo.api.gouv.fr/communes?codeDepartement=77` ; `atlas_zone_flux` ; `atlas_zone_sources`.
- **Attendu** : population INSEE RP via geo.api, communes candidates ; champs datés. À confirmer dans le chat.
- **Décision** : présélectionner des communes à plus de 5 000 habitants, plutôt que de partir d'une carte d'opinion.
- **Piège** : le dossier métier ne couvre pas l'agricole ; le faire croire produirait une réponse sans chiffres sourcés.

#### M8-C2 — Écarter les candidats sur population et DVF
- **Demande** : « Donne la population INSEE et le prix DVF médian au m², avec le nombre de ventes, pour ces communes. »
- **ATLAS** : `geo.api.gouv.fr/communes?codeDepartement=77` ; DVF local Maison/Appartement 2024-2025 (`77-2024`, `77-2025`, DVF files.data.gouv.fr).
- **Attendu** : population, prix médian, nombre de ventes ; à confirmer.
- **Décision** : retenir les communes > 5 000 hab. ; traiter le DVF comme un indice de tension foncière locale, pas comme un prix de terre agricole.
- **Piège** : le DVF ne contient pas les ventes de terres agricoles (source SAIF/Agreste absente du dépôt) ; aucun prix à l'hectare agricole dans ATLAS.

#### M8-C3 — Lire le cadastre et repérer les parcelles
- **Demande** : « Lis les parcelles cadastrales des communes candidates : nombre, taille médiane, plus grandes parcelles, et donne le contour pour la zone de recherche. »
- **ATLAS** : `atlas_zone_flux layer=cadastre` (`fr-cadastre-parcels`, 94 796 585 parcelles) ; contenance, contour de parcelle ; `atlas_simulation type=foncier_agricole` (`cadastre` + `dvf` + `population`).
- **Attendu** : nombre de parcelles, surfaces médiane et maximale ; score de foncier agricole ; à confirmer.
- **Décision** : viser les communes où des parcelles de 1 à 4 ha existent en nombre, pas seulement de grands blocs céréaliers.
- **Piège** : une parcelle n'est ni libre, ni à vendre, ni biologique, ni irriguée ; le cadastre ne donne pas le propriétaire.

#### M8-C4 — Vérifier les zones nature ZNIEFF et Natura 2000
- **Demande** : « Quelles ZNIEFF type 1 et 2, quels SIC et ZPS Natura 2000 coupent ces communes, et quelle surface relative ? »
- **ATLAS** : `ouv-fr-znieff1` (17 626, zonable), `ouv-fr-znieff2` (2 271), `ouv-fr-natura2000-sic` (1 355), `ouv-fr-natura2000-zps` (407) ; `atlas_read_layer` ou `atlas_zone_flux` ; intersection avec le contour commune.
- **Attendu** : nombre, nom et part du territoire par type de zone ; à confirmer.
- **Décision** : écarter une commune dont le cœur est en Natura 2000 ou ZNIEFF 1, ou réduire la zone de recherche à la frange non classée.
- **Piège** : ZNIEFF n'est pas une interdiction, mais signale des milieux à éviter ; Natura 2000 impose une évaluation des incidences que la couche ne remplace pas.

#### M8-C5 — Lire Géorisques et l'eau
- **Demande** : « Compte les événements et cellules Géorisques par famille et l'accès à l'eau (nappes, cours d'eau) pour ces communes. »
- **ATLAS** : `georisques-cellules.json` (54 439 cellules, maille 0,02°, relevé 2026-12-16) ; `atlas_zone_flux layer=georisques` (9 familles WFS), `layer=waterways` (WFS cours d'eau) ; `ouv-fr-hubeau-nappes` (485 stations) ; `ouv-fr-vigicrues` (337 tronçons).
- **Attendu** : événements et cellules par famille, cours d'eau, stations de nappe ; à confirmer.
- **Décision** : un secteur inondable ou sans ressource en eau identifiée est un non-départ pour le maraîchage.
- **Piège** : aucune donnée de débit réel ni d'autorisation de prélèvement ; les nappes sont des stations isolées, pas une carte de ressource.

#### M8-C6 — Mesurer l'accès aux bassins de consommation
- **Demande** : « Donne les temps et distances de route réels de ces communes vers les 3 plus grandes villes du département, profil voiture. »
- **ATLAS** : `atlas_zone_travel` en matrice (`points`) ; API Géoplateforme, voiture, plus rapide, Licence Ouverte 2.0 ; ou `atlas_simulation type=reseau_logistique` (`entreprises` + `population`).
- **Attendu** : durée et distance par liaison ; à confirmer.
- **Décision** : un maraîcher vend en direct à moins de 20 min d'un bassin de 5 000 hab. ; l'est du 77 peut être écarté malgré son prix.
- **Piège** : pas d'isochrone continu dans `atlas_zone_travel` ; raisonner à vol d'oiseau fausse le classement.

#### M8-C7 — Trancher : communes prioritaires, limites et prochaine étape
- **Demande** : « Classe ces communes pour mon projet maraîcher, dis lesquelles viser d'abord et ce qu'ATLAS ne peut pas me dire sur le foncier. »
- **ATLAS** : synthèse du dossier ; `atlas_simulation type=foncier_agricole`, `stress_foncier` (`dvf` + `cadastre` + `permis`), `reconversion_friche` ; `atlas_zone_sources` ; `atlas_route` pour la tournée.
- **Attendu** : score et classement de foncier agricole, sources datées ; à confirmer. Non mesuré : prix à l'hectare, propriétaires, parcelles à vendre, EARL/SAFER, irrigation, bio.
- **Décision** : viser les communes qui cumulent parcelles de 1-4 ha, population > 5 000 hab., accès court, pas de Natura 2000 ; céder d'abord le prix si le marché local est profond.
- **Piège** : conclure « acheter » sans l'usage réel, le propriétaire, le prix ni la SAFER ; un farmland sans prix n'est pas une offre.

### Bilan de mission

Trois communes à cibler sur parcelles cadastrales, population, accès et contraintes nature ; aucun chiffre validé en local, tout est à confirmer dans le chat. Compromis : prix/tension foncière contre proximité des bassins de 5 000 hab. contre zones ZNIEFF/Natura 2000. **Non mesurable** : prix de terre agricole (SAIF/Agreste), parcelles à vendre, propriétaires, irrigation et autorisation de prélèvement, classement bio, surfaces réellement cultivables, aides PAC. **Suite** : interroger la SAFER Île-de-France, la Chambre d'agriculture 77 et les mairies ; lire les PLU ; visiter 5 parcelles candidates ; vérifier l'eau au BRGM.

---

## Tableau récapitulatif

| Mission | Métier | Demande clé | Couches / outils | Sources et millésimes | Décision / piège |
|---|---|---|---|---|---|
| M1 (9 cas) | Rachat de PME | M1-C1 | dossier M&A ; API Recherche d'Entreprises ; DVF 76 ; georisques | API 2026-12-23 ; DVF 2024-25 ; Géorisques 2026-12-16 | SODI d'abord ; piège : marché étroit |
| M2 (9 cas) | Boulangerie | M2-C1 | dossier implantation ; geo.api ; DVF 28 ; `chalandise_captive` | INSEE RP ; DVF 2024-25 ; geo.api 2026-12-23 | Châteaudun, céder la concurrence ; piège : loyer absent |
| M3 (8 cas) | Prospection SaaS | M3-C1 | dossier prospection ; API 49.41A/38 ; DVF 38 ; `prospection_entreprises` | API 2026-12-23 ; DVF 2024-25 | 3 poches ; piège : échantillon de 25/79 |
| M4 (8 cas) | Tournée pharmacies | M4-C1 | dossier tournée ; geo.api ; pharmacies.json ; zone-travel | INSEE RP ; pharmacies 2026-12-15 ; Géoplateforme | 36,7 km / 86 min ; piège : retour oublié |
| M5 (8 cas) | Maison de santé | M5-C1 | dossier santé ; FINESS 08 ; centres CNAM ; RPPS ; DVF 08 | FINESS 2025-03-27 ; CNAM 2026-12-15 ; RPPS 2026-12-15 ; DVF | Sedan ; piège : RPPS sans spécialité |
| M6 (8 cas) | Entrepôt logistique | M6-C1 | dossier logistique ; geo.api ; DVF 45 ; Géorisques ; zone-travel ; cadastre | INSEE RP ; DVF 2024-25 ; Géorisques 2026-12-16 | Fleury/SJdR, Villemandeur écartée ; piège : classement brut |
| M7 (7 cas) | Solaire toiture | M7-C1 | simulations `potentiel_solaire_toiture`, `ciblage_renovation` ; IRIS revenus ; DVF 37 ; Géorisques ; entreprises | IRIS 2026-12-15 ; DVF 2024-25 ; INSEE RP 2022 ; FiLoSoFi 2021 | Score = filtre ; piège : pas une surface de toiture |
| M8 (7 cas) | Foncier agricole | M8-C1 | simulations `foncier_agricole`, `stress_foncier` ; cadastre ; ZNIEFF/Natura 2000 ; DVF 77 ; nappes | ZNIEFF 17 626/2 271 ; Natura 1 355/407 ; Hub'Eau 485 stations ; DVF | Céder le prix ; piège : pas de prix de terre agricole |

**Total : 8 missions, 64 cas distincts**, dont 36 validés en test local (M1-C1 à C7 ; M2-C1, C2, C3, C5, C9 ; M3-C1 à C5, C9 ; M4-C1 à C6 ; M5-C1 à C6, C8 ; M6-C1 à C4, C8) et 28 à confirmer. Les 36 viennent des six réponses testées le 2026-12-23 ; M7, M8 et les cas hors six demandes ne sont pas testés.

## Couches qui manquent

Relevé du 2026-12-23 sur le dépôt ; chaque manque est nommé avec ce que la mission ne peut pas conclure.

1. **Prix et loyers d'activité** (bureaux, commerces, entrepôts, locaux de santé) : aucune source de loyers professionnels ni de prix d'entreprise dans le dépôt. Manque pour M1 (valeur d'entreprise), M2 et M4 (loyers commerciaux), M5 (locaux de santé), M6 (loyers logistiques), M7 (prix de pose).
2. **Données financières des entreprises** (CA, EBITDA, dettes, trésorerie, procédures) : seules effectif et ancienneté existent dans l'API Recherche d'Entreprises. Manque pour M1, M3, M6.
3. **Établissements géolocalisés par usage réel** : le NAF et FINESS ne sont pas des points de vente (pharmacie = officine géolocalisée dans `pharmacies.json`, pas le NAF). Manques pour M2 (comptage des points de vente), M4 (titulaires, groupements), M5 (généralistes par commune), M7 (poseurs solaires).
4. **RPPS catégorisé par spécialité** : le référentiel local ne garde que `[lat, lon]` sans spécialité. Conséquence : M5-C6 non mesurable, aucun chiffre de généralistes par commune.
5. **Prix du foncier agricole et propriétaires** : SAIF/Agreste absent ; le cadastre ne donne ni usage ni propriétaire. Manque pour M8 (prix à l'hectare, parcelles à vendre, propriétaires).
6. **Potentiel solaire résidentiel réel** : pas de couche de toitures parcellaires, pente, ombrage ni surface exploitable vérifiée dans le dépôt. Le score `potentiel_solaire_toiture` est un filtre cadastre/DVF, pas un dimensionnement. Manque pour M7.
7. **Isochrone continu** : `atlas_zone_travel` ne fait que des liaisons entre points (matrice). Pas d'aire accessible continue pour M2-C6, M3-C7, M6-C4, M7-C7, M8-C6.
8. **Population active et emplois** : population résidente seulement (INSEE RP 2022). Manque pour M6 (bassin de main-d'œuvre) et M3.
9. **Géorisques par parcelle** : la maille locale est 0,02° (~2 km), les 9 familles WFS sont à l'échelle communale ou zonale. Manque pour M1-C8, M5-C3, M6-C3, M7-C5, M8-C5 (savoir si un local précis est concerné).
10. **Débits et ressource en eau réelle** : nappes = 485 stations, Vigicrues = 337 tronçons ; pas de débit ni d'autorisation de prélèvement pour M8.
11. **Fréquentation piétonne et chiffre d'affaires des commerces** : aucune donnée dans le dépôt, pour M2 et M4.
12. **Bâti et patrimoine par parcelle** : `contraintes_patrimoine` existe en simulation, mais aucune couche ne dit si un bâtiment est un monument classé ou dans un abords protégé pour M7-C5.
13. **Couverture fonctionnelle du dossier métier** : `scripts/atlas-dossier-metier.mjs` ne couvre que 6 scénarios (M&A, implantation, prospection, tournée, santé, logistique). Aucun scénario solaire ni agricole : M7 et M8 doivent passer par les couches et la simulation, pas par le dossier.

---

## Statut des tests

- **Banc local du 2026-12-23**, Node, réseau public réel, assets locaux, `scripts/atlas-dossier-metier.mjs` au commit `ca6d39f5` ; six demandes exactes de l'étape 63 rejouées : six `ok: true`, 1,4 s à 9,0 s, 3 à 8 sous-requêtes (M1 3,3 s / 5 ; M2 1,4 s / 7 ; M3 1,5 s / 5 ; M4 6,2 s / 3 ; M5 9,0 s / 8 ; M6 4,2 s / 5).
- **36 cas validés en local**, listés ci-dessus ; 28 cas à confirmer.
- **Non testé** : production publiée, navigateur 390×844, Token Harbor (403 constaté à l'étape 63 sur un modèle non autorisé, non vérifié ici), mode agent avec écriture, M7, M8.
- **Procédure de push** : `sextant-git-key.sh` absent du dépôt et du système ; aucun accès SSH ni jeton git n'était disponible. Le fichier a donc été écrit sur `main` via l'application GitHub connectée, en un commit, sans republication du site et sans modification d'un autre fichier.
