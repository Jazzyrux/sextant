# ATLAS — simulations paramétrables (10 000 cas B2B, pièce 2)

Le catalogue de 10 000 cas (`docs/ATLAS-CAS-10000.md`, pièce 1) porte pour chaque cas un bloc `simulation` : un type parmi **42**, des paramètres (zone, niveau, seuils, filtres, critère de score), un rendu parmi **7 modes**. Cette pièce ajoute **un seul moteur partagé** qui exécute n'importe quel cas, ou des paramètres libres, sur les **données réelles** des routes ATLAS existantes. Aucun chiffre n'est inventé : quand une source manque, la réponse est un **blocage numéroté, nommé et chiffré**.

## Ce qui a été ajouté

| Fichier | Rôle |
| --- | --- |
| `src/layers/atlas/simulationPrimitives.js` | 7 primitives pures : `maille`, `score`, `classement`, `seuils`, `isochrone`, `reseau`, `tournee`, plus `haversineKm`, `RENDER_MODES`, `SEUIL_METRIQUES`. |
| `src/layers/atlas/simulationEngine.js` | Recettes des 42 types (`SIMULATION_TYPES`), extracteurs réels (`EXTRACTEURS`), pipeline unique (`runSimulationEngine`), légende choroplèthe réutilisée de `choropleth.js`, modèle de rendu des 7 modes. |
| `src/layers/atlas/simulationExport.js` | Exports purs : CSV normalisé (BOM, CRLF, blocages puis classement) et livrable texte lisible ; nom de fichier daté. |
| `scripts/atlas-simulation.mjs` | Route Worker `GET|HEAD /api/atlas/simulation` (`cas` ou `type`, `zone`/`bbox`, `niveau`, `rendu`, `seuils`, `filtres`, `critere_score`, `sources`, `format=json|csv|texte`). |
| `public/atlas/simulation.js` + `.css` | Panneau `#panel-simulation`, aperçu SVG, légende, tableau classé, export CSV/texte, rendu des 7 modes sur le globe (desktop et mobile). |
| `scripts/site-worker.mjs`, `scripts/atlas-http.mjs`, `scripts/atlas-ai-catalog.mjs` | Branchement Worker et middleware, outil IA `atlas_simulation`, skill `atlas:simulation`, route ajoutée au catalogue d'outils. |
| `public/atlas/catalogue-cas.js/.css` | Bouton **« Lancer la simulation »** sur chaque carte de cas ; il appelle `ATLAS_SIMULATION.runCase(id, cas)`. |
| `public/atlas/ai-workspace.js` | Intention locale « Lance la simulation ATL-00051 » / « simulation &lt;type&gt; » : exécute la route, rend une carte avec score, blocages et liens d'export, bouton « Ouvrir la simulation ». Carte structurée aussi pour l'outil IA `atlas_simulation`. |
| `index.html`, `public/atlas/app.js` | Chargement du script/style et appel `window.ATLAS_SIMULATION?.draw(ctx)` dans la boucle de rendu du globe. |
| `tests/atlas-simulations-engine.test.mjs`, `tests/atlas-simulations.test.mjs`, `tests/atlas-ai-workspace.test.mjs` | Tests moteurs/primitives, cas réel DVF chiffré, 42 types, 7 rendus VM desktop/mobile, route HTTP, Worker, panneau, bouton catalogue, chat IA. |

## Une seule logique partagée

