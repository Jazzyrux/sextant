import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { installVueDom } from '../../testSupport/vueDom.mjs';

let h;
let mount;
let UiField;
let uninstall;
before(async () => {
  uninstall = installVueDom();
  // `vue`'s DOM runtime captures `document` when it loads, so it must load
  // after the fake document exists.
  ({ h } = await import('vue'));
  ({ mount } = await import('@vue/test-utils'));
  UiField = (await import('./UiField.vue')).default;
});
after(() => uninstall());

/** The control a panel would write, driven by the props the field hands out. */
const render = (props) =>
  mount(UiField, {
    props,
    slots: {
      default: ({ id, describedBy, invalid, required }) =>
        h('input', {
          id,
          'aria-describedby': describedBy,
          'aria-invalid': invalid,
          required,
        }),
    },
  });

test('the label points at the control the slot was given', () => {
  const wrapper = render({ label: 'API key', id: 'provider-key' });
  assert.equal(
    wrapper.get('.ui-field__label').attributes('for'),
    'provider-key',
  );
  assert.equal(wrapper.get('.ui-field__label').text(), 'API key');
  assert.equal(wrapper.get('input').attributes('id'), 'provider-key');
  wrapper.unmount();
});

test('a hint and an error are wired with ids, in order, and mark the field', () => {
  const wrapper = render({
    label: 'Token',
    id: 'token',
    hint: 'Paste the token.',
    error: 'Empty.',
  });
  const input = wrapper.get('input');
  assert.equal(input.attributes('aria-invalid'), 'true');
  assert.equal(input.attributes('aria-describedby'), 'token-hint token-error');
  assert.equal(wrapper.get('#token-hint').text(), 'Paste the token.');
  const error = wrapper.get('#token-error');
  assert.equal(error.text(), 'Empty.');
  assert.equal(error.attributes('role'), 'alert');
  assert.ok(wrapper.get('.ui-field').classes('ui-field--invalid'));
  wrapper.unmount();
});

test('no error means no invalid state and no error line', () => {
  const wrapper = render({
    label: 'Endpoint',
    id: 'endpoint',
    hint: 'https://…',
  });
  assert.equal(wrapper.get('input').attributes('aria-invalid'), 'false');
  assert.equal(
    wrapper.get('input').attributes('aria-describedby'),
    'endpoint-hint',
  );
  assert.equal(wrapper.find('.ui-field__error').exists(), false);
  assert.equal(wrapper.get('.ui-field').classes('ui-field--invalid'), false);
  wrapper.unmount();
});

test('a field without an id generates one, and a required field marks it', () => {
  const wrapper = render({ label: 'Name', required: true });
  const forId = wrapper.get('.ui-field__label').attributes('for');
  assert.match(forId, /^ui-field-/);
  assert.equal(wrapper.get('input').attributes('id'), forId);
  assert.equal(
    wrapper.get('.ui-field__required').attributes('aria-hidden'),
    'true',
  );
  assert.equal(wrapper.get('input').element.hasAttribute('required'), true);
  wrapper.unmount();
});
