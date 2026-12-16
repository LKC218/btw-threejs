"""Use the actual listener direction to check pointer lock, fallback and cancellation."""
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

build = Path(__file__).resolve().parents[2] / "dist"
url = "http://localhost/btw-web/"


def provide(route):
    name = urlsplit(route.request.url).path.removeprefix("/btw-web/") or "index.html"
    file = (build / name).resolve()
    if file.is_relative_to(build) and file.is_file():
        route.fulfill(path=file)
    else:
        route.abort()


with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome", headless=True)
    page = browser.new_page(viewport={"width": 1200, "height": 640}, reduced_motion="reduce")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda e: errors.append(e.text) if e.type == "error" else None)
    page.route("**/*", provide)
    page.add_init_script("""
      window.AudioContext = class extends AudioContext {
        constructor(options){super(options);window.ear=this.listener}
      }
      window.facing=()=>[ear.forwardX.value,ear.forwardY.value,ear.forwardZ.value]
      window.move=(x,y,n=1)=>{
        for(let i=0;i<n;i++) document.dispatchEvent(new MouseEvent('mousemove',
          {movementX:x,movementY:y}))
      }
    """)
    page.goto(url)
    page.click("#go")
    lock = "document.pointerLockElement===view && hud.classList.contains('locked')"
    wait = page.wait_for_function
    wait(lock, timeout=5000)
    wait("window.ear && ear.forwardX.value>.99")
    page.wait_for_timeout(180)
    start = page.evaluate("facing()")
    page.evaluate("move(1920,-1080)")
    page.wait_for_timeout(90)
    assert page.evaluate("facing()") == start
    page.evaluate("move(12,-7)")
    wait("ear.forwardZ.value>0.005 && ear.forwardY.value>-.057")
    turned = page.evaluate("facing()")
    page.wait_for_timeout(250)
    current = page.evaluate("facing()")
    assert current == turned, (turned,current)
    page.evaluate("move(-1000,600,10)")
    page.wait_for_selector("#drag-help:visible", timeout=5000)
    assert page.evaluate("!document.pointerLockElement && document.body.classList.contains('active')")
    current = page.evaluate("facing()")
    assert current == turned, (turned,current)
    page.mouse.move(450, 250)
    page.mouse.down()
    page.mouse.move(350, 330, steps=5)
    wait("ear.forwardZ.value<-.16 && ear.forwardY.value<-.2")
    page.evaluate("view.dispatchEvent(new PointerEvent('pointercancel',{pointerId:1}))")
    saved = page.evaluate("facing()")
    page.mouse.move(650, 320)
    page.mouse.up()
    page.wait_for_timeout(160)
    assert page.evaluate("facing()") == saved
    page.keyboard.press("l")
    wait(lock, timeout=5000)
    page.keyboard.press("l")
    page.wait_for_selector("#drag-help:visible")
    page.keyboard.press("r")
    wait("ear.forwardX.value>.99")
    assert page.evaluate("facing()") == start
    assert not errors, errors
    print("Pointer lock, jump suppression, stop, drag, cancel, L toggle and reset OK", start, turned)
    browser.close()
