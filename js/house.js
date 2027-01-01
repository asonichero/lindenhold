// Linden Hold: the house and grounds as a plan, in metres. Rooms are rectangles joined by doors; a route is a list of points, from door to
// door, found over the room graph. The upstairs (landing, passage, two dorms, your bedroom and the staff's) is drawn UP_X metres to the right
// of the ground floor and reached by the stairs: two flights in the stairwell's north-west corner, turning at a half-landing, walked
// (the view turning upstairs as they pass the ceiling, out of the well). Small on purpose (docs/design.md §3): rooms sized for what's in them, furniture at its real size.
//
//   House.ROOMS · House.room(id) · House.at(x, y) → room id · House.route(from {x,y,room}, to {x,y,room}) → [{x,y,room}] · House.dist(route)
//   · House.spot(room, rng?) → a point inside · House.sees(a, b) → whether someone at a can see someone at b · House.BENCH (seat points)
//   · House.STAIR (the stairs' parts) · House.stairHeight(x, y) (their surface, in the stairwell) · House.stairLift(x, y, room) → how far above (or below) the floor someone there is
(function (root) {
'use strict';
// kind: 'in' indoors, 'out' in the grounds, 'oob' out of bounds; floor 0 ground, 1 upstairs. duty: a room a duty can be done in.
// The house: a back row 7 m deep (kitchen, stairwell, your study), a front row 11 m (refectory, hall, library and boot room), HX metres in
// from the west wall, the scullery and the side yard beside it. Upstairs, UP_X metres to the right, over the same footprint.
const HX = 4.5, UP_X = 40, U0 = HX + UP_X;
const ROOMS = [
  { id: 'scullery', label: 'Scullery & laundry', x: 0, y: 0, w: 4.5, h: 7, kind: 'in', floor: 0, duty: true },
  { id: 'kitchen', label: 'Kitchen', x: 4.5, y: 0, w: 10, h: 7, kind: 'in', floor: 0, duty: true },
  // The stairwell: one flight up from beside the hall door to the back; the bench (two of three seats) against the study's wall.
  { id: 'stairs', label: 'Stairs', x: 14.5, y: 0, w: 8, h: 7, kind: 'in', floor: 0 },
  { id: 'study', label: 'Your study', x: 22.5, y: 0, w: 10, h: 7, kind: 'in', floor: 0, suite: true },
  { id: 'refectory', label: 'Refectory', x: 4.5, y: 7, w: 10, h: 11, kind: 'in', floor: 0 },
  { id: 'hall', label: 'Hall', x: 14.5, y: 7, w: 8, h: 11, kind: 'in', floor: 0 },
  { id: 'library', label: 'Library', x: 22.5, y: 7, w: 10, h: 8, kind: 'in', floor: 0, duty: true },
  // The boot room: in from the yard, boots and coats, and the downstairs WCs (two stalls, two basins) for the day and the outdoor duties.
  { id: 'bootroom', label: 'Boot room & WCs', x: 22.5, y: 15, w: 10, h: 3, kind: 'in', floor: 0 },
  { id: 'yard', label: 'Yard', x: 0, y: 18, w: 32.5, h: 3, kind: 'out', floor: 0 },
  { id: 'garden', label: 'Kitchen garden', x: 0, y: 21, w: 12, h: 8, kind: 'out', floor: 0, duty: true },
  // (stone, with a packed-earth floor; its west wall is the garden's east; tracked by the bracelet at its door)
  { id: 'barn', label: 'Workshop barn', x: 12, y: 21, w: 9, h: 8, kind: 'out', floor: 0, duty: true, ground: 'earth', stone: true },
  { id: 'orchard', label: 'Orchard edge', x: 21, y: 21, w: 11.5, h: 8, kind: 'out', floor: 0, duty: true },
  // (the side yard: round the house's west side, from the scullery's door down to the yard; the iron gate in its west wall is the day
  // staff's way in, locked)
  { id: 'sideyard', label: 'Side yard', x: 0, y: 7, w: 4.5, h: 11, kind: 'out', floor: 0 },
  // (as far as anyone strays: in the 3D view the woods go on, as scenery)
  { id: 'woods', label: 'The woods (out of bounds)', x: 32.5, y: 14, w: 7.5, h: 15, kind: 'oob', floor: 0 },
  // Upstairs. Along the back: over the kitchen, the Night Steward's room and the cook's, an en-suite each between them; the landing at the
  // head of the stairs (over the stairwell); your en-suite and bedroom over the study. A passage runs across the house; off it, the two dorms
  // (six beds each) and, between them, a bathroom for each dorm (two showers, two WC stalls, three basins, a bath).
  { id: 'stewardRoom', label: 'Night Steward\'s room', x: U0, y: 0, w: 4, h: 7, kind: 'in', floor: 1 },
  { id: 'stewardBath', label: 'En-suite', x: U0 + 4, y: 0, w: 2.5, h: 3.5, kind: 'in', floor: 1, bath: true },
  { id: 'cookBath', label: 'En-suite', x: U0 + 4, y: 3.5, w: 2.5, h: 3.5, kind: 'in', floor: 1, bath: true },
  { id: 'cookRoom', label: 'Cook\'s room', x: U0 + 6.5, y: 0, w: 3.5, h: 7, kind: 'in', floor: 1 },
  { id: 'landing', label: 'Landing', x: U0 + 10, y: 0, w: 8, h: 7, kind: 'in', floor: 1 },
  { id: 'ownBath', label: 'En-suite', x: U0 + 18, y: 0, w: 3, h: 7, kind: 'in', floor: 1, bath: true },
  { id: 'bedroom', label: 'Your bedroom', x: U0 + 21, y: 0, w: 7, h: 7, kind: 'in', floor: 1 },
  { id: 'passage', label: 'Passage', x: U0, y: 7, w: 28, h: 2.2, kind: 'in', floor: 1 },
  { id: 'dormB', label: 'West dorm', x: U0, y: 9.2, w: 10, h: 8.8, kind: 'in', floor: 1 },
  { id: 'bathB', label: 'West bathroom', x: U0 + 10, y: 9.2, w: 4, h: 8.8, kind: 'in', floor: 1, bath: true },
  { id: 'bathA', label: 'East bathroom', x: U0 + 14, y: 9.2, w: 4, h: 8.8, kind: 'in', floor: 1, bath: true },
  { id: 'dormA', label: 'East dorm', x: U0 + 18, y: 9.2, w: 10, h: 8.8, kind: 'in', floor: 1 },
];
// (the yard is 5 m deep, so the garden wall, the glasshouse and the barn don't hide it: everything south of it, written as if it were 3 m,
// is moved SOUTH metres further down)
const SOUTH = 2, so = y => y >= 20.99 ? +(y + SOUTH).toFixed(3) : y;
for (const r of ROOMS) { if (r.id === 'yard') r.h += SOUTH; else if (r.y >= 20.99) r.y += SOUTH; else if (r.kind === 'oob') r.h += SOUTH; }
const byId = Object.fromEntries(ROOMS.map(r => [r.id, r]));
const room = id => byId[id];
// A point in a room, written from its own north-west corner.
const L = (id, x, y) => ({ x: +(byId[id].x + x).toFixed(3), y: +(byId[id].y + y).toFixed(3) });
// Doors: [a, b, x, y, width?, extra?]. The stairs ↔ landing "door" is the staircase.
const D_ = (a, b, x, y, w, e) => [a, b, x, y].concat(w || e ? [w || 1, e].filter(v => v !== undefined) : []);
const DOORS = [
  D_('scullery', 'kitchen', 4.5, 5.5), D_('scullery', 'sideyard', 2.2, 7), D_('sideyard', 'yard', 2.25, 18, 4.5),
  D_('kitchen', 'refectory', 13, 7), D_('kitchen', 'stairs', 14.5, 5.5), D_('stairs', 'hall', 16.5, 7), D_('stairs', 'study', 22.5, 3.5),
  D_('refectory', 'hall', 14.5, 12.5), D_('hall', 'library', 22.5, 9), D_('hall', 'yard', 18.5, 18), D_('hall', 'bootroom', 22.5, 16.5), D_('bootroom', 'yard', 29.5, 18),
  // (the garden's gate in its picket fence; the barn's door; the orchard open to the yard along its whole north side; the one gate to
  // the woods, at the yard's east end, bolted on the inside: no lock, yet)
  D_('yard', 'garden', 6, 21), D_('yard', 'barn', 16.5, 21), D_('yard', 'orchard', 26.75, 21, 11.5),
  ['yard', 'woods', 32.5, 20.5 - SOUTH, 1, { gate: 'bolted' }], ['stairs', 'landing', 0, 0],
  D_('landing', 'passage', U0 + 16.5, 7), D_('passage', 'stewardRoom', U0 + 2.5, 7), D_('stewardRoom', 'stewardBath', U0 + 4, 1.75), D_('passage', 'cookRoom', U0 + 8, 7),
  D_('cookRoom', 'cookBath', U0 + 6.5, 5.25), D_('passage', 'bedroom', U0 + 24.5, 7), D_('bedroom', 'ownBath', U0 + 21, 5),
  D_('passage', 'dormB', U0 + 5, 9.2), D_('passage', 'bathB', U0 + 10.6, 9.2), D_('passage', 'bathA', U0 + 14.6, 9.2), D_('passage', 'dormA', U0 + 23, 9.2),
];
for (const d of DOORS) if (d[0] === 'yard' || d[1] === 'yard') d[3] = d[3] >= 20.99 ? d[3] + SOUTH : d[3] === 20.5 - SOUTH ? 20.5 : d[3];
// The iron gate in the west wall, by the scullery: the day staff's way in and out. Locked: guests can't use it, so it's no door to them.
const IRON_GATE = { x: 0.6, y: 8.6, room: 'sideyard' };
// The staircase, tucked in the stairwell's north-west corner: a wide first flight rising north from beside the kitchen door to a
// half-landing in the corner, then a narrower second flight turning east along the back wall, up to the landing. Heights in metres;
// treads stepped. Upstairs the same footprint is the well, an L, railed but where the second flight arrives (the head of the stairs).
const SX0 = 14.5, RISE = 3.0, HALF = 1.5;
const STAIR = {
  first: { x: SX0, y: 1.7, w: 1.7, h: 2.8, treads: 9 },    // (its foot, the south edge; its top, the north)
  half: { x: SX0, y: 0, w: 1.7, h: 1.7 },            // (flush in the corner: the west and back walls)
  second: { x: SX0 + 1.7, y: 0, w: 2.8, h: 1.1, treads: 9 },   // (rising east)
  rise: RISE, half_at: HALF,
};
const inR = (r, x, y, e = 0.02) => x >= r.x - e && x <= r.x + r.w + e && y >= r.y - e && y <= r.y + r.h + e;
// The height of the stair's surface at a point of the stairwell's floor plan (null off it).
function stairHeight(x, y) {
  const A = STAIR.first, B = STAIR.second, Hf = STAIR.half;
  if (inR(B, x, y) && x > B.x) return HALF + (RISE - HALF) * Math.min(B.treads, Math.ceil((x - B.x) / B.w * B.treads)) / B.treads;
  if (inR(Hf, x, y) && y <= Hf.y + Hf.h) return HALF;
  if (inR(A, x, y)) return HALF * Math.max(0, Math.min(A.treads, Math.ceil((A.y + A.h - y) / A.h * A.treads))) / A.treads;
  return null;
}
// How far above the floor (or, on the landing, below it) someone on the stairs is.
function stairLift(x, y, rid) {
  if (rid !== 'stairs' && rid !== 'landing') return 0;
  const h = stairHeight(rid === 'landing' ? x - UP_X : x, y); if (h == null) return 0;
  return rid === 'stairs' ? h : h - RISE;
}
// Its foot (in the stairwell, below the first tread) and its head (on the landing, where the second flight arrives); the way up between.
const STAIR_FOOT = { x: SX0 + 0.9, y: 4.95 }, STAIR_HEAD = { x: SX0 + 5.0 + UP_X, y: 0.6 };
const CLIMB = [{ x: SX0 + 0.9, y: 1.75, room: 'stairs' }, { x: SX0 + 0.9, y: 0.6, room: 'stairs' }, { x: SX0 + 1.7, y: 0.6, room: 'stairs' },
  { x: SX0 + 3.6, y: 0.6, room: 'stairs' }, { x: SX0 + 3.6 + UP_X, y: 0.6, room: 'landing', stair: true }];   // (the view turns upstairs as they rise past the ceiling)
const FLIGHT_COST = (() => { let d = 0, p = STAIR_FOOT; for (const q of CLIMB) { if (!q.stair) d += Math.hypot(q.x - p.x, q.y - p.y); p = q.stair ? { x: q.x - UP_X, y: q.y } : q; } return d + Math.hypot(STAIR_HEAD.x - p.x - UP_X, STAIR_HEAD.y - p.y) + 1.5; })();
const STAIRS = 0;
const BOUNDS = [
  ['stone', 0, 21, 0, 29], ['stone', 0, 29, 12, 29],                                                       // the garden's west and south: a high stone wall…
  ['stone', 12, 21, 21, 21], ['stone', 12, 21, 12, 29], ['stone', 21, 21, 21, 29], ['stone', 12, 29, 21, 29],   // …joining the stone barn
  ['picket', 0, 21, 12, 21],                                                                                // the garden's north: a picket fence, with its gate
  ['stone', 0, 7, 0, 21],                                                                                   // the west wall, by the side yard (the iron gate in it)
  ['fence', 21, 29, 32.5, 29], ['fence', 32.5, 18, 32.5, 29],                                              // the orchard's south, and the woods' edge: high wooden fence
].map(([kind, x1, y1, x2, y2]) => ({ kind, x1, y1: so(y1), x2, y2: so(y2) }));
const at = (x, y) => { const r = ROOMS.find(r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h); return r ? r.id : null; };
const adj = {}; for (const r of ROOMS) adj[r.id] = [];
for (const [a, b, x, y] of DOORS.map(d => d.slice(0, 4))) {
  const stair = a === 'stairs' && b === 'landing';
  adj[a].push({ to: b, x, y, stair }); adj[b].push({ to: a, x, y, stair });
}
// Rooms in order, by breadth-first search (the house is small: fewest doors is near enough shortest).
function rooms(a, b) {
  if (a === b) return [a];
  const prev = { [a]: null }, q = [a];
  while (q.length) { const r = q.shift(); for (const d of adj[r]) if (!(d.to in prev)) { prev[d.to] = r; if (d.to === b) { q.length = 0; break; } q.push(d.to); } }
  if (!(b in prev)) return null;
  const out = [b]; let r = b; while (prev[r] != null) { r = prev[r]; out.unshift(r); } return out;
}
// Who outdoors can see whom.
const OPEN_SIGHT = new Set(['yard|garden', 'garden|yard', 'yard|orchard', 'orchard|yard', 'yard|sideyard', 'sideyard|yard']);
// Sight: the same room; or, outdoors (the yard, garden and orchard), anyone outdoors within 14 m; or through an open doorway, within
// 5 m of it on both sides. The woods hide you from anyone not in them.
function sees(a, b) {
  if (!a.room || !b.room) return false;
  if (a.room === b.room) return true;
  if (OPEN_SIGHT.has(a.room + '|' + b.room)) return Math.hypot(a.x - b.x, a.y - b.y) <= 14;
  for (const d of adj[a.room]) if (d.to === b.room && !d.stair && Math.hypot(a.x - d.x, a.y - d.y) < 5 && Math.hypot(b.x - d.x, b.y - d.y) < 5) return true;
  return false;
}
// The bench outside your study: two benches of three, either side of its door, against the study's wall (the stairwell's east wall), sat
// side on (facing west, into the stairwell). Six at most, by day and at the Reckoning. WALL: where someone stands for corner time straight
// after a spanking, facing the stairwell's back wall. BENCH_SPOT: where those sent to wait make for.
const BENCH = [0.75, 1.45, 2.15, 5.05, 5.75, 6.45].map(y => L('stairs', 7.75, y));
const BENCHES = [Object.assign(L('stairs', 7.5, 0.3), { w: 0.5, h: 2.2 }), Object.assign(L('stairs', 7.5, 4.6), { w: 0.5, h: 2.2 })];
const WALL = [5.1, 5.9, 6.7].map(x => Object.assign(L('stairs', x, 0.4), { room: 'stairs' }));
const BENCH_SPOT = Object.assign(L('stairs', 5.5, 3.5), { room: 'stairs' });
// Where you sit at your desk (side on, facing west across it), and where someone you're seeing stands, by it; where you sleep.
const SUITE = Object.assign(L('study', 6.85, 2.5), { room: 'study', pose: 'sit', facing: 'left' }), SUITE_GUEST = Object.assign(L('study', 5.2, 3.95), { room: 'study', facing: 'back' });
// (the chair across the desk from yours: where a guest sits to talk it over, at intake, a review, or to say goodbye)
const SUITE_SEAT = Object.assign(L('study', 5.15, 2.5), { room: 'study', pose: 'sit', facing: 'right', study: true });
// (the rest of the study's places for a guest seen there: in through its door from the stairwell; standing in front of your desk, after; and
// where you stand to hold them; behind the desk, the way round to their chair)
const STUDY = {
  door: Object.assign(L('study', 0.4, 3.5), { room: 'study' }),
  // (after a correction: across the desk from you, beside their chair, in profile, facing you)
  front: Object.assign(L('study', 5.3, 3.0), { room: 'study', pose: 'profile', facing: 'right', study: true }),
  // (held: at the near side of the desk, the two of you in profile, facing each other; they, then you)
  holdG: Object.assign(L('study', 5.8, 3.85), { room: 'study', pose: 'profile', facing: 'right', study: true }),
  hold: Object.assign(L('study', 6.2, 3.85), { room: 'study', pose: 'profile', facing: 'left', arms: 'hold' }),
  behind: Object.assign(L('study', 6.0, 1.0), { room: 'study' }),
};
const BED = Object.assign(L('bedroom', 5.2, 1.0), { room: 'bedroom', pose: 'lie' });
// The staff's own places: the Night Steward's desk (their tablet) and the cook's armchair.
// (each in their own chair; the Night Steward, off duty by day, asleep in bed)
const STEWARD_SPOT = Object.assign(L('stewardRoom', 2.95, 4.25), { room: 'stewardRoom' }), COOK_SPOT = Object.assign(L('cookRoom', 0.6, 4.05), { room: 'cookRoom' });
const STEWARD_BED = Object.assign(L('stewardRoom', 0.5, 1.0), { room: 'stewardRoom' });
// Each dorm's bathroom.
const BATH_OF = { dormA: 'bathA', dormB: 'bathB' };
// ── Furniture: [kind, x, y, w, h, label?] in metres, from the room's own north-west corner (a 'tree' is a circle at x, y of diameter w,
// written where it stands outdoors). Against a wall means against it: nothing stands free that belongs on one, and nothing stands against
// a room's south wall (the near side, as it's drawn). face: which way a chair faces ('left', west; 'right', east; 'back', north). Solid,
// but for rugs, the glasshouse (which you walk into), the washing line and what hangs on a wall: everyone walks round it. ──
const F = (kind, x, y, w, h, label, o) => Object.assign({ kind, x, y, w, h, label }, o || {});
const chair = (x, y, face, label) => F('chair', x, y, 0.5, 0.5, label, { face });
const dorm = () => [[1.2, 3.8, 6.4].flatMap(y => [F('bed', 0, y, 2.0, 0.95), F('locker', 0, y + 1.1, 0.45, 0.45), F('bed', 8.0, y, 2.0, 0.95), F('locker', 9.55, y + 1.1, 0.45, 0.45)]),
  F('wardrobe', 2.4, 0, 1.8, 0.6, 'wardrobes'), F('wardrobe', 5.8, 0, 1.8, 0.6), F('table', 4.2, 3.8, 1.6, 1.1)].flat();
// (the dorm bathrooms: two WC stalls on the back wall beside the door, the first ajar; two showers on the west wall; the basins, three
// in a counter along the east wall; the bath further down it)
const washroom = () => [F('stall', 1.45, 0, 1.0, 1.4, 'WC', { ajar: true }), F('stall', 2.5, 0, 1.0, 1.4, 'WC'), F('shower', 0, 2.6, 1.0, 1.0, 'shower'), F('shower', 0, 3.7, 1.0, 1.0, 'shower'),
  F('vanity', 3.45, 1.8, 0.55, 2.1, 'basins'), F('bath', 3.25, 5.0, 0.75, 1.7, 'bath')];
const FURNITURE = {
  scullery: [F('copper', 0.3, 0, 1.1, 1.1, 'copper'), F('sink', 1.8, 0, 2.2, 0.7, 'sinks'), F('rack', 0, 1.5, 0.6, 1.8, 'drying rack'), F('shelves', 0, 3.8, 0.5, 2.6, 'linen'),
    F('mangle', 3.6, 1.6, 0.9, 0.9, 'mangle'), F('basket', 3.95, 2.75, 0.55, 0.45, 'laundry'), F('table', 1.4, 4.3, 1.8, 0.7, 'ironing')],
  kitchen: [F('pans', 0.6, 0, 2.2, 0.05), F('range', 0.5, 0, 2.4, 0.9, 'range'), F('sink', 3.3, 0, 1.6, 0.7, 'sink'), F('worktop', 5.3, 0, 3.4, 0.7), F('larder', 9.2, 0, 0.8, 2.6, 'larder'),
    F('dresser', 0, 1.6, 0.5, 2.6), F('table', 2.6, 3.0, 3.4, 1.1, 'kitchen table'), chair(6.2, 3.3, 'left', 'kitchen chair')],
  // (the stairs: solid, but for their foot)
  stairs: [F('stair', 0, 0, 1.7, 4.5, 'stairs'), F('stair', 1.7, 0, 2.8, 1.1)],
  // (your desk, turned side on: your chair behind it to the east, the one to the west where they go across your knee, turned out)
  study: [F('shelves', 0.5, 0, 4.2, 0.45), F('rug', 3.6, 0.9, 5.0, 4.2), F('desk', 5.6, 1.5, 0.8, 1.9, 'desk'), chair(6.6, 2.25, 'left', 'your chair'), chair(4.9, 2.25, 'right'),
    F('cabinet', 9.5, 1.0, 0.5, 2.0, 'cabinet'), F('armchair', 0.5, 4.8, 0.8, 0.8, null, { face: 'right' }), F('armchair', 2.4, 4.8, 0.8, 0.8, null, { face: 'left' })],
  // (one long table for the twelve, six a side on benches; the top table, facing them, for you and the Deputy; the fire on the west wall)
  refectory: [F('bench', 2.75, 2.9, 4.5, 0.4), F('table', 2.75, 3.4, 4.5, 0.9, 'long table'), F('bench', 2.75, 4.4, 4.5, 0.4),
    F('table', 3.8, 8.2, 2.4, 0.9, 'top table'), chair(4.15, 9.2, 'back', 'your chair'), chair(5.35, 9.2, 'back'),
    F('fire', 0, 3.0, 0.5, 1.8, 'fireplace'), F('dresser', 9.5, 1.0, 0.5, 3.0), F('serving', 0, 7.0, 0.6, 2.5)],
  hall: [F('board', 0.2, 0, 1.1, 0.05, 'timetable'), F('table', 3.0, 0, 2.0, 0.5, 'hall table'), chair(5.3, 0.1, 'left'), F('clock', 6.9, 0, 0.5, 0.45, 'clock'), F('plant', 7.45, 0.05, 0.5, 0.5), F('stand', 0, 1.5, 0.5, 0.5, 'hall stand'), F('rug', 1.5, 3.0, 5.0, 6.0)],
  library: [F('shelves', 0.6, 0, 8.8, 0.45), F('shelves', 9.55, 0.9, 0.45, 3.6), F('fire', 0, 4.0, 0.5, 1.8, 'fireplace'), F('table', 2.6, 1.5, 0.9, 2.2, 'reading table'),
    F('table', 5.4, 1.5, 0.9, 2.2, 'reading table'), ...[1.8, 2.9].flatMap(y => [chair(2.0, y, 'right'), chair(3.6, y, 'left'), chair(4.8, y, 'right'), chair(6.4, y, 'left')]),
    F('armchair', 1.4, 5.0, 0.8, 0.8, null, { face: 'left' }), F('armchair', 1.4, 6.3, 0.8, 0.8, null, { face: 'left' }), F('armchair', 2.9, 5.6, 0.8, 0.8, null, { face: 'left' }),
    F('desk', 9.3, 5.0, 0.7, 1.4, 'catalogue'), chair(8.6, 5.45, 'right')],
  bootroom: [F('bench', 0.6, 0, 3.4, 0.45, 'boot bench'), F('hooks', 4.2, 0, 2.2, 0.1), F('basin', 6.6, 0, 0.5, 0.45), F('basin', 7.2, 0, 0.5, 0.45),
    F('stall', 7.95, 0, 1.0, 1.4, 'WC', { ajar: true }), F('stall', 9.0, 0, 1.0, 1.4, 'WC')],
  // (outdoors: written where they stand)
  yard: [F('trough', 5.5, 18, 1.8, 0.7, 'pump'), F('bench', 25, 18, 2.0, 0.45)],
  garden: [F('bed', 1.0, 22.3, 5.0, 1.0, 'veg'), F('bed', 1.0, 24.0, 5.0, 1.0, 'veg'), F('bed', 1.0, 25.7, 5.0, 1.0, 'veg'), F('glass', 7.5, 24.4, 3.5, 2.8, 'glasshouse'),
    F('compost', 10.0, 21.6, 1.6, 1.6, 'compost'), F('bench', 6.6, 21.3, 1.8, 0.45, 'bench')],   // (the glasshouse back from the fence, so it doesn't hide the yard; the bench against the fence, in sight (the
    // south wall's face hides the ground just north of it))
  // (the workbench along the back wall, east of the door; the timber stacked on the west wall)
  barn: [F('workbench', 17.6, 21, 3.2, 0.8, 'workbench'), F('rack', 20.4, 22.4, 0.6, 4.0, 'tools'), F('horse', 13.2, 24.6, 1.6, 0.5), F('horse', 15.4, 24.6, 1.6, 0.5),
    F('stack', 12, 22.0, 1.2, 2.0, 'timber'), F('stool', 18.6, 25.5, 0.45, 0.45)],
  orchard: [...[[23, 22.8], [26.2, 22.5], [29.6, 23], [24.4, 26.2], [27.8, 26.4], [31, 26]].map(([x, y]) => F('tree', x, y, 2.0, 2.0)), F('bench', 21.6, 25.3, 1.8, 0.45, 'bench')],   // (the bench between the trees, by the barn wall: in sight, north of the fence's face)
  woods: [[34, 15.5], [37, 15], [39, 17.2], [34.6, 19.8], [37.6, 20.2], [33.8, 23.5], [36.6, 24], [39, 22.6], [34.5, 27.4], [37.5, 27.8], [39.2, 26.4]].map(([x, y]) => F('tree', x, y, 2.4, 2.4)),
  sideyard: [F('post', 1.0, 10.0, 0.2, 0.2), F('post', 1.0, 16.0, 0.2, 0.2), F('line', 1.08, 10.1, 0.05, 5.9, 'washing line')],
  stewardRoom: [F('bed', 0, 0, 1.0, 2.0), F('wardrobe', 1.3, 0, 1.4, 0.6), F('desk', 3.4, 3.6, 0.6, 1.2, 'desk, the app'), chair(2.7, 3.95, 'right')],
  stewardBath: [F('wc', 0.3, 0, 0.4, 0.65), F('basin', 0.9, 0, 0.5, 0.4), F('shower', 1.5, 0, 1.0, 1.0)],
  cookBath: [F('wc', 0.3, 0, 0.4, 0.65), F('shower', 1.5, 0, 1.0, 1.0), F('basin', 0, 1.9, 0.4, 0.5)],
  cookRoom: [F('bed', 2.5, 0, 1.0, 2.0), F('wardrobe', 0.3, 0, 1.4, 0.6), F('armchair', 0.2, 3.6, 0.8, 0.8, null, { face: 'right' })],
  landing: [F('well', 0, 0, 1.7, 4.5), F('well', 1.7, 0, 2.8, 1.1), F('press', 7.4, 1.8, 0.6, 2.2, 'linen press'), chair(6.6, 0.3, 'left')],
  ownBath: [F('wc', 0.4, 0, 0.4, 0.65), F('basin', 1.2, 0, 0.5, 0.4), F('bath', 2.25, 1.4, 0.75, 1.7)],
  bedroom: [F('wardrobe', 0.5, 0, 1.8, 0.6), F('desk', 2.6, 0, 1.2, 0.6), F('bed', 4.4, 0, 1.6, 2.1), F('armchair', 6.1, 3.3, 0.8, 0.8, null, { face: 'left' }), F('rug', 1.5, 2.8, 3.6, 2.6)],
  passage: [F('rug', 2, 0.6, 24, 1.0)],
  dormB: dorm(), bathB: washroom(), bathA: washroom(), dormA: dorm(),
};
const OUTDOORS = new Set(['yard', 'garden', 'barn', 'orchard', 'woods', 'sideyard']);
for (const [id, items] of Object.entries(FURNITURE)) for (const f of items) { if (OUTDOORS.has(id)) { f.y = f.kind === 'tree' || f.y >= 20.99 ? (f.kind === 'tree' && f.y < 20.99 ? f.y : so(f.y)) : f.y; continue; } const p = L(id, f.x, f.y); f.x = p.x; f.y = p.y; }

// ── Walking. A 0.5 m grid over both floors: a cell is open if it's inside a room and clear of solid furniture; walls are crossed only at
// doors, and the staircase joins its foot to its head (walked: FLIGHT_COST metres). A route is A* over the grid, pulled tight (straight where nothing's
// in the way), as [{x, y, room, stair?}]. A point on a piece of furniture (a seat, a bed) is reached from the nearest open cell. ──
const CELL = 0.5, GW = 150, GH = 62, N = GW * GH;
const NONSOLID = { rug: 1, glass: 1, line: 1, board: 1, hooks: 1, pans: 1 };
const cellOf = (x, y) => Math.min(GW - 1, Math.max(0, Math.floor(x / CELL))) + GW * Math.min(GH - 1, Math.max(0, Math.floor(y / CELL)));
const cx = c => (c % GW + 0.5) * CELL, cy = c => (Math.floor(c / GW) + 0.5) * CELL;
const ROOM_IX = Object.fromEntries(ROOMS.map((r, i) => [r.id, i + 1]));
const cellRoom = new Uint8Array(N), open = new Uint8Array(N);
function solidAt(x, y, pad) {
  for (const items of Object.values(FURNITURE)) for (const f of items) {
    if (NONSOLID[f.kind]) continue;
    if (f.kind === 'tree') { if (Math.hypot(x - f.x, y - f.y) < f.w / 2 * 0.55 + pad) return true; continue; }
    if (x > f.x - pad && x < f.x + f.w + pad && y > f.y - pad && y < f.y + f.h + pad) return true;
  }
  for (const b of BENCHES) if (x > b.x - pad && x < b.x + b.w + pad && y > b.y - pad && y < b.y + b.h + pad) return true;
  return false;
}
for (let c = 0; c < N; c++) {
  const id = at(cx(c), cy(c)); if (!id) continue;
  cellRoom[c] = ROOM_IX[id];
  if (!solidAt(cx(c), cy(c), 0.12)) open[c] = 1;
}
// Doorways: the cell pairs either side of each door (a metre wide) that may be crossed.
const pass = new Set();
const pairKey = (a, b) => a < b ? a * N + b : b * N + a;
for (const [a, b, x, y, wide] of DOORS) {
  if (a === 'stairs' && b === 'landing') continue;
  const A = byId[a], vertical = Math.abs(x - A.x) < 1e-6 || Math.abs(x - (A.x + A.w)) < 1e-6, w = wide || 1;
  for (let o = -w / 2 + 0.25; o < w / 2; o += 0.5) {
    const p = vertical ? [cellOf(x - 0.25, y + o), cellOf(x + 0.25, y + o)] : [cellOf(x + o, y - 0.25), cellOf(x + o, y + 0.25)];
    pass.add(pairKey(p[0], p[1])); open[p[0]] = open[p[1]] = 1;
  }
}
const FOOT = cellOf(STAIR_FOOT.x, STAIR_FOOT.y), HEAD = cellOf(STAIR_HEAD.x, STAIR_HEAD.y);
open[FOOT] = open[HEAD] = 1;
const canStep = (a, b) => open[b] && (cellRoom[a] === cellRoom[b] || pass.has(pairKey(a, b)));
// The nearest open cell to a point (on a bed, a bench, a chair: the one to step off it from), preferring its own room.
function nearestOpen(x, y, room) {
  const c0 = cellOf(x, y), ri = room ? ROOM_IX[room] : cellRoom[c0];
  if (open[c0] && (!ri || cellRoom[c0] === ri)) return c0;
  let best = -1, bd = 1e9;
  for (let r = 1; r <= 8 && best < 0; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const i = c0 % GW + dx, j = Math.floor(c0 / GW) + dy; if (i < 0 || j < 0 || i >= GW || j >= GH) continue;
    const c = i + GW * j; if (!open[c] || (ri && cellRoom[c] !== ri)) continue;
    const d = Math.hypot(cx(c) - x, cy(c) - y); if (d < bd) { bd = d; best = c; }
  }
  return best < 0 ? c0 : best;
}
// A* (octile), with arrays reused between calls.
const gS = new Float64Array(N), came = new Int32Array(N), seenAt = new Uint32Array(N), shut = new Uint32Array(N); let gen = 0;
const NB = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]];
const cache = new Map();
function astar(s, t) {
  const key = s * N + t; if (cache.has(key)) return cache.get(key);
  gen++;
  const tx = t % GW, ty = Math.floor(t / GW);
  const hx = c => { const dx = Math.abs(c % GW - tx), dy = Math.abs(Math.floor(c / GW) - ty); return (Math.max(dx, dy) + 0.4142 * Math.min(dx, dy)) * CELL; };
  const heap = [], push = (c, f) => { heap.push([f, c]); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  gS[s] = 0; seenAt[s] = gen; came[s] = -1; push(s, hx(s));
  let found = false;
  while (heap.length) {
    const [, c] = pop(); if (shut[c] === gen) continue; shut[c] = gen;
    if (c === t) { found = true; break; }
    const i = c % GW, j = Math.floor(c / GW);
    const relax = (n, w) => { if (shut[n] === gen) return; const ng = gS[c] + w; if (seenAt[n] !== gen || ng < gS[n]) { seenAt[n] = gen; gS[n] = ng; came[n] = c; push(n, ng + hx(n)); } };
    for (const [dx, dy, w] of NB) {
      const ni = i + dx, nj = j + dy; if (ni < 0 || nj < 0 || ni >= GW || nj >= GH) continue;
      const n = ni + GW * nj;
      if (!canStep(c, n)) continue;
      if (dx && dy && (!canStep(c, i + dx + GW * j) || !canStep(c, i + GW * (j + dy)) || cellRoom[n] !== cellRoom[c])) continue;
      relax(n, w * CELL);
    }
    if (c === FOOT) relax(HEAD, FLIGHT_COST); else if (c === HEAD) relax(FOOT, FLIGHT_COST);
  }
  let out = null;
  if (found) { out = []; for (let c = t; c !== -1; c = came[c]) out.push(c); out.reverse(); }
  if (cache.size > 20000) cache.clear();
  cache.set(key, out);
  return out;
}
// Whether a straight walk from cell a to cell b stays on open floor, crossing walls only at doors.
function clear(a, b) {
  const x0 = cx(a), y0 = cy(a), x1 = cx(b), y1 = cy(b), n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.15);
  let prev = a;
  for (let k = 1; k <= n; k++) {
    const c = cellOf(x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n);
    if (c === prev) continue;
    if (!open[c]) return false;
    if (cellRoom[c] !== cellRoom[prev] && !pass.has(pairKey(prev, c))) return false;
    // (a diagonal step: both cells beside it must be open too, so a line doesn't slip between two pieces of furniture)
    const di = c % GW - prev % GW, dj = Math.floor(c / GW) - Math.floor(prev / GW);
    if (di && dj && (!open[prev + di] || !open[prev + GW * dj])) return false;
    prev = c;
  }
  return true;
}
const roomAtCell = c => ROOMS[cellRoom[c] - 1].id;
function route(from, to) {
  const s = nearestOpen(from.x, from.y, from.room), t = nearestOpen(to.x, to.y, to.room);
  const cells = astar(s, t);
  if (!cells) return [{ x: to.x, y: to.y, room: to.room }];
  const pts = [];
  // Pulled tight, a floor at a time (the staircase is a hop).
  let i = 0;
  while (i < cells.length - 1) {
    if ((cells[i] === FOOT && cells[i + 1] === HEAD) || (cells[i] === HEAD && cells[i + 1] === FOOT)) {
      // (up the flights, as the stairwell sees them, until past its ceiling; then, upstairs, out of the well to the head; or down, the other way)
      const up = cells[i] === FOOT, climb = [Object.assign({}, STAIR_FOOT, { room: 'stairs' }), ...CLIMB.map(q => Object.assign({ flight: true }, q)), Object.assign({}, STAIR_HEAD, { room: 'landing' })];
      const down = climb.slice().reverse().map((q, k, all) => Object.assign({}, q, { stair: k > 0 && all[k - 1].room !== q.room }));
      pts.push(...(up ? climb : down).map(q => { const o = Object.assign({}, q); if (!o.stair) delete o.stair; return o; })); i++; continue;
    }
    let j = i + 1;
    for (let k = cells.length - 1; k > i + 1; k--) {
      if (cells.slice(i, k).some((c, m) => (c === FOOT && cells[i + m + 1] === HEAD) || (c === HEAD && cells[i + m + 1] === FOOT))) continue;
      if (clear(cells[i], cells[k])) { j = k; break; }
    }
    pts.push({ x: cx(cells[j]), y: cy(cells[j]), room: roomAtCell(cells[j]) }); i = j;
  }
  if (!pts.length || Math.hypot(pts[pts.length - 1].x - to.x, pts[pts.length - 1].y - to.y) > 0.01) pts.push({ x: to.x, y: to.y, room: to.room });
  // (where they start on a piece of furniture, the first step is off it)
  // (from where they stand to the middle of their cell first: the pulled line is clear from there, not from anywhere in the cell)
  if (Math.hypot(from.x - cx(s), from.y - cy(s)) > 0.05 && !(pts[0] && pts[0].x === cx(s) && pts[0].y === cy(s))) pts.unshift({ x: cx(s), y: cy(s), room: roomAtCell(s) });
  return pts;
}
const seg = (a, b) => b.stair ? STAIRS : Math.hypot(b.x - a.x, b.y - a.y);
// The nearest open point to a point, as a point (preferring the room given).
const openNear = (x, y, room) => { const c = nearestOpen(x, y, room); return { x: cx(c), y: cy(c), room: roomAtCell(c) }; };
const dist = (from, pts) => { let d = 0, p = from; for (const q of pts) { d += seg(p, q); p = q; } return d; };
// A random open point in a room.
function spot(id, rng) {
  const r = byId[id];
  for (let k = 0; k < 40; k++) {
    const m = 0.8, u = rng ? rng.next() : 0.5, v = rng ? rng.next() : 0.5, x = r.x + m + u * (r.w - 2 * m), y = r.y + m + v * (r.h - 2 * m);
    const c = cellOf(x, y); if (open[c] && cellRoom[c] === ROOM_IX[id]) return { x, y, room: id };
  }
  const c = nearestOpen(r.x + r.w / 2, r.y + r.h / 2, id); return { x: cx(c), y: cy(c), room: id };
}
const isOpen = (x, y) => !!open[cellOf(x, y)];

