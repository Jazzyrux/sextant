// src/ui/commandPalette/model.test.mjs — the palette's search, ranking and
// keyboard-index rules, without a DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMMAND_GROUPS,
  foldSearchText,
  groupCommands,
  isSubsequence,
  matchScore,
  nextActiveIndex,
  optionId,
  rankCommands,
} from './model.js';

const command = (id, group, label, keywords) => ({
  id,
  group,
  label,
  keywords,
  run() {},
});

test('foldSearchText removes diacritics and case', () => {
  assert.equal(foldSearchText('Défibrillateurs'), 'defibrillateurs');
  assert.equal(foldSearchText('  Ёжик  '), 'ежик');
  assert.equal(foldSearchText(null), '');
});

test('isSubsequence accepts scattered characters and rejects reordering', () => {
  assert.equal(isSubsequence('lay', 'data layers'), true);
  assert.equal(isSubsequence('sly', 'data layers'), false);
  assert.equal(isSubsequence('', 'anything'), true);
});

test('matchScore ranks exact, prefix, word start and substring matches', () => {
  const exact = matchScore('layers', 'Layers');
  const prefix = matchScore('lay', 'Layers');
  const wordStart = matchScore('lay', 'Data Layers');
  const substring = matchScore('yer', 'Layers');
  const scattered = matchScore('lrs', 'Layers');

  assert.ok(exact > prefix);
  assert.ok(prefix > wordStart);
  assert.ok(wordStart > substring);
  assert.ok(substring > scattered);
  assert.equal(matchScore('zzz', 'Layers'), -1);
});

test('rankCommands finds accented labels and prefers the better match', () => {
  const commands = [
    command('layer:dams', 'layers', 'Dams'),
    command('layer:defib', 'layers', 'Défibrillateurs'),
    command('style:thermal', 'styles', 'Thermal'),
  ];
  assert.deepEqual(
    rankCommands(commands, 'defib').map((entry) => entry.id),
    ['layer:defib'],
  );
  assert.equal(rankCommands(commands, 'ther')[0].id, 'style:thermal');
  assert.deepEqual(rankCommands(commands, 'qqq'), []);
});

test('rankCommands keeps the declared order without a query, and limits', () => {
  const commands = [
    command('a', 'styles', 'Alpha'),
    command('b', 'panels', 'Beta'),
    command('c', 'layers', 'Gamma'),
  ];
  assert.deepEqual(
    rankCommands(commands, '').map((entry) => entry.id),
    ['a', 'b', 'c'],
  );
  assert.deepEqual(
    rankCommands(commands, '', { limit: 2 }).map((entry) => entry.id),
    ['a', 'b'],
  );
});

test('rankCommands also matches a command id kept as keywords', () => {
  const commands = [
    command(
      'layer:ais-live-vessels',
      'layers',
      'Live Vessels',
      'ais-live-vessels',
    ),
  ];
  assert.equal(rankCommands(commands, 'ais')[0].id, 'layer:ais-live-vessels');
});

test('groupCommands follows the declared group order', () => {
  const groups = groupCommands([
    command('layer:a', 'layers', 'A'),
    command('style:b', 'styles', 'B'),
    command('panel:c', 'panels', 'C'),
    command('other:d', 'other', 'D'),
  ]);
  assert.deepEqual(
    groups.map((entry) => entry.group),
    [...COMMAND_GROUPS, 'other'],
  );
  assert.deepEqual(
    groups.flatMap((entry) => entry.items.map((item) => item.id)),
    ['style:b', 'panel:c', 'layer:a', 'other:d'],
  );
});

test('nextActiveIndex wraps at both ends and reports no command', () => {
  assert.equal(nextActiveIndex(0, -1, 3), 2);
  assert.equal(nextActiveIndex(2, 1, 3), 0);
  assert.equal(nextActiveIndex(1, 1, 3), 2);
  assert.equal(nextActiveIndex(-1, 1, 3), 1);
  assert.equal(nextActiveIndex(0, 1, 0), -1);
});

test('optionId keeps a DOM-safe id', () => {
  assert.equal(
    optionId('layer:ais-live-vessels'),
    'command-palette-option-layer-ais-live-vessels',
  );
});
