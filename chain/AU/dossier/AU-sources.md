# Sources AU — table de preuve du dossier

Une ligne par source. URL testée = URL du maillon 1 ; code, taille et heure sont ceux du
**re-test du 2026-12-09** (passe 2, 01:02:43Z → 01:07:20Z), pas ceux du maillon 1.
Les lignes sont recopiées du maillon 2 sans changement de fond.

| id | URL | HTTP | octets | heure | ce que la source dit, ou l'échec |
|---|---|---|---|---|---|
| AU-S01 | asic.gov.au/online-services/search-asic-registers | 200 | 108 773 | 01:02:43 | annuaire des registres ASIC ; « 18 registres » non retrouvé |
| AU-S02 | …/search-asic-registers/company-and-organisation-registers | 200 | 81 544 | 01:02:44 | « Some information on the register is available for free » |
| AU-S03 | connectonline.asic.gov.au/…/SearchRegisters.jspx | 403 | 4 546 | 01:02:45 | Cloudflare « Attention Required! », aucun contenu |
| AU-S04 | service.asic.gov.au/companysearch/ | 200 | 4 827 | 01:02:46 | coquille OutSystems, aucune société |
| AU-S05 | …/register-a-company/australian-company-number-acn | 200 | 76 234 | 01:02:47 | ACN 9 chiffres ; ATO cité |
| AU-S06 | download.asic.gov.au/…/messspec.pdf | 200 | 3 754 758 | 01:02:49 | annexe B p. 144 : modulus 10, poids 8…1 |
| AU-S07 | asic.gov.au/copyright | 200 | 76 386 | 01:02:49 | « You must obtain permission from ASIC » |
| AU-S08 | asic.gov.au/robots.txt | 200 | 59 | 01:02:50 | aucune interdiction de chemin |
| AU-S09 | …/information-for-intermediaries/application-programming-interfaces-apis | 200 | 89 454 | 01:02:51 | DSP fermé aux nouvelles demandes jusqu'en 2027 |
| AU-S10 | …/information-brokers | 200 | 69 149 | 01:02:52 | courtiers payants, accès direct aux registres |
| AU-S11 | …/corporate-publications/asic-gazette | 200 | 77 915 | 01:02:53 | gazette du mardi ; avis déplacés vers publishednotices |
| AU-S12 | download.asic.gov.au/…/a44_26.pdf | 200 | 6 685 446 | 01:02:54 | 26 p. ; A44/26, 4 nov. 2026, « all rights are reserved » |
| AU-S13 | publishednotices.asic.gov.au | 202 | 0 | 01:02:54 | défi anti-robot, corps vide |
| AU-S14 | abr.business.gov.au | 200 | 10 582 | 01:02:54 | accueil ABN Lookup, recherche libre |
| AU-S15 | …/ABN/View?abn=49004028077 | 200 | 16 674 | 01:02:55 | BHP GROUP LIMITED, actif depuis 01/11/1999, type, GST |
| AU-S16 | …/Help/AbnFormat | 200 | 12 925 | 01:02:58 | ABN 11 chiffres ; « modulus 89 » |
| AU-S17 | …/json/AbnDetails.aspx?abn=49004028077 | 200 | 284 | 01:02:59 | refus : « The GUID entered is not recognised… » |
| AU-S18 | …/Tools/BulkExtract | 200 | 10 266 | 01:03:00 | extrait « published weekly », XML, attributs |
| AU-S19 | data.gov.au/…/package_search?q=ABN%20lookup | 200 | 24 271 | 01:03:01 | CKAN, `count: 5` pour cette requête |
| AU-S20 | data.gov.au/…/package_show?id=abn-bulk-extract | 200 | 8 186 | 01:03:02 | CC BY 3.0 AU ; 2 ZIP ; métadonnée 08/12 21:36Z |
| AU-S21 | …/download/public_split_1_10.zip | 200 | 502 737 384 | 01:03:02 | ZIP 1, `last-modified` 08/12 21:34:41Z |
| AU-S22 | data.gov.au/…/package_show?id=asic-companies | 200 | 8 087 | 01:03:03 | CC BY 3.0 AU ; « updated weekly every Tuesday » |
| AU-S23 | …/download/company_202612.csv | 200 | 401 762 684 | 01:03:03 | CSV, en-tête à 15 colonnes |
| AU-S24 | …/download/company_202612.zip | 200 | 79 509 098 | 01:03:17 | 4 468 610 lignes, 0 ACN et 0 ABN invalides |
| AU-S25 | data.gov.au/robots.txt | 200 | 570 | 01:03:18 | `Disallow: /` puis `Allow: /data/api/` |
| AU-S26 | api.asic.gov.au | 000 | 0 | 01:03:18 | `curl: (6)` ; NXDOMAIN aux deux passes |
| AU-S27 | legislation.gov.au/C2004A00818/latest/text | 200 | 2 829 396 | 01:03:18 | sommaire ; s 1274 lue dans document_6 |
| AU-S28 | legislation.gov.au/C2004A00467/latest/text | 200 | 104 612 | 01:03:21 | A New Tax System (ABN) Act 1999 |
| AU-S29 | abr.business.gov.au/robots.txt | 200 | 175 | 01:03:22 | `Allow: /` sauf AbnRefresh, DownloadLookupTool, *.xlsm |
| AU-S30 | www.gazette.gov.au | 000 | 0 | 01:03:23 | `curl: (6)` ; NXDOMAIN aux deux passes |

## Notes de lecture

- **Non citées dans le dossier** : AU-S03 et AU-S13 (aucun contenu). Elles restent dans cette
table pour montrer qu'elles ont été testées, pas pour porter un fait.
- **Non citée par absence de fait propre** : AU-S19.
- **Preuves d'absence** : AU-S26 et AU-S30 ne prouvent que l'inexistence du nom, pas un refus.
- **Un seul écart entre les deux passes** : AU-S27, 2 829 387 → 2 829 396 o (page dynamique).
- Les PDF (AU-S06, AU-S12) et le corps de la s 1274 (document_6) ont été lus par extraction de
texte, pas par HEAD seul.
