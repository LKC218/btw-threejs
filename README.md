<div align="center">

# BTW 地堡漫游

**基于 Three.js · TypeScript · Vite 的 WebGL 2 第一人称地下设施实景漫游**

[![Three.js](https://img.shields.io/badge/Three.js-0.180.0-049ef4?style=flat-square&logo=threedotjs&logoColor=white)](package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6?style=flat-square&logo=typescript&logoColor=white)](package.json)
[![Vite](https://img.shields.io/badge/Vite-7.3-646cff?style=flat-square&logo=vite&logoColor=white)](vite.config.ts)
[![WebGL 2](https://img.shields.io/badge/WebGL-2.0-990000?style=flat-square&logo=webgl&logoColor=white)](src/main.ts)
[![Archive](https://img.shields.io/badge/Phase%2011-封存终版-2ea043?style=flat-square)](docs/archive/archive-manifest.md)

<p>
  <a href="#场景实景展示">场景展示</a> ·
  <a href="#ui-与交互模式">UI 与交互</a> ·
  <a href="#白模与精修对比">渲染对比</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#工程详情与文档">工程文档</a>
</p>

<img src="docs/images/hero-start.jpg" alt="BTW 地堡漫游启动界面与实时 3D 场景" width="100%" />

<sub>工业拼贴启动页 · 实时 3D 场景背景 · 五站快捷切换 · 支持自由探索与双向自动巡游</sub>

</div>

<br />

| ⚡ 1080p 平均帧率 | 🚀 冷启动耗时 | 🧠 峰值纹理显存（常规 / 低显存） | 🎨 Unity 8 机位误差 |
| :---: | :---: | :---: | :---: |
| **164.09 FPS** | **1.284 s** | **234.06 / 54.52 MiB** | **11.43 RGB MAE** |

<sub>实测环境：Windows · Chrome 158 · RX 7900 XTX · Playwright 内存路由；35/35 自动化单元与场景测试通过，详见 [第十一阶段实测](docs/phases/phase-11.md)</sub>

---

## 场景实景展示

全长 `152.57 m` 主路贯通上下两层（垂直高差 `28.49 m`，`118` 级螺旋踏步），共设 **5 个起点站点**：

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/images/scene-transition.jpg" alt="01 过渡走道" width="100%" /><br />
      <strong>01 过渡走道（+12.59 m）</strong><br />
      <sub>预警控制箱、地面导向标线与 2048² 烘焙光影</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/images/scene-shaft-upper.jpg" alt="02 竖井上层" width="100%" /><br />
      <strong>02 竖井上层（+12.59 m）</strong><br />
      <sub>中心玻璃电梯井、紫红流光管道与金属格栅平台</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/images/scene-spiral.jpg" alt="螺旋下行段" width="100%" /><br />
      <strong>螺旋下行段（118 级踏步）</strong><br />
      <sub>沿井壁环绕下行 28.49 m，双 BVH 平滑踏步与栏杆碰撞</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/images/scene-shaft-pool.jpg" alt="03 竖井底层与水面" width="100%" /><br />
      <strong>03 竖井底层（−15.90 m）</strong><br />
      <sub>Shader Graph 流光管道、井底动态水波与走廊入口</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/images/scene-corridor.jpg" alt="04 走廊 2" width="100%" /><br />
      <strong>04 走廊 2（−15.90 m）</strong><br />
      <sub>湿滑金属反射、流光灯带与 11 盏关键灯软阴影</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/images/scene-utility.jpg" alt="05 设备间支路" width="100%" /><br />
      <strong>05 设备间支路（−15.89 m）</strong><br />
      <sub>走廊左侧开放标牌门进入，独立自由探索侧室</sub>
    </td>
  </tr>
</table>

---

## UI 与交互模式

全套界面采用**工业拼贴视觉语言**（纸白、墨黑、荧光绿 / 电光青），无缝叠加在实时 WebGL 画面之上：

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/images/ui-station.jpg" alt="起点选择与画质音效切换" width="100%" /><br />
      <strong>起点预览与设置</strong><br />
      <sub>底部 5 站票签实时切镜头，右上角切换声音与三档画质</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/images/ui-walk.jpg" alt="自由探索 HUD" width="100%" /><br />
      <strong>自由探索 HUD</strong><br />
      <sub>荧光绿步行状态、当前区域票号标高与防狂转转向保护</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/images/ui-tour.jpg" alt="自动巡游 HUD" width="100%" /><br />
      <strong>自动巡游 HUD</strong><br />
      <sub>电光青进度条、下一站提示、Shift 加速与空格一键折返</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/images/ui-guide.jpg" alt="设施导览地图" width="100%" /><br />
      <strong>设施导览（M 键）</strong><br />
      <sub>蓝图网格拓扑，实线主路与虚线设备间支路一键直达</sub>
    </td>
  </tr>
</table>

---

## 白模与精修对比

切站时优先加载白模与 BVH 碰撞保证即时可走，后台分帧无感流式替换为 Unity 烘焙光图、APV 探针与 `GL_RG8` 双通道精修材质：

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/images/compare-white.jpg" alt="白模结构视图" width="100%" /><br />
      <strong>结构白模（<code>?white</code>）</strong><br />
      <sub>轻量结构网格 + 胶囊碰撞 + 引导标线，零等待可通行</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/images/scene-corridor.jpg" alt="精修渲染视图" width="100%" /><br />
      <strong>精修视觉包（第十一阶段终版）</strong><br />
      <sub>2048² 光图 + APV 探针 + 9 张反射探针 + Specular AA</sub>
    </td>
  </tr>
</table>

---

## 快速开始

> 需 **Node.js `>= 22.13`**（推荐 `22.22`）与支持 **WebGL 2** 的桌面浏览器；已内置 6 份资产，**无需 Unity 或 Blender**。

```sh
# 1. 启动本地开发服务器（T3 Code 也可直接点「启动地堡漫游」，端口 5188）
npm ci && npm run dev

# 2. 生成单文件离线 HTML（双击 artifacts/archive-bundle/btw-offline.html 即可离线浏览，勿直接双击 dist/index.html）
npm run build:offline
```

**常用按键**：<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 移动 · <kbd>Shift</kbd> 加速 · <kbd>L</kbd> 鼠标锁定 / 拖动 · <kbd>M</kbd> 设施导览 · <kbd>T</kbd> 切换巡游 · <kbd>Space</kbd> 巡游折返 · <kbd>V</kbd> 声音 · <kbd>H</kbd> 隐藏 HUD · <kbd>R</kbd> 复位 · <kbd>Esc</kbd> 暂停

**调试参数**：`?white`（白模）· `?quality=high`（高画质）· `?lite`（低显存）· `?review=upper#time=3`（固定机位与时钟冻结）

---

## 工程详情与文档

<details>
<summary><strong>展开：五站空间拓扑与第十一阶段完整实测指标</strong></summary>

```mermaid
flowchart LR
    S1["01 过渡走道 (+12.59 m)"] --> S2["02 竖井上层 (+12.59 m)"]
    S2 -->|"118 级螺旋踏步 (−28.49 m)"| S3["03 竖井底层 (−15.90 m)"]
    S3 --> S4["04 走廊 2 (−15.90 m)"]
    S4 -.->|"左侧标牌门 · 自由探索支路"| S5["05 设备间 (−15.89 m)"]
    S4 -->|"右侧门 / 尽头门"| X["封闭边界"]
```

| 实测指标 | 第十一阶段实测 | 对比与说明 |
| :--- | :---: | :--- |
| 1080p 巡游平均 FPS（自动 / 高 / 低显存） | **164.09 / 163.25 / 163.25** | P95 帧耗时稳定 `6.2 ms`，后台切区零尖峰 |
| 常规 / 高画质峰值纹理显存（`shaft+corridor`） | **234.06 MiB** | 较第十阶段 `384.75 MiB` 下降 `39.2%` |
| 低显存档峰值纹理显存（`shaft+corridor`） | **54.52 MiB** | 常规档 `0.2329×`，较第十阶段下降 `40.9%` |
| 首载体积 / 完整巡游累计加载 | **12.20 MiB / 25.54 MiB** | Vite 入口 `index.js` `64.58 kB`，0 构建警告 |
| 三轮冷启动耗时中位数 | **1.284 s** | 闭环原轮中位数（目录重整复测 `1.435 s`） |
| 往返切区残余 WebGL 纹理数 | **288** | 强行中止在途加载亦可精确回落至 `288` |

</details>

<details>
<summary><strong>展开：项目目录结构</strong></summary>

```text
btw-web/
├── AGENTS.md / README.md / index.html / package.json / vite.config.ts / requirements-dev.txt
├── public/assets/                 # 6 份已登记浏览器资产（3 份结构 GLB + 3 份分区视觉包）
├── src/
│   ├── main.ts                    # 启动、输入、模式切换与主渲染循环
│   ├── world/                     # assembly.ts（分区标识）, route.ts（主路与五站坐标）
│   ├── scenes/                    # steps.ts（118 级踏步）, views/（固定评审机位）
│   ├── player/                    # look.ts（防狂转）, motion.ts（惯性）, walk.ts（BVH 碰撞）
│   ├── materials/                 # blockout.ts, corridor.ts, surfaces.ts, shadows.ts, reflections.ts
│   ├── runtime/                   # adaptive.ts, audio.ts, batches.ts, dust.ts, optics.ts, streaming.ts, visibility.ts
│   └── ui/                        # interface.ts, navigation.ts, style.css, hud.css, grain.svg
├── tools/                         # source.mjs, check.mjs, probe.mjs, blender/, unity/, pack/
├── tests/                         # unit/（8 份 Node 回归）, e2e/（10 份 Playwright 验收）
├── docs/                          # README.md, assets.json, images/, archive/, architecture/, phases/
└── artifacts/                     # 本地验收截图、报告与冷备包（不入 Git）
```

</details>

<details>
<summary><strong>展开：自动化验收与原始工程重建命令</strong></summary>

```sh
# 静态类型检查 + 35 项单元与场景回归 + 6 份资产 SHA-256 校验 + 生产构建
npm run check
npm run build

# 全量 Playwright 端到端验收（需 Python + Chrome + pip install -r requirements-dev.txt）
python tests/e2e/browser.py
python tests/e2e/streaming.py
python tests/e2e/corridor.py
python tests/e2e/immersion.py
python tests/e2e/look.py
python tests/e2e/reflections.py
python tests/e2e/lighting.py
python tests/e2e/materials.py
python tests/e2e/startup.py
python tests/e2e/performance.py          # 可选 --high / --lite
```

- **离线重建资产**（仅重提源工程时需要）：复制 [.env.example](.env.example) 为 `.env.local` 填入本地只读源路径（已在 Blender 5.3.1 验证），执行 `npm run assets:audit` 后再执行 `npm run assets:build`，核对后更新 [docs/assets.json](docs/assets.json) 的 SHA-256。

</details>

**文档速查**：[封存清单与快照](docs/archive/archive-manifest.md) · [工程经验沉淀手册](docs/archive/lessons-learned.md) · [文档总导航](docs/README.md) · [第十一阶段记录](docs/phases/phase-11.md) · [拼贴界面与操作](docs/architecture/roaming-ui.md) · [鼠标与反射修复](docs/architecture/look-and-reflections.md) · [迁移方案](docs/architecture/migration.md) · [资源清单](docs/assets.json) · [项目约定](AGENTS.md)

> [!IMPORTANT]
> 本项目已封存，内置 6 份资产与展示截图仅限**本地评审**（`local-review-only`），原始 Unity / Blender / Substance 工程与贴图均未上传。如需复用或再分发模型资产，请先联系项目作者确认授权。
