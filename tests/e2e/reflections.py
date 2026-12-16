"""Compare five fixed cameras while changing only probe sampling, without a dev server."""
from pathlib import Path
from urllib.parse import urlsplit
import json
from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
out = root / "artifacts/phase-11/reflection"
out.mkdir(exist_ok=True, parents=True)
url = "http://localhost/btw-web/"
build = root / "dist"


def provide(route):
    name = urlsplit(route.request.url).path.removeprefix("/btw-web/") or "index.html"
    file = (build / name).resolve()
    if file.is_relative_to(build) and file.is_file():
        route.fulfill(path=file)
    else:
        route.abort()


def capture(browser, enabled):
    page = browser.new_page(viewport={"width": 2000, "height": 690}, reduced_motion="reduce")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda e: errors.append(e.text) if e.type == "error" else None)
    page.route("**/*", provide)
    if not enabled:
        # Keep the same material, lights, uniforms, exposure and geometry.
        page.add_init_script("""
            const proto = WebGL2RenderingContext.prototype
            const compile = proto.shaderSource
            proto.shaderSource = function(shader, source) {
                compile.call(this, shader, source.replace("if (reflecting && gain > 0.)", "if (false)"))
            }
        """)
    page.goto(url)
    page.wait_for_function("document.body.dataset.ready")
    page.evaluate("view.requestPointerLock=undefined")
    result = []
    for i in range(5):
        page.locator("nav button").nth(i).click()
        zone = "transition" if i < 2 else "corridor"
        page.wait_for_selector(f"body[data-{zone}=art][data-shaft=art]", state="attached")
        page.click("#go")
        page.wait_for_selector("main", state="hidden")
        if enabled and i == 0:
            page.screenshot(path=out / "entry-hud.png")
        page.keyboard.press("h")
        page.wait_for_selector("#hud", state="hidden")
        label = "on" if enabled else "off"
        file = out / f"station-{i+1}-{label}.png"
        page.screenshot(path=file)
        result.append(Image.open(file).convert("RGB"))
        if i == 0:
            page.mouse.move(900, 300)
            page.mouse.down()
            page.mouse.move(950, 455, steps=8)
            page.mouse.up()
            page.screenshot(path=out / f"floor-{label}.png")
        page.keyboard.press("Escape")
    assert not errors, errors
    page.close()
    return result


with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome", headless=True)
    off = capture(browser, False)
    on = capture(browser, True)
    browser.close()
    stats = []
    for index, (a, b) in enumerate(zip(off, on)):
        diff = ImageChops.difference(a, b)
        delta = sum(ImageStat.Stat(diff).mean)/3
        # Some pixels must be brighter than the no-probe image, not just darker.
        highlights = sum(ImageChops.subtract(b, a).convert("L").histogram()[10:])
        stats.append(dict(station=index+1, mean=round(delta, 3), highlights=highlights))
        print(stats[-1])
        assert delta > .35 and highlights > 1000
    (out / "comparison.json").write_text(json.dumps(stats, indent=2), encoding="utf8")
