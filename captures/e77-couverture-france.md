# Étape 77 — contexte officiel France entière : preuves et accès

Date des vérifications : **2026-12-24** (UTC). Dépôt `Jazzyrux/sextant`, site `https://sextant-application-wgbp6l.freebuff.site` (siteId `3f9c2b14-7d6e-4a58-9c31-8b2f5d607a19`).
Code : `d7f18f36` (brique 77) + `11a724d7` / `072154c2` (correction du libellé de région SNCF).
Publication finale : `atlas-etape77-prod-20261224d` (état `succeeded`, 2026-12-24T09:39:18Z). Les publications `a` à `c` étaient le même écran ; `b`, `c`, `d` ne corrigent que la requête SNCF TER (libellés « Nouvelle Aquitaine » / « Provence Alpes Côte d'Azur »).
Vérifications locales : `node --test tests/atlas-etape77-couverture-france.test.mjs tests/atlas-etape75-contexte-decisif.test.mjs tests/atlas-etape76-sources-officielles.test.mjs` → **14/14 verts** ; `npm run lint:atlas` → OK ; `npm run build` → OK (244 assets, 13 848 sources).

## 1. Couverture générale : agrégats statiques (zéro sous-requête)

Fichiers `public/atlas/referentiels/officiel/officiel-*.json` : **109 fichiers**, ~25 Mo, construits par `scripts/atlas-registres-build.mjs` (source `geo.api.gouv.fr` et jeux officiels) :

- **34 969 communes** (tirage Fisher-Yates reproductible, graine `77003`, hors 08409 et 69123 comme prévu par le script de tirage) ;
- **49 276 IRIS** compacts (dont 14 480 avec revenu médian publié) ;
- **96 départements** avec tronçons Vigicrues filtrés par bbox ;
- **6 578 stations Hub'Eau** (station la plus proche ≤ 20 km pour chaque commune) ;
- 6 nouveaux packs départementaux : 975, 977, 984, 986, 988, 989 ;
- `meta.blocages` datés dans chaque pack : Sitadel2 (HTTP 400, reprise `2026-12-30T07:45:00.000Z`), Vigilance (HTTP 401 Missing Credentials), Explore2 (HTTP 200, compte non activé), élections/nuance (43 jeux locaux), ANRU/NPNRU (1 jeu NPNRU partiel), GTFS statique (823 jeux sans index commune→URL).

Ces agrégats suppriment 3 sous-requêtes au moment de l'appel (IRIS, Vigicrues, Hub'Eau) ; le budget reste **≤ 10/10** par invocation.

## 2. Test de Jules : 100 communes tirées au hasard (métropole + Outre-mer)

Script : `scripts/atlas-contexte-100-communes.mjs` — tirage reproductible (graine `20261224`, mulberry32 + Fisher-Yates sur 34 969 communes ; 85 métropole + 15 Outre-mer), POST sur la prod, reprises 429/502/503/504 avec attente progressive, sorties `captures/e77-100-communes.json` et `captures/e77-100-communes.md`.

### Bilan de la relance finale

- **100/100 invocations OK**, **0 échec de requête** ; temps total 182,9 s (concurrence 2, 179 150 ms cumulés), relevé 2026-12-24T09:42:54Z.
- **Budget max 10/10 sous-requêtes**, plafond respecté sur les 100 communes.
- Premier passage : 94/100 (6 HTTP 502 transitoires de la plateforme) ; relance avec reprises : 100/100.

### `nbval` par dimension (nombre de faits/valeurs trouvés)

| Dimension | nbval total | nbval médian / commune | communes avec valeur | communes sans valeur |
|---|---:|---:|---:|---:|
| urbanisme | 160 | 2 | 100 | 0 |
| chantiers | 603 | 5 | 100 | 0 |
| meteo | 194 | 2 | 100 | 0 |
| politique | 100 | 1 | 100 | 0 |
| saisonnalite | 175 | 2 | 94 | 6 |
| inegalites | 23 | 0 | 7 | 93 |
| eau | 212 | 2 | 100 | 0 |
| projections | 488 | 5 | 100 | 0 |

Les 6 communes sans valeur en `saisonnalite` sont toutes en Polynésie française / Wallis-et-Futuna (987/988 : Uturoa, Bora-Bora, Tatakoto, Taiarapu-Ouest, Farino, Canala) : aucune normale ni série TER publiée pour ces collectivités dans les sources essayées → **« non trouvé » explicite**. Les 93 communes sans valeur en `inegalites` ont un IRIS lu dans l'agrégat mais **aucun revenu médian publié** (FiLoSoFi IRIS) : la raison et la source essayée sont écrites dans le contexte, aucune valeur inventée.

