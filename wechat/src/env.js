// FIRST module of wechat/game.js, evaluated before three.js and the game: the on-screen canvas and its WebGL1
// context, painted paper-coloured. Creating them is what takes WeChat's own loading screen away ("建议在 game.js 的
// 最开始就执行 canvas 的创建和 getContext 操作"), so nothing else may call wx.createCanvas() before this runs.
import { createScreen } from '../../src/platform/wechat.js';

export const screen = createScreen();
