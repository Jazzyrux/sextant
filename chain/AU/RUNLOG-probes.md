# Sondes du maillon 1 — chaîne AU

Preuves brutes de `chain/AU/step1-sources.json` (et de ses parties 2 à 4).
Une ligne par source. Fenêtre unique : 2026-12-09T00:08:19Z → 2026-12-09T00:17:46Z (UTC).
Toutes les URL sont dans le champ `url` du JSON ; elles ne sont pas recopiées ici pour rester
sous 10 Ko par fichier. Code HTTP, heure UTC, taille et contenu observé sont ceux du dernier
appel de la passe finale.

| id | code | heure | taille | ce qui revient |
|---|---|---|---|---|
| AU-S01 | 200 | 00:17:14 | 108 773 o | hub des 18 registres ASIC |
| AU-S02 | 200 | 00:17:14 | 81 544 o | page « company and organisation registers », gratuit partiel |
| AU-S03 | **403** | 00:17:15 | 4 546 o | ASIC Connect : blocage Cloudflare, aucun contenu |
| AU-S04 | 200 | 00:17:16 | 4 827 o | portail bêta : coquille JavaScript, pas de donnée |
| AU-S05 | 200 | 00:17:17 | 76 234 o | ACN 9 chiffres par ASIC, ABN 11 par l'ATO |
| AU-S06 | 200 | 00:17:17 | 3 754 758 o | PDF ASIC, annexe B : clé ACN modulus 10 |
| AU-S07 | 200 | 00:17:18 | 76 386 o | copyright : permission requise hors 10 classes |
| AU-S08 | 200 | 00:17:19 | 59 o | robots.txt ASIC : aucune interdiction |
| AU-S09 | 200 | 00:17:19 | 89 454 o | API ASIC : candidatures DSP fermées jusqu'en 2027 |
| AU-S10 | 200 | 00:17:20 | 69 149 o | brokers payants, accès direct aux registres |
| AU-S11 | 200 | 00:17:20 | 77 915 o | gazette hebdomadaire, PDF gratuits |
| AU-S12 | 200 | 00:17:21 | 6 685 446 o | gazette A44/26 du 4 nov. 2026, tous droits réservés |
| AU-S13 | **202** | 00:17:22 | 0 o | published notices : challenge anti-bot |
| AU-S14 | 200 | 00:17:22 | 10 582 o | ABN Lookup : recherche libre, sans compte |
| AU-S15 | 200 | 00:17:23 | 16 674 o | fiche BHP : statut, type, GST, État, code postal |
| AU-S16 | 200 | 00:17:24 | 12 925 o | format ABN : modulus 89, poids |
| AU-S17 | 200 | 00:17:26 | 284 o | API JSON : « GUID … not recognised », clé obligatoire |
| AU-S18 | 200 | 00:17:27 | 10 266 o | extrait ABN hebdomadaire, liste des attributs |
| AU-S19 | 200 | 00:17:28 | 24 271 o | API CKAN : 871 paquets « ABN » |
| AU-S20 | 200 | 00:17:29 | 8 186 o | ABN Bulk Extract : CC BY 3.0 AU, 2 ZIP de 502 737 384 o |
| AU-S21 | 200 | 00:17:29 | 502 737 384 o | ZIP ABN 1/2, last-modified 2026-12-08T21:34:41Z |
| AU-S22 | 200 | 00:17:29 | 8 087 o | ASIC Company Dataset : CC BY 3.0 AU, CSV 401 762 684 o |
| AU-S23 | 200 | 00:17:30 | 401 762 684 o | CSV ASIC complet, 15 colonnes |
| AU-S24 | 200 | 00:17:42 | 79 509 098 o | ZIP ASIC téléchargé : 4 468 610 lignes, 0 clé invalide |
| AU-S25 | 200 | 00:17:42 | 570 o | robots data.gov.au : `Disallow: /`, `Allow: /data/api/` |
| AU-S26 | **000** | 00:17:42 | 0 o | `api.asic.gov.au` : DNS inexistant |
| AU-S27 | 200 | 00:17:42 | 2 829 387 o | Corporations Act, s 1274 Registers (sommaire) |
| AU-S28 | 200 | 00:17:44 | 104 612 o | ABN Act 1999, s 24/26/28 (sommaire) |
| AU-S29 | 200 | 00:17:45 | 175 o | robots ABR : `Allow: /`, 3 chemins fermés |
| AU-S30 | **000** | 00:17:46 | 0 o | `www.gazette.gov.au` : DNS inexistant |

Lecture : `000` = nom qui ne résout pas (`curl: (6)`), `403` = blocage Cloudflare,
`202` = challenge anti-bot sans corps. Aucun de ces trois cas n'est un refus documenté par
l'opérateur.
