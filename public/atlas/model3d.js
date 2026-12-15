/* ATLAS — maquettes 3D posées sur le globe (glTF).
 *
 * Entrée prévue pour une maquette Revit exportée en glTF (.gltf + .bin,
 * .glb, ou un seul .gltf avec des buffers `data:`), posée à une position et
 * une échelle données.
 *
 * Rien n'est inventé : tant qu'aucun fichier n'est chargé, `draw()` ne dessine
 * rien. Aucun marqueur, aucun cube de remplissage. La fiche de la maquette dit
 * seulement l'emplacement, l'échelle et le statut.
 *
 * Branchement (deux lignes, faites par l'agent principal) :
 *   index.html : <script src="/atlas/model3d.js?v=..."></script> avant app.js… ou après.
 *   app.js     : window.ATLAS_MODEL3D?.draw(ctx, window.__atlasCam || cam); après les parcelles.
 *
 * Usage prévu :
 *   ATLAS_MODEL3D.place({ id: 'projet-rivoli', lat: 48.8656, lon: 2.3350,
 *                         altitude: 0, scale: 1, rotationDeg: 0 });
 *   ATLAS_MODEL3D.load('https://…/rivoli.gltf', { id: 'projet-rivoli' });
 *
 * Repères : glTF est Y en haut et -Z vers l'avant. On pose donc
 * `est = x * scale`, `nord = -z * scale`, `haut = y * scale`, puis on tourne
 * d'un angle autour de la verticale. Les mètres se convertissent à l'écran
 * avec `pxParMetre = R / 111 320` (même unité que la projection du globe).
 */
