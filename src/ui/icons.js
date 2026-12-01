// Line icons for the interface, drawn in white with canvas paths in a box of design px (the atlas scales, glows and
// tints them). Thin lines, round ends, a little hand-drawn looseness; the same "handwriting" as the text.

const TAU = Math.PI * 2;

function stroke(g, w) {
  g.lineWidth = w;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.stroke();
}

function fillA(g, a) {
  g.globalAlpha = a;
  g.fill();
  g.globalAlpha = 1;
}

// an ellipse path that also works where CanvasRenderingContext2D.ellipse is missing (older mini-game canvases)
function ellipse(g, cx, cy, rx, ry) {
  g.beginPath();
  if (g.ellipse) {
    g.ellipse(cx, cy, rx, ry, 0, 0, TAU);
    return;
  }
  const k = 0.5522847;
  g.moveTo(cx + rx, cy);
  g.bezierCurveTo(cx + rx, cy + ry * k, cx + rx * k, cy + ry, cx, cy + ry);
  g.bezierCurveTo(cx - rx * k, cy + ry, cx - rx, cy + ry * k, cx - rx, cy);
  g.bezierCurveTo(cx - rx, cy - ry * k, cx - rx * k, cy - ry, cx, cy - ry);
  g.bezierCurveTo(cx + rx * k, cy - ry, cx + rx, cy - ry * k, cx + rx, cy);
  g.closePath();
}

function dashed(g, on) {
  if (g.setLineDash) g.setLineDash(on ? [1.4, 1.8] : []);
}

function rrect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.lineTo(x + w - r, y);
  g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r);
  g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h);
  g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r);
  g.quadraticCurveTo(x, y, x + r, y);
  g.closePath();
}

