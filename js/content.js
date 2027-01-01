// Linden Hold: the house's content, as plain data. No engine, no drawing: the sim (js/sim.js), the generator (js/guests.js), the tools and
// the tests all read it, in Node or the browser. docs/design.md is the reasoning; this is the numbers.
(function (root) {
'use strict';

// ── Time. The sim counts game seconds from midnight. CLOCK.rate is game seconds per real second: one game minute every two real seconds.
// The day (07:00–22:00) is 30 real minutes. A fair Severe takes about 170 s of play (tools/calibrate.js, 600 guests), so about 85 game
// minutes; at the first anchor (27.5 game minutes, docs/design.md §4) the rate was 10. ──
const H = 3600, M = 60;
// In a correction the clock slows to scene (game seconds per real second): the rate a fair Severe takes 27.5 game minutes at.
const CLOCK = { rate: 30, scene: 10, dayStart: 7 * H, lightsOut: 22 * H };

// ── The day (docs/design.md §4). kind: where they're meant to be and what counts as a breach there. `work`: a duty block (their duty's
// room); `meal`: the refectory; `free`: anywhere in bounds; `muster`: the hall; `quiet`: the common rooms or the dorms; `night`: in bed. ──
// The week: day 1 is a Monday. Monday to Thursday the timetable is the weekday one; Friday and Saturday too, but the Deputy Warden is in
// charge (you're off); Sunday is quieter, with a lie-in, brunch, one light duty, free time and an early Reckoning. Times are from 07:00 to
// 07:00 the next morning (a night block runs on past midnight: 24 + the hour).
const WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const WEEKDAY = [
  { from: 7 * H, to: 7 * H + 30 * M, kind: 'muster', label: 'Muster' },
  { from: 7 * H + 30 * M, to: 8 * H, kind: 'meal', label: 'Breakfast' },
  { from: 8 * H, to: 10 * H + 30 * M, kind: 'work', label: 'Morning duties' },
  { from: 10 * H + 30 * M, to: 12 * H + 30 * M, kind: 'free', label: 'Personal time' },
  { from: 12 * H + 30 * M, to: 13 * H + 30 * M, kind: 'meal', label: 'Lunch', lunch: true },
  { from: 13 * H + 30 * M, to: 15 * H + 30 * M, kind: 'work', label: 'Afternoon duties' },
  { from: 15 * H + 30 * M, to: 18 * H, kind: 'free', label: 'Free time' },
  { from: 18 * H, to: 20 * H, kind: 'meal', label: 'Dinner', dinner: true },
  { from: 20 * H, to: 22 * H, kind: 'quiet', label: 'The Reckoning (quiet hours)', reckoning: true },
  { from: 22 * H, to: 24 * H + 6 * H + 30 * M, kind: 'night', label: 'Lights out' },
  // Woken at 06:30 by the cook: washing and dressing (the dorm and its bathroom), but for the day's breakfast rota, in the kitchen.
  { from: 24 * H + 6 * H + 30 * M, to: 24 * H + 7 * H, kind: 'wake', label: 'Rising' },
];
const SUNDAY = [
  { from: 7 * H, to: 7 * H + 30 * M, kind: 'night', label: 'A lie-in' },
  { from: 7 * H + 30 * M, to: 8 * H, kind: 'wake', label: 'Rising' },
  { from: 8 * H, to: 8 * H + 30 * M, kind: 'muster', label: 'Muster' },
  { from: 8 * H + 30 * M, to: 9 * H + 30 * M, kind: 'meal', label: 'Brunch' },
  { from: 9 * H + 30 * M, to: 11 * H, kind: 'work', label: 'Light duty' },
  { from: 11 * H, to: 17 * H, kind: 'free', label: 'Free time (Sunday)' },
  { from: 17 * H, to: 18 * H + 30 * M, kind: 'meal', label: 'Cold supper', dinner: true },
  { from: 18 * H + 30 * M, to: 20 * H, kind: 'quiet', label: 'The Reckoning (quiet hours)', reckoning: true },
  { from: 20 * H, to: 22 * H, kind: 'quiet', label: 'Quiet hours' },
  { from: 22 * H, to: 24 * H + 6 * H + 30 * M, kind: 'night', label: 'Lights out' },
  { from: 24 * H + 6 * H + 30 * M, to: 24 * H + 7 * H, kind: 'wake', label: 'Rising' },
];
// The day's plan by weekday (0 Monday … 6 Sunday): Saturday's night runs on to 07:00, into Sunday's lie-in.
function dayPlan(dow) {
  if (dow === 6) return SUNDAY;
  if (dow === 5) return WEEKDAY.slice(0, -2).concat([{ from: 22 * H, to: 24 * H + 7 * H, kind: 'night', label: 'Lights out' }]);
  return WEEKDAY;
}
const DAY = WEEKDAY;
// The day's turning points: the muster; lunch (those waiting go and eat); the day's bench deferred at dinner; those owed to the bench, for
// the Reckoning; lights out. appointBy: the last time an appointment can be for; slots: the times you offer.
const TURNS = {
  weekday: { muster: 7 * H, lunch: [12 * H + 30 * M, 13 * H + 30 * M], defer: 18 * H, bench: 19 * H, reckoning: 20 * H, lightsOut: 22 * H, appointBy: 17 * H + 45 * M },
  sunday: { muster: 8 * H, lunch: null, defer: 17 * H, bench: 18 * H, reckoning: 18 * H + 30 * M, lightsOut: 22 * H, appointBy: 16 * H + 45 * M },
};
const turnsFor = dow => dow === 6 ? TURNS.sunday : TURNS.weekday;
// The staff and their rota (docs/design.md, Staff). You: Monday to Thursday, 06:00 to 22:00, and Sunday from 16:00 (the Deputy hands over);
// Friday and Saturday off. The Deputy Warden lives out: Friday and Saturday 08:00 to 22:00 and Sunday 08:00 to 16:00, lunch 12:30 to 13:30,
// in by the iron gate. The cook-housekeeper lives in, Monday to Thursday; the relief cook (living out) Friday to Sunday: 06:00 to 20:00,
// a break 14:00 to 16:00. Two Night Stewards sleep in on alternate runs: A the nights from Sunday to Wednesday (off at 07:00), B Thursday
// to Saturday (off at 08:00, after the muster and handing over to the Deputy). hours: [from, to] in the day's hours; dows: 0 Monday.
const STAFF = {
  warden: [{ dows: [0, 1, 2, 3], from: 6 * H, to: 22 * H }, { dows: [6], from: 16 * H, to: 22 * H }],
  deputy: [{ dows: [4, 5], from: 8 * H, to: 22 * H }, { dows: [6], from: 8 * H, to: 16 * H }],
  deputyLunch: [12 * H + 30 * M, 13 * H + 30 * M],
  cook: { from: 6 * H, to: 20 * H, break: [14 * H, 16 * H], live: [0, 1, 2, 3] },
  night: { from: 19 * H, A: { nights: [6, 0, 1, 2], off: 7 * H }, B: { nights: [3, 4, 5], off: 8 * H }, rounds: [23.5, 29.5], sleep: [23.75, 29.5] },
  // (the Deputy, newer to it, is a little less exact than you: how often they aim a band out)
  deputySlip: 0.1,
};
// The slots you offer on a Sunday afternoon, after the handover.
const SUNDAY_SLOTS = [16 * H, 16 * H + 30 * M];
// The morning, on your working days: you rise at 06:00 for the Night Steward's report in your study (the book: what they heard and found),
// which leaves you the hour to plan the day's discipline before the muster. At 06:20 the cook wakes the day's breakfast rota (ROTA guests,
// in turn), at 06:30 the house, and cooks breakfast with the rota. (On a Sunday, an hour later.)
const MORNING = { rise: 6 * H, report: 6 * H, rota: 6 * H + 20 * M, wake: 6 * H + 30 * M, reportMins: 12 };
const ROTA = 2;
// The Night Steward: a sleep-in, on from 19:00 (the bench, the handover at dinner) to the morning. Their night: locking up the ground floor
// at 22:05; a look in on anyone corrected that evening (a word, a glass of water: aftercare's last check); a round at 23:30; asleep in their
// room on call until 05:30 (the bracelet app wakes them: they're slower to answer), a last round, and the report at 06:00. They note what
// they find in the book for you; they never correct. How well they hear someone up after lights out depends on where they are (hears: in
// the same room or next door, on the same floor, downstairs; asleep, much less); fear: a guest's floor on fear of being caught at night, more
// with the Steward on their floor.
const NIGHT = { rounds: [23.5, 29.5], sleep: [23.75, 29.5], wakeMins: 4, asleepHears: 0.3, dwell: 2 * M, hears: { near: 0.8, floor: 0.35, far: 0.08 }, fear: 0.15, nearFear: 0.55, walk: 1.5 };
// Location bracelets register a guest passing through a door (indoors, and the barn's): the app shows which room they're in, or just
// "outside". Up to late after they're due (the block's start plus their walk) is allowed; past it they count as late, and past absent
// they're absent. Arriving late is in the bracelet's log, to check any time. Not where they should be after the late window pings your
// phone (the Night Steward's at night) once, until they're back. Outdoors isn't tracked, so straying out of bounds pings nobody.
const BRACELET = { late: 15 * M, absent: 25 * M };
const BENCH = { seats: 4 };

// ── Other consequences than a spanking (docs/design.md §7). covers: the bands it's a fair answer to, smallest first, with its size for each
// (mins: how long it takes; for lines, mins at a reading table in the library). when: now (corner time in the hall, a firm word where you
// are) · free (the next free time: personal time at 10:30 or free time at 15:30, or now if it's free time) · evening (early to bed, 20:30).
// A spanking answers anything; these only up to their largest band (a Moderate at most), so anything Firm or worse wants the bench. They
// cost you little time, and build a little less habit than a spanking (TUNING.answer.sanction). ──
const SANCTIONS = {
  word: { label: 'A firm word', covers: [0], mins: [1], when: 'now', blurb: 'There and then: a minute of your time.' },
  corner: { label: 'Corner time', covers: [0, 1], mins: [10, 20], when: 'now', room: 'hall', use: 'corner', blurb: 'Now, in a corner of the hall.' },
  lines: { label: 'Lines', covers: [0, 1], mins: [30, 60], when: 'free', room: 'library', use: 'desk', blurb: '100 or 200, at a reading table, in their free time.' },
  chore: { label: 'Extra chores', covers: [1, 2], mins: [30, 60], when: 'free', use: 'chore', blurb: 'One of the house\'s extra chores (CHORES), in their free time.' },
  early: { label: 'Early to bed', covers: [1], mins: [90], when: 'evening', blurb: 'In bed at 20:30.' },
};
// The extra chores, by how unpleasant: light ones for a Light, hard ones for a Moderate. seen: whether you'd see it being done from the
// house's busier rooms (a chore out of sight is easier to dodge or skimp).
const CHORES = [
  { key: 'washup', label: 'Washing up after supper', room: 'kitchen', hard: false, seen: true },
  { key: 'kitchenFloor', label: 'Scrubbing the kitchen floor', room: 'kitchen', hard: true, seen: true },
  { key: 'bathroom', label: 'Scrubbing a bathroom', room: 'bath', hard: true, seen: false },
  { key: 'boots', label: 'Polishing everyone\'s boots', room: 'bootroom', hard: false, seen: true },
  { key: 'hallFloor', label: 'Polishing the hall floor', room: 'hall', hard: true, seen: true },
  { key: 'windows', label: 'Cleaning the windows', room: 'yard', hard: false, seen: true },
  { key: 'rugs', label: 'Beating the rugs', room: 'yard', hard: true, seen: true },
  { key: 'sweepYard', label: 'Sweeping the yard', room: 'yard', hard: false, seen: true },
  { key: 'weeding', label: 'Weeding the paths', room: 'garden', hard: false, seen: true },
  { key: 'logs', label: 'Chopping and stacking logs', room: 'barn', hard: true, seen: false },
  { key: 'raking', label: 'Raking the orchard', room: 'orchard', hard: false, seen: true },
  { key: 'linen', label: 'Sorting the linen press', room: 'landing', hard: false, seen: false },
];
// The week's duty rota, posted on the hall board on Sunday evening: everyone moves on a team each Monday, so all try everything and a
// sloucher can't settle somewhere easy. Teams fill in this order (two to most teams, at twelve guests); a team with several rooms works
// them in turn. On a Sunday's light duty, the kitchen team clears brunch and everyone else sees to their own dorm.
const TEAMS = {
  kitchen: { label: 'Kitchen', rooms: ['kitchen'], blurb: 'Preparation with the cook; washing up after each meal.' },
  refectory: { label: 'Refectory', rooms: ['refectory'], blurb: 'Laying and clearing; sweeping after meals.' },
  ground: { label: 'Housework, ground floor', rooms: ['hall', 'library', 'bootroom', 'stairs'], blurb: 'The hall, stairs, library and boot room.' },
  upstairs: { label: 'Housework, upstairs', rooms: ['bathB', 'bathA', 'passage', 'dormB', 'dormA', 'landing'], blurb: 'Both dorm bathrooms, the passage and the landing; restocking from the linen press.' },
  laundry: { label: 'Laundry', rooms: ['scullery', 'sideyard'], blurb: 'Bedding, towels, folding; the washing line.' },
  garden: { label: 'Garden', rooms: ['garden'], blurb: 'The vegetable beds and the glasshouse.' },
  grounds: { label: 'Grounds and workshop', rooms: ['orchard', 'barn', 'yard'], blurb: 'The orchard, sweeping the yard, firewood and repairs.' },
};
const TEAM_ORDER = ['kitchen', 'refectory', 'ground', 'upstairs', 'laundry', 'garden', 'grounds', 'kitchen', 'ground', 'upstairs', 'garden', 'grounds'];
// After a spanking (docs/design.md §7): any of these. Words and holding take your time; corner time doesn't (they stand in the study's
// corner, or the nearest corner of the room it happened in, while you get on). Held after: only if their Accord allows it.
const AFTER = {
  corner: { label: 'Corner time', mins: 10, habit: 0.02, defiance: -0.02, guilt: 0.5 },
  kind: { label: 'A kind word', mins: 1, trust: 0.03, resentment: -0.03 },
  firm: { label: 'A firm word', mins: 1, certainty: 0.04, defiance: -0.03, trust: -0.005 },
  held: { label: 'Held after', mins: 1, trust: 0.05, resentment: -0.05, guilt: 0, accord: 'held' },
  // (after Red: your apology, and what they ask for: nothing, to rest, or to be held)
  sorry: { label: 'An apology', mins: 0, trust: 0.04, resentment: -0.06 },
  rest: { label: 'Rest', mins: 0, resentment: -0.02 },
};
// Appointments: "see me at" a time, to the bench then (a slot by day: personal time, or free time; or tonight).
// (three to a slot, spaced to take a slow correction without the next running late)
const SLOTS = [10 * H + 45 * M, 11 * H + 45 * M, 16 * H, 16 * H + 40 * M, 17 * H + 20 * M];
const PER_SLOT = 3;

// ── The house rules, each a habit every guest builds (0–1). ──
const RULES = {
  punctual: 'Be where the timetable says, on time',
  diligent: 'Do your duty while you\'re at it',
  tidy: 'Keep your bed and your things in order',
  bounds: 'Stay in bounds',
  kitchen: 'Keep out of the kitchen between meals',
  manners: 'Mind your tongue',
  honest: 'Tell the truth',
  quiet: 'Quiet after lights out',
  report: 'When you\'re sent to report, go, and wait',
};

// ── Breaches. rule: the habit it's against; band: Birchwood's band (js/engine.js) a first one needs (0 Minimal … 3 Firm; Severe only with a
// modifier on top); marker: what shows over them while it's going on; mins: how long it goes on if nobody stops it; visible: whether it's
// seen in the act (false: found only by evidence or a report); where: the kind of place it happens. ──
const BREACHES = {
  late: { label: 'Late', rule: 'punctual', band: 0, tier: 'minor', marker: 'late', mins: 2, visible: true },
  idling: { label: 'Idling', rule: 'diligent', band: 0, tier: 'minor', marker: 'idle', mins: 20, visible: true, where: 'work' },
  untidy: { label: 'Untidy bed', rule: 'tidy', band: 0, tier: 'minor', marker: 'untidy', mins: 0, visible: false },
  induction: { label: 'Induction', rule: 'report', band: 2, tier: 'minor', mins: 0, visible: true, none: true },
  cheek: { label: 'Cheek', rule: 'manners', band: 1, tier: 'minor', marker: 'defiant', mins: 1, visible: true },
  gloating: { label: 'Gloating', rule: 'manners', band: 0, tier: 'minor', marker: 'defiant', mins: 2, visible: true },
  skipping: { label: 'Absent from duty', rule: 'diligent', band: 2, tier: 'moderate', marker: 'skipping', mins: 45, visible: true, where: 'hide', block: true },
  kitchen: { label: 'Raiding the kitchen', rule: 'kitchen', band: 2, tier: 'moderate', marker: 'kitchen', mins: 10, visible: true, where: 'kitchen' },
  bounds: { label: 'Out of bounds', rule: 'bounds', band: 2, tier: 'moderate', marker: 'bounds', mins: 30, visible: true, where: 'out' },
  lying: { label: 'Lying', rule: 'honest', band: 2, tier: 'moderate', marker: null, mins: 0, visible: false },
  noise: { label: 'Up after lights out', rule: 'quiet', band: 1, tier: 'minor', marker: null, mins: 30, visible: false },
  noReport: { label: 'Didn\'t report', rule: 'report', band: 3, tier: 'serious', marker: 'overdue', mins: 0, visible: true },
  slipped: { label: 'Slipped off the bench', rule: 'report', band: 3, tier: 'serious', marker: 'overdue', mins: 0, visible: true },
  defied: { label: 'Defied an order', rule: 'manners', band: 3, tier: 'serious', marker: 'defiant', mins: 0, visible: true },
  dodged: { label: 'Dodged a punishment', rule: 'report', band: 2, tier: 'moderate', marker: null, mins: 0, visible: false },
};
// What makes a breach worse (each +1 band, Severe at most): another of the same today, leading others into it, defying you to your face.
const AGGRAVATE = { repeat: 1, led: 1, defied: 1 };

// ── Traits: what tempts them more and less (multipliers on the temptation for each breach), and how they wait. ──
const TRAITS = {
  sloucher: { label: 'Sloucher', tempt: { idling: 2.2, late: 1.4, untidy: 1.8 }, temper: 1.0, blurb: 'Drifts off a task; late; untidy.' },
  restless: { label: 'Restless', tempt: { skipping: 1.6, bounds: 1.8, idling: 1.2 }, temper: 0.8, blurb: 'Can\'t keep still: wanders, skips, goes out of bounds.' },
  overachiever: { label: 'Overachiever', tempt: { idling: 0.4, late: 0.5, cheek: 1.2 }, temper: 1.2, blurb: 'Steady until tired, then snaps.' },
  ringleader: { label: 'Ringleader', tempt: { kitchen: 1.6, bounds: 1.5, skipping: 1.3 }, temper: 0.85, leads: true, blurb: 'Brings others along.' },
  sneak: { label: 'Sneak', tempt: { kitchen: 2.0, lying: 2.0, noise: 1.6 }, temper: 1.0, sneaky: true, blurb: 'Waits until your back is turned.' },
  mouthy: { label: 'Mouthy', tempt: { cheek: 2.5, gloating: 2.0 }, temper: 0.75, attention: true, blurb: 'Says it out loud; likes the attention.' },
  eager: { label: 'Eager to please', tempt: { cheek: 0.3, skipping: 0.5, lying: 0.6 }, temper: 1.35, guilty: true, blurb: 'Tries hard; owns up.' },
};

// ── The two intake streams (docs/design.md §1): starting ranges [lo, hi]. ──
const STREAMS = {
  elective: { label: 'Elective', age: [19, 34], trust: [0.55, 0.8], defiance: [0.1, 0.35], guilt: [0.4, 0.75], resentment: [0, 0.1], habit: [0.25, 0.55], leaveAt: 0.65 },
  referred: { label: 'Referred', age: [18, 25], trust: [0.2, 0.45], defiance: [0.35, 0.7], guilt: [0.05, 0.3], resentment: [0.1, 0.3], habit: [0.1, 0.4], leaveAt: 0.85 },
};

// ── Waiting (docs/design.md §8): patience P = PATIENCE_K × W × temper; green to 0.4 P, amber to P, red after. W (the median wait, game
// seconds) is set by tools/simulate.js. ──
// W measured by tools/simulate.js (balanced play, 14 days × 3 seeds): a median of 64 minutes on the bench.
// W grows with the house: more guests, longer queues (tools/simulate.js, balanced play: 67, 77 and 87 minutes at 8, 10 and 12 guests).
const WAIT = { K: 1.75, W: 66 * M, perGuest: 5 * M, at: 8, green: 0.4, temperLo: 0.6, temperHi: 1.5 };
// The house starts thin, 6 guests on a Sunday evening (at least minEach from each stream, the rest at random), and fills to 12 on the
// Sundays after: 9 from the first, 12 from the second (js/sim.js, arrivals). After that a bed opens only when a term ends or someone walks
// out; the waiting list's mix of streams follows the house's standing (more electives when it's good). Arrivals after the first cohort come
// in hotter (TUNING.settle.intake).
const INTAKE = { start: 6, minEach: 2, cap: 12, referred: 0.5 };

// ── Your responses ──
// Cheek: the defiance marker over them (real seconds), and lateSecs more before they'll cheek you again.
const MARKER = { markerSecs: 4, lateSecs: 3 };
const HEARING = [2, 2.5, 3, 4, 5].map(x => x * M);    // hearing and aftercare, each, by band
const AFTERCARE = [0.5, 1, 1, 1.5, 2].map(x => x * M);     // (getting up and dressed; the aftercare proper is chosen: AFTER)
// How long a correction takes on the clock, by the band you set out to give: Minimal to Severe (Firm and Severe both at most half an hour).
const CORRECTION = [3, 5, 15, 30, 30].map(x => x * M);
// Dealing with it where it happens costs more than the time: away from your study it's the hand alone, which goes no further than Firm;
// a breach already under way when you came on it counts for less than one you saw begin (seen within SEEN_START of it starting); and a
// proud guest (defiant, or an overachiever or ringleader) resents an audience.
const HAND_CAP = 3, SEEN_START = 15 * M, AUDIENCE = { base: 0.03, each: 0.015, most: 3 };

// ── Balance (docs/sim.md). habit: every habit gain is multiplied by this. settle: new arrivals' temptation, ×(1 + k·e^(−days/tau)),
// so referred guests come in hot and cool over their first fortnight. answer: how much habit an answer builds, by when it comes: there
// and then, in a suite by day (fresh, within the hour, falling to stale by eight hours after the breach), or at the Reckoning. ──
const TUNING = {
  habit: 0.65,
  settle: { referred: 1.5, elective: 0.3, tau: 6, intake: { referred: 5.0, elective: 1.5, tau: 7 } },
  answer: { immediate: 1.6, day: { fresh: 1.3, stale: 0.8, from: 1 * H, to: 8 * H }, evening: 0.65, sanction: 1.0 },
};

// ── At the hearing: what they say for themselves (docs/design.md, See me at…). An account owns it, gives an excuse, makes less of it, or
// denies it (only what nobody in charge saw them do); each but owning up may be true or not. You can accept it, press them once, or check
// the bracelet's log, which settles it for anything it records (LOGGABLE: where they were, and when). ──
const CLAIMS = {
  confess: ['I did. I\'m sorry.', 'Yes. There\'s no excuse.', 'I know. It won\'t happen again.', 'I did it. I knew I shouldn\'t.'],
  excuse: { late: 'The cook kept me back. I came as soon as I could.', idling: 'I felt unwell. I had to stop for a bit.', skipping: 'I was in the bathroom. I wasn\'t well.',
    kitchen: 'The cook said I could have something.', bounds: 'A ball went over. I only went to fetch it.', noise: 'I couldn\'t sleep. I only went for water.',
    noReport: 'Nobody told me to report.', slipped: 'I needed the bathroom. I was coming back.', dodged: 'I didn\'t know it was today.', defied: 'I didn\'t hear you properly.',
    cheek: 'I didn\'t mean it like that.', gloating: 'I wasn\'t laughing at them.', untidy: 'I made it. Someone sat on it.', _: 'There was a reason. I had to.' },
  minimise: { late: 'It was only a minute or two.', idling: 'I only stopped for a moment.', skipping: 'I was only gone ten minutes.', kitchen: 'I only took one biscuit.',
    bounds: 'I was barely past the line.', noise: 'I was only up a minute.', noReport: 'I was on my way.', slipped: 'I was only gone a moment.', dodged: 'I was late for it, that\'s all.',
    defied: 'I went. Just not straight away.', cheek: 'It was a joke.', gloating: 'I only smiled.', untidy: 'It was nearly made.', _: 'It wasn\'t as bad as that.' },
  deny: { skipping: 'I was there the whole time.', kitchen: 'I wasn\'t in the kitchen.', bounds: 'I never left the garden.', noise: 'I was asleep.', late: 'I was on time.',
    idling: 'I was working the whole time.', _: 'That wasn\'t me.' },
};
const LOGGABLE = { late: 1, skipping: 1, kitchen: 1, bounds: 1, noise: 1, noReport: 1, slipped: 1, dodged: 1 };
// ── The work: how messy each duty room gets (0–1) and how fast a guest at it clears it, per game hour; what each meal and the morning
// leave behind. Looked over after a duty block (within inspectFor), a room shows who did their share, and turns up idling nobody saw. ──
const MESS = { drift: 0.05, work: 0.7, meal: { kitchen: 0.55, refectory: 0.5 }, wake: { dormA: 0.4, dormB: 0.4, bathA: 0.35, bathB: 0.35 }, start: 0.35, inspectFor: 4 * H };

const api = { HAND_CAP, SEEN_START, AUDIENCE, PER_SLOT, CLAIMS, LOGGABLE, MESS, CHORES, TEAMS, TEAM_ORDER, WEEK, WEEKDAY, SUNDAY, dayPlan, TURNS, turnsFor, STAFF, SUNDAY_SLOTS, MORNING, ROTA, SANCTIONS, AFTER, SLOTS, TUNING, INTAKE, NIGHT, BRACELET, H, M, CLOCK, DAY, BENCH, RULES, BREACHES, AGGRAVATE, TRAITS, STREAMS, WAIT, MARKER, HEARING, AFTERCARE, CORRECTION };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
root.Content = api;
})(typeof window !== 'undefined' ? window : globalThis);
