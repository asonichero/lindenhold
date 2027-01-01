// Linden Hold: guests, made procedurally. Every guest is an adult (18 or over): their stream sets the age range, and Subbi's Sub.create,
// which builds the profile the correction engine reads, refuses anyone under 18 as well. Each has an Accord: what may be used, whether it may
// be witnessed, their location bracelet, and their word (Red), which stops anything at once.
//
//   Guests.generate(rng, { id, stream?, trait? }) → guest · Guests.rel(guest) → the engine's relationship input · Guests.house(rng, n) → n guests,
//   half of each stream, with friendships among them · Guests.temper(guest) → their patience factor (0.6–1.5)
(function (root) {
'use strict';
const req = (name, file) => root[name] || require(file);
const Content = req('Content', './content.js');
const Engine = req('Engine', './engine.js');
const { TRAITS, STREAMS, RULES, WAIT } = Content;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

const FIRST = {
  f: ['Ada', 'Bea', 'Celia', 'Delphine', 'Elise', 'Freya', 'Greta', 'Hattie', 'Iris', 'Jess', 'Kira', 'Lottie', 'Mara', 'Nell', 'Odile', 'Pippa', 'Rosa', 'Tess', 'Vera', 'Wren', 'Yara', 'Zadie'],
  m: ['Alfie', 'Bram', 'Cyrus', 'Dorian', 'Emil', 'Felix', 'Hugo', 'Ivo', 'Jonah', 'Kit', 'Leon', 'Milo', 'Nico', 'Otto', 'Pascal', 'Rafe', 'Silas', 'Theo', 'Ulric', 'Wilf', 'Xavi', 'Zane'],
};
const LAST = ['Ashdown', 'Bellweather', 'Calloway', 'Dunmore', 'Everly', 'Fairhurst', 'Garrow', 'Hartwell', 'Ingram', 'Jessop', 'Kestrel', 'Lockwood',
  'Marlowe', 'Northcott', 'Oakley', 'Penhallow', 'Quarles', 'Ravenscroft', 'Sutherby', 'Thorne', 'Underhill', 'Vane', 'Whitlock', 'Yardley'];
const SKIN = ['#f6d7c3', '#eec1a0', '#e0a989', '#c98d68', '#a86f4c', '#8a5638', '#6b3f28', '#4e2c1d'];
const HAIR = ['#2a201c', '#4a3022', '#6e4a30', '#9a6a3e', '#c89a5a', '#e3c58a', '#a83a2a', '#d8d2c8'];
const EYES = ['#4a3020', '#6a4a2a', '#3a5a8a', '#4a7a5a', '#6a6a7a'];
// The house's own kit: a linen shirt or a jumper, and dark trousers or a skirt.
const TOPS = ['#e8e2d6', '#d8b8a0', '#5a8ac8', '#4a8a7a', '#7a5aa8', '#c85a5a'];
const BOTTOMS = ['#3d4a73', '#5a4a42', '#3a3a3e', '#4a5a3a'];

const range = (rng, [a, b]) => rng.range(a, b);
// Patience factor: 1 for a middling guest, down to 0.6 for the most defiant, up to 1.5 for the most compliant (docs/design.md §8).
function temper(g) {
  const t = TRAITS[g.trait].temper * (1 + 0.6 * (g.stats.trust - 0.5) - 0.9 * (g.stats.defiance - 0.4));
  return clamp(t, WAIT.temperLo, WAIT.temperHi);
}

function generate(rng, o = {}) {
  const stream = o.stream || (rng.chance(0.5) ? 'elective' : 'referred'), S = STREAMS[stream];
  const body = rng.chance(0.5) ? 'f' : 'm', pronouns = rng.chance(0.1) ? 'they' : body === 'f' ? 'she' : 'he';
  const trait = o.trait || rng.pick(Object.keys(TRAITS));
  const age = rng.int(S.age[0], S.age[1]);
  const habits = {}; for (const k in RULES) habits[k] = clamp(range(rng, S.habit) + rng.range(-0.1, 0.1), 0, 1);
  const stats = { trust: range(rng, S.trust), defiance: range(rng, S.defiance), guilt: range(rng, S.guilt), resentment: range(rng, S.resentment), fatigue: rng.range(0.05, 0.2) };
  if (TRAITS[trait].guilty) stats.guilt = clamp(stats.guilt + 0.2, 0, 1);
  // The Accord. Most allow witnessed correction (docs/design.md §7); all wear a location bracelet; implements beyond the hand vary.
  const implements_ = ['hand'];
  if (rng.chance(0.85)) implements_.push('hairbrush');
  if (rng.chance(0.55)) implements_.push('paddle');
  if (rng.chance(0.35)) implements_.push('belt');
  // (the draw that once set a clothing limit is still made, so a seeded house is the same house: every spanking now starts clothed)
  const witnessed = rng.chance(0.85); rng.chance(0.6);
  const accord = { witnessed, bracelet: true, implements: implements_, held: rng.chance(0.7), word: 'Red' };
  const style = { sloucher: 'repetition', restless: 'overt', overachiever: 'control', ringleader: 'overt', sneak: 'charm', mouthy: 'overt', eager: 'control' }[trait];
  const name = rng.pick(FIRST[body]);
  const look = { skin: rng.pick(SKIN), hair: rng.pick(HAIR), eyes: rng.pick(EYES), hairStyle: rng.pick(body === 'f' ? ['long', 'bob', 'ponytail', 'short'] : ['short', 'short', 'bob']),
    top: rng.pick(TOPS), bottoms: rng.pick(BOTTOMS), shoes: '#5a4a42', topStyle: rng.pick(['tee', 'long']), bottomsStyle: body === 'f' && rng.chance(0.4) ? 'skirt' : 'trousers' };
  const profile = Engine.Sub.create({ name, age, pronouns, body, style, reasons: [stream === 'elective' ? rng.pick(['guilt', 'habits', 'behaviour', 'release']) : 'behaviour'],
    limits: { consequences: ['warning', 'lines', 'corner', 'privileges', 'spanking'], implements: implements_.filter(k => k !== 'hand') },
    pain: { tolerance: rng.range(0.25, 0.8), resilience: rng.range(0.25, 0.8) }, look }, rng);
  const g = { id: o.id || 'g' + rng.int(1e5, 1e6), name, surname: rng.pick(LAST), age, body, pronouns, stream, trait, habits, stats, accord, look, profile, friends: [] };
  g.temper = temper(g);
  return g;
}

// The engine's relationship input: how far they've given themselves to it (submission), how safe they feel (comfort), how defiant and
// resentful they come in.
const rel = g => ({ submission: clamp(0.2 + 0.6 * g.stats.trust, 0, 1), comfort: clamp(g.stats.trust, 0, 1), desire: 0,
  defiance: clamp(g.stats.defiance, 0, 1), resentment: clamp(g.stats.resentment, 0, 1) });

// A household: n guests, at least minEach from each stream and the rest at random (referred with chance pRef), shuffled; distinct names, each with one or two friends (a ringleader with more).
function house(rng, n = 6, minEach = 2, pRef = 0.5) {
  const out = [], used = new Set();
  const streams = [];
  for (let i = 0; i < n; i++) streams.push(i < minEach ? 'referred' : i < 2 * minEach ? 'elective' : rng.chance(pRef) ? 'referred' : 'elective');
  for (let i = streams.length - 1; i > 0; i--) { const j = rng.int(0, i); [streams[i], streams[j]] = [streams[j], streams[i]]; }
  for (let i = 0; i < n; i++) {
    let g; do { g = generate(rng, { id: 'g' + i, stream: streams[i] }); } while (used.has(g.name));
    used.add(g.name); out.push(g);
  }
  for (const g of out) {
    const want = TRAITS[g.trait].leads ? 3 : rng.int(1, 2);
    while (g.friends.length < want) {
      const f = rng.pick(out); if (f === g || g.friends.includes(f.id)) { if (out.length < 3) break; continue; }
      g.friends.push(f.id); if (!f.friends.includes(g.id)) f.friends.push(g.id);
    }
  }
  return out;
}

const api = { generate, rel, house, temper };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
root.Guests = api;
})(typeof window !== 'undefined' ? window : globalThis);
