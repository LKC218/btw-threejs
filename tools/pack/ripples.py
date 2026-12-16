"""Attach the linear Unity ripple field without recompressing the audited shaft geometry."""
import hashlib
import io
import json
import os
from pathlib import Path
import struct
from PIL import Image

root = Path(__file__).resolve().parents[2]
source = "Assets/Samples/Shader Graph/17.2.0/Production Ready Shaders/Weather/Rain/Textures/puddle_norm.png"


def with_ripples(pack):
    unity = Path(os.environ["BTW_UNITY"])
    raw = (unity / source).read_bytes()
    if hashlib.sha256(raw).hexdigest() != "758ca7d67f1be45a92d02a5a15295020a1531ea2881b164cf7b601925eeeca4a":
        raise ValueError("Review the changed ripple source")
    meta = (unity / (source + ".meta")).read_text("utf8")
    if "guid: eee3279cf0eea85468d825bd69ca206d" not in meta or "sRGBTexture: 0" not in meta:
        raise ValueError("Expected linear water texture")
    start = 4 + int.from_bytes(pack[:4], "little")
    header = json.loads(pack[4:start])
    water, = [b for b in header["batches"] if b["source"] == "Assets/Arts/Material/Water1.mat"]
    images = header["images"]
    buf = io.BytesIO()
    with Image.open(io.BytesIO(raw)) as image:
        image.save(buf, "WEBP", lossless=True, method=6)
        width, height = image.size
    if water["normal"] == -1:
        water["normal"] = len(images)
        images.append(dict(offset=header["meshOffset"], size=0, source=source, width=width, height=height))
    # Later lighting builds append reflection maps after the water.
    previous = images[water["normal"]]
    if previous["source"] != source:
        raise ValueError("Unexpected previous water normal")
    offset = previous["offset"]
    end = offset + previous["size"]
    delta = buf.tell() - previous["size"]
    previous.update(size=buf.tell(), width=width, height=height)
    if header.get("textures") == 1 or "channels" in previous:
        previous.update(channels=2, hash=hashlib.sha256(buf.getvalue()).hexdigest()[:16])
    for item in images[water["normal"]+1:]:
        item["offset"] += delta
    header["meshOffset"] += delta
    encoded = json.dumps(header, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode()
    return struct.pack("<I", len(encoded)) + encoded + pack[start:start+offset] + buf.getvalue() + pack[start+end:]


if __name__ == "__main__":
    name = "shaft-art.bin"
    pack = (root / "public/assets" / name).read_bytes()
    digest = json.loads((root / "docs/assets.json").read_text("utf8"))["files"][name]
    if hashlib.sha256(pack).hexdigest() != digest:
        raise ValueError("Unverified shaft pack")
    result = with_ripples(pack)
    out = root / "artifacts/phase-11" / "ripples"
    out.mkdir(parents=True, exist_ok=True)
    (out / name).write_bytes(result)
    print("Bytes", len(result), "delta", len(result)-len(pack), "SHA256", hashlib.sha256(result).hexdigest())
