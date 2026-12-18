import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { createAisStreamAdapter } from '../../../src/data/aisStreamAdapter.js';
import { parseSilenceTimeoutEnv } from '../../../src/data/aisWatchdog.js';
import { clampInt } from '../common/query.js';
import {
  AISSTREAM_CACHE_MAX,
  AISSTREAM_STALE_MS,
  ingestAisStreamEnvelope,
  readAisTrack,
  aisStreamRows,
  newestAisPositionAt,
} from './ais-store.js';
// ---------------------------------------------------------------------------
// AISStream live vessel cache state
// ---------------------------------------------------------------------------
const AISSTREAM_URL = 'wss://stream.aisstream.io/v0/stream';
const DIGITRAFFIC_AIS_URL = 'https://meri.digitraffic.fi/api/ais/v1/locations';
/**
 * Limite fournisseur retenue (source tierce : 20° × 20° = 400 deg² par flux,
 * 2 flux par clé, 50 messages/s). La documentation officielle AISStream montre
 * aussi une boîte mondiale et 3 connexions par compte ; on reste borne ici
 * pour ne jamais envoyer une souscription hors limite.
 */
export const AISSTREAM_LIMITE_FOURNISSEUR = Object.freeze({
  surfaceMaxDeg2: 400,
  fluxMax: 2,
  messagesParSecondeMax: 50,
});
// Deux boîtes de 400 deg² au maximum (France métropolitaine et approches
// atlantiques) : toute autre emprise passe par AISSTREAM_BOUNDING_BOXES.
const AISSTREAM_DEFAULT_BBOXES = Object.freeze([
  Object.freeze([[41, -6], [61, 14]]),
  Object.freeze([[31, -20], [51, 0]]),
]);
const AISSTREAM_DEFAULT_MESSAGE_TYPES = [
  'PositionReport',
  'StandardClassBPositionReport',
  'ExtendedClassBPositionReport',
  'ShipStaticData',
  'StaticDataReport',
];
// Watchdog budgets (policy lives in src/data/aisWatchdog.js). Silence is
// REPORTED quickly and ACTED ON slowly: a dead feed must read as dead within
// ~2 min, but recycling the socket is throttled so recovery can never become a
// reconnect cycle against AISStream's one-connection-per-key limit.
const AISSTREAM_SILENCE_REPORT_MS = 120_000;
/** Recycle threshold as a multiple of the report threshold. */
const AISSTREAM_RECYCLE_RATIO = 2.5;
const AISSTREAM_BACKOFF_MS = Object.freeze([5_000, 15_000, 60_000, 300_000]);
/** Slow retry cadence once the ladder is spent and the feed reads DOWN. */
const AISSTREAM_DOWN_RETRY_MS = 900_000;
/**
 * Probe cadence while AISStream is rejecting the key. Retrying cannot fix a
 * bad credential, so this exists only to recover from an upstream-side
 * mistake — it must never approach the ladder's pace.
 */
const AISSTREAM_AUTH_PROBE_MS = 3_600_000;
/** How often the watchdog re-evaluates without request traffic. */
const AISSTREAM_TICK_MS = 15_000;

/**
 * @type {ReturnType<typeof createAisStreamAdapter>|null}
 * Module-lifetime: it owns the socket-generation namespace, which must never
 * restart across a dev-server reload (see aisStreamAdapter.js ownership rules).
 */
let _aisAdapter = null;
/** @type {{silenceWatch:boolean,reportMs:number,recycleMs:number,url:string}|null} */
let _aisWatchdogPolicy = null;
/** @type {number|null} */
let _aisStreamTickTimer = null;
/** Set by dispose so the next ensure() re-derives budgets from a reloaded .env. */
let _aisNeedsRearm = false;
/** @type {Function|null|undefined} `ws` constructor; null = unavailable, undefined = not yet probed. */
let _aisWebSocketImpl;
/** Dernière souscription bornée réellement envoyée, exposée dans /api/vessels. */
let _aisSouscriptionLimites = null;

