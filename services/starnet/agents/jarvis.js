/**
 * JARVIS — the extra hands.
 *
 * A faction's eight roles are the standing crew. When one of them ends a pass
 * with a situation it could not clear (a source that answers nothing, a
 * register that times out, a file that has no coordinates), JARVIS decides
 * whether to put more hands on it: an *éclaireur* that opens another
 * jurisdiction, a *débloqueur* that puts the acquisition queue back on the
 * country, a *petite main* that takes one more file, a *relais* that changes
 * channel. The crew keeps working; nobody is stopped mid-task.
 *
 * The rules this module enforces, because they are the point:
 *
 *   1. a helper is only created for a role that has *finished* its pass —
 *      `role.busy` refuses to plan anything on a role still at work;
 *   2. a helper is never interrupted: it runs one bounded call to completion,
 *      then records what it produced (or why it produced nothing);
 *   3. when a helper fails, it is not relaunched as is: JARVIS queues the next
 *      rung of the ladder, with a different method;
 *   4. the multiplier (one to three hands per role) is a function of the
 *      role's own failure streak, and the faction has a hard cap;
 *   5. no helper ever claims more than what it actually read: `done`, `noop`
 *      and `failed` are written as they happened.
 *
 * JARVIS does not use the word “bloqué”: a role has a *situation*, and the
 * ladder is how the faction gets around it. There is always another channel to
 * try, and the helper that tried says which one it took.
 */

export const JARVIS_VERSION = 1;
export const JARVIS_MAX_PER_ROLE = 3;
export const JARVIS_MAX_PER_FACTION = 12;
export const JARVIS_HELPERS_PER_PASS = 1;

/** The escalation ladder, cheapest first. Each rung is a different method. */
export const JARVIS_LADDER = Object.freeze([
  {
    kind: 'eclaireur',
    label: 'Éclaireur',
    mission: 'ouvrir une juridiction encore non lue du pays',
  },
  {
    kind: 'debloqueur',
    label: 'Débloqueur',
    mission: 'remettre la file d’acquisition du pays au travail maintenant',
  },
  {
    kind: 'petite-main',
    label: 'Petite main',
    mission: 'prendre une fiche ou une source de plus en main',
  },
  {
    kind: 'relais',
    label: 'Relais',
    mission: 'changer de voie : autre source, autre miroir, autre unité',
  },
]);

export function jarvisLadderStep(index) {
  return JARVIS_LADDER[Math.abs(Number(index) || 0) % JARVIS_LADDER.length];
}

/** One to three hands, from the role's own failure streak. */
export function jarvisMultiplier(failures) {
  const count = Math.max(0, Number(failures) || 0);
  if (count >= 3) return 3;
  if (count >= 1) return 2;
  return 1;
}

function text(value, limit = 240) {
  return String(value == null ? '' : value).slice(0, limit);
}

function emptyJarvis() {
  return {
    version: JARVIS_VERSION,
    multiplier: 1,
    helpers: [],
    decisions: [],
  };
}

/** A faction's JARVIS block, created in place if an older state lacks it. */
export function ensureJarvis(faction) {
  if (!faction) return emptyJarvis();
  if (!faction.jarvis || typeof faction.jarvis !== 'object')
    faction.jarvis = emptyJarvis();
  const jarvis = faction.jarvis;
  if (!Array.isArray(jarvis.helpers)) jarvis.helpers = [];
  if (!Array.isArray(jarvis.decisions)) jarvis.decisions = [];
  jarvis.version = JARVIS_VERSION;
  jarvis.multiplier = jarvisMultiplier(faction.roles?.controle?.failures || 0);
  return jarvis;
}

function activeHelpers(jarvis, roleId = null) {
  return jarvis.helpers.filter(
    (helper) =>
      (helper.status === 'queued' || helper.status === 'running') &&
      (!roleId || helper.role === roleId),
  );
}

function helperId(country, roleId, sequence) {
  return `${country}-${roleId}-${sequence}`;
}

function logDecision(jarvis, entry) {
  jarvis.decisions.push(entry);
  jarvis.decisions = jarvis.decisions.slice(-24);
}

/**
 * Read a faction that has just finished its pass and decide whether it needs
 * more hands. This function never starts anything: it only queues.
 *
 * @param {{faction: object, country: string, now?: number}} input
 * @returns {{queued: object[], decisions: number, multiplier: number}}
 */
