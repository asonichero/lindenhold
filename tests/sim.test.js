// Linden Hold: the rules from docs/design.md that the sim must keep.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('../js/content.js');
const Engine = require('../js/engine.js');
const Guests = require('../js/guests.js');
const Sim = require('../js/sim.js');
const House = require('../js/house.js');
const Bot = require('../js/bot.js');
const { H, M } = C;

const at = (S, hours, ctl) => { const to = C.CLOCK.dayStart + hours * H; while (S.t < to) Sim.step(S, 10, ctl); };
const owe = (g, key = 'skipping', band = 2) => g.owed.push({ key, band, t: 0, how: 'act' });

test('every guest is an adult under an Accord with Red as their word', () => {
  const r = Engine.Rng.create(5);
  for (let i = 0; i < 300; i++) {
    const g = Guests.generate(r);
    assert.ok(g.age >= 18, `${g.name} is ${g.age}`);
    assert.strictEqual(g.accord.word, 'Red');
    assert.strictEqual(g.profile.word, 'Red');
    assert.ok(g.accord.implements.includes('hand'));
  }
  assert.throws(() => Engine.Sub.create({ name: 'X', age: 17 }));
});

test('a house is eight, half elective and half referred, each with friends', () => {
  const gs = Guests.house(Engine.Rng.create(2), 8);
  assert.strictEqual(gs.length, 8);
  assert.strictEqual(gs.filter(g => g.stream === 'elective').length, 4);
  assert.ok(gs.every(g => g.friends.length >= 1));
  assert.strictEqual(new Set(gs.map(g => g.name)).size, 8);
});

test('the house starts at 6 and fills to 12 in pairs by day 15, and patience grows with it', () => {
  const S = Sim.create({ seed: 12 });
  const ctl = Bot.make('balanced');
  assert.strictEqual(S.guests.filter(g => g.present).length, 6);
  const p6 = Sim.patience(S.guests[0], S);
  at(S, 24 * 6 + 1, ctl);                          // day 7, 08:00
  const six = S.guests.filter(g => g.present && g.intake);
  assert.strictEqual(six.length, 2, 'the first pair arrived');
  assert.ok(six[0].friends.includes(six[1].id) && six[1].friends.includes(six[0].id), 'a pair arrive as friends');
  at(S, 24 * 14 + 1, ctl);                         // day 15, 08:00
  const here = S.guests.filter(g => g.present);
  assert.strictEqual(here.length, 12);
  assert.ok(here.every(g => g.age >= 18 && g.friends.length >= 1));
  assert.ok(Math.abs(Sim.patience(S.guests[0], S) / p6 - (C.WAIT.W + 4 * C.WAIT.perGuest) / (C.WAIT.W - 2 * C.WAIT.perGuest)) < 1e-9);
});

test('patience is 1.75 × the median wait × temper, temper between 0.6 and 1.5', () => {
  const r = Engine.Rng.create(9);
  for (let i = 0; i < 200; i++) {
    const g = Guests.generate(r);
    assert.ok(g.temper >= C.WAIT.temperLo && g.temper <= C.WAIT.temperHi);
    assert.ok(Math.abs(Sim.patience(g) - 1.75 * C.WAIT.W * g.temper) < 1e-6);
  }
});

test("Birchwood's bar: too harsh at 1.5", () => {
  assert.strictEqual(Engine.Pain.PAIN.TOO_HARSH, 1.5);
  assert.strictEqual(Engine.bandOf(1.3), 4);
  assert.strictEqual(Engine.bandOf(1.55), 5);
});

test('a day runs from muster to lights out with nobody lost in the walls', () => {
  const S = Sim.create({ seed: 3 });
  at(S, 24, Bot.make('balanced'));
  assert.strictEqual(S.day, 2);
  assert.strictEqual(S.days.length, 1);
  for (const g of S.guests) assert.ok(Number.isFinite(g.x) && Number.isFinite(g.y) && g.room, `${g.name} at ${g.x},${g.y}`);
});

