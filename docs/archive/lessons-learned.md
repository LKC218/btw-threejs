# BTW 地堡漫游 · 工程经验沉淀手册

> **核心结论**：在纯 WebGL 2 / Three.js 环境中重现 Unity 6000 URP 室内精细场景，决定体验与画质的不是单纯模型减面，而是**只读隔离管线、原生双通道（`GL_RG8`）纹理重分配、将探针与关键灯阴影离线/加载期预消化、保持帧间渲染目标绑定以消除重编译尖峰、以及以量化同机位误差与显存回收为硬门禁的自动化验收体系**。

本文档从第一至第十一阶段实战中提炼出 **7 大类可跨项目复用的工程经验**，每条均给出具体场景、踩坑成因、落地做法、实测收益与源码锚点。

---

## 1. 跨软件管线与坐标治理（Blender / Unity 6000 URP → Three.js）

### 1.1 原工程绝对只读 + 一次性隔离副本
- **背景**：直接用编辑工具打开原始 Blender 或 Unity 工程会修改 `.meta`、场景序列化版本或重生成缓存；而 Unity 导入第三方工程在 Windows 上还容易遭遇 Package Cache 重命名 `EPERM`。
- **做法**：
  - 将 `BTW_UNITY`、`BTW_ASSETS` 路径收敛在本地不入库的 `.env.local`（[source.mjs](../../tools/source.mjs) 校验读取），模板只留在 [.env.example](../../.env.example)。
  - [unity-review.py](../../tools/unity/unity-review.py) 在 `artifacts/` 下拼装可丢弃的隔离副本（仅复制 `ProjectSettings`、`Assets/Arts`、`Assets/Settings`、`Assets/Scenes` 等必要子树，剔除导致编译冲突的插件 `Demo/`），并生成仅保留内建模块 + URP 的精简 `Packages/manifest.json`（第十阶段处理 Windows UPM `EPERM` 时把内置依赖改写为本地包引用后导出成功）。
  - 第九阶段需采样时间轴时，通过 [motion-graph.py](../../tools/unity/motion-graph.py) **只改写隔离副本内的 Shader Graph JSON**，将 `TimeNode` 替换为可编程标量 `_BtwSeconds`，绝不触碰源工程。

### 1.2 坐标系与节点层级零误差规则
- **核心法则**：全工程统一以**米**为单位，严格保留世界原点，**禁止逐件居中、禁止二次转轴**（[migration.md](../architecture/migration.md)）：
  - Blender `(X, Y, Z)` → Three.js `(X, Z, -Y)`
  - Unity `(X, Y, Z)` → Three.js `(X, Y, -Z)`，并按变换行列式校正绕序。
- **源场景过滤踩坑记录**：
  - 同一多场景工程若存在重复对象，必须指定单一数据源（例如走廊 2 在 Blender 必须读取 `Scene3` 而非默认首场景，否则会重复导出井底门；[phase-02.md](../phases/phase-02.md)）。
  - 独立细节从 71 份 `GLB-UE` 导出，按父节点层级还原 `SM_Fluorescent_stick`。
  - Unity 导出时 [corridor.py](../../tools/pack/corridor.py) 显式剔除 `Piglet/URPZWrite`（否则额外深度预写层会遮挡透明贴花）、剔除跨越分区属于对端区域的共用门框（如竖井不重复打包 `Bunker_Door_A_002`）、剔除与关闭侧门干涉的 `SM_Locker_009..011`。
  - 共用门框在白模和视觉包中仅归属单一区域，避免重叠面 Z-fighting 与重复合批。

### 1.3 文件名安全、零宽字符治理与重建幂等门禁
- **踩坑**：美术资源中常夹带中文名、空格、大小写混用甚至不可见的零宽字符（`\u200b-\u200d\ufeff`），直接拼接 URL 极易在浏览器或 Linux 静态服务器上 404。
- **做法**：
  - 发布文件名一律强制校验正则 `/^[a-z0-9-]+\.(glb|bin)$/`（[check.mjs](../../tools/check.mjs)），源路径和含零宽字符的原名只保留在 GLB 节点 `extras.original` 与视觉包 JSON 包头 `source` 中用于索引和查错。
  - [source.mjs](../../tools/source.mjs) 审计时用归一化键值查重（去空白、去零宽字符、小写化），防止同目录同名变体冲突。
  - 所有打包脚本使用固定 `gzip(..., mtime=0)`、确定性 JSON 排序（`sort_keys`/有序列表）与内容哈希去重，保证同一源输入多次重建逐字节一致（`SHA-256` 登记在 [assets.json](../assets.json)，构建与运行期通过 `crypto.subtle` 双端核验）。

