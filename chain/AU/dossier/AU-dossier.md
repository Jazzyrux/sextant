# Dossier pays — Australie (AU)

**Chaîne** AU · **Maillon** 3 · **2026-12-09** · **État** `documented`
**Entrées** `chain/AU/step2-sources-validees.json` (+ partie 2), `step2-rejets.md`, entrée
maillon 2 du journal. Fiche de faisabilité, pas une brochure : aucun chiffre inventé, aucun
exemple fictif. Les crochets renvoient à `chain/AU/dossier/AU-sources.md`, qui porte URL, fait
et date de re-test. Les points non testés sont rassemblés au §10.

## 1. Identité du pays et périmètre

- Australie, repères de chaîne `AU` / `AUS`. Métadonnée de chaîne, pas une source.
- Périmètre : le registre des sociétés tenu par l'ASIC, l'identifiant fiscal des entreprises
  (ABN) et les deux jeux de données en masse qui les listent.
- Hors périmètre : personnes physiques, noms commerciaux (*business names*), sûretés, comptes
  annuels, données fiscales.
- Ce dossier dit ce qu'une machine atteint ici le 2026-12-09 et ce que la licence autorise.

## 2. Opérateur du registre et base légale

- L'opérateur est l'**Australian Securities and Investments Commission (ASIC)**. Sa page
  « company and organisation registers » est la porte d'entrée [AU-S02] ; son annuaire de
  registres liste les services [AU-S01].
- Les registres sont tenus sous le **Corporations Act 2001 (Cth), Division 2, section 1274** :
  « ASIC must, subject to this Act, keep such registers as it considers necessary in such form
  as it thinks fit » [AU-S27]. Le corps de la section a été lu dans l'édition du 2026-09-19 de
  la même loi, document_6, le 2026-12-09 à 01:07:20Z.
- La même section ouvre l'inspection : « A person may: (a) inspect any document lodged with
  ASIC » [AU-S27].
- ASIC écrit qu'une partie du registre est gratuite : « Some information on the register is
  available for free » [AU-S02].
- Les sociétés portent un **ACN de 9 chiffres** [AU-S05]. L'**ABN de 11 chiffres** est délivré
  par l'**Australian Taxation Office**, pas par ASIC [AU-S16, AU-S05]. Le fichier ASIC porte
  les deux colonnes [AU-S23] ; les deux numéros ne se déduisent pas l'un de l'autre.
- La loi sur l'ABN est publiée au Federal Register of Legislation [AU-S28].

## 3. Identifiants et clés de contrôle

- **ACN** : 9 chiffres [AU-S05]. Clé **modulus 10**, poids 8…1, documentée par l'opérateur,
  *ASIC Messaging Specification*, annexe B, page 144 [AU-S06].
- **ABN** : 11 chiffres [AU-S16]. Clé **modulus 89**, poids 10…19, documentée par l'ABR sur
  « Format of the ABN » [AU-S16].
- **Validation à l'échelle**, sur le fichier ASIC du 2026-12-08 : **4 468 610 ACN**, 0 échec ;
  **2 759 312 ABN** renseignés, 0 échec [AU-S24].
- Donc `check_digit: documented` pour les deux, et pas par déduction de ce dossier : c'est le
  maillon 2 qui l'a établi et recompté.

## 4. Canaux d'accès réellement testés

Sondes du **2026-12-09**, 01:02:43Z → 01:07:20Z. Codes et tailles : `AU-sources.md`.

