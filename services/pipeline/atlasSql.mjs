/**
 * Matérialisation SQLite de l'atlas CKAN (données non temps réel).
 *
 * Le catalogue, l'API et le MCP lisent l'atlas mesuré ; ce module copie une
 * fois les couches et leurs points dans une base SQLite locale pour que le
 * tracé lise des lignes indexées au lieu de rejouer des appels par lots.
 * L'ingestion est atomique : une couche en échec annule tout le lot.
 *
 * Base par défaut : `.gev/pipeline/atlas.sqlite` (GEV_ATLAS_DB pour changer).
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { ATLAS_LAYERS, loadAtlasSnapshot } from './atlas.mjs';
import { bboxOf } from '../shared/bbox.js';

export const ATLAS_SQL_SCHEMA = 'atlas-sqlite/1';
export const ATLAS_SQL_DEFAULT_FILE =
  process.env.GEV_ATLAS_DB || '.gev/pipeline/atlas.sqlite';
export const ATLAS_SQL_MAX_LIMIT = 50_000;

export function atlasSqlFile(file = ATLAS_SQL_DEFAULT_FILE) {
  return path.resolve(file);
}

/** La même boîte qu'`insideBbox`, en clause SQL : lecture et antiméridien partagés. */
function insideBboxSql(bbox) {
  const box = bboxOf(bbox);
  if (!box) return null;
  const [west, south, east, north] = box;
  const lat = 'lat BETWEEN ? AND ?';
  const lon = west <= east ? 'lon BETWEEN ? AND ?' : '(lon >= ? OR lon <= ?)';
  return { sql: `${lat} AND ${lon}`, values: [south, north, west, east] };
}