(function () {
  'use strict';

  const RAD = Math.PI / 180;
  /** Un fichier plus gros est refusé : le téléphone n'a pas la mémoire. */
  const MAX_BYTES = 12 * 1024 * 1024;
  /** Plafond de triangles dessinés par image, pour rester fluide sur iPhone. */
  const MAX_TRI_PER_FRAME = 60000;
  /** Une seule direction de soleil, la même que les bâtiments extrudés. */
  const SUN = { azimuthDeg: 215, hauteurDeg: 38 };
  /** Couleur neutre des maquettes : la lumière seule fait le relief. */
  const TEINTE = [222, 232, 226];

  const models = new Map(); // id -> modèle décrit plus bas

  const state = {
    sun: SUN,
    models,
    message:
      'Aucune maquette posée. place({ id, lat, lon, altitude, scale, rotationDeg }) enregistre ' +
      'l emplacement ; load(url, options) charge le glTF quand le fichier existe.'
  };

  /* ---------- projection : même contrat que app.js ---------- */
  /** R = rayon à l'écran ; p(la, lo) rend { x, y, z } avec z > 0 devant. */
  function projection(cam) {
    const R = Math.min(cam.W * 0.46, cam.H * (cam.W < 750 ? 0.32 : 0.43)) * cam.zoom;
    const lat = cam.lat, lon = cam.lon, CX = cam.CX, CY = cam.CY, flat = cam.lens === 'Carte';
    const sinL = Math.sin(lat * RAD), cosL = Math.cos(lat * RAD);
    return {
      R,
      p(la, lo) {
        if (flat) {
          const d = (((lo - lon) * RAD + Math.PI * 3) % (2 * Math.PI)) - Math.PI;
          return { x: CX + (d / Math.PI) * R * 1.85, y: CY - (((la-lat) * RAD) / Math.PI) * R * 1.92, z: 1 };
        }
        const LA = la * RAD, LO = (lo - lon) * RAD;
        const z = Math.sin(LA) * sinL + Math.cos(LA) * Math.cos(LO) * cosL;
        return {
          x: CX + R * Math.cos(LA) * Math.sin(LO),
          y: CY - R * (Math.sin(LA) * cosL - Math.cos(LA) * Math.cos(LO) * sinL),
          z
        };
      }
    };
  }

  function camera() {
    if (typeof window.ATLAS_LIVE_CAMERA === 'function') return window.ATLAS_LIVE_CAMERA();
    const W = globalThis.innerWidth || 390, H = globalThis.innerHeight || 844;
    return { lat: 28, lon: 7, zoom: 1, lens: 'Globe', CX: W / 2, CY: H * 0.49, W, H };
  }

  /* ---------- base64 sans dépendre de atob ---------- */
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function decodeBase64(texte) {
    const s = String(texte || '').replace(/[^A-Za-z0-9+/]/g, '');
    const out = new Uint8Array(Math.floor((s.length * 3) / 4));
    let o = 0, buf = 0, bits = 0;
    for (let i = 0; i < s.length; i++) {
      buf = (buf << 6) | B64.indexOf(s[i]);
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        out[o++] = (buf >> bits) & 255;
      }
    }
    return out.subarray(0, o);
  }

  const CT = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
  const NOMBRE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

  /** Lit un accesseur glTF (positions ou indices) en tableau typé. */
  function readAccessor(gltf, buffers, index) {
    const acc = gltf.accessors && gltf.accessors[index];
    if (!acc || acc.bufferView == null) return null;
    const view = gltf.bufferViews && gltf.bufferViews[acc.bufferView];
    if (!view) return null;
    const buf = buffers[view.buffer];
    if (!buf) return null;
    const Arr = CT[acc.componentType];
    const comps = NOMBRE[acc.type] || 1;
    if (!Arr) return null;
    const base = (view.byteOffset || 0) + (acc.byteOffset || 0);
    const stride = view.byteStride && view.byteStride > 0 ? view.byteStride : comps * Arr.BYTES_PER_ELEMENT;
    const total = acc.count * comps;
    // Chemin rapide quand les octets sont alignés et sans pas particulier.
    if (stride === comps * Arr.BYTES_PER_ELEMENT && base % Arr.BYTES_PER_ELEMENT === 0) {
      return new Arr(buf.buffer, buf.byteOffset + base, total);
    }
    // Sinon lecture octet par octet (glTF autorise l'entrelacement).
    const dv = new DataView(buf.buffer, buf.byteOffset + base, Math.max(0, (acc.count - 1) * stride + comps * Arr.BYTES_PER_ELEMENT));
    const out = new Arr(total);
    for (let i = 0; i < acc.count; i++) {
      for (let c = 0; c < comps; c++) {
        const o = i * stride + c * Arr.BYTES_PER_ELEMENT;
        out[i * comps + c] =
          Arr === Float32Array ? dv.getFloat32(o, true)
            : Arr === Uint32Array ? dv.getUint32(o, true)
              : Arr === Uint16Array ? dv.getUint16(o, true)
                : Arr === Int16Array ? dv.getInt16(o, true)
                  : Arr === Int8Array ? dv.getInt8(o)
                    : dv.getUint8(o);
      }
    }
    return out;
  }

  /* ---------- matrices de nœud (colonne majeure, comme glTF) ---------- */
  function identite() {
    return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  }

  function matriceNoeud(node) {
    if (Array.isArray(node.matrix) && node.matrix.length === 16) return node.matrix.slice();
    const t = node.translation || [0, 0, 0];
    const s = node.scale || [1, 1, 1];
    const q = node.rotation || [0, 0, 0, 1];
    const [x, y, z, w] = q;
    const x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2;
    const yy = y * y2, yz = y * z2, zz = z * z2;
    const wx = w * x2, wy = w * y2, wz = w * z2;
    return [
      (1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0,
      (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0,
      (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0,
      t[0], t[1], t[2], 1
    ];
  }

  function multiplier(a, b) {
    const out = new Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        out[c * 4 + r] =
          a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      }
    }
    return out;
  }

  /* ---------- géométrie : triangles en mètres locaux ---------- */
  /**
   * Parcourt la scène glTF et rend un Float32Array de sommets (9 flottants par
   * triangle : trois points de trois coordonnées), transformations comprises.
   */
  function geometry(gltf, buffers) {
    const sommets = [];
    const racines = (gltf.scenes && gltf.scenes[gltf.scene || 0] && gltf.scenes[gltf.scene || 0].nodes) || gltf.nodes?.map((_, i) => i) || [];

    const visiter = (index, parent) => {
      const node = gltf.nodes && gltf.nodes[index];
      if (!node) return;
      const monde = multiplier(parent, matriceNoeud(node));
      if (node.mesh != null && gltf.meshes && gltf.meshes[node.mesh]) {
        for (const prim of gltf.meshes[node.mesh].primitives || []) {
          if (prim.mode != null && prim.mode !== 4) continue; // triangles seulement
          const pos = readAccessor(gltf, buffers, prim.attributes && prim.attributes.POSITION);
          if (!pos) continue;
          const idx = prim.indices != null ? readAccessor(gltf, buffers, prim.indices) : null;
          const n = idx ? idx.length : pos.length / 3;
          for (let i = 0; i + 2 < n; i += 3) {
            for (let k = 0; k < 3; k++) {
              const v = idx ? idx[i + k] : i + k;
              const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
              sommets.push(
                monde[0] * x + monde[4] * y + monde[8] * z + monde[12],
                monde[1] * x + monde[5] * y + monde[9] * z + monde[13],
                monde[2] * x + monde[6] * y + monde[10] * z + monde[14]
              );
            }
          }
        }
      }
      for (const enfant of node.children || []) visiter(enfant, monde);
    };

    for (const racine of racines) visiter(racine, identite());
    return Float32Array.from(sommets);
  }

  /* ---------- lecture d'un fichier ---------- */
  async function octets(url) {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status} sur ${url}`);
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length > MAX_BYTES) throw new Error(`fichier trop gros (${Math.round(buf.length / 1048576)} Mo, plafond ${MAX_BYTES / 1048576} Mo)`);
    return buf;
  }

  /** Sépare un .glb (conteneur binaire) en JSON + tampon. */
  function lireGlb(buf) {
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const magic = String.fromCharCode(buf[0], buf[1], buf[2], buf[3]);
    if (magic !== 'glTF') return null;
    const longueur = dv.getUint32(8, true);
    let o = 12;
    let json = null;
    let bin = null;
    while (o + 8 <= Math.min(longueur, buf.byteLength)) {
      const taille = dv.getUint32(o, true);
      const type = dv.getUint32(o + 4, true);
      const debut = o + 8;
      if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(buf.subarray(debut, debut + taille)));
      else if (type === 0x004e4942) bin = buf.subarray(debut, debut + taille);
      o = debut + taille;
      if (taille === 0) break;
    }
    return json ? { json, bin } : null;
  }

  function resoudre(uri, base) {
    if (/^data:/i.test(uri)) {
      const virgule = uri.indexOf(',');
      const entete = uri.slice(0, virgule);
      const corps = uri.slice(virgule + 1);
      return /;base64/i.test(entete) ? decodeBase64(corps) : new TextEncoder().encode(decodeURIComponent(corps));
    }
    return octets(new URL(uri, base).href);
  }

  async function charger(modele) {
    modele.status = 'chargement';
    modele.error = null;
    try {
      if (!modele.url) throw new Error('aucune URL');
      const brut = await octets(modele.url);
      const glb = lireGlb(brut);
      const gltf = glb ? glb.json : JSON.parse(new TextDecoder().decode(brut));
      const buffers = [];
      for (let i = 0; i < (gltf.buffers || []).length; i++) {
        const b = gltf.buffers[i];
        if (glb && glb.bin && i === 0 && !b.uri) buffers[i] = glb.bin;
        else if (b.uri) buffers[i] = await resoudre(b.uri, modele.url);
        else buffers[i] = null;
      }
      const sommets = geometry(gltf, buffers);
      modele.local = sommets;
      modele.triangles = Math.floor(sommets.length / 9);
      modele.status = modele.triangles ? 'chargé' : 'vide';
      modele.error = modele.triangles ? null : 'le fichier ne contient aucun triangle';
      modele.pose = null;
      window.render?.();
      return modele;
    } catch (error) {
      modele.status = 'échec';
      modele.error = String(error.message || error);
      modele.local = null;
      modele.triangles = 0;
      return modele;
    }
  }

  /* ---------- placement ---------- */
  function place(options = {}) {
    const id = String(options.id || options.url || `modele-${models.size + 1}`);
    const modele = models.get(id) || {
      id, url: null, lat: 0, lon: 0, altitude: 0, scale: 1, rotationDeg: 0,
      status: 'vide', error: null, triangles: 0, local: null, pose: null
    };
    if (options.url) modele.url = String(options.url);
    for (const cle of ['lat', 'lon', 'altitude', 'scale', 'rotationDeg']) {
      const v = Number(options[cle]);
      if (Number.isFinite(v)) modele[cle] = v;
    }
    models.set(id, modele);
    window.render?.();
    return modele;
  }

  function load(url, options = {}) {
    const modele = place({ ...options, url, id: options.id || url });
    return charger(modele);
  }

  function clear(id) {
    const ok = models.delete(String(id));
    if (ok) window.render?.();
    return ok;
  }

  function list() {
    return [...models.values()].map((m) => ({
      id: m.id, url: m.url, statut: m.status, triangles: m.triangles,
      lat: m.lat, lon: m.lon, altitude: m.altitude, scale: m.scale, rotationDeg: m.rotationDeg,
      error: m.error
    }));
  }

  /* ---------- dessin ---------- */
  /** Sommets tournés (rotation autour de la verticale), en mètres locaux. */
  function poser(modele) {
    if (modele.pose && modele.poseRotation === modele.rotationDeg && modele.poseScale === modele.scale) return modele.pose;
    const src = modele.local || new Float32Array(0);
    const out = new Float32Array(src.length);
    const a = modele.rotationDeg * RAD;
    const ca = Math.cos(a), sa = Math.sin(a);
    const s = modele.scale;
    for (let i = 0; i < src.length; i += 3) {
      const est = src[i] * s, haut = src[i + 1] * s, nord = -src[i + 2] * s;
      out[i] = est * ca - nord * sa;
      out[i + 1] = haut;
      out[i + 2] = est * sa + nord * ca;
    }
    modele.pose = out;
    modele.poseRotation = modele.rotationDeg;
    modele.poseScale = modele.scale;
    return out;
  }

  const soleil = (() => {
    const az = SUN.azimuthDeg * RAD, el = SUN.hauteurDeg * RAD;
    const x = Math.sin(az) * Math.cos(el);
    const y = Math.sin(el);
    const z = -Math.cos(az) * Math.cos(el); // nord = -z
    const n = Math.hypot(x, y, z) || 1;
    return { x: x / n, y: y / n, z: z / n };
  })();

  function teinte(shade) {
    const k = Math.max(0, Math.min(1, shade));
    return `rgb(${Math.round(TEINTE[0] * k)},${Math.round(TEINTE[1] * k)},${Math.round(TEINTE[2] * k)})`;
  }

  function draw(ctx, cam) {
    if (!ctx || !models.size) return 0;
    const models3d = [...models.values()];
    const actifs = models3d.filter((m) => m.status === 'chargé' && m.triangles);
    if (!actifs.length) return 0;
    const vue = projection(cam || camera());
    const pxParMetre = vue.R / 111320;
    let restants = MAX_TRI_PER_FRAME;
    let dessines = 0;
    ctx.save();
    for (const modele of actifs) {
      const sommets = poser(modele);
      const base = vue.p(modele.lat, modele.lon);
      if (base.z <= 0.02) continue;
      const ech = pxParMetre;
      const tri = [];
      for (let i = 0; i + 8 < sommets.length; i += 9) {
        const ax = sommets[i], ay = sommets[i + 1], az = sommets[i + 2];
        const bx = sommets[i + 3], by = sommets[i + 4], bz = sommets[i + 5];
        const cx = sommets[i + 6], cy = sommets[i + 7], cz = sommets[i + 8];
        // normale de la face en mètres locaux (est, haut, nord)
        const ux = bx - ax, uy = by - ay, uz = bz - az;
        const vx = cx - ax, vy = cy - ay, vz = cz - az;
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const nn = Math.hypot(nx, ny, nz) || 1;
        nx /= nn; ny /= nn; nz /= nn;
        if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; } // la face tournée vers la terre reçoit la même lumière
        const lambert = Math.max(0, nx * soleil.x + ny * soleil.y + nz * soleil.z);
        const shade = 0.42 + 0.58 * lambert;
        const ex = (p) => base.x + p[0] * ech;
        const ey = (p) => base.y - p[2] * ech - (modele.altitude + p[1]) * ech;
        const sx1 = ex([ax]), sy1 = ey([ax, ay, az]);
        const sx2 = ex([bx]), sy2 = ey([bx, by, bz]);
        const sx3 = ex([cx]), sy3 = ey([cx, cy, cz]);
        if (![sx1, sy1, sx2, sy2, sx3, sy3].every(Number.isFinite)) continue;
        tri.push({ x1: sx1, y1: sy1, x2: sx2, y2: sy2, x3: sx3, y3: sy3, shade, prof: (sy1 + sy2 + sy3) / 3 });
      }
      tri.sort((p, q) => p.prof - q.prof);
      for (const t of tri) {
        if (restants-- <= 0) break;
        ctx.beginPath();
        ctx.moveTo(t.x1, t.y1);
        ctx.lineTo(t.x2, t.y2);
        ctx.lineTo(t.x3, t.y3);
        ctx.closePath();
        ctx.fillStyle = teinte(t.shade);
        ctx.fill();
        dessines++;
      }
      if (restants <= 0) break;
    }
    ctx.restore();
    if (restants <= 0) setTimeout(() => window.render?.(), 16);
    return dessines;
  }

  window.ATLAS_MODEL3D = {
    place,
    load,
    clear,
    list,
    draw,
    state,
    /** Direction du soleil, partagée avec les bâtiments extrudés. */
    sun: SUN,
    /** Décodeur base64 exposé pour les tests seulement. */
    _decodeBase64: decodeBase64
  };
})();