export const ICONS = {
  // the little glass lantern at his hip (light carried); its glass is filled separately (lampMask)
  lamp: {
    w: 22,
    h: 31,
    draw(g) {
      g.beginPath();
      g.arc(11, 3.4, 2.1, Math.PI * 0.95, Math.PI * 2.05);
      stroke(g, 1.2);
      g.beginPath();
      g.moveTo(4.6, 9.6);
      g.quadraticCurveTo(11, 3.6, 17.4, 9.6);
      g.closePath();
      fillA(g, 0.32);
      stroke(g, 1.3);
      rrect(g, 6, 10.2, 10, 14.2, 2.2);
      stroke(g, 1.3);
      g.beginPath();
      g.moveTo(9, 11);
      g.lineTo(9, 23.6);
      g.moveTo(13, 11);
      g.lineTo(13, 23.6);
      g.globalAlpha = 0.55;
      stroke(g, 0.75);
      g.globalAlpha = 1;
      g.beginPath();
      g.moveTo(5.2, 25.2);
      g.lineTo(16.8, 25.2);
      g.lineTo(14.6, 28.2);
      g.lineTo(7.4, 28.2);
      g.closePath();
      fillA(g, 0.32);
      stroke(g, 1.2);
    },
  },
  lampMask: {
    w: 22,
    h: 31,
    pad: 1,
    draw(g) {
      rrect(g, 6.6, 10.8, 8.8, 13, 1.6);
      g.fill();
    },
  },
  // a roadside stone lantern (lanterns lit)
  stone: {
    w: 18,
    h: 24,
    draw(g) {
      g.beginPath();
      g.moveTo(1.6, 8.2);
      g.quadraticCurveTo(9, 1.2, 16.4, 8.2);
      g.closePath();
      fillA(g, 0.35);
      stroke(g, 1.2);
      g.beginPath();
      g.arc(9, 2.6, 1.1, 0, TAU);
      g.fill();
      rrect(g, 4.8, 8.6, 8.4, 6.6, 1);
      stroke(g, 1.2);
      rrect(g, 6.9, 10.2, 4.2, 3.4, 0.6);
      g.fill();
      g.beginPath();
      g.moveTo(7.4, 15.4);
      g.lineTo(7.4, 20.2);
      g.moveTo(10.6, 15.4);
      g.lineTo(10.6, 20.2);
      stroke(g, 1.1);
      g.beginPath();
      g.moveTo(3.6, 21.6);
      g.quadraticCurveTo(9, 19.6, 14.4, 21.6);
      stroke(g, 1.2);
    },
  },
  // the straw hat
  hat: {
    w: 32,
    h: 19,
    draw(g) {
      ellipse(g, 16, 13.2, 14.6, 3.9);
      fillA(g, 0.3);
      stroke(g, 1.3);
      g.beginPath();
      g.moveTo(8.6, 12.6);
      g.bezierCurveTo(8.8, 6.2, 11.6, 3.4, 16, 3.4);
      g.bezierCurveTo(20.4, 3.4, 23.2, 6.2, 23.4, 12.6);
      fillA(g, 0.3);
      stroke(g, 1.3);
      g.beginPath();
      g.moveTo(9.2, 10.4);
      g.quadraticCurveTo(16, 12.6, 22.8, 10.4);
      g.globalAlpha = 0.8;
      stroke(g, 1.1);
      g.globalAlpha = 1;
    },
  },
  // the swallow that brings the hat back
  swallow: {
    w: 20,
    h: 12,
    draw(g) {
      g.beginPath();
      g.moveTo(10, 4.6);
      g.quadraticCurveTo(5.6, 1.2, 0.6, 2.4);
      g.quadraticCurveTo(5, 4.2, 8.2, 6.6);
      g.lineTo(6.4, 11.2);
      g.lineTo(10, 7.8);
      g.lineTo(13.6, 11.2);
      g.lineTo(11.8, 6.6);
      g.quadraticCurveTo(15, 4.2, 19.4, 2.4);
      g.quadraticCurveTo(14.4, 1.2, 10, 4.6);
      g.closePath();
      g.fill();
    },
  },
  // dandelion (glide)
  dandelion: {
    w: 26,
    h: 28,
    draw(g) {
      g.beginPath();
      g.moveTo(12.6, 27);
      g.quadraticCurveTo(11.2, 19.5, 12.6, 13.2);
      stroke(g, 1.2);
      g.beginPath();
      g.arc(12.6, 10.6, 1.9, 0, TAU);
      g.fill();
      for (let i = 0; i < 15; i++) {
        const a = (i / 15) * TAU + 0.2;
        if (a > 1.05 * Math.PI && a < 1.95 * Math.PI && i % 3 === 0) continue;
        const r0 = 2.6;
        const r1 = 7.2 + (i % 2) * 0.6;
        g.beginPath();
        g.moveTo(12.6 + Math.cos(a) * r0, 10.6 + Math.sin(a) * r0);
        g.lineTo(12.6 + Math.cos(a) * r1, 10.6 + Math.sin(a) * r1);
        g.globalAlpha = 0.85;
        stroke(g, 0.7);
        g.globalAlpha = 1;
        g.beginPath();
        g.arc(12.6 + Math.cos(a) * (r1 + 0.6), 10.6 + Math.sin(a) * (r1 + 0.6), 0.75, 0, TAU);
        g.fill();
      }
      for (const [x, y, s] of [
        [22.4, 4.2, 1],
        [24.6, 9.4, 0.8],
      ]) {
        g.beginPath();
        g.moveTo(x - 2 * s, y + 2 * s);
        g.lineTo(x, y);
        g.globalAlpha = 0.8;
        stroke(g, 0.6);
        g.globalAlpha = 1;
        g.beginPath();
        g.arc(x + 0.4, y - 0.4, 0.8 * s, 0, TAU);
        g.fill();
      }
    },
  },
  // fireflies (magnet)
  fireflies: {
    w: 26,
    h: 26,
    draw(g) {
      const pts = [
        [7, 15.5, 2.1],
        [15.5, 7.5, 1.7],
        [19.5, 18, 1.9],
      ];
      g.globalAlpha = 0.6;
      g.beginPath();
      g.moveTo(2.5, 19);
      g.quadraticCurveTo(4.5, 14, 7, 15.5);
      g.moveTo(11, 11.5);
      g.quadraticCurveTo(12.5, 6.5, 15.5, 7.5);
      g.moveTo(23.5, 22.5);
      g.quadraticCurveTo(22.5, 17.5, 19.5, 18);
      dashed(g, true);
      stroke(g, 0.8);
      dashed(g, false);
      g.globalAlpha = 1;
      for (const [x, y, r] of pts) {
        g.beginPath();
        g.arc(x, y, r, 0, TAU);
        g.fill();
      }
    },
  },
  // the paper lantern (shield)
  paperLantern: {
    w: 22,
    h: 30,
    draw(g) {
      g.beginPath();
      g.moveTo(11, 0.8);
      g.lineTo(11, 3.6);
      stroke(g, 1);
      rrect(g, 7.4, 3.6, 7.2, 2.4, 0.8);
      fillA(g, 0.6);
      stroke(g, 1);
      ellipse(g, 11, 15, 8.4, 9.2);
      fillA(g, 0.28);
      stroke(g, 1.3);
      ellipse(g, 11, 15, 4.2, 9.1);
      g.moveTo(11, 5.9);
      g.lineTo(11, 24.1);
      g.globalAlpha = 0.6;
      stroke(g, 0.8);
      g.globalAlpha = 1;
      rrect(g, 7.8, 23.8, 6.4, 2.2, 0.8);
      fillA(g, 0.6);
      stroke(g, 1);
      g.beginPath();
      g.moveTo(11, 26.2);
      g.lineTo(11, 29.2);
      stroke(g, 1);
    },
  },
  // the tailwind
  wind: {
    w: 28,
    h: 22,
    draw(g) {
      g.beginPath();
      g.moveTo(2.2, 8.4);
      g.lineTo(16.5, 8.4);
      g.bezierCurveTo(21.5, 8.4, 22.6, 2.4, 18.6, 2.2);
      g.bezierCurveTo(16.4, 2.1, 15.6, 4.4, 17.2, 5.4);
      stroke(g, 1.35);
      g.beginPath();
      g.moveTo(4.6, 13.2);
      g.lineTo(21.2, 13.2);
      g.bezierCurveTo(26.4, 13.2, 27, 19.6, 22.8, 19.6);
      g.bezierCurveTo(20.6, 19.6, 20, 17.2, 21.6, 16.4);
      stroke(g, 1.35);
      g.beginPath();
      g.moveTo(1.4, 17.4);
      g.lineTo(12, 17.4);
      g.globalAlpha = 0.7;
      stroke(g, 1.1);
      g.globalAlpha = 1;
    },
  },
  // a keyboard arrow (rotated for the four directions)
  arrow: {
    w: 14,
    h: 14,
    draw(g) {
      g.beginPath();
      g.moveTo(7, 12.2);
      g.lineTo(7, 2.4);
      g.moveTo(3, 6.4);
      g.lineTo(7, 2.4);
      g.lineTo(11, 6.4);
      stroke(g, 1.5);
    },
  },
  // the moon for the sun-dial
  moon: {
    w: 16,
    h: 16,
    draw(g) {
      g.beginPath();
      g.arc(8, 8, 6.4, 0, TAU);
      g.fill();
      g.globalCompositeOperation = 'destination-out';
      g.beginPath();
      g.arc(10.9, 6.2, 5.6, 0, TAU);
      g.fill();
      g.globalCompositeOperation = 'source-over';
    },
  },
  // a four-pointed sparkle
  star: {
    w: 14,
    h: 14,
    draw(g) {
      g.beginPath();
      g.moveTo(7, 0.6);
      g.quadraticCurveTo(7.7, 6.3, 13.4, 7);
      g.quadraticCurveTo(7.7, 7.7, 7, 13.4);
      g.quadraticCurveTo(6.3, 7.7, 0.6, 7);
      g.quadraticCurveTo(6.3, 6.3, 7, 0.6);
      g.closePath();
      g.fill();
    },
  },
};
