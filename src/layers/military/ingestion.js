import {
  createAircraftIngestion,
  createAircraftFeed,
} from '../aircraft/ingestion.js';
import { ERROR_BACKOFF_INTERVAL } from './recordPolicy.js';

// Marks English the Layers panel translates when it shows the error. Kept
// local: this module stays free of browser globals (package boundaries).
const msg = (text) => text;

const staleMessage = (snapshot) =>
  snapshot.reason ||
  (snapshot.freshness === 'unknown'
    ? msg('Source snapshot time unavailable')
    : null);

/** Own military source acquisition, cancellation, freshness and error backoff. */
export function createIngestion(options) {
  return createAircraftIngestion({
    ...options,
    tag: 'Military',
    describeStale: staleMessage,
    errorBackoffMs: ERROR_BACKOFF_INTERVAL,
  });
}

/** Construct an independent military source lifetime and status. */
export function createMilitaryFeed(source) {
  return createAircraftFeed(source);
}
