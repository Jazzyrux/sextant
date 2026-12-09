/**
 * Layer 1 — the local stores.
 *
 * Opens the business book (progress only) and the download cache. A missing
 * database is not an error here: each opener returns null.
 */
import { openBusinessStore } from '../../services/starnet/agents/store.js';
import { openDownloadStore } from '../../services/starnet/agents/downloadStore.js';

/** The local book, opened for progress only: a failure must not stop a download. */
export function progressStore() {
  try {
    return openBusinessStore();
  } catch {
    return null;
  }
}

/** The local SQL cache: a failure opens it read-only-ish, never a crash. */
export function downloadCache() {
  try {
    return openDownloadStore();
  } catch {
    return null;
  }
}
