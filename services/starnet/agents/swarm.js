import { enrichCompany } from './enrich.js';

/**
 * Agent 2's swarm: the same enrichment brain, run as a small army of lanes
 * instead of one record every few seconds.
 *
 * What makes it a swarm rather than a loop:
 *  - several lanes work at once, each with a **mandate** (identity, contact,
 *    people, footprint), so a lane knows what it is looking for before it fetches;
 *  - a company is claimed by one lane only, so two lanes never fetch the same
 *    site twice;
 *  - every field written back carries the lane, the method that produced it and
 *    a confidence — the book keeps provenance, not just values;
 *  - a lane that fails records the error and moves on: one dead site never stalls
 *    the swarm.
 *
 * It does not invent a source. The brain (`enrichCompany`) already refuses
 * LinkedIn, Facebook and Instagram, and every figure keeps its `reported` /
 * `estimated` basis. Concurrency changes the pace, not the rules.
 */

export const FIELD_MANDATES = Object.freeze([
  {
    id: 'identity',
    label: 'Legal identity',
    fields: ['legalName', 'registry', 'registryUrl', 'address', 'director'],
    keeps:
      'Reads what the register and the company’s own pages state about who it is.',
  },
  {
    id: 'reachability',
    label: 'Contact',
    fields: ['phone', 'email', 'website'],
    keeps:
      'Only published contact details; no guessed address, no pattern-built e-mail.',
  },
  {
    id: 'people',
    label: 'People',
    fields: ['director', 'linkedin'],
    keeps:
      'Names the company publishes itself. A LinkedIn URL is recorded, never crawled.',
  },
  {
    id: 'footprint',
    label: 'Footprint',
    fields: [
      'products',
      'services',
      'employees',
      'revenue',
      'description',
      'openingHours',
    ],
    keeps:
      'Products and staff from the page; revenue labelled estimated when derived.',
  },
]);

export const MANDATE_BY_ID = new Map(
  FIELD_MANDATES.map((mandate) => [mandate.id, mandate]),
);

/** Which fields of a patch a mandate owns; empty when the lane found nothing. */
export function fieldsForMandate(patch, mandateId) {
  const mandate = MANDATE_BY_ID.get(mandateId);
  if (!mandate || !patch) return [];
  return mandate.fields.filter(
    (field) =>
      patch[field] !== undefined &&
      patch[field] !== null &&
      patch[field] !== '',
  );
}

/**
 * Confidence of a written field, from how it was obtained rather than from how
 * plausible it looks. A registry or the company's own page is high; a search
 * snippet is medium; a derived figure is low and keeps its `estimated` basis.
 */
export function fieldConfidence(field, patch = {}) {
  const evidence = patch.evidence || {};
  if (['legalName', 'registry', 'registryUrl', 'address'].includes(field))
    return evidence.facts ? 'high' : 'medium';
  if (field === 'employees') {
    if (evidence.employees?.method === 'public-text') return 'high';
    return patch.employeesBasis === 'estimated' ? 'low' : 'medium';
  }
  if (field === 'revenue') {
    if (evidence.revenue?.method === 'estimated') return 'low';
    return evidence.revenue ? 'high' : 'medium';
  }
  if (['phone', 'email', 'website'].includes(field))
    return evidence.facts ? 'high' : 'medium';
  if (field === 'director')
    return evidence.facts ? 'high' : evidence.search ? 'medium' : 'low';
  return evidence.facts ? 'high' : 'medium';
}

/** The provenance record written beside the fields. */
export function attributionFor({
  company,
  patch,
  mandateId,
  laneId,
  at = Date.now(),
}) {
  const fields = fieldsForMandate(patch, mandateId);
  const source = patch.evidence?.facts
    ? patch.evidence.facts.url || 'company page'
    : patch.evidence?.search?.[0]?.url ||
      patch.evidence?.revenue?.method ||
      'public sources';
  return {
    lane: laneId,
    mandate: mandateId,
    at,
    source,
    fields: Object.fromEntries(
      fields.map((field) => [field, fieldConfidence(field, patch)]),
    ),
  };
}

/**
 * @param {object} options
 * @param {object} options.store  the agents' store (`pending`, `update`, `log`)
 * @param {Function} [options.enrich]  enrichment brain, injectable for tests
 * @param {number} [options.lanes]  how many companies are worked at once
 */
