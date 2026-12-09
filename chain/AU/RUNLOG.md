# Journal de la chaîne AU

Contrat : `docs/CHAINE-AO.md`. Une entrée par maillon, jamais effacée.

Sortie du maillon 1 : `chain/AU/step1-sources.json` en 4 parties (limite de 10 Ko par écriture).
Partie 1 = en-tête + AU-S01…S06 ; parties 2 à 4 = AU-S07…S30. Chaque partie est un JSON valide ;
la concaténation des `sources[]` redonne les 30 entrées. Table de preuve :
`chain/AU/RUNLOG-probes.md`.

Sortie du maillon 2 : `chain/AU/step2-sources-validees.json` (en-tête + AU-S01…S15) et
`chain/AU/step2-sources-validees-part2.json` (AU-S16…S30) ; corrections, exclusions et plafond
dans `chain/AU/step2-rejets.md` ; table de la passe 2 dans `chain/AU/RUNLOG-probes-p2.md`.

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
- sortie : step2-sources-validees.json (+ part2), step2-rejets.md, RUNLOG-probes-p2.md,
  cette entrée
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
- contrôles lourds : ZIP ASIC retéléchargé (4 468 610 lignes, 0 ACN et 0 ABN invalides) ;
  archives en HEAD 79 509 098 et 502 737 384 o ; s 1274 lue dans document_6 ;
  api.asic.gov.au et www.gazette.gov.au NXDOMAIN deux fois.
- plafond : `documented`, justifié par les critères écrits (opérateur, base légale, clés
  documentées et validées, volume mesuré, licence CC BY 3.0 AU). Aucun état supérieur nommé.
- condition de passage : remplie — 30 codes HTTP ou causes DNS, 4 corrections tracées,
  C1 tranchée, plafond justifié, rejets 0 % (< 30 %).
- prochaine entrée : maillon 3 — le dossier AU, sur les 28 ids citables et les faits prouvés.
```

Pointeurs (corrigés le 2026-12-09) : méthode et sondes → `chain/AU/RUNLOG-probes.md` (passe 1)
puis `chain/AU/RUNLOG-probes-p2.md` (passe 2) ; état retenu → `chain/AU/RUNLOG-etat.md` ;
échecs, causes datées et régime de réutilisation → `chain/AU/RUNLOG-details.md` (échecs) et
`chain/AU/step2-rejets.md` (licences et plafond).
