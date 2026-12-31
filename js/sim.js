// Linden Hold: the simulation. Plain JSON state (but for each guest's engine profile, rebuilt on load), stepped in game seconds; it runs
// the same in Node (tools/simulate.js, the tests) and the browser (debug.html). docs/design.md is the reasoning; js/content.js the numbers.
//
// What it runs: eight guests on the timetable, tempted where you aren't; you (the Warden), moved by a controller (a bot, or the debug view's
// input); the bench outside your suite; location bracelets that ping your phone; the Night Steward, on duty while you sleep; and the
// day's turning points (lunch, 18:00, the Reckoning, lights out, the night). Your corrections take as long as the engine says a fair one does (js/play.js), unless the controller plays them live and
// calls finish() itself.
//
//   const S = Sim.create({ seed, guests? (n, default 6), grow? (default true) })
//   Sim.step(S, dt, ctl?) (ctl(S, api) is asked what you do, every step) · Sim.api(S) → the commands: goTo(pt) · smack(id) · here(id, {live})
//   · report(id) (go and wait: the bench now) · writeUp(id) (see me tonight: the bench at 19:00, after an hour's dinner) · praise(id) · serve(id, {live}) · finish(id, result) · word(id)
//   Sim.view(S) → what's on screen: guests with markers, the queue, the phone, the clock · Sim.clock(S) → 'Day 1, 09:30' · S.log · S.days (daily metrics)
(function (root) {
'use strict';
const req = (name, file) => root[name] || require(file);
const C = req('Content', './content.js');
const House = req('House', './house.js');
const Guests = req('Guests', './guests.js');
const Engine = req('Engine', './engine.js');
const Play = req('Play', './play.js');
const { TUNING, INTAKE, NIGHT, BRACELET, H, M, CLOCK, DAY, BREACHES, AGGRAVATE, TRAITS, STREAMS, WAIT, PASSING, HEARING, AFTERCARE, RULES } = C;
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
    guests: [], player: { x: 20, y: 20, room: 'hall', path: [], busy: null, sightAt: 0, asleep: false },
    queues: { warden: [] }, ledger: [], deferred: [], phone: [], phase: null, intake: 0,
    steward: { on: false, x: 55, y: 4, room: 'stewardRoom', path: [], plan: [], task: null, answer: null, doing: 'asleep (off duty by day)' } };
  const r = rngOf(S);
  S.guests = Guests.house(r, o.guests || INTAKE.start, INTAKE.minEach, INTAKE.referred).map(g => wrap(S, g, r));
  S.rng = r.state;
  S.cur = newDay(S);
  return S;
}
const rngOf = S => { const r = Engine.Rng.create(1); r.state = S.rng; return r; };
function wrap(S, g, r) {
  const home = r.chance(0.5) ? 'dormA' : 'dormB';
  return Object.assign(g, { home, duty: r.pick(House.DUTY_ROOMS), x: 0, y: 0, room: null, path: [], state: 'routine', goal: null,
    breach: null, owed: [], report: null, wait: null, risk: 0.5, certainty: 0.5, sawYouAt: -1e9, sawYou: null, defiantUntil: -1, defiantFade: -1,
    smacked: {}, today: {}, present: true, arrived: S.day, unseen: [], away: null, due: null, track: null, log: [] }, House.spot(home, r));
}
function newDay(S) {
  return { day: S.day, breaches: { minor: 0, moderate: 0, serious: 0 }, caught: 0, smacks: 0, unwarranted: 0, here: 0, sentWarden: 0,
    writeUps: 0, noReport: 0, slipped: 0, pings: 0, pingsAnswered: 0, nightCaught: 0, checked: 0, wardenServedDay: 0, deferredAt18: 0, reckoningQueue: 0, reckoningServed: 0,
    undisciplined: 0, waits: [], reds: 0, words: 0, fair: 0, under: 0, over: 0, praise: 0, confessions: 0, evidence: 0 };
}
const log = (S, kind, text, x) => { S.log.push(Object.assign({ t: S.t, day: S.day, kind, text }, x || {})); if (S.log.length > 2000) S.log.splice(0, 500); };
const byId = (S, id) => S.guests.find(g => g.id === id);
const tod = S => S.t % (24 * H);
function block(S) { const t = tod(S) < 7 * H ? tod(S) + 24 * H : tod(S); return DAY.find(b => t >= b.from && t < b.to) || DAY[DAY.length - 1]; }
const hhmm = s => { s = ((s % (24 * H)) + 24 * H) % (24 * H); return String(Math.floor(s / H)).padStart(2, '0') + ':' + String(Math.floor(s % H / M)).padStart(2, '0'); };
const clock = S => `Day ${S.day}, ${hhmm(S.t)}`;

