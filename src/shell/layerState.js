// What the Couches sheet reads.
//
// This module is deliberately tiny: the sheet imports it at startup, while the
// catalog itself (every layer module) is a separate chunk loaded once the globe
// is on screen. The sheet never keeps its own on/off state — it mirrors the
// layer manager's settled visibility, refreshed by the catalog module.
import { ref } from 'vue';

/** One row per exposed layer: id, label, source, settled visibility. */
export const layerRows = ref([]);
/** idle · loading · ready · failed — the real state of the catalog build. */
export const layersStatus = ref('idle');
export const layersError = ref(null);

let toggleImpl = null;
let scaleImpl = null;
let playbackImpl = null;

/** The catalog module supplies the real switch once it is mounted. */
export function bindLayerToggle(toggle) {
  toggleImpl = toggle;
}

/** The catalog module supplies the real scale setter once it is mounted. */
export function bindLayerScale(setter) {
  scaleImpl = setter;
}

/** Le catalogue fournit la lecture/pause de l'horloge de couche. */
export function bindLayerPlayback(toggle) {
  playbackImpl = toggle;
}

/** Lecture/pause de l'horloge d'une couche : sans catalogue, rien ne ment. */
export function toggleLayerPlayback(id) {
  if (!playbackImpl) return;
  playbackImpl(id);
}

/** Forcer une maille : sans catalogue, la feuille ne prétend rien. */
export function setLayerScale(id, level) {
  if (!scaleImpl) return;
  scaleImpl(id, level);
}

/** Switch handler: without a catalog the sheet says so instead of pretending. */
export function toggleLayer(id, enabled) {
  if (!toggleImpl) {
    layersError.value = 'Couches non initialisées';
    return;
  }
  toggleImpl(id, enabled);
}

/** Report a catalog that could not be built (map startup path). */
export function failLayers(failure) {
  layersStatus.value = 'failed';
  layersError.value = failure?.message || String(failure);
}
