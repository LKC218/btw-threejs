# BTW 地堡漫游 · 封存清单与交接快照

本档案记录 `btw-web` 在 **第十一阶段闭环终版** 封存时的可核验状态、已登记资产、离线启动/验收命令、源工程重建前置条件、本地评测缓存依赖边界与已知限制。

## 一、封存版本摘要

- **封存阶段**：第十一阶段（纹理显存优化、加载卡顿消除与近景材质精修）闭环完成。
- **空间与资源规模**：整体包围盒约 `47.3 × 37.9 × 37.3 m`，主路水平投影 `152.57 m`（上下层高差 `28.49 m`，`118` 级螺旋踏步，`5` 个起点站点）；6 份浏览器资产合计 `26,073,746` 字节（约 `24.87 MiB`）。
- **版本与发布状态**：按仓库规范仅在本地留存完整封存提交与 `archive/phase-11` 本地标签（**未推送远端、未对外发布**）；原始 Unity / Pt_edit / Blender 工程保持只读未改动。

### 终版核心实测指标（第十一阶段闭环）

| 指标项 | 第十一阶段实测 | 测试环境 / 说明 |
| --- | --- | --- |
| 常规/高画质峰值纹理显存（`shaft+corridor`） | **234.06 MiB** | 较第十阶段 `384.75 MiB` 下降 `39.2%`；含图像 mip、局部探针与阴影图估算 |
| 低显存档峰值纹理显存（`shaft+corridor`） | **54.52 MiB**（`0.2329×`） | 较第十阶段 `92.19 MiB` 下降 `40.9%` |
| 首次加载体积（`transition` + 3 GLB + JS/CSS） | **12.20 MiB**（`12,791,884 B`） | 含 Vite 拆块后 `index.js`（`64,576 B`），0 构建警告 |
| 完整巡游累计加载 | **25.54 MiB**（`26,785,900 B`） | 含全部 3 个白模与 3 个精修包 |
| 三轮冷启动可操作耗时中位数 | **1.284 秒**（重整结构后复测 **1.435 秒**） | 闭环原轮 `1,284 / 1,253 / 1,317 ms`；目录重整复测 `1,422 / 1,452 / 1,435 ms`（当前磁盘 `startup.json`） |
| Unity 8 机位等权平均 RGB MAE | **11.43** | 1280×720 / 72° FOV；第十阶段为 `11.47` |
| 1080p 巡游平均 FPS（自动 / 高 / 低显存） | **164.09 / 163.25 / 163.25 FPS** | Windows Chrome 158 + RX 7900 XTX（D3D11），Playwright 内存路由 |
| 1080p 巡游超过 `25 ms` 帧数（自动 / 高 / 低显存） | **1 / 3 / 2 帧** | 自动档仅起步 `0.05 m` 为 `54.6 ms`，后台切区零尖峰 |
| 往返切区后残余 WebGL 纹理数 | **288** | 第十阶段为 `381`；加载中途强行中止也可精确回落至 `288` |
| Node 单元与场景测试 | **35/35 通过** | `npm run check` 含 `tsc --noEmit`、35 项测试与 6 份资产 SHA-256 校验 |

## 二、已封存浏览器资产（`public/assets/`）

清单文件见 [assets.json](../assets.json)。运行与构建仅需下列 6 份文件，无需连接 Unity、Blender 或原素材库：

| 文件名 | 用途 | 字节数 | SHA-256 |
| --- | --- | ---: | --- |
| `transition-01.glb` | 01 过渡走道结构与碰撞网格 | 1,356,272 | `5db1d91c620301dba65daf2a540d78169e387223edffda0fe35425a72c9971df` |
| `shaft.glb` | 02/03 竖井结构与碰撞网格 | 3,799,728 | `acb046145ca9deaa94584ae8583ed614b1781a35190efad006166185ff2827d4` |
| `corridor-02.glb` | 04/05 走廊 2 与设备间结构网格 | 2,579,564 | `d92b9cecfd456dd41235044054f17310ad4eecf8ff73f2d01c7f38fd8d18edc9` |
| `transition-art.bin` | 过渡走道精修渲染与光照视觉包 | 4,344,166 | `bbe3ce9a7f2fa00f06c472d18cca5226d19d7b8fd0f168bbca80a1f7aead88d1` |
| `shaft-art.bin` | 竖井精修渲染、流光、水面与光照视觉包 | 8,054,738 | `0cf811a5f9f047fececbc634e97724073f2533e52e75dba9091b6fb57a972981` |
| `corridor-art.bin` | 走廊 2 与设备间精修渲染与光照视觉包 | 5,939,278 | `f7621026d31b630c5c99103036fb8e2b35397f6f285f0c7018e37e60bf454d64` |