function surfaceBoiteAis(boite) {
  if (!Array.isArray(boite) || boite.length < 2) return 0;
  const [[sud, ouest], [nord, est]] = boite;
  const s = Number(sud), w = Number(ouest), n = Number(nord), e = Number(est);
  if (![s, w, n, e].every(Number.isFinite) || n <= s || e <= w) return 0;
  if (Math.abs(s) > 90 || Math.abs(n) > 90 || Math.abs(w) > 180 || Math.abs(e) > 180) return 0;
  return (n - s) * (e - w);
}

/** Découpe une boîte AIS en sous-boîtes d'au plus `surfaceMaxDeg2` deg². */
export function decouperBoiteAis(boite, surfaceMaxDeg2 = AISSTREAM_LIMITE_FOURNISSEUR.surfaceMaxDeg2) {
  if (surfaceBoiteAis(boite) <= 0) return [];
  const [[sudBrut, ouestBrut], [nordBrut, estBrut]] = boite;
  const sud = Number(sudBrut), ouest = Number(ouestBrut), nord = Number(nordBrut), est = Number(estBrut);
  if (surfaceBoiteAis(boite) <= surfaceMaxDeg2) return [[[sud, ouest], [nord, est]]];
  const pas = Math.sqrt(surfaceMaxDeg2);
  const nLat = Math.max(1, Math.ceil((nord - sud) / pas));
  const nLon = Math.max(1, Math.ceil((est - ouest) / pas));
  const dLat = (nord - sud) / nLat;
  const dLon = (est - ouest) / nLon;
  const out = [];
  for (let i = 0; i < nLat; i += 1) {
    for (let j = 0; j < nLon; j += 1) {
      out.push([
        [sud + i * dLat, ouest + j * dLon],
        [sud + (i + 1) * dLat, ouest + (j + 1) * dLon],
      ]);
    }
  }
  return out;
}

/**
 * Borne une liste de boîtes à la limite fournisseur : découpe les boîtes trop
 * grandes puis ne garde que `fluxMax` souscriptions ; le reste est chiffré et
 * remonté dans le statut, jamais tronqué en silence.
 */
export function bornerBoitesAis(boites, {
  surfaceMaxDeg2 = AISSTREAM_LIMITE_FOURNISSEUR.surfaceMaxDeg2,
  fluxMax = AISSTREAM_LIMITE_FOURNISSEUR.fluxMax,
} = {}) {
  const demandees = Array.isArray(boites) ? boites : [];
  let surfaceDemandee = 0;
  const toutes = [];
  for (const boite of demandees) {
    surfaceDemandee += surfaceBoiteAis(boite);
    for (const sous of decouperBoiteAis(boite, surfaceMaxDeg2)) toutes.push(sous);
  }
  const retenues = toutes.slice(0, Math.max(0, Math.trunc(Number(fluxMax) || 0)));
  const surfaceSouscrite = retenues.reduce((total, boite) => total + surfaceBoiteAis(boite), 0);
  return {
    boites: retenues,
    boitesDemandees: demandees.length,
    boitesDecoupees: toutes.length,
    boitesRetenues: retenues.length,
    boitesIgnorees: Math.max(0, toutes.length - retenues.length),
    surfaceDemandeeDeg2: Math.round(surfaceDemandee * 100) / 100,
    surfaceSouscriteDeg2: Math.round(surfaceSouscrite * 100) / 100,
    surfaceIgnoreeDeg2: Math.round(Math.max(0, surfaceDemandee - surfaceSouscrite) * 100) / 100,
  };
}