| Canal | URL | HTTP | Donne | Refuse |
|---|---|---|---|---|
| Annuaire | asic.gov.au/online-services/search-asic-registers | 200 | liste des registres [AU-S01] | données d'entreprise |
| Sociétés | …/company-and-organisation-registers | 200 | clause de gratuité [AU-S02] | export |
| ASIC Connect | connectonline.asic.gov.au/…/SearchRegisters.jspx | 403 | néant [AU-S03] | tout (Cloudflare) |
| Portail bêta | service.asic.gov.au/companysearch/ | 200 | coquille JavaScript 4 778 o [AU-S04] | toute donnée sans navigateur |
| ACN | …/australian-company-number-acn | 200 | 9 chiffres, rôle de l'ATO [AU-S05] | liste de sociétés |
| Spécification | download.asic.gov.au/…/messspec.pdf | 200 | annexe B, modulus 10 [AU-S06] | — |
| Copyright | asic.gov.au/copyright | 200 | permission requise [AU-S07] | licence générale |
| robots | asic.gov.au/robots.txt | 200 | aucune interdiction [AU-S08] | — |
| API ASIC | …/application-programming-interfaces-apis | 200 | DSP fermé jusqu'en 2027 [AU-S09] | API ouverte |
| Courtiers | …/information-brokers | 200 | accès payant direct [AU-S10] | tarif public |
| Gazette | …/asic-gazette | 200 | parution du mardi [AU-S11] | avis détaillés |
| Gazette PDF | download.asic.gov.au/…/a44_26.pdf | 200 | 26 p., 6 685 446 o [AU-S12] | réutilisation |
| Avis publiés | publishednotices.asic.gov.au | 202 | néant [AU-S13] | tout (défi robot) |
| ABN Lookup | abr.business.gov.au | 200 | recherche libre [AU-S14] | export par entreprise |
| Fiche ABN | …/ABN/View?abn=49004028077 | 200 | fiche BHP, 16 674 o [AU-S15] | API |
| Format ABN | …/Help/AbnFormat | 200 | modulus 89 [AU-S16] | — |
| API JSON ABN | …/json/AbnDetails.aspx?abn=… | 200 | refus GUID [AU-S17] | donnée sans GUID |
| Extrait ABN | …/Tools/BulkExtract | 200 | « published weekly » [AU-S18] | lien direct |
| CKAN ABN | data.gov.au/…/package_show?id=abn-bulk-extract | 200 | 2 ZIP, CC BY 3.0 AU [AU-S20] | — |
| ZIP ABN | …/public_split_1_10.zip | 200 | 502 737 384 o [AU-S21] | — |
| CKAN ASIC | …/package_show?id=asic-companies | 200 | CSV+ZIP, CC BY 3.0 AU [AU-S22] | — |
| CSV ASIC | …/company_202612.csv | 200 | 401 762 684 o, 15 colonnes [AU-S23] | — |
| ZIP ASIC | …/company_202612.zip | 200 | 79 509 098 o, 4 468 610 lignes [AU-S24] | — |
| robots data.gov.au | data.gov.au/robots.txt | 200 | `Disallow: /` + `Allow: /data/api/` [AU-S25] | — |
| API ASIC (nom) | api.asic.gov.au | 000 | néant [AU-S26] | nom inexistant |
| Corporations Act | legislation.gov.au/C2004A00818/…/text | 200 | sommaire, s 1274 [AU-S27] | corps dans le HTML principal |
| ABN Act | legislation.gov.au/C2004A00467/…/text | 200 | loi sur l'ABN [AU-S28] | — |
| robots ABR | abr.business.gov.au/robots.txt | 200 | `Allow: /` sauf 3 chemins [AU-S29] | — |
| gazette.gov.au | www.gazette.gov.au | 000 | néant [AU-S30] | nom inexistant |

## 5. Données disponibles et ce qu'elles ne contiennent pas

- **Fichier ASIC**, 15 colonnes lues dans l'en-tête : nom, ACN, type, classe, sous-classe,
  statut, dates de création et de radiation, État d'origine, numéro d'État, « modified since
  last report », indicateur de nom courant, ABN [AU-S23].
- **Extrait ABN** : deux ZIP de 502 737 384 et 502 491 387 o, XML, licence CC BY 3.0 AU
  [AU-S20, AU-S21] ; le contenu XML n'a **pas** été ouvert (§10).
- **Fiche par entreprise** : la fiche ABN Lookup rend le nom, le statut, le type d'entité et
  la GST [AU-S15]. C'est la seule lecture par entreprise obtenue sans navigateur.
- **Absent du fichier ASIC**, mesuré : adresse, dirigeants, capital, actionnariat. Le fichier
  est un instantané hebdomadaire, pas une fiche complète [AU-S23].
- **Absent** : un volume du registre ABN. 4 468 610 est le nombre de lignes du fichier ASIC,
  pas la taille du registre ABN [AU-S24].

## 6. Contraintes légales de réutilisation

- **Pages ASIC** : réutilisation soumise à permission écrite hors des classes listées ;
  « You must obtain permission from ASIC » [AU-S07].
- **Jeux de données** : ASIC Company Dataset et ABN Bulk Extract sont sous **CC BY 3.0 AU**
  [AU-S22, AU-S20] : usage et redistribution permis avec attribution.
