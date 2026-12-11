/*
 * Ink Swarm — how everything looks: the desk, the paper, the doodles and the ink.
 * It only reads the state made by game.js; it never changes it.
 */
(function () {
  'use strict';

  const Game = window.InkSwarm;
  const { TUNING, ENEMIES } = Game;
  const TAU = Math.PI * 2;
  const HAND = '"Ink Free", "Bradley Hand", "Segoe Print", "Chalkboard SE", "Comic Sans MS", cursive';
  const PEN = {
    paper: '#f3efe4', white: '#fffdf6', dark: '#1b2440', pencil: 'rgba(70, 82, 122, 0.6)',
    blue: '#2438b8', red: '#d7263d', star: '#ffd83d', starEdge: '#8a5a00',
    heart: '#ff8fa3', eraser: '#f4a3b8', eraserEdge: '#9c3d5c', desk: '#c9a373', ink: '#8f1d2c',
  };

  let ctx = null;             // the canvas being drawn on right now (the game, or a field-guide portrait)
  let zoom = 1;               // canvas pixels per world unit, for shadows

  // ---- path helpers ------------------------------------------------------------------------

  // Repeatable noise: the same pair of whole numbers always gives the same value in [0, 1).
  function noise(a, b) {
    let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  // Mix a pen colour into paper white: the light shading inside a doodle.
  function tint(hex, amount) {
    const mix = (at, base) => Math.round(base + (parseInt(hex.slice(at, at + 2), 16) - base) * amount);
    return 'rgb(' + mix(1, 255) + ', ' + mix(3, 253) + ', ' + mix(5, 246) + ')';
  }

  const RING = 9;
  const RING_COS = [];
  const RING_SIN = [];
  for (let i = 0; i < RING; i++) {
    RING_COS.push(Math.cos((i / RING) * TAU));
    RING_SIN.push(Math.sin((i / RING) * TAU));
  }

  // Adds a hand-drawn circle to the current path: a ring of points at slightly
  // uneven distances, joined by curves through the midpoints between them.
  function blob(x, y, r, seed) {
    let px = 0, py = 0, firstX = 0, firstY = 0, startX = 0, startY = 0;
    for (let i = 0; i <= RING; i++) {
      const n = i % RING;
      const reach = r * (0.9 + 0.2 * noise(seed, n));
      const qx = x + RING_COS[n] * reach;
      const qy = y + RING_SIN[n] * reach;
      if (i === 0) {
        firstX = qx;
        firstY = qy;
      } else if (i === 1) {
        startX = (px + qx) / 2;
        startY = (py + qy) / 2;
        ctx.moveTo(startX, startY);
      } else {
        ctx.quadraticCurveTo(px, py, (px + qx) / 2, (py + qy) / 2);
      }
      px = qx;
      py = qy;
    }
    ctx.quadraticCurveTo(firstX, firstY, startX, startY);
    ctx.closePath();
  }

  // Adds a hand-drawn polygon. With `inner` set, every other corner is pulled in to make a star.
  function poly(x, y, r, corners, rot, seed, inner) {
    for (let i = 0; i < corners; i++) {
      const a = rot + (i / corners) * TAU;
      const reach = (inner && i % 2 ? inner : r) * (0.92 + 0.16 * noise(seed, i));
      const qx = x + Math.cos(a) * reach;
      const qy = y + Math.sin(a) * reach;
      if (i) ctx.lineTo(qx, qy);
      else ctx.moveTo(qx, qy);
    }
    ctx.closePath();
  }

  // Adds a closed outline given as [x, y, x, y, ...] in units of `r`, turned to face `angle`.
  function outlineOf(points, x, y, r, angle, seed) {
    const cos = Math.cos(angle) * r;
    const sin = Math.sin(angle) * r;
    for (let i = 0; i < points.length; i += 2) {
      const wob = 0.94 + 0.12 * noise(seed, i);
      const qx = x + (points[i] * cos - points[i + 1] * sin) * wob;
      const qy = y + (points[i] * sin + points[i + 1] * cos) * wob;
      if (i) ctx.lineTo(qx, qy);
      else ctx.moveTo(qx, qy);
    }
    ctx.closePath();
  }
  const ARROW = [1.5, 0, 0.15, -1.05, 0.15, -0.45, -1.2, -0.45, -1.2, 0.45, 0.15, 0.45, 0.15, 1.05];
  const CHEVRON = [1.25, 0, -0.9, -1.15, -0.25, 0, -0.9, 1.15];
  const GHOST = [-1, 0.95, -1, -0.2, -0.7, -0.85, 0, -1.1, 0.7, -0.85, 1, -0.2, 1, 0.95, 0.5, 0.6, 0, 0.95, -0.5, 0.6];

  function heartPath(x, y, s) {
    ctx.moveTo(x, y + s * 0.9);
    ctx.bezierCurveTo(x - s * 1.5, y - s * 0.2, x - s * 0.7, y - s * 1.2, x, y - s * 0.35);
    ctx.bezierCurveTo(x + s * 0.7, y - s * 1.2, x + s * 1.5, y - s * 0.2, x, y + s * 0.9);
    ctx.closePath();
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function circle(x, y, r) {
    ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, TAU);
  }

  // Things that sit or fly above the page cast a soft shadow on it.
  function liftShadow(height) {
    ctx.shadowColor = 'rgba(27, 36, 64, 0.3)';
    ctx.shadowBlur = height * zoom;
    ctx.shadowOffsetX = height * 0.6 * zoom;
    ctx.shadowOffsetY = height * zoom;
  }
  function noShadow() {
    ctx.shadowColor = 'transparent';
  }

  // ---- the desk: wood, sheets of paper, pencilled notes, coffee and clutter ---------------------

  const SHEET_W = TUNING.sheetW;
  const SHEET_H = TUNING.sheetH;
  const CELL = TUNING.cell;
  const PAPER_TINT = {
    squared: '#f3efe4', lined: '#f5f1e8', dotted: '#f2efe6', graph: '#f6f1e3',
    legal: '#f6ecb4', blank: '#f7f3ea', music: '#f4f0e6',
    chalk: '#2f4a3c', blueprint: '#1f4e8c', comic: '#fbfaf2', night: '#141833',
    plastic: '#dff1f3', sand: '#c98f54', stars: '#fde8ef',
  };
  const HAS_MARGIN = { squared: 1, lined: 1, legal: 1, music: 1 };
  const HAS_HOLES = { squared: 1, lined: 1, dotted: 1, graph: 1, legal: 1, blank: 1, music: 1, plastic: 1 };
  const PENCIL = 'rgba(70, 82, 122, 0.32)';
  // What is scribbled on each kind of sheet: the colour, how often a cell holds a note
  // or a drawing, and which words to use (NOTES when none are given).
  const DECOR = {
    paper:     { ink: PENCIL, notes: 0.3, drawings: 0.25 },
    blank:     { ink: PENCIL, notes: 0, drawings: 0.85, big: true },
    chalk:     { ink: 'rgba(255, 255, 255, 0.5)', notes: 0.4, drawings: 0.35, words: ['2 + 2 = 4', 'A B C', 'HOMEWORK!', 'no running!', 'x² − 1 = 0', 'Friday: test', '∑'] },
    blueprint: { ink: 'rgba(255, 255, 255, 0.42)', notes: 0, drawings: 0.75, gears: true },
    comic:     { ink: 'rgba(27, 36, 64, 0.55)', notes: 0.6, drawings: 0, bubble: true, words: ['POW!', 'ZAP!', 'BAM!', 'WHAM!', 'OOF!', 'KA-BOOM!'] },
    night:     { ink: 'rgba(190, 205, 255, 0.38)', notes: 0, drawings: 0.4 },
    plastic:   { ink: PENCIL, notes: 0, drawings: 0 },
    sand:      { ink: 'rgba(70, 40, 12, 0.34)', notes: 0.45, drawings: 0, words: ['P120', 'P80', 'ROUGH SIDE'] },
    stars:     { ink: 'rgba(150, 60, 120, 0.42)', notes: 0.3, drawings: 0, words: ['GOOD JOB!', 'WELL DONE!', '10 / 10', 'SUPER!'] },
  };

  // Small repeating textures, drawn once: sandpaper grit, comic dots, a starry sky, chalk smears.
  function texture(size, paint) {
    const tile = document.createElement('canvas');
    tile.width = tile.height = size;
    const g = tile.getContext('2d');
    paint(g, size, (i, j) => noise(i * 7 + 11, j * 13 + size));
    return tile;
  }
  const TILES = {
    sand: texture(160, (g, size, rnd) => {
      for (let i = 0; i < 300; i++) {
        g.fillStyle = i % 3 ? 'rgba(84, 48, 16, 0.4)' : 'rgba(255, 232, 196, 0.5)';
        g.fillRect(rnd(i, 1) * size, rnd(i, 2) * size, 1 + rnd(i, 3) * 1.8, 1 + rnd(i, 4) * 1.8);
      }
    }),
    comic: texture(24, (g) => {
      g.fillStyle = 'rgba(36, 56, 184, 0.14)';
      for (const [x, y] of [[6, 6], [18, 18]]) {
        g.beginPath();
        g.arc(x, y, 2.3, 0, TAU);
        g.fill();
      }
    }),
    night: texture(256, (g, size, rnd) => {
      for (let i = 0; i < 46; i++) {
        g.fillStyle = 'rgba(255, 250, 220, ' + (0.35 + 0.55 * rnd(i, 5)).toFixed(2) + ')';
        g.beginPath();
        g.arc(rnd(i, 1) * size, rnd(i, 2) * size, 0.7 + rnd(i, 3) * 1.3, 0, TAU);
        g.fill();
      }
    }),
    chalk: texture(512, (g, size, rnd) => {
      g.lineCap = 'round';
      for (let i = 0; i < 30; i++) {
        g.strokeStyle = 'rgba(255, 255, 255, ' + (0.02 + 0.035 * rnd(i, 5)).toFixed(3) + ')';
        g.lineWidth = 12 + rnd(i, 3) * 34;
        g.beginPath();
        g.moveTo(rnd(i, 1) * size, rnd(i, 2) * size);
        g.lineTo(rnd(i, 1) * size + 60 + rnd(i, 6) * 120, rnd(i, 2) * size + (rnd(i, 4) - 0.5) * 90);
        g.stroke();
      }
    }),
  };
  const patterns = {};
  function fillTexture(name, x0, y0, x1, y1) {
    if (!patterns[name]) patterns[name] = ctx.createPattern(TILES[name], 'repeat');
    ctx.fillStyle = patterns[name];
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  }
  const NOTES = [
    'a² + b² = c²', 'E = mc²', 'π ≈ 3.14', 'y = 2x + 1', '7 × 8 = 56', '√144 = 12', 'x = ?', 'zzz…',
    'H₂O', '(a + b)² = a² + 2ab + b²', 'test on friday!!', '1 1 2 3 5 8 13 21 …', '12:55 … lunch?',
    'Mon Tue Wed Thu FRI!', '☆ ☆ ☆', 'do not forget: homework',
  ];
  // Pencil drawings, each in a 100 x 100 box: sun, house, noughts and crosses, rocket, flower,
  // stick figure, cat, heart, cloud, tree, hangman, spiral, paper plane, fish, football,
  // triangle, cube, smiley.
  const DOODLES = [
    'M70 50A20 20 0 1 1 30 50A20 20 0 1 1 70 50M50 22V8M50 78V92M22 50H8M78 50H92M30 30L20 20M70 30L80 20M30 70L20 80M70 70L80 80',
    'M15 90V45L50 15L85 45V90ZM40 90V62H60V90M22 55H36V68H22ZM68 30V18H76V37',
    'M38 10V90M62 10V90M10 38H90M10 62H90M16 16L32 32M32 16L16 32M58 50A8 8 0 1 1 42 50A8 8 0 1 1 58 50M68 68L84 84M84 68L68 84M82 24A8 8 0 1 1 66 24A8 8 0 1 1 82 24',
    'M50 8C66 26 66 56 60 72H40C34 56 34 26 50 8ZM40 58L26 78L40 72M60 58L74 78L60 72M56 36A6 6 0 1 1 44 36A6 6 0 1 1 56 36M44 72L50 92L56 72',
    'M57 36A7 7 0 1 1 43 36A7 7 0 1 1 57 36M58 20A8 8 0 1 1 42 20A8 8 0 1 1 58 20M73 31A8 8 0 1 1 57 31A8 8 0 1 1 73 31M67 49A8 8 0 1 1 51 49A8 8 0 1 1 67 49M49 49A8 8 0 1 1 33 49A8 8 0 1 1 49 49M43 31A8 8 0 1 1 27 31A8 8 0 1 1 43 31M50 57C48 68 52 80 50 94M50 76C62 66 70 72 72 78C64 82 56 82 50 76',
    'M58 20A8 8 0 1 1 42 20A8 8 0 1 1 58 20M50 28V62M50 38L30 50M50 38L70 50M50 62L36 90M50 62L64 90',
    'M26 38L20 12L42 26M74 38L80 12L58 26M80 54A30 30 0 1 1 20 54A30 30 0 1 1 80 54M40 46V53M60 46V53M47 62H53L50 66ZM50 66C46 72 42 70 40 68M50 66C54 72 58 70 60 68M30 60L10 56M30 65L10 69M70 60L90 56M70 65L90 69',
    'M50 84C10 52 22 22 50 40C78 22 90 52 50 84ZM10 80L90 24M90 24H78M90 24L88 36',
    'M22 68A14 14 0 0 1 26 42A18 18 0 0 1 60 36A16 16 0 0 1 82 58A10 10 0 0 1 78 68Z',
    'M44 92L46 62M56 92L54 62M50 62C20 66 14 36 34 30C34 10 66 10 66 30C86 36 80 66 50 62Z',
    'M14 92H60M26 92V12H62V24M70 32A8 8 0 1 1 54 32A8 8 0 1 1 70 32M62 40V64M62 46L50 56M62 46L74 56M62 64L52 80M62 64L72 80',
    'M50 50C54 46 60 50 58 56C56 64 44 64 40 56C36 46 46 36 58 38C72 40 76 58 68 68C58 80 38 78 30 64C22 48 34 26 54 26',
    'M10 50L90 20L60 80L50 58ZM50 58L90 20',
    'M14 50C30 26 62 26 78 50C62 74 30 74 14 50ZM78 50L94 34V66ZM33 44A3 3 0 1 1 27 44A3 3 0 1 1 33 44',
    'M84 50A34 34 0 1 1 16 50A34 34 0 1 1 84 50M50 34L64 44L58 60H42L36 44ZM50 34V16M64 44L80 38M58 60L68 76M42 60L32 76M36 44L20 38',
    'M12 84H88V30ZM78 84V74H88',
    'M22 38H58V76H22ZM22 38L40 20H76L58 38M76 20V58L58 76',
    'M84 50A34 34 0 1 1 16 50A34 34 0 1 1 84 50M38 40V46M62 40V46M30 58C40 72 60 72 70 58',
  ].map((d) => new Path2D(d));

  function rule(x0, y0, x1, y1, step, across) {
    if (across) {
      for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) { ctx.moveTo(x0, y); ctx.lineTo(x1, y); }
    } else {
      for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) { ctx.moveTo(x, y0); ctx.lineTo(x, y1); }
    }
  }

  function ink(color, width) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  // The printed pattern of one sheet, only where it is visible (x0..x1, y0..y1).
  // `t` (seconds) drives the little animations: twinkling stars, drifting gloss.
  function drawPattern(style, x0, y0, x1, y1, left, top, w, h, t) {
    const blue = 'rgba(96, 144, 200, 0.4)';
    const margin = 'rgba(215, 38, 61, 0.42)';
    ctx.beginPath();
    if (style === 'squared') {
      rule(x0, y0, x1, y1, 40, true);
      rule(x0, y0, x1, y1, 40, false);
      ink(blue, 1);
    } else if (style === 'lined' || style === 'legal') {
      rule(x0, y0, x1, y1, 44, true);
      ink(style === 'legal' ? 'rgba(60, 130, 150, 0.5)' : blue, 1.2);
    } else if (style === 'dotted') {
      for (let y = Math.ceil(y0 / 40) * 40; y <= y1; y += 40) {
        for (let x = Math.ceil(x0 / 40) * 40; x <= x1; x += 40) ctx.rect(x - 1.4, y - 1.4, 2.8, 2.8);
      }
      ctx.fillStyle = 'rgba(70, 82, 122, 0.45)';
      ctx.fill();
    } else if (style === 'graph') {
      rule(x0, y0, x1, y1, 10, true);
      rule(x0, y0, x1, y1, 10, false);
      ink('rgba(232, 114, 12, 0.13)', 1);
      ctx.beginPath();
      rule(x0, y0, x1, y1, 50, true);
      rule(x0, y0, x1, y1, 50, false);
      ink('rgba(232, 114, 12, 0.3)', 1.2);
    } else if (style === 'music') {
      for (let staff = top + 110; staff < y1; staff += 170) {
        for (let line = 0; line < 5; line++) {
          const y = staff + line * 13;
          if (y >= y0 && y <= y1) { ctx.moveTo(x0, y); ctx.lineTo(x1, y); }
        }
      }
      ink('rgba(27, 36, 64, 0.38)', 1.2);
    } else if (style === 'chalk') {
      fillTexture('chalk', x0, y0, x1, y1);
      ctx.beginPath();          // wooden frame
      ctx.rect(left + 8, top + 8, w - 16, h - 16);
      ink('#8a5a2b', 16);
    } else if (style === 'blueprint') {
      rule(x0, y0, x1, y1, 40, true);
      rule(x0, y0, x1, y1, 40, false);
      ink('rgba(255, 255, 255, 0.14)', 1);
      ctx.beginPath();
      rule(x0, y0, x1, y1, 200, true);
      rule(x0, y0, x1, y1, 200, false);
      ink('rgba(255, 255, 255, 0.3)', 1.4);
    } else if (style === 'comic') {
      fillTexture('comic', x0, y0, x1, y1);
      const panelW = (w - 84) / 2;
      const panelH = (h - 108) / 3;
      ctx.beginPath();          // three rows of two panels
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 2; col++) ctx.rect(left + 30 + col * (panelW + 24), top + 30 + row * (panelH + 24), panelW, panelH);
      }
      ink(PEN.dark, 4);
    } else if (style === 'night') {
      fillTexture('night', x0, y0, x1, y1);
      ctx.beginPath();          // a few stars twinkle
      for (let gy = Math.floor(y0 / 150); gy * 150 < y1; gy++) {
        for (let gx = Math.floor(x0 / 150); gx * 150 < x1; gx++) {
          const x = (gx + noise(gx, gy + 5)) * 150;
          const y = (gy + noise(gx + 9, gy)) * 150;
          const glow = 3 + 2.5 * Math.sin(t * 2.4 + noise(gx, gy) * 20);
          ctx.moveTo(x - glow, y);
          ctx.lineTo(x + glow, y);
          ctx.moveTo(x, y - glow);
          ctx.lineTo(x, y + glow);
        }
      }
      ink('rgba(255, 246, 200, 0.75)', 1.4);
    } else if (style === 'plastic') {
      // Gloss: slanted streaks of light that drift slowly across the folder.
      const drift = (t * 26) % 380;
      for (const [offset, width] of [[0, 34], [70, 9]]) {
        ctx.beginPath();
        for (let k = Math.floor((x0 + y0) / 380) * 380 + drift + offset - 380; k < x1 + y1; k += 380) {
          ctx.moveTo(k - y0, y0);
          ctx.lineTo(k - y1, y1);
        }
        ink('rgba(255, 255, 255, 0.6)', width);
      }
    } else if (style === 'sand') {
      fillTexture('sand', x0, y0, x1, y1);
    } else if (style === 'stars') {
      rule(x0, y0, x1, y1, 100, true);
      rule(x0, y0, x1, y1, 150, false);
      ink('rgba(150, 60, 120, 0.22)', 1.4);
      // A star to earn in every box of the chart; the teacher has ticked some, and those sparkle.
      const ticks = new Path2D();
      const glints = new Path2D();
      ctx.beginPath();
      for (let gy = Math.floor(y0 / 100); gy * 100 < y1; gy++) {
        for (let gx = Math.floor(x0 / 150); gx * 150 < x1; gx++) {
          const x = gx * 150 + 75;
          const y = gy * 100 + 50;
          poly(x, y, 17, 10, -Math.PI / 2, gx + gy * 7, 7.5);
          if (noise(gx * 3 + 1, gy * 5 + 2) > 0.45) continue;
          ticks.moveTo(x + 22, y + 4);
          ticks.lineTo(x + 30, y + 14);
          ticks.lineTo(x + 46, y - 12);
          const glow = 4 + 3 * Math.sin(t * 3 + noise(gx, gy) * 20);
          glints.moveTo(x - 30 - glow, y - 22);
          glints.lineTo(x - 30 + glow, y - 22);
          glints.moveTo(x - 30, y - 22 - glow);
          glints.lineTo(x - 30, y - 22 + glow);
        }
      }
      ink('rgba(150, 60, 120, 0.3)', 1.4);
      ctx.strokeStyle = 'rgba(215, 38, 61, 0.55)';
      ctx.lineWidth = 3;
      ctx.stroke(ticks);
      ctx.strokeStyle = 'rgba(255, 190, 40, 0.9)';
      ctx.lineWidth = 1.8;
      ctx.stroke(glints);
    }
    if (HAS_MARGIN[style]) {
      ctx.beginPath();
      ctx.moveTo(left + 150, y0);
      ctx.lineTo(left + 150, y1);
      if (style === 'legal') { ctx.moveTo(left + 158, y0); ctx.lineTo(left + 158, y1); }
      ink(margin, 2);
    }
  }

  // Notes and drawings on the sheets; what sits where is fixed by the run's seed.
  function drawScribbles(seed, style, x0, y0, x1, y1, t) {
    const cfg = DECOR[style] || DECOR.paper;
    if (!cfg.notes && !cfg.drawings) return;
    const words = cfg.words || NOTES;
    ctx.fillStyle = cfg.ink;
    ctx.strokeStyle = cfg.ink;
    ctx.font = (cfg.bubble ? '700 34px ' : '26px ') + HAND;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let cy = Math.floor((y0 - 200) / CELL); cy * CELL < y1 + 200; cy++) {
      for (let cx = Math.floor((x0 - 260) / CELL); cx * CELL < x1 + 260; cx++) {
        const roll = noise(seed + cx * 31, cy * 17 + 3);
        const drawing = roll >= cfg.notes && roll < cfg.notes + cfg.drawings;
        if (!drawing && roll >= cfg.notes) continue;
        ctx.save();
        ctx.translate((cx + 0.3 + 0.4 * noise(cx + 31, cy + seed)) * CELL, (cy + 0.3 + 0.4 * noise(cx + seed, cy + 57)) * CELL);
        ctx.rotate((noise(cx + 5, cy + 9) - 0.5) * 0.5);
        const which = noise(cx + 13, cy + 71 + seed);
        if (drawing && cfg.gears && which < 0.5) {
          ctx.lineWidth = 2.2;      // a slowly turning cog
          ctx.beginPath();
          poly(0, 0, 70, 24, t * (which < 0.25 ? 0.5 : -0.5), 3, 58);
          circle(0, 0, 18);
          ctx.stroke();
        } else if (drawing) {
          const size = (cfg.big ? 2 : 1.3) + noise(cx + 3, cy + 41);
          ctx.scale(size, size);
          ctx.translate(-50, -50);
          ctx.lineWidth = 2.2 / size;
          ctx.stroke(DOODLES[Math.floor(which * DOODLES.length)]);
        } else {
          const word = words[Math.floor(which * words.length)];
          if (cfg.bubble) {
            ctx.lineWidth = 3;      // a speech bubble around the word
            ctx.beginPath();
            ctx.ellipse(0, 0, 34 + word.length * 11, 46, 0, 0, TAU);
            ctx.moveTo(-22, 42);
            ctx.lineTo(-46, 78);
            ctx.lineTo(6, 45);
            ctx.stroke();
          }
          ctx.fillText(word, 0, 0);
        }
        ctx.restore();
      }
    }
  }

  function drawDesk(s, box, t) {
    ctx.fillStyle = PEN.desk;
    ctx.fillRect(box.left, box.top, box.right - box.left, box.bottom - box.top);
    ctx.beginPath();
    for (let y = Math.ceil(box.top / 34) * 34; y <= box.bottom; y += 34) {
      ctx.moveTo(box.left, y + 5 * Math.sin(y));
      ctx.lineTo(box.right, y + 5 * Math.sin(y + 2));
    }
    ink('rgba(110, 72, 34, 0.2)', 2);

    const gap = 16;
    const offX = TUNING.sheetX;
    const offY = TUNING.sheetY;
    for (let sy = Math.floor((box.top + offY) / SHEET_H); sy * SHEET_H - offY < box.bottom; sy++) {
      for (let sx = Math.floor((box.left + offX) / SHEET_W); sx * SHEET_W - offX < box.right; sx++) {
        const left = sx * SHEET_W - offX + gap;
        const top = sy * SHEET_H - offY + gap;
        const w = SHEET_W - gap * 2;
        const h = SHEET_H - gap * 2;
        const style = Game.sheetKind(s, sx, sy);
        const x0 = Math.max(left, box.left);
        const y0 = Math.max(top, box.top);
        const x1 = Math.min(left + w, box.right);
        const y1 = Math.min(top + h, box.bottom);
        if (x1 <= x0 || y1 <= y0) continue;
        ctx.save();
        // Two offset layers of shade under the sheet: softer than one, far cheaper than a blur this large.
        ctx.fillStyle = 'rgba(27, 36, 64, 0.08)';
        ctx.fillRect(left + 9, top + 12, w, h);
        ctx.fillRect(left + 4, top + 6, w, h);
        ctx.fillStyle = PAPER_TINT[style];
        ctx.fillRect(left, top, w, h);
        ctx.beginPath();
        ctx.rect(left, top, w, h);
        ctx.clip();
        drawPattern(style, x0, y0, x1, y1, left, top, w, h, t);
        drawScribbles(s.seed, style, x0, y0, x1, y1, t);
        if (HAS_HOLES[style]) {
          ctx.beginPath();
          circle(left + 48, top + h * 0.28, 13);
          circle(left + 48, top + h * 0.72, 13);
          ctx.fillStyle = PEN.desk;
          ctx.fill();
          ink('rgba(27, 36, 64, 0.3)', 1.5);
        }
        ctx.restore();
      }
    }
  }

  function blotPath(x, y, r, seed) {
    for (let i = 0; i < 6; i++) {
      const a = noise(seed, i) * TAU;
      const d = i ? r * 0.5 * noise(seed, i + 9) : 0;
      circle(x + Math.cos(a) * d, y + Math.sin(a) * d, i ? r * (0.35 + 0.25 * noise(seed, i + 20)) : r * 0.7);
    }
  }

  // How each desk item looks from above. Called with the origin moved to the item.
  const ITEMS = {
    mug(r) {
      roundRect(r * 0.72, -r * 0.2, r * 0.6, r * 0.4, 10);
      liftShadow(10);
      ctx.fillStyle = PEN.white;
      ctx.fill();
      noShadow();
      ctx.stroke();
      ctx.beginPath();
      blob(0, 0, r, 3);
      liftShadow(12);
      ctx.fill();
      noShadow();
      ctx.stroke();
      ctx.beginPath();
      blob(0, 0, r * 0.8, 5);
      ctx.fillStyle = '#6b4226';
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(-r * 0.15, -r * 0.2, r * 0.42, 3.3, 4.4);
      ink('rgba(255, 255, 255, 0.4)', 4);
    },
    tape(r) {
      ctx.beginPath();
      blob(0, 0, r, 4);
      liftShadow(8);
      ctx.fillStyle = '#ecd98a';
      ctx.fill();
      noShadow();
      ctx.stroke();
      ctx.beginPath();
      blob(0, 0, r * 0.52, 6);
      ctx.fillStyle = '#b89a5a';
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      circle(0, 0, r * 0.76);
      ink('rgba(27, 36, 64, 0.25)', 1.2);
    },
    cookie(r) {
      ctx.beginPath();
      blob(0, 0, r, 8);
      liftShadow(6);
      ctx.fillStyle = '#d9a35b';
      ctx.fill();
      noShadow();
      ctx.stroke();
      ctx.beginPath();
      for (let i = 0; i < 7; i++) {
        const a = noise(8, i) * TAU;
        circle(Math.cos(a) * r * 0.6 * noise(9, i), Math.sin(a) * r * 0.6 * noise(9, i), r * 0.11);
      }
      ctx.fillStyle = '#5a3418';
      ctx.fill();
    },
    sharpener(r) {
      roundRect(-r, -r * 0.62, r * 2, r * 1.24, 6);
      liftShadow(7);
      ctx.fillStyle = '#b9c0cc';
      ctx.fill();
      noShadow();
      ctx.stroke();
      ctx.beginPath();
      circle(-r * 0.4, 0, r * 0.3);
      ctx.fillStyle = PEN.dark;
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(r * 0.1, -r * 0.4);
      ctx.lineTo(r * 0.8, r * 0.4);
      ctx.stroke();
    },
    cap(r) {
      ctx.beginPath();
      poly(0, 0, r, 28, 0, 2, r * 0.9);
      liftShadow(5);
      ctx.fillStyle = PEN.red;
      ctx.fill();
      noShadow();
      ctx.stroke();
      ctx.beginPath();
      circle(0, 0, r * 0.62);
      ink('rgba(255, 255, 255, 0.5)', 2);
    },
    coin(r) {
      ctx.beginPath();
      blob(0, 0, r, 7);
      liftShadow(4);
      ctx.fillStyle = '#e0b33a';
      ctx.fill();
      noShadow();
      ctx.stroke();
      ctx.beginPath();
      circle(0, 0, r * 0.72);
      ink('rgba(138, 90, 0, 0.7)', 1.4);
      ctx.fillStyle = 'rgba(138, 90, 0, 0.9)';
      ctx.font = '700 ' + Math.round(r) + 'px ' + HAND;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('1', 0, 1);
    },
    marble(r) {
      ctx.beginPath();
      circle(0, 0, r);
      liftShadow(5);
      ctx.fillStyle = '#58aecf';
      ctx.fill();
      noShadow();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-r * 0.6, r * 0.2);
      ctx.bezierCurveTo(-r * 0.2, -r * 0.7, r * 0.2, r * 0.7, r * 0.6, -r * 0.2);
      ink('rgba(255, 255, 255, 0.75)', 2.4);
    },
    pin(r) {
      ctx.beginPath();
      circle(0, 0, r);
      liftShadow(6);
      ctx.fillStyle = '#2fa866';
      ctx.fill();
      noShadow();
      ctx.stroke();
      ctx.beginPath();
      circle(-r * 0.25, -r * 0.25, r * 0.3);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
      ctx.fill();
    },
  };

  function forCells(box, pad, visit) {
    for (let cy = Math.floor((box.top - pad) / CELL); cy * CELL < box.bottom + pad; cy++) {
      for (let cx = Math.floor((box.left - pad) / CELL); cx * CELL < box.right + pad; cx++) visit(cx, cy);
    }
  }

  // Coffee spills and sticky ink puddles lie flat on the paper.
  function drawSpills(s, box) {
    ctx.beginPath();
    forCells(box, 0, (cx, cy) => {
      for (const sp of Game.cellAt(s, cx, cy).spills) blotPath(sp.x, sp.y, sp.r, sp.seed);
    });
    ctx.fillStyle = 'rgba(122, 74, 30, 0.2)';
    ctx.fill();
    ink('rgba(122, 74, 30, 0.28)', 3);
    for (const q of s.puddles) {
      ctx.globalAlpha = 0.34 * Math.min(1, q.life / 1.5);
      ctx.beginPath();
      blotPath(q.x, q.y, q.r, q.seed);
      ctx.fillStyle = PEN.dark;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawItems(s, box) {
    forCells(box, 0, (cx, cy) => {
      for (const it of Game.cellAt(s, cx, cy).items) {
        ctx.save();
        ctx.translate(it.x, it.y);
        ctx.rotate(it.turn);
        ctx.strokeStyle = PEN.dark;
        ctx.lineWidth = 2.2;
        ITEMS[it.kind](it.r);
        ctx.restore();
      }
    });
  }

  // Power-up icons, drawn around (0, 0) at roughly 20 units across.
  const ICONS = {
    eraser() {
      ctx.rotate(-0.5);
      roundRect(-17, -10, 34, 20, 5);
      ctx.fillStyle = PEN.eraser;
      ctx.fill();
      ctx.fillStyle = PEN.white;
      ctx.fillRect(-6, -10, 13, 20);
      ink(PEN.eraserEdge, 2);
    },
    magnet() {
      ctx.beginPath();
      ctx.arc(0, -2, 13, Math.PI, 0);
      ctx.lineTo(13, 12);
      ctx.lineTo(6, 12);
      ctx.lineTo(6, -2);
      ctx.arc(0, -2, 6, 0, Math.PI, true);
      ctx.lineTo(-6, 12);
      ctx.lineTo(-13, 12);
      ctx.closePath();
      ctx.fillStyle = PEN.red;
      ctx.fill();
      ink(PEN.dark, 2);
      ctx.fillStyle = PEN.white;
      ctx.fillRect(-13, 7, 7, 5);
      ctx.fillRect(6, 7, 7, 5);
    },
    coffee() {
      ctx.beginPath();
      ctx.moveTo(-11, -4);
      ctx.lineTo(9, -4);
      ctx.lineTo(6, 13);
      ctx.lineTo(-8, 13);
      ctx.closePath();
      ctx.fillStyle = PEN.white;
      ctx.fill();
      ink(PEN.dark, 2);
      ctx.beginPath();
      ctx.arc(10, 3, 5, -1.3, 1.5);
      ctx.moveTo(-5, -8);
      ctx.quadraticCurveTo(-8, -12, -4, -16);
      ctx.moveTo(3, -8);
      ctx.quadraticCurveTo(0, -12, 4, -16);
      ink('#6b4226', 2);
    },
    clock() {
      ctx.beginPath();
      circle(0, 2, 13);
      ctx.fillStyle = PEN.white;
      ctx.fill();
      ctx.moveTo(0, 2);
      ctx.lineTo(0, -7);
      ctx.moveTo(0, 2);
      ctx.lineTo(6, 5);
      ctx.moveTo(-4, -15);
      ctx.lineTo(4, -15);
      ink(PEN.dark, 2.2);
    },
    plaster() {
      ctx.rotate(-0.6);
      roundRect(-17, -7, 34, 14, 7);
      ctx.fillStyle = '#f0c9a0';
      ctx.fill();
      ink('#9a6a3a', 2);
      ctx.fillStyle = PEN.white;
      ctx.fillRect(-6, -7, 12, 14);
      ctx.strokeRect(-6, -7, 12, 14);
    },
    sticker() {
      ctx.beginPath();
      poly(0, 0, 16, 10, -Math.PI / 2, 1, 7);
      ctx.fillStyle = PEN.star;
      ctx.fill();
      ink(PEN.white, 5);
      ink(PEN.starEdge, 1.8);
    },
    // the power-ups that belong to a piece of the map
    chalk() {
      ctx.rotate(-0.6);
      roundRect(-16, -5, 32, 10, 3);
      ctx.fillStyle = PEN.white;
      ctx.fill();
      ink(PEN.dark, 2);
    },
    compass() {
      ctx.beginPath();
      ctx.moveTo(0, -12);
      ctx.lineTo(-9, 14);
      ctx.moveTo(0, -12);
      ctx.lineTo(9, 14);
      circle(0, -13, 3);
      ink('#4a5a78', 2.6);
      ctx.beginPath();
      ctx.arc(0, 4, 12, 0.5, 2.6);
      ink(PEN.blue, 1.6);
    },
    cape() {
      ctx.beginPath();
      ctx.moveTo(-9, -13);
      ctx.lineTo(9, -13);
      ctx.lineTo(15, 12);
      ctx.lineTo(5, 7);
      ctx.lineTo(-4, 13);
      ctx.lineTo(-15, 9);
      ctx.closePath();
      ctx.fillStyle = PEN.red;
      ctx.fill();
      ink(PEN.dark, 2);
    },
    torch() {
      ctx.rotate(0.5);
      ctx.beginPath();
      ctx.moveTo(-8, -6);
      ctx.lineTo(8, -6);
      ctx.lineTo(4.5, 0);
      ctx.lineTo(4.5, 15);
      ctx.lineTo(-4.5, 15);
      ctx.lineTo(-4.5, 0);
      ctx.closePath();
      ctx.fillStyle = '#b9c0cc';
      ctx.fill();
      ink(PEN.dark, 2);
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.lineTo(0, -17);
      ctx.moveTo(-7, -10);
      ctx.lineTo(-11, -15);
      ctx.moveTo(7, -10);
      ctx.lineTo(11, -15);
      ink('#e0a400', 2.4);
    },
    bubble() {
      ctx.beginPath();
      for (let i = 0; i < 9; i++) circle(-10 + (i % 3) * 10, -10 + Math.floor(i / 3) * 10, 4.2);
      ctx.fillStyle = '#cdeaf5';
      ctx.fill();
      ink('#3c8fb3', 1.6);
    },
    sharpener() {
      ctx.rotate(-0.4);
      roundRect(-15, -9, 30, 18, 4);
      ctx.fillStyle = '#b9c0cc';
      ctx.fill();
      ink(PEN.dark, 2);
      ctx.beginPath();
      circle(-6, 0, 4.5);
      ctx.fillStyle = PEN.dark;
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(2, -6);
      ctx.lineTo(12, 6);
      ink(PEN.dark, 2);
    },
    shower() {
      ctx.beginPath();
      poly(-7, 6, 9, 10, -Math.PI / 2, 1, 4);
      poly(8, 3, 7, 10, -1.2, 2, 3.2);
      poly(0, -9, 8, 10, -1.9, 3, 3.6);
      ctx.fillStyle = PEN.star;
      ctx.fill();
      ink(PEN.starEdge, 1.6);
    },
  };
  const POWER_COLOR = {
    eraser: PEN.eraserEdge, magnet: PEN.red, coffee: '#6b4226', clock: PEN.dark, plaster: '#9a6a3a', sticker: PEN.starEdge,
    chalk: PEN.dark, compass: '#4a5a78', cape: PEN.red, torch: '#a87a00', bubble: '#3c8fb3', sharpener: '#5b6477', shower: PEN.starEdge,
  };

  function drawIcon(kind, x, y, size) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size, size);
    ctx.beginPath();
    ICONS[kind]();
    ctx.restore();
  }

  function drawPickups(s, now) {
    for (const k of s.pickups) {
      if (k.life < 6 && Math.floor(now / 160) % 2) continue;      // blinks before it disappears
      const bob = Math.sin(now / 300 + k.x) * 3;
      ctx.beginPath();
      circle(k.x, k.y, 27);
      liftShadow(6);
      ctx.fillStyle = PEN.white;
      ctx.fill();
      noShadow();
      ctx.setLineDash([6, 5]);
      ink(POWER_COLOR[k.kind], 2.4);
      ctx.setLineDash([]);
      drawIcon(k.kind, k.x, k.y + bob, 1);
    }
  }

  // ---- doodles -----------------------------------------------------------------------------------
  // Every kind is drawn from its `look` in data.js: an outline shape, a pen colour and a few extras.

  const KINDS = Object.keys(ENEMIES);
  const DRAW_ORDER = KINDS.slice().sort((a, b) => ENEMIES[a].r - ENEMIES[b].r);   // big ones on top
  const SHADE = {};
  const buckets = {};
  for (const type of KINDS) {
    SHADE[type] = ENEMIES[type].look.pale ? PEN.white : tint(ENEMIES[type].look.color, 0.2);
    buckets[type] = { plain: [], hit: [], odd: [] };
  }

  // Which way a doodle is pointing: where it is going, or else at the plane.
  function facing(e, p) {
    if (Math.abs(e.vx) + Math.abs(e.vy) > 8) return Math.atan2(e.vy, e.vx);
    return Math.atan2(p.y - e.y, p.x - e.x);
  }

  function outline(e, look, seed, t, face) {
    const r = e.r;
    switch (look.shape) {
      case 'poly': {
        const size = look.corners === 3 ? 1.35 : look.corners === 4 ? 1.2 : 1.1;
        const turn = look.face ? face : (look.turn || 0) + (look.spin ? t * look.spin + e.id : 0);
        poly(e.x, e.y, r * size, look.corners, turn, seed, 0);
        break;
      }
      case 'star':
        poly(e.x, e.y, r * 1.25, look.corners * 2, (look.spin ? t * look.spin : 0) + e.id, seed, r * 1.25 * look.inner);
        break;
      case 'arrow': outlineOf(ARROW, e.x, e.y, r, face, seed); break;
      case 'chevron': outlineOf(CHEVRON, e.x, e.y, r, face, seed); break;
      case 'ghost': outlineOf(GHOST, e.x, e.y, r * 1.05, 0, seed); break;
      case 'horseshoe':
        ctx.moveTo(e.x + Math.cos(face + 0.9) * r * 1.2, e.y + Math.sin(face + 0.9) * r * 1.2);
        ctx.arc(e.x, e.y, r * 1.2, face + 0.9, face - 0.9 + TAU);
        ctx.arc(e.x, e.y, r * 0.55, face - 0.9 + TAU, face + 0.9, true);
        ctx.closePath();
        break;
      default: blob(e.x, e.y, r, seed);
    }
  }

  // Diagonal strokes on the lower-right side, the way you shade a doodle with a pen.
  function hatch(e, count) {
    const span = e.r * 0.62;
    for (let i = 0; i < count; i++) {
      const k = (i + 0.5) / count;
      const half = span * (1 - k) * 0.9 + 1;
      ctx.moveTo(e.x + k * span - half, e.y + k * span + half);
      ctx.lineTo(e.x + k * span + half, e.y + k * span - half);
    }
  }

  // The little extras that tell the kinds apart: fuses, legs, wings, shells...
  function decorate(e, look, face, t) {
    const x = e.x, y = e.y, r = e.r;
    const cos = Math.cos(face), sin = Math.sin(face);
    switch (look.decor) {
      case 'wave':
        for (let i = 0; i <= 6; i++) {
          const px = x - r * 0.6 + i * r * 0.2;
          const py = y + r * 0.45 + (i % 2 ? -1 : 1) * r * 0.12;
          if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
        }
        break;
      case 'feet':
        ctx.moveTo(x - r * 0.5, y + r * 0.8); ctx.lineTo(x - r, y + r * 1.3);
        ctx.moveTo(x + r * 0.5, y + r * 0.8); ctx.lineTo(x + r, y + r * 1.3);
        break;
      case 'snout': circle(x + cos * r, y + sin * r, r * 0.34); break;
      case 'spiral':
        for (let i = 0; i <= 14; i++) {
          const a = i * 0.75 + e.id;
          const d = (i / 14) * r * 0.78;
          if (i) ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d); else ctx.moveTo(x, y);
        }
        break;
      case 'wings': {
        const flap = Math.sin(t * 30 + e.id) * 0.4;
        for (let side = -1; side <= 1; side += 2) {
          ctx.moveTo(x + side * r * 0.8, y);
          ctx.lineTo(x + side * r * 2, y - r * (0.9 + flap));
          ctx.lineTo(x + side * r * 1.9, y + r * 0.2);
          ctx.closePath();
        }
        break;
      }
      case 'fuse': {
        const sx = x + r * 0.7, sy = y - r * 1.5;
        ctx.moveTo(x, y - r);
        ctx.quadraticCurveTo(x + r * 0.2, y - r * 1.6, sx, sy);
        ctx.moveTo(sx - 3, sy - 3); ctx.lineTo(sx + 3, sy + 3);
        ctx.moveTo(sx + 3, sy - 3); ctx.lineTo(sx - 3, sy + 3);
        break;
      }
      case 'shine':
        ctx.moveTo(x + Math.cos(3.5) * r * 0.6, y + Math.sin(3.5) * r * 0.6);
        ctx.arc(x, y, r * 0.6, 3.5, 4.6);
        break;
      case 'bricks':
        ctx.moveTo(x - r * 0.8, y); ctx.lineTo(x + r * 0.8, y);
        ctx.moveTo(x, y - r * 0.8); ctx.lineTo(x, y);
        ctx.moveTo(x - r * 0.4, y); ctx.lineTo(x - r * 0.4, y + r * 0.8);
        ctx.moveTo(x + r * 0.4, y); ctx.lineTo(x + r * 0.4, y + r * 0.8);
        break;
      case 'tail':
        for (let off = -0.5; off <= 0.5; off += 0.5) {
          const len = 2.6 - Math.abs(off);
          ctx.moveTo(x - cos * r - sin * off * r, y - sin * r + cos * off * r);
          ctx.lineTo(x - cos * r * len - sin * off * r, y - sin * r * len + cos * off * r);
        }
        break;
      case 'legs':
        for (let i = -1; i <= 1; i++) {
          for (let side = -1; side <= 1; side += 2) {
            ctx.moveTo(x + side * r * 0.8, y + i * r * 0.4);
            ctx.lineTo(x + side * r * 1.6, y + i * r * 0.75 - r * 0.2);
          }
        }
        break;
      case 'rays':
        for (let i = 0; i < 8; i++) {
          const a = (i * TAU) / 8 + t * 2;
          ctx.moveTo(x + Math.cos(a) * r * 1.3, y + Math.sin(a) * r * 1.3);
          ctx.lineTo(x + Math.cos(a) * r * 1.7, y + Math.sin(a) * r * 1.7);
        }
        break;
      case 'rings': circle(x, y, r * 0.6); circle(x, y, r * 0.28); break;
      case 'spokes':
        for (let i = 0; i < 4; i++) {
          const a = (i * Math.PI) / 4;
          ctx.moveTo(x - Math.cos(a) * r * 0.75, y - Math.sin(a) * r * 0.75);
          ctx.lineTo(x + Math.cos(a) * r * 0.75, y + Math.sin(a) * r * 0.75);
        }
        break;
      case 'antennae':
        for (let side = -0.5; side <= 0.5; side += 1) {
          ctx.moveTo(x + Math.cos(face + side) * r, y + Math.sin(face + side) * r);
          ctx.lineTo(x + Math.cos(face + side) * r * 1.8, y + Math.sin(face + side) * r * 1.8);
        }
        break;
      case 'stripe': ctx.moveTo(x - r * 0.75, y); ctx.lineTo(x + r * 0.75, y); break;
      case 'drips':
        for (let off = -0.5; off <= 0.5; off += 0.5) {
          ctx.moveTo(x + off * r, y + r * 0.9);
          ctx.lineTo(x + off * r, y + r * (1.3 + 0.25 * noise(e.id, off * 2 + 3)));
        }
        break;
      case 'cross':
        ctx.moveTo(x - r * 0.4, y + r * 0.4); ctx.lineTo(x + r * 0.4, y + r * 0.4);
        ctx.moveTo(x, y); ctx.lineTo(x, y + r * 0.8);
        break;
      case 'dots':
        for (let i = 0; i < 4; i++) circle(x + (i % 2 ? 0.45 : -0.45) * r, y + (i < 2 ? 0.75 : 0.35) * r, 1.3);
        break;
    }
  }

  // Outline, shading and extras for all doodles of one kind. `odd` ones (faded, faint or
  // still being sketched) are drawn one by one because each has its own transparency.
  function paintKind(type, plain, hit, odd, p, boil, t) {
    const look = ENEMIES[type].look;
    ctx.strokeStyle = look.color;
    ctx.lineWidth = look.line || 2.2;
    if (look.dashed) ctx.setLineDash([6, 4]);
    if (plain.length) {
      ctx.beginPath();
      for (const e of plain) outline(e, look, e.id * 7 + boil, t, facing(e, p));
      ctx.fillStyle = SHADE[type];
      ctx.fill();
      ctx.stroke();
    }
    if (hit.length) {
      ctx.beginPath();
      for (const e of hit) outline(e, look, e.id * 7 + boil, t, facing(e, p));
      ctx.fillStyle = look.color;       // a doodle that was just hit is filled in solid for a moment
      ctx.fill();
      ctx.stroke();
    }
    for (const e of odd) {
      ctx.globalAlpha = e.sketch > 0 ? 0.5 : e.ghost ? 0.28 : Math.max(0.1, Math.min(1, (330 - Math.hypot(p.x - e.x, p.y - e.y)) / 160));
      if (e.sketch > 0) ctx.setLineDash([4, 5]);
      ctx.beginPath();
      outline(e, look, e.id * 7 + boil, t, facing(e, p));
      ctx.fillStyle = SHADE[type];
      ctx.fill();
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
    if ((look.decor || look.hatch) && plain.length + hit.length) {
      ctx.beginPath();
      for (const list of [plain, hit]) {
        for (const e of list) {
          if (look.hatch && list === plain) hatch(e, look.hatch);
          if (look.decor) decorate(e, look, facing(e, p), t);
        }
      }
      ink(look.decor === 'cross' ? PEN.red : look.color, look.decor === 'cross' ? 3.4 : 1.4);
    }
  }

  // Adds the eyes (and angry brows) of one doodle to the current paths. Eyes follow the plane.
  function facePath(e, look, p, brows) {
    const dx = p.x - e.x;
    const dy = p.y - e.y;
    const d = Math.hypot(dx, dy) || 1;
    const ux = dx / d, uy = dy / d;
    const cx = e.x + ux * e.r * 0.3;
    const cy = e.y + uy * e.r * 0.3;
    const dot = Math.max(1.7, e.r * (look.bigEyes ? 0.2 : look.eyes === 1 ? 0.2 : 0.13));
    if (look.eyes === 1) {
      circle(cx, cy, dot);
      return;
    }
    const spread = e.r * (look.bigEyes ? 0.45 : 0.34);
    for (let side = -1; side <= 1; side += 2) {
      const ex = cx - uy * spread * side;
      const ey = cy + ux * spread * side;
      circle(ex, ey, dot);
      if (look.brows) {
        brows.moveTo(ex - uy * side * dot * 2.4 - ux * dot * 2.8, ey + ux * side * dot * 2.4 - uy * dot * 2.8);
        brows.lineTo(ex + uy * side * dot * 0.9 - ux * dot * 1.3, ey - ux * side * dot * 0.9 - uy * dot * 1.3);
      }
    }
  }

  function drawEnemies(s, box, boil, t) {
    const p = s.player;
    for (const type of KINDS) {
      buckets[type].plain.length = 0;
      buckets[type].hit.length = 0;
      buckets[type].odd.length = 0;
    }
    for (const e of s.enemies) {
      const pad = e.r * 2;
      if (!e.awake || e.x < box.left - pad || e.x > box.right + pad || e.y < box.top - pad || e.y > box.bottom + pad) continue;
      const b = buckets[e.type];
      if (e.ghost || e.sketch > 0 || e.def.faint) b.odd.push(e);
      else if (e.flash > 0) b.hit.push(e);
      else b.plain.push(e);
    }

    // Warnings first, so they sit underneath: charge lines, aim lines, blink targets, aura rings.
    ctx.setLineDash([8, 7]);
    ctx.beginPath();
    for (const e of s.enemies) {
      if (e.aimT > 0) {
        ctx.moveTo(e.x, e.y);
        ctx.lineTo(e.x + Math.cos(e.aim) * 700, e.y + Math.sin(e.aim) * 700);
      } else if (e.mode === 'windup' && e.def.move === 'charge') {
        const c = e.def.charge || { dash: 4.5, time: 0.55 };
        ctx.moveTo(e.x, e.y);
        ctx.lineTo(e.x + e.dirX * e.speed * c.dash * c.time, e.y + e.dirY * e.speed * c.dash * c.time);
      } else if (e.mode === 'windup' && e.def.move === 'blink') {
        circle(e.teleX, e.teleY, e.r + 6);
      }
    }
    ink('rgba(215, 38, 61, 0.6)', 2.5);
    ctx.beginPath();
    for (const e of s.enemies) {
      const zone = e.def.aura || e.def.pull;
      if (zone && e.sketch <= 0) circle(e.x, e.y, zone.radius);
    }
    ink('rgba(70, 82, 122, 0.25)', 1.5);
    ctx.setLineDash([]);

    for (const type of DRAW_ORDER) {
      const b = buckets[type];
      if (b.plain.length || b.hit.length || b.odd.length) paintKind(type, b.plain, b.hit, b.odd, p, boil, t);
    }

    const brows = new Path2D();
    ctx.beginPath();
    for (const type of DRAW_ORDER) {
      const look = ENEMIES[type].look;
      if (!look.eyes) continue;
      for (const e of buckets[type].plain) facePath(e, look, p, brows);
      for (const e of buckets[type].hit) facePath(e, look, p, brows);
    }
    ctx.fillStyle = PEN.dark;
    ctx.fill();
    ctx.strokeStyle = PEN.dark;
    ctx.lineWidth = 2.4;
    ctx.stroke(brows);

    // Armour plates show as a second outline; bosses get a health bar.
    ctx.beginPath();
    for (const e of s.enemies) {
      if (e.plates > 0) circle(e.x, e.y, e.r * 1.5);
    }
    ink('rgba(27, 36, 64, 0.55)', 2);
    for (const e of s.enemies) {
      if (!e.def.boss) continue;
      const x = e.x - e.r;
      const y = e.y - e.r * 1.3 - 18;
      ctx.fillStyle = PEN.white;
      ctx.fillRect(x, y, e.r * 2, 9);
      ctx.fillStyle = PEN.red;
      ctx.fillRect(x, y, e.r * 2 * Math.max(0, e.hp / e.maxHp), 9);
      ctx.strokeStyle = PEN.dark;
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, e.r * 2, 9);
    }
  }

  // ---- stars, ink, gadgets and the plane ------------------------------------------------------------

  const tilt = new WeakMap();   // each gold star keeps the angle it was "drawn" at

  function drawGems(s, box) {
    ctx.beginPath();
    for (const g of s.gems) {
      if (g.kind !== 'xp' || g.x < box.left - 20 || g.x > box.right + 20 || g.y < box.top - 20 || g.y > box.bottom + 20) continue;
      let angle = tilt.get(g);
      if (angle === undefined) {
        angle = -Math.PI / 2 + (Math.random() - 0.5) * 0.9;
        tilt.set(g, angle);
      }
      const size = g.value >= 10 ? 14 : g.value >= 3 ? 10.5 : 8;
      poly(g.x, g.y, size, 10, angle, 0, size * 0.45);
    }
    for (const e of s.enemies) {
      if (!e.awake) poly(e.x, e.y, 8, 10, -Math.PI / 2 + 0.2, 0, 3.6);   // a Fake Star, still pretending
    }
    ctx.fillStyle = PEN.star;
    ctx.fill();
    ink(PEN.starEdge, 1.6);

    ctx.beginPath();
    for (const g of s.gems) {
      if (g.kind === 'heal') heartPath(g.x, g.y, 10);
    }
    ctx.fillStyle = PEN.heart;
    ctx.fill();
    ink(PEN.red, 2);
  }

  function drawTrails(s, fx) {
    const p = s.player;
    if (s.trail.length > 1) {
      ctx.beginPath();
      ctx.moveTo(s.trail[0].x, s.trail[0].y);
      for (let i = 1; i < s.trail.length; i++) ctx.lineTo(s.trail[i].x, s.trail[i].y);
      ctx.lineTo(p.x, p.y);
      ink('rgba(255, 233, 60, 0.5)', 26);
    }
    if (fx.trail.length > 1) {
      ctx.beginPath();
      ctx.moveTo(fx.trail[0].x, fx.trail[0].y);
      for (let i = 1; i < fx.trail.length; i++) ctx.lineTo(fx.trail[i].x, fx.trail[i].y);
      ctx.lineTo(p.x, p.y);
      ctx.setLineDash([8, 10]);
      ctx.lineDashOffset = fx.trailShift % 18;   // keeps the dashes still on the page as the tail shortens
      ink(PEN.pencil, 2);
      ctx.setLineDash([]);
    }
  }

  // Ink stains, stamp prints and pencil scribbles left on the page.
  function drawMarks(fx) {
    for (const m of fx.stains) {
      ctx.globalAlpha = 0.2 * Math.min(1, m.life / 2.5);
      ctx.fillStyle = m.color;
      ctx.beginPath();
      blotPath(m.x, m.y, m.r * 1.2, m.seed);
      ctx.fill();
    }
    for (const m of fx.marks) {
      ctx.globalAlpha = 0.55 * Math.min(1, m.life / 2);
      if (m.kind === 'stamp') {
        ctx.beginPath();
        circle(m.x, m.y, m.r);
        circle(m.x, m.y, m.r - 9);
        ink(PEN.red, 3);
        ctx.save();
        ctx.translate(m.x, m.y);
        ctx.rotate(-0.3);
        ctx.fillStyle = PEN.red;
        ctx.font = '700 ' + Math.round(m.r * 0.5) + 'px ' + HAND;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('OK!', 0, 0);
        ctx.restore();
      } else {
        ctx.beginPath();
        for (let i = 0; i < 9; i++) {
          const a = noise(m.seed, i) * TAU;
          const d = m.r * (0.3 + 0.7 * noise(m.seed, i + 30));
          if (i) ctx.lineTo(m.x + Math.cos(a) * d, m.y + Math.sin(a) * d);
          else ctx.moveTo(m.x, m.y);
        }
        ink('#5b6477', 2.2);
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawHazards(s, now) {
    const pulse = 0.5 + 0.5 * Math.sin(now / 60);
    ctx.setLineDash([7, 6]);
    for (const b of s.blasts) {       // a bomb about to go off, or a blob of ink rain on its way down
      ctx.beginPath();
      circle(b.x, b.y, b.r);
      if (b.ink) {
        ctx.fillStyle = 'rgba(27, 36, 64, ' + (0.08 + 0.08 * pulse).toFixed(3) + ')';
        ctx.fill();
        ink('rgba(255, 253, 246, 0.85)', 5);      // a pale edge, so the ring also shows in the dark
        ink(PEN.dark, 2.5);
        ctx.beginPath();                          // its shadow grows as it comes down
        circle(b.x, b.y, b.r * 0.85 * Math.max(0, 1 - b.delay / 0.9));
        ctx.fillStyle = 'rgba(27, 36, 64, 0.3)';
        ctx.fill();
        continue;
      }
      ctx.fillStyle = 'rgba(215, 38, 61, ' + (0.08 + 0.12 * pulse).toFixed(3) + ')';
      ctx.fill();
      ink(PEN.red, 2.5);
    }
    ctx.beginPath();
    for (const k of s.strikes) circle(k.x, k.y, k.r * (1 - k.delay));
    ink('rgba(70, 82, 122, 0.7)', 2);
    ctx.setLineDash([]);
  }

  // Adds a short dash behind every shot that passes the `wanted` test to the current path.
  function dashes(s, wanted) {
    ctx.beginPath();
    for (const b of s.bullets) {
      if (!wanted(b)) continue;
      ctx.moveTo(b.x - b.vx * 0.028, b.y - b.vy * 0.028);
      ctx.lineTo(b.x, b.y);
    }
  }

  function drawShots(s) {
    if (s.bullets.length) {
      const size = s.player.shotSize;
      // A pale edge first, so the ink also shows on the dark pieces of the map.
      dashes(s, (b) => !b.chalk);
      ink('rgba(255, 253, 246, 0.85)', 3.4 * size + 3);
      dashes(s, (b) => !b.chalk && !b.crit);
      ink(PEN.blue, 3.4 * size);
      dashes(s, (b) => !b.chalk && b.crit);
      ink(PEN.red, 4.4 * size);
      dashes(s, (b) => b.chalk);          // Chalk: thick white sticks
      ink(PEN.dark, 8 * size + 4);
      ink(PEN.white, 8 * size);
    }
    if (s.pellets.length) {
      ctx.beginPath();
      for (const q of s.pellets) circle(q.x, q.y, q.r);
      ctx.fillStyle = PEN.ink;
      ctx.fill();
      ink(PEN.white, 3.2);
      ink(PEN.dark, 1.6);
    }
  }

  function drawEffects(fx) {
    for (const d of fx.drops) {
      ctx.fillStyle = d.color;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.size * (d.life / d.max), 0, TAU);
      ctx.fill();
    }
    for (const g of fx.rings) {
      const k = 1 - g.life / g.max;
      ctx.globalAlpha = 1 - k;
      ctx.beginPath();
      circle(g.x, g.y, g.r * (0.25 + 0.75 * Math.sqrt(k)));
      ink(g.color, g.width || 3);
    }
    ctx.globalAlpha = 1;
  }

  function drawPencils(s) {
    for (const k of s.strikes) {       // Pencil Rain on its way down
      const fall = (k.delay / 0.45) * 260;
      ctx.save();
      ctx.translate(k.x, k.y - fall);
      ctx.rotate(0.25);
      liftShadow(8);
      ctx.fillStyle = '#f2c230';
      ctx.fillRect(-4, -52, 8, 40);
      noShadow();
      ctx.beginPath();
      ctx.moveTo(-4, -12);
      ctx.lineTo(0, 0);
      ctx.lineTo(4, -12);
      ctx.closePath();
      ctx.fillStyle = '#e8c9a0';
      ctx.fill();
      ctx.strokeStyle = PEN.dark;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.strokeRect(-4, -52, 8, 40);
      ctx.fillStyle = PEN.eraser;
      ctx.fillRect(-4, -58, 8, 6);
      ctx.restore();
    }
  }

  function drawErasers(s) {
    for (const spot of Game.orbitals(s)) {
      ctx.save();
      ctx.translate(spot.x, spot.y);
      ctx.rotate(spot.angle + Math.PI / 2);
      roundRect(-13, -8, 26, 16, 4);
      liftShadow(6);
      ctx.fillStyle = PEN.eraser;
      ctx.fill();
      noShadow();
      ctx.fillStyle = PEN.white;
      ctx.fillRect(-5, -8, 10, 16);
      ctx.strokeStyle = PEN.eraserEdge;
      ctx.lineWidth = 2;
      ctx.strokeRect(-5, -8, 10, 16);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Every plane is an outline [x, y, x, y, ...] with its nose along +x, and fold lines as pairs of points.
  const HULL = {
    plane:  [21, 0, -13, -13, -7, 0, -13, 13],
    glider: [18, 0, -5, -22, -12, -18, -7, 0, -12, 18, -5, 22],
    needle: [26, 0, -14, -7.5, -9, 0, -14, 7.5],
    crane:  [26, 0, 10, -2.5, 4, -6, -10, -22, -7, -5, -22, 0, -7, 5, -10, 22, 4, 6, 10, 2.5],
    teller: [20, 0, 0, -17, -16, 0, 0, 17],
    rocket: [25, 0, 13, -7.5, -9, -7.5, -18, -15, -14, 0, -18, 15, -9, 7.5, 13, 7.5],
  };
  const FOLDS = {
    plane:  [21, 0, -7, 0, 21, 0, -12, -5.5, 21, 0, -12, 5.5],
    glider: [18, 0, -7, 0, 18, 0, -10, -8, 18, 0, -10, 8],
    needle: [26, 0, -9, 0, 26, 0, -13, -3.4, 26, 0, -13, 3.4],
    crane:  [26, 0, -22, 0, 2, 0, -10, -22, 2, 0, -10, 22],
    teller: [20, 0, -16, 0, 0, -17, 0, 17, 10, -8.5, -8, -8.5, -8, -8.5, -8, 8.5, -8, 8.5, 10, 8.5, 10, 8.5, 10, -8.5],
    rocket: [13, -7.5, 13, 7.5, -9, -7.5, -9, 7.5],
  };
  const TELLER_DOTS = [13.3, 0, PEN.red, 0.7, -11.3, '#2fa866', -10.7, 0, PEN.star, 0.7, 11.3, PEN.blue];
  const PLANE_PEN = {};
  for (const plane of Game.PLANES) PLANE_PEN[plane.id] = plane.pen;

  // Paints one of the planes around (0, 0). A locked one is only a pencil outline.
  function paintPlane(id, now, locked) {
    const pen = PLANE_PEN[id];
    const hull = HULL[id];
    if (id === 'rocket' && !locked) {         // the flame, tucked under the tail
      ctx.beginPath();
      ctx.moveTo(-12, -5);
      ctx.lineTo(-27 - Math.sin(now / 45) * 3, 0);
      ctx.lineTo(-12, 5);
      ctx.closePath();
      ctx.fillStyle = PEN.star;
      ctx.fill();
      ink(PEN.red, 1.4);
    }
    ctx.beginPath();
    for (let i = 0; i < hull.length; i += 2) {
      if (i) ctx.lineTo(hull[i], hull[i + 1]);
      else ctx.moveTo(hull[i], hull[i + 1]);
    }
    ctx.closePath();
    if (locked) {
      ctx.fillStyle = 'rgba(70, 82, 122, 0.12)';
      ctx.fill();
      ctx.setLineDash([5, 4]);
      ink(PEN.pencil, 1.8);
      ctx.setLineDash([]);
      return;
    }
    liftShadow(9);
    ctx.fillStyle = PEN.white;
    ctx.fill();
    noShadow();
    ink(pen, 2.2);
    const folds = FOLDS[id];
    ctx.beginPath();
    for (let i = 0; i < folds.length; i += 4) {
      ctx.moveTo(folds[i], folds[i + 1]);
      ctx.lineTo(folds[i + 2], folds[i + 3]);
    }
    ink(pen, 1);
    if (id === 'teller') {                    // a coloured dot under each flap
      for (let i = 0; i < TELLER_DOTS.length; i += 3) {
        ctx.beginPath();
        circle(TELLER_DOTS[i], TELLER_DOTS[i + 1], 2.4);
        ctx.fillStyle = TELLER_DOTS[i + 2];
        ctx.fill();
      }
    } else if (id === 'rocket') {             // a round window
      ctx.beginPath();
      circle(3, 0, 3.8);
      ctx.fillStyle = tint(pen, 0.3);
      ctx.fill();
      ink(pen, 1.4);
    }
  }

  function drawPlane(s, fx, now, dt) {
    const p = s.player;
    // Ease the nose toward the current target instead of snapping to it.
    const turn = Math.atan2(Math.sin(p.aim - fx.planeAngle), Math.cos(p.aim - fx.planeAngle));
    fx.planeAngle += turn * Math.min(1, dt * 16);

    if (p.compass > 0) {                      // Compass: the arm that sweeps around the plane
      const tipX = p.x + Math.cos(p.compassAngle) * 190;
      const tipY = p.y + Math.sin(p.compassAngle) * 190;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 190, p.compassAngle - 0.9, p.compassAngle);
      ink('rgba(36, 56, 184, 0.28)', 3);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(tipX, tipY);
      ink(PEN.white, 7);
      ink('#4a5a78', 4);
      ctx.beginPath();
      circle(tipX, tipY, 5);
      ctx.fillStyle = PEN.dark;
      ctx.fill();
    }
    for (let i = 0; i < p.bubbles; i++) {     // Bubble Wrap: one bubble for every hit it will still take
      const a = now / 500 + (i * TAU) / 3;
      ctx.beginPath();
      circle(p.x + Math.cos(a) * 30, p.y + Math.sin(a) * 30, 7);
      ctx.fillStyle = 'rgba(205, 234, 245, 0.85)';
      ctx.fill();
      ink('#3c8fb3', 1.6);
    }
    if (p.shield > 0 && p.shieldT <= 0) {     // Laminate, ready to block
      ctx.beginPath();
      circle(p.x, p.y, 30);
      ctx.fillStyle = 'rgba(120, 170, 255, 0.14)';
      ctx.fill();
      ink('rgba(36, 56, 184, 0.5)', 2.2);
    }
    ctx.save();
    if (p.invuln > 0 && Math.floor(now / 80) % 2 === 0) ctx.globalAlpha = 0.35;
    ctx.translate(p.x, p.y);
    ctx.rotate(fx.planeAngle);
    ctx.scale(1.3, 1.3);      // drawn a little larger than its hitbox, which keeps near misses forgiving
    if (p.cape > 0) {                         // Cape, flapping behind
      const flap = Math.sin(now / 70) * 4;
      ctx.beginPath();
      ctx.moveTo(-5, -5);
      ctx.lineTo(-34, -12 + flap);
      ctx.lineTo(-27, flap * 0.5);
      ctx.lineTo(-36, 12 - flap);
      ctx.lineTo(-5, 5);
      ctx.closePath();
      ctx.fillStyle = PEN.red;
      ctx.fill();
      ink(PEN.dark, 1.6);
    }
    paintPlane(p.plane, now, false);
    ctx.restore();
  }

  function drawTexts(fx) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = 'rgba(255, 253, 246, 0.8)';     // a pale edge keeps the words readable on dark sheets
    ctx.lineWidth = 3;
    for (const t of fx.texts) {
      ctx.font = '700 ' + (t.size || 17) + 'px ' + HAND;
      ctx.globalAlpha = Math.min(1, t.life / 0.3);
      ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.globalAlpha = 1;
  }

  // Pointers at the edge of the screen toward power-ups and bosses that are out of view.
  function drawArrows(s, view, now) {
    const p = s.player;
    const halfW = view.w / 2;
    const halfH = view.h / 2;
    const point = (wx, wy, kind, color) => {
      const dx = (wx - p.x) * view.scale;
      const dy = (wy - p.y) * view.scale;
      if (Math.abs(dx) < halfW - 12 && Math.abs(dy) < halfH - 12) return;
      const roomY = dy < 0 ? halfH - 84 : halfH - 36;      // stay clear of the HUD at the top
      const k = Math.min((halfW - 36) / Math.abs(dx || 1e-6), roomY / Math.abs(dy || 1e-6));
      const x = halfW + dx * k;
      const y = halfH + dy * k;
      const a = Math.atan2(dy, dx);
      ctx.beginPath();
      circle(x, y, 19);
      ctx.fillStyle = PEN.white;
      ctx.fill();
      ink(color, 2.2);
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * 31, y + Math.sin(a) * 31);
      ctx.lineTo(x + Math.cos(a + 0.5) * 21, y + Math.sin(a + 0.5) * 21);
      ctx.lineTo(x + Math.cos(a - 0.5) * 21, y + Math.sin(a - 0.5) * 21);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      if (kind) {
        drawIcon(kind, x, y, 0.62);
      } else {
        ctx.fillStyle = color;
        ctx.font = '700 22px ' + HAND;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('!', x, y + 1);
      }
    };
    for (const k of s.pickups) {
      if (k.life > 6 || Math.floor(now / 160) % 2 === 0) point(k.x, k.y, k.kind, POWER_COLOR[k.kind]);
    }
    for (const e of s.enemies) {
      if (e.def.boss) point(e.x, e.y, null, PEN.dark);
    }
  }

  // In the dark, only their eyes and their ink give the doodles away.
  const NIGHT_EYES = { eyes: 2 };
  let dark = 0;               // how far the darkness of the Night sky has closed in, 0 to 1

  function drawGlow(s, box) {
    const unused = new Path2D();
    ctx.beginPath();
    for (const e of s.enemies) {
      if (!e.awake || e.sketch > 0 || e.x < box.left || e.x > box.right || e.y < box.top || e.y > box.bottom) continue;
      facePath(e, e.def.look.eyes === 1 ? e.def.look : NIGHT_EYES, s.player, unused);
    }
    ctx.fillStyle = '#fff3a8';
    ctx.fill();
    if (s.pellets.length) {
      ctx.beginPath();
      for (const q of s.pellets) circle(q.x, q.y, q.r);
      ctx.fillStyle = '#ff7a7a';
      ctx.fill();
    }
  }

  // ---- one frame -------------------------------------------------------------------------------------

  // frame: { ctx, canvas, state, view, fx, stick, now, dt, calm }
  function render(frame) {
    const s = frame.state;
    const p = s.player;
    const view = frame.view;
    const fx = frame.fx;
    const frozen = s.freeze > 0;
    const still = frame.calm || frozen;
    const boil = still ? 0 : Math.floor(frame.now / 170);     // doodles get "redrawn" a few times a second
    ctx = frame.ctx;
    zoom = view.dpr * view.scale;

    const camX = p.x + (Math.random() - 0.5) * fx.shake;
    const camY = p.y + (Math.random() - 0.5) * fx.shake;
    ctx.setTransform(zoom, 0, 0, zoom, frame.canvas.width / 2 - camX * zoom, frame.canvas.height / 2 - camY * zoom);
    const halfW = view.w / view.scale / 2 + 14;
    const halfH = view.h / view.scale / 2 + 14;
    const box = { left: camX - halfW, right: camX + halfW, top: camY - halfH, bottom: camY + halfH };

    const t = still ? 0 : frame.now / 1000;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    drawDesk(s, box, t);
    if (p.torch > 0) {            // the warm light of the Torch
      const light = ctx.createRadialGradient(p.x, p.y, 20, p.x, p.y, 330);
      light.addColorStop(0, 'rgba(255, 232, 140, 0.3)');
      light.addColorStop(1, 'rgba(255, 232, 140, 0)');
      ctx.fillStyle = light;
      ctx.beginPath();
      circle(p.x, p.y, 330);
      ctx.fill();
    }
    drawSpills(s, box);
    drawMarks(fx);
    drawTrails(s, fx);
    drawGems(s, box);
    drawPickups(s, frame.now);
    drawItems(s, box);
    drawHazards(s, frame.now);
    drawEnemies(s, box, boil, t);
    drawShots(s);
    drawEffects(fx);
    if (frame.playing && s.phase !== 'gameover') {      // behind the title screen the desk is empty
      drawErasers(s);
      drawPlane(s, fx, frame.now, frame.dt);
    }
    drawPencils(s);

    // In the dark (the Night sky, or "Lights out!") darkness closes in around the plane.
    // Eyes, ink, stars and power-ups still show.
    dark += ((Game.inDark(s) ? 1 : 0) - dark) * Math.min(1, frame.dt * 3);
    if (dark > 0.01) {
      const shade = ctx.createRadialGradient(p.x, p.y, 140, p.x, p.y, 390);
      shade.addColorStop(0, 'rgba(8, 10, 28, 0)');
      shade.addColorStop(1, 'rgba(8, 10, 28, ' + (0.95 * dark).toFixed(3) + ')');
      ctx.fillStyle = shade;
      ctx.fillRect(box.left, box.top, box.right - box.left, box.bottom - box.top);
      ctx.globalAlpha = Math.min(1, dark * 1.5);
      drawGems(s, box);
      drawPickups(s, frame.now);
      drawHazards(s, frame.now);
      drawGlow(s, box);
      ctx.globalAlpha = 1;
    }
    drawTexts(fx);

    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    if (frozen) {
      ctx.fillStyle = 'rgba(120, 170, 255, 0.12)';
      ctx.fillRect(0, 0, view.w, view.h);
    }
    if (fx.flash > 0) {
      ctx.fillStyle = 'rgba(215, 38, 61, ' + (fx.flash * 1.4).toFixed(3) + ')';
      ctx.fillRect(0, 0, view.w, view.h);
    }
    if (frame.playing) drawArrows(s, view, frame.now);
    const stick = frame.stick;
    if (stick.active) {
      ctx.setLineDash([6, 7]);
      ctx.beginPath();
      circle(stick.ox, stick.oy, stick.reach);
      ink('rgba(36, 56, 184, 0.45)', 2.5);
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(36, 56, 184, 0.4)';
      ctx.beginPath();
      ctx.arc(stick.ox + stick.x * stick.reach, stick.oy + stick.y * stick.reach, 15, 0, TAU);
      ctx.fill();
    }
  }

  // ---- little pictures for the menus -------------------------------------------------------------

  // Gets a small canvas ready, with (0, 0) in the middle and 100 units from side to side.
  function sketchOn(canvas, scale) {
    const size = canvas.width;
    ctx = canvas.getContext('2d');
    zoom = (size / 100) * scale;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.setTransform(zoom, 0, 0, zoom, size / 2, size / 2);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
  }

  // One doodle of radius `r` at (0, 0), with its face.
  function paintDoodle(type, r) {
    const def = ENEMIES[type];
    const e = { id: 3, type, def, x: 0, y: 0, r, vx: 0, vy: 0 };
    const p = { x: 40, y: 120 };
    paintKind(type, [e], [], [], p, 0, 0.3);
    if (def.look.eyes) {
      const brows = new Path2D();
      ctx.beginPath();
      facePath(e, def.look, p, brows);
      ctx.fillStyle = PEN.dark;
      ctx.fill();
      ctx.strokeStyle = PEN.dark;
      ctx.lineWidth = 2.4;
      ctx.stroke(brows);
    }
  }

  // Draws one kind of doodle on its own little canvas, for the field guide.
  function portrait(type, canvas) {
    const r = ENEMIES[type].r;
    sketchOn(canvas, Math.min(2.8, Math.max(0.7, 26 / r)));
    paintDoodle(type, r);
  }

  // Draws one of the planes on its own little canvas, for the title screen.
  function planePortrait(id, canvas, locked) {
    sketchOn(canvas, 1.5);
    ctx.rotate(-0.6);
    ctx.translate(-3, 0);
    paintPlane(id, 0, locked);
  }

  const STICKER_INK = [PEN.red, PEN.blue, '#2fa866', '#b3279f', '#e07a1f', '#0f8a8a'];

  // Draws a sticker for the sticker book: a seal with a picture on it, or the empty spot where it goes.
  function sticker(def, canvas, earned) {
    sketchOn(canvas, 1);
    if (!earned) {
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      circle(0, 0, 40);
      ink(PEN.pencil, 2);
      ctx.setLineDash([]);
      ctx.fillStyle = PEN.pencil;
      ctx.font = '700 40px ' + HAND;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('?', 0, 2);
      return;
    }
    const index = Game.STICKERS.indexOf(def);
    ctx.beginPath();
    for (let i = 0; i < 44; i++) {            // the zigzag edge, as if cut out with pinking shears
      const a = (i / 44) * TAU;
      const reach = (i % 2 ? 42 : 46) + noise(index, i);
      if (i) ctx.lineTo(Math.cos(a) * reach, Math.sin(a) * reach);
      else ctx.moveTo(reach, 0);
    }
    ctx.closePath();
    liftShadow(4);
    ctx.fillStyle = STICKER_INK[index % STICKER_INK.length];
    ctx.fill();
    noShadow();
    ctx.beginPath();
    circle(0, 0, 35);
    ctx.fillStyle = PEN.white;
    ctx.fill();
    const colon = def.art.indexOf(':');
    const kind = colon === -1 ? def.art : def.art.slice(0, colon);
    const what = def.art.slice(colon + 1);
    if (kind === 'plane') {
      ctx.rotate(-0.6);
      ctx.translate(-3, 0);
      paintPlane(what, 0, false);
    } else if (kind === 'pickup') {
      drawIcon(what, 0, 0, 1.35);
    } else if (kind === 'doodle') {
      paintDoodle(what, 17);
    } else if (kind === 'item') {
      ctx.strokeStyle = PEN.dark;
      ctx.lineWidth = 2.2;
      ITEMS[what](22);
    } else {
      ctx.beginPath();
      poly(0, 0, 25, 10, -Math.PI / 2 + 0.2, 0, 11.2);
      ctx.fillStyle = PEN.star;
      ctx.fill();
      ink(PEN.starEdge, 2.2);
    }
  }

  window.InkSwarmDraw = { render, portrait, planePortrait, sticker, PEN, HAND };
})();
