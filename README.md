# BTW 地堡漫游

> **封存状态**：本项目已完成第十一阶段全量闭环验收并进入封存状态（仅限本地评审，未对外发布）。  
> 后续复查或复用经验请先阅读：**[封存清单与快照](docs/archive/archive-manifest.md)** · **[工程经验沉淀手册](docs/archive/lessons-learned.md)** · **[文档总导航](docs/README.md)**

基于 Three.js、TypeScript 与 Vite 的第一人称场景。仅保留五个起点，按顺序为 **01 过渡走道、02 竖井上层、03 竖井底层、04 走廊 2、05 设备间**。自动巡游沿主路到走廊尽头暂停，再次点「继续巡游」可原路返回。设备间是自由探索支路。

## 项目结构树

```text
btw-web/
├── AGENTS.md / README.md / index.html / package.json / package-lock.json / requirements-dev.txt
├── tsconfig.json / vite.config.ts / .env.example / .gitignore / .gitattributes
├── public/assets/                 # 6 份已登记的浏览器资产（3 份结构 GLB + 3 份分区视觉包）
├── src/
│   ├── main.ts                    # 启动、输入、模式切换与主渲染循环
│   ├── world/                     # assembly.ts（分区标识）, route.ts（主路与五站坐标）
│   ├── scenes/
│   │   ├── steps.ts               # Blender 提取的 118 级踏步数据
│   │   └── views/                 # 固定评审机位配置（transition.json / shaft.json / corridor.json）
│   ├── player/                    # look.ts（防狂转转向）, motion.ts（惯性）, walk.ts（BVH 碰撞）
│   ├── materials/                 # blockout.ts, corridor.ts, surfaces.ts, shadows.ts, reflections.ts
│   ├── runtime/                   # adaptive.ts, audio.ts, batches.ts, dust.ts, optics.ts, streaming.ts, visibility.ts
│   └── ui/                        # interface.ts, navigation.ts, style.css, hud.css, grain.svg
├── tools/
│   ├── source.mjs                 # npm run assets:audit / assets:build 入口
│   ├── check.mjs                  # 资源校验、SHA-256 与仓库路径检查门禁
│   ├── probe.mjs                  # Node 侧 GLB+BVH 射线探针
│   ├── blender/                   # Blender 提取脚本（extract.py, details.py）
│   ├── unity/                     # Unity 隔离导出与审计（unity-review.py, CorridorReview.cs, motion-graph.py, material-audit.py）
│   └── pack/                      # 视觉包打包优化（corridor.py, ripples.py, lighting.py, textures.py, offline-html.mjs）
├── tests/
│   ├── unit/                      # 8 份 Node 单元与场景测试（npm test）
│   └── e2e/                       # 10 份 Playwright 端到端视觉、音频与性能验证脚本
├── docs/
│   ├── README.md                  # 文档总导航与按问题查经验速查表
│   ├── assets.json                # 资产来源、工具链与 SHA-256 清单
│   ├── archive/                   # 封存档案与工程经验手册（archive-manifest.md, lessons-learned.md）
│   ├── architecture/              # 跨软件迁移、界面操控、转向与反射专项架构文档
│   └── phases/                    # 第 01–05、07–11 阶段方案与验收实测记录
└── artifacts/                     # 本地验收截图、报告与参考图（不入库，保留边界见封存清单）
```

## 运行

推荐 Node.js 22.22 和 npm 10。本地资源包含三份结构 GLB 和三份分区视觉包，启动和构建无需 Unity、Blender 或原素材盘。

```sh
npm ci
npm run dev
```

在浏览器打开终端给出的本机地址。在 T3 Code 也可直接点「启动地堡漫游」，使用 5188 端口。不要直接双击 `dist/index.html`。若需脱离服务器直接双击离线浏览，可执行 `npm run build:offline` 生成单文件 `artifacts/archive-bundle/btw-offline.html`（内嵌全部资产，仅限本地评审，不入 Git）。桌面浏览器需支持 WebGL 2。切站时先保证结构和碰撞可用，精修画面异步加载。地址末尾加 `?white` 可看白模。