```
cas du catalogue (ou paramètres libres)
        │
        ▼
scripts/atlas-simulation.mjs
  ├─ chargement du cas via loadCaseCatalogue(env) (route catalogue existante)
  ├─ bbox : paramètre bbox, sinon géocodage réel zone-travel?q=
  ├─ collecte des couches requises : zoneFluxRoute (layer=...), wfsZoneRoute, zoneTravelRoute?points= (matrice), zoneReferentialsRoute?name=naf
  └─ runSimulationEngine({type, bbox, seuils, filtres, rendu, couches, wfs, chargerVoyage})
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

- **Zéro doublon** : le front n'applique aucun filtre ni calcul métier ; il affiche le JSON de la route, dessine `rendu` et télécharge `?format=csv|texte`. Le CSV réutilise `csvEscape` du catalogue. La légende réutilise `choropleth.js`.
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
| `veille_marches` | Veille marchés publics et actualités | seuils, classement | — | `tableau_classe` |
| `tourisme_flux` | Flux touristiques et saisonnalité | maille, score, classement, seuils | population, entreprises, dvf | `heatmap` |
| `controle_urbanisme` | Contrôle réglementaire et urbanisme | maille, score, classement, seuils | permis, cadastre | `carte_choroplethe` |
| `reseau_partenaires` | Réseau de partenaires et fournisseurs | maille, score, classement, reseau, seuils | entreprises, ban | `reseau` |

**Chiffres clés** : **42 types couverts** (recettes valides, 7 rendus par défaut couverts), **7 primitives**, **7 modes de rendu**, **10 000 cas lançables** via `?cas=ATL-xxxxx`. Sur les couches actuellement branchées, **41 types sur 42** produisent un résultat réel ; `veille_marches` est **bloqué explicitement** (`source_non_branchee`, rang 1) car sa source « Marchés publics » n'est pas encore consommée par la recette (l'étape 17 en parallèle publie déjà la couche `marches-publics-boamp` via `/api/atlas/zones`).

## Lancers un cas dans ATLAS

1. Ouvrir ATLAS, panneau **Catalogue des cas B2B** (hub ou `ATLAS_CASE_CATALOGUE.open()`), filtrer ou chercher un cas.
2. Cliquer **« Lancer la simulation »** sur une carte de cas : le panneau **Simulation ATLAS** s'ouvre, exécute `GET /api/atlas/simulation?cas=ATL-xxxxx`, affiche score, blocages éventuels, légende, aperçu SVG et tableau classé, puis cadre le globe et dessine le rendu du mode du cas.
3. Boutons du panneau : **Envoyer sur le globe** (recadre et redessine), **Exporter CSV**, **Exporter le livrable (texte)**, **Fermer**.
4. Depuis le chat IA : demander par exemple `Lance la simulation ATL-00051` (ou `simulation dynamique_prix` avec la bbox du globe). Le mode local exécute la route réelle, affiche la carte, propose `Ouvrir la simulation` et les liens `Télécharger CSV` / `Télécharger le résultat`.
5. Avec une clé IA, l'outil `atlas_simulation` (skill `atlas:simulation`) accepte `cas`, `type`, `zone`, `bbox`, `niveau`, `rendu`, `seuils`, `filtres`, `critere_score`.

### Route HTTP

```http
GET /api/atlas/simulation?cas=ATL-00051&bbox=2.32,48.871,2.33,48.879&seuils=prix_m2_min:0,mutations_min:0
GET /api/atlas/simulation?type=dynamique_prix&bbox=2.32,48.871,2.33,48.879&rendu=tableau_classe&format=csv
GET /api/atlas/simulation?type=isochrones_acces&zone=Lyon&niveau=commune&seuils=isochrone_min:20&format=texte
HEAD /api/atlas/simulation?cas=ATL-00051&bbox=...
```

- `format=json` (défaut) : `200` si `ok:true`, `503` si la simulation est bloquée (corps JSON complet avec `blocages` numérotés).
- `format=csv|texte` : `200` avec `Content-Disposition` daté et en-tête `X-Atlas-Simulation-Status` (`resultat` ou `bloque`) ; le blocage est exporté tel quel.
- `400` : `cas`/`type` manquant, type inconnu, rendu inconnu, `bbox` invalide, format inconnu. `404` : cas inconnu. `405` : méthode autre que GET/HEAD.
- Paramètres surchargeables sur un cas : `bbox`, `zone`, `niveau`, `rendu`, `seuils` (`cle:valeur,cle2:valeur2`), `filtres`, `critere_score`, `sources`, `profile` (trajet).

### Règles de blocage

- Une source requise absente ou en échec produit un blocage `{rang, code, source, raison, chiffres}` ; les rangs sont consécutifs à partir de 1.
- `chiffres` contient uniquement des compteurs mesurés (`sourcesDemandees`, `sourcesDisponibles`, `sourcesManquantes`, `objetsLus`, `pages`, `bytes`, `latencyMs`, `responseStatus`, `seeded...`).
- Codes principaux : `source_non_branchee` (ex. Marchés publics), `source_bloquee`, `source_indisponible`, `referentiel_naf_indisponible`, `zone_non_resolue`, `zone_vide`, `aucune_maille_conforme` (avertissement non bloquant), `matrice_trajet_indisponible`, `matrice_trajet_bloquee`, `plafond_tournee` (avertissement non bloquant).
- Quand une source manque, `ok:false`, `statut:'bloque'`, `score:null`, aucun tableau n'est produit.
- Les seuils dont la métrique n'est pas mesurée sont listés dans `totaux.seuils.non_applicables` et dans le livrable texte (`seuil non mesuré : ...`), sans être comptés conformes.

## Tests et vérifications

```bash
node --test tests/atlas-simulations-engine.test.mjs tests/atlas-simulations.test.mjs tests/atlas-ai-workspace.test.mjs
npm run lint:atlas
npm run check:boundaries
node --test mcp/sextant-3d/*.test.mjs
node mcp/sextant-3d/apprentissages-index.mjs --check
npm run build
```

Couverture ajoutée :

- **Moteur/primitives** : distance réelle, maille, score pondéré, classement, seuils mesurés/non mesurés, isochrone et tournée sur matrice, réseau ; 42 recettes valides, 41 résultats + `veille_marches` bloqué, 7 modes couverts.
- **Cas réel sur zone de test** : point DVF local Paris (`count=123102`, `prixM2=78327.77`) → score 100, 1 maille, métriques exactes dans le tableau, le CSV et le texte.
- **Route HTTP/Worker** : cas `ATL-00051` réel via repli local DVF, blocage numéroté `ATL-00001` (503), `veille_marches`, CSV/texte/HEAD, 400/404/405, branchement Worker et middleware.
- **Rendu VM** : les 7 modes dessinent sur canvas pour desktop `1440×900` et mobile `390×844`, avec rayons isochrones cohérents ; aperçu SVG, légende, tableau et blocages dans le panneau ; export CSV téléchargé.
- **Panneau** : bouton « Lancer la simulation » du catalogue déclenche `runCase(id, cas)`.
- **Chat IA** : intention locale « Lance la simulation ATL-00051 », carte outil `atlas_simulation`, action « Ouvrir la simulation », liens d'export.
- **Non-régression** : scripts/styles présents dans `index.html`, hook `ATLAS_SIMULATION.draw` dans `app.js`, route dans `atlas-http.mjs`, outil et skill déclarés.

## Ce qui reste pour les étapes suivantes

- **Relier la recette `veille_marches` à la couche publiée `marches-publics-boamp`** (étape 17, lisible via `/api/atlas/zones?layer=marches-publics-boamp&bbox=...`) pour la débloquer ; aujourd'hui elle répond `source_non_branchee` avec chiffres.
- **Compléter les replis locaux** : `fr-ban-adresses`, `fr-cadastre-parcels`, `fr-dvf-sales`, `fr-georisques-risks` existent ; `fr-entreprises`, `fr-population-communes`, `fr-permis-construire` sont absents en local et nécessitent les routes amont en ligne (ou un asset à ajouter) pour les démonstrations hors ligne.
- **Seuils métier supplémentaires** : ajouter les correspondances dans `SEUIL_METRIQUES` et les extracteurs dans `EXTRACTEURS` si de nouvelles métriques sont mesurées (sinon elles restent déclarées non applicables, jamais inventées).
- **Maillage plus fin** : la grille actuelle est une grille bbox (6×6, 8×8 pour IRIS/quartier) ; un découpage communal/IRIS officiel pourra réutiliser les mêmes primitives sans changer les recettes.
- **Rendu globe enrichi** : étiquettes détaillées, clustering des mailles à faible zoom, export GeoJSON/PDF si demandé (le CSV et le texte sont déjà là).