export function createEnrichmentSwarm({
  store,
  enrich = enrichCompany,
  lanes = 6,
  jitterMs = 250,
  isBlocked = () => false,
  now = Date.now,
} = {}) {
  if (!store) throw new TypeError('The swarm needs the agents’ store');
  const size = Math.max(1, Math.min(Number(lanes) || 6, 24));
  let running = false;
  let stoppedAt = null;
  let generation = 0;
  const claims = new Set();
  // Companies already handled in the current pass: without this, a fast lane
  // could release a claim and a slower lane would pick the same record again
  // before the store marks it enriched.
  const worked = new Set();
  const laneState = Array.from({ length: size }, (_, index) => ({
    id: index + 1,
    mandate: FIELD_MANDATES[index % FIELD_MANDATES.length].id,
    state: 'idle',
    processed: 0,
    filled: 0,
    company: null,
    lastAt: null,
    lastError: null,
  }));
  const stats = {
    startedAt: null,
    cycles: 0,
    processed: 0,
    filled: 0,
    failures: 0,
    refused: 0,
    lastCycleAt: null,
    lastError: null,
  };

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function status() {
    return {
      running,
      lanes: size,
      generation,
      stoppedAt,
      stats: { ...stats },
      laneState: laneState.map((lane) => ({ ...lane })),
      mandates: FIELD_MANDATES,
    };
  }

  async function runLane(lane) {
    if (!running) return;
    let company = null;
    try {
      const batch = store.pending(size);
      company =
        batch.find(
          (candidate) => !claims.has(candidate.id) && !worked.has(candidate.id),
        ) || null;
      if (!company) return;
      claims.add(company.id);
      worked.add(company.id);
      lane.state = 'working';
      lane.company = company.name;
      if (isBlocked()) return;
      const { patch = {}, notes = [] } = await enrich(company);
      const attribution = attributionFor({
        company,
        patch,
        mandateId: lane.mandate,
        laneId: lane.id,
        at: now(),
      });
      const owned = Object.keys(attribution.fields);
      store.update(company.id, {
        ...patch,
        evidence: {
          ...(patch.evidence || company.evidence || {}),
          swarm: attribution,
        },
      });
      lane.processed += 1;
      lane.filled += owned.length;
      lane.lastAt = now();
      lane.lastError = notes.length ? notes.join(' · ').slice(0, 300) : null;
      stats.processed += 1;
      stats.filled += owned.length;
    } catch (error) {
      stats.failures += 1;
      lane.lastError = error.message.slice(0, 300);
      if (company)
        store.update(company.id, {
          enrichAttempts: (company.enrichAttempts || 0) + 1,
          enrichError: error.message.slice(0, 600),
          enrichState:
            (company.enrichAttempts || 0) + 1 >= 3 ? 'blocked' : 'pending',
        });
    } finally {
      if (company) claims.delete(company.id);
      lane.state = 'idle';
      lane.company = null;
    }
  }

  /** One pass: every lane takes one company, then the pass reports. */
  async function cycle() {
    if (!running) return { skipped: true, reason: 'not-running' };
    if (isBlocked()) return { skipped: true, reason: 'single-agent-enriching' };
    const active = ++generation;
    worked.clear();
    await Promise.all(
      laneState.map((lane, index) =>
        sleep(index * jitterMs).then(() => runLane(lane)),
      ),
    );
    if (active === generation) {
      stats.cycles += 1;
      stats.lastCycleAt = now();
    }
    return {
      cycle: stats.cycles,
      processed: stats.processed,
      filled: stats.filled,
      failures: stats.failures,
    };
  }

  function start() {
    if (!running) {
      running = true;
      stats.startedAt = now();
      stoppedAt = null;
      store.log?.(
        'swarm',
        'info',
        `Meute d’enrichissement démarrée (${size} couloirs).`,
      );
    }
    return status();
  }

  function stop() {
    running = false;
    stoppedAt = now();
    for (const lane of laneState) {
      lane.state = 'idle';
      lane.company = null;
    }
    store.log?.('swarm', 'info', 'Meute arrêtée.');
    return status();
  }

  return { status, cycle, start, stop, claims };
}
