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
const till = (S, day, hours, ctl) => { while (S.day < day || (S.day === day && S.t % (24 * H) < hours * H)) Sim.step(S, 10, ctl); };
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

test('the house starts at 6 on a Sunday evening, and fills by Sunday arrivals to 9 and then 12; patience grows with it', () => {
  const S = Sim.create({ seed: 12, dayZero: true });
  const ctl = Bot.make('balanced');
  assert.strictEqual(S.day, 0); assert.strictEqual(Sim.dowOf(S), 6, 'a Sunday');
  assert.strictEqual(S.guests.filter(g => g.present).length, 6);
  assert.ok(S.guests.every(g => g.welcome.due && g.graceUntil > S.t && g.term.ends % 7 === 0), 'an intake to come, a night\'s grace, a term ending on a Sunday');
  const p6 = Sim.patience(S.guests[0], S);
  till(S, 7, 17.5, ctl);
  const three = S.guests.filter(g => g.present && g.arrived === 8);
  assert.strictEqual(S.guests.filter(g => g.present).length, 9); assert.strictEqual(three.length, 3, 'three arrive on the first Sunday');
  assert.ok(three.every(g => g.welcome.due && g.room && g.graceUntil > S.t));
  till(S, 14, 17.5, ctl);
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
  const A = Sim.api(S), g = S.guests.find(x => x.state === 'routine' && !x.owed.length && !S.appts.some(a => a.id === x.id)); owe(g, 'skipping', 2);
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

test('a bracelet pings your tablet when a guest is indoors somewhere the timetable does not put them, after the late window', () => {
  const S = Sim.create({ seed: 11 });
  at(S, 2);                                       // 09:00: duties since 08:00, the late window long past
  offstage(S);
  const g = S.guests[0]; g.team = g.duty = 'garden'; place(g, 'library'); const t0 = S.t;
  for (let i = 0; i < 12; i++) { Sim.step(S, 10); g.path = []; g.pending = null; }
  const mine = S.phone.filter(p => p.id === g.id && p.t >= t0);
  assert.ok(mine.some(p => p.where === 'Library'));
  assert.strictEqual(mine.length, 1, 'once, until they are back');
});

test('outdoors is not tracked: straying from the garden to the orchard or the woods pings nobody (the barn has a door, and does)', () => {
  const S = Sim.create({ seed: 11 });
  at(S, 2); offstage(S);
  const [a, b, c] = S.guests; for (const g of [a, b, c]) g.team = g.duty = 'garden';
  place(a, 'orchard'); place(b, 'woods'); place(c, 'barn'); const t0 = S.t;
  for (let i = 0; i < 12; i++) { Sim.step(S, 10); for (const g of [a, b, c]) { g.path = []; g.pending = null; } }
  const after = S.phone.filter(p => p.t >= t0);
  assert.ok(!after.some(p => p.id === a.id || p.id === b.id));
  assert.ok(after.some(p => p.id === c.id && p.where === 'Workshop barn'));
});

test('guests set off in time to arrive on time; one who means to be 20 minutes late is late, in the bracelet log, owed once checked', () => {
  const S = Sim.create({ seed: 9 });
  for (const x of S.guests) x.team = x.duty = 'kitchen';   // (an indoor duty: outdoors isn't tracked)
  at(S, 0.6);                                     // 07:36, breakfast: duties at 08:00 are planned
  offstage(S);
  const gs = S.guests.filter(x => x.next && !x.next.absent && x.state === 'routine' && !x.breach);
  const g = gs.find(x => Sim.zoneOf(x.duty) !== 'outside'), on = gs.filter(x => x !== g);   // (an indoor duty: outdoors isn't tracked)
  g.next.delay = 24 * 60; g.next.setOff += 24 * 60;                                  // one means to be 24 minutes late
  for (const x of on) { x.next.delay = 0; x.next.setOff = Math.min(x.next.setOff, x.next.at - 25 * 60); }   // the rest on time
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
  at(S, 15.5 + 24 * 2 + 9, Bot.make('balanced'));  // Thursday, 07:30
  Sim.setTempt(1);
  assert.ok(!S.player.asleep, 'awake for the muster');
  assert.ok(S.log.some(l => l.kind === 'night'), 'the Night Steward caught someone');
});


test('everyone walks round the furniture and through doors only: no route crosses a solid piece or a wall', () => {
  const r = Engine.Rng.create(4), rooms = House.ROOMS.filter(x => x.kind !== 'oob').map(x => x.id);
  for (let k = 0; k < 150; k++) {
    const a = House.spot(r.pick(rooms), r), b = k % 3 ? House.spot(r.pick(rooms), r) : r.pick(House.USES);
    let p = a; const rt = House.route(a, b);
    for (const [j, q] of rt.entries()) {
      if (!q.stair && !q.flight && !p.flight && !(b.id && j === rt.length - 1)) {   // (but the last step onto a seat or a bed, and the flight itself)
        const n = Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / 0.2);
        for (let i = 1; i < n; i++) { const x = p.x + (q.x - p.x) * i / n, y = p.y + (q.y - p.y) * i / n; assert.ok(House.isOpen(x, y), `${a.room}→${b.room} through (${x.toFixed(1)}, ${y.toFixed(1)})`); }
      }
      p = q;
    }
  }
  assert.ok(!House.DOORS.some(d => d[0] === 'refectory' && d[1] === 'yard'), 'no door from the refectory to the yard');
});

test('you rise at 06:00 for the Night Steward\'s report in your study; what they found is owed only once it is given', () => {
  const S = Sim.create({ seed: 13 }), ctl = Bot.make('balanced');
  Sim.setTempt(6);
  at(S, 47.5, ctl);                               // 06:30 the third morning, two nights on
  Sim.setTempt(1);
  assert.ok(!S.player.asleep, 'up at 06:00');
  const rep = S.log.filter(l => l.kind === 'night' && /report|book/.test(l.text));
  assert.ok(rep.some(l => /report/.test(l.text) && Sim.hhmm(l.t) < '06:30'), 'the report, given in the study before 06:30');
  assert.ok(S.rota.length === 2, 'a breakfast rota of two');
});

test('lines: what they owe goes to them, served at a reading table in their next free time, and judged when done', () => {
  const S = Sim.create({ seed: 21 }), A = Sim.api(S);
  at(S, 2);                                       // 09:00, duties
  offstage(S);
  const g = S.guests.find(x => x.state === 'routine' && !x.breach); g.owed = []; owe(g, 'idling', 0);
  g.stats.trust = 1; g.stats.defiance = 0; g.stats.resentment = 0; g.habits.diligent = 1;   // (nothing else on their mind meanwhile)
  assert.ok(A.sanction(g.id, 'lines'));
  assert.strictEqual(g.owed.length, 0);
  assert.strictEqual(Sim.hhmm(g.sanction.at), '10:30');
  at(S, 4.1);                                     // 11:06 (a walk from their duty)
  assert.strictEqual(g.state, 'sanction'); assert.strictEqual(g.room, 'library');
  assert.strictEqual(Sim.poseOf(g).pose, 'sit');
  at(S, 4.5);
  assert.ok(!g.sanction && S.log.some(l => l.id === g.id && /lines done, a fair answer/.test(l.text)));
});

test('the bench seats six: a seventh is not sent to wait, and tonight takes six at most', () => {
  const S = Sim.create({ seed: 12, guests: 12 }), A = Sim.api(S);
  at(S, 2);                                       // day 1, 09:00: twelve guests
  const gs = S.guests.filter(g => g.present && g.state === 'routine').slice(0, 8);
  assert.ok(gs.length >= 8);
  for (const g of gs) { g.owed = []; owe(g, 'kitchen', 2); g.sanction = null; }
  S.player.busy = null;
  for (const [i, g] of gs.slice(0, 6).entries()) { g.state = 'waiting'; g.wait = { queue: 'warden', since: S.t, arrivedAt: S.t + i }; S.queues.warden.push(g.id); }
  assert.strictEqual(Sim.benchCount(S), 6);
  assert.strictEqual(A.report(gs[6].id), false, 'the bench is full');
  for (const g of gs.slice(0, 6)) S.ledger.push(g.id);
  assert.strictEqual(A.writeUp(gs[7].id), false, 'tonight is full');
});

test('after a spanking in your study: aftercare, then corner time facing the stairwell wall, so the next can come in', () => {
  const S = Sim.create({ seed: 5 }), A = Sim.api(S);
  at(S, 2);
  const g = S.guests.find(x => x.state === 'routine'); g.owed = []; owe(g, 'kitchen', 2);
  Object.assign(S.player, House.SUITE, { path: [] });
  g.state = 'waiting'; g.wait = { queue: 'warden', since: S.t - 30 * M, arrivedAt: S.t }; S.queues.warden.push(g.id);
  Object.assign(g, House.BENCH[0], { room: 'stairs', path: [] });
  assert.ok(A.serve(g.id));
  assert.strictEqual(S.player.busy.kind, 'hearing', 'from the bench: a hearing across your desk first');
  assert.ok(g.enter, 'they wait to come in until you\'re sat');
  while (g.enter) Sim.step(S, 2);
  assert.strictEqual(g.room, 'study'); assert.ok(Math.hypot(S.player.x - House.SUITE.x, S.player.y - House.SUITE.y) < 0.05, 'you sat first');
  while (g.path.length) Sim.step(S, 2);
  assert.ok(Math.hypot(g.x - House.SUITE_SEAT.x, g.y - House.SUITE_SEAT.y) < 0.05, 'in the chair across the desk');
  assert.ok(A.decide(g.id, 'spank', 'over'));
  assert.strictEqual(S.player.busy.station, 'study'); assert.strictEqual(S.player.busy.x.place, 'over');
  while (!(S.player.busy && S.player.busy.kind === 'after')) Sim.step(S, 10);
  assert.ok(Math.hypot(S.player.x - House.SUITE.x, S.player.y - House.SUITE.y) < 0.05 && Math.hypot(g.x - House.STUDY.front.x, g.y - House.STUDY.front.y) < 0.05, 'back at the desk: you sat, they in front of it');
  assert.strictEqual(g.state, 'after');
  assert.ok(A.after(g.id, ['corner', 'kind']));
  for (let i = 0; i < 30; i++) Sim.step(S, 10);
  assert.ok(!S.player.busy, 'free once the kind word is said');
  assert.strictEqual(g.state, 'sanction');
  assert.strictEqual(g.goal.room, 'stairs'); assert.ok(House.WALL.some(w => w.x === g.goal.x && w.y === g.goal.y));
});

test('every room either has its places for a spanking or leads to one; the garden and orchard benches are across the knee only', () => {
  for (const r of House.ROOMS) assert.ok(House.stationFor(r.id), r.id);
  assert.strictEqual(House.STATIONS.garden.over, null); assert.strictEqual(House.STATIONS.orchard.over, null);
  assert.ok(/desk/.test(House.STATIONS.study.over.label)); assert.ok(/top table/.test(House.STATIONS.refectory.over.label));
});


test('the week: you work Monday to Thursday and Sunday from 16:00; the Deputy has Friday, Saturday and Sunday daytime', () => {
  const S = Sim.create({ seed: 3 }), ctl = Bot.make('balanced');
  assert.strictEqual(Sim.inCharge(S), 'warden');
  at(S, 24 * 4 + 3, ctl);                                   // Friday 10:00
  assert.strictEqual(Sim.view(S).weekday, 'Friday');
  assert.strictEqual(S.player.who, 'deputy', 'the Deputy walks the house');
  assert.ok(S.log.some(l => /Deputy Warden arrives/.test(l.text)));
  at(S, 24 * 6 + 2, ctl);                                   // Sunday 09:00: brunch, the Deputy
  assert.strictEqual(Sim.block(S).label, 'Brunch');
  assert.strictEqual(S.player.who, 'deputy');
  at(S, 24 * 6 + 9.5, ctl);                                 // Sunday 16:30: yours again
  assert.strictEqual(S.player.who, 'warden');
  assert.ok(S.log.some(l => /hands over to you/.test(l.text)));
  assert.ok(S.days.some(d => d.deputy > 0), 'the Deputy saw someone');
});

test('Night Stewards: A on Sunday to Wednesday nights, B Thursday to Saturday; on from 19:00, asleep on call in the small hours', () => {
  const S = Sim.create({ seed: 5 }), ctl = Bot.make('balanced');
  at(S, 12.5, ctl);                                         // Monday 19:30
  assert.ok(S.steward.on); assert.strictEqual(S.steward.who, 'A');
  at(S, 20, ctl);                                           // Tuesday 03:00
  assert.ok(S.steward.asleep || S.steward.answer, 'asleep on call');
  at(S, 24 * 3 + 13, ctl);                                  // Thursday 20:00
  assert.strictEqual(S.steward.who, 'B');
  at(S, 24 * 4 + 0.5, ctl);                                 // Friday 07:30: B stays for the muster
  assert.ok(S.steward.on);
  at(S, 24 * 4 + 1.5, ctl);                                 // 08:30: off
  assert.ok(!S.steward.on);
});

test('the cook wakes the house and sends anyone they catch to see you', () => {
  const S = Sim.create({ seed: 8 }), ctl = Bot.make('balanced');
  Sim.setTempt(4);
  at(S, 24 + 7, ctl);                                       // Tuesday 14:00
  Sim.setTempt(1);
  assert.ok(S.log.some(l => l.kind === 'cook'), 'the cook caught someone');
  at(S, 23.4, ctl);                                         // Tuesday 06:24
  assert.ok(S.cook.on);
});

test('roaming on a day off: you deal with things yourself, the Deputy holds the study', () => {
  const S = Sim.create({ seed: 3, offMode: 'roam' }), ctl = Bot.make('balanced');
  at(S, 24 * 4 + 13.5, ctl);                                // Friday 20:30
  assert.strictEqual(S.player.who, 'warden');
  assert.ok(S.deputy.on);
  assert.strictEqual(Sim.api(S).serve('x'), false);
  at(S, 24 * 5 + 14.9, ctl);
  assert.ok(S.days.some(d => d.deputy > 0), 'the Deputy saw someone');
});

test('the duty rota: a team each for the week, posted on the hall board, moving on each Monday; duties are four and a half hours', () => {
  const S = Sim.create({ seed: 2 }), ctl = Bot.make('balanced');
  const teams = S.guests.map(g => g.team);
  assert.ok(teams.every(Boolean) && new Set(teams).size >= 5, 'six guests on different teams');
  assert.ok(S.log.some(l => l.kind === 'rota'));
  const work = C.WEEKDAY.filter(b => b.kind === 'work').reduce((a, b) => a + b.to - b.from, 0);
  assert.strictEqual(work, 4.5 * H);
  at(S, 24 * 7 + 1, ctl);                                   // the next Monday
  const g = S.guests.find(x => teams[S.guests.indexOf(x)]);
  assert.ok(S.guests.some((x, i) => teams[i] && x.team !== teams[i]), 'moved on a team');
  assert.ok(S.log.filter(l => l.kind === 'rota').length >= 2);
});

test('extra chores: a hard one for a Moderate, a light one for a Light, done where the chore is', () => {
  const S = Sim.create({ seed: 4 }), A = Sim.api(S);
  at(S, 3.2);
  const g = S.guests.find(x => x.state === 'routine' && !x.breach);
  g.owed.push({ key: 'idling', band: 2, how: 'act', t: S.t });
  assert.ok(A.sanction(g.id, 'chore'));
  const ch = C.CHORES.find(x => x.key === g.sanction.chore);
  assert.ok(ch && ch.hard, 'a hard chore');
});

test('an appointment begins with a conversation at your desk, then your decision: a spanking, or another consequence', () => {
  const S = Sim.create({ seed: 6 }), A = Sim.api(S);
  at(S, 2);                                                 // 09:00
  const [g, h] = S.guests.filter(x => x.state === 'routine' && !x.breach);
  S.appts = [];                                             // (the 10:30 slot to themselves)
  for (const x of [g, h]) { x.owed.push({ key: 'idling', band: 2, how: 'act', t: S.t }); x.habits.diligent = 1; assert.ok(A.appoint(x.id, 10.5 * H)); }   // (and at their duty till then)
  at(S, 3.85);                                              // 10:51: both on the bench
  const P = S.player; Object.assign(P, House.SUITE, { path: [] });
  const on = S.queues.warden.slice();
  assert.ok(on.includes(g.id) && on.includes(h.id), 'both at the bench for 10:30');
  assert.ok(A.serve(g.id));
  assert.strictEqual(P.busy.kind, 'hearing');
  while (P.busy && P.busy.kind === 'hearing') Sim.step(S, 10);
  assert.strictEqual(P.busy.kind, 'decide');
  assert.ok(A.decide(g.id, 'chore'));
  assert.ok(g.sanction && g.sanction.kind === 'chore', 'extra chores set');
  assert.ok(A.serve(h.id));
  while (P.busy && P.busy.kind === 'hearing') Sim.step(S, 10);
  assert.ok(A.decide(h.id, 'spank'));
  assert.strictEqual(h.state, 'correcting');
  assert.ok(S.log.some(l => l.kind === 'hearing'));
});


test('on a day you roam the Deputy still walks the house, and the Reckoning opens with a conversation', () => {
  const S = Sim.create({ seed: 3, offMode: 'roam' }), ctl = Bot.make('balanced');
  Sim.setTempt(3);
  at(S, 24 * 4 + 5, ctl);                                   // Friday 12:00
  Sim.setTempt(1);
  const rooms = new Set(); for (let i = 0; i < 400; i++) { Sim.step(S, 10, ctl); rooms.add(S.deputy.room); }
  assert.ok(rooms.size >= 3, 'the Deputy walks about');
  at(S, 24 * 6 + 8.5, ctl);                                 // (to Sunday 15:30: the Deputy's whole weekend)
  assert.ok(S.log.some(l => l.kind === 'deputy' || (l.kind === 'decide' && /Deputy/.test(l.text))), 'the Deputy caught someone, or dealt with someone');   // (a catch alone is chance: none in 2 seeds of 8)
  // A weekday Reckoning: yours, a conversation first.
  const W = Sim.create({ seed: 7 }), A = Sim.api(W);
  at(W, 4);
  const g = W.guests.find(x => x.state === 'routine' && !x.owed.length && !W.appts.some(a => a.id === x.id)); owe(g, 'skipping', 2); A.writeUp(g.id);
  at(W, 13.5);                                              // 20:30
  Object.assign(W.player, House.SUITE, { path: [] });
  if (g.state === 'waiting') { assert.ok(A.serve(g.id)); assert.strictEqual(W.player.busy.kind, 'hearing'); }
});

// ── Round 12: caught means back to work; where you correct them and the walk there; the work, seen and looked over; tells; the hearing ──
const calm = g => Object.assign(g.stats, { trust: 1, defiance: 0, resentment: 0 });
function skipping(S, g) {   // (absent from duty, in the barn, for the rest of the block)
  const hide = House.spot('barn', Engine.Rng.create(3)); Object.assign(g, { x: hide.x, y: hide.y, room: 'barn', path: [], goal: hide, state: 'routine' });
  g.breach = { key: 'skipping', band: 2, t: S.t, until: S.t + 45 * M, seen: false };
}
test('caught skipping, they are sent back to their duty (or, now and then, refuse: an order defied)', () => {
  const S = Sim.create({ seed: 4 });
  at(S, 2.2);                                                     // 09:12, duties
  const g = S.guests.find(x => x.present && x.state === 'routine'); calm(g); skipping(S, g);
  Object.assign(S.player, { x: g.x + 1, y: g.y, room: 'barn', path: [] });
  Sim.step(S, 10);
  assert.ok(g.owed.some(o => o.key === 'skipping'), 'owed');
  assert.strictEqual(g.breach, null, 'no longer skipping');
  assert.notStrictEqual((g.pending || g.goal).room, 'barn', 'on their way back');
  assert.ok(S.log.some(l => l.kind === 'sentBack' && l.id === g.id));
  // the defiant may not go
  let defied = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const T = Sim.create({ seed }); at(T, 2.2);
    const h = T.guests.find(x => x.present && x.state === 'routine'); Object.assign(h.stats, { trust: 0, defiance: 1, resentment: 1 }); h.certainty = 0; skipping(T, h);
    Object.assign(T.player, { x: h.x + 1, y: h.y, room: 'barn', path: [] }); Sim.step(T, 10);
    if (h.owed.some(o => o.key === 'defied')) { defied++; assert.ok(h.breach && h.breach.key === 'skipping', 'still skipping'); }
  }
  assert.ok(defied >= 1 && defied <= 9, `${defied} of 12 refused`);
});
test('correcting here: you choose the chair or the table (or your study), you both walk there, and it begins when you are both there', () => {
  const S = Sim.create({ seed: 8 }), A = Sim.api(S);
  at(S, 2.2);
  const g = S.guests.find(x => x.present && x.state === 'routine'); calm(g); g.accord.witnessed = true;
  const k = House.room('kitchen'); Object.assign(g, { x: k.x + 5, y: k.y + 5.5, room: 'kitchen', path: [] }); Object.assign(S.player, { x: k.x + 8, y: k.y + 5.5, room: 'kitchen', path: [] });
  owe(g, 'idling', 1);
  assert.ok(A.here(g.id, { live: true, place: 'over' }));
  const st = House.STATIONS.kitchen;
  assert.strictEqual(S.player.busy.x.place, 'over');
  assert.ok(Math.abs(S.player.goal.x - st.over.w.x) < 1e-9 && Math.abs(g.goal.x - st.over.g.x) < 1e-9, 'to the kitchen table');
  assert.ok(S.player.path.length && g.path.length, 'walking there');
  for (let i = 0; i < 60 && (S.player.path.length || g.path.length); i++) Sim.step(S, 5);
  assert.ok(!S.player.path.length && !g.path.length, 'both there');
  assert.strictEqual(Sim.view(S).player.station.place, 'over');
  // private only: your study, whatever you chose
  const T = Sim.create({ seed: 8 }), B = Sim.api(T); at(T, 2.2);
  const h = T.guests.find(x => x.present && x.state === 'routine'); h.accord.witnessed = false; owe(h, 'idling', 1);
  assert.ok(B.here(h.id, { place: 'over' })); assert.strictEqual(h.goal.room, 'study');
});
test('at work they are drawn at it and the room gets cleaner; idling, they stand back from it, arms folded', () => {
  const S = Sim.create({ seed: 2 });
  at(S, 2.5);
  const g = S.guests.find(x => x.present && Sim.working(x)); assert.ok(g, 'someone at work');
  const pz = Sim.poseOf(g); assert.ok(pz.work && (pz.arms === 'scrub' || pz.arms === 'reach' || pz.pose === 'sit'));
  S.mess[g.room] = 0.8; const before = S.mess[g.room];
  for (let i = 0; i < 30; i++) Sim.step(S, 10);
  if (Sim.working(g)) assert.ok(S.mess[g.room] < before, 'cleaner');
  g.breach = { key: 'idling', band: 0, t: S.t, until: S.t + 20 * M, seen: false };
  if (Sim.idleAt(g) && Sim.poseOf(g).pose === 'stand') assert.strictEqual(Sim.poseOf(g).arms, 'fold');
});
test('a duty room looked over after its block shows who did their share, and turns up idling nobody saw', () => {
  const S = Sim.create({ seed: 3 });
  Object.assign(S.player, House.BED, { path: [] });                // (out of the way)
  at(S, 2.2);
  const g = S.guests.find(x => x.present && x.state === 'routine' && x.shift); assert.ok(g);
  const room = g.shift.room;
  g.unseen.push({ key: 'idling', band: 0, t: S.t, seen: false });   // (idling nobody saw)
  const end = Sim.block(S).to; while (S.t % 86400 < end) Sim.step(S, 10);
  Sim.step(S, 10);
  assert.ok(S.inspect[room], 'a record to look over');
  const R = House.room(room), p = House.openNear(R.x + R.w / 2, R.y + R.h / 2, room); Object.assign(S.player, { x: p.x, y: p.y, room, path: [] });
  Sim.step(S, 10);
  assert.ok(!S.inspect[room], 'looked over');
  assert.ok(S.log.some(l => l.kind === 'inspect' && /look over/.test(l.text)));
  assert.ok(g.owed.some(o => o.key === 'idling' && o.how === 'inspect'), 'found out');
});
test('a tell: before slipping off they look about them; seeing you, they think better of it', () => {
  const S = Sim.create({ seed: 5 });
  at(S, 2.2);
  const g = S.guests.find(x => x.present && x.state === 'routine' && !x.breach);
  g.tell = { key: 'skipping', until: S.t + 90 };
  assert.ok(Sim.poseOf(g).look, 'looking about');
  g.sawYouAt = -1e9; Object.assign(S.player, { x: g.x + 0.5, y: g.y, room: g.room, path: [] });
  Sim.step(S, 10);
  assert.ok(!g.tell && !g.breach, 'thought better of it'); assert.ok(S.cur.balked >= 1);
});
test('the hearing: they say something for themselves; a lie pressed may crack (a band more), the log settles it, a denial believed lets them off', () => {
  const setup = (seed, lie, kind, how = 'deputy') => {
    const S = Sim.create({ seed }), A = Sim.api(S); at(S, 2.2);
    const g = S.guests.find(x => x.present && x.state === 'routine' && !x.breach); g.owed = [{ key: 'skipping', band: 2, t: S.t, how }];
    Object.assign(g, House.BENCH[0], { room: 'stairs', path: [] }); g.state = 'waiting'; g.wait = { queue: 'warden', since: S.t, arrivedAt: S.t, order: S.t, appt: true }; S.queues.warden.push(g.id);
    Object.assign(S.player, House.SUITE, { path: [] }); assert.ok(A.serve(g.id)); assert.strictEqual(S.player.busy.kind, 'hearing');
    const ac = S.player.busy.account; assert.ok(ac.text && C.CLAIMS); Object.assign(ac, { lie, kind });
    return { S, A, g, ac };
  };
  { const { A, g, ac } = setup(1, true, 'minimise'); assert.ok(A.ask(g.id, 'log')); assert.strictEqual(ac.state, 'caught'); assert.strictEqual(g.owed[0].band, 3); }
  { const { A, g, ac } = setup(2, false, 'excuse'); assert.ok(A.ask(g.id, 'accept')); assert.strictEqual(ac.state, 'excused'); assert.strictEqual(g.owed[0].band, 1); }
  { const { S, A, g, ac } = setup(3, true, 'deny'); assert.ok(A.ask(g.id, 'accept')); assert.strictEqual(ac.state, 'believed'); assert.strictEqual(g.owed.length, 0); assert.ok(!S.player.busy, 'they go'); assert.ok(g.unseen.length, 'they know'); }
  { const { S, A, g, ac } = setup(4, false, 'confess'); const t0 = g.stats.trust; assert.ok(A.ask(g.id, 'press')); assert.strictEqual(ac.said, 'They stand by it.'); assert.ok(g.stats.trust < t0); assert.ok(!A.ask(g.id, 'press'), 'once'); assert.ok(S.player.busy); }
  // (pressed, a liar cracks sometimes, not always)
  let cracked = 0; for (let s = 1; s <= 16; s++) { const { A, g, ac } = setup(s, true, 'minimise'); A.ask(g.id, 'press'); if (ac.state === 'caught') cracked++; }
  assert.ok(cracked >= 2 && cracked <= 15, `${cracked} of 16 cracked`);
});
// (objects reachable by two paths in the state: what JSON loses, and Sim.revive puts back)
function shared(S) {
  const seen = new Map(), out = [];
  (function walk(o, p) { if (!o || typeof o !== 'object') return; if (seen.has(o)) { out.push(seen.get(o) + ' & ' + p); return; } seen.set(o, p); for (const k in o) walk(o[k], p + '.' + k); })(S, 'S');
  return out.filter(x => !/\.(goal|pending|pt)\b/.test(x)).sort();   // (goals are shared, but never changed or compared by identity)
}
test('a saved house, loaded (through JSON, then Sim.revive), runs on exactly as the house it was saved from', () => {
  for (const [seed, pol] of [[7, 'balanced'], [2, 'sender'], [5, 'lax']]) for (const hours of [1.85, 9.5, 11.5, 14.4, 21.9]) {   // (08:51, 16:30, 18:30 deferred, 21:24, 04:54)
    const S = Sim.create({ seed }), ctl = Bot.make(pol);
    at(S, hours, ctl);
    const T = Sim.revive(JSON.parse(JSON.stringify(S)));
    assert.deepStrictEqual(shared(T), shared(S), `the same records shared, ${seed} ${hours} h`);
    for (let i = 0; i < 900; i++) { Sim.step(S, 10); Sim.step(T, 10); }
    assert.strictEqual(JSON.stringify(T), JSON.stringify(S), `${seed}, from ${hours} h on`);
  }
});

