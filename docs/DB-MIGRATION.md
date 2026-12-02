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

Une fois la copie vérifiée, le hub lit la base distante sans changer de code :
il sait déjà interroger PostgreSQL et MySQL (`connections.json`). C’est le seul
chemin qui supprime réellement l’écriture locale — le verrou, lui, la sérialise
sans la déplacer.
