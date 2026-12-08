<script setup>
import { msg } from '../i18n/marker.js';
// The map is the page.
//
// One full-bleed stage — the Cesium canvas — touches all four borders. Every
// piece of chrome is a pane of glass floating a fixed inset away from the edge
// it belongs to, the way an eyewear display hangs its corners in front of you:
//
//   brand · question · modes   ─ across the top
//   rail                       ─ left, vertically centred
//   sheet                      ─ right, the active surface
//   credit                     ─ bottom left, the required attribution
//   tabs · dock                ─ bottom centre
//
// Nothing is a bar and nothing reserves a row: the panes are the only things
// that sit on the map, and the stage keeps every border to itself.
import { computed, ref } from 'vue';
import {
  CalendarDays,
  ChevronDown,
  CornerDownLeft,
  CreditCard,
  Flag,
  Globe,
  Layers,
  MapPin,
  Mic,
  MoreHorizontal,
  Radar,
  Search,
  Settings,
  SlidersHorizontal,
  Square,
  Video,
  Wrench,
} from 'lucide-vue-next';

import { Button } from '@/shell/ui/button';
import { Input } from '@/shell/ui/input';
import { ScrollArea } from '@/shell/ui/scroll-area';
import { Switch } from '@/shell/ui/switch';
import { Tabs, TabsList, TabsTrigger } from '@/shell/ui/tabs';

import CamerasSheet from './sheets/CamerasSheet.vue';
import ContexteSheet from './sheets/ContexteSheet.vue';
import FactionsSheet from './sheets/FactionsSheet.vue';
import OffreSheet from './sheets/OffreSheet.vue';
import PlusSheet from './sheets/PlusSheet.vue';
import RechercheSheet from './sheets/RechercheSheet.vue';
import {
  layerRows,
  layersError,
  layersStatus,
  setLayerScale,
  toggleLayer,
  toggleLayerPlayback,
} from './layerState.js';

// The selected segment of the mode switch: the same raised pill as the rail's,
// with the `dark:` twins shadcn's own dark rules need to be outranked.
const SEGMENT_TRIGGER =
  'h-full min-w-0 rounded-full px-3 text-meta data-[state=active]:bg-foreground/12 data-[state=active]:text-foreground dark:data-[state=active]:border-transparent dark:data-[state=active]:bg-foreground/12 dark:data-[state=active]:text-foreground';

const TABS = [
  { id: 'layers', label: msg('Couches'), icon: Layers },
  { id: 'factions', label: msg('Factions'), icon: Flag },
  { id: 'offre', label: msg('Offre'), icon: CreditCard },
  { id: 'cameras', label: msg('Caméras'), icon: Video },
  { id: 'context', label: msg('Contexte'), icon: Radar },
  { id: 'search', label: msg('Recherche'), icon: Search },
  { id: 'more', label: msg('Plus'), icon: MoreHorizontal },
];

const RAIL = [
  { id: 'layers', label: msg('Couches'), icon: Layers },
  { id: 'factions', label: msg('Factions'), icon: Flag },
  { id: 'offre', label: msg('Offre'), icon: CreditCard },
  { id: 'more', label: msg('Plus'), icon: MoreHorizontal },
  { id: 'tools', label: msg('Outils'), icon: Wrench },
  { id: 'agents', label: msg('Agents'), icon: Settings },
  { id: 'scenes', label: msg('Scènes'), icon: CalendarDays },
];

// One sheet per tab; `layers` stays inline because it is the reference list.
const SHEET_COMPONENTS = {
  factions: FactionsSheet,
  offre: OffreSheet,
  cameras: CamerasSheet,
  context: ContexteSheet,
  search: RechercheSheet,
  more: PlusSheet,
};

const activeTab = ref('layers');
const activeLabel = computed(
  () => TABS.find((tab) => tab.id === activeTab.value)?.label ?? '',
);
// The layer modules own this state; count what the manager reports as on.
const activeLayers = computed(
  () => layerRows.value.filter((row) => row.on).length,
);
</script>

