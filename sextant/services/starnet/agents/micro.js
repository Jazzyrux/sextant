import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

/**
 * Level 2: account-scoped micro agents.
 *
 * The platform agents (level 1) own the mother book: they harvest, enrich and
 * count for everyone. A micro agent never writes to that book. It reads the
 * global records through an injected read-only store, keeps its brief, ranking
 * and follow-up state in its own database, and every query is scoped by
 * `account`. One account cannot list, run, delete or update another account's
 * agent, even if it guesses an id.
 */

const STATUSES = new Set(['active', 'paused']);
const FINDING_STATUSES = new Set([
  'new',
  'contacted',
  'qualified',
  'won',
  'dismissed',
]);

export const MICRO_AGENT_LIMITS = Object.freeze({
  demo: 1,
  solo: 3,
  business: 10,
  scale: 30,
  owner: null,
  enterprise: null,
});

const SCHEMA = `
CREATE TABLE IF NOT EXISTS micro_agents (
  id              TEXT PRIMARY KEY,
  account         TEXT NOT NULL,
  name            TEXT NOT NULL,
  brief           TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'active',
  interval_minutes INTEGER NOT NULL DEFAULT 60,
  last_run_at     INTEGER,
  next_run_at     INTEGER NOT NULL DEFAULT 0,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS micro_agents_account ON micro_agents (account, created_at);
CREATE INDEX IF NOT EXISTS micro_agents_due ON micro_agents (status, next_run_at);

CREATE TABLE IF NOT EXISTS micro_findings (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_id    TEXT NOT NULL,
  account     TEXT NOT NULL,
  company_id  TEXT NOT NULL,
  name        TEXT NOT NULL,
  sector      TEXT,
  city        TEXT,
  country     TEXT,
  website     TEXT,
  phone       TEXT,
  email       TEXT,
  employees   INTEGER,
  score       INTEGER NOT NULL,
  reason      TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'new',
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  UNIQUE (agent_id, company_id)
);
CREATE INDEX IF NOT EXISTS micro_findings_account ON micro_findings (account, created_at);
CREATE INDEX IF NOT EXISTS micro_findings_agent ON micro_findings (agent_id, score DESC);

CREATE TABLE IF NOT EXISTS micro_runs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_id    TEXT NOT NULL,
  account     TEXT NOT NULL,
  at          INTEGER NOT NULL,
  scanned     INTEGER NOT NULL DEFAULT 0,
  matched     INTEGER NOT NULL DEFAULT 0,
  created     INTEGER NOT NULL DEFAULT 0,
  error       TEXT
);
CREATE INDEX IF NOT EXISTS micro_runs_account ON micro_runs (account, at DESC);
`;

const nowDefault = () => Date.now();
const text = (value, max = 400) => {
  if (value === null || value === undefined) return null;
  const cleaned = String(value).trim();
  return cleaned ? cleaned.slice(0, max) : null;
};
const integer = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed) : null;
};
const bool = (value) => value === true || value === 'true' || value === 1;

/** A key that is stable inside one account, never a user-supplied SQL fragment. */
export function microAgentId() {
  return `micro-${crypto.randomUUID()}`;
}

/**
 * The brief is deliberately small: a user agent is a watch, not a second
 * harvester. At least one targeting criterion is required so “all companies”
 * cannot be turned into an accidental full-book export.
 */
export function normalizeBrief(input = {}) {
  const sector = text(input.sector, 40);
  const country = text(input.country, 3)?.toUpperCase() || null;
  const city = text(input.city, 120);
  const query = text(input.query, 200);
  const minEmployees = integer(input.minEmployees);
  const maxEmployees = integer(input.maxEmployees);
  const requireContact = bool(input.requireContact);
  const requireWebsite = bool(input.requireWebsite);
  const limit = Math.max(1, Math.min(integer(input.limit) ?? 40, 100));
  if (
    !sector &&
    !country &&
    !city &&
    !query &&
    minEmployees === null &&
    maxEmployees === null &&
    !requireContact &&
    !requireWebsite
  ) {
    throw Object.assign(
      new Error(
        'Un agent micro doit avoir au moins un critère : secteur, pays, ville, mot-clé, effectif ou contact.',
      ),
      { code: 'BAD_BRIEF', status: 400 },
    );
  }
  if (
    minEmployees !== null &&
    maxEmployees !== null &&
    minEmployees > maxEmployees
  )
    throw Object.assign(
      new Error('Le minimum d’effectif dépasse le maximum.'),
      { code: 'BAD_BRIEF', status: 400 },
    );
  return {
    sector,
    country,
    city,
    query,
    minEmployees,
    maxEmployees,
    requireContact,
    requireWebsite,
    limit,
  };
}

