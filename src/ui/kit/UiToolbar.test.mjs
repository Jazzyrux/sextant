import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { installVueDom } from '../../testSupport/vueDom.mjs';

let mount;
let UiToolbar;
let uninstall;
before(async () => {
  uninstall = installVueDom();
  ({ mount } = await import('@vue/test-utils'));
  UiToolbar = (await import('./UiToolbar.vue')).default;
});
after(() => uninstall());

test('a toolbar is one labelled strip of controls', () => {
  const wrapper = mount(UiToolbar, {
    props: { label: 'Camera filters' },
    slots: {
      default: '<input type="search" aria-label="Search cameras" />',
      actions: '<button type="button">Refresh</button>',
    },
  });
  const strip = wrapper.get('.ui-toolbar');
  assert.equal(strip.attributes('role'), 'toolbar');
  assert.equal(strip.attributes('aria-label'), 'Camera filters');
  assert.equal(wrapper.findAll('.ui-toolbar__start input').length, 1);
  assert.equal(wrapper.findAll('.ui-toolbar__actions button').length, 1);
  assert.equal(strip.classes('ui-toolbar--sticky'), false);
  wrapper.unmount();
});

test('a toolbar without actions keeps one group; sticky is opt-in', () => {
  const wrapper = mount(UiToolbar, {
    props: { label: 'Layer filters', sticky: true },
    slots: { default: '<span>All</span>' },
  });
  assert.equal(wrapper.find('.ui-toolbar__actions').exists(), false);
  assert.ok(wrapper.get('.ui-toolbar').classes('ui-toolbar--sticky'));
  wrapper.unmount();
});
