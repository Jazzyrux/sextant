import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { majorityClass, readModel, tokenize, trainLocalModel } from './localModel.js';

function withRoot(run) {
  const root = mkdtempSync(join(tmpdir(), 'gev-model-'));
  try {
    return run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function record(id, agent, text) {
  return JSON.stringify({ id, kind: 'agent-trace', agent, text, modality: 'text' });
}

function writeDataset(root, records, validation = []) {
  writeFileSync(join(root, 'train.jsonl'), `${records.join('\n')}\n`, 'utf8');
  writeFileSync(join(root, 'validation.jsonl'), validation.length ? `${validation.join('\n')}\n` : '', 'utf8');
}

test('le modèle apprend la signature des traces et le dit', () => {
  withRoot((root) => {
    const train = [];
    const validation = [];
    for (let index = 0; index < 30; index += 1) {
      train.push(record(`s${index}`, 'scout', `scout importe le registre ${index} fiches importées`));
      train.push(record(`b${index}`, 'batisseur', `batisseur réveille la faction ${index} pays réveillé`));
      validation.push(record(`vs${index}`, 'scout', 'registre importé fiches importées'));
    }
    writeDataset(root, train, validation);
    const result = trainLocalModel({ root, now: 1_700_000_000_000 });
    assert.equal(result.trained, true);
    assert.ok(result.accuracy >= 0.6, `précision mesurée : ${result.accuracy}`);
    const model = readModel(root);
    assert.equal(model.kind, 'naive-bayes-agent-classifier');
    assert.deepEqual(model.labels.sort(), ['batisseur', 'scout']);
    assert.equal(model.trainedAt, new Date(1_700_000_000_000).toISOString());
  });
});

test('un dataset minuscule est refusé, pas entraîné', () => {
  withRoot((root) => {
    writeDataset(root, [record('a', 'scout', 'trois mots ici')]);
    const result = trainLocalModel({ root });
    assert.equal(result.trained, false);
    assert.match(result.reason, /trop peu/);
    assert.equal(readModel(root), null);
  });
});

test('un dataset sans traces est refusé', () => {
  withRoot((root) => {
    const result = trainLocalModel({ root });
    assert.equal(result.trained, false);
    assert.match(result.reason, /aucun dataset/);
  });
});

test('les jetons sont normalisés, pas devinés', () => {
  assert.deepEqual(tokenize('Le Registre FR: 1 383 fiches'), ['le', 'registre', 'fr', '383', 'fiches']);
});

test('la précision est rendue vérifiable : classe majoritaire et vraies erreurs', () => {
  withRoot((root) => {
    // Deux étiquettes, exactement le même vocabulaire : le modèle ne peut pas
    // les distinguer, donc il répond toujours la première. Une précision de
    // 50 % ici n'est pas un modèle, c'est la classe majoritaire — et le rapport
    // doit le dire, pas le cacher derrière un pourcentage rond.
    const train = [];
    const validation = [];
    for (let index = 0; index < 20; index += 1) {
      train.push(record(`a${index}`, 'alpha', 'mots partagés identiques ici'));
      train.push(record(`b${index}`, 'beta', 'mots partagés identiques ici'));
      validation.push(record(`va${index}`, 'alpha', 'mots partagés identiques ici'));
      validation.push(record(`vb${index}`, 'beta', 'mots partagés identiques ici'));
    }
    writeDataset(root, train, validation);
    const result = trainLocalModel({ root });
    assert.equal(result.trained, true);
    assert.deepEqual(
      majorityClass(validation.map((line) => JSON.parse(line))),
      { label: 'alpha', count: 20, share: 0.5 },
    );
    assert.equal(result.baseline.share, 0.5);
    assert.equal(result.accuracy, 0.5);
    assert.equal(result.lift, 0);
    assert.equal(result.beatsBaseline, false);
    // Les erreurs sont montrées, pas résumées : ce que le modèle a répondu et
    // sur quel texte, pour qu'on puisse juger le chiffre au lieu d'y croire.
    // Un même texte répété ne compte qu'une fois : six copies d'une erreur ne
    // font pas six erreurs.
    assert.equal(result.errors.length, 1);
    assert.equal(result.errors[0].expected, 'beta');
    assert.equal(result.errors[0].predicted, 'alpha');
    assert.match(result.errors[0].excerpt, /mots partagés/);
    assert.equal(readModel(root).baseline.share, 0.5);
  });
});
