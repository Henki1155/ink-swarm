// Run with:  node --test
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Game = require('./game.js');

const FRAME = 1 / 60;

// Steers away from nearby doodles and their ink, and drifts toward loose stars: roughly a new player.
function dodge(s) {
  const p = s.player;
  let x = 0;
  let y = 0;
  const avoid = (ox, oy, r) => {
    const dx = p.x - ox;
    const dy = p.y - oy;
    const gap = Math.max(Math.hypot(dx, dy) - r - p.r, 4);
    if (gap > 320) return;
    x += dx / (gap * gap * gap);
    y += dy / (gap * gap * gap);
  };
  for (const e of s.enemies) if (e.awake && !e.ghost) avoid(e.x, e.y, e.r);
  for (const q of s.pellets) avoid(q.x + q.vx * 0.25, q.y + q.vy * 0.25, q.r + 10);
  let star = null;
  let reach = 420;
  for (const g of s.gems) {
    const d = Math.hypot(g.x - p.x, g.y - p.y);
    if (d < reach) { reach = d; star = g; }
  }
  if (star && reach > 0) {
    x += ((star.x - p.x) / reach) * 2e-4;
    y += ((star.y - p.y) / reach) * 2e-4;
  }
  const length = Math.hypot(x, y);
  return length > 1e-12 ? { x: x / length, y: y / length } : null;
}

// Plays `seconds` of game time, always taking the first upgrade on offer.
function play(s, seconds, pilot) {
  for (let i = 0; i < seconds * 60 && s.phase !== 'gameover'; i++) {
    if (s.phase === 'levelup') Game.chooseUpgrade(s, 0);
    Game.update(s, FRAME, pilot ? pilot(s) : null);
  }
  return s;
}

// A fresh game with nothing on the page yet.
function emptyGame(seed) {
  const s = Game.createGame({ seed });
  s.enemies.length = 0;
  return s;
}

function assertSane(s, label) {
  assert.ok(Number.isFinite(s.player.x + s.player.y + s.player.hp), `${label}: plane`);
  for (const key of ['enemies', 'bullets', 'pellets', 'gems', 'puddles', 'pickups']) {
    for (const thing of s[key]) assert.ok(Number.isFinite(thing.x + thing.y), `${label}: ${key}`);
  }
}

const upgrade = (id) => Game.UPGRADES.find((u) => u.id === id);

test('a pilot who keeps dodging survives the first minute and grows stronger', () => {
  const s = play(Game.createGame({ seed: 7 }), 60, dodge);
  assert.notEqual(s.phase, 'gameover');
  assert.ok(s.kills >= 50, `only ${s.kills} kills`);
  assert.ok(s.player.level >= 5, `only level ${s.player.level}`);
  assertSane(s, 'first minute');
});

test('standing still gets the plane overrun', () => {
  const s = play(Game.createGame({ seed: 7 }), 120, null);
  assert.equal(s.phase, 'gameover');
  assert.equal(s.player.hp, 0);
});

test('all 50 kinds of doodle can be played against without anything breaking', () => {
  const kinds = Object.keys(Game.ENEMIES);
  assert.equal(kinds.length, 50);
  for (const type of kinds) {
    const s = emptyGame(5);
    s.player.maxHp = s.player.hp = 1e6;
    for (let i = 0; i < 3; i++) Game.spawnGroup(s, type);
    play(s, 12, dodge);
    assertSane(s, type);
  }
});

test('each of the 25 upgrades works when taken to its maximum', () => {
  assert.equal(Game.UPGRADES.length, 25);
  const s = Game.createGame({ seed: 5 });
  for (const u of Game.UPGRADES) {
    for (let i = 0; i < u.max; i++) u.apply(s.player);
  }
  s.player.maxHp = s.player.hp = 1e6;
  s.time = 120;
  play(s, 20, dodge);
  assert.ok(s.kills > 100, `only ${s.kills} kills`);
  assertSane(s, 'maxed out');
});

test('levelling up freezes the action until an upgrade is picked', () => {
  const s = Game.createGame({ seed: 3 });
  s.player.xp = s.player.xpToNext;
  Game.update(s, FRAME, null);
  assert.equal(s.phase, 'levelup');
  assert.equal(new Set(s.choices.map((c) => c.id)).size, 3);

  const frozenAt = s.time;
  Game.update(s, 1, null);
  assert.equal(s.time, frozenAt);

  assert.equal(Game.chooseUpgrade(s, 7), false);
  const picked = s.choices[1].id;
  assert.equal(Game.chooseUpgrade(s, 1), true);
  assert.equal(s.phase, 'playing');
  assert.equal(s.player.upgrades[picked], 1);
  assert.equal(s.player.level, 2);
});

