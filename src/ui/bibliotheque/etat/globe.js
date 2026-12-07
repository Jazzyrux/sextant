/**
 * La fiche qui s'ouvre sur un clic au globe.
 *
 * Le clic sur une entité dessinée ouvre la même fiche que le panneau, pour le
 * point réellement choisi : `drillPick` rend les entités empilées d'avant en
 * arrière, donc deux points sous le curseur donnent celui du dessus. Cesium
 * n'émet LEFT_CLICK que pour un clic, jamais pour un glissement — orbite et
 * survol gardent leur comportement.
 */
import { computed, nextTick, ref } from 'vue';
import * as Cesium from 'cesium';
import { livePointCard } from '../../../live/presentation.mjs';
import { findPlottedFeature } from '../../../live/render.mjs';
import { camera, gestionnaire } from './contexte.js';

export const fichePoint = ref(null);
export const ancrePoint = ref({ x: 0, y: 0 });
export const elementCarte = ref(null);
export const boutonFermer = ref(null);

/** Les refs de template passent par des fonctions : aucun état importé n'est
 * assigné directement depuis le gabarit. */
export function attacherCarte(element) {
  elementCarte.value = element || null;
}

export function attacherBoutonFermer(element) {
  boutonFermer.value = element || null;
}

let dernierFocus = null;
let gestionnaireClic = null;
let attenteCamera = null;

export function fermerFichePoint() {
  const etaitOuverte = Boolean(fichePoint.value);
  fichePoint.value = null;
  if (etaitOuverte) nextTick(() => dernierFocus?.focus?.());
}

/** Garder Tab dans la fiche ouverte, en bouclant comme un dialogue natif. */
export function piegerFocus(event) {
  const nodes = [
    ...(elementCarte.value?.querySelectorAll('button:not([disabled])') || []),
  ];
  if (!nodes.length) return;
  const premier = nodes[0];
  const dernier = nodes[nodes.length - 1];
  if (event.shiftKey && document.activeElement === premier) {
    event.preventDefault();
    dernier.focus();
  } else if (!event.shiftKey && document.activeElement === dernier) {
    event.preventDefault();
    premier.focus();
  }
}

export function ouvrirFichePoint(model, position, active) {
  const rect = active.scene.canvas.getBoundingClientRect();
  const viewportWidth = globalThis.innerWidth || 1600;
  const viewportHeight = globalThis.innerHeight || 1000;
  const width = Math.min(300, viewportWidth - 24);
  const height = 300;
  // Un téléphone reçoit une feuille au-dessus du dock plutôt qu'une carte
  // épinglée au pixel cliqué, où elle sortirait de l'écran.
  if (viewportWidth <= 720) {
    ancrePoint.value = {
      x: 12,
      y: Math.max(12, viewportHeight - height - 130),
      width,
      mobile: true,
    };
  } else {
    const x = Math.min(
      Math.max(16, rect.left + position.x + 14),
      viewportWidth - width - 16,
    );
    const y = Math.min(
      Math.max(16, rect.top + position.y - height / 2),
      viewportHeight - height - 16,
    );
    ancrePoint.value = { x, y, width, mobile: false };
  }
  dernierFocus = document.activeElement;
  fichePoint.value = model;
  nextTick(() => boutonFermer.value?.focus?.());
}

export function clicSurGlobe(position) {
  const active = camera();
  if (!active || !position) return;
  const picked = active.scene.drillPick(position, 12) || [];
  for (const item of picked) {
    const entityId = String(item?.id?.id ?? item?.id ?? '');
    const cut = entityId.indexOf(':');
    if (cut <= 0) continue;
    const layerId = entityId.slice(0, cut);
    const module = gestionnaire()?.layers?.get(layerId)?.module;
    if (!module || typeof module.getSnapshot !== 'function') continue;
    const feature = findPlottedFeature(
      module.getSnapshot(),
      entityId.slice(cut + 1),
    );
    if (!feature) continue;
    ouvrirFichePoint(livePointCard(module, feature), position, active);
    return;
  }
  fermerFichePoint();
}

export function volerVersPoint() {
  const active = camera();
  const coordinates = fichePoint.value?.coordinates;
  if (!active || !coordinates) return;
  active.camera.flyTo({
    destination: Cesium.Cartesian3.fromDegrees(
      coordinates.lon,
      coordinates.lat,
      90_000,
    ),
    duration: 1.1,
  });
  fermerFichePoint();
}

export function surPointeurDocument(event) {
  if (!fichePoint.value) return;
  if (event.target?.closest?.('.ls-globe-card')) return;
  fermerFichePoint();
}

export function surToucheDocument(event) {
  if (event.key === 'Escape' && fichePoint.value) fermerFichePoint();
}

/**
 * Brancher le sélecteur Cesium quand la caméra existe (elle est créée après le
 * panneau) et le débrancher au démontage.
 */
export function installerSelecteurGlobe() {
  globalThis.window?.addEventListener?.(
    'pointerdown',
    surPointeurDocument,
    true,
  );
  globalThis.window?.addEventListener?.('keydown', surToucheDocument);
  attenteCamera = setInterval(() => {
    const active = camera();
    if (!active?.scene?.canvas) return;
    gestionnaireClic?.destroy?.();
    gestionnaireClic = new Cesium.ScreenSpaceEventHandler(active.scene.canvas);
    gestionnaireClic.setInputAction(
      (movement) => clicSurGlobe(movement.position),
      Cesium.ScreenSpaceEventType.LEFT_CLICK,
    );
    clearInterval(attenteCamera);
    attenteCamera = null;
  }, 800);
  return () => {
    if (attenteCamera) clearInterval(attenteCamera);
    attenteCamera = null;
    gestionnaireClic?.destroy?.();
    gestionnaireClic = null;
    globalThis.window?.removeEventListener?.(
      'pointerdown',
      surPointeurDocument,
      true,
    );
    globalThis.window?.removeEventListener?.('keydown', surToucheDocument);
  };
}

export const fichePointVisible = computed(() => Boolean(fichePoint.value));
