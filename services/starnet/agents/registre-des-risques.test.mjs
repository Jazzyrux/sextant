import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as riskModule from './registre-des-risques.js';

let originalEnv;
let tempDir;

beforeEach(() => {
  originalEnv = process.env.GEV_RISK_DIR;
  tempDir = mkdtempSync(join(tmpdir(), 'gev-risks-'));
  process.env.GEV_RISK_DIR = tempDir;
});

afterEach(() => {
  process.env.GEV_RISK_DIR = originalEnv;
  rmSync(tempDir, { recursive: true, force: true });
});

describe('registre-des-risques exports', () => {
  it('expose les fonctions attendues', () => {
    assert.equal(typeof riskModule.createRisk, 'function');
    assert.equal(typeof riskModule.addRisk, 'function');
    assert.equal(typeof riskModule.getRisk, 'function');
    assert.equal(typeof riskModule.listRisks, 'function');
    assert.equal(typeof riskModule.updateRisk, 'function');
    assert.equal(typeof riskModule.deleteRisk, 'function');
    assert.equal(typeof riskModule.clearRegister, 'function');
  });

  it('expose les constantes de validation', () => {
    assert.deepEqual(riskModule.RISK_STATUSES_LIST, ['open', 'monitoring', 'mitigated', 'closed']);
    assert.deepEqual(riskModule.PROBABILITY_LEVELS_LIST, ['low', 'medium', 'high']);
    assert.deepEqual(riskModule.IMPACT_LEVELS_LIST, ['low', 'medium', 'high', 'critical']);
  });
});

describe('createRisk', () => {
  it('crée un risque avec owner, indicator, plan et valeurs par défaut', () => {
    const risk = riskModule.createRisk('R1', {
      owner: 'Alice',
      indicator: 'Budget > 100k',
      plan: 'Réduire les coûts',
    });
    assert.equal(risk.key, 'R1');
    assert.equal(risk.owner, 'Alice');
    assert.equal(risk.indicator, 'Budget > 100k');
    assert.equal(risk.plan, 'Réduire les coûts');
    assert.equal(risk.status, 'open');
    assert.equal(risk.probability, 'medium');
    assert.equal(risk.impact, 'medium');
    assert.ok(risk.createdAt);
    assert.ok(risk.updatedAt);
    assert.deepEqual(risk.metadata, {});
  });

  it('accepte des valeurs personnalisées pour status, probability, impact, metadata', () => {
    const risk = riskModule.createRisk('R2', {
      owner: 'Bob',
      indicator: 'Délai dépassé',
      plan: 'Reprioriser',
      status: 'monitoring',
      probability: 'high',
      impact: 'critical',
      metadata: { source: 'meeting' },
    });
    assert.equal(risk.status, 'monitoring');
    assert.equal(risk.probability, 'high');
    assert.equal(risk.impact, 'critical');
    assert.deepEqual(risk.metadata, { source: 'meeting' });
  });

  it('rejette si owner manquant', () => {
    assert.throws(
      () => riskModule.createRisk('R3', { indicator: 'i', plan: 'p' }),
      /Risk must have an owner/
    );
  });

  it('rejette si indicator manquant', () => {
    assert.throws(
      () => riskModule.createRisk('R4', { owner: 'o', plan: 'p' }),
      /Risk must have an indicator/
    );
  });

  it('rejette si plan manquant', () => {
    assert.throws(
      () => riskModule.createRisk('R5', { owner: 'o', indicator: 'i' }),
      /Risk must have a plan/
    );
  });

  it('rejette un status invalide', () => {
    assert.throws(
      () => riskModule.createRisk('R6', { owner: 'o', indicator: 'i', plan: 'p', status: 'invalid' }),
      /Invalid status/
    );
  });

  it('rejette une probability invalide', () => {
    assert.throws(
      () => riskModule.createRisk('R7', { owner: 'o', indicator: 'i', plan: 'p', probability: 'very high' }),
      /Invalid probability/
    );
  });

  it('rejette un impact invalide', () => {
    assert.throws(
      () => riskModule.createRisk('R8', { owner: 'o', indicator: 'i', plan: 'p', impact: 'extreme' }),
      /Invalid impact/
    );
  });
});

