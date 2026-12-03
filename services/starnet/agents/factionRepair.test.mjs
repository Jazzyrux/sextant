import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  REPAIR_MAX_ATTEMPTS,
  diagnose,
  readRepairLedger,
  recordRepair,
  repairsOf,
  signatureOf,
} from './factionRepair.js';

test('une panne de transport, une archive et un accès sont trois familles', () => {
  const network = diagnose('fetch failed (ECONNRESET)');
  assert.equal(network.family, 'reseau');
  assert.equal(network.module, 'services/starnet/agents/fetchPublic.js');
  assert.equal(network.repairable, true);
  assert.equal(network.needsHuman, false);

  const archive = diagnose('répertoire central absent (fichier tronqué ou pas un ZIP)');
  assert.equal(archive.family, 'archive');
  assert.equal(archive.module, 'services/starnet/agents/zipArchive.js');

  // Une archive chiffrée demande un mot de passe : c'est un accès, pas un
  // problème de deflate, et aucun module ne peut le lever.
  const password = diagnose('archive chiffrée : FR.csv demande un mot de passe');
  assert.equal(password.family, 'acces');
  assert.equal(password.module, null);
  assert.equal(password.repairable, false);
  assert.equal(password.needsHuman, true);

  const mcp = diagnose('Serveur MCP : aucun outil exposé');
  assert.equal(mcp.family, 'mcp');
  assert.equal(mcp.module, 'services/starnet/agents/mcpClient.js');

  // Un message qu'aucune famille ne reconnaît n'invente pas une réparation.
  assert.equal(diagnose('2 fiche(s) sans coordonnées').family, null);
  assert.equal(diagnose(''), null);
});

test('la signature est stable : deux hôtes et deux codes sont la même panne', () => {
  const left = signatureOf('fetch failed on https://a.example/1 — HTTP 503');
  const right = signatureOf('fetch failed on https://b.example/2 — HTTP 502');
  assert.equal(left, right);
  assert.notEqual(left, signatureOf('archive chiffrée'));
  assert.match(left, /^[a-z0-9-]+$/);
});

test('le journal retient les tentatives et nomme la voie épuisée', () => {
  const dir = mkdtempSync(join(tmpdir(), 'repair-ledger-'));
  try {
    const file = join(dir, 'repairs.json');
    assert.deepEqual(readRepairLedger(file), { version: 1, signatures: {} });
    for (let attempt = 1; attempt <= REPAIR_MAX_ATTEMPTS; attempt += 1) {
      const state = recordRepair(
        file,
        {
          signature: 'fetch-failed',
          family: 'reseau',
          module: 'services/starnet/agents/fetchPublic.js',
          country: 'FR',
          factionRole: 'recensement',
          ok: false,
          detail: `tentative ${attempt}`,
        },
        { now: attempt * 1_000 },
      );
      assert.equal(state.attempts, attempt);
      assert.equal(state.exhausted, attempt >= REPAIR_MAX_ATTEMPTS);
    }
    const ledger = readRepairLedger(file);
    assert.equal(ledger.signatures['fetch-failed'].attempts.length, REPAIR_MAX_ATTEMPTS);
    assert.equal(repairsOf(ledger, 'fetch-failed').lastAt, REPAIR_MAX_ATTEMPTS * 1_000);
    assert.equal(repairsOf(ledger, 'jamais-vu').attempts, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
