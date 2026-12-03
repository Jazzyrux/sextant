import * as Cesium from 'cesium';
import { msg } from '../../i18n/marker.js';
import { formatNumber, t } from '../../i18n/index.js';
import {
  BUSINESSES_LAYER_ID,
  businessPixelSize,
  businessSectorColor,
} from './policy.js';
export * from './policy.js';

const OVERLAY_SOURCE_ID = BUSINESSES_LAYER_ID;
const LABEL_LIMIT = 40;
// Above this grid zoom a cell is smaller than a town: the map switches from
// density cells to the companies themselves.
const CLOSE_ZOOM = 11;
// Cesium samples a whole batch per terrain request: 256 points is one round
// trip per batch instead of one per company.
const CLAMP_BATCH = 256;
const EMPTY = msg(
  'No companies collected yet. Start the agents from the Business Intelligence bar.',
);

/**
 * Business Intelligence: every company the two server agents have collected,
 * drawn as points coloured by sector and sized by completeness and staff.
 *
 * The layer owns no collection. It reads `/api/pipeline/businesses/companies`
 * and `/api/pipeline/businesses/clusters` — the pipeline connects the agents'
 * book instead of this layer calling StarNet directly — and falls back to a
 * bundled `business-snapshot.json` when the app is served statically.
 *
 * Session-only: like OSM Places, it never enters share links or stored layer
 * state, because its content belongs to this machine's agent book.
 * @param {{overlayHost: object}} options
 */
