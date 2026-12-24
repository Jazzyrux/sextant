# Étape 78 — fermer les trous de couverture : preuves

Date des vérifications : **2026-12-24** (UTC). Dépôt `Jazzyrux/sextant`, site `https://sextant-application-wgbp6l.freebuff.site` (siteId `3f9c2b14-7d6e-4a58-9c31-8b2f5d607a19`).
Code : `34f6a45e` (brique 78 : données, runtime, tests) + `c304a31f` (correction du contrôle de code commune Corse `2A/2B`, révélé par le test des 130).
Publications : `atlas-etape78-prod-20261224a` (2026-12-24T09:58:18Z, socle) puis `atlas-etape78-prod-20261224b` (2026-12-24T10:13:05Z, **état en ligne**, corrige le code Corse ; aucun autre changement entre les deux).
Vérifications locales : `node --test tests/atlas-etape78-fermer-les-trous.test.mjs tests/atlas-etape77-couverture-france.test.mjs tests/atlas-etape75-contexte-decisif.test.mjs tests/atlas-etape76-sources-officielles.test.mjs` → **17/17 verts** ; `npm run lint:atlas` → OK ; `npm run build` → OK (244 assets, 13 848 sources).

## 1. Ce qui est branché

| Brique | Source officielle | Résultat dans les packs / en prod | Date |
|---|---|---|---|
| Revenu IRIS | INSEE FiLoSoFi 2021 IRIS (déjà consolidé) | 49 276 IRIS, **14 480** avec revenu médian publié | 2021 |
| Repli revenu commune | `public/atlas/referentiels/insee/series-*.json` (FiLoSoFi 2021, base communale) | **31 683 communes** avec revenu ; échelle écrite « revenu commune 2021, INSEE FiLoSoFi, IRIS non publié » | 2021 |
| Repli revenu département | FiLoSoFi 2021 base départementale `FILO2021_DISP_DEP.csv` (`Q221`), page INSEE 7756855 | **98 départements** (96 métropole + 972 + 974) ; référence métropole 23 080 €/an ; échelle écrite « revenu département 2021, INSEE FiLoSoFi, IRIS et commune non publiés » | 2021 |
| Les revenus sont aussi utilisés dans le scénario | rapport commune / médiane départementale (ou département / France métropolitaine) | paramètre `revenu_iris` **utilisé** avec `echelle`, `valeurSource`, `reference`, hypothèse [H] ratio unique ; `unknown` seulement si aucune échelle publiée (DOM-COM hors Martinique/La Réunion, Mayotte non publiée) | 2021 |
| Polynésie française (987) | ISPF — `10102.csv` emploi salarié mensuel, `10001.csv` population, `10105.csv` taux emploi/chômage | **36 mois** (2025-08 → 2026-07, dernier 77 662 salariés) ; population 2025 = **279 505** ; taux d’emploi 0,575, chômage 0,067 ; aucune série mensuelle de ventes trouvée | 2025-2026 |
| Nouvelle-Calédonie (988) | ISEE — `rp-populations-reference_0.xlsx` (RP 2025) et `rp-commune-travail.xlsx` (emploi 2019) | population totale **264 596** ; **32 communes** avec population et emploi par commune ; aucune série mensuelle publiée par l’ISEE testée | 2025 / 2019 |
| Wallis-et-Futuna (986) | STSEE / INSEE — `wetf-RP2023-tableaux_pop_legale.xlsx` (RP 2023) | population totale **11 151** (Alo 1 875, Sigave 1 188, Uvea 8 088) ; **3 communes** ; aucune série mensuelle publiée testée | 2023 |
| Bison Futé | DATEX II public RRN puis index officiel `…/Evenementiel-DIR/grt/` | **2 essais bornés** (délai 350 ms), puis remplacement par flux DATEX II régional de la bbox (`CD22`, `DIRIF`) ; `chemin`, `reprise`, `repli` écrits dans le contexte ; dimension `chantiers` jamais vide (OSM/TER en complément) | 2026-12-24 |
| GTFS statique | transport.data.gouv.fr — `datasets?format=gtfs&limit=1000` | **501 flux**, **34 851 communes** couvertes ; couverture précalculée par commune (directe, EPCI, département, région) avec `routes_count`, `stops_count`, `trips_count`, `start_date`, `end_date` ; les horaires arrêt par arrêt ne sont pas chargés (dit dans `chantiers`) | 2026-12-24 |

## 2. Sources cherchées et restées fermées (datées)

