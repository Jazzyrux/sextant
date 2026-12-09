# Dossier pays — Australie (AU)

**Chaîne** AU · **Maillon** 3 · **2026-12-09** · **État** `documented`
**Entrées** `chain/AU/step2-sources-validees.json` (+ partie 2), `step2-rejets.md`, entrée
maillon 2 du journal. Fiche de faisabilité, pas une brochure : aucun chiffre inventé, aucun
exemple fictif. Les crochets renvoient à `chain/AU/dossier/AU-sources.md` (URL, fait, date de
re-test). Les points non testés sont rassemblés au §10.

## 1. Identité du pays et périmètre

- Australie, repères de chaîne `AU` / `AUS`. Métadonnée, pas une source.
- Périmètre : le registre des sociétés tenu par l'ASIC, l'identifiant fiscal (ABN) et les deux
  jeux de données en masse qui les listent.
- Hors périmètre : personnes physiques, *business names*, sûretés, comptes annuels, fisc.
- Ce dossier dit ce qu'une machine atteint ici le 2026-12-09 et ce que la licence autorise.

## 2. Opérateur du registre et base légale

- L'opérateur est l'**Australian Securities and Investments Commission (ASIC)**. Sa page
  « company and organisation registers » est la porte d'entrée [AU-S02] ; son annuaire de
  registres liste les services [AU-S01].
- Les registres sont tenus sous le **Corporations Act 2001 (Cth), Division 2, section 1274** :
  « ASIC must, subject to this Act, keep such registers as it considers necessary in such form
  as it thinks fit » [AU-S27]. Le corps a été lu dans l'édition du 2026-09-19 de la même loi
  (document_6) le 2026-12-09 à 01:07:20Z.