---

## 2. 自研紧凑视觉包（`*-art.bin`）与显存治理

### 2.1 二进制视觉包结构与 22 B 紧凑顶点布局
相比直接将高精 Unity 场景再导出为巨型 GLB，本项目使用自研 `[4B headerLen][UTF-8 JSON header][WebP image blobs][gzip(mesh stream)]` 结构（[corridor.py](../../tools/pack/corridor.py)、[corridor.ts](../../src/materials/corridor.ts)）：
- **每顶点仅 22 字节**（以批次最小坐标作原点 + `scale` 量化，走廊 2 采用固定原点 + `0.5 mm` 步长）：
  - `position`：`Uint16 × 3`（6 B）
  - `normal`：`Int8 × 3`（3 B）
  - `atlas`（光照图索引，`-1` 表示无光图）：`Int8 × 1`（1 B）
  - `uv`：`Float32 × 2`（8 B，偏移 `10*N`）
  - `baked`（光照图 UV，或无光图顶点的 APV 探针 RGBA）：`Uint16 × 2`（4 B，偏移 `18*N`）
  - `indices`：`Uint16`（偏移 `22*N`）
- **JS TypedArray 对齐防坑**：`uv` 起始偏移 `offset + n * 10`，当顶点数 `n` 为奇数时该偏移落在 2 字节边界而非 4 字节边界，直接 `new Float32Array(data, offset)` 会抛 `RangeError`！[corridor.ts](../../src/materials/corridor.ts) 采用 `new Float32Array(data.slice(offset + n * 10, offset + n * 18))` 拷贝对齐，零开销避坑。
- **共享缓冲最长轴索引拆分**：按材质整批提交时精修巡游三角形数 P95 曾达 `387,518`。对索引数 `>= 9000` 的批次按当前包围盒最长轴递归二分三角形索引（深度 `< 5` 且片元 `> 7800` 且跨度 `> 3 m`），**顶点属性缓冲区全量共享、只拆索引并重算每块精确 `boundingBox`**，使视锥与门洞剔除将 P95 三角形降至 `223,781`（降幅 42%），无需减面。

### 2.2 跨区纹理重分配与原生 `GL_RG8` 双通道打包（显存 −39.2%）
第十一阶段通过 [textures.py](../../tools/pack/textures.py) 实现在不重新导出几何、不动 9 张高精光图的前提下全局重分配纹理：
- **跨三区一致决策**：以源图内容 SHA-256 + 角色（`base`/`normal`/`mr`/`glow`）+ AO 标记为全局键，跨过渡走道、竖井、走廊 2 汇总**最大表面积**与材质名称集合再编码，保证共享贴图在三区字节级完全一致。
- **分档分辨率策略**：
  - 通道极差 `<= 3`（或无效发光图）的常量图压缩为 **`4×4`**（三区共 9 张）；近似纯平法线（`std < 2.2` 且极差 `<= 14`）封顶 **`64 px`**。
  - **明星近景表面升级**：走道控制箱、绿墙、竖井玻璃、黑铁立柱/楼梯钢架、中心管道（`管道`/`zz_1`）、走廊 2 钢板地面等升级到 **`512²`**，高密度格栅/墙贴花保留 **`1024²`**；小面积杂物与软模糊贴花降至 `128–256²`。
- **原生双通道 `GL_RG8`**：
  - 全部法线图（含动态水波 `puddle_norm.png`）与 122 份非 AO 金属粗糙度图在打包时仅写入 `R, G` 有效通道（MR 图映射为 `R=Roughness, G=Metallic`），运行期以 `THREE.RGFormat` + `UnsignedByteType` 上传，片元着色器内用 `sqrt(max(0., 1. - dot(xy, xy)))` 重建法线 Z 分量，显存直接减半。
  - **AO 材质强隔离防串道**：仅 2 份材质（`hammer_color.mat`、`MI_vmkpdbeia.mat`）同时使用 R 通道作环境光遮蔽（AO）。[textures.py](../../tools/pack/textures.py) 与 [check.mjs](../../tools/check.mjs) 均强制断言 AO 贴图绝不与非 AO 批次共享，片元通过 `response.w` 分流读取 `orm.r/g/b` 或双通道 `orm.r/g`。