- 右上角可选自动画质、高画质（`?quality=high`）或低显存（`?lite`）。手动切换会刷新页面并回到起点。自动档遇到持续慢帧会关闭屏幕后期和浮尘，将像素比上限调到 1。低显存档还会把纹理宽高各减半。
- 右上角声音开关或 V 键可静音，浏览器允许时记住偏好。开始探索或巡游后才启动声音，暂停、打开导览和失焦会停声。系统开启减少动态效果时，环境动画静止，按键控制直接生效。
- 选择起点后点击「自由探索」。WASD 行走，鼠标转向，Shift 加速。按 L 在鼠标锁定与左键拖动之间切换。连续异常位移会自动退出锁定，保持原地视角，可继续按住左键转向。
- 漫游时按 M 打开设施导览，再按 M 原地继续。点选站点会更换起点。按 H 显示或隐藏整个 HUD，按 T 在探索和巡游间切换。离开主路后切到巡游会回到附近的主路位置。详见[拼贴界面与操作](docs/architecture/roaming-ui.md)。
- R 返回所选起点，Esc 暂停。点击「自动巡游」沿主路行进，空格折返，按住左 Shift 加速。抵达端点时暂停，再次巡游可返回。从侧室或偏离主路的位置点「回主路巡游」会切换到主路上邻近的位置。
- 走道地面标线引向竖井上平台。沿电梯右侧转向下行楼梯。螺旋段沿原踏步和栏杆下行。进入走廊 2 后，左侧带标牌的门通往设备间。右侧门与尽头门关闭。

## 验证

```sh
npm run check
npm run build
python tests/e2e/browser.py
python tests/e2e/streaming.py
python tests/e2e/corridor.py
python tests/e2e/immersion.py
python tests/e2e/look.py
python tests/e2e/reflections.py
python tests/e2e/lighting.py
python tests/e2e/materials.py
python tests/e2e/startup.py
python tests/e2e/performance.py
python tests/e2e/performance.py --high
python tests/e2e/performance.py --lite
```

浏览器测试需 Python、桌面 Chrome 及 [requirements-dev.txt](requirements-dev.txt)（`pip install -r requirements-dev.txt` 安装 Playwright、Pillow、NumPy；仅离线重打包资产另需 OpenCV 与 SciPy）。脚本在内存中映射生产文件，截图与报告写入 `artifacts/phase-11/`。独立光照开关图在 `lighting/`。五站反射开关图在 `reflection/`，固定时刻动效图在 `motion/`。浏览器交互采用软件渲染，1080p 性能测试使用 Chrome 默认设备。固定机位对照优先读取重新采集的 Unity 截图，其次读取本地保留的八张参考图。缺少全部参考图时只检查网页、动态效果与故障回退。

## 资料与重建

- **封存与经验**：[封存清单与快照](docs/archive/archive-manifest.md) 汇总终版实测指标、6 份资产清单、`artifacts/` 保留策略、单文件离线 HTML（`npm run build:offline`）与本地冷备归档包（`artifacts/archive-bundle/`，不入 Git）及限制；[工程经验沉淀手册](docs/archive/lessons-learned.md) 记录跨软件坐标、二进制包/`GL_RG8` 显存优化、Unity 光照/APV 还原、流式零尖峰、Pointer Lock 防护、自动化测试体系及可直拷复用模块表；完整目录见[文档总导航](docs/README.md)。
- **近期阶段**：[第十一阶段](docs/phases/phase-11.md)（纹理显存与零尖峰精修）、[第十阶段](docs/phases/phase-10.md)（Unity 光照还原）、[第九阶段](docs/phases/phase-09.md)（材质、流光与水面；可用 `?review=upper#time=3`、`?review=entrance#time=5` 或 `?review=base&pool#time=1` 静态查验）、[第八阶段](docs/phases/phase-08.md)（沉浸与分档）、[第七阶段](docs/phases/phase-07.md)（五站漫游基线）。
- **基础与专项**：[迁移方案](docs/architecture/migration.md)、[项目约定](AGENTS.md)、[鼠标与反射修复](docs/architecture/look-and-reflections.md)、[拼贴界面与操作](docs/architecture/roaming-ui.md)、[第一至五阶段记录](docs/README.md#阶段记录-docsphases) 与 [资源清单](docs/assets.json)。

重建结构时按 `.env.example` 配置本地 `.env.local`，填入 Unity 工程目录、Pt_edit 根目录和 Blender 可执行文件。执行 `npm run assets:audit`，再执行 `npm run assets:build`。核对三份 GLB、踏步坐标与来源差异后登记 SHA-256，重新执行验收。已在 Blender 5.3.1 上验证。

## 资源范围

三份结构 GLB 与三份压缩视觉包供本地评审。标牌和白模材质由前端代码生成。Unity、Blender 和 Substance 源工程、原始贴图及本机路径均未上传。

如需复用或再分发模型，请先联系项目作者确认授权。
