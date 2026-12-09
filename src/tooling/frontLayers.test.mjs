import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  checkFrontLayers,
  importsOf,
  layerOf,
  readLayers,
} from '../../scripts/check-front-layers.mjs';

const layers = [
  { name: 'mechanics', paths: ['src/front/mechanics'] },
  { name: 'data', paths: ['src/front/data'] },
  { name: 'molecules', paths: ['src/front/molecules'] },
];

function fixture(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'gev-front-layers-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  execFileSync('git', ['init', '--quiet'], { cwd: root });
  const write = (name, source = '') => {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    writeFileSync(path.join(root, name), source);
  };
  write('scripts/front-layers.json', JSON.stringify(layers));
  return { root, write };
}

test('the declaration gives the layer order and the layer of a file', (t) => {
  const { root } = fixture(t);
  assert.deepEqual(
    readLayers(root).map((layer) => layer.name),
    ['mechanics', 'data', 'molecules'],
  );
  assert.equal(layerOf(layers, 'src/front/data/nautique/extract.ts').name, 'data');
  assert.equal(layerOf(layers, 'src/front/pages/home.tsx'), null);
});

test('the reader takes static imports, re-exports and literal dynamic imports', () => {
  assert.deepEqual(
    importsOf(
      "import a from './a';\nexport { b } from '@/b';\nexport * from './c';\nconst d = import('./d');\nconst other = 'not an import';",
    ),
    ['./a', '@/b', './c', './d'],
  );
});

test('a front module may import its layer and the layers below it', (t) => {
  const { root, write } = fixture(t);
  write('src/front/mechanics/calc.mjs', 'export const twice = (n) => n * 2;');
  write(
    'src/front/data/read.ts',
    "import { twice } from '../mechanics/calc.mjs';\nexport const read = () => twice(1);",
  );
  write(
    'src/front/molecules/card.tsx',
    "import { read } from '@/data/read';\nexport const Card = () => read();",
  );
  const result = checkFrontLayers(root);
  assert.deepEqual(result.errors, []);
  assert.equal(result.files, 3);
  assert.equal(result.edges, 2);
});

test('an import toward an upper layer fails and names the file and the import', (t) => {
  const { root, write } = fixture(t);
  write('src/front/molecules/card.tsx', 'export const Card = 1;');
  write(
    'src/front/mechanics/calc.mjs',
    "import { Card } from '../molecules/card';\nexport const twice = () => Card;",
  );
  const result = checkFrontLayers(root);
  assert.equal(result.errors.length, 1);
  assert.equal(
    result.errors[0],
    'src/front/mechanics/calc.mjs: layer mechanics imports upward into molecules: src/front/molecules/card.tsx (../molecules/card)',
  );
});

test('a module outside the declared layers fails, and a missing declaration stops the check', (t) => {
  const { root, write } = fixture(t);
  write('src/front/mechanics/calc.mjs', 'export const twice = (n) => n * 2;');
  write('src/front/pages/home.tsx', 'export const Home = () => null;');
  const result = checkFrontLayers(root);
  assert.deepEqual(result.errors, [
    'src/front/pages/home.tsx: front module outside a declared layer',
  ]);
  rmSync(path.join(root, 'scripts/front-layers.json'));
  assert.throws(() => readLayers(root), /Missing layer declaration/);
});
