import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { listDatasets, trainingStaleness, writeTrainingSet } from './trainingSet.js';

/** A store that honours the cursor, as the real book does. */
function pagedStore(data) {
  return {
    query(sql, params = []) {
      if (/FROM agent_log/.test(sql)) {
        const after = /WHERE id > \?/.test(sql) ? Number(params[0]) || 0 : 0;
        return data.logs.filter((row) => row.id > after);
      }
      if (/FROM harvest_tasks/.test(sql)) {
        const after = /last_run_at > \?/.test(sql) ? Number(params[0]) || 0 : 0;
        return data.tasks.filter((row) => Number(row.last_run_at) > after);
      }
      return [];
    },
  };
}

const rowsOf = (root) =>
  ['train.jsonl', 'validation.jsonl'].flatMap((name) =>
    readFileSync(join(root, name), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line)),
  );

function fakeStore({ logs = [], tasks = [] } = {}) {
  return {
    query(sql) {
      if (/FROM agent_log/.test(sql)) return logs;
      if (/FROM harvest_tasks/.test(sql)) return tasks;
      return [];
    },
  };
}

const logs = Array.from({ length: 12 }, (_, index) => ({
  id: index + 1,
  agent: 'scout',
  level: 'info',
  message: `collecte ${index + 1} : 4 fiches importées`,
  at: 1_700_000_000_000 + index,
}));

const tasks = [
  {
    id: 'fr:annuaire',
    source: 'annuaire',
    label: 'Registre FR',
    status: 'done',
    found: 120,
    last_error: null,
    last_run_at: 1_700_000_500_000,
  },
];

function withRoot(run) {
  const root = mkdtempSync(join(tmpdir(), 'gev-training-'));
  try {
    return run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('le quart écrit son dataset depuis les traces, avec un manifeste', () => {
  withRoot((root) => {
    const written = writeTrainingSet({
      store: fakeStore({ logs, tasks }),
      root,
      skillsDirectory: join(root, 'aucune'),
      now: 1_700_000_900_000,
    });
    assert.equal(written.written, true);
    assert.ok(written.train + written.validation >= 12);
    assert.equal(written.traces, 12);
    assert.equal(written.outcomes, 1);

    const files = readdirSync(root).filter((name) => name.endsWith('.jsonl'));
    assert.deepEqual(files.sort(), ['train.jsonl', 'validation.jsonl']);
    assert.equal(listDatasets(root).length, 2);

    const train = readFileSync(join(root, 'train.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    assert.ok(train.every((record) => record.text));
    assert.ok(
      train.some((record) => record.kind === 'agent-trace'),
      'les traces de collecte entrent dans le jeu d’entraînement',
    );

    const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
    assert.equal(manifest.records.traces, 12);
    assert.equal(manifest.source.table, 'agent_log + harvest_tasks + .agents/skills');
  });
});

test('un manifeste plus vieux que la dernière trace est périmé', () => {
  withRoot((root) => {
    assert.equal(trainingStaleness({ root, latestTraceAt: 5 }).stale, true);
    writeTrainingSet({
      store: fakeStore({ logs, tasks }),
      root,
      skillsDirectory: join(root, 'aucune'),
      now: 1_700_000_900_000,
    });
    const before = trainingStaleness({ root, latestTraceAt: 1_700_000_500_000 });
    assert.equal(before.stale, false, 'une trace antérieure ne périme pas le dataset');
    assert.equal(before.known, true);
    const after = trainingStaleness({ root, latestTraceAt: 1_700_001_000_000 });
    assert.equal(after.stale, true, 'une trace postérieure le périme');
  });
});

test('un carnet sans trace ne produit pas de dataset vide', () => {
  withRoot((root) => {
    const refused = writeTrainingSet({
      store: fakeStore(),
      root,
      skillsDirectory: join(root, 'aucune'),
    });
    assert.equal(refused.written, false);
    assert.match(refused.reason, /dataset vide/);
    assert.equal(existsSync(join(root, 'train.jsonl')), false);
    assert.equal(listDatasets(root).length, 0);
  });
});

test('le dataset incrémental ajoute au lieu de repartir de zéro', () => {
  withRoot((root) => {
    const data = { logs: [...logs], tasks: [...tasks] };
    const store = pagedStore(data);
    const first = writeTrainingSet({
      store,
      root,
      skillsDirectory: join(root, 'aucune'),
      now: 1_700_000_900_000,
    });
    assert.equal(first.written, true);
    const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
    assert.equal(manifest.version, 2);
    assert.deepEqual(manifest.incremental, { full: true });
    assert.ok(manifest.cursor.logId >= 12, 'le curseur retient jusqu’où le carnet a été lu');

    const idsOf = (name) =>
      new Set(
        readFileSync(join(root, name), 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line).id),
      );
    const trainBefore = idsOf('train.jsonl');
    const validationBefore = idsOf('validation.jsonl');
    const splitOfGroup = new Map();
    for (const row of rowsOf(root)) splitOfGroup.set(row.group, validationBefore.has(row.id));
    const total = trainBefore.size + validationBefore.size;

    // Trois nouvelles traces : le passage suivant les ajoute, sans réécrire ni
    // redessiner la découpe. C'est ce qui fait que le corpus grandit au lieu de
    // glisser sur les 5 000 dernières lignes.
    data.logs.push(
      { id: 100, agent: 'scout', level: 'info', message: 'collecte 100 : 4 fiches importées', at: 1_700_000_006_000 },
      { id: 101, agent: 'scout', level: 'info', message: 'collecte 101 : 7 fiches importées', at: 1_700_000_007_000 },
      { id: 102, agent: 'scout', level: 'info', message: 'collecte 102 : 2 fiches importées', at: 1_700_000_008_000 },
    );
    const second = writeTrainingSet({
      store,
      root,
      skillsDirectory: join(root, 'aucune'),
      now: 1_700_010_000_000,
    });
    assert.equal(second.written, true);
    assert.equal(second.added.train + second.added.validation, 3);
    assert.equal(second.train + second.validation, total + 3);
    const trainAfter = idsOf('train.jsonl');
    const validationAfter = idsOf('validation.jsonl');
    for (const id of trainBefore)
      assert.ok(trainAfter.has(id), `${id} n’a pas bougé de l’entraînement`);
    for (const id of validationBefore)
      assert.ok(validationAfter.has(id), `${id} n’a pas bougé de la validation`);
    for (const row of rowsOf(root)) {
      // Un groupe nouveau peut atterrir d’un côté ou de l’autre ; un groupe
      // déjà vu ne bouge plus, sinon la validation cesse d’être tenue à part.
      if (!splitOfGroup.has(row.group)) continue;
      assert.equal(
        validationAfter.has(row.id),
        splitOfGroup.get(row.group),
        `le groupe ${row.group} a changé de découpe`,
      );
    }

    // Rien de neuf : le passage le dit, il ne réécrit pas mille lignes pour rien.
    const third = writeTrainingSet({
      store,
      root,
      skillsDirectory: join(root, 'aucune'),
      now: 1_700_020_000_000,
    });
    assert.equal(third.written, false);
    assert.equal(third.unchanged, true);
    assert.equal(rowsOf(root).length, total + 3);
  });
});
