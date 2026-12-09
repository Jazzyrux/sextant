# Redondance entre niveaux — ce qu'on garde, ce qu'on perd

Passe du 2026-12-09. Preuves : `data/sources/layers.json`, `.ref/world2/probe.tsv`,
`chain/AO/`, `chain/AU/`. Une substitution n'est écrite ici que si les deux niveaux ont été
testés et que le second porte vraiment l'acte ou l'identifiant du premier.

Règle : remplacer un registre local par une couche mondiale, c'est remplacer un acte par un index.
Le remplacement n'est acceptable que pour retrouver une piste, jamais pour prouver l'identité
légale.

---

## 1. Afrique — Angola : GUE → GLEIF

**Substitution possible, partielle.** GUE (`https://gue.gov.ao/portal/publicacao`, 200,
2026-12-08T22:43:23Z) → GLEIF L01 (200, 2026-12-09T00:47:28Z), 86 LEI pour tout le pays.

| on garde | on perd |
|---|---|
| le LEI et son statut de cycle (`ISSUED`, `LAPSED`) | le statut légal de la société — non porté par GLEIF |
| la raison sociale et l'adresse légale | l'acte publié : `matricula`, objet, capital, conservateur |
| la juridiction (`AO`) et la forme | le NIF et son émetteur (AGT) |
| la date de création (`entity.creationDate`) | la date de publication de l'acte au GUE |
| le numéro local **quand** `validatedAs` est rempli (lu : `971-20/201112`) | le numéro local quand `validatedAs` est nul |
| le code d'autorité `RA000005` (L03) | les dirigeants, les documents, le volume du registre |

Le champ `validatedAs` est le seul pont entre les deux niveaux. Il dépend du LOU et de la
validation : présent sur la fiche angolaise lue, absent sur la fiche australienne lue.

**GLEIF → autre chose : non.** OpenCorporates est refusé deux fois (API 401, 00:47:34Z ; page
pays 403, 00:47:35Z). `open.africa` donne 58 paquets pour « company » (00:47:46Z) mais aucun jeu
de registre angolais n'a été ouvert. La Banque mondiale et les Nations unies ne listent aucune
entreprise (L08, L09). Il n'y a donc **aucun second repli** pour l'Angola.

## 2. Océanie — Australie : ASIC → data.gov.au, ABN Lookup, GLEIF

**Substitution solide, mais interne au pays.** ASIC Company Dataset (4 468 610 lignes,
`AU-S24` 2026-12-09T00:17:42Z, CC BY 3.0 AU) → data.gov.au L10 (200, 00:47:43Z).

| on garde | on perd |
|---|---|
| le fichier complet, 15 colonnes | rien du contenu ; on gagne même un canal de téléchargement |
| la licence CC BY 3.0 AU (prouvée `AU-S20`, `AU-S22`) | la fraîcheur à l'instant : le CSV est mensuel |
| l'ACN, l'ABN, le nom, le statut, le type | la recherche unitaire (ASIC Connect 403 Cloudflare, `AU-S03`) |

**ASIC → ABN Lookup (ABR/ATO, 200, `AU-S14` 00:17:22Z).** Fiche gratuite par entreprise
(`AU-S15`, `AU-S17` refuse l'API JSON sans GUID).

| on garde | on perd |
|---|---|
| le nom, l'ABN, le statut, le type, le GST, l'État, le code postal | l'ACN comme clé primaire du fichier ASIC |
| la gratuité, sans compte | les 15 colonnes du CSV et la couverture complète |
| | les dirigeants, le capital, les documents |

**ASIC → GLEIF L01 (200, 00:47:28Z, 54 152 LEI).**

| on garde | on perd |
|---|---|
| le LEI, le nom, l'adresse, la forme, la juridiction | 4 468 610 − 54 152 sociétés, soit l'essentiel du registre (calcul : 1,2 % couvert) |
| parfois un numéro local | le numéro local quand `validatedAs` est nul (cas lu : `Triton Bond Trust`) |
| | le statut légal, le capital, les dirigeants, les documents |

## 3. Union européenne et EEE : pas de substitution

Aucune source locale UE n'a été testée. BRIS (L06, 200, 00:47:37Z) est un guichet pour humain :
la recherche exige un CAPTCHA (`X-Captcha-Grant` dans le bundle, 00:47:39Z) et il n'existe ni
export ni API publique. Remplacer un registre national par BRIS reviendrait à remplacer une base
par un formulaire.

| on garde | on perd |
|---|---|
| la piste vers un registre national et l'EUID | l'accès machine, l'export, le traitement en masse |
| | la licence, non lue |
| | tout usage automatisé : la preuve CAPTCHA l'interdit de fait |

Le portail e-Justice, seconde entrée du même service, répond 403 CloudFront (L07, 00:47:39Z) :
il ne remplace même pas BRIS.

---

## 4. Si la source locale tombe, que reste-t-il ?

| région | source locale absente | ce qui reste | ce qui est perdu |
|---|---|---|---|
| Afrique — Angola | GUE | 86 LEI (L01), un code RA (L03), un fichier de masse (L02) | l'acte, le statut légal, le capital, les dirigeants, le NIF ; aucune recherche par nom fiable |
| Océanie — Australie | ASIC | L10 (même fichier, autre hébergeur), ABN Lookup, 54 152 LEI | la recherche unitaire officielle ; le lien ACN ↔ document |
| Union européenne / EEE | registre national | BRIS pour un humain (couverture non vérifiée), e-Justice refusé | tout usage machine, tout export |

## 5. Les régions où la redondance manque

1. **Afrique — Angola.** Un seul niveau mondial utilisable (GLEIF), et il ne couvre que 86
   entités. Preuve du manque : L04 401 (00:47:34Z), L05 403 (00:47:35Z), L14 200 mais aucun jeu
   angolais ouvert (00:47:46Z). Aucune source ne remplace le GUE.
2. **Union européenne et EEE.** Zéro pays testé, zéro licence lue, zéro accès machine. Preuve :
   L06 200 avec CAPTCHA (00:47:37Z), L07 403 (00:47:39Z).
3. **Afrique hors Angola, Océanie hors Australie.** Aucune source, aucun test : la redondance
   n'y est pas « faible », elle est inexistante.
4. **Recherche unitaire en Océanie.** Les deux chemins d'ASIC répondent 403 (Cloudflare `AU-S03`)
   ou 200 sans donnée (`AU-S04`, coquille de 4 827 octets). Le fichier mensuel reste, la
   consultation à l'unité non.

Ce qui manque le plus n'est pas une couche mondiale de plus : c'est un accès machine autorisé au
registre local, et une licence écrite. GLEIF est déjà là, sous CC0, et ne suffit pas.