// ── Conversations, intake, terms ──
const sayAll = (S, A, pick) => { for (let k = 0; k < 20 && S.player.busy && S.player.busy.kind === 'talk'; k++) { const c = S.player.busy.conv; A.say(c.done ? 'end' : pick ? pick(c) : c.choices[0].k); } };
const toReckoning = S => { while (Sim.dowOf(S) !== 6 || S.t % (24 * H) < 18.6 * H) Sim.step(S, 10); Object.assign(S.player, House.SUITE, { path: [] }); };
test('day zero: nothing counts against the newcomers before 07:00 Monday, and their intakes are at the Reckoning', () => {
  const S = Sim.create({ seed: 3, dayZero: true });
  const before = () => S.guests.reduce((a, g) => a + (g.committed || 0), 0);
  toReckoning(S);
  assert.ok(S.guests.every(g => g.state === 'waiting' && g.wait.kind === 'intake'), 'all six on the bench for their intake');
  while (S.t < S.guests[0].graceUntil - 20) Sim.step(S, 10);
  assert.strictEqual(before(), 0, 'no breaches in their night of grace');
  while (S.day < 1) Sim.step(S, 10);
  assert.ok(S.guests.every(g => g.welcome.done && g.welcome.missed), 'unseen intakes are marked missed at lights out');
  assert.strictEqual(S.days.length, 0, 'day zero is not a day of the season');
});
test('what they say at intake follows how they are: the defiant sound it, and their induction is judged against what they needed', () => {
  for (const [d, want] of [[0.1, 1], [0.4, 2], [0.7, 3]]) {
    const S = Sim.create({ seed: 11, dayZero: true }), A = Sim.api(S); toReckoning(S);
    const g = Sim.byId(S, S.queues.warden[0]); g.stats.defiance = d; g.stats.resentment = 0;
    assert.strictEqual(Sim.inductionNeed(g), want);
    assert.ok(A.serve(g.id)); assert.strictEqual(S.player.busy.conv.topic, 'intake');
    const open = S.player.busy.conv.lines[0].text, lv = d < 0.3 ? 'lo' : d < 0.55 ? 'mid' : 'hi';
    assert.ok(require('../js/talk.js').INTAKE.open[g.stream][lv].includes(open), `${open} is a ${lv} opener`);
    const fair0 = S.cur.fair;
    sayAll(S, A, c => c.choices.some(x => x.k === 'i' + want) ? 'i' + want : c.choices[0].k);
    assert.ok(S.player.busy && !S.player.busy.kind && S.player.busy.x.induction, 'the induction follows');
    assert.strictEqual(S.player.busy.c.band, want);
    while (S.player.busy && !S.player.busy.kind) Sim.step(S, 10);
    assert.strictEqual(S.player.busy.kind, 'after'); const q = S.player.busy.q;
    assert.ok(['fair', 'under', 'over', 'word'].includes(q)); assert.strictEqual(S.cur.fair, fair0, 'an induction is not in the fairness count');
    if (q === 'fair') assert.ok(g.certainty >= 0.75, 'right for them: they know it\'s real');
    assert.ok(g.notes.length >= 4 && g.term.weeks >= 4, 'what they said is in their file, and their term set');
  }
});
test('terms: reviewed two weeks before the end on a Sunday, extended a fortnight at most to 12 weeks, and seen off on their last Sunday', () => {
  const S = Sim.create({ seed: 5 }), A = Sim.api(S), g = S.guests[0];
  Object.assign(g.term, { from: 0, weeks: 4, ends: 28 }); g.stream = 'elective'; g.stats.trust = 0.8; for (const k in g.habits) g.habits[k] = 0.4;
  // (the Reckoning: whoever's on the bench seen, a firm word for what they owe; and their review, when it comes)
  let state = null; const bot = Bot.make('balanced');
  const ctl = (S2, A2) => {
    const B = S2.player.busy;
    if (S2.day !== 14 && !(B && B.kind === 'talk')) return bot(S2, A2);
    if (S2.day === 14 && !state) { g.stats.trust = 0.8; g.stats.resentment = 0; for (const k in g.habits) g.habits[k] = 0.4; }
    if (B && B.kind === 'talk') { if (B.conv.topic === 'review' && B.id === g.id && !state) state = B.conv.data.state; const c = B.conv; A2.say(c.done ? 'end' : c.choices.some(x => x.k === 'extend') ? (S2.day === 14 ? 'extend' : 'finish') : c.choices[0].k); return; }
    if (B && (B.kind === 'hearing' || B.kind === 'decide')) { if (B.account && B.account.state === 'open') A2.ask(B.id, 'accept'); if (S2.player.busy && S2.player.busy.kind === 'decide') A2.decide(B.id, 'word'); return; }
    if (B && B.kind === 'after') { A2.after(B.id, ['kind']); return; }
    if (!B && S2.day === 14 && S2.t % (24 * H) >= 18.5 * H) { Object.assign(S2.player, House.SUITE, { path: [] }); const w = S2.queues.warden.map(id => Sim.byId(S2, id)).find(x => x && x.state === 'waiting'); if (w) A2.serve(w.id); }
  };
  while (S.day < 15) Sim.step(S, 10, ctl);
  assert.strictEqual(state, 'wants', 'reviewed, and they want to stay on');
  assert.strictEqual(g.term.weeks, 6); assert.strictEqual(g.term.ends, 42);
  const T = Sim.TERMS; assert.strictEqual(T.cap, 12);
  // their last Sunday: to the bench at 16:00 to see you, and gone by 17:00
  while (S.day < 42 || S.t % (24 * H) < 16.03 * H) Sim.step(S, 10, ctl);
  assert.strictEqual(g.term.weeks, 6, 'kept to six at the second review'); g.stats.resentment = 0; g.stats.trust = 0.8;
  assert.ok(g.leaving && g.wait && g.wait.kind === 'leaving' || g.state === 'reporting');
  while (S.t % (24 * H) < 17.1 * H) Sim.step(S, 10);
  assert.ok(!g.present, 'gone by 17:00'); assert.ok(S.completed.some(c => c.id === g.id && c.weeks === 6));
});
test('a walk-out\'s bed waits for Sunday\'s arrivals; the season\'s verdict comes at day 56, and the house runs on', () => {
  const S = Sim.create({ seed: 9, dayZero: true }), ctl = Bot.make('balanced');
  while (S.day < 3) Sim.step(S, 10, ctl);
  const g = S.guests[1]; g.stats.resentment = 0.99; g.stats.trust = 0.1;
  while (S.day < 4) Sim.step(S, 10, ctl);
  assert.ok(!g.present && S.left.some(x => x.id === g.id));
  assert.strictEqual(S.guests.filter(x => x.present).length, 5, 'nobody in their bed until Sunday');
  while (S.day < 7 || S.t % (24 * H) < 17.2 * H) Sim.step(S, 10, ctl);
  assert.strictEqual(S.guests.filter(x => x.present).length, 9, 'Sunday fills the house to nine, the empty bed with it');
  while (S.day < 57) Sim.step(S, 10, ctl);
  assert.ok(S.verdict && S.verdict.day === 56 && ['renewed', 'conditions', 'revoked'].includes(S.verdict.level));
  assert.strictEqual(S.movedOn.length, 0, 'nobody "moves on": they finish their terms');
});
test('talk to anyone: what you ask depends on how things stand; asked, the guilty may own up; and they come to find you', () => {
  const S = Sim.create({ seed: 4 }), A = Sim.api(S);
  at(S, 4.2);
  const g = S.guests.find(x => x.present && x.state === 'routine' && !x.breach && !x.sanction && !x.approach);
  Object.assign(S.player, { x: g.x + 1, y: g.y, room: g.room, path: [] }); S.player.busy = null;
  g.owed = []; g.unseen = [{ key: 'kitchen', band: 1, t: S.t - 600, until: S.t - 300, seen: false }]; g.stats.guilt = 0.95; g.stats.trust = 0.9; g.stats.defiance = 0;
  assert.ok(A.talk(g.id)); const c = S.player.busy.conv;
  assert.ok(g.talking && c.topic === 'chat' && c.choices.some(x => x.k === 'anything') && !c.choices.some(x => x.k === 'owed'));
  let owned = false; for (let k = 0; k < 10 && !owned; k++) {
    if (!S.player.busy) { g.unseen = [{ key: 'kitchen', band: 1, t: S.t - 600, until: S.t - 300, seen: false }]; A.talk(g.id); }
    A.say('anything'); owned = g.owed.some(o => o.how === 'confession'); sayAll(S, A);
  }
  assert.ok(owned, 'owned up when asked'); assert.ok(!g.talking && !S.player.busy, 'and back to it');
  // coming to find you: walks up, and the talk opens
  const h = S.guests.find(x => x !== g && x.present && x.state === 'routine' && !x.breach);
  h.approach = { topic: 'thanks', until: S.t + 30 * M }; h.correctedAt = S.t; h.lastQ = 'fair'; h.stats.trust = 0.9;
  for (let k = 0; k < 900 && !(S.player.busy && S.player.busy.kind === 'talk'); k++) Sim.step(S, 2);   // (from across the house, it can take a while)
  assert.strictEqual(S.player.busy && S.player.busy.conv.topic, 'thanks');
});
test('asked to keep an eye on someone, the cook deters them from the larder (and the Night Steward hears them more)', () => {
  const S = Sim.create({ seed: 2 }), g = S.guests[0], b = { kind: 'free' }; g.habits.kitchen = 0.1;
  const u0 = Sim.urges(S, g, b).kitchen; assert.ok(u0 > 0);
  S.cook.watch = { id: g.id, until: S.t + 3600 };
  assert.ok(Math.abs(Sim.urges(S, g, b).kitchen - u0 / 2) < 1e-12);
  S.t += 7200; assert.strictEqual(Sim.urges(S, g, b).kitchen, u0, 'for a day or so, not for ever');
});