describe('addRisk / getRisk / listRisks / updateRisk / deleteRisk / clearRegister', () => {
  it('ajoute et récupère un risque', () => {
    const created = riskModule.createRisk('R10', { owner: 'A', indicator: 'I', plan: 'P' });
    const added = riskModule.addRisk(created);
    assert.deepEqual(added, created);

    const fetched = riskModule.getRisk('R10');
    assert.deepEqual(fetched, added);
  });

  it('rejette l\'ajout d\'un risque avec clé existante', () => {
    const risk = riskModule.createRisk('R11', { owner: 'A', indicator: 'I', plan: 'P' });
    riskModule.addRisk(risk);
    assert.throws(
      () => riskModule.addRisk(risk),
      /already exists/
    );
  });

  it('retourne null pour une clé inconnue', () => {
    assert.equal(riskModule.getRisk('inconnu'), null);
  });

  it('liste tous les risques sans filtre', () => {
    riskModule.clearRegister();
    riskModule.addRisk(riskModule.createRisk('R20', { owner: 'A', indicator: 'I1', plan: 'P1' }));
    riskModule.addRisk(riskModule.createRisk('R21', { owner: 'B', indicator: 'I2', plan: 'P2' }));
    const all = riskModule.listRisks();
    assert.equal(all.length, 2);
  });

  it('filtre par status', () => {
    riskModule.clearRegister();
    riskModule.addRisk(riskModule.createRisk('R30', { owner: 'A', indicator: 'I', plan: 'P', status: 'open' }));
    riskModule.addRisk(riskModule.createRisk('R31', { owner: 'B', indicator: 'I', plan: 'P', status: 'closed' }));
    const open = riskModule.listRisks({ status: 'open' });
    assert.equal(open.length, 1);
    assert.equal(open[0].key, 'R30');
  });

  it('filtre par owner', () => {
    riskModule.clearRegister();
    riskModule.addRisk(riskModule.createRisk('R40', { owner: 'Alice', indicator: 'I', plan: 'P' }));
    riskModule.addRisk(riskModule.createRisk('R41', { owner: 'Bob', indicator: 'I', plan: 'P' }));
    const alice = riskModule.listRisks({ owner: 'Alice' });
    assert.equal(alice.length, 1);
    assert.equal(alice[0].key, 'R40');
  });

  it('filtre par probability', () => {
    riskModule.clearRegister();
    riskModule.addRisk(riskModule.createRisk('R50', { owner: 'A', indicator: 'I', plan: 'P', probability: 'low' }));
    riskModule.addRisk(riskModule.createRisk('R51', { owner: 'B', indicator: 'I', plan: 'P', probability: 'high' }));
    const high = riskModule.listRisks({ probability: 'high' });
    assert.equal(high.length, 1);
    assert.equal(high[0].key, 'R51');
  });

  it('filtre par impact', () => {
    riskModule.clearRegister();
    riskModule.addRisk(riskModule.createRisk('R60', { owner: 'A', indicator: 'I', plan: 'P', impact: 'low' }));
    riskModule.addRisk(riskModule.createRisk('R61', { owner: 'B', indicator: 'I', plan: 'P', impact: 'critical' }));
    const critical = riskModule.listRisks({ impact: 'critical' });
    assert.equal(critical.length, 1);
    assert.equal(critical[0].key, 'R61');
  });

  it('met à jour un risque existant', () => {
    riskModule.clearRegister();
    const added = riskModule.addRisk(riskModule.createRisk('R70', { owner: 'A', indicator: 'I', plan: 'P' }));
    const updated = riskModule.updateRisk('R70', { status: 'mitigated', owner: 'C' });
    assert.equal(updated.status, 'mitigated');
    assert.equal(updated.owner, 'C');
    assert.equal(updated.key, 'R70');
    assert.ok(updated.updatedAt > added.updatedAt);

    const fetched = riskModule.getRisk('R70');
    assert.equal(fetched.status, 'mitigated');
    assert.equal(fetched.owner, 'C');
  });

  it('rejette la mise à jour d\'un risque inexistant', () => {
    assert.throws(
      () => riskModule.updateRisk('inconnu', { status: 'closed' }),
      /not found/
    );
  });

  it('rejette une mise à jour invalide (status inconnu)', () => {
    riskModule.clearRegister();
    riskModule.addRisk(riskModule.createRisk('R80', { owner: 'A', indicator: 'I', plan: 'P' }));
    assert.throws(
      () => riskModule.updateRisk('R80', { status: 'invalid' }),
      /Invalid status/
    );
  });

  it('supprime un risque existant', () => {
    riskModule.clearRegister();
    riskModule.addRisk(riskModule.createRisk('R90', { owner: 'A', indicator: 'I', plan: 'P' }));
    assert.equal(riskModule.deleteRisk('R90'), true);
    assert.equal(riskModule.getRisk('R90'), null);
  });

  it('retourne false pour suppression d\'un risque inexistant', () => {
    assert.equal(riskModule.deleteRisk('inconnu'), false);
  });

  it('vide le registre', () => {
    riskModule.clearRegister();
    riskModule.addRisk(riskModule.createRisk('R100', { owner: 'A', indicator: 'I', plan: 'P' }));
    riskModule.clearRegister();
    assert.equal(riskModule.listRisks().length, 0);
  });
});