<template>
  <div class="shell">
    <!-- the stage: the map owns every border, the chrome floats on it -->
    <main class="stage">
      <div id="cesiumContainer" class="map-canvas" />
      <!-- The bottom edge of the field the globe must stay inside. The shell
           moves it to the top of whatever owns the bottom of the screen; the
           scene reads it instead of repeating the breakpoint maths. -->
      <div id="map-fit" class="map-fit" aria-hidden="true" />
      <div class="stage-lens" aria-hidden="true" />
    </main>

    <!-- top: brand, the question, the modes, one line of glass -->
    <header class="hud-top">
      <div class="brand hud-surface hud-pill">
        <span class="brand-mark" aria-hidden="true" />
        <span class="brand-name">Sextant</span>
      </div>

      <div class="query hud-surface hud-pill">
        <Search class="query-icon" aria-hidden="true" />
        <Input
          class="query-field"
          placeholder="Demander un marché, un secteur ou une cible…"
        />
        <Button
          size="icon"
          variant="ghost"
          class="query-send"
          aria-label="Envoyer"
        >
          <CornerDownLeft />
        </Button>
      </div>

      <Tabs default-value="agents" class="modes hud-surface hud-pill">
        <TabsList class="modes-list">
          <TabsTrigger value="agents" :class="SEGMENT_TRIGGER">
            <span class="modes-label">Agents</span>
          </TabsTrigger>
          <TabsTrigger value="intel" :class="SEGMENT_TRIGGER">
            <span class="modes-label">Intelligence</span>
          </TabsTrigger>
          <TabsTrigger value="ext" :class="SEGMENT_TRIGGER">
            <span class="modes-label">Extensions</span>
          </TabsTrigger>
        </TabsList>
      </Tabs>
    </header>

    <!-- left: the surfaces, a vertical strip of glass -->
    <nav class="rail hud-surface" aria-label="Surfaces">
      <Button
        v-for="item in RAIL"
        :key="item.id"
        variant="ghost"
        size="icon"
        class="rail-button"
        :data-active="item.id === activeTab ? 'true' : undefined"
        :aria-label="item.label"
        @click="activeTab = item.id"
      >
        <component :is="item.icon" />
      </Button>
    </nav>

    <!-- right: the active sheet, one pane, one scroller -->
    <aside class="sheet hud-surface-strong" :aria-label="activeLabel">
      <div :key="activeTab" class="sheet-body">
        <template v-if="activeTab === 'layers'">
          <div class="sheet-shell">
            <header class="sheet-head">
              <div class="min-w-0">
                <h2 class="sheet-title">Couches</h2>
                <p class="sheet-meta">
                  <template v-if="layersStatus === 'ready'">
                    {{ activeLayers }} / {{ layerRows.length }} couches actives
                  </template>
                  <template v-else-if="layersStatus === 'failed'">
                    Le catalogue de couches n'a pas pu être construit
                  </template>
                  <template v-else>Préparation des couches…</template>
                </p>
              </div>
              <Layers class="size-4 shrink-0 text-muted-foreground" />
            </header>

            <p v-if="layersError" class="sheet-meta px-3 pb-3">
              {{ layersError }}
            </p>

            <ScrollArea class="sheet-scroll">
              <ul v-if="layerRows.length" class="sheet-rows">
                <li
                  v-for="layer in layerRows"
                  :key="layer.id"
                  class="sheet-row"
                >
                  <span
                    class="sheet-row-icon text-center text-sm leading-none"
                    >{{ layer.icon }}</span
                  >
                  <span class="min-w-0">
                    <span class="sheet-row-label">{{ layer.label }}</span>
                    <span class="sheet-row-meta">{{ layer.source }}</span>
                    <!-- La maille que la couche dessine en ce moment : elle
                         change au zoom, et la légende ci-dessous la suit. -->
                    <span
                      v-if="layer.levelLabel"
                      class="sheet-row-meta"
                      style="opacity: 0.9"
                      >Maille : {{ layer.levelLabel }}</span
                    >
                    <!-- Ce que la couche publie comme état : une absence ou une
                         erreur se dit, elle ne reste pas un vide muet. -->
                    <span
                      v-if="layer.status"
                      class="sheet-row-meta"
                      style="opacity: 0.9"
                      >Statut : {{ layer.status }}</span
                    >
                    <!-- La lecture de l'horloge de la couche : elle joue les pas
                         réellement publiés par l'amont, rien d'autre. -->
                    <button
                      v-if="layer.playback"
                      type="button"
                      :aria-label="layer.playback.playing ? 'Pause' : 'Lecture'"
                      style="
                        margin-top: 4px;
                        padding: 2px 8px;
                        border-radius: 6px;
                        background: rgba(255, 255, 255, 0.08);
                        color: inherit;
                        font-size: 10px;
                        border: 1px solid rgba(255, 255, 255, 0.12);
                      "
                      @click="toggleLayerPlayback(layer.id)"
                    >
                      {{ layer.playback.playing ? '⏸ Pause' : '▶ Lecture' }} ·
                      {{ layer.playback.frames }} pas
                    </button>
                    <!-- Le zoom choisit la maille ; ce sélecteur la force pour
                         les vues où aucune mesure de caméra ne répond. -->
                    <select
                      v-if="layer.scale"
                      :value="layer.scale.manual || ''"
                      style="
                        margin-top: 4px;
                        padding: 2px 4px;
                        border-radius: 6px;
                        background: rgba(255, 255, 255, 0.06);
                        color: inherit;
                        font-size: 10px;
                        border: 1px solid rgba(255, 255, 255, 0.12);
                      "
                      @change="
                        (event) => setLayerScale(layer.id, event.target.value)
                      "
                    >
                      <option value="">Échelle : zoom auto</option>
                      <option value="world">Monde</option>
                      <option value="country">Pays</option>
                      <option value="region">Régions</option>
                      <option value="city">Villes</option>
                    </select>
                    <!-- La légende du rendu en cours : les classes de couleur
                         que la couche peint réellement sur le globe. -->
                    <span
                      v-if="layer.legend && layer.legend.length"
                      style="
                        display: flex;
                        flex-wrap: wrap;
                        gap: 3px 8px;
                        margin-top: 3px;
                      "
                    >
                      <span
                        v-for="(item, index) in layer.legend"
                        :key="`${layer.id}-legend-${index}`"
                        style="
                          display: inline-flex;
                          align-items: center;
                          gap: 4px;
                          font-size: 10px;
                          line-height: 1.2;
                          opacity: 0.82;
                        "
                      >
                        <span
                          :style="{
                            width: '8px',
                            height: '8px',
                            borderRadius: '2px',
                            background: item.color,
                            flex: 'none',
                          }"
                        />
                        {{ item.label }}
                      </span>
                    </span>
                  </span>
                  <Switch
                    :model-value="layer.on"
                    :disabled="layersStatus !== 'ready' || layer.busy"
                    :aria-label="layer.label"
                    @update:model-value="
                      (value) => toggleLayer(layer.id, value)
                    "
                  />
                </li>
              </ul>
              <p v-else class="sheet-meta px-3 py-3">
                Aucune couche locale dans cette édition.
              </p>
            </ScrollArea>
          </div>
        </template>
        <component
          :is="SHEET_COMPONENTS[activeTab]"
          v-else
          :title="activeLabel"
          class="sheet-shell"
        />
      </div>
      <!-- The required attribution is a line of the pane rather than a floating
           chip: its width is the panel's, so Cesium's credit display always has
           a box to fill instead of collapsing to nothing. -->
      <p class="credit">
        <span id="shell-credit-fallback"
          >Cesium ion · Esri · attribution des données</span
        >
        <span id="shell-credits" class="credit-live" />
      </p>
    </aside>

    <div class="hud-bottom">
      <div class="dock hud-surface hud-pill">
        <Button variant="ghost" class="dock-chip">
          <MapPin />
          <span class="truncate">Lieu</span>
          <ChevronDown class="dock-chevron" />
        </Button>
        <Button size="icon" class="dock-mic" aria-label="Parler">
          <Mic />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          class="dock-mic dock-mic-quiet"
          aria-label="Arrêter"
        >
          <Square />
        </Button>
        <Button variant="ghost" class="dock-chip">
          <SlidersHorizontal />
          <span class="dock-label truncate">Préréglages</span>
        </Button>
        <Button variant="ghost" class="dock-chip">
          <Globe />
          <span>FR</span>
        </Button>
      </div>

      <nav class="tabs hud-surface hud-pill" aria-label="Onglets">
        <button
          v-for="tab in TABS"
          :key="tab.id"
          type="button"
          class="tab"
          :aria-current="activeTab === tab.id ? 'page' : undefined"
          :aria-label="tab.label"
          @click="activeTab = tab.id"
        >
          <component :is="tab.icon" />
          <span class="tab-label">{{ tab.label }}</span>
        </button>
      </nav>
    </div>
  </div>
