/**
 * The extension registry: one place that knows every layer, agent, connector,
 * skill and use case the platform offers, and what each of them needs to work.
 *
 * Extensions never reach into the application directly. They register a
 * declaration here, and the API, the console panel and the chat read that
 * declaration. Adding a capability is therefore one file with one `register`
 * call, not an edit to five tables — which is the whole point: connectors,
 * new registries and new commercial use cases are expected to keep arriving.
 *
 * A declaration is data plus optional functions. Nothing is executed at
 * registration time, so importing the platform never performs I/O.
 */

export const EXTENSION_KINDS = Object.freeze([
  'layer',
  'agent',
  'connector',
  'skill',
  'use-case',
]);

const KIND_LABELS = Object.freeze({
  layer: 'Calques',
  agent: 'Agents',
  connector: 'Connecteurs',
  skill: 'Skills',
  'use-case': 'Cas d’usage',
});

export function kindLabel(kind) {
  return KIND_LABELS[kind] || kind;
}

function requiredText(value, field) {
  const text = String(value ?? '').trim();
  if (!text) throw new TypeError(`Une extension doit déclarer ${field}`);
  return text;
}

/**
 * @typedef {object} Extension
 * @property {string} id Stable, lower-case, dotted or dashed.
 * @property {'layer'|'agent'|'connector'|'skill'|'use-case'} kind
 * @property {string} label Shown in the console.
 * @property {string} [description]
 * @property {string[]} [requires] Environment variables needed to enable it.
 * @property {string} [provider] Who owns the data or the capability.
 * @property {object} [input] Skill input schema: field → {type, required, description}.
 * @property {Function} [run] Skill executor `(input, context) => Promise<object>`.
 * @property {Function} [probe] Connector health check `() => Promise<{ok, detail}>`.
 * @property {string[]} [skills] Use case → skill ids it chains.
 * @property {string} [layerId] Layer declaration → application layer id.
 * @property {string} [endpoint] Agent declaration → control route.
 * @property {number} [intervalMs] Agent declaration → loop cadence.
 */

export function createExtensionRegistry({ env = process.env } = {}) {
  /** @type {Map<string, Extension>} */
  const entries = new Map();

  function register(extension) {
    if (!extension || typeof extension !== 'object')
      throw new TypeError('Une extension doit être un objet');
    const id = requiredText(extension.id, 'id');
    if (!/^[a-z0-9][a-z0-9.-]{1,63}$/.test(id))
      throw new TypeError(`Identifiant d'extension invalide: ${id}`);
    if (!EXTENSION_KINDS.includes(extension.kind))
      throw new TypeError(`Type d'extension inconnu: ${extension.kind}`);
    if (entries.has(id)) throw new Error(`Extension déjà enregistrée: ${id}`);
    if (extension.kind === 'skill' && typeof extension.run !== 'function')
      throw new TypeError(`Le skill ${id} doit fournir run()`);
    if (
      extension.kind === 'connector' &&
      extension.probe &&
      typeof extension.probe !== 'function'
    )
      throw new TypeError(`Le connecteur ${id} doit fournir probe()`);
    const requires = Array.isArray(extension.requires)
      ? extension.requires.map((name) => String(name)).filter(Boolean)
      : [];
    const entry = Object.freeze({
      ...extension,
      id,
      requires: Object.freeze(requires),
      label: requiredText(extension.label, 'label'),
    });
    entries.set(id, entry);
    return entry;
  }

  /** Environment-dependent readiness, never a network call. */
  function readiness(extension) {
    const readinessEnv =
      (typeof extension.readinessEnv === 'function'
        ? extension.readinessEnv()
        : extension.readinessEnv) ||
      env ||
      {};
    const missing = extension.requires.filter((name) => !readinessEnv[name]);
    return {
      status: missing.length ? 'needs-config' : 'available',
      missing,
    };
  }

  function describe(extension, context = {}) {
    const { status, missing } = readiness(extension);
    const runtime =
      extension.kind === 'agent' ? context.agents?.get?.(extension.id) : null;
    return {
      id: extension.id,
      kind: extension.kind,
      label: extension.label,
      description: extension.description || null,
      provider: extension.provider || null,
      requires: [...extension.requires],
      missing,
      status: runtime?.running ? 'running' : status,
      layerId: extension.layerId || null,
      endpoint: extension.endpoint || null,
      intervalMs: extension.intervalMs ?? null,
      input: extension.input || null,
      skills: extension.skills ? [...extension.skills] : null,
      executable: typeof extension.run === 'function',
      probeable: typeof extension.probe === 'function',
    };
  }

  return {
    register,
    get(id) {
      return entries.get(id) || null;
    },
    has(id) {
      return entries.has(id);
    },
    /** Every declaration, in registration order, optionally one kind. */
    list({ kind = null } = {}) {
      const all = [...entries.values()];
      return kind ? all.filter((entry) => entry.kind === kind) : all;
    },
    describeAll(context = {}) {
      return [...entries.values()].map((entry) => describe(entry, context));
    },
    describe(id, context = {}) {
      const entry = entries.get(id);
      return entry ? describe(entry, context) : null;
    },
    counts() {
      const counts = Object.fromEntries(
        EXTENSION_KINDS.map((kind) => [kind, 0]),
      );
      for (const entry of entries.values()) counts[entry.kind]++;
      return counts;
    },
  };
}
