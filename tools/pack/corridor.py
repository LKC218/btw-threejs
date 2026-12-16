"""Pack only the render layer from the isolated Unity export, for local review."""
from collections import defaultdict
import gzip
import hashlib
import io
import json
import math
import os
from pathlib import Path
import re
import struct
import argparse

os.environ["OPENCV_IO_ENABLE_OPENEXR"] = "1"
import cv2
import numpy as np
from PIL import Image

parser = argparse.ArgumentParser()
options = parser.add_mutually_exclusive_group(required=True)
for name in ["transition", "shaft", "corridor"]:
    options.add_argument("--" + name, dest="zone", action="store_const", const=name)
zone = parser.parse_args().zone
artifacts = Path(__file__).resolve().parents[2] / "artifacts"
project = artifacts / "phase-04/review"
out = project.parent if zone == "corridor" else artifacts / "phase-05" / zone
report = json.loads((out / "scene.json").read_text("utf8"))
raw = (out / "meshes.bin").read_bytes()
images, batches = [], []
payload = bytearray()
geometry = bytearray()
cache = {}
textures = {}
unique = {}
for file in (project / "Assets/Arts").rglob("*.meta"):
    guid = re.search(r"^guid: (\w+)", file.read_text("utf8"), re.M)
    if guid:
        textures[guid[1]] = file.with_suffix("")


def store(image, source, quality):
    buf = io.BytesIO()
    image.save(buf, "WEBP", quality=quality, method=4)
    key = hashlib.sha256(buf.getvalue()).digest()
    if key in unique:
        images[unique[key]].setdefault("aliases", []).append(source)
        return unique[key]
    unique[key] = len(images)
    images.append(dict(offset=len(payload), size=buf.tell(), source=source,
                       width=image.width, height=image.height))
    payload.extend(buf.getvalue())
    return len(images) - 1


def lightmap(path):
    # Preserve the HDR range with log encoding. Sample in linear space on GPU.
    rgb = cv2.imread(str(project / path), cv2.IMREAD_UNCHANGED)[:, :, 2::-1]
    if zone != "corridor" and rgb.shape[0] > 1024:
        rgb = cv2.resize(rgb, (1024, 1024), interpolation=cv2.INTER_AREA)
    data = np.log2(1 + 128 * np.maximum(rgb, 0)) / 16
    return store(Image.fromarray(np.rint(data.clip(0, 1) * 255).astype("u1")), path, 94)


def material(path):
    text = (project / path).read_text("utf8")
    fields = dict(re.findall(r"    - (_\w+): (.*)", text))

    def color(key):
        return [float(x) for x in re.findall(r"[rgba]: ([^,}]+)", fields[key])]

    def texture(slot):
        entry = re.search(r"- _" + slot + r"Texture:\s+m_Texture: {([^}]+)}", text)
        guid = re.search(r"guid: (\w+)", entry[1]) if entry else None
        if not guid:
            return -1
        file = textures[guid[1]]
        if file not in cache:
            size = 256
            if re.search(r"Corridor2_|Pipes|Poster|Console|Locker|Crack|Ground_Decal", file.name, re.I):
                size = 1024
            if slot != "baseColor" or "Pipes" in file.name:
                size = min(size, 512)
            if slot == "metallicRoughness" or (slot == "normal" and "Corridor2_" not in file.name):
                size = 256
            if zone != "corridor" and slot == "baseColor" and re.search(
                    "Transition|Shaft|Floor|Universal|Panel|Sign|Decal", file.name, re.I):
                size = 1024
            with Image.open(file) as image:
                image.thumbnail((size, size), Image.Resampling.LANCZOS)
                cache[file] = store(image, file.relative_to(project).as_posix(), 84)
        return cache[file]

    if path.endswith(("/E_1.mat", "/Water1.mat")):
        strip = path.endswith("/E_1.mat")
        return dict(source=path, base=-1, normal=-1, mr=-1, glow=-1,
                    color=color("_BaseColor") if strip else [.09, .18, .16, .8],
                    emission=color("_EmissionColor")[:3] if strip else [0, 0, 0],
                    metal=0, rough=.5 if strip else .08, cutoff=0)
    # Unity flips V on import. Browser textures use top-left origin.
    if not path.endswith(("/water 1.mat", "/Reserve_Rusted_BlackMetal_002.mat")) and not re.search(r"_baseColorTexture:\s+m_Texture: [^\n]+\s+m_Scale: {x: 1, y: -1}\s+m_Offset: {x: 0, y: 1}", text):
        raise ValueError("Review UV transform: " + path)
    emissive = color("_emissiveFactor")[:3]
    strength = float(fields.get("_emissiveStrength", 1))
    return dict(source=path, base=texture("baseColor"), normal=texture("normal"),
                mr=texture("metallicRoughness"), glow=texture("emissive"),
                color=color("_baseColorFactor"), emission=[c * strength for c in emissive],
                metal=float(fields["_metallicFactor"]), rough=float(fields["_roughnessFactor"]),
                cutoff=float(fields["_alphaCutoff"]))


