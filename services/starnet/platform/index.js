import { businessAgents } from '../providers/businesses.js';
import { EXTENSION_PLUGINS } from '../extensions/index.js';
import { registerBuiltins } from './builtins.js';
import { loadPlugins } from './plugins.js';
import {
  createExtensionRegistry,
  EXTENSION_KINDS,
  kindLabel,
} from './registry.js';
import {
  openRequestStore,
  REQUEST_KINDS,
  REQUEST_STATUSES,
} from './requests.js';

/**
 * The platform: an extension registry, the drop-in plugins that add to it, the
 * skill executor and the "demandes d'ajouts" queue.
 *
 * One instance per process, created lazily so importing this module starts
 * nothing. The business agents are reached through `businessAgents()`, which
 * keeps them a lazy singleton too: registering the built-ins performs no I/O.
 */

let singleton = null;

const PROBE_CACHE_MS = 60_000;
const PROBE_BUDGET_MS = 6_000;

function probeWithin(entry, timeoutMs = PROBE_BUDGET_MS) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(
      () =>
        resolve({
          ok: false,
          status: 0,
          ms: timeoutMs,
          detail: `délai de sonde dépassé (${timeoutMs} ms)`,
        }),
      timeoutMs,
    );
    timer.unref?.();
  });
  return Promise.race([entry.probe(), timeout]).finally(() => clearTimeout(timer));
}

export function createPlatform({ env = process.env } = {}) {
  const registry = createExtensionRegistry({ env });
  const requests = openRequestStore({ env: { ...env } });
  const context = {
    env,
    // Both are lazy: a catalog read must not open a database or start an agent.
    getStore: () => businessAgents().store,
    getAgents: () => businessAgents(),
  };
  registerBuiltins(registry, context);

  let readyPromise = null;
  let plugins = { loaded: [], errors: [] };

  function ready() {
    readyPromise ??= loadPlugins({
      registry,
      context,
      plugins: EXTENSION_PLUGINS,
      logger: (level, message) => {
        try {
          context.getStore().log('platform', level, message);
        } catch {
          // Logging into the book is a convenience, never a requirement.
        }
      },
    }).then((result) => {
      plugins = result;
      return result;
    });
    return readyPromise;
  }

  const probeCache = new Map();

  return {
    ready,
    registry,
    requests,
    context,
    catalog({ kind = null } = {}) {
      const agentStates = new Map();
      try {
        const status = businessAgents().status();
        for (const [id, agent] of [
          ['agent.harvester', status.agents?.harvest],
          ['agent.enricher', status.agents?.enrich],
        ]) {
          if (agent)
            agentStates.set(id, { running: status.running, busy: agent.busy });
        }
      } catch {
        // The agents' runtime state is optional for a catalog read.
      }
      return {
        kinds: EXTENSION_KINDS.map((id) => ({
          id,
          label: kindLabel(id),
          count: registry.list({ kind: id }).length,
        })),
        entries: registry.describeAll({ agents: agentStates }),
        plugins: { ...plugins },
      };
    },
    async connectors({ refresh = false, probe = true } = {}) {
      const entries = registry.list({ kind: 'connector' });
      // Parallel and time-boxed: a summary or a status call must never wait
      // for 21 registry probes in sequence (21 × 12 s worst case before).
      return Promise.all(
        entries.map(async (entry) => {
          const described = registry.describe(entry.id);
          const cached = probeCache.get(entry.id);
          // A connector missing its credential is not probed: sending an empty
          // key would report "refused" for something that was never configured.
          if (!probe || !entry.probe || described.status === 'needs-config') {
            return { ...described, health: cached?.health ?? null };
          }
          if (!refresh && cached && Date.now() - cached.at < PROBE_CACHE_MS) {
            return { ...described, health: cached.health };
          }
          let health;
          try {
            const result = await probeWithin(entry);
            health = { ...result, checkedAt: Date.now() };
          } catch (error) {
            health = {
              ok: false,
              status: 0,
              ms: 0,
              detail: String(error?.message || error).slice(0, 200),
              checkedAt: Date.now(),
            };
          }
          probeCache.set(entry.id, { at: Date.now(), health });
          return { ...described, health };
        }),
      );
    },
    async runSkill(id, input = {}) {
      const entry = registry.get(id);
      if (!entry || entry.kind !== 'skill')
        throw Object.assign(new Error(`Skill inconnu: ${id}`), {
          code: 'UNKNOWN_SKILL',
          status: 404,
        });
      const missing = entry.requires.filter((name) => !env[name]);
      if (missing.length)
        throw Object.assign(
          new Error(`Configuration manquante: ${missing.join(', ')}`),
          {
            code: 'NEEDS_CONFIG',
            status: 409,
            missing,
          },
        );
      const started = Date.now();
      const result = await entry.run(input, context);
      return { skill: id, ms: Date.now() - started, result };
    },
    skillIds: () => registry.list({ kind: 'skill' }).map((entry) => entry.id),
    requestKinds: REQUEST_KINDS,
    requestStatuses: REQUEST_STATUSES,
    close() {
      requests.close();
    },
  };
}

/** The process-wide platform, created on first use. */
export function platform() {
  if (!singleton) singleton = createPlatform();
  return singleton;
}

export function closePlatform() {
  singleton?.close();
  singleton = null;
}

export { EXTENSION_KINDS, REQUEST_KINDS, REQUEST_STATUSES };
