// Linden Hold: the rules from docs/design.md that the sim must keep.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('../js/content.js');
const Engine = require('../js/engine.js');
const Guests = require('../js/guests.js');
const Sim = require('../js/sim.js');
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
  assert.strictEqual(here.filter(g => g.stream === 'referred').length, 6);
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

test('at 18:00 everyone waiting is deferred, and their waits start again at the Reckoning', () => {
  const S = Sim.create({ seed: 4 });
  at(S, 10.5);                                    // 17:30
  const A = Sim.api(S), g = S.guests.find(x => x.accord.steward);
  owe(g, 'skipping', 4);                          // a Severe one, so the Steward can't be done by 18:00 with a queue
  for (const x of S.guests.filter(x => x !== g).slice(0, 3)) { owe(x, 'skipping', 4); x.report = { to: 'steward', sentAt: S.t, deadline: S.t + 1e5, goes: true }; x.state = 'reporting'; x.path = []; x.x = 30; x.y = 1.5; x.room = 'corridor'; }
  g.report = { to: 'steward', sentAt: S.t, deadline: S.t + 1e5, goes: true }; g.state = 'reporting'; g.path = []; g.x = 30; g.y = 1.5; g.room = 'corridor';
  Sim.step(S, 10);
  at(S, 11.05);                                   // 18:03
  assert.ok(S.queues.steward.length === 0 && S.queues.warden.length === 0, 'the queues are emptied at 18:00');
  const deferred = S.guests.filter(x => x.state === 'dinner');
  assert.ok(deferred.length >= 1, 'someone was deferred');
  assert.ok(deferred.every(x => !x.wait));
  at(S, 13.4);                                    // 20:24
  const back = S.guests.filter(x => x.state === 'waiting');
  assert.ok(back.length >= 1, 'they come back to the bench for the Reckoning');
  for (const x of back) assert.ok(x.wait.since >= C.CLOCK.dayStart + 13 * H, 'their wait started again at 20:00 or later');
});

test('lunch empties the bench, and the wait starts again after it', () => {
  const S = Sim.create({ seed: 6 });
  at(S, 5.3);                                     // 12:18
  const g = S.guests[0]; owe(g, 'skipping', 4); g.accord.steward = false;
  g.report = { to: 'warden', sentAt: S.t, deadline: S.t + 1e5, goes: true }; g.state = 'reporting'; g.path = []; g.x = 30; g.y = 1.5; g.room = 'corridor';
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
  assert.ok(S.guests.every(g => g.owed.length === 0));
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

test('the Steward sees their queue strictly by arrival, and only 08:00–18:00 outside lunch', () => {
  const S = Sim.create({ seed: 10 });
  at(S, 2.5);                                     // 09:30
  const gs = S.guests.filter(g => g.accord.steward).slice(0, 2);
  gs.forEach((g, i) => { owe(g, 'idling', 0); g.report = { to: 'steward', sentAt: S.t + i, deadline: S.t + 1e5, goes: true }; g.state = 'reporting'; g.path = []; g.x = 30; g.y = 1.5; g.room = 'corridor'; Sim.step(S, 10); });
  for (let i = 0; i < 6; i++) Sim.step(S, 10);     // a minute: seated, and called in
  assert.strictEqual(S.steward.busy && S.steward.busy.id, gs[0].id, 'the first to arrive is seen first');
  at(S, 5.6);                                      // 12:36, lunch
  assert.strictEqual(S.steward.busy, null);
});
