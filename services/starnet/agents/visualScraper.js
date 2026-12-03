import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { candidateKey } from './sourceDiscovery.js';
import { assertPublicUrl, fetchPublicText } from './fetchPublic.js';

/**
 * The visual fallback for sources that publish a page but no file.
 *
 * The source scout is metadata-only. When a candidate has no downloadable
 * resource, this module queues a bounded extraction task instead of pretending
 * the data is already available. The worker fetches a public HTML page, checks
 * robots.txt, and extracts tables that are present in the HTML. A page that is
 * only a map, a chart or a JavaScript app is marked `needs_visual_review`: it is
 * not scraped by a headless browser and no values are invented.
 */

export const VISUAL_QUEUE_FILE = '.gev/discovery/visual-queue.json';

const DOWNLOADABLE_FORMATS = new Set([
  'csv',
  'tsv',
  'json',
  'jsonl',
  'ndjson',
  'geojson',
  'xml',
  'xls',
  'xlsx',
  'ods',
  'zip',
  'gz',
  'tar',
  'shp',
  'parquet',
  'rdf',
  'pdf',
]);

const FORBIDDEN_HOSTS = [
  /(^|\.)linkedin\.com$/i,
  /(^|\.)facebook\.com$/i,
  /(^|\.)instagram\.com$/i,
  /(^|\.)tiktok\.com$/i,
];

const MAX_PAGE_BYTES = 1024 * 1024;
const MAX_TABLE_ROWS = 200;
const MAX_TABLE_COLUMNS = 30;
const MAX_QUEUE_TASKS = 500;

const now = () => Date.now();

export function visualQueuePath(file, stateFile) {
  if (file) return resolve(file);
  if (process.env.GEV_VISUAL_QUEUE)
    return resolve(process.env.GEV_VISUAL_QUEUE);
  if (stateFile)
    return resolve(dirname(resolve(stateFile)), 'visual-queue.json');
  return resolve(VISUAL_QUEUE_FILE);
}

export function readVisualQueue(file) {
  const path = visualQueuePath(file);
  if (!existsSync(path)) return { tasks: [], updatedAt: null };
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    return {
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
      updatedAt: parsed.updatedAt || null,
    };
  } catch {
    return { tasks: [], updatedAt: null };
  }
}

function writeVisualQueue(queue, file) {
  const path = visualQueuePath(file);
  mkdirSync(dirname(path), { recursive: true });
  const tasks = queue.tasks
    .slice()
    .sort((left, right) => right.createdAt - left.createdAt)
    .slice(0, MAX_QUEUE_TASKS);
  writeFileSync(
    path,
    `${JSON.stringify({ updatedAt: new Date().toISOString(), tasks }, null, 2)}\n`,
  );
  return path;
}

function cleanFormat(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/^\./, '');
}

