"""Read Unity shader assignments and verify animated inputs against the three web packs."""
from pathlib import Path
import json
import re
import io
import os
from PIL import Image, ImageStat

root = Path(__file__).resolve().parents[2]
for line in (root / ".env.local").read_text(encoding="utf8").splitlines():
    key, _, value = line.partition("=")
    if key.strip() == "BTW_UNITY":
        os.environ.setdefault("BTW_UNITY", value.strip().strip('"'))
unity = Path(os.environ["BTW_UNITY"])
shaders = {"933532a4fcc9baf4fa0491de14d08ed7": "URP/Lit"}
for file in (unity / "Assets/Arts").rglob("*.shadergraph.meta"):
    shaders[re.search(r"^guid: (\w+)", file.read_text("utf8"), re.M)[1]] = file.stem

rows = []
for pack in sorted((root / "public/assets").glob("*-art.bin")):
    with pack.open("rb") as f:
        header = json.loads(f.read(int.from_bytes(f.read(4), "little")))
        data = f.read()
    for b in header["batches"]:
        source = b["source"]
        mat = (unity / source).read_text("utf8")
        shader = shaders[re.search(r"m_Shader: .*?guid: (\w+)", mat)[1]]
        textures = dict(re.findall(r"- (_\w+):\s+m_Texture: .*?guid: (\w+)", mat))
        occlusion = textures.get("_occlusionTexture")
        if occlusion:
            assert occlusion == textures.get("_metallicRoughnessTexture") and b["mr"] >= 0
        row = dict(pack=pack.name, source=source, shader=shader, ao=bool(occlusion),
                   visible=b["color"][3] >= b["cutoff"], metal=b["metal"], rough=b["rough"])
        if "Huetime" in shader:
            values = dict(re.findall(r"- (_\w*): ([-.\d]+)\s", mat))
            row["motion"] = [float(values[k]) for k in ("_", "__1", "_Timespeed", "_emissive")]
            assert re.search(r"_emissiveTexture:\s+m_Texture: [^\n]+\s+m_Scale: {x: 1, y: -1}", mat)
            assert b["glow"] >= 0
            info = header["images"][b["glow"]]
            image = Image.open(io.BytesIO(data[info["offset"]:][:info["size"]]))
            assert max(ImageStat.Stat(image).stddev[:3]) > 1
            row["glow"] = info["source"]
            assert textures["_emissiveTexture"] in (unity / (info["source"] + ".meta")).read_text("utf8")
        if shader == "Water1.shadergraph":
            row["water"] = dict(re.findall(r"- (_(?:RippleScale|RippleSpeed|DepthColor|Color|Emissionbc|Emissionsg|RefractionStrength|OpaqueDepth)): (.+)", mat))
        rows.append(row)
        if occlusion or "motion" in row or "water" in row:
            print(source, row.get("motion", "AO" if occlusion else row.get("water")))
assert len(rows) == 191
assert sum("motion" in r for r in rows) == 3 and sum("water" in r for r in rows) == 1
out = root / "artifacts/phase-09"
out.mkdir(parents=True, exist_ok=True)
(out / "materials.json").write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding="utf8")
print(len(rows), "materials,", sum(r["visible"] for r in rows), "visible")
