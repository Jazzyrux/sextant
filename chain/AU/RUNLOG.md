# Journal de la chaîne AU

Contrat : `docs/CHAINE-AO.md`. Une entrée par maillon, jamais effacée.

Sortie du maillon 1 : `chain/AU/step1-sources.json` en 4 parties (limite de 10 Ko par écriture).
Partie 1 = en-tête + AU-S01…S06 ; parties 2 à 4 = AU-S07…S30. Chaque partie est un JSON valide ;
la concaténation des `sources[]` redonne les 30 entrées. Table de preuve :
`chain/AU/RUNLOG-probes.md`.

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
- bloqué / inconnu : ASIC Connect 403, Published notices 202, portail bêta non exercé, XML ABN
  non ouvert, volume ABN non compté, personnes physiques non traitées
- condition de passage : remplie — JSON valide (4 parties, 30 entrées, ids uniques, champs
  obligatoires), chaque URL a un code HTTP ou une raison DNS, entreprise réellement atteinte
  (AU-S15), clés de contrôle documentées
- prochaine entrée : maillon 2 — re-test de chaque URL, sondes négatives deux fois, C1
  (cadence ABN) tranchée, usable_for_dossier fixé
```

Méthode, faits établis, échecs datés et régime de réutilisation : `chain/AU/RUNLOG-details.md`.
