import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const script = await readFile(new URL('../public/atlas/ai-workspace.js', import.meta.url), 'utf8');

test('assistant local : capture le contexte vu et la couche affichée', () => {
  assert.match(script, /window\.ATLAS_MAP_REGISTRY\?\.onMap/);
  assert.match(script, /visibleLayers/);
  assert.match(script, /Couches affichées :/);
});

test('assistant local : une question libre lit la couche active de la zone', () => {
  const capture = script.slice(script.indexOf('function captureContext()'), script.indexOf('function contextPayload()'));
  assert.match(capture, /registryOn/);
  assert.match(capture, /visibleLayers/);
  const answer = script.slice(script.indexOf('const contextLayer = zoneLayers.find'), script.indexOf('const content = [', script.indexOf('const contextLayer = zoneLayers.find')));
  assert.match(answer, /zone-flux\?layer=/);
  assert.match(answer, /contextLayer \|\|/);
});