</template>

<style scoped>
/* The plan, in one place: the stage is the page, the chrome is an overlay. */
.shell {
  position: relative;
  height: 100dvh;
  overflow: hidden;
  background: var(--map-base);
  color: var(--foreground);
}

.stage,
.map-canvas {
  position: absolute;
  inset: 0;
}

.map-fit {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  pointer-events: none;
}

/* The lens: the corners of the view fall away, so the panes read as glass in
 * front of a sphere instead of tiles cut by a border. */
.stage-lens {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background:
    radial-gradient(
      120% 85% at 50% 4%,
      transparent 46%,
      oklch(0 0 0 / 0.34) 100%
    ),
    linear-gradient(
      180deg,
      oklch(0 0 0 / 0.16) 0%,
      transparent 16%,
      transparent 84%,
      oklch(0 0 0 / 0.2) 100%
    );
}

/* ── top ─────────────────────────────────────────────────────────────────── */

.hud-top {
  position: absolute;
  top: max(var(--hud-inset), env(safe-area-inset-top));
  right: max(var(--hud-inset), env(safe-area-inset-right));
  left: max(var(--hud-inset), env(safe-area-inset-left));
  display: flex;
  align-items: center;
  gap: var(--hud-gap);
  pointer-events: none;
}

.hud-top > * {
  pointer-events: auto;
}

