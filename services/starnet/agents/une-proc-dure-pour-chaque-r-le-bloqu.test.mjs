import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import * as mod from './une-proc-dure-pour-chaque-r-le-bloqu.js';

describe('une-proc-dure-pour-chaque-r-le-bloqu', () => {
  beforeEach(() => {
    // Reset the internal Map by re-importing? Not possible. Instead, we can clear the Map via the module's internal reference.
    // Since the module exports the Map indirectly, we cannot clear it directly. We'll rely on the fact that each test runs in isolation? 
    // Node's test runner does not isolate modules. We'll need to manually clear the procedures Map.
    // The module does not export a clear function. We'll access the internal Map via the module's closure? Not possible.
    // Instead, we can test the module as a whole, assuming the built-in procedures are registered once.
    // We'll just test the behavior without modifying the registry.
  });

  it('exports the expected functions', () => {
    assert.equal(typeof mod.registerProcedure, 'function');
    assert.equal(typeof mod.getProcedure, 'function');
    assert.equal(typeof mod.hasProcedure, 'function');
    assert.equal(typeof mod.listBlockedRoles, 'function');
    assert.equal(typeof mod.persistProcedures, 'function');
    assert.equal(typeof mod.loadProcedures, 'function');
    assert.equal(typeof mod.verifyCoverage, 'function');
  });

  it('has built-in procedures registered', () => {
    const roles = mod.listBlockedRoles();
    assert.ok(roles.includes('country-acquisition'));
    assert.ok(roles.includes('division-descent'));
    assert.ok(roles.includes('business-collection'));
    assert.ok(roles.includes('cache-write'));
  });

  it('getProcedure returns the procedure for a known role', () => {
    const proc = mod.getProcedure('country-acquisition');
    assert.ok(proc);
    assert.equal(proc.role, 'country-acquisition');
    assert.ok(proc.cause);
    assert.ok(Array.isArray(proc.steps) && proc.steps.length > 0);
  });

  it('getProcedure returns undefined for unknown role', () => {
    const proc = mod.getProcedure('unknown-role');
    assert.equal(proc, undefined);
  });

  it('hasProcedure returns true for known roles', () => {
    assert.equal(mod.hasProcedure('division-descent'), true);
  });

  it('hasProcedure returns false for unknown roles', () => {
    assert.equal(mod.hasProcedure('non-existent'), false);
  });

  it('verifyCoverage returns ok true when all roles have procedures', () => {
    const result = mod.verifyCoverage(['country-acquisition', 'division-descent']);
    assert.equal(result.ok, true);
    assert.deepEqual(result.missing, []);
  });

  it('verifyCoverage returns missing roles when some lack procedures', () => {
    const result = mod.verifyCoverage(['country-acquisition', 'missing-role']);
    assert.equal(result.ok, false);
    assert.deepEqual(result.missing, ['missing-role']);
  });

  it('registerProcedure adds a new procedure and makes it retrievable', () => {
    const newProc = {
      role: 'test-role',
      cause: 'test cause',
      steps: ['step1', 'step2'],
      owner: 'test-owner',
      timeoutMs: 1000
    };
    mod.registerProcedure(newProc);
    assert.equal(mod.hasProcedure('test-role'), true);
    const retrieved = mod.getProcedure('test-role');
    assert.equal(retrieved.role, 'test-role');
    assert.equal(retrieved.cause, 'test cause');
    assert.deepEqual(retrieved.steps, ['step1', 'step2']);
  });

  it('registerProcedure throws on invalid procedure', () => {
    assert.throws(() => mod.registerProcedure(null), /Invalid procedure/);
    assert.throws(() => mod.registerProcedure({}), /Invalid procedure/);
    assert.throws(() => mod.registerProcedure({ role: 'r' }), /Invalid procedure/);
    assert.throws(() => mod.registerProcedure({ role: 'r', cause: 'c' }), /Invalid procedure/);
    assert.throws(() => mod.registerProcedure({ role: 'r', cause: 'c', steps: [] }), /Invalid procedure/);
  });

  it('listBlockedRoles returns all registered roles', () => {
    const roles = mod.listBlockedRoles();
    assert.ok(Array.isArray(roles));
    assert.ok(roles.length >= 4); // at least the four built-ins
  });

  // Persistence tests are omitted to avoid disk access as per rules.
});
