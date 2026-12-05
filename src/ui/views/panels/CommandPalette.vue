<script setup>
/**
 * Command palette (⌘K / Ctrl+K): one search field over the application's
 * visual styles, its side panels and every layer the data manager holds.
 *
 * The model in `commandPalette/model.js` does the matching, ranking and
 * keyboard-index math; this component renders it and asks the application to
 * run the command the user picked. Commands are rebuilt each time the palette
 * opens, so the layer list follows the catalog the page actually loaded.
 */
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  useTemplateRef,
  watch,
} from 'vue';
import { msg, t } from '../../../i18n/index.js';
import { layerNameForId } from '../../layerNames.js';
import { PANEL_RAIL_ITEMS } from '../../panelRailCatalog.js';
import UiIcon from '../../kit/UiIcon.vue';
import {
  groupCommands,
  nextActiveIndex,
  optionId,
  rankCommands,
} from '../../commandPalette/model.js';

const RESULT_LIMIT = 60;
const LIST_ID = 'command-palette-listbox';
const GROUP_LABELS = {
  styles: msg('Styles'),
  panels: msg('Panels'),
  layers: msg('Layers'),
};
// The six visual styles the display owner answers, with its shortcut digits.
const STYLES = Object.freeze([
  { style: 'normal', label: msg('Normal'), icon: 'light_mode' },
  { style: 'retro', label: msg('Retro'), icon: 'tune' },
  { style: 'surveillance', label: msg('Surveillance'), icon: 'videocam' },
  { style: 'thermal', label: msg('Thermal'), icon: 'local_fire_department' },
  { style: 'anime', label: msg('Anime'), icon: 'movie' },
  { style: 'noir', label: msg('Noir'), icon: 'dark_mode' },
]);

/** The page's running application; null before it starts or after it stops. */
const application = () => globalThis.window?.__godsEyeView ?? null;

/** Every command the palette can run right now, in declared order. */
function buildCommands() {
  const app = application();
  const commands = STYLES.map((style) => ({
    id: `style:${style.style}`,
    group: 'styles',
    label: style.label,
    keywords: `style visual ${style.style}`,
    icon: style.icon,
    run: () =>
      app?.styleManager?.setStyle?.(style.style, { userInitiated: true }),
  }));
  // Panels that need a class of their own to appear are left out: the palette
  // opens a panel through the chrome owner, and that owner decides the class.
  for (const [panelId, item] of Object.entries(PANEL_RAIL_ITEMS)) {
    if (item.shownBy) continue;
    commands.push({
      id: `panel:${panelId}`,
      group: 'panels',
      label: item.label,
      keywords: panelId,
      icon: item.icon,
      run: () =>
        app?.styleManager?.setPanelCollapsed?.(panelId, false, {
          explicit: true,
        }),
    });
  }
  const manager = app?.dataManager;
  const layers = manager?.layers;
  if (layers && typeof layers[Symbol.iterator] === 'function') {
    for (const [layerId, layer] of layers) {
      commands.push({
        id: `layer:${layerId}`,
        group: 'layers',
        label: layerNameForId(layerId) || layer?.module?.name || layerId,
        keywords: layerId,
        icon: 'layers',
        run: async () => {
          await manager.toggle?.(layerId);
        },
      });
    }
  }
  return commands;
}

const open = ref(false);
const query = ref('');
const activeIndex = ref(0);
const commands = ref([]);
const input = useTemplateRef('input');
/** Where focus goes back to when the palette closes. */
let restoreTarget = null;

const ranked = computed(() =>
  rankCommands(commands.value, query.value, { limit: RESULT_LIMIT }),
);
const groups = computed(() =>
  groupCommands(ranked.value).map((group) => ({
    ...group,
    label: GROUP_LABELS[group.group] ?? group.group,
  })),
);
const flat = computed(() => groups.value.flatMap((group) => group.items));
const activeCommand = computed(() => flat.value[activeIndex.value] ?? null);
/** Whether the field holds a query: it decides which empty state is shown. */
const hasQuery = computed(() => query.value.trim().length > 0);
const activeDescendant = computed(() =>
  activeCommand.value ? optionId(activeCommand.value.id) : undefined,
);

// A new query, or a rebuilt command list, starts the selection at the top.
watch([query, commands], () => {
  activeIndex.value = flat.value.length ? 0 : -1;
});

function revealActive() {
  const command = activeCommand.value;
  if (!command) return;
  void nextTick(() => {
    document
      .getElementById(optionId(command.id))
      ?.scrollIntoView?.({ block: 'nearest' });
  });
}

function move(delta) {
  activeIndex.value = nextActiveIndex(
    activeIndex.value,
    delta,
    flat.value.length,
  );
  revealActive();
}

function hover(command) {
  const index = flat.value.findIndex((entry) => entry.id === command.id);
  if (index >= 0 && index !== activeIndex.value) activeIndex.value = index;
}

function run(command) {
  if (!command) return;
  close();
  try {
    const result = command.run?.();
    if (result && typeof result.catch === 'function') {
      result.catch((error) =>
        console.error('[command-palette] command failed', error),
      );
    }
  } catch (error) {
    console.error('[command-palette] command failed', error);
  }
}