// ── Where a guest should be ──
function placeFor(S, g, b, r) {
  if (b.kind === 'muster') { const i = S.guests.filter(x => x.present).indexOf(g); return { x: 15.5 + (i % 6) * 1.8, y: 12 + Math.floor(i / 6) * 2.5, room: 'hall' }; }
  if (b.kind === 'meal') return House.spot('refectory', r);
  if (b.kind === 'work') return House.spot(g.duty, r);
  if (b.kind === 'free') return House.spot(r.pick(['hall', 'library', 'garden', 'yard', 'orchard', g.home]), r);
  if (b.kind === 'quiet') return House.spot(r.pick(['library', g.home, g.home]), r);
  return House.spot(g.home, r);
}
function walkTo(g, pt) { g.path = House.route(g, pt); g.goal = pt; }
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
  if (House.sees(g, P)) return TRAITS[g.trait].sneaky ? 0.99 : 0.93;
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
  const now = x.immediate ? TUNING.answer.immediate : x.evening ? TUNING.answer.evening : TUNING.answer.day;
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
    goTo(pt) { if (P.busy || P.asleep) return false; P.path = House.route(P, pt); return true; },
    // A passing smack: warranted if a marker's up (or just faded), or a minor breach is going on. One real second, no stop.
    smack(id) {
      const g = byId(S, id); if (!g || P.busy || P.asleep || !g.present || Math.hypot(g.x - P.x, g.y - P.y) > 2.5) return false;
      const rr = r(); S.cur.smacks++;
      const live = S.t < g.defiantUntil, fade = !live && S.t < g.defiantFade, br = g.breach && !g.breach.hidden && S.t <= g.breach.until ? g.breach : null;
      let w = live || (br && BREACHES[br.key].tier === 'minor') ? 1 : fade ? PASSING.lateFactor : 0;
      // Nothing going on, but something caught and owed: the smack is your answer to it. Fair for a Minimal one; anything more is let off lightly.
      const owedAct = !w && g.owed.find(o => o.how === 'act');
      if (owedAct) {
        const q = judge(S, g, owedAct, 0, { immediate: true, by: 'warden' });
        g.owed = g.owed.filter(o => o !== owedAct);
        log(S, 'smack', `A passing smack for ${g.name}, for ${BREACHES[owedAct.key].label.toLowerCase()}${q === 'fair' ? '' : ': let off lightly'}.`, { id, w: 1 });
        save(rr); return true;
      }
      const key = br ? br.key : 'cheek', n = (g.smacked[key] = (g.smacked[key] || 0) + 1);
      const k = Math.pow(0.5, n - 1);
      if (w > 0) {
        const rule = BREACHES[key].rule;
        g.habits[rule] = c01(g.habits[rule] + HB(0.025) * TUNING.answer.immediate * w * k); g.stats.defiance = c01(g.stats.defiance - 0.03 * w * k);
        g.defiantUntil = -1; g.defiantFade = -1; g.certainty = c01(g.certainty + 0.02);
        if (br && BREACHES[br.key].tier !== 'minor') { br.under = true; g.certainty = c01(g.certainty - 0.04); S.cur.under++; }
        if (br && BREACHES[br.key].tier === 'minor') { g.breach = null; g.owed = g.owed.filter(o => o.t !== br.t); if (key === 'idling') resume(S, g, rr); }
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
    here(id, o = {}) {
      const g = byId(S, id); if (!g || P.busy || P.asleep || !g.present) return false;
      const rr = r(); const c = caseOf(g); if (!c) return false;
      const witnessed = g.accord.witnessed;
      if (!witnessed) { P.path = House.route(P, House.SUITE); g.path = House.route(g, House.SUITE_GUEST); }
      begin(S, g, c, 'warden', { immediate: true, witnessed, live: o.live, walk: !witnessed }, rr);
      S.cur.here++; save(rr); return true;
    },
    // Go and wait: to your bench at once. (Between 18:00 and 19:00 that's dinner first, so it's see me tonight.)
    report(id) {
      const g = byId(S, id); if (!g || P.busy || P.asleep || !g.present || !g.owed.length || g.state === 'waiting' || g.state === 'reporting') return false;
      if (tod(S) >= 18 * H && tod(S) < 19 * H) return A.writeUp(id);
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
      if (tod(S) >= 19 * H) return A.report(id);
      if (S.ledger.includes(id)) return false;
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
    praise(id) {
      const g = byId(S, id); if (!g || P.busy || P.asleep || !g.present || g.breach || Math.hypot(g.x - P.x, g.y - P.y) > 4) return false;
      if ((g.praisedAt || -1e9) > S.t - 60 * M) return false;
      g.praisedAt = S.t; g.stats.trust = c01(g.stats.trust + 0.02 * (1 - g.stats.trust));
      const b = block(S), rule = b.kind === 'work' ? 'diligent' : b.kind === 'muster' || b.kind === 'meal' ? 'punctual' : 'manners';
      g.habits[rule] = c01(g.habits[rule] + HB(0.015)); S.cur.praise++; return true;
    },
    // In your suite: see someone from your queue now. Not over dinner (18:00–20:00): you eat too, and the evening bench waits for the Reckoning.
    serve(id, o = {}) {
      if (tod(S) >= 18 * H && tod(S) < 20 * H) return false;
      const g = byId(S, id); if (!g || P.busy || P.asleep || g.state !== 'waiting' || g.wait.queue !== 'warden' || P.room !== 'study' && P.room !== 'stairs') return false;
      const c = caseOf(g); if (!c) { dropFromQueue(S, g); return false; }
      const rr = r(); begin(S, g, c, 'warden', { wait: waitBand(S, g), live: o.live, waited: S.t - g.wait.since, evening: tod(S) >= 20 * H }, rr); save(rr); return true;
    },
    finish(id, res) { const g = byId(S, id); if (g) end(S, g, res); },
    word(id) { const g = byId(S, id); if (g) end(S, g, { word: true }); },
  };
  return A;
}
function cheek(S, g, r, key = 'cheek') {
  g.defiantUntil = S.t + PASSING.markerSecs * R; g.defiantFade = g.defiantUntil + PASSING.lateSecs * R;
  const br = commit(S, g, key, r); br.until = g.defiantUntil; g.breach = br; br.seen = true; owe(S, g, br, 'act');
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
  const dur = x.live ? null : correctionSecs(g, c.band, r, by, c);
  const walk = x.walk ? House.dist(S.player, S.player.path) / PLAYER_WALK : 0;
  const job = { id: g.id, c, by, x, start: S.t, until: dur == null ? null : S.t + walk + dur.secs, plan: dur };
  S.player.busy = job;
  if (g.wait) { S.cur.waits.push((S.t - g.wait.since) / M); if (waitBand(S, g) === 'red') S.cur.reds++; }
  dropFromQueue(S, g); S.ledger = S.ledger.filter(id => id !== g.id);
  g.state = 'correcting'; g.breach = null; g.report = null;
  if (x.immediate && x.witnessed) onlookers(S, g, r);
  log(S, 'correct', `You ${x.immediate ? 'deal with' : 'see'} ${g.name}: ${BREACHES[c.key].label.toLowerCase()} (${Engine.BANDS[c.band].label}).`, { id: g.id });
}
// How long, in game seconds, and where it ends: the hearing, the correction (the engine, at the clock's rate), and the aftercare.
// With the bracelet's log (or the Night Steward's book) behind every count, a lie is less likely and never gets past you; caught in person,
// they may minimise (how late they were, how long they were gone).
function correctionSecs(g, band, r, by, c) {
  let aim = band, need = band;
  const proof = !!(c && c.all.every(o => o.how === 'bracelet' || o.how === 'night'));
  const lies = r.chance((1 - g.habits.honest) * (1 - g.stats.guilt) * g.stats.defiance * (proof ? 0.3 : 1));
  if (lies && !proof && !r.chance(0.8)) aim = Math.max(0, band - 1);
  else if (lies) { aim = Math.min(4, band + 1); need = aim; }   // a lie caught is a lie answered for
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
  g.owed = g.owed.filter(o => !job.c.all.includes(o));
  P.busy = null; if (!job.x.immediate) S.cur[tod(S) >= 20 * H ? 'reckoningServed' : 'wardenServedDay']++;
  g.state = 'routine'; g.path = []; g.goal = null; g.correctedAt = S.t; freshDue(S, g);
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

// ── One step ──
function step(S, dt, ctl) {
  const r = rngOf(S), P = S.player, b0 = block(S);
  const before = tod(S);
  S.t += dt;
  const now = tod(S), b = block(S);
  // Turning points.
  const crossed = h => before < h && now >= h;
  if (crossed(12 * H + 30 * M)) lunch(S, r, true);
  if (crossed(13 * H + 30 * M)) lunch(S, r, false);
  if (crossed(18 * H)) defer(S, r);
  if (crossed(19 * H)) eveningBench(S, r);
  if (crossed(20 * H)) reckoning(S, r);
  if (crossed(22 * H)) lightsOut(S, r);
  if (before > now) { /* midnight */ }
  if (crossed(7 * H) && S.t > CLOCK.dayStart + 1) morning(S, r);
  // You move.
  if (!P.busy || P.busy.until != null) moveAlong(P, PLAYER_WALK, dt);
  // The guests.
  for (const g of S.guests) if (g.present) guestStep(S, g, b, dt, r, b0 !== b);
  // Who sees you.
  for (const g of S.guests) if (g.present && House.sees(g, P)) { g.sawYouAt = S.t; g.sawYou = { x: P.x, y: P.y, room: P.room }; }
  // You see breaches.
  for (const g of S.guests) if (g.present && g.breach && !g.breach.hidden && !g.breach.seen && House.sees(P, g) && S.t <= Math.max(g.breach.until, g.breach.t + 2 * M)) {
    g.breach.seen = true; owe(S, g, g.breach, 'act'); S.cur.caught++; g.certainty = c01(g.certainty + 0.03);
    if (g.away && g.away.pinged) S.cur.pingsAnswered++;
    log(S, 'caught', `You catch ${g.name}: ${BREACHES[g.breach.key].label.toLowerCase()}.`, { id: g.id });
  }
  // The suites.
  if (P.busy && P.busy.until != null && S.t >= P.busy.until) end(S, byId(S, P.busy.id), null);
  // The bracelets, and the Night Steward.
  for (const g of S.guests) if (g.present) bracelet(S, g, b, r);
  stewardStep(S, dt, r);
  S.rng = r.state;
  if (ctl) ctl(S, api(S));
}
function guestStep(S, g, b, dt, r, changed) {
  moveAlong(g, WALK, dt);
  if (g.state === 'correcting') return;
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
  if (!g.breach && b.kind !== 'muster') {
    const fear = riskFor(S, g); g.risk = fear;
    for (const [k, u] of Object.entries(urges(S, g, b))) {
      if (r.chance(u * (1 - fear) * dt / M)) {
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
const TIMED = k => k === 'muster' || k === 'meal' || k === 'work';
const PLAN = 45 * M;
function nextBlock(S) {
  const t = tod(S) < 7 * H ? tod(S) + 24 * H : tod(S), i = DAY.findIndex(b => t >= b.from && t < b.to), last = i === DAY.length - 1 || i < 0;
  const nb = DAY[last ? 0 : i + 1];
  return { b: nb, at: S.t - t + (last ? nb.from + 24 * H : nb.from) };
}
function routine(S, g, b, r, changed) {
  // Plan the next timed block.
  const N = nextBlock(S);
  if (TIMED(N.b.kind) && (!g.next || g.next.at !== N.at) && N.at - S.t <= PLAN) {
    const pt = placeFor(S, g, N.b, r), walk = House.dist(g, House.route(g, pt)) / WALK;
    const late = r.chance(0.5 * (1 - g.habits.punctual) * (TRAITS[g.trait].tempt.late || 1));
    const delay = late ? r.range(5, N.b.kind === 'work' ? 35 : 24) * M : 0;
    g.next = { at: N.at, pt, setOff: N.at - walk - r.range(1, 3) * M + delay, gone: false, absent: late && N.b.kind === 'work' && delay > BRACELET.absent };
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
  g.wait = { queue: to, since: S.t, arrivedAt: S.t, order: g.report ? g.report.sentAt : S.t };
  const q = S.queues[to]; if (!q.includes(g.id)) q.push(g.id);
  seat(S, r);
}
function seat(S) {
  const waiting = S.guests.filter(g => g.state === 'waiting').sort((a, z) => a.wait.arrivedAt - z.wait.arrivedAt);
  waiting.forEach((g, i) => { const p = i < House.BENCH.length ? Object.assign({ room: 'stairs' }, House.BENCH[i]) : House.WALL(i - House.BENCH.length); g.path = House.route(g, p); g.seat = i; });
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
  if (b.kind === 'muster') return ['hall'];
  if (b.kind === 'meal') return ['refectory'];
  if (b.kind === 'work') return [g.duty];
  if (b.kind === 'quiet') return ['library', g.home, House.BATH_OF[g.home]];
  if (b.kind === 'night') return [g.home, House.BATH_OF[g.home]];
  return null;
}
const zoneOk = (S, g, b, z) => { const ok = allowed(S, g, b); return ok ? ok.map(zoneOf).includes(z) : z !== 'kitchen'; };
// Out of place, as the bracelet sees it: in a zone the timetable doesn't allow, and not on the way to one.
function outOfPlace(S, g, b) {
  if (g.state !== 'routine' || !g.goal) return false;   // (no goal: just back to their day, finding their way)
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
  if (P_asleep(S)) { log(S, 'ping', `Night Steward's app: ${g.name} in ${ZONE_LABEL(z)}.`, { id: g.id }); S.steward.answer = g.id; return; }
  S.phone.push({ t: S.t, id: g.id, name: g.name, room: g.room, where: ZONE_LABEL(z) });
  if (S.phone.length > 50) S.phone.splice(0, 10);
  log(S, 'ping', `Your phone: ${g.name} is in ${ZONE_LABEL(z)}.`, { id: g.id });
}

// ── The Night Steward ──
// Their night, built at lights out: lock up, look in on anyone corrected this evening, rounds, the app between times, and the morning.
function nightPlan(S) {
  const base = S.t - tod(S), at = h => base + h * H, stops = rs => rs.map(room => ({ room }));
  const corrected = S.guests.filter(g => g.present && g.correctedAt >= base + 20 * H).map(g => g.home);
  const plan = [{ at: at(22) + 5 * M, kind: 'lock up', stops: stops(['kitchen', 'refectory', 'bootroom', 'library', 'hall', 'stairs']) }];
  if (corrected.length) plan.push({ at: at(22) + 30 * M, kind: 'aftercare check', stops: stops([...new Set(corrected)]) });
  for (const h of NIGHT.rounds) plan.push({ at: at(h), kind: 'round', stops: stops(['passage', 'dormB', 'passage', 'dormA']) });
  plan.push({ at: at(30.5), kind: 'waking the house', stops: stops(['dormB', 'dormA', 'kitchen']) });
  return plan;
}
const ST_WALK = () => NIGHT.walk / R;
function stewardStep(S, dt, r) {
  const St = S.steward;
  if (!St.on) return;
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
  if (!St.task) { const i = St.plan.findIndex(p => p.at <= S.t); if (i >= 0) { St.task = St.plan.splice(i, 1)[0]; St.stop = -1; St.dwellUntil = 0; St.doing = St.task.kind; } }
  if (St.task) {
    if (St.path.length || S.t < St.dwellUntil) return;
    St.stop++;
    if (St.stop >= St.task.stops.length) { St.task = null; St.doing = 'in their room, with the app'; St.goal = { x: 55, y: 4, room: 'stewardRoom' }; St.path = House.route(St, St.goal); return; }
    const p = House.spot(St.task.stops[St.stop].room, r); St.goal = p; St.path = House.route(St, p); St.dwellUntil = S.t + House.dist(St, St.path) / ST_WALK() + NIGHT.dwell;
  }
  // Anyone they see in the act.
  for (const g of S.guests) if (g.present && g.breach && !g.breach.hidden && !g.breach.seen && House.sees(St, g)) nightFinds(S, g, g.breach, 'found');
}
// Whether they hear someone up after lights out: well from the same room or next door, less from the same floor, hardly from downstairs.
function stewardHears(S, g, r) {
  const St = S.steward; if (!St.on) return false;
  const hops = House.rooms(St.room, g.room), floorOf = room => House.room(room).floor;
  const p = hops && hops.length <= 2 ? NIGHT.hears.near : floorOf(St.room) === floorOf(g.room) ? NIGHT.hears.floor : NIGHT.hears.far;
  return r.chance(p);
}
// The Night Steward notes it for you to answer in the morning.
function nightFinds(S, g, br, how) {
  br.seen = true; owe(S, g, br, 'night'); g.unseen = g.unseen.filter(x => x !== br); S.cur.nightCaught++;
  if (g.breach === br) { g.breach = null; walkTo(g, House.spot(g.home, rngOf(S))); }
  log(S, 'night', `The Night Steward ${how === 'heard' ? 'heard' : 'found'} ${g.name}: ${BREACHES[br.key].label.toLowerCase()}. In the book for the morning.`, { id: g.id });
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
  S.deferred = ids.map(id => byId(S, id)).filter(g => g && g.owed.length);
  S.cur.deferredAt18 = S.deferred.length;
  for (const g of S.deferred) { g.state = 'dinner'; g.wait = null; g.report = null; walkTo(g, House.spot('refectory', r)); }
  S.queues.warden = [];
  if (S.deferred.length) log(S, 'defer', `${S.deferred.length} deferred: dinner, then the bench from 19:00.`);
}
const callIn = (S, g, mins) => { g.state = 'reporting'; g.report = { to: 'warden', sentAt: S.t, deadline: S.t + mins * M + walkSecs(g), goes: true }; walkTo(g, House.BENCH_SPOT); };
// 19:00: those owed a correction get only an hour for dinner. The deferred and the wait-laters go to the bench, to wait until the Reckoning.
function eveningBench(S, r) {
  const q = S.deferred.slice();
  for (const id of S.ledger) { const g = byId(S, id); if (g && g.present && g.owed.length && !q.includes(g)) q.push(g); }
  for (const g of q) callIn(S, g, 15);
  S.deferred = []; S.ledger = [];
  if (q.length) log(S, 'evening', `19:00: ${q.length} to the bench to wait for the Reckoning.`);
}
// 20:00: the Reckoning. Anyone else still owing is called in, at the back.
function reckoning(S, r) {
  for (const g of S.guests) if (g.present && g.owed.length && !['waiting', 'reporting', 'correcting'].includes(g.state)) callIn(S, g, 15);
  const q = S.guests.filter(g => g.present && (g.state === 'waiting' || g.state === 'reporting'));
  S.cur.reckoningQueue = q.length;
  log(S, 'reckoning', `The Reckoning: ${q.length} to see.`);
}
// 22:00: anyone not seen goes undisciplined (docs/design.md §8): no habit from it, the house learns you can be outlasted, guilt unresolved.
function lightsOut(S, r) {
  const P = S.player;
  if (P.busy) end(S, byId(S, P.busy.id), null);
  for (const g of S.guests) {
    if (!g.present) continue;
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
  S.queues.warden = []; S.ledger = []; S.deferred = [];
  // You go to bed; the Night Steward comes on.
  P.busy = null; P.path = []; Object.assign(P, House.BED); P.asleep = true;
  for (const g of S.guests) g.away = null;
  Object.assign(S.steward, { on: true, plan: nightPlan(S), task: null, answer: null, path: [], doing: 'in their room, with the app' });
}
// 07:00: last night found out, the day's figures kept, departures, and the morning muster.
function morning(S, r) {
  S.player.asleep = false;
  const book = S.cur.nightCaught;
  Object.assign(S.steward, { on: false, task: null, answer: null, path: [], x: 55, y: 4, room: 'stewardRoom', doing: 'asleep (off duty by day)' });
  log(S, 'night', `The Night Steward's book: ${book ? book + ' noted overnight' : 'a quiet night'}.`);
  // Night breaches, found as evidence (or owned up to).
  for (const g of S.guests) {
    if (!g.present) continue;
    // What they got away with yesterday may turn up: crumbs, muddy boots, a duty not done, a creak on the stairs.
    for (const br of g.unseen) if (br.pinged ? true : r.chance(EVIDENCE[br.key] || 0)) owe(S, g, br, br.pinged ? 'bracelet' : 'evidence');
    g.unseen = [];
    if (r.chance(0.5 * (1 - g.habits.tidy) * (TRAITS[g.trait].tempt.untidy || 1))) { const br = commit(S, g, 'untidy', r); owe(S, g, br, 'evidence'); g.breach = null; }
    g.fatigue = 0; g.stats.fatigue = c01(g.stats.fatigue * 0.3 + 0.05);
    g.stats.resentment = c01(g.stats.resentment * 0.97);
  }
  endDay(S, r);
  S.day++; S.cur = newDay(S);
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
    player: { x: S.player.x, y: S.player.y, room: S.player.room, busy: S.player.busy ? S.player.busy.id : null, asleep: S.player.asleep },
    steward: { on: S.steward.on, x: S.steward.x, y: S.steward.y, room: S.steward.room, doing: S.steward.doing },
    track: S.guests.filter(g => g.present && g.track).map(g => ({ id: g.id, name: g.name, where: ZONE_LABEL(g.track.zone), ok: !(g.away && g.away.pinged), log: g.log.filter(x => !x.seen).length })),
    phone: S.phone.slice(-8).reverse().map(p => Object.assign({}, p, { mins: (S.t - p.t) / M, still: !!(byId(S, p.id) && byId(S, p.id).away && byId(S, p.id).away.pinged) })),
    guests: S.guests.filter(g => g.present).map(g => ({ id: g.id, name: g.name, x: g.x, y: g.y, room: g.room, state: g.state, markers: markers(S, g),
      wait: g.wait && g.state === 'waiting' ? { queue: g.wait.queue, mins: (S.t - g.wait.since) / M, of: patience(g, S) / M, band: waitBand(S, g) } : null,
      report: g.report && g.state === 'reporting' ? { to: g.report.to, left: (g.report.deadline - S.t) / M } : null,
      owed: g.owed.map(o => ({ key: o.key, band: o.band })), breach: g.breach && !g.breach.hidden ? g.breach.key : null })),
    queues: { warden: S.queues.warden.slice() }, ledger: S.ledger.slice(), today: S.cur,
  };
}

const api_ = { setTempt, medianWait, allowed, outOfPlace, zoneOf, create, step, api, view, clock, block, hhmm, markers, patience, waitBand, riskFor, caseOf, byId, R };
if (typeof module !== 'undefined' && module.exports) module.exports = api_;
root.Sim = api_;
})(typeof window !== 'undefined' ? window : globalThis);
