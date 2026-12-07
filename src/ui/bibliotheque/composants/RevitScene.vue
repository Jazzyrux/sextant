<script>
export const meta = {
  description:
    'Scène 3D d’une maquette Revit : volumes publiés par le pont, caméra orbitale, sélection d’un élément. Repli en projection orthographique quand WebGL ou Cesium ne démarre pas.',
};
</script>

<script setup>
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from 'vue';
import * as Cesium from 'cesium';

import {
  enveloppe,
  projectionOrthographique,
} from '../../revit3d/geometrie.js';

/**
 * Draw primitives only. The primitives are what the bridge published, already
 * scaled to metres: this component adds a camera, colours and picking, and
 * never a volume. With no primitive it draws nothing and shows the reason the
 * caller passed in `motif`.
 */
const props = defineProps({
  primitives: { type: Array, default: () => [] },
  niveaux: { type: Array, default: () => [] },
  /** Why there is nothing to draw, when `primitives` is empty. */
  motif: { type: String, default: null },
  ignorees: { type: Number, default: 0 },
  selection: { type: String, default: null },
});
const emit = defineEmits(['selection']);

const conteneur = ref(null);
const credits = ref(null);
const moteur = ref('cesium');
const erreurMoteur = ref(null);
const azimut = ref(35);
const elevation = ref(28);

const boite = computed(() => enveloppe(props.primitives));
const vide = computed(() => props.primitives.length === 0);

const projection = computed(() =>
  projectionOrthographique(props.primitives, {
    azimut: azimut.value,
    elevation: elevation.value,
    largeur: 800,
    hauteur: 560,
    marge: 32,
  }),
);

/** One colour per Revit category: the same category keeps its colour across reloads. */
const TEINTES = Object.freeze({
  Walls: '#c7d2e0',
  Floors: '#8fa3bb',
  Rooms: '#7dd3fc',
  Doors: '#fbbf24',
  Windows: '#38bdf8',
  Furniture: '#f472b6',
  Levels: '#a3e635',
});
const teinte = (categorie) => TEINTES[categorie] ?? '#a78bfa';

let viewer = null;
let handler = null;

function detruire() {
  handler?.destroy?.();
  handler = null;
  try {
    viewer?.destroy?.();
  } catch {
    // A viewer already destroyed by its container is not an error.
  }
  viewer = null;
}

function couleur(categorie) {
  return Cesium.Color.fromCssColorString(teinte(categorie));
}

/** Frame the camera on the model's own extent: the range comes from the model. */
function cadrer() {
  if (!viewer || !boite.value) return;
  const { centre, taille } = boite.value;
  const rayon = Math.max(1, Math.hypot(...taille) / 2);
  const distance = rayon * 2.6;
  const a = (azimut.value * Math.PI) / 180;
  const e = (elevation.value * Math.PI) / 180;
  const oeil = new Cesium.Cartesian3(
    centre[0] + distance * Math.cos(e) * Math.cos(a),
    centre[1] + distance * Math.cos(e) * Math.sin(a),
    centre[2] + distance * Math.sin(e),
  );
  const cible = new Cesium.Cartesian3(centre[0], centre[1], centre[2]);
  const direction = Cesium.Cartesian3.normalize(
    Cesium.Cartesian3.subtract(cible, oeil, new Cesium.Cartesian3()),
    new Cesium.Cartesian3(),
  );
  viewer.camera.setView({
    destination: oeil,
    orientation: { direction, up: new Cesium.Cartesian3(0, 0, 1) },
  });
  viewer.scene.requestRender?.();
}

function dessiner() {
  if (!viewer) return;
  viewer.entities.removeAll();
  for (const [index, primitive] of props.primitives.entries()) {
    const base = couleur(primitive.categorie);
    const selectionne =
      props.selection &&
      String(props.selection) === String(primitive.elementId);
    viewer.entities.add({
      id: `revit-${index}`,
      name: `${primitive.categorie} · ${primitive.elementId ?? 'sans id'}`,
      position: new Cesium.Cartesian3(
        primitive.centre[0],
        primitive.centre[1],
        primitive.centre[2],
      ),
      box: {
        dimensions: new Cesium.Cartesian3(
          primitive.taille[0],
          primitive.taille[1],
          primitive.taille[2],
        ),
        material: base.withAlpha(selectionne ? 1 : 0.82),
        outline: true,
        outlineColor: selectionne ? Cesium.Color.WHITE : base.darken(0.45),
      },
      properties: {
        elementId:
          primitive.elementId == null ? '' : String(primitive.elementId),
        categorie: primitive.categorie,
      },
    });
  }
  cadrer();
}

