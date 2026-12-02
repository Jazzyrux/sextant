import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  GLOBAL_INTEGRATION_TEAM,
  INTEGRATION_TEAM_ROLES,
  assignIntegrationCandidates,
  integrationStatus,
  integrationTeam,
  readIntegrationState,
  runIntegrationCycle,
} from './integrationArmy.js';

const countries = [
  { country: 'FR', name: 'France' },
  { country: 'US', name: 'United States' },
];

const mcp = [
  {
    id: 'io.example/france-data',
    name: 'io.example/france-data',
    title: 'France Data',
    description: 'Registre français public',
    tags: ['france', 'data'],
    url: 'https://example.test/mcp/fr',
    kind: 'remote',
  },
  {
    id: 'io.example/world-db',
    name: 'io.example/world-db',
    title: 'World Database',
    description: 'Base internationale',
    tags: ['database'],
    url: 'https://example.test/mcp/db',
    kind: 'remote',
  },
];

const inventory = [
  {
    id: 'register:fr',
    family: 'registers',
    label: 'Registre national français',
    country: 'FR',
    status: 'verified',
    endpoint: 'https://example.test/fr',
    licence: 'open',
  },
  {
    id: 'register:us',
    family: 'registers',
    label: 'US register',
    country: 'US',
    status: 'api-ready',
    endpoint: 'https://example.test/us',
    licence: null,
  },
];

