import * as Cesium from 'cesium';
import { julianAt } from '../../time/julian.js';
import {
  modelVisualAnchor,
  modelAnchorWorld,
} from '../../data/modelVisualAnchor.js';
import {
  staleCoastLimitSeconds,
  staleHoldsForFix,
  staleCoastSecondsFrom,
} from '../../data/motionModel.js';

/**
 * Motion parts one aircraft layer shares with the other family: the display
 * clock plans, the tracked-selection readbacks and the per-frame reset. Both
 * civil and military layers compose these, so the bodies live here once.
 *
 * The family supplies what actually differs: `displayDelayMs` (its policy) and
 * `cachedGroundFloor` (its ground-floor service).
 */
export function createSharedMotion({
  flightState,
  parts,
  cachedGroundFloor,
  displayDelayMs,
}) {
  // The newest fix has aged past its coast: the layer shows it as SIGNAL LOST.
  // A contact that holds at a report on or near the ground reports `holds`.

  /**
   * How far a contact coasts past its newest fix at a display time
   * `elapsedSec` after it: up to five minutes, or not at all for a contact
   * that holds at a report on or near the ground. The hold decision is made
   * once per report and kept on it.
   */
  function _coastPlan(newest, info, elapsedSec) {
    const coastLimitSec = staleCoastLimitSeconds({
      // `epochMs` is captured once when the poll is normalized. Avoid allocating
      // a Date per aircraft on every fleet tick.
      fixEpochMs: Number.isFinite(newest.epochMs)
        ? newest.epochMs
        : Cesium.JulianDate.toDate(newest.time).getTime(),
      lastContactEpochMs: info?.lastContactEpochMs,
      // A plane that stops reporting keeps flying for five minutes, whatever
      // its contact time, then stops dimmed as SIGNAL LOST. A missed update
      // shows STALE throughout. Military kept the same five minutes after the
      // last report, so a lost contact coasts as long in both feeds.
      minimumSec: 300,
      maximumSec: 300,
    });
    const holds = staleHoldsForFix(newest, {
      onGround: info?.onGround,
      cachedGroundFloor,
    });
    return {
      coastSec: staleCoastSecondsFrom({
        newest,
        elapsedSec,
        coastLimitSec,
        holds,
      }),
      holds,
    };
  }

  function _signalLost(icao24) {
    const newest = flightState._positionHistory.get(icao24)?.at(-1);
    if (!newest) return null;
    const newestMs = Number.isFinite(newest.epochMs)
      ? newest.epochMs
      : Cesium.JulianDate.toDate(newest.time).getTime();
    const elapsedSec =
      (flightState.now() - displayDelayMs(flightState) - newestMs) / 1000;
    if (!(elapsedSec > 0)) return null;
    const { coastSec, holds } = _coastPlan(
      newest,
      flightState.records.data.get(icao24),
      elapsedSec,
    );
    if (!(elapsedSec > coastSec)) return null;
    return {
      reportEpochMs: Number.isFinite(newest.reportEpochMs)
        ? newest.reportEpochMs
        : newestMs,
      holds,
    };
  }

  function _isTrackWarmingUp() {
    if (!flightState._trackedIcao) return false;
    const history = flightState._positionHistory.get(flightState._trackedIcao);
    if (!history || history.length === 0) return true;
    const renderTime = Cesium.JulianDate.addSeconds(
      julianAt(flightState.now()),
      -displayDelayMs(flightState) / 1000,
      flightState._scratchWarmupTime,
    );
    return Cesium.JulianDate.lessThan(renderTime, history[0].time);
  }

  function _trackedDisplayCached() {
    return flightState._drReconcileValid &&
      flightState._drReconcileIcao === flightState._trackedIcao
      ? flightState._cachedDRPosition
      : null;
  }

  function _trackedVisualCached() {
    if (
      flightState._trackedIcao &&
      parts.rendering._modelOwnsVisual(flightState._trackedIcao)
    ) {
      const spec = parts.rendering._modelSpec(
        flightState.records.data.get(flightState._trackedIcao)?.klass,
      );
      return modelVisualAnchor(
        flightState._trackedModel.modelMatrix,
        spec.visualCenterNative,
        Number.isFinite(flightState._trackedModel.computedScale)
          ? flightState._trackedModel.computedScale
          : spec.scale,
        flightState._trackedVisualPos,
      );
    }
    return _trackedDisplayCached();
  }

  function _trackedModelCenterWorld() {
    if (
      !flightState._trackedIcao ||
      !flightState._trackedModel ||
      !parts.rendering._modelOwnsVisual(flightState._trackedIcao)
    )
      return null;
    return Cesium.Matrix4.getTranslation(
      flightState._trackedModel.modelMatrix,
      flightState._scratchTrailClip,
    );
  }

  function _trackedModelEnvelopeM() {
    if (
      !flightState._trackedIcao ||
      !flightState._trackedModel ||
      !parts.rendering._modelOwnsVisual(flightState._trackedIcao)
    )
      return 0;
    const spec = parts.rendering._modelSpec(
      flightState.records.data.get(flightState._trackedIcao)?.klass,
    );
    const scale = Number.isFinite(flightState._trackedModel.computedScale)
      ? flightState._trackedModel.computedScale
      : spec.scale;
    return spec.nativeRadiusM * scale;
  }

  function _trackedTrailCached() {
    if (
      flightState._trackedIcao &&
      parts.rendering._modelOwnsVisual(flightState._trackedIcao)
    ) {
      const spec = parts.rendering._modelSpec(
        flightState.records.data.get(flightState._trackedIcao)?.klass,
      );
      // Through the model's OWN render chain (modelVisualAnchor's hand-rolled
      // half-correction put this offset on the lateral axis — see
      // modelAnchorWorld).
      return modelAnchorWorld(
        flightState._trackedModel,
        spec.trailAnchorNative,
        flightState._trackedTrailPos,
      );
    }
    return _trackedDisplayCached();
  }

  function _resetTrackedDisplay() {
    flightState._drReconcileValid = false;
    flightState._drReconcileIcao = null;
    flightState._cachedDRFrame = -1;
    flightState._cachedDRPosition = null;
    flightState._cachedDRCourse = null;
    flightState._cachedDRSpeedMps = null;
    flightState._cachedDRHold = false;
    flightState._trackedCourseMs = 0;
  }

  return {
    _coastPlan,
    _signalLost,
    _isTrackWarmingUp,
    _trackedDisplayCached,
    _trackedVisualCached,
    _trackedModelCenterWorld,
    _trackedModelEnvelopeM,
    _trackedTrailCached,
    _resetTrackedDisplay,
  };
}
