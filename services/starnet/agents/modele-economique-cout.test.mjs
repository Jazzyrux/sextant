import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCostTracker, summarizeCosts } from './modele-economique-cout.js';

test('createCostTracker returns tracker with all required methods', () => {
  const tracker = createCostTracker();
  assert.equal(typeof tracker.recordInput, 'function');
  assert.equal(typeof tracker.recordOutput, 'function');
  assert.equal(typeof tracker.startModel, 'function');
  assert.equal(typeof tracker.endModel, 'function');
  assert.equal(typeof tracker.addCompute, 'function');
  assert.equal(typeof tracker.snapshot, 'function');
});

test('recordInput measures string bytes correctly (UTF-16 2 bytes per char)', () => {
  const tracker = createCostTracker();
  tracker.recordInput('hello'); // 5 chars * 2 = 10 bytes
  const snap = tracker.snapshot();
  assert.equal(snap.inputBytes, 10);
});

test('recordInput measures Buffer bytes correctly', () => {
  const tracker = createCostTracker();
  const buf = Buffer.from('abc'); // 3 bytes
  tracker.recordInput(buf);
  const snap = tracker.snapshot();
  assert.equal(snap.inputBytes, 3);
});

test('recordInput measures Uint8Array bytes correctly', () => {
  const tracker = createCostTracker();
  const arr = new Uint8Array([1, 2, 3, 4]); // 4 bytes
  tracker.recordInput(arr);
  const snap = tracker.snapshot();
  assert.equal(snap.inputBytes, 4);
});

test('recordOutput measures string bytes correctly', () => {
  const tracker = createCostTracker();
  tracker.recordOutput('world'); // 5 chars * 2 = 10 bytes
  const snap = tracker.snapshot();
  assert.equal(snap.outputBytes, 10);
});

test('startModel and endModel record tokens and model latency', () => {
  const tracker = createCostTracker();
  tracker.startModel();
  // minimal delay to ensure measurable latency
  const start = Date.now();
  while (Date.now() - start < 1) {}
  tracker.endModel(100, 50);
  const snap = tracker.snapshot();
  assert.equal(snap.modelInputTokens, 100);
  assert.equal(snap.modelOutputTokens, 50);
  assert.equal(snap.modelTotalTokens, 150);
  assert.ok(snap.modelLatencyMs >= 0);
});

test('addCompute accumulates compute time', () => {
  const tracker = createCostTracker();
  tracker.addCompute(10);
  tracker.addCompute(20);
  const snap = tracker.snapshot();
  assert.equal(snap.computeMs, 30);
});

test('snapshot returns frozen object with all expected fields', () => {
  const tracker = createCostTracker();
  tracker.recordInput('in');
  tracker.recordOutput('out');
  tracker.startModel();
  tracker.endModel(1, 2);
  tracker.addCompute(5);
  const snap = tracker.snapshot();
  assert.ok(Object.isFrozen(snap));
  assert.ok('timestamp' in snap);
  assert.ok('totalLatencyMs' in snap);
  assert.ok('computeMs' in snap);
  assert.ok('modelLatencyMs' in snap);
  assert.ok('inputBytes' in snap);
  assert.ok('outputBytes' in snap);
  assert.ok('totalBytes' in snap);
  assert.ok('modelInputTokens' in snap);
  assert.ok('modelOutputTokens' in snap);
  assert.ok('modelTotalTokens' in snap);
  // verify types
  assert.equal(typeof snap.timestamp, 'number');
  assert.equal(typeof snap.totalLatencyMs, 'number');
  assert.equal(typeof snap.computeMs, 'number');
  assert.equal(typeof snap.modelLatencyMs, 'number');
  assert.equal(typeof snap.inputBytes, 'number');
  assert.equal(typeof snap.outputBytes, 'number');
  assert.equal(typeof snap.totalBytes, 'number');
  assert.equal(typeof snap.modelInputTokens, 'number');
  assert.equal(typeof snap.modelOutputTokens, 'number');
  assert.equal(typeof snap.modelTotalTokens, 'number');
});

