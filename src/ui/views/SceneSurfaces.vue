<script setup>
// Les surfaces de scène : tout ce que la scène projette hors de son conteneur.
//
// Neuf composants, une responsabilité : chacun téléporte dans `body` ou dans le
// conteneur du globe une surface qu'un propriétaire publie (anneau céleste,
// annotations, direction, découpe d'imagerie, data packs, interactions de
// scène, vent, rejeu de mission, timeline). Ils ne dessinent rien ici : ils
// déplacent le nœud que leur propriétaire peint.
//
// Ce fichier existe pour que la coquille puisse changer sans emporter le globe.
// `SceneChromeView` garde `#cesiumContainer`, les deux toiles d'overlay et la
// coquille ; ce composant garde les surfaces. Il reste monté tant que la page
// vit, et l'ordre des téléportations est celui du rendu d'origine : il décide
// de l'empilement des surfaces qui partagent une cible.
import ImagerySplitView from './panels/ImagerySplitView.vue';
import DataPacks from './panels/DataPacks.vue';
import CelestialRing from './panels/CelestialRing.vue';
import SceneInteractions from './panels/SceneInteractions.vue';
import WindInspectionMarker from './panels/WindInspectionMarker.vue';
import MissionReplayOverlay from './panels/MissionReplayOverlay.vue';
import ScreenAnnotations from './panels/ScreenAnnotations.vue';
import AwarenessDirection from './panels/AwarenessDirection.vue';
import WorldTimeline from './panels/WorldTimeline.vue';
</script>

<template>
  <ImagerySplitView />
  <DataPacks />
  <CelestialRing />
  <SceneInteractions />
  <WindInspectionMarker />
  <MissionReplayOverlay />
  <ScreenAnnotations />
  <AwarenessDirection />
  <WorldTimeline />
</template>