function demarrerCesium() {
  if (!conteneur.value) return;
  viewer = new Cesium.Viewer(conteneur.value, {
    animation: false,
    timeline: false,
    baseLayerPicker: false,
    geocoder: false,
    homeButton: false,
    sceneModePicker: false,
    navigationHelpButton: false,
    fullscreenButton: false,
    vrButton: false,
    selectionIndicator: false,
    infoBox: false,
    baseLayer: false,
    skyBox: false,
    skyAtmosphere: false,
    // The model lives in its own local frame; there is no globe to query.
    scene3DOnly: true,
    creditContainer: credits.value,
    msaaSamples: 4,
  });
  viewer.scene.globe.show = false;
  viewer.scene.skyBox = false;
  viewer.scene.sun = undefined;
  viewer.scene.moon = undefined;
  viewer.scene.backgroundColor = Cesium.Color.fromCssColorString('#0a0f16');
  viewer.scene.screenSpaceCameraController.enableCollisionDetection = false;
  viewer.scene.screenSpaceCameraController.enableTranslate = false;

  handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
  handler.setInputAction((movement) => {
    const picked = viewer.scene.pick(movement.position);
    const proprietes = picked?.id?.properties;
    const id = proprietes?.elementId?.getValue?.(Cesium.JulianDate.now());
    emit('selection', id ? String(id) : null);
  }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

  viewer.camera.moveEnd.addEventListener(() => {
    const hpr = viewer.camera.headingPitchRoll;
    azimut.value = Math.round(Cesium.Math.toDegrees(hpr.heading));
    elevation.value = Math.round(-Cesium.Math.toDegrees(hpr.pitch));
  });
  dessiner();
}

onMounted(async () => {
  await nextTick();
  try {
    demarrerCesium();
  } catch (error) {
    // No WebGL, no Cesium assets: the same primitives are still drawn, projected.
    erreurMoteur.value = String(error?.message ?? error);
    moteur.value = 'projection';
    detruire();
  }
});

onBeforeUnmount(detruire);

watch(
  () => [props.primitives, props.selection],
  async () => {
    if (moteur.value !== 'cesium') return;
    // The container only exists once there is something to draw, so the viewer
    // starts with the first primitive, not with the empty state.
    if (!viewer && props.primitives.length) {
      await nextTick();
      try {
        demarrerCesium();
      } catch (error) {
        erreurMoteur.value = String(error?.message ?? error);
        moteur.value = 'projection';
        detruire();
      }
      return;
    }
    dessiner();
  },
  { deep: false },
);

watch(boite, () => {
  if (moteur.value === 'cesium') cadrer();
});

function glisser() {
  let depart = null;
  let base = null;
  return {
    down(event) {
      depart = { x: event.clientX, y: event.clientY };
      base = { azimut: azimut.value, elevation: elevation.value };
      event.currentTarget.setPointerCapture?.(event.pointerId);
    },
    move(event) {
      if (!depart) return;
      azimut.value = Math.round(base.azimut - (event.clientX - depart.x) * 0.4);
      elevation.value = Math.max(
        -85,
        Math.min(
          89,
          Math.round(base.elevation + (event.clientY - depart.y) * 0.3),
        ),
      );
    },
    up(event) {
      depart = null;
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    },
  };
}
const geste = glisser();

const legende = computed(() => {
  const vues = new Map();
  for (const primitive of props.primitives) {
    vues.set(primitive.categorie, (vues.get(primitive.categorie) ?? 0) + 1);
  }
  return [...vues.entries()]
    .sort((gauche, droite) => droite[1] - gauche[1])
    .map(([categorie, nombre]) => ({
      categorie,
      nombre,
      teinte: teinte(categorie),
    }));
});
</script>

<template>
  <section class="revit-scene bib-contrat" data-revit-scene>
    <div
      v-if="!vide && moteur === 'cesium'"
      ref="conteneur"
      class="revit-scene__canvas"
      data-revit-canvas
    >
      <div ref="credits" class="revit-scene__credits" data-revit-credits></div>
    </div>

    <svg
      v-else-if="!vide"
      class="revit-scene__canvas revit-scene__canvas--svg"
      :viewBox="`0 0 ${projection.largeur} ${projection.hauteur}`"
      role="img"
      :aria-label="`Maquette en projection orthographique, ${primitives.length} volumes publiés`"
      data-revit-projection
      @pointerdown="geste.down"
      @pointermove="geste.move"
      @pointerup="geste.up"
      @pointercancel="geste.up"
    >
      <polygon
        v-for="(polygone, index) in projection.polygones"
        :key="index"
        :points="polygone.points.map((point) => point.join(',')).join(' ')"
        :fill="teinte(polygone.categorie)"
        :fill-opacity="0.35 + polygone.eclat * 0.6"
        :stroke="
          String(polygone.elementId) === String(selection)
            ? '#ffffff'
            : 'rgba(8, 12, 18, 0.55)'
        "
        :stroke-width="
          String(polygone.elementId) === String(selection) ? 2 : 0.8
        "
        stroke-linejoin="round"
      />
    </svg>

    <p v-else class="revit-scene__vide" data-revit-vide>
      <strong v-if="motif === 'unites-inconnues'"
        >Aucune géométrie convertible : le pont publie une unité
        inconnue.</strong
      >
      <strong v-else-if="motif">Ce pont ne publie aucune géométrie.</strong>
      <strong v-else>Le pont n’a publié aucune étendue.</strong>
      <span v-if="ignorees > 0">
        {{ ignorees }} élément(s) listé(s) sans étendue : aucun volume n’est
        déduit de leur niveau.
      </span>
      <span v-else>
        Rien n’est dessiné tant qu’aucune étendue n’est publiée — aucune
        coordonnée n’est inventée.
      </span>
    </p>

    <footer v-if="!vide" class="revit-scene__pied">
      <ul class="revit-scene__legende">
        <li v-for="ligne in legende" :key="ligne.categorie">
          <span
            class="revit-scene__pastille"
            :style="{ background: ligne.teinte }"
          ></span>
          {{ ligne.categorie }} <b>{{ ligne.nombre }}</b>
        </li>
      </ul>
      <p class="revit-scene__meta">
        {{ primitives.length }} volume(s)
        <template v-if="ignorees > 0"> · {{ ignorees }} sans étendue</template>
        · {{ moteur === 'cesium' ? 'Cesium' : 'projection' }} · azimut
        {{ azimut }}°, site {{ elevation }}°
      </p>
    </footer>
  </section>
</template>

<style scoped>
.revit-scene {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-content: start;
  gap: var(--space-2);
  min-width: 0;
}

.revit-scene__canvas {
  position: relative;
  width: 100%;
  min-height: 280px;
  height: clamp(280px, 46vh, 520px);
  overflow: hidden;
  border-radius: var(--radius-card);
  background: #0a0f16;
  border: 1px solid var(--hairline);
}

.revit-scene__canvas--svg {
  touch-action: none;
  cursor: grab;
}

.revit-scene__credits {
  position: absolute;
  inset-block-end: 0;
  inset-inline-end: 0;
  z-index: 2;
  max-width: 55%;
  min-height: 30px;
  font-size: 10px;
  line-height: 1.4;
  color: var(--text-faint);
  pointer-events: auto;
}

.revit-scene__vide {
  display: grid;
  gap: var(--space-2);
  margin: 0;
  padding: var(--space-5);
  min-height: 200px;
  align-content: center;
  border: 1px dashed var(--hairline-strong);
  border-radius: var(--radius-card);
  color: var(--text-muted);
  font-size: var(--type-size-body);
  text-align: center;
}

.revit-scene__vide strong {
  color: var(--text-body);
  font-weight: 600;
}

.revit-scene__pied {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  min-width: 0;
}

.revit-scene__legende {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 11px;
  color: var(--text-muted);
}

.revit-scene__legende li {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.revit-scene__pastille {
  width: 8px;
  height: 8px;
  border-radius: var(--radius-pill);
  flex: none;
}

.revit-scene__meta {
  margin: 0;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--text-faint);
}

@container composant (max-width: 26rem) {
  .revit-scene__canvas {
    min-height: 220px;
    height: clamp(220px, 38vh, 340px);
  }

  .revit-scene__pied {
    align-items: flex-start;
  }
}
</style>
