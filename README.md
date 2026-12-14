# BTW 地堡漫游

基于 Three.js、TypeScript 与 Vite 的第一人称场景工程。当前为第一阶段白模，可在过渡走道、竖井和走廊 2 之间连续移动。侧室和 A 区暂未开放。

## 运行

推荐 Node.js 22.22 和 npm 10。仓库包含三份第一阶段白模，启动和构建无需 Unity、Blender 或原素材盘。

```sh
git clone https://github.com/LKC218/btw-threejs.git
cd btw-threejs
npm ci
npm run dev
```

在浏览器打开终端给出的本机地址。在 T3 Code 也可直接点「启动地堡漫游」，使用 5188 端口。不要双击 HTML。桌面浏览器需支持 WebGL 2。

- 选择四个起点之一，点击「进入漫游」。WASD 行走，鼠标转向，Shift 加速。浏览器无法锁定鼠标时按住拖动。
- R 返回所选起点，Esc 暂停。点击「自动巡游」沿主路行进，空格折返，按住左 Shift 加速。抵达端点时暂停，再次巡游可返回。
- 走道地面标线引向竖井上平台。沿电梯右侧转向下行楼梯。螺旋段以原踏步和栏杆为参照。

## 验证

```sh
npm run check
npm run build
npm run preview
```

可选浏览器测试需 Python、Playwright 和 Chrome。构建后执行 `python tests/browser.py`，在内存中映射静态文件并测试子路径、起点切换、移动、复位和巡游。截图写入忽略提交的 `artifacts/`。

## 资料

- [项目约定](AGENTS.md) 规定目录、源文件边界、坐标、区域接入和提交检查。
- [阶段记录](docs/phase-01.md) 记录现状、验证范围与下一轮讨论。
- [迁移方案](docs/migration.md) 保存长期规划，拟议功能以实际阶段记录为准。
- [资源清单](docs/assets.json) 记录原始场景、转换工具和成品 SHA-256。

## 重新提取

仅在更新结构模型时将 `.env.example` 复制为 `.env.local`，填入 Unity 工程目录、Pt_edit 根目录和 Blender 可执行文件路径。已在 Blender 5.3.1 上验证。执行 `npm run assets:audit` 核对源文件，再用 `npm run assets:build` 生成三份 GLB 和踏步坐标。复核变化后更新资源清单并重新校验。

## 资源范围

仓库中的三份 GLB 仅包含过渡走道、竖井和走廊 2 的结构网格。灯光、标牌和白模材质由前端代码生成。Unity、Blender 和 Substance 源工程、原始贴图及本机路径均未上传。

如需复用或再分发模型，请先联系项目作者确认授权。
