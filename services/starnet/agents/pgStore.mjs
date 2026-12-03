/**
 * Écritures du carnet dans PostgreSQL.
 *
 * Le hub ne lit plus que `business-pg` : laisser les imports écrire dans
 * `D:/sextant-db/business.sqlite` créerait une divergence silencieuse. Ce store
 * expose la même surface que celui de SQLite pour le chemin d'import
 * (`startLoad`, `addLoad`, `failLoad`, `upsertMany`, `close`) et écrit dans la
 * base migrée.
 *
 * Deux limites assumées, documentées dans `docs/DB-MIGRATION.md` : le
 * rapprochement fin (classement des sources champ par champ, alias, nom
 * normalisé) reste dans le store SQLite ; ici l'upsert remplit les colonnes
 * fournies et remplace celles qui changent sur la clé `id`.
 */

import { createHash } from 'node:crypto';

const businessUrl = (env = process.env) =>
  String(env.GEV_WRITE_DB_URL || env.HUB_POSTGRES_URL || env.DATABASE_URL || '').trim() ||
  null;

export const postgresWriteUrl = businessUrl;

/**
 * Where the book is written: PostgreSQL as soon as its URL is configured, so
 * the default path is the migrated book and not the retired SQLite file.
 * `GEV_WRITE_STORE=sqlite` opts out explicitly (per-book work scripts).
 */
export function writeStoreKind(env = process.env) {
  const requested = String(env.GEV_WRITE_STORE || '').toLowerCase();
  if (requested === 'sqlite') return 'sqlite';
  return businessUrl(env) ? 'postgres' : 'sqlite';
}

const quote = (name) => {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(String(name || '')))
    throw new Error(`identifiant refusé : ${name}`);
  return `"${name}"`;
};

/** `?` placeholders of the hub/agents dialect become `$1…$n`. */
export const toPostgresSql = (sql, count) => {
  const source = String(sql);
  // A query written for PostgreSQL already ($1…) is passed through untouched.
  if (!source.includes('?')) return source;
  let index = 0;
  const text = source.replace(/\?/g, () => {
    index += 1;
    return `$${index}`;
  });
  if (count && index !== count)
    throw new Error(`requête avec ${index} paramètre(s) mais ${count} valeur(s)`);
  return text;
};

const safeParse = (value) => {
  if (value && typeof value === 'object') return value;
  try {
    return value ? JSON.parse(value) : null;
  } catch {
    return null;
  }
};

/** CamelCase record the agents read back, parsed from the snake_case row. */
export function decodeCompanyRow(row) {
  const out = { ...row };
  for (const [column, value] of Object.entries(row)) {
    const key = column.replace(/_([a-z0-9])/g, (_, letter) => letter.toUpperCase());
    if (key !== column) {
      out[key] = value;
      delete out[column];
    }
  }
  out.evidence = safeParse(row.evidence);
  out.fieldSources = safeParse(row.field_sources);
  return out;
}

const numberOrNull = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

/**
 * Open the PostgreSQL-backed business store.
 * The pool is created once per call; callers keep one store for a run.
 */
