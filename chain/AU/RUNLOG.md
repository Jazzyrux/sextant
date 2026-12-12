# Journal de la chaîne AU

Contrat : `docs/CHAINE-AO.md`. Une entrée par maillon, jamais effacée.

Sortie du maillon 1 : `chain/AU/step1-sources.json` en 4 parties (limite de 10 Ko par écriture).
Partie 1 = en-tête + AU-S01…S06 ; parties 2 à 4 = AU-S07…S30. Chaque partie est un JSON valide ;
la concaténation des `sources[]` redonne les 30 entrées. Table de preuve :
`chain/AU/RUNLOG-probes.md`.

Sortie du maillon 2 : `chain/AU/step2-sources-validees.json` (en-tête + AU-S01…S15) et
`chain/AU/step2-sources-validees-part2.json` (AU-S16…S30) ; corrections, exclusions et plafond
dans `chain/AU/step2-rejets.md` ; table de la passe 2 ci-dessous.

Sortie du maillon 3 : `chain/AU/dossier/AU-dossier.md`, `chain/AU/dossier/AU-sources.md`,
`chain/AU/step3-dossier.json`.

Sortie du maillon 4 : `chain/AU/dossier/AU-controle.md`, `chain/AU/dossier/AU-controle.json`.

## Entrée de journal — 2026-12-09T00:19:00Z — maillon 1 — DONE_WITH_CAVEATS

```
- entrée : docs/CHAINE-AO.md, réseau sortant
- sortie : chain/AU/step1-sources.json + parties 2 à 4 (30 sources), RUNLOG.md,
  RUNLOG-probes.md, RUNLOG-details.md
- cellule : un exécutant, rôles source-analyst / channel-probe / data-licence cumulés
- résultat : opérateur ASIC (Corporations Act s 1274) ; clés ACN modulus 10 et ABN modulus 89
  documentées et validées sur 4 468 610 et 2 759 312 cas ; ASIC Company Dataset CC BY 3.0 AU,
  4 468 610 lignes ; ABN Bulk Extract CC BY 3.0 AU hebdomadaire ; fiche ABN gratuite par
  entreprise ; aucune API publique sans clé ; pages ASIC non réutilisables
- bloqué / inconnu : ASIC Connect 403, Published notices 202, portail bêta non exécuté, XML ABN
  non ouvert, volume ABN non compté, personnes physiques non traitées
- condition de passage : remplie — JSON valide (4 parties, 30 entrées, ids uniques, champs
  obligatoires), chaque URL a un code HTTP ou une raison DNS, entreprise réellement atteinte
  (AU-S15), clés de contrôle documentées
- prochaine entrée : maillon 2 — re-test de chaque URL, sondes négatives deux fois, C1
  (cadence ABN) tranchée, usable_for_dossier fixé
```

## Entrée de journal — 2026-12-09T01:10:00Z — maillon 2 — DONE_WITH_CAVEATS

```
- entrée : chain/AU/step1-sources.json + parties 2 à 4 (30 sources). Aucun fichier du
  maillon 1 n'est modifié ; la description longue reste là où elle est.
- sortie : step2-sources-validees.json (+ part2), step2-rejets.md, cette entrée avec la
  table des sondes ci-dessous
- cellule : 4 rôles séparés — re-test indépendant (12 URL + 2 DNS + 2 archives), audit des
  preuves (10 affirmations contrôlées une par une), écriture, vérification croisée.
  L'orchestrateur a refait lui-même les 30 sondes, retéléchargé le ZIP ASIC et relu le PDF.
- passe : 2026-12-09T01:02:43Z → 01:07:20Z. Une seule fenêtre, un seul réseau.
- résultat : 30 re-testées, 26 confirmées, 4 corrigées, 0 rejetée, 0 invérifiable, 28 citables
- corrigé : AU-S01 « 18 registres » absent du HTML ; AU-S04 per_company_data true → null ;
  AU-S12 gazette citée sans lecture, lue maintenant (26 p.) ; AU-S19 871 → count=5 pour
  l'URL citée. Trois erreurs sur quatre venaient d'un extrait de moteur de recherche.
- C1 tranchée : page « published weekly », mise à jour 2026-12-08T21:36:10Z, un mardi ;
  pas de contradiction. Contenu XML toujours non ouvert.
- C2 tranchée (révision 01:35Z) : le maillon 1 écrivait « mensuel » pour le jeu ASIC ; la
  fiche CKAN dit « From 7 August 2018, the Company dataset will be updated weekly every
  Tuesday ». La mention est retirée ; les deux jeux sont hebdomadaires du mardi.
- contrôles lourds : ZIP ASIC retéléchargé (4 468 610 lignes, 0 ACN et 0 ABN invalides) ;
  archives en HEAD 79 509 098 et 502 737 384 o ; s 1274 lue dans document_6 ;
  api.asic.gov.au et www.gazette.gov.au NXDOMAIN deux fois.
- plafond : `documented`, justifié par les critères écrits (opérateur, base légale, clés
  documentées et validées, volume mesuré, licence CC BY 3.0 AU). Aucun état supérieur nommé.
- condition de passage : remplie — 30 codes HTTP ou causes DNS, 4 corrections et 2
  contradictions tracées, plafond justifié, rejets 0 % (< 30 %).
- prochaine entrée : maillon 3 — le dossier AU, sur les 28 ids citables et les faits prouvés.
```

