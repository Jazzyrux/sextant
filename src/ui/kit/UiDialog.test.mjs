import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { installVueDom } from '../../testSupport/vueDom.mjs';

let mount;
let flushPromises;
let UiDialog;
let uninstall;
before(async () => {
  uninstall = installVueDom();
  ({ mount, flushPromises } = await import('@vue/test-utils'));
  UiDialog = (await import('./UiDialog.vue')).default;
});
after(() => uninstall());

test('a closed dialog renders nothing', () => {
  const wrapper = mount(UiDialog, {
    props: { open: false, title: 'POWER UP' },
  });
  assert.equal(wrapper.find('.ui-overlay').exists(), false);
  wrapper.unmount();
});

test('an open dialog is the shared overlay surface, named by its title', async () => {
  const wrapper = mount(UiDialog, {
    props: {
      open: true,
      title: 'POWER UP',
      kicker: 'Providers',
      subtitle: 'One key per provider.',
    },
    slots: {
      default: '<p>Body</p>',
      footer: '<button type="button">Save</button>',
    },
  });
  await flushPromises();
  const overlay = wrapper.get('.ui-overlay');
  assert.ok(overlay.classes('is-open'));
  assert.equal(overlay.attributes('role'), 'dialog');
  assert.equal(overlay.attributes('aria-modal'), 'true');
  const titleId = overlay.attributes('aria-labelledby');
  assert.equal(wrapper.get(`#${titleId}`).text(), 'POWER UP');
  assert.equal(wrapper.get('.ui-overlay__kicker').text(), 'Providers');
  assert.equal(
    wrapper.get('.ui-overlay__subtitle').text(),
    'One key per provider.',
  );
  assert.equal(wrapper.get('.ui-overlay__scrim').exists(), true);
  assert.equal(wrapper.findAll('.ui-overlay__footer button').length, 1);
  wrapper.unmount();
});

test('Escape, the scrim and the close button all ask the owner to close', async () => {
  const wrapper = mount(UiDialog, {
    props: { open: true, title: 'Admin connections' },
  });
  await flushPromises();

  await wrapper.get('.ui-overlay').trigger('keydown', { key: 'Escape' });
  assert.deepEqual(wrapper.emitted('update:open')?.at(-1), [false]);
  assert.equal(wrapper.emitted('close')?.length, 1);

  await wrapper.get('.ui-overlay__scrim').trigger('click');
  assert.equal(wrapper.emitted('close')?.length, 2);

  await wrapper.get('.ui-overlay__close').trigger('click');
  assert.equal(wrapper.emitted('close')?.length, 3);
  wrapper.unmount();
});

test('a non-dismissible dialog ignores the scrim, the button and Escape', async () => {
  const wrapper = mount(UiDialog, {
    props: { open: true, title: 'Working', dismissible: false },
  });
  await flushPromises();
  assert.equal(wrapper.find('.ui-overlay__close').exists(), false);
  await wrapper.get('.ui-overlay__scrim').trigger('click');
  await wrapper.get('.ui-overlay').trigger('keydown', { key: 'Escape' });
  assert.equal(wrapper.emitted('close'), undefined);
  wrapper.unmount();
});

test('a width override reaches the shared panel variable', async () => {
  const wrapper = mount(UiDialog, {
    props: { open: true, title: 'Wide', width: 'min(75rem, 100%)' },
  });
  await flushPromises();
  assert.match(
    wrapper.get('.ui-overlay__panel').attributes('style'),
    /--overlay-width: min\(75rem, 100%\)/,
  );
  wrapper.unmount();
});