/** Repli ouvert sans clé : positions AIS temps réel de Digitraffic (Finlande). */
export async function fetchDigitrafficAis({ fetchImpl = (...args) => fetch(...args), timeoutMs = 8000 } = {}) {
  const options = { headers: { Accept: 'application/json', 'User-Agent': 'SextantAtlas/1.0' } };
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    options.signal = AbortSignal.timeout(timeoutMs);
  }
  const res = await fetchImpl(DIGITRAFFIC_AIS_URL, options);
  if (!res.ok) throw new Error(`HTTP ${res.status} sur Digitraffic AIS`);
  const payload = await res.json();
  const features = Array.isArray(payload?.features) ? payload.features : [];
  const rows = [];
  let newestMs = null;
  for (const feature of features) {
    const coords = feature?.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) continue;
    const lon = Number(coords[0]), lat = Number(coords[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    const p = feature?.properties || {};
    const mmsi = String(feature?.mmsi ?? p.mmsi ?? '').trim();
    if (!/^\d{1,10}$/.test(mmsi)) continue;
    const epochMs = Number(p.timestampExternal);
    const ts = Number.isFinite(epochMs) && epochMs > 0 ? epochMs : null;
    if (ts && (!newestMs || ts > newestMs)) newestMs = ts;
    rows.push({
      mmsi,
      lat,
      lon,
      name: `MMSI ${mmsi}`,
      type: '',
      speed: Number.isFinite(Number(p.sog)) ? Number(p.sog) : null,
      course: Number.isFinite(Number(p.cog)) ? Number(p.cog) : null,
      heading: Number.isFinite(Number(p.heading)) ? Number(p.heading) : null,
      navStat: Number.isFinite(Number(p.navStat)) ? Number(p.navStat) : null,
      last_position_UTC: ts ? new Date(ts).toISOString() : null,
      last_position_epoch: ts ? Math.round(ts / 1000) : null,
    });
  }
  return {
    rows,
    source: 'Digitraffic AIS (Finlande) — repli sans clé',
    newestPositionAt: newestMs ? new Date(newestMs).toISOString() : null,
    lastMessageAt: newestMs || null,
    couverture: {
      kind: 'country',
      label: 'Finlande',
      limite: 'flux ouvert Digitraffic ; les eaux françaises ne sont pas couvertes par ce repli',
    },
  };
}

/**
 * Vite plugin: AISStream live vessel cache.
 *
 * AISStream does not support browser CORS and requires a private API key, so
 * the Vite server keeps one backend websocket open and exposes a same-origin
 * JSON snapshot to the Cesium layer.
 */
