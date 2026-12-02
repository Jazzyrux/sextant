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
| `companies`           | 59 454 896    | 59 454 896 | `id text` (clé du registre)       |

59 466 964 lignes, **0 écart**, 0 doublon (`count(*) - count(distinct clé) = 0`,
y compris sur `companies`), second passage : **0 ligne insérée**, code 0 — en
global comme avec `--only companies`.

`companies.id` est un `TEXT PRIMARY KEY` dans la source (identifiant du
registre, pas un compteur) : il reste `text`, sans séquence, donc sans risque de
collision à l'insertion applicative. La règle `bigserial` s'applique là où la
source a un `INTEGER PRIMARY KEY AUTOINCREMENT` (`agent_log`, séquence 161 308).

### La grosse table : 59 454 896 lignes sans saturer le disque

Une copie classique (heap journalisé + WAL) de `companies` ne tenait pas sur
les 88 Go libres du disque système. La stratégie retenue, toute en leviers
PostgreSQL :

1. **table cible UNLOGGED** (`--unlogged`) : les pages de données ne partent
   pas dans le WAL, seul le fork d'initialisation est journalisé ;
2. **`wal_level=minimal`** au démarrage du cluster (avec `max_wal_senders=0`,
   sinon PostgreSQL refuse de démarrer), `max_wal_size=8GB`,
   `maintenance_work_mem=1GB` ;
3. **tablespace sur le volume libre** (`--tablespace gros_volume`, ici
   `D:/sextant-pg/gros_volume` : 280 Go libres) pour que la table ne mange pas
   le disque du système ;
4. **aucun index pendant la copie** — la clé primaire est déclarée dans le
   `CREATE TABLE`, donc son index se construit une fois, à la fin, quand les
   lignes sont déjà en place ;
5. **`COPY … FROM STDIN`** (`--bulk`) au lieu d'un `INSERT` par lot : un seul
   passage, un flux CSV, pas de cache de statements côté client.

Le run réel, cluster inclus :

```bash
PGBIN="/c/Program Files/PostgreSQL/16/bin"
"$PGBIN/pg_ctl" -D .gev/pgdata -l .gev/pg.log -o "-p 55432 -c listen_addresses=127.0.0.1 -c wal_level=minimal -c max_wal_senders=0 -c max_wal_size=8GB -c maintenance_work_mem=1GB" start
mkdir -p /d/sextant-pg/gros_volume
"$PGBIN/psql" -h 127.0.0.1 -p 55432 -U postgres -d sextant_migrated -c "CREATE TABLESPACE gros_volume LOCATION 'D:/sextant-pg/gros_volume'"
DATABASE_URL=postgres://postgres@127.0.0.1:55432/sextant_migrated npm run db:migrate -- --from D:/sextant-db/business.sqlite --only companies --bulk --unlogged --tablespace gros_volume --reset
```

La source est ouverte en lecture seule : aucun octet n'est écrit dans
`D:/sextant-db/business.sqlite`.

Un second passage (sans `--reset`) ne recopie rien : une table cible qui porte
déjà exactement le compte de la source est reconnue complète (`déjà complète`,
0 ligne insérée), et `--force` permet de la recopier volontairement.

### Passer la table en durable (loggée)

UNLOGGED va vite mais n'est pas survécu à un crash. `ALTER TABLE companies SET
LOGGED` réécrit la table entière *et journalise la réécriture* : 52 Go de heap
plus ~50 Go de WAL, ce qui ne tient pas sur le disque système. La recopie est
bien plus économe : sous `wal_level=minimal`, une table **créée et remplie dans
la même transaction** n'écrit pas de WAL pour ses pages (optimisation PostgreSQL
des relations neuves). On jette donc l'UNLOGGED et on refait le même run sans
`--unlogged`, avec `--drop` :

```bash
DATABASE_URL=postgres://postgres@127.0.0.1:55432/sextant_migrated npm run db:migrate -- --from D:/sextant-db/business.sqlite --only companies --bulk --tablespace gros_volume --drop
```

Le résultat est une table loggée (`pg_class.relpersistence = 'p'`), complète et
vérifiée par les mêmes comptes ; `--drop` est aussi ce qui permet de changer de
persistance sans `ALTER TABLE`.

État final mesuré sur le serveur : `companies` **loggée**, 59 454 896 lignes,
52 Go, index `companies_pkey` présent, `count(*) − count(distinct id) = 0`, et
relance `--only companies` : « déjà complète », 0 ligne insérée, code 0. Le
WAL est resté sous contrôle (~5 Go au pic, recyclés), le disque système n'a
jamais manqué.

## Le hub lit PostgreSQL

Le carnet migré est déclaré comme connexion `kind: postgres` dans
`connections.json` (dossier `HUB_DATA_DIR`, ici `D:/sextant-hub`) :

```json
{ "id": "business-pg", "kind": "postgres", "urlEnv": "HUB_POSTGRES_URL",
  "entity": "companies", "sourceColumn": "source" }