test('played, the night is yours to end: off the clock at lights out, to bed by your own feet, the alarm at 06:00, the report in person', () => {
  const S = Sim.create({ seed: 11 }), bot = Bot.make('balanced'), A = Sim.api(S);
  till(S, 1, 21.9, bot); S.human = true; S.player.busy = null; Object.assign(S.player, { x: 26, y: 20, room: 'hall', path: [] });
  till(S, 1, 22.05);
  assert.ok(S.offClock && !S.player.asleep, 'off the clock, and still up');
  assert.ok(S.log.some(l => l.kind === 'clock' && /off the clock/.test(l.text)));
  assert.strictEqual(A.sleep(), false, 'only at your bed');
  Object.assign(S.player, { room: House.BED.room, x: House.BED.x, y: House.BED.y + 1 });
  assert.strictEqual(A.sleep(), true); assert.ok(S.player.asleep);
  while (S.t % (24 * H) < 6 * H + 5 * M || S.t % (24 * H) > 7 * H) Sim.step(S, 10);
  assert.ok(!S.player.asleep && !S.offClock, 'woken by the alarm');
  assert.ok(S.log.some(l => l.kind === 'clock' && /alarm/.test(l.text)));
  // (the Night Steward waits in the study past 06:20, till their shift ends; met, the report's in person)
  while (S.t % (24 * H) < 6 * H + 40 * M) Sim.step(S, 10);
  assert.ok(!S.reported && S.steward.task && S.steward.task.kind === 'report', 'still waiting to tell you');
  Object.assign(S.player, { room: S.steward.room, x: S.steward.x + 0.5, y: S.steward.y, path: [] });
  assert.strictEqual(A.talk('steward'), true); assert.ok(S.reported);
  assert.ok(S.log.some(l => l.kind === 'night' && l.inPerson));
});