export function aisLiveProxy() {
  function install(middlewares) {
    middlewares.use('/api/vessels', async (req, res) => {
      try {
        res.setHeader('X-Feed-Source', 'AISStream');
        ensureAisStreamConnection();
        const incoming = new URL(req.url || '', 'http://localhost');

        // Track sub-route MUST be handled before the rows snapshot — this
        // mount prefix-matches every subpath, so without this branch
        // /api/vessels/track would be silently answered with vessel rows.
        if (
          incoming.pathname === '/track' ||
          incoming.pathname.startsWith('/track/')
        ) {
          const mmsi = String(incoming.searchParams.get('mmsi') || '').trim();
          res.statusCode = /^\d{5,10}$/.test(mmsi) ? 200 : 400;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          if (res.statusCode !== 200) {
            res.end(
              JSON.stringify({
                error: 'mmsi query param required',
                samples: [],
              }),
            );
            return;
          }
          res.end(
            JSON.stringify({
              mmsi,
              samples: readAisTrack(mmsi),
              source: 'AISStream (accumulated since server start)',
              retainedSec: Math.floor(AISSTREAM_STALE_MS / 1000),
            }),
          );
          return;
        }

        const maxRows = clampInt(
          incoming.searchParams.get('maxRows'),
          1,
          AISSTREAM_CACHE_MAX,
          AISSTREAM_CACHE_MAX,
        );
        const rows = aisStreamRows(maxRows);
        const feed = aisStreamStatusSnapshot();
        const sansCle = !process.env.AISSTREAM_API_KEY;
        const fluxIndisponible = sansCle || ['missing-key', 'auth-failed', 'down', 'unsupported'].includes(feed.status);
        let repli = null;
        let repliErreur = null;
        if (fluxIndisponible) {
          try {
            repli = await fetchDigitrafficAis();
          } catch (error) {
            repliErreur = String(error?.message || error).slice(0, 160);
          }
        }
        const utiliseRepli = Boolean(repli);
        res.statusCode = (process.env.AISSTREAM_API_KEY || utiliseRepli) ? 200 : 503;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        if (utiliseRepli) res.setHeader('X-Feed-Source', repli.source);
        const limites = {
          ...AISSTREAM_LIMITE_FOURNISSEUR,
          note: 'limite tierce retenue (20°×20° / 2 flux / 50 msg/s) ; la documentation AISStream indique aussi 3 connexions par compte et un exemple mondial',
        };
        res.end(
          JSON.stringify(utiliseRepli ? {
            rows: repli.rows.slice(0, maxRows),
            source: repli.source,
            status: 'live',
            error: null,
            refreshing: false,
            fallback: 'digitraffic-keyless',
            newestPositionAt: repli.newestPositionAt,
            lastMessageAt: repli.lastMessageAt,
            couverture: repli.couverture,
            limitesFournisseur: limites,
            souscription: _aisSouscriptionLimites,
          } : {
            rows,
            source: 'AISStream',
            status: feed.status,
            error: feed.error || (repliErreur ? `repli Digitraffic indisponible : ${repliErreur}` : null),
            refreshing: feed.status !== 'live',
            newestPositionAt: newestAisPositionAt(rows),
            lastMessageAt: feed.lastMessageAt,
            // Honest-failure metadata: how long the feed has been quiet, which
            // recovery attempt we are on, and when the next one lands.
            silentForMs: feed.silentForMs,
            reconnectAttempt: feed.reconnectAttempt,
            nextAttemptAt: feed.nextAttemptAt,
            staleAfterMs: feed.staleAfterMs,
            watchdog: feed.watchdog,
            limitesFournisseur: limites,
            souscription: _aisSouscriptionLimites,
          }),
        );
      } catch (error) {
        res.statusCode = 502;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(
          JSON.stringify({
            error: error?.message || 'AIS live stream error',
            rows: [],
          }),
        );
      }
    });
  }

  return {
    name: 'ais-live-proxy',
    configureServer(server) {
      install(server.middlewares);
      startAisStreamWatchdogTick();
      // Vite restarts the server in-process on a config change while this
      // module's state survives; without teardown each reload stacks another
      // interval and another socket.
      server.httpServer?.on('close', disposeAisStream);
    },
    configurePreviewServer(server) {
      install(server.middlewares);
      startAisStreamWatchdogTick();
      server.httpServer?.on('close', disposeAisStream);
    },
    // Middleware-mode backstop: there is no httpServer to hang 'close' on.
    closeBundle() {
      disposeAisStream();
    },
  };
}

/**
 * Load the `ws` constructor once.
 *
 * Node's built-in WebSocket cannot be used here: it has no terminate(), and
 * its close() waits forever for a close frame a black-holed peer never sends
 * (verified in src/data/aisWatchdogTransport.test.mjs). A socket parked in
 * CLOSING keeps holding AISStream's single per-key connection, which is how
 * the reverted watchdog wedged.
 *
 * Loaded lazily rather than imported at the top of this file so a missing
 * optional dependency degrades the vessel feed honestly instead of breaking
 * the whole dev server and build.
 *
 * @returns {Function|null}
 */
function aisWebSocketImpl() {
  if (_aisWebSocketImpl !== undefined) return _aisWebSocketImpl;
  try {
    _aisWebSocketImpl = createRequire(import.meta.url)('ws');
  } catch (error) {
    _aisWebSocketImpl = null;
    console.warn(
      '[AISStream] `ws` is unavailable; the live vessel feed is off.',
      error?.message || '',
    );
  }
  return _aisWebSocketImpl;
}

