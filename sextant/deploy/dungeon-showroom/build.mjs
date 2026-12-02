import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Assemble the public dungeon showroom.
 *
 * - copies the real canvas engine (`src/ui/factionDungeon.js`) rather than a
 *   fork of it, so the page cannot drift from the app;
 * - trims one `/api/businesses/factions` snapshot to the fields the dungeon
 *   reads, and stamps it, so every number on the page has a date.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const OUT = join(HERE, 'public');
const SNAPSHOT =
  process.env.SNAPSHOT || join(ROOT, '.gev/factions-payload.json');

const payload = JSON.parse(readFileSync(SNAPSHOT, 'utf8'));

const slimRole = (role) => ({
  id: role.id,
  label: role.label,
  mission: role.mission,
  status: role.status,
  busy: !!role.busy,
  attempts: role.attempts,
  failures: role.failures,
  lastRunAt: role.lastRunAt,
  nextAttemptAt: role.nextAttemptAt,
  lastResult: role.lastResult,
  lastError: role.lastError,
  dependsOn: role.dependsOn || [],
});

const slimHelper = (helper) => ({
  id: helper.id,
  role: helper.role,
  kind: helper.kind,
  label: helper.label,
  mission: helper.mission,
  status: helper.status,
  reason: helper.reason,
  result: helper.result,
  error: helper.error,
});

const slimFaction = (faction) => ({
  country: faction.country,
  name: faction.name,
  flag: faction.flag,
  color: faction.color,
  status: faction.status,
  progress: faction.progress,
  rolesDone: faction.rolesDone,
  rolesTotal: faction.rolesTotal,
  cycle: faction.cycle,
  revivals: faction.revivals,
  lastRunAt: faction.lastRunAt,
  mission: faction.mission,
  nextAttemptAt: faction.nextAttemptAt,
  fiches: faction.fiches,
  located: faction.located,
  enriched: faction.enriched,
  runningRole: faction.runningRole,
  census: faction.census
    ? { status: faction.census.status, imported: faction.census.imported }
    : null,
  macro: faction.macro ? { status: faction.macro.status } : null,
  roles: (faction.roles || []).map(slimRole),
  jarvis: faction.jarvis
    ? {
        multiplier: faction.jarvis.multiplier,
        active: faction.jarvis.active,
        done: faction.jarvis.done,
        failed: faction.jarvis.failed,
        helpers: (faction.jarvis.helpers || []).map(slimHelper),
        decisions: (faction.jarvis.decisions || []).slice(-5),
      }
    : null,
});

const snapshot = {
  source: '/api/businesses/factions',
  snapshotAt: Date.now(),
  running: !!payload.running,
  countries: payload.countries,
  progress: payload.progress,
  revivals: payload.revivals,
  counts: payload.counts,
  jarvis: {
    active: payload.jarvis?.active || 0,
    maxPerRole: payload.jarvis?.maxPerRole || 3,
    maxPerFaction: payload.jarvis?.maxPerFaction || 12,
  },
  note: payload.note,
  factions: (payload.factions || []).map(slimFaction),
};

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
for (const file of ['index.html', 'styles.css', 'app.js']) {
  copyFileSync(join(HERE, file), join(OUT, file));
}
copyFileSync(
  join(ROOT, 'src/ui/factionDungeon.js'),
  join(OUT, 'factionDungeon.js'),
);
writeFileSync(join(OUT, 'factions.json'), `${JSON.stringify(snapshot)}\n`);
writeFileSync(join(OUT, 'robots.txt'), 'User-agent: *\nAllow: /\n');

console.log(
  `donjon construit : ${OUT} (${snapshot.factions.length} factions, instantané ${new Date(snapshot.snapshotAt).toISOString()})`,
);
