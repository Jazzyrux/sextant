// Import local GLB 2.0 statique. Un lot par primitive, en mètres, axe Y vertical.
// Le rendu simplifié reprend la couleur de base uniforme, sans textures,
// transparence, éclairage PBR ni modulation des couleurs par sommet.
(function () {
  'use strict';
  const MiB = 1024 * 1024;
  function check(ok, message) {
    if (!ok) throw new Error('GLB · ' + message);
  }
  const uint = n => Number.isSafeInteger(n) && n >= 0;
  function item(list, i, label) {
    check(Array.isArray(list) && uint(i) && list[i] && typeof list[i] === 'object',
      label + ' introuvable');
    return list[i];
  }
  function vector(v, n) {
    check(Array.isArray(v) && v.length === n && v.every(Number.isFinite), 'Vecteur invalide');
    return v;
  }

  function unpack(buffer) {
    check(Object.prototype.toString.call(buffer) === '[object ArrayBuffer]' && buffer.byteLength >= 28,
      'Fichier binaire incomplet');
    check(buffer.byteLength <= 64 * MiB, 'Fichier supérieur à 64 Mio');
    const header = new DataView(buffer);
    const word = offset => header.getUint32(offset, true);
    check(word(0) === 0x46546c67 && word(4) === 2, 'Un fichier GLB version 2 est requis');
    check(word(8) === buffer.byteLength, 'Longueur du fichier incohérente');
    const size = word(12);
    check(word(16) === 0x4e4f534a && size <= 12 * MiB && size % 4 === 0 &&
      size + 28 <= buffer.byteLength, 'Bloc JSON invalide ou supérieur à 12 Mio');
    let doc;
    try {
      doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(buffer, 20, size)));
    } catch {
      throw new Error('GLB · JSON illisible');
    }
    check(doc?.asset?.version === '2.0', 'Version glTF 2.0 requise');
    const required = doc.extensionsRequired ?? [];
    check(Array.isArray(required) && required.every(ext => ext === 'KHR_materials_unlit'),
      'Extension obligatoire non prise en charge. Exporter sans compression ni instanciation GPU.');
    check(!doc.animations?.length, 'Exporter une scène statique sans animation');
    const start = size + 28, length = word(start - 8);
    check(word(start - 4) === 0x004e4942 && length % 4 === 0 && start + length === buffer.byteLength,
      'Bloc BIN absent ou tronqué');
    const bin = item(doc.buffers, 0, 'Tampon binaire');
    check(doc.buffers.length === 1 && bin.uri === undefined, 'Tampon externe interdit. Incorporer la géométrie au GLB.');
    check(uint(bin.byteLength) && length >= bin.byteLength && length - bin.byteLength <= 3,
      'Longueur du tampon binaire incohérente');
    return {doc, data: new DataView(buffer, start, bin.byteLength)};
  }

  function accessor(doc, data, i, position) {
    const a = item(doc.accessors, i, 'Accesseur');
    check(!a.sparse && !a.normalized, 'Accesseur sparse ou normalisé non pris en charge');
    const v = item(doc.bufferViews, a.bufferView, 'Vue binaire');
    check(v.buffer === 0 && !v.extensions?.EXT_meshopt_compression, 'Vue externe ou compressée non prise en charge');
    check(position ? a.type === 'VEC3' && a.componentType === 5126 :
      a.type === 'SCALAR' && [5121, 5123, 5125].includes(a.componentType),
      position ? 'Positions VEC3 en flottants 32 bits requises' : 'Indices entiers non signés requis');
    const bytes = a.componentType === 5121 ? 1 : a.componentType === 5123 ? 2 : 4;
    const width = position ? 12 : bytes;
    const stride = v.byteStride ?? width;
    const offset = a.byteOffset ?? 0, base = v.byteOffset ?? 0;
    check(uint(stride) && stride >= width && stride <= 252 && stride % bytes === 0,
      'Pas de lecture invalide');
    check(uint(a.count) && a.count > 0 && uint(v.byteLength) && uint(base) && uint(offset) &&
      base + v.byteLength <= data.byteLength && offset + (a.count - 1) * stride + width <= v.byteLength,
      'Accesseur hors du tampon');
    const read = position ? data.getFloat32 : bytes === 4 ? data.getUint32 : bytes === 2 ? data.getUint16 : data.getUint8;
    return {count: a.count, at: (n, c = 0) => read.call(data, base + offset + n * stride + c * bytes, true)};
  }

  function color(doc, index) {
    const mat = index == null ? {} : item(doc.materials, index, 'Matériau');
    const rgba = vector(mat.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1, 1], 4);
    check(rgba.every(x => x >= 0 && x <= 1), 'Couleur de matériau invalide');
    return '#' + rgba.slice(0, 3).map(x => {
      const s = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
      return Math.round(s * 255).toString(16).padStart(2, '0');
    }).join('');
  }

  /* ---------- matrices de nœud (colonne majeure, comme glTF) ---------- */
  function identite() {
    return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  }

  function matriceNoeud(node) {
    if (node.matrix != null) {
      const m = vector(node.matrix, 16);
      check(!node.translation && !node.scale && !node.rotation && !m[3] && !m[7] && !m[11] && m[15] === 1,
        'Matrice de transformation non affine ou ambiguë');
      return m;
    }
    const t = vector(node.translation ?? [0, 0, 0], 3);
    const s = vector(node.scale ?? [1, 1, 1], 3);
    const q = vector(node.rotation ?? [0, 0, 0, 1], 4);
    check(Math.abs(Math.hypot(...q) - 1) < 0.001, 'Quaternion de rotation invalide');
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

  function mirrored(m) {
    return m[0] * (m[5]*m[10] - m[6]*m[9]) - m[4] * (m[1]*m[10] - m[2]*m[9])
      + m[8] * (m[1]*m[6] - m[2]*m[5]) < 0;
  }

  window.AtlasReconstructionGLB = function (buffer) {
    const {doc, data} = unpack(buffer);
    const result = [], visited = new Set(), ids = new Set();
    let vertices = 0, triangles = 0;
    function append(p, m, id) {
      check(p && (p.mode ?? 4) === 4, 'Seules les primitives en triangles sont acceptées');
      check(!p.targets && !p.extensions?.KHR_draco_mesh_compression, 'Morphing ou compression Draco non pris en charge');
      const pos = accessor(doc, data, p.attributes?.POSITION, true);
      const idx = p.indices == null ? null : accessor(doc, data, p.indices, false);
      const count = idx?.count ?? pos.count;
      check(count % 3 === 0, 'Triangle incomplet');
      vertices += pos.count;
      triangles += count / 3;
      check(vertices <= 2000000 && triangles <= 2000000 && result.length < 20000,
        'Limite de 2 millions de sommets, 2 millions de triangles ou 20 000 primitives dépassée');
      const positions = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.at(i), y = pos.at(i, 1), z = pos.at(i, 2);
        for (let j = 0; j < 3; j++) {
          positions[3*i+j] = m[j]*x + m[4+j]*y + m[8+j]*z + m[12+j];
          check(Number.isFinite(positions[3*i+j]), 'Coordonnée non finie');
        }
      }
      const indices = new Uint32Array(count);
      const flip = mirrored(m);
      for (let i = 0; i < count; i++) {
        const v = idx ? idx.at(i) : i;
        check(v < pos.count, 'Indice hors du maillage');
        indices[flip ? i + [0, 1, -1][i % 3] : i] = v;
      }
      check(!ids.has(id), 'Identifiant IFC en double');
      ids.add(id);
      result.push({id, positions, indices, color: color(doc, p.material)});
    }
    function visit(index, parent, depth) {
      check(depth <= 128 && visited.size < 50000, 'Hiérarchie trop profonde ou trop volumineuse');
      check(!visited.has(index), 'Cycle ou nœud partagé dans la scène');
      visited.add(index);
      const node = item(doc.nodes, index, 'Nœud');
      check(node.skin == null && !node.extensions?.EXT_mesh_gpu_instancing,
        'Squelette ou instanciation GPU non pris en charge');
      const world = multiplier(parent, matriceNoeud(node));
      if (node.mesh != null) {
        const mesh = item(doc.meshes, node.mesh, 'Maillage');
        check(Array.isArray(mesh.primitives) && mesh.primitives.length, 'Maillage vide');
        const guid = node.extras?.ifcGuid;
        if (guid != null) check(/^[0-3][A-Za-z0-9_$]{21}$/.test(guid) && typeof guid === 'string', 'GUID IFC invalide');
        mesh.primitives.forEach((p, i) => append(p, world,
          guid ? guid + (i ? '#' + (i + 1) : '') : 'glb-' + index + '-' + i));
      }
      const children = node.children ?? [];
      check(Array.isArray(children), 'Liste de nœuds invalide');
      for (const child of children) visit(child, world, depth + 1);
    }
    const scene = item(doc.scenes, doc.scene ?? 0, 'Scène');
    check(Array.isArray(scene.nodes), 'Racines de scène absentes');
    for (const root of scene.nodes) visit(root, identite(), 0);
    check(result.length, 'Aucun triangle dans la scène active');
    return result;
  };
})();
