import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { installVueDom } from '../../testSupport/vueDom.mjs';

let mount;
let UiBar;
let UiBarAction;
let UiBarInput;
let uninstall;
before(async () => {
  uninstall = installVueDom();
  ({ mount } = await import('@vue/test-utils'));
  UiBar = (await import('./UiBar.vue')).default;
  UiBarAction = (await import('./UiBarAction.vue')).default;
  UiBarInput = (await import('./UiBarInput.vue')).default;
});
after(() => uninstall());

test('a bar keeps its commands on their own row', () => {
  const wrapper = mount(UiBar, {
    props: { label: 'Business intelligence chat' },
    slots: {
      default: '<input type="text" aria-label="Ask" />',
      actions: '<button type="button">Agents</button>',
    },
  });
  const bar = wrapper.get('.ui-bar');
  assert.equal(bar.attributes('role'), 'group');
  assert.equal(bar.attributes('aria-label'), 'Business intelligence chat');
  assert.equal(wrapper.findAll('.ui-bar__row input').length, 1);
  assert.equal(wrapper.findAll('.ui-bar__actions button').length, 1);
  wrapper.unmount();
});

test('a bar without commands is one row tall', () => {
  const wrapper = mount(UiBar, {
    props: { label: 'Search' },
    slots: { default: '<span>field</span>' },
  });
  assert.equal(wrapper.find('.ui-bar__actions').exists(), false);
  wrapper.unmount();
});

test('the field of a bar carries its own accessible name and emits text', async () => {
  const wrapper = mount(UiBarInput, {
    props: { label: 'Ask about a market', placeholder: 'Ask…' },
  });
  const input = wrapper.get('input.ui-bar__input');
  assert.equal(input.attributes('aria-label'), 'Ask about a market');
  assert.equal(input.attributes('placeholder'), 'Ask…');
  assert.ok(input.attributes('id'), 'the field has an id for its label');
  await input.setValue('solar');
  assert.deepEqual(wrapper.emitted('update:modelValue').at(-1), ['solar']);
  wrapper.unmount();
});

test('a bar command exposes its pressed state only when it toggles', async () => {
  const plain = mount(UiBarAction, { props: { label: 'Agents offline' } });
  assert.equal(plain.get('button').attributes('aria-pressed'), undefined);
  assert.equal(plain.find('.ui-bar__dot').exists(), false);
  plain.unmount();

  const toggled = mount(UiBarAction, {
    props: { label: 'Intelligence', pressed: true, live: true },
  });
  const button = toggled.get('button');
  assert.equal(button.attributes('aria-pressed'), 'true');
  assert.ok(button.classes('ui-bar__action--live'));
  assert.equal(toggled.findAll('.ui-bar__dot').length, 1);
  await button.trigger('click');
  assert.equal(toggled.emitted('click').length, 1);
  toggled.unmount();
});
