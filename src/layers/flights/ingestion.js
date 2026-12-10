import {
  createAircraftIngestion,
  createAircraftFeed,
} from '../aircraft/ingestion.js';
import { ERROR_BACKOFF_INTERVAL } from './recordPolicy.js';

// Marks English the Layers panel translates when it shows the error. Kept
// local: this module stays free of browser globals (package boundaries).
const msg = (text) => text;

const staleMessage = (snapshot, stale) => {
  if (!stale) return null;
  if (snapshot.ageMs == null) return msg('Source snapshot time unavailable');
  return `Source snapshot ${Math.max(2, Math.round(snapshot.ageMs / 60_000))} min old`;
};

/** Own acquisition, cancellation, freshness and backoff independently of rendering. */
export function createIngestion(options) {
  return createAircraftIngestion({
    ...options,
    tag: 'Flights',
    describeStale: staleMessage,
    keepCoverage: true,
    errorBackoffMs: ERROR_BACKOFF_INTERVAL,
  });
}

/** Construct a fresh source lifetime and its refresh status. */
export function createFlightFeed(source) {
  return createAircraftFeed(source, { coverage: 'worldwide upstream snapshot' });
}