### 2.3 运行期跨区引用计数缓存与内存精确控制
- **跨区缓存键**：`[corridor.ts](../../src/materials/corridor.ts)` 以 `` `${hash}:${colorSpace}:${channels}:${wrap}:${anisotropy}:${lite}` `` 为键维护全局 `textureCache`，记录 `refs` 与估算显存字节。`transition+shaft` 去重后仅 `213` 张独立纹理、`shaft+corridor` 为 `271` 张，切区复用零重复解码/上传；层卸载时仅在 `refs <= 0` 时调用 `texture.dispose()`，往返切站后残留 WebGL 纹理数由 `381` 降至 **`288`**。
- **同区同键解码去重 + `ImageBitmap` 即时释放**：先按缓存键归组 `missByKey` 再调用 `createImageBitmap`，防止同区内多张复用同一纹理键值时重复解码；`renderer.initTexture(texture)` 上传 GPU 后**立即执行 `image.close()` 并从临时表删除引用**，杜绝 CPU 侧解码位图滞留；上传异常时主动 `texture.dispose()`。
- **`?lite` 低显存双策略**：在 `createImageBitmap` 阶段直接传 `resizeWidth/resizeHeight` 将所有贴图宽高减半（像素面积降为 1/4），叠加关闭关键灯阴影与屏幕后期、`64 px` 反射探针、各向异性封顶 `4×`，将 `shaft+corridor` 峰值估算显存从 `234.06 MiB` 压到 **`54.52 MiB`**（`0.2329×`）。

---

## 3. Unity 6000 URP 光照与材质的 WebGL 轻量化还原

通过阶段九至十一连续改造，八个 Unity 固定机位（1280×720）平均绝对 RGB 误差从白模 `>100` / 第八阶段 `~14.9` 降到第九阶段 `14.49`、第十阶段 `11.47`、第十一阶段 **`11.43`**。

### 3.1 烘焙光照图与 APV（自适应探针体积）零运行时开销复用
- **对数编码 HDR 光照图**：原始 9 张 2048² 线性 EXR 用 `log2(1 + 128 * rgb) / 16` 压入 8 位 WebP（走道与走廊 2 保留 2048²，竖井使用 1536²），片元反解复原 HDR 亮度，兼顾高动态与极小文件体积。
- **APV 探针静态烘焙进闲置顶点字节**（[lighting.py](../../tools/pack/lighting.py)）：
  - 直接解析 Unity `*.CellSupportData.bytes` 与 `*-Default.CellData.bytes`，校验 Chunk 布局（`98304 / 65536 / 32768`），提取 `32,934` 个有效探针零阶球谐 RGB（三区依次 `9,128 / 19,499 / 4,307`）。
  - 离线通过 `cKDTree` 按顶点法线偏移 `0.12 m` 搜索最近 8 个探针，按朝向权重与距离衰减（限距 `1.8 m`）求得辐照度与置信度，编码为 4 字节塞入无光照图顶点（`atlas === -1`）闲置的 `baked` 属性（`Uint16 × 2`）。
  - **关键细节**：必须在顶点着色器解包对数 RGB 并与基础底光按置信度混合，再交由光栅器在**线性空间插值**，覆盖全部 39,490 个未烘焙顶点且**浏览器端零探针查找开销**。

### 3.2 混合灯光、静态关键灯 Shadow Atlas 与双层反射探针
- **审计纠偏经验**：千万不要凭直觉猜灯源模式！第十阶段在隔离 Unity 导出后发现全部 31 盏启用灯（26 聚光 + 5 点光源）均为 `Mixed / IndirectOnly / Soft`——烘焙贴图已含间接光，网页只计算直接光和选定阴影，避免二次压暗已烘焙阴影区域。
- **加载期一次性渲染的 Shadow Atlas**（[shadows.ts](../../src/materials/shadows.ts)）：
  - 仅在各区选定 `3 / 4 / 4` 盏关键聚光灯（共 11 盏），合进一张 `1024²` 深度图集（4 格 × `512²`）；大锥角钳制到 `122°` 并边缘淡出，只对不透明静态物体在资源加载时一次性写入深度，运行时每像素用 4 次 `texelFetch` 手动 2×2 PCF，零逐帧阴影渲染开销。