// ── Using the furniture: places to sit, lie, kneel or work, by room and use, written from the room's own corner (outdoors: where they are).
// pose: 'sit', 'lie', 'floor' (kneeling), 'stand'; facing: 'front' (down the plan), 'back', 'left' (west) or 'right' (east): sat side on, in
// profile. Each has an id, so two people don't take the same one. ──
const USES = [];
const use = (rid, kind, x, y, pose, facing, extra) => { const p = OUTDOORS.has(rid) ? { x, y: so(y) } : L(rid, x, y); USES.push(Object.assign({ id: rid + ':' + kind + ':' + USES.length, room: rid, use: kind, x: p.x, y: p.y, pose, facing }, extra || {})); };
// (a chair's seat: where someone sitting in it is, facing as it faces)
const seat = (rid, f) => ({ x: f.x - byId[rid].x + f.w / 2, y: f.y - byId[rid].y + f.h / 2 + 0.05, facing: f.face });
for (let k = 0; k < 6; k++) {   // the long table: twelve places, six on the bench either side
  use('refectory', 'meal', 3.125 + 0.75 * k, 3.1, 'sit', 'front'); use('refectory', 'meal', 3.125 + 0.75 * k, 4.6, 'sit', 'back');
}
// (the top table's two chairs, on its south side facing the room: yours, then the Deputy's)
for (const [k, x] of [4.15, 5.35].entries()) use('refectory', 'staff', x + 0.25, 9.5, 'sit', 'back', { seat: k });
for (const f of FURNITURE.library.filter(f => f.kind === 'chair')) { const s = seat('library', f); use('library', s.x > 8 ? 'work' : 'desk', s.x, s.y, 'sit', s.facing); }
for (const f of FURNITURE.library.filter(f => f.kind === 'armchair')) { const s = seat('library', f); use('library', 'rest', s.x, s.y, 'sit', s.facing); }
for (let k = 0; k < 6; k++) use('library', 'work', 1.2 + k * 1.5, 0.95, 'stand', 'back');   // shelving books
use('library', 'work', 8.8, 7.0, 'stand', 'front');
// The kitchen: the range, the sink, the worktop, the table.
use('kitchen', 'work', 1.7, 1.35, 'stand', 'back', { at: 'range' });
for (const x of [3.7, 4.5]) use('kitchen', 'work', x, 1.15, 'stand', 'back', { at: 'sink' });
for (const x of [5.8, 7.0, 8.2]) use('kitchen', 'work', x, 1.15, 'stand', 'back', { at: 'worktop' });
for (const x of [3.0, 4.3, 5.5]) { use('kitchen', 'work', x, 2.6, 'stand', 'front', { at: 'table' }); use('kitchen', 'work', x, 4.55, 'stand', 'back', { at: 'table' }); }
// The garden: kneeling at the beds, or in the glasshouse.
for (const y of [22.3, 24.0, 25.7]) for (const x of [2.0, 3.5, 5.0]) use('garden', 'work', x, y + 1.3, 'floor', 'back');
for (const [x, y] of [[8.3, 25.2], [9.8, 25.2], [8.3, 26.5], [9.8, 26.5]]) use('garden', 'work', x, y, 'stand', 'back', { at: 'glasshouse' });
// The barn: the workbench, the trestles.
for (const x of [18.0, 19.0, 20.0]) use('barn', 'work', x, 22.25, 'stand', 'back');
for (const x of [14.0, 16.2]) use('barn', 'work', x, 25.5, 'stand', 'back');
// The orchard: tending the trees.
for (const f of FURNITURE.orchard.filter(f => f.kind === 'tree')) use('orchard', 'work', f.x, f.y + 0.95 - SOUTH, 'stand', 'back');   // (the trees already moved south)
// Beds: each guest has their own (six a dorm).
for (const rid of ['dormB', 'dormA']) {
  let n = 0;
  for (const y of [1.2, 3.8, 6.4]) { use(rid, 'bed', 1.0, y + 0.48, 'lie', 'front', { bed: n++ }); use(rid, 'bed', 9.0, y + 0.48, 'lie', 'front', { bed: n++ }); }
}
// Free time: the yard's bench.
use('yard', 'rest', 25.55, 18.3, 'sit', 'front'); use('yard', 'rest', 26.45, 18.3, 'sit', 'front');
// Corner time: on its own, in the hall's corners (the back two facing the wall, the front two the near one); after a correction, the stairwell's.
const CORNERS = [[0.35, 0.6, 'back'], [7.65, 0.6, 'back'], [0.35, 10.6, 'front'], [7.65, 10.6, 'front']].map(([x, y, facing]) => Object.assign(L('hall', x, y), { room: 'hall', facing }));
CORNERS.forEach(c => USES.push({ id: 'hall:corner:' + USES.length, room: 'hall', use: 'corner', x: c.x, y: c.y, pose: 'stand', facing: c.facing, arms: 'head' }));
// (straight after a spanking: facing the stairwell's back wall, outside the study, so the next can come in at once)
WALL.forEach(w => USES.push({ id: 'stairs:after:' + USES.length, room: 'stairs', use: 'after', x: w.x, y: w.y, pose: 'stand', facing: 'back', arms: 'head' }));
// The duty teams' places (TEAMS): laying and clearing the refectory, the ground-floor housework, upstairs, the laundry.
for (const x of [3.5, 5.0, 6.5]) use('refectory', 'work', x, 5.25, 'stand', 'back');   // (laying and clearing: the long table, and the top)
use('refectory', 'work', 5.0, 7.75, 'stand', 'front');
for (const [x, y] of [[1.5, 1.6], [6.5, 1.6], [1.5, 9.5], [6.5, 9.5]]) use('hall', 'work', x, y, 'floor', 'back');
for (const x of [2.0, 4.0]) use('bootroom', 'work', x, 1.4, 'stand', 'back');
use('bootroom', 'work', 7.4, 2.2, 'stand', 'back');
for (const x of [1.2, 5.8]) use('stairs', 'work', x, 4.5, 'stand', 'front');
use('scullery', 'work', 0.85, 1.5, 'stand', 'back', { at: 'copper' }); for (const x of [2.4, 3.4]) use('scullery', 'work', x, 1.1, 'stand', 'back', { at: 'sinks' });
use('scullery', 'work', 3.05, 3.75, 'stand', 'back', { at: 'mangle' }); use('scullery', 'work', 2.3, 5.45, 'stand', 'back', { at: 'ironing' });
for (const y of [11, 13, 15]) use('sideyard', 'work', 1.8, y, 'stand', 'back', { at: 'line' });
for (const x of [3, 9, 14, 22, 30]) use('yard', 'work', x, 19.8, 'stand', 'front');
for (const x of [4, 13, 22]) use('passage', 'work', x, 1.4, 'stand', 'front');
use('landing', 'work', 6.9, 2.9, 'stand', 'back', { at: 'press' });
for (const rid of ['bathB', 'bathA']) { use(rid, 'work', 3.0, 2.6, 'stand', 'back'); use(rid, 'work', 2.6, 5.9, 'floor', 'back'); use(rid, 'work', 1.9, 1.9, 'stand', 'back'); }
for (const rid of ['dormB', 'dormA']) { use(rid, 'work', 5.0, 3.3, 'stand', 'front'); use(rid, 'work', 5.0, 5.35, 'stand', 'back'); use(rid, 'work', 3.3, 0.95, 'stand', 'back'); }
// Chores (CHORES): where each is done.
for (const x of [1.5, 3.5, 5.5, 7.5]) use('kitchen', 'chore', x, 6.3, 'floor', 'back');
for (const x of [3, 9, 14, 22, 30]) use('yard', 'chore', x, 19.8, 'stand', 'front');
for (const [x, y] of [[1.5, 1.6], [6.5, 1.6], [1.5, 9.5], [6.5, 9.5]]) use('hall', 'chore', x, y, 'floor', 'back');
for (const x of [3.7, 4.5]) use('kitchen', 'chore', x, 1.15, 'stand', 'back', { chore: 'washup' });
for (const rid of ['bathB', 'bathA']) { use(rid, 'chore', 2.6, 5.9, 'floor', 'back'); use(rid, 'chore', 1.6, 4.2, 'floor', 'back'); }
for (const x of [1.4, 2.8]) use('bootroom', 'chore', x, 0.35, 'sit', 'front', { chore: 'boots' });
for (const [x, y] of [[2.0, 23.6], [3.5, 25.3], [5.0, 27.0]]) use('garden', 'chore', x, y, 'floor', 'back', { chore: 'weeding' });
for (const x of [14.2, 15.2]) use('barn', 'chore', x, 23.0, 'stand', 'back', { chore: 'logs' });
for (const [x, y] of [[25, 24.6], [28.5, 24.7], [31, 24.3]]) use('orchard', 'chore', x, y, 'stand', 'front', { chore: 'raking' });
use('landing', 'chore', 6.9, 2.9, 'stand', 'back', { chore: 'linen' });
// ── Where a spanking happens, room by room (Subbi's two positions): across your knee (otk: you sit, they go over your lap) and bent over
// something (over: the scene's 'arm'), with its words for the scene. A room with neither (the passage, the bathrooms, the bedrooms, the
// woods): the next room that has one. Written from the room's corner (outdoors: where they are, as the furniture is).
//   w: where you are: across your knee, sat, facing into the room; over the table, standing at it.
//   g: where they stand while it's talked over, facing you (a step in front of you; or beside the table, the two of you in profile). The
//      scene follows straight on; after it, the aftercare's said where you both are.
//   hg, hw: held, after: a clear spot near it, the two of you in profile, facing each other (they, then you). ──
const ST = (rid, otk, over) => {
  for (const p of [otk, over]) if (p) for (const k of ['w', 'g', 'hg', 'hw']) Object.assign(p[k], OUTDOORS.has(rid) ? { y: so(p[k].y) } : L(rid, p[k].x, p[k].y));
  return { room: rid, otk, over };
};
// (w, g: [x, y, pose, facing]; h: [x, y], where they stand to be held, you to their right)
const SP = (w, g, label, h) => ({
  w: { x: w[0], y: w[1], pose: w[2] || 'sit', facing: w[3] || 'front' }, g: { x: g[0], y: g[1], pose: g[2] || 'stand', facing: g[3] || 'back' }, label,
  hg: { x: h[0], y: h[1], pose: 'profile', facing: 'right' }, hw: { x: h[0] + 0.4, y: h[1], pose: 'profile', facing: 'left', arms: 'hold' },
});
// (sat facing down the room: they stand to your front-right (or -left), in profile, facing you, so neither hides the other)
const FR = (x, y, side = 1) => [x + 0.8 * side, y + 0.6, 'profile', side > 0 ? 'left' : 'right'];
const TABLE = (gx, y, label, h) => SP([gx + 0.9, y, 'profile', 'left'], [gx, y, 'profile', 'right'], label, h);
const STATIONS = {
  // (your study: its own staging, stage(); held, STUDY.hold)
  study: ST('study', Object.assign(SP([5.15, 2.55], [5.15, 3.45], 'the chair, turned out', [5.8, 3.85]), { wf: 'right' }), SP([6.9, 3.95, 'stand'], [6.0, 3.75], 'Over the desk', [5.8, 3.85])),
  refectory: ST('refectory', SP([5.6, 9.45, 'sit', 'right'], [6.45, 9.45, 'profile', 'left'], 'the top-table chair, turned out', [7.4, 6.8]), TABLE(4.9, 7.6, 'Over the top table', [7.4, 6.8])),
  kitchen: ST('kitchen', SP([6.45, 3.6, 'sit', 'right'], [7.3, 3.6, 'profile', 'left'], 'the kitchen chair', [7.0, 5.2]), TABLE(3.4, 4.7, 'Over the kitchen table', [7.0, 5.2])),
  library: ST('library', SP([2.25, 3.2, 'sit', 'left'], [1.4, 3.2, 'profile', 'right'], 'a reading chair, turned out', [4.4, 5.2]), TABLE(5.4, 4.3, 'Over the reading table', [4.4, 5.2])),
  hall: ST('hall', SP([5.55, 0.4], FR(5.55, 0.4), 'the hall chair', [3.8, 2.2]), TABLE(3.6, 1.2, 'Over the hall table', [3.8, 2.2])),
  garden: ST('garden', SP([7.5, 21.55], FR(7.5, 21.55), 'the garden bench', [8.9, 23.0]), null),
  orchard: ST('orchard', SP([22.5, 25.55], FR(22.5, 25.55), 'the orchard bench', [25.0, 25.3]), null),
  yard: ST('yard', SP([26.0, 18.25], FR(26.0, 18.25), 'the yard bench', [27.6, 19.6]), null),
  barn: ST('barn', SP([18.82, 25.75], FR(18.82, 25.75), 'the stool', [16.0, 23.2]), TABLE(18.6, 22.4, 'Over the workbench', [16.0, 23.2])),
  stairs: ST('stairs', SP([7.75, 6.45, 'sit', 'left'], [6.85, 6.45, 'profile', 'right'], 'the bench', [5.6, 5.6]), null),
  bootroom: ST('bootroom', SP([3.6, 0.3], FR(3.6, 0.3), 'the boot bench', [5.0, 2.0]), null),
  landing: ST('landing', SP([6.85, 0.55], FR(6.85, 0.55, -1), 'the landing chair', [5.4, 2.6]), null),
  // (the dorms: on the end of a bed, facing into the room, they at its foot; the table mid-room)
  dormA: ST('dormA', SP([1.75, 4.3, 'sit', 'right'], [2.6, 4.3, 'profile', 'left'], 'the edge of a bed', [4.6, 6.0]), TABLE(4.6, 5.5, 'Over the dorm table', [4.6, 6.0])),
  dormB: ST('dormB', SP([1.75, 4.3, 'sit', 'right'], [2.6, 4.3, 'profile', 'left'], 'the edge of a bed', [4.6, 6.0]), TABLE(4.6, 5.5, 'Over the dorm table', [4.6, 6.0])),
};
// The room it happens in: theirs if it has a place, else the nearest that has (by doors).
function stationFor(rid) {
  if (STATIONS[rid]) return STATIONS[rid];
  if (BATH_OF.dormA === rid) return STATIONS.dormA; if (BATH_OF.dormB === rid) return STATIONS.dormB;
  const seen = new Set([rid]), q = [rid];
  while (q.length) { const r = q.shift(); for (const d of adj[r]) if (!seen.has(d.to)) { if (STATIONS[d.to]) return STATIONS[d.to]; seen.add(d.to); q.push(d.to); } }
  return STATIONS.study;
}
// (what they do at each place of work, for the figures: 'scrub' (at a counter, a sink, a floor on their knees), 'reach' (shelving, pegging
// out, picking, the linen press, the glasshouse's staging))
for (const u of USES) if (u.use === 'work' && !u.act) u.act = u.pose === 'floor' ? 'scrub' : ['line', 'press', 'glasshouse'].includes(u.at) || u.room === 'orchard' || (u.room === 'library' && u.pose === 'stand' && u.facing === 'back') ? 'reach' : 'scrub';
const usesIn = (room, kind) => USES.filter(u => u.room === room && (!kind || u.use === kind));
const useById = Object.fromEntries(USES.map(u => [u.id, u]));
const DUTY_ROOMS = ROOMS.filter(r => r.duty).map(r => r.id);
const HIDES = ['barn', 'orchard', 'landing', 'passage', 'dormA', 'dormB', 'bathA', 'bathB', 'bootroom'];

const solid = (x, y, pad = 0) => solidAt(x, y, pad);
const api = { HX, IRON_GATE, STEWARD_SPOT, STEWARD_BED, COOK_SPOT, solid, STAIR, stairHeight, FLIGHT_COST, openNear, stairLift, OUTDOORS, BOUNDS, STATIONS, stationFor, USES, usesIn, useById, CORNERS, isOpen, nearestOpen, CELL, BATH_OF, FURNITURE, ROOMS, DOORS, STAIRS, STAIR_FOOT, STAIR_HEAD, UP_X, room, at, route, dist, spot, sees, BENCH, BENCHES, WALL, BENCH_SPOT, SUITE, SUITE_GUEST, SUITE_SEAT, STUDY, BED, DUTY_ROOMS, HIDES, rooms };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
root.House = api;
})(typeof window !== 'undefined' ? window : globalThis);
