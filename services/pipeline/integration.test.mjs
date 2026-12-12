/* La file d'intégration : les états, le bail, la reprise, et la traversée.
 *
 * Ces tests tiennent la règle plutôt que de la supposer : un travail ne sort
 * jamais de « en cours » sans résultat écrit, deux exécutions ne lisent pas la
 * même source, une relance ne refait pas un travail lu, et une exécution tuée
 * laisse le travail reprenable. Le publieur est injecté : aucun test n'appelle
 * le réseau.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  applyEvent,
  canClaim,
  checkResult,
  countsOf,
  jobForSource,
  JOB_STATES,
} from './domain/integration.mjs';
import { createIntegrationStore } from './repositories/integration.mjs';
import { createIntegration } from './services/integration.mjs';

const AT = '2026-12-12T10:00:00.000Z';

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'integration-'));
}

function clock(start = Date.parse(AT)) {
  let ms = start;
  return () => {
    const value = new Date(ms).toISOString();
    ms += 1000;
    return value;
  };
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function claimedJob(overrides = {}) {
  const { job } = jobForSource({ source: 'world-ports', at: AT });
  const verdict = applyEvent(job, { type: 'claim', owner: 'test', at: AT });
  assert.equal(verdict.ok, true);
  return { ...verdict.job, ...overrides };
}

/* ---- Le domaine ---- */

test('un travail naît en attente, ou refusé avec son motif daté', () => {
  const { ok, job } = jobForSource({ source: 'world-ports', at: AT });
  assert.equal(ok, true);
  assert.equal(job.statut, 'en-attente');
  assert.equal(job.ajouteLe, AT);
  assert.equal(job.resultat, null);
  assert.deepEqual(JOB_STATES, ['en-attente', 'en-cours', 'lu', 'refuse', 'echec']);

  const served = jobForSource({ source: 'nuclear', at: AT, served: true });
  assert.equal(served.job.statut, 'refuse');
  assert.match(served.job.motif, /sert déjà des données/);
  assert.match(served.job.motif, new RegExp(AT));

  const closed = jobForSource({
    source: 'sanctions',
    at: AT,
    entry: { access: 'key', license: 'X' },
  });
  assert.equal(closed.job.statut, 'refuse');
  assert.match(closed.job.motif, /« key »/);

  assert.equal(jobForSource({ source: '../../etc/passwd', at: AT }).code, 'SOURCE_INVALIDE');
});

test('un travail ne sort de « en cours » qu’avec le résultat de sa lecture', () => {
  const job = claimedJob();
  assert.equal(job.statut, 'en-cours');
  assert.equal(applyEvent(job, { type: 'settle', at: AT, result: null }).code, 'RESULTAT_INVALIDE');
  assert.equal(
    applyEvent(job, { type: 'settle', at: AT, result: { count: 'beaucoup', readAt: AT, file: 'f' } }).code,
    'RESULTAT_INVALIDE',
  );
  assert.equal(
    applyEvent(job, { type: 'settle', at: AT, result: { count: 3, file: 'f' } }).code,
    'RESULTAT_INVALIDE',
  );
  const waiting = jobForSource({ source: 'world-ports', at: AT }).job;
  assert.equal(
    applyEvent(waiting, {
      type: 'settle',
      at: AT,
      result: { count: 3, readAt: AT, file: 'public/data/layers/world-ports.json' },
    }).code,
    'STATUT_REFUSE',
  );
  const settled = applyEvent(job, {
    type: 'settle',
    at: AT,
    result: { count: 3807, readAt: AT, file: 'public/data/layers/world-ports.json' },
  });
  assert.equal(settled.ok, true);
  assert.equal(settled.job.statut, 'lu');
  assert.equal(settled.job.resultat.count, 3807);
  assert.equal(settled.job.bail, null);
  // Un travail lu est terminal : ni relance, ni second résultat.
  assert.equal(applyEvent(settled.job, { type: 'retry', at: AT }).code, 'DEJA_LU');
  assert.equal(
    applyEvent(settled.job, {
      type: 'settle',
      at: AT,
      result: { count: 1, readAt: AT, file: 'f' },
    }).code,
    'STATUT_REFUSE',
  );
});

