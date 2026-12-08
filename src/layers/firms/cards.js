import * as Cesium from 'cesium';
import { msg, t } from '../../i18n/index.js';
import {
  FIRMS_OVERLAY_SOURCE_ID,
  FIRMS_AMBIENT_COHORT_LIMIT,
} from '../../data/firmsLabels.js';
import { MAX_AMBIENT_LABELS, LABEL_VIEW_MARGIN_PX } from './policy.js';
import { createInfoCard } from '../../ui/cards/model.mjs';

/** A missing measure stays absent: `Number(null)` is 0, not a measurement. */
const measuredNumber = (value) =>
  value === null || value === undefined || value === ''
    ? null
    : Number.isFinite(Number(value))
      ? Number(value)
      : null;

/** A detection older than this reads as stale on its card. */
export const FIRE_CARD_STALE_AFTER_MS = 6 * 3_600_000;
const FIRE_SOURCE_URL =
  'https://firms.modaps.eosdis.nasa.gov/map/#d:24hrs;l:firms_viirs,firms_modis;@0,0,2z';

/**
 * The unified fiche of one fire detection.
 *
 * The ambient card that the host draws is unchanged; the fiche travels with it
 * in `infoCard`. It states the radiative power, the confidence, the acquisition
 * time and the satellite, and never fills a value NASA did not report.
 * @param {object} fire - A detection in the layer's internal shape.
 * @param {number} [nowMs]
 * @param {{locale?: string}} [options]
 * @returns {object} A card from `createInfoCard`.
 */
export function buildFireInfoCard(fire, nowMs = Date.now(), { locale } = {}) {
  const acquired = Number(fire?.acqMs) > 0 ? Number(fire.acqMs) : null;
  return createInfoCard({
    id: `fire:${fire?.index ?? 'detection'}`,
    title: t('Fire detection'),
    subtitle: fire?.night ? t('night overpass') : t('day overpass'),
    source: 'NASA FIRMS',
    observedAt: acquired,
    now: nowMs,
    staleAfterMs: FIRE_CARD_STALE_AFTER_MS,
    locale,
    emptyText: msg('No measurement for this detection.'),
    lines: [
      {
        key: 'frp',
        label: msg('Radiative power'),
        value: measuredNumber(fire?.frp),
        kind: 'number',
        unit: 'MW',
        precision: 1,
      },
      {
        key: 'confidence',
        label: msg('Confidence'),
        value: measuredNumber(fire?.confidence),
        kind: 'percent',
      },
      {
        key: 'acquired',
        label: msg('Acquired'),
        value: acquired,
        kind: 'date',
        missing: msg('acquisition time not published'),
      },
      {
        key: 'satellite',
        label: msg('Satellite'),
        value: fire?.satellite || fire?.sensor || null,
      },
      {
        key: 'position',
        label: msg('Position'),
        value:
          Number.isFinite(Number(fire?.lat)) &&
          Number.isFinite(Number(fire?.lon))
            ? `${Number(fire.lat).toFixed(3)}, ${Number(fire.lon).toFixed(3)}`
            : null,
      },
      {
        key: 'source',
        label: msg('Source'),
        value: FIRE_SOURCE_URL,
        kind: 'link',
      },
    ],
    actions: [{ id: 'source', text: FIRE_SOURCE_URL }],
  });
}

/**
 * The unified fiche of an aggregated heat cell.
 *
 * A cell is not one fire: the card says how many detections it holds and the
 * strongest radiative power among them, and offers no per-detection link.
 * @param {object} cell - An aggregated cell from the heat model.
 * @param {number} [nowMs]
 * @param {{locale?: string}} [options]
 * @returns {object} A card from `createInfoCard`.
 */
export function buildCellInfoCard(cell, nowMs = Date.now(), { locale } = {}) {
  const newest =
    Number(cell?.newestAcqMs) > 0 ? Number(cell.newestAcqMs) : null;
  return createInfoCard({
    id: `cell:${cell?.latCell ?? 'x'}:${cell?.lonCell ?? 'x'}`,
    title: t('Fire detections'),
    subtitle: t('aggregated detection cell'),
    source: 'NASA FIRMS',
    observedAt: newest,
    now: nowMs,
    staleAfterMs: FIRE_CARD_STALE_AFTER_MS,
    locale,
    emptyText: msg('No measurement for this cell.'),
    lines: [
      {
        key: 'count',
        label: msg('Detections'),
        value: measuredNumber(cell?.count),
        kind: 'number',
      },
      {
        key: 'maxFrp',
        label: msg('Strongest'),
        value: measuredNumber(cell?.maxFrp),
        kind: 'number',
        unit: 'MW',
        precision: 1,
      },
      {
        key: 'newest',
        label: msg('Newest'),
        value: newest,
        kind: 'date',
        missing: msg('acquisition time not published'),
      },
      {
        key: 'source',
        label: msg('Source'),
        value: FIRE_SOURCE_URL,
        kind: 'link',
      },
    ],
    actions: [{ id: 'source', text: FIRE_SOURCE_URL }],
  });
}