test('maxed-out upgrades stop being offered', () => {
  const s = Game.createGame({ seed: 3 });
  for (const u of Game.UPGRADES) s.player.upgrades[u.id] = u.max;
  s.player.upgrades.speed = 0;
  s.player.xp = s.player.xpToNext;
  Game.update(s, FRAME, null);
  assert.deepEqual(s.choices.map((c) => c.id), ['speed']);
});

test('a volley has one shot per projectile, and piercing shots carry on through the first doodle', () => {
  // Two Blockheads in a row to the right of the plane; the near one shields the far one.
  const lineUp = (tweak) => {
    const s = emptyGame(1);
    const near = Game.spawnEnemy(s, 'block', 120, 0);
    const far = Game.spawnEnemy(s, 'block', 200, 0);
    tweak(s.player);
    Game.update(s, FRAME, null);
    const firstVolley = s.bullets.length;
    for (let i = 0; i < 26; i++) Game.update(s, FRAME, null);
    return { near, far, firstVolley };
  };

  const plain = lineUp(() => {});
  assert.equal(plain.firstVolley, 1);
  assert.ok(plain.near.hp < plain.near.maxHp);
  assert.equal(plain.far.hp, plain.far.maxHp);

  const piercing = lineUp((p) => { p.pierce = 1; });
  assert.ok(piercing.near.hp < piercing.near.maxHp);
  assert.ok(piercing.far.hp < piercing.far.maxHp);

  assert.equal(lineUp((p) => { p.projectiles = 3; }).firstVolley, 3);
});

test('a Brick shrugs off exactly four hits before it can be hurt', () => {
  const s = emptyGame(1);
  const brick = Game.spawnEnemy(s, 'brick', 160, 0);
  let clanks = 0;
  for (let i = 0; i < 400 && brick.hp === brick.maxHp; i++) {
    Game.update(s, FRAME, null);
    clanks += s.events.filter((ev) => ev.type === 'clank').length;
  }
  assert.equal(clanks, 4);
  assert.ok(brick.hp < brick.maxHp);
});

test('shots pass through a Ghost while it is faded out', () => {
  const s = emptyGame(1);
  const ghost = Game.spawnEnemy(s, 'ghost', 170, 0);
  ghost.age = 2.1;            // solid for 2 s, then faded for 1.5 s
  ghost.speed = 0;
  play(s, 1.2, null);
  assert.equal(ghost.hp, ghost.maxHp);
  play(s, 1.5, null);         // solid again
  assert.ok(ghost.hp < ghost.maxHp);
});

test('a Fake Star is left alone until the plane comes close', () => {
  const s = emptyGame(1);
  const fake = Game.spawnEnemy(s, 'mimic', 300, 0);
  play(s, 1, null);
  assert.equal(fake.awake, false);
  assert.equal(fake.hp, fake.maxHp);
  assert.equal(fake.x, 300);

  s.player.x = 180;
  play(s, 1, null);
  assert.equal(fake.awake, true);
  assert.ok(fake.hp < fake.maxHp);
});

test('Laminate blocks one hit, and Photocopy brings the plane back exactly once', () => {
  const s = emptyGame(1);
  const p = s.player;
  upgrade('shield').apply(p);
  upgrade('revive').apply(p);
  p.cooldown = 1e9;           // hold fire
  const block = Game.spawnEnemy(s, 'block', 20, 0);

  Game.update(s, FRAME, null);
  assert.equal(p.hp, 100);
  assert.ok(p.shieldT > 0);

  const touchAgain = () => {
    p.invuln = 0;
    p.hp = 1;
    block.x = p.x + 20;
    block.y = p.y;
    Game.update(s, FRAME, null);
  };
  touchAgain();
  assert.equal(s.phase, 'playing');
  assert.equal(p.hp, 50);
  assert.equal(p.revives, 0);

  touchAgain();
  assert.equal(s.phase, 'gameover');
});

