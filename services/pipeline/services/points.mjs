/* Couche 3 — cas d'usage des points servis par le pipeline. */

import { toolPayload } from './tool-payload.mjs';

export function pipelineLayers(args) {
  return toolPayload('pipeline_layers', args);
}

export function pipelinePoints(args) {
  return toolPayload('pipeline_points', args);
}
