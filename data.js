/*
 * Ink Swarm — the content of the game: every doodle, upgrade, power-up and desk item.
 *
 * This file is only data. game.js gives it behaviour, draw.js gives it a face.
 * Want to rebalance or invent something new? This is the place to start.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.InkSwarmData = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TUNING = {
    range: 430,             // how far the plane can target
    spread: 0.15,           // radians between the shots of a volley
    orbitRadius: 78,
    orbitSize: 10,
    maxEnemies: 300,
    maxGems: 350,
    healAmount: 25,
    healChance: 0.02,       // chance that a kill also drops a heart
    bossEvery: 60,          // seconds
    cell: 600,              // the desk is generated in square cells of this size
    sheetW: 1200,           // one piece of the map is 2 x 3 cells
    sheetH: 1800,
    sheetX: 600,            // how far the piece you start on reaches left of and above the start
    sheetY: 600,
  };

  const RED = '#d7263d', ORANGE = '#e8720c', PURPLE = '#6f3cc4', GREEN = '#1e8a4c', LIME = '#2fa866';
  const PINK = '#d6457f', TEAL = '#0f7f86', BROWN = '#8a5a2b', PENCIL = '#5b6477', BLACK = '#1c1c1c';
  const MAROON = '#8f1d2c', OLIVE = '#6f7d10', GOLD = '#b88600', GHOST = '#7b86a8', MAGENTA = '#b3279f';
  const DEEP = '#0b5c63', FLAME = '#e2491f', MOSS = '#7f9a12', SLATE = '#2b2f4a', LILAC = '#8a63d2';

  /*
   * Every kind of doodle.
   *   r, hp, speed, damage, xp   size, health, speed, touch damage, gold stars dropped
   *   from, weight               second it starts to appear and how common it is (no weight = never on its own)
   *   move                       how it gets around (default 'chase'); see MOVES in game.js
   *   look                       how draw.js doodles it
   * Everything else is a special trait; each is explained where game.js uses it.
   */
  const ENEMIES = {
    scribble: { name: 'Scribble', about: 'Walks straight at you.',
      r: 14, hp: 18, speed: 80, damage: 10, xp: 1, from: 0, weight: 10,
      look: { shape: 'blob', color: RED, eyes: 2 } },
    dot: { name: 'Dot', about: 'Tiny, and never alone.',
      r: 7, hp: 6, speed: 118, damage: 4, xp: 1, from: 12, weight: 3, pack: 5,
      look: { shape: 'blob', color: RED, line: 1.8 } },
    dart: { name: 'Dart', about: 'Fast and fragile.',
      r: 10, hp: 12, speed: 150, damage: 6, xp: 1, from: 18, weight: 5,
      look: { shape: 'poly', corners: 3, face: true, color: ORANGE } },
    squiggle: { name: 'Squiggle', about: 'Weaves from side to side.',
      r: 12, hp: 14, speed: 105, damage: 8, xp: 1, from: 26, weight: 5, move: 'weave',
      look: { shape: 'blob', color: PINK, eyes: 2, decor: 'wave' } },
    block: { name: 'Blockhead', about: 'Slow, but takes a beating.',
      r: 24, hp: 90, speed: 50, damage: 20, xp: 5, from: 38, weight: 2,
      look: { shape: 'poly', corners: 4, turn: 0.785, color: PURPLE, eyes: 2, hatch: 4, line: 3.4 } },
    hopper: { name: 'Hopper', about: 'Leaps, rests, leaps again.',
      r: 13, hp: 22, speed: 75, damage: 10, xp: 2, from: 46, weight: 4, move: 'hop',
      look: { shape: 'blob', color: OLIVE, eyes: 2, bigEyes: true, decor: 'feet' } },
    arrow: { name: 'Arrow', about: 'Takes aim, then charges in a straight line.',
      r: 13, hp: 30, speed: 75, damage: 16, xp: 3, from: 54, weight: 3, move: 'charge',
      look: { shape: 'arrow', face: true, color: FLAME } },
    burr: { name: 'Burr', about: 'Splits into three mites.',
      r: 18, hp: 45, speed: 70, damage: 12, xp: 3, from: 62, weight: 3, split: { into: 'mite', count: 3 },
      look: { shape: 'star', corners: 5, inner: 0.55, spin: 0.7, color: GREEN, eyes: 2 } },
    mite: { name: 'Mite', about: 'What is left of a burr.',
      r: 8, hp: 8, speed: 140, damage: 5, xp: 1,
      look: { shape: 'poly', corners: 3, spin: 4, color: LIME, line: 1.8 } },
    spitter: { name: 'Spitter', about: 'Keeps its distance and spits ink.',
      r: 13, hp: 24, speed: 80, damage: 8, xp: 3, from: 70, weight: 3, move: 'keepaway',
      shoot: { every: 2.4, speed: 190, damage: 8 },
      look: { shape: 'blob', color: TEAL, eyes: 1, decor: 'snout' } },
    whirl: { name: 'Whirl', about: 'Closes in along a spiral.',
      r: 13, hp: 20, speed: 135, damage: 9, xp: 2, from: 76, weight: 3, move: 'spiral',
      look: { shape: 'blob', color: DEEP, decor: 'spiral' } },
    magpie: { name: 'Magpie', about: 'Steals gold stars. Pop it to get them back.',
      r: 12, hp: 30, speed: 150, damage: 6, xp: 2, from: 82, weight: 2, move: 'steal',
      look: { shape: 'poly', corners: 3, face: true, color: BLACK, eyes: 1, decor: 'wings' } },
    gnat: { name: 'Gnat', about: 'Erratic little pests that come in clouds.',
      r: 6, hp: 5, speed: 165, damage: 4, xp: 1, from: 88, weight: 2, pack: 4, move: 'jitter',
      look: { shape: 'blob', color: PENCIL, line: 1.6, decor: 'wings' } },
    bomb: { name: 'Bomb', about: 'Blows up when it touches you, and shortly after it dies.',
      r: 13, hp: 20, speed: 115, damage: 0, xp: 2, from: 94, weight: 3,
      explode: { radius: 72, damage: 24, fuse: 0.7, hurts: 60 },
      look: { shape: 'blob', color: BLACK, eyes: 2, decor: 'fuse', line: 2.8 } },
    smudge: { name: 'Smudge', about: 'Heals when you leave it alone.',
      r: 16, hp: 40, speed: 65, damage: 10, xp: 2, from: 100, weight: 3, regen: 0.25,
      look: { shape: 'blob', color: PENCIL, eyes: 2, hatch: 3 } },
    mimic: { name: 'Fake Star', about: 'Looks like a gold star until you come close.',
      r: 10, hp: 30, speed: 165, damage: 14, xp: 4, from: 106, weight: 2, move: 'ambush', appear: 'inside',
      look: { shape: 'star', corners: 5, inner: 0.45, color: GOLD, eyes: 2 } },
    boomer: { name: 'Boomerang', about: 'Circles you, then swoops in.',
      r: 12, hp: 24, speed: 140, damage: 10, xp: 2, from: 112, weight: 3, move: 'orbit', orbit: { radius: 230, dive: 4 },
      look: { shape: 'chevron', face: true, color: BROWN } },
    snail: { name: 'Snail', about: 'Leaves sticky ink behind.',
      r: 15, hp: 45, speed: 45, damage: 10, xp: 3, from: 118, weight: 2, puddle: { every: 1.1, r: 24, life: 7 },
      look: { shape: 'blob', color: BROWN, eyes: 2, decor: 'spiral' } },
    blotch: { name: 'Blotch', about: 'Keeps growing for as long as it lives.',
      r: 14, hp: 30, speed: 60, damage: 12, xp: 3, from: 124, weight: 2, grow: { rate: 1.6, max: 44, hp: 6 },
      look: { shape: 'blob', color: MAROON, eyes: 2, hatch: 3 } },
    ghost: { name: 'Ghost', about: 'Fades out; shots pass through until it comes back.',
      r: 14, hp: 26, speed: 90, damage: 10, xp: 3, from: 130, weight: 3, phase: { on: 2, off: 1.5 },
      look: { shape: 'ghost', color: GHOST, eyes: 2, dashed: true } },
    pinball: { name: 'Pinball', about: 'Bounces around the page without looking.',
      r: 15, hp: 35, speed: 210, damage: 12, xp: 2, from: 136, weight: 2, move: 'bounce',
      look: { shape: 'blob', color: PENCIL, line: 3, decor: 'shine' } },
    puffball: { name: 'Puffball', about: 'Bursts into a ring of ink when it dies.',
      r: 16, hp: 30, speed: 60, damage: 8, xp: 2, from: 142, weight: 3, deathRing: { count: 6, speed: 150, damage: 8 },
      look: { shape: 'star', corners: 14, inner: 0.82, color: MOSS, eyes: 2 } },
    brick: { name: 'Brick', about: 'Shrugs off the first four hits.',
      r: 20, hp: 50, speed: 55, damage: 15, xp: 4, from: 148, weight: 2, plates: 4,
      look: { shape: 'poly', corners: 4, turn: 0.785, color: BROWN, eyes: 2, decor: 'bricks', line: 3 } },
    comet: { name: 'Comet', about: 'Streaks straight across the page.',
      r: 11, hp: 18, speed: 270, damage: 14, xp: 2, from: 154, weight: 2, move: 'streak',
      look: { shape: 'blob', color: ORANGE, decor: 'tail' } },
    skitter: { name: 'Skitter', about: 'Jumps aside when it gets hit.',
      r: 10, hp: 20, speed: 125, damage: 8, xp: 2, from: 160, weight: 3, skittish: true,
      look: { shape: 'blob', color: BLACK, eyes: 2, decor: 'legs' } },
    drummer: { name: 'Drummer', about: 'Speeds up every doodle around it.',
      r: 15, hp: 45, speed: 75, damage: 8, xp: 4, from: 166, weight: 1.5, aura: { kind: 'haste', radius: 170 },
      look: { shape: 'blob', color: PINK, eyes: 2, decor: 'rays' } },
    hothead: { name: 'Hothead', about: 'Gets much faster when it is badly hurt.',
      r: 16, hp: 60, speed: 70, damage: 14, xp: 3, from: 172, weight: 3, enrage: 1.9,
      look: { shape: 'poly', corners: 5, turn: -1.571, color: FLAME, eyes: 2, brows: true } },
    nest: { name: 'Nest', about: 'Sits still and hatches dots.',
      r: 22, hp: 110, speed: 0, damage: 10, xp: 8, from: 178, weight: 1.5, move: 'still', appear: 'inside',
      spawns: { type: 'dot', every: 2.2, max: 8 },
      look: { shape: 'blob', color: BROWN, line: 3, decor: 'rings' } },
    sprinkler: { name: 'Sprinkler', about: 'Sprays ink in every direction.',
      r: 17, hp: 50, speed: 40, damage: 10, xp: 4, from: 184, weight: 2,
      shoot: { every: 3.4, ring: 8, speed: 150, damage: 8 },
      look: { shape: 'poly', corners: 8, color: TEAL, eyes: 1, decor: 'spokes' } },
    centipede: { name: 'Centipede', about: 'A long chain. Cut it and each half goes on alone.',
      r: 13, hp: 40, speed: 100, damage: 12, xp: 4, from: 190, weight: 1.5, move: 'weave',
      chain: { type: 'segment', count: 6 },
      look: { shape: 'blob', color: ORANGE, eyes: 2, decor: 'antennae' } },
    segment: { name: 'Segment', about: 'Follows the piece in front of it.',
      r: 11, hp: 22, speed: 100, damage: 10, xp: 1, move: 'follow',
      look: { shape: 'blob', color: ORANGE, decor: 'stripe' } },
    inkblob: { name: 'Ink Blob', about: 'Leaves a big sticky puddle when it dies.',
      r: 18, hp: 40, speed: 75, damage: 12, xp: 3, from: 196, weight: 2, deathPuddle: { r: 75, life: 8 },
      look: { shape: 'blob', color: SLATE, eyes: 2, decor: 'drips' } },
    inkwell: { name: 'Inkwell', about: 'Sits still and lobs ink at you.',
      r: 20, hp: 70, speed: 0, damage: 10, xp: 5, from: 202, weight: 2, move: 'still', appear: 'inside',
      shoot: { every: 2, count: 2, spread: 0.25, speed: 170, damage: 9 },
      look: { shape: 'poly', corners: 6, color: DEEP, eyes: 1, decor: 'rings', line: 3 } },
    asterisk: { name: 'Asterisk', about: 'Splits into two burrs.',
      r: 24, hp: 90, speed: 55, damage: 15, xp: 5, from: 208, weight: 2, split: { into: 'burr', count: 2 },
      look: { shape: 'star', corners: 6, inner: 0.45, spin: -0.5, color: GREEN, eyes: 2, line: 3 } },
    blinker: { name: 'Blinker', about: 'Teleports right next to you.',
      r: 12, hp: 24, speed: 60, damage: 12, xp: 3, from: 214, weight: 2, move: 'blink', blink: { every: 3.2 },
      look: { shape: 'poly', corners: 4, color: MAGENTA, eyes: 1 } },
    paperweight: { name: 'Paperweight', about: 'Enormous and very slow. Worth a lot of stars.',
      r: 32, hp: 260, speed: 32, damage: 30, xp: 15, from: 220, weight: 1,
      look: { shape: 'poly', corners: 6, color: SLATE, eyes: 2, brows: true, hatch: 6, line: 4 } },
    medic: { name: 'Medic', about: 'Heals the doodles around it.',
      r: 15, hp: 45, speed: 75, damage: 8, xp: 4, from: 226, weight: 1.5, aura: { kind: 'heal', radius: 170 },
      look: { shape: 'blob', color: RED, eyes: 2, decor: 'cross', pale: true } },
    cracker: { name: 'Firecracker', about: 'Small bombs that come in threes.',
      r: 8, hp: 8, speed: 150, damage: 0, xp: 1, from: 232, weight: 2, pack: 3,
      explode: { radius: 46, damage: 12, fuse: 0.4, hurts: 30 },
      look: { shape: 'poly', corners: 4, color: RED, decor: 'fuse' } },
    sharpshooter: { name: 'Sharpshooter', about: 'Takes aim, then fires one very fast shot.',
      r: 12, hp: 22, speed: 70, damage: 8, xp: 4, from: 238, weight: 2, move: 'keepaway', keep: 400,
      shoot: { every: 3.6, windup: 0.9, speed: 540, damage: 14 },
      look: { shape: 'poly', corners: 4, color: DEEP, eyes: 1 } },
    shade: { name: 'Shade', about: 'Almost invisible until it is close.',
      r: 13, hp: 22, speed: 110, damage: 12, xp: 3, from: 244, weight: 2, faint: true,
      look: { shape: 'ghost', color: PENCIL, eyes: 2 } },
    stapler: { name: 'Stapler', about: 'Fires bursts of three.',
      r: 15, hp: 40, speed: 70, damage: 8, xp: 4, from: 250, weight: 2, move: 'keepaway',
      shoot: { every: 2.8, burst: 3, speed: 230, damage: 7 },
      look: { shape: 'poly', corners: 4, turn: 0.785, color: PENCIL, eyes: 1, decor: 'stripe', line: 3 } },
    umbrella: { name: 'Umbrella', about: 'Doodles near it take only half the damage.',
      r: 16, hp: 55, speed: 70, damage: 8, xp: 5, from: 256, weight: 1.2, aura: { kind: 'guard', radius: 160 },
      look: { shape: 'star', corners: 8, inner: 0.8, color: TEAL, eyes: 2, decor: 'spokes' } },
    kite: { name: 'Kite', about: 'Circles around you while shooting.',
      r: 12, hp: 26, speed: 120, damage: 8, xp: 4, from: 262, weight: 2, move: 'orbit', orbit: { radius: 260 },
      shoot: { every: 2.6, speed: 200, damage: 8 },
      look: { shape: 'poly', corners: 4, face: true, color: LILAC, eyes: 1, decor: 'tail' } },
    magnet: { name: 'Magnet', about: 'Drags you toward it.',
      r: 16, hp: 50, speed: 40, damage: 12, xp: 4, from: 268, weight: 1.5, pull: { radius: 320, force: 75 },
      look: { shape: 'horseshoe', face: true, color: RED, eyes: 2, line: 3 } },
    blotter: { name: 'Blotter', about: 'Soaks up your ink: you shoot slower near it.',
      r: 17, hp: 55, speed: 65, damage: 10, xp: 4, from: 274, weight: 1.5, aura: { kind: 'jam', radius: 230 },
      look: { shape: 'poly', corners: 4, turn: 0.785, color: PINK, eyes: 2, decor: 'dots', pale: true } },

    // Bosses: one arrives every minute, in the order of BOSS_ORDER below.
    blot: { name: 'The Blot', about: 'A huge ink monster that keeps calling scribbles.',
      r: 46, hp: 700, speed: 65, damage: 30, xp: 40, boss: true, spawns: { type: 'scribble', every: 2.5, max: 30 },
      look: { shape: 'star', corners: 22, inner: 0.86, spin: 0.35, color: BLACK, eyes: 2, brows: true, hatch: 7, line: 5 } },
    motherburr: { name: 'Mother Burr', about: 'Breaks into asterisks, then burrs, then mites.',
      r: 44, hp: 650, speed: 58, damage: 28, xp: 40, boss: true, split: { into: 'asterisk', count: 3 },
      look: { shape: 'star', corners: 7, inner: 0.5, spin: 0.5, color: GREEN, eyes: 2, brows: true, line: 5 } },
    kraken: { name: 'Kraken', about: 'Fills the page with rings of ink.',
      r: 42, hp: 750, speed: 45, damage: 28, xp: 45, boss: true,
      shoot: { every: 2.2, ring: 12, speed: 160, damage: 10 },
      look: { shape: 'star', corners: 8, inner: 0.6, spin: -0.4, color: DEEP, eyes: 2, brows: true, line: 5 } },
    phantom: { name: 'Phantom', about: 'Blinks around and fades away from your shots.',
      r: 40, hp: 600, speed: 85, damage: 28, xp: 45, boss: true, move: 'blink', blink: { every: 2.6 },
      phase: { on: 2.5, off: 1.2 },
      look: { shape: 'ghost', color: SLATE, eyes: 2, brows: true, dashed: true, line: 5 } },
    rammer: { name: 'Rammer', about: 'Charges across the whole page.',
      r: 40, hp: 800, speed: 80, damage: 34, xp: 45, boss: true, move: 'charge',
      charge: { trigger: 430, dash: 6, time: 0.9 },
      look: { shape: 'arrow', face: true, color: FLAME, eyes: 2, brows: true, hatch: 5, line: 5 } },
  };

  const BOSS_ORDER = ['blot', 'motherburr', 'kraken', 'phantom', 'rammer'];

  // `apply` receives the player; `max` is how many times an upgrade can be taken.
  const UPGRADES = [
    // the pen
    { id: 'rapid',  name: 'Sugar Rush',    desc: '+0.5 shots per second',                         max: 6, apply: (p) => { p.fireRate += 0.5; } },
    { id: 'damage', name: 'Bold Marker',   desc: '+4 damage per shot',                            max: 6, apply: (p) => { p.damage += 4; } },
    { id: 'multi',  name: 'Split Nib',     desc: '+1 shot per volley',                            max: 4, apply: (p) => { p.projectiles += 1; } },
    { id: 'rear',   name: 'Tail Gunner',   desc: '+1 shot fired behind you',                      max: 2, apply: (p) => { p.rear += 1; } },
    { id: 'pierce', name: 'Fine Point',    desc: 'Shots pierce +1 doodle',                        max: 3, apply: (p) => { p.pierce += 1; } },
    { id: 'bounce', name: 'Rubber Band',   desc: 'Shots bounce on to 1 more doodle',              max: 3, apply: (p) => { p.bounce += 1; } },
    { id: 'blast',  name: 'Ink Bomb',      desc: 'Shots burst and splash the doodles nearby',     max: 4, apply: (p) => { p.blast += 1; } },
    { id: 'crit',   name: 'Red Pen',       desc: '+12% chance of triple damage',                  max: 5, apply: (p) => { p.crit += 0.12; } },
    { id: 'chill',  name: 'Glue Stick',    desc: 'Shots slow doodles down by 20% more',           max: 3, apply: (p) => { p.chill += 1; } },
    { id: 'leak',   name: 'Leaky Pen',     desc: 'Shots leave ink that keeps hurting for 3 s',    max: 4, apply: (p) => { p.leak += 1; } },
    { id: 'size',   name: 'Jumbo Marker',  desc: 'Shots are 40% bigger',                          max: 3, apply: (p) => { p.shotSize += 0.4; } },
    { id: 'range',  name: 'Long Ruler',    desc: '+20% range and shot speed',                     max: 3, apply: (p) => { p.range += TUNING.range * 0.2; p.bulletSpeed += 112; } },
    { id: 'homing', name: 'Compass',       desc: 'Shots curve toward doodles',                    max: 2, apply: (p) => { p.homing += 1; } },
    // more ways to fight
    { id: 'orbit',  name: 'Eraser Guard',  desc: '+1 eraser circling you; it rubs out enemy ink', max: 4, apply: (p) => { p.orbitals += 1; } },
    { id: 'stamp',  name: 'Rubber Stamp',  desc: 'Every few seconds, stamp the page around you',  max: 4, apply: (p) => { p.stamp += 1; } },
    { id: 'rain',   name: 'Pencil Rain',   desc: '+1 sharp pencil dropped on a doodle every 2 s', max: 4, apply: (p) => { p.rain += 1; } },
    { id: 'trail',  name: 'Highlighter',   desc: 'Leave a trail that hurts doodles crossing it',  max: 3, apply: (p) => { p.trail += 1; } },
    { id: 'splat',  name: 'Splatter',      desc: 'Doodles burst when they die and hurt others',   max: 3, apply: (p) => { p.splat += 1; } },
    { id: 'thorns', name: 'Paper Cut',     desc: 'Doodles that touch you get hurt badly',         max: 3, apply: (p) => { p.thorns += 1; } },
    // staying alive
    { id: 'speed',  name: 'Tailwind',      desc: '+10% flying speed',                             max: 5, apply: (p) => { p.speed += 22; } },
    { id: 'hull',   name: 'Cardstock',     desc: '+25 max HP, repair 25 HP',                      max: 6, apply: (p) => { p.maxHp += 25; p.hp = Math.min(p.maxHp, p.hp + 25); } },
    { id: 'regen',  name: 'Sticky Tape',   desc: 'Repair 1 HP every second',                      max: 4, apply: (p) => { p.regen += 1; } },
    { id: 'shield', name: 'Laminate',      desc: 'Blocks a hit, then recharges (faster each level)', max: 3, apply: (p) => { p.shield += 1; p.shieldT = 0; } },
    { id: 'revive', name: 'Photocopy',     desc: 'Crumpled? Come back once with half your HP',    max: 2, apply: (p) => { p.revives += 1; } },
    { id: 'magnet', name: "Teacher's Pet", desc: 'Gold stars fly to you from 50% further',        max: 3, apply: (p) => { p.magnet += 65; } },
  ];

  // Power-ups that appear on the desk now and then. Fly over one to use it.
  // The ones with a `sheet` only turn up on that piece of the map.
  const PICKUPS = {
    eraser:  { name: 'Big Eraser',    about: 'Rubs out every doodle around you.',         weight: 2 },
    magnet:  { name: 'Magnet',        about: 'Every gold star on the page flies to you.', weight: 2 },
    coffee:  { name: 'Coffee',        about: 'Fly and shoot faster for 8 seconds.',       weight: 2 },
    clock:   { name: 'Stopwatch',     about: 'Freezes every doodle for 4 seconds.',       weight: 2 },
    plaster: { name: 'Plaster',       about: 'Repairs 40% of your HP.',                   weight: 2 },
    sticker: { name: 'Sticker Sheet', about: 'A free level-up.',                          weight: 1 },
    chalk:     { name: 'Chalk',       about: 'For 10 seconds your shots are thick chalk that goes through everything.', sheet: 'chalk' },
    compass:   { name: 'Compass',     about: 'For 8 seconds a sharp compass arm sweeps around you.',                    sheet: 'blueprint' },
    cape:      { name: 'Cape',        about: 'For 6 seconds nothing can hurt you, and you ram doodles out of the way.', sheet: 'comic' },
    torch:     { name: 'Torch',       about: 'Lights up the dark for 20 seconds. The glare slows doodles down.',        sheet: 'night' },
    bubble:    { name: 'Bubble Wrap', about: 'The next 3 hits pop a bubble instead of hurting you.',                    sheet: 'plastic' },
    sharpener: { name: 'Sharpener',   about: 'Double damage for 10 seconds.',                                           sheet: 'sand' },
    shower:    { name: 'Star Shower', about: 'Gold stars rain down around you.',                                        sheet: 'stars' },
  };

  // The pieces the map is made of. Plain paper changes nothing; every special piece has
  // an `effect` while you (or the doodles) are on it, and a power-up (`power`) of its own.
  const SHEETS = {
    squared:   { name: 'Squared paper' },
    lined:     { name: 'Lined paper' },
    dotted:    { name: 'Dotted paper' },
    graph:     { name: 'Graph paper' },
    legal:     { name: 'Legal pad' },
    blank:     { name: 'Sketch paper' },
    music:     { name: 'Sheet music' },
    chalk:     { name: 'Chalkboard',     short: 'Brittle doodles',   effect: 'Doodles on it are brittle: they take 30% more damage.', power: 'chalk' },
    blueprint: { name: 'Blueprint',      short: 'Long shots',        effect: 'Your shots fly 30% further and faster.',               power: 'compass' },
    comic:     { name: 'Comic page',     short: 'Fast fire',         effect: 'Action! You shoot 30% faster.',                        power: 'cape' },
    night:     { name: 'Night sky',      short: 'Darkness',          effect: 'It is dark: you only see what is close to you.',       power: 'torch' },
    plastic:   { name: 'Plastic folder', short: 'Slippery',          effect: 'Slippery: your plane keeps sliding.',                  power: 'bubble' },
    sand:      { name: 'Sandpaper',      short: 'Doodles wear away', effect: 'Rough: doodles on it slowly wear away.',               power: 'sharpener' },
    stars:     { name: 'Star chart',     short: 'Double stars',      effect: 'Gold stars you grab here count double.',               power: 'shower' },
  };

  // Things lying on the desk. They are solid: you, the doodles and all shots have to go around.
  const DESK_ITEMS = {
    mug:       { r: 78, weight: 1 },
    tape:      { r: 46, weight: 1.2 },
    cookie:    { r: 34, weight: 1.2 },
    sharpener: { r: 28, weight: 1.5 },
    cap:       { r: 24, weight: 2 },
    coin:      { r: 21, weight: 3 },
    marble:    { r: 16, weight: 2 },
    pin:       { r: 12, weight: 2 },
  };

  // The planes you can fly. `starts` gives upgrades for free, `tweak` changes the plane itself,
  // `unlock` is the sticker that makes it available and `pen` the colour it is drawn in.
  const PLANES = [
    { id: 'plane', name: 'Paper Plane', pen: '#2438b8',
      about: 'The classic. Nothing special, nothing missing.' },
    { id: 'glider', name: 'Glider', pen: GREEN, unlock: 'minute2',
      about: 'Sturdy: 150 HP instead of 100, but it flies 15% slower.',
      tweak: (p) => { p.maxHp = p.hp = 150; p.speed *= 0.85; } },
    { id: 'needle', name: 'Needle', pen: RED, unlock: 'splat500',
      about: 'Flies and shoots 25% faster, but it has only 70 HP.',
      tweak: (p) => { p.speed *= 1.25; p.fireRate *= 1.25; p.maxHp = p.hp = 70; } },
    { id: 'crane', name: 'Origami Crane', pen: PURPLE, unlock: 'boss',
      about: 'Starts with two Eraser Guards, but it shoots 20% slower.',
      starts: { orbit: 2 }, tweak: (p) => { p.fireRate *= 0.8; } },
    { id: 'teller', name: 'Fortune Teller', pen: TEAL, unlock: 'level20',
      about: 'Lucky: four upgrades to pick from, and a 15% chance of triple damage.',
      tweak: (p) => { p.picks = 4; p.crit += 0.15; } },
    { id: 'rocket', name: 'Paper Rocket', pen: FLAME, unlock: 'fan12',
      about: 'Starts with Ink Bomb and Tail Gunner, but its shots are a little weaker.',
      starts: { blast: 1, rear: 1 }, tweak: (p) => { p.damage -= 1; } },
  ];

  // Surprises: every 40 seconds or so, something unusual happens.
  const EVENTS = {
    quiz:      { name: 'Pop quiz!',   about: 'A ring of dots closes in from every side.' },
    goldrush:  { name: 'Gold rush!',  about: 'Gold stars rain down around you for 6 seconds.' },
    lightsout: { name: 'Lights out!', about: 'It goes dark for 8 seconds.' },
    firedrill: { name: 'Fire drill!', about: 'Every doodle runs away from you for 5 seconds.' },
    inkrain:   { name: 'Ink rain!',   about: 'Blobs of ink fall around you for 7 seconds. They hurt doodles too.' },
    stampede:  { name: 'Stampede!',   about: 'A row of comets streaks across the page.' },
  };

  const size = (set) => Object.keys(set).length;

  // Stickers to collect. `earned` looks at the flight in progress (`run`), at all flights
  // added up (`all`) and at the number of stickers already collected (`count`).
  // `art` is the picture on the sticker: a plane, a power-up, a doodle, a desk item or a star.
  const STICKERS = [
    { id: 'first',     name: 'First Flight',         how: 'Finish a flight.',                              art: 'plane:plane',      earned: (run) => run.over },
    { id: 'minute1',   name: 'Still Flying',         how: 'Stay in the air for 1 minute.',                 art: 'pickup:clock',     earned: (run) => run.time >= 60 },
    { id: 'minute2',   name: 'Frequent Flyer',       how: 'Stay in the air for 2 minutes.',                art: 'plane:glider',     earned: (run) => run.time >= 120 },
    { id: 'minute4',   name: 'Long Haul',            how: 'Stay in the air for 4 minutes.',                art: 'pickup:coffee',    earned: (run) => run.time >= 240 },
    { id: 'minute6',   name: 'Unstoppable',          how: 'Stay in the air for 6 minutes.',                art: 'pickup:cape',      earned: (run) => run.time >= 360 },
    { id: 'splat100',  name: 'Splat!',               how: 'Splat 100 doodles in one flight.',              art: 'doodle:scribble',  earned: (run) => run.kills >= 100 },
    { id: 'splat500',  name: 'Splatter Artist',      how: 'Splat 500 doodles in one flight.',              art: 'plane:needle',     earned: (run) => run.kills >= 500 },
    { id: 'splat5000', name: 'Ink Flood',            how: 'Splat 5,000 doodles over all your flights.',    art: 'doodle:inkblob',   earned: (run, all) => all.kills >= 5000 },
    { id: 'boss',      name: 'Boss Buster',          how: 'Defeat a boss.',                                art: 'plane:crane',      earned: (run) => run.bosses >= 1 },
    { id: 'bosses5',   name: 'Clean Sweep',          how: 'Defeat each of the five bosses at least once.', art: 'doodle:blot',      earned: (run, all) => BOSS_ORDER.every((type) => all.kinds[type]) },
    { id: 'level10',   name: 'Star Pupil',           how: 'Reach level 10.',                               art: 'star',             earned: (run) => run.level >= 10 },
    { id: 'level20',   name: 'Top of the Class',     how: 'Reach level 20.',                               art: 'plane:teller',     earned: (run) => run.level >= 20 },
    { id: 'maxed',     name: 'Specialist',           how: 'Take one upgrade as far as it goes.',           art: 'pickup:sharpener', earned: (run) => run.maxed >= 1 },
    { id: 'build10',   name: 'Jack of All Trades',   how: 'Own 10 different upgrades in one flight.',      art: 'item:tape',        earned: (run) => run.build >= 10 },
    { id: 'sheets',    name: 'Globetrotter',         how: 'Fly over all 14 kinds of sheet.',               art: 'pickup:compass',   earned: (run, all) => size(all.sheets) >= size(SHEETS) },
    { id: 'night',     name: 'Night Owl',            how: 'Splat 25 doodles in the dark in one flight.',   art: 'pickup:torch',     earned: (run) => run.darkKills >= 25 },
    { id: 'powers5',   name: 'Power Trip',           how: 'Use 5 power-ups in one flight.',                art: 'pickup:eraser',    earned: (run) => run.powerCount >= 5 },
    { id: 'powers13',  name: 'Gadgeteer',            how: 'Use each of the 13 power-ups at least once.',   art: 'pickup:magnet',    earned: (run, all) => size(all.powers) >= size(PICKUPS) },
    { id: 'clean',     name: 'Clean Sheet',          how: 'Fly for a whole minute without getting hurt.',  art: 'pickup:bubble',    earned: (run) => run.unhurt >= 60 },
    { id: 'revive',    name: 'Second Draft',         how: 'Come back to life with a Photocopy.',           art: 'pickup:plaster',   earned: (run) => run.revived >= 1 },
    { id: 'kinds40',   name: 'Field Researcher',     how: 'Splat 40 different kinds of doodle.',           art: 'doodle:magpie',    earned: (run, all) => size(all.kinds) >= 40 },
    { id: 'events5',   name: 'Nothing Surprises Me', how: 'Get through 5 surprises in one flight.',        art: 'doodle:bomb',      earned: (run) => run.events >= 5 },
    { id: 'daily',     name: 'Daily Flyer',          how: 'Finish a run of the day.',                      art: 'item:cookie',      earned: (run) => run.daily && run.over },
    { id: 'fan12',     name: 'Sticker Fan',          how: 'Collect 12 stickers.',                          art: 'plane:rocket',     earned: (run, all, count) => count >= 12 },
  ];

  return { TUNING, ENEMIES, BOSS_ORDER, UPGRADES, PICKUPS, SHEETS, DESK_ITEMS, PLANES, EVENTS, STICKERS };
});