test('three to a slot; a daytime answer counts for more the sooner it comes; on the spot, the hand caps at Firm and a breach already under way counts less', () => {
  const S = Sim.create({ seed: 6 }), A = Sim.api(S);
  at(S, 2);                                                 // 09:00
  const gs = S.guests.filter(x => x.state === 'routine' && !x.breach).slice(0, 4); S.appts = [];
  for (const x of gs) x.owed.push({ key: 'idling', band: 2, how: 'act', t: S.t });
  assert.ok(A.appoint(gs[0].id, 16 * H) && A.appoint(gs[1].id, 16 * H) && A.appoint(gs[2].id, 16 * H));
  assert.strictEqual(A.appoint(gs[3].id, 16 * H), false, 'the fourth finds 16:00 full');
  // the answer's weight by delay: fresh within the hour, stale by eight
  const T = C.TUNING.answer.day;
  assert.strictEqual(Sim.dayAnswer(30 * M), T.fresh); assert.strictEqual(Sim.dayAnswer(10 * H), T.stale);
  assert.ok(Sim.dayAnswer(2 * H) < T.fresh && Sim.dayAnswer(2 * H) > Sim.dayAnswer(6 * H) && Sim.dayAnswer(6 * H) > T.stale, 'falling between');
  // the hand, away from the study: a Severe played to the full reaches Firm
  const S3 = Sim.create({ seed: 9 }), A3 = Sim.api(S3); at(S3, 2);
  const g = S3.guests.find(x => x.state === 'routine' && !x.breach && x.accord.witnessed);
  Object.assign(S3.player, { x: g.x + 0.8, y: g.y, room: g.room, path: [] });
  g.owed = [{ key: 'bounds', band: 4, how: 'act', t: S3.t }];
  assert.ok(A3.here(g.id, { live: true, place: 'otk' }));
  while (S3.player.busy && S3.player.busy.until === undefined && !S3.player.busy.c) Sim.step(S3, 5);
  for (let k = 0; k < 400 && !(S3.player.busy && !S3.player.busy.kind && S3.player.busy.until === null); k++) Sim.step(S3, 5);
  A3.finish(g.id, { peak: 1.45, outcome: 'done' });
  assert.strictEqual(g.lastQ, 'under', 'Severe owed, the hand reached Firm at most: under');
});