/**
 * Resolve the watchdog policy from the environment, once.
 *
 * Read lazily because module evaluation happens before Vite's loadEnv() copies
 * .env into process.env — the reverted watchdog read these at import time and
 * silently ignored every .env value, including its own kill switch.
 *
 * A custom subscription (one harbor, one message type) can be legitimately
 * silent for minutes, so the silence watch only self-arms for the default
 * worldwide subscription. An operator with a narrow filter opts back in by
 * setting AISSTREAM_SILENCE_TIMEOUT_MS to a value sized for that filter; 0 is
 * an explicit kill switch.
 */
function aisWatchdogPolicy() {
  if (_aisWatchdogPolicy) return _aisWatchdogPolicy;
  const customSubscription = Boolean(
    process.env.AISSTREAM_BOUNDING_BOXES || process.env.AISSTREAM_MESSAGE_TYPES,
  );
  const override = parseSilenceTimeoutEnv(
    process.env.AISSTREAM_SILENCE_TIMEOUT_MS,
    (message) => console.warn(message),
  );
  const reportMs =
    override.kind === 'timeout' ? override.value : AISSTREAM_SILENCE_REPORT_MS;
  _aisWatchdogPolicy = {
    silenceWatch:
      override.kind === 'off'
        ? false
        : override.kind === 'timeout' || !customSubscription,
    reportMs,
    recycleMs: Math.round(reportMs * AISSTREAM_RECYCLE_RATIO),
    // Overridable so the watchdog can be exercised end-to-end against a local
    // stand-in upstream without opening a connection to AISStream (which
    // allows only one per key).
    url: process.env.AISSTREAM_URL || AISSTREAM_URL,
  };
  return _aisWatchdogPolicy;
}

/**
 * The transport adapter, built on first use and kept for the module lifetime.
 *
 * Never rebuilt: it owns the socket-generation namespace, and a restarted
 * namespace would let a pre-disposal handler act on its successor's socket.
 */
function aisAdapter() {
  if (_aisAdapter) return _aisAdapter;
  _aisAdapter = createAisStreamAdapter({
    createSocket: (url) => {
      const WebSocketCtor = aisWebSocketImpl();
      if (!WebSocketCtor) throw new Error('ws transport unavailable');
      return new WebSocketCtor(url);
    },
    resolveUrl: () => aisWatchdogPolicy().url,
    buildSubscription: aisStreamSubscription,
    ingestEnvelope: ingestAisStreamEnvelope,
    warn: (message) => console.warn(message),
  });
  _aisAdapter.setWatchdogOptions(aisWatchdogBudgets());
  return _aisAdapter;
}

/** Watchdog budgets derived from the resolved environment policy. */
function aisWatchdogBudgets() {
  const policy = aisWatchdogPolicy();
  return {
    staleMs: policy.reportMs,
    recycleAfterMs: policy.recycleMs,
    backoffMs: [...AISSTREAM_BACKOFF_MS],
    downRetryMs: AISSTREAM_DOWN_RETRY_MS,
    authProbeMs: AISSTREAM_AUTH_PROBE_MS,
  };
}

/**
 * Fingerprint the credential so a key change can clear the terminal
 * auth-failed state. Only a truncated digest is kept — never the key.
 */
function aisKeyFingerprint() {
  const key = process.env.AISSTREAM_API_KEY;
  if (!key) return null;
  return createHash('sha256').update(String(key)).digest('hex').slice(0, 12);
}

/**
 * Drive the watchdog once. Called on every /api/vessels request and on the
 * background interval, so recovery does not depend on browser traffic.
 */
