"""Measure a production build via Playwright's in-memory routing. No dev server."""
import argparse
import base64
import json
import math
from pathlib import Path
from statistics import mean
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
url = "http://localhost/btw-web/"
parser = argparse.ArgumentParser()
parser.add_argument("--views-only", action="store_true")
group = parser.add_mutually_exclusive_group()
group.add_argument("--lite", action="store_true")
group.add_argument("--high", action="store_true")
args = parser.parse_args()
build = root / "dist"
dest = root / "artifacts/phase-11" / ("lite" if args.lite else "high" if args.high else "normal")
dest.mkdir(parents=True, exist_ok=True)
sizes = {}
requests = []


def provide(route):
    name = route.request.url.split("?")[0].removeprefix(url) or "index.html"
    f = (build / name).resolve()
    if f.is_relative_to(build) and f.is_file():
        sizes[name] = f.stat().st_size
        requests.append((name, sizes[name]))
        route.fulfill(path=f)
    else:
        route.abort()


# Count actual GL submissions, including instanced markers and both sides of glass.
# Capture the canvas immediately after drawing, before Chrome discards the buffer.
probe = """
let calls=0, triangles=0
for (const name of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced']) {
  const proto=WebGL2RenderingContext.prototype, original=proto[name]
  proto[name]=function(...a) {
    calls++
    if(a[0]===this.TRIANGLES)
      triangles+=a[name.includes('Elements')?1:2]/3*(name.endsWith('Instanced')?a.at(-1):1)
    return original.apply(this,a)
  }
}
window.framesLog=[]
window.layers=[]
window.initial=[]
const fetchAsset=window.fetch
window.fetch=function(input,...args) {
  const path=new URL(input.url || input, location.href).pathname
  if(!document.body?.dataset.ready) initial.push(path.split('/').at(-1))
  return fetchAsset.call(this,input,...args)
}
new MutationObserver(()=>{
  const {transition,shaft,corridor,textureBytes}=document.body.dataset
  layers.push({station:Number(document.querySelector('#view').dataset.station || 0),
               transition,shaft,corridor,textureBytes:+textureBytes})
}).observe(document,{subtree:true,attributes:true,attributeFilter:['data-texture-bytes']})
const raf=requestAnimationFrame.bind(window)
window.requestAnimationFrame=fn=>raf(t=>{
  calls=triangles=0
  fn(t)
  if (!calls) return
  const canvas=document.getElementById('view')
  if (window.capture) {
    window.picture={calls,triangles,png:canvas.toDataURL().split(',')[1]}
    window.capture=false
  }
  if (window.record) framesLog.push([t,calls,triangles,+canvas.dataset.station])
})
new MutationObserver((_,observer)=>{
  if(document.body?.dataset.ready) {
    window.readyMs=performance.now()
    observer.disconnect()
  }
}).observe(document,{subtree:true,attributes:true,attributeFilter:['data-ready']})
"""


def summary(values):
    a = sorted(values)
    return {str(p): round(a[math.ceil(len(a)*p/100)-1], 2) for p in (50, 95, 100)}


def measure(page):
    page.evaluate("""() => {
        document.querySelector('nav button').click()
        window.framesLog=[]
        document.getElementById('tour').click()
        window.dispatchEvent(new KeyboardEvent('keydown',{code:'ShiftLeft'}))
        window.record=true
    }""")
    page.wait_for_function("framesLog.length>1 && !document.body.classList.contains('active')",
                           timeout=120000)
    rows = page.evaluate("() => {window.record=false; return framesLog}")
    assert rows[0][3] < 1 and rows[-1][3] == 152.57
    intervals = [b[0]-a[0] for a,b in zip(rows,rows[1:])]
    return dict(frames=len(rows), fps=round(1000/mean(intervals), 2),
                intervalMs=summary(intervals), over25ms=sum(dt > 25 for dt in intervals),
                slowFrames=[dict(station=round(rows[i][3], 2), ms=round(dt, 1))
                            for i, dt in enumerate(intervals) if dt > 25][:25],
                calls=summary([r[1] for r in rows]), triangles=summary([r[2] for r in rows]))


