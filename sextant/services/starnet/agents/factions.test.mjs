import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  FACTION_ROLES,
  buildFactionRoster,
  factionsStatus,
  factionColor,
  flagEmoji,
  readFactionState,
  retryDelay,
  runFactionCycle,
  selectFactions,
  withBookCountries,
} from './factions.js';
import { DOSSIER_LEVELS, ladderAgents } from './dossierLevels.js';

const now = 1_700_000_000_000;
const HOUR = 3_600_000;

const plan = [
  {
    country: 'ZZ',
    name: 'Nowhere',
    register: null,
    registerAccess: null,
    completePossible: false,
  },
];

function acquisitionState(next = now + 6 * HOUR) {
  return {
    countries: {
      ZZ: {
        census: {
          status: 'partial',
          imported: 5,
          nextAttemptAt: next,
        },
        macro: {
          status: 'partial',
          nextAttemptAt: next,
        },
      },
    },
  };
}

test('a faction keeps its own flag and crew colour', () => {
  assert.equal(flagEmoji('FR'), '🇫🇷');
  assert.equal(flagEmoji('ZZ'), '🇿🇿');
  assert.equal(factionColor('FR'), factionColor('fr'));
  assert.notEqual(factionColor('FR'), factionColor('US'));
  const roster = buildFactionRoster(plan);
  assert.equal(roster.length, 1);
  assert.equal(roster[0].flag, '🇿🇿');
  assert.equal(roster[0].name, 'Nowhere');
});

test('the retry delay grows and is capped at one hour', () => {
  assert.equal(retryDelay(1), 2 * 60_000);
  assert.equal(retryDelay(2), 4 * 60_000);
  assert.equal(retryDelay(9), 60 * 60_000);
});

