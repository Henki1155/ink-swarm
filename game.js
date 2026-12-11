/*
 * Ink Swarm — the rules of the game.
 *
 * Pure simulation: no canvas, no sound, no DOM. draw.js draws whatever is in
 * the state object and main.js reacts to `state.events`. Because nothing here
 * touches the browser, the same file runs under Node (see game.test.js).
 *
 * What exists in the game (doodles, upgrades, power-ups) lives in data.js;
 * this file decides what those things do.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./data.js'));
  else root.InkSwarm = factory(root.InkSwarmData);
})(typeof self !== 'undefined' ? self : this, function (Data) {
  'use strict';

  const { TUNING, ENEMIES, BOSS_ORDER, UPGRADES, PICKUPS, SHEETS, DESK_ITEMS, PLANES, EVENTS, STICKERS } = Data;
  const SHEET_KINDS = Object.keys(SHEETS);
  const TAU = Math.PI * 2;
  const STEP = 1 / 60;        // longest slice simulated at once; slower frames are split up
  const SOFT = 1;             // damage flag: lingering damage, no number pops up and armour ignores it
  const CRIT = 2;             // damage flag: a Red Pen hit

  const xpForLevel = (level) => Math.round(5 + 2 * (level - 1) + 0.12 * (level - 1) * (level - 1));
  // Difficulty curves, all driven by the seconds survived so far.
  const spawnsPerSecond = (t) => 1.4 + t * 0.022;
  const healthScale = (t) => 1 + (t / 85) * (t / 85);
  const speedScale = (t) => 1 + t / 700;
  const damageScale = (t) => 1 + t / 300;

  // Small seeded generator so a run can be replayed exactly (handy for tests).
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hash3(seed, a, b) {
    let h = Math.imul(seed ^ Math.imul(a | 0, 374761393), 668265263) ^ Math.imul(b | 0, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 2246822519);
    return (h ^ (h >>> 16)) >>> 0;
  }

  // Picks a key from a table of { weight } entries. `usable` can rule entries out.
  function pickWeighted(table, rnd, usable) {
    let total = 0;
    for (const key in table) {
      if (table[key].weight && (!usable || usable(table[key], key))) total += table[key].weight;
    }
    let roll = rnd() * total;
    for (const key in table) {
      const weight = table[key].weight;
      if (!weight || (usable && !usable(table[key], key))) continue;
      roll -= weight;
      if (roll < 0) return key;
    }
    return null;
  }

  function createGame(options) {
    const o = options || {};
    const seed = o.seed === undefined ? Math.floor(Math.random() * 4294967296) : o.seed;
    const s = {
      seed,
      rng: mulberry32(seed),
      phase: 'playing',       // 'playing' | 'levelup' | 'gameover'
      time: 0,
      kills: 0,
      viewW: o.viewW || 1280, // how much of the world is on screen, in world units
      viewH: o.viewH || 720,
      player: {
        x: 0, y: 0, r: 14, aim: 0,
        hp: 100, maxHp: 100, invuln: 0,
        speed: 220, damage: 10, fireRate: 3, bulletSpeed: 560, range: TUNING.range, cooldown: 0,
        projectiles: 1, rear: 0, pierce: 0, bounce: 0, blast: 0, crit: 0, chill: 0, leak: 0, shotSize: 1, homing: 0,
        orbitals: 0, stamp: 0, stampT: 2, rain: 0, rainT: 1, trail: 0, splat: 0, thorns: 0,
        regen: 0, shield: 0, shieldT: 0, revives: 0, magnet: 130,
        buzz: 0,              // seconds of Coffee left
        jam: 0,               // > 0 while a Blotter is soaking up your ink
        slowed: false,        // flying over something sticky
        zone: SHEET_KINDS[0], // the piece of the map under the plane
        vx: 0, vy: 0,
        // seconds left of the power-ups that belong to a piece of the map
        chalk: 0, compass: 0, compassAngle: 0, cape: 0, torch: 0, sharp: 0,
        bubbles: 0,           // hits the Bubble Wrap will still absorb
        level: 1, xp: 0, xpToNext: xpForLevel(1),
        upgrades: {},         // upgrade id -> times taken
        plane: 'plane',       // which of the PLANES this is
        picks: 3,             // how many upgrades are on offer at a level-up
      },
      enemies: [],
      bullets: [],            // your shots
      pellets: [],            // enemy ink
      gems: [],               // gold stars and hearts
      pickups: [],            // power-ups lying on the desk
      puddles: [],            // sticky ink left by doodles
      blasts: [],             // explosions waiting for their fuse
      strikes: [],            // pencils on their way down
      trail: [],              // highlighter trail
      cells: new Map(),       // generated pieces of the desk, see cellAt()
      orbitAngle: 0,
      spawnBudget: 0,
      nextBossAt: TUNING.bossEvery,
      bossCount: 0,
      nextPickupAt: 14,
      nextEventAt: 45,        // when the next surprise starts, see stepEvents()
      lastEvent: '',
      dark: 0,                // seconds of "Lights out!" left
      flee: 0,                // seconds of "Fire drill!" left
      goldT: 0, inkT: 0,      // seconds of "Gold rush!" and "Ink rain!" left
      eventAcc: 0,
      nextId: 1,
      freeze: 0,              // seconds of Stopwatch left
      pullX: 0, pullY: 0,     // drag from Magnet doodles, applied on the next step
      stats: {                // what the stickers and the report card want to know about this flight
        bosses: 0, darkKills: 0, revived: 0, events: 0, powerCount: 0,
        unhurt: 0,            // longest stretch (seconds) without losing HP
        lastHurt: 0,
        kinds: {}, sheets: {}, powers: {},     // doodles splatted, sheets visited, power-ups used
      },
      pendingLevels: 0,
      choices: [],            // upgrades on offer while phase === 'levelup'
      events: [],             // what happened during the latest update(), for sound and effects
    };
    s.stats.sheets[s.player.zone] = true;
    const plane = PLANES.find((it) => it.id === o.plane) || PLANES[0];
    s.player.plane = plane.id;
    for (const id in plane.starts) {
      for (let i = 0; i < plane.starts[id]; i++) grant(s.player, id);
    }
    if (plane.tweak) plane.tweak(s.player);
    // An opening wave close enough to see, so the action starts right away.
    for (let i = 0; i < 6; i++) {
      const a = s.rng() * TAU;
      const d = 380 + s.rng() * 160;
      spawnEnemy(s, 'scribble', Math.cos(a) * d, Math.sin(a) * d);
    }
    return s;
  }

  // ---- the desk ---------------------------------------------------------------------
  // The world is endless, so it is generated from the run's seed: the same spot
  // always belongs to the same piece of the map and holds the same clutter.

  // Which kind of sheet lies at sheet coordinates (sx, sy). Every run starts on plain squared paper.
  function sheetKind(s, sx, sy) {
    if (sx === 0 && sy === 0) return SHEET_KINDS[0];
    return SHEET_KINDS[hash3(s.seed ^ 0x5bd1e995, sx, sy) % SHEET_KINDS.length];
  }

  function zoneAt(s, x, y) {
    return sheetKind(s, Math.floor((x + TUNING.sheetX) / TUNING.sheetW), Math.floor((y + TUNING.sheetY) / TUNING.sheetH));
  }

  // What one of the plane's hits is worth right now (a Sharpener doubles it).
  const hitPower = (p) => p.damage * (p.sharp > 0 ? 2 : 1);

  // Is the plane flying in the dark? (The Night sky or a "Lights out!" surprise, and no Torch.)
  const inDark = (s) => (s.player.zone === 'night' || s.dark > 0) && s.player.torch <= 0;

  function cellAt(s, cx, cy) {
    const key = (cx + 32768) * 65536 + (cy + 32768);
    let cell = s.cells.get(key);
    if (cell) return cell;
    if (s.cells.size > 600) s.cells.clear();
    const rnd = mulberry32(hash3(s.seed, cx, cy));
    const C = TUNING.cell;
    cell = { items: [], spills: [] };
    const roll = rnd();
    const count = roll < 0.42 ? 1 : roll < 0.6 ? 2 : 0;
    for (let i = 0; i < count; i++) {
      const kind = pickWeighted(DESK_ITEMS, rnd);
      const r = DESK_ITEMS[kind].r;
      for (let attempt = 0; attempt < 5; attempt++) {
        const x = cx * C + r + 16 + rnd() * (C - 2 * (r + 16));
        const y = cy * C + r + 16 + rnd() * (C - 2 * (r + 16));
        if (Math.hypot(x, y) < r + 240) continue;         // keep the starting area clear
        if (cell.items.some((it) => Math.hypot(it.x - x, it.y - y) < it.r + r + 30)) continue;
        cell.items.push({ kind, x, y, r, turn: rnd() * TAU });
        break;
      }
    }
    if (rnd() < 0.22) {
      const r = 80 + rnd() * 50;
      const x = cx * C + r + 10 + rnd() * (C - 2 * (r + 10));
      const y = cy * C + r + 10 + rnd() * (C - 2 * (r + 10));
      if (Math.hypot(x, y) > r + 200) cell.spills.push({ x, y, r, seed: Math.floor(rnd() * 1e6) });
    }
    s.cells.set(key, cell);
    return cell;
  }

  // Pushes a circle out of every desk item it overlaps. Items never cross a
  // cell border, so only the cells under the circle need checking.
  function shove(s, obj, radius) {
    const C = TUNING.cell;
    const x1 = Math.floor((obj.x + radius) / C);
    const y1 = Math.floor((obj.y + radius) / C);
    for (let cy = Math.floor((obj.y - radius) / C); cy <= y1; cy++) {
      for (let cx = Math.floor((obj.x - radius) / C); cx <= x1; cx++) {
        const items = cellAt(s, cx, cy).items;
        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          const dx = obj.x - it.x;
          const dy = obj.y - it.y;
          const reach = it.r + radius;
          const d2 = dx * dx + dy * dy;
          if (d2 >= reach * reach) continue;
          const d = Math.sqrt(d2);
          obj.x = it.x + (d ? dx / d : 1) * reach;
          obj.y = it.y + (d ? dy / d : 0) * reach;
        }
      }
    }
  }

  function blocked(s, x, y, radius) {
    const C = TUNING.cell;
    const x1 = Math.floor((x + radius) / C);
    const y1 = Math.floor((y + radius) / C);
    for (let cy = Math.floor((y - radius) / C); cy <= y1; cy++) {
      for (let cx = Math.floor((x - radius) / C); cx <= x1; cx++) {
        const items = cellAt(s, cx, cy).items;
        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          const reach = it.r + radius;
          if ((x - it.x) * (x - it.x) + (y - it.y) * (y - it.y) < reach * reach) return true;
        }
      }
    }
    return false;
  }

  // Coffee spills slow everything; ink puddles only stick to the plane.
  function inSpill(s, x, y) {
    const spills = cellAt(s, Math.floor(x / TUNING.cell), Math.floor(y / TUNING.cell)).spills;
    for (let i = 0; i < spills.length; i++) {
      const sp = spills[i];
      if ((x - sp.x) * (x - sp.x) + (y - sp.y) * (y - sp.y) < sp.r * sp.r) return true;
    }
    return false;
  }

  function inPuddle(s, x, y) {
    for (let i = 0; i < s.puddles.length; i++) {
      const q = s.puddles[i];
      if ((x - q.x) * (x - q.x) + (y - q.y) * (y - q.y) < q.r * q.r) return true;
    }
    return false;
  }

  function addPuddle(s, x, y, r, life) {
    if (s.puddles.length >= 60) s.puddles.shift();
    s.puddles.push({ x, y, r, life, max: life, seed: Math.floor(s.rng() * 1e6), dead: false });
  }

  // ---- doodles: arriving, getting hurt, dying ------------------------------------------

  // Doodles walk in from a ring just outside the visible area.
  function ringRadius(s) {
    return Math.hypot(s.viewW, s.viewH) / 2 + 70;
  }

  // Where a doodle (re)appears: on the ring, or for 'inside' kinds somewhere on the visible page.
  function place(s, e) {
    const a = s.rng() * TAU;
    const d = e.def.appear === 'inside' ? Math.min(s.viewW, s.viewH) * (0.3 + 0.18 * s.rng()) : ringRadius(s);
    e.x = s.player.x + Math.cos(a) * d;
    e.y = s.player.y + Math.sin(a) * d;
    e.mode = '';
    if (e.def.move === 'still') e.sketch = 0.9;   // sketched onto the page: harmless until finished
  }

  function spawnEnemy(s, type, x, y) {
    const def = ENEMIES[type];
    const hp = def.hp * healthScale(s.time);
    const power = damageScale(s.time);
    const e = {
      id: s.nextId++, type, def, x: 0, y: 0, r: def.r,
      hp, maxHp: hp,
      speed: def.speed * (0.9 + s.rng() * 0.2),
      damage: Math.round(def.damage * power),
      power,                  // scales its ink shots and explosions
      xp: def.xp,
      age: 0, dead: false,
      vx: 0, vy: 0,
      mode: '', t: 0,         // what its movement is doing right now, and for how long
      dirX: 0, dirY: 0, wob: 0, spin: s.rng() < 0.5 ? 1 : -1,
      aim: 0, aimT: 0, cool: 0, burst: 0, burstT: 0, tick: 0,
      teleX: 0, teleY: 0, target: null, leader: null, kids: 0, loot: 0,
      plates: def.plates || 0,
      sketch: 0,              // seconds until it is fully drawn
      fresh: 0.15,            // just appeared: cannot be hurt for a blink
      ghost: false,           // faded out: shots pass through and it cannot hurt you
      awake: def.move !== 'ambush',
      flash: 0, sinceHit: 9,
      slow: 0, slowT: 0, dot: 0, dotT: 0, dotAcc: 0, hasteT: 0, guardT: 0,
      orbCd: 0, trailCd: 0, thornCd: 0, sweepCd: 0,
      zone: '', wearAcc: 0,   // the piece of the map it is standing on
    };
    if (x === undefined) {
      place(s, e);
    } else {
      e.x = x;
      e.y = y;
    }
    if (def.shoot) e.cool = def.shoot.every * (0.4 + 0.6 * s.rng());
    if (def.blink) e.t = def.blink.every * (0.5 + 0.5 * s.rng());
    if (def.spawns) e.tick = def.spawns.every;
    if (def.puddle) e.tick = def.puddle.every;
    s.enemies.push(e);
    return e;
  }

  // Spawns a doodle together with whatever always comes with it: its pack, or its chain.
  function spawnGroup(s, type) {
    const def = ENEMIES[type];
    const first = spawnEnemy(s, type);
    for (let i = 1; i < (def.pack || 1); i++) {
      const a = s.rng() * TAU;
      const d = 14 + s.rng() * 30;
      spawnEnemy(s, type, first.x + Math.cos(a) * d, first.y + Math.sin(a) * d);
    }
    if (def.chain) {
      const ux = first.x - s.player.x;
      const uy = first.y - s.player.y;
      const d = Math.hypot(ux, uy) || 1;
      let leader = first;
      for (let i = 1; i <= def.chain.count; i++) {
        const link = spawnEnemy(s, def.chain.type, first.x + (ux / d) * i * 22, first.y + (uy / d) * i * 22);
        link.leader = leader;
        leader = link;
      }
    }
    return first;
  }

  function dropGem(s, x, y, kind, value) {
    if (s.gems.length >= TUNING.maxGems) {
      // Too many on the ground: fold the oldest into the new one so no XP is lost.
      const oldest = s.gems.shift();
      if (kind === 'xp' && oldest.kind === 'xp') value += oldest.value;
    }
    s.gems.push({ x, y, kind, value, pulled: false, dead: false });
  }

  function spit(s, x, y, angle, speed, damage) {
    if (s.pellets.length >= 220) return;
    s.pellets.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, r: 6, damage, life: 5, dead: false });
  }

  // Returns true when the hit landed.
  function damageEnemy(s, e, amount, flags) {
    if (e.dead || e.ghost || e.fresh > 0 || e.sketch > 0) return false;
    const soft = flags & SOFT;
    if (e.plates > 0) {
      // Armour plates each swallow one whole hit.
      if (soft) return false;
      e.plates--;
      e.flash = 0.08;
      s.events.push({ type: 'clank', x: e.x, y: e.y });
      return true;
    }
    if (e.guardT > 0) amount *= 0.5;
    if (e.zone === 'chalk') amount *= 1.3;      // chalk doodles are brittle
    e.hp -= amount;
    e.flash = 0.08;
    e.sinceHit = 0;
    e.awake = true;
    if (!soft) {
      s.events.push({ type: 'hit', x: e.x, y: e.y, amount, crit: !!(flags & CRIT) });
      if (e.def.skittish) {
        const dx = e.x - s.player.x;
        const dy = e.y - s.player.y;
        const d = Math.hypot(dx, dy) || 1;
        const side = s.rng() < 0.5 ? 46 : -46;
        e.x += (-dy / d) * side;
        e.y += (dx / d) * side;
      }
    }
    if (e.hp <= 0) killEnemy(s, e);
    return true;
  }

  // Hurts every doodle within `radius` of a point, except `skip`.
  function burst(s, x, y, radius, amount, skip) {
    const list = s.enemies;
    for (let i = 0, n = list.length; i < n; i++) {
      const e = list[i];
      if (e === skip || e.dead) continue;
      const dx = e.x - x;
      const dy = e.y - y;
      const reach = radius + e.r;
      if (dx * dx + dy * dy <= reach * reach) damageEnemy(s, e, amount, 0);
    }
  }

  // An explosion, or (`ink`) a blob of ink rain landing: hurts the plane (`damage`)
  // and the doodles (`hurts`) caught in it.
  function detonate(s, x, y, radius, damage, hurts, ink) {
    s.events.push({ type: ink ? 'splash' : 'boom', x, y, r: radius });
    const p = s.player;
    if (damage > 0 && Math.hypot(p.x - x, p.y - y) < radius + p.r) hurtPlayer(s, damage);
    if (hurts > 0) burst(s, x, y, radius, hurts, null);
  }

  function killEnemy(s, e) {
    const def = e.def;
    const p = s.player;
    e.dead = true;
    s.kills++;
    s.stats.kinds[e.type] = true;
    if (def.boss) s.stats.bosses++;
    if (inDark(s)) s.stats.darkKills++;
    s.events.push({ type: 'kill', enemy: e.type, boss: !!def.boss, x: e.x, y: e.y, r: e.r, color: def.look.color });
    dropGem(s, e.x, e.y, 'xp', e.xp);
    for (let left = e.loot; left > 0; left -= 3) {            // a Magpie hands back what it stole
      dropGem(s, e.x + (s.rng() - 0.5) * 50, e.y + (s.rng() - 0.5) * 50, 'xp', Math.min(3, left));
    }
    if (def.boss || s.rng() < TUNING.healChance) dropGem(s, e.x + 16, e.y + 10, 'heal', TUNING.healAmount);
    if (def.split) {
      for (let i = 0; i < def.split.count; i++) {
        const a = s.rng() * TAU;
        const child = spawnEnemy(s, def.split.into, e.x + Math.cos(a) * e.r * 0.8, e.y + Math.sin(a) * e.r * 0.8);
        child.fresh = 0.25;
      }
    }
    if (def.deathRing) {
      const turn = s.rng() * TAU;
      for (let i = 0; i < def.deathRing.count; i++) {
        spit(s, e.x, e.y, turn + (i / def.deathRing.count) * TAU, def.deathRing.speed, Math.round(def.deathRing.damage * e.power));
      }
    }
    if (def.deathPuddle) addPuddle(s, e.x, e.y, def.deathPuddle.r, def.deathPuddle.life);
    if (def.explode) {
      s.blasts.push({
        x: e.x, y: e.y, r: def.explode.radius, delay: def.explode.fuse, dead: false,
        damage: Math.round(def.explode.damage * e.power), hurts: def.explode.hurts * healthScale(s.time),
      });
    }
    if (p.splat) {
      const radius = 46 + 12 * p.splat + e.r;
      s.events.push({ type: 'pop', x: e.x, y: e.y, r: radius });
      burst(s, e.x, e.y, radius, e.maxHp * 0.2 * p.splat, e);
    }
  }

  // Returns true when the plane actually lost HP.
  function hurtPlayer(s, amount) {
    const p = s.player;
    if (p.invuln > 0 || p.cape > 0 || s.phase !== 'playing') return false;
    if (p.bubbles > 0) {
      p.bubbles--;                          // Bubble Wrap: pop!
      p.invuln = 0.5;
      s.events.push({ type: 'bubble' });
      return false;
    }
    if (p.shield > 0 && p.shieldT <= 0) {
      p.shieldT = 15 - 3 * p.shield;        // Laminate recharges in 12, 9 or 6 seconds
      p.invuln = 0.5;
      s.events.push({ type: 'block' });
      return false;
    }
    p.hp -= amount;
    s.stats.lastHurt = s.time;
    p.invuln = 0.6;
    s.events.push({ type: 'hurt', amount });
    if (p.hp > 0) return true;
    if (p.revives > 0) {
      // Photocopy: back with half HP, and everything nearby is blown away.
      p.revives--;
      s.stats.revived++;
      p.hp = Math.ceil(p.maxHp / 2);
      p.invuln = 2.5;
      for (const e of s.enemies) {
        const dx = e.x - p.x;
        const dy = e.y - p.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d > 280 || e.dead) continue;
        if (!e.def.boss) {
          e.x += (dx / d) * 150;
          e.y += (dy / d) * 150;
        }
        damageEnemy(s, e, hitPower(p) * 5, 0);
      }
      s.events.push({ type: 'revive' });
    } else {
      p.hp = 0;
      s.phase = 'gameover';
      s.events.push({ type: 'gameover' });
    }
    return true;
  }

  // ---- the plane, arrivals and things to pick up ------------------------------------------

  function stepPlayer(s, dt, input) {
    const p = s.player;
    let ix = input && Number.isFinite(input.x) ? input.x : 0;
    let iy = input && Number.isFinite(input.y) ? input.y : 0;
    const length = Math.hypot(ix, iy);
    if (length > 1) { ix /= length; iy /= length; }
    p.slowed = inSpill(s, p.x, p.y) || inPuddle(s, p.x, p.y);
    const zone = zoneAt(s, p.x, p.y);
    if (zone !== p.zone) {
      p.zone = zone;
      s.events.push({ type: 'zone', kind: zone });
      s.stats.sheets[zone] = true;
    }
    const speed = p.speed * (p.buzz > 0 ? 1.35 : 1) * (p.cape > 0 ? 1.5 : 1) * (p.slowed ? 0.62 : 1);
    // On the slippery plastic folder the plane only gradually takes the direction you steer.
    const grip = zone === 'plastic' ? Math.min(1, 2.6 * dt) : 1;
    p.vx += (ix * speed - p.vx) * grip;
    p.vy += (iy * speed - p.vy) * grip;
    p.x += (p.vx + s.pullX) * dt;
    p.y += (p.vy + s.pullY) * dt;
    s.pullX = s.pullY = 0;
    shove(s, p, p.r);
    if (p.invuln > 0) p.invuln -= dt;
    if (p.buzz > 0) p.buzz -= dt;
    if (p.jam > 0) p.jam -= dt;
    if (p.shieldT > 0) p.shieldT -= dt;
    if (p.chalk > 0) p.chalk -= dt;
    if (p.compass > 0) p.compass -= dt;
    if (p.cape > 0) p.cape -= dt;
    if (p.torch > 0) p.torch -= dt;
    if (p.sharp > 0) p.sharp -= dt;
    if (p.regen > 0) p.hp = Math.min(p.maxHp, p.hp + p.regen * dt);
  }

  function stepSpawns(s, dt) {
    if (s.freeze <= 0) {
      s.spawnBudget += spawnsPerSecond(s.time) * dt;
      while (s.spawnBudget >= 1) {
        s.spawnBudget -= 1;
        if (s.enemies.length >= TUNING.maxEnemies) continue;
        spawnGroup(s, pickWeighted(ENEMIES, s.rng, (def) => s.time >= def.from) || 'scribble');
      }
    }
    if (s.time >= s.nextBossAt) {
      s.nextBossAt += TUNING.bossEvery;
      const type = BOSS_ORDER[s.bossCount++ % BOSS_ORDER.length];
      spawnEnemy(s, type);
      s.events.push({ type: 'boss', name: ENEMIES[type].name });
    }
    if (s.time >= s.nextPickupAt) {
      s.nextPickupAt += 16 + s.rng() * 10;
      const p = s.player;
      const a = s.rng() * TAU;
      const d = 380 + s.rng() * 240;
      const spot = { kind: '', x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d, life: 28, dead: false };
      shove(s, spot, 30);
      // Special pieces of the map mostly hand out their own power-up.
      const own = SHEETS[zoneAt(s, spot.x, spot.y)].power;
      spot.kind = own && s.rng() < 0.65
        ? own
        : pickWeighted(PICKUPS, s.rng, (def, key) => key !== 'plaster' || p.hp < p.maxHp * 0.75);
      if (s.pickups.length >= 4) s.pickups.shift();
      s.pickups.push(spot);
      s.events.push({ type: 'drop', kind: spot.kind });
    }
  }

  function usePickup(s, kind) {
    const p = s.player;
    switch (kind) {
      case 'eraser':
        for (let i = 0, n = s.enemies.length; i < n; i++) {
          const e = s.enemies[i];
          if (e.dead || Math.hypot(e.x - p.x, e.y - p.y) > 560) continue;
          e.fresh = e.sketch = 0;
          e.ghost = false;
          if (e.def.boss) {
            e.plates = 0;
            damageEnemy(s, e, e.maxHp * 0.2, 0);
          } else {
            killEnemy(s, e);
          }
        }
        s.pellets.length = 0;
        break;
      case 'magnet':
        for (const g of s.gems) g.pulled = true;
        break;
      case 'coffee':
        p.buzz = 8;
        break;
      case 'clock':
        s.freeze = 4;
        break;
      case 'plaster':
        p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.4);
        break;
      case 'sticker':
        p.xp = Math.max(p.xp, p.xpToNext);
        break;
      // The power-ups that belong to a piece of the map:
      case 'chalk': p.chalk = 10; break;
      case 'compass': p.compass = 8; break;
      case 'cape': p.cape = 6; break;
      case 'torch': p.torch = 20; break;
      case 'bubble': p.bubbles = 3; break;
      case 'sharpener': p.sharp = 10; break;
      case 'shower':
        for (let i = 0; i < 24; i++) {
          const a = s.rng() * TAU;
          const d = 60 + s.rng() * 200;
          dropGem(s, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, 'xp', 1 + Math.floor(p.level / 10));
        }
        break;
    }
    s.stats.powers[kind] = true;
    s.stats.powerCount++;
    s.events.push({ type: 'power', kind, name: PICKUPS[kind].name });
  }

  function stepPickups(s, dt) {
    const p = s.player;
    for (const k of s.pickups) {
      k.life -= dt;
      if (k.life <= 0) {
        k.dead = true;
      } else if (Math.hypot(k.x - p.x, k.y - p.y) < p.r + 24) {
        k.dead = true;
        usePickup(s, k.kind);
      }
    }
  }

  function stepGems(s, dt) {
    const p = s.player;
    for (const g of s.gems) {
      if (g.dead) continue;
      const dx = p.x - g.x;
      const dy = p.y - g.y;
      const d = Math.hypot(dx, dy);
      if (d < p.r + 10) {
        g.dead = true;
        if (g.kind === 'heal') {
          p.hp = Math.min(p.maxHp, p.hp + g.value);
          s.events.push({ type: 'heal', amount: g.value });
        } else {
          const double = p.zone === 'stars';      // on the star chart every star counts twice
          p.xp += double ? g.value * 2 : g.value;
          s.events.push({ type: 'pickup', double });
        }
      } else if (g.pulled || d < p.magnet) {
        const pull = Math.min((g.pulled ? 900 : 480) * dt, d);
        g.x += (dx / d) * pull;
        g.y += (dy / d) * pull;
      }
    }
  }

  // ---- how doodles move -------------------------------------------------------------------
  // Each MOVE sets the doodle's velocity (e.vx, e.vy) for this step. (ux, uy) points
  // from the doodle to the plane, `d` is the distance and `speed` its speed right now.

  const CHARGE = { trigger: 260, dash: 4.5, time: 0.55 };

  const MOVES = {
    chase(s, e, def, dt, ux, uy, d, speed) {
      e.vx = ux * speed;
      e.vy = uy * speed;
    },

    weave(s, e, def, dt, ux, uy, d, speed) {
      const sway = Math.sin(e.age * 4 + e.id) * 0.9;
      e.vx = (ux - uy * sway) * speed;
      e.vy = (uy + ux * sway) * speed;
    },

    jitter(s, e, def, dt, ux, uy, d, speed) {
      e.t -= dt;
      if (e.t <= 0) {
        e.t = 0.2 + s.rng() * 0.2;
        e.wob = (s.rng() - 0.5) * 2.6;
      }
      const cos = Math.cos(e.wob);
      const sin = Math.sin(e.wob);
      e.vx = (ux * cos - uy * sin) * speed;
      e.vy = (ux * sin + uy * cos) * speed;
    },

    hop(s, e, def, dt, ux, uy, d, speed) {
      e.t -= dt;
      if (e.t <= 0) {
        if (e.mode === 'jump') {
          e.mode = 'sit';
          e.t = 0.55;
        } else {
          e.mode = 'jump';
          e.t = 0.32;
          e.dirX = ux;
          e.dirY = uy;
        }
      }
      const leap = e.mode === 'jump' ? 3.2 : 0;
      e.vx = e.dirX * speed * leap;
      e.vy = e.dirY * speed * leap;
    },

    spiral(s, e, def, dt, ux, uy, d, speed) {
      e.vx = (ux * 0.55 - uy * 0.85 * e.spin) * speed;
      e.vy = (uy * 0.55 + ux * 0.85 * e.spin) * speed;
    },

    // Walks up, stops to aim (mode 'windup', drawn as a warning line), dashes, rests.
    charge(s, e, def, dt, ux, uy, d, speed) {
      const c = def.charge || CHARGE;
      e.t -= dt;
      if (e.mode === 'windup') {
        e.vx = e.vy = 0;
        if (e.t <= 0) { e.mode = 'dash'; e.t = c.time; }
      } else if (e.mode === 'dash') {
        e.vx = e.dirX * speed * c.dash;
        e.vy = e.dirY * speed * c.dash;
        if (e.t <= 0) { e.mode = 'rest'; e.t = 0.7; }
      } else if (e.mode === 'rest') {
        e.vx = e.vy = 0;
        if (e.t <= 0) e.mode = '';
      } else {
        e.vx = ux * speed;
        e.vy = uy * speed;
        if (d < c.trigger) {
          e.mode = 'windup';
          e.t = 0.6;
          e.dirX = ux;
          e.dirY = uy;
          e.aim = Math.atan2(uy, ux);
        }
      }
    },

    orbit(s, e, def, dt, ux, uy, d, speed) {
      const o = def.orbit;
      if (o.dive) {
        e.t -= dt;
        if (e.t <= 0) {
          e.mode = e.mode === 'dive' ? '' : 'dive';
          e.t = e.mode === 'dive' ? 1.1 : o.dive;
        }
        if (e.mode === 'dive') {
          e.vx = ux * speed * 1.5;
          e.vy = uy * speed * 1.5;
          return;
        }
      }
      const inward = Math.max(-1, Math.min(1, (d - o.radius) / 60)) * 0.8;
      e.vx = (ux * inward - uy * e.spin) * speed;
      e.vy = (uy * inward + ux * e.spin) * speed;
    },

    keepaway(s, e, def, dt, ux, uy, d, speed) {
      const keep = def.keep || 300;
      if (d > keep + 40) {
        e.vx = ux * speed;
        e.vy = uy * speed;
      } else if (d < keep - 60) {
        e.vx = -ux * speed * 0.8;
        e.vy = -uy * speed * 0.8;
      } else {
        e.vx = -uy * e.spin * speed * 0.5;
        e.vy = ux * e.spin * speed * 0.5;
      }
    },

    // Rolls in, then bounces off the edges of what you can see.
    bounce(s, e, def, dt, ux, uy, d, speed) {
      if (!e.mode) {
        const a = Math.atan2(uy, ux) + (s.rng() - 0.5) * 1.2;
        e.mode = 'roll';
        e.dirX = Math.cos(a);
        e.dirY = Math.sin(a);
      }
      const relX = e.x - s.player.x;
      const relY = e.y - s.player.y;
      const halfW = s.viewW / 2 - e.r;
      const halfH = s.viewH / 2 - e.r;
      if (e.mode === 'roll' && Math.abs(relX) < halfW && Math.abs(relY) < halfH) e.mode = 'in';
      if (e.mode === 'in') {
        if ((relX > halfW && e.dirX > 0) || (relX < -halfW && e.dirX < 0)) e.dirX = -e.dirX;
        if ((relY > halfH && e.dirY > 0) || (relY < -halfH && e.dirY < 0)) e.dirY = -e.dirY;
      }
      e.vx = e.dirX * speed;
      e.vy = e.dirY * speed;
    },

    // Flies in a straight line through where you were; comes around again once it has passed.
    streak(s, e, def, dt, ux, uy, d, speed) {
      if (!e.mode) {
        e.mode = 'fly';
        e.dirX = ux;
        e.dirY = uy;
      }
      e.vx = e.dirX * speed;
      e.vy = e.dirY * speed;
      if (d > ringRadius(s) + 40 && ux * e.dirX + uy * e.dirY < 0) place(s, e);
    },

    still(s, e) {
      e.vx = e.vy = 0;
    },

    // Chain links trail the piece in front; a link that loses its leader becomes a head.
    follow(s, e, def, dt, ux, uy, d, speed) {
      const lead = e.leader;
      if (!lead || lead.dead) {
        e.leader = null;
        MOVES.weave(s, e, def, dt, ux, uy, d, speed);
        return;
      }
      const dx = lead.x - e.x;
      const dy = lead.y - e.y;
      const gap = Math.hypot(dx, dy) || 1;
      const want = e.r + lead.r + 1;
      const v = gap > want ? Math.min(speed * 1.8, (gap - want) / dt) : 0;
      e.vx = (dx / gap) * v;
      e.vy = (dy / gap) * v;
    },

    // Creeps closer, then marks a spot next to you (mode 'windup') and jumps there.
    blink(s, e, def, dt, ux, uy, d, speed) {
      e.t -= dt;
      if (e.mode === 'windup') {
        e.vx = e.vy = 0;
        if (e.t <= 0) {
          s.events.push({ type: 'blink', x: e.x, y: e.y });
          e.x = e.teleX;
          e.y = e.teleY;
          e.mode = '';
          e.t = def.blink.every;
        }
        return;
      }
      e.vx = ux * speed;
      e.vy = uy * speed;
      if (e.t <= 0 && d < 760) {
        const a = s.rng() * TAU;
        const far = 130 + s.rng() * 70 + e.r;
        e.mode = 'windup';
        e.t = 0.7;
        e.teleX = s.player.x + Math.cos(a) * far;
        e.teleY = s.player.y + Math.sin(a) * far;
      }
    },

    // Goes for the nearest gold star and swallows it; chases you half-heartedly when there are none.
    steal(s, e, def, dt, ux, uy, d, speed) {
      e.t -= dt;
      if (e.t <= 0 || !e.target || e.target.dead) {
        e.t = 0.4;
        e.target = null;
        let nearest = 700 * 700;
        for (const g of s.gems) {
          if (g.dead || g.kind !== 'xp' || g.pulled) continue;
          const d2 = (g.x - e.x) * (g.x - e.x) + (g.y - e.y) * (g.y - e.y);
          if (d2 < nearest) { nearest = d2; e.target = g; }
        }
      }
      const g = e.target;
      if (!g) {
        e.vx = ux * speed * 0.6;
        e.vy = uy * speed * 0.6;
        return;
      }
      const dx = g.x - e.x;
      const dy = g.y - e.y;
      const gap = Math.hypot(dx, dy) || 1;
      if (gap < e.r + 6) {
        g.dead = true;
        e.loot += g.value;
        e.target = null;
        e.vx = e.vy = 0;
      } else {
        e.vx = (dx / gap) * speed;
        e.vy = (dy / gap) * speed;
      }
    },

    // Lies still, disguised, until you come close.
    ambush(s, e, def, dt, ux, uy, d, speed) {
      if (!e.awake && d < 150) {
        e.awake = true;
        s.events.push({ type: 'wake', x: e.x, y: e.y });
      }
      e.vx = e.awake ? ux * speed : 0;
      e.vy = e.awake ? uy * speed : 0;
    },
  };

  // Aimed shots, bursts and rings of ink.
  function stepShoot(s, e, sh, dt, ux, uy, d) {
    const damage = Math.round(sh.damage * e.power);
    if (e.burst > 0) {
      e.burstT -= dt;
      if (e.burstT <= 0) {
        spit(s, e.x, e.y, Math.atan2(uy, ux), sh.speed, damage);
        e.burst--;
        e.burstT = 0.14;
      }
      return;
    }
    if (e.aimT > 0) {
      // Taking aim (drawn as a thin line). The aim locks just before the shot, so you can sidestep.
      e.aimT -= dt;
      if (e.aimT > 0.3) e.aim = Math.atan2(uy, ux);
      if (e.aimT <= 0) {
        spit(s, e.x, e.y, e.aim, sh.speed, damage);
        s.events.push({ type: 'spit' });
        e.cool = sh.every;
      }
      return;
    }
    e.cool -= dt;
    if (e.cool > 0 || d > 640) return;
    e.cool = sh.every;
    if (sh.windup) {
      e.aimT = sh.windup;
      e.aim = Math.atan2(uy, ux);
      return;
    }
    if (sh.ring) {
      const turn = s.rng() * TAU;
      for (let i = 0; i < sh.ring; i++) spit(s, e.x, e.y, turn + (i / sh.ring) * TAU, sh.speed, damage);
    } else if (sh.burst) {
      e.burst = sh.burst;
      e.burstT = 0;
    } else {
      const count = sh.count || 1;
      const aim = Math.atan2(uy, ux);
      for (let i = 0; i < count; i++) spit(s, e.x, e.y, aim + (i - (count - 1) / 2) * (sh.spread || 0), sh.speed, damage);
    }
    s.events.push({ type: 'spit' });
  }

  function stepEnemies(s, dt) {
    const p = s.player;
    const list = s.enemies;
    const farAway = ringRadius(s) * 2;
    const speedUp = speedScale(s.time);
    const frozen = s.freeze > 0;
    for (let i = 0, n = list.length; i < n; i++) {
      const e = list[i];
      if (e.dead) continue;
      const def = e.def;
      if (e.flash > 0) e.flash -= dt;
      if (e.fresh > 0) e.fresh -= dt;
      if (e.orbCd > 0) e.orbCd -= dt;
      if (e.trailCd > 0) e.trailCd -= dt;
      if (e.thornCd > 0) e.thornCd -= dt;
      if (e.sweepCd > 0) e.sweepCd -= dt;
      if (e.guardT > 0) e.guardT -= dt;
      e.sinceHit += dt;
      e.zone = zoneAt(s, e.x, e.y);
      if (e.zone === 'sand') {
        // Sandpaper grinds doodles down, bosses much more slowly.
        e.wearAcc += dt;
        if (e.wearAcc >= 0.5) {
          e.wearAcc -= 0.5;
          damageEnemy(s, e, e.maxHp * (def.boss ? 0.005 : 0.02), SOFT);
          if (e.dead) continue;
        }
      }
      if (e.dotT > 0) {
        // Leaky Pen: ink that keeps eating away at it.
        e.dotT -= dt;
        e.dotAcc += dt;
        if (e.dotAcc >= 0.5) {
          e.dotAcc -= 0.5;
          damageEnemy(s, e, e.dot * 0.5, SOFT);
          if (e.dead) continue;
        }
      }
      if (frozen) continue;
      if (e.sketch > 0) { e.sketch -= dt; continue; }
      e.age += dt;

      if (def.phase) e.ghost = e.age % (def.phase.on + def.phase.off) > def.phase.on;
      if (def.regen && e.sinceHit > 1.5 && e.hp < e.maxHp) e.hp = Math.min(e.maxHp, e.hp + def.regen * e.maxHp * dt);
      if (def.grow && e.r < def.grow.max) {
        const more = def.grow.hp * healthScale(s.time) * dt;
        e.r += def.grow.rate * dt;
        e.hp += more;
        e.maxHp += more;
      }

      let dx = p.x - e.x;
      let dy = p.y - e.y;
      let d = Math.hypot(dx, dy) || 1;
      if (d > farAway && !e.leader) {
        place(s, e);          // outrun and left far behind: bring it back around instead of wasting it
        continue;
      }
      const ux = dx / d;
      const uy = dy / d;

      let speed = e.speed * speedUp;
      if (e.slowT > 0) { e.slowT -= dt; speed *= 1 - e.slow; }
      if (e.hasteT > 0) { e.hasteT -= dt; speed *= 1.5; }
      if (def.enrage && e.hp < e.maxHp * 0.5) speed *= def.enrage;
      if (p.torch > 0) speed *= 0.7;        // dazzled by the Torch
      if (inSpill(s, e.x, e.y)) speed *= 0.6;
      const chained = def.move === 'follow' && e.leader && !e.leader.dead;
      if (s.flee > 0 && !def.boss && def.move !== 'still' && !chained) {
        e.vx = -ux * speed;   // fire drill: run for it
        e.vy = -uy * speed;
      } else {
        MOVES[def.move || 'chase'](s, e, def, dt, ux, uy, d, speed);
      }
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      shove(s, e, e.r);

      if (def.shoot && e.awake) stepShoot(s, e, def.shoot, dt, ux, uy, d);
      if (def.pull && d < def.pull.radius) {
        s.pullX -= ux * def.pull.force;
        s.pullY -= uy * def.pull.force;
      }
      if (def.puddle || def.spawns) {
        e.tick -= dt;
        if (e.tick <= 0) {
          if (def.puddle) {
            e.tick = def.puddle.every;
            addPuddle(s, e.x, e.y, def.puddle.r, def.puddle.life);
          } else {
            e.tick = def.spawns.every;
            if (e.kids < def.spawns.max && list.length < TUNING.maxEnemies) {
              const a = s.rng() * TAU;
              spawnEnemy(s, def.spawns.type, e.x + Math.cos(a) * (e.r + 8), e.y + Math.sin(a) * (e.r + 8));
              e.kids++;
            }
          }
        }
      }

      if (e.ghost) continue;
      dx = p.x - e.x;
      dy = p.y - e.y;
      d = Math.hypot(dx, dy);
      const touch = e.r + p.r;
      if (d >= touch) continue;
      if (p.cape > 0) {
        // Cape: the plane rams straight through instead of getting hurt.
        if (e.thornCd <= 0) {
          e.thornCd = 0.3;
          if (!def.boss && d > 0) {
            e.x -= (dx / d) * 90;
            e.y -= (dy / d) * 90;
          }
          damageEnemy(s, e, hitPower(p) * 6, 0);
        }
        continue;
      }
      if (def.explode) {
        e.dead = true;
        detonate(s, e.x, e.y, def.explode.radius, Math.round(def.explode.damage * e.power), def.explode.hurts * healthScale(s.time));
        continue;
      }
      if (d > 0) {
        // Keep it at the edge of the plane instead of letting it sit inside.
        e.x = p.x - (dx / d) * touch;
        e.y = p.y - (dy / d) * touch;
      }
      if (e.damage > 0) hurtPlayer(s, e.damage);
      if (p.thorns && e.thornCd <= 0) {
        e.thornCd = 0.5;
        damageEnemy(s, e, hitPower(p) * 2 * p.thorns, 0);
      }
    }
    if (!frozen) {
      separate(list);
      stepAuras(s, dt);
    }
  }

  // Push overlapping doodles apart so the swarm spreads out instead of stacking.
  function separate(list) {
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (a.dead) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        const reach = a.r + b.r;
        const dx = b.x - a.x;
        if (dx > reach || dx < -reach) continue;
        const dy = b.y - a.y;
        if (dy > reach || dy < -reach) continue;
        const d2 = dx * dx + dy * dy;
        if (d2 >= reach * reach || d2 === 0 || b.dead) continue;
        const d = Math.sqrt(d2);
        const push = ((reach - d) / d) * 0.5;
        const share = (b.r * b.r) / (a.r * a.r + b.r * b.r);   // big ones barely budge
        a.x -= dx * push * share;
        a.y -= dy * push * share;
        b.x += dx * push * (1 - share);
        b.y += dy * push * (1 - share);
      }
    }
  }

  // Drummers speed up, Medics heal and Umbrellas shield the doodles around them;
  // a Blotter slows down your pen instead.
  function stepAuras(s, dt) {
    const p = s.player;
    const list = s.enemies;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      const aura = e.def.aura;
      if (!aura || e.dead || e.sketch > 0) continue;
      if (aura.kind === 'jam') {
        if (Math.hypot(p.x - e.x, p.y - e.y) < aura.radius) p.jam = 0.25;
        continue;
      }
      const reach = aura.radius * aura.radius;
      for (let j = 0; j < list.length; j++) {
        const o = list[j];
        if (o === e || o.dead || (o.x - e.x) * (o.x - e.x) + (o.y - e.y) * (o.y - e.y) > reach) continue;
        if (aura.kind === 'haste') o.hasteT = 0.25;
        else if (aura.kind === 'guard') o.guardT = 0.25;
        else if (o.hp < o.maxHp) o.hp = Math.min(o.maxHp, o.hp + o.maxHp * 0.08 * dt);
      }
    }
  }

  // ---- the plane's weapons -------------------------------------------------------------------

  // Can shots be aimed at it? Not while it is faded out, still being drawn, or disguised.
  const targetable = (e) => !e.dead && !e.ghost && e.sketch <= 0 && e.awake;

  function nearestEnemy(s, x, y, reach, exclude) {
    let found = null;
    let nearest = reach * reach;
    for (let i = 0; i < s.enemies.length; i++) {
      const e = s.enemies[i];
      if (!targetable(e) || (exclude && exclude.indexOf(e.id) !== -1)) continue;
      const d2 = (e.x - x) * (e.x - x) + (e.y - y) * (e.y - y);
      if (d2 < nearest) { nearest = d2; found = e; }
    }
    return found;
  }

  function volley(s, aim, count) {
    const p = s.player;
    const reach = p.zone === 'blueprint' ? 1.3 : 1;     // on the Blueprint shots fly further and faster
    const chalk = p.chalk > 0;                          // Chalk: thick shots that go through everything
    for (let i = 0; i < count; i++) {
      const a = aim + (i - (count - 1) / 2) * TUNING.spread;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      s.bullets.push({
        x: p.x + cos * p.r, y: p.y + sin * p.r,
        vx: cos * p.bulletSpeed * reach, vy: sin * p.bulletSpeed * reach,
        r: 4 * p.shotSize * (chalk ? 2.5 : 1), damage: hitPower(p), crit: s.rng() < p.crit, chalk,
        pierce: chalk ? 99 : p.pierce, bounce: p.bounce,
        life: (p.range * 1.15) / p.bulletSpeed,
        hit: [],              // ids of doodles this shot already touched
        dead: false,
      });
    }
  }

  function stepShooting(s, dt) {
    const p = s.player;
    p.cooldown -= dt;
    if (p.cooldown > 0) return;
    const target = nearestEnemy(s, p.x, p.y, p.range * (p.zone === 'blueprint' ? 1.3 : 1), null);
    if (!target) { p.cooldown = 0; return; }
    p.aim = Math.atan2(target.y - p.y, target.x - p.x);
    volley(s, p.aim, p.projectiles);
    if (p.rear) volley(s, p.aim + Math.PI, p.rear);
    const rate = p.fireRate * (p.buzz > 0 ? 1.5 : 1) * (p.jam > 0 ? 0.6 : 1) * (p.zone === 'comic' ? 1.3 : 1);
    p.cooldown = Math.max(0, p.cooldown + 1 / rate);
    s.events.push({ type: 'shoot' });
  }

  // Everything a shot does to the doodle it touches.
  function strike(s, b, e) {
    const p = s.player;
    const amount = b.crit ? b.damage * 3 : b.damage;
    const speed = Math.hypot(b.vx, b.vy) || 1;
    const knock = e.def.boss ? 0 : 60 / e.r;
    e.x += (b.vx / speed) * knock;
    e.y += (b.vy / speed) * knock;
    if (damageEnemy(s, e, amount, b.crit ? CRIT : 0) && !e.dead) {
      if (p.chill) {
        e.slow = Math.min(0.6, 0.2 * p.chill) * (e.def.boss ? 0.5 : 1);
        e.slowT = 2;
      }
      if (p.leak) {
        e.dot = hitPower(p) * 0.3 * p.leak;
        e.dotT = 3;
      }
    }
    if (p.blast) {
      const radius = 30 + 14 * p.blast;
      s.events.push({ type: 'pop', x: b.x, y: b.y, r: radius });
      burst(s, b.x, b.y, radius, amount * 0.5, e);
    }
  }

  function stepBullets(s, dt) {
    const p = s.player;
    const list = s.enemies;
    for (const b of s.bullets) {
      if (p.homing) {
        // Compass: bend toward the nearest doodle, a little each step.
        const target = nearestEnemy(s, b.x, b.y, 230, b.hit);
        if (target) {
          const now = Math.atan2(b.vy, b.vx);
          const want = Math.atan2(target.y - b.y, target.x - b.x);
          const most = 2.4 * p.homing * dt;
          const turn = Math.max(-most, Math.min(most, Math.atan2(Math.sin(want - now), Math.cos(want - now))));
          const speed = Math.hypot(b.vx, b.vy);
          b.vx = Math.cos(now + turn) * speed;
          b.vy = Math.sin(now + turn) * speed;
        }
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      if (b.life <= 0) { b.dead = true; continue; }
      if (blocked(s, b.x, b.y, b.r)) {
        b.dead = true;
        s.events.push({ type: 'thud', x: b.x, y: b.y });
        continue;
      }
      for (let i = 0, n = list.length; i < n; i++) {
        const e = list[i];
        if (e.dead || e.ghost || e.sketch > 0 || e.fresh > 0) continue;
        const dx = e.x - b.x;
        const dy = e.y - b.y;
        const reach = e.r + b.r;
        if (dx * dx + dy * dy > reach * reach || b.hit.indexOf(e.id) !== -1) continue;
        b.hit.push(e.id);
        strike(s, b, e);
        if (b.pierce > 0) { b.pierce--; continue; }
        if (b.bounce > 0) {
          // Rubber Band: head for another doodle instead of stopping here.
          const next = nearestEnemy(s, b.x, b.y, 280, b.hit);
          if (next) {
            const speed = Math.hypot(b.vx, b.vy);
            const a = Math.atan2(next.y - b.y, next.x - b.x);
            b.vx = Math.cos(a) * speed;
            b.vy = Math.sin(a) * speed;
            b.life = Math.max(b.life, 0.45);
            b.bounce--;
            break;
          }
        }
        b.dead = true;
        break;
      }
    }
  }

  // Where the orbiting erasers are right now (also used by the renderer).
  function orbitals(s) {
    const p = s.player;
    const spots = [];
    for (let i = 0; i < p.orbitals; i++) {
      const a = s.orbitAngle + (i * TAU) / p.orbitals;
      spots.push({ x: p.x + Math.cos(a) * TUNING.orbitRadius, y: p.y + Math.sin(a) * TUNING.orbitRadius, angle: a });
    }
    return spots;
  }

  function stepOrbitals(s, dt) {
    const p = s.player;
    s.orbitAngle = (s.orbitAngle + dt * 2.8) % TAU;
    for (const spot of orbitals(s)) {
      for (let i = 0, n = s.enemies.length; i < n; i++) {
        const e = s.enemies[i];
        if (e.dead || e.orbCd > 0) continue;
        const dx = e.x - spot.x;
        const dy = e.y - spot.y;
        const reach = e.r + TUNING.orbitSize;
        if (dx * dx + dy * dy > reach * reach) continue;
        e.orbCd = 0.4;
        if (!e.def.boss) {
          const ax = e.x - p.x;
          const ay = e.y - p.y;
          const away = Math.hypot(ax, ay) || 1;
          e.x += (ax / away) * (160 / e.r);
          e.y += (ay / away) * (160 / e.r);
        }
        damageEnemy(s, e, hitPower(p) * 0.9, 0);
      }
      for (const q of s.pellets) {
        const reach = TUNING.orbitSize + q.r + 4;
        if (q.dead || (q.x - spot.x) * (q.x - spot.x) + (q.y - spot.y) * (q.y - spot.y) > reach * reach) continue;
        q.dead = true;
        s.events.push({ type: 'rub', x: q.x, y: q.y });
      }
    }
  }

  // Rubber Stamp, Pencil Rain, Highlighter and the Compass power-up.
  function stepGadgets(s, dt) {
    const p = s.player;
    const list = s.enemies;
    const power = hitPower(p);

    if (p.compass > 0) {
      // A sharp arm sweeping around the plane; it cuts whatever it passes over.
      p.compassAngle = (p.compassAngle + dt * 5) % TAU;
      const ax = Math.cos(p.compassAngle);
      const ay = Math.sin(p.compassAngle);
      for (let i = 0, n = list.length; i < n; i++) {
        const e = list[i];
        if (e.dead || e.sweepCd > 0) continue;
        const rx = e.x - p.x;
        const ry = e.y - p.y;
        const along = Math.max(0, Math.min(190, rx * ax + ry * ay));
        const offX = rx - ax * along;
        const offY = ry - ay * along;
        if (offX * offX + offY * offY > (e.r + 6) * (e.r + 6)) continue;
        e.sweepCd = 0.3;
        damageEnemy(s, e, power * 3, 0);
      }
    }

    if (p.stamp) {
      p.stampT -= dt;
      const radius = 100 + 22 * p.stamp;
      if (p.stampT <= 0) {
        if (nearestEnemy(s, p.x, p.y, radius, null)) {
          p.stampT = 5 - 0.5 * p.stamp;
          s.events.push({ type: 'stamp', x: p.x, y: p.y, r: radius });
          for (let i = 0, n = list.length; i < n; i++) {
            const e = list[i];
            const dx = e.x - p.x;
            const dy = e.y - p.y;
            const d = Math.hypot(dx, dy) || 1;
            if (e.dead || d > radius + e.r) continue;
            if (!e.def.boss) {
              e.x += (dx / d) * 36;
              e.y += (dy / d) * 36;
            }
            damageEnemy(s, e, power * 2.5, 0);
          }
        } else {
          p.stampT = 0.2;       // nothing in reach: keep the stamp ready
        }
      }
    }

    if (p.rain) {
      p.rainT -= dt;
      if (p.rainT <= 0) {
        p.rainT = 2;
        const near = list.filter((e) => targetable(e) && Math.hypot(e.x - p.x, e.y - p.y) < 520);
        for (let i = 0; i < p.rain && near.length; i++) {
          const e = near[Math.floor(s.rng() * near.length)];
          s.strikes.push({ x: e.x + e.vx * 0.45, y: e.y + e.vy * 0.45, r: 44, delay: 0.45, damage: power * 4, dead: false });
        }
      }
    }
    for (const k of s.strikes) {
      k.delay -= dt;
      if (k.delay > 0) continue;
      k.dead = true;
      s.events.push({ type: 'strike', x: k.x, y: k.y, r: k.r });
      burst(s, k.x, k.y, k.r, k.damage, null);
    }

    if (p.trail) {
      const last = s.trail[s.trail.length - 1];
      if (!last || Math.hypot(p.x - last.x, p.y - last.y) >= 18) {
        s.trail.push({ x: p.x, y: p.y, life: 1.4 + 0.6 * p.trail, dead: false });
      }
    }
    for (const t of s.trail) {
      t.life -= dt;
      if (t.life <= 0) t.dead = true;
    }
    if (s.trail.length) {
      const amount = power * (0.5 + 0.3 * p.trail);
      for (let i = 0, n = list.length; i < n; i++) {
        const e = list[i];
        if (e.dead || e.trailCd > 0) continue;
        const reach = (16 + e.r) * (16 + e.r);
        for (const t of s.trail) {
          if ((t.x - e.x) * (t.x - e.x) + (t.y - e.y) * (t.y - e.y) > reach) continue;
          e.trailCd = 0.25;
          damageEnemy(s, e, amount, SOFT);
          break;
        }
      }
    }
  }

  // Enemy ink, explosions on a fuse, and puddles drying up.
  function stepHazards(s, dt) {
    const p = s.player;
    if (s.freeze <= 0) {
      for (const q of s.pellets) {
        q.x += q.vx * dt;
        q.y += q.vy * dt;
        q.life -= dt;
        if (q.life <= 0 || blocked(s, q.x, q.y, q.r)) {
          q.dead = true;
        } else if (Math.hypot(q.x - p.x, q.y - p.y) < p.r + q.r - 2) {
          q.dead = true;
          hurtPlayer(s, q.damage);
        }
      }
    }
    for (const b of s.blasts) {
      b.delay -= dt;
      if (b.delay > 0) continue;
      b.dead = true;
      detonate(s, b.x, b.y, b.r, b.damage, b.hurts, b.ink);
    }
    for (const q of s.puddles) {
      q.life -= dt;
      if (q.life <= 0) q.dead = true;
    }
  }

  // ---- surprises ---------------------------------------------------------------------------------
  // Every 40 seconds or so one of the EVENTS from data.js starts.

  function startEvent(s, kind) {
    const p = s.player;
    const R = ringRadius(s);
    s.stats.events++;
    s.eventAcc = 0;
    s.events.push({ type: 'event', kind, name: EVENTS[kind].name });
    if (kind === 'quiz') {
      const count = Math.min(30, 14 + Math.floor(s.time / 30));
      const turn = s.rng() * TAU;
      for (let i = 0; i < count && s.enemies.length < TUNING.maxEnemies; i++) {
        const a = turn + (i / count) * TAU;
        spawnEnemy(s, 'dot', p.x + Math.cos(a) * R, p.y + Math.sin(a) * R);
      }
    } else if (kind === 'stampede') {
      // Comets side by side, all flying the same way through where the plane is now.
      const a = s.rng() * TAU;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      for (let i = -4; i <= 4 && s.enemies.length < TUNING.maxEnemies; i++) {
        const comet = spawnEnemy(s, 'comet', p.x - cos * R - sin * i * 110, p.y - sin * R + cos * i * 110);
        comet.mode = 'fly';
        comet.dirX = cos;
        comet.dirY = sin;
      }
    } else if (kind === 'goldrush') {
      s.goldT = 6;
    } else if (kind === 'lightsout') {
      s.dark = 8;
    } else if (kind === 'firedrill') {
      s.flee = 5;
    } else if (kind === 'inkrain') {
      s.inkT = 7;
    }
  }

  function stepEvents(s, dt) {
    const p = s.player;
    if (s.dark > 0) s.dark -= dt;
    if (s.flee > 0) s.flee -= dt;
    if (s.goldT > 0 || s.inkT > 0) {
      // Gold rush drops a star every 0.15 s, ink rain a blob of ink every 0.3 s.
      const gold = s.goldT > 0;
      const every = gold ? 0.15 : 0.3;
      if (gold) s.goldT -= dt;
      else s.inkT -= dt;
      s.eventAcc += dt;
      while (s.eventAcc >= every) {
        s.eventAcc -= every;
        const a = s.rng() * TAU;
        const d = 40 + Math.sqrt(s.rng()) * 300;
        const x = p.x + Math.cos(a) * d;
        const y = p.y + Math.sin(a) * d;
        if (gold) {
          dropGem(s, x, y, 'xp', 1 + Math.floor(p.level / 10));
        } else {
          s.blasts.push({
            x, y, r: 58, delay: 0.9, dead: false, ink: true,
            damage: Math.round(12 * damageScale(s.time)), hurts: 40 * healthScale(s.time),
          });
        }
      }
    }
    if (s.time < s.nextEventAt) return;
    // Never on top of a boss arriving: wait until that has settled.
    const sinceBoss = s.time - (s.nextBossAt - TUNING.bossEvery);
    if (s.nextBossAt - s.time < 6 || (s.bossCount > 0 && sinceBoss < 6)) {
      s.nextEventAt = s.time + 6;
      return;
    }
    const kinds = Object.keys(EVENTS).filter((kind) => kind !== s.lastEvent);
    s.lastEvent = kinds[Math.floor(s.rng() * kinds.length)];
    s.nextEventAt = s.time + 36 + s.rng() * 12;
    startEvent(s, s.lastEvent);
  }

  // ---- levelling up and the main loop ----------------------------------------------------------

  function checkLevelUp(s) {
    const p = s.player;
    while (p.xp >= p.xpToNext) {
      p.xp -= p.xpToNext;
      p.level++;
      p.xpToNext = xpForLevel(p.level);
      s.pendingLevels++;
    }
    if (s.pendingLevels > 0) offerUpgrades(s);
  }

  function offerUpgrades(s) {
    const p = s.player;
    const pool = UPGRADES.filter((u) => (p.upgrades[u.id] || 0) < u.max);
    if (pool.length === 0) {
      // Everything is maxed out: turn the level-ups into repairs instead.
      p.hp = Math.min(p.maxHp, p.hp + 10 * s.pendingLevels);
      s.pendingLevels = 0;
      return;
    }
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(s.rng() * (i + 1));
      const swap = pool[i];
      pool[i] = pool[j];
      pool[j] = swap;
    }
    s.choices = pool.slice(0, p.picks).map((u) => ({
      id: u.id, name: u.name, desc: u.desc,
      level: (p.upgrades[u.id] || 0) + 1, max: u.max,
    }));
    s.phase = 'levelup';
    s.events.push({ type: 'levelup' });
  }

  // Gives the plane one level of an upgrade.
  function grant(p, id) {
    UPGRADES.find((u) => u.id === id).apply(p);
    p.upgrades[id] = (p.upgrades[id] || 0) + 1;
  }

  // Call while phase === 'levelup' with the index of the chosen note.
  function chooseUpgrade(s, index) {
    if (s.phase !== 'levelup') return false;
    const choice = s.choices[index];
    if (!choice) return false;
    grant(s.player, choice.id);
    s.pendingLevels--;
    s.choices = [];
    s.phase = 'playing';
    if (s.pendingLevels > 0) offerUpgrades(s);
    return true;
  }

  function compact(list) {
    let kept = 0;
    for (let i = 0; i < list.length; i++) {
      if (!list[i].dead) list[kept++] = list[i];
    }
    list.length = kept;
  }

  function step(s, dt, input) {
    s.time += dt;
    if (s.freeze > 0) s.freeze -= dt;
    stepPlayer(s, dt, input);
    stepSpawns(s, dt);
    stepEvents(s, dt);
    stepEnemies(s, dt);
    stepShooting(s, dt);
    stepBullets(s, dt);
    stepOrbitals(s, dt);
    stepGadgets(s, dt);
    stepHazards(s, dt);
    stepGems(s, dt);
    stepPickups(s, dt);
    compact(s.enemies);
    compact(s.bullets);
    compact(s.pellets);
    compact(s.gems);
    compact(s.pickups);
    compact(s.puddles);
    compact(s.blasts);
    compact(s.strikes);
    compact(s.trail);
    s.stats.unhurt = Math.max(s.stats.unhurt, s.time - s.stats.lastHurt);
    if (s.phase === 'playing') checkLevelUp(s);
  }

  // Advance the game by `dt` seconds. `input` is { x, y }, each from -1 to 1.
  // Does nothing while an upgrade choice is pending or after game over.
  function update(s, dt, input) {
    s.events.length = 0;
    if (s.phase !== 'playing' || !(dt > 0)) return;
    dt = Math.min(dt, 0.25);
    const slices = Math.ceil(dt / STEP - 1e-9);
    for (let i = 0; i < slices && s.phase === 'playing'; i++) step(s, dt / slices, input);
  }

  return {
    createGame, update, chooseUpgrade, spawnEnemy, spawnGroup, usePickup, startEvent, orbitals, cellAt, sheetKind, zoneAt, inDark,
    TUNING, ENEMIES, BOSS_ORDER, UPGRADES, PICKUPS, SHEETS, DESK_ITEMS, PLANES, EVENTS, STICKERS,
  };
});
