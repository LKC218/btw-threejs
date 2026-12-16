"""Check audio output, listener, user settings and slow-frame fallback in production."""
import json
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
build = root / "dist"
out = root / "artifacts/phase-11"
out.mkdir(exist_ok=True, parents=True)
url = "http://localhost/btw-web/"


def provide(route):
    name = urlsplit(route.request.url).path.removeprefix("/btw-web/") or "index.html"
    f = (build / name).resolve()
    if f.is_relative_to(build) and f.is_file():
        route.fulfill(path=f)
    else:
        route.abort()


probe = """
const connect = AudioNode.prototype.connect
window.notes = []
AudioNode.prototype.connect = function(dest,...args) {
  if (dest instanceof AudioDestinationNode){
    window.ctx=this.context
    window.meter=ctx.createAnalyser()
    connect.call(this,meter)
  }
  return connect.call(this,dest,...args)
}
const start=OscillatorNode.prototype.start
OscillatorNode.prototype.start=function(...args) {
  notes.push(this.frequency.value)
  return start.apply(this,args)
}
window.peak=()=>{
  const a=new Float32Array(meter.fftSize)
  meter.getFloatTimeDomainData(a)
  return Math.max(...a.map(Math.abs))
}
const raf=requestAnimationFrame.bind(window)
let clock
window.requestAnimationFrame=f=>raf(t=>{
  if(window.slow){
    if(!clock || clock[0]!==t) clock=[t,(clock?.[1]||t)+60]
    f(clock[1])
  } else f(t)
})
"""


with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome", headless=True)
    page = browser.new_page(viewport={"width": 960, "height": 600})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda e: errors.append(e.text) if e.type == "error" else None)
    page.route("**/*", provide)
    page.add_init_script(probe)
    page.goto(url)
    wait = page.wait_for_function
    wait("document.body.dataset.ready")
    assert page.evaluate("!window.ctx")
    page.locator("#go").click()
    wait("window.ctx && ctx.state==='running' && peak()>.001")
    page.wait_for_timeout(300)
    assert page.evaluate("notes.length") == 2
    # A pinned walker must not generate a loop of step sounds.
    page.keyboard.down("s")
    page.wait_for_function("parseFloat(view.dataset.position)<29.7")
    page.wait_for_timeout(400)
    at_wall = page.evaluate("[view.dataset.position, notes.length]")
    page.wait_for_timeout(350)
    assert page.evaluate("[view.dataset.position, notes.length]") == at_wall
    page.keyboard.up("s")
    page.keyboard.press("r")
    page.wait_for_function("parseFloat(view.dataset.position)===30.6")
    count = page.evaluate("notes.length")
    page.keyboard.down("w")
    wait(f"notes.length>{count}")
    page.keyboard.up("w")
    page.wait_for_timeout(450)
    assert page.evaluate("Math.abs(ctx.listener.positionX.value - parseFloat(view.dataset.position))<.003")
    assert page.evaluate("ctx.listener.forwardX.value>.98")
    stats = page.evaluate("({peak:peak(),notes,rate:ctx.sampleRate})")
    assert 0 < stats["peak"] < 1 and 215 in stats["notes"]
    page.keyboard.press("v")
    wait("ctx.state==='suspended'")
    page.keyboard.press("v")
    wait("ctx.state==='running'")
    page.keyboard.press("m")
    wait("ctx.state==='suspended'")
    page.locator(".diagram button").nth(2).click()
    wait("ctx.state==='running' && notes.includes(870)")
    page.keyboard.press("t")
    wait("notes.includes(682) || notes.includes(728)")
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    wait("ctx.state==='suspended' && !document.body.classList.contains('active')")
    page.locator("#sound").click()
    for quality, effect in [("lite","off"), ("high","high"), ("auto","high")]:
        with page.expect_navigation():
            page.locator("#quality").select_option(quality)
        wait("document.body.dataset.ready")
        assert page.locator("#quality").input_value() == quality
        assert page.locator("#sound").get_attribute("aria-pressed") == "false"
        assert page.locator("body").get_attribute("data-effects") == effect
        page.locator("#tour").click()
        page.evaluate("window.slow=true")
        wait("+view.dataset.station>10")
        assert page.evaluate("!window.ctx")
        if quality == "auto":
            wait("document.body.dataset.effects==='balanced'")
        else:
            assert page.locator("body").get_attribute("data-effects") == effect
        page.keyboard.press("Escape")
    page.evaluate("window.AudioContext=undefined")
    page.locator("#sound").click()
    page.locator("#tour").click()
    wait("sound.disabled && +view.dataset.station>12")
    assert not errors, errors
    browser.close()
    (out / "audio.json").write_text(json.dumps(stats, indent=2), encoding="utf8")
    print("Audio, motion and quality OK", stats)

