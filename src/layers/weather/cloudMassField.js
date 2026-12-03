/**
 * Cloud masses derived from the official infrared cloud raster.
 *
 * The source product is a flat NOAA/GOES infrared image whose alpha channel is
 * already the cloud mask (see `infraredAlpha`). This module samples that mask
 * into a coarse grid, then places a small number of deterministic puffs per
 * cloudy cell. A puff is a readability volume, not an observed 3D cloud-top
 * measurement: its height, thickness and opacity come from the raster's
 * brightness/coverage, never from a source that publishes cloud geometry.
 */

export const CLOUD_MASS_GRID = Object.freeze({ cols: 48, rows: 24 });
export const CLOUD_MASS_MAX_PUFFS = 300;
export const CLOUD_MASS_MIN_ALPHA = 18;
export const CLOUD_MASS_MIN_COVERAGE = 0.08;

const clamp01 = (value) => Math.max(0, Math.min(1, value));

/** Stable 0–1 hash: the same raster always yields the same puff layout. */
function hash(x, y, salt = 0) {
  const value = Math.sin(x * 127.1 + y * 311.7 + salt * 74.7) * 43758.5453;
  return value - Math.floor(value);
}

function wrapLongitude(lon) {
  if (lon > 180) return lon - 360;
  if (lon < -180) return lon + 360;
  return lon;
}

/**
 * Aggregate RGBA pixels into covered cells.
 *
 * @param {{width:number,height:number,data:ArrayLike<number>}} pixels
 * @param {{west:number,south:number,east:number,north:number}} bounds
 * @param {{cols?:number,rows?:number,threshold?:number}} [options]
 * @returns {{cells:Array<object>,cols:number,rows:number,bounds:object}}
 */
export function sampleCloudGrid(
  pixels,
  bounds,
  {
    cols = CLOUD_MASS_GRID.cols,
    rows = CLOUD_MASS_GRID.rows,
    threshold = CLOUD_MASS_MIN_ALPHA,
  } = {},
) {
  const width = Math.max(1, Math.floor(Number(pixels?.width) || 0));
  const height = Math.max(1, Math.floor(Number(pixels?.height) || 0));
  const data = pixels?.data;
  if (
    !data ||
    data.length < width * height * 4 ||
    !bounds ||
    !Number.isFinite(bounds.west) ||
    !Number.isFinite(bounds.south) ||
    !Number.isFinite(bounds.east) ||
    !Number.isFinite(bounds.north)
  ) {
    return { cells: [], cols, rows, bounds: bounds || null };
  }

  const safeCols = Math.max(1, Math.min(128, Math.floor(cols)));
  const safeRows = Math.max(1, Math.min(64, Math.floor(rows)));
  const west = bounds.west;
  const south = bounds.south;
  const lonSpan =
    bounds.east >= west ? bounds.east - west : 360 - west + bounds.east;
  const latSpan = bounds.north - south;
  const cells = [];

  for (let y = 0; y < safeRows; y++) {
    const y0 = Math.floor((y * height) / safeRows);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * height) / safeRows));
    for (let x = 0; x < safeCols; x++) {
      const x0 = Math.floor((x * width) / safeCols);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * width) / safeCols));
      let samples = 0;
      let covered = 0;
      let alphaSum = 0;
      let brightnessSum = 0;
      for (let py = y0; py < y1; py++) {
        const row = py * width;
        for (let px = x0; px < x1; px++) {
          const offset = (row + px) * 4;
          const alpha = data[offset + 3] || 0;
          samples++;
          if (alpha < threshold) continue;
          covered++;
          alphaSum += alpha;
          brightnessSum +=
            Math.max(data[offset], data[offset + 1], data[offset + 2]) / 255;
        }
      }
      if (!samples || !covered) continue;
      const coverage = covered / samples;
      if (coverage < CLOUD_MASS_MIN_COVERAGE) continue;
      const meanAlpha = alphaSum / covered / 255;
      const brightness = brightnessSum / covered;
      cells.push({
        index: y * safeCols + x,
        x,
        y,
        lon: wrapLongitude(west + ((x + 0.5) / safeCols) * lonSpan),
        lat: south + ((y + 0.5) / safeRows) * latSpan,
        coverage,
        brightness: clamp01(brightness),
        density: clamp01(
          coverage * (0.55 + 0.45 * brightness) * (0.55 + 0.45 * meanAlpha),
        ),
        lonSpan: lonSpan / safeCols,
        latSpan: latSpan / safeRows,
      });
    }
  }

  return { cells, cols: safeCols, rows: safeRows, bounds: { ...bounds } };
}

