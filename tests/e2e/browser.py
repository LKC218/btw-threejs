"""Smoke test the built app under a subpath without starting a server."""
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
out = root / "artifacts/phase-11"
out.mkdir(exist_ok=True, parents=True)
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
    assert page.locator("body").get_attribute("data-transition") == "art"
    labels = ["过渡走道", "竖井上层", "竖井底层", "走廊 2", "设备间"]
    assert page.locator("nav button").evaluate_all("bs=>bs.map(b=>b.lastChild.textContent)") == labels
    assert page.locator(".diagram button").all_text_contents() == labels
    for i,button in enumerate(page.locator("nav button").all()):
        button.click()
        page.wait_for_function("""i => {
            const button = document.querySelectorAll("nav button")[i]
            const label = button.lastChild.textContent
            return button.getAttribute('aria-pressed') === 'true' &&
                document.querySelector('#location').textContent.includes(label.replace(/上层|底层/, ''))
        }""", arg=i)
        assert page.locator("#serial").inner_text() == f"{i + 1:02}"
        assert page.locator("#counter").inner_text() == f"{i+1:02} / 05"
        zone = ["transition", "shaft", "shaft", "corridor", "corridor"][i]
        page.wait_for_selector(f"body[data-{zone}=art]", state="attached")
        page.screenshot(path=out / f"station-{i}.png", animations="disabled")
    # Start off the tour, move further inside the utility room, reset and rejoin.
    page.locator("nav button").nth(4).click()
    page.wait_for_function("document.querySelector('#location').textContent === '设备间'")
    initial = page.locator('canvas').get_attribute('data-position')
    page.locator("#go").click()
    page.keyboard.down('w')
    page.wait_for_function("parseFloat(document.querySelector('canvas').dataset.position)<59.9")
    page.keyboard.up('w')
    page.keyboard.press('r')
    page.wait_for_function("p => document.querySelector('canvas').dataset.position===p",arg=initial)
    page.keyboard.press("Escape")
    page.get_by_text("回主路巡游").click()
    page.wait_for_function("document.querySelector('#location').textContent === '走廊 2'")
    page.keyboard.press("Escape")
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
    page.wait_for_function("!document.body.classList.contains('active')")
    page.wait_for_selector("main:visible")
    # The station ticket, progress and guide use live state, even under pointer lock.
    page.locator("nav button").nth(3).click()
    page.locator("#go").click()
    page.wait_for_selector("#stamp.show")
    page.wait_for_selector("body[data-corridor=art]", state="attached")
    page.wait_for_selector("main", state="hidden")
    page.screenshot(path=out/"hud-entry.png")
    page.wait_for_selector("#stamp", state="hidden")
    assert page.locator("#num").inner_text() == "04"
    assert page.locator("#route").is_hidden()
    page.screenshot(path=out/"hud-walk.png")
    page.keyboard.press("h")
    assert page.locator("#hud").is_hidden()
    page.keyboard.press("h")
    assert page.locator("#hud").is_visible()
    page.keyboard.press("m")
    page.wait_for_selector("#guide[open]")
    assert page.locator(".diagram button[aria-current=true]").inner_text() == "走廊 2"
    page.screenshot(path=out/"hud-guide.png")
    page.keyboard.press("m")
    page.wait_for_selector("#hud:visible")
    page.keyboard.press("t")
    page.wait_for_selector("#route:visible")
    page.wait_for_function("document.querySelector('#next').textContent.includes('走廊尽头')")
    page.screenshot(path=out/"hud-tour.png")
    page.locator("#reverse").click()
    page.wait_for_function("document.querySelector('#next').textContent.includes('◀')")
    page.locator("#map").click()
    page.wait_for_selector("#guide[open]")
    paused = page.locator("canvas").get_attribute("data-position")
    page.wait_for_timeout(300)
    assert page.locator("canvas").get_attribute("data-position") == paused
    page.locator(".diagram button").nth(4).click()
    page.wait_for_function("document.querySelector('#location').textContent === '设备间'")
    assert page.locator("#modetext").inner_text() == "自由探索"
    page.keyboard.press("Escape")
    page.wait_for_selector("main:visible")
    page.locator("nav button").nth(3).click()
    page.locator("#tour").click()
    page.keyboard.down("Shift")
    try:
        page.wait_for_function("!document.body.classList.contains('active')")
    finally:
        page.keyboard.up("Shift")
        print("Final corridor tour", page.evaluate('''() => ({
            station: document.querySelector('canvas').dataset.station,
            effects: document.body.dataset.effects,
            contextLost: document.querySelector('canvas').getContext('webgl2').isContextLost()
        })'''), errors)
    assert float(page.locator('canvas').get_attribute('data-station')) == 152.57
    page.screenshot(path=out/"terminus.png", animations="disabled")
    page.locator("#tour").click()
    page.wait_for_function("Number(document.querySelector('canvas').dataset.station)<152")
    page.keyboard.press("Escape")
    page.set_viewport_size({"width":390,"height":810})
    page.locator("nav button").first.click()
    page.wait_for_selector("body[data-transition=art]",state="attached")
    assert page.locator("nav button").evaluate_all("bs=>bs.every(b=>b.scrollWidth<=b.clientWidth)")
    page.screenshot(path=out/"narrow.png", animations="disabled")
    page.locator("#tour").click()
    page.wait_for_selector("main", state="hidden")
    page.screenshot(path=out/"hud-narrow.png")
    page.keyboard.press("m")
    page.wait_for_selector("#guide[open]")
    page.screenshot(path=out/"guide-narrow.png")
    page.keyboard.press("Escape")
    page.wait_for_selector("#route:visible")
    print("Browser errors",errors)
    assert not errors
    browser.close()
