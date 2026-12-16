"""Reallocate texture resolutions globally across zones and pack normal/MR maps as RG8."""
from hashlib import sha256
import gzip
import io
import json
import os
from pathlib import Path
import re
import struct
import numpy as np
from PIL import Image

root = Path(__file__).resolve().parents[2]
out = root / "artifacts/phase-11"
ZONES = ("transition", "shaft", "corridor")
AO_MATS = {
    "Assets/Arts/GLB/BTW_走廊2/Transportbox/Materials/hammer_color.mat",
    "Assets/Arts/GLB/地堡_过渡走道1/植物/Materials/MI_vmkpdbeia.mat",
}


def unity_root():
    if "BTW_UNITY" not in os.environ and (root / ".env.local").exists():
        for line in (root / ".env.local").read_text("utf8").splitlines():
            if "=" in line and not line.strip().startswith("#"):
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"'))
    return Path(os.environ["BTW_UNITY"])


def _parse_pack(raw):
    start = 4 + int.from_bytes(raw[:4], "little")
    pack = json.loads(raw[4:start])
    content = raw[start:]
    mesh = gzip.decompress(content[pack["meshOffset"]:])
    return pack, content, mesh


def _inspect_zone(raw, unity, raw_src_cache):
    pack, content, mesh = _parse_pack(raw)
    visible = [b for b in pack["batches"] if b["color"][3] >= b["cutoff"]]
    roles = {}
    areas = {}
    mats = {}
    ao_imgs = set()
    non_ao_imgs = set()

    for idx in pack["maps"]:
        if idx in roles and roles[idx] != "lightmap":
            raise ValueError(f"Conflicting role for lightmap image {idx}")
        roles[idx] = "lightmap"
    for pr in pack["probes"]:
        idx = pr["map"]
        if idx in roles and roles[idx] != "probe":
            raise ValueError(f"Conflicting role for probe image {idx}")
        roles[idx] = "probe"

    for b in visible:
        nv, off = b["vertices"], b["offset"]
        pos = (
            np.frombuffer(mesh, "<u2", nv * 3, off).reshape(-1, 3) * b.get("scale", 0.0005)
            + b.get("origin", [48, -20, 148])
        )
        idx = np.frombuffer(mesh, "<u2", b["count"], off + nv * 22).reshape(-1, 3)
        v0, v1, v2 = pos[idx[:, 0]], pos[idx[:, 1]], pos[idx[:, 2]]
        area = float(0.5 * np.linalg.norm(np.cross(v1 - v0, v2 - v0), axis=1).sum())
        mat = b["source"].rsplit("/", 1)[-1][:-4]
        is_ao_mat = b["source"] in AO_MATS
        for r in ("base", "normal", "mr", "glow"):
            ii = b[r]
            if ii < 0:
                continue
            if ii in roles and roles[ii] != r:
                raise ValueError(f"Image {ii} used for conflicting roles {roles[ii]} and {r}")
            roles[ii] = r
            if r == "mr":
                (ao_imgs if is_ao_mat else non_ao_imgs).add(ii)
            areas[ii] = areas.get(ii, 0.0) + area
            mats.setdefault(ii, set()).add(mat)

    overlap = ao_imgs & non_ao_imgs
    if overlap:
        raise ValueError(f"AO MR image shared with non-AO batch: {overlap}")

    items = []
    for i, im in enumerate(pack["images"]):
        r = roles.get(i, "unused")
        is_ripple = im["source"].endswith("/puddle_norm.png")
        if is_ripple and r != "normal":
            raise ValueError("Unexpected role for puddle_norm.png")
        if r in ("lightmap", "probe", "unused") or is_ripple:
            items.append((i, r, None, False, is_ripple))
            continue
        src = unity / im["source"]
        if not src.exists():
            raise FileNotFoundError(src)
        if src not in raw_src_cache:
            raw_src_cache[src] = sha256(src.read_bytes()).hexdigest()[:16]
        is_ao = r == "mr" and i in ao_imgs
        items.append((i, r, (raw_src_cache[src], r, is_ao), is_ao, False))

    return pack, content, items, areas, mats


