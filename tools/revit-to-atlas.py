"""Conversion locale d’un export IFC Revit en GLB pour ATLAS."""
import argparse
import json
import math
from pathlib import Path
import re
import struct
import sys
from array import array


def require(condition, message):
    if not condition:
        raise ValueError(message)


def diffuse(style):
    if style is None or not style.has_diffuse:
        return (0.72, 0.75, 0.78)
    d = style.diffuse
    if hasattr(d, "r"):
        channels = (d.r, d.g, d.b)
        return tuple(f() if callable(f) else f for f in channels)
    return tuple(d)


def elements(path):
    try:
        import ifcopenshell
        import ifcopenshell.geom as geom
    except ImportError as error:
        raise ValueError("IfcOpenShell requis. Installer avec python -m pip install ifcopenshell") from error
    model = ifcopenshell.open(str(path))
    settings = geom.settings()
    settings.set("use-world-coords", True)
    settings.set("convert-back-units", False)
    for product in model.by_type("IfcElement"):
        if not product.Representation or product.is_a("IfcFeatureElementSubtraction"):
            continue
        try:
            shape = geom.create_shape(settings, product)
            geometry = shape.geometry
            faces = geometry.faces
            if not faces:
                print(f"{product.GlobalId} sans triangles, ignoré", file=sys.stderr)
                continue
            yield (product.GlobalId, geometry.verts, faces, geometry.material_ids,
                   [diffuse(m) for m in geometry.materials])
        except Exception as error:
            raise ValueError(f"Lecture IFC impossible pour {product.GlobalId} ({error})") from error


def encode(meshes, origin):
    require(len(origin) == 3 and all(map(math.isfinite, origin)), "Origine en mètres invalide")
    x0, y0, z0 = origin
    doc = dict(asset={"version": "2.0", "extras": {"originIFCmetres": origin}},
               scene=0, scenes=[{"nodes": []}], nodes=[], meshes=[], materials=[],
               accessors=[], bufferViews=[])
    binary = bytearray()
    guids = set()
    palette = {}
    vertices = triangles = parts = 0

    def accessor(values, position):
        require(values.itemsize == 4, "Format numérique non pris en charge")
        if sys.byteorder != "little":
            values.byteswap()
        doc["bufferViews"].append(dict(buffer=0, byteOffset=len(binary), byteLength=4*len(values)))
        binary.extend(values.tobytes())
        acc = dict(bufferView=len(doc["bufferViews"])-1, componentType=5126 if position else 5125,
                   count=len(values)//3 if position else len(values), type="VEC3" if position else "SCALAR")
        if position:
            if sys.byteorder != "little":
                values.byteswap()
            acc.update(min=[min(values[i::3]) for i in range(3)], max=[max(values[i::3]) for i in range(3)])
        doc["accessors"].append(acc)
        return len(doc["accessors"])-1

    for guid, xyz, faces, material_ids, colors in meshes:
        require(re.fullmatch(r"[0-3][a-zA-Z0-9_$]{21}", guid) and guid not in guids, "GUID IFC invalide ou répété")
        guids.add(guid)
        require(faces and len(faces) % 3 == len(xyz) % 3 == 0, "Maillage incomplet")
        triangles += len(faces)//3
        require(triangles <= 2000000, "Plus de deux millions de triangles")
        require(not material_ids or len(material_ids) == len(faces)//3, "Matériaux incohérents")
        groups = {}
        for i in range(len(faces)//3):
            mat = material_ids[i] if material_ids else -1
            require(-1 <= mat < len(colors), "Indice de matériau invalide")
            if mat not in groups:
                parts += 1
                require(parts <= 20000, "Plus de 20 000 primitives")
                groups[mat] = array("I")
            groups[mat].extend(faces[3*i:3*i+3])
        primitives = []
        for mat, indices in sorted(groups.items()):
            rgb = tuple(colors[mat]) if mat >= 0 else diffuse(None)
            require(len(rgb) == 3 and all(0 <= x <= 1 for x in rgb), "Couleur invalide")
            if rgb not in palette:
                palette[rgb] = len(palette)
                linear = [x/12.92 if x <= .04045 else ((x+.055)/1.055)**2.4 for x in rgb]
                doc["materials"].append({"pbrMetallicRoughness": {"baseColorFactor": linear+[1], "metallicFactor": 0}})
            pos = array("f")
            remap = {}
            for i, v in enumerate(indices):
                require(v < len(xyz)//3, "Indice de sommet invalide")
                if v not in remap:
                    vertices += 1
                    require(vertices <= 2000000, "Plus de deux millions de sommets")
                    remap[v] = len(remap)
                    x, y, z = xyz[3*v:3*v+3]
                    pos.extend((x-x0, z-z0, y0-y))
                indices[i] = remap[v]
            require(all(map(math.isfinite, pos)), "Coordonnée non finie")
            primitives.append(dict(attributes={"POSITION": accessor(pos, True)},
                                   indices=accessor(indices, False), material=palette[rgb]))
        doc["scenes"][0]["nodes"].append(len(doc["nodes"]))
        doc["nodes"].append(dict(mesh=len(doc["meshes"]), name=guid, extras={"ifcGuid": guid}))
        doc["meshes"].append(dict(primitives=primitives))
    require(parts, "Aucune géométrie IFC triangulée")
    doc["buffers"] = [{"byteLength": len(binary)}]
    meta = json.dumps(doc, separators=(",", ":"), allow_nan=False).encode()
    meta += b" " * (-len(meta) % 4)
    size = 28 + len(meta) + len(binary)
    require(len(meta) <= 12*1024**2 and size <= 64*1024**2, "GLB trop volumineux. Découper le modèle.")
    return (struct.pack("<4sIII4s", b"glTF", 2, size, len(meta), b"JSON") + meta +
            struct.pack("<I4s", len(binary), b"BIN\0") + binary)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("target", type=Path)
    parser.add_argument("--origin", nargs=3, type=float, required=True, metavar=("X", "Y", "Z"),
                        help="Origine commune en mètres dans le repère IFC après placement")
    args = parser.parse_args()
    try:
        require(args.source.suffix.lower() == ".ifc" and args.target.suffix.lower() == ".glb", "Extensions .ifc et .glb attendues")
        require(not args.target.exists(), "Le fichier de sortie existe déjà")
        data = encode(elements(args.source), args.origin)
        with args.target.open("xb") as output:
            output.write(data)
        print(f"{args.target} · {len(data)} octets")
    except (OSError, ValueError, OverflowError, RuntimeError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
