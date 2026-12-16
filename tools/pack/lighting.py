"""Upgrade verified zone packs with Unity lighting. Writes only to artifacts."""
from pathlib import Path
from hashlib import sha256
import gzip
import io
import json
import math
import os
import re
import struct

os.environ["OPENCV_IO_ENABLE_OPENEXR"] = "1"
import cv2
import numpy as np
from PIL import Image
from scipy.spatial import cKDTree

root = Path(__file__).resolve().parents[2]
out = root / "artifacts/phase-10"
unity = Path(os.environ["BTW_UNITY"])
zones = {"transition": "BTW", "shaft": "BTW-2", "corridor": "BTW-3"}


def samples(folder, scene):
    # ProbeVolumeBakingSet stores each cell's chunks together, in GPU order.
    # CellSupportData and CellData share indices. Positions precede validity,
    # and the RGB of the first RGBAHalf field is the isotropic SH term.
    base = folder / (scene + " Baking Set")
    settings = base.with_suffix(".asset").read_text("utf8")
    def number(key):
        return int(re.search(r"^  " + key + r": (\d+)", settings, re.M)[1])
    chunk = number("supportDataChunkSize")
    assert (number("supportPositionChunkSize"), number("L0ChunkSize"), number("L1ChunkSize")) == (98304,65536,32768)
    assert number("ProbeOcclusionChunkSize") == 0
    position = base.with_suffix(".CellSupportData.bytes").read_bytes()
    lighting = (folder / (base.name + "-Default.CellData.bytes")).read_bytes()
    xyz, rgb = [], []
    first = 0
    for blocks in map(int,re.findall(r"shChunkCount: (\d+)",settings)):
        size = 8192 * blocks
        pos = np.frombuffer(position,"<f4",size*3,first*chunk).reshape(-1,3)
        invalid = np.frombuffer(position,"<f4",size,first*chunk+size*12)
        sh = np.frombuffer(lighting,"<f2",size*4,first*131072).reshape(-1,4)[:,:3].astype("f")
        # Skip padding, invalid probes inside geometry and uninitialised half-floats.
        ok = (invalid < .25) & np.any(pos != 0,axis=1) & np.isfinite(sh).all(axis=1) & (sh.max(axis=1)<100)
        xyz.append(pos[ok]*[1,1,-1])
        rgb.append(sh[ok].clip(0,4))
        first += blocks
    assert len(position) == first*chunk and len(lighting) == first*131072
    xyz = np.concatenate(xyz)
    _, ids = np.unique(xyz.round(3),axis=0,return_index=True)
    return cKDTree(xyz[ids]), np.concatenate(rgb)[ids]


def transfer(mesh, batches, tree, colors):
    # Atlas -1 vertices have no light UV. Reuse their four unused bytes
    # for log RGB and a confidence weight. Leave every real UV untouched.
    total = hits = 0
    for b in batches:
        n, start = b["vertices"], b["offset"]
        def stream(dtype, width, offset):
            return np.frombuffer(mesh,dtype,n*width,start+n*offset).reshape(n,width)
        mask = stream("i1",1,9)[:,0] == -1
        if not mask.any():
            continue
        pos = stream("<u2",3,0)[mask]*b.get("scale",.0005) + b.get("origin",[48,-20,148])
        normal = stream("i1",3,6)[mask]/127.
        d, i = tree.query(pos+.12*normal,k=8)
        facing = np.sum((tree.data[i]-pos[:,None,:])*normal[:,None,:],axis=2)
        weight = np.clip(1+facing*4,0,1) * np.clip(1-d/1.8,0,1)**2/(.04+d*d)
        sums = weight.sum(axis=1)
        rgb = (colors[i]*weight[:,:,None]).sum(axis=1)/np.maximum(sums[:,None],1.e-6)
        confidence = np.clip(sums*.75,0,1)
        encoded = np.column_stack((np.log2(1+rgb*128)/10,confidence))
        stream("u1",4,18)[mask] = np.rint(encoded*255).astype("u1")
        total += len(pos)
        hits += int((confidence>0).sum())
    return dict(probes=tree.n, vertices=total, sampled=hits)


def encode(image,quality):
    buf = io.BytesIO()
    Image.fromarray(image).save(buf,"WEBP",quality=quality,method=4)
    return buf.getvalue()


def lightmap(file, zone, old):
    raw = cv2.imread(str(file),-1)[:,:,2::-1].copy()
    assert raw.shape == (2048,2048,3) and np.isfinite(raw).all()
    reference = np.log2(1+128*raw.clip(0))/16
    side = 1536 if zone=="shaft" else 2048
    data = cv2.resize(reference,(side,side),interpolation=cv2.INTER_AREA) if side<2048 else reference
    result = encode(np.rint(data.clip(0,1)*255).astype("u1"),99)
    def error(blob):
        decoded = np.asarray(Image.open(io.BytesIO(blob)).convert("RGB"),dtype="f")
        return round(float(np.abs(cv2.resize(decoded,(2048,2048))-255*reference).mean()),4)
    return result, side, (error(old),error(result))