```

L'URL vient de `url`, sinon de la variable nommée par `urlEnv`, sinon de
`HUB_POSTGRES_URL` — rien n'est codé en dur. La couche `business-points` a été
repointée de `business` (SQLite) vers `business-pg`, et plus aucun fichier du
hub ne cite `D:/sextant-db/business.sqlite`.

Relancer le cluster local et le hub :

```bash
npm run pg:local -- status        # ou init / start / stop
HUB_DATA_DIR=D:/sextant-hub HUB_POSTGRES_URL=postgres://postgres@127.0.0.1:55432/sextant_migrated npm run hub
```

Faits observés sur le hub en marche (`127.0.0.1:4310`) :

| Chemin | Résultat |
| --- | --- |
| `GET /api/v1/connections` | `business-pg` : `kind: postgres`, `live.ok = true` |
| `POST /api/v1/query` `SELECT COUNT(*) … FROM companies` | **59 454 896** |
| `POST /api/v1/query` ligne réelle (`country = ?`) | `annuaire:05082296400016 · EXPLOITATION AGRICOLE · FR` |
| `GET /api/v1/layers/business-points?limit=2` | `FeatureCollection`, lignes servies par PostgreSQL |
| `POST /api/v1/refresh {connection: business-pg}` | total **59 454 896** en 42 s (comptage côté serveur) |

Les comptes des 8 tables sont identiques à la source SQLite ouverte en lecture
seule (500 / 682 / 680 / 2 253 / 7 858 / 67 / 28 / 59 454 896).

Les couches `point`/monde passent aussi par PostgreSQL : `world-worker` lit la
table par pages ordonnées par clé (`postgresRowPages`, 50 000 lignes), et
`places-worker` fait faire les deux `GROUP BY` au serveur. Une couche déclarée
sur `business-pg` (par exemple `carnet-monde`) rend donc une `FeatureCollection`
dont les points urbains viennent de la mesure PostgreSQL (`places/business-pg.json`).

## Les écritures passent par PostgreSQL

Le chemin d'import (`scripts/ingest-register.mjs`, `scripts/directories.mjs` →
`bulkImport`) écrit désormais dans la base migrée dès que son URL est
configurée :

```bash
GEV_WRITE_DB_URL=postgres://postgres@127.0.0.1:55432/sextant_migrated \
  node scripts/ingest-register.mjs --input registre.jsonl.gz --limit 1000
```

`openWriteStore()` choisit PostgreSQL quand `GEV_WRITE_DB_URL`,
`HUB_POSTGRES_URL` ou `DATABASE_URL` est présent ; `GEV_WRITE_STORE=sqlite`
permet encore d'écrire une base de travail distincte. `openBusinessStore()` sur
le carnet par défaut refuse d'ouvrir le fichier SQLite tant que PostgreSQL est
configuré (`GEV_ALLOW_SQLITE_WRITES=1` pour une base de travail volontaire) :
plus de double écriture silencieuse.

Deux limites assumées : l'upsert PostgreSQL remplit les colonnes fournies et
remplace celles qui changent sur `id` (le rapprochement fin champ par champ, les
alias et le `name_key` restent dans le store SQLite) ; et les scripts de rapport
en lecture seule gardent leur défaut SQLite local, explicitement listé dans
`docs/DB-MIGRATION.md` plus bas.

Le verrou « un seul écrivain » suit la base : avec PostgreSQL, un
verrou consultatif (`pg_try_advisory_lock`) est pris pour la durée de l'import.
Un second import est refusé immédiatement (`ImportLockedError`) au lieu de
mélanger ses lots ; le verrou fichier SQLite reste utilisé quand la cible est un
SQLite local.

### Ce qui reste sur un fichier SQLite, et pourquoi

- **Scripts de rapport en lecture seule** (`business-coverage-report.mjs`,
  `census-watch.mjs`, `build-agent-training-corpus.mjs`) : leur défaut est un
  fichier SQLite local ; ils ne sont pas sur le chemin de l'application et ne
  créent donc aucune divergence. À repasser sur PostgreSQL quand leur tour
  viendra.
- **Scripts d'écriture historiques** (`promote-census.mjs`,
  `consolidate-business.mjs`, `rollback-merges.mjs`, `repair-source-loads.mjs`,
  `mcp.mjs`, `atlas.mjs`) : ils ouvrent le carnet SQLite pour le réécrire. Sous
  PostgreSQL, le garde d'`openBusinessStore()` les arrête explicitement (erreur
  claire) au lieu de les laisser écrire à côté : c'est la neutralisation
  demandée, en attendant leur portage sur `openWriteStore()`.
- **Migration** (`services/starnet/agents/dbMigrate.mjs`, `dbCopy.mjs`,
  `scripts/db-migrate.mjs`) : seule partie qui cite encore le fichier source,
  par construction.

Une fois la copie vérifiée, le hub lit la base distante sans changer de code :
il sait déjà interroger PostgreSQL et MySQL (`connections.json`). C’est le seul
chemin qui supprime réellement l’écriture locale — le verrou, lui, la sérialise
sans la déplacer.
