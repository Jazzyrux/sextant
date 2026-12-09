# Sources mondiales et registres locaux

Cellule SOURCES, ATLAS/Sextant. Trois passes le 2026-12-09 (00:47Z, 01:00Z, 01:29Z-01:33Z), sans
compte ni clé ni CAPTCHA, une heure UTC par sonde ; machine dans `data/sources/layers.json`.

**Règle dure :** une couche mondiale relaie la source locale ; elle ne la vaut pas pour l'identité
légale.

**Retenues (10).** L01 GLEIF API LEI 200 ; L02 golden copy 200 (3 520 821 LEI) ; L03 autorités RA 200
(1 138) ; L06 BRIS 200 ; L08 Banque mondiale 200 ; L09 ONU SDG 200 ; L10 data.gov.au 200 ; L11
data.europa.eu 200 ; L13 dados.gov.pt 200 ; L14 open.africa 200. Les deux liens transverses (BRIS et
e-Justice pour l'UE, GLEIF pour le LEI) ne comptent pas comme couches : ils ne rendent aucun champ par
entreprise sans compte.

**Refus (5).** L04 OpenCorporates API 401 (clé obligatoire) ; L05 OpenCorporates web 403
(navigateur) ; L07 e-Justice 403 (CDN) ; L12 catalog.data.gov 404 ; L15 EBR 000 (nom non résolu).

**Licences.** Six pages lues : L05 conditions (usage en société interdit sans contrat), L08 CC BY 4.0
par défaut, L09 texte UNdata (citation obligatoire), L10 CC BY 3.0 AU, L12 fédéral US libre sans
licence globale, L13 CC BY 4.0 sur le jeu lu. Non lues : L04, L06, L07, L11, L14, L15. Détail et
citations dans `data/sources/licences.md`.

**Angola.** Autorité : GUE, `gue.gov.ao/portal/publicacao`, 200 le 2026-12-08T22:43:23Z (`AO-S02`) ;
base légale Decreto Executivo 734/25 (`AO-S04`). Prouve l'acte (matrícula, siège, objet, capital).
Monde : L01, 86 LEI, autorité RA000005. Replis : L01, L03, L02. Pas de statut légal ni de capital.
Second niveau hors GUE : aucun, prouvé par 16 essais (`data/sources/angola-second-niveau.md`) ; une
requête `GET` sur la publication rend la page sans ligne de société.

**Australie.** Autorité : ASIC 200 (`AU-S01`), `Corporations Act 2001` s 1274 (`AU-S27`) ; ABN par
l'ABR (`AU-S28`). Prouve 4 468 610 lignes, CC BY 3.0 AU (`AU-S24`). Monde : L01, 54 152 LEI (1,2 %).
Replis : L10, L01, L03, L02.

**UE/EEE.** 5 registres testés (DE, FR, ES, IT, NL), tous 200 sauf `data.inpi.fr` 403 et
`handelsregister.de` 400 ; aucun ne rend un champ sans compte. BRIS 200 mais challenge anti-robot ;
e-Justice 403. Repli : L01, L03, L02. Détail : `data/sources/regions-vides.md`.

**Afrique hors Angola.** ZA 200 (recherche derrière compte), NG 200 (lien Public Search), MA 200,
EG 200 ; KE 403. LEI : 3 536 / 1 029 / 215 / 352 / 314.

**Océanie hors Australie.** NZ 200 (registre public, API annoncée 404), PG 200, FJ 000. LEI : 4 162 et
19.

**Redondances.** L01 et L02 (même donnée, masse) ; L03 relie LEI et RA000005 ; L10 porte le fichier
ASIC (871 paquets, comme `AU-S19`).

**Contradictions.** RA000005 (Ficheiro Central) contre le GUE, non tranché ; LEI `LAPSED` n'est pas
un statut légal ; 54 152 LEI contre 4 468 610 sociétés ; BRIS 200 contre e-Justice 403 ;
OpenCorporates 401 contre 403 ; `validatedAs` absent sur certaines fiches.

**Manques.** Angola : aucun second niveau par entreprise, licence écrite absente. Afrique hors Angola,
Océanie hors Australie, UE/EEE : registres repérés, aucun champ par entreprise sans compte. Aucune
licence de place de marché lue pour L11 et L14.

**Relecture.** Deux scripts : `bash data/sources/probe.sh /tmp/sonde` pour les couches mondiales,
`bash data/sources/probe-regions.sh /tmp/sonde3` pour la passe 3. Pertes détaillées dans
`data/sources/redundance.md`.
