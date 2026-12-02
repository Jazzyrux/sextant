# Un seul écrivain SQLite, et la sortie vers PostgreSQL

Deux imports qui écrivent dans la même base SQLite ne vont pas plus vite : l’un
perd silencieusement les lignes qu’il n’arrive pas à verrouiller (un cycle
SIRENE complet a déjà perdu 950 000 lignes sans une seule erreur). Deux
mécanismes séparent maintenant lecture et écriture, puis préparent la migration.

## Lecture en WAL, écriture unique

| Rôle                            | Accès                                              |
| ------------------------------- | -------------------------------------------------- |
| hub (`services/hub/*`)          | lecture seule (`readOnly`, `query_only = 1`)       |
| agents qui interrogent le carnet | lecture seule, `busy_timeout`                      |
| imports (`directories`, census) | un seul à la fois, via un verrou                    |

Le mode WAL reste celui du fichier (`PRAGMA journal_mode = WAL` à l’ouverture
en écriture) : les lecteurs ne sont jamais bloqués par un import, et un import
n’attend pas les lectures.

### Le verrou

`services/starnet/agents/writeLock.mjs` pose `<base>.import.lock` à côté du
fichier SQLite :

```json
{ "pid": 12345, "host": "poste", "at": 1764662400000, "label": "import companieshouse", "db": "…/business.sqlite" }
```

- **deuxième import** → `ImportLockedError`, message qui nomme le détenteur, son
  âge et la conduite à tenir ; le pipeline rend `import automatique impossible —
  …` au lieu d’écrire à moitié ;
- **battement de cœur** : `withWriteLock` rafraîchit `at` toutes les
  `ttlMs / 4`, donc un import de plusieurs heures ne paraît pas abandonné ;
- **reprise** : un verrou dont le pid est mort, ou dont le battement dépasse
  `ttlMs` (6 h par défaut), est repris au lieu de bloquer éternellement ;
- **libération** : `finally`, et seulement si le verrou est encore le nôtre.

`GEV_CENSUS_LOCK` reste lu par `scripts/census-import.mjs` pour forcer un autre
chemin de verrou (compatibilité).

## Migrer le carnet vers PostgreSQL

La copie ne remplace pas la source : `db:migrate` lit la base SQLite en
**lecture seule**, crée les tables dans PostgreSQL, copie les lignes par lots,
puis **compare les comptes**. Un écart sort en code 1 et la base locale reste la
référence.

```bash
DATABASE_URL=postgres://user:pass@host:5432/sextant \
  npm run db:migrate -- --from .gev/business.sqlite

npm run db:migrate -- --from .gev/business.sqlite --dry-run   # lit, n'écrit rien
npm run db:migrate -- --from .gev/business.sqlite --only companies
```

Types : `INTEGER → bigint`, `REAL/DOUBLE → double precision`, `NUMERIC/DECIMAL →
numeric`, `BLOB → bytea`, `BOOLEAN → boolean`, le reste en `text`. Une clé
primaire mono-colonne est conservée ; les tables internes SQLite et les ombres
FTS (`*_fts_*`, `*_content`, `*_segments`, …) ne sont pas copiées.

`--reset` vide (TRUNCATE) la table cible avant la copie : c'est ce qui rend un
second passage idempotent quand la cible contient déjà un autre carnet.

Deux cas réels ont été corrigés par le run lui-même :

- **table sans clé** (`data_loads_archive`) : sans clé primaire,
  `ON CONFLICT DO NOTHING` n'a rien sur quoi entrer en conflit et un second
  passage dupliquait les 2 253 lignes. Le `rowid` SQLite devient une clé
  synthétique `__rowid` (`bigint PRIMARY KEY`), donc stable et unique ;
- **`INTEGER PRIMARY KEY AUTOINCREMENT`** (`agent_log`) : la colonne devient
  `bigserial` et la séquence est avancée au maximum copié (161 308), sinon la
  première insertion applicative côté PostgreSQL aurait buté sur un id existant.

### Résultat du run réel (PostgreSQL 16.1 local, port 55432)

| Table                 | Source SQLite | PostgreSQL | Types clés                        |
| --------------------- | ------------- | ---------- | --------------------------------- |
| `agent_log`           | 500           | 500        | `id bigserial` (séquence 161 308) |
| `company_aliases`     | 682           | 682        | `alias_id text`                   |
| `data_loads`          | 680           | 680        | `page/total bigint`               |
| `data_loads_archive`  | 2 253         | 2 253      | `__rowid bigint PRIMARY KEY`      |
| `harvest_tasks`       | 7 858         | 7 858      | —                                 |
| `register_probes`     | 67            | 67         | `country text`                    |
| `source_coverage`     | 28            | 28         | `source text`                     |

12 068 lignes, **0 écart**, 0 doublon (`count(*) - count(distinct clé) = 0`),
second passage : **0 ligne insérée**, code 0.

`companies` (59 454 896 lignes, 63 Go) n'a pas été copié ici : la source plus le
tas PostgreSQL et son WAL dépassent les 88 Go libres du poste, pour plusieurs
heures de copie. La commande est la même sur une instance distante :

```bash
DATABASE_URL=postgres://user:pass@host:5432/sextant \
  npm run db:migrate -- --from D:/sextant-db/business.sqlite --only companies
```

Une fois la copie vérifiée, le hub lit la base distante sans changer de code :
il sait déjà interroger PostgreSQL et MySQL (`connections.json`). C’est le seul
chemin qui supprime réellement l’écriture locale — le verrou, lui, la sérialise
sans la déplacer.