def pack(parts):
    vertices, indices, sources = [], [], []
    total = 0
    for part in parts:
        count, start = part["vertices"], part["start"]
        v = np.frombuffer(raw, "<f4", count * 10, start).reshape(-1, 10).copy()
        idx = np.frombuffer(raw, "<u4", part["count"], start + count * 40)
        if idx.max() >= count or not np.isfinite(v).all():
            raise ValueError(part["path"])
        atlas = part["light"]
        if part["material"].endswith("/Reserve_Rusted_BlackMetal_002.mat"):
            v[:, 6:8] *= 2
        if 0 <= atlas < len(maps):
            x, y, z, w = (part["transform"][k] for k in "xyzw")
            v[:, 8:] = v[:, 8:] * [x, y] + [z, w]
            v[:, 9] = 1 - v[:, 9]
            if v[idx, 8:].min() < -0.001 or v[idx, 8:].max() > 1.001:
                raise ValueError("Outside lightmap " + part["path"])
        elif atlas == -1:
            v[:, 8:] = 0
        else:
            raise ValueError("Unexpected lightmap")
        vertices.append(v)
        indices.append(idx + total)
        sources.append(dict(path=part["path"], light=atlas, count=len(idx), vertices=count))
        total += count
    v = np.concatenate(vertices)
    # Encode offsets from the batch minimum, restoring absolute metres at decode.
    params = {}
    if zone == "corridor":
        positions = np.rint((v[:, :3] - [48, -20, 148]) * 2000)
    else:
        origin = v[:, :3].min(axis=0).astype(float)
        scale = max(.0005, float((v[:, :3] - origin).max()) / 65535)
        positions = np.rint((v[:, :3] - origin) / scale)
        params = dict(origin=origin.tolist(), scale=scale)
    if positions.max() > 65535 or positions.min() < 0 or total > 65535:
        raise ValueError("Geometry no longer fits 16-bit representation")
    offset = len(geometry)
    geometry.extend(positions.astype("<u2").tobytes())
    geometry.extend(np.rint(v[:, 3:6] * 127).astype("i1").tobytes())
    geometry.extend(np.concatenate([np.full(s["vertices"], s["light"], "i1") for s in sources]).tobytes())
    geometry.extend(v[:, 6:8].astype("<f4").tobytes())
    geometry.extend(np.rint(v[:, 8:].clip(0, 1) * 65535).astype("<u2").tobytes())
    geometry.extend(np.concatenate(indices).astype("<u2").tobytes())
    return dict(offset=offset, vertices=total, count=sum(s["count"] for s in sources), parts=sources, **params)


groups = defaultdict(list)
for surface in report["surfaces"]:
    # The shaft exit frame belongs to the corridor. Piglet's extra depth pass
    # would obscure the actual decal when rendered as an opaque material.
    if surface["shader"] == "Piglet/URPZWrite" or (zone == "shaft" and surface["name"] == "Bunker_Door_A_002"):
        continue
    if surface["active"] and surface["name"] not in {"SM_Locker_009", "SM_Locker_010", "SM_Locker_011"}:
        groups[surface["material"]].append(surface)

maps = [lightmap(path) for path in report["maps"]]
print("Lightmaps", len(payload), flush=True)
for path, group in sorted(groups.items()):
    blend = group[0]["shader"].endswith("Blend") or path.endswith(("/FloorObservationWindow.mat", "/Water1.mat"))
    batches.append(dict(**material(path), **pack(group), blend=blend))
print("Images", len(images), len(payload), "RGBA with mips (MiB)",
      round(sum(i["width"] * i["height"] for i in images) * 16 / 3 / 2**20, 1))
def light(lamp):
    def vector(field):
        v = lamp[field]
        return [v['x'], v['y'], -v['z']]

    def cone(angle):
        return math.cos(math.radians(angle / 2))

    return dict(position=vector("position") + [1 / lamp["range"]**2],
                direction=vector("direction") + [cone(lamp["angle"]) if lamp["angle"] else -2],
                power=[lamp["color"][c] * lamp["intensity"] for c in "rgb"] +
                      [cone(lamp["inner"]) if lamp["angle"] else -1])


lights = [light(lamp) for lamp in report["lights"]]
header = json.dumps(dict(version=1, lights=lights, maps=maps, images=images, batches=batches, meshOffset=len(payload)),
                    separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode()
payload.extend(gzip.compress(geometry, compresslevel=6, mtime=0))
file = out / f"{zone}-art.bin"
result = struct.pack("<I", len(header)) + header + payload
if zone == "shaft":
    from ripples import with_ripples
    result = with_ripples(result)
from lighting import upgrade
result, _ = upgrade(result, zone)
from textures import upgrade_one
result, _ = upgrade_one(result, zone)
file.write_bytes(result)
print("Batches", len(batches), "triangles", sum(b["count"] for b in batches)//3,
      "packed bytes", file.stat().st_size)
