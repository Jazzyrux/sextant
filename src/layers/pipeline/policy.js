/**
 * Pipeline layer presentation.
 *
 * The layer draws points the pipeline MCP already returned, one descriptor at a
 * time. It computes no coordinate and invents no source: a point keeps the
 * source that served it, and a descriptor with no points is counted as such.
 */

export const PIPELINE_LAYER_ID = 'pipeline';

export const PIPELINE_SOURCE_COLORS = Object.freeze({
  ckan: '#7fe3ff',
  macro: '#ffd166',
  businesses: '#8fe388',
  pipeline: '#b8a4ff',
});

export function pipelineColor(point) {
  const source = String(point?.source || 'pipeline').toLowerCase();
  return PIPELINE_SOURCE_COLORS[source] || PIPELINE_SOURCE_COLORS.pipeline;
}

/** One row is one dot; no weight is invented from a missing measure. */
export function pipelinePixelSize() {
  return 6;
}

export function pipelineLabel(point) {
  for (const value of [point?.label, point?.name, point?.dataset]) {
    const text = String(value || '').trim();
    if (text) return text.slice(0, 60);
  }
  return String(point?.source || 'Pipeline').slice(0, 60);
}

export function pipelineTitle(point) {
  const parts = [point?.source, point?.label, point?.dataset, point?.portal]
    .map((value) =>
      value === null || value === undefined ? '' : String(value).trim(),
    )
    .filter(Boolean);
  return parts.length ? parts.join(' · ').slice(0, 160) : 'Pipeline';
}
