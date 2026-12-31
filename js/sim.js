// Linden Hold: the simulation. Plain JSON state (but for each guest's engine profile, rebuilt on load), stepped in game seconds; it runs
// the same in Node (tools/simulate.js, the tests) and the browser (debug.html). docs/design.md is the reasoning; js/content.js the numbers.
//
// What it runs: eight guests on the timetable, tempted where you aren't; you (the Warden), moved by a controller (a bot, or the debug view's
// input); the bench outside your suite; location bracelets that ping your tablet (nobody on the estate has a phone); the Night Steward, on duty while you sleep; and the
// day's turning points (lunch, 18:00, the Reckoning, lights out, the night). Your corrections take as long as the engine says a fair one does (js/play.js), unless the controller plays them live and
// calls finish() itself.
//
//   const S = Sim.create({ seed, guests? (n, default 6), grow? (default true) })
//   Sim.step(S, dt, ctl?) (ctl(S, api) is asked what you do, every step) · Sim.api(S) → the commands: goTo(pt) · smack(id) · here(id, {live})
//   · report(id) (go and wait: the bench now) · writeUp(id) (see me tonight: the bench at 19:00, after an hour's dinner) · praise(id) · serve(id, {live}) · finish(id, result) · word(id)
//   Sim.view(S) → what's on screen: guests with markers, the queue, the tablet's pings (S.phone), the clock · Sim.clock(S) → 'Day 1, 09:30' · S.log · S.days (daily metrics)
(function (root) {
'use strict';
const req = (name, file) => root[name] || require(file);
const C = req('Content', './content.js');
const House = req('House', './house.js');
const Guests = req('Guests', './guests.js');
const Engine = req('Engine', './engine.js');
const Play = req('Play', './play.js');
const { CLAIMS, LOGGABLE, MESS, CHORES, TEAMS, TEAM_ORDER, WEEK, dayPlan, turnsFor, STAFF, SUNDAY_SLOTS, MORNING, ROTA, SANCTIONS, AFTER, SLOTS, TUNING, INTAKE, NIGHT, BRACELET, H, M, CLOCK, DAY, BREACHES, AGGRAVATE, TRAITS, STREAMS, WAIT, PASSING, HEARING, AFTERCARE, RULES } = C;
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
  const S = { seed, grow: o.grow !== false, rng: rng.state, t: CLOCK.dayStart, day: 1, nextId: 0, log: [], days: [], cur: null, standing: [], left: [], movedOn: [],
    guests: [], player: { x: 26, y: 20, room: 'hall', path: [], busy: null, sightAt: 0, asleep: false },
    queues: { warden: [] }, ledger: [], deferred: [], phone: [], mess: {}, inspect: {}, phase: null, intake: 0, book: [], appts: [], rota: [], rotaNext: 0, reported: true,
    steward: { on: false, who: 'A', x: House.STEWARD_BED.x, y: House.STEWARD_BED.y, room: 'stewardRoom', path: [], plan: [], task: null, answer: null, doing: 'asleep (off duty by day)' },
    cook: { on: false, who: 'cook', away: false, x: House.COOK_SPOT.x, y: House.COOK_SPOT.y, room: 'cookRoom', path: [], plan: [], task: null, doing: 'asleep' },
    deputy: { on: false, busy: null, x: House.IRON_GATE.x + 1.2, y: House.IRON_GATE.y, room: 'sideyard', path: [], goal: null, nextMove: 0 }, offMode: o.offMode || 'skip' };
  S.player.who = 'warden';
  const r = rngOf(S);
  for (const g of Guests.house(r, o.guests || INTAKE.start, INTAKE.minEach, INTAKE.referred)) S.guests.push(wrap(S, g, r));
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
    smacked: {}, today: {}, present: true, arrived: S.day, unseen: [], away: null, due: null, track: null, log: [] }, { x: bed.x, y: bed.y, room: home });
}
function newDay(S) {
  return { day: S.day, dow: dowOf(S), deputy: 0, cookSent: 0, hearings: 0, decided: {}, breaches: { minor: 0, moderate: 0, serious: 0 }, caught: 0, smacks: 0, unwarranted: 0, here: 0, sentWarden: 0,
    writeUps: 0, sanctions: 0, sanctionsDone: 0, dodged: 0, appointments: 0, aftercare: 0, reported: 0, noReport: 0, slipped: 0, pings: 0, pingsAnswered: 0, nightCaught: 0, checked: 0, wardenServedDay: 0, deferredAt18: 0, reckoningQueue: 0, reckoningServed: 0,
    undisciplined: 0, waits: [], reds: 0, words: 0, fair: 0, under: 0, over: 0, praise: 0, confessions: 0, evidence: 0,
    sentBack: 0, defied: 0, tells: 0, balked: 0, inspected: 0, foundOut: 0, liesCaught: 0, liesBelieved: 0, excused: 0, doubted: 0 };
}
const log = (S, kind, text, x) => { S.log.push(Object.assign({ t: S.t, day: S.day, kind, text }, x || {})); if (S.log.length > 2000) S.log.splice(0, 500); };
const byId = (S, id) => S.guests.find(g => g.id === id);
const tod = S => S.t % (24 * H);
// The house day runs from 07:00 to 07:00 (S.day turns at 07:00): its weekday sets its timetable and turning points. The calendar day sets
// who's on duty (day 1 is a Monday, from 00:00).
const htod = S => tod(S) < 7 * H ? tod(S) + 24 * H : tod(S);
const dowOf = S => (S.day - 1) % 7, calDow = S => Math.floor(S.t / (24 * H)) % 7;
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
  if (P.goal && P.goal.pose && Math.hypot(P.x - P.goal.x, P.y - P.goal.y) < 0.1) return { pose: P.goal.pose, facing: P.goal.facing };
  if (!P.path.length && P.room === 'study' && Math.hypot(P.x - House.SUITE.x, P.y - House.SUITE.y) < 0.1) return { pose: 'sit', facing: House.SUITE.facing };   // (at your desk)
  return { pose: 'stand' };
}
// How they're standing (or sitting, lying, kneeling): what they're using, once they're there.
function poseOf(g) {
  if (g.path.length) return { pose: 'walk' };
  if (g.state === 'correcting' && g.goal && g.goal.room) return { pose: 'over', facing: 'front' };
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
  if (b.kind === 'quiet') { out.kitchen = 0.6 * u('kitchen'); out.bounds = 0.3 * u('bounds'); }
  if (b.kind === 'night') { out.noise = u('noise'); out.kitchen = 0.4 * u('kitchen'); }
  return out;
}

