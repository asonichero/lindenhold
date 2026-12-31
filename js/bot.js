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
const { H, M, BREACHES } = C;
const POLICIES = ['balanced', 'sender', 'dealer', 'smacker', 'lax'];

// Where to look, by the kind of block: the duty rooms and the hiding places by day, the kitchen and the edge of the woods in free time.
const BEAT = {
  muster: ['hall'], meal: ['refectory', 'kitchen', 'hall'], work: ['garden', 'barn', 'kitchen', 'library', 'orchard', 'stairs', 'dormA', 'dormB', 'yard'],
  free: ['hall', 'kitchen', 'orchard', 'yard', 'library', 'garden', 'dormA', 'dormB'], quiet: ['study'], night: ['bedroom'],
};
const DWELL = 90;   // game seconds in a room before moving on

function make(policy = 'balanced', o = {}) {
  const order = o.order || 'amber';
  const st = { dwellUntil: 0, chase: null, smackedAt: {}, pingSeen: 0 };
  return function ctl(S, A) {
    const P = S.player, t = Sim.block(S), tod = S.t % (24 * H), rng = Engine.Rng.create((S.t * 7919 + S.seed) >>> 0);
    if (P.busy || P.asleep) return;
    const reck = tod >= 20 * H && tod < 22 * H;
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
        if (ready && (defiant || (g.breach && !g.breach.hidden) || (owed && g.owed.some(e => e.how === 'act'))) && close(g)) { if (A.smack(g.id)) { st.smackedAt[g.id] = S.t; return; } }
        if ((defiant || g.breach) && !close(g)) { A.goTo({ x: g.x, y: g.y, room: g.room }); return; }
        if (close(g) && rng.chance(0.03) && (st.smackedAt[g.id] || 0) < S.t - 30 * M) { st.smackedAt[g.id] = S.t; A.smack(g.id); return; }
        continue;
      }
      // Minor and to hand: a passing smack (balanced), or the policy's way.
      if ((defiant || minorNow) && policy === 'balanced') {
        if (close(g)) { A.smack(g.id); return; }
        if (Math.hypot(g.x - P.x, g.y - P.y) < 9) { A.goTo({ x: g.x, y: g.y, room: g.room }); return; }
      }
      if (!owed) {
        if (policy === 'balanced' && close(g) && !g.breach && rng.chance(0.02)) A.praise(g.id);
        continue;
      }
      if (g.state === 'reporting') continue;
      const band = owed.band;
      if (policy === 'dealer') { if (A.here(g.id)) return; continue; }
      if (policy === 'sender') { if (!S.ledger.includes(g.id)) A.report(g.id); continue; }
      // Balanced: small and serious things settled there and then; middling ones there if it's allowed to be seen and the bench is
      // already full, else sent to the bench.
      if (band <= 1 || band >= 3) { if (A.here(g.id)) return; continue; }
      if (g.accord.witnessed && S.queues.warden.length >= 3) { if (A.here(g.id)) return; continue; }
      if (!S.ledger.includes(g.id)) A.report(g.id);
    }
    // The app: read anyone's bracelet log with something on it a few minutes old.
    for (const g of S.guests) if (g.present && g.log.some(br => !br.seen && S.t - br.t > 5 * M)) A.check(g.id);
    // Things found out (evidence, a confession, the bracelet log): sent to wait, or told to see you tonight.
    for (const g of S.guests) {
      if (!g.present || !g.owed.length || g.state !== 'routine' || S.ledger.includes(g.id)) continue;
      if (g.owed.every(e => e.how === 'act')) continue;
      if (policy === 'lax' || policy === 'smacker' || policy === 'dealer') { A.writeUp(g.id); continue; }
      if (tod < 17 * H + 30 * M) A.report(g.id); else A.writeUp(g.id);
    }
    // Your own queue by day: step in when someone's at their best moment and you're near.
    if (policy !== 'lax' && S.queues.warden.length && tod < 18 * H) {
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

const api = { make, POLICIES };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
root.Bot = api;
})(typeof window !== 'undefined' ? window : globalThis);
