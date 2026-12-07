import * as Cesium from 'cesium';
import { hubBase } from '../../data/hub.js';
import { tn } from '../../i18n/index.js';

export const COMPANIES_WORLD_LAYER_ID = 'companies-world';

/** Couche du hub servie en mode monde (tous les pays, tous les points). */
const HUB_LAYER = 'entreprises-monde';

/** Attente entre deux lectures de la construction côté hub. */
const BUILD_RETRY_MS = 5000;

/**
 * Précision et provenance, telles que le hub les encode dans son tampon :
 * deux bits chacune, dans cet ordre. Le client n'invente aucun code.
 */
const PRECISION_CODES = Object.freeze(['address', 'exact', 'city', 'country']);
const SOURCE_CODES = Object.freeze([
  'register',
  'companies',
  'gazetteer',
  'natural-earth',
]);

const PRECISION_COLORS = Object.freeze({
  address: Cesium.Color.fromCssColorString('#2ecc71'),
  exact: Cesium.Color.fromCssColorString('#1abc9c'),
  city: Cesium.Color.fromCssColorString('#f1c40f'),
  country: Cesium.Color.fromCssColorString('#95a5a6'),
});

const VERTEX_SHADER = `
in float a_index; // inutilisé : gl_VertexID porte l'indice du point
in float a_noop;

uniform sampler2D u_positions;
uniform sampler2D u_meta;
uniform vec2 u_grid;
uniform vec3 u_eye;
uniform float u_pointSize;

out vec4 v_color;

const float WGS84_A = 6378137.0;
const float WGS84_E2 = 0.00669437999014;

vec4 texel(sampler2D map, int index) {
    int width = int(u_grid.x);
    vec2 uv = (vec2(float(index % width), float(index / width)) + 0.5) / u_grid;
    return texture(map, uv);
}

void main() {
    int index = gl_VertexID;
    vec4 packedPosition = texel(u_positions, index);
    float lat = (floor(packedPosition.r * 255.0 + 0.5) * 256.0 + floor(packedPosition.g * 255.0 + 0.5)) / 65535.0 * 180.0 - 90.0;
    float lon = (floor(packedPosition.b * 255.0 + 0.5) * 256.0 + floor(packedPosition.a * 255.0 + 0.5)) / 65535.0 * 360.0 - 180.0;

    float clat = cos(radians(lat));
    float slat = sin(radians(lat));
    float clon = cos(radians(lon));
    float slon = sin(radians(lon));
    float n = WGS84_A / sqrt(1.0 - WGS84_E2 * slat * slat);
    vec3 ecef = vec3(n * clat * clon, n * clat * slon, n * (1.0 - WGS84_E2) * slat);
    vec3 relativeToEye = ecef - u_eye;

    gl_Position = czm_viewProjection * vec4(relativeToEye, 1.0);
    gl_PointSize = clamp(u_pointSize * 6.0e6 / max(length(relativeToEye), 1.0), 1.0, 4.0);

    float code = floor(texel(u_meta, index).r * 255.0 + 0.5);
    int precisionCode = int(floor(code / 4.0 + 0.001));
    vec3 color;
    if (precisionCode == 0) color = vec3(0.180, 0.800, 0.443);       // address
    else if (precisionCode == 1) color = vec3(0.102, 0.737, 0.612);  // exact
    else if (precisionCode == 2) color = vec3(0.945, 0.769, 0.059);  // city
    else color = vec3(0.584, 0.647, 0.651);                          // country
    // La provenance (2 bits bas) ne change pas la teinte : elle reste lisible
    // point par point dans le tampon, pas mélangée à la couleur.
    v_color = vec4(color, 1.0);
    v_color *= 1.0 + a_noop * 0.0;
}
`;

const FRAGMENT_SHADER = `
in vec4 v_color;

void main() {
    out_FragColor = v_color;
}
`;