def _target_dimensions(src, rel, role, mats, area):
    name = rel.rsplit("/", 1)[-1]
    mat_str = " ".join(sorted(mats))
    with Image.open(src) as pil:
        ow, oh = pil.size
        sample = pil.copy()
        sample.thumbnail((256, 256))
        arr = np.asarray(sample)
    if arr.ndim == 2:
        rng = int(arr.max()) - int(arr.min())
    else:
        rng = int((arr.max(axis=(0, 1)) - arr.min(axis=(0, 1))).max())

    if rng <= 3 or (role == "glow" and int(arr.max()) <= 3):
        return (4, 4), True
    if role == "normal" and float(arr.std()) < 2.2 and rng <= 14:
        cap = 64
    elif role == "base":
        if re.search(
            r"T_BTW_Decal|T_.*Floor Steel Grating|T_Reserve_Shaft_white|T_Corridor2_Fl4|T_Console_5_baseColor",
            name,
            re.I,
        ):
            cap = 1024
        elif re.search(
            r"T_Wall_baseColor|T_Wall2_baseColor|T_FR_1_baseColor|T_FR_2_baseColor|T_FR_3_baseColor|T_FR_3_1_baseColor|T_.*Floor Steel_baseColor|T_.*Floor Steel2_baseColor|T_Corridor2_Wall|T_Corridor2_Fl3|glass_baseColor|封闭条|管道_baseColor|T_Old_Electrical|Control_baseColor|Console_|Poster_baseColor|T_.*Floor_ObservationWindow|T_metal_door|T_Bunker_Door|lamp23|T_MetalPlate2|T_pallete_DM|T_Pipes[1235]|Pipes5_baseColor|Locker_baseColor|Reserve_Wall_Crack_A|Ground_Decal_D|Ground_Decal_2|Dust_decal_D|decal_dirt|decal_drip|T_Newspaperposter|T_Universal_1|T_Ceiling_baseColor|T_Ceiling2_baseColor",
            name,
            re.I,
        ):
            cap = 512
        elif area < 4.0 and not re.search(
            r"RUN|Lum_lamp|Flangevalve|Shaftwall|Water processor|Ladder",
            name + " " + mat_str,
            re.I,
        ):
            cap = 128
        else:
            cap = 256
    elif role == "normal":
        if re.search(
            r"Floor Steel Grating.*Normal|Floor Steel_normal|Building materials_normal|T_FR_1_normal|T_FR_2_normal|T_Ceiling_normal|T_Reserve_Shaft_white_normal|glass_normal|管道_normal|T_Corridor2_Fl4_normal|T_Pipes[12]_normal",
            name,
            re.I,
        ):
            cap = 512
        elif area < 10.0 and not re.search(
            r"Console|Control|Electrical|door|MetalPlate|FR_|Wall|Floor",
            name + " " + mat_str,
            re.I,
        ):
            cap = 128
        else:
            cap = 256
    elif role == "mr":
        if re.search(
            r"Floor Steel Grating.*occ|Floor Steel_occ|T_FR_3_occ|T_FR_3_1_occ|glass_occ|T_Wall_occ",
            name,
            re.I,
        ):
            cap = 512
        elif area < 20.0 and not re.search(
            r"Console|Control|Electrical|door|glass|Floor|Grating|MetalPlate|Pipes|FR_",
            name + " " + mat_str,
            re.I,
        ):
            cap = 128
        else:
            cap = 256
    elif role == "glow":
        if re.search(r"zz_1|Pipes5_emissive", name, re.I):
            cap = 512
        elif re.search(
            r"Console|Control|Electrical|Poster|lamp|Bunker_Light|Reserve_Shaft_white_emissive",
            name + " " + mat_str,
            re.I,
        ):
            cap = 256
        else:
            cap = 128
    else:
        cap = 256

    if ow >= oh:
        nw = min(ow, cap)
        nh = max(1, int(round(oh * nw / ow)))
    else:
        nh = min(oh, cap)
        nw = max(1, int(round(ow * nh / oh)))
    return (nw, nh), False


def _encode_texture(src, rel, role, is_ao, mats, area):
    (nw, nh), is_flat = _target_dimensions(src, rel, role, mats, area)
    with Image.open(src) as pil:
        has_alpha = pil.mode in ("RGBA", "LA") or (pil.mode == "P" and "transparency" in pil.info)
        im = pil.convert("RGBA" if has_alpha else "RGB")
        if is_flat:
            im = im.resize((4, 4), Image.Resampling.BOX)
        else:
            im.thumbnail((nw, nh), Image.Resampling.LANCZOS)
        if role == "normal":
            r, g, _ = im.convert("RGB").split()
            im = Image.merge("RGB", (r, g, Image.new("L", im.size, 255)))
            channels = 2
            quality = 88
        elif role == "mr" and not is_ao:
            _, g, b = im.convert("RGB").split()
            im = Image.merge("RGB", (g, b, Image.new("L", im.size, 0)))
            channels = 2
            quality = 86
        else:
            if im.mode == "RGBA" and int(np.asarray(im)[:, :, 3].min()) == 255:
                im = im.convert("RGB")
            channels = 4
            quality = 84

        buf = io.BytesIO()
        im.save(buf, "WEBP", quality=quality, method=4)
        blob = buf.getvalue()
        return dict(
            width=im.width,
            height=im.height,
            channels=channels,
            blob=blob,
            hash=sha256(blob).hexdigest()[:16],
            flat=is_flat,
        )


