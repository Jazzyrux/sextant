// Supply only the two controller targets formerly hosted by the Contacts rail.
// The controller owns click/focus events. Pinia drives the actual button state.
import { defineComponent, h } from 'vue';
import { cockpitEntryFace } from '../ui/cockpitPresentation.js';
import { useCockpitStore } from '../ui/stores/cockpit.js';

export default defineComponent({
  name: 'CockpitEntryFixture',
  setup() {
    const store = useCockpitStore();
    return () => {
      const presence = store.presence;
      const face = cockpitEntryFace(presence?.entryKind);
      const converted = !!presence?.tr3b?.converted;
      return [
        h('button', {
          id: 'cockpit-entry',
          type: 'button',
          hidden: !presence?.entryAvailable,
        }, [h('span', { 'aria-hidden': 'true' }, face.icon), h('span', face.label)]),
        h('button', {
          id: 'tr3b-toggle',
          type: 'button',
          hidden: !presence?.tr3b,
          'aria-pressed': String(converted),
          'aria-label': 'Reclassify tracked contact as TR-3B',
          title: converted ? 'Restore real aircraft' : 'Reclassify as TR-3B',
        }, 'TR-3B'),
      ];
    };
  },
});
