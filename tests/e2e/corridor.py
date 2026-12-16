"""Compare eight Unity cameras."""
import base64
import json
from io import BytesIO
from pathlib import Path
from urllib.parse import urlsplit

from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
out = root / "artifacts/phase-11"
out.mkdir(parents=True, exist_ok=True)
views = [(zone, view) for zone in ("transition", "shaft", "corridor")
         for view in json.loads((root / f"src/scenes/views/{zone}.json").read_text("utf8"))["views"]]
url = "http://localhost/btw-web/"
build = root / "dist"


def provide(route):
    path = urlsplit(route.request.url).path.removeprefix("/btw-web/")
    file = (build / (path or "index.html")).resolve()
    if fail and path == "assets/corridor-art.bin":
        route.fulfill(body=b"corrupt pack")
    elif file.is_relative_to(build) and file.is_file():
        route.fulfill(path=file)
    else:
        route.abort()


def capture(page, zone, view, version):
    name = view["id"]
    page.goto(url + "?review=" + name + ("&white" if version == "white" else ""))
    page.wait_for_selector("body[data-ready=true]", state="attached")
    assert page.locator("body").get_attribute(f"data-{zone}") == version, errors
    if version == "art":
        neighbor = "shaft" if zone != "shaft" else "transition" if view["y"] > 0 else "corridor"
        page.wait_for_selector(f"body[data-{neighbor}=art]", state="attached")
        page.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
    data = page.evaluate("document.querySelector('#view').toDataURL().split(',')[1]")
    file = out / f"{version}-{name}.png"
    file.write_bytes(base64.b64decode(data))
    image = Image.open(file).convert("RGB")
    assert image.size == (1280, 720)
    assert ImageStat.Stat(image.convert("L")).stddev[0] > 8
    return image


def distance(a, b):
    return round(sum(ImageStat.Stat(ImageChops.difference(a, b)).mean) / 3, 2)


def review_page(browser, errors):
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    page.add_init_script("""const get = HTMLCanvasElement.prototype.getContext
        HTMLCanvasElement.prototype.getContext = function(type, opts) {
          return get.call(this, type, type === 'webgl2' ? {...opts,preserveDrawingBuffer:true} : opts)
        }""")
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda e: errors.append(e.text) if e.type == "error" else None)
    page.route("**/*", provide)
    return page


with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome", headless=True)
    errors = []
    fail = False
    results = {}
    for zone, view in views:
        name = view["id"]
        # Close the previous camera's WebGL context before loading another pair.
        page = review_page(browser, errors)
        white = capture(page, zone, view, "white")
        art = capture(page, zone, view, "art")
        page.close()
        assert not errors, errors
        assert distance(white, art) > 10
        folder = root / "artifacts/phase-04" if zone == "corridor" else root / "artifacts/phase-05" / zone
        reference = folder / f"unity-{name}.png"
        if not reference.exists():
            reference = root / "artifacts/phase-07/reference" / f"unity-{name}.png"
        if reference.exists():
            unity = Image.open(reference).convert("RGB")
            results[name] = dict(white=distance(white, unity), art=distance(art, unity),
                                 brightness=[round(ImageStat.Stat(i.convert("L")).mean[0], 1)
                                             for i in (unity, art)])
            baseline = root / "artifacts/phase-10" / f"art-{name}.png"
            if baseline.exists():
                before = Image.open(baseline).convert("RGB")
                results[name].update(previous=distance(before, unity), delta=distance(before, art))
            print(name, results[name], flush=True)
    # From station 03, look down into the glass enclosure. The water moves
    # but the foreground floor and the reduced-motion view must stay fixed.
    page = review_page(browser, errors)
    page.emulate_media(reduced_motion="no-preference")
    page.goto(url + "?review=base")
    page.wait_for_selector("body[data-ready=true][data-shaft=art][data-corridor=art]", state="attached")
    page.evaluate("""() => {
        const canvas = document.querySelector('canvas')
        canvas.requestPointerLock = () => {}
        canvas.setPointerCapture = () => {}
        document.getElementById('go').click()
        canvas.dispatchEvent(new PointerEvent('pointerdown'))
        canvas.dispatchEvent(new PointerEvent('pointermove', {buttons:1,clientX:540, clientY:160}))
    }""")
    for reduced in (False, True):
        if reduced:
            page.emulate_media(reduced_motion="reduce")
        frames = []
        for i in range(2):
            page.wait_for_timeout(600)
            data = page.evaluate("document.querySelector('canvas').toDataURL().split(',')[1]")
            raw = base64.b64decode(data)
            if not reduced:
                (out / f"pool-{i}.png").write_bytes(raw)
            frames.append(Image.open(BytesIO(raw)).convert("RGB"))
        delta = ImageChops.difference(*frames)
        if reduced:
            assert not delta.getbbox(), "Moving image under reduced motion"
        else:
            assert not delta.crop((400, 390, 600, 405)).getbbox(), "Camera drift"
            assert ImageStat.Stat(delta.crop((580, 322, 760, 337))).mean[1] > .2, "Static pool"
    page.close()
    fail = True
    page = review_page(browser, errors)
    page.goto(url + "?review=entrance")
    page.wait_for_selector("body[data-ready=true][data-corridor=white]", state="attached")
    page.locator("nav button").nth(3).click()
    page.locator("#go").click()
    page.keyboard.down("w")
    page.wait_for_function("p => document.querySelector('canvas').dataset.position !== p",
                           arg=page.locator("canvas").get_attribute("data-position"))
    assert not errors, errors
    browser.close()
    (out / "comparison.json").write_text(json.dumps(results, indent=2), encoding="utf8")
    if not results:
        print("No local Unity captures. Tested web views and fallback only.")
    elif len(results) != len(views):
        raise AssertionError("Incomplete Unity capture set")
    for result in results.values():
        assert result["art"] < min(22, result["white"] * .25), result
        assert abs(result["brightness"][0] - result["brightness"][1]) < 10, result
