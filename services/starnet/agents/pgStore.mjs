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
    statement_timeout: Math.max(1000, Number(env.GEV_WRITE_DB_TIMEOUT_MS) || 120_000),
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

    /** Read-only escape hatch for scripts that also query the book. */
    async query(sql, params = []) {
      const result = await pool.query(sql, params);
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
