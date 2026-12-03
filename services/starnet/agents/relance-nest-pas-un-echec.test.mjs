import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { RoleState, isBlockage, isWaiting, classifyState } from './relance-nest-pas-un-echec.js';

describe('relance-nest-pas-un-echec', () => {
  describe('RoleState', () => {
    it('exports expected frozen states', () => {
      assert.equal(typeof RoleState, 'object');
      assert.equal(RoleState.WAITING, 'waiting');
      assert.equal(RoleState.RUNNING, 'running');
      assert.equal(RoleState.SUCCESS, 'success');
      assert.equal(RoleState.FAILED, 'failed');
      assert.equal(RoleState.RETRYING, 'retrying');
      assert.throws(() => { RoleState.WAITING = 'x'; }, /Cannot assign/);
    });
  });

  describe('isBlockage', () => {
    it('returns true only for RETRYING', () => {
      assert.equal(isBlockage(RoleState.RETRYING), true);
      assert.equal(isBlockage(RoleState.WAITING), false);
      assert.equal(isBlockage(RoleState.RUNNING), false);
      assert.equal(isBlockage(RoleState.SUCCESS), false);
      assert.equal(isBlockage(RoleState.FAILED), false);
    });

    it('returns false for unknown strings', () => {
      assert.equal(isBlockage('unknown'), false);
      assert.equal(isBlockage(''), false);
    });
  });

  describe('isWaiting', () => {
    it('returns true only for WAITING', () => {
      assert.equal(isWaiting(RoleState.WAITING), true);
      assert.equal(isWaiting(RoleState.RUNNING), false);
      assert.equal(isWaiting(RoleState.SUCCESS), false);
      assert.equal(isWaiting(RoleState.FAILED), false);
      assert.equal(isWaiting(RoleState.RETRYING), false);
    });

    it('returns false for unknown strings', () => {
      assert.equal(isWaiting('unknown'), false);
      assert.equal(isWaiting(''), false);
    });
  });

  describe('classifyState', () => {
    it('classifies WAITING as waiting', () => {
      assert.equal(classifyState(RoleState.WAITING), 'waiting');
    });

    it('classifies RUNNING as active', () => {
      assert.equal(classifyState(RoleState.RUNNING), 'active');
    });

    it('classifies SUCCESS and FAILED as terminal', () => {
      assert.equal(classifyState(RoleState.SUCCESS), 'terminal');
      assert.equal(classifyState(RoleState.FAILED), 'terminal');
    });

    it('classifies RETRYING as blockage', () => {
      assert.equal(classifyState(RoleState.RETRYING), 'blockage');
    });

    it('throws for unknown state', () => {
      assert.throws(() => classifyState('unknown'), /Unknown role state/);
      assert.throws(() => classifyState(''), /Unknown role state/);
    });
  });
});
