/**
 * Economic model: measured cost per response.
 *
 * Tracks actual resource consumption per call: compute time, data transferred,
 * model tokens, and bandwidth. No estimates — only measurements captured
 * during each request/response cycle.
 */

import { performance } from 'node:perf_hooks';

const BYTES_PER_CHAR = 2; // UTF-16 in V8

/**
 * Create a new cost tracker for a single request/response cycle.
 * @returns {CostTracker}
 */
export function createCostTracker() {
  const start = performance.now();
  let inputBytes = 0;
  let outputBytes = 0;
  let modelInputTokens = 0;
  let modelOutputTokens = 0;
  let modelLatencyMs = 0;
  let computeStart = 0;
  let computeMs = 0;

  return {
    /**
     * Record the size of the incoming request payload.
     * @param {string|Buffer|Uint8Array} data
     */
    recordInput(data) {
      if (typeof data === 'string') {
        inputBytes += data.length * BYTES_PER_CHAR;
      } else if (Buffer.isBuffer(data)) {
        inputBytes += data.byteLength;
      } else if (data instanceof Uint8Array) {
        inputBytes += data.byteLength;
      }
    },

    /**
     * Record the size of the outgoing response payload.
     * @param {string|Buffer|Uint8Array} data
     */
    recordOutput(data) {
      if (typeof data === 'string') {
        outputBytes += data.length * BYTES_PER_CHAR;
      } else if (Buffer.isBuffer(data)) {
        outputBytes += data.byteLength;
      } else if (data instanceof Uint8Array) {
        outputBytes += data.byteLength;
      }
    },

    /**
     * Mark the start of model inference.
     */
    startModel() {
      computeStart = performance.now();
    },

    /**
     * Mark the end of model inference and record token counts.
     * @param {number} inputTokens
     * @param {number} outputTokens
     */
    endModel(inputTokens, outputTokens) {
      modelLatencyMs = performance.now() - computeStart;
      modelInputTokens = inputTokens;
      modelOutputTokens = outputTokens;
    },

    /**
     * Record arbitrary compute time (non-model).
     * @param {number} ms
     */
    addCompute(ms) {
      computeMs += ms;
    },

    /**
     * Finalize and return the measured cost snapshot.
     * @returns {CostSnapshot}
     */
    snapshot() {
      const totalMs = performance.now() - start;
      return Object.freeze({
        timestamp: Date.now(),
        totalLatencyMs: totalMs,
        computeMs,
        modelLatencyMs,
        inputBytes,
        outputBytes,
        totalBytes: inputBytes + outputBytes,
        modelInputTokens,
        modelOutputTokens,
        modelTotalTokens: modelInputTokens + modelOutputTokens,
      });
    },
  };
}

/**
 * Aggregate multiple snapshots into summary statistics.
 * @param {CostSnapshot[]} snapshots
 * @returns {CostSummary}
 */
export function summarizeCosts(snapshots) {
  if (snapshots.length === 0) {
    return Object.freeze({
      count: 0,
      totalLatencyMs: 0,
      avgLatencyMs: 0,
      p50LatencyMs: 0,
      p95LatencyMs: 0,
      p99LatencyMs: 0,
      totalComputeMs: 0,
      avgComputeMs: 0,
      totalModelLatencyMs: 0,
      avgModelLatencyMs: 0,
      totalInputBytes: 0,
      totalOutputBytes: 0,
      totalBytes: 0,
      avgBytesPerCall: 0,
      totalModelInputTokens: 0,
      totalModelOutputTokens: 0,
      totalModelTokens: 0,
      avgTokensPerCall: 0,
    });
  }

  const sortedLatency = snapshots.map(s => s.totalLatencyMs).sort((a, b) => a - b);
  const percentile = (arr, p) => arr[Math.min(Math.floor(arr.length * p), arr.length - 1)];

  const sums = snapshots.reduce(
    (acc, s) => {
      acc.totalLatencyMs += s.totalLatencyMs;
      acc.totalComputeMs += s.computeMs;
      acc.totalModelLatencyMs += s.modelLatencyMs;
      acc.totalInputBytes += s.inputBytes;
      acc.totalOutputBytes += s.outputBytes;
      acc.totalBytes += s.totalBytes;
      acc.totalModelInputTokens += s.modelInputTokens;
      acc.totalModelOutputTokens += s.modelOutputTokens;
      acc.totalModelTokens += s.modelTotalTokens;
      return acc;
    },
    {
      totalLatencyMs: 0,
      totalComputeMs: 0,
      totalModelLatencyMs: 0,
      totalInputBytes: 0,
      totalOutputBytes: 0,
      totalBytes: 0,
      totalModelInputTokens: 0,
      totalModelOutputTokens: 0,
      totalModelTokens: 0,
    }
  );

  const n = snapshots.length;
  return Object.freeze({
    count: n,
    totalLatencyMs: sums.totalLatencyMs,
    avgLatencyMs: sums.totalLatencyMs / n,
    p50LatencyMs: percentile(sortedLatency, 0.5),
    p95LatencyMs: percentile(sortedLatency, 0.95),
    p99LatencyMs: percentile(sortedLatency, 0.99),
    totalComputeMs: sums.totalComputeMs,
    avgComputeMs: sums.totalComputeMs / n,
    totalModelLatencyMs: sums.totalModelLatencyMs,
    avgModelLatencyMs: sums.totalModelLatencyMs / n,
    totalInputBytes: sums.totalInputBytes,
    totalOutputBytes: sums.totalOutputBytes,
    totalBytes: sums.totalBytes,
    avgBytesPerCall: sums.totalBytes / n,
    totalModelInputTokens: sums.totalModelInputTokens,
    totalModelOutputTokens: sums.totalModelOutputTokens,
    totalModelTokens: sums.totalModelTokens,
    avgTokensPerCall: sums.totalModelTokens / n,
  });
}

/**
 * @typedef {Object} CostTracker
 * @property {(data: string|Buffer|Uint8Array) => void} recordInput
 * @property {(data: string|Buffer|Uint8Array) => void} recordOutput
 * @property {() => void} startModel
 * @property {(inputTokens: number, outputTokens: number) => void} endModel
 * @property {(ms: number) => void} addCompute
 * @property {() => CostSnapshot} snapshot
 */

/**
 * @typedef {Object} CostSnapshot
 * @property {number} timestamp
 * @property {number} totalLatencyMs
 * @property {number} computeMs
 * @property {number} modelLatencyMs
 * @property {number} inputBytes
 * @property {number} outputBytes
 * @property {number} totalBytes
 * @property {number} modelInputTokens
 * @property {number} modelOutputTokens
 * @property {number} modelTotalTokens
 */

/**
 * @typedef {Object} CostSummary
 * @property {number} count
 * @property {number} totalLatencyMs
 * @property {number} avgLatencyMs
 * @property {number} p50LatencyMs
 * @property {number} p95LatencyMs
 * @property {number} p99LatencyMs
 * @property {number} totalComputeMs
 * @property {number} avgComputeMs
 * @property {number} totalModelLatencyMs
 * @property {number} avgModelLatencyMs
 * @property {number} totalInputBytes
 * @property {number} totalOutputBytes
 * @property {number} totalBytes
 * @property {number} avgBytesPerCall
 * @property {number} totalModelInputTokens
 * @property {number} totalModelOutputTokens
 * @property {number} totalModelTokens
 * @property {number} avgTokensPerCall
 */
