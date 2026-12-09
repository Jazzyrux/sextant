# Contrôle maillon 4 — dossier pays Australie (AU)

**Chaîne** AU · **Maillon** 4 · **Date** 2026-12-09 · **Objet** contrôle final avant référence
**Entrées lues sur `main`** : `AU-dossier.md`, `AU-sources.md` (4 560 o), `step3-dossier.json`,
`step2-sources-validees.json` (+ partie 2), `step2-rejets.md`, entrée maillon 3 du journal,
contrat `docs/CHAINE-AO.md`.
**Méthode** : lecture seule en passe 1, comptage mécanique des identifiants, des lignes de
tableau et des claims, comparaison phrase par phrase avec le maillon 2, citations vérifiées
dans les PDF (spécification ASIC, gazette A44/26) et dans le corps de la s 1274.

## Résultats — passe 1

| # | Contrôle | Résultat | Constat | Correction |
|---|---|---|---|---|
| 1 | Chaque affirmation porte une source citable, chiffre exact | **ORANGE** | 30/30 sourcées, 12 chiffres porteurs retrouvés, heures = la plus tardive des sources. **Écart** : « poids 10…19 » pour l'ABN alors que la page liste 10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19. | K2, K3, K4, K6 |
| 2 | Citation de la s 1274(2) exacte, exclusions comprises | **VERT** | s 1274(1) mot pour mot ; s 1274(2) avec « not being: … » et ellipse marquée ; exclusions réelles (notice s 205D(3), information s 1212(4)/1213(4)). | K5 |
| 3 | Aucune citation de AU-S03 ni AU-S13 ; rien par entreprise de AU-S04 | **VERT** | 0 affirmation et 0 crochet sur les deux interdites ; AU-S04 ne porte que la coquille de 4 778 o. | — |
| 4 | Rien sur les personnes physiques, Privacy Act déclaré | **VERT** | Aucune donnée ; Privacy Act 1988 « non traité » au §6 et au §10.8. | — |
| 5 | Les 8 points non testés écrits comme tels | **VERT** | 8 puces numérotées, identiques aux 8 entrées `unverified`. | — |
| 6 | `documented` justifié, rien de plus | **ORANGE** | État et plafond tenus. **Écart** : §8 attribuait les **deux** clés à « l'opérateur », donc à l'ASIC, alors que la clé ABN est documentée par l'ABR/ATO. | K1 |
| 7 | Volumes et licences | **VERT** | 4 468 610 lignes, 0 ACN invalide, 2 759 312 ABN, 0 invalide (recomptés) ; quatre tailles ; CC BY 3.0 AU, attribution écrite. | — |
| 8 | Aucune trace de « mensuel » ni de « temps réel » | **VERT** | 0 occurrence ; les deux jeux sont dits hebdomadaires du mardi. | — |
| 9 | Forme : sections, listes, renvois | **ORANGE** | 10 sections, 27 canaux, 30 sources, aucun renvoi mort. **Écart** : décision go/no-go absente du dossier ; comptes du dossier absents. | K7, K8 |

**Résultat passe 1 : 6 verts, 3 oranges, 0 rouge.** Deux défauts bloquants, des faits mal
énoncés (acteur des clés, liste de poids) ; le reste est de la formulation.

## Corrections — passes 1 à 3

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
| K9 | C10 | dossier §9 | « Aucun hôte d'API ASIC », « Aucune gazette hébergée à part » | « Aucun hôte public à ce nom », avec rappel de l'API DSP (fermée jusqu'en 2027) et de la gazette sur `asic.gov.au` |

## Après corrections — passe 2, 2026-12-09

Règle appliquée : un chiffre faux est remplacé par le chiffre de la source ; un acteur faux est
nommé correctement ; une phrase sans source est supprimée. Fichiers touchés : `AU-dossier.md` et
`step3-dossier.json` ensemble. `AU-sources.md` inchangé. Maillons 1 et 2 intacts, `obsidian/`
non touché.

| # | Contrôle | Résultat | Constat après corrections |
|---|---|---|---|
| 1 | Affirmations sourcées, chiffres exacts | **VERT** | 30/30 ; poids ABN listés ; AF-18 limité au DSP ; AF-23 avec les exceptions ; AF-30 corrigée |
| 2 | Citation de la s 1274(2) | **VERT** | exacte, exclusions comprises ; gazette citée entièrement |
| 3 | Interdits AU-S03 / AU-S13 / AU-S04 | **VERT** | 0 citation, 0 fait par entreprise |
| 4 | Personnes physiques | **VERT** | aucune donnée ; Privacy Act 1988 déclaré non traité |
| 5 | 8 points non testés | **VERT** | tous marqués |
| 6 | État `documented` | **VERT** | quatre critères écrits, clés attribuées à leurs opérateurs |
| 7 | Volumes et licences | **VERT** | inchangés, recomptés |
| 8 | « mensuel » / « temps réel » | **VERT** | 0 occurrence |
| 9 | Forme | **VERT** | 10 sections, 27 canaux, 30 sources, décision GO au §8, comptes au §7 |

## Refus de signature et passe 3 — 2026-12-09

Le vérificateur indépendant a **refusé** de signer la passe 2 : le §9 annonçait « Aucun hôte
d'API ASIC » alors que le §4 et le §8 disent l'inverse (API DSP existante, fermée jusqu'en
2027). Une preuve d'absence sur un nom ne prouve pas l'absence de toute API. Défaut **bloquant**,
corrigé avec un défaut mineur du même paragraphe (gazette).

| # | Contrôle | Résultat | Constat après K9 |
|---|---|---|---|
| 1 à 8 | inchangés | **VERT** | même constat qu'en passe 2 |
| 9 | Forme et cohérence | **VERT** | §9 nomme « aucun hôte public à ce nom » ; l'API DSP et la gazette sont rappelées avec leurs sources |

**K9 — §9.** Avant : « **Aucun hôte d'API ASIC** : `api.asic.gov.au` ne résout pas » et
« **Aucune gazette hébergée à part** ». Après : « **Aucun hôte public à ce nom** :
`api.asic.gov.au` ne résout pas, deux passes [AU-S26]. L'API DSP existe, mais reste fermée aux
nouvelles demandes jusqu'en 2027 [AU-S09]. » et « **Aucun hôte public à ce nom** :
`www.gazette.gov.au` ne résout pas, deux passes [AU-S30]. La gazette est publiée sur
`asic.gov.au` [AU-S11]. »

**Comptes finaux** : 30 affirmations (AF-01 à AF-30), **27 sources citées**, 3 non citées,
8 points non testés, 2 preuves d'absence, 0 rejetée. Tailles : dossier 9 893 o, sources 4 560 o,
JSON machine 9 074 o.

**Signature.** Le vérificateur indépendant, qui n'a rien écrit et n'a pas accès en écriture, a
**signé** la passe 3 : « SIGNED. The §9 defect is gone, and nothing new stands in the way. »
Il a vérifié la taille réelle du dossier (9 893 o) et les trois fichiers du dossier.

**Verdict final : utilisable tel quel.** État `documented` inchangé, plafond du contrat tenu,
aucune correction en attente.