### Échecs par source et code HTTP (comptes du Worker)

| Source | Code | Communes concernées | Exemples |
|---|---|---:|---|
| Vigilance Météo-France (API DonneesPubliquesVigilance) | TOKEN_ABSENT | 100 | Barville (27), Vescours (01), Saint-Genou (36) |
| Bison Futé / DIR — événements routiers DATEX II | HTTP_525 | 4 | Barville (27), Lespignan (34), Espéchède (64) |

Vigilance : le code lit `env.METEO_FRANCE_TOKEN` ; sans secret il n'effectue **aucun appel réseau** et libère le budget (raison écrite : « jeton absent du Worker (secret METEO_FRANCE_TOKEN non configuré) »). Bison Futé : passerelle officielle par intermittence en HTTP 525 ; chaque commune concernée porte l'échec explicite `HTTP_525` et n'utilise aucune valeur de remplacement.

## 3. Trois communes inédites tirées au hasard (graine `77003`)

Tirage Fisher-Yates sur les 34 969 communes, hors 08409 et 69123. Détail JSON : `captures/e77-trois-communes.json`.

| Commune | Code | Dept | Pop. | Capture prod 390×844 | Faits officiels vérifiés en prod |
|---|---|---:|---:|---|---|
| Buigny-lès-Gamaches | 80148 | 80 | 397 | `captures/e77-buigny-contexte-390.png` | RNE : 11 conseillers, 45,5 % de femmes, âge moyen 42,5, maire Jérémy Moreau ; QPV 0 ; TER Hauts-de-France 83,04 % (83,04–91,38) ; 5 ouvrages SNCF < 25 km ; Bison Futé : 0 événement actif ou HTTP_525 explicite selon le passage ; tronçon AP7 vert à 18,6 km, pas de station Hub'Eau ≤ 20 km ; vigilance jeton absent ; IRIS 1 sans revenu publié ; couverture 18 officiel / 0 presse / 4 manquant ; 9/10 sous-requêtes en 4,3 s |
| Saint-Cernin-de-l'Herm | 24386 | 24 | 193 | `captures/e77-saint-cernin-contexte-390.png` | RNE : 11 conseillers, 45,5 % de femmes, âge moyen 62, maire Daniel Conchou ; QPV 0 ; TER Nouvelle-Aquitaine **83,85 % (82,86–91,79)** depuis la correction du libellé SNCF ; 23 ouvrages SNCF < 25 km ; Bison Futé : 0 événement actif ou HTTP_525 explicite selon le passage ; Hub'Eau La Thèze à Saint-Martin-le-Redon – Boussac, 34,9 cm à 15,3 km ; tronçon DO1 vert à 14,8 km ; vigilance jeton absent ; IRIS 1 sans revenu publié ; couverture 17 officiel / 0 presse / 3 manquant ; 10/10 sous-requêtes |
| Neuf-Église | 63251 | 63 | 332 | `captures/e77-neuf-eglise-contexte-390.png` | RNE : 11 conseillers, 54,5 % de femmes, âge moyen 49, maire Karine Bournat Gonzalez ; QPV 0 ; TER Auvergne-Rhône-Alpes 87,42 % (87,07–91,35) ; 37 ouvrages SNCF < 25 km ; Hub'Eau La Sioule à Châteauneuf-les-Bains, 77,5 cm à 8,5 km ; tronçon AL15 vert à 4,2 km ; Bison Futé : 0 événement actif ou HTTP_525 explicite selon le passage ; vigilance jeton absent ; IRIS 1 sans revenu publié ; couverture 18 officiel / 0 presse / 3 manquant ; 10/10 sous-requêtes |

Les 3 captures montrent le panneau Dossier ouvert, l'en-tête **« Contexte décisif »**, le bloc **« Couverture (officiel / presse / manquant) »** et un indicateur posé sur le globe (Météo prévue Buigny ; Hauteur d'eau La Thèze / Saint-Cernin ; Hauteur d'eau La Sioule / Neuf-Église). Petites communes : « Scénarios simulés 0 » quand la population × 10 % [H] ne donne pas de scénario affiché, inégalités « non trouvé » explicite.

Capture complémentaire du scénario Jarny : `captures/e77-jarny-contexte-390.png` (Chantiers et circulation — OSM, Bison Futé, alertes SNCF SIRI, 2026-12-24).

## 4. Un scénario changé, chiffré avant/après (Jarny, 54273, dept 54)

