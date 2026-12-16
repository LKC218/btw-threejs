# BTW 地堡漫游 · 文档总导航

本项目已完成 **第十一阶段** 闭环验收并进入封存状态（仅限本地评审，未对外发布）。后续如需查验封存基线、复现资源构建或将渲染/流式/测试经验复用到新项目，请按下方索引查阅。

## 一、快速查经验（按工程主题）

所有实战经验与踩坑记录已统一沉淀在 [工程经验手册](archive/lessons-learned.md)，可直接按主题定位：

| 想解决的问题 | 经验手册章节 | 核心源码锚点 |
|---|---|---|
| Blender / Unity 6000 URP → Three.js 坐标映射、只读隔离采集、零宽/重名校验 | [第 1 节：跨软件管线与坐标治理](archive/lessons-learned.md#1-跨软件管线与坐标治理blender--unity-6000-urp--threejs) | [source.mjs](../tools/source.mjs) · [extract.py](../tools/blender/extract.py) · [unity-review.py](../tools/unity/unity-review.py) |
| 自研二进制视觉包、22B 顶点量化、GL_RG8 压缩与跨区纹理显存去重 | [第 2 节：紧凑视觉包与显存治理](archive/lessons-learned.md#2-自研紧凑视觉包-artbin与显存治理) | [textures.py](../tools/pack/textures.py) · [corridor.ts](../src/materials/corridor.ts) · [check.mjs](../tools/check.mjs) |
| Unity 烘焙光图、APV 探针、关键灯 Shadow Atlas、反射探针与 PBR 材质还原 | [第 3 节：Unity 光照与材质 WebGL 还原](archive/lessons-learned.md#3-unity-6000-urp-光照与材质的-webgl-轻量化还原) | [lighting.py](../tools/pack/lighting.py) · [shadows.ts](../src/materials/shadows.ts) · [reflections.ts](../src/materials/reflections.ts) · [surfaces.ts](../src/materials/surfaces.ts) |
| 首屏并行装配、流式分页、上下行门洞兜底、后台分帧零尖峰与 Chrome HUD 预热 | [第 4 节：冷启动并行、流式分页与零尖峰调度](archive/lessons-learned.md#4-冷启动并行流式分页与零尖峰调度) | [blockout.ts](../src/materials/blockout.ts) · [streaming.ts](../src/runtime/streaming.ts) · [optics.ts](../src/runtime/optics.ts) · [interface.ts](../src/ui/interface.ts) |
| 双 MeshBVH 碰撞、118 级螺旋梯平滑、Pointer Lock 狂转防护与零资产空间音效 | [第 5 节：第一人称碰撞、转向防护与空间音效](archive/lessons-learned.md#5-第一人称碰撞pointer-lock-防护与程序化空间音效) | [walk.ts](../src/player/walk.ts) · [look.ts](../src/player/look.ts) · [audio.ts](../src/runtime/audio.ts) · [adaptive.ts](../src/runtime/adaptive.ts) |
| Playwright 内存路由、8 机位 MAE、35 帧时序相似度、消融与强行取消泄漏测试 | [第 6 节：量化视觉、消融与性能自动化验收体系](archive/lessons-learned.md#6-量化视觉消融与性能自动化验收体系) | [corridor.py](../tests/e2e/corridor.py) · [materials.py](../tests/e2e/materials.py) · [lighting.py](../tests/e2e/lighting.py) · [streaming.py](../tests/e2e/streaming.py) |
| 实测/目标分离、防投机取巧回归与授权合规红线 | [第 7 节：工程治理与复用红线](archive/lessons-learned.md#7-工程治理与复用红线) | [AGENTS.md](../AGENTS.md) · [assets.json](assets.json) |

## 二、文档目录索引

### 封存与清单 (`docs/archive/` & `docs/`)
- [封存清单与交接快照](archive/archive-manifest.md)：终版实测指标、6 份资产 SHA-256、离线启动/验证命令、本地 `artifacts/` 保留边界与已知限制。
- [工程经验手册](archive/lessons-learned.md)：七大专题的实战解法、量化前后对比与可复用实现。
- [资源清单](assets.json)：三份结构 GLB 与三份视觉包的来源映射、坐标转换说明、授权范围与 SHA-256 摘要。

### 架构与专项说明 (`docs/architecture/`)
- [Three.js 迁移方案](architecture/migration.md)：源素材分工、坐标变换法则与隔离导出原则。
- [工业拼贴界面与漫游操作](architecture/roaming-ui.md)：五站导览、自由探索/自动巡游操作与 HUD 规范。
- [鼠标转向与五站环境反射](architecture/look-and-reflections.md)：Pointer Lock 异常位移防护与室内盒校正探针设计。

### 阶段记录 (`docs/phases/`)
> 说明：第一至第五阶段按基础结构、交互、白模合批、走廊样板、主路流式演进；第六阶段探索内容在方案收敛后合并入第七阶段「五站漫游」统一验收，因此阶段记录编号为 `01`–`05`、`07`–`11`。

- [第一阶段 · 主路白模](phases/phase-01.md) — 三段结构与 118 级踏步初始测量
- [第二阶段 · 白模与自由探索](phases/phase-02.md) — 413 个网格、门洞尺寸与胶囊碰撞验证
- [第三阶段 · 桌面端渲染优化](phases/phase-03.md) — 白模合批、门洞视锥剔除与射线零误剔除回归
- [第四阶段 · 走廊 2 视觉样板](phases/phase-04.md) — Unity 隔离导出与紧凑视觉包首轮验证
- [第五阶段 · 分区加载与主路视觉还原](phases/phase-05.md) — 三区 `*-art.bin` 打包与 1.5 秒延时释放
- [第七阶段 · 五站漫游](phases/phase-07.md) — 五站终点收敛、多余历史资源清理与首轮完整实测
- [第八阶段 · 五站沉浸体验](phases/phase-08.md) — 深度接触阴影、Bloom 后期、Web Audio 声场与画质降档
- [第九阶段 · 五站材质与动效还原](phases/phase-09.md) — 191 批次表面分类、Shader Graph 流光与井底水面、35 帧动态对照
- [第十阶段 · Unity 光照还原](phases/phase-10.md) — 2048² 光图、APV 探针、31 盏混合光与 11 盏关键灯阴影、Unity 反射经纬图
- [第十一阶段 · 纹理显存优化、加载卡顿消除与近景材质精修](phases/phase-11.md) — `GL_RG8` 双通道、跨区 GPU 缓存、零尖峰后台分帧与封存闭环终版