export function createBusinessesLayer({
  overlayHost,
  fetchImpl = (...args) => fetch(...args),
} = {}) {
  if (!overlayHost)
    throw new TypeError('Business Intelligence requires an overlay host');
  let viewer = null;
  // One primitive collection, not one Entity per company: 6 000 Cesium
  // entities — each with a CLAMP_TO_GROUND height reference sampled every
  // frame — is what made the layer look like it would never finish loading.
  let points = null;
  let enabled = false;
  let companies = [];
  // Two modes: the whole world as a density grid, or one country as rows. The
  // world has 100 000+ located companies, which no point layer can draw apart
  // and no fixed row cap can represent fairly; a country has a few thousand.
  let mode = 'clusters';
  let scope = { country: null, zoom: 4 };
  let clusterMeta = null;
  // A country scope is also a camera instruction: after its rows land, frame
  // them once. Refreshing every 30 s must not steal the camera back.
  let frameOnNextLoad = false;
  let statusMessage = EMPTY;
  let lastUpdate = null;
  let error = null;
  let source = null;
  let inflight = null;
  let clampToken = 0;
  let layout = null;
  let terrainTiles = null;
  let terrainPending = 0;
  // What the camera is looking at, in the terms the density route speaks:
  // a grid zoom and a viewport. Kept so a camera move can be compared with the
  // last query instead of re-fetching on every frame.
  let cameraState = { zoom: null, bbox: null };
  let cameraMoved = null;
  let cameraTimer = null;
  // Census-versus-book counts per source, read from the pipeline. A source
  // capped below its complete register must be visible here too, not only in
  // the operations panel.
  let completeness = null;
  let completenessAt = 0;

  async function loadCompleteness() {
    if (completeness && Date.now() - completenessAt < 5 * 60_000) return;
    try {
      const response = await fetchImpl(
        '/api/pipeline/businesses/completeness',
        { headers: { Accept: 'application/json' }, cache: 'no-store' },
      );
      if (!response.ok) return;
      const payload = await response.json();
      if (payload?.totals) {
        completeness = payload;
        completenessAt = Date.now();
      }
    } catch {
      // The panel keeps the last measured counts rather than inventing zeroes.
    }
  }

  /**
   * Put the points on the relief, batch by batch, without an Entity each.
   * `globe.getHeight` answers from the loaded tiles (the same source as the
   * draped imagery), and `undefined` for tiles still in flight — those keep
   * their ellipsoid position until the tile-load listener calls this again.
   * A redraw or a disable invalidates the token, so an old batch cannot write
   * positions into a newer render.
   */
  function clampToTerrain(positions, primitives, token, heights) {
    const globe = viewer?.scene?.globe;
    if (!globe || typeof globe.getHeight !== 'function') return;
    for (let offset = 0; offset < positions.length; offset += CLAMP_BATCH) {
      if (token !== clampToken || !enabled || !points) return;
      const end = Math.min(offset + CLAMP_BATCH, positions.length);
      let moved = false;
      for (let index = offset; index < end; index += 1) {
        const cartographic = Cesium.Cartographic.fromCartesian(
          positions[index],
        );
        if (!cartographic) continue;
        const height = globe.getHeight(cartographic);
        if (!Number.isFinite(height)) continue;
        // Re-writing a position the point already has costs a matrix update
        // per point: only the height that actually changed is applied.
        if (heights[index] === height) continue;
        heights[index] = height;
        primitives[index].position = Cesium.Cartesian3.fromRadians(
          cartographic.longitude,
          cartographic.latitude,
          height,
        );
        moved = true;
      }
      if (moved) viewer.scene.requestRender?.();
    }
  }

  /** Fly to everything currently drawn; the caller asked for this country. */
  function frameDrawn() {
    if (!viewer || !layout?.positions.length) return false;
    const sphere = Cesium.BoundingSphere.fromPoints(layout.positions);
    sphere.radius = Math.max(sphere.radius, 1000);
    viewer.camera?.flyToBoundingSphere?.(sphere, {
      offset: new Cesium.HeadingPitchRange(
        0,
        Cesium.Math.toRadians(-60),
        Math.max(60_000, sphere.radius * 2.6),
      ),
      duration: 2,
    });
    return true;
  }

  /** A cluster's dot: the count is the magnitude, not the completeness. */
  function clusterPixelSize(cluster) {
    const count = Math.max(1, Number(cluster?.count) || 1);
    return Math.max(7, Math.min(42, 7 + Math.log10(count + 1) * 11));
  }

  function render() {
    if (!points) return;
    clampToken += 1;
    const token = clampToken;
    points.removeAll();
    const overlay = [];
    const placed = companies.filter(
      (company) => Number.isFinite(company.lat) && Number.isFinite(company.lon),
    );
    const labels = (mode === 'clusters' ? [] : placed)
      .filter((company) => company.name)
      .slice()
      .sort(
        (left, right) => (right.completeness || 0) - (left.completeness || 0),
      )
      .slice(0, LABEL_LIMIT);
    const placedPositions = [];
    const placedPrimitives = [];
    for (const company of placed) {
      const clustered = mode === 'clusters';
      const color = Cesium.Color.fromCssColorString(
        businessSectorColor(company.sector),
      );
      const position = Cesium.Cartesian3.fromDegrees(company.lon, company.lat);
      placedPositions.push(position);
      placedPrimitives.push(
        points.add({
          position,
          pixelSize: clustered
            ? clusterPixelSize(company)
            : businessPixelSize(company),
          color: clustered ? color.withAlpha(0.85) : color,
          outlineColor: Cesium.Color.BLACK.withAlpha(0.85),
          outlineWidth: 1.5,
          disableDepthTestDistance: 2500,
          // A plain descriptor, not an Entity: worldProbe reads it as a record.
          id: {
            kind: company.kind || 'company',
            count: company.count ?? null,
            name: company.name,
            sector: company.sector,
            city: company.city,
            country: company.country,
            address: company.address,
            phone: company.phone,
            email: company.email,
            website: company.website,
            employees: company.employees,
            revenue: company.revenue,
            revenueBasis: company.revenueBasis,
            completeness: company.completeness,
            demo: company.demo,
            lat: company.lat,
            lon: company.lon,
          },
        }),
      );
    }
    layout = {
      positions: placedPositions,
      primitives: placedPrimitives,
      token,
      heights: new Array(placedPositions.length).fill(Number.NaN),
    };
    if (enabled)
      clampToTerrain(
        layout.positions,
        layout.primitives,
        layout.token,
        layout.heights,
      );
    for (const company of labels) {
      overlay.push({
        id: company.id,
        position: Cesium.Cartesian3.fromDegrees(company.lon, company.lat),
        variant: 'label',
        title: company.name.slice(0, 44),
        accent: businessSectorColor(company.sector),
        priority: LABEL_LIMIT - overlay.length,
        collisionGroup: 'ambient-label',
        paintLane: 'ambient-label',
        interactive: false,
        edgeFade: 'keyhole',
        horizonCull: true,
        terrainOcclusion: false,
        gapPx: 12,
        verticalOnly: true,
        placement: 'above',
      });
    }
    if (enabled)
      overlayHost.setEntries(OVERLAY_SOURCE_ID, overlay, {
        cohortLimit: LABEL_LIMIT,
        collisionCapacity: LABEL_LIMIT,
        moving: false,
      });
  }

  /**
   * The grid the camera is actually looking at.
   *
   * The density route aggregates on a lat/lon grid whose step is derived from a
   * zoom. Leaving that zoom at a fixed 4 was what turned the globe into one dot
   * per country: the grid never refined, whatever the camera did, and only the
   * 600 densest cells survived the row cap — an empty country was not "empty",
   * it was simply not in the top 600. The zoom is therefore derived from the
   * camera height, so one cell is roughly a dozen pixels on screen at any
   * altitude, and the request carries the viewport so a zoomed-in camera asks
   * only for the cells it can see.
   */
  function cameraGrid() {
    const scene = viewer?.scene;
    const camera = viewer?.camera;
    if (!scene || !camera) return { zoom: scope.zoom, bbox: null };
    let zoom = scope.zoom;
    const height = Number(camera.positionCartographic?.height);
    const fovy = Number(camera.frustum?.fovy) || Cesium.Math.toRadians(60);
    const pixels = Number(scene.canvas?.clientHeight) || 900;
    if (Number.isFinite(height) && height > 0) {
      const metresPerPixel = (2 * height * Math.tan(fovy / 2)) / pixels;
      // ~12 px per cell: dense enough to read as a distribution, wide enough
      // that a dot stays a clickable target.
      const cellDegrees = (metresPerPixel * 12) / 111_320;
      zoom = Math.round(Math.log2(180 / Math.max(cellDegrees, 1e-6)));
    }
    let bbox = null;
    try {
      const rectangle = scene.camera.computeViewRectangle?.(
        scene.globe?.ellipsoid,
      );
      if (rectangle) {
        const west = Cesium.Math.toDegrees(rectangle.west);
        const south = Cesium.Math.toDegrees(rectangle.south);
        const east = Cesium.Math.toDegrees(rectangle.east);
        const north = Cesium.Math.toDegrees(rectangle.north);
        if ([west, south, east, north].every(Number.isFinite) && west < east)
          bbox = { west, south, east, north };
      }
    } catch {
      // A camera with no globe under it has no view rectangle: keep the world.
    }
    return { zoom: Math.max(0, Math.min(18, zoom)), bbox };
  }

  /** True when the camera moved far enough to deserve a new query. */
  function gridChanged(next, previous) {
    if (!previous || previous.zoom === null) return true;
    if (next.zoom !== previous.zoom) return true;
    const a = next.bbox;
    const b = previous.bbox;
    if (!a || !b) return Boolean(a) !== Boolean(b);
    const width = Math.max(a.east - a.west, 1e-6);
    const height = Math.max(a.north - a.south, 1e-6);
    const movedLon = Math.abs((a.west + a.east) / 2 - (b.west + b.east) / 2);
    const movedLat = Math.abs(
      (a.south + a.north) / 2 - (b.south + b.north) / 2,
    );
    const resized =
      Math.abs(width - (b.east - b.west)) > width * 0.3 ||
      Math.abs(height - (b.north - b.south)) > height * 0.3;
    return movedLon > width * 0.25 || movedLat > height * 0.25 || resized;
  }

  /** The URL the current scope asks for: one country's rows, or a grid. */
  function scopeUrl() {
    if (scope.country) {
      const params = new URLSearchParams({
        country: scope.country,
        limit: '20000',
      });
      return {
        url: `/api/pipeline/businesses/companies?${params}`,
        mode: 'rows',
      };
    }
    cameraState = cameraGrid();
    const params = new URLSearchParams({
      zoom: String(cameraState.zoom),
      limit: '1800',
    });
    if (cameraState.bbox) {
      const { west, south, east, north } = cameraState.bbox;
      const box = [west, south, east, north]
        .map((value) => value.toFixed(4))
        .join(',');
      // Close enough that a cell would be a neighbourhood: draw the companies
      // themselves, inside the viewport only, instead of a density blob.
      if (cameraState.zoom >= CLOSE_ZOOM) {
        const rows = new URLSearchParams({ bbox: box, limit: '20000' });
        return {
          url: `/api/pipeline/businesses/companies?${rows}`,
          mode: 'rows',
        };
      }
      params.set('bbox', box);
    }
    return {
      url: `/api/pipeline/businesses/clusters?${params}`,
      mode: 'clusters',
    };
  }

  async function load() {
    if (inflight) return inflight;
    inflight = (async () => {
      const request = scopeUrl();
      mode = request.mode;
      try {
        const response = await fetchImpl(request.url, {
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const payload = await response.json();
        if (mode === 'clusters') {
          clusterMeta = {
            total: payload.total ?? 0,
            step: payload.step ?? null,
            zoom: payload.zoom ?? scope.zoom,
          };
          companies = (
            Array.isArray(payload.clusters) ? payload.clusters : []
          ).map((cluster) => ({
            ...cluster,
            kind: 'cluster',
            id: `cell:${cluster.cell}`,
            name: `${cluster.count.toLocaleString('fr-FR')} entreprises`,
            sector: null,
          }));
        } else {
          clusterMeta = null;
          companies = Array.isArray(payload.companies) ? payload.companies : [];
        }
        source = 'agents';
        error = null;
        statusMessage = companies.length
          ? msg('Business book loaded from the agents')
          : EMPTY;
      } catch (apiError) {
        // A static build has no agent process behind it: read the snapshot the
        // operator exported, and say so rather than showing an empty layer.
        try {
          const response = await fetchImpl('/business-snapshot.json', {
            headers: { Accept: 'application/json' },
            cache: 'no-store',
          });
          if (!response.ok) throw apiError;
          const payload = await response.json();
          companies = Array.isArray(payload.companies) ? payload.companies : [];
          mode = 'rows';
          clusterMeta = null;
          source = 'snapshot';
          error = null;
          statusMessage = companies.length
            ? msg('Business book loaded from the published snapshot')
            : EMPTY;
        } catch {
          companies = [];
          error = apiError;
          statusMessage = msg('Business agents unreachable');
        }
      } finally {
        lastUpdate = Date.now();
        inflight = null;
      }
      render();
      if (frameOnNextLoad) {
        frameOnNextLoad = false;
        frameDrawn();
      }
      return true;
    })();
    return inflight;
  }

  return {
    id: BUSINESSES_LAYER_ID,
    name: 'Business Intelligence',
    icon: '◆',
    panelGroup: 'Entreprises',
    panelGroupOrder: 60,
    source: 'Registres publics · OpenStreetMap · GLEIF',
    updateInterval: 30_000,

    getSourceAvailability() {
      return { available: true, source: BUSINESSES_LAYER_ID, reason: null };
    },

    init(nextViewer) {
      // A second init must replace the collection, not stack a new one on it.
      if (terrainTiles) terrainTiles();
      terrainTiles = null;
      if (points && nextViewer) nextViewer.scene.primitives.remove(points);
      viewer = nextViewer;
      points = new Cesium.PointPrimitiveCollection();
      points.show = false;
      viewer.scene.primitives.add(points);
      overlayHost.setVisible(OVERLAY_SOURCE_ID, false);
      // Terrain arrives after the first render: re-place the points once the
      // tiles that cover them are loaded.
      terrainTiles =
        viewer.scene.globe?.tileLoadProgressEvent?.addEventListener(
          (pending) => {
            // Only the loading → loaded transition is worth a re-clamp: a
            // steady stream of 0 events would otherwise re-place the points
            // on every frame the tile queue reports.
            const wasLoading = terrainPending > 0;
            terrainPending = pending;
            if (pending > 0 || !wasLoading || !enabled || !layout) return;
            clampToTerrain(
              layout.positions,
              layout.primitives,
              layout.token,
              layout.heights,
            );
          },
        ) ?? null;
      // A camera move is a request for the grid at the new scale. The refresh
      // is debounced: a fly-to fires moveEnd once, a wheel gesture many times.
      cameraMoved =
        viewer.camera?.moveEnd?.addEventListener?.(() => {
          if (!enabled || mode !== 'clusters') return;
          if (cameraTimer) clearTimeout(cameraTimer);
          cameraTimer = setTimeout(() => {
            cameraTimer = null;
            if (!enabled) return;
            if (gridChanged(cameraGrid(), cameraState)) void load();
          }, 900);
        }) ?? null;
    },

    enable() {
      enabled = true;
      if (points) points.show = true;
      overlayHost.setVisible(OVERLAY_SOURCE_ID, true);
      render();
      // Turning the layer on with a country already selected is the panel's
      // "show me this country": frame it as soon as its rows arrive.
      frameOnNextLoad = Boolean(scope.country);
      void loadCompleteness();
      void load();
      return true;
    },

    disable() {
      enabled = false;
      clampToken += 1;
      if (points) points.show = false;
      overlayHost.clearSource(OVERLAY_SOURCE_ID);
      overlayHost.setVisible(OVERLAY_SOURCE_ID, false);
      return true;
    },

    async update() {
      if (!enabled) return true;
      void loadCompleteness();
      return load();
    },

    destroy() {
      enabled = false;
      if (cameraTimer) clearTimeout(cameraTimer);
      cameraTimer = null;
      cameraMoved?.();
      cameraMoved = null;
      companies = [];
      overlayHost.clearSource(OVERLAY_SOURCE_ID);
      overlayHost.setVisible(OVERLAY_SOURCE_ID, false);
      if (terrainTiles) terrainTiles();
      terrainTiles = null;
      layout = null;
      if (points && viewer) {
        points.removeAll();
        viewer.scene.primitives.remove(points);
      }
      points = null;
      viewer = null;
    },

    /**
     * Restrict the layer to one country, or back to the whole world.
     * `country` is an ISO 3166-1 alpha-2 code (case-insensitive); anything else
     * clears the scope. `zoom` sets the grid step of the world view.
     */
    setScope(next = {}) {
      if (Object.hasOwn(next, 'country')) {
        const code = String(next.country || '')
          .trim()
          .toUpperCase();
        scope.country = /^[A-Z]{2}$/.test(code) ? code : null;
      }
      if (Number.isFinite(Number(next.zoom)))
        scope.zoom = Math.max(0, Math.min(18, Number(next.zoom)));
      // Framing belongs to an explicit scope change, not to the 30 s refresh.
      frameOnNextLoad = Boolean(scope.country);
      if (enabled) void load();
      return { ...scope };
    },

    getScope() {
      return { ...scope, mode };
    },

    /** Frame what is drawn right now (the panel's "show me this country"). */
    frame() {
      return frameDrawn();
    },

    /** Replace the set from outside (the chat highlights its results). */
    setCompanies(next, meta = null) {
      companies = Array.isArray(next) ? next.slice() : [];
      statusMessage = meta?.label || msg('Business book selected by the chat');
      lastUpdate = Date.now();
      render();
    },

    getCompanies() {
      return companies.slice();
    },

    getStats() {
      const enriched = companies.filter(
        (company) => company.confidence !== 'low',
      ).length;
      // In cluster mode `companies` holds map cells, not companies. An
      // unlabelled count beside a 1.1 M-company bar reads as another company
      // total; name what is actually drawn.
      const countLabel =
        mode === 'clusters'
          ? t('{count} map cells', {
              count: formatNumber(companies.length),
            })
          : t('{count} companies', {
              count: formatNumber(companies.length),
            });
      return {
        count: companies.length,
        countLabel,
        mode,
        scope: { ...scope },
        clusters: clusterMeta,
        lastUpdate,
        error: error ? error.message : null,
        source,
        statusMessage,
        enriched,
        // `truncated` is the number of sources whose complete register is not
        // entirely in this book; the panel and the chat read it as a warning,
        // never as a detail.
        completeness: completeness?.totals || null,
        truncatedSources: completeness
          ? completeness.sources
              .filter((row) => row.status === 'truncated')
              .map((row) => ({
                source: row.source,
                promoted: row.promoted,
                totalInCensus: row.totalInCensus,
              }))
          : null,
      };
    },

    getAnalystRecords(maxCount = 2000) {
      if (!enabled) return [];
      const limit = Number.isFinite(maxCount)
        ? Math.max(1, Math.floor(maxCount))
        : 2000;
      return companies.slice(0, limit).map((company) => ({ ...company }));
    },
  };
}