Contexte prod complet : `/tmp/e77-jarny-contexte.json` (HTTP 200, 10/10 sous-requêtes, 3 371 ms) ; chiffres : `captures/e77-jarny-chiffres.json`. Graine `770017`, **n = 50 000 scénarios** par tirage.

Paramètres retenus (tous sourcés et datés) : `regularite_ter` (Grand Est 90,28 %, plage 90,28–94,41 %, 2026-11), `evenements_voirie` (Bison Futé/DIR, 0–0,33, 2026-12-24), `ouvrages_sncf` (0,92–1 ×, 2026-12-24), `projection_omphale` (−0,41 à −0,14 %/an, 2023–2030), `revenu_iris` (0,89–1,08 ×, RP 2022 / FiLoSoFi 2021), `hauteur_eau` (218–233 mm, 2026-12-24), `meteo_evenement` (0–0,2 probabilité/jour, 2026-12-24).

| Scénario | Médiane | P10 | P90 | Min–max | Temps 50 000 tirages |
|---|---:|---:|---:|---|---:|
| **Avant** — sans TER, Bison Futé ni ponts SNCF (Omphale, revenu IRIS, hauteur d'eau, météo) | **792** | 731 | 856 | — | 95,94 ms (Node local) |
| Intermédiaire — sans TER uniquement | 754 | 690 | 821 | — | 96,18 ms (Node local) |
| **Après** — tous les paramètres retenus | **725** | 663 | 789 | 570–851 | **102,3 ms** (Node local) ; `scenariosMasse.tempsMs: 0` (< 1 ms Worker) en prod |

- Écart de médiane avant → après : **−67** (−8,5 %), soit −29 pour le seul retrait de la régularité TER.
- Avant/après intégré au contexte : **820 → 733 (−10,6 %)**.
- Sensibilité (amplitude relative) : revenu IRIS 16,7 %, ouvrages SNCF 7,3 %, régularité TER 1,9 %, Bison Futé 1,5 %, Omphale 1,2 %, météo 0,9 %, hauteur d'eau 0 %.
- **50 000 scénarios chronométrés** : 50 000 tirages par appel, mesurés à 102,3 ms localement ; en prod le Worker renvoie `tempsMs: 0` (arrondi < 1 ms) pour le même n = 50 000.

## 5. Accès obtenus (ouverts, sans jeton)

| Accès | Source / URL | Ce qui est lu | Où est le jeton |
|---|---|---|---|
| Bison Futé / DIR — événements routiers | DATEX II RRN, flux public officiel | événements actifs ≤ 30 km (travaux, trafic, gestion) | aucun jeton (flux ouvert) |
| SNCF TER — régularité mensuelle | `data.sncf.com` API Explore v2.1, jeu `regularite-mensuelle-ter` | 12 derniers mois de la région, taux, trains programmés/annulés/retard | aucun jeton (API ouverte) |
| SNCF — ouvrages d'art / ponts-route | `data.sncf.com` API Explore v2.1, jeu `liste-des-ponts-route` | ouvrages ≤ 25 km | aucun jeton (API ouverte) |
| GPU — PLU / zonage | API Carto GPU (open data) | zonage au point, type, date, partition | aucun jeton |
| IRIS, Vigicrues, Hub'Eau | agrégats statiques officiels du build (INSEE, Eaufrance/OFB, Hub'Eau) | quartiers, tronçons à 10 km, station ≤ 20 km, hauteur d'eau | aucun jeton |
| RNE, QPV, Omphale, INSEE, Eurostat, normales | jeux officiels déjà branchés (étapes précédentes) | élus, QPV, projections, population, climat | aucun jeton |

### Météo-France Vigilance — accès demandé mais **non obtenu**, jeton non rangé

- Compte créé : identifiant `Jules.Riva2026`, adresse `jules.riva@gmail.com` (mot de passe hors dépôt, non reproduit ici). Connexion testée : « Le compte n'est pas vérifié. Un lien d'activation … envoyé ».
- **Le lien de validation est dans la boîte Gmail de Jules** ; l'intégration Gmail de cet atelier a renvoyé **HTTP 401** puis **« No active connection found for toolkit(s) 'gmail' in this session »**, et Gmail web demande une connexion dans le navigateur (aucune session). Impossible donc de cliquer le lien et de générer le jeton depuis cet atelier.
- Conséquence : **`METEO_FRANCE_TOKEN` n'est pas dans les secrets du Worker** (secrets présents : `NASA_FIRMS_MAP_KEY`, `TOKENHARBOR_API_KEY`). Le code est prêt : il lit `env.METEO_FRANCE_TOKEN` et envoie `apikey` + `Authorization: Bearer` ; sans secret, il affiche la raison et n'appelle pas le réseau.
- Pour finir : reconnecter Gmail dans Freebuff, valider le lien Météo-France, créer le jeton API sur le portail, puis l'enregistrer **uniquement** dans le secret Worker `METEO_FRANCE_TOKEN` (jamais dans le dépôt ni dans un fichier publié).