// ── Breaches ──
function commit(S, g, key, r, x) {
  const B = BREACHES[key];
  g.today[key] = (g.today[key] || 0) + 1;
  S.cur.breaches[B.tier]++;
  const extra = (g.today[key] > 1 ? AGGRAVATE.repeat : 0) + (x && x.led ? AGGRAVATE.led : 0) + (x && x.defied ? AGGRAVATE.defied : 0);
  const band = Math.min(4, B.band + Math.min(2, extra));
  g.committed = (g.committed || 0) + 1;
  const br = { key, band, t: S.t, until: S.t + B.mins * M, seen: false, smacks: 0 };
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

// ── Judging an answer (Birchwood's match: well matched, under, over) ──
function judge(S, g, o, reached, x = {}) {
  const need = o.band, d = reached - need, hab = g.habits, rule = BREACHES[o.key].rule;
  let q = d === 0 ? 'fair' : d < 0 ? 'under' : 'over';
  if (x.word) q = 'word';
  const recv = x.wait === 'amber' ? 1.3 : x.wait === 'red' ? 0.6 : 1;
  const now = x.sanction ? TUNING.answer.sanction : x.immediate ? TUNING.answer.immediate : x.evening ? TUNING.answer.evening : TUNING.answer.day;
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
    goTo(pt) { if (P.busy || P.asleep) return false; P.path = House.route(P, pt); P.goal = pt; return true; },
    // A passing smack: upkeep, not a punishment. It answers nothing (whatever they owe stays owed, and a breach you see is caught as ever);
    // it works on their mood, like a clicked bottom. Warranted (a defiance marker up, or just faded, or something going on now): defiance
    // down, the habit a touch firmer, the marker cleared. Unwarranted: trust down, resentment and defiance up. One real second, no stop.
    smack(id) {
      const g = byId(S, id); if (!g || P.busy || P.asleep || !g.present || Math.hypot(g.x - P.x, g.y - P.y) > 2.5) return false;
      const rr = r(); S.cur.smacks++;
      const live = S.t < g.defiantUntil, fade = !live && S.t < g.defiantFade, br = g.breach && !g.breach.hidden && S.t <= g.breach.until ? g.breach : null;
      const w = live || br ? 1 : fade ? PASSING.lateFactor : 0;
      const key = br ? br.key : 'cheek', n = (g.smacked[key] = (g.smacked[key] || 0) + 1);
      const k = Math.pow(0.5, n - 1);
      if (w > 0) {
        const rule = BREACHES[key].rule;
        g.habits[rule] = c01(g.habits[rule] + HB(0.025) * TUNING.answer.immediate * w * k); g.stats.defiance = c01(g.stats.defiance - 0.03 * w * k);
        g.defiantUntil = -1; g.defiantFade = -1; g.certainty = c01(g.certainty + 0.02 * k);
        if (w < 1) S.cur.unwarranted += 0.5;
        // A resentful guest can push back.
        if (g.stats.resentment > 0.5 && rr.chance(0.3)) cheek(S, g, rr);
        else if (TRAITS[g.trait].attention && rr.chance(0.15)) cheek(S, g, rr);
      } else {
        S.cur.unwarranted++;
        g.stats.trust = c01(g.stats.trust - 0.04); g.stats.resentment = c01(g.stats.resentment + 0.05); g.stats.defiance = c01(g.stats.defiance + 0.03);
        for (const o of S.guests) if (o !== g && o.present && House.sees(o, P)) o.stats.resentment = c01(o.stats.resentment + 0.01);
        log(S, 'unfair', `You smacked ${g.name} for nothing they'd done.`, { id });
      }
      log(S, 'smack', `A passing smack for ${g.name}${w === 1 ? '' : w > 0 ? ' (late)' : ' (unwarranted)'}.`, { id, w });
      save(rr); return true;
    },
    // A correction where you are: witnessed, if their Accord allows it; else walked to your suite. live: the controller plays it and calls finish().
    // place: 'otk' (the room's chair, bench or bed's edge: the default), 'over' (its table or desk, if it has one) or 'study' (your study, in
    // private). Their Accord may rule out being seen: then it's your study whatever you chose. You both walk there; then it begins.
    here(id, o = {}) {
      const g = byId(S, id); if (!g || P.busy || P.asleep || !g.present) return false;
      const rr = r(); const c = caseOf(g); if (!c) return false;
      const witnessed = g.accord.witnessed && o.place !== 'study', st = witnessed ? House.stationFor(g.room) : House.STATIONS.study;
      const place = o.place === 'over' && st.over ? 'over' : 'otk';
      toStation(S, g, st, place);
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
      if (S.appts.filter(a => Math.abs(a.at - t) < 15 * M).length >= 2) return false;   // (two to a slot)
      S.appts = S.appts.filter(a => a.id !== id).concat([{ id, at: t }]); S.ledger = S.ledger.filter(x => x !== id);
      S.cur.appointments++; log(S, 'appoint', `${g.name}: see me at ${hhmm(t)}${inCharge(S) === 'deputy' || (!wardenOn(S) && deputyOn(Object.assign({}, S, { t }))) ? ' (the Deputy)' : ''}.`, { id }); return true;
    },
    // Another consequence than a spanking (SANCTIONS): a firm word, corner time in the hall, lines or extra chores in their free time, early
    // to bed. What they owe goes to it; it's judged when it's done (fair if it fits what they owe; anything past its largest is let off lightly).
    sanction(id, kind) {
      const g = byId(S, id), Sx = SANCTIONS[kind]; if (!g || !Sx || !g.present || P.asleep || !g.owed.length || g.state !== 'routine' || g.sanction) return false;
      if (Sx.when === 'now' && (P.busy || Math.hypot(g.x - P.x, g.y - P.y) > 6)) return false;
      if (kind === 'early' && tod(S) >= 20 * H + 30 * M) return false;
      const rr = r(), c = caseOf(g), i = clamp(c.band - Sx.covers[0], 0, Sx.covers.length - 1);
      const chore = kind === 'chore' ? rr.pick(CHORES.filter(x => x.hard === (c.band >= 2))) : null;
      const room = chore ? (chore.room === 'bath' ? House.BATH_OF[g.home] : chore.room) : Sx.room || g.home;
      const at = Sx.when === 'now' ? S.t : Sx.when === 'evening' ? S.t - tod(S) + 20 * H + 30 * M : nextFree(S);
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
      kinds = (kinds || []).filter(k => AFTER[k] && (!AFTER[k].accord || g.accord[AFTER[k].accord]));
      aftercare(S, g, kinds); return true;
    },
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
      const c = caseOf(g); if (!c) { dropFromQueue(S, g); return false; }
      const rr = r();
      if (g.wait.appt || tod(S) >= turnsOf(S).reckoning) { hearing(S, g, rr); P.busy.live = o.live; save(rr); return true; }   // (an appointment, or the Reckoning)
      toStation(S, g, House.STATIONS.study);
      begin(S, g, c, 'warden', { wait: waitBand(S, g), live: o.live, waited: S.t - g.wait.since, evening: tod(S) >= turnsOf(S).reckoning, walk: true, station: 'study' }, rr); save(rr); return true;
    },
    // After an appointment's conversation: what it's to be. 'spank', or one of SANCTIONS (a firm word, corner time, lines, extra chores,
    // early to bed).
    decide(id, choice) { const g = byId(S, id); if (!g || !P.busy || P.busy.kind !== 'decide' || P.busy.id !== id) return false; const rr = r(); const ok = decide(S, g, choice, rr, A); save(rr); return ok; },
    // At the hearing: 'accept' what they say, 'press' them on it (once), or check the bracelet's 'log' (for what it records).
    ask(id, how) { const g = byId(S, id), job = P.busy; if (!g || !job || (job.kind !== 'hearing' && job.kind !== 'decide') || job.id !== id || !job.account) return false; const rr = r(); const ok = answer(S, g, job, how, rr); save(rr); return ok; },
    finish(id, res) { const g = byId(S, id); if (g && P.busy && P.busy.id === id && !P.busy.kind) end(S, g, res); },
    word(id) { const g = byId(S, id); if (g) end(S, g, { word: true }); },
  };
  return A;
}
function cheek(S, g, r, key = 'cheek') {
  g.defiantUntil = S.t + PASSING.markerSecs * R; g.defiantFade = g.defiantUntil + PASSING.lateSecs * R;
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
// The next free time: now, if it's free time (or the break); else the next break or free time, today or tomorrow.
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
  job.until = S.t + mins * M; job.corner = kinds.includes('corner');
  log(S, 'after', `${g.name}: ${kinds.length ? kinds.map(k => AFTER[k].label.toLowerCase()).join(', ') : 'no aftercare'}.`, { id: g.id });
}
// An appointment begins with a conversation (docs/design.md, See me at…): they stand at your desk, you go over what they did and hear
// them out. Talking it over, someone carrying something you didn't see may own up to it. Then you decide what it's to be (decide):
// a spanking is one choice among the other consequences.
function hearing(S, g, r) {
  const P = S.player, c = caseOf(g);
  if (g.wait) S.cur.waits.push((S.t - g.wait.since) / M);
  dropFromQueue(S, g); seat(S, r);
  const gp = Object.assign({ room: 'study', pose: 'stand', facing: 'back' }, House.SUITE_GUEST); g.path = House.route(g, gp); g.goal = gp; g.use = null;
  const w = Object.assign({}, House.SUITE); P.path = House.route(P, w); P.goal = w;
  g.state = 'correcting'; g.report = null; g.breach = null;
  const walk = Math.max(House.dist(P, P.path) / PLAYER_WALK, House.dist(g, g.path) / WALK);
  P.busy = { id: g.id, kind: 'hearing', start: S.t, until: S.t + walk + HEARING[c.band] + 2 * M, account: account(S, g, r) };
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
function decide(S, g, choice, r, A) {
  const P = S.player;
  if (P.busy && P.busy.account && (P.busy.account.state === 'open')) { answer(S, g, P.busy, 'accept', r); if (!P.busy) return true; }   // (not questioned: taken as said)
  const c = caseOf(g), live = P.busy && P.busy.live; P.busy = null;
  if (!c) { resume(S, g, r); return true; }
  S.cur.decided[choice] = (S.cur.decided[choice] || 0) + 1;
  if (choice === 'spank') {
    log(S, 'decide', `${g.name}: a spanking.`, { id: g.id });
    toStation(S, g, House.STATIONS.study, 'otk');
    begin(S, g, c, 'warden', { live, walk: true, station: 'study', appt: true, evening: tod(S) >= turnsOf(S).reckoning }, r);
    return true;
  }
  g.state = 'routine'; g.goal = null; g.path = [];
  if (!SANCTIONS[choice] || !(A || api(S)).sanction(g.id, choice)) { log(S, 'decide', `${g.name}: a spanking (nothing else would do).`, { id: g.id }); g.state = 'correcting'; toStation(S, g, House.STATIONS.study); begin(S, g, c, 'warden', { walk: true, station: 'study', appt: true }, r); return true; }
  if (choice !== 'word') freshDue(S, g);
  return true;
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
  if (job.kind === 'hearing') { P.busy = { id: job.id, kind: 'decide', start: S.t, until: null, account: job.account }; return; }
  if (job.kind === 'word') { P.busy = null; if (g) { finishSanction(S, g, r); } return; }
  if (job.kind === 'after') {
    P.busy = null; if (!g || g.state !== 'after') return;
    if (job.corner) { g.sanction = { kind: 'corner', post: true, mins: AFTER.corner.mins, state: 'on', began: null, at: S.t }; g.state = 'sanction'; walkTo(g, cornerFor(S, g, 'after', r)); }
    else resume(S, g, r);
    return;
  }
  end(S, g, null);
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
  const secs = p.secs * CLOCK.scene + HEARING[aim] + AFTERCARE[aim];   // the clock slows in a scene
  return { secs, reached: p.word ? aim : p.band, word: p.word, aim, need, lied: lies };
}
function end(S, g, res) {
  const P = S.player, job = P.busy && P.busy.id === g.id ? P.busy : null;
  if (!job) return;
  // (played live and cut off before it ended, at lights out: as far as it got, which the scene alone knows, so counted as nothing reached)
  const reached = res && res.peak != null ? Engine.bandOf(res.peak) : job.plan ? job.plan.reached : 0;
  const word = !!(res && res.word) || job.plan && job.plan.word;
  // The worst of what they owed is judged against what was reached; the rest are covered by it (a little habit each, if it was fair).
  const main = job.c.all.find(o => o.key === job.c.key) || job.c.all[0];
  const worst = judge(S, g, Object.assign({}, main, { band: job.plan && job.plan.need != null ? job.plan.need : job.c.band }), reached, Object.assign({}, job.x, { by: job.by, word }));
  for (const o of job.c.all) if (o !== main && worst === 'fair') { const rl = BREACHES[o.key].rule; g.habits[rl] = c01(g.habits[rl] + HB(0.03)); }
  g.owed = g.owed.filter(o => !inCase(job.c, o));
  if (!job.x.immediate) S.cur[tod(S) >= turnsOf(S).reckoning ? 'reckoningServed' : 'wardenServedDay']++;
  if (job.by === 'deputy') S.cur.deputy++;
  g.lastRule = BREACHES[main.key].rule;
  // Then aftercare (AFTER), which the controller chooses (A.after); left unchosen, a kind word.
  P.busy = { id: g.id, kind: 'after', start: S.t, until: null };
  g.state = 'after'; g.path = []; g.correctedAt = S.t;
  log(S, 'answered', `${g.name}: ${worst === 'fair' ? 'a fair answer' : worst === 'under' ? 'let off lightly' : worst === 'over' ? 'too hard' : 'their word'}.`, { id: g.id, q: worst });
}
function onlookers(S, g, r) {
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
function sendBack(S, g, by, r) {
  const br = g.breach; if (!br || !ORDERED[br.key] || g.state !== 'routine') return false;
  const who = by === 'warden' ? 'You send' : by === 'deputy' ? 'The Deputy sends' : 'The cook sends', b = block(S);
  const go = c01(0.84 + 0.15 * g.stats.trust - 0.35 * g.stats.defiance - 0.2 * g.stats.resentment + 0.1 * g.certainty);
  if (br.key !== 'idling' && !r.chance(Math.max(0.6, go))) {
    const d = commit(S, g, 'defied', r); d.seen = true; owe(S, g, d, by === 'cook' ? 'cook' : 'act'); g.breach = br; S.cur.defied++;
    log(S, 'defied', `${g.name} won't go: an order defied.`, { id: g.id });
    return false;
  }
  g.breach = null; g.ledBy = null; S.cur.sentBack++;
  if (br.key === 'idling') { log(S, 'sentBack', `${who.replace('send', 'set')} ${g.name} back to work.`, { id: g.id, quiet: true }); return true; }
  const pt = placeFor(S, g, b, r), drag = r.chance(c01(0.15 + 0.6 * g.stats.defiance));
  g.path = []; g.goal = pt; g.pending = pt; g.setOff = S.t + (drag ? r.range(2, 5) * M : r.range(10, 30)); g.slow = drag ? 0.6 : null; g.next = null;
  freshDue(S, g);
  const where = b.kind === 'work' ? `back to the ${House.room(pt.room).label.toLowerCase()}` : br.key === 'kitchen' ? 'out of the kitchen' : br.key === 'bounds' ? 'back inside the bounds' : 'back';
  log(S, 'sentBack', `${who} ${g.name} ${where}${drag ? '. They drag their feet.' : '.'}`, { id: g.id });
  return true;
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
  if (crossed(T.bench)) eveningBench(S, r);
  if (crossed(T.reckoning)) reckoning(S, r);
  if (crossed(STAFF.night.from)) stewardOn(S, r);
  if (crossed(T.lightsOut)) lightsOut(S, r);
  if (crossed(MORNING.rise) && wardenOn(S)) rise(S, r);
  if (crossed(T.muster + 60 * M)) for (const g of S.guests) g.rotaToday = false;
  staffStep(S, r);
  // Appointments due: to the bench.
  for (const a of S.appts.filter(a => S.t >= a.at)) {
    const g = byId(S, a.id);
    if (!g || !g.present || !g.owed.length) { S.appts = S.appts.filter(x => x !== a); continue; }
    if (g.state !== 'routine' || g.breach || benchCount(S) >= House.BENCH.length) { if (S.t > a.at + 60 * M) S.appts = S.appts.filter(x => x !== a); continue; }
    S.appts = S.appts.filter(x => x !== a); callIn(S, g, 8); g.report.appt = true; log(S, 'report', `${g.name}, as you told them: to the bench.`, { id: g.id });
  }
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
    if (P.who !== 'away') sendBack(S, g, P.who === 'deputy' ? 'deputy' : 'warden', r);
  }
  // The work: the rooms' mess, who's doing their share, and looking a room over after its duty.
  work(S, b0, b, dt, r);
  // Your study: a job done; aftercare left unchosen a while is a kind word.
  if (P.busy && P.busy.until != null && S.t >= P.busy.until) finishJob(S, r);
  if (P.busy && P.busy.kind === 'after' && !P.busy.chosen && S.t > P.busy.start + 3 * M) { const g = byId(S, P.busy.id); if (g) aftercare(S, g, ['kind']); }
  if (P.busy && P.busy.kind === 'decide' && S.t > P.busy.start + 3 * M) { const g = byId(S, P.busy.id); if (g) decide(S, g, decideFor(S, g), r); else P.busy = null; }
  // The bracelets, and the Night Steward.
  for (const g of S.guests) if (g.present) bracelet(S, g, b, r);
  stewardStep(S, dt, r);
  cookStep(S, dt, r);
  deputyStep(S, r, dt);
  S.rng = r.state;
  if (ctl) ctl(S, api(S));
}
function guestStep(S, g, b, dt, r, changed) {
  moveAlong(g, WALK * (g.slow || 1), dt);
  if (g.slow && !g.path.length && !g.pending) g.slow = null;
  if (g.state === 'correcting' || g.state === 'after') return;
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
  routine(S, g, b, r, changed);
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
  if (!g.breach && b.kind !== 'muster') {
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
  if (!g.breach && Math.hypot(g.x - P.x, g.y - P.y) < 5 && House.sees(g, P) && S.t > g.defiantFade) {
    const T = TRAITS[g.trait].tempt.cheek || 1;
    if (r.chance(settle(S, g) * CHEEK * T * g.stats.defiance * (1 - g.habits.manners) * (0.5 + g.stats.resentment) * dt / M)) cheek(S, g, r);
  }
  // Guilt: owning up, by coming to find you.
  if (g.unseen.length && g.stats.guilt > 0.6 && r.chance(0.03 * g.stats.guilt * dt / M)) {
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
    const late = r.chance(0.5 * (1 - g.habits.punctual) * (TRAITS[g.trait].tempt.late || 1));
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
  g.state = 'waiting';
  g.wait = { queue: to, since: S.t, arrivedAt: S.t, order: g.report ? g.report.sentAt : S.t, appt: !!(g.report && g.report.appt) };
  const q = S.queues[to]; if (!q.includes(g.id)) q.push(g.id);
  seat(S, r);
}
function seat(S) {
  const waiting = S.guests.filter(g => g.state === 'waiting').sort((a, z) => a.wait.arrivedAt - z.wait.arrivedAt);
  waiting.forEach((g, i) => { const p = Object.assign({ room: 'stairs' }, House.BENCH[Math.min(i, House.BENCH.length - 1)]); g.path = House.route(g, p); g.goal = p; g.use = null; g.seat = i; });
}
function waiting(S, g, r) {
  if (!g.wait) { g.state = 'routine'; return; }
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
const P_asleep = S => S.player.asleep;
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
  // The app's live view: the zone, from the last door they came through.
  const z = zoneOf(g.room);
  if (!g.track || g.track.zone !== z) { g.track = { zone: z, since: S.t }; }
  const due = g.due;
  // Arrival: late past the window, in the log (and seen, if you're there).
  if (due && !due.arrived && g.state === 'routine' && zoneOk(S, g, b, z)) {
    due.arrived = S.t;
    const by = S.t - due.at;
    if (due.counts && by > BRACELET.late && !g.breach) {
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
      if (S.player.room === 'study' && !S.player.busy) { deliverBook(S, 'report'); St.task = null; }
      else if (tod(S) >= MORNING.rota) { deliverBook(S, 'desk'); St.task = null; }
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
// An appointment at the next slot with room (two to a slot), else tonight's list (six at most).
function bookSlot(S, g, by) {
  if (S.appts.some(a => a.id === g.id) || S.ledger.includes(g.id) || g.state !== 'routine') return null;
  const T = turnsOf(S), now = tod(S), who = t => STAFF.warden.some(w => w.dows.includes(calDow(S)) && t >= w.from && t < w.to) ? 'you' : 'the Deputy';
  for (const at of slotsFor(S)) {
    const t = S.t - now + at;
    if (at > now + 10 * M && at <= T.appointBy && S.appts.filter(a => Math.abs(a.at - t) < 15 * M).length < 2) { S.appts.push({ id: g.id, at: t, by }); S.cur.appointments++; return { at: hhmm(t), who: who(at) }; }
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
  return r.chance(p * (St.asleep ? NIGHT.asleepHears : 1));
}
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
  log(S, 'night', `The Night Steward's ${how === 'report' ? 'report' : how === 'desk' ? 'book, left on your desk' : how === 'deputy' ? 'book, for the Deputy' : 'book, at the muster'}: ${S.book.length ? S.book.length + ' noted overnight' : 'a quiet night'}.`);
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
  for (let k = 0; P.busy && k < 4; k++) {
    if (P.busy.kind === 'decide') { const g = byId(S, P.busy.id); P.busy = null; if (g) resume(S, g, r); continue; }
    if (P.busy.kind === 'after' && !P.busy.chosen) aftercare(S, byId(S, P.busy.id), ['kind']); finishJob(S, r);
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
    g.state = 'routine'; g.report = null; g.breach = null; g.goal = null;
  }
  S.queues.warden = []; S.ledger = []; S.deferred = []; S.appts = []; S.reported = false; S.book = [];
  // Tomorrow's breakfast rota: the next ROTA in turn.
  const gs = S.guests.filter(g => g.present); S.rota = [];
  for (let k = 0; k < Math.min(ROTA, gs.length); k++) { const g = gs[(S.rotaNext + k) % gs.length]; S.rota.push(g.id); g.rotaToday = true; }
  S.rotaNext = (S.rotaNext + ROTA) % Math.max(1, gs.length);
  // You go to bed (or the Deputy goes home); the Night Steward, on since 19:00, takes the night.
  P.busy = null; P.path = []; Object.assign(P, House.BED); P.asleep = true; P.lunch = false;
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
    if (r.chance(0.5 * (1 - g.habits.tidy) * (TRAITS[g.trait].tempt.untidy || 1))) { const br = commit(S, g, 'untidy', r); owe(S, g, br, 'evidence'); g.breach = null; }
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
    if (P.who === 'deputy') log(S, 'staff', 'The Deputy hands over to you: who\'s been answered, who\'s still owed, and what\'s appointed.');
    Object.assign(P, { who: 'warden', asleep: false, lunch: false, path: [] }, House.SUITE);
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
  S.player.asleep = false;
  log(S, 'rise', `06:00: you're up. The Night Steward's report is in your study.`);
}
// The Night Steward goes off duty (and to bed, or home).
function offDuty(S, r) {
  if (S.steward.task && S.steward.task.kind === 'report' && !S.reported && wardenOn(S)) deliverBook(S, 'desk');
  Object.assign(S.steward, { on: false, asleep: false, task: null, answer: null, path: [], x: House.STEWARD_BED.x, y: House.STEWARD_BED.y, room: 'stewardRoom', doing: 'asleep (off duty by day)' });
}
// 07:00: the day turns: last night found out, the day's figures kept, departures and arrivals. (The muster has its own time.)
function morning(S, r) {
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
  S.day++; S.cur = newDay(S);
  if (dowOf(S) === 0) postRota(S);
  for (const g of S.guests) { g.today = {}; g.smacked = {}; g.log = g.log.filter(br => !br.seen && S.t - br.t < 24 * H); }
}
function standingToday(S) {
  const gs = S.guests.filter(g => g.present);
  const habit = gs.reduce((a, g) => a + Object.values(g.habits).reduce((x, y) => x + y, 0) / Object.keys(g.habits).length, 0) / gs.length;
  const B = S.cur.breaches, weighted = B.minor + 2 * B.moderate + 4 * B.serious;
  return Math.round(100 * (0.6 * habit + 0.4 * Math.max(0, 1 - weighted / (gs.length * 6))));
}
function endDay(S, r) {
  const d = S.cur, gs = S.guests.filter(g => g.present);
  d.standing = standingToday(S);
  const W = d.waits.slice().sort((a, z) => a - z);
  d.medianWait = W.length ? W[Math.floor((W.length - 1) / 2)] : null;
  d.meanHabit = +(gs.reduce((a, g) => a + Object.values(g.habits).reduce((x, y) => x + y, 0) / Object.keys(g.habits).length, 0) / gs.length).toFixed(3);
  d.trust = +(gs.reduce((a, g) => a + g.stats.trust, 0) / gs.length).toFixed(3);
  d.resentment = +(gs.reduce((a, g) => a + g.stats.resentment, 0) / gs.length).toFixed(3);
  S.days.push(d); S.standing.push(d.standing);
  // Leaving, and moving on.
  for (const g of gs) {
    const leaveAt = STREAMS[g.stream].leaveAt;
    if (g.stats.resentment >= leaveAt && g.stats.trust < 0.35) { g.present = false; S.left.push({ id: g.id, name: g.name, day: S.day, stream: g.stream }); log(S, 'left', `${g.name} has left the Hold.`); }
    else if (Object.values(g.habits).every(h => h >= 0.8) && g.stats.trust >= 0.7) { g.present = false; S.movedOn.push({ id: g.id, name: g.name, day: S.day, stream: g.stream }); log(S, 'movedOn', `${g.name} has moved on.`); }
  }
  // New arrivals take the empty beds.
  for (const g of S.guests.filter(g => !g.present)) {
    const i = S.guests.indexOf(g), n = arrive(S, r, r.chance(INTAKE.referred) ? 'referred' : 'elective');
    S.guests[i] = n;
  }
  // The house grows (INTAKE): the next morning's arrivals, in pairs who come as friends, each stream a coin toss.
  if (S.grow) for (const a of INTAKE.arrivals) if (a.day === S.day + 1) {
    const pair = [];
    for (let k = 0; k < a.n; k++) {
      const st = r.chance(INTAKE.referred) ? 'referred' : 'elective';
      if (S.guests.filter(g => g.present).length >= INTAKE.cap) break;
      const n = arrive(S, r, st); S.guests.push(n); pair.push(n);
      log(S, 'arrived', `${n.name} arrives: ${n.stream}, ${TRAITS[n.trait].label.toLowerCase()}.`, { id: n.id });
    }
    if (pair.length === 2) { pair[0].friends.push(pair[1].id); pair[1].friends.push(pair[0].id); }
  }
}
// A new guest: generated, given a friend or two among those already here, and a bed.
function arrive(S, r, stream) {
  const used = new Set(S.guests.filter(g => g.present).map(g => g.name));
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
      wait: g.wait && g.state === 'waiting' ? { queue: g.wait.queue, mins: (S.t - g.wait.since) / M, of: patience(g, S) / M, band: waitBand(S, g) } : null,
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
  };
}

const api_ = { revive, working, idleAt, decideFor, turnsOf, slotsFor, wardenOn, deputyOn, inCharge, dowOf, calDow, poseOf, nextFree, benchCount, setTempt, medianWait, allowed, outOfPlace, zoneOf, create, step, api, view, clock, block, hhmm, markers, patience, waitBand, riskFor, caseOf, byId, R };
if (typeof module !== 'undefined' && module.exports) module.exports = api_;
root.Sim = api_;
})(typeof window !== 'undefined' ? window : globalThis);
