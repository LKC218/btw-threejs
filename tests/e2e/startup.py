"""Cold browser, immediate input, first 8 metres. Include the first rAF gap."""
import argparse
import json
from pathlib import Path
from statistics import median
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("--runs", type=int, default=3)
args = parser.parse_args()
if args.runs < 1:
    parser.error("Provide at least one run")
root = Path(__file__).resolve().parents[2]
out = root / "artifacts/phase-11"
out.mkdir(exist_ok=True, parents=True)
build = root / "dist"
results = []


def provide(route):
    name = urlsplit(route.request.url).path.removeprefix("/btw/") or "index.html"
    f = (build / name).resolve()
    if f.is_relative_to(build) and f.is_file():
        route.fulfill(path=f)
    else:
        route.abort()


script = """
window.tasks=[]
new PerformanceObserver(list=>tasks.push(...list.getEntries().map(e=>[e.startTime,e.duration])))
  .observe({type:'longtask'})
document.addEventListener('DOMContentLoaded',()=>{
  const canvas=document.querySelector('#view')
  new MutationObserver((_,observer)=>{
    if(!document.body.dataset.ready) return
    observer.disconnect()
    const ready=performance.now(), rows=[]
    document.querySelector('#tour').click()
    const inputMs=performance.now()-ready
    window.dispatchEvent(new KeyboardEvent('keydown',{code:'ShiftLeft'}))
    function tick() {
      const t=performance.now()
      rows.push([t,+canvas.dataset.station])
      if (+canvas.dataset.station < 8) requestAnimationFrame(tick)
      else window.result={ready,inputMs,rows,tasks:tasks.filter(([t,d])=>t+d>ready)}
    }
    requestAnimationFrame(tick)
  }).observe(document.body,{attributes:true,attributeFilter:['data-ready']})
})
"""
with sync_playwright() as p:
    for _ in range(args.runs):
        browser = p.chromium.launch(channel="chrome", headless=True)
        page = browser.new_page(viewport={"width":1920,"height":1080})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda e: errors.append(e.text) if e.type == "error" else None)
        page.route("**/*", provide)
        page.add_init_script(script)
        page.goto("http://localhost/btw/")
        page.wait_for_function("!!window.result")
        data = page.evaluate("result")
        assert not errors, errors
        assert data["rows"][0][1] < 1 and data["rows"][-1][1] >= 8
        browser.close()
        times = [data["ready"]] + [r[0] for r in data["rows"]]
        gaps = [round(b-a,1) for a,b in zip(times,times[1:])]
        data.update(maxMs=max(gaps), over25=sum(x>25 for x in gaps))
        print(round(data["ready"]),data["maxMs"],data["over25"],data["tasks"],flush=True)
        results.append(data)
(out / "startup.json").write_text(json.dumps(results,indent=2),encoding="utf8")
assert median(d["ready"] for d in results) <= 2000, "Cold start budget exceeded"
print("median ready / max gap",median(round(d["ready"]) for d in results),median(d["maxMs"] for d in results))