function parseList(value) {
  if (!value) return null;
  const list = String(value)
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  return list.length ? list : null;
}

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS atlas_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS atlas_layers (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      country TEXT,
      country_label TEXT,
      theme TEXT,
      area TEXT,
      points INTEGER NOT NULL,
      fetched_at TEXT,
      ingested_at TEXT NOT NULL,
      metadata TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS atlas_points (
      layer_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      lat REAL NOT NULL,
      lon REAL NOT NULL,
      country TEXT,
      theme TEXT,
      category TEXT,
      json TEXT NOT NULL,
      PRIMARY KEY (layer_id, seq)
    );
    CREATE INDEX IF NOT EXISTS atlas_points_layer
      ON atlas_points(layer_id);
    CREATE INDEX IF NOT EXISTS atlas_points_country
      ON atlas_points(country);
    CREATE INDEX IF NOT EXISTS atlas_points_theme
      ON atlas_points(theme);
    CREATE INDEX IF NOT EXISTS atlas_points_category
      ON atlas_points(category);
    CREATE INDEX IF NOT EXISTS atlas_points_bbox
      ON atlas_points(lat, lon);
  `);
}

/**
 * Écrit toutes les couches de l'atlas dans SQLite.
 *
 * @param {object} options
 * @param {string} [options.file] Base cible.
 * @param {Function} [options.loadSnapshot] Injecté par les tests.
 * @param {Array} [options.layers] Registre à matérialiser.
 * @param {string} [options.now] Horodatage ISO.
 * @param {(name:string,value:string)=>void} [options.onProgress]
 */
export async function ingestAtlasToSql({
  file = ATLAS_SQL_DEFAULT_FILE,
  loadSnapshot = loadAtlasSnapshot,
  layers = ATLAS_LAYERS,
  now = new Date().toISOString(),
  onProgress = null,
} = {}) {
  const target = atlasSqlFile(file);
  const existed = fs.existsSync(target);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const db = new DatabaseSync(target);
  let points = 0;
  let failed = false;
  try {
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA synchronous = NORMAL');
    ensureSchema(db);
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec('DELETE FROM atlas_points');
      db.exec('DELETE FROM atlas_layers');
      const insertLayer = db.prepare(`
        INSERT INTO atlas_layers (
          id, label, country, country_label, theme, area, points,
          fetched_at, ingested_at, metadata
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insertPoint = db.prepare(`
        INSERT INTO atlas_points (
          layer_id, seq, lat, lon, country, theme, category, json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const layer of layers) {
        const snapshot = await loadSnapshot(layer.id);
        if (!snapshot || !(Number(snapshot.count) > 0))
          throw new Error(
            `couche vide ou illisible : ${layer.id} (${snapshot?.count ?? 0})`,
          );
        // Une couche volumineuse (la BAN) vit dans son magasin : elle est
        // inscrite ici avec son compte, mais ses points ne sont pas recopiés
        // — son service les sert par fenêtre, page ou maille.
        const external = snapshot.external === true;
        const rows = Array.isArray(snapshot.points) ? snapshot.points : [];
        if (!external && rows.length !== Number(snapshot.count))
          throw new Error(
            `couche incohérente : ${layer.id} (${rows.length} lignes pour ${snapshot.count} points)`,
          );
        insertLayer.run(
          layer.id,
          layer.label,
          layer.country || null,
          snapshot.countryLabel || null,
          layer.theme || null,
          layer.area || null,
          Number(snapshot.count),
          snapshot.generatedAt || null,
          now,
          JSON.stringify({
            id: layer.id,
            label: layer.label,
            icon: layer.icon || null,
            color: layer.color || null,
            country: layer.country || null,
            countryLabel: snapshot.countryLabel || null,
            theme: layer.theme || null,
            area: layer.area || null,
            source: layer.dataset || null,
            datasetUrl: layer.datasetUrl || null,
            resourceUrl: layer.resourceUrl || null,
            licence: layer.licence || null,
            portal: layer.portal || null,
            note: layer.note || null,
            points: Number(snapshot.count),
            stored: Number(snapshot.stored ?? rows.length),
            truncated: snapshot.truncated === true,
            fetchedAt: snapshot.generatedAt || null,
          }),
        );
        if (external) {
          points += Number(snapshot.stored) || 0;
          onProgress?.(layer.id, Number(snapshot.stored) || 0);
          continue;
        }
        rows.forEach((point, index) => {
          insertPoint.run(
            layer.id,
            index + 1,
            Number(point.lat),
            Number(point.lon),
            point.country || null,
            point.theme || null,
            point.category || null,
            JSON.stringify(point),
          );
        });
        points += rows.length;
        onProgress?.(layer.id, rows.length);
      }
      db.prepare(
        `INSERT INTO atlas_meta (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      ).run(
        'manifest',
        JSON.stringify({
          schema: ATLAS_SQL_SCHEMA,
          generatedAt: now,
          layers: layers.length,
          points,
        }),
      );
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  } catch (error) {
    failed = true;
    throw error;
  } finally {
    db.close();
    // Une intégration refusée ne doit pas laisser une base vide qui ferait
    // croire à une matérialisation réussie.
    if (failed && !existed) {
      for (const suffix of ['', '-wal', '-shm'])
        fs.rmSync(`${target}${suffix}`, { force: true });
    }
  }
  return {
    ok: true,
    schema: ATLAS_SQL_SCHEMA,
    file: target,
    generatedAt: now,
    layers: layers.length,
    points,
    bytes: fs.statSync(target).size,
  };
}

/** État de la base, sans jamais la créer. */
export function atlasSqlStatus({ file = ATLAS_SQL_DEFAULT_FILE } = {}) {
  const target = atlasSqlFile(file);
  if (!fs.existsSync(target))
    return {
      ok: true,
      exists: false,
      schema: ATLAS_SQL_SCHEMA,
      file: target,
      layers: 0,
      points: 0,
      generatedAt: null,
    };
  const db = new DatabaseSync(target, { readOnly: true });
  try {
    const manifest = db
      .prepare(`SELECT value FROM atlas_meta WHERE key = 'manifest'`)
      .get();
    const counts = db
      .prepare(
        `SELECT COUNT(*) AS layers, COALESCE(SUM(points), 0) AS points
         FROM atlas_layers`,
      )
      .get();
    return {
      ok: true,
      exists: true,
      schema: ATLAS_SQL_SCHEMA,
      file: target,
      layers: Number(counts?.layers) || 0,
      points: Number(counts?.points) || 0,
      generatedAt: manifest ? JSON.parse(manifest.value).generatedAt : null,
      bytes: fs.statSync(target).size,
    };
  } finally {
    db.close();
  }
}

/** Une couche matérialisée, ou null si la base/ligne n'existe pas. */
export function atlasSqlLayer(
  layerId,
  { file = ATLAS_SQL_DEFAULT_FILE } = {},
) {
  const target = atlasSqlFile(file);
  if (!layerId || !fs.existsSync(target)) return null;
  const db = new DatabaseSync(target, { readOnly: true });
  try {
    const row = db
      .prepare(
        `SELECT id, label, country, country_label, theme, area, points,
                fetched_at, ingested_at, metadata
         FROM atlas_layers WHERE id = ?`,
      )
      .get(String(layerId));
    if (!row) return null;
    return {
      id: row.id,
      label: row.label,
      country: row.country,
      countryLabel: row.country_label,
      theme: row.theme,
      area: row.area,
      points: Number(row.points),
      fetchedAt: row.fetched_at,
      ingestedAt: row.ingested_at,
      metadata: JSON.parse(row.metadata),
    };
  } finally {
    db.close();
  }
}

/**
 * Lit des points depuis SQLite. `null` si la base manque, pour que l'appelant
 * retombe sur le snapshot JSON plutôt que de servir une couche incomplète.
 */
export function queryAtlasSql({
  layerId,
  file = ATLAS_SQL_DEFAULT_FILE,
  country = null,
  theme = null,
  category = null,
  bbox = null,
  limit = 5000,
  offset = 0,
} = {}) {
  const target = atlasSqlFile(file);
  if (!layerId || !fs.existsSync(target)) return null;
  const db = new DatabaseSync(target, { readOnly: true });
  try {
    const layer = db
      .prepare(`SELECT id, points FROM atlas_layers WHERE id = ?`)
      .get(String(layerId));
    if (!layer) return null;
    const clauses = ['layer_id = ?'];
    const values = [String(layerId)];
    const countries = parseList(country);
    if (countries) {
      clauses.push(
        `country IN (${countries.map(() => '?').join(', ')})`,
      );
      values.push(...countries.map((value) => value.toUpperCase()));
    }
    const themes = parseList(theme);
    if (themes) {
      clauses.push(`theme IN (${themes.map(() => '?').join(', ')})`);
      values.push(...themes);
    }
    const categories = parseList(category);
    if (categories) {
      clauses.push(`category IN (${categories.map(() => '?').join(', ')})`);
      values.push(...categories);
    }
    const box = insideBboxSql(bbox);
    if (box) {
      clauses.push(box.sql);
      values.push(...box.values);
    }
    const cap = Math.max(
      1,
      Math.min(Number(limit) || 5000, ATLAS_SQL_MAX_LIMIT),
    );
    const start = Math.max(0, Number(offset) || 0);
    const rows = db
      .prepare(
        `SELECT json FROM atlas_points
         WHERE ${clauses.join(' AND ')}
         ORDER BY seq
         LIMIT ? OFFSET ?`,
      )
      .all(...values, cap, start);
    return {
      layerId: String(layerId),
      total: Number(layer.points),
      plotted: rows.length,
      offset: start,
      limit: cap,
      points: rows.map((row) => JSON.parse(row.json)),
    };
  } finally {
    db.close();
  }
}