test('at 18:00 everyone waiting is deferred; after an hour of dinner they wait again from 19:00 until the Reckoning', () => {
  const S = Sim.create({ seed: 4 });
  at(S, 10.5);                                    // 17:30
  const gs = S.guests.slice(0, 3);
  for (const x of gs) { owe(x, 'skipping', 4); x.report = { to: 'warden', sentAt: S.t, deadline: S.t + 1e5, goes: true }; x.state = 'reporting'; x.path = []; x.x = 22; x.y = 4; x.room = 'stairs'; }
  Sim.step(S, 10);
  at(S, 11.05);                                   // 18:03
  assert.strictEqual(S.queues.warden.length, 0, 'the bench is emptied at 18:00');
  assert.ok(gs.every(x => x.state === 'dinner' && !x.wait), 'all three deferred to dinner');
  assert.strictEqual(Sim.api(S).serve(gs[0].id), false);
  at(S, 12.4);                                    // 19:24
  assert.ok(gs.every(x => x.state === 'waiting'), 'back on the bench from 19:00');
  for (const x of gs) assert.ok(x.wait.since >= C.CLOCK.dayStart + 12 * H, 'their wait started again at 19:00 or later');
  assert.strictEqual(Sim.api(S).serve(gs[0].id), false, 'nobody is seen before the Reckoning');
});

test('see me tonight: the bench at 19:00, not an hour after being told', () => {
  const S = Sim.create({ seed: 5 });
  at(S, 4);                                       // 11:00
  const A = Sim.api(S), g = S.guests[0]; owe(g, 'skipping', 2);
  assert.ok(A.writeUp(g.id));
  assert.strictEqual(g.state, 'routine');
  at(S, 11.5);                                    // 18:30: still at dinner
  assert.ok(g.state !== 'waiting' && g.state !== 'reporting');
  at(S, 12.5);                                    // 19:30
  assert.strictEqual(g.state, 'waiting');
});

test('lunch empties the bench, and the wait starts again after it', () => {
  const S = Sim.create({ seed: 6 });
  at(S, 5.3);                                     // 12:18
  const g = S.guests[0]; owe(g, 'skipping', 4);
  g.report = { to: 'warden', sentAt: S.t, deadline: S.t + 1e5, goes: true }; g.state = 'reporting'; g.path = []; g.x = 22; g.y = 4; g.room = 'stairs';
  Sim.step(S, 10);
  assert.strictEqual(g.state, 'waiting'); const first = g.wait.since;
  at(S, 5.6);                                     // 12:36
  assert.strictEqual(g.state, 'eating');
  at(S, 6.7);                                     // 13:42
  assert.strictEqual(g.state, 'waiting');
  assert.ok(g.wait.since > first + 60 * M, 'the wait started again after lunch');
});

test('at 22:00 anyone not seen goes undisciplined, and it is not carried over', () => {
  const S = Sim.create({ seed: 7 });
  at(S, 14.9);                                    // 21:54
  for (const g of S.guests.slice(0, 3)) owe(g, 'skipping', 4);
  at(S, 15.05);
  assert.ok(S.cur.undisciplined >= 3 || S.days.length && S.days[S.days.length - 1].undisciplined >= 3);
  assert.ok(S.guests.every(g => g.owed.every(o => o.how === 'night')), 'nothing from the day carries over (only what the Night Steward notes after)');
});

test('an unwarranted passing smack costs trust and adds resentment and defiance', () => {
  const S = Sim.create({ seed: 8 });
  at(S, 1.2);
  const A = Sim.api(S), g = S.guests[0], P = S.player;
  g.breach = null; g.owed = []; g.defiantUntil = -1; g.defiantFade = -1;
  P.x = g.x; P.y = g.y; P.room = g.room; P.path = [];
  const before = Object.assign({}, g.stats);
  assert.ok(A.smack(g.id));
  assert.ok(g.stats.trust < before.trust && g.stats.resentment > before.resentment && g.stats.defiance > before.defiance);
  assert.strictEqual(S.cur.unwarranted, 1);
});

test('a warranted passing smack (a defiance marker up) builds the habit and clears it', () => {
  const S = Sim.create({ seed: 8 });
  at(S, 1.2);
  const A = Sim.api(S), g = S.guests[1], P = S.player;
  g.stats.resentment = 0; g.defiantUntil = S.t + 30; g.defiantFade = S.t + 60; g.breach = { key: 'cheek', band: 1, t: S.t, until: S.t + 30, seen: true };
  P.x = g.x; P.y = g.y; P.room = g.room; P.path = [];
  const h = g.habits.manners, d = g.stats.defiance;
  assert.ok(A.smack(g.id));
  assert.ok(g.habits.manners > h && g.stats.defiance < d);
  assert.strictEqual(S.cur.unwarranted, 0);
  assert.ok(S.t >= g.defiantUntil);
});