/**
 * Turn cloudy cells into at most `max` deterministic billboard descriptors.
 * Denser cells get first claim on the budget; each cell contributes one to
 * three puffs with a stable offset and size.
 *
 * @param {Array<object>} cells
 * @param {{max?:number}} [options]
 * @returns {Array<object>}
 */
export function buildCloudPuffs(cells, { max = CLOUD_MASS_MAX_PUFFS } = {}) {
  if (!Array.isArray(cells) || !cells.length) return [];
  const limit = Math.max(0, Math.floor(max));
  if (!limit) return [];
  const ordered = [...cells].sort(
    (a, b) => (b.density || 0) - (a.density || 0) || a.index - b.index,
  );
  const candidates = [];
  for (const cell of ordered) {
    const density = clamp01(cell.density);
    const count =
      1 + Math.floor(hash(cell.x, cell.y, 1) * (1.4 + density * 1.6));
    for (let i = 0; i < count; i++) {
      const jitterX = (hash(cell.x, cell.y, 2 + i * 3) - 0.5) * 0.68;
      const jitterY = (hash(cell.x, cell.y, 3 + i * 3) - 0.5) * 0.68;
      const spread = hash(cell.x, cell.y, 4 + i * 3);
      candidates.push({
        lon: wrapLongitude(cell.lon + jitterX * cell.lonSpan),
        lat: Math.max(-89, Math.min(89, cell.lat + jitterY * cell.latSpan)),
        // Bright, dense cloud cells read as taller masses. The range is a
        // legibility envelope, not an observed cloud-top altitude.
        heightM: 1500 + cell.brightness * 7600 + spread * 1400,
        sizeM: 15000 + density * 65000 + spread * 14000,
        opacity: Math.min(0.46, 0.14 + density * 0.26 + spread * 0.05),
        aspect: 0.56 + spread * 0.34,
        rotation: spread * Math.PI * 2,
        priority: density + spread * 0.08,
      });
    }
  }
  candidates.sort((a, b) => b.priority - a.priority);
  return candidates.slice(0, limit).map(({ priority, ...puff }) => puff);
}

/**
 * Sample a canvas (usually the acquired infrared mosaic) into puff descriptors.
 * The canvas is only read once per frame through a small offscreen grid.
 *
 * @param {object} source - Canvas/ImageBitmap with `getContext` or pixel data.
 * @param {{west:number,south:number,east:number,north:number}} bounds
 * @param {{createCanvas?:Function,cols?:number,rows?:number,threshold?:number,max?:number}} [options]
 * @returns {{cells:Array<object>,puffs:Array<object>}}
 */
export function sampleCloudMassField(
  source,
  bounds,
  {
    createCanvas = () => globalThis.document?.createElement?.('canvas'),
    cols = CLOUD_MASS_GRID.cols,
    rows = CLOUD_MASS_GRID.rows,
    threshold = CLOUD_MASS_MIN_ALPHA,
    max = CLOUD_MASS_MAX_PUFFS,
  } = {},
) {
  if (!source || typeof source.getContext !== 'function') {
    return { cells: [], puffs: [] };
  }
  const sampleWidth = Math.max(1, Math.min(256, cols * 4));
  const sampleHeight = Math.max(1, Math.min(128, rows * 4));
  let sample;
  try {
    sample = createCanvas();
    if (!sample) return { cells: [], puffs: [] };
    sample.width = sampleWidth;
    sample.height = sampleHeight;
    const context = sample.getContext('2d', { willReadFrequently: true });
    if (!context) return { cells: [], puffs: [] };
    context.drawImage(source, 0, 0, sampleWidth, sampleHeight);
    const pixels = context.getImageData(0, 0, sampleWidth, sampleHeight);
    const grid = sampleCloudGrid(pixels, bounds, { cols, rows, threshold });
    return { ...grid, puffs: buildCloudPuffs(grid.cells, { max }) };
  } catch {
    return { cells: [], puffs: [] };
  }
}