/** Human-readable scope, shared by the API and the panel. */
export function describeBrief(brief) {
  const parts = [];
  if (brief.sector) parts.push(`secteur ${brief.sector}`);
  if (brief.city) parts.push(`ville ${brief.city}`);
  if (brief.country) parts.push(`pays ${brief.country}`);
  if (brief.query) parts.push(`« ${brief.query} »`);
  if (brief.minEmployees !== null)
    parts.push(`≥ ${brief.minEmployees} salariés`);
  if (brief.maxEmployees !== null)
    parts.push(`≤ ${brief.maxEmployees} salariés`);
  if (brief.requireContact) parts.push('contact publié');
  if (brief.requireWebsite) parts.push('site web');
  return parts.join(' · ') || 'aucun critère';
}

/**
 * Rank a real row against the brief. The score is a product ranking, not a
 * probability and not a revenue estimate: every point is tied to an observable
 * field, and the reason names the fields that earned it.
 */
export function scoreRow(brief, row) {
  let score = 25;
  const reasons = [];
  if (brief.sector && row.sector === brief.sector) {
    score += 25;
    reasons.push('secteur exact');
  }
  if (brief.city && row.city) {
    const wanted = brief.city.toLowerCase();
    if (String(row.city).toLowerCase().includes(wanted)) {
      score += 15;
      reasons.push('ville');
    }
  }
  if (brief.country && row.country === brief.country) {
    score += 8;
    reasons.push('pays');
  }
  if (row.phone || row.email) {
    score += 10;
    reasons.push(row.phone && row.email ? 'téléphone + e-mail' : 'contact');
  }
  if (row.website) {
    score += 5;
    reasons.push('site web');
  }
  if (brief.minEmployees !== null && Number.isFinite(row.employees)) {
    if (row.employees >= brief.minEmployees) {
      score += 5;
      reasons.push('effectif');
    }
  }
  if (brief.query) {
    const needle = brief.query.toLowerCase();
    const haystack = [row.name, row.description, row.industry, row.products]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    if (haystack.includes(needle)) {
      score += 10;
      reasons.push('mot-clé');
    }
  }
  return {
    score: Math.max(0, Math.min(99, score)),
    reason: reasons.length ? reasons.join(' · ') : 'correspond au filtre',
  };
}

function matchesBrief(brief, row) {
  if (brief.minEmployees !== null) {
    if (!Number.isFinite(row.employees) || row.employees < brief.minEmployees)
      return false;
  }
  if (brief.maxEmployees !== null) {
    if (!Number.isFinite(row.employees) || row.employees > brief.maxEmployees)
      return false;
  }
  if (brief.requireContact && !row.phone && !row.email) return false;
  if (brief.requireWebsite && !row.website) return false;
  return true;
}

