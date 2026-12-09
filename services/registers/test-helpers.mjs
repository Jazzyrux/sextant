/**
 * Aides partagées des tests de l'API des registres.
 *
 * Aucune donnée de test n'est inventée : les tests lisent les fichiers réels de
 * chain/AO et chain/AU, et chaque fichier ouvre sa propre instance sur un port
 * éphémère pour qu'une suite ne dépende pas d'une autre.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createServer } from './server.mjs';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SOURCE_STATES = ['proven', 'partial', 'untested'];
export const STAGES = Object.freeze(['step1', 'step2', 'step3']);

/** Démarre l'API sur 127.0.0.1:0 et rend les appels HTTP prêts à l'emploi. */
export async function startApi() {
  const server = createServer({ root: REPO_ROOT });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  async function call(pathname, options) {
    const res = await fetch(base + pathname, options);
    const text = await res.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    return { status: res.status, headers: res.headers, body, text };
  }

  return {
    base,
    get: (pathname) => call(pathname),
    post: (pathname) => call(pathname, { method: 'POST' }),
    head: (pathname) => call(pathname, { method: 'HEAD' }),
    stop: () => new Promise((resolve) => server.close(resolve)),
  };
}

export function chainFileExists(iso2, name) {
  return fs.existsSync(path.join(REPO_ROOT, 'chain', iso2, name));
}

export function readChainJson(iso2, name) {
  return JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'chain', iso2, name), 'utf8'));
}

/**
 * L'état que les fichiers de `chain/<iso2>/` déclarent réellement.
 *
 * Le maillon atteint vient de la présence des fichiers, l'état et le plafond
 * sont lus dans le dossier pays. Un test qui compare l'API à ceci ne casse pas
 * quand un nouveau maillon est produit.
 */
export function chainState(iso2) {
  const hasStep2 = chainFileExists(iso2, 'step2-sources-validees.json');
  const hasStep3 = chainFileExists(iso2, 'step3-dossier.json');
  const steps = ['step1'];
  if (hasStep2) steps.push('step2');
  if (hasStep3) steps.push('step3');
  const step2 = hasStep2 ? readChainJson(iso2, 'step2-sources-validees.json') : null;
  const step3 = hasStep3 ? readChainJson(iso2, 'step3-dossier.json') : null;
  const ceiling = step3
    ? step3.state_ceiling_reached === true
      ? (step3.state ?? null)
      : (step2?.ceiling ?? null)
    : (step2?.ceiling ?? null);
  return {
    reached: steps[steps.length - 1],
    steps,
    complete: steps.length === STAGES.length,
    state: step3 ? (step3.state ?? null) : null,
    ceiling,
    hasStep2,
    hasStep3,
  };
}

export function assertErrorEnvelope(response, expectedStatus, expectedCode) {
  assert.equal(response.status, expectedStatus);
  assert.ok(response.body, 'une erreur doit rendre un corps JSON');
  assert.ok(response.body.error, 'enveloppe { error: … } attendue');
  assert.equal(typeof response.body.error.code, 'string');
  assert.equal(response.body.error.code, expectedCode);
  assert.equal(typeof response.body.error.message, 'string');
  assert.ok(response.body.error.message.length > 0);
  assert.ok('details' in response.body.error, 'details doit être présent, même null');
}