.brand {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 0.5rem;
  height: 2.5rem;
  padding: 0 0.75rem;
}

.brand-mark {
  width: 0.5rem;
  height: 0.5rem;
  border: 1px solid color-mix(in oklab, var(--foreground) 60%, transparent);
  border-radius: 999px;
  box-shadow: 0 0 0 3px color-mix(in oklab, var(--foreground) 8%, transparent);
}

.brand-name {
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.18em;
  text-transform: uppercase;
}

.query {
  display: flex;
  flex: 0 1 24rem;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
  height: 2.5rem;
  padding: 0 0.25rem 0 0.75rem;
}

.query-icon {
  flex: 0 0 auto;
  width: 15px;
  height: 15px;
  color: var(--muted-foreground);
}

.query-field {
  flex: 1 1 auto;
  min-width: 0;
  height: 2rem;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  font-size: var(--text-row);
}

.query-field:focus-visible {
  outline: none;
}

.query-send {
  width: 2rem;
  height: 2rem;
  flex: 0 0 auto;
  border-radius: 999px;
  color: var(--muted-foreground);
}

.query-send:hover {
  color: var(--foreground);
}

.modes {
  flex: 0 0 auto;
  height: 2.5rem;
  margin-left: auto;
  padding: 0.1875rem;
}

.modes-list {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: 1fr;
  gap: 0.125rem;
  height: 100%;
  padding: 0;
  border: 0;
  background: transparent;
}

/* ── left rail ───────────────────────────────────────────────────────────── */

.rail {
  position: absolute;
  top: 50%;
  left: max(var(--hud-inset), env(safe-area-inset-left));
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  padding: 0.25rem;
  transform: translateY(-50%);
}

.rail-button {
  width: 2.75rem;
  height: 2.75rem;
  border-radius: 999px;
  color: var(--muted-foreground);
}

.rail-button:hover {
  color: var(--foreground);
}

.rail-button[data-active='true'] {
  color: var(--foreground);
  background: color-mix(in oklab, var(--foreground) 12%, transparent);
}

/* ── right sheet ─────────────────────────────────────────────────────────── */

.sheet {
  position: absolute;
  top: calc(max(var(--hud-inset), env(safe-area-inset-top)) + 3.25rem);
  right: max(var(--hud-inset), env(safe-area-inset-right));
  bottom: calc(max(var(--hud-inset), env(safe-area-inset-bottom)) + 3.5rem);
  display: flex;
  flex-direction: column;
  width: min(23.5rem, 34vw);
  overflow: hidden;
}

.sheet-body {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
  animation: sheet-in 0.24s var(--ease-surface);
}

/* ── bottom ──────────────────────────────────────────────────────────────── */

.credit {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  height: 1.75rem;
  padding: 0 0.75rem;
  border-top: 1px solid var(--hairline);
  overflow: hidden;
  color: var(--muted-foreground);
  font-size: 10px;
  line-height: 1;
  white-space: nowrap;
}

/* Cesium's credit display is a block of links; the pane gives it a width. */
.credit-live {
  display: block;
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
}

.hud-bottom {
  position: absolute;
  bottom: max(var(--hud-inset), env(safe-area-inset-bottom));
  left: 50%;
  display: flex;
  align-items: center;
  gap: var(--hud-gap);
  max-width: calc(100% - 2 * var(--hud-inset));
  pointer-events: none;
  transform: translateX(-50%);
}

.hud-bottom > * {
  pointer-events: auto;
}

.dock,
.tabs {
  display: flex;
  flex: 0 1 auto;
  min-width: 0;
  max-width: 100%;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  align-items: center;
  gap: 0.125rem;
  height: 2.75rem;
  padding: 0.1875rem;
  scrollbar-width: none;
}