export function jarvisReview({
  faction,
  country,
  now = Date.now(),
  actionable = null,
} = {}) {
  const jarvis = ensureJarvis(faction);
  const queued = [];
  let made = 0;
  if (!faction || !country) return { queued, decisions: 0, multiplier: 1 };

  // A role still at work is never planned on: it finishes first.
  const situationRoles = Object.entries(faction.roles || {}).filter(
    ([roleId, role]) =>
      role &&
      role.busy !== true &&
      (role.status === 'retrying' || role.status === 'blocked') &&
      (!actionable || actionable.has(roleId)),
  );
  if (!situationRoles.length) {
    jarvis.multiplier = 1;
    return { queued, decisions: 0, multiplier: 1 };
  }

  jarvis.multiplier = situationRoles.reduce(
    (highest, [, role]) => Math.max(highest, jarvisMultiplier(role.failures)),
    1,
  );

  for (const [roleId, role] of situationRoles) {
    // Every hand already sent to this role, failed ones included: the cap is
    // on attempts, and a failed method never comes back as the same rung.
    const sent = jarvis.helpers.filter(
      (helper) => helper.role === roleId,
    ).length;
    if (sent >= JARVIS_MAX_PER_ROLE) continue;
    const wanted = Math.min(
      JARVIS_MAX_PER_ROLE - sent,
      Math.max(1, jarvisMultiplier(role.failures)),
    );
    const running = activeHelpers(jarvis, roleId).length;
    const missing = Math.min(
      wanted - running,
      JARVIS_MAX_PER_FACTION - activeHelpers(jarvis).length,
    );
    if (missing <= 0) continue;
    for (let index = 0; index < missing; index += 1) {
      const step = jarvisLadderStep(sent + index);
      const sequence = jarvis.helpers.length + 1;
      const helper = {
        id: helperId(country, roleId, sequence),
        country,
        role: roleId,
        kind: step.kind,
        label: step.label,
        mission: step.mission,
        scope: 'pays',
        status: 'queued',
        reason: text(
          role.lastError || role.lastResult || 'situation signalée par le rôle',
        ),
        createdAt: now,
        startedAt: null,
        finishedAt: null,
        result: null,
        error: null,
      };
      jarvis.helpers.push(helper);
      queued.push(helper);
      made += 1;
    }
    logDecision(jarvis, {
      at: now,
      action: 'spawn',
      role: roleId,
      count: missing,
      reason: text(role.lastError || role.lastResult || 'situation'),
      multiplier: jarvisMultiplier(role.failures),
    });
  }

  jarvis.helpers = jarvis.helpers.slice(-JARVIS_MAX_PER_FACTION * 2);
  return { queued, decisions: made, multiplier: jarvis.multiplier };
}

