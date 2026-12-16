"""Exercise out-of-order responses, corrupt data, retries and resource release."""
from collections import Counter
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
build = root / "dist"
url = "http://localhost/btw-web/"
counts = Counter()
errors = []


def provide(route):
    path = urlsplit(route.request.url).path.removeprefix("/btw-web/") or "index.html"
    f = (build / path).resolve()
    if not f.is_relative_to(build) or not f.is_file():
        route.abort()
        return
    counts[f.name] += 1
    if f.name == "corridor-art.bin" and counts[f.name] == 1:
        data = bytearray(f.read_bytes())
        data[-1] ^= 1
        route.fulfill(body=bytes(data))
    else:
        route.fulfill(path=f)


def wait(selector):
    page.wait_for_selector("body" + selector, state="attached")


def jump(i):
    page.locator("nav button").nth(i).click()


with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome", headless=True)
    page = browser.new_page(viewport={"width": 1024, "height": 576})
    page.route("**/*", provide)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda e: errors.append(e.text) if e.type == "error" else None)
    page.add_init_script("""
        const original = window.fetch
        window.fetch = async function(input, opts) {
          if (String(input).endsWith("shaft-art.bin") && !window.delayed) {
            window.delayed = true
            const response = await original(input)
            await new Promise(resolve => { window.unblock = resolve })
            return response
          }
          return original(input, opts)
        }
        window.live = 0
        const gl = WebGL2RenderingContext.prototype
        // Read the actual uniform sent to each art program. Local probe
        // captures use zero temporarily, then the scene clock must resume.
        const lookup = gl.getUniformLocation, send = gl.uniform1f
        const clocks = new WeakSet()
        window.seconds = []
        gl.getUniformLocation = function(program,name) {
          const slot = lookup.call(this,program,name)
          if (slot && name === "elapsed") clocks.add(slot)
          return slot
        }
        gl.uniform1f = function(slot,value) {
          if (clocks.has(slot)) seconds.push(value)
          return send.call(this,slot,value)
        }
        for (const [key,delta] of [["createTexture",1], ["deleteTexture",-1]]) {
          const fn = gl[key]
          gl[key] = function(...args) { live += delta; return fn.apply(this,args) }
        }
        const decodeBitmap = window.createImageBitmap
        window.decodeCount = 0
        window.createImageBitmap = async function(...args) {
          if (window.holdDecode && ++window.decodeCount === 13) {
            window.holdDecode = false
            window.decodeHeld = true
            await new Promise(resolve => { window.releaseDecode = resolve })
          }
          return decodeBitmap.apply(this, args)
        }
    """)
    page.goto(url + "?white")
    wait("[data-ready=true]")
    jump(3)
    assert not any(k.endswith(".bin") for k in counts)
    page.goto(url)
    wait("[data-ready=true][data-transition=art][data-shaft=loading]")
    page.wait_for_function("!!window.unblock")
    assert counts["corridor-art.bin"] == 0
    jump(1)
    # The shaft is shared by both destinations. Let its late response complete.
    jump(3)
    page.evaluate("window.unblock()")
    wait("[data-shaft=art][data-transition=white][data-corridor=white]")
    assert counts["corridor-art.bin"] == 1
    initial = page.locator("canvas").get_attribute("data-position")
    page.locator("#go").click()
    page.keyboard.down("w")
    page.wait_for_function("p => document.querySelector('canvas').dataset.position !== p", arg=initial)
    page.keyboard.up("w")
    page.keyboard.press("Escape")
    page.wait_for_selector("main:visible")
    jump(4)
    assert counts["corridor-art.bin"] == 1
    jump(0)
    wait("[data-transition=art][data-shaft=art][data-corridor=white]")
    jump(3)
    wait("[data-shaft=art][data-corridor=art][data-transition=white]")
    baseline = page.evaluate("live")
    normal = int(page.locator("body").get_attribute("data-texture-bytes"))
    for _ in range(2):
        jump(0)
        wait("[data-transition=art][data-shaft=art][data-corridor=white]")
        jump(4)
        wait("[data-shaft=art][data-corridor=art][data-transition=white]")
        assert page.evaluate("live") == baseline
    assert counts["corridor-art.bin"] == 4
    page.evaluate("view.requestPointerLock = undefined")
    page.locator("#go").click()
    page.wait_for_function("seconds.at(-1) > .3")
    page.keyboard.press("Escape")
    page.wait_for_selector("main:visible")
    paused = page.evaluate("seconds.at(-1)")
    page.evaluate("seconds.length=0")
    jump(0)
    wait("[data-transition=art][data-shaft=art][data-corridor=white]")
    jump(3)
    wait("[data-shaft=art][data-corridor=art][data-transition=white]")
    page.wait_for_function("t => seconds.at(-1) === t", arg=paused)
    assert page.evaluate("t => seconds.every(v => v===0 || v===t)", paused)
    page.emulate_media(reduced_motion="reduce")
    page.locator("#go").click()
    page.wait_for_timeout(350)
    assert page.evaluate("seconds.at(-1)") == paused
    page.emulate_media(reduced_motion="no-preference")
    page.wait_for_function("t => seconds.at(-1) > t", arg=paused)
    print("Clock across pause, zone reload, reduced motion and resume", paused, page.evaluate("seconds.at(-1)"))
    page.keyboard.press("Escape")
    page.wait_for_selector("main:visible")
    page.evaluate("window.decodeCount = 0; window.decodeHeld = false; window.releaseDecode = null; window.holdDecode = true")
    jump(1)
    page.wait_for_function("!!window.decodeHeld")
    jump(3)
    wait("[data-shaft=art][data-corridor=art][data-transition=white]")
    assert page.evaluate("live") > baseline
    assert int(page.locator("body").get_attribute("data-texture-bytes")) > normal
    page.evaluate("window.releaseDecode()")
    page.wait_for_function("([b, t]) => live === b && Number(document.body.dataset.textureBytes) === t", arg=[baseline, normal])
    print("Mid-upload abort cleanup OK", baseline, normal)
    page.goto(url + "?lite")
    wait("[data-ready=true][data-transition=art][data-shaft=loading]")
    page.wait_for_function("!!window.unblock")
    page.evaluate("window.unblock()")
    wait("[data-transition=art][data-shaft=art]")
    jump(4)
    wait("[data-shaft=art][data-corridor=art][data-transition=white]")
    lite = int(page.locator("body").get_attribute("data-texture-bytes"))
    print("Estimated shaft + corridor texture bytes", normal, lite)
    assert 0 < lite <= normal * .26 and lite < 100 * 1024**2
    assert not errors, errors
    print("Streaming OK", dict(counts), "remaining WebGL textures", baseline)
    browser.close()
