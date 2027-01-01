// Linden Hold: the simulation. Plain JSON state (but for each guest's engine profile, rebuilt on load), stepped in game seconds; it runs
// the same in Node (tools/simulate.js, the tests) and the browser (debug.html). docs/design.md is the reasoning; js/content.js the numbers.
//
// What it runs: eight guests on the timetable, tempted where you aren't; you (the Warden), moved by a controller (a bot, or the debug view's
// input); the bench outside your suite; location bracelets that ping your tablet (nobody on the estate has a phone); the Night Steward, on duty while you sleep; and the
// day's turning points (lunch, 18:00, the Reckoning, lights out, the night). Your corrections take as long as the engine says a fair one does (js/play.js), unless the controller plays them live and
// calls finish() itself.
//
//   const S = Sim.create({ seed, guests? (n, default 6), grow? (default true) })
//   Sim.step(S, dt, ctl?) (ctl(S, api) is asked what you do, every step) · Sim.api(S) → the commands: goTo(pt) · here(id, {live, place, harder})
//   · report(id) (go and wait: the bench now) · writeUp(id) (see me tonight: the bench at 19:00, after an hour's dinner) · praise(id) · serve(id, {live}) · finish(id, result) · word(id)
//   Sim.view(S) → what's on screen: guests with markers, the queue, the tablet's pings (S.phone), the clock · Sim.clock(S) → 'Day 1, 09:30' · S.log · S.days (daily metrics)
(function (root) {
'use strict';
const req = (name, file) => root[name] || require(file);
const C = req('Content', './content.js');
const House = req('House', './house.js');
const Talk = req('Talk', './talk.js');
const Guests = req('Guests', './guests.js');
const Engine = req('Engine', './engine.js');
const Play = req('Play', './play.js');
const { HAND_CAP, SEEN_START, AUDIENCE, PER_SLOT, CLAIMS, LOGGABLE, MESS, CHORES, TEAMS, TEAM_ORDER, WEEK, dayPlan, turnsFor, STAFF, SUNDAY_SLOTS, MORNING, ROTA, SANCTIONS, AFTER, SLOTS, TUNING, INTAKE, NIGHT, BRACELET, H, M, CLOCK, DAY, BREACHES, AGGRAVATE, TRAITS, STREAMS, WAIT, MARKER, HEARING, AFTERCARE, CORRECTION, RULES } = C;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), c01 = x => clamp(x, 0, 1);
// Habit gains all go through here, at the balance's rate.
const HB = x => x * TUNING.habit;
// A new arrival's temptation, cooling over their first fortnight (referred guests come in hot).
const settle = (S, g) => { const T = g.intake ? TUNING.settle.intake : TUNING.settle; return 1 + (T[g.stream] || 0) * Math.exp(-(S.day - (g.arrived || 1)) / T.tau); };
const R = CLOCK.rate;                          // game seconds per real second
const WALK = 1.3 / R, PLAYER_WALK = 3.2 / R;   // metres per game second

// Per game minute, how readily each breach starts for a guest with no habit, average drive and no fear of being caught.
const BASE = { idling: 0.012, skipping: 0.002, kitchen: 0.0025, bounds: 0.0018, noise: 0.004 };
// A multiplier on every temptation, for trying the balance (tools/simulate.js --tempt=2).
let TEMPT = 1; const setTempt = k => { TEMPT = k; };
// Cheek, per game minute near you: scaled by defiance and a lack of manners.
const CHEEK = 0.05;
const GLOAT = 0.25;
// The chance something got away with turns up by the next morning.
const EVIDENCE = { kitchen: 0.5, bounds: 0.35, skipping: 0.6, noise: 0.5, idling: 0 };   // chance an onlooker who could gloat does, at a correction they watch

// ── Creation ──
function create(o = {}) {
  const seed = o.seed == null ? 1 : o.seed, rng = Engine.Rng.create(seed);
  const S = { seed, grow: o.grow !== false, size: o.guests || INTAKE.start, rng: rng.state, t: o.dayZero ? 6 * 24 * H + 18 * H + 30 * M : CLOCK.dayStart, day: o.dayZero ? 0 : 1, nextId: 0, log: [], days: [], cur: null, standing: [], left: [], movedOn: [], completed: [], chatter: [], verdict: null,
    guests: [], player: { x: 26, y: 20, room: 'hall', path: [], busy: null, sightAt: 0, asleep: false },
    queues: { warden: [] }, ledger: [], deferred: [], phone: [], mess: {}, inspect: {}, phase: null, intake: 0, book: [], appts: [], rota: [], rotaNext: 0, reported: true,
    steward: { on: false, who: 'A', x: House.STEWARD_BED.x, y: House.STEWARD_BED.y, room: 'stewardRoom', path: [], plan: [], task: null, answer: null, doing: 'asleep (off duty by day)' },
    cook: { on: false, who: 'cook', away: false, x: House.COOK_SPOT.x, y: House.COOK_SPOT.y, room: 'cookRoom', path: [], plan: [], task: null, doing: 'asleep' },
    deputy: { on: false, busy: null, x: House.IRON_GATE.x + 1.2, y: House.IRON_GATE.y, room: 'sideyard', path: [], goal: null, nextMove: 0 }, offMode: o.offMode || 'skip' };
  S.player.who = 'warden';
  const r = rngOf(S);
  for (const g of Guests.house(r, o.guests || INTAKE.start, INTAKE.minEach, INTAKE.referred)) S.guests.push(wrap(S, g, r));
  // Day zero (o.dayZero): Sunday evening, the first of them at the door; their intakes at the Reckoning, and the house proper from Monday.
  // Otherwise straight into Monday morning, intakes long done.
  for (const g of S.guests) if (o.dayZero) newcomer(S, g, r); else { firstTerm(S, g, r); g.welcome = { done: true, band: 0, day: 0 }; }
  // (day zero starts at the Reckoning: they came this afternoon, have had supper, and sit on the bench outside your study, in the order
  // they'll be seen)
  if (o.dayZero) {
    Object.assign(S.player, House.SUITE, { path: [] });
    S.guests.forEach((g, i) => {
      const p = House.BENCH[Math.min(i, House.BENCH.length - 1)];
      Object.assign(g, { x: p.x, y: p.y, room: 'stairs', path: [], goal: null, state: 'waiting', wait: { queue: 'warden', since: S.t, arrivedAt: S.t + i, order: S.t + i, appt: false, kind: 'intake' } });
      S.queues.warden.push(g.id);
    });
    seat(S); for (const g of S.guests) { g.path = []; Object.assign(g, { x: g.goal.x, y: g.goal.y }); }
    log(S, 'arrived', `Sunday evening: the first ${S.guests.length} came this afternoon and have had supper. They're on the bench outside your study, waiting for their intakes.`);
  }
  S.rng = r.state;
  S.cur = newDay(S);
  postRota(S);
  return S;
}
const rngOf = S => { const r = Engine.Rng.create(1); r.state = S.rng; return r; };
// A bed of their own: in the dorm with more beds free.
function bedFor(S, r) {
  const taken = new Set(S.guests.filter(o => o.present).map(o => o.bed)), free = House.USES.filter(u => u.use === 'bed' && !taken.has(u.id));
  const n = room => free.filter(u => u.room === room).length, dorm = n('dormA') === n('dormB') ? r.pick(['dormA', 'dormB']) : n('dormA') > n('dormB') ? 'dormA' : 'dormB';
  return r.pick(free.filter(u => u.room === dorm));
}
function wrap(S, g, r) {
  const bed = bedFor(S, r), home = bed.room;
  return Object.assign(g, { home, bed: bed.id, use: bed.id, sanction: null, team: null, duty: 'kitchen', x: 0, y: 0, room: null, path: [], state: 'routine', goal: null,
    breach: null, owed: [], report: null, wait: null, risk: 0.5, certainty: 0.5, sawYouAt: -1e9, sawYou: null, defiantUntil: -1, defiantFade: -1,
    today: {}, present: true, arrived: S.day, unseen: [], away: null, due: null, track: null, log: [] }, { x: bed.x, y: bed.y, room: home });
}
function newDay(S) {
  return { day: S.day, dow: dowOf(S), deputy: 0, cookSent: 0, hearings: 0, decided: {}, breaches: { minor: 0, moderate: 0, serious: 0 }, caught: 0, here: 0, sentWarden: 0,
    writeUps: 0, sanctions: 0, sanctionsDone: 0, dodged: 0, appointments: 0, aftercare: 0, reported: 0, noReport: 0, slipped: 0, pings: 0, pingsAnswered: 0, nightCaught: 0, checked: 0, wardenServedDay: 0, deferredAt18: 0, reckoningQueue: 0, reckoningServed: 0,
    undisciplined: 0, waits: [], reds: 0, words: 0, fair: 0, under: 0, over: 0, praise: 0, confessions: 0, evidence: 0,
    sentBack: 0, defied: 0, tells: 0, balked: 0, inspected: 0, foundOut: 0, liesCaught: 0, liesBelieved: 0, excused: 0, doubted: 0,
    breachW: { minor: 0, moderate: 0, serious: 0 }, talks: 0, intakes: 0, inductions: {}, reviews: 0, extended: 0, completed: 0, completedWell: 0, asked: 0, granted: 0, overheard: 0, approaches: 0 };
}
const log = (S, kind, text, x) => { S.log.push(Object.assign({ t: S.t, day: S.day, kind, text }, x || {})); if (S.log.length > 2000) S.log.splice(0, 500); };
const byId = (S, id) => S.guests.find(g => g.id === id);
const tod = S => S.t % (24 * H);
// The house day runs from 07:00 to 07:00 (S.day turns at 07:00): its weekday sets its timetable and turning points. The calendar day sets
// who's on duty (day 1 is a Monday, from 00:00).
const htod = S => tod(S) < 7 * H ? tod(S) + 24 * H : tod(S);
const dowOf = S => ((S.day - 1) % 7 + 7) % 7, calDow = S => Math.floor(S.t / (24 * H)) % 7;
const planOf = S => dayPlan(dowOf(S)), turnsOf = S => turnsFor(dowOf(S));
function block(S) { const t = htod(S), D = planOf(S); return D.find(b => t >= b.from && t < b.to) || D[D.length - 1]; }
// Who's in charge now: you, the Deputy Warden, or neither (the staff hold the house: early on a day off).
const within = (S, spans) => spans.some(w => w.dows.includes(calDow(S)) && tod(S) >= w.from && tod(S) < w.to);
const wardenOn = S => within(S, STAFF.warden), deputyOn = S => within(S, STAFF.deputy);
const inCharge = S => wardenOn(S) ? 'warden' : deputyOn(S) ? 'deputy' : null;
const deputyLunch = S => deputyOn(S) && tod(S) >= STAFF.deputyLunch[0] && tod(S) < STAFF.deputyLunch[1];
// The appointment slots today: the weekday's, or Sunday's after the handover.
const slotsFor = S => dowOf(S) === 6 ? SUNDAY_SLOTS : SLOTS;
const hhmm = s => { s = ((s % (24 * H)) + 24 * H) % (24 * H); return String(Math.floor(s / H)).padStart(2, '0') + ':' + String(Math.floor(s % H / M)).padStart(2, '0'); };
const clock = S => `${WEEK[calDow(S)]} (day ${S.day}), ${hhmm(S.t)}`;

// ── Where a guest should be, and what they're using there (a seat at the long table, their bed, a place at the workbench) ──
const takenBy = (o, id) => o.use === id || (o.next && o.next.pt && o.next.pt.id === id) || (o.pending && o.pending.id === id) || (o.goal && o.goal.id === id);
function useFor(S, g, room, kind, r, chore) {
  let us = House.usesIn(room, kind).filter(u => !S.guests.some(o => o !== g && o.present && takenBy(o, u.id)));
  if (chore) { const mine = us.filter(u => u.chore === chore); us = mine.length ? mine : us.filter(u => !u.chore); }
  return us.length ? Object.assign({}, r.pick(us)) : House.spot(room, r);
}
const bedOf = g => Object.assign({}, House.useById[g.bed]);
function placeFor(S, g, b, r) {
  if (b.kind === 'muster') { const i = S.guests.filter(x => x.present).indexOf(g); const h = House.room('hall'); return { x: h.x + 1.5 + (i % 6) * 1.0, y: h.y + 4 + Math.floor(i / 6) * 2.0, room: 'hall' }; }
  if (b.kind === 'meal') return useFor(S, g, 'refectory', 'meal', r);
  if (b.kind === 'work') { g.duty = dutyRoom(S, g, b); return useFor(S, g, g.duty, 'work', r); }
  if (b.kind === 'wake') return g.rotaToday ? useFor(S, g, 'kitchen', 'work', r) : r.chance(0.5) ? House.spot(House.BATH_OF[g.home], r) : bedOf(g);
  if (b.kind === 'free') {
    const k = r.pick(['library', 'yard', 'garden', 'orchard', 'hall', 'bed', 'bed']);
    return k === 'bed' ? bedOf(g) : k === 'library' ? useFor(S, g, 'library', r.pick(['rest', 'desk']), r) : k === 'yard' ? useFor(S, g, 'yard', 'rest', r) : House.spot(k, r);
  }
  if (b.kind === 'quiet') return r.chance(0.4) ? useFor(S, g, 'library', r.pick(['rest', 'desk']), r) : bedOf(g);
  return bedOf(g);
}
// The week's duty rota: each Monday everyone moves on a team (TEAM_ORDER, shifted by the week); a newcomer takes the first team short.
function postRota(S) {
  const gs = S.guests.filter(g => g.present).sort((a, z) => a.id < z.id ? -1 : 1), n = gs.length, wk = Math.floor((S.day - 1) / 7);
  const slots = TEAM_ORDER.slice(0, Math.max(n, 1));
  gs.forEach((g, i) => { g.team = slots[(i + wk) % slots.length]; });
  log(S, 'rota', `The duty rota for the week, on the hall board: ${Object.keys(TEAMS).map(k => `${TEAMS[k].label}: ${gs.filter(g => g.team === k).map(g => g.name).join(', ') || '—'}`).join('; ')}.`);
}
function joinRota(S, g) {
  const count = k => S.guests.filter(o => o.present && o !== g && o.team === k).length;
  const want = TEAM_ORDER.map((k, i) => [k, TEAM_ORDER.slice(0, i + 1).filter(x => x === k).length]).find(([k, need]) => count(k) < need);
  g.team = want ? want[0] : 'grounds';
}
// Where their team works this block: its rooms in turn, by the block and who they are on it. Sunday's light duty: the kitchen team clears
// brunch, everyone else sees to their own dorm.
function dutyRoom(S, g, b) {
  if (!g.team) joinRota(S, g);
  if (dowOf(S) === 6) return g.team === 'kitchen' ? 'kitchen' : g.home;
  const T = TEAMS[g.team], mates = S.guests.filter(o => o.present && o.team === g.team).sort((a, z) => a.id < z.id ? -1 : 1);
  const k = planOf(S).filter(x => x.kind === 'work').indexOf(b) + 2 * S.day + Math.max(0, mates.indexOf(g));
  return T.rooms[((k % T.rooms.length) + T.rooms.length) % T.rooms.length];
}
function walkTo(g, pt) { g.path = House.route(g, pt); g.goal = pt; g.use = pt.id || null; }
function playerPose(S) {
  const P = S.player; if (P.path.length) return { pose: 'walk' };
  if (P.asleep) return { pose: 'lie' };
  if (P.goal && P.goal.pose && Math.hypot(P.x - P.goal.x, P.y - P.goal.y) < 0.1) return { pose: P.goal.pose, facing: P.goal.facing, arms: P.busy && P.busy.holding && !P.busy.thanks ? P.goal.arms : undefined };
  if (!P.path.length && P.room === 'study' && Math.hypot(P.x - House.SUITE.x, P.y - House.SUITE.y) < 0.1) return { pose: 'sit', facing: House.SUITE.facing };   // (at your desk)
  return { pose: 'stand' };
}
// How they're standing (or sitting, lying, kneeling): what they're using, once they're there.
function poseOf(g) {
  if (g.path.length) return { pose: 'walk' };
  // (at the place it's to happen, away from your study: standing in front of you, facing you, to talk it over; the scene does the rest)
  if (g.state === 'correcting' && g.goal && g.goal.room && !g.goal.study) return { pose: g.goal.pose === 'profile' ? 'profile' : 'stand', facing: g.goal.facing || 'back' };
  if (g.state === 'waiting' && g.seat < House.BENCH.length) return { pose: 'sit', facing: 'left' };
  if (g.tell) return { pose: 'stand', facing: 'front', look: true };   // (looking about them, before they slip off)
  if (working(g)) return { pose: g.goal.pose, facing: g.goal.facing, arms: g.goal.pose === 'sit' ? undefined : g.goal.act, work: true };
  if (idleAt(g)) return g.goal.pose === 'sit' ? { pose: 'sit', facing: g.goal.facing } : g.goal.pose === 'floor' ? { pose: 'floor', facing: 'front', idle: true } : { pose: 'stand', facing: 'front', arms: 'fold', idle: true };
  if (g.goal && g.goal.pose && Math.hypot(g.x - g.goal.x, g.y - g.goal.y) < 0.1) return { pose: g.goal.pose, facing: g.goal.facing, arms: g.goal.arms };
  return { pose: 'stand' };
}
// At a place of work (their duty, the breakfast rota, a punishment's extra chores) and at it, or there and idling.
const atWork = g => (g.state === 'routine' || g.state === 'sanction') && g.goal && g.goal.use === 'work' && !g.path.length && !g.pending && Math.hypot(g.x - g.goal.x, g.y - g.goal.y) < 0.1;
const idleAt = g => atWork(g) && g.breach && g.breach.key === 'idling';
const working = g => atWork(g) && !idleAt(g);
function moveAlong(e, speed, dt) {
  if (e.hailed) return;   // (stopped for you: A.hail)
  let left = speed * dt;
  while (left > 0 && e.path.length) {
    const p = e.path[0];
    if (p.stair) { e.x = p.x; e.y = p.y; e.room = p.room; e.path.shift(); left -= House.STAIRS; continue; }
    const d = Math.hypot(p.x - e.x, p.y - e.y);
    if (d <= left) { e.x = p.x; e.y = p.y; e.room = p.room; e.path.shift(); left -= d; }
    else { e.x += (p.x - e.x) / d * left; e.y += (p.y - e.y) / d * left; e.room = House.at(e.x, e.y) || e.room; left = 0; }
  }
}
const arrived = e => !e.path.length;
// Game seconds to walk to the bench from where they are.
const walkSecs = g => House.dist(g, House.route(g, House.BENCH_SPOT)) / WALK;

// ── Fear: how likely a guest thinks they are to be caught, here and now. ──
function riskFor(S, g) {
  const P = S.player;
  if (P.asleep) {
    const St = S.steward;
    if (St.on && House.sees(g, St)) return 0.93;
    const near = St.on && House.room(St.room).floor === House.room(g.room).floor;
    return c01((near ? NIGHT.nearFear : NIGHT.fear) * (0.6 + 0.8 * g.certainty));
  }
  if (House.sees(g, P) && P.who !== 'away') return TRAITS[g.trait].sneaky ? 0.99 : 0.93;
  if (S.deputy.on && House.sees(g, S.deputy)) return 0.93;
  const K = S.cook; if (K.on && !K.away && House.sees(g, K)) return 0.85;
  const since = (S.t - g.sawYouAt) / M;               // game minutes since they last saw you
  const near = g.sawYou && House.rooms(g.room, g.sawYou.room);
  const hops = near ? near.length - 1 : 4;
  const recent = since < 5 ? 0.75 : since < 15 ? 0.45 : 0.2;
  return c01(g.certainty * (recent * (hops <= 1 ? 1 : hops === 2 ? 0.6 : 0.3)) + 0.05);
}
// What tempts them now (per game minute), without fear: { key: rate }.
function urges(S, g, b) {
  const T = TRAITS[g.trait].tempt, d = 0.6 + g.stats.defiance + 0.5 * g.stats.fatigue, out = {};
  const u = k => TEMPT * settle(S, g) * BASE[k] * (T[k] || 1) * d * Math.pow(1 - g.habits[BREACHES[k].rule], 1.5);
  if (b.kind === 'work' && g.room === g.duty && arrived(g)) { out.idling = u('idling'); out.skipping = u('skipping'); }
  if (b.kind === 'free') { out.kitchen = u('kitchen'); out.bounds = u('bounds'); }
  if (out.kitchen && watched(S, S.cook, g)) out.kitchen *= 0.5;   // (the cook's been asked to keep an eye on them, and they know it)
  if (b.kind === 'quiet') { out.kitchen = 0.6 * u('kitchen'); out.bounds = 0.3 * u('bounds'); }
  if (b.kind === 'night') { out.noise = u('noise'); out.kitchen = 0.4 * u('kitchen'); }
  return out;
}

// ── Breaches ──
function commit(S, g, key, r, x) {
  const B = BREACHES[key];
  g.today[key] = (g.today[key] || 0) + 1;
  S.cur.breaches[B.tier]++; S.cur.breachW[B.tier] += S.day - (g.arrived || 1) < 7 ? 0.5 : 1;
  const extra = (g.today[key] > 1 ? AGGRAVATE.repeat : 0) + (x && x.led ? AGGRAVATE.led : 0) + (x && x.defied ? AGGRAVATE.defied : 0);
  const band = Math.min(4, B.band + Math.min(2, extra));
  g.committed = (g.committed || 0) + 1;
  const br = { key, band, t: S.t, until: S.t + B.mins * M, seen: false };
  if (B.mins > 0 || B.marker) g.breach = br;
  log(S, 'breach', `${g.name}: ${B.label.toLowerCase()}`, { id: g.id, key, band });
  return br;
}
function startBreach(S, g, key, r) {
  const br = commit(S, g, key, r);
  const B = BREACHES[key];
  if (B.where === 'kitchen') walkTo(g, House.spot('kitchen', r));
  else if (B.where === 'out') walkTo(g, House.spot('woods', r));
  else if (B.where === 'hide') walkTo(g, House.spot(r.pick(House.HIDES.filter(h => h !== g.duty)), r));
  if (B.block) br.until = Math.max(br.until, blockEnd(S, block(S)));   // absent for the rest of the block
  // A ringleader brings a friend along (the friend's own breach, led).
  if (TRAITS[g.trait].leads && (key === 'kitchen' || key === 'bounds' || key === 'skipping') && r.chance(0.45)) {
    const f = g.friends.map(id => byId(S, id)).find(f => f && f.present && f.state === 'routine' && !f.breach);
    if (f) { const fb = commit(S, f, key, r, { led: true }); fb.with = g.id; walkTo(f, Object.assign({}, g.goal)); f.ledBy = g.id; }
  }
  if (!B.visible) { br.hidden = true; g.breach = null; }
  return br;
}
const inBreach = g => g.breach && g.breach.until >= 0;
// Something to answer for: on their list until it's answered (or undone at lights out).
function owe(S, g, br, how) {
  if (g.owed.find(o => o.t === br.t && o.key === br.key)) return;
  g.owed.push({ key: br.key, band: br.band, t: br.t, how });
  if (how !== 'act') S.cur.evidence++;
}

// ── Markers (docs/design.md §9) ──
function markers(S, g) {
  const out = [], b = block(S);
  if (S.t < g.defiantUntil) out.push('defiant');
  if (g.breach && !g.breach.hidden) out.push(BREACHES[g.breach.key].marker);
  if (g.report && g.state === 'reporting') out.push(S.t > g.report.deadline ? 'overdue' : 'reporting');
  if (g.wait && g.state === 'waiting') out.push('wait:' + waitBand(S, g));
  if (g.owed.length && g.state !== 'waiting' && g.state !== 'reporting') out.push('owed');
  if (g.away && g.away.pinged) out.push('away');
  const sum = Object.values(urges(S, g, b)).reduce((a, x) => a + x, 0);
  if (!out.length) out.push(g.stats.guilt > 0.75 && g.owed.length ? 'contrite' : sum > 0.012 ? 'mischievous' : sum > 0.005 ? 'restless' : 'calm');
  return out.filter(Boolean);
}
// Patience: 1.75 × the median wait × temper, the median wait growing with the house (WAIT.perGuest a guest past WAIT.at).
const medianWait = S => WAIT.W + WAIT.perGuest * ((S ? S.guests.filter(g => g.present).length : WAIT.at) - WAIT.at);
const patience = (g, S) => WAIT.K * medianWait(S) * g.temper;
function waitBand(S, g) { const f = (S.t - g.wait.since) / patience(g, S); return f < WAIT.green ? 'green' : f < 1 ? 'amber' : 'red'; }

// A daytime answer in your study: worth more the sooner after the breach (fresh within the hour, stale by eight hours on).
function dayAnswer(waited) { const D = TUNING.answer.day, f = Math.max(0, Math.min(1, (waited - D.from) / (D.to - D.from))); return D.fresh + (D.stale - D.fresh) * f; }
// ── Judging an answer (Birchwood's match: well matched, under, over) ──
function judge(S, g, o, reached, x = {}) {
  const need = o.band, d = reached - need, hab = g.habits, rule = BREACHES[o.key].rule;
  let q = d === 0 ? 'fair' : d < 0 ? 'under' : 'over';
  if (x.word) q = 'word';
  const recv = x.wait === 'amber' ? 1.3 : x.wait === 'red' ? 0.6 : 1;
  const now = x.sanction ? TUNING.answer.sanction : x.immediate ? (o.how === 'act' && S.t - o.t <= SEEN_START ? TUNING.answer.immediate : dayAnswer(S.t - o.t)) : x.evening ? TUNING.answer.evening : dayAnswer(S.t - o.t);
  if (q === 'fair') { hab[rule] = c01(hab[rule] + HB(0.07) * recv * now); g.stats.defiance = c01(g.stats.defiance - 0.04 * recv); g.stats.trust = c01(g.stats.trust + 0.03 * (1 - g.stats.trust)); g.stats.resentment = c01(g.stats.resentment - 0.02); S.cur.fair++; }
  else if (q === 'under') { hab[rule] = c01(hab[rule] + HB(0.02) * recv * now); g.stats.defiance = c01(g.stats.defiance + 0.02); g.certainty = c01(g.certainty - 0.04); S.cur.under++; }
  else if (q === 'over') { hab[rule] = c01(hab[rule] + HB(0.03) * now); g.stats.resentment = c01(g.stats.resentment + 0.06 * Math.abs(d)); g.stats.trust = c01(g.stats.trust - 0.04 * Math.abs(d)); S.cur.over++; }
  else { g.stats.trust = c01(g.stats.trust - 0.01); S.cur.words++; log(S, 'word', `${g.name} said their word. It stopped at once; it's never held against them.`, { id: g.id }); }
  if (x.wait === 'red') g.stats.resentment = c01(g.stats.resentment + 0.03);
  g.stats.guilt = c01(g.stats.guilt * 0.5);
  g.certainty = c01(g.certainty + 0.06);
  // Friends who hear of it: fairness gets round.
  for (const f of g.friends.map(id => byId(S, id)).filter(Boolean)) {
    if (q === 'over') f.stats.resentment = c01(f.stats.resentment + 0.015);
    if (q === 'fair') f.certainty = c01(f.certainty + 0.02);
  }
  return q;
}
// Which of what they owe is answered now: the worst (one answer covers the rest at the worst's band, each judged).
function caseOf(g) { if (!g.owed.length) return null; const worst = g.owed.reduce((a, o) => o.band > a.band ? o : a); return { band: Math.min(4, worst.band + (g.owed.length > 2 ? 1 : 0)), key: worst.key, all: g.owed.slice() }; }

// ── The commands (what you can do) ──
function api(S) {
  const r = () => rngOf(S), save = rr => { S.rng = rr.state; };
  const P = S.player;
  const A = {
    // To bed, off the clock, at your bed: the day's over (and the morning's alarm at 06:00, on a working day).
    sleep() {
      if (P.busy || P.asleep || P.who !== 'warden' || !S.offClock || P.room !== House.BED.room) return false;
      P.path = []; P.goal = null; Object.assign(P, House.BED); P.asleep = true; return true;
    },
    // Stop someone where they are, for you to come over (a guest by id, or 'cook' or 'steward'), till you let them go (on false) or three
    // minutes pass. They wait; whatever they were doing carries on after.
    hail(who, on = true) {
      const e = who === 'cook' ? S.cook : who === 'steward' ? S.steward : byId(S, who); if (!e) return false;
      if (!on) { e.hailed = false; return true; }
      if (P.busy || P.asleep || P.who !== 'warden') return false;
      e.hailed = true; e.hailUntil = S.t + 3 * M; return true;
    },
    goTo(pt) { if (P.busy || P.asleep) return false; P.path = House.route(P, pt); P.goal = pt; return true; },
    // A correction where you are: witnessed, if their Accord allows it; else walked to your suite. live: the controller plays it and calls finish().
    // place: 'otk' (the room's chair, bench or bed's edge: the default), 'over' (its table or desk, if it has one) or 'study' (your study, in
    // private). Their Accord may rule out being seen: then it's your study whatever you chose. You both walk there; then it begins.
    here(id, o = {}) {
      const g = byId(S, id); if (!g || P.busy || P.asleep || !g.present) return false;
      const rr = r(); const c = caseOf(g); if (!c) return false;
      if (o.harder) c.band = Math.min(4, c.band + 1);   // (harder than it needs: the harsh way)
      const witnessed = g.accord.witnessed && o.place !== 'study', st = witnessed ? House.stationFor(g.room) : House.STATIONS.study;
      const place = o.place === 'over' && st.over ? 'over' : 'otk';
      if (st === House.STATIONS.study) stage(S, g, place); else toStation(S, g, st, place);
      begin(S, g, c, 'warden', { immediate: true, witnessed, live: o.live, walk: true, station: st.room, place }, rr);
      S.cur.here++; save(rr); return true;
    },
    // Go and wait: to your bench at once. (Between 18:00 and 19:00 that's dinner first, so it's see me tonight.)
    report(id) {
      const g = byId(S, id); if (!g || P.busy || P.asleep || !g.present || !g.owed.length || g.state === 'waiting' || g.state === 'reporting') return false;
      { const T = turnsOf(S); if (tod(S) >= T.defer && tod(S) < T.bench) return A.writeUp(id); }
      if (benchCount(S) >= House.BENCH.length) return false;                 // (the bench is full: six at most)
      const rr = r(), to = 'warden';
      const go = c01(0.55 + 0.4 * g.stats.trust - 0.45 * g.stats.defiance + 0.3 * g.certainty - 0.3 * g.stats.resentment);
      g.report = { to, sentAt: S.t, deadline: S.t + 8 * M + walkSecs(g), goes: rr.chance(Math.max(0.15, go)) };
      g.state = 'reporting'; g.breach = null;
      if (g.report.goes) walkTo(g, House.BENCH_SPOT); else resume(S, g, rr);
      S.cur.sentWarden++;
      log(S, 'report', `${g.name} sent to report to you.`, { id });
      save(rr); return true;
    },
    // See me tonight: to the bench at 19:00, whenever they were told, after an hour's dinner, to wait for the Reckoning. (From 19:00 on, tonight is now.)
    writeUp(id) {
      const g = byId(S, id); if (!g || !g.owed.length || P.asleep || g.state === 'waiting' || g.state === 'reporting') return false;
      if (tod(S) >= turnsOf(S).bench) return A.report(id);
      if (S.ledger.includes(id) || tonight(S) >= House.BENCH.length) return false;   // (six at the Reckoning, at most)
      S.appts = S.appts.filter(a => a.id !== id);
      S.ledger.push(id);
      g.breach = null; S.cur.writeUps++; log(S, 'ledger', `${g.name}: see me tonight (the bench at 19:00).`, { id });
      const rr = r(); resume(S, g, rr); save(rr); return true;
    },
    // The bracelet's log, in the app (any time, from anywhere): what they did that it recorded is now owed, and can't be lied about.
    check(id) {
      const g = byId(S, id); if (!g || !g.present || P.asleep) return 0;
      let n = 0;
      for (const br of g.log) if (!br.seen) { br.seen = true; owe(S, g, br, 'bracelet'); g.unseen = g.unseen.filter(x => x !== br); n++; }
      g.log = []; if (n) { S.cur.checked += n; log(S, 'check', `${g.name}'s bracelet log: ${n} to answer for.`, { id }); }
      return n;
    },
    // See me at a time today (one of SLOTS, or any time before 17:45): to the bench then. From 19:00, tonight.
    appoint(id, at) {
      const g = byId(S, id); if (!g || !g.present || P.asleep || !g.owed.length || g.state === 'waiting' || g.state === 'reporting') return false;
      if (at >= turnsOf(S).bench) return A.writeUp(id);
      const t = S.t - tod(S) + at; if (at > turnsOf(S).appointBy || t < S.t + 5 * M) return false;
      if (S.appts.filter(a => Math.abs(a.at - t) < 15 * M).length >= PER_SLOT) return false;   // (three to a slot)
      S.appts = S.appts.filter(a => a.id !== id).concat([{ id, at: t }]); S.ledger = S.ledger.filter(x => x !== id);
      S.cur.appointments++; log(S, 'appoint', `${g.name}: see me at ${hhmm(t)}${inCharge(S) === 'deputy' || (!wardenOn(S) && deputyOn(Object.assign({}, S, { t }))) ? ' (the Deputy)' : ''}.`, { id }); return true;
    },
    // Another consequence than a spanking (SANCTIONS): a firm word, corner time in the hall, lines or extra chores in their free time, early
    // to bed. What they owe goes to it; it's judged when it's done (fair if it fits what they owe; anything past its largest is let off lightly).
    // o.now: at once, whatever its usual time (corner time or lines, decided across your desk: they go and do it).
    sanction(id, kind, o = {}) {
      const g = byId(S, id), Sx = SANCTIONS[kind]; if (!g || !Sx || !g.present || P.asleep || !g.owed.length || g.state !== 'routine' || g.sanction) return false;
      if ((Sx.when === 'now' || o.now) && (P.busy || Math.hypot(g.x - P.x, g.y - P.y) > 6)) return false;
      if (kind === 'early' && tod(S) >= 20 * H + 30 * M) return false;
      const rr = r(), c = caseOf(g), i = clamp(c.band - Sx.covers[0], 0, Sx.covers.length - 1);
      const chore = kind === 'chore' ? rr.pick(CHORES.filter(x => x.hard === (c.band >= 2))) : null;
      const room = chore ? (chore.room === 'bath' ? House.BATH_OF[g.home] : chore.room) : Sx.room || g.home;
      const at = Sx.when === 'now' || o.now ? S.t : Sx.when === 'evening' ? S.t - tod(S) + 20 * H + 30 * M : nextFree(S);
      g.sanction = { kind, need: c.band, key: c.key, all: c.all, reached: Sx.covers[i], mins: Sx.mins[i], at, room, state: 'set', began: null, chore: chore ? chore.key : null };
      g.owed = []; S.appts = S.appts.filter(a => a.id !== id); S.ledger = S.ledger.filter(x => x !== id); g.breach = null;
      S.cur.sanctions++;
      log(S, 'sanction', `${g.name}: ${chore ? chore.label.toLowerCase() : Sx.label.toLowerCase()}${kind === 'lines' ? ` (${i ? 200 : 100})` : ''}${Sx.when === 'free' ? `, at ${hhmm(at)}` : ''}.`, { id });
      if (kind === 'word') { P.busy = { id, kind: 'word', start: S.t, until: S.t + 90 }; g.state = 'correcting'; }
      save(rr); return true;
    },
    // After a spanking (AFTER): any of corner time, a kind word, a firm word, held after (if their Accord allows it).
    after(id, kinds) {
      const g = byId(S, id), job = P.busy; if (!g || !job || job.kind !== 'after' || job.id !== id || job.chosen) return false;
      if (job.q === 'word') kinds = ['sorry'].concat(job.need === 'decline' ? [] : [job.need]);   // (after Red it's theirs to ask: job.need)
      kinds = (kinds || []).filter(k => AFTER[k] && (!AFTER[k].accord || g.accord[AFTER[k].accord]));
      aftercare(S, g, kinds); return true;
    },
    // Held, and they've let go: they thank you (played live, once that's said), and go.
    done(id) { const g = byId(S, id), job = P.busy; if (!g || !job || job.kind !== 'after' || job.id !== id || !job.thanks) return false; finishAfter(S, g, job, r()); return true; },
    praise(id) {
      const g = byId(S, id); if (!g || P.busy || P.asleep || !g.present || g.breach || Math.hypot(g.x - P.x, g.y - P.y) > 4) return false;
      if ((g.praisedAt || -1e9) > S.t - 60 * M) return false;
      g.praisedAt = S.t; g.stats.trust = c01(g.stats.trust + 0.02 * (1 - g.stats.trust));
      const b = block(S), rule = b.kind === 'work' ? 'diligent' : b.kind === 'muster' || b.kind === 'meal' ? 'punctual' : 'manners';
      g.habits[rule] = c01(g.habits[rule] + HB(0.015)); S.cur.praise++; return true;
    },
    // In your suite: see someone from your queue now. Not over dinner (18:00–20:00): you eat too, and the evening bench waits for the Reckoning.
    serve(id, o = {}) {
      { const T = turnsOf(S); if (tod(S) >= T.defer && tod(S) < T.reckoning) return false; }
      if (P.who === 'warden' && S.deputy.on) return false;   // (on your day off the bench is the Deputy's)
      const g = byId(S, id); if (!g || P.busy || P.asleep || g.state !== 'waiting' || g.wait.queue !== 'warden' || P.room !== 'study' && P.room !== 'stairs') return false;
      // (you to your chair; then they come in from the bench and sit across the desk from you: comeIn. An intake, a review or leaving is a
      // talk; anything they owe, a hearing, then what you decide)
      if (g.wait.kind) { const rr = r(), kind = g.wait.kind; dropFromQueue(S, g); seat(S); openTalk(S, g, kind, rr); toDesk(S, g); save(rr); return true; }
      const c = caseOf(g); if (!c) { dropFromQueue(S, g); return false; }
      const rr = r();
      hearing(S, g, rr); P.busy.live = o.live; save(rr); return true;
    },
    // After an appointment's conversation: what it's to be. 'spank', or one of SANCTIONS (a firm word, corner time, lines, extra chores,
    // early to bed).
    // place, for a spanking: 'otk' (your knee, in the chair they were sat in: the default) or 'over' (over your desk).
    decide(id, choice, place) { const g = byId(S, id); if (!g || !P.busy || (P.busy.kind !== 'decide' && P.busy.kind !== 'hearing') || P.busy.id !== id) return false; const rr = r(); const ok = decide(S, g, choice, rr, A, place); save(rr); return ok; },
    // At the hearing: 'accept' what they say, 'press' them on it (once), or check the bracelet's 'log' (for what it records).
    ask(id, how) { const g = byId(S, id), job = P.busy; if (!g || !job || (job.kind !== 'hearing' && job.kind !== 'decide') || job.id !== id || !job.account) return false; const rr = r(); const ok = answer(S, g, job, how, rr); save(rr); return ok; },
    finish(id, res) { const g = byId(S, id); if (g && P.busy && P.busy.id === id && !P.busy.kind) end(S, g, res); },
    word(id) { const g = byId(S, id); if (g) end(S, g, { word: true }); },
    // Talk to someone near you: a guest (by id), or the cook. Then say(k): one of the conversation's choices, or anything to end it once
    // it's done.
    talk(who) {
      if (P.busy || P.asleep || P.who !== 'warden') return false;
      const rr = r();
      if (who === 'steward') { const St = S.steward; if (!reportDue(S) || Math.hypot(St.x - P.x, St.y - P.y) > 3) return false; report(S, rr); save(rr); return true; }
      if (who === 'cook') { const K = S.cook; if (!K.on || K.away || Math.hypot(K.x - P.x, K.y - P.y) > 3) return false; openTalk(S, 'cook', 'cook', rr); save(rr); return true; }
      const g = byId(S, who); if (!g || !g.present || g.state !== 'routine' || g.breach || g.talking || g.sanction || Math.hypot(g.x - P.x, g.y - P.y) > 2.5) return false;
      openTalk(S, g, g.approach ? g.approach.topic : 'chat', rr, g.approach ? g.approach.data : null); save(rr); return true;
    },
    say(k) { const rr = r(); const ok = sayTo(S, k, rr); save(rr); return ok; },
    // Before a correction you're about to give (played live): explain it, ask them why, or say nothing. Once.
    words(id, k) {
      const g = byId(S, id), job = P.busy; if (!g || !job || job.kind || job.id !== id || job.pre) return false;
      job.pre = k; const t = Talk.tier(g);
      if (k === 'explain') { g.certainty = c01(g.certainty + 0.02); if (t !== 'defiant') g.stats.trust = c01(g.stats.trust + 0.01); }
      if (k === 'ask') { g.stats.guilt = c01(g.stats.guilt + 0.03); if (t === 'defiant') g.stats.resentment = c01(g.stats.resentment + 0.01); else g.stats.trust = c01(g.stats.trust + 0.01); }
      return true;
    },
  };
  return A;
}
function cheek(S, g, r, key = 'cheek') {
  g.defiantUntil = S.t + MARKER.markerSecs * R; g.defiantFade = g.defiantUntil + MARKER.lateSecs * R;
  const br = commit(S, g, key, r); br.until = g.defiantUntil; g.breach = br; br.seen = true; owe(S, g, br, 'act');
}
// You both to the room's place for a spanking: you to the chair (or bench, or bed's edge), they to beside it.
// Over the table, you stand by it and they're beside it. A reluctant guest drags their feet (g.slow): the defiant and resentful, the most.
function toStation(S, g, st, place) {
  const at = place === 'over' && st.over ? st.over : st.otk;
  const P = S.player, w = Object.assign({ room: st.room }, at.w), gp = Object.assign({ room: st.room, pose: 'stand', facing: 'back' }, at.g);
  P.path = House.route(P, w); P.goal = w; g.path = House.route(g, gp); g.goal = gp; g.use = null;
  g.slow = clamp(1.1 - 0.6 * c01(g.stats.defiance + 0.5 * g.stats.resentment), 0.55, 1);
}
// Who's on the bench, or on their way to it; who's on tonight's list (six at most, either way).
const benchCount = S => S.guests.filter(g => g.present && (g.state === 'waiting' || (g.state === 'reporting' && g.report && g.report.goes))).length;
// Whether a case (caseOf: what they owe, as it stood when it was taken up) covers an owed item: matched by what it is, not by identity, so
// a correction saved and loaded midway still clears what it answered.
const sameOwed = (a, b) => a.key === b.key && a.t === b.t && a.how === b.how;
const inCase = (c, o) => c.all.some(x => sameOwed(x, o));
// A saved house, loaded: the state is plain JSON, which keeps no shared objects, and a breach's record is held in several places at once
// (the breach itself, the unseen, the bracelet's log, the Steward's book), marked seen in one and taken out of the others by identity. Tie
// them back together; and a correction under way back to what it answers. Goals are shared too, but never changed or compared by identity.
function revive(S) {
  // (a house saved before terms and talk: what it lacks, filled in)
  S.completed = S.completed || []; S.chatter = S.chatter || []; S.size = S.size || INTAKE.start; S.verdict = S.verdict || null;
  S.cur = Object.assign(newDay(S), S.cur);
  for (const g of S.guests) {
    if (!g.term) { const from = Math.max(0, (g.arrived || 1) - 1); g.term = { from: from - ((from % 7) + 7) % 7 + (from % 7 ? 7 : 0), weeks: 6 }; g.term.ends = g.term.from + 42; }
    if (!g.welcome) g.welcome = { done: true, band: 0, day: 0 };
  }
  for (const g of S.guests) {
    const m = new Map(), one = br => { if (!br) return br; const k = br.key + '|' + br.t; if (!m.has(k)) m.set(k, br); return m.get(k); };
    g.breach = one(g.breach); g.unseen = (g.unseen || []).map(one); g.log = (g.log || []).map(one);
    for (const b of S.book) if (b.id === g.id) b.br = one(b.br);
  }
  const B = S.player.busy, g = B && B.c && B.c.all && byId(S, B.id);
  if (g) B.c.all = B.c.all.map(o => g.owed.find(x => sameOwed(x, o)) || o);
  return S;
}
const tonight = S => new Set([...S.ledger, ...S.deferred]).size;
// Tonight's load, in time: each on the list (and, from the bench at 19:00, whoever's waiting for you), the hearing, the correction and getting
// up after, by the band they owe; against what's left of the Reckoning before lights out.
function tonightLoad(S) {
  const T = turnsOf(S), now = tod(S), ids = new Set([...S.ledger, ...S.deferred, ...(now >= T.bench ? S.queues.warden : [])]);
  let secs = 0; for (const id of ids) { const g = byId(S, id), c = g && caseOf(g); if (c) secs += HEARING[c.band] + CORRECTION[c.band] + AFTERCARE[c.band]; }
  return { secs, window: Math.max(0, T.lightsOut - Math.max(now, T.reckoning)), n: ids.size };
}
// The next free time: now, if it's free time ; else the next free time, today or tomorrow.
function nextFree(S) {
  const b = block(S); if (b.kind === 'free') return S.t;
  const day0 = S.t - tod(S) - (tod(S) < 7 * H ? 24 * H : 0), t = tod(S) < 7 * H ? tod(S) + 24 * H : tod(S);
  const f = planOf(S).find(x => x.kind === 'free' && x.from > t);
  return f ? day0 + f.from : day0 + 24 * H + dayPlan((dowOf(S) + 1) % 7).find(x => x.kind === 'free').from;
}
// A corner near where they are: after a spanking in your study, facing the stairwell's walls outside it (so the next can come in at once);
// after one elsewhere, the nearest open corner of that room; on its own, a corner of the hall.
function cornerFor(S, g, kind, r) {
  const free = us => us.filter(u => !S.guests.some(o => o !== g && o.present && takenBy(o, u.id)));
  if (kind === 'after') {
    const room = g.room === 'study' || g.room === 'stairs' ? null : g.room;
    if (!room) { const us = free(House.usesIn('stairs', 'after')); if (us.length) return Object.assign({}, us[0]); }
    const R0 = House.room(g.room), cs = [[R0.x + 0.55, R0.y + 0.5], [R0.x + R0.w - 0.55, R0.y + 0.5], [R0.x + 0.55, R0.y + R0.h - 0.5], [R0.x + R0.w - 0.55, R0.y + R0.h - 0.5]]
      .filter(([x, y]) => House.isOpen(x, y)).sort((a, z) => Math.hypot(a[0] - g.x, a[1] - g.y) - Math.hypot(z[0] - g.x, z[1] - g.y));
    if (cs.length) return { x: cs[0][0], y: cs[0][1], room: g.room, pose: 'stand', facing: 'back', arms: 'head', id: 'corner:' + g.room + cs[0].join(',') };
  }
  const us = free(House.usesIn('hall', 'corner'));
  return us.length ? Object.assign({}, r.pick(us)) : House.spot('hall', r);
}
// Aftercare, chosen: its effects now; the words and holding take your time (P.busy until), corner time doesn't.
function aftercare(S, g, kinds) {
  const job = S.player.busy; job.chosen = kinds;
  let mins = 0;
  for (const k of kinds) {
    const A = AFTER[k]; mins += k === 'corner' ? 0 : A.mins;
    if (A.trust) g.stats.trust = c01(g.stats.trust + A.trust * (A.trust > 0 ? 1 - g.stats.trust : 1));
    if (A.resentment) g.stats.resentment = c01(g.stats.resentment + A.resentment);
    if (A.defiance && k !== 'corner') g.stats.defiance = c01(g.stats.defiance + A.defiance);
    if (A.certainty) g.certainty = c01(g.certainty + A.certainty);
    if (A.guilt === 0) g.stats.guilt = 0;
  }
  if (!kinds.length) { g.stats.resentment = c01(g.stats.resentment + 0.02); g.stats.trust = c01(g.stats.trust - 0.01); }
  else S.cur.aftercare++;
  job.corner = kinds.includes('corner'); job.rest = kinds.includes('rest'); job.hold = kinds.includes('held');
  // (the words are said in the conversation; held, you get up and go to them, and hold them until they let go: studyStep)
  if (job.hold) {
    job.until = null; job.holdSecs = AFTER.held.mins * M * (g.stats.resentment < 0.3 ? 1.25 : 0.8);
    // (in your study, at the near side of the desk; anywhere else, a clear spot near where it happened)
    const st = job.station && job.station !== 'study' ? House.STATIONS[job.station] : null, at = st ? (job.place === 'over' && st.over ? st.over : st.otk) : null;
    job.holdG = at ? Object.assign({ room: st.room }, at.hg) : Object.assign({}, House.STUDY.holdG);
    const w = at ? Object.assign({ room: st.room }, at.hw) : Object.assign({}, House.STUDY.hold); S.player.path = House.route(S.player, w); S.player.goal = w;
    if (g.room === job.holdG.room) walkTo(g, Object.assign({}, job.holdG)); else job.holdSecs = 0;   // (they come to meet you)
  } else job.until = S.t;
  log(S, 'after', `${g.name}: ${kinds.length ? kinds.map(k => AFTER[k].label.toLowerCase()).join(', ') : 'no aftercare'}.`, { id: g.id });
}
// An appointment begins with a conversation (docs/design.md, See me at…): they stand at your desk, you go over what they did and hear
// them out. Talking it over, someone carrying something you didn't see may own up to it. Then you decide what it's to be (decide):
// a spanking is one choice among the other consequences.
function hearing(S, g, r) {
  const P = S.player, c = caseOf(g);
  if (g.wait) S.cur.waits.push((S.t - g.wait.since) / M);
  // (from the bench by day, not an appointment: how long they waited counts, as it would have for a spanking straight off it)
  const bench = !!g.wait && !g.wait.appt && tod(S) < turnsOf(S).reckoning, wait = bench ? waitBand(S, g) : null, waited = g.wait ? S.t - g.wait.since : 0;
  if (wait === 'red') S.cur.reds++;
  dropFromQueue(S, g); seat(S, r);
  g.state = 'correcting'; g.report = null; g.breach = null;
  toDesk(S, g);
  const walk = House.dist(P, P.path) / PLAYER_WALK + 20;
  P.busy = { id: g.id, kind: 'hearing', start: S.t, until: S.t + walk + HEARING[c.band] + 2 * M, account: account(S, g, r), bench, wait, waited };
  g.stats.trust = c01(g.stats.trust + 0.01 * (1 - g.stats.trust));   // (being heard)
  if (g.unseen.length && r.chance(0.25 + 0.5 * g.stats.guilt)) {
    for (const br of g.unseen) owe(S, g, br, 'confession');
    log(S, 'confession', `Talking it over, ${g.name} owns up to ${g.unseen.length === 1 ? 'something else' : g.unseen.length + ' other things'}.`, { id: g.id });
    g.unseen = []; S.cur.confessions++; g.stats.guilt = c01(g.stats.guilt - 0.2);
  }
  S.cur.hearings++;
  log(S, 'hearing', `${g.name} at your desk: what they did, and what they have to say for themselves (${BREACHES[c.key].label.toLowerCase()}, ${Engine.BANDS[c.band].label}).`, { id: g.id });
}
// The decision, after the conversation. Left to you three minutes without one, the house's usual (decideFor).
function decide(S, g, choice, r, A, place) {
  const P = S.player;
  if (P.busy && P.busy.account && (P.busy.account.state === 'open')) { answer(S, g, P.busy, 'accept', r); if (!P.busy) return true; }   // (not questioned: taken as said)
  const job = P.busy || {}, c = caseOf(g), live = job.live; P.busy = null;
  if (!c) { resume(S, g, r); return true; }
  S.cur.decided[choice] = (S.cur.decided[choice] || 0) + 1;
  const evening = tod(S) >= turnsOf(S).reckoning, x = { live, walk: true, station: 'study', heard: true, appt: !job.bench, evening, wait: job.wait || undefined, waited: job.waited };
  if (choice === 'spank') {
    place = place === 'over' ? 'over' : 'otk';
    log(S, 'decide', `${g.name}: a spanking${place === 'over' ? ', over the desk' : ''}.`, { id: g.id });
    stage(S, g, place); x.place = place;
    begin(S, g, c, 'warden', x, r);
    return true;
  }
  g.state = 'routine'; g.goal = null; g.path = [];
  // (corner time and lines: now, and they go to it; extra chores and early to bed: later, and they go back to their day)
  if (!SANCTIONS[choice] || !(A || api(S)).sanction(g.id, choice, { now: choice === 'corner' || choice === 'lines' })) {
    log(S, 'decide', `${g.name}: a spanking (nothing else would do).`, { id: g.id }); g.state = 'correcting'; stage(S, g, 'otk'); x.place = 'otk'; begin(S, g, c, 'warden', x, r); return true;
  }
  if (choice === 'word' && S.human && P.busy && P.busy.kind === 'word') P.busy.until = S.t;   // (played, the words were the conversation)
  if (choice !== 'word') freshDue(S, g);
  return true;
}
// You to your chair behind the desk, and they come in once you're sat (comeIn): from the bench, no walk to the door, straight in through it.
function toDesk(S, g) {
  const P = S.player, w = Object.assign({}, House.SUITE); P.path = P.room === 'study' && Math.hypot(P.x - w.x, P.y - w.y) < 0.05 ? [] : House.route(P, w); P.goal = w;
  g.enter = true; g.path = []; g.goal = null; g.use = null;
}
function comeIn(S, g) {
  g.enter = false; Object.assign(g, { x: House.STUDY.door.x, y: House.STUDY.door.y, room: 'study' });
  walkTo(g, Object.assign({}, House.SUITE_SEAT));
}
// For a spanking in your study, from across the desk: you both stand. Over your knee: they step aside, and you go round behind the desk to
// the chair they were in. Over the desk: they come round to its near side and bend over it, facing away; you stand beside them.
function stage(S, g, place) {
  const P = S.player, st = House.STATIONS.study;
  if (place === 'over') {
    const gp = Object.assign({ room: 'study', pose: 'over', facing: 'back', study: true }, st.over.g), w = Object.assign({ room: 'study' }, st.over.w);
    walkTo(g, gp); P.path = House.route(P, w); P.goal = w;
  } else {
    const gp = Object.assign({ room: 'study', pose: 'stand', facing: 'front', study: true }, st.otk.g), w = Object.assign({ room: 'study' }, st.otk.w, { facing: st.otk.wf || 'front' });
    walkTo(g, gp);
    const via = Object.assign({}, House.STUDY.behind), a = House.route(P, via);
    P.path = a.concat(House.route(via, w)); P.goal = w;
  }
  g.use = null; g.enter = false;
  g.slow = clamp(1.1 - 0.6 * c01(g.stats.defiance + 0.5 * g.stats.resentment), 0.55, 1);
}
// Back in the study after it: you at your desk, sat; they stand in front of it.
function backToDesk(S, g) {
  const P = S.player;
  Object.assign(P, { x: House.SUITE.x, y: House.SUITE.y, room: 'study', path: [], goal: Object.assign({}, House.SUITE) });
  Object.assign(g, { x: House.STUDY.front.x, y: House.STUDY.front.y, room: 'study', path: [], goal: Object.assign({}, House.STUDY.front), use: null, slow: null });
}
// The study, each step: whoever you've called in comes in once you're sat; you go to hold someone, and hold them; headless, thanked, they go.
function studyStep(S, r) {
  const P = S.player, B = P.busy, g = B && byId(S, B.id); if (!g) return;
  if (g.enter && !P.path.length) comeIn(S, g);
  if (B.kind === 'after' && B.hold && !B.holding && !P.path.length && !g.path.length) {
    B.holding = true; B.until = S.t + B.holdSecs;
    g.goal = Object.assign({}, B.holdG || House.STUDY.holdG, { arms: 'hold' });
  }
  if (B.kind === 'after' && B.thanks && !S.human) finishAfter(S, g, B, r);
}
// Whether the clock stops: played live, while you're talking with someone across the desk, either side of a correction (their intake, a
// hearing and what it's to be, aftercare). Not while anyone's still on their way in, or while you hold them.
function paused(S) {
  const P = S.player, B = P.busy; if (!B || !S.human) return false;
  const g = byId(S, B.id); if (!g || g.enter || g.path.length || P.path.length) return false;
  if (B.kind === 'talk') return B.conv.topic === 'intake';
  if (B.kind === 'hearing' || B.kind === 'decide') return true;
  if (B.kind === 'after') return !B.chosen || !!B.thanks;
  return false;
}
// After Red: what they'll ask of you, once you've said sorry. To be held, if their Accord has it and they're upset by it more than angry;
// angry, nothing (they'd rather get on); most, to go and rest.
function redNeed(g) {
  const angry = g.stats.resentment + 0.5 * g.stats.defiance;
  if (g.accord.held && angry < 0.45 && g.stats.trust >= 0.4) return 'held';
  if (angry >= 0.7) return 'decline';
  return 'rest';
}
// The house's usual answer: a firm word for the smallest thing, corner time or lines for a Light one, extra chores for a Moderate from
// someone who's taking it to heart (else a spanking), and a spanking for anything Firm or worse.
function decideFor(S, g) {
  const c = caseOf(g); if (!c) return 'word';
  if (c.band === 0) return 'word';
  if (c.band === 1) return g.stats.defiance > 0.5 ? 'corner' : 'lines';
  if (c.band === 2) return 'spank';   // (a Moderate: a spanking)
  return 'spank';
}
// A job of yours done: a firm word judged, the conversation over (to the decision), aftercare over (corner time begun), or a correction ended.
function finishJob(S, r) {
  const P = S.player, job = P.busy, g = byId(S, job.id);
  if (job.kind === 'talk') { closeTalk(S, r); return; }
  if (job.kind === 'hearing') { P.busy = { id: job.id, kind: 'decide', start: S.t, until: null, account: job.account }; return; }
  if (job.kind === 'word') { P.busy = null; if (g) { finishSanction(S, g, r); } return; }
  if (job.kind === 'after') {
    if (job.hold && !job.thanks && g) { job.thanks = true; job.until = null; g.goal = Object.assign({}, job.holdG || House.STUDY.holdG); return; }   // (they let go: and thank you)
    finishAfter(S, g, job, r); return;
  }
  end(S, g, null);
}
// Aftercare over: they go. To the corner outside your study; to bed, to rest; or back to their day. Due a review too: that, now.
function finishAfter(S, g, job, r) {
  const P = S.player; P.busy = null;
  if (job.hold) { const w = Object.assign({}, House.SUITE); P.path = House.route(P, w); P.goal = w; }   // (back to your chair)
  if (!g || g.state !== 'after') return;
  if (reviewDue(S, g) && P.who === 'warden') { g.state = 'routine'; openTalk(S, g, 'review', r); return; }   // (due a review too: now, while they're here)
  if (job.corner) { g.sanction = { kind: 'corner', post: true, mins: AFTER.corner.mins, state: 'on', began: null, at: S.t }; g.state = 'sanction'; walkTo(g, cornerFor(S, g, 'after', r)); }
  else if (job.rest) { resume(S, g, r); rest(S, g, job.induction || tod(S) >= turnsOf(S).reckoning); }
  else resume(S, g, r);
}
// Resting, after Red: in bed. In the evening (after the Reckoning, or an induction), for the night; by day, through the rest of this duty or
// the next, up for the next meal. The bracelet expects nothing of them meanwhile.
function rest(S, g, night) {
  const t = htod(S), D = planOf(S), meal = night ? null : D.find(b => b.kind === 'meal' && b.from > t);
  const morningAt = S.t - tod(S) + (tod(S) >= 7 * H ? 24 * H : 0) + 7 * H;
  g.rest = { until: meal ? S.t - t + meal.from : morningAt }; g.due = null; g.away = null;
  walkTo(g, bedOf(g));
  log(S, 'rest', `${g.name} goes to rest, until ${hhmm(g.rest.until)}.`, { id: g.id, quiet: true });
}
// A sanction served (or a firm word given): judged against what they owed; corner time after a spanking just settles it in.
function finishSanction(S, g, r) {
  const sc = g.sanction; g.sanction = null;
  if (sc.post) {
    const rule = g.lastRule; if (rule) g.habits[rule] = c01(g.habits[rule] + HB(AFTER.corner.habit));
    g.stats.defiance = c01(g.stats.defiance + AFTER.corner.defiance); g.stats.guilt = c01(g.stats.guilt * AFTER.corner.guilt);
  } else {
    const q = judge(S, g, { key: sc.key, band: sc.need }, sc.reached, { sanction: true });
    for (const o of sc.all) if (o.key !== sc.key && q === 'fair') { const rl = BREACHES[o.key].rule; g.habits[rl] = c01(g.habits[rl] + HB(0.02)); }
    S.cur.sanctionsDone++;
    log(S, 'answered', `${g.name}: ${SANCTIONS[sc.kind].label.toLowerCase()} done${q === 'fair' ? ', a fair answer' : q === 'under' ? ', let off lightly' : ', too much for it'}.`, { id: g.id, q });
  }
  resume(S, g, r);
}
// A sanction's time: they go (state 'sanction', to its place), or they don't, and the bracelet expects them there until it's over.
function sanctionStep(S, g, b, r) {
  const sc = g.sanction;
  if (g.state === 'sanction') {
    if (!sc.began && !g.path.length) sc.began = S.t;
    if (sc.began && S.t >= sc.began + sc.mins * M) finishSanction(S, g, r);
    return true;
  }
  if (sc.state === 'set' && S.t >= sc.at && g.state === 'routine' && !g.breach) {
    if (S.t > sc.at + 30 * M && sc.kind !== 'early') { sc.at = nextFree(S) > S.t ? nextFree(S) : S.t + 24 * H; return false; }   // (held up: the next free time)
    const go = c01(0.6 + 0.35 * g.stats.trust - 0.4 * g.stats.defiance + 0.3 * g.certainty - 0.25 * g.stats.resentment + (sc.kind === 'corner' ? 0.25 : 0));
    if (r.chance(Math.max(0.3, go))) {
      sc.state = 'on'; g.state = 'sanction'; g.next = null; g.pending = null;
      walkTo(g, sc.kind === 'corner' ? cornerFor(S, g, 'solo', r) : sc.kind === 'early' ? bedOf(g) : useFor(S, g, sc.room, SANCTIONS[sc.kind].use, r, sc.chore));
      return true;
    }
    sc.state = 'dodging'; sc.until = S.t + sc.mins * M + BRACELET.late; g.due = { at: S.t, counts: false, arrived: null }; g.away = null;
    log(S, 'dodging', `${g.name} doesn't go to their ${SANCTIONS[sc.kind].label.toLowerCase()}.`, { id: g.id, quiet: true });
  }
  if (sc.state === 'dodging' && S.t >= sc.until) {
    const br = commit(S, g, 'dodged', r); g.breach = null; g.log.push(br); br.pinged = true; S.cur.dodged++;
    for (const o of sc.all) g.owed.push(o);   // what they owed is owed again, with the dodging on top (in the bracelet's log)
    g.sanction = null;
  }
  return false;
}
function resume(S, g, r) { g.state = 'routine'; g.goal = null; g.path = []; g.pending = null; g.ledBy = null; freshDue(S, g); }
// Back to their day from the bench or your study: the bracelet allows them the walk (no lateness for it).
function freshDue(S, g) {
  const ok = allowed(S, g, block(S)), room = ok ? ok[0] : g.room, R0 = House.room(room);
  const to = { x: R0.x + R0.w / 2, y: R0.y + R0.h / 2, room };
  g.due = { at: S.t + 2 * M + House.dist(g, House.route(g, to)) / WALK, counts: false, arrived: null }; g.away = null;
}
// (off the bench: someone left waiting with nothing to answer for goes back to their day)
function dropFromQueue(S, g) { S.queues.warden = S.queues.warden.filter(x => x !== g.id); g.wait = null; if (g.state === 'waiting') { g.state = 'routine'; g.goal = null; g.path = []; freshDue(S, g); } }

// A correction begins (P.busy). Its length comes from the engine, unless it's played live.
function begin(S, g, c, by, x, r) {
  if (S.player.who === 'deputy') { by = 'deputy'; x.live = false; }   // (the Deputy's corrections play themselves)
  const dur = x.live ? null : correctionSecs(g, c.band, r, by, c);
  const walk = x.walk ? Math.max(House.dist(S.player, S.player.path) / PLAYER_WALK, House.dist(g, g.path) / (WALK * (g.slow || 1))) : 0;
  const job = { id: g.id, c, by, x, station: x.station || 'study', start: S.t, until: dur == null ? null : S.t + walk + dur.secs, plan: dur };
  S.player.busy = job;
  if (g.wait) { S.cur.waits.push((S.t - g.wait.since) / M); if (waitBand(S, g) === 'red') S.cur.reds++; }
  dropFromQueue(S, g); S.ledger = S.ledger.filter(id => id !== g.id);
  g.state = 'correcting'; g.breach = null; g.report = null;
  if (x.immediate && x.witnessed) onlookers(S, g, r);
  log(S, 'correct', `${by === 'deputy' ? (x.immediate ? 'The Deputy deals with' : 'The Deputy sees') : x.immediate ? 'You deal with' : 'You see'} ${g.name}: ${BREACHES[c.key].label.toLowerCase()} (${Engine.BANDS[c.band].label}).`, { id: g.id });
}
// How long, in game seconds, and where it ends: the hearing, the correction (the engine, at the clock's rate), and the aftercare.
function correctionSecs(g, band, r, by, c) {
  let aim = band; const need = band, lies = false;   // (what they say for themselves is heard at the hearing: answer())
  if (by === 'deputy' && r.chance(STAFF.deputySlip)) aim = clamp(aim + (r.chance(0.55) ? 1 : -1), 0, 4);   // (newer to it: a band out, now and then)
  const p = Play.play(g, aim, r);
  const secs = CORRECTION[aim];   // (by the band set out to give, whatever it came to: CORRECTION)
  return { secs, reached: p.word ? aim : p.band, word: p.word, aim, need, lied: lies };
}
function end(S, g, res) {
  const P = S.player, job = P.busy && P.busy.id === g.id ? P.busy : null;
  if (!job) return;
  // (played live and cut off before it ended, at lights out: as far as it got, which the scene alone knows, so counted as nothing reached)
  let reached = res && res.peak != null ? Engine.bandOf(res.peak) : job.plan ? job.plan.reached : 0;
  if (job.x.immediate && job.station !== 'study') reached = Math.min(reached, HAND_CAP);   // (the hand alone, away from your study)
  const word = !!(res && res.word) || job.plan && job.plan.word;
  if (job.station === 'study' && job.by === 'warden') backToDesk(S, g);
  if (job.x.induction) {
    const q = inducted(S, g, reached, word);
    P.busy = { id: g.id, kind: 'after', start: S.t, until: null, q, induction: true, need: q === 'word' ? redNeed(g) : null, station: job.station, place: job.x.place };
    g.state = 'after'; g.path = []; g.correctedAt = S.t; g.lastQ = q;
    log(S, 'answered', `${g.name}'s induction: ${q === 'fair' ? 'right for them' : q === 'under' ? 'lighter than they needed' : q === 'over' ? 'harder than they needed' : 'their word'}.`, { id: g.id, q });
    return;
  }
  // The worst of what they owed is judged against what was reached; the rest are covered by it (a little habit each, if it was fair).
  const main = job.c.all.find(o => o.key === job.c.key) || job.c.all[0];
  const worst = judge(S, g, Object.assign({}, main, { band: job.plan && job.plan.need != null ? job.plan.need : job.c.band }), reached, Object.assign({}, job.x, { by: job.by, word }));
  for (const o of job.c.all) if (o !== main && worst === 'fair') { const rl = BREACHES[o.key].rule; g.habits[rl] = c01(g.habits[rl] + HB(0.03)); }
  g.owed = g.owed.filter(o => !inCase(job.c, o));
  if (!job.x.immediate) S.cur[tod(S) >= turnsOf(S).reckoning ? 'reckoningServed' : 'wardenServedDay']++;
  if (job.by === 'deputy') S.cur.deputy++;
  g.lastRule = BREACHES[main.key].rule;
  // Then aftercare (AFTER), which the controller chooses (A.after); left unchosen, a kind word.
  // (too hard: they'll take it to the counsellor, in person, in their next free time (no phones here); the counsellor writes a while after)
  if (worst === 'over' && job.by !== 'deputy' && g.counselOver !== S.day) { g.counselOver = S.day; g.counselDue = nextFree(S) + (15 + Math.floor(S.t / M) % 25) * M; }
  P.busy = { id: g.id, kind: 'after', start: S.t, until: null, q: worst, need: worst === 'word' ? redNeed(g) : null, station: job.station, place: job.x.place };
  g.state = 'after'; g.path = []; g.correctedAt = S.t; g.lastQ = worst;
  log(S, 'answered', `${g.name}: ${worst === 'fair' ? 'a fair answer' : worst === 'under' ? 'let off lightly' : worst === 'over' ? 'too hard' : 'their word'}.`, { id: g.id, q: worst });
}
const proud = g => g.stats.defiance > 0.5 || g.trait === 'overachiever' || g.trait === 'ringleader';
function onlookers(S, g, r) {
  const seen = S.guests.filter(o => o !== g && o.present && House.sees(o, g)).length;
  if (seen && proud(g)) g.stats.resentment = c01(g.stats.resentment + AUDIENCE.base + AUDIENCE.each * Math.min(seen, AUDIENCE.most));   // (in front of the others)
  for (const o of S.guests) {
    if (o === g || !o.present || !House.sees(o, g)) continue;
    o.certainty = c01(o.certainty + 0.05);
    if (g.friends.includes(o.id)) o.stats.defiance = c01(o.stats.defiance + 0.015);
    const gloater = TRAITS[o.trait].attention || o.habits.manners < 0.3;
    if (gloater && r.chance(GLOAT * (1 - o.habits.manners))) cheek(S, o, r, 'gloating');
    else o.habits.manners = c01(o.habits.manners + HB(0.005));
  }
}

// ── Caught: told to get back where they should be ──
// Whoever catches them (you, the Deputy, the cook) sends them back: to their duty, out of the kitchen, inside the bounds, back to work.
// Most go, some dragging their feet; now and then one won't, and that's an order defied, on top of what they were caught at.
const WORK_ROOMS = [...new Set(House.USES.filter(u => u.use === 'work').map(u => u.room))];
const ORDERED = { skipping: 1, kitchen: 1, bounds: 1, idling: 1 };
const TELLS = { skipping: 1, kitchen: 1, bounds: 1 };
// (by 'self': caught, and left waiting for you a while, they go back of their own accord. → 'go', 'drag' or 'defy'; false, nothing to send
// them back from)
function sendBack(S, g, by, r) {
  const br = g.breach; if (!br || !ORDERED[br.key] || g.state !== 'routine') return false;
  const who = by === 'warden' ? 'You send' : by === 'deputy' ? 'The Deputy sends' : 'The cook sends', b = block(S);
  const go = c01(0.84 + 0.15 * g.stats.trust - 0.35 * g.stats.defiance - 0.2 * g.stats.resentment + 0.1 * g.certainty);
  if (by !== 'self' && br.key !== 'idling' && !r.chance(Math.max(0.6, go))) {
    const d = commit(S, g, 'defied', r); d.seen = true; owe(S, g, d, by === 'cook' ? 'cook' : 'act'); g.breach = br; S.cur.defied++;
    log(S, 'defied', `${g.name} won't go: an order defied.`, { id: g.id });
    return 'defy';
  }
  g.breach = null; g.ledBy = null; if (by !== 'self') S.cur.sentBack++;
  if (br.key === 'idling') { if (by !== 'self') log(S, 'sentBack', `${who.replace('send', 'set')} ${g.name} back to work.`, { id: g.id, quiet: true }); return 'go'; }
  const pt = placeFor(S, g, b, r), drag = r.chance(c01(0.15 + 0.6 * g.stats.defiance));
  g.path = []; g.goal = pt; g.pending = pt; g.setOff = S.t + (drag ? r.range(2, 5) * M : r.range(10, 30)); g.slow = drag ? 0.6 : null; g.next = null;
  freshDue(S, g);
  const where = b.kind === 'work' ? `back to the ${House.room(pt.room).label.toLowerCase()}` : br.key === 'kitchen' ? 'out of the kitchen' : br.key === 'bounds' ? 'back inside the bounds' : 'back';
  if (by === 'self') log(S, 'sentBack', `${g.name} doesn't wait for you: they go ${where}.`, { id: g.id, quiet: true });
  else log(S, 'sentBack', `${who} ${g.name} ${where}${drag ? '. They drag their feet.' : '.'}`, { id: g.id });
  return drag ? 'drag' : 'go';
}

// ── The work ──
// Each duty room gets messier by the hour (more after a meal, or the morning), and every guest at work in it clears some. Through a duty
// block each guest's share is counted (the time they were at it); after it, looking the room over shows who did their share, and turns
// up what nobody saw (idling, a late start, an absence) as something to answer for (how: 'inspect').
function work(S, b0, b, dt, r) {
  const mess = S.mess || (S.mess = {}), ins = S.inspect || (S.inspect = {});
  for (const id of WORK_ROOMS) mess[id] = Math.min(1, (mess[id] == null ? MESS.start : mess[id]) + MESS.drift * dt / H);
  if (b0 !== b) {
    if (b0.kind === 'meal') for (const [id, k] of Object.entries(MESS.meal)) mess[id] = Math.min(1, mess[id] + k);
    if (b0.kind === 'wake') for (const [id, k] of Object.entries(MESS.wake)) mess[id] = Math.min(1, mess[id] + k);
  }
  for (const g of S.guests) {
    if (!g.present) continue;
    if (b.kind === 'work' && (!g.shift || g.shift.at !== b.from || g.shift.day !== S.day)) g.shift = { at: b.from, day: S.day, room: dutyRoom(S, g, b), t0: S.t, secs: 0 };
    if (working(g) && mess[g.room] != null) {
      mess[g.room] = Math.max(0, mess[g.room] - MESS.work * dt / H);
      if (b.kind === 'work' && g.shift && g.room === g.shift.room) g.shift.secs += dt;
    }
  }
  // A duty block over: each room's record, to be looked over.
  if (b0 !== b && b0.kind === 'work') {
    const len = Math.max(30 * M, b0.to - b0.from - 10 * M), rooms = {};
    for (const g of S.guests) if (g.present && g.shift && g.shift.at === b0.from) (rooms[g.shift.room] = rooms[g.shift.room] || []).push({ id: g.id, frac: c01(g.shift.secs / len) });
    for (const [room, rows] of Object.entries(rooms)) ins[room] = { label: b0.label, t0: S.t - (b0.to - b0.from), t1: S.t, until: S.t + MESS.inspectFor, rows };
  }
  // You, in a room with a record: looked over.
  const P = S.player, rec = ins[P.room];
  if (rec && !P.asleep && P.who !== 'away' && !P.path.length && S.t <= rec.until) inspect(S, P.room, rec);
  for (const [room, x] of Object.entries(ins)) if (S.t > x.until) delete ins[room];
}
function inspect(S, room, rec) {
  delete S.inspect[room]; S.cur.inspected++;
  const by = { did: [], half: [], none: [] }, found = [];
  for (const row of rec.rows) {
    const g = byId(S, row.id); if (!g || !g.present) continue;
    by[row.frac >= 0.7 ? 'did' : row.frac >= 0.35 ? 'half' : 'none'].push(g.name);
    const slack = g.unseen.filter(br => (br.key === 'idling' || br.key === 'late' || br.key === 'skipping') && br.t >= rec.t0 - 20 * M && br.t <= rec.t1);
    for (const br of slack) { br.seen = true; owe(S, g, br, 'inspect'); found.push(`${g.name}: ${BREACHES[br.key].label.toLowerCase()}`); S.cur.foundOut++; }
    if (slack.length) g.unseen = g.unseen.filter(x => !slack.includes(x));
  }
  const list = a => a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a[0];
  const bits = [by.did.length && `${list(by.did)} did their share`, by.half.length && `${list(by.half)}: half done`, by.none.length && `${list(by.none)}: barely touched`].filter(Boolean);
  log(S, 'inspect', `You look over the ${House.room(room).label.toLowerCase()} after ${rec.label.toLowerCase()}: ${bits.join('; ') || 'nobody worked it'}.${found.length ? ' Found out: ' + found.join('; ') + '.' : ''}`, { room });
}

// ── The hearing: what they say for themselves ──
// An account (CLAIMS): owning up; an excuse, true or not; making less of it, true or not; or a denial (a lie, and only of what nobody in
// charge saw). Lying is likelier the less honest the habit, the less guilty and the more defiant they are, and with the bracelet's log behind
// it, much less likely.
function account(S, g, r) {
  const c = caseOf(g), key = c.key, seen = c.all.some(o => o.how === 'act'), proof = c.all.every(o => o.how === 'bracelet' || o.how === 'night');
  const lie = r.chance((1 - g.habits.honest) * (1 - g.stats.guilt) * (0.2 + g.stats.defiance) * (proof ? 0.35 : 1));
  const kind = lie ? (!seen && r.chance(0.3) ? 'deny' : r.chance(0.55) ? 'minimise' : 'excuse') : r.chance(TRAITS[g.trait].guilty ? 0.1 : 0.2) ? 'excuse' : r.chance(0.15) ? 'minimise' : 'confess';
  const text = kind === 'confess' ? r.pick(CLAIMS.confess) : CLAIMS[kind][key] || CLAIMS[kind]._;
  return { key, kind, lie, text, state: 'open', log: !!LOGGABLE[key] };
}
// Your answer to it. Accept: an excuse that's true takes a band off (fairly); a lie believed takes one off (they got away with it), or, a
// denial, the whole thing (nothing to answer, though they know). Press (once): a lie may crack (owned, and a band on for the lie); the truth
// stands, and being doubted costs a little trust. The log (for what it records): the truth, either way, at no cost.
function answer(S, g, job, how, r) {
  const ac = job.account, P = S.player; if (ac.state !== 'open') return false;
  const main = g.owed.filter(o => o.key === ac.key).reduce((a, o) => !a || o.band > a.band ? o : a, null);
  if (!main) { ac.state = 'heard'; return false; }
  const caught = said => {
    const br = commit(S, g, 'lying', r); br.seen = true; main.band = Math.min(4, main.band + 1); S.cur.liesCaught++;
    g.habits.honest = c01(g.habits.honest + HB(0.02)); g.certainty = c01(g.certainty + 0.05);
    ac.state = 'caught'; ac.said = said; log(S, 'lying', `${g.name} was lying. It's a band more now.`, { id: g.id });
  };
  if (how === 'log') {
    if (!ac.log || ac.logged) return false; ac.logged = true;
    if (ac.lie) caught('The log says otherwise.');
    else { ac.state = ac.kind === 'excuse' ? 'excused' : 'heard'; ac.said = 'The log bears it out.'; if (ac.kind === 'excuse') { main.band = Math.max(0, main.band - 1); S.cur.excused++; } }
    return true;
  }
  if (how === 'press') {
    if (ac.pressed) return false; ac.pressed = true;
    if (!ac.lie) { g.stats.trust = c01(g.stats.trust - 0.02); g.stats.resentment = c01(g.stats.resentment + 0.02); S.cur.doubted++; ac.said = 'They stand by it.'; return true; }
    if (r.chance(clamp(0.4 + 0.4 * g.stats.guilt + 0.2 * g.certainty - 0.35 * g.stats.defiance, 0.15, 0.9))) caught('Pressed, it comes out: it wasn\'t true.');
    else ac.said = 'They stick to it.';
    return true;
  }
  if (how !== 'accept') return false;
  if (ac.lie) {
    S.cur.liesBelieved++; g.habits.honest = c01(g.habits.honest - HB(0.02)); g.stats.defiance = c01(g.stats.defiance + 0.02); g.certainty = c01(g.certainty - 0.04);
    if (ac.kind === 'deny') { g.owed = g.owed.filter(o => o !== main); g.unseen.push({ key: main.key, band: main.band, t: main.t, seen: false }); }
    else main.band = Math.max(0, main.band - 1);
    ac.state = 'believed';
  } else if (ac.kind === 'excuse') { main.band = Math.max(0, main.band - 1); g.stats.trust = c01(g.stats.trust + 0.02 * (1 - g.stats.trust)); S.cur.excused++; ac.state = 'excused'; }
  else ac.state = 'heard';
  // (nothing left to answer for: they go)
  if (!g.owed.length) { P.busy = null; log(S, 'decide', `${g.name}: nothing to answer for, after all.`, { id: g.id }); resume(S, g, r); }
  return true;
}

// ── One step ──
function step(S, dt, ctl) {
  for (const e of [...S.guests, S.cook, S.steward]) if (e.hailed && (S.t > e.hailUntil || e.state && e.state !== 'routine')) e.hailed = false;   // (let go in the end)
  const r = rngOf(S), P = S.player, b0 = block(S);
  const before = tod(S);
  S.t += dt;
  const now = tod(S);
  // Turning points: the day turns at 07:00; the rest by the day's timetable (TURNS).
  const crossed = h => before < h && now >= h;
  if (crossed(7 * H) && S.t > CLOCK.dayStart + 1) morning(S, r);
  const T = turnsOf(S), b = block(S);
  if (T.lunch && crossed(T.lunch[0])) lunch(S, r, true);
  if (T.lunch && crossed(T.lunch[1])) lunch(S, r, false);
  if (crossed(T.muster)) muster(S, r);
  if (crossed(T.defer)) defer(S, r);
  if (crossed(T.bench)) { eveningBench(S, r); if (dowOf(S) === 6) sundayBench(S, r); }
  if (dowOf(S) === 6 && crossed(16 * H)) sundayLeavers(S, r);
  // (due a review, and on the bench for something else when it was called: called again once that's done)
  if (dowOf(S) === 6 && now >= T.bench && now < T.lightsOut) for (const g of S.guests) if (reviewDue(S, g) && g.state === 'routine' && !g.breach && !g.sanction && !g.talking && !g.owed.length) callFor(S, g, 'review');
  if (dowOf(S) === 6 && crossed(TERMS.arrive)) { leaversGo(S, r); if (S.day > 0) arrivals(S, r); }
  if (crossed(T.reckoning)) reckoning(S, r);
  if (crossed(STAFF.night.from)) stewardOn(S, r);
  // (day zero: the Reckoning runs on until everyone's had their intake, and lights out waits for it)
  if (crossed(T.lightsOut)) { if (S.day === 0 && intakesLeft(S)) S.late = true; else { if (dowOf(S) === 6) sundayLate(S, r); lightsOut(S, r); } }
  if (S.late && (!intakesLeft(S) || (now >= 2 * H && now < 7 * H))) { S.late = false; sundayLate(S, r); lightsOut(S, r); }   // (by two, whatever's left waits)
  if (crossed(MORNING.rise) && wardenOn(S)) rise(S, r);
  if (crossed(T.muster + 60 * M)) for (const g of S.guests) g.rotaToday = false;
  staffStep(S, r);
  // Appointments: they set off in time to be at the bench for it, a minute or three early, walking from wherever they are; unless
  // their punctuality lets them down (as for any timed block), and then they're a few minutes late, or more. Held up by something
  // else (a punishment, a talk), they go when they can.
  for (const a of S.appts.slice()) {
    const g = byId(S, a.id);
    if (!g || !g.present || !g.owed.length) { S.appts = S.appts.filter(x => x !== a); continue; }
    if (!a.plan && a.at - S.t <= 30 * M) { const late = !grace(S, g) && r.chance(0.5 * (1 - g.habits.punctual) * (TRAITS[g.trait].tempt.late || 1)); a.plan = { early: r.range(1, 3) * M, delay: late ? r.range(4, 20) * M : 0 }; }
    if (S.t < a.at - walkSecs(g) - (a.plan ? a.plan.early - a.plan.delay : 0)) continue;
    if (g.state !== 'routine' || g.breach || benchCount(S) >= House.BENCH.length) { a.held = true; if (S.t > a.at + 60 * M) S.appts = S.appts.filter(x => x !== a); continue; }
    S.appts = S.appts.filter(x => x !== a); callIn(S, g, 8);
    Object.assign(g.report, { appt: true, due: a.at, sentAt: a.at, excused: !!a.held, deadline: Math.max(a.at, S.t + walkSecs(g)) + 8 * M });
    log(S, 'report', `${g.name}, as you told them: to the bench.`, { id: g.id });
  }
  // A talk: answered by the controller; headless and left unanswered, the first choice (and once it's said, the end).
  if (P.busy && P.busy.kind === 'talk' && !S.human && S.t > P.busy.conv.at + TALK_WAIT) { const c = P.busy.conv; if (c.done) closeTalk(S, r); else sayTo(S, c.choices[0].k, r); }
  if (S.human && S.pending && !P.busy && !P.asleep && P.who === 'warden') { const k = S.pending; S.pending = null; openTalk(S, k, k, r); }
  // You move.
  if (P.path.length && !P.asleep) moveAlong(P, PLAYER_WALK, dt);   // (to wherever it's to happen too: the walk's part of it)
  // The guests.
  for (const g of S.guests) if (g.present) guestStep(S, g, b, dt, r, b0 !== b);
  // Who sees you.
  for (const g of S.guests) if (g.present && House.sees(g, P)) {
    // (you come in: the ones with something in mind straighten up, and whoever was about to slip off thinks better of it)
    if (P.who !== 'away' && S.t - g.sawYouAt > 90 && g.state === 'routine' && !g.breach && (g.tell || Object.values(urges(S, g, b)).reduce((a, x) => a + x, 0) > 0.01)) {
      g.startleAt = S.t; if (g.tell) { g.tell = null; S.cur.balked++; }
    }
    g.sawYouAt = S.t; g.sawYou = { x: P.x, y: P.y, room: P.room };
  }
  // You see breaches.
  for (const g of S.guests) if (g.present && g.breach && !g.breach.hidden && !g.breach.seen && House.sees(P, g) && S.t <= Math.max(g.breach.until, g.breach.t + 2 * M)) {
    g.breach.seen = true; owe(S, g, g.breach, 'act'); S.cur.caught++; g.certainty = c01(g.certainty + 0.03);
    if (g.away && g.away.pinged) S.cur.pingsAnswered++;
    log(S, 'caught', `You catch ${g.name}: ${BREACHES[g.breach.key].label.toLowerCase()}.`, { id: g.id });
    // (played: they stop where they are, and wait for you to come over and have it out with them (the caught talk). Headless, sent back)
    if (S.human && P.who === 'warden' && ORDERED[g.breach.key] && g.state === 'routine' && !g.talking) { g.caught = { key: g.breach.key, until: S.t + CAUGHT_WAIT }; g.hailed = true; g.hailUntil = g.caught.until; g.path = []; }
    else if (P.who !== 'away') sendBack(S, g, P.who === 'deputy' ? 'deputy' : 'warden', r);
  }
  // Caught, and waiting for you: while you're in the room or on your way to them, they wait; beside them, it's the caught talk. Left
  // long enough, they go back of their own accord.
  for (const g of S.guests) if (g.caught && !(P.busy && P.busy.id === g.id)) {
    const coming = P.room === g.room || (P.goal && Math.hypot(P.goal.x - g.x, P.goal.y - g.y) < 2.5);
    if (coming && !P.busy) g.caught.until = g.hailUntil = Math.max(g.caught.until, S.t + 2 * M);
    if (g.state !== 'routine' || !g.present) { g.caught = null; continue; }
    if (!P.busy && !P.asleep && P.who === 'warden' && P.room === g.room && Math.hypot(P.x - g.x, P.y - g.y) < 1.6) { P.path = []; openTalk(S, g, 'caught', r); continue; }
    if (S.t > g.caught.until) { g.caught = null; g.hailed = false; sendBack(S, g, 'self', r); }
  }
  // The counsellor, once a guest who felt it was too hard has been to see them (in their free time, after it).
  for (const g of S.guests) if (g.counselDue != null && S.t >= g.counselDue) {
    g.counselDue = null;
    if (g.present) log(S, 'counsel', `${g.name} came to see me about the correction you gave them: they felt it was more than they'd earned. Worth a word, and a lighter hand next time.`, { id: g.id });
  }
  // The work: the rooms' mess, who's doing their share, and looking a room over after its duty.
  work(S, b0, b, dt, r);
  chatter(S, b, dt, r);
  // Your study: a job done; aftercare left unchosen a while is a kind word.
  if (P.busy && P.busy.until != null && S.t >= P.busy.until) finishJob(S, r);
  studyStep(S, r);
  if (P.busy && P.busy.kind === 'after' && !P.busy.chosen && !S.human && S.t > P.busy.start + 3 * M) { const g = byId(S, P.busy.id); if (g) A_after(S, g); }
  if (P.busy && P.busy.kind === 'decide' && !S.human && S.t > P.busy.start + 3 * M) { const g = byId(S, P.busy.id); if (g) decide(S, g, decideFor(S, g), r); else P.busy = null; }
  // The bracelets, and the Night Steward.
  for (const g of S.guests) if (g.present) bracelet(S, g, b, r);
  stewardStep(S, dt, r);
  cookStep(S, dt, r);
  deputyStep(S, r, dt);
  S.rng = r.state;
  if (ctl) ctl(S, api(S));
}
// (aftercare left unchosen: a kind word; after Red, what they asked for)
const A_after = (S, g) => aftercare(S, g, S.player.busy.q === 'word' ? ['sorry'].concat(S.player.busy.need === 'decline' || (S.player.busy.need === 'held' && !g.accord.held) ? [] : [S.player.busy.need]) : ['kind']);
function guestStep(S, g, b, dt, r, changed) {
  moveAlong(g, WALK * (g.slow || 1), dt);
  if (g.slow && !g.path.length && !g.pending) g.slow = null;
  if (g.state === 'correcting' || g.state === 'after' || g.talking) return;
  if (g.rest) { if (S.t >= g.rest.until) { g.rest = null; resume(S, g, r); } else if (!g.path.length && g.use !== g.bed) walkTo(g, bedOf(g)); return; }
  if (g.sanction && sanctionStep(S, g, b, r)) return;
  // Reporting: on their way, or not going at all.
  if (g.state === 'reporting') {
    if (g.report.goes && arrived(g)) return toBench(S, g, g.report.to, r);
    if (S.t > g.report.deadline && !g.report.lapsed) {
      g.report.lapsed = true; S.cur.noReport++;
      const br = commit(S, g, 'noReport', r); br.seen = true; owe(S, g, br, 'act'); g.breach = null; g.state = 'routine';
      log(S, 'noReport', `${g.name} didn't report.`, { id: g.id });
    }
    if (!g.report.goes && !g.report.lapsed) routine(S, g, b, r, changed);
    return;
  }
  if (g.state === 'waiting') return waiting(S, g, r);
  if (g.state === 'dinner' || g.state === 'eating') { if (changed) routine(S, g, b, r, true); return; }
  // A breach going on.
  if (g.breach && !g.breach.hidden) {
    if (S.t > g.breach.until) { if (!g.breach.seen && !g.breach.under) g.unseen.push(g.breach); g.breach = null; g.ledBy = null; walkTo(g, placeFor(S, g, b, r)); }
    return;
  }
  if (g.approach && approachStep(S, g, b, r, changed)) return;
  routine(S, g, b, r, changed);
  // Coming to find you (approachTopic): one at a time, each guest at most every few hours, when you're about and it's not a timed block.
  { const P = S.player;
    if (!g.approach && g.state === 'routine' && !g.breach && !g.tell && P.who === 'warden' && !P.asleep && !grace(S, g) && (b.kind === 'free' || b.kind === 'quiet') && S.t > (g.approachAt || 0) && !S.guests.some(o => o.approach)) {
      const a = approachTopic(S, g, b);
      if (a && r.chance(a[1] * dt / M)) { g.approach = { topic: a[0], until: S.t + 15 * M, data: a[2] ? { other: a[2].id, key: (a[2].unseen.find(x => x) || {}).key } : null }; g.approachAt = S.t + 3 * H; S.cur.approaches++; if (a[0] === 'complain') g.complainedDay = S.day; return; }
    } }
  // Temptation.
  // A tell: looking about them, a minute or two, before they slip off; if someone's there to see by then, they think better of it.
  if (g.tell) {
    if (S.t < g.tell.until) return;
    const key = g.tell.key; g.tell = null;
    if (riskFor(S, g) > 0.8 || g.state !== 'routine' || b.kind === 'muster') { S.cur.balked++; return; }
    startBreach(S, g, key, r); return;
  }
  if (b.kind === 'work' && g.state === 'routine' && changed) g.shiftAt = 0;
  // At work, a while at one place, then on to another of the room's (the next shelf, the next stretch of floor).
  if (b.kind === 'work' && working(g) && g.room === g.duty && !(g.next && g.next.gone)) {
    if (!g.shiftAt) g.shiftAt = S.t + r.range(8, 22) * M;
    else if (S.t >= g.shiftAt) { g.shiftAt = 0; const pt = useFor(S, g, g.goal.room, 'work', r); if (pt.id && pt.id !== g.goal.id) walkTo(g, pt); }
  }
  if (!g.breach && b.kind !== 'muster' && !grace(S, g)) {
    const fear = riskFor(S, g); g.risk = fear;
    for (const [k, u] of Object.entries(urges(S, g, b))) {
      if (r.chance(u * (1 - fear) * dt / M)) {
        if (TELLS[k] && g.state === 'routine') { g.tell = { key: k, until: S.t + r.range(60, 120) }; S.cur.tells++; g.path = []; break; }
        const br = startBreach(S, g, k, r);
        if (P_asleep(S) && k === 'noise' && stewardHears(S, g, r)) nightFinds(S, g, br, 'heard');
        else if (br.hidden) g.unseen.push(br);
        break;
      }
    }
  }
  // Cheek, near you.
  const P = S.player;
  if (!g.breach && !grace(S, g) && Math.hypot(g.x - P.x, g.y - P.y) < 5 && House.sees(g, P) && S.t > g.defiantFade) {
    const T = TRAITS[g.trait].tempt.cheek || 1;
    if (r.chance(settle(S, g) * CHEEK * T * g.stats.defiance * (1 - g.habits.manners) * (0.5 + g.stats.resentment) * dt / M)) cheek(S, g, r);
  }
  // Guilt: owning up, by coming to find you (if you're about: else at once, to whoever's in charge).
  if (g.unseen.length && g.stats.guilt > 0.6 && !g.approach && r.chance(0.03 * g.stats.guilt * dt / M)) {
    if (P.who === 'warden' && !P.asleep && g.state === 'routine' && !S.guests.some(o => o.approach)) { g.approach = { topic: 'confess', until: S.t + 20 * M }; S.cur.approaches++; return; }
    for (const br of g.unseen) owe(S, g, br, 'confession');
    g.unseen = []; S.cur.confessions++; g.stats.guilt = c01(g.stats.guilt - 0.2);
    log(S, 'confession', `${g.name} owns up to something you didn't see.`, { id: g.id });
  }
  // Guilt grows with what they've got away with.
  if (g.unseen.length) g.stats.guilt = c01(g.stats.guilt + 0.0005 * g.unseen.length * (STREAMS[g.stream].label === 'Elective' ? 1.5 : 0.7) * dt / M);
}
// Muster, meals and duties are timed: a guest plans the walk (PLAN ahead) and sets off to arrive on time, a minute or three early, or as late
// as they mean to be. Past the absent mark at a duty, they don't come at all. Free time, quiet hours and bedtime aren't timed: they go
// when the block starts.
const TIMED = (k, g) => k === 'muster' || k === 'meal' || k === 'work' || (k === 'wake' && g.rotaToday);
const PLAN = 45 * M;
// When free time next starts (now, if it's free time now): the first chance a guest has to go and see the counsellor.
function nextFree(S) {
  const t = htod(S), D = planOf(S), cur = D.find(b => t >= b.from && t < b.to);
  if (cur && cur.kind === 'free') return S.t;
  for (let d = 0; d < 3; d++) {
    const plan = d ? dayPlan((dowOf(S) + d) % 7) : D, b = plan.find(x => x.kind === 'free' && (d || x.from > t));
    if (b) return S.t - t + d * 24 * H + b.from;
  }
  return S.t;
}
function nextBlock(S) {
  const t = htod(S), D = planOf(S), i = D.findIndex(b => t >= b.from && t < b.to), last = i === D.length - 1 || i < 0;
  const nb = last ? dayPlan((dowOf(S) + 1) % 7)[0] : D[i + 1];
  return { b: nb, at: S.t - t + (last ? nb.from + 24 * H : nb.from) };
}
function routine(S, g, b, r, changed) {
  // Plan the next timed block.
  const N = nextBlock(S);
  if (TIMED(N.b.kind, g) && (!g.next || g.next.at !== N.at) && N.at - S.t <= PLAN) {
    const pt = placeFor(S, g, N.b, r), walk = House.dist(g, House.route(g, pt)) / WALK;
    const late = !grace(S, g) && r.chance(0.5 * (1 - g.habits.punctual) * (TRAITS[g.trait].tempt.late || 1));
    const delay = late ? r.range(5, N.b.kind === 'work' ? 35 : 24) * M : 0;
    const early = r.range(1, 3) * M;
    g.next = { at: N.at, pt, early, delay, setOff: N.at - walk - early + delay, gone: false, absent: late && N.b.kind === 'work' && delay > BRACELET.absent };
  }
  // (a quarter of an hour before setting off, the walk again, from where they are now)
  if (g.next && !g.next.gone && !g.next.fresh && g.next.at > S.t && S.t >= g.next.setOff - 15 * M) {
    const nx = g.next; nx.fresh = true; nx.setOff = nx.at - House.dist(g, House.route(g, nx.pt)) / WALK - nx.early + nx.delay;
  }
  // Time to go.
  const nx = g.next && g.next.at > S.t ? g.next : null;
  if (nx && !nx.gone && !nx.absent && S.t >= nx.setOff) { nx.gone = true; g.pending = null; walkTo(g, nx.pt); }
  if (changed) {
    const mine = g.next && g.next.at <= S.t && S.t - g.next.at < 5 * M ? g.next : null;
    g.next = null;
    if (mine) {
      // A timed block, planned: due at its start.
      g.due = { at: mine.at, counts: true, arrived: null };
      if (mine.absent) { g.pending = null; startBreach(S, g, 'skipping', r); return; }
      if (!mine.gone) { g.pending = mine.pt; g.goal = mine.pt; g.setOff = mine.setOff; }   // (setting off late)
      if (g.pending && S.t >= g.setOff) { walkTo(g, g.pending); g.pending = null; }
      return;
    }
    // Untimed (or caught unplanned): off when it starts, the walk allowed for.
    const pt = placeFor(S, g, b, r);
    g.setOff = S.t + r.range(0, 2) * M; g.pending = pt; g.goal = pt;
    g.due = { at: S.t + 2 * M + House.dist(g, House.route(g, pt)) / WALK, counts: false, arrived: null };
  } else if (!g.goal && !(g.next && g.next.gone)) {
    const pt = placeFor(S, g, b, r); g.setOff = S.t + r.range(0, 2) * M; g.pending = pt; g.goal = pt;
  }
  if (g.pending && S.t >= g.setOff) { walkTo(g, g.pending); g.pending = null; }
}
function toBench(S, g, to, r) {
  // (late for their appointment, and not for anything of yours: that's late, and seen)
  if (g.report && g.report.appt && !g.report.excused && S.t > g.report.due + 2 * M && !grace(S, g)) { const br = commit(S, g, 'late', r); br.seen = true; owe(S, g, br, 'act'); g.breach = null; log(S, 'late', `${g.name} is late for their appointment.`, { id: g.id }); }
  g.state = 'waiting';
  g.wait = { queue: to, since: S.t, arrivedAt: S.t, order: g.report ? g.report.sentAt : S.t, appt: !!(g.report && g.report.appt), kind: g.report && g.report.kind || null };
  const q = S.queues[to]; if (!q.includes(g.id)) q.push(g.id);
  seat(S, r);
}
function seat(S) {
  const waiting = S.guests.filter(g => g.state === 'waiting').sort((a, z) => a.wait.arrivedAt - z.wait.arrivedAt);
  waiting.forEach((g, i) => { const p = Object.assign({ room: 'stairs' }, House.BENCH[Math.min(i, House.BENCH.length - 1)]); g.path = House.route(g, p); g.goal = p; g.use = null; g.seat = i; });
}
function waiting(S, g, r) {
  if (!g.wait) { g.state = 'routine'; return; }
  if (g.wait.kind) return;   // (waiting to be seen for their intake, a review, or leaving: no impatience, nothing to slip from)
  const band = waitBand(S, g);
  if (band === 'red') {
    g.stats.resentment = c01(g.stats.resentment + 0.0004);
    if (!g.wait.redSeen) { g.wait.redSeen = true; }
    if (r.chance(0.004 * g.stats.defiance * (1 - g.habits.report))) {
      dropFromQueue(S, g); g.state = 'routine'; S.cur.slipped++;
      const br = commit(S, g, 'slipped', r); br.seen = true; owe(S, g, br, 'act'); g.breach = null;
      log(S, 'slipped', `${g.name} slipped away from the bench.`, { id: g.id }); seat(S, r);
    }
  }
}
// ── The bracelets ──
const P_asleep = S => S.player.asleep || !!S.offClock;   // (the night's the Night Steward's, once you're off the clock, up or not)
// What the bracelet can tell: the room, if it's indoors or the barn; else just outside.
const zoneOf = room => { const R = House.room(room); return R && (R.kind === 'in' || room === 'barn') ? room : 'outside'; };
const ZONE_LABEL = z => z === 'outside' ? 'Outside' : House.room(z).label;
// Where the timetable lets a guest be now (null: anywhere but the kitchen).
function allowed(S, g, b) {
  if (g.sanction && (g.sanction.state === 'dodging' || g.state === 'sanction')) return g.sanction.kind === 'early' ? [g.home, House.BATH_OF[g.home]] : g.sanction.kind === 'corner' ? ['hall', g.room] : [g.sanction.room];
  if (b.kind === 'wake') return g.rotaToday ? ['kitchen'] : [g.home, House.BATH_OF[g.home]];
  if (b.kind === 'muster') return ['hall'];
  if (b.kind === 'meal') return ['refectory'];
  if (b.kind === 'work') return [g.duty = dutyRoom(S, g, b)];
  if (b.kind === 'quiet') return ['library', g.home, House.BATH_OF[g.home]];
  if (b.kind === 'night') return [g.home, House.BATH_OF[g.home]];
  return null;
}
const zoneOk = (S, g, b, z) => { const ok = allowed(S, g, b); return ok ? ok.map(zoneOf).includes(z) : z !== 'kitchen'; };
// Out of place, as the bracelet sees it: in a zone the timetable doesn't allow, and not on the way to one.
function outOfPlace(S, g, b) {
  if (g.state !== 'routine' || (!g.goal && !(g.sanction && g.sanction.state === 'dodging'))) return false;   // (no goal: just back to their day, finding their way)
  if (g.next && g.next.gone) return false;               // (off to the next block, to be there on time)
  const z = zoneOf(g.room);
  if (zoneOk(S, g, b, z)) return false;
  if ((g.path.length || g.pending) && g.goal && zoneOk(S, g, b, zoneOf(g.goal.room)) && !g.breach) return false;
  return true;
}
const blockEnd = (S, b) => { const t = tod(S) < 7 * H ? tod(S) + 24 * H : tod(S); return S.t + (b.to - t); };
function bracelet(S, g, b, r) {
  if (g.rest) { g.due = null; g.away = null; return; }   // (resting: excused)
  // The app's live view: the zone, from the last door they came through.
  const z = zoneOf(g.room);
  if (!g.track || g.track.zone !== z) { g.track = { zone: z, since: S.t }; }
  const due = g.due;
  // Arrival: late past the window, in the log (and seen, if you're there).
  if (due && !due.arrived && g.state === 'routine' && zoneOk(S, g, b, z)) {
    due.arrived = S.t;
    const by = S.t - due.at;
    if (due.counts && by > BRACELET.late && !g.breach && !grace(S, g)) {
      const br = commit(S, g, 'late', r); br.lateBy = Math.round(by / M); br.until = S.t + 2 * M; br.pinged = true; g.breach = br;
      g.log.push(br);
    }
  }
  // Past the window and out of place: one ping.
  const after = due ? due.at + BRACELET.late : -1;
  if (S.t < after || !outOfPlace(S, g, b)) { if (g.away && !outOfPlace(S, g, b)) g.away = null; return; }
  if (g.away) return;
  g.away = { since: S.t, pinged: true }; S.cur.pings++;
  // The bracelet's log: whatever they're up to while away is on record.
  if (g.breach && !g.log.includes(g.breach)) { g.breach.pinged = true; g.log.push(g.breach); }
  for (const br of g.unseen) if (br.t >= S.t - 30 * M && !g.log.includes(br)) { br.pinged = true; g.log.push(br); }
  if (P_asleep(S)) { log(S, 'ping', `Night Steward's tablet: ${g.name} in ${ZONE_LABEL(z)}.`, { id: g.id }); S.steward.answer = g.id; return; }
  S.phone.push({ t: S.t, id: g.id, name: g.name, room: g.room, where: ZONE_LABEL(z) });
  if (S.phone.length > 50) S.phone.splice(0, 10);
  log(S, 'ping', `Your tablet: ${g.name} is in ${ZONE_LABEL(z)}.`, { id: g.id });
}

// ── The Night Steward ──
// Their night, built at lights out: lock up, look in on anyone corrected this evening, a round, asleep on call, a last round, and the
// morning: the report in your study if you're working, else the muster (the book waits for the Deputy at 08:00).
function nightPlan(S) {
  const base = S.t - tod(S), at = h => base + h * H, stops = rs => rs.map(room => ({ room }));
  const corrected = S.guests.filter(g => g.present && g.correctedAt >= base + turnsOf(S).reckoning).map(g => g.home);
  const plan = [{ at: at(22) + 5 * M, kind: 'lock up', stops: stops(['kitchen', 'scullery', 'refectory', 'bootroom', 'library', 'hall', 'stairs']) }];
  if (corrected.length) plan.push({ at: at(22) + 30 * M, kind: 'aftercare check', stops: stops([...new Set(corrected)]) });
  for (const h of NIGHT.rounds) plan.push({ at: at(h), kind: 'round', stops: stops(['passage', 'dormB', 'passage', 'dormA']) });
  const tomorrow = (calDow(S) + 1) % 7, working = STAFF.warden.some(w => w.dows.includes(tomorrow) && w.from <= MORNING.rise);
  if (working) plan.push({ at: at(24 + MORNING.report / H), kind: 'report', stops: stops(['study']) });
  else plan.push({ at: at(24) + turnsFor(tomorrow === 6 ? 6 : tomorrow).muster - 5 * M, kind: 'the muster', stops: stops(['hall']), stay: true });
  return plan;
}
const ST_WALK = () => NIGHT.walk / R;
// The night's report, in person: in the study, or wherever you meet them on their way to it. Then to their room.
function report(S, r) {
  const St = S.steward, book = S.book.map(b => ({ id: b.id }));
  deliverBook(S, 'report'); St.task = null; St.doing = 'off to their room';
  St.goal = { x: House.STEWARD_SPOT.x, y: House.STEWARD_SPOT.y, room: 'stewardRoom' }; St.path = House.route(St, St.goal);
  if (S.human) openTalk(S, 'steward', 'steward', r, { book });
}
const reportDue = S => { const St = S.steward; return St.on && !S.reported && St.task && St.task.kind === 'report'; };
function stewardStep(S, dt, r) {
  const St = S.steward;
  if (!St.on) return;
  // Asleep on call (a sleep-in) between the late round and the last: the app wakes them, a few minutes slow.
  const h = htod(S) / H, sleeping = h >= NIGHT.sleep[0] && h < NIGHT.sleep[1] && !St.task;
  if (sleeping && !St.answer) { St.asleep = true; St.doing = 'asleep, on call'; return; }
  if (St.asleep && St.answer) { if (!St.wakeAt) St.wakeAt = S.t + NIGHT.wakeMins * M; if (S.t < St.wakeAt) return; }
  St.asleep = false; St.wakeAt = 0;
  moveAlong(St, ST_WALK(), dt);
  // A ping: go to where the bracelet last put them, following it as it moves.
  if (St.answer) {
    const g = byId(S, St.answer);
    if (!g || !g.present || !g.away) { St.answer = null; St.path = []; St.task = null; }
    else {
      const z = g.track.zone;
      if (z !== 'outside' && (!St.goal || St.goal.room !== z)) { St.goal = House.spot(z, r); St.path = House.route(St, St.goal); St.doing = 'answering a ping'; }
      if (St.room === g.room && Math.hypot(St.x - g.x, St.y - g.y) < 6) {
        const br = g.breach || g.unseen.slice().reverse().find(x => x.t >= g.away.since - 30 * M);
        if (br && !br.seen) nightFinds(S, g, br, 'found');
        g.away = null; St.answer = null; St.path = []; St.goal = null; St.task = null;
      }
      return;
    }
  }
  // The plan: the next task that's due, stop by stop, then back to the app in their room.
  if (!St.task) { const i = St.plan.findIndex(p => p.at <= S.t); if (i >= 0) { St.task = St.plan.splice(i, 1)[0]; St.stop = -1; St.dwellUntil = 0; St.doing = St.task.kind; St.path = []; } }
  if (St.task) {
    if (St.task.kind === 'report' && St.room === 'study' && !St.path.length) {
      // (in the study until their shift ends, to tell you in person; gone by then, the book's left on your desk)
      if (S.player.room === 'study' && !S.player.busy && !S.player.asleep && S.player.who === 'warden') report(S, r);
      else if (!S.human && tod(S) >= MORNING.rota) { deliverBook(S, 'desk'); St.task = null; }
      if (St.task) return;
    }
    if (St.task && St.task.stay && St.stop >= 0 && !St.path.length) return;   // (taking the muster, until they go off)
    if (!St.task || St.path.length || S.t < St.dwellUntil) return;
    St.stop++;
    if (St.stop >= St.task.stops.length) { St.task = null; St.doing = 'in their room, with the app'; St.goal = { x: House.STEWARD_SPOT.x, y: House.STEWARD_SPOT.y, room: 'stewardRoom' }; St.path = House.route(St, St.goal); return; }
    const room = St.task.stops[St.stop].room, p = room === 'study' ? Object.assign({}, House.SUITE_GUEST) : House.spot(room, r); St.goal = p; St.path = House.route(St, p); St.dwellUntil = S.t + House.dist(St, St.path) / ST_WALK() + NIGHT.dwell;
  }
  // Anyone they see in the act (once you're in bed: before that, it's yours to see).
  if (P_asleep(S)) for (const g of S.guests) if (g.present && g.breach && !g.breach.hidden && !g.breach.seen && House.sees(St, g)) nightFinds(S, g, g.breach, 'found');
}
// ── The cook-housekeeper (the relief cook, Friday to Sunday) ──
// 06:00 to 20:00, a break 14:00 to 16:00: wakes the breakfast rota and the house, cooks breakfast with the rota, is in the refectory at
// meals and in the kitchen and scullery through the duties (kitchen duty, the laundry). They don't correct: someone they catch, they send
// to see you (or the Deputy) at the next appointment slot, or tonight. The relief cook comes and goes by the iron gate.
function cookStep(S, dt, r) {
  const K = S.cook, CK = STAFF.cook, t = tod(S), live = CK.live.includes(calDow(S));
  const on = t >= CK.from && t < CK.to;
  if (!on) {
    if (K.on) { K.on = false; K.task = null; K.path = []; if (K.who === 'relief') { K.away = true; K.doing = 'gone home'; } else { Object.assign(K, House.COOK_SPOT); K.doing = 'off duty, in their room'; } }
    return;
  }
  if (!K.on) {
    K.on = true; K.who = live ? 'cook' : 'relief'; K.away = false; K.task = null;
    if (K.who === 'relief') Object.assign(K, { x: House.IRON_GATE.x + 1.2, y: House.IRON_GATE.y, room: 'sideyard' }); else Object.assign(K, House.COOK_SPOT);
    const mus = turnsFor(calDow(S)).muster, wake = mus - 30 * M, base = S.t - t, stops = rs => rs.map(room => ({ room }));
    K.plan = [
      { at: base + wake - 10 * M, kind: 'waking the breakfast rota', stops: stops([...new Set(S.rota.map(id => byId(S, id)).filter(Boolean).map(g => g.home))]) },
      { at: base + wake, kind: 'waking the house', stops: stops(['dormB', 'dormA']) },
    ];
    K.cookUntil = base + mus + 30 * M; K.doing = 'getting the kitchen going'; K.path = []; K.goal = null;
  }
  moveAlong(K, ST_WALK(), dt);
  // What they see: sent to see you.
  for (const g of S.guests) if (g.present && g.breach && !g.breach.hidden && !g.breach.seen && House.sees(K, g)) cookSends(S, g, r);
  if (K.path.length) return;
  if (!K.task) { const i = K.plan.findIndex(p => p.at <= S.t); if (i >= 0) { K.task = K.plan.splice(i, 1)[0]; K.stop = -1; K.doing = K.task.kind; } }
  if (K.task) {
    if (S.t < K.dwellUntil) return;
    K.stop++;
    if (K.stop >= K.task.stops.length) { K.task = null; }
    else { const p = House.spot(K.task.stops[K.stop].room, r); K.goal = p; K.path = House.route(K, p); K.dwellUntil = S.t + House.dist(K, K.path) / ST_WALK() + NIGHT.dwell; return; }
  }
  // Where they belong now.
  const b = block(S), brk = t >= CK.break[0] && t < CK.break[1];
  let room, doing;
  if (S.t < K.cookUntil && b.kind !== 'meal') { room = 'kitchen'; doing = 'cooking breakfast, with the rota'; }
  else if (brk) { room = K.who === 'cook' ? 'cookRoom' : 'yard'; doing = 'on their break'; }
  else if (b.kind === 'meal') { room = 'refectory'; doing = 'in the refectory'; }
  else if (b.kind === 'work') { room = S.t % (40 * M) < 25 * M ? 'kitchen' : 'scullery'; doing = room === 'kitchen' ? 'supervising kitchen duty' : 'in the laundry'; }
  else { room = 'kitchen'; doing = 'in the kitchen'; }
  K.doing = doing;
  if (K.room !== room || (K.nextMove || 0) <= S.t) {
    const p = room === 'kitchen' && doing.startsWith('cooking') ? House.usesIn('kitchen', 'work')[0] : room === 'cookRoom' ? House.COOK_SPOT : House.spot(room, r);
    K.goal = Object.assign({}, p, { room }); K.path = House.route(K, K.goal); K.nextMove = S.t + r.range(6, 14) * M;
  }
}
// Caught by the cook: what they saw is owed, and they're told to see whoever's in charge at the next slot (or tonight).
function cookSends(S, g, r) {
  const br = g.breach; br.seen = true; owe(S, g, br, 'cook'); S.cur.cookSent++;
  sendBack(S, g, 'cook', r);
  if (BREACHES[br.key].tier === 'minor' && r.chance(0.5)) { log(S, 'cook', `The cook catches ${g.name}: ${BREACHES[br.key].label.toLowerCase()}. They'll tell you.`, { id: g.id }); return; }
  const when = bookSlot(S, g, 'cook');
  log(S, 'cook', `The cook catches ${g.name}: ${BREACHES[br.key].label.toLowerCase()}. ${when ? `Sent to see ${when.who} at ${when.at}.` : 'They\'ll tell you.'}`, { id: g.id });
}
// An appointment at the next slot with room (three to a slot), else tonight's list (six at most).
function bookSlot(S, g, by) {
  if (S.appts.some(a => a.id === g.id) || S.ledger.includes(g.id) || g.state !== 'routine') return null;
  const T = turnsOf(S), now = tod(S), who = t => STAFF.warden.some(w => w.dows.includes(calDow(S)) && t >= w.from && t < w.to) ? 'you' : 'the Deputy';
  for (const at of slotsFor(S)) {
    const t = S.t - now + at;
    if (at > now + 10 * M && at <= T.appointBy && S.appts.filter(a => Math.abs(a.at - t) < 15 * M).length < PER_SLOT) { S.appts.push({ id: g.id, at: t, by }); S.cur.appointments++; return { at: hhmm(t), who: who(at) }; }
  }
  if (now < T.bench && tonight(S) < House.BENCH.length) { S.ledger.push(g.id); S.cur.writeUps++; return { at: 'tonight', who: who(T.reckoning) }; }
  return null;
}
// ── The Deputy Warden, on a day you roam ──
// You're an extra pair of eyes: the Deputy still walks the house, and holds your study. Anyone they catch goes to the bench (or the next
// slot, if it's full); they see the bench one at a time in the study (not over dinner), talking each over first if it's an appointment or
// the Reckoning. Corrections are judged as yours are, but they're newer to it (STAFF.deputySlip); a kind word and corner time after.
const DEPUTY_BEAT = ['hall', 'kitchen', 'refectory', 'library', 'garden', 'barn', 'orchard', 'yard', 'stairs', 'dormA', 'dormB', 'passage', 'scullery', 'bootroom'];
function deputyStep(S, r, dt) {
  const D = S.deputy;
  if (!D.on) { if (D.busy) deputyEnd(S, r); return; }
  moveAlong(D, PLAYER_WALK, dt);
  const T = turnsOf(S), t = tod(S);
  if (D.busy) { if (S.t >= D.busy.until) deputyEnd(S, r); return; }
  // What they see.
  for (const g of S.guests) if (g.present && g.breach && !g.breach.hidden && !g.breach.seen && House.sees(D, g)) {
    const br = g.breach; br.seen = true; owe(S, g, br, 'act'); S.cur.caught++;
    if (!(t < T.defer && benchCount(S) < House.BENCH.length && g.state === 'routine')) sendBack(S, g, 'deputy', r);
    if (g.breach === br) g.breach = null;
    if (t < T.defer && benchCount(S) < House.BENCH.length && g.state === 'routine') { callIn(S, g, 8); log(S, 'deputy', `The Deputy catches ${g.name}: ${BREACHES[br.key].label.toLowerCase()}. To the bench.`, { id: g.id }); }
    else { const w = bookSlot(S, g, 'deputy'); log(S, 'deputy', `The Deputy catches ${g.name}: ${BREACHES[br.key].label.toLowerCase()}.${w ? ` See them at ${w.at}.` : ''}`, { id: g.id }); }
  }
  for (const g of S.guests) if (g.present && g.owed.length && g.state === 'routine' && !g.sanction && !g.owed.every(o => o.how === 'act')) bookSlot(S, g, 'deputy');
  if (deputyLunch(S)) { const u = House.usesIn('refectory', 'staff')[1]; if (D.room !== 'refectory' && !D.path.length) { D.goal = u; D.path = House.route(D, u); } return; }
  const serving = !(t >= T.defer && t < T.reckoning);
  const q = serving ? S.queues.warden.map(id => byId(S, id)).filter(g => g && g.state === 'waiting' && !g.path.length) : [];
  const evening = t >= T.reckoning;
  if (q.length || evening) {
    if (D.room !== 'study') { if (!D.path.length || D.goal.room !== 'study') { D.goal = Object.assign({}, House.SUITE); D.path = House.route(D, D.goal); } return; }
    if (D.path.length || !q.length) return;
  } else {
    if (!D.path.length && S.t >= D.nextMove) { D.goal = House.spot(r.pick(DEPUTY_BEAT.filter(x => x !== D.room)), r); D.path = House.route(D, D.goal); D.nextMove = S.t + House.dist(D, D.path) / PLAYER_WALK + r.range(2, 6) * M; }
    return;
  }
  const g = q[0], c = caseOf(g); if (!c) { dropFromQueue(S, g); return; }
  // (an appointment or the Reckoning: talked over, and if it's not to be a spanking, the house's usual set)
  if (g.wait.appt || evening) {
    S.cur.hearings++;
    const k = decideFor(S, g);
    if (k !== 'spank') {
      dropFromQueue(S, g); seat(S, r);
      const kk = k === 'word' || k === 'corner' ? (k === 'word' ? 'lines' : 'corner') : k;
      if (kk === 'corner') { g.sanction = { kind: 'corner', need: c.band, key: c.key, all: c.all, reached: Math.min(c.band, 1), mins: SANCTIONS.corner.mins[clamp(c.band, 0, 1)], at: S.t, room: 'hall', state: 'set', began: null }; g.owed = []; S.cur.sanctions++; }
      if (kk === 'corner' || api(S).sanction(g.id, kk)) { S.cur.decided[kk] = (S.cur.decided[kk] || 0) + 1; log(S, 'decide', `The Deputy talks it over with ${g.name}: ${SANCTIONS[kk].label.toLowerCase()}.`, { id: g.id }); return; }
    }
  }
  if (g.wait) S.cur.waits.push((S.t - g.wait.since) / M);
  dropFromQueue(S, g); seat(S, r);
  const to = Object.assign({ room: 'study', pose: 'stand', facing: 'back' }, House.STATIONS.study.otk.g); g.path = House.route(g, to); g.goal = to; g.use = null;
  g.state = 'correcting'; g.breach = null; g.report = null;
  const plan = correctionSecs(g, c.band, r, 'deputy', c);
  D.busy = { id: g.id, c, plan, until: S.t + House.dist(g, g.path) / WALK + plan.secs + (g.wait && g.wait.appt || evening ? HEARING[c.band] : 0), evening };
  log(S, 'correct', `The Deputy sees ${g.name}: ${BREACHES[c.key].label.toLowerCase()} (${Engine.BANDS[c.band].label}).`, { id: g.id });
}
function deputyEnd(S, r) {
  const D = S.deputy, job = D.busy; D.busy = null;
  const g = byId(S, job.id); if (!g || !g.present) return;
  const main = job.c.all.find(o => o.key === job.c.key) || job.c.all[0];
  const q = judge(S, g, Object.assign({}, main, { band: job.plan.need }), job.plan.reached, { by: 'deputy', evening: job.evening, word: job.plan.word });
  for (const o of job.c.all) if (o !== main && q === 'fair') { const rl = BREACHES[o.key].rule; g.habits[rl] = c01(g.habits[rl] + HB(0.03)); }
  g.owed = g.owed.filter(o => !inCase(job.c, o)); g.lastRule = BREACHES[main.key].rule; g.correctedAt = S.t;
  S.cur.deputy++; S.cur[job.evening ? 'reckoningServed' : 'wardenServedDay']++;
  g.stats.trust = c01(g.stats.trust + AFTER.kind.trust * (1 - g.stats.trust)); S.cur.aftercare++;
  g.sanction = { kind: 'corner', post: true, mins: AFTER.corner.mins, state: 'on', began: null, at: S.t }; g.state = 'sanction'; walkTo(g, cornerFor(S, g, 'after', r));
  log(S, 'answered', `${g.name}, with the Deputy: ${q === 'fair' ? 'a fair answer' : q === 'under' ? 'let off lightly' : q === 'over' ? 'too hard' : 'their word'}.`, { id: g.id, q });
}
// Whether they hear someone up after lights out: well from the same room or next door, less from the same floor, hardly from downstairs.
function stewardHears(S, g, r) {
  const St = S.steward; if (!St.on) return false;
  const hops = House.rooms(St.room, g.room), floorOf = room => House.room(room).floor;
  const p = hops && hops.length <= 2 ? NIGHT.hears.near : floorOf(St.room) === floorOf(g.room) ? NIGHT.hears.floor : NIGHT.hears.far;
  return r.chance(Math.min(1, p * (St.asleep ? NIGHT.asleepHears : 1) * (watched(S, St, g) ? 1.6 : 1)));
}
// (whether one of the staff has been asked to keep an eye on them: Talk's 'watch', a day or so)
const watched = (S, who, g) => !!(who.watch && who.watch.id === g.id && S.t < who.watch.until);
// The Night Steward notes it for you to answer in the morning.
function nightFinds(S, g, br, how) {
  br.seen = true; S.book.push({ id: g.id, br }); g.unseen = g.unseen.filter(x => x !== br); S.cur.nightCaught++;
  if (g.breach === br) { g.breach = null; walkTo(g, bedOf(g)); }
  log(S, 'night', `The Night Steward ${how === 'heard' ? 'heard' : 'found'} ${g.name}: ${BREACHES[br.key].label.toLowerCase()}. In the book for the morning.`, { id: g.id });
}
// The book, handed over at the report (or left on your desk, if you're not there by 06:20; or given you at the muster): what's in it is owed.
function deliverBook(S, how) {
  if (S.reported) return; S.reported = true;
  for (const { id, br } of S.book) { const g = byId(S, id); if (g && g.present) owe(S, g, br, 'night'); }
  if (how === 'report') S.cur.reported = 1;
  const inPerson = how === 'report';
  log(S, 'night', `The Night Steward's ${how === 'report' ? 'report' : how === 'desk' ? 'book, left on your desk' : how === 'deputy' ? 'book, for the Deputy' : 'book, at the muster'}: ${S.book.length ? S.book.length + ' noted overnight' : 'a quiet night'}.`, inPerson ? { inPerson: true } : undefined);
  S.book = [];
}

// ── The day's turning points ──
function lunch(S, r, start) {
  for (const g of S.guests) {
    if (!g.present) continue;
    if (start && (g.state === 'waiting' || (g.state === 'reporting' && g.report.goes))) { g.state = 'eating'; g.held = g.wait ? g.wait.queue : g.report.to; walkTo(g, House.spot('refectory', r)); }
    else if (!start && g.state === 'eating') { const q = g.held; g.state = 'reporting'; g.report = g.report || { to: q, sentAt: g.wait ? g.wait.order : S.t }; g.report.goes = true; g.report.deadline = S.t + 30 * M + walkSecs(g); g.wait = null; walkTo(g, House.BENCH_SPOT); }
  }
}
// 18:00: everyone waiting (or on their way) is deferred: an hour's dinner, then the bench again from 19:00, their wait started afresh.
function defer(S, r) {
  const ids = [...S.queues.warden];
  for (const g of S.guests) if (g.present && g.state === 'reporting' && g.report && g.report.goes && !ids.includes(g.id)) ids.push(g.id);
  S.deferred = ids.filter(id => { const g = byId(S, id); return g && g.owed.length; });   // (ids: the state stays plain JSON, to save)
  S.cur.deferredAt18 = S.deferred.length;
  for (const g of S.deferred.map(id => byId(S, id))) { g.state = 'dinner'; g.wait = null; g.report = null; walkTo(g, House.spot('refectory', r)); }
  S.queues.warden = [];
  if (S.deferred.length) log(S, 'defer', `${S.deferred.length} deferred: dinner, then the bench from ${hhmm(turnsOf(S).bench)}.`);
}
const callIn = (S, g, mins) => { g.state = 'reporting'; g.report = { to: 'warden', sentAt: S.t, deadline: S.t + mins * M + walkSecs(g), goes: true }; walkTo(g, House.BENCH_SPOT); };
// 19:00: those owed a correction get only an hour for dinner. The deferred and the wait-laters go to the bench, to wait until the Reckoning.
function eveningBench(S, r) {
  const q = S.deferred.map(id => byId(S, id)).filter(Boolean);
  for (const id of S.ledger) { const g = byId(S, id); if (g && g.present && g.owed.length && !q.includes(g)) q.push(g); }
  for (const g of q.slice(0, House.BENCH.length)) callIn(S, g, 15);
  S.deferred = []; S.ledger = [];
  if (q.length) log(S, 'evening', `${hhmm(S.t)}: ${q.length} to the bench to wait for the Reckoning.`);
}
// 20:00: the Reckoning. Anyone else still owing is called in, at the back.
function reckoning(S, r) {
  for (const g of S.guests) if (g.present && g.owed.length && !['waiting', 'reporting', 'correcting', 'after', 'sanction'].includes(g.state) && benchCount(S) < House.BENCH.length) callIn(S, g, 15);
  const q = S.guests.filter(g => g.present && (g.state === 'waiting' || g.state === 'reporting'));
  S.cur.reckoningQueue = q.length;
  log(S, 'reckoning', `The Reckoning: ${q.length} to see.`);
}
// 22:00: anyone not seen goes undisciplined (docs/design.md §8): no habit from it, the house learns you can be outlasted, guilt unresolved.
function lightsOut(S, r) {
  const P = S.player;
  if (P.busy && P.busy.kind === 'talk') dropTalk(S);
  S.pending = null;
  for (let k = 0; P.busy && k < 4; k++) {
    if (P.busy.kind === 'decide') { const g = byId(S, P.busy.id); P.busy = null; if (g) resume(S, g, r); continue; }
    if (P.busy.kind === 'after' && !P.busy.chosen) A_after(S, byId(S, P.busy.id)); if (P.busy && P.busy.kind === 'after') { finishAfter(S, byId(S, P.busy.id), P.busy, r); continue; } finishJob(S, r);
  }
  for (const g of S.guests) {
    if (!g.present) continue;
    if (g.state === 'sanction') { if (g.sanction.began || g.sanction.post) finishSanction(S, g, r); else { for (const o of g.sanction.all || []) g.owed.push(o); g.sanction = null; } }
    if (g.state === 'after') g.state = 'routine';
    if (g.owed.length) {
      S.cur.undisciplined++;
      g.stats.trust = c01(g.stats.trust - 0.02 * (0.5 + g.stats.guilt));
      for (const o of S.guests) o.certainty = c01(o.certainty - 0.015);
      log(S, 'undisciplined', `${g.name} goes to bed unanswered.`, { id: g.id });
      g.owed = [];
    }
    if (g.wait || g.state === 'reporting' || g.state === 'waiting') dropFromQueue(S, g);
    g.state = 'routine'; g.report = null; g.breach = null; g.goal = null; g.approach = null; g.talking = false;
  }
  S.queues.warden = []; S.ledger = []; S.deferred = []; S.appts = []; S.reported = false; S.book = [];
  // Tomorrow's breakfast rota: the next ROTA in turn.
  const gs = S.guests.filter(g => g.present); S.rota = [];
  for (let k = 0; k < Math.min(ROTA, gs.length); k++) { const g = gs[(S.rotaNext + k) % gs.length]; S.rota.push(g.id); g.rotaToday = true; }
  S.rotaNext = (S.rotaNext + ROTA) % Math.max(1, gs.length);
  // You go to bed (or the Deputy goes home); the Night Steward, on since 19:00, takes the night. Played, you're off the clock: to bed
  // when you like, by your own feet (A.sleep, at the bed), the night the Night Steward's meanwhile.
  P.busy = null; P.lunch = false; S.offClock = true;
  if (S.human && P.who === 'warden') log(S, 'clock', `${hhmm(S.t)}: you're off the clock. The Night Steward has the house; get some rest.`);
  else { P.path = []; Object.assign(P, House.BED); P.asleep = true; }
  if (P.who === 'deputy') { P.who = 'away'; log(S, 'staff', 'The Deputy goes home, by the iron gate.'); }
  for (const g of S.guests) { g.away = null; if (g.state === 'routine') walkTo(g, bedOf(g)); }
  if (!S.steward.on) stewardOn(S, r);
  Object.assign(S.steward, { plan: nightPlan(S), task: null, answer: null, path: [], doing: 'in their room, with the app' });
}
// 19:00: the Night Steward on (A, Sunday to Wednesday nights; B, Thursday to Saturday): by the bench until lights out.
function stewardOn(S, r) {
  const who = STAFF.night.A.nights.includes(calDow(S)) ? 'A' : 'B';
  Object.assign(S.steward, { on: true, who, asleep: false, task: null, answer: null, plan: [], doing: 'on duty: by the bench, the handover over dinner' });
  const p = Object.assign({}, House.BENCH_SPOT); S.steward.goal = p; S.steward.path = House.route(S.steward, p);
  log(S, 'staff', `Night Steward ${who} on duty.`);
}
// The muster: the beds inspected, and on your working days the book if you haven't had it.
function muster(S, r) {
  for (const g of S.guests) {
    if (!g.present) continue;
    if (!grace(S, g) && r.chance(0.5 * (1 - g.habits.tidy) * (TRAITS[g.trait].tempt.untidy || 1))) { const br = commit(S, g, 'untidy', r); owe(S, g, br, 'evidence'); g.breach = null; }
  }
  if (wardenOn(S)) deliverBook(S, 'muster');
}
// Who's in charge, through the week. You're yourself on your working days. On a day off, skipped, the Deputy Warden is the one walking the
// house (driven by the autoplay) from 08:00, in by the iron gate, and you're away; roaming, you're yourself, free to walk and to deal with
// things where they are, and the Deputy holds your study: the bench, appointments, the Reckoning. The Night Steward goes off after the
// morning (A at 07:00; B at 08:00, once the Deputy has the book).
function staffStep(S, r) {
  const P = S.player, want = inCharge(S), St = S.steward;
  if (St.on && tod(S) >= (St.who === 'B' ? STAFF.night.B.off : STAFF.night.A.off) && tod(S) < STAFF.night.from) offDuty(S, r);
  const handBook = () => { if (!S.reported) deliverBook(S, 'deputy'); };
  if (S.offMode === 'roam') {
    if (P.who !== 'warden') P.who = 'warden';
    if (!wardenOn(S) && P.asleep && tod(S) >= 7 * H && tod(S) < 22 * H) { P.asleep = false; log(S, 'rise', 'Your day off: up when you like.'); }
    if (deputyOn(S) && !S.deputy.on) { Object.assign(S.deputy, { on: true, x: House.IRON_GATE.x + 1.2, y: House.IRON_GATE.y, room: 'sideyard', path: [], nextMove: 0 }); handBook(); log(S, 'staff', 'The Deputy Warden arrives, by the iron gate: walking the house, and your study, the bench and the Reckoning are theirs today.'); }
    if (!deputyOn(S) && S.deputy.on) { S.deputy.on = false; if (wardenOn(S)) log(S, 'staff', 'The Deputy hands over to you.'); }
    return;
  }
  S.deputy.on = false;
  if (want === 'deputy' && P.who !== 'deputy') {
    const g = House.IRON_GATE; Object.assign(P, { who: 'deputy', asleep: false, busy: null, path: [], x: g.x + 1.2, y: g.y, room: 'sideyard', lunch: false });
    handBook(); log(S, 'staff', 'The Deputy Warden arrives, by the iron gate.');
  } else if (want === 'warden' && P.who !== 'warden') {
    if (P.who === 'deputy') { log(S, 'staff', 'The Deputy hands over to you: who\'s been answered, who\'s still owed, and what\'s appointed.'); S.pending = 'deputy'; }
    Object.assign(P, { who: 'warden', asleep: false, lunch: false, path: [] }, House.SUITE); S.offClock = false;
    if (P.busy && P.busy.kind === 'talk') dropTalk(S);
    if (P.busy && P.busy.kind !== 'after') P.busy = null;
  } else if (!want && P.who === 'deputy') { P.who = 'away'; P.busy = null; P.path = []; Object.assign(P, House.BED); P.asleep = true; }
  else if (!want && P.who === 'warden' && !P.asleep && tod(S) < 22 * H && tod(S) >= 7 * H) { P.who = 'away'; P.path = []; Object.assign(P, House.BED); P.asleep = true; }
  // The Deputy's lunch, at the top table.
  if (P.who === 'deputy') {
    const L = deputyLunch(S);
    if (L && !P.lunch && !P.busy) { P.lunch = true; const u = House.usesIn('refectory', 'staff')[0]; P.path = House.route(P, u); P.goal = u; }
    if (!L && P.lunch) P.lunch = false;
  }
}
// 06:00: you rise, for the Night Steward's report in your study and an hour to plan the day.
function rise(S, r) {
  S.player.asleep = false; S.offClock = false;
  log(S, S.human ? 'clock' : 'rise', `06:00: your alarm. The Night Steward will be in your study to report, until ${hhmm(S.t - tod(S) + (S.steward.who === 'B' ? STAFF.night.B.off : STAFF.night.A.off))}.`);
}
// The Night Steward goes off duty (and to bed, or home).
function offDuty(S, r) {
  if (S.steward.task && S.steward.task.kind === 'report' && !S.reported && wardenOn(S)) deliverBook(S, 'desk');
  Object.assign(S.steward, { on: false, asleep: false, task: null, answer: null, path: [], x: House.STEWARD_BED.x, y: House.STEWARD_BED.y, room: 'stewardRoom', doing: 'asleep (off duty by day)' });
}
// 07:00: the day turns: last night found out, the day's figures kept, departures and arrivals. (The muster has its own time.)
function morning(S, r) {
  S.offClock = false;   // (up or not, the day's begun)
  // Night breaches, found as evidence (or owned up to).
  for (const g of S.guests) {
    if (!g.present) continue;
    // What they got away with yesterday may turn up: crumbs, muddy boots, a duty not done, a creak on the stairs.
    for (const br of g.unseen) if (br.pinged ? true : r.chance(EVIDENCE[br.key] || 0)) owe(S, g, br, br.pinged ? 'bracelet' : 'evidence');
    g.unseen = [];
    g.fatigue = 0; g.stats.fatigue = c01(g.stats.fatigue * 0.3 + 0.05);
    g.stats.resentment = c01(g.stats.resentment * 0.97);
  }
  endDay(S, r);
  const z = S.day === 0 ? S.cur : null;
  S.day++; S.cur = newDay(S);
  if (z) for (const k of ['talks', 'intakes', 'inductions', 'approaches']) S.cur[k] = z[k];   // (day zero's intakes count with Monday)
  if (dowOf(S) === 0) postRota(S);
  // Each Monday, the oversight board's note on the week.
  if (dowOf(S) === 0 && S.day > 1 && S.day <= SEASON.days) {
    const wk = S.standing.slice(-7), avg = Math.round(wk.reduce((a, x) => a + x, 0) / Math.max(1, wk.length)), left = SEASON.days - S.day + 1;
    log(S, 'board', `Week ${Math.floor((S.day - 1) / 7)} of 8: the house's standing was ${avg}. ${avg >= SEASON.renew ? 'On course for renewal.' : avg >= SEASON.conditions ? 'At this level the licence would be renewed with conditions.' : 'At this level the licence would not be renewed.'} The review is in ${left} days.`);
  }
  for (const g of S.guests) { g.today = {}; g.log = g.log.filter(br => !br.seen && S.t - br.t < 24 * H); }
}
function standingToday(S) {
  const gs = S.guests.filter(g => g.present);
  // (the house is judged on what it's done with them: a newcomer's habits count for less until they've been here a fortnight, and their first
  // week's breaches count half)
  if (!gs.length) return 0;   // (an empty house: everyone's walked out)
  const wOf = g => clamp((S.day - (g.arrived || 1)) / 14, 0.15, 1), W = gs.reduce((a, g) => a + wOf(g), 0);
  const habit = gs.reduce((a, g) => a + wOf(g) * meanHabit(g), 0) / W;
  const B = S.cur.breachW, weighted = B.minor + 2 * B.moderate + 4 * B.serious;
  return Math.round(100 * (0.6 * habit + 0.4 * Math.max(0, 1 - weighted / (gs.length * 6))));
}
function endDay(S, r) {
  if (S.day === 0) return;   // (day zero: their first night)
  const d = S.cur, gs = S.guests.filter(g => g.present);
  d.standing = standingToday(S);
  const W = d.waits.slice().sort((a, z) => a - z);
  d.medianWait = W.length ? W[Math.floor((W.length - 1) / 2)] : null;
  d.meanHabit = +(gs.reduce((a, g) => a + Object.values(g.habits).reduce((x, y) => x + y, 0) / Object.keys(g.habits).length, 0) / Math.max(1, gs.length)).toFixed(3);
  d.trust = +(gs.reduce((a, g) => a + g.stats.trust, 0) / Math.max(1, gs.length)).toFixed(3);
  d.resentment = +(gs.reduce((a, g) => a + g.stats.resentment, 0) / Math.max(1, gs.length)).toFixed(3);
  S.days.push(d); S.standing.push(d.standing);
  // The counsellor: anyone close to walking out (resentful, and not trusting you), at most every few days each.
  for (const g of gs) {
    const at = STREAMS[g.stream].leaveAt - 0.15;
    if (g.stats.resentment >= at && g.stats.trust < 0.45 && (g.counselAt == null || g.counselAt <= S.day - 3) && g.present) {
      g.counselAt = S.day;
      log(S, 'counsel', `I'm worried about ${g.name}. They're resentful, and they don't trust you${g.stream === 'referred' ? '; if it goes on they may walk out and take their chances with the officer' : '; if it goes on they may simply go home'}. A fair hand, and a kind word after, would help more than anything.`, { id: g.id });
    }
  }
  // Walking out: their bed waits for Sunday's arrivals. (Finishing a term is a Sunday's: sundayLeavers.)
  for (const g of gs) {
    const leaveAt = STREAMS[g.stream].leaveAt;
    if (g.stats.resentment >= leaveAt && g.stats.trust < 0.35) { g.present = false; dropFromQueue(S, g); S.left.push({ id: g.id, name: g.name, day: S.day, stream: g.stream }); log(S, 'left', `${g.name} has left the Hold.`); }
  }
  if (S.day === SEASON.days) verdict(S);
}
// ── The season: eight weeks, and the licence reviewed on the house's standing (docs/design.md §1). Play goes on after it. ──
const SEASON = { days: 56, renew: 64, conditions: 50 };
function verdict(S) {
  const st = S.standing, last = st.slice(-14), mean = a => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  const score = Math.round(0.4 * mean(st) + 0.6 * mean(last));
  const level = score >= SEASON.renew ? 'renewed' : score >= SEASON.conditions ? 'conditions' : 'revoked';
  S.verdict = { day: S.day, score, season: Math.round(mean(st)), last: Math.round(mean(last)), level, completed: S.completed.length, well: S.completed.filter(c => c.well).length, left: S.left.length };
  log(S, 'verdict', `The season's review: standing ${score}. The licence is ${level === 'renewed' ? 'renewed' : level === 'conditions' ? 'renewed, with conditions' : 'revoked'}.`);
}
// A new guest: generated, given a friend or two among those already here, and a bed.
function arrive(S, r, stream) {
  const used = new Set(S.guests.map(g => g.name).concat(S.completed.map(c => c.name), S.left.map(c => c.name)));
  let n; do { n = Guests.generate(r, { id: 'g' + (S.guests.length + S.intake++) + 'n', stream }); } while (used.has(n.name));
  n.friends = [];
  const others = S.guests.filter(g => g.present);
  for (let k = 0, want = 1; k < want && others.length; k++) {
    const f = r.pick(others); if (n.friends.includes(f.id)) continue;
    n.friends.push(f.id); f.friends.push(n.id);
  }
  const w = wrap(S, n, r); w.arrived = S.day + 1; w.intake = true;
  return w;
}

// ── Conversations (js/talk.js has what's said). You and one other: a guest (a talk you start, one they start by coming to find you, their
// intake, a review of their term, leaving) or one of the staff. While it lasts you're busy (the clock at its scene rate) and they stand
// with you. A conversation is a run of nodes: what's said (lines), then your choices; or, the last, just what's said. Played live (S.human)
// it waits for you; headless, the controller answers (Bot), or the first choice is taken after TALK_WAIT. ──
const TALK_WAIT = 4 * M;
const speakSecs = lines => lines.reduce((a, l) => a + 3 + (l.text || '').length * 0.3, 0);
const meanHabit = g => Object.values(g.habits).reduce((a, x) => a + x, 0) / Object.keys(g.habits).length;
const WELL = 0.62, settled = g => meanHabit(g) >= WELL && g.stats.trust >= 0.6;
const weakest = g => Object.keys(g.habits).reduce((a, k) => g.habits[k] < g.habits[a] ? k : a);
const WHAT = { kitchen: 'was in the larder when I shouldn\'t have been', bounds: 'went out past the wall', skipping: 'skipped duty', idling: 'sat about when I should\'ve been working', noise: 'was up after lights out', late: 'was late and hoped you hadn\'t noticed', untidy: 'left my things in a state', dodged: 'didn\'t do what you set me', slipped: 'slipped off the bench', cheek: 'was rude', lying: 'lied to you' };
const whatOf = brs => brs.map(b => WHAT[b.key] || BREACHES[b.key].label.toLowerCase()).filter((x, i, a) => a.indexOf(x) === i).join(', and I ');
const STAFF_NAME = { cook: 'Cook', steward: 'Night Steward', deputy: 'Deputy Warden' };
function openTalk(S, who, topic, r, data) {
  const P = S.player, g = typeof who === 'string' ? null : who;
  const conv = { id: g ? g.id : who, staff: g ? null : who, name: g ? g.name : STAFF_NAME[who], topic, n: 0, lines: [], choices: [], prompt: null, done: false, at: S.t, ready: S.t, data: data || {}, live: !!S.human };
  P.busy = { id: conv.id, kind: 'talk', conv, start: S.t, until: null }; P.path = [];
  if (g) { g.talking = true; g.path = []; g.approach = null; g.tell = null; }
  S.cur.talks++;
  TOPICS[topic].open(S, g, conv, r);
  return conv;
}
// The next node: what's said, and your choices (none: it ends once said).
function node(S, conv, lines, choices, prompt) {
  conv.n++; conv.lines = lines.filter(l => l && l.text); conv.choices = (choices || []).filter(Boolean); conv.prompt = prompt || null;
  conv.done = !conv.choices.length; conv.at = S.t; conv.ready = S.t + speakSecs(conv.lines);
}
const them = (g, text, expr) => ({ who: 'them', text, expr });
const you = text => ({ who: 'you', text });
const exprOf = g => ({ defiant: 'defiant', contrite: 'sad', warm: 'content', wary: 'neutral' })[Talk.tier(g)];
function sayTo(S, k, r) {
  const P = S.player, job = P.busy; if (!job || job.kind !== 'talk') return false;
  const conv = job.conv, g = conv.staff ? null : byId(S, conv.id);
  if (conv.done) { closeTalk(S, r); return true; }
  const ch = conv.choices.find(c => c.k === k); if (!ch) return false;
  conv.data.said = (conv.data.said || []).concat(k);
  TOPICS[conv.topic].answer(S, g, conv, k, r);
  return true;
}
function dropTalk(S) { const job = S.player.busy, g = job && job.conv && !job.conv.staff ? byId(S, job.id) : null; S.player.busy = null; if (g) { g.talking = false; resume(S, g); } }
function closeTalk(S, r, quiet) {
  const P = S.player, job = P.busy; if (!job || job.kind !== 'talk') return;
  const conv = job.conv, g = conv.staff ? null : byId(S, conv.id);
  P.busy = null;
  if (g) g.talking = false;
  const T = TOPICS[conv.topic];
  if (T.close && !quiet) T.close(S, g, conv, r);
  else if (g && (g.state === 'routine' || g.state === 'talk')) resume(S, g, r);
}
// (a little less each time the same day: being talked to is worth most the first time)
function dim(S, g) { if (!g.talks || g.talks.day !== S.day) g.talks = { day: S.day, n: 0 }; return 1 / (1 + g.talks.n); }
const nudge = (g, k, d) => { if (k === 'certainty') g.certainty = c01(g.certainty + d); else g.stats[k] = c01(g.stats[k] + d); };

const CAUGHT_WAIT = 10 * M;
const TOPICS = {
  // Caught where they shouldn't be (or idle): what they say for themselves; you send them back (they may not go), or think what to do with
  // them (the interaction menu, once it's said).
  caught: {
    open(S, g, conv, r) {
      const key = g.caught ? g.caught.key : 'skipping'; g.caught = null; g.hailed = false; conv.data.key = key;
      node(S, conv, [them(g, Talk.say(Talk.CAUGHT.open[key], g, r), exprOf(g))], Talk.CAUGHT.replies);
    },
    answer(S, g, conv, k, r) {
      const C = Talk.CAUGHT;
      if (k === 'think') { conv.data.then = 'menu'; return node(S, conv, [them(g, r.pick(C.think), exprOf(g))], []); }
      const res = sendBack(S, g, 'warden', r); conv.data.sent = res && res !== 'defy';
      node(S, conv, [them(g, r.pick(C.back[res === 'defy' ? 'defy' : res === 'drag' ? 'drag' : 'go']), res === 'defy' ? 'defiant' : exprOf(g))], []);
    },
    // (sent back, they're on their way (resume would undo it); to be thought about, they stay where they are a while for you)
    close(S, g, conv, r) {
      if (!g || conv.data.sent) return;
      if (conv.data.then === 'menu') { g.hailed = true; g.hailUntil = S.t + 5 * M; return; }
      if (g.state === 'routine' && !g.breach) resume(S, g, r);
    },
  },
  // You go up to someone: what about (by how they are and what's going on), what they say, your reply, and theirs.
  chat: {
    open(S, g, conv, r) {
      const C = Talk.CHAT.subjects, fr = g.friends.map(id => byId(S, id)).find(f => f && f.present);
      conv.data.friend = fr ? fr.id : null;
      const f = { friend: fr ? fr.name : '', ruleShort: Talk.RULE_SAY[weakest(g)] };
      node(S, conv, [them(g, r.pick(['Warden?', 'Yes?', 'Hello.']), exprOf(g))], [
        { k: 'how', label: C.how }, g.owed.length && { k: 'owed', label: C.owed }, g.correctedAt && S.t - g.correctedAt < 3 * H && { k: 'after', label: C.after },
        { k: 'anything', label: C.anything }, fr && { k: 'friend', label: Talk.fill(C.friend, f) }, { k: 'rule', label: Talk.fill(C.rule, f) },
        !g.askedWhy && { k: 'why', label: C.why }, { k: 'bye', label: C.bye }]);
    },
    answer(S, g, conv, k, r) {
      const CH = Talk.CHAT, d = conv.data, f = {};
      if (!d.subject) {
        d.subject = k;
        if (k === 'bye') return node(S, conv, [them(g, r.pick(['Okay.', 'Right.']))], []);
        let text;
        if (k === 'anything') {
          const tell = g.unseen.length && r.chance(c01(0.15 + 0.6 * g.stats.guilt + 0.3 * g.stats.trust - 0.4 * g.stats.defiance));
          if (tell) {
            text = Talk.fill(r.pick(CH.anythingYes), { what: whatOf(g.unseen) });
            for (const br of g.unseen) owe(S, g, br, 'confession');
            log(S, 'confession', `Asked, ${g.name} owns up to ${g.unseen.length === 1 ? 'something you didn\'t see' : g.unseen.length + ' things you didn\'t see'}.`, { id: g.id });
            g.unseen = []; S.cur.confessions++; g.stats.guilt = c01(g.stats.guilt - 0.2);
            return node(S, conv, [them(g, text, 'sad')], CH.replies.anything);
          }
          text = Talk.say(CH.anythingNo, g, r);
          return node(S, conv, [them(g, text, exprOf(g))], [{ k: 'ok', label: 'All right. My door\'s open.' }]);
        }
        if (k === 'friend') {
          const fr = byId(S, d.friend); f.friend = fr ? fr.name : 'them';
          const lead = fr && fr.trait === 'ringleader'; text = Talk.fill(r.pick(lead ? CH.friend.lead : g.stats.trust > 0.5 ? CH.friend.close : CH.friend.cool), f);
          d.lead = !!lead;
        } else if (k === 'rule') text = r.pick(g.habits[weakest(g)] > 0.55 ? CH.rule.good : CH.rule.bad);
        else if (k === 'why') { text = Talk.say(CH.why[g.stream], g, r); g.askedWhy = true; }
        else text = Talk.say(CH[k], g, r);
        return node(S, conv, [them(g, text, exprOf(g))], CH.replies[k]);
      }
      // Your reply: a little trust, or certainty (they know you mean it), or both.
      const m = dim(S, g), s = d.subject; g.talks.n++;
      if (k === 'encourage') { nudge(g, 'trust', 0.02 * m * (1 - g.stats.trust)); if (s === 'rule') { const rl = weakest(g); g.habits[rl] = c01(g.habits[rl] + HB(0.008) * m); } }
      if (k === 'push' || k === 'warn' || k === 'firm') { nudge(g, 'certainty', 0.025 * m); if (Talk.tier(g) === 'defiant') nudge(g, 'resentment', 0.01); else nudge(g, 'defiance', -0.01 * m); }
      if (k === 'listen' || k === 'kind' || k === 'thanks') { nudge(g, 'trust', 0.03 * m * (1 - g.stats.trust)); nudge(g, 'resentment', -0.015 * m); }
      if (k === 'why') { nudge(g, 'trust', 0.01 * m); nudge(g, 'guilt', 0.05); }
      if (k === 'careful' && d.lead) nudge(g, 'certainty', 0.03);
      if (k === 'noted') nudge(g, 'trust', 0.01 * m);
      if (k === 'push' && s === 'why') nudge(g, g.stream === 'elective' ? 'guilt' : 'defiance', g.stream === 'elective' ? 0.03 : -0.01);
      node(S, conv, [them(g, Talk.say(Talk.CHAT.close, g, r), exprOf(g))], []);
    },
  },
  // They come to find you.
  confess: {
    open(S, g, conv, r) {
      const brs = g.unseen.slice(); conv.data.n = brs.length;
      const text = Talk.fill(Talk.say(Talk.APPROACH.confess.open, g, r), { what: whatOf(brs) });
      for (const br of brs) owe(S, g, br, 'confession'); conv.data.keys = brs.map(b => b.t);
      g.unseen = []; S.cur.confessions++; g.stats.guilt = c01(g.stats.guilt - 0.25);
      log(S, 'confession', `${g.name} comes to find you, and owns up to ${brs.length === 1 ? 'something you didn\'t see' : brs.length + ' things you didn\'t see'}.`, { id: g.id });
      node(S, conv, [them(g, text, 'sad')], Talk.APPROACH.confess.replies);
    },
    answer(S, g, conv, k, r) {
      // (owning up counts: a band less, for coming to you, if you say so; else it's tonight's)
      if (k === 'thank') { for (const o of g.owed) if (conv.data.keys.includes(o.t)) o.band = Math.max(0, o.band - 1); nudge(g, 'trust', 0.04 * (1 - g.stats.trust)); }
      else if (!S.ledger.includes(g.id) && tod(S) < turnsOf(S).reckoning) S.ledger.push(g.id);
      node(S, conv, [them(g, r.pick(Talk.APPROACH.confess.after[k]), 'neutral')], []);
    },
  },
  thanks: {
    open(S, g, conv, r) { g.thanked = g.correctedAt; node(S, conv, [them(g, r.pick(Talk.APPROACH.thanks.open), 'tender')], Talk.APPROACH.thanks.replies); },
    answer(S, g, conv, k, r) { if (k === 'warm') nudge(g, 'trust', 0.03 * (1 - g.stats.trust)); else nudge(g, 'certainty', 0.01); node(S, conv, [them(g, r.pick(Talk.APPROACH.thanks.after[k]), 'content')], []); },
  },
  ask: {
    open(S, g, conv, r) {
      const a = r.pick(Talk.APPROACH.ask.asks); conv.data.ask = a.k; conv.data.fair = a.fair; g.askedDay = S.day;
      node(S, conv, [them(g, Talk.fill(a.text, { duty: (House.room(g.duty) || {}).label || 'duty' }), exprOf(g))], Talk.APPROACH.ask.replies);
    },
    answer(S, g, conv, k, r) {
      const fair = conv.data.fair, A = Talk.APPROACH.ask.after;
      if (k === 'yes') { nudge(g, 'trust', (fair ? 0.03 : 0.02) * (1 - g.stats.trust)); if (!fair) { nudge(g, 'certainty', -0.04); nudge(g, 'defiance', 0.02); } }
      else { if (fair) { nudge(g, 'trust', -0.02); nudge(g, 'resentment', 0.01); } else nudge(g, 'certainty', 0.03); }
      S.cur.asked++; if (k === 'yes') S.cur.granted++;
      node(S, conv, [them(g, r.pick(A[(k === 'yes' ? 'yes' : 'no') + (fair ? 'Fair' : 'Unfair')]), k === 'yes' ? 'happy' : 'sulk')], []);
    },
  },
  complain: {
    open(S, g, conv, r) {
      const o = byId(S, conv.data.other), key = conv.data.key, A = Talk.APPROACH.complain;
      node(S, conv, [them(g, Talk.fill(r.pick(A.open), { other: o.name, doing: A.doing[key] || A.doing.any }), 'neutral')], A.replies);
    },
    answer(S, g, conv, k, r) {
      const o = byId(S, conv.data.other);
      if (k === 'look') {
        const found = o && o.present ? o.unseen.filter(b => b.key === conv.data.key) : [];
        for (const br of found) owe(S, o, br, 'evidence');
        if (o) o.unseen = o.unseen.filter(b => !found.includes(b));
        log(S, 'told', found.length ? `You look into what ${g.name} told you: ${o.name} has ${found.length === 1 ? 'something' : found.length + ' things'} to answer for.` : `You look into what ${g.name} told you about ${o ? o.name : 'them'}: nothing to it.`, { id: o && o.id });
        nudge(g, 'trust', 0.01);
      } else { nudge(g, 'trust', -0.01); nudge(g, 'certainty', 0.01); }
      node(S, conv, [them(g, r.pick(Talk.APPROACH.complain.after[k]), 'neutral')], []);
    },
  },
  test: {
    open(S, g, conv, r) { g.tested = true; node(S, conv, [them(g, Talk.fill(r.pick(Talk.APPROACH.test.open), { duty: (House.room(g.duty) || {}).label || 'duty' }), 'defiant')], Talk.APPROACH.test.replies); },
    answer(S, g, conv, k, r) {
      if (k === 'firm') { nudge(g, 'certainty', 0.05); if (g.stats.defiance > 0.6) nudge(g, 'resentment', 0.01); else nudge(g, 'defiance', -0.02); }
      else if (k === 'explain') { nudge(g, 'certainty', 0.03); nudge(g, 'trust', 0.02 * (1 - g.stats.trust)); }
      else { nudge(g, 'certainty', 0.01); nudge(g, 'trust', 0.01); }
      node(S, conv, [them(g, r.pick(Talk.APPROACH.test.after[k]), 'neutral')], []);
    },
  },
  // Intake: the evening they arrive, across your desk. What they say tells you how they come in: defiant or not, trusting or not, guilty,
  // honest; you set the tone, go over their Accord, hear why they're here and what they'll find hardest, settle their term, and decide
  // their induction (a spanking to start them off, so they know it's real, or none).
  intake: {
    open(S, g, conv, r) {
      const I = Talk.INTAKE, lvD = Talk.lv(g.stats.defiance, 0.3, 0.55), line = r.pick(I.open[g.stream][lvD]);
      note(g, S, line);
      node(S, conv, [them(g, line, exprOf(g))], [{ k: 'warm', label: 'Welcome them warmly', act: true }, { k: 'firm', label: 'Firm and businesslike', act: true }, { k: 'strict', label: 'Strict, from the start', act: true }], 'How do you begin?');
    },
    answer(S, g, conv, k, r) {
      const I = Talk.INTAKE, d = conv.data; d.step = (d.step || 0) + 1;
      if (d.step === 1) {
        if (k === 'warm') { nudge(g, 'trust', 0.04 * (1 - g.stats.trust)); nudge(g, 'certainty', -0.02); }
        if (k === 'firm') nudge(g, 'certainty', 0.03);
        if (k === 'strict') { nudge(g, 'certainty', 0.06); nudge(g, 'trust', -0.03); if (g.stats.trust < 0.45) nudge(g, 'resentment', 0.03); }
        const t = I.tone[k], reply = r.pick(t[Talk.tier(g)] || t.wary);
        const A = g.accord, imps = A.implements.map(x => x === 'hand' ? 'the hand' : 'the ' + x), list = imps.length > 1 ? imps.slice(0, -1).join(', ') + ' and ' + imps[imps.length - 1] : imps[0];
        const limits = `It allows ${list}; ${A.witnessed ? 'where others can see, if that\'s where it happens' : 'always in private'}${A.held ? '; and being held after, if you want it' : ''}.`;
        const ac = g.stats.defiance >= 0.55 ? I.accord.dhi : I.accord[Talk.lv(g.stats.trust, 0.45, 0.6)], line = r.pick(ac);
        note(g, S, line);
        return node(S, conv, [you(t.you), them(g, reply, exprOf(g)), you(Talk.fill(I.accord.you, { limits })), them(g, line, exprOf(g))],
          [{ k: 'careful', label: 'Go through it properly, line by line', act: true }, { k: 'brief', label: 'Any questions? No? Good.' }]);
      }
      if (d.step === 2) {
        if (k === 'careful') nudge(g, 'trust', (g.stats.trust < 0.45 ? 0.05 : 0.03) * (1 - g.stats.trust));
        const why = g.stream === 'elective' ? I.why.elective[g.profile.reasons[0]] || I.why.elective.habits : I.why.referred[Talk.lv(g.stats.defiance, 0.4, 0.6)];
        const line = Talk.fill(r.pick(why), { origin: g.stream === 'referred' ? `It was this or ${Talk.origin(g)}.` : '' }).trim();
        note(g, S, line);
        return node(S, conv, [you('So. Tell me why you\'re here.'), them(g, line, exprOf(g))], [{ k: 'accept', label: 'Thank you for being honest.' }, { k: 'press', label: 'And what do you want out of it?' }]);
      }
      if (d.step === 3) {
        const lines = [];
        if (k === 'press') { lines.push(them(g, g.stats.defiance >= 0.55 ? r.pick(['To get out the other end.', 'For it to be over.']) : g.stream === 'elective' ? r.pick(['To come out better than I went in.', 'To stop letting myself down.']) : r.pick(['A clean slate.', 'To not end up back in front of the officer.']), exprOf(g))); if (g.stats.defiance >= 0.55) nudge(g, 'resentment', 0.01); else nudge(g, 'trust', 0.01); }
        const honest = g.habits.honest >= 0.3 && g.stats.defiance < 0.6, rl = weakest(g), rs = Talk.RULE_SAY[rl];
        const line = Talk.fill(r.pick(honest ? I.hardest.honest : I.hardest.evasive), { rule: rs, Rule: rs[0].toUpperCase() + rs.slice(1) });
        note(g, S, line);
        lines.push(you('What will you find hardest here?')); lines.push(them(g, line, exprOf(g)));
        // Their term: told (referred: the officer set it), or theirs to choose (elective).
        if (g.stream === 'referred') {
          const w = g.term.weeks, tl = r.pick(I.term.told[Talk.lv(g.stats.defiance, 0.35, 0.55)]);
          lines.push(you(`The officer has set your term at ${w} weeks.`)); lines.push(them(g, Talk.fill(tl, { weeks: w }), exprOf(g)));
          return node(S, conv, lines, [{ k: 'agree', label: 'Then let\'s make them count.' }]);
        }
        const six = g.stats.trust >= 0.65 || g.stats.guilt >= 0.6; d.pick = six ? 6 : 4;
        const tl = r.pick(six ? I.term.six : I.term.four); note(g, S, tl);
        lines.push(you('How long are you staying with us: four weeks, or six?')); lines.push(them(g, tl, exprOf(g)));
        return node(S, conv, lines, [{ k: 'agree', label: `${d.pick} weeks it is.` }, { k: 'other', label: six ? 'Let\'s start with four, and see.' : 'I\'d suggest six.' }]);
      }
      if (d.step === 4) {
        const lines = [];
        if (g.stream === 'elective') {
          let w = d.pick;
          if (k === 'other') { const want = d.pick === 4 ? 6 : 4; if (want === 4 || r.chance(c01(g.stats.trust))) { w = want; lines.push(them(g, w === 6 ? 'Six, then. Okay.' : 'Four. Fair enough.', 'neutral')); } else lines.push(them(g, 'I\'d rather start with four, if that\'s all right.', 'neutral')); }
          setTerm(S, g, w);
        }
        return node(S, conv, lines, [{ k: 'i2', label: 'An induction: Moderate (the house\'s usual)', act: true }, { k: 'i1', label: 'An induction: Light', act: true }, { k: 'i3', label: 'An induction: Firm', act: true }, { k: 'i0', label: 'No induction: the talk is enough', act: true }], 'Their induction: what do they need, to start?');
      }
      // Their induction, said.
      const band = +k.slice(1); d.band = band;
      const I2 = I.induct, reply = band ? r.pick(I2[Talk.tier(g)]) : Talk.say(I2.none, g, r);
      node(S, conv, [you(I2.you[band]), them(g, reply, band ? (Talk.tier(g) === 'defiant' ? 'defiant' : 'sad') : 'neutral')], []);
    },
    close(S, g, conv, r) {
      g.welcome = { done: true, band: conv.data.band || 0, day: S.day }; S.cur.intakes++;
      log(S, 'intake', `${g.name}'s intake: ${g.term.weeks} weeks; ${conv.data.band ? `a ${Engine.BANDS[conv.data.band].label} induction` : 'no induction'}.`, { id: g.id });
      if (conv.data.band) induct(S, g, conv.data.band, conv.live, r);
      else { inducted(S, g, null); resume(S, g, r); }
    },
  },
  // Two weeks before their term ends: stay on, or go as planned. An elective chooses (you can ask them to stay); for a referred guest you
  // recommend to the officer: signed off on time, or another fortnight. Twelve weeks at most.
  review: {
    open(S, g, conv, r) {
      const R = Talk.REVIEW, h = meanHabit(g), cap = g.term.weeks >= TERMS.cap; let state, line, choices;
      if (g.stream === 'elective') {
        state = cap ? 'ready' : g.stats.trust < 0.5 || g.stats.resentment > 0.35 ? 'unhappy' : g.stats.trust >= 0.6 && h < WELL - 0.02 ? 'wants' : 'ready';
        line = r.pick(R.elective[state]); choices = R.replies.elective[state];
      } else { state = h >= 0.55 ? 'good' : 'poor'; line = r.pick(R.referred[state]); choices = R.replies.referred; }
      if (cap) choices = choices.filter(c => c.k === 'finish' || c.k === 'signoff');
      conv.data.state = state;
      node(S, conv, [you(R.you), them(g, line, exprOf(g))], choices, cap ? 'Twelve weeks is the most anyone stays.' : null);
    },
    answer(S, g, conv, k, r) {
      const A = Talk.REVIEW.after; let line;
      if (k === 'extend') { extend(S, g); nudge(g, 'trust', 0.02); line = r.pick(A.extend); }
      else if (k === 'finish') line = r.pick(A.finish);
      else if (k === 'ask') { if (r.chance(c01(g.stats.trust * 0.9 - g.stats.resentment))) { extend(S, g); nudge(g, 'resentment', 0.02); line = r.pick(A.askYes); } else { nudge(g, 'resentment', 0.04); nudge(g, 'trust', -0.02); line = r.pick(A.askNo); } }
      else if (k === 'signoff') { nudge(g, 'trust', 0.03); g.term.signedOff = meanHabit(g); line = r.pick(A.signoff); }
      else if (k === 'require') { extend(S, g); nudge(g, 'resentment', 0.06); nudge(g, 'certainty', 0.03); if (g.stats.defiance > 0.5) nudge(g, 'defiance', 0.02); line = Talk.say(A.require, g, r); }
      node(S, conv, [them(g, line, exprOf(g))], []);
    },
    close(S, g, conv, r) { g.term.reviewed = S.day; S.cur.reviews++; resume(S, g, r); },
  },
  // Their last day: a word before they go.
  leaving: {
    open(S, g, conv, r) {
      const L = Talk.LEAVING, h = meanHabit(g), how = settled(g) ? 'well' : h < 0.5 || g.stats.trust < 0.4 ? 'poor' : 'fair';
      conv.data.how = how;
      node(S, conv, [you(L.you), them(g, r.pick(L[how][g.stream] || L[how].any), how === 'well' ? 'tender' : how === 'poor' ? 'sulk' : 'neutral')], L.replies);
    },
    answer(S, g, conv, k, r) { node(S, conv, [them(g, r.pick(Talk.LEAVING.after[k]), 'content')], []); },
    close(S, g, conv, r) { depart(S, g, true); },
  },
  // The staff: what they've seen, what they think, and whether you'd have them keep an eye on someone.
  cook: {
    open(S, g, conv, r) {
      const T = Talk.STAFF.cook, gs = S.guests.filter(x => x.present);
      const sus = gs.slice().sort((a, z) => ((z.today.kitchen || 0) * 3 + (1 - z.habits.kitchen)) - ((a.today.kitchen || 0) * 3 + (1 - a.habits.kitchen)))[0];
      const good = gs.filter(x => x.team === 'kitchen').sort((a, z) => z.habits.diligent - a.habits.diligent)[0];
      conv.data.who = sus && sus.id;
      const lines = [them(null, r.pick(T.open))];
      if (sus && (sus.today.kitchen || sus.habits.kitchen < 0.45)) lines.push(them(null, Talk.fill(r.pick(T.larder), { who: sus.name })));
      if (good) lines.push(them(null, Talk.fill(r.pick(T.good), { who: good.name })));
      lines.push(them(null, r.pick((S.mess.kitchen || 0) > 0.5 ? T.mess.hi : T.mess.lo)));
      node(S, conv, lines, sus ? T.replies.map(c => Object.assign({}, c, { label: Talk.fill(c.label, { who: sus.name }) })) : [T.replies[1]]);
    },
    answer(S, g, conv, k, r) { if (k === 'watch') S.cook.watch = { id: conv.data.who, until: S.t + 24 * H }; node(S, conv, [them(null, r.pick(Talk.STAFF.cook.after[k]))], []); },
  },
  steward: {
    open(S, g, conv, r) {
      const T = Talk.STAFF.steward, book = conv.data.book || [], gs = S.guests.filter(x => x.present);
      const counts = {}; for (const b of book) counts[b.id] = (counts[b.id] || 0) + 1;
      const most = Object.keys(counts).sort((a, z) => counts[z] - counts[a])[0], ranked = gs.filter(x => x.habits.quiet < 0.55 || counts[x.id]).sort((a, z) => ((counts[z.id] || 0) + (1 - z.habits.quiet) * (TRAITS[z.trait].tempt.noise || 1)) - ((counts[a.id] || 0) + (1 - a.habits.quiet) * (TRAITS[a.trait].tempt.noise || 1))), worry = ranked.length && r.chance(0.7) ? r.pick(ranked.slice(0, 3)) : null;
      conv.data.who = worry && worry.id;
      const lines = [them(null, r.pick(T.open)), them(null, book.length === 1 ? Talk.fill(r.pick(T.one), { who: (byId(S, most) || {}).name }) : book.length ? Talk.fill(r.pick(T.busy), { n: book.length, who: (byId(S, most) || {}).name }) : r.pick(T.quiet))];
      if (worry) lines.push(them(null, Talk.fill(r.pick(T.worry), { who: worry.name })));
      node(S, conv, lines, worry ? T.replies.map(c => Object.assign({}, c, { label: Talk.fill(c.label, { who: worry.name }) })) : [T.replies[1]]);
    },
    answer(S, g, conv, k, r) { if (k === 'watch') S.steward.watch = { id: conv.data.who, until: S.t + 26 * H }; node(S, conv, [them(null, r.pick(Talk.STAFF.steward.after[k]))], []); },
  },
  deputy: {
    open(S, g, conv, r) {
      const T = Talk.STAFF.deputy, since = S.t - 60 * H, who = {};
      let caught = 0, served = 0;
      for (const e of S.log) if (e.t >= since && (e.kind === 'deputy' || e.kind === 'caught' || e.kind === 'cook') && e.id) { caught++; who[e.id] = (who[e.id] || 0) + 1; }
      for (const d of S.days.slice(-2).concat([S.cur])) served += d.deputy || 0;
      const order = Object.keys(who).filter(id => byId(S, id) && byId(S, id).present).sort((a, z) => who[z] - who[a]);
      const name = id => (byId(S, id) || {}).name, owed = S.guests.filter(x => x.present && x.owed.length).map(x => x.name);
      conv.data.trouble = order[0]; conv.data.second = order[1];
      const f = { caught, served, trouble: name(order[0]) || 'nobody in particular', second: name(order[1]) || '', owed: owed.length > 1 ? owed.slice(0, -1).join(', ') + ' and ' + owed[owed.length - 1] + ' still owe' : owed[0] + ' still owes' };
      const lines = [them(null, r.pick(T.open)), them(null, Talk.fill(r.pick(caught > 4 && order[0] ? T.summary : T.quiet), f))];
      if (owed.length) lines.push(them(null, Talk.fill(r.pick(T.owed), f)));
      conv.data.f = f;
      node(S, conv, lines, order[0] ? T.replies : [T.replies[1]]);
    },
    answer(S, g, conv, k, r) {
      const T = Talk.STAFF.deputy;
      if (k === 'more') return node(S, conv, [them(null, Talk.fill(r.pick(conv.data.second ? T.more : [T.more[0]]), conv.data.f)), them(null, r.pick(T.after.more))], []);
      node(S, conv, [them(null, r.pick(T.after.thanks))], []);
    },
  },
};
// What they said at intake, kept in their file.
function note(g, S, text) { (g.notes = g.notes || []).push({ day: S.day, text }); }

// ── Terms (docs/design.md, Terms): a referred guest's set by the officer (4, 6 or 8 weeks), an elective's chosen at intake (4 or 6);
// reviewed two weeks before the end, when it may be extended by a fortnight (12 weeks at most). Arrivals and departures are on Sundays:
// leavers are seen in your study once you're back at 16:00 and go by 17:45; newcomers arrive at 17:00 and are seen at the Reckoning, on
// the bench with whoever's waiting for it. Beds open only as terms end (or someone walks out); the waiting list fills them, more of them
// electives the better the house's standing. ──
const TERMS = { referred: [[4, 0.5], [6, 0.3], [8, 0.2]], elective: 4, cap: 12, leaveBy: 17 * H + 45 * M, arrive: 17 * H, perSunday: 4 };
function setTerm(S, g, weeks) { const from = g.term && g.term.from != null ? g.term.from : g.arrived - 1; g.term = Object.assign(g.term || {}, { weeks, from, ends: from + 7 * weeks }); }
function extend(S, g) { setTerm(S, g, Math.min(TERMS.cap, g.term.weeks + 2)); g.term.extended = (g.term.extended || 0) + 1; S.cur.extended++; log(S, 'term', `${g.name}'s term: extended to ${g.term.weeks} weeks.`, { id: g.id }); }
function firstTerm(S, g, r) {
  g.term = { from: g.arrived - 1 };
  setTerm(S, g, g.stream === 'referred' ? r.weighted(TERMS.referred) : g.stats.trust >= 0.65 || g.stats.guilt >= 0.6 ? 6 : TERMS.elective);
}
// Called to the bench for something other than a correction: intake, a review, leaving (kind). The bench's six seats don't limit it.
function callFor(S, g, kind) { if (g.state !== 'routine' && g.state !== 'dinner' && g.state !== 'eating') return false; callIn(S, g, 10); g.report.kind = kind; return true; }
// 16:00 on a Sunday (you're back): today's leavers to the bench, to see you before they go.
function sundayLeavers(S, r) {
  for (const g of S.guests) if (g.present && g.term && g.term.ends <= S.day && !g.leaving) { g.leaving = true; g.graceUntil = 1e15; if (!callFor(S, g, 'leaving')) g.leaveLater = true; log(S, 'leaving', `${g.name}'s last day: to the bench, to see you before they go.`, { id: g.id }); }
}
// 17:45: whoever's leaving and wasn't seen goes anyway.
function leaversGo(S, r) { for (const g of S.guests) if (g.present && g.leaving && !(S.player.busy && S.player.busy.id === g.id)) depart(S, g, false); }
function depart(S, g, seen) {
  dropFromQueue(S, g); g.present = false; g.talking = false;
  const h = +meanHabit(g).toFixed(3), well = settled(g);
  S.completed.push({ id: g.id, name: g.name, day: S.day, stream: g.stream, weeks: g.term.weeks, habit: h, trust: +g.stats.trust.toFixed(3), well, signedOffPoor: g.term.signedOff != null && g.term.signedOff < 0.5 });
  S.cur.completed++; if (well) S.cur.completedWell++;
  log(S, 'departed', `${g.name} leaves the Hold after ${g.term.weeks} weeks${seen ? '' : ', without a word from you'}: ${well ? 'settled' : h >= 0.45 ? 'better than they came' : 'not much changed'}.`, { id: g.id });
}
// 17:00 on a Sunday: newcomers, at the front door, into the empty beds (up to the house's size: 6, 9 from the first week, then 12).
function arrivals(S, r) {
  const present = S.guests.filter(g => g.present && !g.leaving).length;
  const want = S.grow ? (S.day < 7 ? INTAKE.start : S.day < 14 ? 9 : INTAKE.cap) : S.size;
  // (no more than there are beds for: a leaver who hasn't gone yet, with you in the study say, still has theirs)
  const taken = new Set(S.guests.filter(o => o.present).map(o => o.bed)), beds = House.USES.filter(u => u.use === 'bed' && !taken.has(u.id)).length;
  const n = Math.max(0, Math.min(TERMS.perSunday, want - present, beds)); if (!n) return;
  const st = S.standing.slice(-7), avg = st.length ? st.reduce((a, x) => a + x, 0) / st.length : 50, pEl = clamp(0.2 + 0.6 * avg / 100, 0.25, 0.75);
  const group = [];
  for (let k = 0; k < n; k++) {
    const g = arrive(S, r, r.chance(pEl) ? 'elective' : 'referred');
    const i = S.guests.findIndex(x => !x.present); if (i >= 0) S.guests[i] = g; else S.guests.push(g);
    newcomer(S, g, r); group.push(g);
    log(S, 'arrived', `${g.name} arrives: ${g.stream}, ${TRAITS[g.trait].label.toLowerCase()}.`, { id: g.id });
  }
  if (group.length >= 2) for (let k = 0; k + 1 < group.length; k += 2) { group[k].friends.push(group[k + 1].id); group[k + 1].friends.push(group[k].id); }
}
// A newcomer: in at the front door, a night's grace (nothing counts until the next morning), and an intake to come.
function newcomer(S, g, r) {
  const door = House.openNear(18.5, 17.4, 'hall');
  Object.assign(g, { x: door.x, y: door.y, room: 'hall', path: [], goal: null, arrived: S.day + 1, graceUntil: S.t - tod(S) + 31 * H, welcome: { due: true } });
  if (g.stream === 'referred' || !g.term) firstTerm(S, g, r);
}
const reviewDue = (S, g) => dowOf(S) === 6 && g.present && g.term && !g.leaving && g.term.ends - 14 === S.day && g.term.reviewed !== S.day && (!g.welcome || g.welcome.done) && tod(S) >= turnsOf(S).bench;
const grace = (S, g) => g.graceUntil && S.t < g.graceUntil;
// The evening's bench on a Sunday: the newcomers, for their intake, and anyone due a review.
function sundayBench(S, r) {
  for (const g of S.guests) if (g.present && g.welcome && g.welcome.due && !g.welcome.done) callFor(S, g, 'intake');
  for (const g of S.guests) if (reviewDue(S, g)) callFor(S, g, 'review');
}
// Lights out: an intake never held is a quick word from the Night Steward (no induction); a review never held keeps the term as it is.
const intakesLeft = S => !!S.player.busy || S.guests.some(g => g.present && g.welcome && g.welcome.due && !g.welcome.done);
function sundayLate(S, r) {
  for (const g of S.guests) if (g.present && g.welcome && g.welcome.due && !g.welcome.done) { g.welcome = { done: true, band: 0, day: S.day, missed: true }; nudge(g, 'trust', -0.03); inducted(S, g, null); log(S, 'intake', `You never saw ${g.name} for their intake.`, { id: g.id }); }
  for (const g of S.guests) if (g.present && g.term && g.term.ends - 14 === S.day && g.term.reviewed !== S.day) g.term.reviewed = S.day;
}

// ── The induction: a spanking that's no punishment, for nothing done (so the fairness count leaves it alone), to start them off knowing it's
// real. Its fit is judged against what they came in needing: Light for the compliant, Moderate for most, Firm for the defiant. Right, and
// they're sure of the house from the start (certainty up, defiance down); too light, they'll test you; too hard, they resent it. None: an
// elective who came for it is let down a little; a defiant guest starts out cocky. ──
const inductionNeed = g => 1 + (g.stats.defiance >= 0.3 ? 1 : 0) + (g.stats.defiance >= 0.55 ? 1 : 0);
function induct(S, g, band, live, r) {
  const c = { band, key: 'induction', all: [] };
  g.state = 'correcting'; stage(S, g, 'otk');
  begin(S, g, c, 'warden', { live, walk: true, station: 'study', induction: true, place: 'otk' }, r);
}
function inducted(S, g, reached, word) {
  const need = inductionNeed(g);
  let q;
  if (reached == null) {
    q = 'none';
    if (g.stream === 'elective' && ['release', 'guilt'].includes(g.profile.reasons[0])) nudge(g, 'trust', -0.03);
    if (g.stats.defiance > 0.4) nudge(g, 'defiance', 0.03);
  } else if (word) { q = 'word'; nudge(g, 'trust', -0.01); }
  else {
    const d = reached - need; q = d === 0 ? 'fair' : d < 0 ? 'under' : 'over';
    if (q === 'fair') { g.certainty = Math.max(g.certainty, 0.75); nudge(g, 'defiance', -0.06); nudge(g, 'trust', 0.03 * (1 - g.stats.trust)); }
    if (q === 'under') { g.certainty = Math.max(g.certainty, 0.55); nudge(g, 'defiance', 0.02); }
    if (q === 'over') { g.certainty = Math.max(g.certainty, 0.8); nudge(g, 'resentment', 0.06 * Math.abs(d)); nudge(g, 'trust', -0.04 * Math.abs(d)); }
  }
  S.cur.inductions[q] = (S.cur.inductions[q] || 0) + 1;
  return q;
}

// ── Someone comes to find you: to own up, to thank you, to ask for something, to tell on someone, to test you. When you're about, free,
// and it's not a timed block; one at a time, each at most every few hours. ──
function approachTopic(S, g, b) {
  if (g.unseen.length && g.stats.guilt > 0.5) return ['confess', 0.05];
  if (g.lastQ === 'fair' && g.correctedAt && S.t - g.correctedAt < 4 * H && g.thanked !== g.correctedAt && g.stats.trust > 0.6) return ['thanks', 0.02];
  if (g.stream === 'referred' && !g.tested && S.day - g.arrived <= 10 && g.stats.defiance > 0.35 && g.stats.defiance < 0.8) return ['test', 0.008];
  if ((g.askedDay || -9) < S.day - 2 && g.stats.trust > 0.45) return ['ask', 0.004];
  if ((g.complainedDay || -9) < S.day - 2 && (g.stats.resentment > 0.2 || g.trait === 'sneak')) {
    const o = S.guests.find(o => o !== g && o.present && o.unseen.length && !o.friends.includes(g.id));
    if (o) return ['complain', 0.004, o];
  }
  return null;
}
function approachStep(S, g, b, r, changed) {
  const P = S.player, A = g.approach;
  if (changed || S.t > A.until || P.who !== 'warden' || P.asleep || g.state !== 'routine' || g.breach) { g.approach = null; resume(S, g, r); return false; }
  const d = Math.hypot(g.x - P.x, g.y - P.y);
  if (d <= 1.6 && !P.busy && !P.path.length) { openTalk(S, g, A.topic, r, A.data); return true; }
  // (a fresh route when they've none, or you've moved on from where they were headed: not on the stairs, where it'd turn them back)
  const onFlight = g.path.some(q => q.flight) || g.room === 'stairs' && House.stairHeight(g.x, g.y) != null;
  const moved = !A.to || A.to.room !== P.room || Math.hypot(A.to.x - P.x, A.to.y - P.y) > 2;
  if (!g.path.length || (S.t - (A.routed || 0) > 30 && moved && !onFlight)) { A.to = { x: P.x, y: P.y, room: P.room }; const pt = House.openNear(P.x + (g.x < P.x ? -0.9 : 0.9), P.y, P.room); walkTo(g, Object.assign({}, pt, { room: P.room })); A.routed = S.t; }
  return true;
}

// ── Overheard: guests talk to each other; you catch it near enough (in the room, or next door through the doorway). Out of your sight they
// say what they think (plans, grumbles); with you there, they mind themselves. A plan overheard is noted for you. ──
function chatter(S, b, dt, r) {
  const P = S.player; if (P.who !== 'warden' || P.asleep || P.busy || b.kind === 'night') return;
  for (const g of S.guests) {
    if (!g.present || g.state !== 'routine' || g.talking || g.breach || g.path.length || Math.hypot(g.x - P.x, g.y - P.y) > 8) continue;
    if (S.t - (g.saidAt || -1e9) < 12 * M) continue;
    const o = S.guests.find(o => o !== g && o.present && o.room === g.room && o.state === 'routine' && !o.talking && Math.hypot(o.x - g.x, o.y - g.y) < 2.6);
    if (!o || !r.chance(0.08 * dt / M)) continue;
    const near = g.room === P.room || (House.rooms(g.room, P.room) || []).length === 2; if (!near) continue;
    const seen = House.sees(g, P), Ch = Talk.CHATTER, u = urges(S, g, b), top = Object.keys(u).filter(k => Ch.plan[k]).sort((a, z) => u[z] - u[a])[0];
    let text, kind = 'chat', plan = null;
    if (seen) text = g.stats.defiance > 0.5 && r.chance(0.4) ? r.pick(Ch.hushed) : g.stats.trust > 0.6 ? r.pick(Ch.warm) : r.pick(Ch.banter);
    else if (top && u[top] > 0.003 && !grace(S, g)) { text = r.pick(Ch.plan[top]); kind = 'plan'; plan = top; }
    else if (g.stream === 'referred' && o.stream === 'elective' && g.stats.defiance > 0.45 && r.chance(0.5)) { text = r.pick(Ch.clash); kind = 'clash'; }
    else if (g.stats.resentment > 0.3 || g.stats.trust < 0.4) { text = r.pick(Ch.grumble); kind = 'grumble'; }
    else text = r.pick(g.stats.trust > 0.6 ? Ch.warm : Ch.banter);
    g.saidAt = S.t; S.chatter.push({ t: S.t, id: g.id, to: o.id, text, kind }); if (S.chatter.length > 12) S.chatter.shift();
    if (kind === 'clash' && r.chance(0.6)) { S.chatter.push({ t: S.t + 2, id: o.id, to: g.id, text: r.pick(Ch.clashBack), kind: 'clash' }); o.saidAt = S.t; }
    if (plan) { S.cur.overheard++; g.overheard = { key: plan, t: S.t }; log(S, 'overheard', `You overhear ${g.name}, to ${o.name}: “${text}”`, { id: g.id, key: plan }); }
  }
}

// ── What's on screen ──
function view(S) {
  return {
    clock: clock(S), block: block(S).label, t: S.t,
    player: { who: S.player.who, lunch: !!S.player.lunch, x: S.player.x, y: S.player.y, room: S.player.room, busy: S.player.busy ? S.player.busy.id : null, asleep: S.player.asleep, pose: playerPose(S),
      station: S.player.busy && S.player.busy.station ? (st => ({ room: st.room, otk: st.otk.label, over: st.over ? st.over.label : null, place: S.player.busy.x && S.player.busy.x.place || 'otk' }))(House.STATIONS[S.player.busy.station]) : null },
    steward: { on: S.steward.on, who: S.steward.who, x: S.steward.x, y: S.steward.y, room: S.steward.room, doing: S.steward.doing, asleep: !!S.steward.asleep },
    cook: { on: S.cook.on, who: S.cook.who, away: S.cook.away, x: S.cook.x, y: S.cook.y, room: S.cook.room, doing: S.cook.doing },
    deputy: { on: S.deputy.on, x: S.deputy.x, y: S.deputy.y, room: S.deputy.room, seeing: S.deputy.busy ? (byId(S, S.deputy.busy.id) || {}).name : null }, who: S.player.who, inCharge: inCharge(S), offMode: S.offMode,
    weekday: WEEK[calDow(S)], slots: slotsFor(S).map(hhmm),
    track: S.guests.filter(g => g.present && g.track).map(g => ({ id: g.id, name: g.name, where: ZONE_LABEL(g.track.zone), ok: !(g.away && g.away.pinged), log: g.log.filter(x => !x.seen).length })),
    phone: S.phone.slice(-8).reverse().map(p => Object.assign({}, p, { mins: (S.t - p.t) / M, still: !!(byId(S, p.id) && byId(S, p.id).away && byId(S, p.id).away.pinged) })),
    guests: S.guests.filter(g => g.present).map(g => ({ team: g.team ? TEAMS[g.team].label : null, duty: g.duty, id: g.id, name: g.name, x: g.x, y: g.y, room: g.room, state: g.state, markers: markers(S, g), pose: poseOf(g),
      wait: g.wait && g.state === 'waiting' ? { queue: g.wait.queue, mins: (S.t - g.wait.since) / M, of: patience(g, S) / M, band: waitBand(S, g), kind: g.wait.kind } : null,
      report: g.report && g.state === 'reporting' ? { to: g.report.to, left: (g.report.deadline - S.t) / M } : null,
      owed: g.owed.map(o => ({ key: o.key, band: o.band })), breach: g.breach && !g.breach.hidden ? g.breach.key : null, startled: S.t - (g.startleAt || -1e9) < 45 })),
    mess: Object.assign({}, S.mess),
    queues: { warden: S.queues.warden.slice() }, ledger: S.ledger.slice(), today: S.cur,
    appts: S.appts.map(a => ({ id: a.id, name: (byId(S, a.id) || {}).name, at: hhmm(a.at) })).sort((a, z) => a.at < z.at ? -1 : 1),
    sanctions: S.guests.filter(g => g.present && g.sanction && !g.sanction.post).map(g => ({ id: g.id, name: g.name, kind: g.sanction.kind, label: g.sanction.chore ? CHORES.find(x => x.key === g.sanction.chore).label : SANCTIONS[g.sanction.kind].label, at: hhmm(g.sanction.at), state: g.sanction.state })),
    rota: S.rota.map(id => (byId(S, id) || {}).name), bench: benchCount(S), tonight: tonight(S), book: S.book.length, reported: S.reported,
    after: S.player.busy && S.player.busy.kind === 'after' && !S.player.busy.chosen ? S.player.busy.id : null,
    decide: S.player.busy && S.player.busy.kind === 'decide' ? (g => g && { id: g.id, name: g.name, owed: g.owed.map(o => ({ key: o.key, label: BREACHES[o.key].label, band: o.band, how: o.how })), band: (caseOf(g) || {}).band, usual: decideFor(S, g), accord: g.accord })(byId(S, S.player.busy.id)) : null,
    hearing: S.player.busy && S.player.busy.kind === 'hearing' ? S.player.busy.id : null,
    account: S.player.busy && S.player.busy.account ? (a => ({ text: a.text, kind: a.kind, state: a.state, said: a.said || null, pressed: !!a.pressed, log: !!a.log && !a.logged }))(S.player.busy.account) : null,
    talk: S.player.busy && S.player.busy.kind === 'talk' ? (c => ({ id: c.id, staff: c.staff, name: c.name, topic: c.topic, n: c.n, lines: c.lines, choices: c.choices, prompt: c.prompt, done: c.done, then: c.data.then || null }))(S.player.busy.conv) : null,
    afterQ: S.player.busy && S.player.busy.kind === 'after' ? S.player.busy.q || null : null,
    chatter: S.chatter.filter(c => S.t - c.t < 12 && c.t <= S.t).map(c => Object.assign({}, c)),
    approach: (g => g ? { id: g.id, topic: g.approach.topic } : null)(S.guests.find(g => g.present && g.approach)),
    verdict: S.verdict, sunday: dowOf(S) === 6 ? { leaving: S.guests.filter(g => g.present && g.leaving).map(g => g.name), intakes: S.guests.filter(g => g.present && g.welcome && !g.welcome.done).map(g => g.name) } : null,
  };
}

const api_ = { nextFree, dayAnswer, tonightLoad, paused, redNeed, urges, TERMS, SEASON, TOPICS, inductionNeed, meanHabit, weakest, revive, working, idleAt, decideFor, turnsOf, slotsFor, wardenOn, deputyOn, inCharge, dowOf, calDow, poseOf, nextFree, benchCount, setTempt, medianWait, allowed, outOfPlace, zoneOf, create, step, api, view, clock, block, hhmm, markers, patience, waitBand, riskFor, caseOf, byId, R };
if (typeof module !== 'undefined' && module.exports) module.exports = api_;
root.Sim = api_;
})(typeof window !== 'undefined' ? window : globalThis);