async function withDeadline(promise, ms, label) {
  let timer = null;
  try {
    return await Promise.race([
      promise,
      new Promise((resolve, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new Error(
                `${label} : délai de ${Math.round(ms / 1000)} s dépassé`,
              ),
            ),
          ms,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Run the oldest queued helper of a faction, to completion. One per pass, so
 * the standing crew keeps its turn. The helper records exactly what happened.
 *
 * @param {{
 *   faction: object, country: string, now?: number, agents?: object,
 *   explore?: Function, requeue?: Function, stateFile?: string|null,
 *   timeoutMs?: number
 * }} input
 */
export async function runJarvisHelpers({
  faction,
  country,
  now = Date.now(),
  agents = null,
  explore = null,
  requeue = null,
  stateFile = null,
  timeoutMs = 45_000,
  limit = JARVIS_HELPERS_PER_PASS,
} = {}) {
  if (!faction || !country) return [];
  const jarvis = ensureJarvis(faction);
  const started = [];
  const batch = jarvis.helpers
    .filter((helper) => helper.status === 'queued')
    .slice(0, Math.max(1, Math.min(Number(limit) || 1, 3)));
  if (!batch.length) return started;

  for (const helper of batch) {
    const role = faction.roles?.[helper.role] || null;
    // The role went back to work while this helper waited: the hands are not
    // needed any more, and the helper says so instead of inventing a result.
    if (role && role.busy === true) {
      helper.status = 'noop';
      helper.finishedAt = Date.now();
      helper.result = 'rôle de nouveau au travail — aucune main nécessaire';
      continue;
    }
    helper.status = 'running';
    helper.startedAt = Date.now();
    helper.attempts = (helper.attempts || 0) + 1;
    started.push(helper);
    let result = null;
    let error = null;
    try {
      const work = (async () => {
        if (helper.role === 'juridictions') {
          if (!explore) throw new Error('explorateur indisponible');
          const dossier = await explore(country, { limit: 1, delayMs: 0 });
          result = `${dossier?.lastVisited || 0} juridiction(s) lue(s), ${dossier?.counts?.unknown || 0} encore à explorer`;
        } else if (helper.role === 'collecte') {
          if (!agents?.runHarvestCycle)
            throw new Error('collecteur indisponible');
          const harvest = await agents.runHarvestCycle({ limit: 1, country });
          if (harvest?.skipped) result = 'aucune tâche de collecte due';
          else
            result = `${harvest?.written || 0} fiche(s) écrite(s) sur ${harvest?.processed || 0} source(s)`;
        } else if (helper.role === 'enrichissement') {
          if (!agents?.runEnrichCycle)
            throw new Error('enrichisseur indisponible');
          const enrich = await agents.runEnrichCycle({ limit: 1, country });
          if (enrich?.skipped) result = 'file d’enrichissement en pause';
          else result = `${enrich?.processed || 0} fiche(s) traitée(s)`;
        } else if (helper.role === 'recensement' || helper.role === 'macro') {
          if (!requeue) throw new Error('file d’acquisition indisponible');
          const outcome = requeue(country, { now: Date.now(), stateFile });
          if (outcome?.requeued)
            result = `relance demandée (${(outcome.targets || []).join(', ')})`;
          else
            result = `relance refusée — ${outcome?.reason || 'raison non écrite'}`;
        } else {
          // Local roles have nothing to fetch: the helper reports the role's
          // own last answer instead of pretending to have read anything.
          result = role?.lastResult
            ? `constat du rôle : ${text(role.lastResult, 180)}`
            : 'aucune matière locale à reprendre';
        }
      })();
      await withDeadline(work, timeoutMs, `${helper.label} ${helper.role}`);
      helper.status = result ? 'done' : 'noop';
      helper.result = text(result || 'rien à produire', 300);
      helper.error = null;
    } catch (failure) {
      error = text(failure?.message || failure, 300);
      helper.status = 'failed';
      helper.error = error;
      helper.result = null;
    } finally {
      helper.finishedAt = Date.now();
      helper.lastDurationMs = Math.max(0, helper.finishedAt - helper.startedAt);
      if (error) {
        // Next rung, not the same one: a failed method is not repeated.
        const next = jarvisLadderStep(
          jarvis.helpers.filter((entry) => entry.role === helper.role).length,
        );
        logDecision(jarvis, {
          at: helper.finishedAt,
          action: 'escalate',
          role: helper.role,
          count: 1,
          reason: error,
          next: next.kind,
        });
      } else {
        logDecision(jarvis, {
          at: helper.finishedAt,
          action: 'done',
          role: helper.role,
          count: 1,
          reason: helper.result,
          next: null,
        });
      }
    }
  }

  jarvis.helpers = jarvis.helpers.slice(-JARVIS_MAX_PER_FACTION * 2);
  return started;
}

/** What the screen shows for one faction's JARVIS crew. */
export function jarvisFactionStatus(faction) {
  const jarvis = faction?.jarvis || null;
  if (!jarvis) {
    return {
      version: JARVIS_VERSION,
      multiplier: 1,
      helpers: [],
      active: 0,
      done: 0,
      failed: 0,
      decisions: [],
      ladder: JARVIS_LADDER,
    };
  }
  const helpers = Array.isArray(jarvis.helpers) ? jarvis.helpers : [];
  return {
    version: JARVIS_VERSION,
    multiplier: Number(jarvis.multiplier) || 1,
    helpers: helpers.slice(-12),
    active: helpers.filter(
      (helper) => helper.status === 'queued' || helper.status === 'running',
    ).length,
    done: helpers.filter((helper) => helper.status === 'done').length,
    failed: helpers.filter((helper) => helper.status === 'failed').length,
    decisions: (Array.isArray(jarvis.decisions) ? jarvis.decisions : []).slice(
      -8,
    ),
    ladder: JARVIS_LADDER,
  };
}

/** Counts across every faction, for the global header. */
export function jarvisTotals(factions = []) {
  let helpers = 0;
  let active = 0;
  let failed = 0;
  for (const faction of factions) {
    const status = jarvisFactionStatus(faction);
    helpers += status.helpers.length;
    active += status.active;
    failed += status.failed;
  }
  return {
    helpers,
    active,
    failed,
    maxPerRole: JARVIS_MAX_PER_ROLE,
    maxPerFaction: JARVIS_MAX_PER_FACTION,
    ladder: JARVIS_LADDER,
  };
}
