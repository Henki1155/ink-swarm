/*
 * Ink Swarm — input, sound, effects and menus, and the loop that ties it together.
 * The rules live in game.js, the content in data.js, the drawing in draw.js and
 * what is kept between flights (stickers, planes, the report card) in progress.js.
 */
(function () {
  'use strict';

  const Game = window.InkSwarm;
  const Progress = window.InkSwarmProgress;
  const Draw = window.InkSwarmDraw;
  const PEN = Draw.PEN;
  const TAU = Math.PI * 2;
  const $ = (id) => document.getElementById(id);

  const canvas = $('game');
  const ctx = canvas.getContext('2d');
  const calm = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const el = {
    hud: $('hud'), xpFill: $('xp-fill'), hpFill: $('hp-fill'), hpText: $('hp-text'), status: $('status'),
    timer: $('timer'), level: $('level'), kills: $('kills'), mute: $('mute'), pauseBtn: $('pause-btn'),
    vignette: $('vignette'), banner: $('banner'), zone: $('zone'), toasts: $('toasts'),
    title: $('title'), start: $('start'), daily: $('daily'), best: $('best'),
    planes: $('planes'), planeAbout: $('plane-about'),
    stickers: $('stickers'), stickersOpen: $('stickers-open'), stickersClose: $('stickers-close'),
    stickerCount: $('sticker-count'), stickerGrid: $('sticker-grid'),
    howto: $('howto'), howtoOpen: $('howto-open'), howtoClose: $('howto-close'),
    guide: $('guide'), guideOpen: $('guide-open'), guideClose: $('guide-close'),
    guideDoodles: $('guide-doodles'), guideUpgrades: $('guide-upgrades'), guidePowers: $('guide-powers'), guideSheets: $('guide-sheets'),
    guidePlanes: $('guide-planes'), guideEvents: $('guide-events'),
    levelup: $('levelup'), choices: $('choices'), choiceKeys: $('choice-keys'),
    pause: $('pause'), resume: $('resume'), quit: $('quit'), pauseBuild: $('pause-build'),
    gameover: $('gameover'), restart: $('restart'), share: $('share'), menu: $('menu'), shareText: $('share-text'),
    reportTitle: $('report-title'), reportRows: $('report-rows'), grade: $('grade'), remark: $('remark'),
    record: $('record'), freshTitle: $('fresh-title'), fresh: $('fresh'), overBuild: $('over-build'),
  };
  const pages = [el.stickers, el.howto, el.guide];        // opened from the title screen, closed with Back
  const overlays = [el.title, el.levelup, el.pause, el.gameover].concat(pages);

  // ---- saved data ----------------------------------------------------------

  const store = {
    get(key, fallback) {
      try {
        const raw = localStorage.getItem(key);
        return raw === null ? fallback : JSON.parse(raw);
      } catch (err) {
        return fallback;
      }
    },
    set(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch (err) { /* storage blocked: play without saving */ }
    },
  };

  // Everything that is kept between flights is one profile (see progress.js). A best flight
  // saved by an earlier version of the game is carried over into it.
  const profile = Progress.readProfile(store.get('ink-swarm.save', null) || { best: store.get('ink-swarm.best', null) });
  const saveProfile = () => store.set('ink-swarm.save', profile);
  let muted = store.get('ink-swarm.muted', false) === true;

  // ---- view ----------------------------------------------------------------

  let state = Game.createGame();
  let mode = 'title';         // 'title' | 'play' | 'pause'
  let daily = false;          // is this flight the run of the day?
  let flightDate = '';        // the day this flight started on, for example "2026-12-11"
  let earned = [];            // the stickers earned during this flight
  let checkIn = 0;            // seconds until the stickers are checked again
  let shareMessage = '';      // the result of the last flight, ready to be copied
  const view = { w: 1, h: 1, dpr: 1, scale: 1 };

  function resize() {
    view.w = Math.max(1, window.innerWidth);
    view.h = Math.max(1, window.innerHeight);
    view.dpr = Math.min(window.devicePixelRatio || 1, 2);
    // Show about the same amount of world whatever the shape of the window,
    // but never zoom out so far that the plane gets hard to spot on a phone.
    view.scale = Math.min(2.5, Math.max(0.7, Math.sqrt((view.w * view.h) / (1280 * 720))));
    canvas.width = Math.round(view.w * view.dpr);
    canvas.height = Math.round(view.h * view.dpr);
    state.viewW = view.w / view.scale;
    state.viewH = view.h / view.scale;
  }

  // ---- sound: a tiny synth, no audio files -----------------------------------

  const sound = (function () {
    let ac = null;
    let master = null;
    let hiss = null;
    const lastAt = {};
    // shortest pause between repeats of the busiest sounds
    const GAP = { shoot: 0.07, hit: 0.05, kill: 0.04, pickup: 0.04, pop: 0.08, spit: 0.1, clank: 0.06, rub: 0.08, strike: 0.08, splash: 0.12 };

    function tone(from, to, dur, wave, vol, delay) {
      const t = ac.currentTime + (delay || 0);
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(from, t);
      osc.frequency.exponentialRampToValueAtTime(to, t + dur);
      gain.gain.setValueAtTime(vol, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain);
      gain.connect(master);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    }

    // A burst of filtered noise: paper tearing, ink splatting.
    function rustle(freq, dur, vol) {
      const t = ac.currentTime;
      const src = ac.createBufferSource();
      const filter = ac.createBiquadFilter();
      const gain = ac.createGain();
      src.buffer = hiss;
      src.loop = true;
      filter.type = 'bandpass';
      filter.frequency.value = freq;
      gain.gain.setValueAtTime(vol, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(master);
      src.start(t, Math.random() * 0.5, dur + 0.02);
    }

    const chime = (notes, gap, vol) => notes.forEach((f, i) => tone(f, f, 0.18, 'triangle', vol, i * gap));

    const VOICES = {
      shoot: () => tone(900, 520, 0.05, 'triangle', 0.05),
      hit: () => rustle(2600, 0.04, 0.12),
      kill: () => { tone(430, 90, 0.12, 'sine', 0.16); rustle(900, 0.08, 0.14); },
      pickup: () => tone(1320, 1480, 0.08, 'sine', 0.06),
      heal: () => { tone(520, 780, 0.12, 'sine', 0.12); tone(780, 1040, 0.16, 'sine', 0.12, 0.1); },
      select: () => { rustle(1400, 0.09, 0.2); tone(660, 880, 0.1, 'triangle', 0.1); },
      levelup: () => chime([523, 659, 784, 1047], 0.07, 0.13),
      hurt: () => { rustle(1800, 0.22, 0.5); tone(170, 60, 0.22, 'sawtooth', 0.12); },
      boss: () => { tone(92, 58, 0.9, 'sawtooth', 0.2); rustle(300, 0.9, 0.35); },
      gameover: () => { rustle(1200, 0.5, 0.5); [392, 330, 262, 196].forEach((f, i) => tone(f, f * 0.96, 0.32, 'triangle', 0.14, 0.1 + i * 0.18)); },
      spit: () => tone(300, 170, 0.09, 'square', 0.03),
      boom: () => { rustle(220, 0.35, 0.7); tone(120, 40, 0.3, 'sine', 0.22); },
      pop: () => rustle(700, 0.07, 0.14),
      clank: () => tone(1500, 1100, 0.05, 'square', 0.04),
      rub: () => rustle(3200, 0.05, 0.1),
      strike: () => { rustle(1100, 0.09, 0.3); tone(240, 120, 0.08, 'triangle', 0.1); },
      stamp: () => { rustle(160, 0.16, 0.6); tone(140, 70, 0.14, 'sine', 0.22); },
      block: () => tone(880, 1320, 0.14, 'triangle', 0.14),
      revive: () => chime([262, 392, 523, 784, 1047], 0.06, 0.14),
      power: () => chime([784, 1175, 1568], 0.08, 0.13),
      drop: () => tone(980, 1300, 0.14, 'sine', 0.06),
      blink: () => tone(500, 1400, 0.1, 'sine', 0.05),
      wake: () => tone(700, 300, 0.2, 'sawtooth', 0.06),
      zone: () => chime([440, 660], 0.09, 0.07),
      bubble: () => { tone(900, 300, 0.07, 'sine', 0.16); rustle(2000, 0.05, 0.2); },
      surprise: () => chime([659, 523, 659, 988], 0.08, 0.13),
      splash: () => { rustle(420, 0.14, 0.4); tone(190, 70, 0.12, 'sine', 0.12); },
      sticker: () => chime([784, 988, 1175, 1568], 0.06, 0.12),
    };

    return {
      // Browsers only allow sound after a click or key press, so call this from one.
      unlock() {
        if (!ac) {
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          if (!AudioCtx) return;
          try { ac = new AudioCtx(); } catch (err) { ac = null; return; }
          master = ac.createGain();
          master.gain.value = 0.6;
          master.connect(ac.destination);
          hiss = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
          const data = hiss.getChannelData(0);
          for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        }
        if (ac.state === 'suspended') {
          const resumed = ac.resume();
          if (resumed && resumed.catch) resumed.catch(() => {});
        }
      },
      play(name) {
        if (muted || !ac || ac.state !== 'running') return;
        const now = ac.currentTime;
        if (lastAt[name] !== undefined && now - lastAt[name] < (GAP[name] || 0)) return;
        lastAt[name] = now;
        VOICES[name]();
      },
    };
  })();

  // ---- effects: ink that flies, stains the page and fades (cosmetic only) -----

  const fx = {
    drops: [], stains: [], marks: [], rings: [], texts: [],
    trail: [], trailShift: 0, shake: 0, flash: 0, planeAngle: 0,
  };

  function splash(x, y, color, count, speed, size) {
    for (let i = 0; i < count && fx.drops.length < 500; i++) {
      const a = Math.random() * TAU;
      const v = speed * (0.25 + Math.random() * 0.75);
      const life = 0.25 + Math.random() * 0.4;
      fx.drops.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life, max: life, color, size: size * (0.5 + Math.random()) });
    }
  }

  function stain(x, y, color, r) {
    if (fx.stains.length >= 70) fx.stains.shift();
    fx.stains.push({ x, y, color, r, seed: Math.floor(Math.random() * 1e6), life: 9 });
  }

  // A stamp print or a pencil scribble left on the page.
  function mark(kind, x, y, r) {
    if (fx.marks.length >= 24) fx.marks.shift();
    fx.marks.push({ kind, x, y, r, seed: Math.floor(Math.random() * 1e6), life: 6 });
  }

  function ring(x, y, r, color, width) {
    if (fx.rings.length >= 60) fx.rings.shift();
    fx.rings.push({ x, y, r, color, width, life: 0.35, max: 0.35 });
  }

  function scrawl(x, y, text, color, size) {
    if (fx.texts.length >= 40) fx.texts.shift();
    fx.texts.push({ x: x + (Math.random() - 0.5) * 16, y: y - 14, text, color, size, life: size ? 1.1 : 0.6 });
  }

  function shake(amount) {
    if (!calm) fx.shake = Math.max(fx.shake, amount);
  }

  function resetEffects() {
    for (const key of ['drops', 'stains', 'marks', 'rings', 'texts', 'trail']) fx[key].length = 0;
    fx.trailShift = fx.shake = fx.flash = fx.planeAngle = 0;
  }

  function fade(list, dt) {
    let kept = 0;
    for (const item of list) {
      item.life -= dt;
      if (item.life > 0) list[kept++] = item;
    }
    list.length = kept;
  }

  function stepEffects(dt) {
    for (const d of fx.drops) {
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.vx *= 1 - 4 * dt;
      d.vy *= 1 - 4 * dt;
    }
    for (const t of fx.texts) t.y -= 42 * dt;
    fade(fx.drops, dt);
    fade(fx.stains, dt);
    fade(fx.marks, dt);
    fade(fx.rings, dt);
    fade(fx.texts, dt);
    fx.shake *= Math.exp(-9 * dt);
    fx.flash = Math.max(0, fx.flash - dt);

    // The dashed flight path behind the plane.
    const p = state.player;
    const tail = fx.trail[fx.trail.length - 1];
    if (mode === 'play' && (!tail || Math.hypot(p.x - tail.x, p.y - tail.y) >= 12)) {
      fx.trail.push({ x: p.x, y: p.y });
      if (fx.trail.length > 20) {
        const gone = fx.trail.shift();
        fx.trailShift += Math.hypot(fx.trail[0].x - gone.x, fx.trail[0].y - gone.y);
      }
    }
  }

  // Big words across the page, with an optional line of explanation underneath.
  function announce(text, detail) {
    el.banner.hidden = true;
    el.banner.textContent = text;
    if (detail) el.banner.appendChild(part('small', '', detail));
    void el.banner.offsetWidth;   // restart the CSS animation
    el.banner.hidden = false;
  }
  el.banner.addEventListener('animationend', () => { el.banner.hidden = true; });

  const COMIC_WORDS = ['POW!', 'BAM!', 'ZAP!', 'WHAM!'];

  // The note at the bottom of the screen that says what the piece of map under you does.
  function showZone(kind) {
    const sheet = Game.SHEETS[kind];
    el.zone.hidden = true;
    if (!sheet.effect) return;
    el.zone.textContent = sheet.name + '. ' + sheet.effect;
    void el.zone.offsetWidth;     // restart the CSS animation
    el.zone.hidden = false;
  }

  // Turn what just happened in the simulation into sound and ink.
  function handleEvents(events) {
    const p = state.player;
    for (const ev of events) {
      switch (ev.type) {
        case 'shoot': sound.play('shoot'); break;
        case 'hit':
          sound.play('hit');
          splash(ev.x, ev.y, PEN.dark, 2, 150, 1.6);
          if (ev.crit) scrawl(ev.x, ev.y, Math.round(ev.amount) + '!', PEN.red, 22);
          else scrawl(ev.x, ev.y, String(Math.round(ev.amount)), PEN.dark);
          break;
        case 'kill':
          sound.play('kill');
          splash(ev.x, ev.y, ev.color, ev.boss ? 80 : 7 + Math.round(ev.r / 3), ev.boss ? 560 : 260, ev.boss ? 5 : 3);
          stain(ev.x, ev.y, ev.color, ev.r * 1.5);
          if (ev.boss) shake(18);
          // Each special piece of the map adds its own touch to a splat.
          if (p.zone === 'comic' && Math.random() < 0.3) scrawl(ev.x, ev.y - 10, COMIC_WORDS[Math.floor(Math.random() * COMIC_WORDS.length)], PEN.red, 26);
          else if (p.zone === 'chalk') splash(ev.x, ev.y, PEN.white, 8, 180, 3.5);
          else if (p.zone === 'sand') splash(ev.x, ev.y, '#8a5a2b', 6, 150, 2.5);
          break;
        case 'pickup': sound.play('pickup'); break;
        case 'heal':
          sound.play('heal');
          scrawl(p.x, p.y - 18, '+' + ev.amount, PEN.red);
          break;
        case 'hurt':
          sound.play('hurt');
          shake(11);
          if (!calm) fx.flash = 0.2;
          scrawl(p.x, p.y - 18, '-' + ev.amount, PEN.red);
          break;
        case 'block':
          sound.play('block');
          ring(p.x, p.y, 60, PEN.blue, 4);
          scrawl(p.x, p.y - 18, 'Blocked!', PEN.blue, 20);
          break;
        case 'bubble':
          sound.play('bubble');
          ring(p.x, p.y, 44, '#3c8fb3', 3);
          scrawl(p.x, p.y - 18, 'Pop!', '#3c8fb3', 20);
          break;
        case 'zone':
          showZone(ev.kind);
          if (Game.SHEETS[ev.kind].effect) sound.play('zone');
          break;
        case 'revive':
          sound.play('revive');
          ring(p.x, p.y, 280, PEN.blue, 6);
          scrawl(p.x, p.y - 24, 'Photocopy!', PEN.blue, 26);
          shake(14);
          break;
        case 'boss':
          sound.play('boss');
          announce(ev.name + ' is coming!');
          break;
        case 'event':
          sound.play('surprise');
          announce(ev.name, Game.EVENTS[ev.kind].about);
          break;
        case 'splash':                // a blob of ink rain landing
          sound.play('splash');
          stain(ev.x, ev.y, PEN.dark, ev.r * 0.55);
          ring(ev.x, ev.y, ev.r, PEN.dark, 3);
          splash(ev.x, ev.y, PEN.dark, 10, 260, 3);
          shake(2);
          break;
        case 'drop': sound.play('drop'); break;
        case 'power':
          sound.play('power');
          ring(p.x, p.y, ev.kind === 'eraser' ? 560 : 90, PEN.starEdge, 5);
          scrawl(p.x, p.y - 26, ev.name + '!', PEN.dark, 26);
          if (ev.kind === 'eraser') shake(12);
          break;
        case 'boom':
          sound.play('boom');
          ring(ev.x, ev.y, ev.r, PEN.red, 5);
          splash(ev.x, ev.y, PEN.dark, 14, 320, 3);
          shake(7);
          break;
        case 'pop':
          sound.play('pop');
          ring(ev.x, ev.y, ev.r, 'rgba(36, 56, 184, 0.4)', 1.5);
          break;
        case 'stamp':
          sound.play('stamp');
          mark('stamp', ev.x, ev.y, ev.r * 0.6);
          ring(ev.x, ev.y, ev.r, PEN.red, 4);
          shake(4);
          break;
        case 'strike':
          sound.play('strike');
          mark('scribble', ev.x, ev.y, ev.r);
          ring(ev.x, ev.y, ev.r, '#5b6477', 3);
          break;
        case 'clank':
          sound.play('clank');
          ring(ev.x, ev.y, 16, PEN.dark, 2);
          break;
        case 'spit': sound.play('spit'); break;
        case 'blink':
          sound.play('blink');
          ring(ev.x, ev.y, 30, '#b3279f', 3);
          break;
        case 'wake':
          sound.play('wake');
          scrawl(ev.x, ev.y, '!', PEN.red, 26);
          break;
        case 'thud': splash(ev.x, ev.y, PEN.blue, 3, 120, 1.6); break;
        case 'rub':
          sound.play('rub');
          splash(ev.x, ev.y, PEN.eraser, 4, 110, 2);
          break;
        case 'levelup': sound.play('levelup'); break;
        case 'gameover':
          sound.play('gameover');
          splash(p.x, p.y, PEN.blue, 60, 420, 4);
          shake(20);
          break;
      }
    }
  }

  // ---- input -----------------------------------------------------------------

  // Movement uses physical key positions (event.code), so the WASD cluster also
  // works as ZQSD on AZERTY keyboards without any setup.
  const MOVE = {
    up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'],
    left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
  };
  const keys = new Set();
  const held = (codes) => codes.some((code) => keys.has(code));

  // Dragging on the page works like a joystick; `reach` is the drag (in px) for full speed.
  const stick = { active: false, id: -1, ox: 0, oy: 0, x: 0, y: 0, reach: 56 };

  function readInput() {
    let x = (held(MOVE.right) ? 1 : 0) - (held(MOVE.left) ? 1 : 0);
    let y = (held(MOVE.down) ? 1 : 0) - (held(MOVE.up) ? 1 : 0);
    if (stick.active) { x += stick.x; y += stick.y; }
    return { x, y };
  }

  function dropStick() {
    stick.active = false;
    stick.x = stick.y = 0;
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (mode !== 'play' || stick.active) return;
    stick.active = true;
    stick.id = e.pointerId;
    stick.ox = e.clientX;
    stick.oy = e.clientY;
    stick.x = stick.y = 0;
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointer: nothing to capture */ }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!stick.active || e.pointerId !== stick.id) return;
    const dx = e.clientX - stick.ox;
    const dy = e.clientY - stick.oy;
    const d = Math.hypot(dx, dy);
    if (d < 8) { stick.x = stick.y = 0; return; }
    const pull = Math.min(d, stick.reach) / stick.reach;
    stick.x = (dx / d) * pull;
    stick.y = (dy / d) * pull;
  });
  const onPointerEnd = (e) => { if (e.pointerId === stick.id) dropStick(); };
  canvas.addEventListener('pointerup', onPointerEnd);
  canvas.addEventListener('pointercancel', onPointerEnd);

  // ---- HUD and menus -------------------------------------------------------------

  const shown = new Map();    // last value written to each node, so the page is only touched on change

  function setText(node, value) {
    if (shown.get(node) === value) return;
    shown.set(node, value);
    node.textContent = value;
  }

  // The bars are full-width strips slid in from the left, which animates more smoothly than resizing them.
  function setBar(node, fraction) {
    const percent = Math.round(Math.max(0, Math.min(1, fraction)) * 1000) / 10;
    if (shown.get(node) === percent) return;
    shown.set(node, percent);
    node.style.transform = 'translateX(' + (percent - 100) + '%)';
  }

  function clock(seconds) {
    const total = Math.floor(seconds);
    return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
  }

  const plural = (count, word) => count + ' ' + word + (count === 1 ? '' : 's');

  // Short notes under the HP bar about what is affecting the plane right now.
  function statusLine() {
    const p = state.player;
    const notes = [];
    if (p.buzz > 0) notes.push('Coffee ' + Math.ceil(p.buzz) + 's');
    if (p.chalk > 0) notes.push('Chalk ' + Math.ceil(p.chalk) + 's');
    if (p.compass > 0) notes.push('Compass ' + Math.ceil(p.compass) + 's');
    if (p.cape > 0) notes.push('Cape ' + Math.ceil(p.cape) + 's');
    if (p.torch > 0) notes.push('Torch ' + Math.ceil(p.torch) + 's');
    if (p.sharp > 0) notes.push('Sharpened ' + Math.ceil(p.sharp) + 's');
    if (p.bubbles) notes.push(plural(p.bubbles, 'bubble'));
    if (state.freeze > 0) notes.push('Frozen ' + Math.ceil(state.freeze) + 's');
    if (state.dark > 0) notes.push('Lights out ' + Math.ceil(state.dark) + 's');
    if (state.flee > 0) notes.push('Fire drill ' + Math.ceil(state.flee) + 's');
    if (state.goldT > 0) notes.push('Gold rush ' + Math.ceil(state.goldT) + 's');
    if (state.inkT > 0) notes.push('Ink rain ' + Math.ceil(state.inkT) + 's');
    if (p.slowed) notes.push('Sticky!');
    if (p.jam > 0) notes.push('Pen blotted');
    if (p.shield) notes.push(p.shieldT <= 0 ? 'Laminate ready' : 'Laminate ' + Math.ceil(p.shieldT) + 's');
    if (p.revives) notes.push(p.revives === 1 ? '1 photocopy' : p.revives + ' photocopies');
    return notes.join(' · ');
  }

  function updateHud() {
    const p = state.player;
    setText(el.timer, clock(state.time));
    setText(el.level, 'Level ' + p.level);
    setText(el.kills, plural(state.kills, 'splat'));
    setText(el.hpText, Math.ceil(p.hp) + ' / ' + p.maxHp);
    setText(el.status, mode === 'title' ? '' : statusLine());
    setBar(el.hpFill, p.hp / p.maxHp);
    setBar(el.xpFill, p.xp / p.xpToNext);
    el.vignette.classList.toggle('low', mode !== 'title' && state.phase !== 'gameover' && p.hp / p.maxHp < 0.3);
  }

  function show(overlay) {
    for (const each of overlays) each.hidden = each !== overlay;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }

  function part(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.textContent = text;
    return node;
  }

  function buildSummary() {
    const owned = state.player.upgrades;
    const parts = Game.UPGRADES.filter((u) => owned[u.id]).map((u) => u.name + ' ×' + owned[u.id]);
    return parts.length ? parts.join(', ') : 'No upgrades yet.';
  }

  // ---- the title screen: planes, stickers and the best flight ----------------------

  const planeTiles = new Map();     // plane id -> its button on the title screen
  const planeOf = (id) => Game.PLANES.find((plane) => plane.id === id);
  const isOpen = (id) => Progress.unlockedPlanes(profile).indexOf(id) !== -1;
  // The plane that a sticker unlocks, if it unlocks one.
  const prizeOf = (sticker) => Game.PLANES.find((plane) => plane.unlock === sticker.id);

  // How to unlock a plane, in the words of the sticker that does it.
  function unlockHint(plane) {
    const how = Game.STICKERS.find((sticker) => sticker.id === plane.unlock).how;
    return 'To unlock it: ' + how.charAt(0).toLowerCase() + how.slice(1);
  }

  // The line under the planes: what the plane does, or how to unlock it.
  function describePlane(id) {
    const plane = planeOf(id);
    el.planeAbout.textContent = '';
    el.planeAbout.append(part('strong', '', plane.name), ' ' + (isOpen(id) ? plane.about : 'Locked. ' + unlockHint(plane)));
  }

  function choosePlane(id) {
    if (isOpen(id) && id !== profile.plane) {
      profile.plane = id;
      saveProfile();
      for (const [each, tile] of planeTiles) tile.setAttribute('aria-checked', String(each === id));
      sound.unlock();
      sound.play('select');
    }
    describePlane(id);
  }

  // The next (or previous) plane that is unlocked, for the arrow keys.
  function stepPlane(by) {
    const open = Progress.unlockedPlanes(profile);
    choosePlane(open[(open.indexOf(profile.plane) + by + open.length) % open.length]);
  }

  for (const plane of Game.PLANES) {
    const tile = document.createElement('button');
    const picture = document.createElement('canvas');
    picture.width = picture.height = 144;
    tile.type = 'button';
    tile.className = 'plane-tile';
    tile.setAttribute('role', 'radio');
    tile.appendChild(picture);
    tile.addEventListener('click', () => choosePlane(plane.id));
    tile.addEventListener('pointerenter', () => describePlane(plane.id));
    tile.addEventListener('focus', () => describePlane(plane.id));
    tile.addEventListener('pointerleave', () => describePlane(profile.plane));
    tile.addEventListener('blur', () => describePlane(profile.plane));
    planeTiles.set(plane.id, tile);
    el.planes.appendChild(tile);
  }

  // Brings the title screen up to date with the profile.
  function refreshTitle() {
    for (const [id, tile] of planeTiles) {
      const locked = !isOpen(id);
      tile.classList.toggle('locked', locked);
      tile.setAttribute('aria-checked', String(id === profile.plane));
      tile.setAttribute('aria-label', planeOf(id).name + (locked ? ' (locked)' : ''));
      Draw.planePortrait(id, tile.firstChild, locked);
    }
    describePlane(profile.plane);
    el.stickersOpen.textContent = 'Sticker book ' + Object.keys(profile.stickers).length + '/' + Game.STICKERS.length;
    let text = profile.best
      ? 'Best flight so far: ' + clock(profile.best.time) + ' with ' + plural(profile.best.kills, 'splat') + '.'
      : 'No best flight yet. Go set one.';
    const today = profile.daily;
    if (today && today.date === Progress.dateText(new Date())) {
      text += ' Today\'s run: ' + clock(today.time) + (today.grade ? ', grade ' + today.grade : '') + '.';
    }
    el.best.textContent = text;
  }

  // A sticker with its picture: the name, and `detail` underneath.
  function stickerEntry(tag, sticker, have, size, detail) {
    const entry = document.createElement(tag);
    const picture = document.createElement('canvas');
    const words = document.createElement('div');
    picture.width = picture.height = size;
    Draw.sticker(sticker, picture, have);
    words.append(part('strong', '', sticker.name), part('span', '', detail));
    entry.append(picture, words);
    return entry;
  }

  function openStickers() {
    el.stickerGrid.textContent = '';
    el.stickerCount.textContent = Object.keys(profile.stickers).length + ' of ' + Game.STICKERS.length +
      ' collected. Some of them unlock a new plane.';
    for (const sticker of Game.STICKERS) {
      const have = profile.stickers[sticker.id] === true;
      const prize = prizeOf(sticker);
      const entry = stickerEntry('li', sticker, have, 200, sticker.how + (prize ? ' Unlocks the ' + prize.name + '.' : ''));
      if (!have) entry.className = 'missing';
      el.stickerGrid.appendChild(entry);
    }
    show(el.stickers);
    el.stickers.scrollTop = 0;
  }

  // A note in the corner of the screen about a sticker that was just earned.
  function toast(sticker) {
    const prize = prizeOf(sticker);
    const note = stickerEntry('div', sticker, true, 96, prize ? 'New plane: ' + prize.name + '!' : 'New sticker!');
    note.className = 'toast';
    el.toasts.appendChild(note);
    while (el.toasts.childElementCount > 3) el.toasts.firstElementChild.remove();
    window.setTimeout(() => note.remove(), 4200);
  }

  // Hands out the stickers this flight has earned so far, with a note for each unless `quiet`.
  function checkStickers(quiet) {
    const fresh = Progress.awardStickers(profile, Progress.summarize(state, daily));
    if (!fresh.length) return;
    saveProfile();
    for (const sticker of fresh) {
      earned.push(sticker);
      if (!quiet) toast(sticker);
    }
    if (!quiet) sound.play('sticker');
  }

  function applyMute() {
    el.mute.classList.toggle('off', muted);
    el.mute.setAttribute('aria-pressed', String(!muted));
  }

  function toggleMute() {
    muted = !muted;
    store.set('ink-swarm.muted', muted);
    applyMute();
    if (!muted) {
      sound.unlock();
      sound.play('select');
    }
  }

  // The field guide lists everything in data.js; it is filled in the first time it is opened.
  function openGuide() {
    if (!el.guideDoodles.firstChild) {
      const kinds = Object.keys(Game.ENEMIES);
      $('guide-doodles-title').textContent = kinds.length + ' doodles';
      $('guide-upgrades-title').textContent = Game.UPGRADES.length + ' upgrades';
      $('guide-powers-title').textContent = Object.keys(Game.PICKUPS).length + ' power-ups';
      for (const type of kinds) {
        const def = Game.ENEMIES[type];
        const entry = document.createElement('li');
        const picture = document.createElement('canvas');
        picture.width = picture.height = 160;
        Draw.portrait(type, picture);
        const words = document.createElement('div');
        words.append(part('strong', '', def.name + (def.boss ? ' (boss)' : '')), part('span', '', def.about));
        entry.append(picture, words);
        el.guideDoodles.appendChild(entry);
      }
      for (const u of Game.UPGRADES) {
        const entry = document.createElement('li');
        entry.append(part('strong', '', u.name), part('span', '', u.desc + '. Up to ' + u.max + ' times.'));
        el.guideUpgrades.appendChild(entry);
      }
      for (const key in Game.PICKUPS) {
        const power = Game.PICKUPS[key];
        const where = power.sheet ? ' Only on the ' + Game.SHEETS[power.sheet].name + '.' : '';
        const entry = document.createElement('li');
        entry.append(part('strong', '', power.name), part('span', '', power.about + where));
        el.guidePowers.appendChild(entry);
      }
      const sheets = Object.keys(Game.SHEETS);
      $('guide-sheets-title').textContent = sheets.length + ' pieces of the map';
      for (const kind of sheets) {
        const sheet = Game.SHEETS[kind];
        const about = sheet.effect
          ? sheet.effect + ' Its own power-up: ' + Game.PICKUPS[sheet.power].name + '.'
          : 'Plain paper. Nothing special happens here.';
        const entry = document.createElement('li');
        entry.append(part('strong', '', sheet.name), part('span', '', about));
        el.guideSheets.appendChild(entry);
      }
      $('guide-planes-title').textContent = Game.PLANES.length + ' planes';
      for (const plane of Game.PLANES) {
        const entry = document.createElement('li');
        const picture = document.createElement('canvas');
        picture.width = picture.height = 160;
        Draw.planePortrait(plane.id, picture, false);
        const words = document.createElement('div');
        words.append(part('strong', '', plane.name), part('span', '', plane.about + (plane.unlock ? ' ' + unlockHint(plane) : '')));
        entry.append(picture, words);
        el.guidePlanes.appendChild(entry);
      }
      $('guide-events-title').textContent = Object.keys(Game.EVENTS).length + ' surprises';
      for (const kind in Game.EVENTS) {
        const entry = document.createElement('li');
        entry.append(part('strong', '', Game.EVENTS[kind].name), part('span', '', Game.EVENTS[kind].about));
        el.guideEvents.appendChild(entry);
      }
    }
    show(el.guide);
    el.guide.scrollTop = 0;
  }

  // ---- game flow -------------------------------------------------------------------

  function start(isDaily) {
    sound.unlock();
    daily = isDaily === true;
    flightDate = Progress.dateText(new Date());
    state = Game.createGame({
      viewW: view.w / view.scale, viewH: view.h / view.scale, plane: profile.plane,
      seed: daily ? Progress.dailySeed(flightDate) : undefined,     // the run of the day: the same desk for everyone
    });
    earned = [];
    checkIn = 0;
    resetEffects();
    dropStick();
    mode = 'play';
    el.hud.hidden = false;
    el.banner.hidden = true;
    el.zone.hidden = true;
    el.toasts.textContent = '';
    show(null);
    if (daily) announce('Run of the day', 'The same desk for everyone today.');
  }

  // Books the flight that just ended (crumpled, or left through the menu) in the profile.
  function endFlight() {
    checkStickers(true);
    const run = Progress.summarize(state, daily);
    const card = Progress.reportCard(run);
    const news = Progress.finishFlight(profile, run, flightDate, card.grade);
    saveProfile();
    return { run, card, news };
  }

  // Back to the title screen. Leaving in the middle of a flight still counts it.
  function toTitle() {
    if (mode !== 'title' && state.phase !== 'gameover') endFlight();
    state = Game.createGame({ viewW: view.w / view.scale, viewH: view.h / view.scale });
    resetEffects();
    dropStick();
    mode = 'title';
    el.hud.hidden = true;
    el.banner.hidden = true;
    el.zone.hidden = true;
    el.toasts.textContent = '';
    refreshTitle();
    show(el.title);
  }

  function pause() {
    if (mode !== 'play' || state.phase !== 'playing') return;
    mode = 'pause';
    dropStick();
    el.pauseBuild.textContent = buildSummary();
    show(el.pause);
  }

  function resume() {
    if (mode !== 'pause') return;
    sound.unlock();
    mode = 'play';
    show(null);
  }

  function showChoices() {
    el.choices.textContent = '';
    el.choiceKeys.textContent = '';
    state.choices.forEach((choice, index) => {
      const note = document.createElement('button');
      note.type = 'button';
      note.className = 'sticky';
      note.append(
        part('span', 'sticky-key', String(index + 1)),
        part('span', 'sticky-name', choice.name),
        part('span', 'sticky-desc', choice.desc),
        part('span', 'sticky-level', 'Level ' + choice.level + ' of ' + choice.max)
      );
      note.addEventListener('click', () => pick(index));
      el.choices.appendChild(note);
      el.choiceKeys.appendChild(part('kbd', '', String(index + 1)));
    });
    show(el.levelup);
  }

  function pick(index) {
    if (!Game.chooseUpgrade(state, index)) return;
    sound.play('select');
    if (state.phase === 'levelup') showChoices();
    else show(null);
  }

  // The end of a flight: a report card, the stickers it earned and the best flight so far.
  function showGameOver() {
    const { run, card, news } = endFlight();
    const details = {
      time: clock(run.time), kills: plural(run.kills, 'splat'), level: 'level ' + run.level,
      bosses: run.bosses === 1 ? '1 boss' : run.bosses + ' bosses',
    };
    el.reportTitle.textContent = daily ? 'Report card, run of the day' : 'Report card';
    el.reportRows.textContent = '';
    for (const subject of card.subjects) {
      const row = document.createElement('tr');
      const name = part('th', '', subject.name);
      name.scope = 'row';
      row.append(name, part('td', '', details[subject.id]), part('td', 'mark', subject.mark));
      el.reportRows.appendChild(row);
    }
    el.grade.textContent = card.grade;
    el.remark.textContent = card.remark;

    let record = 'Best flight so far: ' + clock(profile.best.time) + '.';
    if (news.isBest) record = 'New best flight!';
    else if (news.isDailyBest) record = 'Your best run of the day so far!';
    else if (daily) record = 'Your best run today: ' + clock(profile.daily.time) + '.';
    el.record.textContent = record;
    el.record.classList.toggle('new', news.isBest || news.isDailyBest);

    el.freshTitle.textContent = earned.length ? plural(earned.length, 'new sticker') + '!' : '';
    el.fresh.textContent = '';
    el.fresh.classList.toggle('many', earned.length > 3);       // too many to describe: just the pictures
    for (const sticker of earned) {
      const prize = prizeOf(sticker);
      const entry = stickerEntry('li', sticker, true, 120, prize ? 'New plane: ' + prize.name + '!' : sticker.how);
      entry.title = sticker.name;
      el.fresh.appendChild(entry);
    }

    el.overBuild.textContent = buildSummary();
    shareMessage = (daily ? 'Ink Swarm, run of the day ' + flightDate + ': ' : 'Ink Swarm: ') +
      clock(run.time) + ' in the air, ' + plural(run.kills, 'splat') + ', level ' + run.level + '. Grade ' + card.grade +
      '. Can you beat that? ' + document.querySelector('link[rel="canonical"]').href;
    el.share.textContent = 'Copy result';
    el.shareText.hidden = true;
    show(el.gameover);
    window.setTimeout(() => { if (!el.gameover.hidden) sound.play('stamp'); }, 550);    // the grade landing on the card
  }

  // Puts the result of the last flight on the clipboard, to paste into a chat.
  function copyResult() {
    const byHand = () => {      // no access to the clipboard: show the text so it can be selected and copied
      el.shareText.textContent = shareMessage;
      el.shareText.hidden = false;
      const selection = window.getSelection();
      selection.removeAllRanges();
      const range = document.createRange();
      range.selectNodeContents(el.shareText);
      selection.addRange(range);
      el.share.textContent = 'Copy the text below';
      el.shareText.scrollIntoView({ block: 'nearest' });
    };
    if (!navigator.clipboard || !navigator.clipboard.writeText) {
      byHand();
      return;
    }
    navigator.clipboard.writeText(shareMessage).then(() => { el.share.textContent = 'Copied!'; }, byHand);
  }

  el.start.addEventListener('click', () => start(false));
  el.daily.addEventListener('click', () => start(true));
  el.restart.addEventListener('click', () => start(daily));
  el.resume.addEventListener('click', resume);
  el.quit.addEventListener('click', toTitle);
  el.menu.addEventListener('click', toTitle);
  el.share.addEventListener('click', copyResult);
  el.pauseBtn.addEventListener('click', pause);
  el.stickersOpen.addEventListener('click', openStickers);
  el.guideOpen.addEventListener('click', openGuide);
  el.howtoOpen.addEventListener('click', () => show(el.howto));
  for (const back of [el.stickersClose, el.guideClose, el.howtoClose]) back.addEventListener('click', () => show(el.title));
  el.mute.addEventListener('click', () => {
    toggleMute();
    el.mute.blur();           // so Space keeps meaning "confirm", not "toggle sound again"
  });

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    keys.add(e.code);
    const onButton = e.target instanceof Element && e.target.closest('button');
    const reading = pages.some((page) => !page.hidden);   // these scroll with the usual keys
    if (!onButton && !reading && (e.code.startsWith('Arrow') || e.code === 'Space')) e.preventDefault();
    if (e.repeat) return;

    // Letters are matched by what is printed on the key, movement (above) by where the key is.
    const key = e.key.toLowerCase();
    const confirm = key === 'enter' || e.code === 'Space';
    if (confirm && onButton) return;                      // the focused button handles it itself

    if (key === 'm') {
      toggleMute();
    } else if (reading) {
      if (key === 'escape') show(el.title);
    } else if (mode === 'title') {
      if (confirm) start(false);
      else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') stepPlane(e.code === 'ArrowRight' ? 1 : -1);
    } else if (state.phase === 'levelup') {
      const digit = /^(?:Digit|Numpad)([1-4])$/.exec(e.code);
      if (digit) pick(Number(digit[1]) - 1);
    } else if (state.phase === 'gameover') {
      if (confirm || key === 'r') start(daily);
      else if (key === 'escape') toTitle();
    } else if (key === 'p' || key === 'escape') {
      if (mode === 'pause') resume();
      else pause();
    } else if (mode === 'pause' && confirm) {
      resume();
    }
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => {
    keys.clear();
    dropStick();
    pause();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
  });
  window.addEventListener('resize', resize);

  // Show the movement keys as they are printed on this keyboard (Z Q S D on AZERTY, for example).
  if (navigator.keyboard && navigator.keyboard.getLayoutMap) {
    navigator.keyboard.getLayoutMap().then((layout) => {
      const caps = ['KeyW', 'KeyA', 'KeyS', 'KeyD'].map((code) => layout.get(code));
      if (caps.some((cap) => !cap)) return;
      for (const spot of document.querySelectorAll('.move-keys')) {
        spot.textContent = '';
        for (const cap of caps) spot.appendChild(part('kbd', '', cap.toUpperCase()));
      }
    }).catch(() => {});
  }

  // ---- main loop ---------------------------------------------------------------------

  let last = performance.now();
  const frameInfo = { ctx, canvas, state, view, fx, stick, now: 0, dt: 0, calm, playing: false };

  function frame(now) {
    const dt = Math.min(Math.max((now - last) / 1000, 0), 0.05);
    last = now;
    if (mode === 'play' && state.phase === 'playing') {
      Game.update(state, dt, readInput());
      handleEvents(state.events);
      checkIn -= dt;
      if (state.phase === 'gameover') {
        showGameOver();
      } else {
        if (checkIn <= 0) {
          checkIn = 0.5;
          checkStickers(false);
        }
        if (state.phase === 'levelup') showChoices();
      }
    }
    if (mode !== 'pause') stepEffects(dt);
    updateHud();
    frameInfo.state = state;
    frameInfo.now = now;
    frameInfo.dt = dt;
    frameInfo.playing = mode !== 'title';
    Draw.render(frameInfo);
    requestAnimationFrame(frame);
  }

  // Handy in the browser console, e.g. inkSwarm.state.player.damage = 99
  window.inkSwarm = {
    get state() { return state; },
    get profile() { return profile; },
    start, pause, resume, menu: toTitle,
  };

  resize();
  applyMute();
  refreshTitle();
  requestAnimationFrame(frame);
})();
