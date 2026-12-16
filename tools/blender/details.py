"""Read only the active glTF scene, without loading any source textures."""
import json
import re
import struct
import numpy as np
from mathutils import Matrix, Quaternion, Vector

# Shells and shared frames already have a single owner in the assembly.
FOLDERS = {"transition-01": "BTW_走廊", "shaft": "BTW_竖井", "corridor-02": "BTW_走廊2"}
SKIP = {"deacl", "deacal", "decal", "paintcrack", "paintcrack_decal",
        "doorframe", "btwshaftinternal", "btwinternalcorridor2", "poster"}


def clean(name):
    return re.sub(r"[\s\u200b-\u200d\ufeff]", "", name).casefold()


def details(root, zone):
    folder = root / "GLB-UE" / FOLDERS[zone]
    names = set()
    for file in sorted(folder.glob("*.glb")):
        key = clean(file.stem)
        assert key not in names, file.name
        names.add(key)
        if key in SKIP:
            continue
        with file.open("rb") as stream:
            stream.seek(12)
            size, tag = struct.unpack("<I4s", stream.read(8))
            assert tag == b'JSON'
            doc = json.loads(stream.read(size))
            size, tag = struct.unpack("<I4s", stream.read(8))
            assert tag == b'BIN\0'
            data = stream.read(size)

        def read(index):
            a = doc['accessors'][index]
            v = doc['bufferViews'][a['bufferView']]
            dtype = np.dtype({5123: '<u2', 5125: '<u4', 5126: '<f4'}[a['componentType']])
            cols = {'VEC3': 3, 'SCALAR': 1}[a['type']]
            offset = v.get('byteOffset', 0) + a.get('byteOffset', 0)
            return np.ndarray((a['count'], cols), dtype, data, offset,
                              (v.get('byteStride', cols*dtype.itemsize), dtype.itemsize))

        def visit(index, parent):
            n = doc['nodes'][index]
            x, y, z, w = n.get('rotation', (0, 0, 0, 1))
            local = (Matrix(np.array(n['matrix']).reshape(4, 4).T.tolist()) if 'matrix' in n else
                     Matrix.LocRotScale(Vector(n.get('translation', (0,)*3)), Quaternion((w, x, y, z)),
                                        Vector(n.get('scale', (1,)*3))))
            world = parent @ local
            for child in n.get('children', []):
                yield from visit(child, world)
            if 'mesh' not in n:
                return
            name = n['name']
            if key == 'btwinternalcorridor' and 'ObservationWindow' not in name:
                return
            if key == 'elevatorpipes' and name != 'SM_Pipes.004':
                return
            # Exclude the three loose meshes intersecting the closed side door.
            if zone == 'corridor-02' and name in {'SM_Locker_009', 'SM_Locker_010', 'SM_Locker_011'}:
                return
            if key == 'indoor_door' and name.endswith('.002'):
                return
            if key == 'pipes' and ('Corridor_A_' in name or name == 'SM_Wires.001'):
                return
            if name == 'SM_Old_Bunker_Light_glass.001':
                return
            m = np.array(world)
            for part in doc['meshes'][n['mesh']]['primitives']:
                assert part.get('mode', 4) == 4
                pts = read(part['attributes']['POSITION']) @ m[:3, :3].T + m[:3, 3]
                tris = read(part['indices']).reshape(-1, 3)
                if world.to_3x3().determinant() < 0:
                    tris = tris[:, ::-1]
                yield name, file.name, pts, tris

        for node in doc['scenes'][doc.get('scene', 0)]['nodes']:
            yield from visit(node, Matrix.Identity(4))


def light_sticks(assets, zone):
    """Read this prefab's uncompressed float3 stream and placed instances."""
    scene, count = {"transition-01": ("BTW", 3), "shaft": ("BTW-2", 5),
                    "corridor-02": ("BTW-3", 5)}[zone]
    prefab = "SM_Fluorescent_stick"
    folder = assets / 'Arts' / 'GLB' / prefab
    guid = re.search(r'guid: (\w+)', (folder / (prefab + '.prefab.meta')).read_text()).group(1)
    mesh = (folder / 'Meshes' / (prefab + '.asset')).read_text(encoding='utf8')
    assert 'm_IndexFormat: 0' in mesh and 'm_VertexCount: 292' in mesh
    stream = bytes.fromhex(re.search(r'_typelessdata: (\w+)', mesh).group(1))
    xyz = np.frombuffer(stream, dtype='<f4').reshape(292, 12)[:, :3]
    triangles = bytes.fromhex(re.search(r'm_IndexBuffer: (\w+)', mesh).group(1))
    indices = np.frombuffer(triangles, dtype='<u2').reshape(-1, 3)
    text = (assets / 'Scenes' / (scene + '.unity')).read_text(encoding='utf8')
    placed = 0
    for chunk in text.split('--- !u!1001 ')[1:]:
        instance = chunk.split('--- !u!')[0]
        if not re.search('m_SourcePrefab: .*guid: ' + guid, instance):
            continue
        # Restrict overrides to this prefab's root and its Transform. The
        # child light also overrides position in one of the scenes.
        props = dict(re.findall(
            r'target: {fileID: (?:3769037349683440310|872636764131774005), [^\n]+\n'
            r' +propertyPath: (\S+)\n +value: (.*)', instance))
        parent = re.search(r'm_TransformParent: {fileID: (\d+)}', instance).group(1)
        offset = np.zeros(3)
        if parent != '0':
            transform = text.split('--- !u!4 &' + parent + '\n')[1].split('--- !u!')[0]
            assert 'm_LocalRotation: {x: 0, y: 0, z: 0, w: 1}' in transform
            assert 'm_LocalScale: {x: 1, y: 1, z: 1}' in transform and 'm_Father: {fileID: 0}' in transform
            position = re.search(r'm_LocalPosition: {(.*)}', transform).group(1)
            offset = np.array([float(v.split(': ')[1]) for v in position.split(', ')])
        pos = np.array([float(props['m_LocalPosition.' + k]) for k in 'xyz'])
        rot = Quaternion([float(props['m_LocalRotation.' + k]) for k in 'wxyz'])
        assert not any('m_LocalScale' in k for k in props)
        # The mesh child has an identity transform. Reflect Unity Z once.
        pts = (xyz @ np.array(rot.to_matrix()).T + pos + offset) * [1, 1, -1]
        yield props['m_Name'], scene + '.unity', pts, indices[:, ::-1]
        placed += 1
    assert placed == count, (scene, placed)