function ensureAisStreamConnection() {
  const adapter = aisAdapter();
  if (_aisNeedsRearm) {
    // Post-dispose re-arm, now that the restarted server's .env is loaded. The
    // adapter keeps its generation namespace across this.
    _aisNeedsRearm = false;
    adapter.setWatchdogOptions(aisWatchdogBudgets());
  }
  const policy = aisWatchdogPolicy();
  adapter.ensure({
    hasKey: Boolean(process.env.AISSTREAM_API_KEY),
    hasTransport: Boolean(aisWebSocketImpl()),
    silenceWatch: policy.silenceWatch,
    keyFingerprint: aisKeyFingerprint(),
  });
}
/** Status metadata for /api/vessels, safe to call before the first connect. */
function aisStreamStatusSnapshot() {
  const snapshot = _aisAdapter ? _aisAdapter.snapshot() : null;
  if (snapshot) return snapshot;
  return {
    status: process.env.AISSTREAM_API_KEY ? 'idle' : 'missing-key',
    error: process.env.AISSTREAM_API_KEY
      ? null
      : 'AISSTREAM_API_KEY is not set',
    lastMessageAt: null,
    silentForMs: null,
    reconnectAttempt: 0,
    nextAttemptAt: null,
    watchdog: 'armed',
    staleAfterMs: AISSTREAM_SILENCE_REPORT_MS,
  };
}

/**
 * Start the background watchdog tick. Unref'd so it never holds the dev server
 * open, and idempotent so a Vite in-process restart cannot stack intervals.
 */
function startAisStreamWatchdogTick() {
  if (_aisStreamTickTimer) return;
  _aisStreamTickTimer = setInterval(() => {
    try {
      ensureAisStreamConnection();
    } catch (error) {
      console.warn('[AISStream] watchdog tick failed', error?.message || '');
    }
  }, AISSTREAM_TICK_MS);
  _aisStreamTickTimer.unref?.();
}

/**
 * Tear down every timer and socket this module owns.
 *
 * Vite restarts the dev server in-process on a config change while module
 * state survives, so without this each reload stacked another interval and
 * another reconnect chain. The cached policy is dropped too, so a restart
 * re-reads .env.
 *
 * The adapter instance itself is deliberately KEPT: it owns the socket
 * generation namespace, which must stay monotonic across restarts so a
 * pre-disposal handler can never collide with a post-disposal socket.
 */
function disposeAisStream() {
  if (_aisStreamTickTimer) {
    clearInterval(_aisStreamTickTimer);
    _aisStreamTickTimer = null;
  }
  if (_aisAdapter) _aisAdapter.dispose();
  // Drop the cached policy and re-arm LAZILY. Re-deriving budgets here would
  // read process.env before the restarted server's loadEnv() has repopulated
  // it, caching the outgoing configuration; the next ensure() runs after that.
  _aisWatchdogPolicy = null;
  _aisNeedsRearm = true;
}

function aisStreamSubscription() {
  const demandees = parseJsonEnv(
    'AISSTREAM_BOUNDING_BOXES',
    AISSTREAM_DEFAULT_BBOXES,
  );
  const borne = bornerBoitesAis(demandees);
  _aisSouscriptionLimites = {
    boitesDemandees: borne.boitesDemandees,
    boitesDecoupees: borne.boitesDecoupees,
    boitesRetenues: borne.boitesRetenues,
    boitesIgnorees: borne.boitesIgnorees,
    surfaceDemandeeDeg2: borne.surfaceDemandeeDeg2,
    surfaceSouscriteDeg2: borne.surfaceSouscriteDeg2,
    surfaceIgnoreeDeg2: borne.surfaceIgnoreeDeg2,
    boites: borne.boites,
  };
  return {
    APIKey: process.env.AISSTREAM_API_KEY,
    BoundingBoxes: borne.boites,
    FilterMessageTypes: parseCsvOrJsonEnv(
      'AISSTREAM_MESSAGE_TYPES',
      AISSTREAM_DEFAULT_MESSAGE_TYPES,
    ),
  };
}

function parseJsonEnv(key, fallback) {
  const value = process.env[key];
  if (!value) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    console.warn(`[AISStream] Invalid ${key}; using default.`);
    return fallback;
  }
}

function parseCsvOrJsonEnv(key, fallback) {
  const value = process.env[key];
  if (!value) return fallback;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return value
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean);
  }
}
