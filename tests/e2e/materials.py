"""Fixed-time checks against the isolated Unity capture. No frame-rate assumptions."""
import base64
import json
from pathlib import Path
from urllib.parse import urlsplit
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
build = root / "dist"
url = "http://localhost/btw-web/"
out = root / "artifacts/phase-11/motion"
out.mkdir(parents=True, exist_ok=True)
times = (0, 1, 3, 5, 10)
views = ("entrance", "return", "wall", "upper", "stairs", "base", "pool")
errors = []


def provide(route):
    name = urlsplit(route.request.url).path.removeprefix("/btw-web/") or "index.html"
    file = (build / name).resolve()
    if file.is_relative_to(build) and file.is_file():
        route.fulfill(path=file)
    else:
        route.abort()


def capture(browser, view):
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda e: errors.append(e.text) if e.type == "error" else None)
    page.route("**/*", provide)
    page.add_init_script("""const get = HTMLCanvasElement.prototype.getContext
        HTMLCanvasElement.prototype.getContext = function(type, opts) {
          return get.call(this, type, type === 'webgl2' ? {...opts,preserveDrawingBuffer:true} : opts)
        }""")
    page.goto(url + "?review=" + ("base&pool" if view == "pool" else view) + "#time=0")
    neighbor = "transition" if view in ("upper", "stairs") else "corridor"
    page.wait_for_selector(f"body[data-ready=true][data-shaft=art][data-{neighbor}=art]", state="attached")
    for index, t in enumerate(times + (0,)):
        data = page.evaluate("""async t => {
            if (location.hash !== '#time='+t) {
              await new Promise(resolve => {
                addEventListener('hashchange',resolve,{once:true})
                location.hash='time='+t
              })
            }
            await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
            return document.querySelector('#view').toDataURL().split(',')[1]
        }""", t)
        file = out / f"web-{view}-{t}.png"
        raw = base64.b64decode(data)
        if index == len(times):
            assert raw == file.read_bytes(), f"{view}: returning to zero did not reproduce the frame"
        file.write_bytes(raw)
    page.close()


def pixels(file):
    return np.asarray(Image.open(file).convert("RGB"), dtype=np.float32)


def compare(view):
    zone = "corridor" if view in views[:3] else "shaft"
    ref = root / "artifacts/phase-09/unity" / zone
    zero = pixels(out / f"web-{view}-0.png")
    baseline = ref / f"unity-{view}-0.png"
    if baseline.exists():
        original = pixels(baseline)
    rows = []
    for t in times[1:]:
        frame = pixels(out / f"web-{view}-{t}.png")
        change = frame-zero
        delta = np.abs(change)
        row = dict(t=t, changed=int((delta.max(axis=2)>12).sum()), mean=round(float(delta.mean()), 4))
        if view == "pool":
            row["water"] = round(float(delta[322:337,580:760].mean()), 3)
            assert not delta[390:405,400:600].any()
        if baseline.exists():
            reference = pixels(ref / f"unity-{view}-{t}.png")
            target = reference-original
            row["mae"] = round(float(np.abs(frame-reference).mean()), 2)
            row["unity"] = int((np.abs(target).max(axis=2)>12).sum())
            # Signed temporal changes discriminate opposite scrolling directions.
            denom = np.sqrt((target**2).sum() * (change**2).sum())
            if denom:
                row["similarity"] = round(float((target*change).sum()/denom), 3)
        rows.append(row)
    return rows


def coverage(browser):
    # A separate ungraded ID pass measures visible pool fragments even
    # behind translucent glass. Keep all non-pool depth and discard tests.
    page = browser.new_page(viewport={"width":1280,"height":720})
    page.route("**/*", provide)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda e: errors.append(e.text) if e.type == "error" else None)
    page.add_init_script("""
        const proto = WebGL2RenderingContext.prototype
        const source = proto.shaderSource
        proto.shaderSource = function(shader, text) {
          source.call(this,shader,text.replace(
            'gl_FragColor = vec4(rgb, blend ? albedo.a : 1.);',
            'gl_FragColor = vec4(poolWater ? 1. : 0., gain==0. ? 1. : 0., glass ? 1. : 0., poolWater ? 1. : (blend ? albedo.a : 1.));'))
        }
        const get = HTMLCanvasElement.prototype.getContext
        HTMLCanvasElement.prototype.getContext = function(type, opts) {
            return get.call(this, type, type === 'webgl2' ? {...opts,preserveDrawingBuffer:true} : opts)
        }
    """)
    page.goto(url+"?review=base&pool&lite#time=0")
    page.wait_for_selector("body[data-ready=true][data-shaft=art][data-corridor=art]", state="attached")
    data = page.evaluate("""async () => {
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
        return document.querySelector('#view').toDataURL().split(',')[1]
    }""")
    file = out / "pool-mask.png"
    file.write_bytes(base64.b64decode(data))
    r, g, b = pixels(file).transpose(2,0,1)
    counts = dict(pool=int((r>10).sum()), matte=int((g>10).sum()), glass=int((b>10).sum()), total=r.size)
    print("Visible surface pixels in lite pool view", counts)
    assert all(counts.values())
    (out / "coverage.json").write_text(json.dumps(counts, indent=2), encoding="utf8")
    page.close()


with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome", headless=True)
    results = {}
    for v in views:
        capture(browser, v)
        results[v] = compare(v)
        print(v, results[v], flush=True)
    coverage(browser)
    browser.close()
assert not errors, errors
(out / "comparison.json").write_text(json.dumps(results, indent=2), encoding="utf8")
for view, rows in results.items():
    for row in rows:
        if view == "wall":
            assert row["mean"] == 0 and row.get("unity", 0) == 0
        else:
            assert row["changed"] > 50, (view, row)
        if "mae" in row:
            assert row["mae"] < 22, (view, row)
            if view != "wall":
                assert row["similarity"] > (.8 if view in ("entrance", "return", "upper") else .2), (view, row)
        if view == "pool":
            assert row["water"] > .2
references = sum("mae" in r for rows in results.values() for r in rows)
assert references in (0, len(views)*(len(times)-1)), "Incomplete Unity motion references"
if not references:
    print("Unity reference unavailable. Only web motion checked.")
