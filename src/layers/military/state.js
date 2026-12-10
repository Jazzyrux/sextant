import * as Cesium from 'cesium';
import { createAircraftState } from '../aircraft/state.js';
import { MilitaryFlightRecords } from './records.js';
import { createMilitaryFeed } from './ingestion.js';

/** Military-family fields: the ENU scratch and the trail floor carto. */
const extra = {
  afterScratchCarto: () => ({
    _scratchEnu: new Cesium.Matrix4(),
  }),

  /** @type {Cesium.Cartographic} Scratch for _trailFloorPosition (per-frame safe). */
  atEnd: () => ({
    _scratchTrailCarto: new Cesium.Cartographic(),
  }),
};

const variant = {
  id: 'military',
  createFeed: createMilitaryFeed,
  Records: MilitaryFlightRecords,
  extra,
};

export function createFlightState({ source, services } = {}) {
  return createAircraftState({ variant, source, services });
}