test('un échec porte l’erreur réelle, un refus son motif', () => {
  const job = claimedJob();
  assert.equal(applyEvent(job, { type: 'fail', at: AT, error: '   ' }).code, 'ERREUR_ABSENTE');
  const failed = applyEvent(job, { type: 'fail', at: AT, error: 'ENOENT: publieur absent' });
  assert.equal(failed.job.statut, 'echec');
  assert.match(failed.job.erreur, /ENOENT: publieur absent/);
  assert.match(failed.job.erreur, new RegExp(AT));
  const retried = applyEvent(failed.job, { type: 'retry', at: AT });
  assert.equal(retried.job.statut, 'en-attente');
  assert.equal(retried.job.retenteLe, AT);

  assert.equal(applyEvent(job, { type: 'refuse', at: AT, motif: '' }).code, 'MOTIF_ABSENT');
  const refused = applyEvent(job, { type: 'refuse', at: AT, motif: 'couche non lisible ici' });
  assert.equal(refused.job.statut, 'refuse');
  assert.match(refused.job.motif, /couche non lisible ici.*2026-12-12T10:00:00\.000Z/);
});

test('le bail protège une lecture vivante et se périmé pour la reprendre', () => {
  const job = claimedJob({ bail: { owner: 'a', at: AT, expiresAt: '2026-12-12T10:15:00.000Z' } });
  assert.equal(canClaim(job, { now: Date.parse('2026-12-12T10:10:00.000Z') }).code, 'DEJA_EN_COURS');
  assert.equal(canClaim(job, { now: Date.parse('2026-12-12T10:16:00.000Z') }).ok, true);
  assert.equal(
    applyEvent(job, { type: 'claim', owner: 'b', at: '2026-12-12T10:16:00.000Z' }).job.bail.owner,
    'b',
  );
});

test('les comptes par état se lisent sur les travaux', () => {
  const jobs = [
    { statut: 'en-attente' },
    { statut: 'en-attente' },
    { statut: 'lu' },
    { statut: 'refuse' },
    { statut: 'echec' },
  ];
  assert.deepEqual(countsOf(jobs), {
    total: 5,
    'en-attente': 2,
    'en-cours': 0,
    lu: 1,
    refuse: 1,
    echec: 1,
  });
});

/* ---- Le magasin ---- */

test('deux exécutions simultanées ne prennent pas la même source', () => {
  const dir = tempDir();
  const store = createIntegrationStore({ dir });
  store.writeJob(jobForSource({ source: 'world-ports', at: AT }).job);
  const other = createIntegrationStore({ dir });
  const first = store.claim({ source: 'world-ports', owner: 'a', at: AT });
  assert.equal(first.ok, true);
  const second = other.claim({ source: 'world-ports', owner: 'b', at: AT });
  assert.equal(second.ok, false);
  assert.equal(second.code, 'DEJA_EN_COURS');
  // Un bail tenu par un autre n'est pas retiré par un relâchement.
  assert.equal(other.release({ source: 'world-ports', owner: 'b' }).code, 'BAIL_TIERS');
  assert.equal(store.claim({ source: 'world-ports', owner: 'c', at: AT }).ok, false);
  assert.equal(first.bail.owner, 'a');
});

test('un bail périmé se reprend : une exécution tuée ne perd pas le travail', () => {
  const dir = tempDir();
  const store = createIntegrationStore({ dir });
  store.writeJob(jobForSource({ source: 'world-ports', at: AT }).job);
  assert.equal(store.claim({ source: 'world-ports', owner: 'mort', at: AT }).ok, true);
  const later = '2026-12-12T11:00:00.000Z';
  const taken = store.claim({ source: 'world-ports', owner: 'vivant', at: later });
  assert.equal(taken.ok, true);
  assert.equal(taken.bail.owner, 'vivant');
  assert.equal(store.readJob('world-ports').statut, 'en-attente');
});

test('un travail inconnu ne se prend pas', () => {
  const store = createIntegrationStore({ dir: tempDir() });
  assert.equal(store.claim({ source: 'fantome', at: AT }).code, 'SOURCE_ABSENTE');
  assert.deepEqual(store.listJobs(), []);
});

/* ---- Le service, de bout en bout (publieur injecté) ---- */

