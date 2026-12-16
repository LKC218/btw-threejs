"""Build a local, disposable editor project. Never open the source in Unity."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys


root = Path(__file__).resolve().parents[2]
for line in (root / ".env.local").read_text(encoding="utf8").splitlines():
    key, _, value = line.partition("=")
    if key.strip().startswith("BTW_"):
        os.environ.setdefault(key.strip(), value.strip().strip('"'))
source = Path(os.environ["BTW_UNITY"]).resolve()
editor = Path(os.environ["BTW_UNITY_EDITOR"]).resolve(strict=True)
motion = "--motion" in sys.argv
lighting = "--lighting" in sys.argv
out = root / ("artifacts/phase-10" if lighting else "artifacts/phase-09" if motion else "artifacts/phase-04")
project = out / "review"
zone = next((v for v in ("transition", "shaft") if "--" + v in sys.argv), "corridor")
if lighting or motion:
    out = out / "unity" / zone
    out.mkdir(parents=True, exist_ok=True)
elif zone != "corridor":
    out = root / "artifacts/phase-05" / zone
    out.mkdir(parents=True, exist_ok=True)
if project.resolve().is_relative_to(source) or source.is_relative_to(project.resolve()):
    raise RuntimeError("Review project must be independent of the source")
if "--init" in sys.argv:
    project.mkdir(parents=True, exist_ok=False)
    for name in ["ProjectSettings", "Assets/Arts", "Assets/Settings", "Assets/Scenes",
                 "Assets/Plugins/Beautify"]:
        shutil.copytree(source / name, project / name, ignore=shutil.ignore_patterns("Demo", "Demo.meta"))
        meta = source / (name + ".meta")
        if meta.exists():
            shutil.copy2(meta, project / (name + ".meta"))
    if motion:
        # Include the water graph's subgraphs and ripple texture, without the sample scenes.
        for item in (source / "Assets/Samples/Shader Graph").rglob("*"):
            if not item.is_file() or not (item.suffix in (".shadersubgraph", ".hlsl") or item.name=="puddle_norm.png"):
                continue
            dest = project / item.relative_to(source)
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(item,dest)
            shutil.copyfile(str(item)+".meta",str(dest)+".meta")
        subprocess.run([sys.executable, root / "tools/unity/motion-graph.py"], check=True)
    (project / "Packages").mkdir()
    packages = json.loads((source / "Packages/manifest.json").read_text(encoding="utf8"))
    builtin = editor.parent / "Data/Resources/PackageManager/BuiltInPackages"
    deps = {}
    for key in packages["dependencies"]:
        if key.startswith("com.unity.modules.") or key in ("com.unity.ugui", "com.unity.render-pipelines.universal"):
            info = builtin / key / "package.json"
            if info.exists():
                deps[key] = json.loads(info.read_text(encoding="utf8"))["version"]
    (project / "Packages/manifest.json").write_text(json.dumps({"dependencies": deps}), encoding="utf8")
    (project / "Assets/Editor").mkdir()
else:
    data = json.loads((root / f"src/scenes/views/{zone}.json").read_text("utf8"))
    if motion and zone == "shaft":
        data["views"].append(dict(data["views"][-1], id="pool", yaw=1.65287, pitch=-.412))
    (out / "views.json").write_text(json.dumps(data), encoding="utf8")
    shutil.copyfile(root / "tools/unity/CorridorReview.cs", project / "Assets/Editor/CorridorReview.cs")
args = [editor, "-batchmode", "-quit", "-projectPath", project, "-logFile", out / "editor.log"]
if "--init" not in sys.argv:
    args += ["-executeMethod", "CorridorReview.Export", "-reviewDir", out]
    if motion:
        args.append("-motionReview")
    if lighting:
        args.append("-lightingReview")
subprocess.run(args, check=True)