test('desk items are solid for the plane and for its shots', () => {
  const s = emptyGame(9);
  let item = null;
  for (let cy = -3; cy <= 3 && !item; cy++) {
    for (let cx = -3; cx <= 3 && !item; cx++) item = Game.cellAt(s, cx, cy).items[0] || null;
  }
  assert.ok(item, 'no desk item near the start');

  const p = s.player;
  p.x = item.x + 1;
  p.y = item.y;
  Game.update(s, FRAME, null);
  assert.ok(Math.hypot(p.x - item.x, p.y - item.y) >= item.r + p.r - 1e-6);

  // A doodle hiding right behind the item cannot be shot.
  p.x = item.x - item.r - 40;
  p.y = item.y;
  const hidden = Game.spawnEnemy(s, 'block', item.x + item.r + 40, item.y);
  hidden.speed = 0;
  play(s, 1.5, null);
  assert.equal(hidden.hp, hidden.maxHp);
});

test('the Big Eraser rubs out ordinary doodles nearby but only wounds a boss', () => {
  const s = emptyGame(1);
  const near = Game.spawnEnemy(s, 'scribble', 200, 0);
  const boss = Game.spawnEnemy(s, 'blot', -300, 0);
  const far = Game.spawnEnemy(s, 'scribble', 2000, 0);
  Game.usePickup(s, 'eraser');
  assert.equal(near.dead, true);
  assert.equal(far.dead, false);
  assert.equal(boss.dead, false);
  assert.ok(boss.hp < boss.maxHp);
});

// ---- pieces of the map ---------------------------------------------------------------

// A fresh, empty game with the plane in the middle of the nearest sheet of the given kind.
function gameOn(kind, seed) {
  const s = emptyGame(seed);
  const T = Game.TUNING;
  for (let ring = 0; ring < 30; ring++) {
    for (let sy = -ring; sy <= ring; sy++) {
      for (let sx = -ring; sx <= ring; sx++) {
        if (Math.max(Math.abs(sx), Math.abs(sy)) !== ring || Game.sheetKind(s, sx, sy) !== kind) continue;
        s.player.x = sx * T.sheetW - T.sheetX + T.sheetW / 2;
        s.player.y = sy * T.sheetH - T.sheetY + T.sheetH / 2;
        return s;
      }
    }
  }
  throw new Error(`no ${kind} sheet near the start`);
}

// How much the plane's first shot takes off a Blockhead standing still next to it.
function firstHit(s) {
  const target = Game.spawnEnemy(s, 'block', s.player.x + 150, s.player.y);
  target.speed = 0;
  for (let i = 0; i < 120 && target.hp === target.maxHp; i++) Game.update(s, FRAME, null);
  return target.maxHp - target.hp;
}

test('the map has 14 kinds of sheet; 7 are special and each has a power-up of its own', () => {
  const kinds = Object.keys(Game.SHEETS);
  assert.equal(kinds.length, 14);
  const special = kinds.filter((kind) => Game.SHEETS[kind].effect);
  assert.equal(special.length, 7);
  for (const kind of special) assert.equal(Game.PICKUPS[Game.SHEETS[kind].power].sheet, kind);
  assert.equal(Game.createGame({ seed: 2 }).player.zone, 'squared');
});

test('doodles are brittle on the Chalkboard and wear away on Sandpaper', () => {
  assert.equal(firstHit(gameOn('squared', 4)), 10);
  assert.ok(Math.abs(firstHit(gameOn('chalk', 4)) - 13) < 1e-9);

  const s = gameOn('sand', 4);
  s.player.cooldown = 1e9;    // hold fire: only the sandpaper may hurt it
  const worn = Game.spawnEnemy(s, 'block', s.player.x, s.player.y + 500);
  worn.speed = 0;
  play(s, 2, null);
  assert.ok(worn.hp < worn.maxHp * 0.95 && worn.hp > worn.maxHp * 0.85, `hp ${worn.hp} of ${worn.maxHp}`);
});

test('the Blueprint speeds up shots and the Comic page speeds up shooting', () => {
  const afterOneShot = (kind) => {
    const s = gameOn(kind, 4);
    Game.spawnEnemy(s, 'block', s.player.x + 150, s.player.y);
    Game.update(s, FRAME, null);
    return { speed: Math.hypot(s.bullets[0].vx, s.bullets[0].vy), wait: s.player.cooldown };
  };
  const plain = afterOneShot('squared');
  assert.ok(Math.abs(afterOneShot('blueprint').speed - plain.speed * 1.3) < 1e-6);
  assert.ok(afterOneShot('comic').wait < plain.wait * 0.8);
});