- **Unity 烘焙反射 + 实时本地盒校正探针混合**（[reflections.ts](../../src/materials/reflections.ts)）：
  - 每区只转实际绑定的 3 张 Unity `ReflectionProbe-*.exr`（剔除目录残留的黑图），按 `X, Y, -Z` 轴转换重映射为 `512 × 256` 对数经纬图，并在球谐/箱域权重混合采样。
  - 叠加每区 2 个加载期 `CubeCamera`（常规 `128 px` / 低显存 `64 px`），支持房间旋转矩阵 `toRoom`（走廊 2 旋转 `30°`）与 AABB 视差校正 `projected()`；两个探针均完成 6 面渲染后才将 `roomA/roomB` 挂入 uniform，防止探针间相互污染、保证生成结果与渲染顺序无关。
  - **玻璃透光与表面反射解耦**：第十阶段曾遇压低玻璃灰雾导致竖井反射同步变暗的联动 bug；通过让玻璃表面反射乘以 `1 / max(albedo.a, 0.22)` 补偿，成功把透光色调与前表面高光反射解耦。

### 3.3 材质分类、Shader Graph 节点对齐与 Specular AA
- **集中表驱动分类**（[surfaces.ts](../../src/materials/surfaces.ts)）：按源材质名归为 11 类精调响应 `[minRoughness, dielectricGain, metalGain]`，纸张/碎屑/贴花/纯发光体屏蔽环境反射，彻底消除碎石与墙贴纸上的「塑料反光」。
- **Shader Graph 还原**：按 Unity 源码 `HueNode.cs` 对齐色相速度（仅旋转底色不影响自发光），注意浏览器纹理左上原点导致的 **V 轴滚动方向取反**；双层滚动 `puddle_norm.png` 配合脚印边沿距离近似水深；`Water1` 独立计算切线空间，不走通用法线图分支。
- **近景防闪烁 Specular AA**：在 [corridor.ts](../../src/materials/corridor.ts) 利用屏幕空间导数 `dFdx(surface)`、`dFdy(surface)` 测量法线微表面方差并适量增粗高光 `specRough`，有效压制格栅、栏杆与长廊远景高频高光闪烁。

---

## 4. 冷启动并行、流式分页与零尖峰调度

通过第十一阶段改造，三轮冷启动中位数从 `1.507 s` 降至 **`1.284 s`**，1080p 巡游期后台切区从 `2–4` 个超过 `25 ms` 慢帧（最长 `76.6 ms`）降至**默认档全路仅起点 1 帧（`54.6 ms`），后台切区零尖峰**。

### 4.1 保持线性 RenderTarget 绑定，消灭 104 ms 重编译尖峰
- **踩坑**：第八阶段在 3.44 m 处曾爆发 `104 ms` 尖峰。根因是初始化时 `compileAsync` 在默认 sRGB 帧缓冲上编译，而开启后期 [optics.ts](../../src/runtime/optics.ts) 后场景实际输出到线性 `WebGLRenderTarget`，导致首次切入时 Three.js 触发整批着色器重新编译。
- **解法**：在 `createOptics` 初始化及每帧结束后**始终保持 `renderer.setRenderTarget(target)` 处于绑定状态**；同时在 [reflections.ts](../../src/materials/reflections.ts) 采集探针前先检测 `!renderer.getRenderTarget()`（即未开后期的低显存/直绘模式），若为空则临时绑定立方体 target 执行一次 `compileAsync` 预热再恢复，彻底消除 `145.7 ms` 线性变体首次卡顿。

### 4.2 并行首载、惰性白模合批与上下行双门洞兜底
- **并行首载**（[blockout.ts](../../src/materials/blockout.ts)）：刚进入 `assemble()` 立即异步发起首区 `preparePack`（下载 + Web Crypto SHA-256 + `DecompressionStream('gzip')`），与 3 份结构 GLB 下载及双 `MeshBVH` 碰撞树构建**完全并行**；外包 `try/catch` 保障 GLB/BVH 任一失败时立即中止 `initController`，不留悬挂请求。
- **按需惰性合批 + `needsDoorFallback`**：首帧先仅合批永久门扇与默认必要区；若启动即需加载走廊 2 以外区域，走廊 2 白模（约 19 万三角面）若在预取窗口同步合批会在 `92.89 m` 造成 `57 ms` 尖峰。通过抽出 `needsDoorFallback()`（[streaming.ts](../../src/runtime/streaming.ts)），将非当前区的门洞白模延迟到真正接近门洞（上行 `transition-01` 在 `y >= 10`，下行 `corridor-02` 在 `y <= -13`）、直跳或视觉包加载失败回退时才同步构建，既消除中途慢帧，又封堵了上下行折返时门洞后方穿帮空洞。

