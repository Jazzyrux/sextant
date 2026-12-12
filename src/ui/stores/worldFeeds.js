import { defineStore } from 'pinia';
import { shallowRef } from 'vue';

/**
 * The World Feeds panel's header hint.
 *
 * The panel body is an island: it loads the catalogue and owns the counts,
 * and it publishes the one line the Vue shell's header still needs
 * (`57 couches · 1 305 flux`). Null until the catalogue arrives, so the shell
 * shows its fallback hint, as it did before.
 */
export const useWorldFeedsStore = defineStore('gev-world-feeds', () => {
  const hint = shallowRef(null);

  /** @param {string|null} next */
  function publishHint(next) {
    hint.value = next || null;
  }

  return { hint, publishHint };
});
