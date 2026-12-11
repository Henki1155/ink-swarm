/*
 * Ink Swarm — what carries over from one flight to the next: stickers, planes,
 * the report card and the run of the day.
 *
 * Pure logic, like game.js: nothing here touches the page or the browser's storage.
 * main.js decides where a profile is kept and how all of this is shown.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./data.js'));
  else root.InkSwarmProgress = factory(root.InkSwarmData);
})(typeof self !== 'undefined' ? self : this, function (Data) {
  'use strict';

  const { STICKERS, PLANES, UPGRADES, ENEMIES, SHEETS, PICKUPS } = Data;

  // ---- the profile: everything remembered about one player -------------------------------------

  function newProfile() {
    return {
      plane: 'plane',         // the plane picked on the title screen
      stickers: {},           // sticker id -> true
      best: null,             // { time, kills, level } of the longest flight
      daily: null,            // { date, time, kills, grade } of the best run of the day
      all: { flights: 0, kills: 0, kinds: {}, sheets: {}, powers: {} },   // every flight added up
    };
  }

  const isRecord = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
  const isCount = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;

  // The entries of a stored set that are `true` and whose names still exist in the game.
  function knownSet(saved, names) {
    const set = {};
    if (isRecord(saved)) {
      for (const name of names) {
        if (saved[name] === true) set[name] = true;
      }
    }
    return set;
  }

  function unlockedPlanes(profile) {
    return PLANES.filter((plane) => !plane.unlock || profile.stickers[plane.unlock]).map((plane) => plane.id);
  }

  // Turns whatever was stored into a usable profile. Anything missing, damaged or unknown
  // is dropped, so a save from another version (or one somebody tinkered with) cannot break the game.
  function readProfile(saved) {
    const profile = newProfile();
    if (!isRecord(saved)) return profile;
    profile.stickers = knownSet(saved.stickers, STICKERS.map((sticker) => sticker.id));
    const best = saved.best;
    if (isRecord(best) && isCount(best.time) && isCount(best.kills)) {
      profile.best = { time: best.time, kills: best.kills, level: isCount(best.level) ? best.level : 1 };
    }
    const daily = saved.daily;
    if (isRecord(daily) && typeof daily.date === 'string' && isCount(daily.time) && isCount(daily.kills)) {
      profile.daily = {
        date: daily.date.slice(0, 10), time: daily.time, kills: daily.kills,
        grade: MARKS.indexOf(daily.grade) === -1 ? '' : daily.grade,
      };
    }
    if (isRecord(saved.all)) {
      if (isCount(saved.all.flights)) profile.all.flights = saved.all.flights;
      if (isCount(saved.all.kills)) profile.all.kills = saved.all.kills;
      profile.all.kinds = knownSet(saved.all.kinds, Object.keys(ENEMIES));
      profile.all.sheets = knownSet(saved.all.sheets, Object.keys(SHEETS));
      profile.all.powers = knownSet(saved.all.powers, Object.keys(PICKUPS));
    }
    if (unlockedPlanes(profile).indexOf(saved.plane) !== -1) profile.plane = saved.plane;
    return profile;
  }

  // ---- one flight ------------------------------------------------------------------------------

  // The numbers of a flight (finished or still going) that stickers and the report card look at.
  function summarize(s, daily) {
    const p = s.player;
    const stats = s.stats;
    let maxed = 0;
    let build = 0;
    for (const upgrade of UPGRADES) {
      const taken = p.upgrades[upgrade.id] || 0;
      if (taken > 0) build++;
      if (taken >= upgrade.max) maxed++;
    }
    return {
      time: s.time, kills: s.kills, level: p.level,
      over: s.phase === 'gameover', daily: daily === true,
      bosses: stats.bosses, darkKills: stats.darkKills, revived: stats.revived, events: stats.events,
      powerCount: stats.powerCount, unhurt: stats.unhurt,
      kinds: stats.kinds, sheets: stats.sheets, powers: stats.powers,
      maxed,                  // upgrades taken as far as they go
      build,                  // different upgrades owned
    };
  }

  // All earlier flights plus this one.
  function totals(all, run) {
    return {
      flights: all.flights + (run.over ? 1 : 0),
      kills: all.kills + run.kills,
      kinds: Object.assign({}, all.kinds, run.kinds),
      sheets: Object.assign({}, all.sheets, run.sheets),
      powers: Object.assign({}, all.powers, run.powers),
    };
  }

  // Hands out the stickers this flight has earned so far, and returns the new ones.
  function awardStickers(profile, run) {
    const all = totals(profile.all, run);
    const fresh = [];
    let count = Object.keys(profile.stickers).length;
    for (const sticker of STICKERS) {
      if (profile.stickers[sticker.id] || !sticker.earned(run, all, count)) continue;
      profile.stickers[sticker.id] = true;
      count++;
      fresh.push(sticker);
    }
    return fresh;
  }

  // Books a finished flight (`today` is its date, `grade` its mark) and returns what was new about it.
  function finishFlight(profile, run, today, grade) {
    profile.all = totals(profile.all, run);
    const isBest = !profile.best || run.time > profile.best.time;
    if (isBest) profile.best = { time: run.time, kills: run.kills, level: run.level };
    let isDailyBest = false;
    if (run.daily) {
      isDailyBest = !profile.daily || profile.daily.date !== today || run.time > profile.daily.time;
      if (isDailyBest) profile.daily = { date: today, time: run.time, kills: run.kills, grade };
    }
    return { isBest, isDailyBest };
  }

  // ---- the report card -------------------------------------------------------------------------

  const MARKS = ['F', 'E', 'D', 'C', 'B', 'A', 'A+'];
  const REMARKS = [
    'See me after class.',
    'Needs improvement. The plane is supposed to stay in the air.',
    'Could do better. Try dodging next time.',
    'Satisfactory, but easily distracted by gold stars.',
    'Good flying. A little more practice and you will go far.',
    'Excellent work. The doodles never stood a chance.',
    'Outstanding! Please stop drawing in class, though.',
  ];
  // `steps`: what it takes for an E, a D, a C, a B, an A and an A+ in that subject.
  const SUBJECTS = [
    { id: 'time',   name: 'Flying',    steps: [30, 60, 120, 180, 300, 420] },      // seconds in the air
    { id: 'kills',  name: 'Splatting', steps: [40, 120, 300, 700, 1500, 2500] },   // doodles splatted
    { id: 'level',  name: 'Homework',  steps: [5, 9, 14, 20, 27, 35] },            // level reached
    { id: 'bosses', name: 'Courage',   steps: [1, 1, 2, 3, 4, 5] },                // bosses defeated
  ];

  // A mark for each subject, and one for the whole flight (the average) with the teacher's remark.
  function reportCard(run) {
    const subjects = SUBJECTS.map((subject) => {
      const value = run[subject.id];
      const points = subject.steps.filter((step) => value >= step).length;
      return { id: subject.id, name: subject.name, value, points, mark: MARKS[points] };
    });
    const overall = Math.round(subjects.reduce((sum, subject) => sum + subject.points, 0) / subjects.length);
    return { subjects, grade: MARKS[overall], remark: REMARKS[overall] };
  }

  // ---- the run of the day ----------------------------------------------------------------------

  // A date as text, for example "2026-12-11", in the player's own time zone.
  function dateText(date) {
    const two = (n) => String(n).padStart(2, '0');
    return date.getFullYear() + '-' + two(date.getMonth() + 1) + '-' + two(date.getDate());
  }

  // Everyone who starts the run of the day gets the same seed, and so the same desk.
  function dailySeed(day) {
    let h = 2166136261;
    for (let i = 0; i < day.length; i++) h = Math.imul(h ^ day.charCodeAt(i), 16777619);
    return h >>> 0;
  }

  return {
    newProfile, readProfile, unlockedPlanes, summarize, awardStickers, finishFlight, reportCard, dateText, dailySeed,
  };
});