function decodeAgent(row) {
  return {
    id: row.id,
    account: row.account,
    name: row.name,
    brief: JSON.parse(row.brief),
    status: row.status,
    intervalMinutes: row.interval_minutes,
    lastRunAt: row.last_run_at,
    nextRunAt: row.next_run_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function decodeFinding(row) {
  return {
    id: row.id,
    agentId: row.agent_id,
    companyId: row.company_id,
    name: row.name,
    sector: row.sector,
    city: row.city,
    country: row.country,
    website: row.website,
    phone: row.phone,
    email: row.email,
    employees: row.employees,
    score: row.score,
    reason: row.reason,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * @param {{file?: string}} [options] defaults to GEV_MICRO_DB, then
 *   `.gev/micro-agents.sqlite`.
 */
export function openMicroStore({ file } = {}) {
  const requested =
    file || process.env.GEV_MICRO_DB || '.gev/micro-agents.sqlite';
  const path = requested === ':memory:' ? requested : resolve(requested);
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA busy_timeout = 4000');
  db.exec(SCHEMA);

  const insertAgent = db.prepare(`
    INSERT INTO micro_agents
      (id, account, name, brief, status, interval_minutes, next_run_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'active', ?, 0, ?, ?)
  `);
  const byAccount = db.prepare(
    'SELECT * FROM micro_agents WHERE account = ? ORDER BY created_at ASC',
  );
  const byId = db.prepare(
    'SELECT * FROM micro_agents WHERE account = ? AND id = ?',
  );
  const due = db.prepare(
    "SELECT * FROM micro_agents WHERE status = 'active' AND next_run_at <= ? ORDER BY next_run_at ASC LIMIT ?",
  );
  const updateAgentStatement = db.prepare(`
    UPDATE micro_agents SET name = COALESCE(?, name), brief = COALESCE(?, brief),
      interval_minutes = COALESCE(?, interval_minutes), status = COALESCE(?, status),
      next_run_at = COALESCE(?, next_run_at), updated_at = ?
    WHERE account = ? AND id = ?
  `);
  const deleteAgentStatement = db.prepare(
    'DELETE FROM micro_agents WHERE account = ? AND id = ?',
  );
  const deleteFindingsStatement = db.prepare(
    'DELETE FROM micro_findings WHERE account = ? AND agent_id = ?',
  );
  const deleteRunsStatement = db.prepare(
    'DELETE FROM micro_runs WHERE account = ? AND agent_id = ?',
  );
  const insertFinding = db.prepare(`
    INSERT INTO micro_findings
      (agent_id, account, company_id, name, sector, city, country, website, phone, email,
       employees, score, reason, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?)
    ON CONFLICT (agent_id, company_id) DO UPDATE SET
      name = excluded.name, sector = excluded.sector, city = excluded.city,
      country = excluded.country, website = excluded.website, phone = excluded.phone,
      email = excluded.email, employees = excluded.employees, score = excluded.score,
      reason = excluded.reason, updated_at = excluded.updated_at
  `);
  const hasFinding = db.prepare(
    'SELECT 1 AS found FROM micro_findings WHERE agent_id = ? AND company_id = ?',
  );
  const findingsFor = db.prepare(`
    SELECT * FROM micro_findings WHERE account = ? AND agent_id = ?
    ORDER BY score DESC, created_at DESC LIMIT ?
  `);
  const findingsRecent = db.prepare(`
    SELECT * FROM micro_findings WHERE account = ?
    ORDER BY created_at DESC, score DESC LIMIT ?
  `);
  const findingById = db.prepare(
    'SELECT * FROM micro_findings WHERE account = ? AND id = ?',
  );
  const updateFindingStatus = db.prepare(
    'UPDATE micro_findings SET status = ?, updated_at = ? WHERE account = ? AND id = ?',
  );
  const insertRun = db.prepare(`
    INSERT INTO micro_runs (agent_id, account, at, scanned, matched, created, error)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const runsFor = db.prepare(
    'SELECT * FROM micro_runs WHERE account = ? ORDER BY at DESC LIMIT ?',
  );
  const countAgents = db.prepare(
    'SELECT COUNT(*) AS total FROM micro_agents WHERE account = ?',
  );
  const countFindings = db.prepare(
    'SELECT status, COUNT(*) AS total FROM micro_findings WHERE account = ? GROUP BY status',
  );

  return {
    path,
    close() {
      db.close();
    },
    createAgent(account, { name, brief, intervalMinutes, at = nowDefault() }) {
      const id = microAgentId();
      const normalized = normalizeBrief(brief);
      const interval = Math.max(
        15,
        Math.min(Number(intervalMinutes) || 60, 1440),
      );
      insertAgent.run(
        id,
        account,
        text(name, 120) || `Agent ${describeBrief(normalized)}`,
        JSON.stringify(normalized),
        interval,
        at,
        at,
      );
      return decodeAgent(byId.get(account, id));
    },
    listAgents(account) {
      return byAccount.all(account).map(decodeAgent);
    },
    getAgent(account, id) {
      const row = byId.get(account, id);
      return row ? decodeAgent(row) : null;
    },
    dueAgents(at = nowDefault(), limit = 20) {
      return due
        .all(at, Math.max(1, Math.min(Number(limit) || 20, 100)))
        .map(decodeAgent);
    },
    updateAgent(account, id, { name, brief, status, intervalMinutes, at }) {
      const current = byId.get(account, id);
      if (!current) return null;
      if (status && !STATUSES.has(status))
        throw Object.assign(new Error('Statut d’agent invalide.'), {
          code: 'BAD_STATUS',
          status: 400,
        });
      const nextBrief = brief ? normalizeBrief(brief) : null;
      const interval =
        intervalMinutes === undefined
          ? null
          : Math.max(15, Math.min(Number(intervalMinutes) || 60, 1440));
      updateAgentStatement.run(
        name ? text(name, 120) : null,
        nextBrief ? JSON.stringify(nextBrief) : null,
        interval,
        status || null,
        status === 'active' ? 0 : null,
        at || nowDefault(),
        account,
        id,
      );
      return decodeAgent(byId.get(account, id));
    },
    deleteAgent(account, id) {
      db.exec('BEGIN');
      try {
        deleteFindingsStatement.run(account, id);
        deleteRunsStatement.run(account, id);
        const result = deleteAgentStatement.run(account, id);
        db.exec('COMMIT');
        return (result.changes || 0) > 0;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    agentCount(account) {
      return countAgents.get(account)?.total || 0;
    },
    upsertFinding(agent, row) {
      const at = nowDefault();
      const created = !hasFinding.get(agent.id, row.id);
      const ranked = scoreRow(agent.brief, row);
      insertFinding.run(
        agent.id,
        agent.account,
        row.id,
        row.name,
        row.sector || null,
        row.city || null,
        row.country || null,
        row.website || null,
        row.phone || null,
        row.email || null,
        Number.isFinite(row.employees) ? row.employees : null,
        ranked.score,
        ranked.reason,
        at,
        at,
      );
      return created;
    },
    findings(account, agentId = null, limit = 50) {
      const size = Math.max(1, Math.min(Number(limit) || 50, 100));
      const rows = agentId
        ? findingsFor.all(account, agentId, size)
        : findingsRecent.all(account, size);
      return rows.map(decodeFinding);
    },
    finding(account, id) {
      const row = findingById.get(account, id);
      return row ? decodeFinding(row) : null;
    },
    setFindingStatus(account, id, status) {
      if (!FINDING_STATUSES.has(status))
        throw Object.assign(new Error('Statut de piste invalide.'), {
          code: 'BAD_STATUS',
          status: 400,
        });
      const result = updateFindingStatus.run(status, nowDefault(), account, id);
      return (result.changes || 0) > 0
        ? decodeFinding(findingById.get(account, id))
        : null;
    },
    recordRun(
      agent,
      {
        scanned = 0,
        matched = 0,
        created = 0,
        error = null,
        at = nowDefault(),
      },
    ) {
      insertRun.run(
        agent.id,
        agent.account,
        at,
        scanned,
        matched,
        created,
        error?.message ? String(error.message).slice(0, 600) : null,
      );
      const nextRunAt = at + agent.intervalMinutes * 60_000;
      db.prepare(
        'UPDATE micro_agents SET last_run_at = ?, next_run_at = ?, updated_at = ? WHERE id = ?',
      ).run(at, nextRunAt, at, agent.id);
    },
    runs(account, limit = 20) {
      return runsFor
        .all(account, Math.max(1, Math.min(Number(limit) || 20, 100)))
        .map((row) => ({
          id: row.id,
          agentId: row.agent_id,
          at: row.at,
          scanned: row.scanned,
          matched: row.matched,
          created: row.created,
          error: row.error,
        }));
    },
    findingCounts(account) {
      return Object.fromEntries(
        countFindings.all(account).map((row) => [row.status, row.total]),
      );
    },
  };
}

/**
 * @param {object} options
 * @param {object} options.globalStore read-only search source (the mother book)
 * @param {Function} [options.planId] current plan for this account
 * @param {string} [options.file] test store
 */
export function createMicroAgentManager({
  globalStore,
  planId = () => 'demo',
  file,
  now = nowDefault,
  intervalMs = 60_000,
} = {}) {
  if (!globalStore?.search)
    throw new TypeError('A micro agent manager needs a global store');
  const store = openMicroStore({ file });
  let timer = null;
  let running = false;

  function limitForCurrentPlan() {
    const plan = planId();
    return {
      plan,
      agents: MICRO_AGENT_LIMITS[plan] ?? MICRO_AGENT_LIMITS.demo,
    };
  }

  function create(account, input = {}) {
    if (!account) throw new Error('account is required');
    const limit = limitForCurrentPlan();
    if (limit.agents !== null && store.agentCount(account) >= limit.agents) {
      const error = new Error(
        `Votre plan ${limit.plan} autorise ${limit.agents} agent(s) micro. Passez au plan supérieur pour en ajouter.`,
      );
      error.code = 'AGENT_LIMIT';
      error.status = 402;
      error.limit = limit;
      throw error;
    }
    return store.createAgent(account, { ...input, at: now() });
  }

  function run(account, id) {
    const agent = store.getAgent(account, id);
    if (!agent) return null;
    let scanned = 0;
    let matched = 0;
    let created = 0;
    try {
      const rows = globalStore.search({
        q: agent.brief.query || '',
        sector: agent.brief.sector || null,
        country: agent.brief.country || null,
        city: agent.brief.city || null,
        limit: 500,
      });
      scanned = rows.length;
      const candidates = rows
        .filter((row) => matchesBrief(agent.brief, row))
        .map((row) => ({ row, ...scoreRow(agent.brief, row) }))
        .sort((left, right) => right.score - left.score)
        .slice(0, agent.brief.limit);
      matched = candidates.length;
      for (const candidate of candidates) {
        if (store.upsertFinding(agent, candidate.row)) created += 1;
      }
      store.recordRun(agent, {
        scanned,
        matched,
        created,
        at: now(),
      });
      return {
        agent,
        scanned,
        matched,
        created,
        findings: store.findings(account, agent.id, agent.brief.limit),
      };
    } catch (error) {
      store.recordRun(agent, {
        scanned,
        matched,
        created,
        error,
        at: now(),
      });
      throw error;
    }
  }

  async function runDue(at = now()) {
    const due = store.dueAgents(at, 20);
    const results = [];
    for (const agent of due) {
      try {
        results.push({ ok: true, ...run(agent.account, agent.id) });
      } catch (error) {
        results.push({ ok: false, agentId: agent.id, error: error.message });
      }
    }
    return results;
  }

  function start() {
    if (process.env.STARNET_LEGACY_LOOPS !== '1') return { running: false };
    if (timer) return statusFor('default');
    running = true;
    timer = setInterval(() => {
      void runDue().catch(() => {});
    }, intervalMs);
    timer.unref?.();
    void runDue().catch(() => {});
    return { running };
  }

  function stop() {
    running = false;
    if (timer) clearInterval(timer);
    timer = null;
  }

  function statusFor(account) {
    const limit = limitForCurrentPlan();
    const agents = store.listAgents(account);
    return {
      tier: 'account',
      scope: 'micro',
      account,
      running,
      intervalMs,
      plan: limit.plan,
      limits: { agents: limit.agents, findingsPerRun: 100 },
      agents,
      findings: store.findings(account, null, 50),
      counts: store.findingCounts(account),
      runs: store.runs(account, 20),
    };
  }

  return {
    store,
    create,
    run,
    runDue,
    start,
    stop,
    status: statusFor,
    list(account) {
      return store.listAgents(account);
    },
    update(account, id, patch) {
      return store.updateAgent(account, id, { ...patch, at: now() });
    },
    remove(account, id) {
      return store.deleteAgent(account, id);
    },
    findings(account, agentId, limit) {
      return store.findings(account, agentId, limit);
    },
    setFindingStatus(account, id, status) {
      return store.setFindingStatus(account, id, status);
    },
    close() {
      stop();
      store.close();
    },
  };
}

export { STATUSES as MICRO_AGENT_STATUSES, FINDING_STATUSES };