test('the plane keeps sliding on the Plastic folder, and stars count double on the Star chart', () => {
  const coast = (kind) => {
    const s = gameOn(kind, 4);
    play(s, 0.5, () => ({ x: 1, y: 0 }));
    Game.update(s, FRAME, null);           // let go of the stick
    return s.player.vx;
  };
  assert.equal(coast('squared'), 0);
  assert.ok(coast('plastic') > 100);

  const grab = (kind) => {
    const s = gameOn(kind, 4);
    s.gems.push({ x: s.player.x, y: s.player.y, kind: 'xp', value: 1, pulled: false, dead: false });
    Game.update(s, FRAME, null);
    return s.player.xp;
  };
  assert.equal(grab('squared'), 1);
  assert.equal(grab('stars'), 2);
});

test('a special piece of the map hands out its own power-up, and never another piece\'s', () => {
  for (const home of ['night', 'squared']) {
    const s = gameOn(home, 6);
    s.player.cooldown = 1e9;
    let own = 0;
    for (let i = 0; i < 60; i++) {
      s.nextPickupAt = s.time;
      Game.update(s, FRAME, null);
      const drop = s.pickups[s.pickups.length - 1];
      const sheet = Game.zoneAt(s, drop.x, drop.y);
      const power = Game.PICKUPS[drop.kind];
      assert.ok(power.weight || power.sheet === sheet, `${drop.kind} appeared on ${sheet}`);
      if (sheet === home && power.sheet === home) own++;
    }
    if (home === 'night') assert.ok(own >= 10, `only ${own} torches`);
    else assert.equal(own, 0);
  }
});

test('Cape and Bubble Wrap keep the plane safe', () => {
  const touch = (s, block) => {
    s.player.invuln = 0;
    block.x = s.player.x + 20;
    block.y = s.player.y;
    block.thornCd = 0;
    Game.update(s, FRAME, null);
  };

  const caped = emptyGame(1);
  caped.player.cooldown = 1e9;
  const rammed = Game.spawnEnemy(caped, 'block', 0, 0);
  rammed.fresh = 0;
  Game.usePickup(caped, 'cape');
  touch(caped, rammed);
  assert.equal(caped.player.hp, 100);
  assert.ok(rammed.hp < rammed.maxHp);

  const wrapped = emptyGame(1);
  wrapped.player.cooldown = 1e9;
  const block = Game.spawnEnemy(wrapped, 'block', 0, 0);
  Game.usePickup(wrapped, 'bubble');
  for (let i = 0; i < 3; i++) touch(wrapped, block);
  assert.equal(wrapped.player.hp, 100);
  assert.equal(wrapped.player.bubbles, 0);
  touch(wrapped, block);
  assert.ok(wrapped.player.hp < 100);
});

test('Sharpener, Chalk and Compass make the plane hit harder', () => {
  const sharp = emptyGame(1);
  Game.usePickup(sharp, 'sharpener');
  assert.equal(firstHit(sharp), 20);

  // Chalk goes through the near Blockhead and reaches the one hiding behind it.
  const chalk = emptyGame(1);
  Game.spawnEnemy(chalk, 'block', 120, 0);
  const behind = Game.spawnEnemy(chalk, 'block', 200, 0);
  Game.usePickup(chalk, 'chalk');
  play(chalk, 0.45, null);
  assert.ok(behind.hp < behind.maxHp);

  // The Compass arm reaches a doodle the plane is not even shooting at.
  const compass = emptyGame(1);
  compass.player.cooldown = 1e9;
  const swept = Game.spawnEnemy(compass, 'block', 0, 150);
  swept.speed = 0;
  Game.usePickup(compass, 'compass');
  play(compass, 1.4, null);       // a little more than one full turn of the arm
  assert.ok(swept.hp < swept.maxHp);
});

test('Torch slows doodles down and Star Shower drops gold stars', () => {
  const crawl = (lit) => {
    const s = emptyGame(1);
    s.player.cooldown = 1e9;
    const e = Game.spawnEnemy(s, 'scribble', 400, 0);
    if (lit) Game.usePickup(s, 'torch');
    play(s, 1, null);
    return 400 - e.x;
  };
  const ratio = crawl(true) / crawl(false);
  assert.ok(Math.abs(ratio - 0.7) < 0.02, `ratio ${ratio}`);

  const s = emptyGame(1);
  Game.usePickup(s, 'shower');
  assert.equal(s.gems.length, 24);
});