def environment(file):
    # Unity EXR stores +X -X +Y -Y +Z -Z as a horizontal strip. Convert to
    # a lat-long map in web axes. Sample pixel centres without bleeding faces.
    strip = cv2.imread(str(file),-1)[:,:,2::-1].copy()
    side = strip.shape[0]
    assert strip.shape == (side,6*side,3) and strip.max()>0 and np.isfinite(strip).all()
    y,x = np.mgrid[:256,:512]
    lat = (0.5-(y+.5)/256)*np.pi
    lon = ((x+.5)/256-1)*np.pi
    a,b,c = np.cos(lon)*np.cos(lat),np.sin(lat),-np.sin(lon)*np.cos(lat)
    axis = np.argmax(np.abs([a,b,c]),axis=0)
    image = np.empty((256,512,3),dtype="f")
    for i,(w,u,v) in enumerate([(a,-c,-b),(-a,c,-b),(b,a,c),(-b,a,-c),(c,a,-b),(-c,-a,-b)]):
        select = (axis==i//2)&(w>0)
        def uv(t):
            return ((t/np.maximum(w,.0001)+1)*side*.5-.5).astype("f")
        face = strip[:,i*side:(i+1)*side]
        image[select] = cv2.remap(face,uv(u),uv(v),cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)[select]
    return encode(np.rint(np.log2(1+128*image.clip(0))/16*255).clip(0,255).astype("u1"),98)


def xyz(v):
    return [v["x"],v["y"],-v["z"]]


def upgrade(raw, zone):
    scene = zones[zone]
    folder = unity/"Assets/Scenes"/scene
    start = 4+int.from_bytes(raw[:4],"little")
    pack = json.loads(raw[4:start])
    content = raw[start:]
    mesh = bytearray(gzip.decompress(content[pack["meshOffset"]:]))
    report = transfer(mesh,pack["batches"],*samples(folder,scene))
    info = json.loads((out/"unity"/zone/"lighting.json").read_text("utf8"))
    assert len(info["lights"])==len(pack["lights"])
    for lamp, source in zip(pack["lights"],info["lights"]):
        assert np.allclose(lamp["position"][:3],xyz(source["position"]))
        assert np.allclose(lamp["direction"][:3],xyz(source["direction"]))
        assert (source["mode"], source["mixedMode"]) == ("Mixed", "IndirectOnly")
        assert math.isclose(lamp["position"][3], 1 / source["range"]**2, rel_tol=1e-5)
        assert np.allclose(lamp["power"][:3], [source["color"][c]*source["intensity"] for c in "rgb"])
        for value, key, point in [(lamp["direction"][3], "angle", -2), (lamp["power"][3], "inner", -1)]:
            expected = math.cos(math.radians(source[key]/2)) if source["angle"] else point
            assert math.isclose(value, expected, abs_tol=1e-5)
        lamp.update(mode=source["mode"],shadows=source["shadows"],strength=source["shadowStrength"])
    assert info["maps"] == [pack["images"][i]["source"] for i in pack["maps"]]
    previous = pack.get("probes",[])
    if previous:
        assert [p["map"] for p in previous] == list(range(len(pack["images"])-len(previous),len(pack["images"])))
        del pack["images"][-len(previous):]
    blob = bytearray()
    report["maps"] = []
    for index,img in enumerate(pack["images"]):
        data = content[img["offset"]:img["offset"] + img["size"]]
        if index in pack["maps"]:
            data,size,quality = lightmap(unity/img["source"], zone, data)
            report["maps"].append(quality)
            img.update(width=size,height=size)
            if pack.get("textures") == 1 or "hash" in img:
                img.update(channels=4, hash=sha256(data).hexdigest()[:16])
        img.update(offset=len(blob),size=len(data))
        blob.extend(data)
    pack["probes"] = []
    assert len(info["probes"]) == 3
    for probe in info["probes"]:
        assert not probe["box"], "Box projection needs a different shader"
        source = probe["texture"]
        assert source.startswith("Assets/Scenes/"+scene+"/ReflectionProbe-")
        data = environment(unity/source)
        pack["probes"].append(dict(map=len(pack["images"]),position=xyz(probe["position"]),
                                   center=xyz(probe["center"]),half=[abs(x)*.5 for x in xyz(probe["size"])],
                                   gain=probe["intensity"],blend=probe["blend"],box=probe["box"]))
        entry = dict(offset=len(blob),size=len(data),source=source,width=512,height=256)
        if pack.get("textures") == 1:
            entry.update(channels=4, hash=sha256(data).hexdigest()[:16])
        pack["images"].append(entry)
        blob.extend(data)
    pack["meshOffset"] = len(blob)
    pack["lighting"] = 1
    header = json.dumps(pack,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()
    result = struct.pack("<I",len(header))+header+blob+gzip.compress(mesh,compresslevel=6,mtime=0)
    report.update(bytes=len(result),sha256=sha256(result).hexdigest(),reflections=pack["probes"])
    return result,report


if __name__ == "__main__":
    manifest = json.loads((root/"docs/assets.json").read_text("utf8"))
    reports = {}
    for zone in zones:
        filename = zone+"-art.bin"
        raw = (root/"public/assets"/filename).read_bytes()
        if sha256(raw).hexdigest()!=manifest["files"][filename]:
            raise ValueError("Unverified "+filename)
        result,report = upgrade(raw,zone)
        (out/filename).write_bytes(result)
        reports[zone] = report
        print(zone,report,flush=True)
    (out/"lighting.json").write_text(json.dumps(reports,indent=2),encoding="utf8")