test('snapshot reflects recorded data accurately', () => {
  const tracker = createCostTracker();
  tracker.recordInput('ab'); // 4 bytes
  tracker.recordOutput('cde'); // 6 bytes
  tracker.addCompute(7);
  tracker.startModel();
  tracker.endModel(3, 4);
  const snap = tracker.snapshot();
  assert.equal(snap.inputBytes, 4);
  assert.equal(snap.outputBytes, 6);
  assert.equal(snap.totalBytes, 10);
  assert.equal(snap.computeMs, 7);
  assert.equal(snap.modelInputTokens, 3);
  assert.equal(snap.modelOutputTokens, 4);
  assert.equal(snap.modelTotalTokens, 7);
});

test('summarizeCosts with empty array returns zero summary', () => {
  const summary = summarizeCosts([]);
  assert.equal(summary.count, 0);
  assert.equal(summary.totalLatencyMs, 0);
  assert.equal(summary.avgLatencyMs, 0);
  assert.equal(summary.p50LatencyMs, 0);
  assert.equal(summary.p95LatencyMs, 0);
  assert.equal(summary.p99LatencyMs, 0);
  assert.equal(summary.totalComputeMs, 0);
  assert.equal(summary.avgComputeMs, 0);
  assert.equal(summary.totalModelLatencyMs, 0);
  assert.equal(summary.avgModelLatencyMs, 0);
  assert.equal(summary.totalInputBytes, 0);
  assert.equal(summary.totalOutputBytes, 0);
  assert.equal(summary.totalBytes, 0);
  assert.equal(summary.avgBytesPerCall, 0);
  assert.equal(summary.totalModelInputTokens, 0);
  assert.equal(summary.totalModelOutputTokens, 0);
  assert.equal(summary.totalModelTokens, 0);
  assert.equal(summary.avgTokensPerCall, 0);
  assert.ok(Object.isFrozen(summary));
});

test('summarizeCosts aggregates multiple snapshots correctly', () => {
  const snapshots = [
    {
      timestamp: 1000,
      totalLatencyMs: 100,
      computeMs: 10,
      modelLatencyMs: 80,
      inputBytes: 100,
      outputBytes: 200,
      totalBytes: 300,
      modelInputTokens: 50,
      modelOutputTokens: 30,
      modelTotalTokens: 80,
    },
    {
      timestamp: 2000,
      totalLatencyMs: 200,
      computeMs: 20,
      modelLatencyMs: 150,
      inputBytes: 150,
      outputBytes: 250,
      totalBytes: 400,
      modelInputTokens: 60,
      modelOutputTokens: 40,
      modelTotalTokens: 100,
    },
  ];
  const summary = summarizeCosts(snapshots);
  assert.equal(summary.count, 2);
  assert.equal(summary.totalLatencyMs, 300);
  assert.equal(summary.avgLatencyMs, 150);
  assert.equal(summary.totalComputeMs, 30);
  assert.equal(summary.avgComputeMs, 15);
  assert.equal(summary.totalModelLatencyMs, 230);
  assert.equal(summary.avgModelLatencyMs, 115);
  assert.equal(summary.totalInputBytes, 250);
  assert.equal(summary.totalOutputBytes, 450);
  assert.equal(summary.totalBytes, 700);
  assert.equal(summary.avgBytesPerCall, 350);
  assert.equal(summary.totalModelInputTokens, 110);
  assert.equal(summary.totalModelOutputTokens, 70);
  assert.equal(summary.totalModelTokens, 180);
  assert.equal(summary.avgTokensPerCall, 90);
  assert.ok(Object.isFrozen(summary));
});

test('summarizeCosts calculates percentiles correctly', () => {
  // 10 snapshots with latencies 100, 200, ..., 1000
  const snapshots = Array.from({ length: 10 }, (_, i) => ({
    timestamp: 1000 + i,
    totalLatencyMs: (i + 1) * 100,
    computeMs: 0,
    modelLatencyMs: 0,
    inputBytes: 0,
    outputBytes: 0,
    totalBytes: 0,
    modelInputTokens: 0,
    modelOutputTokens: 0,
    modelTotalTokens: 0,
  }));
  const summary = summarizeCosts(snapshots);
  // p50 (median) of 10 elements: index floor(10*0.5)=5 -> 6th element (0-based 5) = 600
  assert.equal(summary.p50LatencyMs, 600);
  // p95: floor(10*0.95)=9 -> 10th element (index 9) = 1000
  assert.equal(summary.p95LatencyMs, 1000);
  // p99: floor(10*0.99)=9 -> 10th element = 1000
  assert.equal(summary.p99LatencyMs, 1000);
});
