# BTW 项目规则

本文件约束 btw-web 仓库。先读 README.md、docs/README.md、docs/archive/archive-manifest.md、docs/phases/phase-01.md 及相关模块。用户要求讨论时以分析和建议为主，明确要求实施后再改动工程。

## 目录与边界

- 原始 Unity、Pt_edit 和 Blender 工程只读。源目录由 .env.local 注入，禁止提交本机路径、凭据、原始工程、临时文件或构建缓存。维护 .env.example 的空值模板。
- src/main.ts 负责启动、输入和主循环；src/world 管总图和区域关系；src/scenes 管踏步数据与 scenes/views 机位配置；src/player 管行走、运动与转向；src/materials 管白模、精修材质、照明、阴影与反射；src/runtime 管渲染生命周期、流式分页、剔除、后期与音效；src/ui 管界面、导航与样式。
- public/assets 只放已登记的浏览器资源。tools 下按 blender/、unity/、pack/ 分类存放提取、隔离导出与视觉打包脚本，根目录放 source.mjs、check.mjs、probe.mjs。tests 按 unit/（Node 单元与场景测试）和 e2e/（Playwright 端到端测试）分层。docs 按 archive/（封存清单与经验手册）、architecture/（专项架构）和 phases/（阶段记录）分类并保存 assets.json 清单。截图与调试数据写入 artifacts。
- 发布文件名用小写 ASCII 字母、数字和短横线。保留源名映射，检查重名、大小写及零宽字符。生成文件从脚本重建，手工覆盖存入独立配置。

## 空间与资源

- 单位为米。Blender (X,Y,Z) 映射到 Three.js (X,Z,-Y)，保留世界原点。禁止逐件居中，禁止二次变换。GLB 来源和校验值以 docs/assets.json 为准。
- 组合工程提供空间关系，Unity 提供已完成区域的视效基准。视觉改动保留同机位比较记录，区分实测与推测。
- 每区有稳定 ID。接入前确定门槛中心、高度、朝向、净宽、净高、对端和开放状态。共用门框只归一个区域。未开放端口须限行，已开放通道做双向验证。
- 每次调整路线复查踏步、平台、净空、侧向边界和出生点。增量加载时先准备相邻区碰撞和可见外壳，再放行。禁止让可见区域突然卸载。

## 验收与 Git

- 代码和资源变更后跑 npm run check 和 npm run build。交互或画面改动后再跑 python tests/e2e/browser.py，检查相关机位。记录失败、限制和未验证项，不把目标帧率当作实测结果。
- 更新源资产时先跑 npm run assets:audit，再跑 npm run assets:build。审阅新增模型与大小，核对授权状态后登记 SHA-256，禁止跳过完整性检查。当前 25 MiB 上限针对首载的三份结构模型，分区加载后按实际首载重新核算。
- 保留 package-lock.json。提交前审阅 git status 与 git diff，禁止混入无关文件。原始资料与本地评审资源的使用范围须在对外发布前核实。未获用户指示不创建远程、推送或对外发布。
- 中文回复，结论在前。关键决策写入 docs，说明进度、依据和下一步。
