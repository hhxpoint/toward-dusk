# 一路向晚 · Toward Dusk

> 戴草帽、披蓝斗篷的旅人，在手绘动画电影般的山谷里一直往北跑。
> 他拾起路边的光，点亮石灯——**每点亮一盏，天色就往晚推半小时**。
> 跑到哪里，天就晚到哪里。进度不写在数字里，写在天上。

全部由代码画出：没有一张贴图、一个模型文件、一段录音。three.js r162 + 手写 GLSL，
人物是程序化的骨骼与布料，云和远山在启动时用着色器「画」一次，天色一个时辰一套调色。

![黄昏时分的山谷](docs/screenshots/golden.png)

## 玩

| 端 | 怎么玩 |
|---|---|
| 网页 | https://hhxpoint.github.io/toward-dusk/ （WebGL2 优先，WebGL1 兜底；键盘 / 触屏 / 手柄） |
| Windows 桌面 | `npm run build:desktop` 生成绿色版 `release/toward-dusk-win32-x64/`，双击即玩，记住窗口，离线可用 |
| 微信小游戏 | `npm run build:wechat` 后用微信开发者工具导入 `release/wechat/` |

## 玩法

- **左/右**换道，**上**跳，**下**滑；路口在窗口内左右滑就是转弯。
- 地上的光点沿着安全的路摆放：跟着光走就是一条能过人的线。
- 攒够 8 束光经过石灯，会自动点亮它——天亮着的时候是风景，天黑了就是回家的路。
- **失败很温柔**：第一次绊倒，草帽被风吹走，燕子会在大约 8 秒后把它送回来；帽子没回来又摔一次，
  旅人就坐进草里，镜头升起看看天，留一张明信片。
- 一局从**午后 15:00** 开始，跑到黄昏、蓝调、星夜，再到黎明。

## 三端，一份核心

同一个 `src/core`，同一个渲染器，三个平台适配层：

```
src/core/        玩法：路网规划、生成器、跑者模拟、存档（纯逻辑，可 node 测试）
src/render/      画面：引擎（A/B 两档）、世界流式加载、地形、路、植被、场景、道具、天空、主角、特效
src/ui/          界面：全部画在画布里（小游戏没有 DOM）
src/audio/       声音：WebAudio 现场合成的音乐、环境与音效
src/platform/    平台：web / wechat（画布、时钟、存储、输入、音频上下文）
```

- 桌面端是 Electron 壳，直接加载网页构建；小游戏端把同一份代码打成单包 `game.js`。
- 渲染分档：桌面走 HDR + Kuwahara 画笔后期（tier A），手机与小游戏走前向渲染 + 反向外扩墨线（tier C）。

## 开发

```bash
npm install
npm run dev            # http://127.0.0.1:5390/web/
npm test               # 33 个核心测试（公平性契约、存档、输入、长时间模拟）
npm run build          # dist/ ：可直接托管的静态站
npm run deploy         # 构建并发布到 gh-pages（https://hhxpoint.github.io/toward-dusk/）
npm run build:desktop  # release/toward-dusk-win32-x64/ ：绿色版
npm run build:wechat   # release/wechat/ ：微信开发者工具导入
node tools/shot.mjs --q "seed=3&autoplay=1&hour=19.2" --size 1280x720 --t 8 --out tmp/x.png
```

URL 参数：`seed`、`hour`（强制天色）、`autoplay=1`（机器代跑）、`quality=low|medium|high`、
`debug=1`、`fresh=1`。`window.__td` 暴露 `engine / game / world / ui / audio / stats / errors`。

工程契约见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)，玩法设计见 [docs/GAME_DESIGN.md](docs/GAME_DESIGN.md)，
每一步做了什么见 [docs/DEVLOG.md](docs/DEVLOG.md)。

<!-- project-chart:start -->

## Project Composition

<a href="assets/project-composition.svg"><img src="assets/project-composition.svg" alt="File type composition of hhxpoint/toward-dusk" width="100%"></a>

<sub>100 files by type · snapshot 2026-12-02</sub>
<!-- project-chart:end -->

## 许可

代码 MIT，见 [LICENSE](LICENSE)。画法参考 Patch 的 *painted valley*（经 [hhxpoint/healing](https://github.com/hhxpoint/healing)，
代码 MIT / 内容 CC0），详见 [docs/CREDITS.md](docs/CREDITS.md)。