function onDialogKey(event) {
  if (event.isComposing) return;
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    move(1);
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    move(-1);
  } else if (event.key === 'Home') {
    event.preventDefault();
    activeIndex.value = flat.value.length ? 0 : -1;
    revealActive();
  } else if (event.key === 'End') {
    event.preventDefault();
    activeIndex.value = flat.value.length - 1;
    revealActive();
  } else if (event.key === 'Enter') {
    if (!activeCommand.value) return;
    event.preventDefault();
    run(activeCommand.value);
  } else if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    close();
  } else if (event.key === 'Tab') {
    // The palette is modal: focus stays on the field and the close control
    // instead of walking into the page behind the scrim.
    const focusables = [...(event.currentTarget?.querySelectorAll?.('input, button') ?? [])]
      .filter((node) => !node.disabled && node.offsetParent !== null);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    } else if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    }
  }
}

function onInput(event) {
  query.value = event.target?.value ?? '';
}

async function openPalette() {
  if (open.value) return;
  const active = document.activeElement;
  restoreTarget =
    active && typeof active.focus === 'function' && active !== document.body
      ? active
      : null;
  commands.value = buildCommands();
  query.value = '';
  activeIndex.value = 0;
  open.value = true;
  await nextTick();
  input.value?.focus?.({ preventScroll: true });
  input.value?.select?.();
}

function close() {
  if (!open.value) return;
  open.value = false;
  const target = restoreTarget;
  restoreTarget = null;
  if (target?.isConnected !== false) target?.focus?.({ preventScroll: true });
}

// Capture phase: the palette key works while a field has focus, and Escape is
// handled here before the application's own shortcut table sees it.
function onWindowKeyDown(event) {
  const key = typeof event.key === 'string' ? event.key.toLowerCase() : '';
  if (
    (event.metaKey || event.ctrlKey) &&
    !event.altKey &&
    !event.shiftKey &&
    key === 'k'
  ) {
    event.preventDefault();
    event.stopPropagation();
    void openPalette();
    return;
  }
  if (open.value && event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    close();
  }
}

onMounted(() => {
  globalThis.addEventListener?.('keydown', onWindowKeyDown, true);
});
onBeforeUnmount(() => {
  globalThis.removeEventListener?.('keydown', onWindowKeyDown, true);
  restoreTarget = null;
});
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      id="command-palette"
      class="ui-overlay is-open command-palette"
      @pointerdown.self="close()"
    >
      <div
        class="ui-overlay__scrim"
        aria-hidden="true"
        @pointerdown="close()"
      ></div>
      <div
        class="ui-overlay__panel command-palette__dialog"
        role="dialog"
        aria-modal="true"
        :aria-label="t('Command palette')"
        @keydown="onDialogKey"
      >
        <div class="ui-overlay__header command-palette__field">
          <UiIcon class="command-palette__glyph" name="search" :size="18" />
          <input
            id="command-palette-input"
            ref="input"
            class="command-palette__input"
            type="text"
            role="combobox"
            aria-autocomplete="list"
            :aria-expanded="String(flat.length > 0)"
            :aria-controls="LIST_ID"
            :aria-activedescendant="activeDescendant"
            :aria-label="t('Command palette')"
            :placeholder="t('Search commands and layers')"
            autocomplete="off"
            spellcheck="false"
            :value="query"
            @input="onInput"
          />
          <button
            class="ui-overlay__close command-palette__close"
            type="button"
            :aria-label="t('Close')"
            @click="close()"
          >
            <UiIcon name="close" :size="16" />
          </button>
        </div>

        <ul
          :id="LIST_ID"
          class="ui-overlay__body ui-scroll command-palette__list"
          role="listbox"
          :aria-label="t('Commands')"
        >
          <template v-for="group in groups" :key="group.group">
            <li class="command-palette__group" role="presentation">
              {{ t(group.label) }}
            </li>
            <li
              v-for="command in group.items"
              :id="optionId(command.id)"
              :key="command.id"
              class="command-palette__option"
              :class="{ 'is-active': command.id === activeCommand?.id }"
              role="option"
              :aria-selected="String(command.id === activeCommand?.id)"
              @pointermove="hover(command)"
              @click="run(command)"
            >
              <UiIcon
                class="command-palette__option-glyph"
                :name="command.icon || 'bolt'"
                :size="16"
              />
              <span class="command-palette__label">{{ t(command.label) }}</span>
              <span class="command-palette__hint">{{ command.keywords }}</span>
            </li>
          </template>
        </ul>

        <div v-if="!flat.length" class="command-palette__empty" role="status">
          <UiIcon class="command-palette__state-icon" name="search" :size="18" />
          <p class="command-palette__state-title">
            {{ hasQuery ? t('No matching command') : t('No commands available yet') }}
          </p>
          <p class="command-palette__state-kicker">{{ t('Commands') }}</p>
        </div>

        <footer
          class="ui-overlay__footer command-palette__footer"
          aria-hidden="true"
        >
          <span><kbd>↑</kbd><kbd>↓</kbd> {{ t('Navigate') }}</span>
          <span><kbd>↵</kbd> {{ t('Run') }}</span>
          <span><kbd>esc</kbd> {{ t('Close') }}</span>
        </footer>
      </div>
    </div>
  </Teleport>
</template>
