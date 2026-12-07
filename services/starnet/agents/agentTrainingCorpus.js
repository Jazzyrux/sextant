/**
 * Build a text-only training corpus from what the agents actually did and from
 * the skills they are allowed to use.
 *
 * The corpus is raw text plus provenance, not a synthetic dialogue. It is for
 * continued pre-training or for building retrieval/context examples; a caller
 * that fine-tunes a chat model can turn each record into a message. The model
 * must remain honest about its modality: text can be read and reasoned over,
 * but images, video, maps, charts and audio cannot be observed.
 */

export const AGENT_CORPUS_VERSION = 1;

export const TEXT_ONLY_SYSTEM_PROMPT = [
  'You are a text-only operations analyst.',
  'You can read and reason over text, JSON and tabular records.',
  'You cannot see images, screenshots, video, maps or charts, and you cannot hear audio.',
  'Never claim to have seen or heard something. If a decision needs visual or audio evidence, say that this observation is unavailable and ask for a textual description, transcript or metadata.',
  'Use only the supplied evidence; never invent a company, a figure, a location or a source.',
].join(' ');

const SECRET_PATTERNS = [
  // URL query secrets must be removed before the generic key/value rule.
  [/([?&](?:api[_-]?key|access[_-]?token|refresh[_-]?token|token|key|secret)=)[^&\s]+/gi, '$1[redacted]'],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]'],
  [/\bsk-[A-Za-z0-9_-]{8,}\b/g, '[redacted]'],
  [
    /\b(api[_-]?key|access[_-]?token|refresh[_-]?token|token|secret|password|authorization)\b(\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
    '$1$2[redacted]',
  ],
  // Never carry binary media into a text corpus, even as a data: URL.
  [/data:(?:image|audio|video)\/[\w.+-]+;base64,[A-Za-z0-9+/=]+/gi, '[binary media omitted]'],
];

/** Remove credentials and binary media before text enters a training file. */
export function redactSecrets(value, maxChars = 4000) {
  let text = String(value ?? '');
  for (const [pattern, replacement] of SECRET_PATTERNS)
    text = text.replace(pattern, replacement);
  return text.replace(/\r\n/g, '\n').slice(0, Math.max(0, maxChars));
}

function clean(value, max = 400) {
  const text = redactSecrets(value, max).replace(/\s+/g, ' ').trim();
  return text || null;
}

function slug(value, fallback = 'record') {
  const text = String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
  return text || fallback;
}

/**
 * Parse the small frontmatter used by `.agents/skills/<name>/SKILL.md`.
 * No YAML dependency is needed: skills only use name/description here.
 */
export function parseSkillMarkdown(markdown, fallbackName = 'skill') {
  const source = String(markdown ?? '').replace(/\r\n/g, '\n').trim();
  let name = fallbackName;
  let description = null;
  let body = source;
  if (source.startsWith('---\n')) {
    const end = source.indexOf('\n---', 4);
    if (end >= 0) {
      const header = source.slice(4, end);
      body = source.slice(end + 4).trim();
      for (const line of header.split('\n')) {
        const match = line.match(/^([A-Za-z][\w-]*):\s*(.*)$/);
        if (!match) continue;
        const key = match[1].toLowerCase();
        const value = match[2].trim().replace(/^['"]|['"]$/g, '');
        if (key === 'name' && value) name = value;
        if (key === 'description' && value) description = value;
      }
    }
  }
  if (!description) {
    const paragraph = body
      .split(/\n\s*\n/)
      .map((part) => part.trim())
      .find((part) => part && !part.startsWith('#'));
    description = paragraph ? paragraph.split('\n')[0].slice(0, 500) : null;
  }
  return { name, description, text: body };
}

/**
 * Turn already-normalized inputs into JSONL-ready records. Sources:
 *   logs   — rows from `agent_log` (agent, level, message, at, id)
 *   tasks  — completed `harvest_tasks` (source, task id, status, found, error)
 *   skills — parsed `.agents` skills and platform registry skills.
 */
export function buildAgentTrainingCorpus({
  logs = [],
  tasks = [],
  skills = [],
  generatedAt = new Date().toISOString(),
} = {}) {
  const records = [
    {
      id: 'system:text-only',
      kind: 'system',
      modality: 'text',
      capabilities: { vision: false, audio: false },
      generatedAt,
      text: TEXT_ONLY_SYSTEM_PROMPT,
    },
  ];
  for (const [index, log] of logs.entries()) {
    const message = clean(log?.message, 3000);
    if (!message) continue;
    const agent = clean(log?.agent, 80) || 'agent';
    const level = clean(log?.level, 24) || 'info';
    const at = Number(log?.at);
    records.push({
      id: `trace:${log?.id ?? `${agent}:${index}`}`,
      kind: 'agent-trace',
      modality: 'text',
      agent,
      level,
      at: Number.isFinite(at) ? at : null,
      text: `[${agent}] [${level}] ${message}`,
      provenance: { table: 'agent_log', id: log?.id ?? null },
    });
  }
  for (const task of tasks) {
    const source = clean(task?.source, 80) || 'agent';
    const id = clean(task?.id, 160) || `${source}:unknown`;
    const status = clean(task?.status, 40) || 'unknown';
    const found = Number(task?.found);
    const error = clean(task?.last_error, 1000);
    const label = clean(task?.label, 300);
    const text = [
      `Task ${id} (${source}) status=${status}`,
      Number.isFinite(found) ? `found=${found}` : null,
      label ? `label=${label}` : null,
      error ? `error=${error}` : null,
    ]
      .filter(Boolean)
      .join(' · ');
    records.push({
      id: `outcome:${id}`,
      kind: 'agent-outcome',
      modality: 'text',
      agent: source,
      status,
      found: Number.isFinite(found) ? found : null,
      text,
      provenance: { table: 'harvest_tasks', id: task?.id ?? null },
    });
  }
  const seenSkills = new Set();
  for (const skill of skills) {
    const parsed =
      typeof skill?.text === 'string' && skill?.name
        ? {
            name: clean(skill.name, 160) || 'skill',
            description: clean(skill.description, 500),
            text: redactSecrets(skill.text, 20_000),
          }
        : parseSkillMarkdown(skill?.markdown, skill?.name || 'skill');
    const id = `skill:${slug(parsed.name)}`;
    if (seenSkills.has(id)) continue;
    seenSkills.add(id);
    const body = redactSecrets(parsed.text, 20_000).trim();
    if (!body && !parsed.description) continue;
    records.push({
      id,
      kind: 'skill',
      modality: 'text',
      skill: parsed.name,
      description: parsed.description,
      text: [
        `Skill: ${parsed.name}`,
        parsed.description ? `Use when: ${parsed.description}` : null,
        body,
      ]
        .filter(Boolean)
        .join('\n\n'),
      provenance: skill?.provenance || { kind: 'skill-file' },
    });
  }
  return records;
}

export function corpusReport(records, extra = {}) {
  const counts = {};
  const agents = new Set();
  const skills = new Set();
  let chars = 0;
  for (const record of records) {
    counts[record.kind] = (counts[record.kind] || 0) + 1;
    chars += String(record.text || '').length;
    if (record.agent) agents.add(record.agent);
    if (record.skill) skills.add(record.skill);
  }
  return {
    version: AGENT_CORPUS_VERSION,
    modality: 'text',
    capabilities: { vision: false, audio: false },
    records: records.length,
    chars,
    counts,
    agents: [...agents].sort(),
    skills: [...skills].sort(),
    ...extra,
  };
}
