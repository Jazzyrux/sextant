# ATLAS — simulations paramétrables (10 000 cas B2B, pièces 2 et 3)

Le catalogue de 10 000 cas (`docs/ATLAS-CAS-10000.md`, pièce 1) porte pour chaque cas un bloc `simulation` : un type parmi **42**, des paramètres (zone, niveau, seuils, filtres, critère de score), un rendu parmi **7 modes**. **Les 42 types produisent un résultat réel** depuis que `veille_marches` est reliée à la couche publiée `marches-publics-boamp` (étape 17). Cette pièce ajoute **un seul moteur partagé**, les exports **GeoJSON** et **PDF**, et les **contrôles qualité** sur un échantillon aléatoire de 1 000 cas. Aucun chiffre n'est inventé : quand une source manque, la réponse est un **blocage numéroté, nommé et chiffré**.

## Ce qui a été ajouté

| Fichier | Rôle |
| --- | --- |
| `src/layers/atlas/simulationPrimitives.js` | 7 primitives pures : `maille`, `score`, `classement`, `seuils`, `isochrone`, `reseau`, `tournee`, plus `haversineKm`, `RENDER_MODES`, `SEUIL_METRIQUES`. |
| `src/layers/atlas/simulationEngine.js` | Recettes des 42 types (`SIMULATION_TYPES`), extracteurs réels (`EXTRACTEURS`), pipeline unique (`runSimulationEngine`), légende choroplèthe réutilisée de `choropleth.js`, modèle de rendu des 7 modes. |
| `src/layers/atlas/simulationExport.js` | Exports purs : CSV normalisé (BOM, CRLF, blocages puis classement) et livrable texte lisible ; nom de fichier daté (`.csv`, `.txt`, `.geojson`, `.pdf`). |
| `src/layers/atlas/simulationGeoJson.js` | Export GeoJSON RFC 7946 pur par mode de rendu : mailles en `Polygon`, points classés, cercles, anneaux d'isochrones, nœuds/arcs de réseau, tournée `LineString` + arrêts ; métadonnées `atlas` (cas, score, sources, blocages). |
| `src/layers/atlas/simulationPdf.js` | Livrable PDF 1.4 pur sans dépendance : en-tête du cas, score et seuils, blocages chiffrés, aperçu vectoriel du rendu, légende, tableau classé, sources réelles, pagination. |
| `scripts/atlas-simulation.mjs` | Route Worker `GET|HEAD /api/atlas/simulation` (`cas` ou `type`, `zone`/`bbox`, `niveau`, `rendu`, `seuils`, `filtres`, `critere_score`, `sources`, `format=json|csv|texte|geojson|pdf`). Résolution des territoires français par code INSEE exact (`geo.api.gouv.fr`), sources interrogées en parallèle. |
| `src/layers/atlas/simulationQualite.js` + `scripts/atlas-simulation-qualite.mjs` + `scripts/run-atlas-simulation-qualite.mjs` | Tirage aléatoire reproductible (graine), agrégation des résultats réels et blocages par source, code, type et famille de territoire ; route Worker `GET|HEAD /api/atlas/simulation-qualite` (`sample`, `parType`, `types`, `seed`) et script CLI. |
| `public/atlas/simulation.js` + `.css` | Panneau `#panel-simulation`, aperçu SVG, légende, tableau classé, exports CSV, texte, GeoJSON et PDF, rendu des 7 modes sur le globe (desktop et mobile). |
| `scripts/site-worker.mjs`, `scripts/atlas-http.mjs`, `scripts/atlas-ai-catalog.mjs` | Branchement Worker et middleware, outil IA `atlas_simulation`, skill `atlas:simulation`, route ajoutée au catalogue d'outils. |
| `public/atlas/catalogue-cas.js/.css` | Bouton **« Lancer la simulation »** sur chaque carte de cas ; il appelle `ATLAS_SIMULATION.runCase(id, cas)`. |
| `public/atlas/ai-workspace.js` | Intention locale « Lance la simulation ATL-00051 » / « simulation &lt;type&gt; » : exécute la route, rend une carte avec score, blocages et liens d'export, bouton « Ouvrir la simulation ». Carte structurée aussi pour l'outil IA `atlas_simulation`. |
| `index.html`, `public/atlas/app.js` | Chargement du script/style et appel `window.ATLAS_SIMULATION?.draw(ctx)` dans la boucle de rendu du globe. |
| `tests/atlas-simulations-engine.test.mjs`, `tests/atlas-simulations.test.mjs`, `tests/atlas-ai-workspace.test.mjs`, `tests/atlas-etape19-qualite.test.mjs` | Tests moteurs/primitives, cas réel DVF chiffré, 42/42 types, 7 rendus VM desktop/mobile, route HTTP avec GeoJSON/PDF réels, Worker, panneau, bouton catalogue, chat IA, échantillon qualité et agrégation. |

## Une seule logique partagée

```
cas du catalogue (ou paramètres libres)
        │
        ▼
scripts/atlas-simulation.mjs
  ├─ chargement du cas via loadCaseCatalogue(env) (route catalogue existante)
  ├─ bbox : paramètre bbox, sinon résolution officielle geo.api.gouv.fr (département, commune, EPCI par code INSEE), sinon géocodage réel zone-travel?q= ; un territoire étranger est bloqué explicitement (pas de géocodage France erroné)
  ├─ collecte des couches requises en parallèle : zoneFluxRoute (layer=...), wfsZoneRoute, zonesRoute (layer=marches-publics-boamp), zoneTravelRoute?points= (matrice), zoneReferentialsRoute?name=naf
  └─ runSimulationEngine({type, bbox, seuils, filtres, rendu, couches, wfs, zones, chargerVoyage})
        ├─ contrôle des sources requises → blocages numérotés si manquante
        ├─ primitiveMaille (grille réelle sur la bbox, extracteurs par couche)
        ├─ primitiveScore (normalisation min-max pondérée et orientée)
        ├─ primitiveClassement (rangs)
        ├─ primitiveSeuils (seuils applicables ; seuils non mesurés listés)
        ├─ primitiveIsochrone / primitiveTournee (matrice de trajet réelle, si la recette l'exige)
        └─ primitiveReseau (graphe k-plus-proches sur points réels)
        │
        ▼
résultat : {ok, statut, score, tableau, rendu, sources, blocages, exports...}
```

- **Zéro doublon** : le front n'applique aucun filtre ni calcul métier ; il affiche le JSON de la route, dessine `rendu` et télécharge `?format=csv|texte|geojson|pdf`. Les exports GeoJSON et PDF traduisent le même `result` sans recalcul métier. Le CSV réutilise `csvEscape` du catalogue. La légende réutilise `choropleth.js`.
- **Zéro hardcode de chiffres** : les seules constantes sont les recettes (critères, poids, couches requises, rendu par défaut) et des règles de calcul explicites (grille, bornes de seuils).

## Les 7 primitives

| Primitive | Calcul | Sortie |
| --- | --- | --- |
| `maille` | Répartit les objets réels dans une grille `n×n` sur la bbox (6×6 par défaut, 8×8 si maille IRIS/quartier), cumule compteurs, sommes, moyennes, dérive `densite_pour_10000`. | cellules occupées, métriques, exemples |
| `score` | Normalise chaque critère min-max sur les mailles, applique poids et sens (`max`/`min`). | score 0–100 par maille + scores par critère |
| `classement` | Trie par score décroissant (ou clé choisie), numérote sans modifier les entrées. | `rang` |
| `seuils` | Applique les seuils numériques du cas via `SEUIL_METRIQUES` ; un seuil non mesuré est **déclaré non applicable** (aucun vrai/faux silencieux). | `conforme`, `seuils_evalues`, `resume.non_applicables` |
| `isochrone` | Classe des points réels dans des anneaux de minutes calculés par la matrice `zone-travel` réelle ; mesure le rayon réel atteint. | `centre`, `anneaux` (minutes, rayon_km, nombre), `points` |
| `reseau` | Construit un graphe k-plus-proches (k ≤ 3) par distance orthodromique réelle entre nœuds. | `noeuds` (degré, centralité), `arcs`, `composantes`, `densite` |
| `tournee` | Plus proche voisin sur la matrice de trajet réelle (durée puis distance), plafonné à `MAX_TRAVEL_POINTS=6`. | `arrets` ordonnés, `legs`, `distance_km`, `duree_min` |

## Les 7 modes de rendu

| Mode | Ce que le panneau et le globe dessinent |
| --- | --- |
| `carte_choroplethe` | Mailles colorées par classe choroplèthe (5 classes quantiles). |
| `isochrones` | Centre réel, anneaux de rayon réel (km → pixels via la projection du globe), mailles atteintes. |
| `cercles` | Cercles proportionnels à `sqrt(valeur/max)` (rayon relatif). |
| `heatmap` | Mailles colorées avec intensité `valeur/max` (alpha borné). |
| `reseau` | Nœuds réels, arcs réels, taille selon la centralité. |
| `tableau_classe` | Points classés colorés par classe + tableau classé dans le panneau. |
| `tournee` | Polyligne des arrêts dans l'ordre de passage, numérotés. |

Le rendu globe utilise la même projection que `app.js` (globes et mode `Carte`), avec `window.ATLAS_EXPERIENCE.focusZone` (ou `ATLAS_SET_CAMERA`) pour cadrer la zone. Le panneau affiche aussi un aperçu SVG réel construit depuis `rendu` (utile sans attendre le canvas).

## Correspondance des 42 types

Colonnes : type du catalogue, libellé, primitives utilisées, couches réelles requises (`wfs:` = flux WFS), rendu par défaut. Toutes les recettes passent par le même pipeline ; les critères et poids sont dans `SIMULATION_TYPES` (`simulationEngine.js`).

| Type | Libellé | Primitives | Couches | Rendu par défaut |
| --- | --- | --- | --- | --- |
| `implantation_point` | Score d'implantation multi-critères | maille, score, classement, seuils | entreprises, population, dvf | `carte_choroplethe` |
| `chalandise_captive` | Zone de chalandise et captation | maille, score, classement, isochrone, seuils | population, entreprises | `isochrones` |
| `densite_concurrentielle` | Densité et pression concurrentielle | maille, score, classement, seuils | entreprises, population | `cercles` |
| `isochrones_acces` | Accessibilité isochrone | maille, score, classement, isochrone, seuils | population, entreprises | `isochrones` |
| `tournee_terrain` | Tournée de terrain optimisée | maille, score, classement, tournee, seuils | entreprises, ban | `tournee` |
| `reseau_logistique` | Réseau logistique et flux | maille, score, classement, reseau, seuils | entreprises, population | `reseau` |
| `stress_foncier` | Pression et disponibilité foncière | maille, score, classement, seuils | dvf, cadastre, permis | `carte_choroplethe` |
| `potentiel_solaire_toiture` | Potentiel solaire sur toiture | maille, score, classement, seuils | cadastre, entreprises | `heatmap` |
| `risque_site` | Exposition aux risques d'un site | maille, score, classement, seuils | georisques, entreprises | `heatmap` |
| `franchise_maillage` | Maillage de franchise et cannibalisation | maille, score, classement, reseau, seuils | entreprises, population, dvf | `cercles` |
| `prospection_entreprises` | Prospection d'entreprises ciblées | maille, score, classement, seuils | entreprises, population | `cercles` |
| `zap_artificialisation` | Veille artificialisation et ZAN | maille, score, classement, seuils | permis, cadastre | `carte_choroplethe` |
| `permis_pipeline` | Pipeline de permis et projets | maille, score, classement, seuils | permis | `tableau_classe` |
| `vacance_logement` | Repérage de vacance et potentiel | maille, score, classement, seuils | dvf, cadastre | `carte_choroplethe` |
| `mixite_locative` | Équilibre et mixité locative | maille, score, classement, seuils | dvf, population | `carte_choroplethe` |
| `mobilite_employes` | Accessibilité emploi et bassin de main-d’œuvre | maille, score, classement, isochrone, seuils | population, entreprises | `isochrones` |
| `charge_voirie` | Charge de voirie et accès livraisons | maille, score, classement, reseau, seuils | entreprises, ban, wfs:roads | `heatmap` |
| `acces_sante` | Accès aux soins et offre médicale | maille, score, classement, isochrone, seuils | population, entreprises | `isochrones` |
| `resilience_approvisionnement` | Résilience d'approvisionnement | maille, score, classement, reseau, seuils | entreprises, population | `reseau` |
| `foncier_agricole` | Foncier agricole et friches | maille, score, classement, seuils | cadastre, dvf | `carte_choroplethe` |
| `contraintes_patrimoine` | Contraintes patrimoniales et environnementales | maille, score, classement, seuils | georisques, cadastre | `carte_choroplethe` |
| `reconversion_friche` | Reconversion de friche ou site | maille, score, classement, seuils | cadastre, georisques, dvf | `cercles` |
| `tarification_zoned` | Tarification zonée | maille, score, classement, seuils | population, dvf | `carte_choroplethe` |
| `maintenance_parc` | Maintenance et tournées de parc | maille, score, classement, tournee, reseau, seuils | entreprises, ban | `tournee` |
| `couverture_equipements` | Couverture en équipements et services | maille, score, classement, seuils | entreprises, population | `heatmap` |
| `scoring_risque` | Scoring territorial de risque | maille, score, classement, seuils | georisques, dvf, population | `tableau_classe` |
| `benchmark_territoires` | Benchmark et classement de territoires | maille, score, classement, seuils | population, dvf, entreprises | `tableau_classe` |
| `simulation_choc` | Simulation de choc et scénarios | maille, score, classement, seuils | dvf, entreprises, population | `tableau_classe` |
| `allocation_budget` | Allocation budgétaire multi-territoires | maille, score, classement, seuils | population, dvf, entreprises | `tableau_classe` |
| `calibrage_rh` | Calibrage RH et vivier local | maille, score, classement, isochrone, seuils | population, entreprises | `cercles` |
| `veille_concurrentielle` | Veille concurrentielle et ouvertures | maille, score, classement, reseau, seuils | entreprises, ban | `reseau` |
| `flux_frequentation` | Estimation de fréquentation | maille, score, classement, isochrone, seuils | population, entreprises, ban | `heatmap` |
| `accessibilite_pmr` | Accessibilité PMR et mobilité réduite | maille, score, classement, isochrone, seuils | population, ban | `isochrones` |
| `batiments_vacants` | Détection de bâtiments vacants | maille, score, classement, seuils | cadastre, dvf | `carte_choroplethe` |
| `dynamique_prix` | Dynamique des prix immobiliers | maille, score, classement, seuils | dvf | `carte_choroplethe` |
| `ciblage_renovation` | Ciblage rénovation énergétique | maille, score, classement, seuils | cadastre, dvf, population | `carte_choroplethe` |
| `stress_hydrique` | Stress hydrique et eau | maille, score, classement, seuils | georisques, population | `heatmap` |
| `dernier_km` | Logistique du dernier kilomètre | maille, score, classement, isochrone, reseau, seuils | entreprises, ban | `isochrones` |
| `veille_marches` | Veille marchés publics et actualités | maille, score, classement, seuils | `marches-publics-boamp` (route zones) | `tableau_classe` |
| `tourisme_flux` | Flux touristiques et saisonnalité | maille, score, classement, seuils | population, entreprises, dvf | `heatmap` |
| `controle_urbanisme` | Contrôle réglementaire et urbanisme | maille, score, classement, seuils | permis, cadastre | `carte_choroplethe` |
| `reseau_partenaires` | Réseau de partenaires et fournisseurs | maille, score, classement, reseau, seuils | entreprises, ban | `reseau` |

**Chiffres clés** : **42 types couverts**, **42/42 types produisent un résultat réel** sur données branchées (7 rendus par défaut couverts), **7 primitives**, **7 modes de rendu**, **10 000 cas lançables** via `?cas=ATL-xxxxx`. `veille_marches` lit la couche publiée `marches-publics-boamp` (491 objets réels dans le dépôt) via `/api/atlas/zones?layer=marches-publics-boamp&bbox=...` ; sans couche ou sans objet dans la bbox, elle renvoie un blocage `zones:marches-publics-boamp` chiffré. Les contrôles qualité de l'étape 19 mesurent les résultats réels et les sources encore bloquées (section suivante).

## Contrôles qualité des 10 000 cas (étapes 19 à 21)