const formatTotal = (value) =>
  String(Math.round(Number(value) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/**
 * Entreprises du monde — la couche `entreprises-monde` du hub, tout entière.
 *
 * Le hub publie un tampon unique (positions quantifiées + précision/provenance)
 * couvrant TOUTES les entreprises de TOUS les pays présents en base. La couche
 * ne fabrique aucun point : elle télécharge ce tampon, le pose en texture et
 * dessine un point par entreprise dans une seule commande GPU. Le compteur
 * affiché est donc le nombre réel de lignes en base, pas un échantillon.
 *
 * @param {{fetchImpl?: typeof fetch}} [options]
 */
export function createCompaniesWorldLayer({
  fetchImpl = (...args) => globalThis.fetch(...args),
} = {}) {
  let viewer = null;
  let enabled = false;
  let world = null;
  let primitive = null;
  let retryTimer = null;
  let inflight = null;
  let error = null;
  let building = null;
  let lastUpdate = null;
  let meta = null;
  let samples = [];
  let drawn = 0;

  const styles = PRECISION_COLORS;

  function releaseWorld() {
    if (primitive) {
      primitive.show = false;
      if (viewer) viewer.scene.primitives.remove(primitive);
      primitive.destroy();
      primitive = null;
    }
    world = null;
    drawn = 0;
  }

  /** Deux textures : positions RGBA8, précision/provenance sur un octet. */
  function createWorldTextures(context, metaInfo, positions, codes) {
    const size = new Cesium.Cartesian2(metaInfo.width, metaInfo.height);
    const sampler = new Cesium.Sampler({
      minificationFilter: Cesium.TextureMinificationFilter.NEAREST,
      magnificationFilter: Cesium.TextureMagnificationFilter.NEAREST,
      wrapS: Cesium.TextureWrap.CLAMP_TO_EDGE,
      wrapT: Cesium.TextureWrap.CLAMP_TO_EDGE,
    });
    const positionTexture = new Cesium.Texture({
      context,
      width: metaInfo.width,
      height: metaInfo.height,
      pixelFormat: Cesium.PixelFormat.RGBA,
      pixelDatatype: Cesium.PixelDatatype.UNSIGNED_BYTE,
      flipY: false,
      sampler,
      source: {
        arrayBufferView: positions,
        width: metaInfo.width,
        height: metaInfo.height,
      },
    });
    const codeTexture = new Cesium.Texture({
      context,
      width: metaInfo.width,
      height: metaInfo.height,
      pixelFormat: Cesium.PixelFormat.LUMINANCE,
      pixelDatatype: Cesium.PixelDatatype.UNSIGNED_BYTE,
      flipY: false,
      sampler,
      source: {
        arrayBufferView: codes,
        width: metaInfo.width,
        height: metaInfo.height,
      },
    });
    return { positionTexture, codeTexture, size };
  }

  /**
   * Un seul sommet par entreprise, sans attribut de position : la texture porte
   * les coordonnées et `gl_VertexID` l'indice. Le tampon d'attribut sert
   * uniquement à donner au VertexArray son nombre de sommets.
   */
  function createPrimitive(context, count, textures) {
    const owner = {
      show: true,
      // Cesium peut appeler `update` plusieurs fois pour une même frame (passe
      // de rendu et passes dérivées) : 63,8 M sommets ne se dessinent qu'une fois.
      frame: -1,
      update(frameState) {
        if (!this.show || !frameState.passes.render) return;
        if (this.frame === frameState.frameNumber) return;
        this.frame = frameState.frameNumber;
        Cesium.Cartesian3.clone(frameState.camera.positionWC, eye);
        frameState.commandList.push(command);
      },
      isDestroyed: () => false,
      destroy() {
        if (!shaderProgram.isDestroyed()) shaderProgram.destroy();
        if (!vertexArray.isDestroyed()) vertexArray.destroy();
        if (!vertexBuffer.isDestroyed()) vertexBuffer.destroy();
        if (!textures.positionTexture.isDestroyed())
          textures.positionTexture.destroy();
        if (!textures.codeTexture.isDestroyed()) textures.codeTexture.destroy();
      },
    };
    // `createVertexBuffer` fournit la cible ARRAY_BUFFER ; un `Buffer` construit
    // à la main sans cible laisse WebGL en INVALID_ENUM sur chaque bind.
    const vertexBuffer = Cesium.Buffer.createVertexBuffer({
      context,
      sizeInBytes: Math.max(count, 1),
      usage: Cesium.BufferUsage?.STATIC_DRAW ?? 35044,
    });
    const vertexArray = new Cesium.VertexArray({
      context,
      attributes: [
        {
          index: 0,
          vertexBuffer,
          componentsPerAttribute: 1,
          componentDatatype: Cesium.ComponentDatatype.UNSIGNED_BYTE,
          normalize: true,
        },
      ],
    });
    const shaderProgram = Cesium.ShaderProgram.fromCache({
      context,
      vertexShaderSource: VERTEX_SHADER,
      fragmentShaderSource: FRAGMENT_SHADER,
      attributeLocations: { a_noop: 0 },
    });
    // Compile tout de suite : une erreur de shader doit être visible, pas au draw.
    void shaderProgram.allUniforms;

    const eye = new Cesium.Cartesian3();
    const pointSize = 2;
    const uniformMap = {
      u_positions: () => textures.positionTexture,
      u_meta: () => textures.codeTexture,
      u_grid: () => textures.size,
      u_eye: () => eye,
      u_pointSize: () => pointSize,
    };
    const command = new Cesium.DrawCommand({
      owner,
      vertexArray,
      shaderProgram,
      uniformMap,
      pass: Cesium.Pass.TRANSLUCENT,
      primitiveType: Cesium.PrimitiveType.POINTS,
      count,
      renderState: Cesium.RenderState.fromCache({
        depthTest: { enabled: true, func: Cesium.DepthFunction.LESS },
        depthMask: false,
        cull: { enabled: false },
        blending: {
          enabled: true,
          equation: Cesium.BlendEquation.ADD,
          func: {
            sourceRGB: Cesium.BlendFunction.SRC_ALPHA,
            destinationRGB: Cesium.BlendFunction.ONE_MINUS_SRC_ALPHA,
            sourceAlpha: Cesium.BlendFunction.ONE,
            destinationAlpha: Cesium.BlendFunction.ONE_MINUS_SOURCE_ALPHA,
          },
        },
      }),
    });
    // Cesium découpe la scène en frustums proche/lointain : sans ce drapeau,
    // 63,8 M sommets seraient soumis deux fois par frame.
    command.executeInClosestFrustum = true;

    return { owner, command };
  }

  /** Décode un extrait réel du tampon : lat/lon, précision et provenance. */
  function readSamples(positions, codes, count, metaInfo, max = 512) {
    const out = [];
    const limit = Math.min(count, metaInfo.width * metaInfo.height);
    const stride = Math.max(1, Math.floor(limit / max));
    for (let i = 0; i < limit && out.length < max; i += stride) {
      const offset = i * 4;
      const latValue =
        (positions[offset] * 256 + positions[offset + 1]) / 65535;
      const lonValue =
        (positions[offset + 2] * 256 + positions[offset + 3]) / 65535;
      const code = codes[i];
      const precision = PRECISION_CODES[code >> 2] || null;
      const pointSource = SOURCE_CODES[code & 3] || null;
      out.push({
        lat: latValue * 180 - 90,
        lon: lonValue * 360 - 180,
        precision,
        pointSource,
      });
    }
    return out;
  }

  async function loadWorld({ force = false } = {}) {
    if (inflight) return inflight;
    if (!force && meta && primitive) return true;
    inflight = (async () => {
      try {
        const base = `${hubBase()}/api/v1/layers/${HUB_LAYER}/world`;
        const infoResponse = await fetchImpl(base, {
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        });
        if (infoResponse.status === 202) {
          const progress = await infoResponse.json().catch(() => ({}));
          building = { rows: Number(progress.rows) || 0, at: Date.now() };
          error = null;
          scheduleRetry();
          return false;
        }
        if (!infoResponse.ok) throw new Error(`HTTP ${infoResponse.status}`);
        const info = await infoResponse.json();
        building = null;
        const expectedPositions = info.width * info.height * 4;
        const expectedCodes = info.width * info.height;
        const [positionsResponse, codesResponse] = await Promise.all([
          fetchImpl(`${base}/positions.bin`, { cache: 'no-store' }),
          fetchImpl(`${base}/meta.bin`, { cache: 'no-store' }),
        ]);
        if (!positionsResponse.ok)
          throw new Error(`HTTP ${positionsResponse.status}`);
        if (!codesResponse.ok) throw new Error(`HTTP ${codesResponse.status}`);
        const positions = new Uint8Array(await positionsResponse.arrayBuffer());
        const codes = new Uint8Array(await codesResponse.arrayBuffer());
        if (
          positions.byteLength !== expectedPositions ||
          codes.byteLength !== expectedCodes
        )
          throw new Error('tampon monde incomplet (reconstruction en cours)');
        meta = info;
        samples = readSamples(positions, codes, Number(info.count) || 0, info);
        if (viewer) {
          releaseWorld();
          const textures = createWorldTextures(
            viewer.scene.context,
            info,
            positions,
            codes,
          );
          const created = createPrimitive(
            viewer.scene.context,
            Number(info.count) || 0,
            textures,
          );
          primitive = created.owner;
          drawn = Number(info.count) || 0;
          viewer.scene.primitives.add(primitive);
        }
        error = null;
        lastUpdate = Date.now();
      } catch (failure) {
        error = failure;
        meta = null;
        samples = [];
        releaseWorld();
      } finally {
        inflight = null;
      }
      return !error;
    })();
    return inflight;
  }

  function scheduleRetry() {
    if (retryTimer || !enabled) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (enabled) void loadWorld();
    }, BUILD_RETRY_MS);
  }

  return {
    id: COMPANIES_WORLD_LAYER_ID,
    name: 'Entreprises du monde',
    icon: '◈',
    // La couche concrète de la couverture documentaire : les entreprises que
    // les registres publics déclarent, pays par pays.
    panelGroup: 'Couverture documentaire',
    panelGroupOrder: 71,
    source:
      'Hub · entreprises-monde (monde entier, précision et provenance par point)',
    updateInterval: 300_000,

    getSourceAvailability() {
      return {
        available: true,
        source: COMPANIES_WORLD_LAYER_ID,
        reason: null,
      };
    },

    init(nextViewer) {
      viewer = nextViewer;
    },

    enable() {
      enabled = true;
      if (primitive) primitive.show = true;
      void loadWorld();
      return true;
    },

    disable() {
      enabled = false;
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = null;
      if (primitive) primitive.show = false;
      return true;
    },

    /** Toutes les cinq minutes : la méta seule, jamais les 319 Mo. */
    async update() {
      if (!enabled) return true;
      if (!meta || !primitive) return loadWorld();
      try {
        const response = await fetchImpl(
          `${hubBase()}/api/v1/layers/${HUB_LAYER}/world`,
          { headers: { Accept: 'application/json' }, cache: 'no-store' },
        );
        if (response.status === 202) {
          const progress = await response.json().catch(() => ({}));
          building = { rows: Number(progress.rows) || 0, at: Date.now() };
          scheduleRetry();
          return true;
        }
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const info = await response.json();
        building = null;
        if (info.builtAt && info.builtAt !== meta.builtAt)
          return loadWorld({ force: true });
        return true;
      } catch (failure) {
        error = failure;
        return false;
      }
    },

    destroy() {
      enabled = false;
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = null;
      releaseWorld();
      samples = [];
      meta = null;
      viewer = null;
    },

    getCountries() {
      const list = Array.isArray(meta?.countries) ? meta.countries : [];
      return list.map((entry) => ({ country: entry.code, count: entry.rows }));
    },

    /** Ce que l'écran dessine réellement : un sommet par entreprise en base. */
    getRenderedCount() {
      return primitive && primitive.show ? drawn : 0;
    },

    getPrecisionStyles() {
      return styles;
    },

    getSamples(maxCount = 512) {
      return samples.slice(0, maxCount);
    },

    getStats() {
      const total = Number(meta?.total) || 0;
      const count = primitive && primitive.show ? drawn : 0;
      const countries = {};
      for (const entry of Array.isArray(meta?.countries) ? meta.countries : [])
        countries[entry.code] = Number(entry.rows) || 0;
      const countryCount = Object.keys(countries).length;
      return {
        // Le panneau affiche le total réel de la base, pas un échantillon,
        // avec le nombre de pays distincts que ce total couvre.
        count,
        countLabel: total
          ? `${formatTotal(total)} · ${tn(
              countryCount,
              '{count} pays',
              '{count} pays',
              { count: formatTotal(countryCount) },
            )}`
          : undefined,
        countryCount,
        total,
        plotted: Number(meta?.count) || 0,
        unplotted: Number(meta?.unplotted) || 0,
        countries,
        precisions: { ...(meta?.precisions || {}) },
        mode: meta ? 'world' : 'absent',
        // Extrait réellement décodé du tampon : un point = une précision + une
        // provenance, jamais une valeur par défaut.
        sample: samples.slice(0, 8),
        building,
        hub: hubBase(),
        lastUpdate,
        error: error ? String(error.message || error) : null,
      };
    },
  };
}