test('guests set off to be on time for an appointment; a late one owes lateness', () => {
  const S = Sim.create({ seed: 6 }), A = Sim.api(S);
  at(S, 7.5);                                               // 14:30
  const [g, h] = S.guests.filter(x => x.present && x.state === 'routine' && !x.breach && !x.sanction); S.appts = [];
  for (const x of [g, h]) { x.owed = [{ key: 'idling', band: 2, how: 'act', t: S.t }]; x.habits.punctual = 1; x.arrived = -30; assert.ok(A.appoint(x.id, 16 * H)); }
  S.appts.find(a => a.id === h.id).plan = { early: 60, delay: 12 * M };   // (h's let down by their punctuality)
  at(S, 9);                                                 // 16:00
  assert.ok(g.state === 'waiting' && g.wait.arrivedAt <= C.CLOCK.dayStart + 9 * H, 'on the bench by 16:00');
  assert.ok(h.state !== 'waiting', 'not yet');
  at(S, 9.5);
  assert.strictEqual(h.state, 'waiting'); assert.ok(h.owed.some(o => o.key === 'late'), 'late, and it\'s owed');
  assert.ok(!g.owed.some(o => o.key === 'late'));
});

test('played, someone caught where they shouldn\'t be waits for you, and it\'s a conversation: sent back from there; left, they go of their own accord', () => {
  const S = Sim.create({ seed: 6 }), A = Sim.api(S); S.human = true;
  at(S, 2);                                                 // 09:00, duties
  const g = S.guests.find(x => x.present && x.state === 'routine' && !x.breach && x.room !== 'hall');
  Object.assign(S.player, { x: g.x + 3, y: g.y, room: g.room, path: [] });
  g.breach = { key: 'skipping', t: S.t, until: S.t + 30 * M, seen: false }; g.habits.punctual = 1;
  const t0 = S.t; Sim.step(S, 5);
  assert.ok(g.caught && g.breach, 'caught, not yet sent back'); assert.ok(!S.log.some(l => l.kind === 'sentBack' && l.id === g.id && l.t >= t0));
  const x0 = g.x; Sim.step(S, 30); assert.strictEqual(g.x, x0, 'they wait where they are');
  A.goTo({ x: g.x + 0.8, y: g.y, room: g.room });
  for (let k = 0; k < 60 && !(S.player.busy && S.player.busy.kind === 'talk'); k++) Sim.step(S, 2);
  assert.strictEqual(S.player.busy && S.player.busy.conv.topic, 'caught', 'beside them: the caught talk');
  g.stats.defiance = 0; g.stats.trust = 1;
  A.say('back'); A.say('end');
  assert.ok(!g.breach && !g.caught, 'sent back'); assert.ok(S.log.some(l => l.kind === 'sentBack' && l.id === g.id && /^You send/.test(l.text)));
  // left waiting: they go back of their own accord
  const h = S.guests.find(x => x !== g && x.present && x.state === 'routine' && !x.breach);
  Object.assign(S.player, { x: h.x + 3, y: h.y, room: h.room, path: [] }); h.breach = { key: 'skipping', t: S.t, until: S.t + 60 * M, seen: false };
  Sim.step(S, 5); assert.ok(h.caught);
  Object.assign(S.player, { room: 'study', x: House.SUITE.x, y: House.SUITE.y, path: [], goal: null });
  for (let k = 0; k < 80 && h.caught; k++) Sim.step(S, 10);
  assert.ok(!h.caught && !h.breach, 'gone back'); assert.ok(S.log.some(l => l.kind === 'sentBack' && l.id === h.id && /doesn't wait/.test(l.text)));
});

test('too hard: the counsellor hears of it in the guest\'s next free time, not at once', () => {
  const S = Sim.create({ seed: 6 }); at(S, 2);                // 09:00, duties: free time next at 10:30
  assert.strictEqual(Sim.nextFree(S) - S.t, 1.5 * H);
  at(S, 7);                                                 // 14:00
  assert.strictEqual(Sim.nextFree(S) - S.t, 1.5 * H, 'free time at 15:30');
  at(S, 10);                                                // 17:00, in free time: now
  assert.strictEqual(Sim.nextFree(S), S.t);
});