function fixture() {
  const dir = tempDir();
  const snapshotDir = path.join(dir, 'qualification');
  const layersDir = path.join(dir, 'layers');
  writeJson(path.join(snapshotDir, 'index.json'), {
    version: 'qualification-snapshot/1',
    sources: [
      { source: 'world-ports', statut: 'qualifie', fiche: true },
      { source: 'nuclear', statut: 'qualifie', fiche: true },
      { source: 'a-revoir', statut: 'a-revoir', fiche: true },
    ],
  });
  writeJson(path.join(snapshotDir, 'world-ports.json'), {
    source: 'world-ports',
    forme: 'points',
    licence: 'U.S. Public Domain (NGA)',
    statut: 'qualifie',
  });
  writeJson(path.join(layersDir, 'index.json'), {
    layers: [{ id: 'nuclear', label: 'Nucleaire', count: 195, readAt: 1797035104014 }],
  });
  writeJson(path.join(layersDir, 'nuclear.json'), {
    ok: true,
    id: 'nuclear',
    count: 195,
    unit: 'reacteurs',
    license: 'CC BY 4.0',
    readAt: 1797035104014,
    points: [{ lat: 1, lon: 2 }],
  });
  const store = createIntegrationStore({ dir: path.join(dir, 'store') });
  return { dir, snapshotDir, layersDir, store };
}

test('la file prend les sources qualifiées non servies, et rien d’autre', () => {
  const { snapshotDir, layersDir, store } = fixture();
  const integration = createIntegration({
    store,
    snapshotDir,
    layersDir,
    publish: async () => {
      throw new Error('aucune publication ne doit avoir lieu ici');
    },
  });
  const first = integration.enqueue();
  assert.equal(first.ok, true);
  assert.deepEqual(first.compte, {
    lus: 2,
    crees: 1,
    refus: 1,
    deja: 0,
    horsQualification: 1,
  });
  assert.equal(first.counts['en-attente'], 1);
  assert.equal(first.counts.refuse, 1);
  assert.equal(store.readJob('world-ports').statut, 'en-attente');
  assert.equal(store.readJob('world-ports').licence, 'U.S. Public Domain (NGA)');
  assert.match(store.readJob('nuclear').motif, /sert déjà des données/);

  // Relancer l'ajout ne recrée rien : la file est idempotente.
  const again = integration.enqueue();
  assert.equal(again.compte.crees, 0);
  assert.equal(again.compte.deja, 2);
  assert.equal(again.counts.total, 2);
});

test('une source traverse la file jusqu’à la couche servie, une seule fois', async () => {
  const { snapshotDir, layersDir, store } = fixture();
  writeJson(path.join(layersDir, 'world-ports.json'), {
    ok: true,
    id: 'world-ports',
    label: 'World ports',
    count: 3807,
    unit: 'ports',
    license: 'U.S. Public Domain (NGA)',
    sourceUrl: 'https://example.test/WPI',
    readAt: 1797040000000,
    points: [{ lat: 1, lon: 2 }, { lat: 3, lon: 4 }],
    snapshot: { entry: 'world-ports', writtenAt: AT },
  });
  const published = [];
  const integration = createIntegration({
    store,
    snapshotDir,
    layersDir,
    now: clock(),
    publish: async ({ source }) => {
      published.push(source);
      return JSON.parse(fs.readFileSync(path.join(layersDir, `${source}.json`), 'utf8'));
    },
  });
  integration.enqueue();
  const run = await integration.run({ source: 'world-ports' });
  assert.equal(run.ok, true, JSON.stringify(run));
  assert.equal(run.job.statut, 'lu');
  assert.deepEqual(published, ['world-ports']);
  const result = store.readResult('world-ports');
  assert.equal(result.count, 3807);
  assert.equal(Date.parse(result.readAt), 1797040000000);
  assert.equal(result.file, 'public/data/layers/world-ports.json');
  // Le bail est rendu : le travail ne reste pas « en cours ».
  assert.deepEqual(fs.readdirSync(store.claimsDir), []);

  // Deuxième exécution : le travail est lu, il ne se rejoue pas.
  const second = await integration.run({ source: 'world-ports' });
  assert.equal(second.ok, false);
  assert.equal(second.code, 'DEJA_LU');
  assert.deepEqual(published, ['world-ports']);

  const fiche = integration.layer('world-ports');
  assert.equal(fiche.ok, true);
  assert.equal(fiche.couche.compte, 3807);
  assert.equal(fiche.couche.forme, 'ports');
  assert.equal(fiche.couche.licence, 'U.S. Public Domain (NGA)');
  assert.equal(fiche.couche.lueLe, 1797040000000);
  assert.equal(fiche.couche.fichier, 'public/data/layers/world-ports.json');
});