| Source | État au 2026-12-24 | Raison précise | Reprise |
|---|---|---|---|
| Vigilance Météo-France | `TOKEN_ABSENT` | `METEO_FRANCE_TOKEN` absent du Worker ; compte existant toujours en attente de validation e-mail, Gmail inaccessible depuis l’atelier ; **aucun nouveau compte créé**, aucun appel réseau sans jeton | poser le secret Worker `METEO_FRANCE_TOKEN` |
| Sitadel2 (SDES) | fermé avant ouverture | HTTP 400 ; reprise programmée au **2026-12-30T07:45:00.000Z** ; aucun appel réseau avant cette date | 2026-12-30 |
| Élections par bureau / nuance | pas de jeu national ouvert | data.gouv.fr : **43 jeux locaux** (ex. Meudon, législatives 2024 par bureau) ; le RNE ne publie pas la nuance ; aucune nuance déduite d’un nom | source nationale publiée |
| ANRU / NPNRU | pas de registre national courant | data.gouv.fr : **15 jeux régionaux/locaux** (ex. Métropole de Lyon, Tours, Hauts-de-France) | registre national publié |
| Explore2 / Drias | fermé à l’inscription | captcha obligatoire (`badCode=true` constaté sur POST `/commande/creationcompte`), compte non activé | validation manuelle / miroir ouvert |

## 3. Test des 130 communes (nouvelle graine)

Script : `scripts/atlas-contexte-100-communes.mjs` — graine **`20261225`**, 100 communes tirées (85 métropole + 15 Outre-mer) **plus 30 communes DROM-COM supplémentaires**, POST réel sur `/api/ai/contexte-decisif`, reprises 429/502/503/504, sorties `captures/e78-100-communes.json` et `captures/e78-100-communes.md`. Relevé final : **2026-12-24T10:18:10Z**.

- **130/130 invocations OK**, **0 échec de requête** ; 295,6 s (concurrence 2, 293 299 ms cumulés).
- **Budget max 10/10 sous-requêtes**, plafond respecté sur les 130 ; aucun `Too many subrequests`.
- **85 communes** utilisent un repli de revenu : **78 à l’échelle commune** et **7 à l’échelle département** (La Piarre 05, Péreyres 07, Sailly 52, Longmesnil 76, Saint-Martin-la-Patrouille 71, Montjoie-le-Château 25 et Castellare-di-Mercurio 2B après correction du code Corse).

### Comparaison avec l’étape 77 (même protocole, 100 communes, graine `20261224`)

| Dimension | nbval 77 → 78 (100 communes) | écart | communes avec valeur 77 → 78 | écart |
|---|---:|---:|---:|---:|
| urbanisme | 160 → 157 | −3 | 100 → 100 | 0 |
| chantiers | 603 → 834 | **+231** | 100 → 100 | 0 |
| meteo | 194 → 190 | −4 | 100 → 100 | 0 |
| politique | 100 → 100 | 0 | 100 → 100 | 0 |
| saisonnalite | 175 → 200 | **+25** | 94 → **99** | **+5** |
| inegalites | 23 → 103 | **+80** | 7 → **89** | **+82** |
| eau | 212 → 202 | −10 | 100 → 100 | 0 |
| projections | 488 → 471 | −17 | 100 → 100 | 0 |

Les petites baisses sur les dimensions déjà à 100/100 viennent de la graine différente et des jours fériés/zones météo, pas d’une régression ; les gains portent sur les deux dimensions trouées : **inégalités +82 communes avec valeur** et **saisonnalité +5**.

### Total des 130 appels (dont les 30 DROM-COM)

| Dimension | nbval total | communes avec valeur / 130 |
|---|---:|---:|
| urbanisme | 201 | 130 |
| chantiers | 1013 | 130 |
| meteo | 240 | 130 |
| politique | 130 | 130 |
| saisonnalite | 241 | 126 |
| inegalites | 144 | 105 |
| eau | 232 | 130 |
| projections | 601 | 130 |

### Ce qui reste « non trouvé », source et raison

- **saisonnalite — 4 communes** : `Îles Saint-Paul et Nouvelle-Amsterdam (984)`, `Archipel des Crozet (984)`, `Saint-Martin (978)`, `Saint-Barthélemy (977)`. Aucune série mensuelle ni normale climatique mensuelle publiée dans les sources testées (Open-Meteo Climate, SNCF TER, Sitadel2 bloqué jusqu’au 30/12, ISPF/ISEE/STSEE) ; raison et sources essayées dans `captures/e78-100-communes.md`.
- **inegalites — 25 communes** : toutes en DROM-COM (971 ×4, 973 ×4, 977, 984 ×2, 987 ×8, 988 ×6). FiLoSoFi n’est pas diffusé par l’INSEE pour ces territoires (hors Martinique et La Réunion) : « IRIS : aucun revenu médian publié pour cette commune (0 IRIS lus ; sources essayées : FiLoSoFi IRIS, base communale, base départementale Q221) ». Aucune valeur inventée.
- Les **85 replis** (78 commune + 7 département) et les **aucun trou** sur urbanisme, chantiers, météo, politique, eau, projections : 130/130.

### Échecs par source et code HTTP (comptes du Worker)

| Source | Code | Communes | Exemples |
|---|---|---:|---|
| Vigilance Météo-France | `TOKEN_ABSENT` | 130 | Campagne-lès-Wardrecques (62), Saules (25), Saint-Genou (36) |
| Bison Futé / DIR — événements routiers DATEX II | HTTP_525 | 10 | Campagne-lès-Wardrecques (62), Saules (25), Laveline-devant-Bruyères (88) |
| Bison Futé / DIR — RRN (reprise bornée) | HTTP_525 | 5 | Saules (25), Laveline-devant-Bruyères (88), Font-Romeu-Odeillo-Via (66) |
| HydroPortail — seuils de crue (page station) | HTTP_500 | 3 | Saint-Martin-d’Auxy (71), Font-Romeu-Odeillo-Via (66), Beuxes (86) |