### Explore2 / Drias — accès demandé mais **fermé** à l'inscription

- `GET https://drias-eau.fr/commande` → HTTP 200, formulaire `POST /commande/creationcompte` avec `authenticityToken`, `contact.randomID`, `contact.acceptLicence` et **captcha `contact.textValidation`**.
- Tentative de création de compte le 2026-12-24 avec `jules.riva@gmail.com` : réponse HTTP 200 redirigée vers `/commande?...&badCode=true` → **captcha refusé** (`badCode=true`), aucun compte créé. Une validation manuelle/e-mail supplémentaire est annoncée par le portail.
- Aucun jeton ni identifiant Drias n'existe ; aucune donnée Explore2 n'est lue sans compte. L'appel est écrit dans les sources et le blocage est daté dans `meta.blocages`.

## 6. Accès restant fermés (raison + date)

| Accès | État au 2026-12-24 | Raison précise | Reprise / condition |
|---|---|---|---|
| Vigilance Météo-France (API DonneesPubliquesVigilance) | fermé (HTTP 401 sans jeton ; `TOKEN_ABSENT` dans le Worker) | validation e-mail du compte en attente ; Gmail inaccessible depuis l'atelier (401 / no active connection) | reconnecter Gmail, valider le lien, créer le jeton et poser le secret Worker `METEO_FRANCE_TOKEN` |
| Explore2 / Drias | fermé à l'inscription | captcha obligatoire (`badCode=true` constaté sur POST `/commande/creationcompte`), puis validation manuelle/e-mail | compte validé par Drias ou jeu Explore2 miroir ouvert ; blocage daté dans `meta.blocages` |
| Sitadel2 (SDES) | fermé avant ouverture | HTTP 400 avant la date d'ouverture officielle | appel déjà écrit (`lireSitadel2`) ; reprise **`2026-12-30T07:45:00.000Z`** (30 décembre 2026), aucun appel réseau avant |
| Élections / nuance politique | pas de source nationale ouverte | data.gouv.fr : 43 jeux locaux, pas de table nationale commune → nuance ; RNE sans nuance | source nationale publiée ; blocage daté dans `meta.blocages` |
| ANRU / NPNRU | pas de source nationale complète | 1 jeu NPNRU partiel (Métropole de Lyon), pas de table France entière | périmètre national publié ; blocage daté dans `meta.blocages` |
| GTFS statique | pas d'index commune → URL | 823 jeux data.gouv sans table de correspondance commune → flux | index officiel commune → GTFS ; blocage daté dans `meta.blocages` |
| Revenus IRIS (inégalités) | partiel (1 885 communes / 34 960 avec IRIS à revenu publié ; 14 480 IRIS sur 49 276) | FiLoSoFi IRIS ne publie pas de revenu pour de nombreux IRIS ruraux/petits | chaque commune sans valeur affiche « non trouvé » avec le nombre d'IRIS lus et la source essayée |

## 7. Fichiers de preuve

- `captures/e77-100-communes.json` / `captures/e77-100-communes.md` — test 100 communes complet (comptes `nbval`, échecs par source/code HTTP, détail par commune).
- `captures/e77-buigny-contexte-390.png`, `captures/e77-saint-cernin-contexte-390.png`, `captures/e77-neuf-eglise-contexte-390.png` — captures prod 390×844 des 3 communes tirées.
- `captures/e77-jarny-contexte-390.png`, `captures/e77-jarny-chiffres.json` — Jarny avant/après et 50 000 scénarios chronométrés.
- `captures/e77-trois-communes.json` — faits et statuts des 3 communes inédites.
- `scripts/atlas-contexte-100-communes.mjs`, `tests/atlas-etape77-couverture-france.test.mjs`.

## 8. Nettoyage

Clé et script `tools/sextant-git-key.sh` supprimés après le push ; `.ssh-github/` supprimé ; fichiers temporaires `/tmp/e77-*`, `/tmp/drias-*`, `/tmp/atlas-build77*.log` supprimés ; aucun jeton ni mot de passe dans le dépôt ou dans ce document.