### Table des sondes, passe 2 (id, code, octets, heure UTC)

S01 200 108773 01:02:43Z · S02 200 81544 01:02:44Z · S03 403 4546 01:02:45Z ·
S04 200 4827 01:02:46Z · S05 200 76234 01:02:47Z · S06 200 3754758 01:02:49Z ·
S07 200 76386 01:02:49Z · S08 200 59 01:02:50Z · S09 200 89454 01:02:51Z ·
S10 200 69149 01:02:52Z · S11 200 77915 01:02:53Z · S12 200 6685446 01:02:54Z ·
S13 202 0 01:02:54Z · S14 200 10582 01:02:54Z · S15 200 16674 01:02:55Z ·
S16 200 12925 01:02:58Z · S17 200 284 01:02:59Z · S18 200 10266 01:03:00Z ·
S19 200 24271 01:03:01Z · S20 200 8186 01:03:02Z · S21 200 502737384 01:03:02Z ·
S22 200 8087 01:03:03Z · S23 200 401762684 01:03:03Z · S24 200 79509098 01:03:17Z ·
S25 200 570 01:03:18Z · S26 000 0 01:03:18Z · S27 200 2829396 01:03:18Z ·
S28 200 104612 01:03:21Z · S29 200 175 01:03:22Z · S30 000 0 01:03:23Z.

(Préfixe `AU-` pour chaque id. S03 403 Cloudflare, S13 202 sans corps, S26 et S30
`curl: (6)` avec NXDOMAIN aux deux passes de `getent hosts`.)

## Entrée de journal — 2026-12-09T01:45:00Z — maillon 3 — DONE_WITH_CEILING

```
- entrée : step2-sources-validees.json (+ part2), step2-rejets.md. Aucun fichier des maillons
  1 et 2 n'est modifié.
- sortie : dossier/AU-dossier.md, dossier/AU-sources.md (4 560 o), step3-dossier.json
- cellule : 4 rôles — rédaction du Markdown, écriture du JSON, contrôle source par source,
  vérification finale.
- résultat : 30 affirmations (AF-01…AF-30), 27 sources citées, 3 non citées (AU-S03 et
  AU-S13 par interdit ; AU-S19 sans fait propre), état `documented`.
- limites écrites §10 : portail bêta dans un navigateur, contenu d'ASIC Connect, contenu des
  avis publiés, contenu XML de l'extrait ABN, API ABN avec un GUID réel, extraits ASIC
  payants, noms commerciaux, données personnelles (Privacy Act 1988 non traité).
- condition de passage : remplie — chaque affirmation porte un id citable et une date ;
  chaque chiffre se retrouve dans le maillon 2 ou dans sa table de sondes.
- prochaine entrée : maillon 4 — contrôle du dossier et verdict.
```

## Entrée de journal — 2026-12-09T02:05:00Z — maillon 4 — DONE

```
- entrée : AU-dossier.md, AU-sources.md, step3-dossier.json, step2*, RUNLOG (maillon 3),
  docs/CHAINE-AO.md
- sortie : dossier/AU-controle.md (7 089 o), dossier/AU-controle.json (8 868 o), cette
  entrée. Le dossier est corrigé, pas réécrit : 3 passes tracées.
- cellule : 4 rôles séparés — affirmations contre les sources, citations contre les PDF,
  forme et renvois, vérificateur indépendant qui signe ou refuse.
- passe 1 : 6 verts, 3 oranges, 0 rouge. 2 défauts bloquants : §8 attribuait les deux clés
  de contrôle à l'ASIC ; §3 donnait « poids 10…19 » pour l'ABN. 6 mineurs.
- passe 2 : corrections K1 à K8 dans AU-dossier.md et step3-dossier.json. 9 verts.
- passe 3 : le vérificateur a REFUSÉ la passe 2 — le §9 affirmait « Aucun hôte d'API ASIC »
  alors que le §4 et le §8 disent l'inverse (API DSP existante, fermée jusqu'en 2027).
  Correction K9 : « Aucun hôte public à ce nom », avec rappel de l'API DSP et de la gazette.
- verdict : utilisable tel quel, signé par le vérificateur indépendant.
- comptes finaux : 30 affirmations, 27 sources citées, 3 non citées, 8 points non testés,
  2 preuves d'absence, 0 rejetée. État `documented`, plafond tenu.
- tailles : dossier 9 893 o, sources 4 560 o, machine 9 074 o, contrôle MD 7 089 o,
  contrôle JSON 8 868 o.
- prochaine entrée : pays #6 — l'Australie peut servir telle quelle.
```

