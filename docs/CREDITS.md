# 致谢与来源 · Credits

《一路向晚》里没有一张图片、一个模型文件或一段录音：画面、角色、音乐和音效全部由代码生成。
下面是代码与画法的出处。

| 部分 | 来源 | 许可 |
|---|---|---|
| 游戏本体（玩法、路网、生成器、模拟、界面、音频、三端外壳） | 本仓库原创 | MIT |
| 草甸调色与光（`meadowGreen` / `meadowLight` / `meadowTint`）、正午到日落的天色关键帧、远景雾气、旅人的赛璐璐两色调与墨线、画笔（Kuwahara）滤镜、纸与墨的调色 | 改编自 Patch 的 [painted valley](https://patch.gg/blendi/painted-valley)，经由 [hhxpoint/healing（涂色山谷）](https://github.com/hhxpoint/healing) | 代码 MIT（Copyright © 2026 Patch），所画内容 CC0 1.0 |
| 旅人的造型（草帽的车削轮廓、蓝斗篷与赭色衣边、配色） | 同上（healing 中的旅人外观由 Patch 设计） | 同上 |
| 蓝调、夜晚、黎明、清晨的天色关键帧，月光与灯火，三端渲染分档 | 本仓库原创 | MIT |
| [three.js](https://threejs.org) r162 | npm | MIT |

画风说明：本作参考的是“手绘动画电影背景”这一类画法（平涂少色阶、笔触、堆积的积云、人物赛璐璐加墨线），
没有复刻任何电影里的地点、建筑、角色或画面。玩法类型与《神庙逃亡》等无尽跑酷同类，但规则、关卡、角色与美术均为原创。

## Acknowledgements (English)

- The painted look builds on Patch's *painted valley* (code MIT, art CC0) via hhxpoint/healing: the meadow palette and
  light, the noon-to-sunset sky keys, the haze, the wanderer's cel paint and ink line, the paint finish and the
  paper/ink grade. Shader code adapted from it carries a one-line credit where it lives.
- Everything else — gameplay, road planning, generators, simulation, UI, audio, the night and dawn palettes and the
  three platform builds — is original to this repository (MIT).
- three.js r162 (MIT).