### 4.3 后台分帧切片、超时边界与中止竞态防御
- **可中断分帧预算**：后台加载按帧切片执行——纹理每批解码 12 张，上传按 `512²` 像素或 `3.5 ms` 让帧；材质编译按 `4 ms` 让帧；Shadow Atlas 每帧 1 格；CubeCamera 每帧 2 面，**且仅在最后一面（`face === 5`）才生成 Mipmap**（避免前 5 面重复生成 mip）。
- **超时边界仅覆盖传输层**：在 SwiftShader 软件渲染中分帧上传会被自然拉长，若把 15 秒下载超时覆盖整个 `loadArt()` 过程会导致误超时回退白模。现通过 `onTransferDone` 回调在 `preparePack`（下载+解压）完成即清除 `setTimeout`，后续分帧上传与编译仅响应外部 `AbortController` 取消。
- **异步取消状态对齐**：当视口在解码/上传途中切离某区、外部先删 `pending` 再 `abort()` 时，`loadArt` 在微任务收尾 `dispose()` 释放纹理后若跳过状态刷新，HUD/统计上的 `data-texture-bytes` 会长期虚高。统一抽出 `syncTextureBytes()` 在外部中止分支同步刷新，实现精确回落。

### 4.4 Chrome HUD 预栅格化与 Vite 依赖拆块
- **Chrome 延迟栅格化坑**：包含大面积 `clip-path`、噪点滤镜与多层阴影的 HUD 在 `display: none` 或 `opacity: 0` 时，Chromium 会完全跳过首次栅格化，导致玩家点击「进入」瞬间同步耗时暴涨。在 [interface.ts](../../src/ui/interface.ts) 使用 `prepareHud()` 于加载期间将 HUD 置为 `inert = true` + `opacity: 0.004` 参与一次真实绘制后再还原，提前消化栅格化成本。
- **Vite 拆块**：[vite.config.ts](../../vite.config.ts) 单独拆分 `three`、`three-core`、`three-addons`、`three-bvh`，将主入口 `index.js` 从 `679.41 kB` 压缩至 `64.58 kB`（零构建体积警告）。

---

## 5. 第一人称碰撞、Pointer Lock 防护与程序化空间音效

### 5.1 渲染与碰撞彻底解耦的 BVH 步行器
- [walk.ts](../../src/player/walk.ts) 独立用三份结构 GLB 构建 `floors` 与 `obstacles` 两套 `MeshBVH`（把扶手、墙体等可站立结构复用在 `floors` 树内，过滤碎石、纸片、贴花等装饰物，无需为躯干碰撞保存重复全量树）。
- **阶梯与细缝防卡顿**：`118` 级螺旋踏步使用从 Blender 实体提取的中心线平滑高度（[steps.ts](../../src/scenes/steps.ts)），防止视角随踏步锯齿跳动；站立检测要求中心支撑 + 四点脚印中至少三侧落地（留出防悬空余量），缝隙宽度 `<= 0.15 m` 且落差 `< 0.14 m` 时自动桥接，大步长按 `0.045 m` 子步迭代并沿法线滑动。

### 5.2 Pointer Lock 异常位移（狂转）免疫设计
- **背景**：在部分鼠标硬件/高回报率/跨屏或浏览器合成事件下，Pointer Lock 的 `mousemove` 会偶发上千像素的虚假 `movementX/Y` 跳变，直接累加会导致视角瞬间狂转 `200°+`。
- **防御四重门**（[look.ts](../../src/player/look.ts)）：
  1. 优先请求 `{ unadjustedMovement: true }`，不支持时优雅回退标准锁定。
  2. 抛弃无效值与 `Math.hypot(dx, dy) > 240` 的单次跳变并计入 `jumps` 计数。
  3. **时间预算限幅**：单帧最大转角随 `dt` 限制（`2π * min(dt, 1/30)`，即每秒最多 360°、单帧最多 ~12°），**超额位移当帧丢弃，绝不积压到后续帧**。
  4. **连续异常自动降级拖动**：用时间常数 `0.32 s` 的指数衰减累积扫掠 `sweep`，连续 3 次大跳变或短时扫掠超出 `1.6π` 时自动退出锁定、**保留原地视角** 并切换为已捕获指针（`setPointerCapture`）左键拖动模式；在 `pointerup` / `pointercancel` / `lostpointercapture` / 模式切换时彻底清空拖动残留。

