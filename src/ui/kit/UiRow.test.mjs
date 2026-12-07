import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { installVueDom } from '../../testSupport/vueDom.mjs';

let mount;
let UiRow;
let uninstall;
before(async () => {
  uninstall = installVueDom();
  ({ mount } = await import('@vue/test-utils'));
  UiRow = (await import('./UiRow.vue')).default;
});
after(() => uninstall());

test('a row is a label, an optional meta and a trailing value', async () => {
  const wrapper = mount(UiRow, {
    props: { label: 'Satellites', meta: 'CelesTrak · never', value: 'OFF' },
  });
  const row = wrapper.get('.ui-row');
  assert.equal(row.element.tagName, 'DIV');
  assert.equal(wrapper.get('.ui-row__label').text(), 'Satellites');
  assert.equal(wrapper.get('.ui-row__meta').text(), 'CelesTrak · never');
  assert.equal(wrapper.get('.ui-row__value').text(), 'OFF');
  assert.equal(row.attributes('role'), undefined);
  assert.equal(row.attributes('tabindex'), undefined);
  wrapper.unmount();
});

test('selection is aria-current, not a class alone', async () => {
  const wrapper = mount(UiRow, {
    props: { label: 'CCTV', selected: true },
    slots: { leading: '<span aria-hidden="true">▣</span>' },
  });
  const row = wrapper.get('.ui-row');
  assert.equal(row.attributes('aria-current'), 'true');
  assert.ok(row.classes('ui-row--selected'));
  assert.equal(wrapper.findAll('.ui-row__leading *').length, 1);
  await wrapper.setProps({ selected: false });
  assert.equal(row.attributes('aria-current'), undefined);
  wrapper.unmount();
});

test('an interactive row is a control; a disabled one is not a tab stop', async () => {
  const wrapper = mount(UiRow, {
    props: { label: 'Live flights', interactive: true },
    slots: { trailing: '<button type="button">+</button>' },
  });
  let row = wrapper.get('.ui-row');
  assert.equal(row.attributes('role'), 'button');
  assert.equal(row.attributes('tabindex'), '0');
  assert.ok(row.classes('ui-row--interactive'));
  assert.equal(wrapper.findAll('.ui-row__trailing button').length, 1);

  await wrapper.setProps({ disabled: true });
  row = wrapper.get('.ui-row');
  assert.equal(row.attributes('tabindex'), undefined);
  assert.equal(row.attributes('aria-disabled'), 'true');
  assert.ok(row.classes('ui-row--disabled'));
  wrapper.unmount();
});

test('a list row can be an li and take its label from the slot', () => {
  const wrapper = mount(UiRow, {
    props: { tag: 'li' },
    slots: { default: '<strong>Vessels</strong>' },
  });
  const row = wrapper.get('.ui-row');
  assert.equal(row.element.tagName, 'LI');
  assert.match(
    wrapper.get('.ui-row__label').html(),
    /<span class="ui-row__label"><strong>Vessels<\/strong><\/span>/,
  );
  wrapper.unmount();
});
