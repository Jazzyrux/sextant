import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));

/**
 * Write the AGENTS panel snapshot before Vite copies `public/`.
 *
 * The panel's eight polled routes read the local business book, which a
 * published site does not carry. The bulk registry needs no book and no
 * network, so the build writes `public/data/agent-ops.json` from it and Vite
 * copies it into `dist/`. Same build-only rule as the other snapshots.
 */
export function agentOpsSnapshotPlugin() {
  let written = false;
  return {
    name: 'agent-ops-snapshot',
    configResolved(config) {
      if (written || config.command !== 'build') return;
      written = true;
      execFileSync(
        process.execPath,
        ['scripts/export-agent-ops-snapshot.mjs'],
        { cwd: root, stdio: 'inherit' },
      );
    },
  };
}
