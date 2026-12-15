// Exercise the local assistant without booting the globe or network services.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../../../public/atlas/experience-integration.js', import.meta.url), 'utf8');
const code = [
  source.slice(source.indexOf('const norm='), source.indexOf('const num=')),
  source.slice(source.indexOf('const button='), source.indexOf('const note=')),
  source.slice(source.indexOf('function assistantReply('), source.indexOf('function restoreCamera(')),
  'openAssistant',
].join('\n');

function fixture(pref = '') {
  const input = { value: '' }, send = {}, log = { scrollHeight: 200 };
  const quick = { dataset: { exiPrompt: 'Compare les zones' } };
  const chat = [], focused = [];
  const panel = {
    querySelector: (selector) => ({ '#exi-question': input, '#exi-ask': send })[selector],
    querySelectorAll: (selector) => selector === '[data-exi-prompt]' ? [quick] : [],
  };
  const context = {
    document: { getElementById: id => id === 'exi-chat' ? log : null },
    window: {}, chat, visible: [{}, {}], place: 'Paris', selected: null,
    labels: ['janvier'], month: 0, bind() {},
    points: ['York', 'New York'].map(name => ({ kind: 'city', name })),
    focusPoint: point => focused.push(point.name),
    esc: text => text.replaceAll('<', '&lt;'),
    showPanel(id, title, html) {
      assert.equal(id, 'ai');
      panel.html = html;
      return panel;
    },
  };
  vm.runInNewContext(code, context)(pref);
  return { input, send, log, panel, quick, chat, focused };
}

test('assistant opens with a labelled field, local processing disclosure and live log', () => {
  const { panel, log } = fixture();
  assert.match(panel.html, /ASSISTANT LOCAL À RÈGLES/);
  assert.match(panel.html, /id="exi-chat" aria-live="polite"/);
  assert.match(panel.html, /id="exi-question"[^>]*aria-label=/);
  assert.match(log.innerHTML, /exi-empty/);
});

test('opening from a search chooses the longest matching city and offers provenance', () => {
  const { focused, log } = fixture('Sources à New York');
  assert.deepEqual(focused, ['New York']);
  assert.match(log.innerHTML, /centrée sur New York/);
  assert.match(log.innerHTML, /data-exi-action="sources"/);
});

test('Enter trims nonempty queries, clears input and escapes user content', () => {
  const { input, log, chat } = fixture();
  input.value = '  ';
  input.onkeydown({ key: 'Enter' });
  input.value = '  <img> distance  ';
  input.onkeydown({ key: 'Tab' });
  assert.equal(chat.length, 0);
  input.onkeydown({ key: 'Enter' });
  assert.equal(chat[0].query, '<img> distance');
  assert.equal(input.value, '');
  assert.match(log.innerHTML, /&lt;img>/);
  assert.match(log.innerHTML, /data-exi-action="measure"/);
});

test('comparison prompt exposes zone tools and an empty sales scope offers import', () => {
  const { quick, log, send, input } = fixture();
  quick.onclick();
  assert.match(log.innerHTML, /data-exi-action="compare-zones"/);
  input.value = 'Mes ventes';
  send.onclick();
  assert.match(log.innerHTML, /Aucune vente importée/);
  assert.match(log.innerHTML, /data-exi-action="import"/);
});

test('local history keeps the latest twelve turns and scrolls to the response', () => {
  const { input, send, chat, log } = fixture();
  for (let i = 0; i < 15; i++) {
    input.value = 'Question ' + i;
    send.onclick();
  }
  assert.equal(chat.length, 12);
  assert.equal(chat[0].query, 'Question 3');
  assert.match(log.innerHTML, /Question 14/);
  assert.match(log.innerHTML, /Paris.*2 objets/);
  assert.equal(log.scrollTop, log.scrollHeight);
});
