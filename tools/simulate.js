#!/usr/bin/env node
// Linden Hold: whole days and weeks, headless, with a bot Warden (js/bot.js), to tune the balance and to set W, the median bench wait that
// everyone's patience is built from (docs/design.md §8).
//
//   node tools/simulate.js [days=14] [seeds=4] [policy|all] [order=amber] [--json] [--log] [--tempt=1 (a multiplier on every temptation)] [--guests=N (a fixed house of N)] [--fixed (the starting 6, not growing)]
'use strict';
const Sim = require('../js/sim.js');
const Bot = require('../js/bot.js');
const C = require('../js/content.js');

function run(policy, days, seed, order, guests, grow) {
  const S = Sim.create({ seed, guests, grow, dayZero: true });
  const ctl = Bot.make(policy, { order });
  while (S.day <= days) Sim.step(S, 10, ctl);
  return S;
}
const mean = xs => xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : 0;
const median = xs => { const s = xs.slice().sort((a, z) => a - z); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0; };

function summary(runs) {
  const D = runs.flatMap(S => S.days);
  const f = k => +mean(D.map(d => typeof k === 'function' ? k(d) : d[k])).toFixed(2);
  const waits = D.flatMap(d => d.waits);
  const lastWeek = runs.map(S => mean(S.standing.slice(-7)));
  return {
    days: D.length,
    breaches: f(d => d.breaches.minor + d.breaches.moderate + d.breaches.serious), moderate: f(d => d.breaches.moderate), serious: f(d => d.breaches.serious),
    caught: f('caught'), evidence: f('evidence'), confessions: f('confessions'),
    smacks: f('smacks'), unwarranted: f('unwarranted'), here: f('here'), sentToBench: f('sentWarden'), writeUps: f('writeUps'),
    deputy: f('deputy'), cookSent: f('cookSent'), hearings: f('hearings'), sanctions: f('sanctions'), sanctionsDone: f('sanctionsDone'), dodged: f('dodged'), appointments: f('appointments'), aftercare: f('aftercare'), reported: f('reported'),
    pings: f('pings'), pingsAnswered: f('pingsAnswered'), fromLogs: f('checked'), nightCaught: f('nightCaught'), servedByDay: f('wardenServedDay'), deferredAt18: f('deferredAt18'),
    reckoningQueue: f('reckoningQueue'), reckoningServed: f('reckoningServed'), undisciplined: f('undisciplined'),
    noReport: f('noReport'), slipped: f('slipped'), reds: f('reds'), words: f('words'),
    fair: f('fair'), under: f('under'), over: f('over'),
    sentBack: f('sentBack'), defied: f('defied'), tells: f('tells'), balked: f('balked'), inspected: f('inspected'), foundOut: f('foundOut'),
    liesCaught: f('liesCaught'), liesBelieved: f('liesBelieved'), excused: f('excused'), doubted: f('doubted'),
    medianWaitMin: +median(waits).toFixed(1), waitsSeen: waits.length,
    standingFirstWeek: +mean(runs.map(S => mean(S.standing.slice(0, 7)))).toFixed(1), standingLastWeek: +mean(lastWeek).toFixed(1),
    habitEnd: +mean(runs.map(S => S.days[S.days.length - 1].meanHabit)).toFixed(3), trustEnd: +mean(runs.map(S => S.days[S.days.length - 1].trust)).toFixed(3),
    guestsEnd: +mean(runs.map(S => S.guests.filter(g => g.present).length)).toFixed(1),
    talks: f('talks'), approaches: f('approaches'), asked: f('asked'), overheard: f('overheard'), reviews: f('reviews'), extended: f('extended'),
    inductions: f(d => Object.values(d.inductions).reduce((a, x) => a + x, 0)), inductionsFair: f(d => d.inductions.fair || 0),
    completed: +mean(runs.map(S => S.completed.length)).toFixed(2), completedWell: +mean(runs.map(S => S.completed.filter(c => c.well).length)).toFixed(2),
    verdictScore: +mean(runs.map(S => S.verdict ? S.verdict.score : 0)).toFixed(1), verdicts: ['renewed', 'conditions', 'revoked'].map(k => runs.filter(S => S.verdict && S.verdict.level === k).length).join('/'), left: +mean(runs.map(S => S.left.length)).toFixed(2),
  };
}

if (require.main === module) {
  const args = process.argv.slice(2), flags = args.filter(a => a.startsWith('--')), pos = args.filter(a => !a.startsWith('--'));
  const tf = flags.find(a => a.startsWith('--tempt=')); if (tf) Sim.setTempt(+tf.split('=')[1]);
  const gf = flags.find(a => a.startsWith('--guests=')), guests = gf ? +gf.split('=')[1] : undefined, grow = !flags.includes('--fixed') && !gf;
  const days = +pos[0] || 14, seeds = +pos[1] || 4, which = pos[2] || 'all', order = pos[3] || 'amber';
  const policies = which === 'all' ? Bot.POLICIES : [which];
  const out = {};
  for (const p of policies) {
    const runs = []; for (let s = 1; s <= seeds; s++) runs.push(run(p, days, s, order, guests, grow));
    out[p] = summary(runs);
    if (flags.includes('--log')) for (const l of runs[0].log.slice(-60)) console.log(`d${l.day} ${Sim.hhmm(l.t)} ${l.text}`);
  }
  if (flags.includes('--json')) { console.log(JSON.stringify(out, null, 2)); return; }
  const keys = Object.keys(out[policies[0]]);
  console.log(`${grow ? 'From 6 guests, filling to 12 in pairs by day 15, streams at random' : (guests || 6) + ' guests, fixed'}, ${days} days × ${seeds} seeds, Reckoning order: ${order}. Per day unless marked.\n`);
  console.log('measure'.padEnd(20) + policies.map(p => p.padStart(10)).join(''));
  for (const k of keys) console.log(k.padEnd(20) + policies.map(p => String(out[p][k]).padStart(10)).join(''));
}
module.exports = { run, summary };
