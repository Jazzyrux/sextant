# Contrôle maillon 4 — dossier pays Australie (AU)

**Chaîne** AU · **Maillon** 4 · **Date** 2026-12-09 · **Objet** contrôle final avant référence
**Entrées lues sur `main`** : `AU-dossier.md` (9 311 o en passe 1), `AU-sources.md` (4 560 o),
`step3-dossier.json` (8 766 o en passe 1), `step2-sources-validees.json` (+ partie 2),
`step2-rejets.md`, entrée maillon 3 du journal, contrat `docs/CHAINE-AO.md`.
**Méthode** : lecture seule en passe 1, comptage mécanique des identifiants, des lignes de
tableau et des claims, comparaison phrase par phrase avec le maillon 2, citations vérifiées
dans les PDF (spécification ASIC, gazette A44/26) et dans le corps de la s 1274.

## Résultats — passe 1

| # | Contrôle | Résultat | Constat | Correction |
|---|---|---|---|---|
| 1 | Chaque affirmation porte une source citable, chiffre exact | **ORANGE** | 30/30 sourcées, 12 chiffres porteurs retrouvés, heures = la plus tardive des sources. **Écart** : « poids 10…19 » pour l'ABN alors que la page liste 10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19. | K2, K3, K4, K6 |
| 2 | Citation de la s 1274(2) exacte, exclusions comprises | **VERT** | s 1274(1) mot pour mot ; s 1274(2) avec « not being: … » et ellipse marquée ; exclusions réelles (notice s 205D(3), information s 1212(4)/1213(4)). | K5 |
| 3 | Aucune citation de AU-S03 ni AU-S13 ; rien par entreprise de AU-S04 | **VERT** | 0 affirmation et 0 crochet sur les deux interdites ; AU-S04 ne porte que la coquille de 4 778 o. | — |
| 4 | Rien sur les personnes physiques, Privacy Act déclaré | **VERT** | Aucune donnée ; Privacy Act 1988 « non traité » au §6 et au §10.8 ; « dirigeant » seulement en limite. | — |
| 5 | Les 8 points non testés écrits comme tels | **VERT** | 8 puces numérotées, identiques aux 8 entrées `unverified`, aucune présentée comme un fait. | — |
| 6 | `documented` justifié, rien de plus | **ORANGE** | État et plafond tenus. **Écart** : §8 attribuait les **deux** clés à « l'opérateur », donc à l'ASIC, alors que la clé ABN est documentée par l'ABR/ATO. | K1 |
| 7 | Volumes et licences | **VERT** | 4 468 610 lignes, 0 ACN invalide, 2 759 312 ABN, 0 invalide (recomptés) ; 401 762 684 / 79 509 098 / 502 737 384 / 502 491 387 o ; CC BY 3.0 AU sur les deux jeux, attribution écrite. | — |
| 8 | Aucune trace de « mensuel » ni de « temps réel » | **VERT** | 0 occurrence dans le dossier et dans le JSON ; les deux jeux sont dits hebdomadaires du mardi. | — |
| 9 | Forme : sections, listes, renvois | **ORANGE** | 10 sections dans l'ordre, 27 canaux, 30 sources, aucun renvoi mort, aucun tableau cassé. **Écart** : la décision go/no-go n'était pas dans le dossier, et le dossier ne donnait pas ses comptes. | K7, K8 |

**Résultat passe 1** : 6 verts, 3 oranges, **0 rouge**. Deux défauts bloquants, tous deux des
faits mal énoncés (acteur des clés, liste de poids) ; le reste est de la formulation.

## Corrections — passe 1

| # | Contrôle | Fichier, section | Avant | Après |
|---|---|---|---|---|
| K1 | C6 | dossier §8 | « clés documentées par l'opérateur » | « clés documentées par leurs opérateurs — ASIC pour l'ACN, ABR/ATO pour l'ABN » |
| K2 | C1 | dossier §3, JSON AF-08 | « poids 10…19 » | « poids 10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19 » |
| K3 | C1 | JSON AF-18 | « L'API ASIC n'accepte pas… » | « ASIC n'accepte pas de nouvelles demandes au service DSP jusqu'en 2027 » |
| K4 | C1 | dossier §4, JSON AF-23 | « parution du mardi » | « mardi, hors jours fériés » |
| K5 | C2 | dossier §6, JSON AF-24 | « all rights are reserved » | citation entière, avec la réserve du Copyright Act 1968 |
| K6 | C1 | JSON AF-30 | « Seule la fiche ABN a été lue » | « Seule une fiche d'entreprise (ABN) a été lue », après les fichiers en masse |
| K7 | C9 | dossier §8 | absente | « Décision : GO, plafond `documented` tenu » |
| K8 | C9 | dossier §7 | absent | « 30 affirmations, 27 sources citées, 3 non citées, 8 non testés, 2 preuves d'absence » |

## Après corrections — passe 2, 2026-12-09

Règle appliquée : un chiffre faux est remplacé par le chiffre de la source ; un acteur faux est
nommé correctement ; une phrase sans source est supprimée. Fichiers touchés : `AU-dossier.md` et
`step3-dossier.json`, modifiés ensemble. `AU-sources.md` inchangé. Aucun fichier des maillons 1
et 2 touché, ni `obsidian/`.

| # | Contrôle | Résultat | Constat après corrections |
|---|---|---|---|
| 1 | Affirmations sourcées, chiffres exacts | **VERT** | 30/30 ; poids ABN listés ; AF-18 limité au DSP ; AF-23 avec les exceptions ; AF-30 corrigée |
| 2 | Citation de la s 1274(2) | **VERT** | exacte, exclusions comprises ; gazette citée entièrement |
| 3 | Interdits AU-S03 / AU-S13 / AU-S04 | **VERT** | 0 citation, 0 fait par entreprise |
| 4 | Personnes physiques | **VERT** | aucune donnée ; Privacy Act 1988 déclaré non traité |
| 5 | 8 points non testés | **VERT** | tous marqués |
| 6 | État `documented` | **VERT** | quatre critères écrits, clés attribuées à leurs opérateurs, aucun état supérieur |
| 7 | Volumes et licences | **VERT** | inchangés, recomptés |
| 8 | « mensuel » / « temps réel » | **VERT** | 0 occurrence |
| 9 | Forme | **VERT** | 10 sections, 27 canaux, 30 sources, décision GO au §8, comptes au §7, aucun renvoi mort |

**Comptes après corrections** : 30 affirmations (AF-01 à AF-30), **27 sources citées**,
3 non citées, 8 points non testés, 2 preuves d'absence, **0 rejetée**. Tailles : dossier 9 752 o,
sources 4 560 o, JSON 9 074 o.

**Verdict final : utilisable tel quel.** État `documented` inchangé, plafond du contrat tenu,
aucune correction en attente.