export async function openPostgresStore({ url = businessUrl(), env = process.env } = {}) {
  if (!url)
    throw new Error(
      'PostgreSQL non configuré : renseigne GEV_WRITE_DB_URL, HUB_POSTGRES_URL ou DATABASE_URL.',
    );
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({
    connectionString: url,
    max: Math.max(1, Number(env.GEV_WRITE_DB_POOL) || 4),
    // A mass classification is one UPDATE over the whole book: it is allowed to
    // run long rather than be cancelled half-way.
    statement_timeout: Math.max(1000, Number(env.GEV_WRITE_DB_TIMEOUT_MS) || 900_000),
  });
  pool.on('error', () => {});

  let columns = null;
  async function companyColumns() {
    if (columns) return columns;
    const result = await pool.query(
      "SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'companies'",
    );
    columns = new Map(result.rows.map((row) => [row.column_name, row.data_type]));
    return columns;
  }

  /** `postalCode` -> `postal_code`, the spelling the table uses. */
  const snake = (key) => String(key).replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
  const numeric = new Set(['bigint', 'integer', 'smallint', 'double precision', 'real', 'numeric']);
  /** One value the way its column accepts it (bigint, text, JSON-in-text). */
  const coerce = (value, type) => {
    if (value === undefined || value === null) return null;
    if (numeric.has(type)) {
      if (typeof value === 'boolean') return value ? 1 : 0;
      const number = Number(value);
      return Number.isFinite(number) ? number : null;
    }
    if (typeof value === 'object') return JSON.stringify(value);
    if (typeof value === 'boolean') return value ? '1' : '0';
    return value;
  };

  const store = {
    kind: 'postgres',
    url,
    // What the panels print where they used to print a file path.
    path: url.replace(/:[^:@/]+@/, ':***@'),
    async close() {
      await pool.end().catch(() => {});
    },

    /** One batch of companies: insert or replace the provided columns. */
    async upsertMany(companies) {
      const list = Array.from(companies || []);
      if (!list.length) return 0;
      const known = await companyColumns();
      let written = 0;
      const chunkSize = Math.max(1, Number(env.GEV_WRITE_BATCH) || 500);
      for (let start = 0; start < list.length; start += chunkSize) {
        const chunk = list.slice(start, start + chunkSize).map((company) => {
          const row = {};
          for (const [key, value] of Object.entries(company || {})) {
            if (value === undefined) continue;
            const name = known.has(key) ? key : snake(key);
            if (!known.has(name)) continue;
            row[name] = coerce(value, known.get(name));
          }
          if (!row.id) {
            const digest = createHash('sha256')
              .update(`${row.source || ''}|${row.name || ''}|${row.country || ''}`)
              .digest('hex');
            row.id = `${row.source || 'unknown'}:${digest.slice(0, 32)}`;
          }
          return row;
        });
        const keys = [...new Set(chunk.flatMap((row) => Object.keys(row)))];
        if (!keys.length) continue;
        const values = [];
        const tuples = chunk.map((row) => {
          const slots = keys.map((key) => {
            values.push(row[key] ?? null);
            return `$${values.length}`;
          });
          return `(${slots.join(', ')})`;
        });
        const updates = keys
          .filter((key) => key !== 'id')
          .map((key) => `${quote(key)} = EXCLUDED.${quote(key)}`)
          .join(', ');
        const sql =
          `INSERT INTO public.companies (${keys.map(quote).join(', ')}) VALUES ${tuples.join(', ')} ` +
          `ON CONFLICT ("id") DO ${updates ? `UPDATE SET ${updates}` : 'NOTHING'}`;
        const result = await pool.query(sql, values);
        written += Number(result.rowCount || 0);
      }
      return written;
    },

    async startLoad({
      id,
      source,
      label = null,
      scope = null,
      page = 0,
      pageSize = null,
      unit = null,
      total = null,
    }) {
      const now = Date.now();
      await pool.query(
        `INSERT INTO public.data_loads
           (id, source, label, scope, page, page_size, unit, total, extracted, written,
            status, started_at, updated_at, error)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,0,0,'running',$9,$9,NULL)
         ON CONFLICT (id) DO UPDATE SET
           source = EXCLUDED.source,
           label = COALESCE(EXCLUDED.label, data_loads.label),
           status = 'running',
           updated_at = EXCLUDED.updated_at,
           error = NULL`,
        [
          id,
          source,
          label,
          scope,
          Math.max(0, Number(page) || 0),
          numberOrNull(pageSize),
          unit || 'lignes',
          numberOrNull(total),
          now,
        ],
      );
    },

    async addLoad(
      id,
      {
        extracted = 0,
        written = 0,
        page = null,
        pageSize = null,
        total = null,
        status = null,
        error = null,
        unit = null,
      } = {},
    ) {
      const now = Date.now();
      const rows = await pool.query(
        'SELECT extracted, written, page, page_size FROM public.data_loads WHERE id = $1',
        [id],
      );
      const row = rows.rows[0] || {
        extracted: 0,
        written: 0,
        page: 0,
        page_size: null,
      };
      const size = numberOrNull(pageSize) ?? numberOrNull(row.page_size);
      const read = Number(row.extracted || 0) + (Number(extracted) || 0);
      const nextPage = Math.max(
        Number(row.page || 0),
        numberOrNull(page) ?? 0,
        size > 0 ? Math.ceil(read / size) : 0,
      );
      await pool.query(
        `INSERT INTO public.data_loads
           (id, source, page, page_size, unit, total, extracted, written, status, started_at, updated_at, error)
         VALUES ($1,'unknown',$2,$3,$4,$5,$6,$7,$8,$9,$9,$10)
         ON CONFLICT (id) DO UPDATE SET
           page = EXCLUDED.page,
           page_size = COALESCE(EXCLUDED.page_size, data_loads.page_size),
           unit = COALESCE(EXCLUDED.unit, data_loads.unit),
           total = COALESCE(EXCLUDED.total, data_loads.total),
           extracted = EXCLUDED.extracted,
           written = EXCLUDED.written,
           status = EXCLUDED.status,
           updated_at = EXCLUDED.updated_at,
           error = EXCLUDED.error`,
        [
          id,
          nextPage,
          size,
          unit,
          numberOrNull(total),
          read,
          Number(row.written || 0) + (Number(written) || 0),
          status || 'running',
          now,
          error,
        ],
      );
    },

    async failLoad(id, reason) {
      await pool.query(
        `UPDATE public.data_loads SET status = 'blocked', error = $2, updated_at = $3 WHERE id = $1`,
        [id, String(reason || '').slice(0, 500), Date.now()],
      );
    },

    /** Latest import rows, same shape the SQLite store returns for a status display. */
    async loads(limit = 60) {
      const rows = await pool.query(
        `SELECT * FROM public.data_loads ORDER BY updated_at DESC LIMIT $1`,
        [Math.max(1, Math.min(Number(limit) || 60, 200))],
      );
      return rows.rows;
    },

    /**
     * The read-only search the level-2 micro agents share: the same ordering
     * the SQLite store uses, capped, so a panel query never walks the book.
     */
    async search({ limit = 500 } = {}) {
      const capped = Math.max(1, Math.min(Number(limit) || 500, 2000));
      const result = await pool.query(
        `SELECT * FROM public.companies
          ORDER BY ("lat" IS NOT NULL) DESC, "completeness" DESC, "revenue" DESC, "name" ASC
          LIMIT $1`,
        [capped],
      );
      return result.rows.map(decodeCompanyRow);
    },

    /** One company in the camelCase shape the agents read back. */
    async get(id) {
      const result = await pool.query('SELECT * FROM public.companies WHERE id = $1', [id]);
      return result.rows[0] ? decodeCompanyRow(result.rows[0]) : null;
    },

    /** Patch the provided fields of one company; unknown keys are ignored. */
    async update(id, patch = {}) {
      const known = await companyColumns();
      const entries = [];
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined) continue;
        const name = known.has(key) ? key : snake(key);
        if (!known.has(name) || name === 'id') continue;
        entries.push([name, coerce(value, known.get(name))]);
      }
      if (!entries.length) return 0;
      const values = entries.map(([, value]) => value);
      const assignments = entries
        .map(([name], index) => `${quote(name)} = $${index + 1}`)
        .join(', ');
      values.push(Date.now(), id);
      const result = await pool.query(
        `UPDATE public.companies SET ${assignments}, "updated_at" = $${values.length - 1} WHERE "id" = $${values.length}`,
        values,
      );
      return Number(result.rowCount || 0);
    },

    async count(where = '', params = []) {
      const text = String(where || '');
      if (text && !/^\s*WHERE\s/i.test(text))
        throw new Error(`count() attend un fragment WHERE, reçu : ${text.slice(0, 40)}`);
      const statement = toPostgresSql(text, params.length);
      const result = await pool.query(
        `SELECT COUNT(*) AS total FROM public.companies ${statement}`,
        params,
      );
      return Number(result.rows[0]?.total ?? 0);
    },

    /** Rows the enricher has still to complete, richest first. */
    async pending(limit = 5, country = null) {
      const capped = Math.max(1, Math.min(Number(limit) || 5, 200));
      const order =
        'ORDER BY ("website" IS NOT NULL) DESC, ("phone" IS NOT NULL OR "email" IS NOT NULL) DESC, "created_at" ASC';
      const result = country
        ? await pool.query(
            `SELECT * FROM public.companies WHERE "enrich_state" = 'pending' AND "country" = $1 ${order} LIMIT $2`,
            [String(country).toUpperCase(), capped],
          )
        : await pool.query(
            `SELECT * FROM public.companies WHERE "enrich_state" = 'pending' ${order} LIMIT $1`,
            [capped],
          );
      return result.rows.map(decodeCompany);
    },

    async settleLoad(id, status, error = null) {
      await pool.query(
        'UPDATE public.data_loads SET status = $2, error = $3, updated_at = $4 WHERE id = $1',
        [id, status, error, Date.now()],
      );
    },

    /** Apply one sector to every row of a source sharing an activity label. */
    async classifyIndustry(source, industry, sector) {
      const result = await pool.query(
        'UPDATE public.companies SET sector = $1, updated_at = $2 WHERE source = $3 AND industry = $4',
        [sector, Date.now(), source, industry],
      );
      return Number(result.rowCount || 0);
    },

    async taskStats() {
      const result = await pool.query(
        'SELECT status, COUNT(*)::bigint AS total FROM public.harvest_tasks GROUP BY status',
      );
      return result.rows.map((row) => ({ status: row.status, total: Number(row.total) }));
    },

    async seedTasks(tasks = []) {
      let added = 0;
      for (const task of tasks) {
        const result = await pool.query(
          `INSERT INTO public.harvest_tasks (id, source, label, params, status, priority, next_run_at, created_at)
           VALUES ($1,$2,$3,$4,'pending',$5,$6,$7) ON CONFLICT (id) DO NOTHING`,
          [
            task.id,
            task.source,
            task.label ?? null,
            JSON.stringify(task.params ?? {}),
            task.priority ?? 0,
            task.nextRunAt ?? 0,
            Date.now(),
          ],
        );
        added += Number(result.rowCount || 0);
      }
      return added;
    },

    async dueTasks(limit = 1, country = null) {
      const capped = Math.max(1, Math.min(Number(limit) || 1, 200));
      const now = Date.now();
      const result = country
        ? await pool.query(
            `SELECT * FROM public.harvest_tasks
              WHERE status = 'pending' AND next_run_at <= $1
                AND (params::jsonb ->> 'country') = $2
              ORDER BY priority DESC, next_run_at ASC LIMIT $3`,
            [now, String(country).toUpperCase(), capped],
          )
        : await pool.query(
            `SELECT * FROM public.harvest_tasks
              WHERE status = 'pending' AND next_run_at <= $1
              ORDER BY priority DESC, next_run_at ASC LIMIT $2`,
            [now, capped],
          );
      return result.rows.map((row) => ({ ...row, params: safeParse(row.params) }));
    },

    async finishTask(
      id,
      { status = 'pending', nextRunAt = Date.now() + 86_400_000, error = null, found = null } = {},
    ) {
      await pool.query(
        `UPDATE public.harvest_tasks
            SET status = $1, last_run_at = $2, next_run_at = $3, last_error = $4,
                found = COALESCE($5, found)
          WHERE id = $6`,
        [status, Date.now(), nextRunAt, error, found, id],
      );
    },

    /** A journal line is never worth stopping the process for. */
    async log(agent, level, message) {
      try {
        await pool.query(
          'INSERT INTO public.agent_log (agent, level, message, at) VALUES ($1,$2,$3,$4)',
          [agent, level, String(message).slice(0, 1000), Date.now()],
        );
        await pool.query(
          'DELETE FROM public.agent_log WHERE id <= (SELECT MAX(id) - 500 FROM public.agent_log)',
        );
        return true;
      } catch {
        return false;
      }
    },

    async logs(limit = 40) {
      const result = await pool.query(
        'SELECT agent, level, message, at FROM public.agent_log ORDER BY id DESC LIMIT $1',
        [Math.max(1, Math.min(Number(limit) || 40, 200))],
      );
      return result.rows;
    },

    async deferSource(source, nextRunAt) {
      const result = await pool.query(
        "UPDATE public.harvest_tasks SET next_run_at = $1 WHERE source = $2 AND status = 'pending'",
        [nextRunAt, source],
      );
      return Number(result.rowCount || 0);
    },

    /** Read-only escape hatch for scripts that also query the book. */
    async query(sql, params = []) {
      const result = await pool.query(toPostgresSql(String(sql), params?.length), params);
      return result.rows;
    },
  };

  return store;
}

/**
 * The store the import path must use: PostgreSQL when it is the configured
 * target, SQLite otherwise. Callers `await` the result, which is harmless for
 * the SQLite store.
 */
export async function openWriteStore({ file, env = process.env } = {}) {
  if (writeStoreKind(env) === 'postgres') return openPostgresStore({ env });
  const { openBusinessStore } = await import('./store.js');
  return openBusinessStore({ file });
}