## 三、离线运行与全量验证命令

环境基线：Node.js `>=22.13.0`（推荐 `22.22` + npm `10`）、支持 WebGL 2 的桌面 Chrome；运行端到端测试另需 Python `3.12+` 与 [requirements-dev.txt](../../requirements-dev.txt) 所列依赖（实测 `playwright==1.58.0`、`pillow==12.2.0`、`numpy==2.4.4`）。

```sh
# 1. 安装依赖并启动开发服务器（或构建预览）
npm ci
pip install -r requirements-dev.txt   # 仅运行 E2E 或重建资源时需要
npm run dev                         # 默认 127.0.0.1（T3 Code 启动按钮使用 5188 端口）

# 2. 静态检查、35 项单元与场景回归、6 份资产 SHA-256 校验与生产/离线单文件构建
npm run check
npm run build
npm run build:offline               # 生成 artifacts/archive-bundle/btw-offline.html（可直接双击离线浏览）

# 3. Playwright 端到端全量验收（内存映射 dist/，无需额外起服务）
python tests/e2e/browser.py       # SwiftShader 交互、五站导览、窄屏、终点折返
python tests/e2e/streaming.py     # 延迟/损坏回退、时钟暂停跨区、强行中止回收、?lite 显存比例
python tests/e2e/corridor.py      # Unity 8 机位 MAE 对照、井底水面动效与减少动态效果冻结
python tests/e2e/materials.py     # 7 机位 × 5 时刻（35 帧）动效余弦相似度与零秒复原
python tests/e2e/reflections.py   # 五站独立环境反射开关像素差
python tests/e2e/lighting.py      # 入口/上层阴影、探针辐照度、反射独立消融对照
python tests/e2e/immersion.py     # Web Audio 合成波形、空间声像、静音与自适应降档
python tests/e2e/look.py          # Pointer Lock 防狂转、连续跳变降级拖动、拖动取消清理
python tests/e2e/startup.py       # 三轮冷启动耗时与首段帧间隔
python tests/e2e/performance.py   # 1080p 默认档全程巡游（可选 --high / --lite / --views-only）
```

调试 URL 参数速查：`?white`（纯白模）、`?lite`（低显存）、`?quality=high`（强制高画质）、`?review=<viewId>#time=<sec>`（固定机位与时钟冻结审查，可选 `pool` 配合 `base`）。

## 四、源工程离线重建前置条件（日常运行不需要）

仅当需要从原始工程重新提取结构或视觉包时使用，按 [迁移方案](../architecture/migration.md) 与 [第十一阶段记录](../phases/phase-11.md) 操作：

1. **本地环境变量**：复制 [.env.example](../../.env.example) 为 `.env.local`（禁止提交），填入本机只读路径：
   - `BTW_UNITY`：Unity `6000.4.9f1`（URP `17.4.0`）工程根目录
   - `BTW_ASSETS`：原素材库根目录（含 `Test_TexLt.blend` 与 `GLB-UE/`）
   - `BTW_BLENDER`：Blender 可执行文件（已验证 `5.3.1`）
   - `BTW_UNITY_EDITOR`：Unity 编辑器可执行文件（已验证在 `6000.6.8f1` 隔离副本导出）
2. **依赖与工具链**：[requirements-dev.txt](../../requirements-dev.txt) 已锁定实测通过的 `opencv-python==4.13.0.92`（开启 `OPENCV_IO_ENABLE_OPENEXR=1` 读 EXR）与 `scipy==1.17.1`（APV `cKDTree` 近邻查询）。
3. **入口脚本**：先跑 `npm run assets:audit`，再按需通过 `npm run assets:build`（或附加 `-- --corridor` / `-- --transition` / `-- --shaft` / `-- --ripples` / `-- --lighting` / `-- --textures`）生成至 `artifacts/` 审阅，确认 SHA-256、体积与几何一致性后再入库 `public/assets/` 并更新 [assets.json](../assets.json)。

