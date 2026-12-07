import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { installVueDom } from '../../testSupport/vueDom.mjs';

let mount;
let UiCard;
let uninstall;
before(async () => {
  uninstall = installVueDom();
  ({ mount } = await import('@vue/test-utils'));
  UiCard = (await import('./UiCard.vue')).default;
});
after(() => uninstall());

test('a card is one surface: kicker, title, meta, body', async () => {
  const wrapper = mount(UiCard, {
    props: {
      kicker: 'Sources',
      title: 'Live vessels',
      meta: '13 848 sources',
    },
    slots: { default: '<p>Body</p>' },
  });
  const card = wrapper.get('.ui-card');
  assert.ok(card.classes('ui-card'));
  assert.equal(wrapper.get('.ui-card__kicker').text(), 'Sources');
  assert.equal(wrapper.get('.ui-card__title').text(), 'Live vessels');
  assert.equal(wrapper.get('.ui-card__meta').text(), '13 848 sources');
  assert.equal(wrapper.get('.ui-card__body').text(), 'Body');
  assert.equal(wrapper.find('.ui-card__foot').exists(), false);
  wrapper.unmount();
});

test('an untitled card renders no header at all', () => {
  const wrapper = mount(UiCard, { slots: { default: 'plain' } });
  assert.equal(wrapper.find('.ui-card__head').exists(), false);
  assert.equal(wrapper.get('.ui-card__body').text(), 'plain');
  wrapper.unmount();
});

test('actions and footer slots are opt-in, dense and interactive are classes', async () => {
  const wrapper = mount(UiCard, {
    props: { title: 'Camera', dense: true, interactive: true, tag: 'li' },
    slots: {
      actions: '<button type="button">×</button>',
      footer: '<button type="button">Open</button>',
    },
  });
  const card = wrapper.get('.ui-card');
  assert.equal(card.element.tagName, 'LI');
  assert.ok(card.classes('ui-card--dense'));
  assert.ok(card.classes('ui-card--interactive'));
  assert.equal(wrapper.findAll('.ui-card__actions button').length, 1);
  assert.equal(wrapper.findAll('.ui-card__foot button').length, 1);
  wrapper.unmount();
});