## Entrée de journal — 2026-12-12T15:40:00Z — maillon 5 — DONE

```
- entrée : chain/AU/dossier/AU-dossier.md, AU-sources.md, step3-dossier.json, RUNLOG.md
  (maillons 1 à 4). Aucun de ces fichiers n'est réécrit : le maillon 5 les rend visibles.
- sortie : src/layers/australia/ (au-sources.json, policy.js, records.js, index.js,
  policy.test.mjs, layers.test.mjs), src/app/layers/australia.js, docs/AUSTRALIE.md,
  data/sources/layers.json (entrée AU), constructCatalog.js, voice/layerManifest.js,
  scripts/package-boundaries.extra.json.
- cellule : implémentation, registre et documentation en périmètres disjoints, puis
  vérificateur indépendant.
- résultat : 4 couches AU sur le globe, une par donnée localisable des sources citables
  (ASIC Company Dataset, ABN Bulk Extract, fiche ABN Lookup, ASIC Gazette). Aucune source
  ne publie de coordonnée : 4 points dérivés de la forme du pays (Natural Earth), sur trois
  ancres — centre du pays, centre de la masse continentale, centre de la boîte englobante.
  La fiche de chaque couche écrit la règle de dérivation, la cadence, la licence, les
  limites et l'attribution.
- cadence : hebdomadaire (mardi) pour les deux jeux CC BY 3.0 AU et pour la gazette ;
  fiche ABN Lookup : non publiée (consultation à la demande). Rien de mensuel, rien de
  temps réel.
- limites visibles dans la fiche : les 8 points non testés, AU-S03 (403) et AU-S13 (202)
  interdites de citation, Privacy Act 1988 non traité (aucune personne physique).
- registre : data/sources/layers.json, entrée AU = pays n°6, etat documented, plafond
  documented, 28 sources citables, 2 interdites, 8 limites, attribution.
- contrôles : node --test src/layers/australia/*.test.mjs (11/11) ; catalog à 148 couches ;
  npm run build OK ; npm run check:boundaries OK.
- prochaine entrée : aucun autre maillon prévu pour AU.
```

## Entrée de journal — 2026-12-12 — maillon 6 — DONE

```
- entrée : demande produit — le pays n'a que quatre points dérivés, ce n'est pas une carte
- sortie : scripts/build-australia-geography.mjs, src/data/local_data/australia/{states,cities,mines}.json,
  src/layers/australia/geography.js, quatre couches de géographie (au-states, au-cities, au-mines, au-ports)
- découpe États : Natural Earth admin-1 du dépôt, iso2 = AU, neuf unités retenues (6 États,
  NT, ACT, baie de Jervis) ; Ashmore et Cartier, Lord Howe, Macquarie écartées et nommées.
  9 aires, 30 anneaux, 2 890 sommets, 7 701 159 km² calculés sur la sphère.
- villes : Natural Earth populated places, révision épinglée, sha256 vérifié ; 224 lieux
  australiens dans le pack, seuil pop_max >= 100 000, 14 points réels.
- mines : USGS MRDS (137 239 557 octets), country = Australia, 1 195 sites, tous avec les
  coordonnées publiées ; minerai commod1, type de gisement, État.
- ports : sélection de la couche world-ports (même service NGA, même lecteur), filtre
  géométrique (dans la forme du pays ou à 30 km d'une côte), 66 ports sur 3 807 au 2026-12-12.
- licences : domaine public Natural Earth (États, villes), domaine public américain USGS
  (mines), domaine public NGA (ports). Aucune n'est CC BY 3.0 AU : chaque fiche porte la sienne.
- cadences : édition figée (Natural Earth), aucune cadence publiée (extrait MRDS), non publiée
  (service NGA interrogé à la demande). Rien de mensuel, rien de temps réel.
- contrôles : npm test 0 échec, npm run build OK, npm run check:boundaries OK ; catalogue à
  170 couches (162 + 8 AU).
- prochaine entrée : rien de prévu ; le contenu de MRDS et les populations ne sont pas vérifiés
  site par site, et la fiche le dit.
```

Pointeurs (corrigés le 2026-12-09) : méthode et sondes du maillon 1 →
`chain/AU/RUNLOG-probes.md` ; état retenu → `chain/AU/RUNLOG-etat.md` ; échecs et causes
datées → `chain/AU/RUNLOG-details.md` ; licences, corrections et plafond →
`chain/AU/step2-rejets.md` ; dossier, table de preuve et contrôle → `chain/AU/dossier/`.