test('the starting six always have at least two of each stream, and the mix varies by seed', () => {
  const mixes = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const S = Sim.create({ seed, grow: false });
    const ref = S.guests.filter(g => g.stream === 'referred').length;
    assert.strictEqual(S.guests.length, 6);
    assert.ok(ref >= 2 && ref <= 4, `seed ${seed}: ${ref} referred`);
    mixes.add(ref);
  }
  assert.ok(mixes.size >= 2, 'the balance is random');
});

// (put them somewhere and keep them there: their goal is where they are)
const place = (g, room) => { const p = House.spot(room, Engine.Rng.create(1)); Object.assign(g, p, { path: [], pending: null, goal: p, breach: null, state: 'routine', away: null }); };
const offstage = S => Object.assign(S.player, House.BED, { path: [] });

test('a bracelet pings your phone when a guest is indoors somewhere the timetable does not put them, after the late window', () => {
  const S = Sim.create({ seed: 11 });
  at(S, 2);                                       // 09:00: duties since 08:00, the late window long past
  offstage(S);
  const g = S.guests[0]; g.duty = 'garden'; place(g, 'library'); const t0 = S.t;
  for (let i = 0; i < 12; i++) { Sim.step(S, 10); g.path = []; g.pending = null; }
  const mine = S.phone.filter(p => p.id === g.id && p.t >= t0);
  assert.ok(mine.some(p => p.where === 'Library'));
  assert.strictEqual(mine.length, 1, 'once, until they are back');
});

test('outdoors is not tracked: straying from the garden to the orchard or the woods pings nobody (the barn has a door, and does)', () => {
  const S = Sim.create({ seed: 11 });
  at(S, 2); offstage(S);
  const [a, b, c] = S.guests; for (const g of [a, b, c]) g.duty = 'garden';
  place(a, 'orchard'); place(b, 'woods'); place(c, 'barn'); const t0 = S.t;
  for (let i = 0; i < 12; i++) { Sim.step(S, 10); for (const g of [a, b, c]) { g.path = []; g.pending = null; } }
  const after = S.phone.filter(p => p.t >= t0);
  assert.ok(!after.some(p => p.id === a.id || p.id === b.id));
  assert.ok(after.some(p => p.id === c.id && p.where === 'Workshop barn'));
});

test('guests set off in time to arrive on time; one who means to be 20 minutes late is late, in the bracelet log, owed once checked', () => {
  const S = Sim.create({ seed: 9 });
  at(S, 0.6);                                     // 07:36, breakfast: duties at 08:00 are planned
  offstage(S);
  const gs = S.guests.filter(x => x.next && !x.next.absent && x.state === 'routine' && !x.breach);
  const g = gs[0], on = gs.slice(1);
  g.next.setOff += 22 * 60;                                                          // one sets off 22 minutes late
  for (const x of on) x.next.setOff = Math.min(x.next.setOff, x.next.at - 25 * 60);   // the rest in good time
  at(S, 1.0);                                     // 08:00
  for (const x of on) assert.ok(x.due.arrived && x.due.arrived <= x.due.at, `${x.name} there by 08:00`);
  at(S, 2.2);
  const late = g.log.find(br => br.key === 'late') || g.owed.find(o => o.key === 'late');
  assert.ok(late, 'the bracelet logged it');
  if (late.lateBy != null) assert.ok(late.lateBy >= 15 && late.lateBy <= 25, `late by ${late.lateBy}`);
  Sim.api(S).check(g.id);
  assert.ok(g.owed.some(o => o.key === 'late'), 'owed (from the log, seen, or owned up to)');
});

test('at night you sleep, and the Night Steward hears and finds breaches for the morning', () => {
  const S = Sim.create({ seed: 13 });
  Sim.setTempt(6);
  at(S, 15.5, Bot.make('balanced'));              // 22:30
  assert.ok(S.player.asleep);
  assert.strictEqual(Sim.api(S).goTo({ x: 20, y: 20, room: 'hall' }), false);
  at(S, 15.5 + 24 * 3 + 9, Bot.make('balanced'));  // four nights on, 07:30
  Sim.setTempt(1);
  assert.ok(!S.player.asleep, 'awake for the muster');
  assert.ok(S.log.some(l => l.kind === 'night'), 'the Night Steward caught someone');
});