Bison Futé : le flux national a répondu HTTP 525 sur 10 communes ; la reprise bornée a été consignée 5 fois, puis le repli régional DATEX II a pris le relais quand la bbox avait un flux ; la dimension `chantiers` reste trouvée partout via OSM/TER et l’erreur est explicite. HydroPortail : 3 pages station en HTTP 500 passager, seuils non lus et dits en manque, tronçon et hauteur d’eau restent lus.

## 4. Trois communes inédites (tirées dans l’échantillon de la graine `20261225`)

Détail JSON : `captures/e78-trois-communes.json`. Captures prod **390×844** :

| Commune | Code | Dept | Capture | Ce que montre l’écran |
|---|---|---:|---|---|
| Campagne-lès-Wardrecques | 62205 | 62 | `captures/e78-campagne-wardrecques-contexte-390.png` | **Revenu médian commune : 23 910 €/an — revenu commune 2021, INSEE FiLoSoFi, IRIS non publié** ; référence médiane départementale 2021 : 20 720 €/an ; 10/10 sous-requêtes ; saisonnalité TER Hauts-de-France + normales ; 8 dimensions |
| Basse-Pointe | 97203 | 972 | `captures/e78-basse-pointe-contexte-390.png` | **Revenu médian commune : 16 490 €/an — revenu commune 2021, INSEE FiLoSoFi, IRIS non publié** ; référence médiane départementale 2021 : 19 770 €/an ; 10/10 sous-requêtes ; Martinique couverte par FiLoSoFi IRIS sans revenu publié → repli commune |
| Moorea-Maiao | 98729 | 987 | `captures/e78-moorea-maiao-contexte-390.png` | **Saisonnalité — partiel : Emploi salarié mensuel — Polynésie française (ISPF), 36 mois lus (2025-08 → 2026-07, dernier 77 662 salariés) ; Population — Polynésie française : 279 505 habitants** ; 8/10 sous-requêtes ; aucune nuance politique déduite (43 jeux locaux dit en manque) |

Les trois captures montrent le panneau Dossier ouvert, l’en-tête « Contexte décisif », le repli d’échelle écrit mot pour mot et les sources datées ; la capture Moorea montre la série ISPF et le manque de série mensuelle de ventes.

## 5. Scénario chiffré avant/après : Saint-Cernin-de-l’Herm (24386, dept 24)

Contexte prod complet : `/tmp/e78-scenario-contexte.json` (HTTP 200, 10/10 sous-requêtes) ; chiffres : `captures/e78-scenario-revenu.json`. Graine `780017`, **n = 50 000 scénarios** par tirage, question « Ouvrir un commerce ? ».

- Repli utilisé : **revenu commune 2021 = 18 110 €/an**, échelle « revenu commune 2021, INSEE FiLoSoFi, IRIS non publié » ; référence médiane départementale 2021 = **21 410 €/an** → ratio **0,85 ×** (valeur unique, aucune plage IRIS inventée).
- **Avant** (sans le revenu nouvellement trouvé, `revenu_iris` inconnu et sorti du tirage) : médiane **18** (P10 17, P90 18).
- **Après** (avec le repli commune) : médiane **15** (P10 14, P90 15).
- **Écart : −3, soit −16,7 %** de médiane ; le revenu est utilisé (`used: true`) avec `echelle: "commune"`, `valeurSource: 18 110`, `reference: 21 410`.
- **Sensibilité** : le revenu apparaît dans la liste avec `swingPct: 0 %` (plage 0,85 → 0,85 ×) parce que l’échelle publiée donne une valeur unique ; la valeur n’est pas ignorée pour autant : elle déplace la médiane de 18 à 15. Aucune fausse plage IRIS n’est fabriquée.

## 6. Fichiers de preuve et nettoyage

- `captures/e78-100-communes.json` / `.md` — 130 appels, `nbval`, comparaison 77, repli de revenu, non trouvés source+raison, échecs par source/code HTTP.
- `captures/e78-campagne-wardrecques-contexte-390.png`, `captures/e78-basse-pointe-contexte-390.png`, `captures/e78-moorea-maiao-contexte-390.png` — captures prod 390×844.
- `captures/e78-trois-communes.json`, `captures/e78-scenario-revenu.json`.
- `tests/atlas-etape78-fermer-les-trous.test.mjs` (repli commune + scénario, Bison 525 → reprise → régional, agrégats, Corse 2B069).
- Clé et `tools/sextant-git-key.sh` supprimés après push ; `.ssh-github/` supprimé ; fichiers temporaires `/tmp/e78-*`, `/tmp/ispf-*`, `/tmp/bison-*.xml`, `/tmp/atlas-fr` supprimés ; aucun jeton ni mot de passe dans le dépôt ou ce document.