### 5.3 零资产程序化 Web Audio 与系统级 IPC 陷阱
- [audio.ts](../../src/runtime/audio.ts) 全程零外部音频下载，基于 Xorshift 伪随机噪声 + 滤波器 + PannerNode 本地合成风管底噪、设备间电机、井底水滴与随真实地面位移触发的两类脚步，混响随井深变化。
- **Chrome 冷启动 `AudioContext` 陷阱**：探针实测浏览器进程首次构造 `new AudioContext()` 会引发 **~48–53 ms** 的系统级音频进程 IPC 同步阻塞（这也是第 11 阶段唯一残留在 `0.05 m` 起步点的 `54.6 ms` 慢帧主因）。优化对策：**用户主动点击进入时才初始化音频**、将 `1.65 s` 双声道卷积混响脉冲缓冲通过 `setTimeout(..., 0)` 异步生成并外包 `try/catch`（关闭上下文时 `clearTimeout` 防止游离定时器触发异常），并支持无音频设备时静默降级运行。
- **自适应画质与无障碍动效**：[adaptive.ts](../../src/runtime/adaptive.ts) 按 `>= 3 秒` 且 `>= 24 帧` 窗口统计，仅在非暂停期 `> 70%` 帧超过 `22 ms` 时触发单向降级（关后期/浮尘、像素比降 1，不重载贴图避免卡顿震荡）；遵循 `prefers-reduced-motion` 冻结环境动画与步行/转向惯性。

---

## 6. 量化视觉、消融与性能自动化验收体系

所有 E2E 脚本均通过 Playwright `page.route` **在内存中直接映射 `dist/` 生产包**，无需起停本地 HTTP 端口、杜绝端口冲突与缓存污染：
1. **几何与剔除底线**（[render.test.mjs](../../tests/unit/render.test.mjs)、[route.test.mjs](../../tests/unit/route.test.mjs)）：沿 `152.57 m` 双向主路、设备间与两道关门，每 `0.25 m` 8 朝向 × 45 射线校验，保证白模与精修画面首处不透明命中零误剔除；每 `2 cm` 校验支撑面与头部净空。
2. **静态与时序双维画面对照**：
   - [corridor.py](../../tests/e2e/corridor.py)：8 机位 RGB MAE（须 `< 22` 且 `< 1/4` 白模误差）、平均亮度差及与前代基线对比。
   - [materials.py](../../tests/e2e/materials.py)：`0/1/3/5/10 s` 35 帧定格，以**相对 0 秒帧的带符号 RGB 差分做余弦相似度**——能直接抓出 V 轴滚动方向反了等错向 bug，并验证回到 `#time=0` 逐字节复原与静态墙零漂移。
3. **特性独立消融测试**：
   - [reflections.py](../../tests/e2e/reflections.py)：仅篡改着色器关闭反射分支，量化五站增亮至少 10 灰度级的有效像素数。
   - [lighting.py](../../tests/e2e/lighting.py)：运行时 `shaderSource` 注入，分别独立关闭关键灯阴影、APV 探针辐照度与 Unity 反射，强制校验每一项照明通道均对成片产生正向/可测差异。
4. **流式竞态与强行取消泄漏测试**（[streaming.py](../../tests/e2e/streaming.py)）：Hook WebGL2 `createTexture/deleteTexture` 与 `window.createImageBitmap`——故意放慢第 13 张解码并立即切站强行中止，断言残余 WebGL 纹理数与 `data-texture-bytes` 在异步收尾后精准回落到 `288` 与原基线字节。
5. **环境分离测性能**：功能/布局交互用 Chrome `--use-gl=angle --use-angle=swiftshader` 保证无显卡 CI 稳定；真实帧率、冷启动与三档（`auto` / `high` / `lite`）1080p 全程 P95/慢帧探针使用真 GPU 跑在独立脚本（[performance.py](../../tests/e2e/performance.py)、[startup.py](../../tests/e2e/startup.py)）。

