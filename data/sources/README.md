# `data/sources/` — comment relire et retester

Deux passes le 2026-12-09, en UTC : mesure initiale de 00:47:28Z à 00:47:46Z, re-test de
01:00:58Z à 01:01:47Z (34 codes, 0 écart). Passe 3 le même jour, de 01:29:27Z à 01:33:46Z
(91 sondes, 0 écart entre les deux passes). La dernière passe est datée par `passe3` dans
`layers.json`.

## Fichiers

- `layers.json` — la carte machine : un objet par couche (`layers[]`) et un par pays
  (`countries[]`), avec `http`, `checked_at`, `couverture`, `licence`, `licence_lue`,
  `licence_page`, `refuse`, `replis`, `verifie`.
- `redundance.md` — ce qu'on perd en passant d'un niveau à l'autre, champ par champ.
- `licences.md` — ce que les pages de conditions disent vraiment, couche par couche.
- `regions-vides.md` — registres nationaux testés pour l'UE/EEE, l'Afrique hors Angola et
  l'Océanie hors Australie.
- `angola-second-niveau.md` — les essais qui prouvent l'absence de couche par entreprise hors GUE.
- `probe.sh` — 34 sondes des couches mondiales (passes 1 et 2).
- `probe-regions.sh` — licences, registres nationaux et canaux angolais (passe 3).

## Relire

```sh
python3 -m json.tool data/sources/layers.json | less
python3 -c "import json;d=json.load(open('data/sources/layers.json'));print([c['iso2'] for c in d['countries']])"
```

`verifie: true` veut dire : la sonde a rendu un code HTTP et une heure UTC, et ce code est celui
écrit dans `http`. Une ligne non testée est supprimée, pas marquée.

`licence_lue` donne le texte court de la licence. `licence_page` donne la page d'où il vient.
« non lue » veut dire : aucune page de licence n'a été lue, et rien n'est supposé. Le détail est
dans `licences.md`.

## Retester

```sh
bash data/sources/probe.sh /tmp/sonde              # couches mondiales, une passe
bash data/sources/probe-regions.sh /tmp/sonde3     # licences, registres, Angola
bash data/sources/probe-regions.sh /tmp/sonde3 lic-  # deuxieme argument : ne rejouer que ces ids
column -t -s $'\t' /tmp/sonde3/probe3.tsv          # resultat lisible
```

Comparez la colonne `http` du TSV au champ `http` de `layers.json`. Un code qui change se note avec
sa date : un refus n'est pas une mort, et un 200 n'est pas une licence.

## Règles

- Un chiffre sans clé source (`meta.pagination.total`, `record_count`, `result.count`, `total`)
  n'entre pas dans `layers.json`.
- Une couche mondiale relaie la source locale ; elle ne la vaut pas pour l'identité légale.
- Un endpoint non testé n'est jamais présenté comme testé.
