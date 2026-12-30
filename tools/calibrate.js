#!/usr/bin/env node
// Linden Hold: how long a fair answer takes, measured on the correction engine itself (js/engine.js), and the clock rate that follows.
//
// A typical player is played headless against many generated guests: they start with the hand at the engine's usual pace and strength,
// take up the firmest implement the guest's Accord allows once the guest is warm enough for it, step the pace and strength up a notch
// whenever the guest's distress has levelled off short of where it needs to be, and say "that's enough" once it's in the band's middle.
// The time to that point is the correction; seeing them up, soothed and dressed is counted apart.
//
// The design (docs/design.md §4) fixes the worst breach, answered fairly, at 25–30 game minutes (27.5). The clock rate is 27.5 game minutes
// per the real time it takes here to bring a guest into Severe; every other band then follows from the same rate.
//
//   node tools/calibrate.js [runs=200] [seed=1] [--json]
'use strict';
const Engine = require('../js/engine.js');
const { Rng, BANDS, mid } = Engine;
const Guests = require('../js/guests.js');
const { play } = require('../js/play.js');

const TARGET_GAME_MIN = 27.5;

const median = xs => { const s = xs.slice().sort((a, z) => a - z); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0; };
const mean = xs => xs.reduce((a, x) => a + x, 0) / (xs.length || 1);

function calibrate(runs, seed) {
  const rng = Rng.create(seed);
  const out = BANDS.map(() => ({ secs: [], hit: 0, over: 0, under: 0, word: 0 }));
  for (let i = 0; i < runs; i++) {
    const g = Guests.generate(rng, { id: 'cal' + i });
    for (let b = 0; b < BANDS.length; b++) {
      const r = play(g, b, rng), o = out[b];
      o.secs.push(r.secs);
      if (r.word) o.word++; else if (r.band === b) o.hit++; else if (r.band > b) o.over++; else o.under++;
    }
  }
  const T = mean(out[4].secs);   // real seconds, on average, to a fair Severe
  const rate = TARGET_GAME_MIN / (T / 60);   // game minutes per real minute
  const rows = BANDS.map((B, b) => {
    const o = out[b], realMean = mean(o.secs);
    return { band: B.label, realSecsMean: +realMean.toFixed(1), realSecsMedian: +median(o.secs).toFixed(1),
      gameMin: +(realMean / 60 * rate).toFixed(1), model: +(17.5 * Math.pow(mid(b), 1.5)).toFixed(1),
      inBand: +(o.hit / runs).toFixed(2), over: +(o.over / runs).toFixed(2), under: +(o.under / runs).toFixed(2), word: +(o.word / runs).toFixed(2) };
  });
  return { runs, seed, severeRealSecs: +T.toFixed(1), rate: +rate.toFixed(2), dayRealMin: +(900 / rate).toFixed(1), rows };
}

if (require.main === module) {
  const args = process.argv.slice(2), json = args.includes('--json'), nums = args.filter(a => !a.startsWith('--'));
  const res = calibrate(+nums[0] || 200, +nums[1] || 1);
  if (json) { console.log(JSON.stringify(res, null, 2)); return; }
  console.log(`${res.runs} guests, seed ${res.seed}`);
  console.log(`A fair Severe takes ${res.severeRealSecs} s of play on average → the clock runs at ${res.rate} game min per real min;`);
  console.log(`the day (07:00–22:00, 900 game min) is ${res.dayRealMin} real minutes.\n`);
  console.log('band       real s (mean / median)   game min   model   in band  over  under  word');
  for (const r of res.rows) console.log(`${r.band.padEnd(10)} ${String(r.realSecsMean).padStart(7)} / ${String(r.realSecsMedian).padEnd(7)}        ${String(r.gameMin).padStart(6)}   ${String(r.model).padStart(5)}   ${String(r.inBand).padStart(5)}  ${String(r.over).padStart(4)}  ${String(r.under).padStart(5)}  ${String(r.word).padStart(4)}`);
}
module.exports = { calibrate };