/** A resource is downloadable when its declared format or URL says so. */
export function isDownloadableResource(resource = {}) {
  const contentType = String(resource.contentType || '').toLowerCase();
  if (contentType.includes('text/html')) return false;
  if (
    /(?:application\/(?:json|xml|zip|vnd\.ms-excel|vnd\.oasis\.opendocument)|text\/(?:csv|tab-separated-values|xml))/.test(
      contentType,
    )
  )
    return true;
  const format = cleanFormat(resource.format);
  if (DOWNLOADABLE_FORMATS.has(format)) return true;
  const url = String(resource.url || '')
    .split(/[?#]/)[0]
    .toLowerCase();
  const extension = url.match(/\.([a-z0-9]+)$/)?.[1];
  return Boolean(extension && DOWNLOADABLE_FORMATS.has(extension));
}

/** True when at least one advertised resource is a file, not a page. */
export function candidateIsDownloadable(candidate = {}) {
  return (candidate.resources || []).some((resource) =>
    isDownloadableResource({
      ...resource,
      // A probe only describes the resource it fetched. Do not let an HTML
      // landing-page probe override a CSV/JSON format declared for another
      // resource: the declared format is the stronger signal.
      contentType: resource.format
        ? resource.contentType
        : candidate.probe?.contentType || resource.contentType,
    }),
  );
}

function hostForbidden(url) {
  try {
    return FORBIDDEN_HOSTS.some((pattern) =>
      pattern.test(new URL(url).hostname),
    );
  } catch {
    return true;
  }
}

/**
 * A visual surface is the dataset page itself when no file is downloadable.
 * A candidate with only a closed/forbidden host returns null.
 */
export function visualSurfaceFor(candidate = {}) {
  if (!candidate.url || !String(candidate.url).startsWith('https://'))
    return null;
  if (hostForbidden(candidate.url)) return null;
  if (candidateIsDownloadable(candidate)) return null;
  return {
    pageUrl: candidate.url,
    reason: 'Aucune ressource téléchargeable ; page HTML à extraire.',
    licence: candidate.licence || null,
    resources: (candidate.resources || []).map((resource) => ({
      name: resource.name || null,
      format: resource.format || null,
      url: resource.url || null,
    })),
  };
}

export function visualTaskId(candidate) {
  return `${candidateKey(candidate)}:${candidate.url}`
    .toLowerCase()
    .replace(/[^a-z0-9._:-]+/g, '-')
    .slice(0, 240);
}

/**
 * Queue every newly discovered candidate that has a visual surface. Existing
 * tasks are deduplicated by candidate key and page URL; a completed task is not
 * silently re-run by a later scout pass.
 */
export function enqueueVisualTargets(
  candidates = [],
  { file, stateFile, force = false } = {},
) {
  const queue = readVisualQueue(file || visualQueuePath(undefined, stateFile));
  const byId = new Map(queue.tasks.map((task) => [task.id, task]));
  let queued = 0;
  let skipped = 0;
  for (const candidate of candidates) {
    const surface = visualSurfaceFor(candidate);
    if (!surface) {
      skipped += 1;
      continue;
    }
    const id = visualTaskId(candidate);
    const existing = byId.get(id);
    if (existing && !force) {
      skipped += 1;
      continue;
    }
    const task = {
      id,
      type: 'visual_extract',
      candidateKey: candidateKey(candidate),
      title: candidate.title || candidate.name || 'Source sans titre',
      portal: candidate.portal || null,
      portalLabel: candidate.portalLabel || null,
      licence: surface.licence,
      pageUrl: surface.pageUrl,
      reason: surface.reason,
      resources: surface.resources,
      status: 'queued',
      attempts: existing?.attempts || 0,
      lastError: null,
      extracted: existing?.extracted || null,
      createdAt: existing?.createdAt || now(),
      updatedAt: now(),
    };
    byId.set(id, task);
    queued += 1;
  }
  writeVisualQueue(
    { tasks: [...byId.values()] },
    file || visualQueuePath(undefined, stateFile),
  );
  return { queued, skipped, tasks: [...byId.values()] };
}

function textOf(html) {
  return String(html || '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** Pure HTML extractor, exported so its limits are testable without a network. */
export function extractHtmlPage(html, url = null) {
  const source = String(html || '').slice(0, MAX_PAGE_BYTES);
  const title = textOf(
    source.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '',
  );
  const tables = [];
  let tableRows = 0;
  const tablePattern = /<table\b[^>]*>([\s\S]*?)<\/table>/gi;
  let tableMatch;
  while ((tableMatch = tablePattern.exec(source)) && tables.length < 20) {
    const rows = [];
    const rowPattern = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let rowMatch;
    while (
      (rowMatch = rowPattern.exec(tableMatch[1])) &&
      rows.length < MAX_TABLE_ROWS
    ) {
      const cells = [];
      const cellPattern = /<(?:th|td)\b[^>]*>([\s\S]*?)<\/(?:th|td)>/gi;
      let cellMatch;
      while (
        (cellMatch = cellPattern.exec(rowMatch[1])) &&
        cells.length < MAX_TABLE_COLUMNS
      ) {
        cells.push(textOf(cellMatch[1]).slice(0, 500));
      }
      if (cells.some(Boolean)) rows.push(cells);
    }
    if (rows.length) {
      tables.push({ url, rows });
      tableRows += rows.length;
    }
  }
  const links = [
    ...source.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi),
  ]
    .map((match) => ({
      url: match[1],
      label: textOf(match[2]).slice(0, 200),
    }))
    .filter((link) => /^https?:\/\//i.test(link.url))
    .slice(0, 50);
  return {
    title: title || null,
    tables,
    rows: tableRows,
    links,
    hasVisualSurface: /<(canvas|svg|map|iframe)\b/i.test(source),
  };
}

async function robotsAllows(url, fetchImpl = fetch) {
  try {
    const target = new URL(url);
    const robotsUrl = `${target.origin}/robots.txt`;
    await assertPublicUrl(robotsUrl);
    const response = await fetchImpl(robotsUrl, {
      headers: { Accept: 'text/plain', 'User-Agent': 'Sextant/1.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return true;
    const text = await response.text();
    const path = target.pathname || '/';
    const groups = String(text).split(/\n(?=\s*user-agent:)/i);
    const rules = [];
    for (const group of groups) {
      if (!/^\s*user-agent:\s*\*/im.test(group)) continue;
      for (const line of group.split(/\r?\n/)) {
        const match = /^\s*(disallow|allow):\s*(\S*)/i.exec(line);
        if (match)
          rules.push({
            allow: match[1].toLowerCase() === 'allow',
            path: match[2],
          });
      }
    }
    const matching = rules
      .filter((rule) => rule.path && path.startsWith(rule.path))
      .sort((left, right) => right.path.length - left.path.length);
    return matching[0]?.allow ?? true;
  } catch {
    // A missing robots.txt is not a refusal; the page fetch still has to pass
    // the same public-URL guard and the worker never bypasses a login.
    return true;
  }
}

function pageResult(task, page) {
  const contentType = String(page.contentType || '').toLowerCase();
  if (contentType.includes('application/json')) {
    try {
      const parsed = JSON.parse(page.text);
      return {
        status: 'done',
        extracted: {
          kind: 'json',
          title: task.title,
          rows: Array.isArray(parsed) ? parsed.length : 1,
          sample: Array.isArray(parsed) ? parsed.slice(0, 5) : parsed,
        },
      };
    } catch {
      return {
        status: 'done',
        extracted: { kind: 'json', title: task.title, rows: 1, sample: null },
      };
    }
  }
  const extracted = extractHtmlPage(page.text, page.url || task.pageUrl);
  if (extracted.tables.length) return { status: 'done', extracted };
  return {
    status: 'needs_visual_review',
    extracted,
    lastError:
      'Page publique lue, mais aucun tableau HTML exploitable : carte, graphique ou application à examiner visuellement.',
  };
}

/**
 * Process queued visual tasks. `loadPage` and `robots` are injectable; the
 * production defaults use the SSRF-guarded public fetcher and robots.txt.
 */
export async function runVisualQueue({
  file,
  limit = 5,
  loadPage,
  robots,
  fetchImpl = fetch,
} = {}) {
  const path = visualQueuePath(file);
  const queue = readVisualQueue(path);
  const pageLoader =
    loadPage ||
    ((url) =>
      fetchPublicText(url, {
        fetchImpl,
        maxBytes: MAX_PAGE_BYTES,
        timeoutMs: 12_000,
      }));
  const robotCheck = robots || ((url) => robotsAllows(url, fetchImpl));
  const results = [];
  let processed = 0;
  for (const task of queue.tasks) {
    if (processed >= Math.max(1, Math.min(Number(limit) || 5, 20))) break;
    if (task.status !== 'queued') continue;
    processed += 1;
    task.status = 'running';
    task.attempts += 1;
    task.updatedAt = now();
    try {
      if (!(await robotCheck(task.pageUrl)))
        throw Object.assign(new Error('robots.txt interdit cette page'), {
          code: 'ROBOTS_DENIED',
        });
      const page = await pageLoader(task.pageUrl);
      Object.assign(task, pageResult(task, page));
      task.lastError = task.lastError || null;
    } catch (error) {
      task.status = 'blocked';
      task.lastError = String(error.message || error).slice(0, 600);
    }
    results.push({
      id: task.id,
      title: task.title,
      status: task.status,
      rows: task.extracted?.rows || 0,
      error: task.lastError,
    });
  }
  writeVisualQueue(queue, path);
  return { processed, results, ...visualStatusFromQueue(queue) };
}

function visualStatusFromQueue(queue) {
  const counts = {};
  for (const task of queue.tasks)
    counts[task.status] = (counts[task.status] || 0) + 1;
  return {
    queued: counts.queued || 0,
    running: counts.running || 0,
    done: counts.done || 0,
    blocked: counts.blocked || 0,
    needsVisualReview: counts.needs_visual_review || 0,
    total: queue.tasks.length,
    updatedAt: queue.updatedAt || null,
    tasks: queue.tasks.slice(0, 30),
  };
}

export function visualStatus(file) {
  return visualStatusFromQueue(readVisualQueue(file));
}
