<div align="center">

# BTW 地堡漫游

**基于 Three.js · TypeScript · Vite 的第一人称 WebGL 2 地下设施实景漫游**

[![Three.js](https://img.shields.io/badge/Three.js-0.180.0-049ef4?style=flat-square&logo=threedotjs&logoColor=white)](package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6?style=flat-square&logo=typescript&logoColor=white)](package.json)
[![Vite](https://img.shields.io/badge/Vite-7.3-646cff?style=flat-square&logo=vite&logoColor=white)](vite.config.ts)
[![WebGL 2](https://img.shields.io/badge/WebGL-2.0-990000?style=flat-square&logo=webgl&logoColor=white)](src/main.ts)
[![Node](https://img.shields.io/badge/Node-%3E%3D22.13-339933?style=flat-square&logo=node.js&logoColor=white)](package.json)
[![Archive](https://img.shields.io/badge/Status-Phase%2011%20封存终版-2ea043?style=flat-square)](docs/archive/archive-manifest.md)

<p>
  <a href="#快速开始">快速开始</a> ·
  <a href="#五站空间路线">空间路线</a> ·
  <a href="#终版实测指标">实测指标</a> ·
  <a href="#操控与画质说明">操控说明</a> ·
  <a href="#项目结构">项目结构</a> ·
  <a href="#验收与资产重建">验收重建</a> ·
  <a href="#文档导航">文档导航</a>
</p>

</div>

> [!NOTE]
> **封存状态**：本项目已完成第十一阶段全量闭环验收并进入封存状态（仅限本地评审，未对外发布）。  
> 后续复查基线或复用工程经验，请优先查阅 **[封存清单与快照](docs/archive/archive-manifest.md)** · **[工程经验沉淀手册](docs/archive/lessons-learned.md)** · **[文档总导航](docs/README.md)**。

---

## 项目亮点

| 维度 | 核心实现 |
| :--- | :--- |
| **空间与贯通体验** | 完整还原 `47.3 × 37.9 × 37.3 m` 三段式地下掩体，覆盖 `152.57 m` 主路、`28.49 m` 垂直高差、`118` 级螺旋踏步与 **5 个起点站点**，支持自由探索与双向自动巡游。 |
| **Unity 6000 URP 视效还原** | 离线提取 9 张 2048²/1536² 对数 HDR 烘焙光照图、32,934 组 APV 探针辐照度、31 盏混合灯（11 盏关键灯软阴影）、9 张 Unity 反射探针，以及 Shader Graph 流光与井底水面动效。 |
| **紧凑视觉包与显存治理** | 自研 `*-art.bin` 二进制视觉包（22 B/顶点量化）、原生 `GL_RG8` 双通道法线/金属粗糙度打包与跨区 GPU 引用计数缓存，常规峰值纹理显存下降 **39.2%**，低显存压至 **54.52 MiB**。 |
| **冷启动与零尖峰流式加载** | 结构白模与 BVH 碰撞优先就绪，精修视觉包异步分帧上传；后台切区无掉帧尖峰，加载中途强行切站可精确释放 GPU 纹理。 |
| **操控防护与沉浸交互** | 工业拼贴风格 HUD、Pointer Lock 异常跳变自动降级左键拖动、纯 Web Audio 零资产空间声场，支持三档画质切换与系统「减少动态效果」无障碍适配。 |

---

## 终版实测指标

以下数据均来自 **第十一阶段闭环终版实测**（环境：Windows · Chrome 158 · AMD Radeon RX 7900 XTX · D3D11 · Playwright 内存路由；详见 [第十一阶段记录](docs/phases/phase-11.md) 与 [封存清单](docs/archive/archive-manifest.md)）：

| 实测指标 | 第十一阶段实测 | 对比与说明 |
| :--- | :---: | :--- |
| **1080p 全程巡游平均 FPS** | **164.09 / 163.25 / 163.25** | 自动 / 高画质 / 低显存三档；P95 帧耗时稳定 `6.2 ms` |
| **常规 / 高画质峰值纹理显存** | **234.06 MiB** | `shaft + corridor` 共驻；较第十阶段 `384.75 MiB` 下降 `39.2%` |
| **低显存档峰值纹理显存** | **54.52 MiB** | 常规档 `0.2329×`；较第十阶段 `92.19 MiB` 下降 `40.9%` |
| **Unity 8 机位等权平均 RGB MAE** | **11.43** | `1280 × 720` / `72° FOV`；全部 8 机位过线，35 帧动效全通过 |
| **冷启动可操作耗时中位数** | **1.284 s** | 闭环原轮三轮中位数（目录重整复测 `1.435 s`） |
| **首载体积 / 完整巡游累计加载** | **12.20 MiB / 25.54 MiB** | Vite 生产入口 `index.js` `64.58 kB`，0 构建警告 |
| **自动化验证与资源完整性** | **35/35 通过** | `npm run check`（TS + 单元/场景回归 + 6 份资产 SHA-256 校验） |

---

## 五站空间路线

仅保留五个起点，按主路顺序贯通上下两层；自动巡游抵达走廊尽头暂停，再次点击「继续巡游」可原路折返；设备间为自由探索支路。

```mermaid
flowchart LR
    S1["01 过渡走道 (+12.59 m)"] --> S2["02 竖井上层 (+12.59 m)"]
    S2 -->|"118 级螺旋踏步 (−28.49 m)"| S3["03 竖井底层 (−15.90 m)"]
    S3 --> S4["04 走廊 2 (−15.90 m)"]
    S4 -.->|"左侧标牌门 · 自由探索支路"| S5["05 设备间 (−15.89 m)"]
    S4 -->|"右侧门 / 尽头门"| X["封闭边界"]
```

| 站号 | 站点名称 | 标高 | 通行说明 |
| :---: | :--- | :---: | :--- |
| **01** | 过渡走道 | `+12.59 m` | 地面标线引向竖井上层平台 |
| **02** | 竖井上层 | `+12.59 m` | 绕过电梯右侧转向下行螺旋楼梯 |
| **03** | 竖井底层 | `−15.90 m` | 沿 118 级原踏步与栏杆平滑下至井底 |
| **04** | 走廊 2 | `−15.90 m` | 自动巡游终点；右侧门与尽头门保持关闭 |
| **05** | 设备间 | `−15.89 m` | 走廊 2 左侧标牌门进入，自由探索支路；切回巡游时自动回到邻近主路 |

---

## 快速开始

> **运行前提**：推荐 **Node.js 22.22**（`>= 22.13.0`）与 **npm 10**，桌面浏览器需支持 **WebGL 2**。  
> 仓库已内含 3 份结构 GLB 与 3 份分区视觉包，日常启动与构建**无需 Unity、Blender 或原始素材盘**。

### 1. 本地开发服务器启动

```sh
npm ci
npm run dev
```

在浏览器打开终端输出的地址即可体验（在 **T3 Code** 中也可直接点击「启动地堡漫游」，默认使用 `5188` 端口）。切站时优先保证白模结构与碰撞可用，精修视觉包在后台异步无感替换。

### 2. 单文件离线 HTML 浏览（无需服务器）

```sh
npm run build:offline
```

执行后生成 `artifacts/archive-bundle/btw-offline.html`（内嵌 CSS、JS IIFE 与全部 6 份资产，仅限本地评审，不入 Git），可直接用桌面 Chrome / Edge 双击打开。

> [!WARNING]
> 请**不要直接双击 `dist/index.html`**（受浏览器 `file://` 同源限制无法加载拆分资源）；需要双击离线浏览请使用上方 `npm run build:offline` 产物。

### 3. URL 调试与审查参数

| URL 参数 | 用途 |
| :--- | :--- |
| `?white` | 仅渲染白模结构，隐藏精修视觉包 |
| `?quality=high` | 强制高画质模式（高各向异性过滤、完整后期与阴影） |
| `?lite` | 低显存模式（纹理宽高减半、关闭关键灯阴影与屏幕后期） |
| `?review=upper#time=3` | 冻结时间轴在指定秒数并锁定固定机位（亦可用 `entrance#time=5`、`base&pool#time=1`） |

---

## 操控与画质说明

选择起点后点击「**自由探索**」或「**自动巡游**」进入场景，详见 [拼贴界面与操作](docs/architecture/roaming-ui.md)。

| 按键 / 入口 | 功能说明 |
| :--- | :--- |
| <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> / 鼠标 / <kbd>Shift</kbd> | 自由行走、视角转向与加速奔跑 |
| <kbd>L</kbd> | 在「鼠标锁定」与「按住左键拖动转向」之间切换；连续异常位移时自动退出锁定并保持原视角 |
| <kbd>M</kbd> 或右下角导览 | 打开/关闭设施导览（再按 <kbd>M</kbd> 原地继续，点选站点可切换起点） |
| <kbd>T</kbd> 或左下角模式票签 | 在「自由探索」与「自动巡游」间切换；位于侧室或偏离主路时自动回到邻近主路位置 |
| <kbd>Space</kbd> / <kbd>Shift</kbd>（巡游中） | 反转自动巡游行进方向 / 按住左 Shift 加速巡游；抵达端点暂停后可再次巡游折返 |
| <kbd>V</kbd> 或右上角声音开关 | 静音/恢复空间音效（探索或巡游启动后发声，暂停、打开导览与页面失焦时自动停声，允许时记住偏好） |
| <kbd>H</kbd> | 显示或隐藏整个 HUD（含中心定位点） |
| <kbd>R</kbd> / <kbd>Esc</kbd> | 返回当前所选起点 / 暂停并返回菜单 |

- **三档画质切换**：右上角可选 `自动`、`高画质`（`?quality=high`）或 `低显存`（`?lite`），手动切换后会刷新页面并回到起点。自动档在持续慢帧时会自动关闭屏幕后期与浮尘并将像素比上限降至 `1`。
- **减少动态效果**：当操作系统开启 `prefers-reduced-motion` 时，环境动效保持静止，界面过渡关闭，按键控制直接生效。

---

## 项目结构

```text
btw-web/
├── AGENTS.md / README.md / index.html / package.json / package-lock.json / requirements-dev.txt
├── tsconfig.json / vite.config.ts / .env.example / .gitignore / .gitattributes
├── public/assets/                 # 6 份已登记浏览器资产（3 份结构 GLB + 3 份分区视觉包）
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

---

## 验收与资产重建

### 基础门禁与构建

```sh
npm run check   # TypeScript 类型检查 + 35 项单元与场景测试 + 6 份资产 SHA-256 校验
npm run build   # 生产构建（输出至 dist/）
```

<details>
<summary><strong>展开查看全量 Playwright 端到端验收命令（10 套脚本 / 12 项运行）</strong></summary>

运行浏览器端到端测试需 Python、桌面 Chrome 及 [requirements-dev.txt](requirements-dev.txt)（`pip install -r requirements-dev.txt` 安装 Playwright、Pillow、NumPy；离线重打包资产另需 OpenCV 与 SciPy）。

```sh
python tests/e2e/browser.py            # SwiftShader 交互、五站导览、窄屏、终点折返
python tests/e2e/streaming.py          # 延迟/损坏回退、强行中止显存回收、?lite 显存比例
python tests/e2e/corridor.py           # Unity 8 机位 MAE 对照、井底水面动效与动态冻结
python tests/e2e/immersion.py          # Web Audio 合成声场、静音与自适应降档
python tests/e2e/look.py               # Pointer Lock 防狂转与拖动降级回归
python tests/e2e/reflections.py        # 五站独立环境反射开关像素差
python tests/e2e/lighting.py           # 阴影、探针辐照度与反射独立消融对照
python tests/e2e/materials.py          # 7 机位 × 5 时刻（35 帧）动效余弦相似度与零秒复原
python tests/e2e/startup.py            # 三轮冷启动耗时与首段帧间隔
python tests/e2e/performance.py        # 1080p 自动档全程巡游性能
python tests/e2e/performance.py --high # 1080p 高画质档全程巡游性能
python tests/e2e/performance.py --lite # 1080p 低显存档全程巡游性能
```

- 脚本在内存中映射生产文件，截图与报告写入 `artifacts/phase-11/`（独立光照图在 `lighting/`、五站反射图在 `reflection/`、固定时刻动效图在 `motion/`）。
- 交互脚本使用软件渲染（SwiftShader），1080p 性能脚本使用 Chrome 默认图形设备。
- 固定机位对照优先读取重新采集的 Unity 截图，其次读取本地保留的八张参考图；缺少全部参考图时仅检查网页、动态效果与故障回退。

</details>

<details>
<summary><strong>展开查看原始工程资产重建流程（日常运行无需执行）</strong></summary>

1. 复制 [.env.example](.env.example) 为本地 `.env.local`（禁止提交），填入 Unity 工程目录、Pt_edit 根目录及 Blender 可执行路径（已在 **Blender 5.3.1** 上验证）。
2. 执行源审计与提取构建：
   ```sh
   npm run assets:audit
   npm run assets:build
   ```
3. 核对三份结构 GLB、118 级踏步坐标与来源差异后更新 [docs/assets.json](docs/assets.json) 中的 SHA-256，并重新执行全套验收。

</details>

---

## 文档导航

| 类别 | 核心文档 | 说明 |
| :--- | :--- | :--- |
| **封存与经验** | [封存清单与快照](docs/archive/archive-manifest.md) · [工程经验沉淀手册](docs/archive/lessons-learned.md) · [文档总导航](docs/README.md) | 终版指标、6 份资产 SHA-256、`artifacts/` 保留边界、离线归档包与 7 大类工程经验 |
| **近期阶段** | [第十一阶段](docs/phases/phase-11.md) · [第十阶段](docs/phases/phase-10.md) · [第九阶段](docs/phases/phase-09.md) · [第八阶段](docs/phases/phase-08.md) · [第七阶段](docs/phases/phase-07.md) | 显存与零尖峰精修、Unity 光照还原、材质流光水面、沉浸分档与五站基线 |
| **架构与约定** | [迁移方案](docs/architecture/migration.md) · [拼贴界面与操作](docs/architecture/roaming-ui.md) · [鼠标与反射修复](docs/architecture/look-and-reflections.md) · [项目约定](AGENTS.md) | 坐标系与隔离导出规则、HUD 与交互规范、Pointer Lock 防护及仓内工程红线 |
| **历史与清单** | [第一至五阶段记录](docs/README.md#阶段记录-docsphases) · [资源清单](docs/assets.json) | 早期白模测量、门洞碰撞、合批优化及资产来源/授权摘要 |

---

> [!IMPORTANT]
> **资源范围与授权边界**  
> 本仓库内置的三份结构 GLB 与三份压缩视觉包仅用于**本地评审**（`local-review-only; redistribution unverified`）；标牌与白模材质由前端代码生成。原始 Unity、Blender、Substance 工程、原始贴图及本机路径均未上传。如需复用或再分发模型资产，请先联系项目作者确认授权。
