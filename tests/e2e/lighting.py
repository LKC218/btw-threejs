"""Compare individual lighting contributions at a fixed time and camera."""
import base64
import json
from pathlib import Path
from urllib.parse import urlsplit

from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
out = root / "artifacts/phase-11/lighting"
out.mkdir(exist_ok=True, parents=True)
build = root / "dist"
url = "http://localhost/btw-web/"


def provide(route):
    name = urlsplit(route.request.url).path.removeprefix("/btw-web/") or "index.html"
    path = (build / name).resolve()
    if path.is_relative_to(build) and path.is_file():
        route.fulfill(path=path)
    else:
        route.abort()


def capture(browser, view, label, change=None):
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda e: errors.append(e.text) if e.type == "error" else None)
    page.route("**/*", provide)
    page.add_init_script("""
        const get = HTMLCanvasElement.prototype.getContext
        HTMLCanvasElement.prototype.getContext = function(type, opts) {
          return get.call(this, type, type === 'webgl2' ? {...opts, preserveDrawingBuffer:true} : opts)
        }
    """)
    if change:
        page.add_init_script("""
            const proto = WebGL2RenderingContext.prototype
            const compile = proto.shaderSource
            const [before, after] = """ + json.dumps(change) + """
            window.replaced = 0
            proto.shaderSource = function(shader, source) {
                if (source.includes(before)) window.replaced++
                compile.call(this, shader, source.replace(before, after))
            }
        """)
    page.goto(url + "?quality=high&review=" + view + "#time=0")
    page.wait_for_selector("body[data-ready=true][data-transition=art][data-shaft=art]", state="attached")
    page.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))")
    file = out / f"{view}-{label}.png"
    frame = page.evaluate("document.querySelector('#view').toDataURL().split(',')[1]")
    file.write_bytes(base64.b64decode(frame))
    assert not errors, errors
    if change:
        assert page.evaluate("window.replaced > 0")
    page.close()
    return Image.open(file).convert("RGB")


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel="chrome", headless=True)
    changes = {
        "shadow": ("litFraction = visibility(i,n,dot(n,l));", "litFraction = 1.;"),
        "irradiance": ("if (atlas < -.5)", "if (false)"),
        "reflection": ("color = bakedSpecular(point,direction,lod,color);", ""),
    }
    result = {}
    for view in ("entry", "upper"):
        full = capture(browser, view, "full")
        for key, change in changes.items():
            off = capture(browser, view, "no-" + key, change)
            diff = ImageChops.difference(full, off)
            changed = sum(diff.convert("L").histogram()[2:])
            mean = round(sum(ImageStat.Stat(diff).mean) / 3, 5)
            result[view + "-" + key] = dict(changed=changed, mean=mean)
            print(view, key, changed, mean, flush=True)
            if key == "shadow":
                assert sum(ImageChops.subtract(off, full).convert("L").histogram()[2:]) > 100
    browser.close()
    (out / "comparison.json").write_text(json.dumps(result, indent=2), encoding="utf8")
    for key in changes:
        assert sum(r["changed"] for name, r in result.items() if name.endswith(key)) > 100, key

