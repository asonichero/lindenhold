// Linden Hold: the house and grounds as a plan, in metres. Rooms are rectangles joined by doors; a route is a list of points, from door to
// door, found over the room graph. The upstairs (landing, passage, two dorms, your bedroom and the Night Steward's) is drawn to the right of
// the ground floor and reached by the stairs, which count as STAIRS metres of walking. Small on purpose (docs/design.md §3): you can cross it in under a minute of play.
//
//   House.ROOMS · House.room(id) · House.at(x, y) → room id · House.route(from {x,y,room}, to {x,y,room}) → [{x,y,room}] · House.dist(route)
//   · House.spot(room, rng?) → a point inside · House.sees(a, b) → whether someone at a can see someone at b · House.BENCH (seat points)
(function (root) {
'use strict';
// kind: 'in' indoors, 'out' in the grounds, 'oob' out of bounds; floor 0 ground, 1 upstairs. duty: a room a duty can be done in.
const ROOMS = [
  { id: 'kitchen', label: 'Kitchen', x: 0, y: 0, w: 14, h: 8, kind: 'in', floor: 0, duty: true },
  // The stairwell: a wide first flight up from the hall door, turning along the back wall into a narrower second; the bench (two of two
  // seats) against the far wall, either side of the study door.
  { id: 'stairs', label: 'Stairs', x: 14, y: 0, w: 12, h: 8, kind: 'in', floor: 0 },
  { id: 'study', label: 'Your study', x: 26, y: 0, w: 14, h: 8, kind: 'in', floor: 0, suite: true },
  { id: 'refectory', label: 'Refectory', x: 0, y: 8, w: 14, h: 16, kind: 'in', floor: 0 },
  { id: 'hall', label: 'Hall', x: 14, y: 8, w: 12, h: 16, kind: 'in', floor: 0 },
  { id: 'library', label: 'Library', x: 26, y: 8, w: 14, h: 12, kind: 'in', floor: 0, duty: true },
  // The boot room: in from the yard, boots and coats, and the downstairs WCs (two, with basins) for the day and the outdoor duties.
  { id: 'bootroom', label: 'Boot room & WCs', x: 26, y: 20, w: 14, h: 4, kind: 'in', floor: 0 },
  { id: 'yard', label: 'Yard', x: 0, y: 24, w: 46, h: 3, kind: 'out', floor: 0 },
  { id: 'garden', label: 'Kitchen garden', x: 0, y: 27, w: 18, h: 11, kind: 'out', floor: 0, duty: true },
  // (stone, with a packed-earth floor; its west wall is the garden's east; tracked by the bracelet at its door)
  { id: 'barn', label: 'Workshop barn', x: 18, y: 27, w: 12, h: 11, kind: 'out', floor: 0, duty: true, ground: 'earth', stone: true },
  { id: 'orchard', label: 'Orchard edge', x: 30, y: 27, w: 16, h: 11, kind: 'out', floor: 0, duty: true },
  // (the side yard: round the house's west side, from the scullery's door down to the yard; the iron gate in its west wall is the day
  // staff's way in, locked)
  { id: 'sideyard', label: 'Side yard', x: 0, y: 8, w: 6, h: 16, kind: 'out', floor: 0 },
  // (as far as anyone strays: in the 3D view the woods go on, as scenery)
  { id: 'woods', label: 'The woods (out of bounds)', x: 46, y: 18, w: 10, h: 20, kind: 'oob', floor: 0 },
  // Upstairs, drawn UP_X metres to the right, over the same footprint. Along the back: the Night Steward's room and en-suite over the
  // kitchen, the landing at the head of the stairs (over the stairwell), your en-suite and bedroom over the study. A passage runs across
  // the house; off it, the two dorms (six beds each) and, between them, a bathroom for each dorm (two showers, two WCs, three basins, a bath).
  // (over the kitchen: the Night Steward's room (the two of them, on alternate nights) and the cook's, an en-suite each between them)
  { id: 'stewardRoom', label: 'Night Steward\'s room', x: 50, y: 0, w: 5.5, h: 8, kind: 'in', floor: 1 },
  { id: 'stewardBath', label: 'En-suite', x: 55.5, y: 0, w: 3.5, h: 5, kind: 'in', floor: 1, bath: true },
  { id: 'cookBath', label: 'En-suite', x: 55.5, y: 5, w: 3.5, h: 3, kind: 'in', floor: 1, bath: true },
  { id: 'cookRoom', label: 'Cook\'s room', x: 59, y: 0, w: 5, h: 8, kind: 'in', floor: 1 },
  { id: 'landing', label: 'Landing', x: 64, y: 0, w: 12, h: 8, kind: 'in', floor: 1 },
  { id: 'ownBath', label: 'En-suite', x: 76, y: 0, w: 4, h: 8, kind: 'in', floor: 1, bath: true },
  { id: 'bedroom', label: 'Your bedroom', x: 80, y: 0, w: 10, h: 8, kind: 'in', floor: 1 },
  { id: 'passage', label: 'Passage', x: 50, y: 8, w: 40, h: 3, kind: 'in', floor: 1 },
  { id: 'dormB', label: 'West dorm', x: 50, y: 11, w: 14, h: 13, kind: 'in', floor: 1 },
  { id: 'bathB', label: 'West bathroom', x: 64, y: 11, w: 6, h: 13, kind: 'in', floor: 1, bath: true },
  { id: 'bathA', label: 'East bathroom', x: 70, y: 11, w: 6, h: 13, kind: 'in', floor: 1, bath: true },
  { id: 'dormA', label: 'East dorm', x: 76, y: 11, w: 14, h: 13, kind: 'in', floor: 1 },
];
// The house sits HX metres in from the west wall (the side yard and the scullery beside it); upstairs is drawn UP_X metres to the right of
// the ground floor, over the same footprint. Rooms are written as they were before both moves (and before the back rooms deepened), then
// moved: SHIFT_X by room.
const HX = 6, UP_X = 58;
const SHIFT_X = {};
for (const r of ROOMS) { SHIFT_X[r.id] = r.floor === 1 ? HX + UP_X - 50 : r.kind === 'in' ? HX : 0; r.x += SHIFT_X[r.id]; }
// The back three rooms (the kitchen, the stairwell and your study; upstairs, the staff rooms, the landing and your bedroom) are 10 m deep,
// room for three on each bench: everything in front of them is set BACK further down the plan (sh).
const BACK = 2, sh = y => y >= 8 ? y + BACK : y;
for (const r of ROOMS) { if (r.y >= 8) r.y += BACK; else if (r.y + r.h >= 8) r.h += BACK; }
// The scullery and laundry: single-storey, off the kitchen's west end, with a door out to the side yard.
ROOMS.unshift({ id: 'scullery', label: 'Scullery & laundry', x: 0, y: 0, w: 6, h: 10, kind: 'in', floor: 0, duty: true });
SHIFT_X.scullery = 0;
// Doors: [a, b, x, y, width?, extra?], where they are now. The stairs ↔ landing "door" is the staircase.
const DOORS = [
  ['scullery', 'kitchen', 6, 8.3], ['scullery', 'sideyard', 3, 10], ['sideyard', 'yard', 3, 26, 6],
  ['kitchen', 'refectory', 13, 10], ['kitchen', 'stairs', 20, 8.5], ['stairs', 'hall', 23, 10], ['stairs', 'study', 32, 5],
  ['refectory', 'hall', 20, 18], ['hall', 'library', 32, 14], ['hall', 'yard', 26, 26], ['hall', 'bootroom', 32, 24], ['bootroom', 'yard', 43, 26],
  // (the garden's gate in its picket fence; the barn's door; the orchard open to the yard along its whole north side; the one gate to
  // the woods, at the north end of the fence, bolted on the inside: no lock, yet)
  ['yard', 'garden', 9, 29], ['yard', 'barn', 24, 29], ['yard', 'orchard', 38, 29, 16],
  ['yard', 'woods', 46, 27.5, 1, { gate: 'bolted' }], ['stairs', 'landing', 0, 0],
  ['landing', 'passage', 84, 10], ['passage', 'stewardRoom', 66.5, 10], ['stewardRoom', 'stewardBath', 69.5, 2.5], ['passage', 'cookRoom', 75.5, 10],
  ['cookRoom', 'cookBath', 73, 7.5], ['passage', 'bedroom', 99, 10], ['bedroom', 'ownBath', 94, 5],
  ['passage', 'dormB', 71, 13], ['passage', 'bathB', 81, 13], ['passage', 'bathA', 87, 13], ['passage', 'dormA', 97, 13],
];
// The iron gate in the west wall, by the scullery: the day staff's way in and out. Locked: guests can't use it, so it's no door to them.
const IRON_GATE = { x: 0.6, y: 11.5, room: 'sideyard' };
// The staircase: its foot at the bottom of the first flight, its head at the top of the second (on the landing, over the stairwell).
const STAIR_FOOT = { x: 16.3 + HX, y: 6.4 }, STAIR_HEAD = { x: 73 + HX + UP_X - 50, y: 1.4 };
const STAIRS = 8;
const BOUNDS = [
  ['stone', 0, 27, 0, 38], ['stone', 0, 38, 18, 38],                                           // the garden's west and south: a high stone wall…
  ['stone', 18, 27, 30, 27], ['stone', 18, 27, 18, 38], ['stone', 30, 27, 30, 38], ['stone', 18, 38, 30, 38],   // …joining the stone barn
  ['picket', 0, 27, 18, 27],                                                                    // the garden's north: a picket fence, with its gate
  ['stone', 0, 8, 0, 27],                                                                       // the west wall, by the side yard (the iron gate in it)
  ['fence', 30, 38, 46, 38], ['fence', 46, 24, 46, 38],                                        // the orchard's south, and the woods' edge: high wooden fence
].map(([kind, x1, y1, x2, y2]) => ({ kind, x1, y1: sh(y1), x2, y2: sh(y2) }));
const byId = Object.fromEntries(ROOMS.map(r => [r.id, r]));
const room = id => byId[id];
const at = (x, y) => { const r = ROOMS.find(r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h); return r ? r.id : null; };
const adj = {}; for (const r of ROOMS) adj[r.id] = [];
for (const [a, b, x, y] of DOORS.map(d => d.slice(0, 4))) {
  const stair = a === 'stairs' && b === 'landing';
  adj[a].push({ to: b, x, y, stair }); adj[b].push({ to: a, x, y, stair });
}
// Door point as seen from a room (the staircase: its foot in the stairs, its head on the landing).
const doorIn = (d, from) => d.stair ? Object.assign({}, from === 'stairs' ? STAIR_FOOT : STAIR_HEAD) : { x: d.x, y: d.y };

// Rooms in order, by breadth-first search (the house is small: fewest doors is near enough shortest).
function rooms(a, b) {
  if (a === b) return [a];
  const prev = { [a]: null }, q = [a];
  while (q.length) { const r = q.shift(); for (const d of adj[r]) if (!(d.to in prev)) { prev[d.to] = r; if (d.to === b) { q.length = 0; break; } q.push(d.to); } }
  if (!(b in prev)) return null;
  const out = [b]; let r = b; while (prev[r] != null) { r = prev[r]; out.unshift(r); } return out;
}
// The grounds' boundaries, for the plan (BOUNDS: stone walls, the picket fence, the high wooden fence), and who outdoors can see whom.
const OPEN_SIGHT = new Set(['yard|garden', 'garden|yard', 'yard|orchard', 'orchard|yard', 'yard|sideyard', 'sideyard|yard']);
// Sight: the same room; or, outdoors (the yard, garden, barn and orchard), anyone outdoors within 18 m; or through an open doorway, within
// 7 m of it on both sides. The woods hide you from anyone not in them.
function sees(a, b) {
  if (!a.room || !b.room) return false;
  if (a.room === b.room) return true;
  const A = byId[a.room], B = byId[b.room];
  // (outdoors: across the yard, over the garden's picket fence, into the orchard, within 18 m; not through stone, or the woods' fence)
  if (OPEN_SIGHT.has(a.room + '|' + b.room)) return Math.hypot(a.x - b.x, a.y - b.y) <= 18;
  for (const d of adj[a.room]) if (d.to === b.room && !d.stair && Math.hypot(a.x - d.x, a.y - d.y) < 7 && Math.hypot(b.x - d.x, b.y - d.y) < 7) return true;
  return false;
}
// The bench outside your study: two benches of three, either side of its door (a metre wide, centred at y 5), against the study's wall.
// Six at most, by day and at the Reckoning. Facing the stairwell's walls: where someone stands for corner time straight after a spanking.
// BENCH_SPOT: where those sent to wait make for.
const BENCH = [{ x: 25.1, y: 1.0 }, { x: 25.1, y: 2.3 }, { x: 25.1, y: 3.6 }, { x: 25.1, y: 6.4 }, { x: 25.1, y: 7.7 }, { x: 25.1, y: 9.0 }].map(p => Object.assign(p, { x: p.x + HX }));
const BENCHES = [{ x: 24.7 + HX, y: 0.4, w: 0.9, h: 3.8 }, { x: 24.7 + HX, y: 5.8, w: 0.9, h: 3.8 }];
const WALL = [{ x: 22.7, y: 0.45 }, { x: 23.9, y: 0.45 }, { x: 19.8, y: 9.5 }, { x: 21.2, y: 9.5 }, { x: 22.6, y: 9.5 }].map(p => Object.assign(p, { x: p.x + HX, room: 'stairs' }));
const BENCH_SPOT = { x: 22 + HX, y: 5, room: 'stairs' };
// Where you correct someone, and where you sleep.
const SUITE = { x: 34.2 + HX, y: 1.65, room: 'study', pose: 'sit', facing: 'front' }, SUITE_GUEST = { x: 36.6 + HX, y: 5, room: 'study', facing: 'back' };
const BED = { x: 102.4, y: 2, room: 'bedroom', pose: 'lie' };
// The staff's own places: the Night Steward's desk (their tablet) and the cook's room.
const STEWARD_SPOT = { x: 66.5, y: 5.5, room: 'stewardRoom' }, COOK_SPOT = { x: 76.5, y: 5.5, room: 'cookRoom' };
// Each dorm's bathroom.
const BATH_OF = { dormA: 'bathA', dormB: 'bathB' };
// ── Furniture: [kind, x, y, w, h, label?] in metres (a 'tree' is a circle at x, y of diameter w). Solid, but for rugs and the glasshouse
// (which you walk into): everyone walks round it. ──
const F = (kind, x, y, w, h, label) => ({ kind, x, y, w, h, label });
const beds = (x0, x1, ys) => ys.flatMap(y => [F('bed', x0, y, 2.1, 1.1), F('locker', x0 + 2.2, y + 0.2, 0.7, 0.7), F('bed', x1 - 2.1, y, 2.1, 1.1), F('locker', x1 - 2.9, y + 0.2, 0.7, 0.7)]);
const washroom = x => [F('shower', x + 0.3, 11.4, 1.4, 1.4, 'shower'), F('shower', x + 0.3, 13, 1.4, 1.4, 'shower'), F('wc', x + 4.3, 11.4, 1.4, 1.6, 'WC'),
  F('wc', x + 4.3, 13.2, 1.4, 1.6, 'WC'), F('basin', x + 0.3, 16, 0.6, 0.7), F('basin', x + 0.3, 17.2, 0.6, 0.7), F('basin', x + 0.3, 18.4, 0.6, 0.7),
  F('bath', x + 4.2, 19.6, 1.5, 3.2, 'bath'), F('rail', x + 0.3, 21.5, 0.4, 2)];
const FURNITURE = {
  kitchen: [F('range', 0.4, 0.3, 3, 1, 'range'), F('sink', 4, 0.3, 2, 0.8, 'sink'), F('worktop', 6.5, 0.3, 6.5, 0.8), F('table', 4, 3.4, 6, 2, 'kitchen table'), F('dresser', 0.3, 4, 0.8, 3), F('larder', 12.6, 3, 1.1, 3, 'larder'), F('chair', 10.4, 4.05, 0.7, 0.7)],
  // (the flights themselves: solid, but for their foot)
  stairs: [F('flight', 14.1, 2.5, 4.6, 3.4), F('flight', 18.7, 0, 3.3, 2.5), F('cupboard', 14.1, 0, 4.6, 2.5, 'under-stair cupboard')],
  // (your desk, your chair behind it, the one opposite: turned out to the room, it's where they go across your knee)
  study: [F('shelves', 26.4, 0.3, 6.5, 0.6), F('rug', 29.5, 3.6, 7.5, 4.8), F('desk', 32.4, 2.4, 3.6, 1.4, 'desk'), F('chair', 33.75, 1.2, 0.9, 0.9, 'your chair'),
    F('chair', 33.75, 4.3, 0.9, 0.9), F('armchair', 27, 7.9, 1.5, 1.5), F('armchair', 29.2, 7.9, 1.5, 1.5), F('cabinet', 38.9, 4, 0.8, 2.6, 'cabinet')],
  refectory: [F('table', 2, 10.5, 10, 1.6, 'long table'), F('bench', 2, 9.9, 10, 0.4), F('bench', 2, 12.3, 10, 0.4), F('table', 2, 15.5, 10, 1.6, 'long table'),
    F('bench', 2, 14.9, 10, 0.4), F('bench', 2, 17.3, 10, 0.4), F('table', 3, 20.5, 8, 1.2, 'top table'), ...[4, 5.6, 7.2, 8.8].map(x => F('chair', x, 21.9, 0.7, 0.7)), F('chair', 11.3, 20.75, 0.7, 0.7),
    F('dresser', 13, 9, 0.7, 4), F('serving', 0.3, 18.6, 0.8, 3.5)],
  hall: [F('rug', 16, 11, 8, 9), F('table', 18, 8.4, 4, 0.7, 'hall table'), F('board', 14.2, 11, 0.3, 3.5, 'timetable'), F('chair', 22.5, 8.4, 0.7, 0.7), F('clock', 25.3, 16.5, 0.5, 0.6, 'clock')],
  library: [F('shelves', 26.4, 8.3, 13.3, 0.6), F('shelves', 39.1, 8.9, 0.6, 10.8), F('fire', 26.3, 15, 0.5, 2.6, 'fireplace'), F('table', 29.5, 10.6, 4, 2, 'reading table'),
    F('table', 34.2, 10.6, 4, 2, 'reading table'), ...[29.9, 31.1, 32.3, 34.6, 35.8, 37].flatMap(x => [F('chair', x, 9.9, 0.7, 0.6), F('chair', x, 12.7, 0.7, 0.6)]), F('chair', 28.6, 11.25, 0.6, 0.7), F('armchair', 28, 16.4, 1.5, 1.5), F('armchair', 30.5, 17, 1.5, 1.5), F('armchair', 34, 16.6, 1.5, 1.5), F('desk', 36.6, 16.4, 2.2, 1.2, 'catalogue')],
  bootroom: [F('bench', 27, 20.3, 5.5, 0.7, 'boot bench'), F('hooks', 27, 23.4, 6, 0.3), F('basin', 33.6, 20.3, 0.7, 0.6), F('basin', 34.6, 20.3, 0.7, 0.6), F('wc', 36, 20.2, 1.6, 1.7, 'WC'), F('wc', 38, 20.2, 1.6, 1.7, 'WC')],
  yard: [F('trough', 8, 24.6, 2.5, 0.9, 'pump'), F('bench', 34, 24.4, 3, 0.5)],
  garden: [F('bed', 1.5, 28.5, 7, 1.3, 'veg'), F('bed', 1.5, 30.8, 7, 1.3, 'veg'), F('bed', 1.5, 33.1, 7, 1.3, 'veg'), F('bed', 1.5, 35.4, 7, 1.3, 'veg'), F('glass', 11.5, 28.5, 5, 4, 'glasshouse'), F('compost', 14, 34.5, 2.5, 2.5, 'compost'), F('bench', 10.6, 36.8, 2.4, 0.6, 'bench')],
  // (the workbench along the back wall; the timber stacked by the door)
  barn: [F('workbench', 19, 36.5, 9, 1.2, 'workbench'), F('rack', 29.1, 30.5, 0.6, 6, 'tools'), F('horse', 21, 32.4, 2, 0.6), F('horse', 24, 32.4, 2, 0.6), F('stack', 19, 27.5, 4, 2, 'timber'), F('stool', 28.1, 33.6, 0.7, 0.7)],
  orchard: [...[[33, 30], [37, 29.5], [41, 30.5], [35, 34], [39.5, 34.5], [43.5, 35]].map(([x, y]) => F('tree', x, y, 2.2, 2.2)), F('bench', 30.6, 36.9, 2.4, 0.6, 'bench')],
  woods: [[48, 19.5], [52, 20.5], [54.5, 18.8], [49.5, 23], [53.5, 24], [48, 27], [51.5, 26.5], [54, 29], [49, 31], [53, 33], [47.5, 35.5], [51, 36.5], [54.5, 36]].map(([x, y]) => F('tree', x, y, 2.6, 2.6)),
  stewardRoom: [F('bed', 50.3, 0.4, 2, 3), F('desk', 53.2, 0.4, 2, 0.8, 'desk, the app'), F('chair', 53.7, 1.3, 0.8, 0.8), F('wardrobe', 50.3, 6.8, 2, 0.8)],
  stewardBath: [F('shower', 55.8, 0.4, 1.2, 1.2), F('wc', 57.6, 0.4, 1.2, 1.4), F('basin', 58.2, 3.6, 0.6, 0.7)],
  cookBath: [F('shower', 55.8, 5.4, 1.2, 1.2), F('wc', 57.6, 5.4, 1.2, 1.4), F('basin', 55.8, 7.3, 0.6, 0.6)],
  cookRoom: [F('bed', 61.6, 0.4, 2, 3), F('wardrobe', 59.3, 0.4, 2, 0.8), F('armchair', 59.4, 5.2, 1.4, 1.4)],
  // (the copper and the sinks, the mangle, the drying rack and the ironing table, the shelves of linen)
  scullery: [F('copper', 0.4, 0.4, 1.4, 1.4, 'copper'), F('sink', 2.3, 0.3, 3, 0.8, 'sinks'), F('mangle', 4.6, 3.2, 1, 1, 'mangle'), F('rack', 0.3, 3, 0.8, 2.4, 'drying rack'),
    F('table', 2.2, 5.6, 2.4, 1, 'ironing'), F('shelves', 0.3, 6, 0.6, 3.6, 'linen')],   // (the linen on the west wall, clear of the door out)
  // (the washing line, by the scullery's door: posts, and the line between them)
  sideyard: [F('post', 1.4, 13, 0.25, 0.25), F('post', 1.4, 21, 0.25, 0.25), F('line', 1.5, 13.1, 0.05, 8, 'washing line')],
  landing: [F('well', 64, 0, 8, 6), F('press', 73.4, 5.4, 2.4, 1.2, 'linen press'), F('chair', 74.9, 2.6, 0.8, 0.8)],
  ownBath: [F('bath', 76.4, 0.4, 1.5, 3.2), F('wc', 78.4, 0.4, 1.3, 1.5), F('basin', 79.1, 4.6, 0.6, 0.8)],
  bedroom: [F('bed', 87.2, 0.5, 2.4, 3), F('wardrobe', 80.4, 0.4, 2.2, 0.8), F('desk', 84, 0.4, 2.4, 0.9), F('armchair', 87.8, 5.8, 1.5, 1.5), F('rug', 82, 3.2, 4, 3)],
  passage: [F('rug', 52, 9, 36, 1)],
  dormB: [...beds(50.3, 63.7, [12, 15.6, 19.2]), F('wardrobe', 52, 23.1, 4, 0.7, 'wardrobes'), F('wardrobe', 57.5, 23.1, 4, 0.7), F('table', 55.5, 16.4, 3, 1.4)],
  bathB: washroom(64), bathA: washroom(70),
  dormA: [...beds(76.3, 89.7, [12, 15.6, 19.2]), F('wardrobe', 78, 23.1, 4, 0.7, 'wardrobes'), F('wardrobe', 83.5, 23.1, 4, 0.7), F('table', 81.5, 16.4, 3, 1.4)],
};
for (const [id, items] of Object.entries(FURNITURE)) for (const f of items) { f.y = sh(f.y); f.x += SHIFT_X[id] || 0; }
// ── Walking. A 0.5 m grid over both floors: a cell is open if it's inside a room and clear of solid furniture; walls are crossed only at
// doors, and the staircase joins its foot to its head (STAIRS metres). A route is A* over the grid, pulled tight (straight where nothing's
// in the way), as [{x, y, room, stair?}]. A point on a piece of furniture (a seat, a bed) is reached from the nearest open cell. ──
const CELL = 0.5, GW = 212, GH = 82, N = GW * GH;
const NONSOLID = { rug: 1, glass: 1, line: 1 };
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
    if (c === FOOT) relax(HEAD, STAIRS); else if (c === HEAD) relax(FOOT, STAIRS);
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
      const up = cells[i] === FOOT;
      pts.push(Object.assign({}, up ? STAIR_HEAD : STAIR_FOOT, { room: up ? 'landing' : 'stairs', stair: true })); i++; continue;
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

// ── Using the furniture: places to sit, lie, kneel or work, by room and use. pose: 'sit', 'lie', 'floor' (kneeling), 'stand';
// facing: 'front' (down the plan) or 'back'. Each has an id, so two people don't take the same one. ──
const USES = [];
const use = (room, kind, x, y, pose, facing, extra) => USES.push(Object.assign({ id: room + ':' + kind + ':' + USES.length, room, use: kind, x: x + (SHIFT_X[room] || 0), y: sh(y), pose, facing }, extra || {}));
for (const [ti, tb] of [[0, 10.5], [1, 15.5]]) for (let k = 0; k < 10; k++) {   // the long tables: a bench either side
  use('refectory', 'meal', 2.5 + k, tb - 0.4, 'sit', 'front'); use('refectory', 'meal', 2.5 + k, tb + 2.0, 'sit', 'back');
}
// (the top table's chairs, on its south side, are yours and the Night Steward's, and prefects' one day)
for (const [k, x] of [4, 5.6, 7.2, 8.8].entries()) use('refectory', 'staff', x + 0.35, 22.25, 'sit', 'back', { seat: k });
for (const x of [29.9, 31.1, 32.3, 34.6, 35.8, 37]) { use('library', 'desk', x + 0.35, 10.2, 'sit', 'front'); use('library', 'desk', x + 0.35, 13.0, 'sit', 'back'); }
for (const [x, y] of [[28.75, 17.15], [31.25, 17.75], [34.75, 17.35]]) use('library', 'rest', x, y, 'sit', 'front');
for (let k = 0; k < 6; k++) use('library', 'work', 27.4 + k * 2, 9.4, 'stand', 'back');   // shelving books
use('library', 'work', 37.7, 15.9, 'sit', 'back');                                           // the catalogue
use('library', 'work', 38.6, 15, 'stand', 'front');
// The kitchen: the range, the sink, the worktop, the table.
use('kitchen', 'work', 1.9, 1.75, 'stand', 'back', { at: 'range' });
for (const x of [4.6, 5.6]) use('kitchen', 'work', x, 1.55, 'stand', 'back', { at: 'sink' });
for (const x of [7.5, 9, 10.5, 12]) use('kitchen', 'work', x, 1.55, 'stand', 'back', { at: 'worktop' });
for (const x of [5, 7, 9]) { use('kitchen', 'work', x, 3.0, 'stand', 'front', { at: 'table' }); use('kitchen', 'work', x, 5.9, 'stand', 'back', { at: 'table' }); }
// The garden: kneeling at the beds, or in the glasshouse.
for (const y of [28.5, 30.8, 33.1, 35.4]) for (const x of [2.5, 5, 7.5]) use('garden', 'work', x, y + 1.75, 'floor', 'back');
for (const [x, y] of [[12.5, 29.5], [14.5, 29.5], [12.5, 31.5], [14.5, 31.5]]) use('garden', 'work', x, y, 'stand', 'back', { at: 'glasshouse' });
// The barn: the workbench, the trestles.
for (const x of [20, 22, 24, 26, 27.5]) use('barn', 'work', x, 36.0, 'stand', 'front');
for (const x of [22, 25]) use('barn', 'work', x, 33.5, 'stand', 'back');
// The orchard: tending the trees.
for (const [x, y] of [[33, 30], [37, 29.5], [41, 30.5], [35, 34], [39.5, 34.5], [43.5, 35]]) use('orchard', 'work', x, y + 1.0, 'stand', 'back');
// Beds: each guest has their own (six a dorm).
for (const [room, x0, x1] of [['dormB', 50.3, 63.7], ['dormA', 76.3, 89.7]]) {
  let n = 0;
  for (const y of [12, 15.6, 19.2]) { use(room, 'bed', x0 + 1.15, y + 0.55, 'lie', 'front', { bed: n++ }); use(room, 'bed', x1 - 1.05, y + 0.55, 'lie', 'front', { bed: n++ }); }
}
// Free time: the yard's bench, the boot room's.
use('yard', 'rest', 34.8, 24.65, 'sit', 'front'); use('yard', 'rest', 36.2, 24.65, 'sit', 'front');
// Corner time: on its own, in the hall's corners; after a correction, the study's.
const CORNERS = [{ x: 14.55, y: 8.5, room: 'hall' }, { x: 25.45, y: 8.5, room: 'hall' }, { x: 14.55, y: 23.5, room: 'hall' }, { x: 25.45, y: 23.5, room: 'hall' }].map(c => Object.assign(c, { x: c.x + HX, y: sh(c.y) }));
CORNERS.forEach(c => USES.push({ id: 'hall:corner:' + USES.length, room: 'hall', use: 'corner', x: c.x, y: c.y, pose: 'stand', facing: 'back', arms: 'head' }));
// (straight after a spanking: facing the stairwell's walls, outside the study, so the next can come in at once)
WALL.forEach(w => USES.push({ id: 'stairs:after:' + USES.length, room: 'stairs', use: 'after', x: w.x, y: w.y, pose: 'stand', facing: 'back', arms: 'head' }));
// The duty teams' places (TEAMS): laying and clearing the refectory, the ground-floor housework, upstairs, the laundry.
for (const x of [3, 7, 11]) use('refectory', 'work', x, 13.8, 'stand', 'back');
use('refectory', 'work', 6, 19.9, 'stand', 'back');
for (const [x, y] of [[16, 10], [23, 10], [16, 21], [23, 21]]) use('hall', 'work', x, y, 'floor', 'back');
for (const x of [29, 31]) use('bootroom', 'work', x, 21.7, 'stand', 'back');
use('bootroom', 'work', 36.8, 22.4, 'stand', 'back');
for (const x of [15.5, 20]) use('stairs', 'work', x, 7.2, 'stand', 'front');
use('scullery', 'work', 1.1, 2.3, 'stand', 'back', { at: 'copper' }); for (const x of [3, 4.5]) use('scullery', 'work', x, 1.6, 'stand', 'back', { at: 'sinks' });
use('scullery', 'work', 5.1, 4.7, 'stand', 'back', { at: 'mangle' }); use('scullery', 'work', 3.4, 7.1, 'stand', 'back', { at: 'ironing' });
for (const y of [14, 17, 20]) use('sideyard', 'work', 2.2, y, 'stand', 'back', { at: 'line' });
for (const x of [5, 12, 18, 33, 40]) use('yard', 'work', x, 25.5, 'stand', 'front');
for (const x of [55, 70, 85]) use('passage', 'work', x, 9.5, 'stand', 'front');
use('landing', 'work', 74.6, 7.2, 'stand', 'back', { at: 'press' });
for (const [room, x] of [['bathB', 64], ['bathA', 70]]) { use(room, 'work', x + 1.3, 16.4, 'stand', 'back'); use(room, 'work', x + 3.6, 21, 'floor', 'back'); use(room, 'work', x + 3.6, 12.2, 'stand', 'back'); }
for (const [room, x] of [['dormB', 55.5], ['dormA', 81.5]]) { use(room, 'work', x + 1.5, 15.8, 'stand', 'front'); use(room, 'work', x + 1.5, 18.4, 'stand', 'back'); use(room, 'work', x - 1.5, 22.4, 'stand', 'back'); }
// Chores (CHORES): where each is done.
for (const x of [3, 6, 9, 12]) use('kitchen', 'chore', x, 6.8, 'floor', 'back');
for (const x of [5, 12, 18, 33, 40]) use('yard', 'chore', x, 25.5, 'stand', 'front');
for (const [x, y] of [[16, 10], [23, 10], [16, 21], [23, 21]]) use('hall', 'chore', x, y, 'floor', 'back');
for (const x of [4.6, 5.6]) use('kitchen', 'chore', x, 1.55, 'stand', 'back', { chore: 'washup' });
for (const [room, x] of [['bathB', 64], ['bathA', 70]]) { use(room, 'chore', x + 3.6, 21, 'floor', 'back'); use(room, 'chore', x + 1.3, 12.2, 'floor', 'back'); }
for (const x of [28, 30]) use('bootroom', 'chore', x, 20.65, 'sit', 'front', { chore: 'boots' });
for (const [x, y] of [[2.5, 30.15], [5, 32.45], [7.5, 34.75]]) use('garden', 'chore', x, y, 'floor', 'back', { chore: 'weeding' });
for (const x of [21, 23]) use('barn', 'chore', x, 30.5, 'stand', 'back', { chore: 'logs' });
for (const [x, y] of [[35, 32], [40, 32.5], [44, 32]]) use('orchard', 'chore', x, y, 'stand', 'front', { chore: 'raking' });
use('landing', 'chore', 74.6, 7.2, 'stand', 'back', { chore: 'linen' });
// ── Where a spanking happens, room by room (Subbi's two positions): across your knee (otk: you sit, they go over your lap) and bent over
// something (over: the scene's 'arm'), with its words for the scene. w: where you are; g: where they are. A room with neither (the passage,
// the bathrooms, the bedrooms, the woods): the next room that has one. ──
const ST = (room, otk, over) => { for (const p of [otk, over]) if (p) { p.w.x += SHIFT_X[room] || 0; p.g.x += SHIFT_X[room] || 0; } return { room, otk, over }; };
const P_ = (wx, wy, gx, gy, label, wpose) => ({ w: { x: wx, y: sh(wy), pose: wpose || 'sit', facing: 'front' }, g: { x: gx, y: sh(gy) }, label });
const STATIONS = {
  study: ST('study', P_(34.2, 4.75, 34.2, 5.75, 'the chair, turned out'), P_(31.5, 3.9, 32.0, 3.1, 'Over the desk', 'stand')),
  refectory: ST('refectory', P_(11.65, 21.1, 12.4, 21.9, 'the end chair, turned out'), P_(8.5, 19.6, 7, 20.1, 'Over the top table', 'stand')),
  kitchen: ST('kitchen', P_(10.75, 4.4, 11.6, 5.2, 'the kitchen chair'), P_(3.3, 5.8, 3.6, 4.4, 'Over the kitchen table', 'stand')),
  library: ST('library', P_(28.9, 11.6, 28.4, 12.8, 'a reading chair, turned out'), P_(38.7, 13.4, 38.7, 12.0, 'Over the reading table', 'stand')),
  hall: ST('hall', P_(22.85, 8.75, 23.6, 9.6, 'the hall chair'), P_(18.6, 9.7, 20, 9.4, 'Over the hall table', 'stand')),
  garden: ST('garden', P_(11.8, 37.1, 12.6, 36.2, 'the garden bench'), null),
  orchard: ST('orchard', P_(31.8, 37.2, 32.6, 36.3, 'the orchard bench'), null),
  yard: ST('yard', P_(35.5, 24.65, 36.4, 25.6, 'the yard bench'), null),
  barn: ST('barn', P_(28.45, 33.95, 27.6, 34.9, 'the stool'), P_(25.8, 35.6, 24, 36.0, 'Over the workbench', 'stand')),
  stairs: ST('stairs', { w: { x: 25.1, y: 9.0, pose: 'sit', facing: 'front' }, g: { x: 24.1, y: 8.9 }, label: 'the bench' }, null),
  bootroom: ST('bootroom', P_(28, 20.65, 28.6, 21.6, 'the boot bench'), null),
  landing: ST('landing', P_(75.3, 3.0, 75.3, 4.0, 'the landing chair'), null),
  dormA: ST('dormA', P_(81, 17.3, 81, 18.4, 'the edge of a bed'), P_(83.2, 16.0, 81.6, 15.9, 'Over the dorm table', 'stand')),
  dormB: ST('dormB', P_(55, 17.3, 55, 18.4, 'the edge of a bed'), P_(57.2, 16.0, 55.6, 15.9, 'Over the dorm table', 'stand')),
};
// The room it happens in: theirs if it has a place, else the nearest that has (by doors).
function stationFor(room) {
  if (STATIONS[room]) return STATIONS[room];
  if (BATH_OF.dormA === room) return STATIONS.dormA; if (BATH_OF.dormB === room) return STATIONS.dormB;
  const seen = new Set([room]), q = [room];
  while (q.length) { const r = q.shift(); for (const d of adj[r]) if (!seen.has(d.to)) { if (STATIONS[d.to]) return STATIONS[d.to]; seen.add(d.to); q.push(d.to); } }
  return STATIONS.study;
}
const usesIn = (room, kind) => USES.filter(u => u.room === room && (!kind || u.use === kind));
const useById = Object.fromEntries(USES.map(u => [u.id, u]));
const DUTY_ROOMS = ROOMS.filter(r => r.duty).map(r => r.id);
const HIDES = ['barn', 'orchard', 'landing', 'passage', 'dormA', 'dormB', 'bathA', 'bathB', 'bootroom'];

const api = { HX, IRON_GATE, STEWARD_SPOT, COOK_SPOT, SHIFT_X, BOUNDS, STATIONS, stationFor, USES, usesIn, useById, CORNERS, isOpen, nearestOpen, CELL, BATH_OF, FURNITURE, ROOMS, DOORS, STAIRS, STAIR_FOOT, STAIR_HEAD, UP_X, room, at, route, dist, spot, sees, BENCH, BENCHES, WALL, BENCH_SPOT, SUITE, SUITE_GUEST, BED, DUTY_ROOMS, HIDES, rooms };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
root.House = api;
})(typeof window !== 'undefined' ? window : globalThis);