test('une source muette passe en échec avec l’erreur, et se relance', async () => {
  const { snapshotDir, layersDir, store } = fixture();
  writeJson(path.join(layersDir, 'world-ports.json'), {
    ok: true,
    count: 3807,
    unit: 'ports',
    readAt: 1797040000000,
    points: [],
  });
  let attempt = 0;
  const integration = createIntegration({
    store,
    snapshotDir,
    layersDir,
    now: clock(),
    publish: async () => {
      attempt += 1;
      if (attempt === 1) throw new Error('ENOENT: scripts/build-layer-snapshots.mjs');
      return JSON.parse(fs.readFileSync(path.join(layersDir, 'world-ports.json'), 'utf8'));
    },
  });
  integration.enqueue();
  const failed = await integration.run({ source: 'world-ports' });
  assert.equal(failed.ok, false);
  assert.equal(failed.job.statut, 'echec');
  assert.match(failed.job.erreur, /ENOENT: scripts\/build-layer-snapshots\.mjs/);
  assert.equal(store.readResult('world-ports'), null);
  assert.deepEqual(fs.readdirSync(store.claimsDir), []);

  // Un travail refusé par le publieur, lui, est refusé — pas en échec.
  assert.equal(integration.retry('world-ports').job.statut, 'en-attente');
  assert.equal((await integration.run({ source: 'world-ports' })).job.statut, 'lu');

  // Un travail refusé ne se lit pas : il se relance d'abord, jamais sur un bail.
  const refused = await integration.run({ source: 'nuclear' });
  assert.equal(refused.ok, false);
  assert.equal(refused.code, 'STATUT_REFUSE');
  assert.deepEqual(fs.readdirSync(store.claimsDir), []);
});

test('le publieur qui ne sait pas lire la source la refuse, avec son motif', async () => {
  const { snapshotDir, layersDir, store } = fixture();
  const integration = createIntegration({
    store,
    snapshotDir,
    layersDir,
    now: clock(),
    publish: async () => ({
      ok: false,
      refus: true,
      message: 'couche non lisible ici : waterways',
    }),
  });
  integration.enqueue();
  const run = await integration.run({ source: 'world-ports' });
  assert.equal(run.ok, false);
  assert.equal(run.job.statut, 'refuse');
  assert.match(run.job.motif, /couche non lisible ici : waterways/);
  assert.match(run.job.motif, /2026-12-12T10:00:\d\d\.000Z/);
  assert.equal(store.readResult('world-ports'), null);
});

test('un relevé sans compte ne devient pas un résultat', async () => {
  const { snapshotDir, layersDir, store } = fixture();
  const integration = createIntegration({
    store,
    snapshotDir,
    layersDir,
    now: clock(),
    publish: async () => ({ ok: true, unit: 'ports', readAt: 1797040000000, points: [] }),
  });
  integration.enqueue();
  const run = await integration.run({ source: 'world-ports' });
  assert.equal(run.ok, false);
  assert.equal(run.job.statut, 'echec');
  assert.match(run.job.erreur, /compte/);
  assert.equal(store.readResult('world-ports'), null);
});

test('une exécution sans source prend le premier travail en attente', async () => {
  const { snapshotDir, layersDir, store } = fixture();
  writeJson(path.join(layersDir, 'world-ports.json'), {
    ok: true,
    count: 3807,
    unit: 'ports',
    readAt: 1797040000000,
    points: [],
  });
  const integration = createIntegration({
    store,
    snapshotDir,
    layersDir,
    now: clock(),
    publish: async () =>
      JSON.parse(fs.readFileSync(path.join(layersDir, 'world-ports.json'), 'utf8')),
  });
  assert.equal((await integration.run()).code, 'FILE_VIDE');
  integration.enqueue();
  const run = await integration.run();
  assert.equal(run.ok, true);
  assert.equal(run.job.source, 'world-ports');
  assert.equal((await integration.run()).code, 'FILE_VIDE');
});

test('un résultat faux ne s’écrit jamais', () => {
  assert.equal(checkResult({ count: 1, readAt: AT, file: 'f' }).ok, true);
  assert.equal(checkResult({ count: -1, readAt: AT, file: 'f' }).ok, false);
  assert.equal(checkResult({ count: 1, readAt: 'hier', file: 'f' }).ok, false);
  assert.equal(checkResult({ count: 1, readAt: AT, file: '' }).ok, false);
});