def capture(page, i, dx, dy):
    page.evaluate("i => document.querySelectorAll('nav button')[i].click()", i)
    pair = ["transition", "shaft"] if i < 2 else ["shaft", "corridor"]
    for zone in pair:
        page.wait_for_selector(f"body[data-{zone}=art]", state="attached")
    page.evaluate("""([i,dx,dy]) => {
        window.capture=true
        document.querySelectorAll('nav button')[i].click()
        if (dx || dy) {
            const canvas=document.getElementById('view')
            canvas.requestPointerLock=()=>{}
            canvas.setPointerCapture=()=>{}
            document.getElementById('go').click()
            canvas.dispatchEvent(new PointerEvent('pointerdown'))
            canvas.dispatchEvent(new PointerEvent('pointermove',{buttons:1,clientX:dx,clientY:dy}))
            window.dispatchEvent(new KeyboardEvent('keydown',{code:'Escape'}))
        }
    }""", [i, dx, dy])
    page.wait_for_function("!window.capture || document.querySelector('canvas').getContext('webgl2').isContextLost()")
    assert not page.evaluate("window.capture"), (i, dx, dy, "WebGL context lost", errors)
    photo = page.evaluate("window.picture")
    (dest / f"{i}-{dx}-{dy}.png").write_bytes(base64.b64decode(photo.pop("png")))
    return photo


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel="chrome", headless=True)
    page = browser.new_page(viewport={"width": 1920, "height": 1080}, device_scale_factor=1)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda e: errors.append(e.text) if e.type == "error" else None)
    page.add_init_script(probe)
    page.route("**/*", provide)
    page.goto(url + ("?lite" if args.lite else "?quality=high" if args.high else ""))
    page.wait_for_function("window.readyMs>0")
    assert page.locator("body").get_attribute("data-transition") == "art"
    gpu = page.evaluate("""() => {
        const gl=document.querySelector('canvas').getContext('webgl2')
        return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
    }""")
    initial = page.evaluate("initial")
    first = {k: v for k, v in sizes.items() if not k.endswith(".bin") or Path(k).name in initial}
    stats = dict(chrome=browser.version, gpu=gpu, readyMs=round(page.evaluate("readyMs")),
                 bytes=sum(first.values()), initial=first)
    print(stats, flush=True)
    assert stats["bytes"] <= 20 * 1024**2
    if not args.views_only:
        # Measure the first traversal before any station previews warm up the GPU.
        stats["tour"] = measure(page)
        print(stats["tour"], flush=True)
        page.evaluate("window.dispatchEvent(new KeyboardEvent('keyup',{code:'ShiftLeft'}))")
        stats["tour"]["layers"] = page.evaluate("layers")
        stats["tour"]["bytes"] = sum(size for _, size in requests)
        stats["tour"]["backgroundBytes"] = stats["tour"]["bytes"] - stats["bytes"]
        print("Streaming", stats["tour"]["layers"], stats["tour"]["bytes"], flush=True)
        log = stats["tour"]["layers"]
        assert [k for k in first if k.endswith(".bin")] == ["assets/transition-art.bin"]
        assert any(v["shaft"] == v["transition"] == "art" for v in log)
        assert max(sum(v[k] == "art" for k in ("shaft", "transition", "corridor")) for v in log) <= 2
        assert log[-1]["shaft"] == log[-1]["corridor"] == "art" and log[-1]["transition"] == "white"
        if args.lite:
            assert max(v["textureBytes"] for v in log) < 100 * 1024**2
    stats["effects"] = page.locator("body").get_attribute("data-effects")
    assert stats["effects"] == ("off" if args.lite else "high")
    views = [(i, 0, 0) for i in range(5)] + [(i, 1428, 0) for i in range(5)]
    views += [(1, 650, 510), (2, -520, -540), (4, 685, 280), (3, 230, 0)]
    stats["views"] = [capture(page, *v) for v in views]
    print(stats["views"][:5], flush=True)
    assert not errors, errors
    browser.close()
    (dest / ("views.json" if args.views_only else "performance.json")).write_text(
        json.dumps(stats, indent=2), encoding="utf-8")

    for view in stats["views"][:5]:
        assert view["calls"] <= 150 and view["triangles"] <= 300000, view
    if not args.views_only:
        assert stats["tour"]["fps"] >= (60 if args.lite else 100 if args.high else 120)
        assert stats["tour"]["calls"]["95"] <= 150
        assert stats["tour"]["triangles"]["95"] <= 300000
