# Sources mondiales et registres locaux

Cellule SOURCES, ATLAS/Sextant. Deux passes le 2026-12-09 (00:47Z puis 01:00Z, mêmes codes), sans
compte ni clé ni CAPTCHA, une heure UTC par sonde ; machine dans `data/sources/layers.json`.

**Règle dure :** une couche mondiale relaie la source locale ; elle ne la vaut pas pour l'identité
légale.

**Retenues (10).** L01 GLEIF API LEI 200 ; L02 golden copy 200 (3 520 821 LEI) ; L03 autorités RA 200
(1 138) ; L06 BRIS 200 ; L08 Banque mondiale 200 ; L09 ONU SDG 200 ; L10 data.gov.au 200 ; L11
data.europa.eu 200 ; L13 dados.gov.pt 200 ; L14 open.africa 200.

**Refus (5).** L04 OpenCorporates API 401 (clé obligatoire) ; L05 OpenCorporates web 403
(navigateur) ; L07 e-Justice 403 (CDN) ; L12 catalog.data.gov 404 ; L15 EBR 000 (nom non résolu).

**Angola.** Autorité : GUE, `gue.gov.ao/portal/publicacao`, 200 le 2026-12-08T22:43:23Z (`AO-S02`) ;
base légale Decreto Executivo 734/25 (`AO-S04`). Prouve l'acte (matrícula, siège, objet, capital).
Monde : L01, 86 LEI, autorité RA000005. Replis : L01, L03, L02. Pas de statut légal ni de capital.

**Australie.** Autorité : ASIC 200 (`AU-S01`), `Corporations Act 2001` s 1274 (`AU-S27`) ; ABN par
l'ABR (`AU-S28`). Prouve 4 468 610 lignes, CC BY 3.0 AU (`AU-S24`). Monde : L01, 54 152 LEI (1,2 %).
Replis : L10, L01, L03, L02.

**UE/EEE.** Autorité non vérifiée, aucun registre national testé ; BRIS répond 200 mais exige un
challenge anti-robot : aucun accès machine. Aucun repli.

**Redondances.** L01 et L02 (même donnée, masse) ; L03 relie LEI et RA000005 ; L10 porte le fichier
ASIC (871 paquets, comme `AU-S19`).

**Contradictions.** RA000005 (Ficheiro Central) contre le GUE, non tranché ; LEI `LAPSED` n'est pas
un statut légal ; 54 152 LEI contre 4 468 610 sociétés ; BRIS 200 contre e-Justice 403 ;
OpenCorporates 401 contre 403 ; `validatedAs` absent sur certaines fiches.

**Manques.** Angola : aucun second niveau par entreprise, licence écrite absente. Afrique hors Angola
et Océanie hors Australie : rien de testé. Océanie : aucun accès machine. UE/EEE : tout. Aucune
licence de place de marché lue.

**Relecture.** `bash data/sources/probe.sh /tmp/sonde` ; pert﻿es détaillées dans
`data/sources/redundance.md`.
