// Injected by tools/build-wechat.mjs into every bundled file that reads a free `performance` (three's Clock, any
// stray performance.now() in the game): the WeChat platform's millisecond clock. WeChat has no such global, and its
// own wx.getPerformance().now() counts microseconds on phones.
export { wxPerformance as performance } from '../../src/platform/wechat.js';
