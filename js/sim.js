// Linden Hold: the simulation. Plain JSON state (but for each guest's engine profile, rebuilt on load), stepped in game seconds; it runs
// the same in Node (tools/simulate.js, the tests) and the browser (debug.html). docs/design.md is the reasoning; js/content.js the numbers.
//
// What it runs: eight guests on the timetable, tempted where you aren't; you (the Warden), moved by a controller (a bot, or the debug view's
// input); the Steward in their suite; the bench outside the two suites; and the day's turning points (lunch, 18:00, the Reckoning, lights
// out, the night). Your corrections take as long as the engine says a fair one does (js/play.js), unless the controller plays them live and
// calls finish() itself.
//
//   const S = Sim.create({ seed, guests? (n, default 8) })
//   Sim.step(S, dt, ctl?) (ctl(S, api) is asked what you do, every step) · Sim.api(S) → the commands: goTo(pt) · smack(id) · here(id, {live})
//   · report(id, 'steward'|'warden') · writeUp(id) · praise(id) · serve(id, {live}) · finish(id, result) · word(id)
//   Sim.view(S) → what's on screen: guests with markers, queues, the clock · Sim.clock(S) → 'Day 1, 09:30' · S.log · S.days (daily metrics)
(function (root) {
'use strict';
const req = (name, file) => root[name] || require(file);
const C = req('Content', './content.js');
const House = req('House', './house.js');
const Guests = req('Guests', './guests.js');
const Engine = req('Engine', './engine.js');
const Play = req('Play', './play.js');
const { TUNING, INTAKE, H, M, CLOCK, DAY, STEWARD, BREACHES, AGGRAVATE, TRAITS, STREAMS, WAIT, PASSING, HEARING, AFTERCARE, RULES } = C;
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
    guests: [], player: { x: 20, y: 20, room: 'hall', path: [], busy: null, sightAt: 0 },
    steward: { busy: null }, queues: { steward: [], warden: [] }, ledger: [], deferred: [], phase: null, intake: 0 };
  const r = rngOf(S);
  S.guests = Guests.house(r, o.guests || INTAKE.start).map(g => wrap(S, g, r));
  S.rng = r.state;
  S.cur = newDay(S);
  return S;
}
const rngOf = S => { const r = Engine.Rng.create(1); r.state = S.rng; return r; };
function wrap(S, g, r) {
  const home = r.chance(0.5) ? 'dormA' : 'dormB';
  return Object.assign(g, { home, duty: r.pick(House.DUTY_ROOMS), x: 0, y: 0, room: null, path: [], state: 'routine', goal: null,
    breach: null, owed: [], report: null, wait: null, risk: 0.5, certainty: 0.5, sawYouAt: -1e9, sawYou: null, defiantUntil: -1, defiantFade: -1,
    smacked: {}, today: {}, present: true, arrived: S.day, lateFor: null, unseen: [] }, House.spot(home, r));
}
function newDay(S) {
  return { day: S.day, breaches: { minor: 0, moderate: 0, serious: 0 }, caught: 0, smacks: 0, unwarranted: 0, here: 0, sentSteward: 0, sentWarden: 0,
    writeUps: 0, noReport: 0, slipped: 0, stewardServed: 0, wardenServedDay: 0, deferredAt18: 0, reckoningQueue: 0, reckoningServed: 0,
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

// ── Fear: how likely a guest thinks they are to be caught, here and now. ──
function riskFor(S, g) {
  const P = S.player;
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
  else if (B.where === 'hide') walkTo(g, House.spot(r.pick(House.HIDES), r));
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
  if (g.lateFor) out.push('late');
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
  const care = x.by === 'steward' ? 0.6 : 1;
  if (q === 'fair') { hab[rule] = c01(hab[rule] + HB(0.07) * recv * now); g.stats.defiance = c01(g.stats.defiance - 0.04 * recv); g.stats.trust = c01(g.stats.trust + 0.03 * care * (1 - g.stats.trust)); g.stats.resentment = c01(g.stats.resentment - 0.02); S.cur.fair++; }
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
    goTo(pt) { if (P.busy) return false; P.path = House.route(P, pt); return true; },
    // A passing smack: warranted if a marker's up (or just faded), or a minor breach is going on. One real second, no stop.
    smack(id) {
      const g = byId(S, id); if (!g || P.busy || !g.present || Math.hypot(g.x - P.x, g.y - P.y) > 2.5) return false;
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
      const g = byId(S, id); if (!g || P.busy || !g.present) return false;
      const rr = r(); const c = caseOf(g); if (!c) return false;
      const witnessed = g.accord.witnessed;
      if (!witnessed) { P.path = House.route(P, { x: 35, y: 5.5, room: 'wardenSuite' }); g.path = House.route(g, { x: 34, y: 5.5, room: 'wardenSuite' }); }
      begin(S, g, c, 'warden', { immediate: true, witnessed, live: o.live, walk: !witnessed }, rr);
      S.cur.here++; save(rr); return true;
    },
    report(id, to) {
      const g = byId(S, id); if (!g || P.busy || !g.present || !g.owed.length || g.state === 'waiting' || g.state === 'reporting') return false;
      if (to === 'steward' && !g.accord.steward) return false;
      const rr = r(), t = tod(S);
      if (to === 'steward' && (t >= STEWARD.to)) to = 'warden';
      const go = c01(0.55 + 0.4 * g.stats.trust - 0.45 * g.stats.defiance + 0.3 * g.certainty - 0.3 * g.stats.resentment);
      g.report = { to, sentAt: S.t, deadline: S.t + 8 * M + House.dist(g, House.route(g, { x: 30, y: 1.5, room: 'corridor' })) / WALK, goes: rr.chance(Math.max(0.15, go)) };
      g.state = 'reporting'; g.breach = null;
      if (g.report.goes) walkTo(g, { x: 30, y: 1.5, room: 'corridor' }); else resume(S, g, rr);
      S.cur[to === 'steward' ? 'sentSteward' : 'sentWarden']++;
      log(S, 'report', `${g.name} sent to report to ${to === 'steward' ? 'the Steward' : 'you'}.`, { id });
      save(rr); return true;
    },
    writeUp(id) {
      const g = byId(S, id); if (!g || !g.owed.length) return false;
      if (!S.ledger.includes(id)) S.ledger.push(id);
      g.breach = null; S.cur.writeUps++; log(S, 'ledger', `${g.name} is in the ledger for the Reckoning.`, { id });
      const rr = r(); resume(S, g, rr); save(rr); return true;
    },
    praise(id) {
      const g = byId(S, id); if (!g || P.busy || !g.present || g.breach || Math.hypot(g.x - P.x, g.y - P.y) > 4) return false;
      if ((g.praisedAt || -1e9) > S.t - 60 * M) return false;
      g.praisedAt = S.t; g.stats.trust = c01(g.stats.trust + 0.02 * (1 - g.stats.trust));
      const b = block(S), rule = b.kind === 'work' ? 'diligent' : b.kind === 'muster' || b.kind === 'meal' ? 'punctual' : 'manners';
      g.habits[rule] = c01(g.habits[rule] + HB(0.015)); S.cur.praise++; return true;
    },
    // In your suite: see someone from your queue now.
    serve(id, o = {}) {
      const g = byId(S, id); if (!g || P.busy || g.state !== 'waiting' || g.wait.queue !== 'warden' || P.room !== 'wardenSuite' && P.room !== 'corridor') return false;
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
function resume(S, g, r) { g.state = 'routine'; g.goal = null; g.path = []; g.ledBy = null; }
// (off the bench: someone left waiting with nothing to answer for goes back to their day)
function dropFromQueue(S, g) { for (const q of ['steward', 'warden']) S.queues[q] = S.queues[q].filter(x => x !== g.id); g.wait = null; if (g.state === 'waiting') { g.state = 'routine'; g.goal = null; g.path = []; } }

// A correction begins: the Warden's (P.busy) or the Steward's (S.steward.busy). Its length comes from the engine, unless it's played live.
function begin(S, g, c, by, x, r) {
  const dur = x.live ? null : correctionSecs(g, c.band, r, by);
  const walk = x.walk ? House.dist(S.player, S.player.path) / PLAYER_WALK : 0;
  const job = { id: g.id, c, by, x, start: S.t, until: dur == null ? null : S.t + walk + dur.secs, plan: dur };
  if (by === 'warden') { S.player.busy = job; } else S.steward.busy = job;
  if (g.wait) { S.cur.waits.push((S.t - g.wait.since) / M); if (waitBand(S, g) === 'red') S.cur.reds++; }
  dropFromQueue(S, g); S.ledger = S.ledger.filter(id => id !== g.id);
  g.state = 'correcting'; g.breach = null; g.report = null;
  if (x.immediate && x.witnessed) onlookers(S, g, r);
  log(S, 'correct', `${by === 'warden' ? 'You' : 'The Steward'} ${x.immediate ? 'deal with' : 'see'} ${g.name}: ${BREACHES[c.key].label.toLowerCase()} (${Engine.BANDS[c.band].label}).`, { id: g.id });
}
// How long, in game seconds, and where it ends: the hearing, the correction (the engine, at the clock's rate), and the aftercare. The
// Steward is slower, hears less (a lie gets past them more often) and misjudges the band more.
function correctionSecs(g, band, r, by) {
  let aim = band, need = band;
  const lies = r.chance((1 - g.habits.honest) * (1 - g.stats.guilt) * g.stats.defiance);
  if (lies && !r.chance(by === 'warden' ? 0.8 : 0.45)) aim = Math.max(0, band - 1);
  else if (lies) { aim = Math.min(4, band + 1); need = aim; }   // a lie caught is a lie answered for
  if (by === 'steward' && r.chance(STEWARD.misjudge)) aim = clamp(aim + (r.chance(0.5) ? 1 : -1), 0, 4);
  const p = Play.play(g, aim, r);
  const slow = by === 'steward' ? STEWARD.slower[0] + r.next() * (STEWARD.slower[1] - STEWARD.slower[0]) : 1;
  const secs = (p.secs * R + HEARING[aim] + AFTERCARE[aim]) * slow;
  return { secs, reached: p.word ? aim : p.band, word: p.word, aim, need, lied: lies };
}
function end(S, g, res) {
  const P = S.player, job = P.busy && P.busy.id === g.id ? P.busy : S.steward.busy && S.steward.busy.id === g.id ? S.steward.busy : null;
  if (!job) return;
  // (played live and cut off before it ended, at lights out: as far as it got, which the scene alone knows, so counted as nothing reached)
  const reached = res && res.peak != null ? Engine.bandOf(res.peak) : job.plan ? job.plan.reached : 0;
  const word = !!(res && res.word) || job.plan && job.plan.word;
  // The worst of what they owed is judged against what was reached; the rest are covered by it (a little habit each, if it was fair).
  const main = job.c.all.find(o => o.key === job.c.key) || job.c.all[0];
  const worst = judge(S, g, Object.assign({}, main, { band: job.plan && job.plan.need != null ? job.plan.need : job.c.band }), reached, Object.assign({}, job.x, { by: job.by, word }));
  for (const o of job.c.all) if (o !== main && worst === 'fair') { const rl = BREACHES[o.key].rule; g.habits[rl] = c01(g.habits[rl] + HB(0.03)); }
  g.owed = g.owed.filter(o => !job.c.all.includes(o));
  if (job.by === 'warden') { P.busy = null; if (!job.x.immediate) S.cur[tod(S) >= 20 * H ? 'reckoningServed' : 'wardenServedDay']++; } else { S.steward.busy = null; S.cur.stewardServed++; }
  g.state = 'routine'; g.path = []; g.goal = null;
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
    log(S, 'caught', `You catch ${g.name}: ${BREACHES[g.breach.key].label.toLowerCase()}.`, { id: g.id });
  }
  // The suites.
  if (P.busy && P.busy.until != null && S.t >= P.busy.until) end(S, byId(S, P.busy.id), null);
  stewardStep(S, r);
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
      if (r.chance(u * (1 - fear) * dt / M)) { const br = startBreach(S, g, k, r); if (br.hidden) g.unseen.push(br); break; }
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
function routine(S, g, b, r, changed) {
  if (changed || !g.goal) {
    const pt = placeFor(S, g, b, r);
    // Punctuality: some set off late, by how little the habit's set.
    const late = b.kind !== 'free' && b.kind !== 'quiet' && b.kind !== 'night' && changed && r.chance(0.5 * (1 - g.habits.punctual) * (TRAITS[g.trait].tempt.late || 1));
    g.setOff = S.t + (late ? r.range(6, 15) * M : r.range(0, 2) * M); g.pending = pt; g.goal = pt; g.lateFor = null;
    if (late) g.lateTo = b.from;
  }
  if (g.pending && S.t >= g.setOff) { walkTo(g, g.pending); g.pending = null; }
  // Arriving after the block began, with you there to see, is late.
  if (g.lateTo != null && arrived(g) && !g.pending) {
    g.lateTo = null; g.lateFor = S.t + 2 * M; const br = commit(S, g, 'late', r); br.until = S.t + 2 * M; g.breach = br;
  }
  if (g.lateFor && S.t > g.lateFor) g.lateFor = null;
}
function toBench(S, g, to, r) {
  g.state = 'waiting';
  g.wait = { queue: to, since: S.t, arrivedAt: S.t, order: g.report ? g.report.sentAt : S.t };
  const q = S.queues[to]; if (!q.includes(g.id)) q.push(g.id);
  seat(S, r);
}
function seat(S) {
  const waiting = S.guests.filter(g => g.state === 'waiting').sort((a, z) => a.wait.arrivedAt - z.wait.arrivedAt);
  waiting.forEach((g, i) => { const p = i < House.BENCH.length ? Object.assign({ room: 'corridor' }, House.BENCH[i]) : House.WALL(i - House.BENCH.length); g.path = House.route(g, p); g.seat = i; });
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
function stewardStep(S, r) {
  const St = S.steward, t = tod(S);
  if (St.busy && S.t >= St.busy.until) end(S, byId(S, St.busy.id), null);
  if (St.busy || t < STEWARD.from || t >= STEWARD.to || (t >= 12 * H + 30 * M && t < 13 * H + 30 * M)) return;
  const next = S.queues.steward.map(id => byId(S, id)).find(g => g && g.state === 'waiting' && g.room === 'corridor' && !g.path.length);
  if (!next) return;
  const c = caseOf(next); if (!c) { dropFromQueue(S, next); return; }
  begin(S, next, c, 'steward', { wait: waitBand(S, next), waited: S.t - next.wait.since }, r);
}

// ── The day's turning points ──
function lunch(S, r, start) {
  for (const g of S.guests) {
    if (!g.present) continue;
    if (start && (g.state === 'waiting' || (g.state === 'reporting' && g.report.goes))) { g.state = 'eating'; g.held = g.wait ? g.wait.queue : g.report.to; walkTo(g, House.spot('refectory', r)); }
    else if (!start && g.state === 'eating') { const q = g.held; g.state = 'reporting'; g.report = g.report || { to: q, sentAt: g.wait ? g.wait.order : S.t }; g.report.goes = true; g.report.deadline = S.t + 30 * M; g.wait = null; walkTo(g, { x: 30, y: 1.5, room: 'corridor' }); }
  }
}
// 18:00: everyone waiting, in either queue (or on their way), is deferred to 20:00 with their wait reset. The Steward's go in after yours,
// by when they were sent.
function defer(S, r) {
  const ids = [...S.queues.warden, ...S.queues.steward];
  for (const g of S.guests) if (g.present && g.state === 'reporting' && g.report && g.report.goes && !ids.includes(g.id)) ids.push(g.id);
  S.deferred = ids.map(id => byId(S, id)).filter(g => g && g.owed.length);
  S.cur.deferredAt18 = S.deferred.length;
  for (const g of S.deferred) { g.state = 'dinner'; g.wait = null; g.report = null; walkTo(g, House.spot('refectory', r)); }
  S.queues.steward = []; S.queues.warden = [];
  if (S.deferred.length) log(S, 'defer', `${S.deferred.length} deferred to the Reckoning.`);
}
function reckoning(S, r) {
  const q = S.deferred.slice();
  for (const id of S.ledger) { const g = byId(S, id); if (g && g.present && g.owed.length && !q.includes(g)) q.push(g); }
  for (const g of S.guests) if (g.present && g.owed.length && !q.includes(g) && g.state !== 'correcting') q.push(g);   // anyone else owing: called in
  for (const g of q) { g.state = 'reporting'; g.report = { to: 'warden', sentAt: S.t, deadline: S.t + 15 * M, goes: true }; walkTo(g, { x: 30, y: 1.5, room: 'corridor' }); }
  S.deferred = []; S.ledger = [];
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
  S.queues.steward = []; S.queues.warden = []; S.ledger = []; S.deferred = [];
  P.path = House.route(P, { x: 33, y: 20, room: 'study' });
}
// 07:00: last night found out, the day's figures kept, departures, and the morning muster.
function morning(S, r) {
  // Night breaches, found as evidence (or owned up to).
  for (const g of S.guests) {
    if (!g.present) continue;
    // What they got away with yesterday may turn up: crumbs, muddy boots, a duty not done, a creak on the stairs.
    for (const br of g.unseen) if (r.chance(EVIDENCE[br.key] || 0)) owe(S, g, br, 'evidence');
    g.unseen = [];
    if (r.chance(0.5 * (1 - g.habits.tidy) * (TRAITS[g.trait].tempt.untidy || 1))) { const br = commit(S, g, 'untidy', r); owe(S, g, br, 'evidence'); g.breach = null; }
    g.fatigue = 0; g.stats.fatigue = c01(g.stats.fatigue * 0.3 + 0.05);
    g.stats.resentment = c01(g.stats.resentment * 0.97);
  }
  endDay(S, r);
  S.day++; S.cur = newDay(S);
  for (const g of S.guests) { g.today = {}; g.smacked = {}; }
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
    const i = S.guests.indexOf(g), n = arrive(S, r, g.stream);
    S.guests[i] = n;
  }
  // The house grows (INTAKE): the next morning's arrivals, in pairs who come as friends.
  if (S.grow) for (const a of INTAKE.arrivals) if (a.day === S.day + 1) {
    const pair = [];
    for (const st of a.streams) {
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
    player: { x: S.player.x, y: S.player.y, room: S.player.room, busy: S.player.busy ? S.player.busy.id : null },
    steward: S.steward.busy ? S.steward.busy.id : null,
    guests: S.guests.filter(g => g.present).map(g => ({ id: g.id, name: g.name, x: g.x, y: g.y, room: g.room, state: g.state, markers: markers(S, g),
      wait: g.wait && g.state === 'waiting' ? { queue: g.wait.queue, mins: (S.t - g.wait.since) / M, of: patience(g, S) / M, band: waitBand(S, g) } : null,
      report: g.report && g.state === 'reporting' ? { to: g.report.to, left: (g.report.deadline - S.t) / M } : null,
      owed: g.owed.map(o => ({ key: o.key, band: o.band })), breach: g.breach && !g.breach.hidden ? g.breach.key : null })),
    queues: { steward: S.queues.steward.slice(), warden: S.queues.warden.slice() }, ledger: S.ledger.slice(), today: S.cur,
  };
}

const api_ = { setTempt, medianWait, create, step, api, view, clock, block, hhmm, markers, patience, waitBand, riskFor, caseOf, byId, R };
if (typeof module !== 'undefined' && module.exports) module.exports = api_;
root.Sim = api_;
})(typeof window !== 'undefined' ? window : globalThis);
