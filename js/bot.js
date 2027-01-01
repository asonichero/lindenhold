// Linden Hold: a Warden played by a bot, for the headless runs (tools/simulate.js) and the debug view's autoplay. Each policy is a way of
// playing; comparing them is how the balance is tuned (docs/design.md §10: smacking too much, sending too many away, too many scenes).
//
//   Bot.make(policy, { order? }) → ctl(S, A), for Sim.step · Bot.POLICIES
//   policy: balanced · sender (sends everything to your bench) · dealer (deals with everything where it happens) · smacker (smacks anything in
//   reach, fair or not) · lax (writes it up for the evening and no more)
//   order (who's seen first at the Reckoning): amber (whoever's nearest the end of their best moment, then the reds) · fifo · defiant (the
//   least patient first)
(function (root) {
'use strict';
const req = (name, file) => root[name] || require(file);
const C = req('Content', './content.js');
const House = req('House', './house.js');
const Sim = req('Sim', './sim.js');
const Engine = req('Engine', './engine.js');
const { H, M, BREACHES, MORNING } = C;
const POLICIES = ['balanced', 'sender', 'dealer', 'smacker', 'lax'];

// Where to look, by the kind of block: the duty rooms and the hiding places by day, the kitchen and the edge of the woods in free time.
const BEAT = {
  muster: ['hall'], meal: ['refectory', 'kitchen', 'hall'], work: ['garden', 'barn', 'kitchen', 'library', 'orchard', 'stairs', 'dormA', 'dormB', 'yard'],
  free: ['hall', 'kitchen', 'orchard', 'yard', 'library', 'garden', 'dormA', 'dormB'], quiet: ['study'], night: ['bedroom'],
};
const DWELL = 90;   // game seconds in a room before moving on

// What to say: the balanced way reads them (firm at intake; their induction what they need; a fair request granted, an unfair one refused;
// an extension for an elective who wants one, another fortnight for a referred guest who isn't there yet); the strict ways (smacker) are
// strict and firm, the lax let it all go; the rest take the first choice.
function talkPick(S, c, policy) {
  const g = c.staff ? null : Sim.byId(S, c.id), has = k => c.choices.some(x => x.k === k), first = c.choices[0].k;
  const pick = (...ks) => ks.find(has) || first;
  if (c.topic === 'intake') {
    const step = c.data.step || 0;
    if (step === 0) return policy === 'smacker' ? 'strict' : policy === 'lax' ? 'warm' : 'firm';
    if (step === 1) return policy === 'balanced' ? 'careful' : 'brief';
    if (step === 4) return policy === 'balanced' ? 'i' + Sim.inductionNeed(g) : policy === 'smacker' ? 'i3' : policy === 'lax' ? 'i0' : 'i2';
    return first;
  }
  if (policy === 'lax') return pick('yes', 'finish', 'signoff', 'kind', 'thanks', 'warm');
  if (policy === 'smacker') return pick('firm', 'push', 'warn', 'no', 'require', 'brisk', 'tales');
  if (policy !== 'balanced') return first;
  switch (c.topic) {
    case 'ask': return c.data.fair ? 'yes' : 'no';
    case 'test': return 'explain';
    case 'complain': return 'look';
    case 'confess': return 'thank';
    case 'review': return g.stream === 'referred' ? pick(Sim.meanHabit(g) >= 0.55 ? 'signoff' : 'require') : pick(c.data.state === 'wants' ? 'extend' : 'finish');
    case 'leaving': return 'warm';
    case 'chat': return c.data.subject ? pick('listen', 'encourage', 'kind', 'thanks', 'careful', 'noted', 'ok') : pick(g && g.owed.length ? 'owed' : 'how');
    default: return pick('thanks', 'warm');
  }
}

function make(policy = 'balanced', o = {}) {
  const order = o.order || 'amber';
  const st = { dwellUntil: 0, chase: null, smackedAt: {}, pingSeen: 0 };
  return function ctl(S, A) {
    const P = S.player, t = Sim.block(S), tod = S.t % (24 * H), rng = Engine.Rng.create((S.t * 7919 + S.seed) >>> 0);
    // A conversation: answered once it's said (talkPick), and ended once it's done.
    if (P.busy && P.busy.kind === 'talk') {
      const c = P.busy.conv; if (S.t < c.ready) return;
      A.say(c.done ? 'end' : talkPick(S, c, policy)); return;
    }
    // Aftercare, after a spanking: corner time always (balanced), a kind word, a firm one for the defiant, held after a Moderate or more if
    // their Accord allows it. Other policies: a kind word.
    if (P.busy && P.busy.kind === 'after' && !P.busy.chosen) {
      const g = Sim.byId(S, P.busy.id), band = st.lastBand || 0;
      const k = policy === 'balanced' ? ['corner', 'kind'].concat(g.stats.defiance > 0.5 ? ['firm'] : [], band >= 2 && g.accord.held ? ['held'] : []) : ['kind'];
      A.after(g.id, k); return;
    }
    // At the hearing, what they say for themselves: the balanced way checks the bracelet's log when it records it, presses a denial (or what
    // the less honest say) and accepts the rest; the lax accept everything; the others press, then accept.
    if (P.busy && (P.busy.kind === 'hearing' || P.busy.kind === 'decide') && P.busy.account && P.busy.account.state === 'open') {
      const g = Sim.byId(S, P.busy.id), ac = P.busy.account;
      if (policy === 'balanced' && ac.log && !ac.logged) { A.ask(g.id, 'log'); return; }
      if (policy !== 'lax' && !ac.pressed && (policy !== 'balanced' || ac.kind === 'deny' || (ac.kind !== 'confess' && g.habits.honest < 0.45))) { A.ask(g.id, 'press'); return; }
      if (P.busy.kind === 'decide' || policy === 'lax') { A.ask(g.id, 'accept'); if (!P.busy) return; }
    }
    // After an appointment's conversation: the balanced way (the house's usual); the others always spank, but for the lax, who sets lines.
    if (P.busy && P.busy.kind === 'decide') {
      const g = Sim.byId(S, P.busy.id); st.lastBand = (Sim.caseOf(g) || {}).band || 0;
      // (from the bench by day, not an appointment: a spanking, as it always was before the hearing came to it)
      A.decide(g.id, P.busy.bench && policy !== 'lax' ? 'spank' : policy === 'balanced' ? Sim.decideFor(S, g) : policy === 'lax' ? 'lines' : 'spank'); return;
    }
    if (P.busy || P.asleep || P.who === 'away' || P.lunch) return;
    const T = Sim.turnsOf(S);
    // 06:00: the Night Steward's report in your study, then the day planned from the book; at the muster by 07:00.
    if (tod >= MORNING.rise && tod < T.muster && Sim.wardenOn(S)) {
      if (!S.reported && tod < MORNING.rota) { if (P.room !== 'study' && !P.path.length) A.goTo(House.SUITE); return; }
      for (const g of S.guests) if (g.present && g.owed.length && g.state === 'routine' && !g.sanction && !S.ledger.includes(g.id) && !S.appts.some(a => a.id === g.id)) plan(S, A, g, false);
      if (tod > T.muster - 15 * M && P.room !== 'hall' && !P.path.length) A.goTo({ x: 26, y: 13, room: 'hall' });
      return;
    }
    // Someone on the bench to be seen for leaving (Sunday, from 16:00): to your study, and see them.
    { const kq = S.queues.warden.map(id => Sim.byId(S, id)).filter(g => g && g.state === 'waiting' && g.wait.kind === 'leaving' && !g.path.length);
      if (kq.length && !S.deputy.on && tod < T.defer) { if (P.room === 'study' || P.room === 'stairs') { A.serve(kq[0].id); return; } if (!P.path.length || P.path[P.path.length - 1].room !== 'study') { A.goTo(House.SUITE); return; } return; } }
    // Someone coming to find you: wait for them.
    { const a = S.guests.find(g => g.present && g.approach); if (a && Math.hypot(a.x - P.x, a.y - P.y) < 14 && tod < T.reckoning) { if (P.path.length) A.goTo({ x: P.x, y: P.y, room: P.room }); return; } }
    const reck = (tod >= T.reckoning && tod < T.lightsOut || S.late) && !S.deputy.on;
    // The Reckoning: in your suite, seeing the queue in your order.
    if (reck) {
      if (P.room !== 'study') { if (!P.path.length) A.goTo(House.SUITE); return; }
      const q = S.queues.warden.map(id => Sim.byId(S, id)).filter(g => g && g.state === 'waiting' && !g.path.length);
      if (!q.length) return;
      const frac = g => (S.t - g.wait.since) / Sim.patience(g, S);
      let pick;
      if (order === 'fifo') pick = q[0];
      else if (order === 'defiant') pick = q.slice().sort((a, z) => a.temper - z.temper)[0];
      else { const amb = q.filter(g => frac(g) >= 0.4 && frac(g) < 1).sort((a, z) => frac(z) - frac(a)); pick = amb[0] || q.filter(g => frac(g) >= 1)[0] || q[0]; }
      A.serve(pick.id);
      return;
    }
    if (t.kind === 'night') return;
    const seen = S.guests.filter(g => g.present && House.sees(P, g) && g.state !== 'correcting' && g.state !== 'waiting');
    const close = g => Math.hypot(g.x - P.x, g.y - P.y) <= 2.5;
    // Respond to what's in front of you.
    for (const g of seen) {
      const mk = Sim.markers(S, g), defiant = mk.includes('defiant');
      const owed = g.owed.length ? Sim.caseOf(g) : null;
      const minorNow = g.breach && !g.breach.hidden && BREACHES[g.breach.key].tier === 'minor';
      if (policy === 'lax') { if (owed && !S.ledger.includes(g.id)) A.writeUp(g.id); continue; }
      if (policy === 'smacker') {
        const ready = (st.smackedAt[g.id] || -1e9) < S.t - 5 * M;
        if (ready && (defiant || (g.breach && !g.breach.hidden)) && close(g)) { if (A.smack(g.id)) { st.smackedAt[g.id] = S.t; return; } }
        if ((defiant || g.breach) && !close(g)) { A.goTo({ x: g.x, y: g.y, room: g.room }); return; }
        if (close(g) && rng.chance(0.03) && (st.smackedAt[g.id] || 0) < S.t - 30 * M) { st.smackedAt[g.id] = S.t; A.smack(g.id); return; }
        continue;
      }
      // A mood to fix, to hand: a passing smack (balanced); it settles nothing, so what they owe is still dealt with below.
      if ((defiant || minorNow) && policy === 'balanced' && (st.smackedAt[g.id] || -1e9) < S.t - 5 * M) {
        if (close(g)) { st.smackedAt[g.id] = S.t; A.smack(g.id); return; }
        if (Math.hypot(g.x - P.x, g.y - P.y) < 9) { A.goTo({ x: g.x, y: g.y, room: g.room }); return; }
      }
      if (!owed) {
        if (policy === 'balanced' && close(g) && !g.breach && rng.chance(0.02)) A.praise(g.id);
        continue;
      }
      if (g.state === 'reporting' || g.sanction || S.appts.some(a => a.id === g.id)) continue;
      const band = owed.band; st.lastBand = band;
      if (policy === 'dealer') { if (A.here(g.id)) return; continue; }
      if (policy === 'sender') { if (!S.ledger.includes(g.id)) A.report(g.id); continue; }
      // Balanced: a firm word for the smallest, corner time in the hall for a Light one, there and then; a Moderate to the bench (or there,
      // if it may be seen and the bench is filling), or an appointment if it's full; anything Firm or worse there and then.
      const near = Math.hypot(g.x - P.x, g.y - P.y) <= 6;
      if (band <= 1 && !near) { A.goTo({ x: g.x, y: g.y, room: g.room }); return; }   // (go to them: it's said to their face)
      if (band === 0) { if (A.sanction(g.id, 'word')) return; }
      if (band === 1) { if (A.sanction(g.id, 'corner')) continue; }
      if (band >= 3 || (band === 2 && g.accord.witnessed && Sim.benchCount(S) >= 3)) { if (A.here(g.id)) return; continue; }
      if (!S.ledger.includes(g.id) && !A.report(g.id)) plan(S, A, g, true);
    }
    // The app: read anyone's bracelet log with something on it a few minutes old.
    for (const g of S.guests) if (g.present && g.log.some(br => !br.seen && S.t - br.t > 5 * M)) A.check(g.id);
    // Things found out (evidence, a confession, the bracelet log): sent to wait, or told to see you tonight.
    for (const g of S.guests) {
      if (!g.present || !g.owed.length || g.state !== 'routine' || S.ledger.includes(g.id)) continue;
      if (g.owed.every(e => e.how === 'act')) continue;
      if (g.sanction || S.appts.some(a => a.id === g.id)) continue;
      if (policy === 'lax' || policy === 'smacker' || policy === 'dealer') { A.writeUp(g.id); continue; }
      if (policy === 'sender') { if (tod < T.appointBy - 15 * M) A.report(g.id); else A.writeUp(g.id); continue; }
      plan(S, A, g, false);
    }
    // Your own queue by day: step in when someone's at their best moment and you're near.
    if (policy !== 'lax' && S.queues.warden.length && tod < T.defer && !S.deputy.on) {
      const q = S.queues.warden.map(id => Sim.byId(S, id)).filter(g => g && g.state === 'waiting' && !g.path.length);
      const ripe = q.find(g => (S.t - g.wait.since) / Sim.patience(g, S) >= 0.4);
      if (ripe) {
        if (P.room === 'study' || P.room === 'stairs') { A.serve(ripe.id); return; }
        if (!P.path.length || P.path[P.path.length - 1].room !== 'study') { A.goTo(House.SUITE); return; }
      }
    }
    // The phone: go and see who's not where they should be (not the lax: they let the log speak for them in the morning).
    if (policy !== 'lax') {
      const ping = S.phone.filter(p => p.t > st.pingSeen && S.t - p.t < 15 * M).find(p => { const g = Sim.byId(S, p.id); return g && g.present && g.away && g.away.pinged; });
      if (ping) { const g = Sim.byId(S, ping.id); st.pingSeen = ping.t; A.goTo({ x: g.x, y: g.y, room: g.room }); st.dwellUntil = S.t + DWELL + 300; return; }
    }
    // Walk the beat.
    if (!P.path.length && S.t >= st.dwellUntil) {
      const beat = BEAT[t.kind] || BEAT.free;
      const room = rng.pick(beat.filter(r => r !== P.room)) || beat[0];
      A.goTo(House.spot(room, rng)); st.dwellUntil = S.t + DWELL + 600;
    }
    if (!P.path.length && st.dwellUntil > S.t + DWELL) st.dwellUntil = S.t + DWELL;
  };
}

// Planning someone's answer for later (balanced): lines for the smallest things, an appointment at the next slot with room (the break, or
// free time) for anything bigger, extra chores for a Moderate if the slots are full, and tonight for the rest.
function plan(S, A, g, inPerson) {
  const c = Sim.caseOf(g); if (!c) return;
  const tod = S.t % (24 * H);
  if (c.band <= 1) { if (A.sanction(g.id, 'lines')) return; }
  for (const at of Sim.slotsFor(S)) if (at > tod + 10 * M && A.appoint(g.id, at)) return;
  if (c.band === 2 && A.sanction(g.id, 'chore')) return;
  A.writeUp(g.id);
}

const api = { talkPick, make, POLICIES };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
root.Bot = api;
})(typeof window !== 'undefined' ? window : globalThis);