---

## 7. 工程治理与复用红线

1. **严禁伪造与投机取巧**：不准为压低同机位 MAE 而在网页侧隐藏门后真实连通的邻区；不准把设计目标帧率当成实测帧率写入文档；不准在单次通过或跳测时宣称全量通过。
2. **单测护栏与边界先于优化**：任何惰性加载或显存剪裁（如延迟走廊 2 白模合批）必须先用单元测试和双向通行校验锁死门洞兜底边界，否则优化本身会引入折返穿帮。
3. **目录解耦原则**：运行时视图配置（`src/scenes/views/`）与 UI 模块（`src/ui/`）归入 `src/`，确保应用构建**不反向依赖** `tools/` 离线脚手架；多语言构建脚本按生产软件边界（`blender/`、`unity/`、`pack/`）分仓，测试按 `unit/`（秒级 Node 原生 TS 运行）与 `e2e/`（Playwright 端到端）分离。
4. **本地评审与对外发布隔离**：任何第三方源工程衍生出的 `.glb` / `*-art.bin` 在 `assets.json` 中显式标记 `local-review-only; redistribution unverified`；在公开复用代码前，可抽离复用的部分为**纯引擎/工具层源码与管线模式**，而模型与贴图资产包须另行核实授权。

---

## 附录：零业务耦合 / 低耦合可直接拷走复用模块速查表

下列模块除少许空间坐标常量外均不依赖 BTW 场景资产，新项目可直接拷贝改造：

| 模块 | 外部依赖 | 核心可复用能力 | 迁移改造点 |
| --- | --- | --- | --- |
| [look.ts](../../src/player/look.ts) | 无（纯 TS + DOM） | Pointer Lock `unadjustedMovement`、异常跳变拦截（`hypot > 240`）、时间限幅（360°/s 不透支）、连续异常自动降级捕获左键拖动与全路径清理 | **零改动**可直拷（可按需调整灵敏度 `0.0016` / `0.0022` 与阈值） |
| [motion.ts](../../src/player/motion.ts) | 无（纯 TS） | 帧率无关指数起步/刹停积分（起步 78 ms / 刹停 40 ms）与最短角转向追踪 `followAngle` | **零改动**可直拷 |
| [adaptive.ts](../../src/runtime/adaptive.ts) | 无（纯 TS） | 持续慢帧滑动窗口（`>= 3s` 且 `>= 24` 帧、`> 22 ms` 占比 `> 70%`）与单向防震荡画质降档 | **零改动**可直拷 |
| [optics.ts](../../src/runtime/optics.ts) | 仅 `three` | 单大三角形无接缝全屏后期、深度反转双边接触 AO、1/4 分辨率 Bloom、帧间持续绑定线性 `RenderTarget` 消灭首次切换重编译尖峰 | 替换 `draw()` 内 `vignette` / `balance` 7 行空间坐标色温曲线（第 117–123 行） |
| [dust.ts](../../src/runtime/dust.ts) | 仅 `three` | 确定性伪随机种子生成、距离近远平滑淡入淡出 Additive 点精灵空气浮尘（Shader 驱动，零 CPU 每帧更新） | 替换构造函数中生成粒子分布坐标的 7 行空间范围（第 11–17 行） |

此外，以下两套架构级模式耦合了二进制包协议或渲染上下文，建议作为**整套工程模式**跨项目移植（而非单文件直拷）：
- **跨区内容哈希引用计数缓存 + `GL_RG8` 双通道压缩打包**：[corridor.ts](../../src/materials/corridor.ts) + [textures.py](../../tools/pack/textures.py) + [check.mjs](../../tools/check.mjs)（`RGFormat` 上传、AO 通道强隔离、上传后即时 `ImageBitmap.close()`）。
- **Playwright 内存路由零端口端到端验收模板**：[corridor.py](../../tests/e2e/corridor.py) / [materials.py](../../tests/e2e/materials.py) / [lighting.py](../../tests/e2e/lighting.py) / [streaming.py](../../tests/e2e/streaming.py)（离线静态路由、`shaderSource` 注入消融测试、WebGL2 纹理泄漏与强行中止回落校验）。
