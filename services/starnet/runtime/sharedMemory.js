/**
 * Mémoire partagée du projet.
 *
 * C'est le seul point de couplage entre les fronts (produit, moteur, ATLAS) :
 * aucun front n'appelle un autre front, tous lisent et écrivent ici.
 *
 * Trois invariants, tenus par le code et non par une charte :
 *  1. un fait sans preuve est refusé — `source` est obligatoire (chemin ou URL) ;
 *  2. un fait corrigé n'est jamais effacé : il est remplacé (`superseded_by`),
 *     donc l'historique complet reste auditable ;
 *  3. deux agents qui écrivent la même chose ne créent pas de doublon.
 */
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const PROOF = /^(?:https?:\/\/|[\w@./-]+(?::\d+)?$)/;
const now = () => new Date().toISOString();

export const DEFAULT_MEMORY_PATH =
  process.env.STARNET_RUNTIME_MEMORY ?? resolve('.gev/starnet/memory.sqlite');

export class SharedMemory {
  constructor(path = DEFAULT_MEMORY_PATH) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.path = path;
    this.db = new DatabaseSync(path);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS agents (
        id TEXT PRIMARY KEY, role TEXT NOT NULL, at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS facts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        scope TEXT NOT NULL,
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        source TEXT NOT NULL,
        confidence REAL NOT NULL,
        agent TEXT NOT NULL,
        at TEXT NOT NULL,
        superseded_by INTEGER,
        retracted INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        at TEXT NOT NULL,
        kind TEXT NOT NULL,
        agent TEXT NOT NULL,
        payload TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS facts_lookup ON facts(scope, key, superseded_by);
    `);
  }

  registerAgent(id, role) {
    this.db
      .prepare('INSERT OR IGNORE INTO agents (id, role, at) VALUES (?, ?, ?)')
      .run(id, role, now());
  }

  remember({ scope, key, value, source, confidence = 0.6, agent }) {
    if (!agent) throw new Error('mémoire : agent requis');
    if (!source || !PROOF.test(source)) {
      throw new Error(`fait refusé : preuve manquante pour ${scope}/${key}`);
    }
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    const prev = this.active(scope, key);
    if (prev && prev.value === text && prev.source === source) {
      this.log('fact.deduped', agent, { scope, key, id: prev.id });
      return { status: 'deduped', id: prev.id, supersedes: null };
    }
    const inserted = this.db
      .prepare(
        'INSERT INTO facts (scope, key, value, source, confidence, agent, at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(scope, key, text, source, confidence, agent, now());
    const id = Number(inserted.lastInsertRowid);
    if (prev) this.db.prepare('UPDATE facts SET superseded_by = ? WHERE id = ?').run(id, prev.id);
    this.log(prev ? 'fact.superseded' : 'fact.created', agent, {
      scope,
      key,
      id,
      supersedes: prev?.id ?? null,
      source,
    });
    return { status: prev ? 'superseded' : 'created', id, supersedes: prev?.id ?? null };
  }

  active(scope, key) {
    return (
      this.db
        .prepare(
          'SELECT * FROM facts WHERE scope = ? AND key = ? AND superseded_by IS NULL AND retracted = 0 ORDER BY id DESC LIMIT 1',
        )
        .get(scope, key) ?? null
    );
  }

  history(scope, key) {
    return this.db
      .prepare(
        'SELECT id, value, source, confidence, agent, at, superseded_by, retracted FROM facts WHERE scope = ? AND key = ? ORDER BY id',
      )
      .all(scope, key);
  }

  list(scope) {
    return this.db
      .prepare(
        'SELECT * FROM facts WHERE scope = ? AND superseded_by IS NULL AND retracted = 0 ORDER BY key',
      )
      .all(scope);
  }

  retract(scope, key, agent, reason) {
    const row = this.active(scope, key);
    if (!row) return { status: 'absent' };
    this.db.prepare('UPDATE facts SET retracted = 1 WHERE id = ?').run(row.id);
    this.log('fact.retracted', agent, { scope, key, id: row.id, reason });
    return { status: 'retracted', id: row.id };
  }

  log(kind, agent, payload) {
    this.db
      .prepare('INSERT INTO events (at, kind, agent, payload) VALUES (?, ?, ?, ?)')
      .run(now(), kind, agent, JSON.stringify(payload));
  }

  events(limit = 20) {
    return this.db
      .prepare('SELECT at, kind, agent, payload FROM events ORDER BY id DESC LIMIT ?')
      .all(limit);
  }

  stats() {
    const facts = this.db.prepare('SELECT COUNT(*) AS n FROM facts').get().n;
    const active = this.db
      .prepare('SELECT COUNT(*) AS n FROM facts WHERE superseded_by IS NULL AND retracted = 0')
      .get().n;
    return { facts, active, superseded: facts - active };
  }

  close() {
    this.db.close();
  }
}