- La même section ouvre l'inspection, **avec des exclusions** : « A person may: (a) inspect any
  document lodged with ASIC, not being: … » — la suite énumère les documents exclus (certains
  avis, dossiers de fonds de placement, demandes d'agrément) [AU-S27].
- ASIC écrit qu'une partie du registre est gratuite : « Some information on the register is
  available for free » [AU-S02].
- Les sociétés portent un **ACN de 9 chiffres** [AU-S05]. L'**ABN de 11 chiffres** est délivré
  par l'**Australian Taxation Office**, pas par ASIC [AU-S16, AU-S05]. Le fichier ASIC porte
  les deux colonnes [AU-S23].
- La loi sur l'ABN est publiée au Federal Register of Legislation [AU-S28].

## 3. Identifiants et clés de contrôle

- **ACN** : 9 chiffres [AU-S05], clé **modulus 10**, poids 8…1, documentée par l'opérateur,
  *ASIC Messaging Specification*, annexe B, page 144 [AU-S06].
- **ABN** : 11 chiffres [AU-S16], clé **modulus 89**, poids 10…19, documentée par l'ABR sur
  « Format of the ABN » [AU-S16].
- **Validation à l'échelle**, fichier ASIC du 2026-12-08 : **4 468 610 ACN**, 0 échec ;
  **2 759 312 ABN** renseignés, 0 échec [AU-S24]. D'où `check_digit: documented`, établi par
  le maillon 2, pas déduit ici.

## 4. Canaux d'accès réellement testés

Sondes du **2026-12-09**, 01:02:43Z → 01:03:23Z ; lecture de la s 1274 à 01:07:20Z. Codes et
tailles : `AU-sources.md`.

| Canal | URL | HTTP | Donne | Refuse |
|---|---|---|---|---|
| Annuaire | asic.gov.au/online-services/search-asic-registers | 200 | registres [AU-S01] | données d'entreprise |
| Sociétés | …/company-and-organisation-registers | 200 | clause de gratuité [AU-S02] | export |
| ASIC Connect | connectonline.asic.gov.au/…/SearchRegisters.jspx | 403 | aucun contenu (Cloudflare) | tout |
| Portail bêta | service.asic.gov.au/companysearch/ | 200 | coquille JavaScript 4 778 o de corps (4 827 o avec la redirection) [AU-S04] | donnée sans navigateur |
| ACN | …/australian-company-number-acn | 200 | 9 chiffres, ATO [AU-S05] | liste de sociétés |
| Spécification | download.asic.gov.au/…/messspec.pdf | 200 | annexe B, modulus 10 [AU-S06] | — |
| Copyright | asic.gov.au/copyright | 200 | permission requise [AU-S07] | licence générale |
| robots | asic.gov.au, data.gov.au, abr.business.gov.au | 200 | aucune interdiction ASIC [AU-S08] ; tout sauf `/data/api/` [AU-S25] ; ABR sauf 3 chemins [AU-S29] | — |
| API ASIC | …/application-programming-interfaces-apis | 200 | DSP fermé jusqu'en 2027 [AU-S09] | API ouverte |
| Courtiers | …/information-brokers | 200 | accès payant direct [AU-S10] | tarif public |
| Gazette | …/asic-gazette | 200 | parution du mardi [AU-S11] | avis détaillés |
| Gazette PDF | download.asic.gov.au/…/a44_26.pdf | 200 | 26 p., 6 685 446 o [AU-S12] | réutilisation |
| Avis publiés | publishednotices.asic.gov.au | 202 | aucun contenu (défi robot) | tout |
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
| API ASIC (nom) | api.asic.gov.au | 000 | néant [AU-S26] | nom inexistant |
| Corporations Act | legislation.gov.au/C2004A00818/…/text | 200 | sommaire, s 1274 [AU-S27] | corps dans le HTML principal |
| ABN Act | legislation.gov.au/C2004A00467/…/text | 200 | loi sur l'ABN [AU-S28] | — |
| gazette.gov.au | www.gazette.gov.au | 000 | néant [AU-S30] | nom inexistant |

## 5. Données disponibles et ce qu'elles ne contiennent pas

- **Fichier ASIC**, 15 colonnes dans l'ordre de l'en-tête : Company Name, ACN, Type, Class,
  Sub Class, Status, Date of Registration, Date of Deregistration, Previous State of
  Registration, State Registration number, Modified since last report, Current Name Indicator,
  ABN, Current Name, Current Name Start Date [AU-S23].
- **Extrait ABN** : deux ZIP de 502 737 384 et 502 491 387 o, XML, CC BY 3.0 AU
  [AU-S20, AU-S21] ; contenu **non ouvert** (§10).
- **Fiche par entreprise** : ABN Lookup rend nom, statut, type d'entité et GST [AU-S15]. Seule
  lecture par entreprise obtenue sans navigateur.
- **Absent du fichier ASIC**, mesuré : adresse, dirigeants, capital, actionnariat. C'est un
  instantané hebdomadaire, pas une fiche complète [AU-S23].
- **Pas de recherche par entreprise** : les fichiers donnent les 4 468 610 enregistrements en
  masse, pas une recherche ; aucun moteur sans navigateur n'a été obtenu [AU-S23].
- **Absent** : un volume du registre ABN. 4 468 610 compte les lignes du fichier ASIC [AU-S24].

## 6. Contraintes légales de réutilisation

- **Pages ASIC** : permission écrite hors des classes listées, « You must obtain permission
  from ASIC » [AU-S07]. **Gazette** : « all rights are reserved » [AU-S12].
- **Jeux de données** : ASIC Company Dataset et ABN Bulk Extract sous **CC BY 3.0 AU**
  [AU-S22, AU-S20] : usage et redistribution permis avec attribution.
- **robots.txt** : ASIC sans interdiction [AU-S08] ; data.gov.au tout sauf `/data/api/` [AU-S25] ;
  ABR tout sauf `AbnRefresh.aspx`, `Tools/DownloadLookupTool`, `Downloads/*.xlsm` [AU-S29].
- **Conséquence** : masse limitée aux deux jeux CC BY, avec attribution ; pages en
  consultation ponctuelle avec provenance, sans ingestion.
- **Personnes physiques** : Privacy Act 1988 **non traité**. Rien ici ne porte sur un dirigeant
  (§10).

## 7. Qualité et fraîcheur

- **30 sources re-testées** le 2026-12-09 : 28 citables, 2 écartées, 1 non citée faute de fait
  propre ; **27 citées dans ce dossier**, 0 rejetée.
- Les deux jeux sont **hebdomadaires du mardi** : « updated weekly every Tuesday » depuis le
  7 août 2018 pour ASIC [AU-S22], « published weekly » pour l'ABN [AU-S18] ; métadonnée CKAN
  2026-12-08T21:36:10Z, un mardi [AU-S20]. Aucune autre cadence n'est écrite ici.
- **Corrections du maillon 2** : « 18 registres » retiré ; `per_company_data` de AU-S04 à
  `null` ; gazette citée sans lecture, lue depuis (26 p.) ; 871 → 5 paquets pour l'URL CKAN
  citée ; cadence ASIC corrigée en hebdomadaire (C2).
- **Fraîcheur du contenu ABN** : non vérifiée, XML non ouvert (§10).

## 8. Verdict d'état : `documented`

`documented` veut dire : opérateur nommé (ASIC) [AU-S02], base légale citée et lue (s 1274)
[AU-S27], clés **documentées par l'opérateur et validées à l'échelle** [AU-S06, AU-S16,
AU-S24], volume mesuré [AU-S24], licence écrite (CC BY 3.0 AU) [AU-S20, AU-S22], accès par
entreprise lu [AU-S15]. Le contrat ne nomme **aucun état supérieur** ; ce dossier n'en invente
pas et s'arrête là.

## 9. Preuves d'absence et sources écartées

- **Aucun hôte d'API ASIC** : `api.asic.gov.au` ne résout pas, deux passes [AU-S26].
- **Aucune gazette hébergée à part** : `www.gazette.gov.au` ne résout pas, deux passes [AU-S30].

**Jamais citées comme preuve**, par interdit du maillon 2 : AU-S03 (403 Cloudflare, 4 546 o,
aucun contenu) et AU-S13 (202 sans corps, défi anti-robot). **Utilisable mais non citée** :
AU-S19 (recherche CKAN), sans fait propre.

## 10. Ce qui reste non testé

Huit points hors de portée de cette machine ou hors périmètre. Ce ne sont pas des faits négatifs.

1. **Portail bêta ASIC** (`service.asic.gov.au/companysearch/`) : jamais exécuté dans un
   navigateur ; la coquille ne prouve aucune donnée [AU-S04].
2. **ASIC Connect** : contenu inconnu, refus Cloudflare non contourné.
3. **Avis publiés** : contenu inconnu, réponse 202 sans corps.
4. **Contenu XML de l'extrait ABN** : jamais ouvert ; ni champs, ni qualité, ni fraîcheur.
5. **API ABN avec un GUID réel** : refus mesuré sans GUID seulement [AU-S17].
6. **Extraits ASIC payants** : ni achetés, ni testés [AU-S10].
7. **Noms commerciaux** : hors périmètre, non testés.
8. **Données personnelles** : Privacy Act 1988 non traité ; aucun dirigeant. Interdit d'écriture
   pour la suite.
