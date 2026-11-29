/**
 * Blocked role procedures registry.
 *
 * Any role that is pending or blocked must have its procedure written,
 * otherwise the shift repairs the symptom without naming the cause.
 * This module provides a minimal registry to declare, retrieve and verify
 * unblocking procedures for each role.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const PROCEDURE_CACHE = '.gev/blocked-roles';

function cachePath(name) {
  return resolve(process.env.GEV_BLOCKED_ROLE_DIR || PROCEDURE_CACHE, name);
}

function ensureCacheDir() {
  const dir = resolve(process.env.GEV_BLOCKED_ROLE_DIR || PROCEDURE_CACHE);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
}

/**
 * @typedef {Object} BlockedRoleProcedure
 * @property {string} role - The role identifier (e.g., 'country-acquisition', 'division-descent')
 * @property {string} cause - Root cause description (why the role blocks)
 * @property {string[]} steps - Ordered steps to unblock the role
 * @property {string} [owner] - Agent or team responsible for executing the procedure
 * @property {number} [timeoutMs] - Maximum expected duration for the procedure
 */

/** @type {Map<string, BlockedRoleProcedure>} */
const procedures = new Map();

/**
 * Register a procedure for a blocked role.
 * @param {BlockedRoleProcedure} proc
 * @returns {void}
 */
export function registerProcedure(proc) {
  if (!proc || !proc.role || !proc.cause || !Array.isArray(proc.steps) || proc.steps.length === 0) {
    throw new Error('Invalid procedure: role, cause, and non-empty steps are required');
  }
  procedures.set(proc.role, Object.freeze({ ...proc }));
}

/**
 * Retrieve the procedure for a blocked role.
 * @param {string} role
 * @returns {BlockedRoleProcedure | undefined}
 */
export function getProcedure(role) {
  return procedures.get(role);
}

/**
 * Check if a role has a registered unblocking procedure.
 * @param {string} role
 * @returns {boolean}
 */
export function hasProcedure(role) {
  return procedures.has(role);
}

/**
 * List all registered blocked roles.
 * @returns {string[]}
 */
export function listBlockedRoles() {
  return Array.from(procedures.keys());
}

/**
 * Persist all registered procedures to disk (JSON lines).
 * @returns {Promise<void>}
 */
export async function persistProcedures() {
  ensureCacheDir();
  const file = cachePath('procedures.jsonl');
  const lines = Array.from(procedures.values()).map(p => JSON.stringify(p));
  writeFileSync(file, lines.join('\n') + '\n', 'utf8');
}

/**
 * Load procedures from disk (JSON lines).
 * @returns {Promise<void>}
 */
export async function loadProcedures() {
  const file = cachePath('procedures.jsonl');
  if (!existsSync(file)) return;
  const content = readFileSync(file, 'utf8');
  for (const line of content.trim().split('\n')) {
    if (!line) continue;
    try {
      const proc = JSON.parse(line);
      if (proc && proc.role) {
        procedures.set(proc.role, Object.freeze(proc));
      }
    } catch {
      // ignore malformed lines
    }
  }
}

/**
 * Verify that every blocked role in a given set has a procedure.
 * @param {Iterable<string>} blockedRoles
 * @returns {{ ok: boolean; missing: string[] }}
 */
export function verifyCoverage(blockedRoles) {
  const missing = [];
  for (const role of blockedRoles) {
    if (!procedures.has(role)) missing.push(role);
  }
  return { ok: missing.length === 0, missing };
}

// Built-in procedures for known blocked roles in the acquisition army
registerProcedure({
  role: 'country-acquisition',
  cause: 'No national register available for download; agent cannot bootstrap',
  steps: [
    'Descend administrative ladder: state/region → department/county → city → neighbourhood',
    'Use OpenStreetMap Overpass to discover containers at each level',
    'As last resort, collect named businesses inside a container via OSM',
    'Mark all OSM-sourced records as partial, low confidence, never a complete census'
  ],
  owner: 'country-acquisition-agent',
  timeoutMs: 300000
});

registerProcedure({
  role: 'division-descent',
  cause: 'Overpass endpoint unavailable or rate-limited',
  steps: [
    'Try next Overpass endpoint in rotation',
    'Fall back to static GeoJSON sources (Natural Earth, countries-states-cities)',
    'Cache successful responses locally under .gev/divisions',
    'If all sources fail, mark division as unavailable and continue with next'
  ],
  owner: 'division-descent-agent',
  timeoutMs: 120000
});

registerProcedure({
  role: 'business-collection',
  cause: 'OSM is not a company register; data is incomplete and low confidence',
  steps: [
    'Only collect businesses when no official register exists for the container',
    'Tag every record with source=osm, confidence=low, partial=true',
    'Never count OSM records toward national census completeness',
    'Log collection scope (container id, query used) for auditability'
  ],
  owner: 'business-collection-agent',
  timeoutMs: 180000
});

registerProcedure({
  role: 'cache-write',
  cause: 'Cache directory missing or not writable',
  steps: [
    'Ensure GEV_DIVISION_DIR or GEV_BLOCKED_ROLE_DIR env var points to writable path',
    'Create directory recursively with mkdirSync(recursive: true)',
    'Verify write permission with a test file',
    'On persistent failure, fall back to in-memory only and emit warning'
  ],
  owner: 'infrastructure',
  timeoutMs: 10000
});