export function createCards({
  layerState,
  services,
  components,
  config,
  feed,
}) {
  const { overlayHost } = config;

  /**
   * Rebuild the card entries for the shared world-overlay host: the
   * selected-fire detail card (if any) plus at most MAX_AMBIENT_LABELS
   * ambient cards picked by a greedy screen-space declutter — walk the
   * priority-ranked candidates, project each with
   * SceneTransforms.worldToWindowCoordinates, and accept only candidates
   * ≥ LABEL_MIN_SEP_PX from every already-accepted card. Candidates whose
   * projection fails are dropped silently. SELECTION runs here, on LOD/
   * viewport rebuilds and camera moveEnd — never per frame; RENDERING is
   * the host, which re-projects the accepted entries every frame so
   * cards track the camera smoothly.
   */

  function rebuildAmbientLabels() {
    if (!layerState._viewer) return;
    const scene = layerState._viewer.scene;
    const now = Date.now();
    const entries = [];
    /** @type {Array<{x: number, y: number}>} Screen positions of accepted labels. */
    const accepted = [];
    // worldToWindowCoordinates happily projects points on the FAR side of the
    // planet, so without this the ≤18 ambient slots get spent on fires the
    // overlay host will then horizon-cull at paint time (`horizonCull: true`
    // in applyFirmsOverlayPolicy) — near-side fires silently lose their cards.
    // Shared with the sprite pass (fireHorizonOccluder) so cards and sprites
    // never disagree about which hemisphere a detection is on.
    const occluder = components.rendering.fireHorizonOccluder();
    const beyondHorizon = (position) =>
      occluder ? occluder.isPointVisible(position) !== true : false;
    layerState._fireByCardId.clear();

    if (layerState._selectedFire) {
      const selectedCard = {
        ...components.model.buildSelectedFireCard(
          layerState._selectedFire,
          now,
        ),
        infoCard: buildFireInfoCard(layerState._selectedFire, now),
      };
      layerState._fireByCardId.set(selectedCard.id, layerState._selectedFire);
      entries.push(selectedCard);
      const screen = Cesium.SceneTransforms.worldToWindowCoordinates(
        scene,
        components.model.firePosition(layerState._selectedFire),
        layerState.scratchWindowCoord,
      );
      // Seed the accepted list so ambient cards keep clear of the detail card.
      // A selected fire behind the limb is not painted, so it must not reserve
      // screen space either.
      if (
        screen &&
        !beyondHorizon(
          components.model.fireCullPosition(layerState._selectedFire),
        )
      ) {
        accepted.push({ x: screen.x, y: screen.y });
      }
    }

    const width = scene.canvas.clientWidth;
    const height = scene.canvas.clientHeight;
    let ambientCount = 0;

    for (const candidate of layerState._labelCandidates) {
      if (ambientCount >= MAX_AMBIENT_LABELS) break;
      if (candidate.fire && candidate.fire === layerState._selectedFire)
        continue;
      // Spend the bounded cohort only on the visible hemisphere. At global
      // LOD, far-side cells can still project on-canvas; accepting those first
      // starves front-side cards before the host applies its authoritative cull.
      if (beyondHorizon(candidate.cullPosition || candidate.position)) continue;
      const screen = Cesium.SceneTransforms.worldToWindowCoordinates(
        scene,
        candidate.position,
        layerState.scratchWindowCoord,
      );
      if (!screen) continue; // projection failed (e.g. behind camera) — drop silently
      if (
        screen.x < -LABEL_VIEW_MARGIN_PX ||
        screen.x > width + LABEL_VIEW_MARGIN_PX ||
        screen.y < -LABEL_VIEW_MARGIN_PX ||
        screen.y > height + LABEL_VIEW_MARGIN_PX
      )
        continue;
      if (!components.model.screenSeparated(accepted, screen)) continue;
      accepted.push({ x: screen.x, y: screen.y });
      ambientCount += 1;
      const card = candidate.fire
        ? components.model.buildFireCard(candidate, now)
        : components.model.buildCellCard(candidate, now);
      if (candidate.fire) layerState._fireByCardId.set(card.id, candidate.fire);
      entries.push({
        ...card,
        infoCard: candidate.fire
          ? buildFireInfoCard(candidate.fire, now)
          : buildCellInfoCard(candidate.cell, now),
      });
    }

    overlayHost.setEntries(
      FIRMS_OVERLAY_SOURCE_ID,
      entries.map((entry) => {
        const card = components.model.applyFirmsOverlayPolicy(
          entry,
          layerState._labelLodDistance,
        );
        if (!card.interactive) return card;
        return {
          ...card,
          accessibilityLabel: t('Focus fire detection {title}, {details}', {
            title: card.title,
            details: card.details.join(', '),
          }),
          activate: () => {
            const fire = layerState._fireByCardId.get(card.id);
            if (!fire) return false;
            components.selection.selectAndFocusFire(fire);
            return true;
          },
        };
      }),
      {
        cohortLimit: FIRMS_AMBIENT_COHORT_LIMIT,
        collisionCapacity: FIRMS_AMBIENT_COHORT_LIMIT,
        moving: false,
      },
    );
  }
  return { rebuildAmbientLabels };
}
