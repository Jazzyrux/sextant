/**
 * Layer 1 — static settings read once at start.
 *
 * The archive policy comes from the environment. No decision is taken here.
 */
import { archiveSettings } from '../../services/starnet/agents/downloadArchive.js';

export const USER_AGENT =
  'Sextant/1.0 (bulk directory collector; contact@sextant.app)';

/** Without a complete bucket this is the local-only behaviour every install has. */
export function archivePolicy() {
  return archiveSettings();
}