La route `GET|HEAD /api/atlas/simulation-qualite` et le script `scripts/run-atlas-simulation-qualite.mjs` exécutent chacun des cas tirés par la **même route réelle** `/api/atlas/simulation` (aucune logique dupliquée, aucun résultat simulé) et agrègent les résultats par territoire, par type, par source et par code de blocage (et par pays depuis l'étape 20 : `parPays`, filtre `scope=metropole|dom|etranger` après tirage).

- **Échantillon** : `1000` cas sur `10000`, tirage aléatoire reproductible (`seed=20261217`), stratifié par famille de territoire avec au moins 100 cas par famille (`France métropolitaine` 704, DOM 114, étranger 182).
- **Mode par type** : `?parType=100` (ou `--parType=100`) tire 100 cas par type, soit 4 200 cas pour les 42 types ; `types=...` cible un ou plusieurs types (tests, rapport réduit).
- **Exécutions comparées** : avant = 2026-12-17 04:36:01 UTC (étape 19, commit `eebe2acd`) ; après réparations = 2026-12-17 06:35:49 UTC (étapes 18, 20 et 21 fusionnées, même échantillon de 1000 cas, même graine `20261217`, même mode stratifié). Un relevé intermédiaire du 05:29:56 UTC, avant fusion de l’étape 20, donnait 314 résultats réels et 686 blocages ; le relevé final ci-dessous inclut l’étranger de l’étape 20. Les cas d’un même territoire sont exécutés groupés pour partager les caches, sans changer le tirage ni les calculs.

### Résultats réels et blocages — avant / après

| Indicateur | Avant (étape 19) | Après (étapes 18, 20 et 21) | Évolution |
| --- | ---: | ---: | ---: |
| Résultats réels (`statut=resultat`) | 169 (16,9 %) | 406 (40,6 %) | +237 cas, +23,7 pts |
| Blocages nommés et chiffrés (`statut=bloque`) | 831 (83,1 %) | 594 (59,4 %) | −237 cas, −23,7 pts |
| Erreurs techniques (HTTP/exception) | 0 (0 %) | 0 (0 %) | 0 |
| **Total échantillon** | **1000 (100 %)** | **1000 (100 %)** | — |

| Territoire | Cas | Réels avant | Réels après | Bloqués avant | Bloqués après | Taux avant | Taux après |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| France métropolitaine | 704 | 118 | 247 | 586 | 457 | 16,8 % | 35,1 % |
| DOM | 114 | 51 | 65 | 63 | 49 | 44,7 % | 57 % |
| Étranger | 182 | 0 | 94 | 182 | 88 | 0 % | 51,6 % |
| **Total** | **1000** | **169** | **406** | **831** | **594** | **16,9 %** | **40,6 %** |

### Blocages par source — avant / après

| Source | Cas avant | Cas après | Évolution | Codes après |
| --- | ---: | ---: | ---: | --- |
| `zone-flux:entreprises` | 347 | 339 | −8 | `source_bloquee` (339) |
| `zone-flux:population` | 296 | 296 | 0 | `source_bloquee` (296) |
| `zone-flux:permis` | 81 | 88 | +7 | `source_bloquee` (88) |
| `zone-flux:dvf` | 0 | 55 | +55 | `source_bloquee` (55) |
| `zone-flux:cadastre` | 173 | 46 | −127 | `source_bloquee` (46) |
| `zone-flux` | 3 | 12 | +9 | `points_insuffisants` (9), `zone_vide` (3) |
| `wfs-zone:roads` | 3 | 3 | 0 | `source_bloquee` (3) |
| `zones:marches-publics-boamp` | 1 | 1 | 0 | `source_indisponible` (1) |
| `zone-flux:ban` | 142 | 0 | −142 | — |
| `zone-travel:geocode` | 182 | 0 | −182 | — |

### Blocages par code — avant / après

| Code | Cas avant | Cas après | Occurrences avant | Occurrences après |
| --- | ---: | ---: | ---: | ---: |
| `source_bloquee` | 645 | 581 | 1042 | 827 |
| `points_insuffisants` | 0 | 9 | 0 | 9 |
| `zone_vide` | 3 | 3 | 3 | 3 |
| `source_indisponible` | 1 | 1 | 1 | 1 |
| `geocodage_zone_bloque` | 182 | 0 | 182 | 0 |

### Résultats par type de simulation — avant / après

| Type | Cas | Réels avant | Réels après | Bloqués après | Taux avant | Taux après |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `dynamique_prix` | 15 | 15 | 15 | 0 | 100 % | 100 % |
| `veille_marches` | 25 | 20 | 24 | 1 | 80 % | 96 % |
| `batiments_vacants` | 22 | 1 | 20 | 2 | 4,5 % | 90,9 % |
| `foncier_agricole` | 23 | 1 | 20 | 3 | 4,3 % | 87 % |
| `vacance_logement` | 22 | 0 | 19 | 3 | 0 % | 86,4 % |
| `charge_voirie` | 15 | 3 | 12 | 3 | 20 % | 80 % |
| `contraintes_patrimoine` | 26 | 0 | 19 | 7 | 0 % | 73,1 % |
| `reconversion_friche` | 22 | 1 | 16 | 6 | 4,5 % | 72,7 % |
| `densite_concurrentielle` | 26 | 9 | 13 | 13 | 34,6 % | 50 % |
| `franchise_maillage` | 18 | 9 | 9 | 9 | 50 % | 50 % |
| `prospection_entreprises` | 21 | 5 | 10 | 11 | 23,8 % | 47,6 % |
| `risque_site` | 34 | 11 | 16 | 18 | 32,4 % | 47,1 % |
| `isochrones_acces` | 26 | 6 | 12 | 14 | 23,1 % | 46,2 % |
| `acces_sante` | 30 | 6 | 13 | 17 | 20 % | 43,3 % |
| `chalandise_captive` | 29 | 5 | 12 | 17 | 17,2 % | 41,4 % |
| `reseau_logistique` | 27 | 5 | 11 | 16 | 18,5 % | 40,7 % |
| `reseau_partenaires` | 38 | 0 | 15 | 23 | 0 % | 39,5 % |
| `calibrage_rh` | 28 | 5 | 11 | 17 | 17,9 % | 39,3 % |
| `flux_frequentation` | 19 | 2 | 7 | 12 | 10,5 % | 36,8 % |
| `dernier_km` | 30 | 0 | 11 | 19 | 0 % | 36,7 % |
| `couverture_equipements` | 28 | 5 | 10 | 18 | 17,9 % | 35,7 % |
| `stress_hydrique` | 29 | 7 | 10 | 19 | 24,1 % | 34,5 % |
| `mobilite_employes` | 30 | 3 | 10 | 20 | 10 % | 33,3 % |
| `resilience_approvisionnement` | 25 | 5 | 8 | 17 | 20 % | 32 % |
| `mixite_locative` | 22 | 7 | 7 | 15 | 31,8 % | 31,8 % |
| `potentiel_solaire_toiture` | 13 | 0 | 4 | 9 | 0 % | 30,8 % |
| `implantation_point` | 20 | 6 | 6 | 14 | 30 % | 30 % |
| `veille_concurrentielle` | 20 | 1 | 6 | 14 | 5 % | 30 % |
| `accessibilite_pmr` | 27 | 3 | 8 | 19 | 11,1 % | 29,6 % |
| `tournee_terrain` | 24 | 2 | 7 | 17 | 8,3 % | 29,2 % |
| `tarification_zoned` | 21 | 6 | 6 | 15 | 28,6 % | 28,6 % |
| `scoring_risque` | 25 | 7 | 7 | 18 | 28 % | 28 % |
| `controle_urbanisme` | 23 | 0 | 6 | 17 | 0 % | 26,1 % |
| `maintenance_parc` | 21 | 3 | 5 | 16 | 14,3 % | 23,8 % |
| `allocation_budget` | 17 | 3 | 3 | 14 | 17,6 % | 17,6 % |
| `benchmark_territoires` | 23 | 4 | 4 | 19 | 17,4 % | 17,4 % |
| `ciblage_renovation` | 25 | 0 | 4 | 21 | 0 % | 16 % |
| `simulation_choc` | 19 | 2 | 3 | 16 | 10,5 % | 15,8 % |
| `tourisme_flux` | 16 | 1 | 2 | 14 | 6,3 % | 12,5 % |
| `zap_artificialisation` | 26 | 0 | 3 | 23 | 0 % | 11,5 % |
| `permis_pipeline` | 26 | 0 | 2 | 24 | 0 % | 7,7 % |
| `stress_foncier` | 24 | 0 | 0 | 24 | 0 % | 0 % |

**Lecture** : les 406 résultats réels après réparations viennent tous de routes ATLAS réelles ; les 594 blocages restent tous expliqués par une source nommée et des compteurs mesurés, avec **0 erreur technique**. Les gains viennent des réparations France des étapes 18 et 21 et du branchement étranger de l’étape 20 : `zone-travel:geocode` (182 → 0), `zone-flux:ban` (142 → 0), `zone-flux:cadastre` (173 → 46) et `zone-flux:entreprises` (347 → 339) reculent ; l’étranger passe de 0 à 94 résultats réels sur 182 (51,6 %). Les sources encore bloquées dans cet échantillon sont `zone-flux:entreprises` (339), `zone-flux:population` (296), `zone-flux:permis` (88), `zone-flux:dvf` (55), `zone-flux:cadastre` (46), `zone-flux` (12), `wfs-zone:roads` (3), `zones:marches-publics-boamp` (1) ; le streaming WFS de l’étape 21 sécurise les couches administratives linéaires sans changer ces blocages simulation. Le relevé étranger détaillé de l’étape 20 donne 87 résultats réels sur 182 à son propre passage ; l’écart avec 94 vient de la disponibilité variable des sources publiques amont (Overpass, Banque mondiale), chaque cas non abouti restant bloqué et chiffré.

### Causes corrigées côté moteur (étape 19)

- `veille_marches` était bloquée `source_non_branchee` (41/42) ; elle lit désormais la couche publiée `marches-publics-boamp` via `/api/atlas/zones` et passe à **42/42** (40 marchés réels sur la bbox de test Paris `2.2,48.8,2.5,48.95` ; 17/18 métropole et 3/3 DOM dans l’échantillon, les 4 cas étrangers et 1 zone sans marché restant bloqués).
- `territoireScope` classait les communes DOM (`FR-COM-97xxx`) en métropole : corrigé en DOM par code INSEE 971–976 (catalogue : 6 634 métropole, 488 DOM, 2 878 étranger ; échantillon 704 / 114 / 182).
- Géocodage des zones françaises : résolution par code INSEE exact auprès de `geo.api.gouv.fr` (départements via chef-lieu, communes, EPCI) au lieu d’une recherche d’adresse ambiguë qui échouait sur « Département de la Drôme (26) » ; repli `zone-travel` conservé.
- Territoires étrangers : blocage explicite `geocodage_zone_bloque` au lieu de géocoder « Allemagne — Bade-Wurtemberg » vers une rue homonyme en Moselle (faux résultats supprimés).
- Filtre NAF : correspondance lexicale par score et mots-clés métier vers les libellés officiels du référentiel INSEE (aucun code inventé), suppression des `referentiel_naf_sans_correspondance` observés sur la sonde antérieure (photovoltaïque, viticulture, hôtellerie, etc.).
- Collecte des couches d’un cas en parallèle et cache partagé du géocodage officiel ; exécution qualité groupée par territoire. Aucun calcul métier n’a changé.

## Territoires étrangers (étape 20)

### Géocodage mondial dynamique

- Résolution dynamique d'un libellé `Pays — Région`, d'une ville ou d'un pays, sans table figée ni liste de pays codée en dur : `src/layers/atlas/geocodageMonde.js`.
- **Lieux** (ville, région) : OpenStreetMap / Nominatim → Photon → Open-Meteo Geocoding. **Pays** : Photon → Nominatim → Open-Meteo → Natural Earth 1:10m déjà publié (`public/data/natural-earth/countries-10m.json`). Chaque tentative est conservée dans `origine.tentatives` (fournisseur, statut HTTP, octets, latence, candidats).
- Le pays résolu filtre les candidats de région par code pays pour éviter les homonymes ; si la région reste introuvable, le centre du pays résolu est utilisé avec `origine.forme = 'centre du pays (région non résolue)'` et une note explicite (cas `Argentine — Provinces argentines`, `Luxembourg — Grand-Duché`).
- **Zone d'étude étrangère** : maille locale de rayon `0,02°` autour du point résolu (`origine.zoneEtude.rayon_deg`, `bbox`), indiquée dans la fiche (JSON, texte, GeoJSON, PDF, panneau). Aucun géocodage France n'est appelé pour un cas étranger.
- Échec de tous les fournisseurs : `geocodage_zone_bloque` avec `source = 'geocodage-monde'` et chiffres mesurés (`fournisseursTestes`, `fournisseursRepondus`, `candidatsTrouves`, `pages`, `bytes`, `latencyMs`).

### Couches réelles par pays

| Couche | Source réelle | Repli / portée |
| --- | --- | --- |
| `population` | Eurostat `demo_r_pjanaggr3` via le code NUTS publié dans OSM | population publiée Nominatim → Banque mondiale `SP.POP.TOTL` (portée pays indiquée dans la source) |
| `entreprises`, `ban`, `wfs:roads` | comptages exacts OpenStreetMap via Overpass : un seul POST avec 3 `out count;` | endpoints `ovp.dresel.systems` par continent (Europe, Amérique du Nord/Sud, Océanie, Afrique, Asie) → `maps.vk.com` → `overpass-api.de` → `overpass.openstreetmap.fr` → miroirs ; cache partagé par bbox |
| `georisques` | Open-Meteo météo actuelle + qualité de l'air CAMS | seuils documentés : PM2,5 > 15 µg/m³, PM10 > 45 µg/m³, pluie > 10 mm, vent ≥ 60 km/h, température ≥ 35 °C ou ≤ −10 °C |
| `zones:marches-publics-boamp` | API TED v3 (`POST /v3/notices/search`) : `buyer-country = ISO3 AND publication-date >= YYYYMMDD` sur 12 mois | `totalNoticeCount` réel ; aucun avis → blocage chiffré |
| `dvf`, `cadastre`, `permis` | aucune source mondiale ouverte retenue | blocage nommé `source_bloquee` sur `zone-flux:<couche>` avec raison explicite et compteurs à zéro ; aucune valeur France réutilisée hors France |

- `origine` (pays, région, forme, fournisseur, coordonnées, licence, zone d'étude) et `etranger` (couches réelles, couches non supportées, filtres) sont ajoutés au résultat et aux exports. Le référentiel NAF reste propre à la France : `etranger.filtres.applique = false` le dit.
- Les compteurs agrégés des propriétés (`etablissements`, `adresses`, `routes`, `risques`) sont lus par le moteur sans changer les extracteurs France (défaut `1` quand la propriété est absente).

### Avant / après sur l'échantillon étranger (`seed=20261217`, 182 cas)

Même tirage de 1 000 cas que l'étape 19, filtré après tirage par `scope=etranger` : **182 cas, 20 pays, 39 types** (les 42 types du catalogue ne sont pas tous présents dans ce tirage).

| Indicateur | Avant (étape 19) | Après (étape 20) |
| --- | ---: | ---: |
| Résultats réels (`statut=resultat`) | 0 (0 %) | **87 (47,8 %)** |
| Blocages nommés et chiffrés (`statut=bloque`) | 182 (100 %) | 95 (52,2 %) |
| Erreurs techniques | 0 | 0 |
| Cas bloqués au géocodage (`geocodage_zone_bloque`) | 182 | **0** |

| Pays | Cas | Avant réels | Après réels | Taux après | Après bloqués |
| --- | ---: | ---: | ---: | ---: | ---: |
| Allemagne | 13 | 0 | 7 | 53,8 % | 6 |
| Argentine | 5 | 0 | 4 | 80 % | 1 |
| Australie | 18 | 0 | 13 | 72,2 % | 5 |
| Autriche | 2 | 0 | 2 | 100 % | 0 |
| Belgique | 7 | 0 | 4 | 57,1 % | 3 |
| Brésil | 3 | 0 | 1 | 33,3 % | 2 |
| Canada | 8 | 0 | 3 | 37,5 % | 5 |
| Danemark | 8 | 0 | 4 | 50 % | 4 |
| Espagne | 13 | 0 | 7 | 53,8 % | 6 |
| États-Unis | 11 | 0 | 3 | 27,3 % | 8 |
| Irlande | 12 | 0 | 3 | 25 % | 9 |
| Italie | 14 | 0 | 3 | 21,4 % | 11 |
| Luxembourg | 1 | 0 | 0 | 0 % | 1 |
| Norvège | 10 | 0 | 3 | 30 % | 7 |
| Pays-Bas | 14 | 0 | 7 | 50 % | 7 |
| Pologne | 5 | 0 | 3 | 60 % | 2 |
| Portugal | 10 | 0 | 6 | 60 % | 4 |
| Royaume-Uni | 9 | 0 | 6 | 66,7 % | 3 |
| Suède | 3 | 0 | 2 | 66,7 % | 1 |
| Suisse | 16 | 0 | 6 | 37,5 % | 10 |
| **Total** | **182** | **0** | **87** | **47,8 %** | **95** |

| Type | Cas | Avant réels | Après réels | Taux après | Après bloqués |
| --- | ---: | ---: | ---: | ---: | ---: |
| `reseau_partenaires` | 11 | 0 | 11 | 100 % | 0 |
| `ciblage_renovation` | 8 | 0 | 0 | 0 % | 8 |
| `mobilite_employes` | 8 | 0 | 8 | 100 % | 0 |
| `acces_sante` | 7 | 0 | 6 | 85,7 % | 1 |
| `contraintes_patrimoine` | 7 | 0 | 0 | 0 % | 7 |
| `chalandise_captive` | 6 | 0 | 4 | 66,7 % | 2 |
| `charge_voirie` | 6 | 0 | 6 | 100 % | 0 |
| `reconversion_friche` | 6 | 0 | 0 | 0 % | 6 |
| `reseau_logistique` | 6 | 0 | 5 | 83,3 % | 1 |
| `benchmark_territoires` | 5 | 0 | 0 | 0 % | 5 |
| `calibrage_rh` | 5 | 0 | 4 | 80 % | 1 |
| `couverture_equipements` | 5 | 0 | 5 | 100 % | 0 |
| `dernier_km` | 5 | 0 | 5 | 100 % | 0 |
| `isochrones_acces` | 5 | 0 | 4 | 80 % | 1 |
| `mixite_locative` | 5 | 0 | 0 | 0 % | 5 |
| `prospection_entreprises` | 5 | 0 | 5 | 100 % | 0 |
| `risque_site` | 5 | 0 | 5 | 100 % | 0 |
| `scoring_risque` | 5 | 0 | 0 | 0 % | 5 |
| `stress_foncier` | 5 | 0 | 0 | 0 % | 5 |
| `tournee_terrain` | 5 | 0 | 0 | 0 % | 5 |
| `zap_artificialisation` | 5 | 0 | 0 | 0 % | 5 |
| `controle_urbanisme` | 4 | 0 | 0 | 0 % | 4 |
| `densite_concurrentielle` | 4 | 0 | 4 | 100 % | 0 |
| `flux_frequentation` | 4 | 0 | 4 | 100 % | 0 |
| `maintenance_parc` | 4 | 0 | 0 | 0 % | 4 |
| `permis_pipeline` | 4 | 0 | 0 | 0 % | 4 |
| `tourisme_flux` | 4 | 0 | 0 | 0 % | 4 |
| `veille_marches` | 4 | 0 | 4 | 100 % | 0 |
| `foncier_agricole` | 3 | 0 | 0 | 0 % | 3 |
| `franchise_maillage` | 3 | 0 | 0 | 0 % | 3 |
| `potentiel_solaire_toiture` | 3 | 0 | 0 | 0 % | 3 |
| `resilience_approvisionnement` | 3 | 0 | 2 | 66,7 % | 1 |
| `stress_hydrique` | 3 | 0 | 3 | 100 % | 0 |
| `tarification_zoned` | 3 | 0 | 0 | 0 % | 3 |
| `vacance_logement` | 3 | 0 | 0 | 0 % | 3 |
| `veille_concurrentielle` | 3 | 0 | 2 | 66,7 % | 1 |
| `batiments_vacants` | 2 | 0 | 0 | 0 % | 2 |
| `simulation_choc` | 2 | 0 | 0 | 0 % | 2 |
| `allocation_budget` | 1 | 0 | 0 | 0 % | 1 |

**Lecture des 95 blocages après** (occurrences, plusieurs par cas possibles) :

- `zone-flux:dvf` 55 cas, `zone-flux:cadastre` 46 cas, `zone-flux:permis` 18 cas : **78 cas** sur 182 exigent au moins une couche réservée à la France sans équivalent mondial ouvert retenu ; ils restent bloqués volontairement et nommément (`source_bloquee`).
- `zone-flux:entreprises` 10 cas, `zone-flux:ban` 2 cas, `zone-flux:population` 1 cas : source amont en échec ou en surcharge (Overpass / Banque mondiale) au moment de la passe ; blocage chiffré, jamais de chiffre inventé.
- `zone-flux` 8 cas `points_insuffisants` : une seule maille agrégée par territoire pour les comptages OSM, insuffisante pour la primitive tournée (deux points réels requis) ; aucun point n'est inventé.
- Hors couches réservées à la France, la recette permet 104 cas : **87 donnent un résultat réel (83,7 %)** ; les 17 autres sont les 8 `points_insuffisants` et 9 cas touchés par un échec de source amont.
- Exemples réels de la passe : `veille_marches` 4/4 (TED), `stress_hydrique` 3/3 (population + Open-Meteo), `reseau_partenaires` 11/11 (Overpass / Banque mondiale), `charge_voirie` 6/6 (Overpass).
- **Non-régression France** : le branchement monde ne s'active que pour `scope=etranger` / code `INT-…` / libellé `Pays — Région` ; le chemin France et les couches France de l'étape 18 ne sont pas modifiés. Les tests ciblés France (moteur, route DVF `ATL-00051`, panneau/chat/HTTP) restent verts ; contrôle réseau complémentaire : `ATL-00046` (Alpes-Maritimes, `veille_marches`) → `200`, `statut=resultat`, origine `geo.api.gouv.fr/departements`, 491 objets `marches-publics-boamp` lus.

## Étape 22 — lever les blocages étrangers restants (objets OSM réels, équivalents ouverts, résilience)

L'étape 20 laissait 95 cas bloqués sur 182 : 78 par absence d'équivalent mondial pour DVF/cadastre/permis, 9 par échec de source amont (Overpass ou Banque mondiale en surcharge), 8 par `points_insuffisants` (une seule maille agrégée, aucun point réel pour une tournée). L'étape 22 supprime ces trois causes sans inventer de chiffre ni de coordonnée.

### Ce qui change dans le code

- **Objets OSM géolocalisés réels** (`src/layers/atlas/sourcesMonde.js`) : la classe d'objets est déduite du secteur et de l'activité du cas du catalogue (aucune table par pays, aucun code de cas) via la recherche Taginfo `search/by_keyword`, validée par un thésaurus lexical générique couvrant les 80 secteurs. Une requête Overpass unique par territoire lit les comptages, les équivalents et les objets géolocalisés (`out center 300`). Si la catégorie ne donne pas deux mailles, un repli POI génériques puis, en dernier recours, les sommets réels de routes OSM (`way["highway"] ; out geom`) alimentent tournée, isochrone et matrice. Ces points sont des coordonnées OSM réelles, jamais des points inventés.
- **Équivalents ouverts mondiaux** : pour tout territoire hors France, Overpass interroge la bbox résolue avec des sélecteurs OSM génériques, sans table pays :
  - DVF → bâtiments résidentiels OSM (`building=residential|apartments|house|…`) : parc bâti résidentiel réel, **ni acte de vente ni prix** ;
  - cadastre → bâtiments OSM (`building=*`) : patrimoine bâti réel, **pas un plan cadastral légal** ;
  - permis → objets de construction OSM (`building=construction`, `construction=*`, `landuse=construction`, `man_made=construction`) : **pas un permis officiel**.
  Chaque substitution porte sa source, son origine, sa licence, son endpoint, le pays et la portée dans `etranger.substitutions`, dans `sources[].substitution` et dans la note/export texte. Un comptage nul ou absent reste un blocage chiffré `source_bloquee` (`objetsLus=0`), jamais un chiffre inventé.
- **Résilience** : Overpass dispose d'un cache (15 min pour un succès, 2 min pour un échec), de 2 tentatives par serveur et de 6 endpoints régionaux (dresel, VK, api.de, etc.) ; la Banque mondiale d'un cache 30 min, de 3 tentatives et de 3 variantes d'URL, puis d'un repli REST Countries. Les 9 cas en surcharge de l'étape 20 passent tous.
- **Moteur et qualité** : `EXTRACTEURS` accepte `ventes`/`mutations`, `parcelles`, `permis` ; `sourcesResume` expose `substitution` ; le rapport qualité agrège les substitutions par couche et par cas ; l'export texte ajoute une section « Substitutions ouvertes (hors France) ».

### Échantillon étranger — avant / après

Même tirage de 1 000 cas, graine `20261217`, filtré après tirage par `scope=etranger` : **182 cas, 20 pays, 39 types** (même échantillon qu'à l'étape 20).

| Indicateur | Étape 20 | Étape 22 |
| --- | ---: | ---: |
| Résultats réels (`statut=resultat`) | 87 (47,8 %) | **165 (90,7 %)** |
| Blocages nommés et chiffrés (`statut=bloque`) | 95 (52,2 %) | **17 (9,3 %)** |
| Erreurs techniques | 0 | 0 |
| Cas bloqués au géocodage | 0 | 0 |
| `points_insuffisants` | 8 | **0** |
| Échecs de source amont (Overpass / Banque mondiale) | 9 cas (13 occurrences) | **0** |
| Cas avec au moins une substitution ouverte | 0 | **61** (`dvf` 45, `cadastre` 35, `permis` 9) |

| Pays | Cas | Avant réels | Après réels | Taux après | Après bloqués |
| --- | ---: | ---: | ---: | ---: | ---: |
| Allemagne | 13 | 7 | 13 | 100 % | 0 |
| Argentine | 5 | 4 | 5 | 100 % | 0 |
| Australie | 18 | 13 | 15 | 83,3 % | 3 |
| Autriche | 2 | 2 | 2 | 100 % | 0 |
| Belgique | 7 | 4 | 7 | 100 % | 0 |
| Brésil | 3 | 1 | 3 | 100 % | 0 |
| Canada | 8 | 3 | 4 | 50 % | 4 |
| Danemark | 8 | 4 | 8 | 100 % | 0 |
| Espagne | 13 | 7 | 11 | 84,6 % | 2 |
| États-Unis | 11 | 3 | 7 | 63,6 % | 4 |
| Irlande | 12 | 3 | 12 | 100 % | 0 |
| Italie | 14 | 3 | 13 | 92,9 % | 1 |
| Luxembourg | 1 | 0 | 1 | 100 % | 0 |
| Norvège | 10 | 3 | 10 | 100 % | 0 |
| Pays-Bas | 14 | 7 | 14 | 100 % | 0 |
| Pologne | 5 | 3 | 5 | 100 % | 0 |
| Portugal | 10 | 6 | 9 | 90 % | 1 |
| Royaume-Uni | 9 | 6 | 8 | 88,9 % | 1 |
| Suède | 3 | 2 | 3 | 100 % | 0 |
| Suisse | 16 | 6 | 15 | 93,8 % | 1 |
| **Total** | **182** | **87** | **165** | **90,7 %** | **17** |

| Type | Cas | Avant réels | Après réels | Taux après | Après bloqués |
| --- | ---: | ---: | ---: | ---: | ---: |
| `reseau_partenaires` | 11 | 11 | 11 | 100 % | 0 |
| `ciblage_renovation` | 8 | 0 | 7 | 87,5 % | 1 |
| `mobilite_employes` | 8 | 8 | 8 | 100 % | 0 |
| `acces_sante` | 7 | 6 | 7 | 100 % | 0 |
| `contraintes_patrimoine` | 7 | 0 | 7 | 100 % | 0 |
| `chalandise_captive` | 6 | 4 | 6 | 100 % | 0 |
| `charge_voirie` | 6 | 6 | 6 | 100 % | 0 |
| `reconversion_friche` | 6 | 0 | 4 | 66,7 % | 2 |
| `reseau_logistique` | 6 | 5 | 6 | 100 % | 0 |
| `benchmark_territoires` | 5 | 0 | 5 | 100 % | 0 |
| `calibrage_rh` | 5 | 4 | 5 | 100 % | 0 |
| `couverture_equipements` | 5 | 5 | 5 | 100 % | 0 |
| `dernier_km` | 5 | 5 | 5 | 100 % | 0 |
| `isochrones_acces` | 5 | 4 | 5 | 100 % | 0 |
| `mixite_locative` | 5 | 0 | 4 | 80 % | 1 |
| `prospection_entreprises` | 5 | 5 | 5 | 100 % | 0 |
| `risque_site` | 5 | 5 | 5 | 100 % | 0 |
| `scoring_risque` | 5 | 0 | 4 | 80 % | 1 |
| `stress_foncier` | 5 | 0 | 3 | 60 % | 2 |
| `tournee_terrain` | 5 | 0 | 5 | 100 % | 0 |
| `zap_artificialisation` | 5 | 0 | 2 | 40 % | 3 |
| `controle_urbanisme` | 4 | 0 | 2 | 50 % | 2 |
| `densite_concurrentielle` | 4 | 4 | 4 | 100 % | 0 |
| `flux_frequentation` | 4 | 4 | 4 | 100 % | 0 |
| `maintenance_parc` | 4 | 0 | 4 | 100 % | 0 |
| `permis_pipeline` | 4 | 0 | 2 | 50 % | 2 |
| `tourisme_flux` | 4 | 0 | 3 | 75 % | 1 |
| `veille_marches` | 4 | 4 | 4 | 100 % | 0 |
| `foncier_agricole` | 3 | 0 | 3 | 100 % | 0 |
| `franchise_maillage` | 3 | 0 | 3 | 100 % | 0 |
| `potentiel_solaire_toiture` | 3 | 0 | 3 | 100 % | 0 |
| `resilience_approvisionnement` | 3 | 2 | 3 | 100 % | 0 |
| `stress_hydrique` | 3 | 3 | 3 | 100 % | 0 |
| `tarification_zoned` | 3 | 0 | 3 | 100 % | 0 |
| `vacance_logement` | 3 | 0 | 3 | 100 % | 0 |
| `veille_concurrentielle` | 3 | 2 | 3 | 100 % | 0 |
| `batiments_vacants` | 2 | 0 | 1 | 50 % | 1 |
| `simulation_choc` | 2 | 0 | 1 | 50 % | 1 |
| `allocation_budget` | 1 | 0 | 1 | 100 % | 0 |
| **Total** | **182** | **87** | **165** | **90,7 %** | **17** |

**Blocages restants (17 cas, 26 occurrences)** : tous sont des `source_bloquee` d'équivalent ouvert, car la bbox ne contient **aucun objet OSM** de la couche considérée (`zone-flux:dvf` 10 cas, `zone-flux:permis` 9 cas, `zone-flux:cadastre` 7 cas ; plusieurs couches peuvent se cumuler). Répartition par pays : Australie 3, Canada 4, Espagne 2, États-Unis 4, Italie 1, Portugal 1, Royaume-Uni 1, Suisse 1. Ce sont pour l'essentiel des centres de régions ou de pays très peu denses ou forestiers (ex. Colombie-Britannique, Canada) : le blocage est nommé et chiffré (`objetsLus=0`), aucun objet n'est simulé.

**Exemples de cas débloqués** : tournée `ATL-02003` (Cracovie, 33 objets OSM + 300 adresses, 18 mailles), équivalents Dublin (`ATL-00141`, cadastre 44 597, permis 124), DVF OSM en Allemagne (`ATL-00051`, 4 046 bâtiments résidentiels), et `ATL-06690` (Colombie-Britannique, maintenance de parc) qui n'avait aucun commerce ni adresse OSM : 5 sommets réels d'une route OSM (`Leo Creek Forest Service Road`) alimentent désormais le trajet sans `points_insuffisants`.

**Contrôle France (non-régression)** : échantillon `--sample=100 --seed=20261217 --scope=metropole` = **34 cas** ; 12 réels (35,3 %), 22 bloqués (64,7 %), **0 erreur**. Les 22 blocages sont uniquement des sources France préexistantes (`zone-flux:entreprises` 16 cas, `zone-flux:population` 14 cas, `zone-flux:permis` 1 cas), sans lien avec le chemin monde ; le branchement étranger ne s'active jamais pour la France et les tests France existants restent verts.

**Tests et vérifications exécutés** :

- `node --test tests/atlas-etape20-etranger.test.mjs tests/atlas-etape22-etranger-restes.test.mjs` : 17/17 verts (9 nouveaux tests étape 22 : Taginfo/thésaurus, objets OSM + repli POI, tournée multi-mailles, équivalents + blocage chiffré, points linéaires OSM réels, résilience Overpass, résilience Banque mondiale/REST Countries, agrégation qualité, route HTTP DVF substitué) ;
- `node --test tests/atlas-simulations-engine.test.mjs tests/atlas-etape19-qualite.test.mjs tests/atlas-simulations.test.mjs` : 15/15 verts (moteur, primitives, exports, qualité, panneau/rendu/HTTP France) ;
- `npm run lint`, `npm run lint:atlas`, `npm run check:boundaries`, `npm run cases:verify`, `npm run build` : verts ;
- MCP `node --test mcp/sextant-3d/*.test.mjs` : 46/46 verts ; `node mcp/sextant-3d/apprentissages-index.mjs --check` : index à jour.

**Limites et restes bloqués** : les substituts OSM mesurent des objets réels mais ne remplacent pas juridiquement les registres DVF, cadastre et permis (ni prix, ni parcelles légales, ni autorisations) ; leur disponibilité dépend de la couverture OSM locale, d'où les 17 cas `source_bloquee` dans des bbox sans objet. Les endpoints Overpass et Taginfo restent des services publics soumis à variation de charge ; cache, retry et repli limitent la casse mais ne garantissent pas un taux de succès permanent.

## Étape 24 — sources ouvertes officielles dynamiques et levée des blocages

L'étape 22 laissait 17 cas bloqués sur 182, tous des équivalents OSM absents de la bbox (`source_bloquee`, `objetsLus=0`), et substituait les couches DVF/cadastre/permis par OSM sans chercher de source officielle. L'étape 24 cherche d'abord une source publique officielle réelle, ne garde OSM qu'en repli clairement signalé, et élargit la bbox au territoire résolu quand la bbox initiale ne compte rien.

### Ce qui change dans le code

- **Découverte dynamique des portails** (`src/layers/atlas/sourcesMonde.js`) : Wikidata SPARQL par code pays ISO (`P297`, `P8402` portail open data, `P856` site officiel), sans table de pays ni règle figée ; ajout systématique du hub DCAT `data.europa.eu` pour les codes ISO2. Les portails CKAN sont détectés par sondage (`/api/3/action`, `/data/api/3/action`, `/opendata/api/3/action`, `/api/3`) puis interrogés par `package_search` avec des mots-clés génériques par couche (`property transactions`, `cadastral parcels`, `building permits`, etc.).
- **Filtre de pertinence renforcé** : un jeu doit cibler réellement la couche (prix/ventes immobiliers pour DVF, cadastre/parcelles pour cadastre, permis/urbanisme pour permis) ; les jeux hors sujet (bornes de recharge, type de propriétaire, etc.) sont rejetés explicitement.
- **Comptage officiel rattaché au territoire** : CKAN datastore avec SQL spatial si champs latitude/longitude, sinon filtre officiel région/ville, sinon total seulement si le jeu cible explicitement la région ; ArcGIS REST `returnCountOnly` dans la bbox ; WFS `GetFeature` `resultType=hits` dans la bbox ; GeoJSON filtré par la bbox (archives `.zip` ignorées). Aucun total national générique n'est accepté. Chaque source retenue porte nom, URL, licence, origine, portée et méthode ; l'export texte et `sources[].substitution` les reprennent.
- **OSM en repli seulement** : quand aucune source officielle ne fournit de comptage réel dans la bbox, la fiche indique `type: 'osm'` et la note « Mesure OpenStreetMap réelle, pas un acte officiel », avec la portée exacte.
- **Bbox élargie au territoire résolu** : Nominatim renvoie la bbox administratif du territoire (commune/agglomération/région, jamais le pays seul) ; la fenêtre est plafonnée à `0,5°` autour du centre (ou `0,25°` si aucun bbox administratif). En cas de comptage nul, la recherche officielle est retentée sur cette bbox élargie, puis OSM ; si rien ne compte, le blocage reste chiffré (`0 objet OSM dans la bbox élargie`).
- **Résilience et qualité** : Overpass retente les échecs rapides (429/HTML/parse) sur une seconde passe ; le rapport qualité expose `substitutions.parOrigine` (`officielle`/`osm`) et `substitutions.sourcesOfficielles` (nom, URL, licence, origine, cas, couches, portées) en plus de `parCouche` ; le script transmet le détail des substitutions.

### Échantillon étranger — avant / après

Même tirage de 1 000 cas, graine `20261217`, filtré après tirage par `scope=etranger` : **182 cas, 20 pays, 39 types**.

| Indicateur | Étape 22 | Étape 24 |
| --- | ---: | ---: |
| Résultats réels (`statut=resultat`) | 165 (90,7 %) | **176 (96,7 %)** |
| Blocages nommés et chiffrés (`statut=bloque`) | 17 (9,3 %) | **6 (3,3 %)** |
| Erreurs techniques | 0 | **0** |
| Cas bloqués au géocodage | 0 | 0 |
| `points_insuffisants` | 0 | **0** |
| Échecs de source amont (Overpass / Banque mondiale) | 0 | **0** |
| Cas avec au moins une substitution ouverte | 61 (`dvf` 45, `cadastre` 35, `permis` 9) | **73** (`dvf` 54, `cadastre` 42, `permis` 13) |
| Substitutions par origine | OSM uniquement | **4 officielles + 105 OSM** |

| Pays | Cas | Étape 22 réels | Étape 24 réels | Taux après | Après bloqués |
| --- | ---: | ---: | ---: | ---: | ---: |
| Allemagne | 13 | 13 | 13 | 100 % | 0 |
| Argentine | 5 | 5 | 5 | 100 % | 0 |
| Australie | 18 | 15 | 16 | 88,9 % | 2 |
| Autriche | 2 | 2 | 2 | 100 % | 0 |
| Belgique | 7 | 7 | 7 | 100 % | 0 |
| Brésil | 3 | 3 | 3 | 100 % | 0 |
| Canada | 8 | 4 | 6 | 75 % | 2 |
| Danemark | 8 | 8 | 8 | 100 % | 0 |
| Espagne | 13 | 11 | 13 | 100 % | 0 |
| États-Unis | 11 | 7 | 10 | 90,9 % | 1 |
| Irlande | 12 | 12 | 12 | 100 % | 0 |
| Italie | 14 | 13 | 14 | 100 % | 0 |
| Luxembourg | 1 | 1 | 1 | 100 % | 0 |
| Norvège | 10 | 10 | 10 | 100 % | 0 |
| Pays-Bas | 14 | 14 | 13 | 92,9 % | 1 |
| Pologne | 5 | 5 | 5 | 100 % | 0 |
| Portugal | 10 | 9 | 10 | 100 % | 0 |
| Royaume-Uni | 9 | 8 | 9 | 100 % | 0 |
| Suède | 3 | 3 | 3 | 100 % | 0 |
| Suisse | 16 | 15 | 16 | 100 % | 0 |
| **Total** | **182** | **165** | **176** | **96,7 %** | **6** |

| Type | Cas | Étape 22 réels | Étape 24 réels | Taux après | Après bloqués |
| --- | ---: | ---: | ---: | ---: | ---: |
| `reseau_partenaires` | 11 | 11 | 11 | 100 % | 0 |
| `ciblage_renovation` | 8 | 7 | 8 | 100 % | 0 |
| `mobilite_employes` | 8 | 8 | 8 | 100 % | 0 |
| `acces_sante` | 7 | 7 | 7 | 100 % | 0 |
| `contraintes_patrimoine` | 7 | 7 | 7 | 100 % | 0 |
| `chalandise_captive` | 6 | 6 | 6 | 100 % | 0 |
| `charge_voirie` | 6 | 6 | 6 | 100 % | 0 |
| `reconversion_friche` | 6 | 4 | 6 | 100 % | 0 |
| `reseau_logistique` | 6 | 6 | 5 | 83,3 % | 1 |
| `benchmark_territoires` | 5 | 5 | 5 | 100 % | 0 |
| `calibrage_rh` | 5 | 5 | 5 | 100 % | 0 |
| `couverture_equipements` | 5 | 5 | 5 | 100 % | 0 |
| `dernier_km` | 5 | 5 | 5 | 100 % | 0 |
| `isochrones_acces` | 5 | 5 | 5 | 100 % | 0 |
| `mixite_locative` | 5 | 4 | 5 | 100 % | 0 |
| `prospection_entreprises` | 5 | 5 | 5 | 100 % | 0 |
| `risque_site` | 5 | 5 | 5 | 100 % | 0 |
| `scoring_risque` | 5 | 4 | 5 | 100 % | 0 |
| `stress_foncier` | 5 | 3 | 4 | 80 % | 1 |
| `tournee_terrain` | 5 | 5 | 5 | 100 % | 0 |
| `zap_artificialisation` | 5 | 2 | 3 | 60 % | 2 |
| `controle_urbanisme` | 4 | 2 | 3 | 75 % | 1 |
| `densite_concurrentielle` | 4 | 4 | 4 | 100 % | 0 |
| `flux_frequentation` | 4 | 4 | 4 | 100 % | 0 |
| `maintenance_parc` | 4 | 4 | 4 | 100 % | 0 |
| `permis_pipeline` | 4 | 2 | 3 | 75 % | 1 |
| `tourisme_flux` | 4 | 3 | 4 | 100 % | 0 |
| `veille_marches` | 4 | 4 | 4 | 100 % | 0 |
| `foncier_agricole` | 3 | 3 | 3 | 100 % | 0 |
| `franchise_maillage` | 3 | 3 | 3 | 100 % | 0 |
| `potentiel_solaire_toiture` | 3 | 3 | 3 | 100 % | 0 |
| `resilience_approvisionnement` | 3 | 3 | 3 | 100 % | 0 |
| `stress_hydrique` | 3 | 3 | 3 | 100 % | 0 |
| `tarification_zoned` | 3 | 3 | 3 | 100 % | 0 |
| `vacance_logement` | 3 | 3 | 3 | 100 % | 0 |
| `veille_concurrentielle` | 3 | 3 | 3 | 100 % | 0 |
| `batiments_vacants` | 2 | 1 | 2 | 100 % | 0 |
| `simulation_choc` | 2 | 1 | 2 | 100 % | 0 |
| `allocation_budget` | 1 | 1 | 1 | 100 % | 0 |
| **Total** | **182** | **165** | **176** | **96,7 %** | **6** |

### Sources officielles retenues dans l'échantillon

Deux jeux officiels irlandais, découverts dynamiquement via `data.gov.ie` (Wikidata `P8402`/`P856`), fournissent un comptage réel rattaché au territoire (4 substitutions DVF ; les autres portails testés ne fournissaient pas de comptage exploitable dans la bbox ou ont expiré, d'où le repli OSM) :

| Source | URL | Licence | Origine | Portée | Cas |
| --- | --- | --- | --- | --- | ---: |
| Annual New Property Prices | https://opendata.housing.gov.ie/dataset/bf577a62-ac29-4d02-b7f2-b450f7b6cb60 | Creative Commons Attribution Share-Alike 4.0 | Department of Housing, Local Government and Heritage, sur data.gov.ie | jeu de données régional ciblant Cork | 3 |
| PSRA - Dublin Residential Property Price Register | https://data.smartdublin.ie/dataset/dublin-residential-property-price-register | Creative Commons Attribution 4.0 | Property Services Regulatory Authority, sur data.gov.ie | filtre officiel `County=Dublin` (territoire résolu) | 1 |

**Blocages restants (6 cas, 6 occurrences)** : tous des `source_bloquee` chiffrés (`objetsLus=0`) — `zone-flux:permis` 5 cas, `zone-flux:entreprises` 1 cas ; pays : Australie 2, Canada 2, États-Unis 1, Pays-Bas 1. Les 11 autres blocages de l'étape 22 (DVF/cadastre/permis sans objet dans la bbox initiale) sont levés par la source officielle ou la bbox élargie. Aucun `points_insuffisants`, aucune erreur technique.

**Contrôle France (non-régression)** : échantillon `--sample=100 --seed=20261217 --scope=metropole` = **34 cas** ; **12 réels (35,3 %), 22 bloqués (64,7 %), 0 erreur**, 0 substitution ; blocages identiques à l'étape 22 (`zone-flux:entreprises` 16, `zone-flux:population` 14, `zone-flux:permis` 1).

**Tests et vérifications exécutés** :

- `node --test tests/atlas-etape20-etranger.test.mjs tests/atlas-etape22-etranger-restes.test.mjs tests/atlas-etape24-sources-officielles.test.mjs` : 24/24 verts (7 nouveaux tests étape 24 : Wikidata P8402 sans table pays, CKAN/datastore spatial prioritaire avec source/URL/licence/origine, rejet d'un jeu hors sujet, repli OSM explicitement non officiel, bbox élargie qui débloque ou bloque chiffré, agrégation `parOrigine`/`sourcesOfficielles`, absence de source officielle pertinente) ;
- `npm run lint`, `npm run lint:atlas`, `npm run check:boundaries`, `npm run cases:verify`, `npm run build` : verts ;
- MCP `node --test mcp/sextant-3d/*.test.mjs` : 46/46 verts ; `node mcp/sextant-3d/apprentissages-index.mjs --check` : index à jour.

**Limites** : la couverture des portails officiels dépend de leur API et de leur indexation (CKAN/DCAT/ArcGIS/WFS) ; beaucoup de jeux ne publient pas de comptage spatial dans la bbox ou ciblent un autre territoire, donc OSM reste le repli majoritaire (105 substitutions), toujours étiqueté comme mesure et non acte officiel. Les 6 blocages restants dépendent d'une bbox élargie sans objet OSM ou d'une indisponibilité ponctuelle Overpass ; ils restent chiffrés et jamais inventés.

## Étape 25 — découverte officielle étendue et baisse des substitutions OSM

L'étape 24 laissait **105 occurrences OSM** pour 4 occurrences officielles seulement, et 6 blocages `source_bloquee` (5 permis, 1 entreprises). L'étape 25 étend la découverte officielle sans aucune table pays ni règle figée par pays, afin de trouver de vrais jeux de ventes, parcelles/cadastre, permis et entreprises publiés par des portails publics, de compter leurs objets dans la bbox du territoire et de ne garder OSM qu'en repli explicite.

### Ce qui change dans le code

- **Nouveaux fournisseurs dynamiques** (`src/layers/atlas/sourcesMonde.js`) : en plus de Wikidata/DCAT/CKAN, recherche par API sur **ArcGIS Hub** (`hub.arcgis.com/api/search/v1/collections/all/items`), **Socrata Discovery** (`api.us.socrata.com/api/catalog/v1`, comptage SODA `$select=count(*)` avec `$where` latitude/longitude dans la bbox) et **Open Data Soft** (`data.opendatasoft.com/api/explore/v2.1/catalog/datasets`, comptage `records?select=count(*)` avec `within_box` ou filtres lat/lon).
- **Recherche plein texte et synonymes multilingues** : mots-clés élargis par couche (ventes/prix immobiliers, parcelles/cadastre, permis/urbanisme, entreprises), requêtes régionales avec alias locaux résolus par Nominatim (`namedetails=1`) et requêtes génériques mises en cache par couche pour couvrir les portails dont la langue ou le vocabulaire diffèrent du libellé du cas.
- **Comptages réels rattachés à la bbox** : en plus du datastore CKAN, d'ArcGIS REST et de WFS, comptage des ressources **CSV/TSV** (lecture bornée, détection des colonnes latitude/longitude), **JSON tabulaire**, **GeoJSON filtré par la bbox** et **WFS `GetFeature resultType=hits`** (type de FeatureType lu dans `GetCapabilities`, plus les opérations). Normalisation des URLs ArcGIS de distribution terminées par `/query?…` vers la couche REST avant contrôle de géométrie et comptage `returnCountOnly=true` dans la bbox.
- **Filtres de pertinence et de qualité** : filtre de titre par couche (multilingue, y compris titres traduits de data.europa.eu), rejet des jeux hors sujet (bornes de recharge, type de propriétaire, etc.), rejet des jeux `demo`/`sample`/`test`/`mock`/`exemple`, rejet des **tables non spatiales** sans `geometryType` (qui renvoyaient un total national constant pour toute bbox), et rejet des services nécessitant un jeton privé. Chaque jeu retenu porte **nom, URL, licence, producteur/origine, portée, méthode et comptage réel** ; la licence Creative Commons URL est rendue lisible (`CC BY 4.0`, etc.).
- **Moins de pression réseau** : requêtes data.europa.eu séquentielles avec budget de temps (au lieu de rafales parallèles), cache des résultats génériques même vides, dédoublonnage des distributions et des classes par titre/producteur, priorisation des jeux dont le **titre ou le producteur** correspond au territoire (les jeux nationaux ne monopolisent plus les tentatives de comptage).
- **Aucune régression France** : le chemin France et les couches France ne sont pas modifiés ; la découverte officielle étendue ne s'active que pour les cas étrangers.

### Échantillon étranger — avant / après

Même tirage de 1 000 cas, graine `20261217`, filtré après tirage par `scope=etranger` : **182 cas, 20 pays, 39 types**.

| Indicateur | Étape 24 | Étape 25 |
| --- | ---: | ---: |
| Résultats réels (`statut=resultat`) | 176 (96,7 %) | **176 (96,7 %)** |
| Blocages nommés et chiffrés (`statut=bloque`) | 6 (3,3 %) | **6 (3,3 %)** |
| Erreurs techniques | 0 | **0** |
| Cas bloqués au géocodage | 0 | 0 |
| `points_insuffisants` | 0 | **0** |
| Échecs de source amont (Overpass / Banque mondiale) | 0 | **0** |
| Cas avec au moins une substitution ouverte | 73 (`dvf` 54, `cadastre` 42, `permis` 13) | **72** (`dvf` 54, `cadastre` 41, `permis` 12) |
| Substitutions par origine | 4 officielles + **105 OSM** | **14 officielles + 93 OSM** |
| Détail officiel par couche | `dvf` 4 | **`dvf` 7, `cadastre` 5, `permis` 2** |
| Détail OSM par couche | `dvf` 50, `cadastre` 42, `permis` 13 | **`dvf` 47, `cadastre` 36, `permis` 10** |

Les occurrences OSM baissent de **105 à 93 (−12, −11,4 %)** et les occurrences officielles passent de **4 à 14 (+10)** ; 7 nouveaux jeux officiels sont retenus (9 jeux au total avec les 2 jeux irlandais conservés).

| Pays | Cas | Étape 24 réels | Étape 25 réels | Taux après | Après bloqués |
| --- | ---: | ---: | ---: | ---: | ---: |
| Allemagne | 13 | 13 | 13 | 100 % | 0 |
| Argentine | 5 | 5 | 5 | 100 % | 0 |
| Australie | 18 | 16 | 16 | 88,9 % | 2 |
| Autriche | 2 | 2 | 2 | 100 % | 0 |
| Belgique | 7 | 7 | 7 | 100 % | 0 |
| Brésil | 3 | 3 | 3 | 100 % | 0 |
| Canada | 8 | 6 | 6 | 75 % | 2 |
| Danemark | 8 | 8 | 8 | 100 % | 0 |
| Espagne | 13 | 13 | 13 | 100 % | 0 |
| États-Unis | 11 | 10 | 10 | 90,9 % | 1 |
| Irlande | 12 | 12 | 12 | 100 % | 0 |
| Italie | 14 | 14 | 14 | 100 % | 0 |
| Luxembourg | 1 | 1 | 1 | 100 % | 0 |
| Norvège | 10 | 10 | 10 | 100 % | 0 |
| Pays-Bas | 14 | 13 | **14** | 100 % | 0 |
| Pologne | 5 | 5 | 5 | 100 % | 0 |
| Portugal | 10 | 10 | 10 | 100 % | 0 |
| Royaume-Uni | 9 | 9 | 9 | 100 % | 0 |
| Suède | 3 | 3 | 3 | 100 % | 0 |
| Suisse | 16 | 16 | 15 | 93,8 % | 1 |
| **Total** | **182** | **176** | **176** | **96,7 %** | **6** |

### Sources officielles retenues dans l'échantillon

**9 jeux officiels** (7 nouveaux, 2 conservés de l'étape 24) fournissent **14 comptages réels** rattachés à la bbox ou au filtre régional officiel :

| Source | URL | Licence | Producteur / origine | Portée | Cas |
| --- | --- | --- | --- | --- | ---: |
| ArcGIS Hub — Mean Residential Property Sales (RPPI), First Time Buyers, 2022, Ireland | https://www.arcgis.com/home/item.html?id=69e273cbf7984599aefd9fa28aaed887 | `custom` (conditions d'utilisation du service, telles que publiées) | Esri Ireland Data (contenu CSO RPPI), service `services6.arcgis.com` via ArcGIS Hub | bbox du territoire résolu | 3 (`dvf`) |
| Portail officiel data.gov.ie (CKAN) — Annual New Property Prices | https://opendata.housing.gov.ie/dataset/bf577a62-ac29-4d02-b7f2-b450f7b6cb60 | Creative Commons Attribution Share-Alike 4.0 | Department of Housing, Local Government and Heritage, sur data.gov.ie | jeu de données régional ciblant Cork | 3 (`dvf`) |
| ArcGIS Hub — LA County Parcel Map Service | https://www.arcgis.com/home/item.html?id=5b277305f006459586a70165065d0fd6 | `custom` (telle que publiée) | County of Los Angeles, service `cache.gis.lacounty.gov` via ArcGIS Hub | bbox du territoire résolu | 2 (`cadastre`) |
| ArcGIS Hub — British Columbia Parcels | https://www.arcgis.com/home/item.html?id=e1d0bda25723462c92b110e9c33e7395 | `custom` (telle que publiée) | Service public `maps.gov.bc.ca` (ParcelMap BC), item ArcGIS Hub | bbox du territoire résolu | 1 (`cadastre`) |
| ArcGIS Hub — Victoria Property And Parcel | https://www.arcgis.com/home/item.html?id=32c4c32ea097463e9200b91f3e72caef | Licence non précisée (non fournie sur l'item) | Service public `corp-gis.mapshare.vic.gov.au` (Victoria), item ArcGIS Hub | bbox du territoire résolu | 1 (`cadastre`) |
| ArcGIS Hub — Wallonia - Plan parcellaire cadastral - situation au 01/01/2016 | https://www.arcgis.com/home/item.html?id=fa0bdeb9e1474208a8bf3b70cd6bcec3 | `custom` (conditions d'accès du service, telles que publiées) | Esri BeLux Online Public Data / service `geoservices.wallonie.be` (AGDP), via ArcGIS Hub | bbox du territoire résolu | 1 (`cadastre`) |
| Portail officiel data.gov.ie (CKAN) — DLR Planning Applications | https://data.smartdublin.ie/dataset/dun-laoghaire-rathdown-county-council-planning-applications | Creative Commons Attribution 4.0 | Dún Laoghaire-Rathdown County Council, sur data.gov.ie | jeu de données régional ciblant Dún Laoghaire-Rathdown | 1 (`permis`) |
| Portail officiel data.gov.ie (CKAN) — IrishPlanningApplications | https://data-housinggovie.opendata.arcgis.com/maps/8f69dffe26324ba3acc653cf6cb5cf8b | Creative Commons Attribution 4.0 | Department of Housing, Local Government and Heritage, sur data.gov.ie | bbox du territoire résolu | 1 (`permis`) |
| Portail officiel data.gov.ie (CKAN) — PSRA - Dublin Residential Property Price Register | https://data.smartdublin.ie/dataset/dublin-residential-property-price-register | Creative Commons Attribution 4.0 | Property Services Regulatory Authority, sur data.gov.ie | filtre officiel `County=Dublin` (territoire résolu) | 1 (`dvf`) |

**Blocages restants (6 cas, 6 occurrences)** : tous des `source_bloquee` chiffrés (`objetsLus=0`) sur `zone-flux:permis` — Australie 2 (Nouvelle-Galles du Sud, Wimmera), Canada 2 (Ontario, Colombie-Britannique), États-Unis 1 (Texas), Suisse 1. Le blocage `zone-flux:entreprises` de l'étape 24 (Pays-Bas) est levé : les Pays-Bas passent à 14/14 réels. Les tentatives officielles sur les permis (mots-clés `building permits`, `building approvals`, `development applications`, `planning applications`, `permis de construire`, `licencias de obra`, `bouwvergunning`, `bygglov`, etc. ; ArcGIS Hub/Socrata/Open Data Soft/CKAN/DCAT) ne fournissent pas de comptage spatial dans la bbox de ces 6 cas ; aucun chiffre n'est inventé et le repli reste un blocage nommé et chiffré. Aucun `points_insuffisants`, aucune erreur technique.

**Contrôle France (non-régression)** : échantillon `--sample=100 --seed=20261217 --scope=metropole` = **34 cas** ; **12 réels (35,3 %), 22 bloqués (64,7 %), 0 erreur**, **0 substitution** ; blocages identiques à l'étape 24 (`zone-flux:entreprises` 16, `zone-flux:population` 14, `zone-flux:permis` 1).

**Tests et vérifications exécutés** :

- `node --test tests/atlas-etape20-etranger.test.mjs tests/atlas-etape22-etranger-restes.test.mjs tests/atlas-etape24-sources-officielles.test.mjs tests/atlas-etape25-sources-officielles.test.mjs` : **32/32 verts** (8 nouveaux tests étape 25 : ArcGIS Hub avec alias et priorité, rejet d'un service tabulaire sans géométrie, Socrata Discovery + comptage SODA bbox, Open Data Soft + `within_box`, CKAN CSV compté par lignes dans la bbox, distribution ArcGIS `/query` normalisée + titre localisé unique + licence lisible, WFS FeatureType + hits bbox, rejet des jeux `demo`/`sample`) ;
- `npm run lint`, `npm run lint:atlas`, `npm run check:boundaries`, `npm run cases:verify`, `npm run build` : verts ;
- MCP `node --test mcp/sextant-3d/*.test.mjs` : 46/46 verts ; `node mcp/sextant-3d/apprentissages-index.mjs --check` : index à jour.

**Limites** : OSM reste le repli majoritaire (93 occurrences) car beaucoup de portails publics ne publient pas de comptage spatial directement interrogeable dans la bbox (tables non spatiales, WFS lents ou sans `resultType=hits`, services à jeton, formats non tabulaires) ; les licences `custom` ou non précisées sont reportées telles que publiées, sans les inventer. Les 6 blocages restants dépendent de la disponibilité d'une source de permis officielle spatiale dans la bbox ou d'objets OSM ; ils restent chiffrés et jamais inventés.

## Étape 26 — permis étrangers : territoire résolu, portails régionaux et tentatives chiffrées

L'étape 25 laissait **6 blocages `zone-flux:permis`** (Australie 2, Canada 2, États-Unis 1, Suisse 1) et **93 occurrences OSM**. Le diagnostic montre que ces blocages venaient d'abord du **géocodage régional** : Nominatim/Photon/Open-Meteo échouaient ou renvoyaient un homonyme (lieu-dit, ferme, ville hors territoire), puis la bbox était élargie autour du centre du pays ou du mauvais lieu, d'où 0 objet OSM et aucune source officielle dans la zone.

### Ce qui change dans le code

- **Résolution de territoire générique par Wikidata** (`src/layers/atlas/geocodageMonde.js`) : après Nominatim et Photon, et avant Open-Meteo, recherche d'entité (`wbsearchentities` + `wbgetentities`) avec coordonnée P625, pays P17, portail open data P8402 et site P856 ; aucun table pays/région. Les lieux-dits/parcelles/bâtiments renvoyés par Nominatim sont rejetés pour une région (`farm`, `plot`, `building`, etc.) au profit de l'entité administrative. Cache dédié et repli avant le centre du pays.
- **Portails régionaux** (`src/layers/atlas/sourcesMonde.js`) : les portails P8402 de la région sont ajoutés aux portails pays déjà découverts, avec cache **isolé par région** (une région ne masque plus les portails d'une autre région du même pays). La bbox de repli part du centre Wikidata du territoire résolu (P625) au lieu du centre erroné, et reste bornée à 0,5°.
- **Recherche de permis multilingue** : synonymes de permis élargis (`autorisation de construire`, `demande de permis`, `baugesuch`, `baubewilligung`, `construction certificate`, `complying development`, `licencia de construccion`, etc.), requêtes CKAN et Socrata élargies aux mots-clés multilingues, tout en rejetant les registres d'autorités d'urbanisme (`Planning Act approval authority`, `planning boards`, `zoning by-law`, etc.) qui ne sont pas des permis et ne doivent pas produire de faux comptage.
- **Aucune régression France** : le chemin France n'est pas modifié ; la découverte officielle étendue reste réservée aux cas étrangers.

### Échantillon étranger — avant / après

Même tirage de 1 000 cas, graine `20261217`, filtré après tirage par `scope=etranger` : **182 cas, 20 pays, 39 types**.

| Indicateur | Étape 25 | Étape 26 |
| --- | ---: | ---: |
| Résultats réels (`statut=resultat`) | 176 (96,7 %) | **177 (97,3 %)** |
| Blocages nommés et chiffrés (`statut=bloque`) | 6 (3,3 %) | **5 (2,7 %)** |
| Erreurs techniques | 0 | **0** |
| Cas avec au moins une substitution ouverte | 72 (`cadastre` 41, `dvf` 54, `permis` 12) | **73** (`cadastre` 42, `dvf` 54, `permis` 13) |
| Substitutions par origine | 14 officielles + **93 OSM** | **14 officielles + 95 OSM** |
| Détail officiel par couche | `dvf` 7, `cadastre` 5, `permis` 2 | **`dvf` 7, `cadastre` 5, `permis` 2** |
| Détail OSM par couche | `dvf` 47, `cadastre` 36, `permis` 10 | **`dvf` 47, `cadastre` 37, `permis` 11** |

Le blocage suisse de Vaud est levé : le territoire résolu par Wikidata/bbox corrigée (Lausanne) contient des objets OSM réels, d'où un résultat réel au lieu d'un blocage. En revanche, **aucune source officielle de permis n'a été trouvée pour Vaud** : le jeu cantonal n'est exposé que par un WMS `viageo.ch` (GetFeatureInfo plafonné, pas de comptage exact) et un service ArcGIS REST qui répond 403 depuis l'IP de la VM ; il n'est pas découvrable par les fournisseurs ouverts interrogés. Ce déblocage ajoute donc **2 occurrences OSM** (`cadastre` +1, `permis` +1) ; hors Vaud, les occurrences OSM restent à **93**. Les 14 occurrences officielles sont stables : les 2 cas Santa Monica sont de nouveau comptés, comme les 2 jeux irlandais de permis.

**Blocages restants (5 cas, 5 occurrences)** : tous des `source_bloquee` chiffrés (`objetsLus=0`) sur `zone-flux:permis` — Australie 2 (Nouvelle-Galles du Sud, Wimmera), Canada 2 (Ontario, Colombie-Britannique), États-Unis 1 (Texas). Pour chacun, la raison nomme les portails testés et le résultat : `data.gov.au`, `Data.NSW`, `Canada Open Data portal`, `Ontario Open government portal`, `Open Data Ontario`, portail `B.C. Government Open data portal`, `data.gov`, `Texas Open Data`, `data.europa.eu` ; 0 objet OSM dans la bbox et dans la bbox élargie, aucune source officielle ne fournit de comptage spatial dans la zone. Les sources trouvées sont non spatiales (XLS/PDF), nationales, ou à l'échelle d'une ville hors bbox ; aucun chiffre n'est inventé.

### Sources officielles retenues dans l'échantillon

**9 jeux officiels** fournissent **14 comptages réels** rattachés à la bbox ou au filtre régional officiel :

| Source | URL | Licence | Producteur / origine | Portée | Cas |
| --- | --- | --- | --- | --- | ---: |
| ArcGIS Hub — Mean Residential Property Sales (RPPI), First Time Buyers, 2022, Ireland | https://www.arcgis.com/home/item.html?id=69e273cbf7984599aefd9fa28aaed887 | `custom` (conditions du service, telles que publiées) | Esri Ireland Data (contenu CSO RPPI), `services6.arcgis.com` | bbox du territoire résolu | 3 (`dvf`) |
| Portail officiel data.gov.ie (CKAN) — Annual New Property Prices | https://opendata.housing.gov.ie/dataset/bf577a62-ac29-4d02-b7f2-b450f7b6cb60 | Creative Commons Attribution Share-Alike 4.0 | Department of Housing, Local Government and Heritage, sur data.gov.ie | jeu de données régional ciblant Cork | 3 (`dvf`) |
| ArcGIS Hub — Santa Monica parcels | https://www.arcgis.com/home/item.html?id=b5d71d19fd4b43fbb88abf07773ec0c7 | `custom` (telle que publiée) | ArcGIS DevLabs via ArcGIS Hub (`services3.arcgis.com`) | bbox du territoire résolu | 2 (`cadastre`) |
| ArcGIS Hub — British Columbia Parcels | https://www.arcgis.com/home/item.html?id=e1d0bda25723462c92b110e9c33e7395 | `custom` (telle que publiée) | Service public `maps.gov.bc.ca` (ParcelMap BC), item ArcGIS Hub | bbox du territoire résolu | 1 (`cadastre`) |
| ArcGIS Hub — Victoria Property And Parcel | https://www.arcgis.com/home/item.html?id=32c4c32ea097463e9200b91f3e72caef | Licence non précisée (non fournie sur l'item) | Service public `corp-gis.mapshare.vic.gov.au` (Victoria), item ArcGIS Hub | bbox du territoire résolu | 1 (`cadastre`) |
| ArcGIS Hub — Wallonia - Plan parcellaire cadastral - situation au 01/01/2016 | https://www.arcgis.com/home/item.html?id=fa0bdeb9e1474208a8bf3b70cd6bcec3 | `custom` (conditions du service, telles que publiées) | Esri BeLux Online Public Data / `geoservices.wallonie.be`, via ArcGIS Hub | bbox du territoire résolu | 1 (`cadastre`) |
| Portail officiel data.gov.ie (CKAN) — DLR Planning Applications | https://data.smartdublin.ie/dataset/dun-laoghaire-rathdown-county-council-planning-applications | Creative Commons Attribution 4.0 | Dún Laoghaire-Rathdown County Council, sur data.gov.ie | jeu de données régional ciblant Dún Laoghaire-Rathdown | 1 (`permis`) |
| Portail officiel data.gov.ie (CKAN) — Planning Application Points | https://data-housinggovie.opendata.arcgis.com/datasets/8f69dffe26324ba3acc653cf6cb5cf8b_0 | Creative Commons Attribution 4.0 | Department of Housing, Local Government and Heritage, sur data.gov.ie | bbox du territoire résolu | 1 (`permis`) |
| Portail officiel data.gov.ie (CKAN) — PSRA - Dublin Residential Property Price Register | https://data.smartdublin.ie/dataset/dublin-residential-property-price-register | Creative Commons Attribution 4.0 | Property Services Regulatory Authority, sur data.gov.ie | filtre officiel `County=Dublin` (territoire résolu) | 1 (`dvf`) |

**Contrôle France (non-régression)** : sur la base de l'étape 25 (`cfe3fa03`), l'échantillon `--sample=100 --seed=20261217 --scope=metropole` = **34 cas** ; **12 réels (35,3 %), 22 bloqués (64,7 %), 0 erreur, 0 substitution**. Après rebase sur `origin/main` avec l'étape 23 conservée (`33fa665b`), le même échantillon donne **34/34 réels (100 %), 0 bloqué, 0 erreur, 0 substitution** : les blocages France sont levés par l'étape 23, sans régression liée à l'étape 26.

**Tests et vérifications exécutés** :

- `node --test tests/atlas-etape20-etranger.test.mjs tests/atlas-etape22-etranger-restes.test.mjs tests/atlas-etape24-sources-officielles.test.mjs tests/atlas-etape25-sources-officielles.test.mjs tests/atlas-etape26-etranger-permis.test.mjs` : **38/38 verts** (6 nouveaux tests étape 26 : territoire Wikidata + rejet lieu-dit, portails régionaux P8402 + CKAN sous-national, blocage chiffré nommant les portails, cache régional isolé, rejet du registre d'autorités d'urbanisme, synonymes multilingues sans faux comptage) ;
- `npm run lint`, `npm run lint:atlas`, `npm run check:boundaries`, `npm run cases:verify`, `npm run build` : verts ;
- MCP `node --test mcp/sextant-3d/*.test.mjs` : 46/46 verts ; `node mcp/sextant-3d/apprentissages-index.mjs --check` : index à jour.

**Limites** : aucune source officielle de permis spatiale n'a été trouvée pour les 5 cas bloqués ni pour Vaud ; les portails testés sont nommés dans chaque blocage. OSM reste le repli majoritaire (95 occurrences, dont 2 nouvelles pour Vaud débloqué ; 93 hors Vaud) et les licences `custom`/non précisées sont reportées telles que publiées, sans être inventées.

## Étape 27 — découverte régionale étendue et baisse des occurrences OSM

L'étape 26 laissait **5 blocages `zone-flux:permis`** (Nouvelle-Galles du Sud, Wimmera, Ontario, Colombie-Britannique, Texas) et **95 occurrences OSM**. L'étape 27 étend la découverte dynamique aux portails locaux/régionaux (sous-régions Wikidata P8402, CKAN, Socrata, ArcGIS Hub, ArcGIS Online, Open Data Soft) sans table pays ni coordonnées codées en dur, et ne retient que des services **comptables exactement** dans la bbox du territoire résolu.

### Ce qui change dans le code

- **Territoire et héritage P8402** (`src/layers/atlas/geocodageMonde.js`) : les portails P8402 du parent P131 sont hérités quand la région n'en porte pas ; les localités/hameaux homonymes (Photon/Nominatim) cèdent la place à l'entité Wikidata (sauf échec Wikidata), ce qui résout Wimmera (`Q3569243`, centre `-37.45, 142.45`) au lieu d'un lieu-dit.
- **Sous-régions et portails régionaux** (`src/layers/atlas/sourcesMonde.js`) : les sous-régions P131 sont interrogées par SPARQL pour récupérer leurs portails P8402 ; détection CKAN sur les sous-domaines génériques `discover`, `catalogue`, `data`, `opendata` (ex. `discover.data.vic.gov.au`) ; détection des portails Open Data Soft portés par P8402 (ex. `data.bs.ch`) et interrogation ODSQL v2.1 corrigée avec `in_bbox(field, sud, ouest, nord, est)` et `within(geo_shape, geom'POLYGON(...)')` (remplace `within_box`, inexistant en v2.1) ; recherche multi-mots-clés plafonnée à 10 avec cache ; repli ArcGIS Online Feature Service avec `returnCountOnly=true`.
- **Comptage exact uniquement** : un service qui répond 403 ou qui n'offre pas de comptage spatial exact n'est pas compté (ex. WMS visuel `viageo.ch` pour Vaud, puis ArcGIS REST 403) ; le blocage reste nommé et chiffré avec `objetsLus=0`.
- **Filtres de faux positifs** : rejet des cadastres thématiques/historiques (`cadastre des risques`, viticole, technique/sous-sol/CTSS, chaudières, forêts, archives et millésimes antérieurs à 1960), des registres d'autorités d'urbanisme et des jeux `demo`/`sample` ; un catalogue ODS **global** (hors portail P8402) doit citer le territoire ou le pays pour éviter qu'un jeu frontalier français (Sitadel) soit compté dans une bbox suisse élargie ; titres CKAN localisés sans `[object Object]` ; synonymes permis/parcelles multilingues (`parzellen`, `liegenschaften`, `permis`, `licencias urbanisticas`, etc.).
- **Aucune régression France** : le chemin France n'est pas modifié ; la découverte officielle étendue reste réservée aux cas étrangers.

### Échantillon étranger — avant / après

Même tirage de 1 000 cas, graine `20261217`, filtré après tirage par `scope=etranger` : **182 cas, 20 pays, 39 types**.

| Indicateur | Étape 26 publiée | Avant local étape 27 (ancien code) | Après étape 27 |
| --- | ---: | ---: | ---: |
| Résultats réels (`statut=resultat`) | 177 (97,3 %) | 176 (96,7 %) | **177 (97,3 %)** |
| Blocages nommés et chiffrés (`statut=bloque`) | 5 (2,7 %) | 6 (3,3 %) | **5 (2,7 %)** |
| Erreurs techniques | 0 | 0 | **0** |
| Cas avec au moins une substitution ouverte | 73 | 72 | **73** |
| Substitutions par origine | 14 officielles + **95 OSM** | 16 officielles + 91 OSM | **17 officielles + 92 OSM** |
| Détail officiel par couche | `dvf` 7, `cadastre` 5, `permis` 2 | non ventilé ici | **`dvf` 7, `cadastre` 7, `permis` 3** |
| Détail OSM par couche | `dvf` 47, `cadastre` 37, `permis` 11 | non ventilé ici | **`dvf` 47, `cadastre` 35, `permis` 10** |
| Substitutions par couche (total) | `cadastre` 41, `dvf` 54, `permis` 12 | `cadastre` 41, `dvf` 54, `permis` 12 | **`cadastre` 42, `dvf` 54, `permis` 13** |

Le relevé local « avant » (ancien code, `.etape27-avant.json`) a un blocage Vaud dû à une variation Overpass pendant le lot ; le relevé final après corrections est **177 réels, 5 bloqués, 0 erreur, 17 occurrences officielles + 92 OSM (−3 OSM par rapport à l'étape 26, +3 occurrences officielles)**. Les deux faux positifs intermédiaires (cadastre viticole, Sitadel France compté pour Vaud) et les cadastres thématiques/historiques (CTSS, chaudières, parcelles 15xx-19xx) ont été rejetés avant le relevé final ; aucun chiffre inventé.

### Sources officielles retenues dans l'échantillon final

**12 jeux officiels** fournissent **17 comptages réels** rattachés à la bbox ou au filtre régional officiel (9 jeux déjà présents à l'étape 26, 3 nouveaux) :

| Source | URL | Licence | Producteur / origine | Portée | Cas |
| --- | --- | --- | --- | --- | ---: |
| ArcGIS Hub — Mean Residential Property Sales (RPPI), First Time Buyers, 2022, Ireland | https://www.arcgis.com/home/item.html?id=69e273cbf7984599aefd9fa28aaed887 | `custom` (conditions du service, telles que publiées) | Esri Ireland Data (contenu CSO RPPI), `services6.arcgis.com` | bbox du territoire résolu | 3 (`dvf`) |
| Portail officiel data.gov.ie (CKAN) — Annual New Property Prices | https://opendata.housing.gov.ie/dataset/bf577a62-ac29-4d02-b7f2-b450f7b6cb60 | Creative Commons Attribution Share-Alike 4.0 | Department of Housing, Local Government and Heritage, sur data.gov.ie | jeu de données régional ciblant Cork | 3 (`dvf`) |
| ArcGIS Hub — Santa Monica parcels | https://www.arcgis.com/home/item.html?id=b5d71d19fd4b43fbb88abf07773ec0c7 | `custom` (telle que publiée) | ArcGIS DevLabs via ArcGIS Hub (`services3.arcgis.com`) | bbox du territoire résolu | 2 (`cadastre`) |
| ArcGIS Hub — British Columbia Parcels | https://www.arcgis.com/home/item.html?id=e1d0bda25723462c92b110e9c33e7395 | `custom` (telle que publiée) | restoration@galianoconservancy.ca via ArcGIS Hub (`maps.gov.bc.ca`) | bbox du territoire résolu | 1 (`cadastre`) |
| ArcGIS Hub — Victoria Property And Parcel | https://www.arcgis.com/home/item.html?id=32c4c32ea097463e9200b91f3e72caef | Licence non précisée (non fournie sur l'item) | Chris_SS via ArcGIS Hub (`corp-gis.mapshare.vic.gov.au`) | bbox du territoire résolu | 1 (`cadastre`) |
| ArcGIS Hub — Wallonia - Plan parcellaire cadastral - situation au 01/01/2016 | https://www.arcgis.com/home/item.html?id=fa0bdeb9e1474208a8bf3b70cd6bcec3 | `custom` (conditions du service, telles que publiées) | Esri BeLux Online Public Data via ArcGIS Hub (`geoservices.wallonie.be`) | bbox du territoire résolu | 1 (`cadastre`) |
| Portail officiel data.gov.ie (CKAN) — DLR Planning Applications | https://data.smartdublin.ie/dataset/dun-laoghaire-rathdown-county-council-planning-applications | Creative Commons Attribution 4.0 | Dún Laoghaire-Rathdown County Council, sur data.gov.ie | jeu de données régional ciblant Dún Laoghaire-Rathdown | 1 (`permis`) |
| Portail officiel data.gov.ie (CKAN) — Planning Application Points | https://data-housinggovie.opendata.arcgis.com/datasets/8f69dffe26324ba3acc653cf6cb5cf8b_0 | Creative Commons Attribution 4.0 | Department of Housing, Local Government and Heritage, sur data.gov.ie | bbox du territoire résolu | 1 (`permis`) |
| Portail officiel data.gov.ie (CKAN) — PSRA - Dublin Residential Property Price Register | https://data.smartdublin.ie/dataset/dublin-residential-property-price-register | Creative Commons Attribution 4.0 | Property Services Regulatory Authority, sur data.gov.ie | filtre officiel `County=Dublin` (territoire résolu) | 1 (`dvf`) |
| **Open Data Soft — Liegenschaften: Parzellen (data.bs.ch)** (nouveau) | https://data.bs.ch/explore/dataset/100201/ | CC BY 4.0 | Grundbuch- und Vermessungsamt, portail Open Data Soft `data.bs.ch` | bbox du territoire résolu (Bâle) | 1 (`cadastre`, 15 226 objets) |
| **Portail officiel opendata.swiss (CKAN) — Autorisation de construire - Objet** (nouveau) | https://opendata.swiss/dataset/autorisation-de-construire-objet1 | https://opendata.swiss/terms-of-use#terms_open | Canton de Genève (Kanton Genf), sur opendata.swiss | bbox du territoire résolu | 1 (`permis`, 27 341 objets) |
| **Portail officiel opendata.swiss (CKAN) — Parcelles ou biens-fonds de la mensuration officielle** (nouveau) | https://opendata.swiss/dataset/parcelles-de-la-mensuration1 | https://opendata.swiss/terms-of-use#terms_open | Canton de Genève (Kanton Genf), sur opendata.swiss | bbox du territoire résolu | 1 (`cadastre`, 6 630 objets) |

### Blocages restants et constats live

**5 cas bloqués (6 occurrences `source_bloquee`, `objetsLus=0`)** : `zone-flux:permis` pour **Nouvelle-Galles du Sud, Wimmera, Ontario, Colombie-Britannique, Texas** (5 cas), plus `zone-flux:cadastre` pour Wimmera (même cas). Pour aucun de ces territoires une source officielle spatiale comptable exactement n'a été trouvée ; les portails locaux/régionaux découverts (Data.NSW, Data VIC / `discover.data.vic.gov.au`, Toronto/Ottawa/Peel, City of Victoria, Kilgore, portails fédéraux et `data.europa.eu`) sont non spatiaux, à l'échelle d'une ville hors bbox ou sans comptage exact. Constats live : Wimmera (Data VIC) ne propose que des permis urbains non spatiaux (Melbourne, BPC XLSB) ; Colombie-Britannique BPER = table SGC sans coordonnées (OGL-BC) ; Texas (Socrata Austin/Dallas) hors bbox rurale ; Ontario et NSW = registres/PDF/API non spatiaux ; Vaud = WMS `viageo.ch` non comptable exactement et ArcGIS REST 403. Chaque blocage nomme les portails testés et reste chiffré.

**Contrôle France (non-régression)** : `--sample=100 --seed=20261217 --scope=metropole` = **34 cas** ; **34/34 réels (100 %), 0 bloqué, 0 erreur, 0 substitution**. Le chemin France reste intact.

**Tests et vérifications exécutés** :

- `node --test tests/atlas-etape20-etranger.test.mjs tests/atlas-etape22-etranger-restes.test.mjs tests/atlas-etape24-sources-officielles.test.mjs tests/atlas-etape25-sources-officielles.test.mjs tests/atlas-etape26-etranger-permis.test.mjs tests/atlas-etape27-etranger-derniers.test.mjs` : **45/45 verts** (7 nouveaux tests étape 27 : héritage P8402 et rejet de localité, sous-régions P8402 + CKAN `discover`, ArcGIS Online compté exactement, 403 non compté, ODS portail + `in_bbox`, filtres faux positifs, ODS global frontalier rejeté) ;
- `npm run lint`, `npm run lint:atlas`, `npm run check:boundaries`, `npm run cases:verify`, `npm run build` : verts ;
- MCP `node --test mcp/sextant-3d/*.test.mjs` : 46/46 verts ; `node mcp/sextant-3d/apprentissages-index.mjs --check` : index à jour.

**Limites** : aucune source officielle spatiale comptable exactement pour les 5 blocages restants ; OSM reste le repli majoritaire (92 occurrences, −3 par rapport à l'étape 26) et les licences `custom`/non précisées sont reportées telles que publiées. Les sources amont (Overpass, portails CKAN/ODS/ArcGIS) restent soumises à variation de charge ; une reprise unique d'un blocage transitoire Overpass (comme à l'étape 23) a été faite sans modifier les chiffres des 5 blocages nommés.

## Lancers un cas dans ATLAS


1. Ouvrir ATLAS, panneau **Catalogue des cas B2B** (hub ou `ATLAS_CASE_CATALOGUE.open()`), filtrer ou chercher un cas.
2. Cliquer **« Lancer la simulation »** sur une carte de cas : le panneau **Simulation ATLAS** s'ouvre, exécute `GET /api/atlas/simulation?cas=ATL-xxxxx`, affiche score, blocages éventuels, légende, aperçu SVG et tableau classé, puis cadre le globe et dessine le rendu du mode du cas.
3. Boutons du panneau : **Envoyer sur le globe** (recadre et redessine), **Exporter CSV**, **Exporter GeoJSON**, **Exporter PDF**, **Exporter le livrable (texte)**, **Fermer**.
4. Depuis le chat IA : demander par exemple `Lance la simulation ATL-00051` (ou `simulation dynamique_prix` avec la bbox du globe). Le mode local exécute la route réelle, affiche la carte, propose `Ouvrir la simulation` et les liens `Télécharger CSV`, `Télécharger GeoJSON`, `Télécharger PDF` / `Télécharger le résultat`.
5. Avec une clé IA, l'outil `atlas_simulation` (skill `atlas:simulation`) accepte `cas`, `type`, `zone`, `bbox`, `niveau`, `rendu`, `seuils`, `filtres`, `critere_score`.

### Route HTTP

```http
GET /api/atlas/simulation?cas=ATL-00051&bbox=2.32,48.871,2.33,48.879&seuils=prix_m2_min:0,mutations_min:0
GET /api/atlas/simulation?cas=ATL-02101
GET /api/atlas/simulation?cas=ATL-00534&format=texte
GET /api/atlas/simulation?type=dynamique_prix&bbox=2.32,48.871,2.33,48.879&rendu=tableau_classe&format=csv
GET /api/atlas/simulation?type=veille_marches&bbox=2.2,48.8,2.5,48.95&format=geojson
GET /api/atlas/simulation?cas=ATL-00051&bbox=2.32,48.871,2.33,48.879&format=pdf
GET /api/atlas/simulation?type=isochrones_acces&zone=Lyon&niveau=commune&seuils=isochrone_min:20&format=texte
GET /api/atlas/simulation-qualite?sample=1000&seed=20261217
GET /api/atlas/simulation-qualite?sample=1000&scope=etranger&seed=20261217
GET /api/atlas/simulation-qualite?parType=100&seed=20261217
HEAD /api/atlas/simulation?cas=ATL-00051&bbox=...
```

- `format=json` (défaut) : `200` si `ok:true`, `503` si la simulation est bloquée (corps JSON complet avec `blocages` numérotés).
- `format=csv|texte|geojson|pdf` : `200` avec `Content-Disposition` daté et en-tête `X-Atlas-Simulation-Status` (`resultat` ou `bloque`) ; le blocage est exporté tel quel (`FeatureCollection` vide + `atlas.blocages`, PDF avec section blocages).
- `geojson` : `application/geo+json; charset=utf-8`, `FeatureCollection` RFC 7946 (métadonnées dans `atlas`, dont `origine` et `etranger`). `pdf` : `application/pdf`, PDF 1.4 auto-suffisant (aucune dépendance).
- Un cas étranger sans `bbox` est géocodé dynamiquement (pays/région/ville) et lu sur les couches mondiales réelles ; `origine.pays`, `origine.region`, `origine.forme`, `origine.source` et `origine.zoneEtude` sont affichés dans la fiche JSON, le texte, le GeoJSON, le PDF et le panneau.
- `400` : `cas`/`type` manquant, type inconnu, rendu inconnu, `bbox` invalide, format inconnu. `404` : cas inconnu. `405` : méthode autre que GET/HEAD.
- Paramètres surchargeables sur un cas : `bbox`, `zone`, `niveau`, `rendu`, `seuils` (`cle:valeur,cle2:valeur2`), `filtres`, `critere_score`, `sources`, `profile` (trajet).

### Règles de blocage

- Une source requise absente ou en échec produit un blocage `{rang, code, source, raison, chiffres}` ; les rangs sont consécutifs à partir de 1.
- `chiffres` contient uniquement des compteurs mesurés (`sourcesDemandees`, `sourcesDisponibles`, `sourcesManquantes`, `objetsLus`, `pages`, `bytes`, `latencyMs`, `responseStatus`, `seeded...`).
- Codes principaux : `source_bloquee` (dont `zone-flux:dvf`, `zone-flux:cadastre`, `zone-flux:permis` hors France quand l'équivalent OSM ouvert retourne 0 objet, ou source amont absente), `source_indisponible` (dont `zones:marches-publics-boamp`), `geocodage_zone_bloque` (échec du géocodage France ou mondial ; `source = 'geocodage-monde'` avec `fournisseursTestes`, `fournisseursRepondus`, `candidatsTrouves`), `referentiel_naf_indisponible`, `referentiel_naf_sans_correspondance`, `zone_vide`, `points_insuffisants` (maille agrégée unique pour une tournée), `aucune_maille_conforme` (avertissement non bloquant), `matrice_trajet_indisponible`, `matrice_trajet_bloquee`, `plafond_tournee` (avertissement non bloquant).
- Quand une source manque, `ok:false`, `statut:'bloque'`, `score:null`, aucun tableau n'est produit.
- Les seuils dont la métrique n'est pas mesurée sont listés dans `totaux.seuils.non_applicables` et dans le livrable texte (`seuil non mesuré : ...`), sans être comptés conformes.

## Tests et vérifications

```bash
node --test tests/atlas-simulations-engine.test.mjs tests/atlas-simulations.test.mjs tests/atlas-etape19-qualite.test.mjs tests/atlas-etape20-etranger.test.mjs tests/atlas-etape22-etranger-restes.test.mjs tests/atlas-ai-workspace.test.mjs
node scripts/run-atlas-simulation-qualite.mjs --sample=1000 --seed=20261217 --out=.qualite-1000.json
node scripts/run-atlas-simulation-qualite.mjs --sample=1000 --scope=etranger --seed=20261217 --out=.qualite-etranger.json
npm run lint:atlas
npm run check:boundaries
node --test mcp/sextant-3d/*.test.mjs
node mcp/sextant-3d/apprentissages-index.mjs --check
npm run build
```

Couverture ajoutée :

- **Moteur/primitives** : distance réelle, maille, score pondéré, classement, seuils mesurés/non mesurés, isochrone et tournée sur matrice, réseau ; 42 recettes valides, **42/42 résultats réels**, 7 modes couverts ; `veille_marches` sur couche `marches-publics-boamp` (total 40 marchés sur la bbox de test) et blocages `zones:marches-publics-boamp` sans couche ou sans objet.
- **Cas réel sur zone de test** : point DVF local Paris (`count=123102`, `prixM2=78327.77`) → score 100, 1 maille, métriques exactes dans le tableau, le CSV et le texte.
- **Route HTTP/Worker** : cas `ATL-00051` réel via repli local DVF, **GeoJSON réel** (`application/geo+json`, `FeatureCollection`, Point, `metriques.ventes=123102`, métadonnées `atlas`) et **PDF réel** (`application/pdf`, `%PDF-1.4`, `ATL-00051`, `Score global`, `%%EOF`) ; blocage numéroté `ATL-00001` (503), `veille_marches` réelle puis bloquée sans couche, CSV/texte/GeoJSON/PDF bloqués, HEAD, 400/404/405, branchement Worker et middleware.
- **Étranger (étape 24)** : Wikidata `P297`/`P8402`/`P856` sans table pays, portail CKAN détecté et interrogé, datastore SQL spatial compté dans la bbox, filtre de pertinence rejetant les jeux hors sujet (bornes de recharge), source officielle prioritaire avec nom/URL/licence/origine/portée, repli OSM explicitement « pas un acte officiel », bbox élargie au territoire résolu (plafond `0,5°`) qui débloque ou conserve un blocage chiffré, agrégation qualité `parOrigine` et `sourcesOfficielles`.
- **Étranger (étape 25)** : ArcGIS Hub/Socrata/Open Data Soft découverts dynamiquement (alias Nominatim, sans table pays), CSV/TSV/JSON/GeoJSON/WFS comptés dans la bbox, rejet des tables non spatiales et des jeux `demo`/`sample`, priorité titre/producteur régional, cache des requêtes génériques, 32/32 tests ciblés et 176/182 cas réels (93 OSM, 14 officiels).
- **Étranger (étape 20)** : libellés `Pays — Région`, `bboxAutourPoint` (`0,02°`), centre Natural Earth ; résolution ville Berlin (Nominatim), repli Photon puis Open-Meteo, pays `Germany` via Natural Earth, région introuvable → centre du pays explicite ; lecture JSON-stat Eurostat, population Nominatim puis Banque mondiale ; comptages OSM (repli entre serveurs, `out count`), seuils Open-Meteo, TED sur 12 mois ; collecte complète avec `dvf` bloqué `source_bloquee` ; routes HTTP réelles `ATL-02101` (Overpass) et `ATL-00534` (population + risques), origine dans texte/GeoJSON/PDF, blocage DVF chiffré, filtre NAF non appliqué ; géocodage en échec → `geocodage_zone_bloque` `source=geocodage-monde` chiffré ; agrégation `parPays` et filtre `scope=etranger` après tirage.
- **Qualité** : `territoireScope` distingue métropole, DOM (codes 971–976) et étranger ; échantillon reproductible de 1 000 cas avec au moins 100 cas par famille de territoire (ou `parType` N cas par type) ; agrégation réels/bloqués/erreurs par source, code, type, territoire et **pays** ; route `simulation-qualite` avec `scope=metropole|dom|etranger`, `parPays` et validations 400/405.
- **Rendu VM** : les 7 modes dessinent sur canvas pour desktop `1440×900` et mobile `390×844`, avec rayons isochrones cohérents ; aperçu SVG, légende, tableau et blocages dans le panneau ; **exports CSV, GeoJSON et PDF téléchargés** (brouillon binaire PDF).
- **Panneau** : bouton « Lancer la simulation » du catalogue déclenche `runCase(id, cas)`.
- **Chat IA** : intention locale « Lance la simulation ATL-00051 », carte outil `atlas_simulation`, action « Ouvrir la simulation », liens d'export CSV/GeoJSON/PDF/texte.
- **Non-régression** : scripts/styles présents dans `index.html`, hook `ATLAS_SIMULATION.draw` dans `app.js`, routes dans `atlas-http.mjs`, outil et skill déclarés.

## Étape 23 — lever les blocages France, WFS sans plafonds et qualité instantanée

Cette étape remplace les replis et plafonds qui bloquaient encore les couches France par des chemins réels, sans aucune valeur inventée ni coordonnée codée en dur. Chaque couche expose le chemin réellement tenté dans sa réponse (`source`, `discovery`, compteurs, `blocked` chiffré).

### Chemins tentés par source

- **`entreprises`** (`src/layers/franceIgn/zoneBusiness.js`) : découverte OpenAPI du service `recherche-entreprises.api.gouv.fr` ; si le rayon de la bbox reste ≤ 50 km, interrogation `/near_point` avec budget par défaut de 120 pages ; au-delà, géocodage inverse `geo.api.gouv.fr/communes?lat=…&lon=…` pour obtenir le département puis interrogation `/search` filtrée par `departement` (NAF et effectif conservés), budget par défaut de 200 pages. Le service OpenAPI est retenté 2 fois et le cache « stale » sert les réponses déjà obtenues sur 429/5xx. Mesures live locales : Metz `bbox=6.16,49.10,6.20,49.13` → 200, 61 objets, 7 pages, 2,7 s ; département 01 avec NAF 10.71C → mode département, 338 objets dans la bbox sur 787 annoncés, 32 pages, 15 s.
- **`population`** (`zoneBusiness.js`) : ≤ 12 communes → API Melodi (inchangé) ; > 12 communes ou erreur « Trop de communes » → API géographique INSEE `geo.api.gouv.fr/communes?codeDepartement=…&fields=nom,code,population,centre,codeDepartement`, lot par département, somme des populations des communes retenues dans la bbox. Mesures live : Metz (4 communes Melodi) 200 en 8,9 s ; `bbox=6.0,48.9,6.5,49.3` → 200, 253 communes, 2 pages, 2,3 s.
- **`permis`** (`zoneBusiness.js`) : ne retient que les ressources DiDo SDES contenant une colonne de logements (`nb.*lgt`) ; ≤ 12 communes → boucle par commune ; > 12 communes → un seul CSV DiDo filtré par département (`DEP_CODE=eq:XX`) puis filtrage local sur les communes de la bbox, sans lookup cadastre en mode département ; en mode département les plafonds de lecture sont portés à 200 000 lignes et 512 Mo (les plus gros CSV départementaux passent). Un géocodage BAN absent avec lieu-dit ou parcelle dérivée ne plante plus (`outcome.geocode` protégé). Mesures live : Metz 200, 392 objets, 14 pages, 27 Mo, 34 s ; département 01 → 2 294 objets, 48 pages, 31 Mo, 31 s.
- **`dvf`** (`src/layers/franceIgn/zoneFlux.js`) : ≤ 12 communes → fichiers communaux annuels ; > 12 communes → CSV départemental gzippé `latest/csv/{millésime}/departements/{dept}.csv.gz` du dernier millésime publié, décompressé via `DecompressionStream`, filtré sur la bbox. Un département sans aucun fichier publié lève un blocage chiffré explicite (`DVF non publié pour ce département/zone`, 404, millésimes tentés) au lieu de renvoyer zéro vente. Mesure live : bbox de 33 communes de l'Ain → 1 378 objets, 1 page CSV.gz, 42 383 lignes, 3 s. **Reste bloqué** : la Moselle (57), le Bas-Rhin (67) et le Haut-Rhin (68) ne sont pas publiés dans `files.data.gouv.fr/geo-dvf` (404 sur tous les millésimes testés) ; la source officielle ne fournit aucun fichier pour ces départements.
- **`cadastre`** (`zoneFlux.js`, `simulationEngine.js`, `scripts/atlas-simulation.mjs`) : la route de simulation transmet `aggregate=1` ; la route lit toutes les parcelles de chaque commune (sans plafond d'objets) dans la bbox, calcule le nombre exact de parcelles et la contenance totale, puis émet une synthèse par commune (`nb_parcelles`, `contenance`, `commune`, centroïde de la bbox communale). L'extracteur `cadastre` lit `parcelles/nb_parcelles/count`. Mesure live Metz : 200, 8 résumés de communes, 3,6 s (ex. commune 57463 : 15 580 parcelles, 17 286 249 m² dans la bbox), sans repli local.
- **WFS** (`src/layers/franceIgn/wfsFlux.js`) : suppression des plafonds `maxObjects=250` et `maxBytes=160 Mio` (`WFS_STREAM_MAX_OBJECTS=FLUX_MAX_OBJECTS`, `WFS_STREAM_MAX_BYTES=Infinity`), cible de page portée à 20 Mio, pagination toujours plafonnée à 18 pages avec budget `ceil(remaining / pages restantes)` et première page streamée bornée à 64 objets, géométries `Polygon` recopiées sans `JSON.parse` complet et flux JSON feature par feature. Les niveaux EPCI et communes France entière ne sont plus refusés avant le flux : complets en Node (EPCI 694 objets, 7 pages, 100 456 253 o ; communes 17 464 objets, 17 pages, 337 563 570 o). En live Worker, régions (10/10, 4 pages, 37,9 Mo) et départements (65/65, 3 pages, 44,6 Mo) terminent ; EPCI et communes sont coupés vers ~45 Mo par la mémoire des réponses amont retenue par le runtime (limite d’environnement documentée dans `docs/france/FLUX-WFS.md`, pas un plafond applicatif).
- **Qualité instantanée** (`scripts/atlas-simulation-qualite.mjs`, `src/layers/atlas/simulationQualiteSnapshot.js`) : le rapport de l'échantillon par défaut (`sample=1000`, `seed=20261217`, sans `parType`, `types` ni `scope`) est précalculé dans un module importé par la route ; la réponse par défaut est servie sans recalcul avec `X-Atlas-Qualite-Snapshot: 1` et `Cache-Control: public, max-age=300`. `refresh=1` (ou `recalcul=1`) force le recalcul réel ; toute requête non standard (autre graine, taille, scope, types) recalcule aussi.
- **Moteur** : une couche requise vide avec blocage de repli (`meta.blocked`) produit désormais un blocage `source_bloquee` explicite, jamais un résultat à zéro.

### Rapport qualité après l'étape 23

Échantillon `1000` cas, graine `20261217`, mode stratifié (`metropole` 704, `dom` 114, `etranger` 182), 42 types et 20 pays couverts. Chaque ligne vient d'une exécution réelle de `/api/atlas/simulation` (processus incrémental avec sauvegarde JSONL cas par cas et reprise après blocage réseau amont ; aucun résultat inventé). Relevé : `2026-12-17T10:30:16.936Z`.

| Indicateur | Avant étape 23 (étapes 18/20/21) | Après étape 23 | Évolution |
| --- | ---: | ---: | ---: |
| Résultats réels (`statut=resultat`) | 406 (40,6 %) | **912 (91,2 %)** | +506 cas, +50,6 pts |
| Blocages nommés et chiffrés (`statut=bloque`) | 594 (59,4 %) | **88 (8,8 %)** | −506 cas, −50,6 pts |
| Erreurs techniques (HTTP/exception) | 0 (0 %) | **0 (0 %)** | 0 |
| **Total échantillon** | **1000 (100 %)** | **1000 (100 %)** | — |

| Territoire | Cas | Réels avant | Réels après | Bloqués avant | Bloqués après | Taux avant | Taux après |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| France métropolitaine | 704 | 247 | 646 | 457 | 58 | 35,1 % | **91,8 %** |
| DOM | 114 | 65 | 102 | 49 | 12 | 57 % | **89,5 %** |
| Étranger | 182 | 94 | 164 | 88 | 18 | 51,6 % | **90,1 %** |
| **Total** | **1000** | **406** | **912** | **594** | **88** | **40,6 %** | **91,2 %** |

### Blocages par source — avant / après

| Source | Cas bloqués avant | Cas bloqués après | Occurrences après | Évolution |
| --- | ---: | ---: | ---: | ---: |
| `zone-flux:entreprises` | 339 | 22 | 22 | −317 |
| `zone-flux:population` | 296 | 8 | 8 | −288 |
| `zone-flux:geocode` / `zone-travel:geocode` | 182 | 2 | 2 | −180 |
| `zone-flux:ban` | 142 | 0 | 0 | −142 |
| `zone-flux:permis` | 88 | 31 | 31 | −57 |
| `zone-flux:cadastre` | 46 | 9 | 9 | −37 |
| `zone-flux:dvf` | 55 | 25 | 25 | −30 |
| `zone-flux` (divers) | 12 | 0 | 0 | −12 |
| `zones:marches-publics-boamp` | 1 | 0 | 0 | −1 |
| `wfs-zone:roads` | 3 | 3 | 3 | 0 |

Codes après : `source_bloquee` 86 cas / 98 occurrences ; `geocodage_zone_bloque` 2 cas / 2 occurrences. 60 cas en résultat réel utilisent des substitutions étrangères déclarées (`cadastre` 34, `dvf` 44, `permis` 9, un cas pouvant en cumuler plusieurs).

### Raisons des 88 blocages restants

| Source et raison | Cas |
| --- | ---: |
| `zone-flux:entreprises` — plafond technique de pages atteint | 13 |
| `zone-flux:entreprises` — requête par zone échouée (429/5xx amont) | 5 |
| `zone-flux:entreprises` — département introuvable pour la zone | 4 |
| `zone-flux:population` — requête par zone échouée (geo.api indisponible/504) | 8 |
| `zone-flux:permis` — géocodage en échec (BAN 504 pendant le relevé) | 9 |
| `zone-flux:permis` — plafond technique d'objets atteint | 4 |
| `zone-flux:permis` — plafond technique d'octets atteint | 6 |
| `zone-flux:permis` — source par zone en échec | 2 |
| `zone-flux:permis` — aucune source mondiale ouverte (étranger) | 7 |
| `zone-flux:dvf` — non publié pour cette zone (communal, 57/67/68) | 7 |
| `zone-flux:dvf` — non publié pour ce département (57/67/68) | 7 |
| `zone-flux:dvf` — aucune source mondiale ouverte (étranger) | 6 |
| `zone-flux:cadastre` — aucune source mondiale ouverte (étranger) | 5 |
| `wfs-zone:roads` — plafond technique d'objets WFS atteint (50 000) | 3 |
| `zone-travel:geocode` — adresse introuvable (1) ou géocodage en échec (1) | 2 |

**Restes réellement bloqués** : DVF 57/67/68 absents de la source officielle (14 cas France) ; plafonds de pagination/lecture assumés et chiffrés (entreprises 13, permis 10, WFS routes 3) ; limites étrangères sans équivalent ouvert (18 cas) ; indisponibilités amont observées pendant le relevé (BAN/geo.api 504 et 429, 27 cas) ; 2 géocodages de zone. Aucun chiffre inventé, aucun repli silencieux.

### Route qualité instantanée

Le module `src/layers/atlas/simulationQualiteSnapshot.js` embarque le rapport ci-dessus (`QUALITE_SNAPSHOT_DEFAUT`). Contrôle local de `GET /api/atlas/simulation-qualite` par défaut : **200 en 55 ms**, en-têtes `X-Atlas-Qualite-Snapshot: 1`, `X-Atlas-Qualite-Echantillon: 1000`, `X-Atlas-Qualite-Reels: 912`, `X-Atlas-Qualite-Bloques: 88`, `Cache-Control: public, max-age=300`. Contrôle `?refresh=1&sample=2&types=stress_foncier&seed=20261217` hors ligne : **200**, `Cache-Control: no-store`, pas d'en-tête snapshot, recalcul réel du rapport (`total=2`, blocages nommés). Toute requête non standard (`sample`, `seed`, `scope`, `types`, `parType`) recalcule également.

## Étape 28 — relevé 1 000 cas : 977 réels / 23 bloqués, receipts et accueil

- **Blocages levés** : fusion du relevé existant (912 réels / 88 bloqués) avec
  une relance des 88 cas sur le code corrigé
  (`src/layers/franceIgn/zoneBusiness.js`, `zoneFlux.js`,
  `scripts/atlas-simulation.mjs`, snapshot
  `src/layers/atlas/simulationQualiteSnapshot.js`, `generatedAt:
  2026-12-17T13:01:09.043Z`) : **977 réels, 23 bloqués, 0 erreur, 97,7 %**.
  Snapshot live `/api/atlas/simulation-qualite` : 19 928 o en 0,28 s.
- **23 restes bloqués, nommés et chiffrés** :
  - 14 DVF officiels absents : Mayotte 976 (8), Moselle 57 (2), Bas-Rhin
    67/Strasbourg (4) ;
  - 6 permis étrangers sans source officielle spatiale / OSM vide :
    Australie (2), Canada (2), États-Unis (1), Suisse (1) ;
  - 3 WFS `roads` bloqués par le plafond technique de 50 000 objets :
    Oise, Alpes-Maritimes, Landes (5 000 lus, 145 923 à 180 005 annoncés).
- **`tests/atlas-receipts.test.mjs` réparé** : copies complètes des fixtures
  attendues ; `node --test tests/atlas-receipts.test.mjs` passe.
- **Accueil** : coût réel mesuré `responseEnd=135 ms`, `domInteractive=344 ms`,
  `load=666 ms`, `FCP=368 ms`, ~260 Ko. Les 4,57 s précédemment observés
  venaient de `waitUntil: 'networkidle'` et des requêtes IA différées ; aucun
  changement de code n’a été nécessaire.
- **WFS** : voir `docs/france/FLUX-WFS.md` (cause CPU Worker ~2–3 s, fallback
  relais brut EPCI/communes, 4 niveaux complets en Node).

## Étape 30 — routes WFS sans plafond, DVF et permis étrangers

### Relevé complet 1 000 cas (graine 20261217)

| Indicateur | Étape 28 (avant) | Étape 30 (après) |
|---|---|---|
| Réels | 977 (97,7 %) | 979 (97,9 %) |
| Bloqués | 23 | 21 |
| Erreurs | 0 | 0 |
| Métropole | 695/704 | 697/704 (99,0 %) |
| DOM | 106/114 | 106/114 (93,0 %) |
| Étranger | 176/182 | 176/182 (96,7 %) |

Rapport : `generatedAt: relevé brut `2026-12-17T17:33:20.045Z`, fusion `2026-12-17T18:08:31.682Z``. Blocages après : `zone-flux:dvf` 14 (Mayotte 8, Moselle 2, Bas-Rhin 4), `zone-flux:permis` 6 (permis étrangers : Australie 2, Canada 2, États-Unis 1, Suisse 1), `zones:marches-publics-boamp` 1 (Haute-Marne : aucun objet de la couche publiée dans la bbox). Relevé brut : **970 réels / 30 bloqués** ; fusion avec la relance de 9 cas bloqués par indisponibilité transitoire (4 permis France, 4 population, 1 Espagne `stress_foncier` / Overpass), tous repassés `resultat` (dont 3 substituts OSM pour l’Espagne) ; le BOAMP Haute-Marne reste bloqué par absence d’objet dans la bbox..

### Routes WFS sans plafond applicatif

- **Cause** : dans `scripts/atlas-wfs-zone.mjs`, la route `/api/atlas/wfs-zone` servait `roads` avec le flux borné par `FLUX_MAX_OBJECTS = 100 000` et `WFS_STREAM_MAX_OBJECTS`, soit 50 000 objets lus/rendus après le relais ; les bbox Oise (`1.54941,49.0925,2.62599,49.7925`, 180 005 annoncés), Alpes-Maritimes (`6.76866,43.3532,7.73694,44.0532`, 175 602) et Landes (`-0.98658,43.5431,-0.01522,44.2431`, 145 923) dépassaient ce plafond.
- **Correction** : `roads` passe sur `queryZoneRaw` (relais brut JSON multi-pages, sans plafond d'objets, de pages ni d'octets) pour Node et le Worker ; `X-WFS-Mode: raw-relay` ; `queryZoneRaw` télécharge jusqu'à 6 pages en parallèle (`arrayBuffer()`), émet par blocs de 512 Kio et accepte `features` en dernier ; `pointDeFeature` lit aussi les géométries GeoJSON brutes (`geometry.coordinates`) ; la simulation vérifie `features.length === matched` et bloque sinon avec `Pagination WFS incomplète…`.
- **Mesure réelle Landes** : 30 pages, 124 261 010 octets, 36,1 s, JSON valide, `matched=145 923`, `features=145 923` ; cas `ATL-02352` : 200 `resultat`, `wfs:roads` 145 923/145 923.
- **Après relevé** : les 3 cas sont passés `resultat` (`charge_voirie` métropole **7/7**, avant 4/7) : Oise `ATL-08682`, Alpes-Maritimes `ATL-07426`, Landes `ATL-02352` ; aucun plafond résiduel..
- **Limite technique** : il n'y a plus de plafond applicatif caché sur `roads` ; si une source annonce plus de features que le relais n'en reçoit, le blocage est nommé et chiffré. Les autres couches WFS conservent leurs budgets propres.

### DVF : 14 absences structurelles nommées

- Source officielle : DGFiP via `https://www.data.gouv.fr/fr/datasets/demandes-de-valeurs-foncieres/` (200). Test HEAD `https://files.data.gouv.fr/geo-dvf/latest/csv/{2021..2025}/departements/{57,67,68,976}.csv.gz` : **404 `NoSuchKey`** pour chaque millésime et chaque département ; contrôle `75` : 200. La DGFiP ne publie pas l'Alsace (67/68), la Moselle (57) ni Mayotte (976) (Livre foncier / régime local).
- Les 14 cas restent bloqués mais la raison `zoneFlux.js` nomme le(s) département(s), les millésimes et fichiers testés, la source officielle et l'URL ; le blocage de simulation porte aussi `preuve.request`, `preuve.sourceUrl`, `preuve.explication` et `preuve.responseTestee` avec la réponse 404 exacte. Aucun chiffre inventé.
- Détails et preuves : `docs/france/DVF.md`.

### Permis étrangers : 6 cas, portails officiels testés

Aucun des six cas ne dispose d'une source officielle ouverte donnant un comptage spatial exact dans la bbox. Chaque blocage nomme désormais les portails testés (`portailsTestes` dans la raison et dans `preuve.portailsTestes`) ; la preuve est exposée hors `chiffres` par `simulationEngine.js`.

| Cas | Territoire | Bbox | Portails officiels testés et réponses |
|---|---|---|---|
| `ATL-07614` | Wimmera (Australie) | `142.42481,-37.47,142.47519,-37.43` | data.gov.au (`building-permit-activity-data-2025` 200, XLSB non spatial) ; Data VIC ; data.europa.eu |
| `ATL-08976` | NSW (Australie) | `147.00842,-32.18296,147.05567,-32.14296` | data.nsw (`online-da-data-api` 200, sans ressource spatiale) ; planningportal CKAN (202 vide) ; data.gov.au ; data.europa.eu |
| `ATL-04918` | Ontario (Canada) | `-86.03209,49.98068,-85.96986,50.02068` | Canada Open Data ; Ottawa/Toronto/Peel ; data.ontario CKAN (`building permits` 200, 1 résultat hors permis) ; data.europa.eu |
| `ATL-05870` | Colombie-Britannique (Canada) | `-125.03731,54.98125,-124.96757,55.02125` | Canada ; B.C. Open Data (`building-permits-bper-` 200, CSV/XLSX agrégé SGC sans coordonnées) ; City of Victoria ; data.europa.eu |
| `ATL-07423` | Texas (États-Unis) | `-98.56901,31.24389,-98.52221,31.28389` | data.gov ; data.texas.gov (Socrata : `Collin CAD Building Permits` un comté sans lat/lon, `Key Economic Indicators`) ; Open Data for Kilgore ; data.europa.eu ; Overpass indisponible sur les 3 serveurs |
| `ATL-06038` | Vaud (Suisse) | `6.50294,46.6157,6.5612,46.6557` | opendata.swiss ; data.europa.eu ; viageo.ch (200) ; WMS `vd.demande_permis_construire` (GetCapabilities 200) ; WFS 400 ; REST ArcGIS 403 ; extrait payant 1 CHF/km² + 25 CHF |

- **Résultat après relevé** : les 6 restent `source_bloquee` avec portails testés nommés (aucune source officielle ouverte avec comptage exact dans la bbox) ; Espagne `ATL-08133` (`stress_foncier`) est repassée `resultat` avec 3 substituts OSM après rétablissement d’Overpass ; Vaud `ATL-06038` reste bloquée dans ce relevé..
- Vaud : la couche officielle WMS existe mais le comptage/extrait est payant et ni WFS ni REST ArcGIS ne répondent ; un substitut OSM (mesure non officielle, `construction` 279 objets observés lors du test ciblé) peut lever le cas si Overpass répond, sinon le blocage reste nommé avec les portails testés.

### Contrôle France court

`node scripts/run-atlas-simulation-qualite.mjs --sample=100 --seed=20261217 --scope=metropole` : avant **34/34 réels (100 %)**, après **34/34 réels (100 %), 0 bloqué, 0 erreur, 0 substitution** (second passage : le premier passage à 32/34 comportait 2 blocages transitoires `zone-flux:entreprises`, cas repassés `resultat` au second passage).

### Tests et vérifications

- `tests/atlas-etape30-france-restes.test.mjs` : 3/3 (relais brut multi-pages sans plafond, `pointDeFeature` GeoJSON, blocage DVF avec URL/404/note).
- Tests ciblés : `atlas-etape9-flux-wfs` (routes WFS), `atlas-etape10-zone-flux` (DVF), `atlas-etape19-qualite`, `atlas-etape24/25/26/27` (sources officielles et permis), `atlas-etape30-france-restes`, `atlas-simulations` + `atlas-simulations-engine` : **46/46** sur ce lot final.
- `npm run lint` (0), `npm run lint:atlas` (0, 21 scripts), `npm run check:boundaries` (0), `npm run build` (0, 244 assets / 13 848 sources), `node --test mcp/sextant-3d/*.test.mjs` (46/46).
- `node mcp/sextant-3d/apprentissages-index.mjs --check` : 0.

## Étape 31 — DVF Alsace-Moselle-Mayotte et BOAMP Haute-Marne

### Relevé complet 1 000 cas (graine 20261217)

| Indicateur | Étape 30 (avant) | Étape 31 (après) |
|---|---|---|
| Réels | 979 (97,9 %) | 980 (98,0 %) |
| Bloqués | 21 cas | 20 cas / 21 occurrences |
| Erreurs | 0 | 0 |
| Métropole | 697/704 | 698/704 (99,1 %) |
| DOM | 106/114 | 106/114 (93,0 %) |
| Étranger | 176/182 | 176/182 (96,7 %) |

Rapport : `generatedAt: 2026-12-17T20:31:23.692Z`. Blocages après : `zone-flux:dvf` **14 cas** (Mayotte 8 : Mamoudzou 4 et département 976 4 ; Metz 2 ; Strasbourg/Eurométropole 3 ; Bas-Rhin département 1), `zone-flux:permis` **6 cas** étrangers (Australie 3 : NSW, Victoria, Wimmera ; Canada 2 : Ontario, Colombie-Britannique ; États-Unis 1 : Texas) ; `ATL-07614` porte en plus un second blocage `zone-flux:cadastre` (21 occurrences pour 20 cas). Aucun cas `erreur`, aucune substitution inventée.

Relevé brut : **967 réels / 33 bloqués / 0 erreur**. Relance des 15 blocages transitoires (6 DVF étrangers, 3 géocodages, 2 matrices de trajet, 1 météo, 1 points insuffisants, 1 permis France, 1 entreprises) : 13 repassés `resultat` ; `ATL-00715` reste d'abord bloqué (`Trop de communes dans la zone`), `ATL-04918` (Ontario) bascule du DVF transitoire vers son blocage structurel `zone-flux:permis` → **980 réels / 20 bloqués**. Le contrôle de non-régression de la bbox départementale (voir ci-dessous) recalcule 5 cas : `ATL-07351` redevient bloqué DVF (Bas-Rhin), `ATL-00715`, `ATL-01476`, `ATL-02341` et `ATL-05006` sont `resultat` → **980 réels / 20 bloqués / 0 erreur** consolidés.

### BOAMP Haute-Marne : bbox départementale dynamique, limitée aux couches zonales

- **Cause** : pour un cas `veille_marches` au niveau département 52, la bbox était un carré fixe de ±0,35° autour du chef-lieu (Chaumont, nord `48,4465`), alors que l'unique point BOAMP dérivé du département est posé au centre de la commune la plus peuplée, Saint-Dizier (`48,6319, 4,9399`), hors de cette bbox. Le cas `ATL-01476` répondait donc 503 avec `zones:marches-publics-boamp` sans objet dans la zone.
- **Correction** (`scripts/atlas-simulation.mjs`) : pour un département et une recette qui interroge des couches zonales (`recipe.zones` non vide, ici `marches-publics-boamp`), la bbox est calculée depuis les centres de **toutes** les communes du département via `https://geo.api.gouv.fr/departements/{code}/communes?fields=nom,code,centre&limit=1000`, avec marge de `0,01°` (`bboxDeCentresDeCommunes`, `chargerBboxDepartement`, cache par département). Si l'appel échoue ou ne renvoie aucun centre, repli sur l'ancien carré du chef-lieu. `resoudreBbox` est exportée pour les tests.
- **Portée volontairement limitée** : le drapeau `bboxDepartementale` n'est activé que si la recette a des `zones`. Les recettes DVF/permis au niveau département gardent l'ancienne bbox : une bbox départementale large contient des communes des départements voisins et peut faire lire leurs fichiers publiés (contrôle observé sur `ATL-07351` et `ATL-02341`) ; cette restriction évite ce faux positif.
- **Mesure** : bbox du département 52 = `[4.7062, 47.6023, 5.8643, 48.6736]` (marge comprise), Saint-Dizier y est inclus ; `ATL-01476` répond HTTP 200, `ok: true`, `statut: resultat`, score 100, 0 blocage. Métropole : 697/704 → 698/704.

### DVF 57/67/68/976 : toutes les sources officielles testées, 14 absences nommées

Aucune source officielle ouverte ne donne de ventes localisables pour la Moselle (57), le Bas-Rhin (67), le Haut-Rhin (68) ni Mayotte (976). Preuves détaillées (URLs et réponses exactes) dans `docs/france/DVF.md` :

- DGFiP : page officielle et 6 `.txt.zip` 200, périmètre hors Alsace/Moselle/Mayotte ; geo-dvf départemental 2021–2025 **404 `NoSuchKey`** pour 57/67/68/976 (témoins 54 et 75 : 200) ; DVF géolocalisées 7 ressources 200, même exclusion.
- Cerema DVF+ API mutations : `count: 0` pour Metz 57463, Strasbourg 67482, Colmar 68066 et Mamoudzou 97611 ; témoin Nancy 54395 : `count: 33433` ; témoin 54095 : 22.
- Compilation data.gouv non officielle : 57/67/68 fichiers 200 de 664 octets (en-tête seul, 0 vente), 976 absent, compte sans organisation et licence `notspecified` → écartée.
- Livre foncier/portails : EPELFI et livre foncier Alsace-Moselle 200 (copies payantes), PERVAL/ADSN 200 (base payante), Strasbourg `total_count: 0`, DataGrandEst/Mayotte ouverts sans DVF, recherches data.gouv sans résultat, IGN WFS/cadastre sans mutation, INSEE 404 / 0.
- **Code** (`src/layers/franceIgn/zoneFlux.js`) : `DVF_ABSENCE_SOURCES` nomme les 6 sources testées avec URL et réponse ; `blockage()` propage désormais `sourceUrl`, `explication` et `sourcesTestees` (avant perdus) ; les deux blocages DVF de simulation les portent. Les 14 cas restent bloqués nommément, sans chiffre inventé.

### Tests et vérifications

- `tests/atlas-etape31-dvf-boamp.test.mjs` : 3/3 (bbox départementale 52 couvre Saint-Dizier avec `bboxDepartementale: true`, repli chef-lieu sans centres et sans option, preuves DVF 57/URLA/Cerema/compilation).
- Tests ciblés : `atlas-etape31-dvf-boamp`, `atlas-etape30-france-restes`, `atlas-simulations` : 12/12 ; `atlas-etape19-qualite` vérifie le snapshot 980/20.
- `npm run lint` (0), `npm run lint:atlas` (0), `npm run check:boundaries` (0), `npm run build` (0, 244 assets / 13 848 sources), `node --test mcp/sextant-3d/*.test.mjs` (46/46), `node mcp/sextant-3d/apprentissages-index.mjs --check` (0).

## Étape 33 — la simulation serveur consomme le curseur WFS

### Ce qui a changé

- **Transport par tranches dans la simulation** : `scripts/atlas-simulation.mjs` remplace l'appel WFS unique par `chargerWfsZoneComplet`. Le chargeur appelle `/api/atlas/wfs-zone` avec `startIndex=0`, enchaîne `nextStartIndex` jusqu'à `done`, concatène les `features` et additionne `pages`, `bytes`, `latencyMs` et `chunks`. Une seule logique est partagée par Node et le Worker ; la route sans `startIndex` garde son comportement d'appel unique et les couches non brutes (flux `stream`/`direct`) restent en un appel.
- **Contrôles nommés** : une tranche en erreur donne `Tranche WFS N en échec : …` avec compteurs cumulés ; un `nextStartIndex` non progressif donne `Curseur WFS non progressif` ; un `matched` incohérent entre tranches donne `Pagination WFS incohérente` ; un total `features.length !== matched` donne `Pagination WFS incomplète : nombre d’objets reçus différent du nombre annoncé` (`features=… · matched=…`).
- **Code et test** : `scripts/atlas-simulation.mjs` ; `tests/atlas-etape33-simulation-wfs-curseur.test.mjs` (3 cas : assemblage de tranches, échec de tranche, tranche manquante).

### Preuve Node — Landes `ATL-02352`

- `GET /api/atlas/simulation?cas=ATL-02352` en Node : **HTTP 200, `ok:true`, `statut: resultat`, score 52,8, 0 blocage**. Source `wfs:roads` : `ok:true`, `objets:145 923`, `objetsLus:145 923`, `pages:30`, `bytes:124 261 010`, `fallback:false`.
- Comptage WFS indépendant (`resultType=hits`, bbox Landes) : `numberMatched=145 923` ; `features.length === matched` est vérifié par la simulation.
- Traces réseau : **5 requêtes `hits`** (5 tranches), 30 pages `GetFeature`, durée murale 38,9 s ; mêmes 145 923 objets et 124 261 010 octets qu'à l'étape 30.

### Contrôle France (non-régression)

`node scripts/run-atlas-simulation-qualite.mjs --sample=100 --seed=20261217 --scope=metropole` : **34 cas, 31 réels (91,2 %), 3 bloqués, 0 erreur** ; les 3 blocages sont `zone-flux:entreprises` (source amont momentanément indisponible), aucun blocage WFS et aucune erreur. Le chemin France hors WFS n'est pas modifié.

### Tests et vérifications

- `tests/atlas-etape33-simulation-wfs-curseur.test.mjs` : 3/3 ; `tests/atlas-etape32-wfs-curseur.test.mjs` : 3/3 ; `tests/atlas-etape30-france-restes.test.mjs` + `tests/atlas-simulations.test.mjs` : 9/9 ; `tests/atlas-simulations-engine.test.mjs` : 5/5 → **20/20** sur le lot ciblé.
- `npm run lint` (0), `npm run lint:atlas` (0, 21 scripts), `npm run check:boundaries` (0), `npm run build` (0, 244 assets / 13 848 sources), `node --test mcp/sextant-3d/*.test.mjs` (46/46), `node mcp/sextant-3d/apprentissages-index.mjs --check` (0).

## Étape 35 — la simulation Worker passe par une tranche par invocation

### Ce qui a changé

- **Mode tranche sans état serveur** : `/api/atlas/simulation` accepte `wfsOnly=1` (ou `wfsStartIndex`) et renvoie une seule tranche WFS avec son état : `ok`, `wfsOnly`, `statut:'tranche'`, `wfsLayer`, `wfsLayers`, `startIndex`, `nextStartIndex`, `done`, `matched`, `objects`, `pages`, `bytes`, `latencyMs`, `chunked`, `complete` et `features`. `wfsLayer` est optionnel quand le type n'a qu'une couche WFS brute (cas `roads`), sinon il est requis ; `wfsStartIndex` doit être un entier ≥ 0.
- **Enchaînement Worker** : en runtime Worker, la simulation parente demande chaque tranche à `/api/atlas/simulation?...&wfsOnly=1` par un sous-appel HTTP vers elle-même. Chaque tranche est donc une **invocation Worker séparée** avec son propre quota de 50 sous-requêtes ; le parent boucle `nextStartIndex` jusqu'à `done`, assemble les features et finalise le calcul dans le moteur partagé. Aucun état serveur, aucun hardcode de couche ou de zone, aucun plafond de données.
- **Node et compatibilité** : l'appel direct Node reste complet et inchangé (`chargerWfsZoneComplet` enchaîne les tranches dans le même processus) ; la route sans `wfsOnly`/`wfsStartIndex` garde son comportement. Blocages nommés et chiffrés : tranche en échec (`Tranche WFS N en échec : …`), curseur non progressif, `matched` incohérent entre tranches, total `features.length !== matched` (`Pagination WFS incomplète`).
- **Routeur et front** : aucune modification de `scripts/site-worker.mjs`, `public/atlas/`, `site-deploy.json` ni `src/services/aiProviders.js` ; seuls `scripts/atlas-simulation.mjs`, les tests et les docs changent.

### Test de coupure

`tests/atlas-etape35-simulation-worker-tranches.test.mjs` : 12 objets simulés, `pageSize=2`, `slicePages=2`, quota de 6 sous-requêtes par invocation. En un seul appel, la 2e tranche coupe après le quota (`Tranche WFS 2 en échec`). En chaînant 3 invocations `wfsOnly` (5 sous-requêtes chacune), les 12 features sont assemblées (6 pages, 3 tranches, `done:true`) avec des compteurs `matched`, `objects`, `objectsRead`, `pages`, `bytes`, `chunks`, `done`, `nextStartIndex` et un ordre de features identiques au mode direct sans quota.

### Preuves Node

- **Landes `ATL-02352`** : HTTP 200, `statut: resultat`, score 52,8, 0 blocage ; `wfs:roads` `objets:145 923 = objetsLus:145 923`, `pages:30`, `bytes:124 261 010`, 5 requêtes `hits` (5 tranches), 30 pages `GetFeature`, durée 52,4 s ; `numberMatched` WFS indépendant = 145 923.
- **Oise `ATL-08682`** : HTTP 200, `statut: resultat`, score 31,2, 0 blocage ; `wfs:roads` `objets:180 005 = objetsLus:180 005`, `pages:37`, `bytes:138 716 063`, 7 requêtes `hits` (7 tranches), durée 53,5 s.

### Tests et vérifications

- Tests ciblés (`etape35`, `etape33`, `etape32`, `etape30`, `simulations`) : **18/18** ; avec `atlas-simulations-engine` : **23/23**.
- `npm run lint` (0), `npm run lint:atlas` (0, 21 scripts), `npm run check:boundaries` (0), `npm run build` (0, 244 assets / 13 848 sources), `node --test mcp/sextant-3d/*.test.mjs` (46/46), `node mcp/sextant-3d/apprentissages-index.mjs --check` (0).

## Étape 37 — binding de service vers soi et agrégat par tranche

### Constat en production (avant correctif, 17 décembre 2026)

- `/api/atlas/simulation-qualite` : HTTP 200, `x-atlas-qualite-reels: 980`, `x-atlas-qualite-bloques: 20`, snapshot 1, 1,18 s.
- `/api/atlas/simulation?cas=ATL-01476` : HTTP 200, `statut: resultat`, score 100, 0 blocage, 5,7 s.
- `/api/atlas/simulation?cas=ATL-02352` (Landes) : HTTP 503, `statut: bloque`, score null, 3 blocages (`zone-flux:entreprises`, `zone-flux:ban`, `wfs-zone:roads`), 6,96 s ; `entreprise`/`ban` montrent `Too many subrequests by single Worker invocation`, et `roads` est bloqué avec `latencyMs: 0` et aucune requête (réponse non JSON du sous-appel à soi-même).
- Le mode tranche public isolé fonctionne : `/api/atlas/simulation?cas=ATL-02352&wfsOnly=1&wfsLayer=roads&wfsStartIndex=0` → HTTP 200, `statut: tranche`, 30 000 objets, 6 pages, 24 773 017 octets, `nextStartIndex: 30000`, 19,6 s.

### Cause réelle

- Le Worker de production tourne sur Cloudflare Workers for Platforms (site `*.freebuff.site`) : un `fetch` d'un Worker vers son propre hostname public de la même zone est refusé (erreur 1042 / boucle locale), avec une réponse non JSON immédiate. Le transport par sous-appel HTTP introduit à l'étape 35 ne créait donc aucune invocation séparée en production.
- Même quand les tranches fonctionnent, un parent qui conserve 145 923 à 180 005 géométries WFS (124 à 139 Mo de JSON brut) dépasse la mémoire Worker de 128 Mo.

### Correctif

- **Binding de service vers soi** : `scripts/site-worker-starnet.mjs` et `scripts/site-worker.mjs` transmettent le `ctx` du handler `fetch` à la route simulation. `scripts/atlas-simulation.mjs` résout `options.workerContext.exports.default` (loopback `ctx.exports` fourni automatiquement par le runtime pour une compatibilité ≥ 2025-11-17 ; `site-deploy.json` est en `2026-12-14`), avec repli sur `env.WORKER_SELF_REFERENCE` s'il est injecté. Chaque appel `binding.fetch(request)` crée une **invocation Worker distincte** avec son propre quota de 50 sous-requêtes ; un sous-appel compte pour 1 sous-requête chez le parent (plafond de 32 invocations par requête, ici 5 à 7 tranches + parent).
- **Tranches agrégées par maille** : en mode binding, le parent demande chaque tranche avec `wfsOnly=1&wfsAggregate=1&wfsGrille=<n>` (n = `colonnesMaille(filtres.maille)`, partagé avec le moteur). La tranche agrège ses features en cellules compactes (`compte`, métriques, exemples, `horsBbox`) avec `agregerFeaturesWfs`, même règle que `primitiveMaille` ; le parent fusionne les cellules et reconstruit des features compactes (`__agregat`) que le moteur partagé traite sans connaître le détail brut. Aucun état serveur, aucun plafond d'objets/pages/octets, aucune géométrie brute renvoyée au parent.
- **Moteur** : `primitiveMaille` accepte `__agregat` (compte et exemples) pour garder des totaux et exemples identiques ; `sourcesResume` des couches WFS lit `entry.objets` (total réel) avant la longueur du tableau compact ; `colonnesMaille` centralise la dimension de la maille.
- **Node et compatibilité** : sans binding, le chemin Node reste direct et inchangé ; `wfsOnly=1` sans `wfsAggregate` garde la réponse brute de l'étape 35 ; le repli `fetch` public ne sert plus qu'aux runtimes Worker sans binding (et nomme désormais la réponse HTTP non JSON).

### Tests et preuve locale

- `tests/atlas-etape37-simulation-binding-soi.test.mjs` : 3 tests (binding `ctx.exports.default` prioritaire + repli `WORKER_SELF_REFERENCE` + paramètres de tranche ; agrégat 3 tranches égal au chemin direct sur mailles, métriques, exemples, totaux et hors-bbox ; mode `wfsAggregate` compact sans `features` brutes).
- Intégration locale bbox `-0.55,43.85,-0.45,43.93`, `charge_voirie` : chemin direct HTTP 200 score 25, `entreprises:5/18`, `ban:17850/17850`, `wfs:roads:7260/7260` ; chemin binding HTTP 200 score 25, mêmes cellules, mêmes sources, 1 appel de tranche.
- Lot ciblé (`etape37`, `etape35`, `etape33`, `atlas-simulations-engine`, `atlas-simulations`) : 20/20.
- `npm run lint` (0), `npm run lint:atlas` (0, 21 scripts), `npm run check:boundaries` (0), `npm run build` (0, 244 assets / 13 848 sources), `node --test mcp/sextant-3d/*.test.mjs` (46/46), `node mcp/sextant-3d/apprentissages-index.mjs --check` (0).

### Ce qui reste

- **Re-mesure production après publication** : le correctif n'est pas publié par cette session ; après publication par l'autre chat, appeler `ATL-02352`, `ATL-08682`, `simulation-qualite` et `ATL-01476` pour confirmer le binding `ctx.exports` en ligne, le quota parent (≈ 44 sous-requêtes pour Oise), la mémoire, la durée totale et les scores.

## Ce qui reste pour les étapes suivantes

- **Worker — validation en ligne** : le chemin binding de service + tranches agrégées (étape 37) reste à mesurer en production après publication : `ctx.exports.default` disponible, durée cumulée des 5 à 7 tranches séquentielles, quota parent et mémoire.

- **Territoires étrangers — limites restantes (étape 24)** : après sources officielles dynamiques et bbox élargie, il reste **6 cas `source_bloquee`** sur 182 (5 `zone-flux:permis`, 1 `zone-flux:entreprises`, pays Australie 2, Canada 2, États-Unis 1, Pays-Bas 1) ; `points_insuffisants` est à 0 et les erreurs techniques à 0. Les substituts OSM (105 occurrences) sont des mesures réelles mais **ni actes de vente, ni parcelles légales, ni permis officiels** ; leur couverture dépend d'OSM local. La découverte officielle dépend des API des portails (CKAN/DCAT/ArcGIS/WFS) ; beaucoup ne fournissent pas de comptage spatial dans la bbox. Les sources publiques Overpass/Taginfo/Banque mondiale/Wikidata/data.europa restent soumises à variation de charge (cache, retry, seconde passe rapide, repli multi-endpoints et REST Countries).
- **Sources amont France (étape 23)** : les blocages France passent de 594 à 88 cas sur 1000. Restent des plafonds techniques chiffrés (entreprises > 200 pages : 13 cas ; permis : 10 cas ; WFS routes : plus de plafond applicatif depuis l'étape 30, simulation par tranches depuis l'étape 33), les indisponibilités amont de geo.api/BAN observées pendant le relevé (27 cas, 429/5xx/504), 2 géocodages de zone et 14 cas DVF 57/67/68/976 non publiés par la source officielle (source nommée, réponses et URL dans le blocage). Les budgets de pages/objets peuvent encore être ajustés selon les limites réelles du Worker.
- **Seuils métier supplémentaires** : ajouter les correspondances dans `SEUIL_METRIQUES` et les extracteurs dans `EXTRACTEURS` si de nouvelles métriques sont mesurées (sinon elles restent déclarées non applicables, jamais inventées).
- **Maillage plus fin** : la grille actuelle est une grille bbox (6×6, 8×8 pour IRIS/quartier) ; un découpage communal/IRIS officiel pourra réutiliser les mêmes primitives sans changer les recettes.
- **Rendu globe enrichi** : étiquettes détaillées, clustering des mailles à faible zoom.