test('a failed role is rescheduled, not dropped, and the state is kept', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'factions-'));
  const stateFile = join(directory, 'factions.json');
  try {
    const result = await runFactionCycle({
      stateFile,
      roster: buildFactionRoster(plan),
      acquisition: acquisitionState(),
      book: { ZZ: { fiches: 3, located: 2, enriched: 0 } },
      integration: { countryTable: [] },
      only: 'ZZ',
      limitFactions: 1,
      now,
      requeue: () => ({ requeued: true, targets: ['census', 'macro'] }),
      explore: async () => {
        throw new Error('registre indisponible');
      },
      agents: {
        runHarvestCycle: async () => ({ processed: 1, written: 2, errors: [] }),
        runEnrichCycle: async () => ({ processed: 1 }),
      },
    });
    assert.equal(result.selected, 1);

    const state = readFactionState(stateFile);
    const faction = state.factions.ZZ;
    assert.ok(faction, 'the faction was written');
    const jurisdictions = faction.roles.juridictions;
    assert.equal(jurisdictions.status, 'retrying');
    assert.equal(jurisdictions.failures, 1);
    assert.match(jurisdictions.lastError, /registre indisponible/);
    assert.equal(jurisdictions.nextAttemptAt, now + 2 * 60_000);
    // A relaunch of the acquisition half is not counted as a failed role.
    const census = faction.roles.recensement;
    assert.equal(census.status, 'retrying');
    assert.equal(census.failures, 0);
    assert.match(census.lastResult, /relance demandée/);
    assert.ok(faction.revivals >= 1);
    assert.ok(faction.mission, 'the faction says what it is doing');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('a faction without any source is reported blocked, not invented', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'factions-blocked-'));
  const stateFile = join(directory, 'factions.json');
  try {
    await runFactionCycle({
      stateFile,
      roster: buildFactionRoster(plan),
      acquisition: { countries: {} },
      book: {},
      integration: { countryTable: [] },
      only: 'ZZ',
      limitFactions: 1,
      now,
      requeue: () => ({ requeued: false, reason: 'rien à relancer' }),
      explore: async () => {
        throw new Error('aucun catalogue');
      },
      agents: {
        runHarvestCycle: async () => ({ skipped: true }),
        runEnrichCycle: async () => ({ skipped: true }),
      },
    });
    const faction = readFactionState(stateFile).factions.ZZ;
    assert.equal(faction.roles.veille.status, 'retrying');
    assert.match(faction.roles.veille.lastError, /absent de la file/);
    assert.equal(faction.roles.sources.status, 'blocked');
    const status = factionsStatus({
      state: readFactionState(stateFile),
      roster: buildFactionRoster(plan),
      acquisition: { countriesStatus: [] },
      book: {},
      running: true,
      now,
    });
    assert.equal(status.countries, 1);
    assert.equal(status.factions[0].country, 'ZZ');
    assert.equal(status.factions[0].status, 'retrying');
    assert.equal(status.roles.length, FACTION_ROLES.length);
    assert.match(status.note, /jamais une couverture/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('a country with fiches but no import plan still gets a faction', () => {
  const roster = [
    { country: 'FR', name: 'France' },
    { country: 'NO', name: 'Norvège' },
  ];
  const raised = withBookCountries(roster, {
    FR: { fiches: 4465 },
    MX: { fiches: 72194 },
    ZZ: { fiches: 0 },
  });
  assert.deepEqual(
    raised.map((entry) => entry.country),
    ['FR', 'MX', 'NO'],
    'raised from the book, sorted, without duplicating the plan',
  );
  const mexico = raised.find((entry) => entry.country === 'MX');
  assert.equal(mexico.fromBook, true);
  assert.ok(mexico.flag.length > 0);
  // A country with zero fiches is not a team: there would be nothing to read.
  assert.ok(!raised.some((entry) => entry.country === 'ZZ'));
});

test('a country without a connector is served before the others', () => {
  const state = { factions: {} };
  const roster = [
    { country: 'AA', name: 'AA' },
    { country: 'BB', name: 'BB' },
  ];
  const selected = selectFactions(roster, state, { limit: 1, now: 1_000 });
  const first = selected[0]?.entry.country;
  // Both are idle at first; give one of them a learned register and check the
  // other comes first next time.
  state.factions[first] = state.factions[first] || {};
  const pending = first === 'AA' ? 'BB' : 'AA';
  state.factions[first].roles = { connecteurs: { status: 'ok' } };
  state.factions[pending] = { ...(state.factions[pending] || {}), roles: {} };
  const second = selectFactions(roster, state, { limit: 1, now: 2_000 });
  assert.equal(
    second[0]?.entry.country,
    pending,
    'the country with no connector goes first',
  );
});

test('the depth ladder names roles that actually run', () => {
  assert.ok(DOSSIER_LEVELS.length === 3);
  for (const level of DOSSIER_LEVELS) {
    assert.ok(level.roles.length > 0, `niveau ${level.level} sans rôle`);
    for (const role of level.roles) {
      const real = FACTION_ROLES.find((entry) => entry.id === role.id);
      assert.ok(real, `niveau ${level.level} déclare « ${role.id} », rôle inexistant`);
      assert.equal(role.label, real.label);
      assert.equal(role.mission, real.mission);
      assert.ok(role.power >= 1);
    }
  }
  const ids = new Set(ladderAgents().map((agent) => agent.id));
  for (const id of ids)
    assert.ok(
      FACTION_ROLES.some((role) => role.id === id),
      `${id} n'existe pas dans les factions`,
    );
});

test('the connector role exists and is not left to JARVIS hands', () => {
  const connectors = FACTION_ROLES.find((role) => role.id === 'connecteurs');
  assert.ok(connectors, 'a faction must be able to learn its register');
  assert.equal(connectors.kind, 'network');
  assert.ok(connectors.weight > 0);
  assert.equal(
    connectors.cadenceMs >= 3_600_000,
    true,
    'learning a register is a slow pass, not a per-visit crawl',
  );
  // Two passes on the same country would race on the recipe file.
  assert.ok(connectors.mission.includes('recette'));
});

test('progress counts roles that answered, never a national coverage', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'factions-progress-'));
  const stateFile = join(directory, 'factions.json');
  try {
    await runFactionCycle({
      stateFile,
      roster: buildFactionRoster(plan),
      acquisition: acquisitionState(now + 30_000),
      book: { ZZ: { fiches: 9, located: 5, enriched: 2 } },
      integration: {
        countryTable: [{ country: 'ZZ', candidates: 4, integrated: 1 }],
      },
      only: 'ZZ',
      limitFactions: 1,
      now,
      requeue: () => ({ requeued: false, reason: 'trop récent' }),
      explore: async () => ({
        lastVisited: 2,
        total: 6,
        counts: { unknown: 4 },
      }),
      agents: {
        runHarvestCycle: async () => ({ processed: 1, written: 3, errors: [] }),
        runEnrichCycle: async () => ({ processed: 1 }),
      },
    });
    const status = factionsStatus({
      state: readFactionState(stateFile),
      roster: buildFactionRoster(plan),
      acquisition: {
        countriesStatus: [
          { country: 'ZZ', census: { status: 'partial', imported: 5 } },
        ],
      },
      book: { ZZ: { fiches: 9, located: 5, enriched: 2 } },
      running: false,
      now,
    });
    assert.ok(status.progress > 0);
    assert.ok(status.progress < 100, 'role progress is not a coverage claim');
    assert.equal(status.factions[0].rolesDone, 5);
    assert.equal(status.factions[0].fiches, 9);
    assert.equal(status.factions[0].status, 'idle');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
