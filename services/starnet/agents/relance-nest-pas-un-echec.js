/**
 * Role state tracking: a role waiting for its scheduled time is not a failure.
 * Only a role that is retrying (has failed and attempts again) counts as a blockage.
 */

export const RoleState = Object.freeze({
  /** Role is scheduled for future execution — not a failure. */
  WAITING: 'waiting',
  /** Role is currently executing. */
  RUNNING: 'running',
  /** Role completed successfully. */
  SUCCESS: 'success',
  /** Role failed and will not retry. */
  FAILED: 'failed',
  /** Role failed and is retrying — this IS a blockage. */
  RETRYING: 'retrying',
});

/**
 * Determines whether a role state represents a blockage (failure that retries).
 * @param {string} state - One of RoleState values.
 * @returns {boolean} True only for RETRYING state.
 */
export function isBlockage(state) {
  return state === RoleState.RETRYING;
}

/**
 * Determines whether a role state represents a transient wait (not a failure).
 * @param {string} state - One of RoleState values.
 * @returns {boolean} True for WAITING state.
 */
export function isWaiting(state) {
  return state === RoleState.WAITING;
}

/**
 * Classifies a role state into a high-level category.
 * @param {string} state - One of RoleState values.
 * @returns {'waiting' | 'active' | 'terminal' | 'blockage'}
 */
export function classifyState(state) {
  switch (state) {
    case RoleState.WAITING:
      return 'waiting';
    case RoleState.RUNNING:
      return 'active';
    case RoleState.SUCCESS:
    case RoleState.FAILED:
      return 'terminal';
    case RoleState.RETRYING:
      return 'blockage';
    default:
      throw new Error(`Unknown role state: ${state}`);
  }
}
