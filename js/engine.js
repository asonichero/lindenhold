// Linden Hold: the correction engine, borrowed from Subbi for now (vendor/subbi: Thorn's pain model and correction, unchanged), set to
// Birchwood's fairness scale. Birchwood (after Little Red's Lessons) puts "too harsh" at a distress of 1.5, where Subbi (after Meridian)
// put it at 2, so the bar is brought back down here, and the points where they cry and go still with it, in the same proportion.
//
// Birchwood's bands: what each breach needs (the peak distress a fair answer reaches).
//
//   Engine.Pain · Engine.Sub · Engine.Correction · Engine.Rng · Engine.BANDS · Engine.bandOf(peak) → index (5: too harsh)
//   · Engine.mid(band) → the band's midpoint
(function (root) {
'use strict';
const req = (name, file) => root[name] || require(file);
const Rng = req('Rng', '../vendor/subbi/rng.js');
const Pain = req('Pain', '../vendor/subbi/pain.js');
const Sub = req('Sub', '../vendor/subbi/sub.js');
const Correction = req('Correction', '../vendor/subbi/correction.js');

// Birchwood's bar (redlessons' 1.5), with crying and stillness where Meridian had them between the edge and the bar (70% and 80% of the way).
const P = Pain.PAIN;
P.TOO_HARSH = 1.5; P.CRYING = 1.35; P.STILL = 1.4;
P.BANDS = [[0.3, 'composed'], [0.6, 'flinching'], [0.9, 'struggling'], [1, 'close to the edge of resistance'], [1.5, 'past the edge of resistance: most receptive'], [Infinity, 'too harsh']];

// Birchwood's fairness bands: [low, high) of peak distress.
const BANDS = [
  { key: 'minimal', label: 'Minimal', lo: 0, hi: 0.2 },
  { key: 'light', label: 'Light', lo: 0.2, hi: 0.55 },
  { key: 'moderate', label: 'Moderate', lo: 0.55, hi: 0.9 },
  { key: 'firm', label: 'Firm', lo: 0.9, hi: 1.2 },
  { key: 'severe', label: 'Severe', lo: 1.2, hi: 1.5 },
];
const bandOf = peak => { for (let i = 0; i < BANDS.length; i++) if (peak < BANDS[i].hi) return i; return 5; };
const mid = b => (BANDS[b].lo + BANDS[b].hi) / 2;

const api = { Pain, Sub, Correction, Rng, BANDS, bandOf, mid };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
root.Engine = api;
})(typeof window !== 'undefined' ? window : globalThis);
