import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as packs from './packs-hors-ligne-verifies.js';

describe('packs-hors-ligne-verifies exports', () => {
  it('expose les constantes attendues', () => {
    assert.equal(packs.PACK_VERSION, 1);
    assert.equal(packs.PACK_DIR, '.gev/packs');
  });

  it('expose les fonctions attendues', () => {
    assert.equal(typeof packs.createPack, 'function');
    assert.equal(typeof packs.savePack, 'function');
    assert.equal(typeof packs.loadPack, 'function');
    assert.equal(typeof packs.verifyPack, 'function');
    assert.equal(typeof packs.listPacks, 'function');
    assert.equal(typeof packs.removePack, 'function');
    assert.equal(typeof packs.packExists, 'function');
  });
});

describe('createPack', () => {
  it('crée un pack valide avec hash cohérent', () => {
    const questions = [{ id: 'q1', text: 'Test?', type: 'text' }];
    const pack = packs.createPack('fr', questions, { source: 'unit-test' });

    assert.equal(pack.country, 'FR');
    assert.equal(pack.version, packs.PACK_VERSION);
    assert.deepEqual(pack.questions, questions);
    assert.equal(pack.meta.source, 'unit-test');
    assert.ok(pack.meta.createdAt);
    assert.ok(pack.meta.hash);
    assert.equal(typeof pack.meta.hash, 'string');
    assert.equal(pack.meta.hash.length, 16);
  });

  it('génère un hash déterministe pour le même contenu', () => {
    const questions = [{ id: 'q1' }];
    const p1 = packs.createPack('be', questions);
    const p2 = packs.createPack('be', questions);
    assert.equal(p1.meta.hash, p2.meta.hash);
  });

  it('génère des hashs différents pour des questions différentes', () => {
    const p1 = packs.createPack('lu', [{ id: 'a' }]);
    const p2 = packs.createPack('lu', [{ id: 'b' }]);
    assert.notEqual(p1.meta.hash, p2.meta.hash);
  });
});

describe('verifyPack', () => {
  const validQuestions = [{ id: 'q1', text: 'Ok?', type: 'boolean' }];
  const validPack = packs.createPack('ch', validQuestions);

  it('valide un pack correct', () => {
    const res = packs.verifyPack(validPack);
    assert.equal(res.ok, true);
  });

  it('rejette un objet null', () => {
    const res = packs.verifyPack(null);
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'not an object');
  });

  it('rejette un pack version incorrecte', () => {
    const bad = { ...validPack, version: 999 };
    const res = packs.verifyPack(bad);
    assert.equal(res.ok, false);
    assert.match(res.reason, /version mismatch/);
  });

  it('rejette un pack sans country', () => {
    const bad = { ...validPack, country: undefined };
    const res = packs.verifyPack(bad);
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'missing country');
  });

  it('rejette un pack sans questions array', () => {
    const bad = { ...validPack, questions: 'not-an-array' };
    const res = packs.verifyPack(bad);
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'questions must be an array');
  });

  it('rejette un pack avec hash corrompu', () => {
    const bad = { ...validPack, meta: { ...validPack.meta, hash: 'deadbeefdeadbe' } };
    const res = packs.verifyPack(bad);
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'hash mismatch');
  });

  it('rejette un pack avec questions modifiées mais hash original', () => {
    const bad = { ...validPack, questions: [{ id: 'tampered' }] };
    const res = packs.verifyPack(bad);
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'hash mismatch');
  });
});
