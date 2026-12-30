// Linden Hold: a correction played headless on the engine (js/engine.js), the way a typical player would: the hand first at the usual pace
// and strength, the firmest implement their Accord allows once they're warm enough for it, a notch firmer and faster whenever their distress
// has levelled off short of where it needs to be, and "that's enough" once it's at the aim. Used by tools/calibrate.js to time the bands,
// and by the sim for every correction nobody is watching closely (the Steward's, and the Warden's when a bot is playing).
//
//   Play.play(guest, band, rng, { aim? (a distress to stop at; default the band's middle) }) → { secs (real seconds to "that's enough"),
//   total, peak, band (reached), word (their word was called), hits }
(function (root) {
'use strict';
const req = (name, file) => root[name] || require(file);
const Engine = req('Engine', './engine.js');
const Guests = req('Guests', './guests.js');
const { Correction, Rng, mid } = Engine;
const DT = 1 / 30;
const RANK = { hand: 0, spoon: 1, hairbrush: 2, belt: 3, paddle: 4 };
const rank = k => RANK[k] == null ? 0 : RANK[k];

function play(guest, b, rng, o = {}) {
  const target = o.aim != null ? o.aim : mid(b);
  const c = Correction.create({ profile: guest.profile, rel: Guests.rel(guest), position: 'otk', implement: 'hand',
    clothes: { top: 'down', bottoms: guest.accord.bare ? 'down' : 'up', under: guest.accord.bare ? 'down' : 'up' }, rng: Rng.create(rng.int(1, 1e9)) });
  let s = 1, pace = 1, best = 0, sinceRise = 0, t = 0, ended = null;
  const firmest = guest.profile.limits.implements.slice().sort((a, z) => rank(z) - rank(a));
  c.set({ strength: s, pace });
  while (!c.result && t < 3600) {
    if (c.covering) c.takeHand();
    if (!c.st.ending && !c.st.word) {
      const d = c.distress();
      if (d >= target) { c.run(false); c.end(); ended = t; }
      else {
        c.run(true);
        for (const k of firmest) { if (k !== c.st.implement && c.warmFor(k) && rank(k) > rank(c.st.implement)) { c.implement(k); break; } }
        if (d > best + 0.01) { best = d; sinceRise = 0; } else sinceRise += DT;
        if (sinceRise > 15) { s = Math.min(1.5, s + 0.25); pace = Math.min(1.75, pace + 0.25); c.set({ strength: s, pace }); sinceRise = 0; }
      }
    }
    c.update(DT); t += DT;
  }
  if (!c.result) { c.end(); for (let i = 0; i < 2000 && !c.result; i++) { c.update(0.05); t += 0.05; } }
  const r = c.result || {};
  return { secs: ended == null ? t : ended, total: t, peak: r.peak || 0, band: Engine.bandOf(r.peak || 0), word: r.outcome === 'word', hits: r.hits || 0 };
}

const api = { play };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
root.Play = api;
})(typeof window !== 'undefined' ? window : globalThis);