def upgrade_all(raw_by_zone):
    unity = unity_root()
    raw_src_cache = {}
    parsed = {}
    global_area = {}
    global_mats = {}
    global_src = {}

    for zone in ZONES:
        pack, content, items, areas, mats = _inspect_zone(raw_by_zone[zone], unity, raw_src_cache)
        parsed[zone] = (pack, content, items)
        for i, r, key, is_ao, _ in items:
            if key is None:
                continue
            global_area[key] = max(global_area.get(key, 0.0), areas.get(i, 0.0))
            global_mats.setdefault(key, set()).update(mats.get(i, set()))
            global_src.setdefault(key, (unity / pack["images"][i]["source"], pack["images"][i]["source"]))

    encoded = {}
    for key, (src, rel) in global_src.items():
        _, role, is_ao = key
        encoded[key] = _encode_texture(src, rel, role, is_ao, global_mats[key], global_area[key])

    results = {}
    reports = {}
    zone_gpu = {}
    for zone in ZONES:
        pack, content, items = parsed[zone]
        mesh_tail = content[pack["meshOffset"]:]
        blob = bytearray()
        old_vram = new_vram = new_lite_vram = 0.0
        upgraded = downgraded = unchanged = flat = 0
        gpu = {}

        for i, role, key, is_ao, is_ripple in items:
            im = pack["images"][i]
            ow, oh = im["width"], im["height"]
            old_vram += ow * oh * 16 / 3
            if key is None:
                data = content[im["offset"] : im["offset"] + im["size"]]
                channels = 2 if is_ripple else 4
                h = sha256(data).hexdigest()[:16]
                w, h_px = ow, oh
                unchanged += 1
            else:
                info = encoded[key]
                data = info["blob"]
                channels = info["channels"]
                h = info["hash"]
                w, h_px = info["width"], info["height"]
                if info["flat"]:
                    flat += 1
                elif w * h_px > ow * oh:
                    upgraded += 1
                elif w * h_px < ow * oh:
                    downgraded += 1
                else:
                    unchanged += 1
            im.update(offset=len(blob), size=len(data), width=w, height=h_px, channels=channels, hash=h)
            blob.extend(data)
            if role != "unused":
                bpp = channels
                lw, lh = max(1, w >> 1), max(1, h_px >> 1)
                vb = w * h_px * bpp * 4 / 3
                lvb = lw * lh * bpp * 4 / 3
                new_vram += vb
                new_lite_vram += lvb
                gpu[(h, role in ("base", "glow"), channels)] = (vb, lvb)

        pack["meshOffset"] = len(blob)
        pack["textures"] = 1
        header = json.dumps(pack, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode()
        result = struct.pack("<I", len(header)) + header + blob + mesh_tail
        results[zone] = result
        zone_gpu[zone] = gpu
        reports[zone] = dict(
            oldBytes=len(raw_by_zone[zone]),
            bytes=len(result),
            sha256=sha256(result).hexdigest(),
            images=len(pack["images"]),
            uniqueGpuTextures=len(gpu),
            upgraded=upgraded,
            downgraded=downgraded,
            unchanged=unchanged,
            flat4x4=flat,
            oldEstimatedVramMiB=round(old_vram / 1048576, 2),
            newEstimatedVramMiB=round(new_vram / 1048576, 2),
            liteEstimatedVramMiB=round(new_lite_vram / 1048576, 2),
        )

    pairs = {}
    for a, b in (("transition", "shaft"), ("shaft", "corridor")):
        union = {**zone_gpu[a], **zone_gpu[b]}
        norm_tex = sum(v[0] for v in union.values())
        lite_tex = sum(v[1] for v in union.values())
        pairs[f"{a}+{b}"] = dict(
            uniqueTextures=len(union),
            normalTotalMiB=round((norm_tex + 18 * 1048576) / 1048576, 2),
            liteTotalMiB=round((lite_tex + 0.5 * 1048576) / 1048576, 2),
            ratio=round((lite_tex + 0.5 * 1048576) / (norm_tex + 18 * 1048576), 4),
        )
    reports["pairs"] = pairs
    return results, reports


def upgrade_one(raw, zone):
    raw_by_zone = {}
    for z in ZONES:
        if z == zone:
            raw_by_zone[z] = raw
        else:
            raw_by_zone[z] = (root / "public/assets" / f"{z}-art.bin").read_bytes()
    results, reports = upgrade_all(raw_by_zone)
    return results[zone], reports[zone]


if __name__ == "__main__":
    manifest = json.loads((root / "docs/assets.json").read_text("utf8"))
    raw_by_zone = {}
    for zone in ZONES:
        filename = f"{zone}-art.bin"
        raw = (root / "public/assets" / filename).read_bytes()
        if sha256(raw).hexdigest() != manifest["files"][filename]:
            raise ValueError("Unverified " + filename)
        raw_by_zone[zone] = raw
    results, reports = upgrade_all(raw_by_zone)
    out.mkdir(parents=True, exist_ok=True)
    for zone in ZONES:
        (out / f"{zone}-art.bin").write_bytes(results[zone])
    (out / "textures.json").write_text(json.dumps(reports, indent=2), encoding="utf8")
    print(json.dumps(reports, indent=2))
