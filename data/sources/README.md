# `data/sources/` — comment relire et retester

Quatre fichiers. Deux passes de test, toutes deux en UTC : mesure initiale le 2026-12-09 de
00:47:28Z à 00:47:46Z, re-test de contrôle de 01:00:58Z à 01:01:47Z (mêmes 34 codes HTTP).
La seconde est datée par `reverifie_le` dans `layers.json`.

- `layers.json` — la carte machine : un objet par couche (`layers[]`) et un par pays
  (`countries[]`), avec `http`, `checked_at`, `couverture`, `licence`, `refuse`, `replis`,
  `verifie`.
- `redundance.md` — ce qu'on perd en passant d'un niveau à l'autre, champ par champ.
- `local-sources.json` — les sources locales d'autorité (AO, AU) lues dans `chain/AO/` et
  `chain/AU/`, avec l'id de preuve de chaque fait.
- `probe.sh` — le script de sonde, rejouable.

## Relire

```sh
python3 -m json.tool data/sources/layers.json | less
python3 -c "import json;d=json.load(open('data/sources/layers.json'));print([c['iso2'] for c in d['countries']])"
```

`verifie: true` veut dire : la sonde a rendu un code HTTP et une heure UTC, et ce code est celui
écrit dans `http`. `verifie: false` ne doit pas exister dans ce dossier ; une ligne non testée est
supprimée, pas marquée.

## Retester

```sh
bash data/sources/probe.sh /tmp/sonde          # une passe, sans compte, sans clé
column -t -s $'\t' /tmp/sonde/probe.tsv        # résultat lisible
```

Comparez la colonne `http` de `/tmp/sonde/probe.tsv` au champ `http` de `layers.json`. Un code qui
change se note avec sa date : un refus n'est pas une mort, et un 200 n'est pas une licence.

## Règles

- Un chiffre sans clé source (`meta.pagination.total`, `record_count`, `result.count`, `total`)
  n'entre pas dans `layers.json`.
- Une couche mondiale relaie la source locale ; elle ne la vaut pas pour l'identité légale.
- Un endpoint non testé n'est jamais présenté comme testé.