## 五、本地 `artifacts/` 目录保留策略

`artifacts/` 已列入 [.gitignore](../../.gitignore) 不入 Git，但在本地回归测试与历史追溯中承担不同角色。清理磁盘空间时**切勿盲目整目录删除**：

| 目录 | 大小参考 | 性质 | 清理建议 |
| --- | --- | --- | --- |
| `artifacts/phase-07/reference/` | 含 8 张 `unity-*.png` | **测试强依赖**（`corridor.py` 固定机位基准） | **必须保留** |
| `artifacts/phase-09/unity/` | `corridor/`、`shaft/` 35 帧参考图 | **测试强依赖**（`materials.py` 时序对照基准） | **必须保留** |
| `artifacts/phase-10/art-*.png` | 8 张机位基线图 | **对比参考**（`corridor.py` 计算相对第十阶段改善） | **建议保留** |
| `artifacts/phase-10/unity/*/lighting.json` | 3 份灯光/探针元数据 | **重建依赖**（`lighting.py` 重建可跳过 Unity 启动） | **建议保留** |
| `artifacts/phase-11/` | 约 250.8 MiB（含 `baseline/` 构建快照） | **终版验收证据与回退基线** | **封存保留** |
| `artifacts/archive-bundle/` | `btw-offline.html` + `btw-web-refs-phase11.zip` + `btw-web-dist-phase11.zip` | **单文件离线浏览 HTML、基准冷备包与独立静态演示包** | **封存冷备**（可拷出仓库异地保存；含本地评审资产，禁止公开分发） |
| `artifacts/phase-07`（除 `reference/`）、`phase-08`、`reflection/` | 历史阶段截图与报告 | 历史档案（约 280+ MiB） | 磁盘紧张时可先外部归档后清理 |

- **单文件离线浏览（方案 A）**：执行 `npm run build:offline` 生成 `artifacts/archive-bundle/btw-offline.html`（将 CSS、JS IIFE 与 6 份资产内联至单文件，无须任何服务端即可直接用桌面 Chrome / Edge 通过 `file://` 双击打开；受 `local-review-only` 限制仅限本地离线演示，勿对外公开发布）。
- **恢复基准测试与离线静态演示**：若在新机器仅克隆了 Git 仓库，将 `btw-web-refs-phase11.zip` 解压至仓库根目录即可直接运行 `corridor.py`、`materials.py` 等全部视觉/光照回归测试；将 `btw-web-dist-phase11.zip` 解压后执行 `python -m http.server 5188 -d dist`（仅限本地评审演示，**勿双击 `dist/index.html`**），即可脱离 Node.js 直接运行终版地堡漫游。

## 六、授权边界与已知未验证项

- **授权范围**：[assets.json](../assets.json) 明确标注 `local-review-only; redistribution unverified`。6 份浏览器资产及本地评审对照图仅限本项目内本地评审，**不得未核实授权即对外公网分发、再打包或用于外部商用发布**。
- **已知系统级限制与未验证项**：
  1. **起步单次 IPC 抖动**：自动档 1080p 巡游在 `0.05 m` 处约 `54.6 ms`（高画质/低显存约 `60.7 ms`）慢帧主要由 Chromium 进程首次构造 `new AudioContext()` 的原生音频进程 IPC 初始化引起（JS 侧 1.65 秒混响脉冲缓冲已移出至异步微任务）。
  2. **高画质/低显存偶发帧间隔**：实测偶见单次 `30.4–72.8 ms` 帧间隔（`20.52 m`、`50.9 m`、`119.84 m`），属无头 Chrome D3D11 合成器偶发调度抖动，P95 帧间隔仍稳定在 `6.2 ms`。
  3. **硬件与网络覆盖缺口**：性能与流式测试基于本机 Radeon RX 7900 XTX 与 Playwright 内存路由，**尚未在低端集成显卡、移动端浏览器、以及真实公网弱网丢包环境下实测**；如未来需公网部署，应优先在目标核显设备上复测首载与切区帧率，并补充模型/纹理的外部授权核验。