- **robots.txt** : ASIC n'interdit aucun chemin [AU-S08] ; data.gov.au interdit tout sauf
  `/data/api/` [AU-S25] ; l'ABR autorise tout sauf `AbnRefresh.aspx`,
  `Tools/DownloadLookupTool` et `Downloads/*.xlsm` [AU-S29].
- **Gazette** : PDF sous « all rights are reserved » [AU-S12].
- **Conséquence** : usage en masse limité aux deux jeux CC BY, avec attribution. Pour les
  pages : consultation ponctuelle avec provenance, pas d'ingestion.
- **Personnes physiques** : le Privacy Act 1988 **n'a pas été traité**. Rien dans ce dossier ne
  porte sur un dirigeant ou une personne physique (§10).

## 7. Qualité et fraîcheur

- **30 sources re-testées** le 2026-12-09 ; **28 citables**, 2 écartées ; **0 rejetée**.
- Les deux jeux sont **hebdomadaires du mardi** : « updated weekly every Tuesday » depuis le
  7 août 2018 pour ASIC [AU-S22], « published weekly » pour l'ABN [AU-S18]. Métadonnée CKAN
  2026-12-08T21:36:10Z, un mardi [AU-S20]. Aucun des deux n'est mensuel ni temps réel.
- **Corrections du maillon 2** : « 18 registres » retiré (absent du HTML) ;
  `per_company_data` de AU-S04 mis à `null` ; gazette citée sans lecture, lue depuis (26 p.) ;
  871 → 5 paquets pour l'URL CKAN citée. Une cinquième erreur, « mensuel » pour ASIC, est
  corrigée en hebdomadaire (C2 du maillon 2).
- **Fraîcheur du contenu ABN** : non vérifiée, le XML n'a pas été ouvert (§10).

## 8. Verdict d'état : `documented`

`documented` veut dire : opérateur nommé (ASIC) [AU-S02], base légale citée et lue
(s 1274) [AU-S27], clés de contrôle **documentées par l'opérateur et validées à l'échelle**
[AU-S06, AU-S16, AU-S24], volume mesuré (4 468 610 lignes) [AU-S24], licence de réutilisation
écrite (CC BY 3.0 AU) [AU-S20, AU-S22], et un accès par entreprise réellement lu [AU-S15].

Le contrat ne nomme **aucun état supérieur**. Ce dossier n'en invente pas : il s'arrête à
`documented` et dit, au §10, ce qui n'a pas été testé.

## 9. Preuves d'absence et sources écartées

Deux sources ne valent que comme **preuve d'absence** :

- **Aucun hôte d'API ASIC** : `api.asic.gov.au` ne résout pas, deux passes (NXDOMAIN) [AU-S26].
- **Aucune gazette hébergée à part** : `www.gazette.gov.au` ne résout pas, deux passes [AU-S30].

**Jamais citées comme preuve**, par interdit écrit du maillon 2 :

| id | raison |
|---|---|
| AU-S03 | 403 Cloudflare, 4 546 o, aucun contenu |
| AU-S13 | 202 sans corps, défi anti-robot |

**Utilisable mais non citée** : AU-S19 (recherche CKAN) n'apporte aucun fait propre ; son
compteur est couvert par AU-S20.

## 10. Ce qui reste non testé

Ces huit points ne sont **pas** des faits négatifs. Ils sont hors de portée de cette machine
ou hors du périmètre du maillon.

1. **Portail bêta ASIC** (`service.asic.gov.au/companysearch/`) : jamais exécuté dans un
   navigateur ; la coquille ne prouve aucune donnée [AU-S04].
2. **ASIC Connect** : contenu inconnu, 403 Cloudflare non contourné [AU-S03].
3. **Avis publiés** (`publishednotices.asic.gov.au`) : contenu inconnu, 202 sans corps [AU-S13].
4. **Contenu XML de l'extrait ABN** : jamais ouvert ; ni champs, ni qualité, ni fraîcheur.
5. **API ABN avec un GUID réel** : refus mesuré sans GUID seulement [AU-S17].
6. **Extraits ASIC payants** : ni achetés, ni testés [AU-S10].
7. **Noms commerciaux** (*business names*) : hors périmètre, non testés.
8. **Données personnelles** : Privacy Act 1988 non traité ; aucun dirigeant, aucune personne
   physique. Interdit d'écriture pour la suite.