test('the integration army creates one integration-only team per country', () => {
  const directory = mkdtempSync(join(tmpdir(), 'integration-army-'));
  const file = join(directory, 'integration.json');
  try {
    const result = assignIntegrationCandidates({
      file,
      mcpServers: mcp,
      sourceEntries: inventory,
      datasets: [],
      countries,
      now: 100,
    });
    assert.equal(result.added, 4);
    const state = readIntegrationState(file);
    assert.deepEqual(
      state.teams.FR.roles,
      [...INTEGRATION_TEAM_ROLES],
    );
    assert.equal(state.teams.FR.focus, 'data-integration');
    assert.equal(state.teams.FR.candidates.length, 2);
    assert.equal(state.teams.US.candidates.length, 1);
    assert.equal(
      state.teams[GLOBAL_INTEGRATION_TEAM].candidates.length,
      1,
    );
    assert.ok(
      state.teams.FR.candidates.some((candidate) => candidate.kind === 'mcp'),
    );
    assert.ok(
      state.teams.FR.candidates.some(
        (candidate) => candidate.kind === 'source',
      ),
    );
    assert.ok(
      state.teams.FR.candidates.every(
        (candidate) => candidate.status === 'queued',
      ),
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('a bare language tag does not become a country assignment', () => {
  const directory = mkdtempSync(join(tmpdir(), 'integration-language-'));
  const file = join(directory, 'integration.json');
  try {
    const result = assignIntegrationCandidates({
      file,
      mcpServers: [
        {
          id: 'io.example/spanish-language',
          name: 'Spanish language helper',
          title: 'Spanish language helper',
          description: 'Traducción y lenguaje',
          tags: ['es'],
          url: 'https://example.test/mcp/language',
        },
      ],
      sourceEntries: [],
      datasets: [],
      countries,
      now: 100,
    });
    assert.equal(result.added, 1);
    const state = readIntegrationState(file);
    assert.equal(
      state.teams.FR.candidates.length + state.teams.US.candidates.length,
      0,
    );
    assert.equal(
      state.teams[GLOBAL_INTEGRATION_TEAM].candidates.length,
      1,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('a country team reviews a candidate, then really integrates a readable dataset', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'integration-cycle-'));
  const file = join(directory, 'integration.json');
  const previous = process.env.GEV_MACRO_COUNTRIES_DIR;
  process.env.GEV_MACRO_COUNTRIES_DIR = join(directory, 'macro');
  try {
    assignIntegrationCandidates({
      file,
      mcpServers: mcp,
      sourceEntries: inventory,
      datasets: [],
      countries,
      now: 100,
    });
    const csv = 'commune,lat,lon,population\nParis,48.8566,2.3522,2145906\nLyon,45.764,4.8357,522969\n';
    const fetchImpl = async () =>
      new Response(csv, {
        status: 200,
        headers: { 'content-type': 'text/csv' },
      });
    const first = await runIntegrationCycle({
      file,
      now: 1_000,
      intervalMs: 60_000,
      limitTeams: 1,
      limitCandidates: 2,
      countries,
      mcpServers: [],
      sourceEntries: [],
      datasets: [],
      fetchImpl,
    });
    assert.equal(first.selected, 1);
    const afterFirst = readIntegrationState(file);
    const fr = afterFirst.teams.FR;
    assert.ok(
      fr.candidates.some((candidate) => candidate.status === 'integrated'),
    );
    const integrated = fr.candidates.find(
      (candidate) => candidate.status === 'integrated',
    );
    assert.equal(integrated.points, 2);
    assert.ok(
      fr.candidates.some(
        (candidate) => candidate.status === 'needs-connector',
      ),
    );
    assert.ok(
      fr.candidates.every((candidate) => candidate.status !== 'ready'),
    );

    const second = await runIntegrationCycle({
      file,
      now: 70_000,
      intervalMs: 60_000,
      limitTeams: 3,
      limitCandidates: 2,
      countries,
      mcpServers: [],
      sourceEntries: [],
      datasets: [],
      fetchImpl,
    });
    // FR has nothing left to review, so only the US and global teams are due.
    assert.equal(second.selected, 2);
    const afterSecond = readIntegrationState(file);
    assert.ok(
      afterSecond.teams.US.candidates.some(
        (candidate) => candidate.status === 'integrated',
      ),
    );
    const status = integrationStatus({ file });
    assert.equal(status.teams, 3);
    assert.equal(status.countries, 2);
    assert.ok(status.integrated >= 2);
    assert.ok(status.queued + status.reviewing + status.needsConnector > 0);
    assert.equal(
      integrationTeam(file, 'FR').candidates.length,
      2,
    );
  } finally {
    if (previous === undefined) delete process.env.GEV_MACRO_COUNTRIES_DIR;
    else process.env.GEV_MACRO_COUNTRIES_DIR = previous;
    rmSync(directory, { recursive: true, force: true });
  }
});

test('un serveur MCP qui ne répond pas retourne dans la file au lieu d’être parqué', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'integration-retry-'));
  const file = join(directory, 'integration.json');
  try {
    assignIntegrationCandidates({
      file,
      mcpServers: [mcp[1]],
      sourceEntries: [],
      datasets: [],
      countries,
      now: 100,
    });
    // A deadline is not a verdict about the server: parking it as "needs a
    // connector" is what froze 880 of 2152 candidates forever.
    const fetchImpl = () =>
      Promise.reject(Object.assign(new Error('timeout'), { name: 'TimeoutError' }));
    await runIntegrationCycle({
      file,
      now: 1_000,
      intervalMs: 60_000,
      limitTeams: 2,
      limitCandidates: 1,
      countries,
      mcpServers: [],
      sourceEntries: [],
      datasets: [],
      fetchImpl,
    });
    const state = readIntegrationState(file);
    const candidate = Object.values(state.teams)
      .flatMap((team) => team.candidates || [])
      .find((entry) => entry.kind === 'mcp');
    assert.equal(candidate.status, 'queued');
    assert.equal(candidate.verdict, 'transient');
    assert.ok(candidate.retryAt > 1_000);
    assert.match(candidate.reason, /nouvel essai 1/);
    // It is not available now, but it is not given up either.
    const status = integrationStatus({ file, now: 1_001 });
    assert.equal(status.retrying, 1);
    assert.equal(status.queued, 0);
    assert.ok(status.needsConnector >= 0);
    // The cycle says when it ran and how long it took, in the file: a state
    // without a cycle is what used to hide a stuck army for hours.
    assert.equal(state.lastCycle.ok, true);
    assert.equal(state.lastCycle.selected, 1);
    assert.ok(state.lastCycle.ms >= 0);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('duplicate candidates are not added twice', () => {
  const directory = mkdtempSync(join(tmpdir(), 'integration-dedupe-'));
  const file = join(directory, 'integration.json');
  try {
    assignIntegrationCandidates({
      file,
      mcpServers: mcp,
      sourceEntries: inventory,
      datasets: [],
      countries,
      now: 100,
    });
    const second = assignIntegrationCandidates({
      file,
      mcpServers: mcp,
      sourceEntries: inventory,
      datasets: [],
      countries,
      now: 200,
    });
    assert.equal(second.added, 0);
    assert.equal(readIntegrationState(file).assigned, 4);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
