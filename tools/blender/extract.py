"""Extract white model geometry and stair centres. No Blender writes."""
import bpy
import re
import os
import numpy as np
import json
import math
import struct
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from details import details, FOLDERS, light_sticks

source = Path(sys.argv[-1])
bpy.ops.wm.open_mainfile(filepath=str(source), load_ui=False, use_scripts=False)
scene = bpy.data.scenes["Scene"]
# Names are from the assembled scene, never from the local-origin detail scene.
parts = {
    "transition-01": ["Reserve_basement_Transition_Wall", "Reserve_basement_Transition_Pipes",
                      "Reserve_basement_Transition_Wires", "Bunker_Door_A.002"],
    "shaft": [o.name for o in scene.objects if o.type == "MESH" and
              o.name.lower().startswith("basement_shaft_") and "Decal" not in o.name],
    "corridor-02": [o.name for o in scene.objects if o.type == "MESH" and
                    o.name.startswith("basement_Corridor_A_") and "Decal" not in o.name] +
                   ["Bunker_Door_A.001"],
}
parts["corridor-02"] += [
    "basement_Utility_room_Wall.001",
    "Bunker_Door_B_01_R_220-110.008", "Bunker_Door_B_01_R_220-110_Door.008",
    "Bunker_Door_B_01_R_220-110.009", "Bunker_Door_B_01_R_220-110.010",
    "Bunker_Door_B_01_R_220-110_Door.009", "Bunker_Door_B_01_R_220-110_Door.010",
]
parts["shaft"].append("Flange_connection_02.015")

landings = scene.objects["basement_Shaft_Construction.004"]
bands = defaultdict(list)
for face in landings.data.polygons:
    points = [landings.matrix_world @ landings.data.vertices[i].co for i in face.vertices]
    if max(p.z for p in points) - min(p.z for p in points) > .005:
        continue
    a, b, c = points[:3]
    if (b-a).cross(c-a).z > .04 and a.z < 12.5:
        bands[round(a.z, 2)].extend(points)
# A tread can be triangulated. Use the unique corners, regardless of diagonal.
steps = []
for h, points in sorted(bands.items(), reverse=True):
    xy = {(round(p.x, 4), round(-p.y, 4)) for p in points}
    x, z = [round(sum(v)/len(v), 4) for v in zip(*xy)]
    steps.append([x, h, z])
assert len(steps) == 118 and all(4.4 < math.hypot(x-58.5, z-180.22) < 5.6 for x, _, z in steps)

def meshes(zone, names):
    for name in sorted(names):
        obj = scene.objects[name]
        mesh = obj.data
        verts = [obj.matrix_world @ v.co for v in mesh.vertices]
        xyz = np.array([(v.x, v.z, -v.y) for v in verts])
        tris = np.array([tuple(f.vertices) for f in mesh.loop_triangles])
        if obj.matrix_world.to_3x3().determinant() < 0:
            tris = tris[:, ::-1]
        if tris.size:
            yield name, Path(bpy.data.filepath).name, xyz, tris
    if zone in FOLDERS:
        yield from details(source.parent.parent, zone)
        yield from light_sticks(Path(os.environ['BTW_UNITY']) / 'Assets', zone)


def write_glb(zone, names):
    data = bytearray()
    doc = dict(asset={"version":"2.0"}, scene=0, scenes=[dict(nodes=[])],
               nodes=[], meshes=[], accessors=[], bufferViews=[], buffers=[])

    def add(values, component, kind, **extra):
        data.extend(bytes(-len(data) % 4))
        view = dict(buffer=0, byteOffset=len(data), byteLength=values.nbytes)
        doc["bufferViews"].append(view)
        data.extend(values.tobytes())
        doc["accessors"].append(dict(bufferView=len(doc["bufferViews"])-1, componentType=component,
                                     count=len(values), type=kind, **extra))
        return len(doc["accessors"])-1

    for name, origin, xyz, tris in meshes(zone, names):
        # No UV or normal seams in a white model. Weld only identical positions.
        xyz, inverse = np.unique(xyz.astype('<f4'), axis=0, return_inverse=True)
        assert xyz[:, 0].min() > 25 and xyz[:, 0].max() < 90, (zone, name)
        indices = inverse.ravel()[tris].ravel()
        small = len(xyz) < 65535
        pos = add(xyz, 5126, 'VEC3', min=xyz.min(0).tolist(), max=xyz.max(0).tolist())
        idx = add(indices.astype('<u2' if small else '<u4'), 5123 if small else 5125, 'SCALAR')
        doc["scenes"][0]["nodes"].append(len(doc["nodes"]))
        doc["nodes"].append(dict(name=re.sub(r'[\u200b-\u200d\ufeff]', '', name),
                                 extras=dict(source=origin, original=name), mesh=len(doc["meshes"])))
        doc["meshes"].append(dict(primitives=[dict(attributes=dict(POSITION=pos), indices=idx)]))
    data.extend(bytes(-len(data) % 4))
    doc["buffers"].append(dict(byteLength=len(data)))
    header = json.dumps(doc, separators=(",",":")).encode()
    header += b" " * (-len(header) % 4)
    path = ROOT / "public" / "assets" / (zone + ".glb")
    path.write_bytes(struct.pack("<4sIIII", b"glTF", 2, 28+len(header)+len(data), len(header), 0x4e4f534a)
                     + header + struct.pack("<II",len(data),0x004e4942) + data)
    print(zone, len(doc["meshes"]), path.stat().st_size, flush=True)


for zone, names in parts.items():
    write_glb(zone, names)

(ROOT/"src/scenes/steps.ts").write_text(
    "// Generated by tools/blender/extract.py in Three.js world metres.\nexport const steps = [\n"
    + "".join("  " + json.dumps(step) + ",\n" for step in steps)
    + "] as const\n", encoding="utf8", newline="\n")
