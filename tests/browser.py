"""Smoke test the built app under a subpath without starting a server."""
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
out = root / "artifacts"
out.mkdir(exist_ok=True)
prefix = "http://localhost/btw-web/"

def provide(route):
    name = route.request.url.removeprefix(prefix) or 'index.html'
    f = (root / "dist" / name).resolve()
    if f.is_relative_to(root/"dist") and f.is_file():
        route.fulfill(path=f)
    else:
        route.abort()

with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome", headless=True,
        args=["--enable-unsafe-swiftshader","--use-angle=swiftshader"])
    page = browser.new_page(viewport={"width":1280, "height":720})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda e: errors.append(e.text) if e.type=="error" else None)
    page.route("**/*", provide)
    page.goto(prefix)
    page.wait_for_selector('body[data-ready=true]', state='attached',timeout=18000)
    for i,button in enumerate(page.locator("nav button").all()):
        button.click()
        page.wait_for_timeout(250)
        page.screenshot(path=out / f"station-{i}.png")
    page.locator("nav button").first.click()
    page.locator("#go").click()
    page.keyboard.down("w")
    page.wait_for_function("Number(document.querySelector('canvas').dataset.station)>0.3")
    page.keyboard.up("w")
    page.keyboard.press("r")
    page.wait_for_function("Number(document.querySelector('canvas').dataset.station)===0")
    page.keyboard.press("Escape")
    page.locator("#tour").click()
    page.wait_for_function("Number(document.querySelector('canvas').dataset.station)>0.6")
    page.keyboard.press("Space")
    page.wait_for_selector("main:visible")
    page.set_viewport_size({"width":390,"height":810})
    page.screenshot(path=out/"narrow.png")
    print("Browser errors",errors)
    assert not errors
    browser.close()