/* Seven surfaces: the row scrolls sideways instead of running past the
 * viewport at the widths where the labels still fit their own pill. */
.tabs::-webkit-scrollbar {
  display: none;
}

.dock-chip {
  height: 2.375rem;
  padding: 0 0.625rem;
  border-radius: 999px;
  gap: 0.375rem;
  color: var(--muted-foreground);
  font-size: var(--text-meta);
}

.dock-chip:hover {
  color: var(--foreground);
}

.dock-chip svg {
  width: 16px;
  height: 16px;
}

.dock-chevron {
  opacity: 0.5;
}

.dock-mic {
  width: 2.375rem;
  height: 2.375rem;
  border-radius: 999px;
}

.dock-mic-quiet {
  color: var(--muted-foreground);
}

.tab {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  height: 2.375rem;
  padding: 0 0.625rem;
  border: 0;
  border-radius: 999px;
  background: none;
  color: var(--muted-foreground);
  font-size: var(--text-meta);
  font-weight: 500;
  letter-spacing: 0.01em;
  white-space: nowrap;
  cursor: pointer;
  transition:
    color 0.18s ease,
    background-color 0.18s ease;
}

.tab:hover {
  color: var(--foreground);
}

.tab[aria-current='page'] {
  color: var(--foreground);
  background: color-mix(in oklab, var(--foreground) 12%, transparent);
}

.tab svg {
  width: 16px;
  height: 16px;
}

.tab:focus-visible {
  outline: 2px solid var(--ring);
  outline-offset: -2px;
}

/* A sheet arrives, it does not shove: 4px and a fade, on one curve. */
@keyframes sheet-in {
  from {
    opacity: 0;
    transform: translateY(4px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  @keyframes sheet-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }
  .tab {
    transition: none;
  }
}

/* ── compact: the same panes, stacked on the borders ---------------------- */

@media (max-width: 899px) {
  .brand {
    display: none;
  }

  .hud-top {
    flex-wrap: wrap;
  }

  .query {
    flex: 1 1 100%;
  }

  .modes {
    flex: 1 1 100%;
    min-width: 0;
    margin-left: 0;
  }

  /* Each segment keeps the width of its own words, and the row centres them:
   * a label never spills out of its pill onto the neighbour. */
  .modes-list {
    grid-auto-columns: max-content;
    justify-content: center;
  }

  .rail {
    display: none;
  }

  .tab-label {
    display: none;
  }

  .dock-label {
    display: none;
  }

  .hud-bottom {
    flex-direction: column;
    gap: 0.375rem;
    max-width: calc(100% - 2 * var(--hud-inset));
  }

  /* The sheet and the dock own the bottom of a phone. The stage keeps its
   * bottom edge and grows upward by exactly their height, so the canvas centre
   * is the centre of the field above them: the globe is framed in that band
   * without a projection hack, and the canvas still covers every border. */
  /* The band is the strip between the brand row and the sheet. The stage keeps
   * its bottom edge and grows upward by the band's own gap, so the canvas
   * centre is the band centre: the sphere lands between the panes, not behind
   * them, and every border stays covered. */
  .map-canvas {
    top: calc(6.75rem - 44% - 7rem);
    height: calc(100% + 44% + 7rem - 6.75rem);
  }

  .map-fit {
    top: 6.75rem;
    bottom: calc(44% + 7rem);
  }

  .sheet {
    top: auto;
    bottom: calc(
      max(var(--hud-inset), env(safe-area-inset-bottom)) + 2.75rem + 0.375rem +
        2.75rem + 0.375rem
    );
    left: max(var(--hud-inset), env(safe-area-inset-left));
    width: auto;
    height: 44%;
  }
}

/* The label is a box of its own so it can ellipse on a narrow phone without
 * the segment losing its own layout; on a roomy row it keeps its natural width
 * and the track sizes to it. */
.modes-label {
  min-width: 0;
}

/* Under 375px (24px of insets, 4px of gaps) the three labels stop fitting side
 * by side at their natural width. They then share the row, give back half their
 * padding and ellipsise, so the pill stays inside the border instead of running
 * past it and being cut by the viewport. From 375px up nothing is truncated:
 * there is room for the whole wording, each segment at its own width. */
@media (max-width: 374px) {
  .modes-list {
    grid-auto-columns: minmax(0, 1fr);
  }

  .modes-list > * {
    padding-inline: 0.5rem;
  }

  .modes-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}
</style>
