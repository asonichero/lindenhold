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
  { id: 'barn', label: 'Workshop barn', x: 18, y: 27, w: 12, h: 11, kind: 'out', floor: 0, duty: true },
  { id: 'orchard', label: 'Orchard edge', x: 30, y: 27, w: 16, h: 11, kind: 'out', floor: 0 },
  { id: 'woods', label: 'The woods (out of bounds)', x: 46, y: 24, w: 10, h: 14, kind: 'oob', floor: 0 },
  // Upstairs, drawn UP_X metres to the right, over the same footprint. Along the back: the Night Steward's room and en-suite over the
  // kitchen, the landing at the head of the stairs (over the stairwell), your en-suite and bedroom over the study. A passage runs across
  // the house; off it, the two dorms (six beds each) and, between them, a bathroom for each dorm (two showers, two WCs, three basins, a bath).
  { id: 'stewardRoom', label: 'Night Steward\'s room', x: 50, y: 0, w: 10, h: 8, kind: 'in', floor: 1 },
  { id: 'stewardBath', label: 'En-suite', x: 60, y: 0, w: 4, h: 8, kind: 'in', floor: 1, bath: true },
  { id: 'landing', label: 'Landing', x: 64, y: 0, w: 12, h: 8, kind: 'in', floor: 1 },
  { id: 'ownBath', label: 'En-suite', x: 76, y: 0, w: 4, h: 8, kind: 'in', floor: 1, bath: true },
  { id: 'bedroom', label: 'Your bedroom', x: 80, y: 0, w: 10, h: 8, kind: 'in', floor: 1 },
  { id: 'passage', label: 'Passage', x: 50, y: 8, w: 40, h: 3, kind: 'in', floor: 1 },
  { id: 'dormB', label: 'West dorm', x: 50, y: 11, w: 14, h: 13, kind: 'in', floor: 1 },
  { id: 'bathB', label: 'West bathroom', x: 64, y: 11, w: 6, h: 13, kind: 'in', floor: 1, bath: true },
  { id: 'bathA', label: 'East bathroom', x: 70, y: 11, w: 6, h: 13, kind: 'in', floor: 1, bath: true },
  { id: 'dormA', label: 'East dorm', x: 76, y: 11, w: 14, h: 13, kind: 'in', floor: 1 },
];
const UP_X = 50;
// Doors: [a, b, x, y]. The stairs ↔ landing "door" is the staircase.
const DOORS = [
  ['kitchen', 'refectory', 7, 8], ['kitchen', 'stairs', 14, 7], ['stairs', 'hall', 17, 8], ['stairs', 'study', 26, 4],
  ['refectory', 'hall', 14, 16], ['hall', 'library', 26, 12], ['hall', 'yard', 20, 24], ['hall', 'bootroom', 26, 22], ['bootroom', 'yard', 37, 24],
  ['refectory', 'yard', 7, 24], ['yard', 'garden', 9, 27], ['yard', 'barn', 24, 27], ['yard', 'orchard', 38, 27], ['orchard', 'woods', 46, 32],
  ['yard', 'woods', 46, 25.5], ['stairs', 'landing', 0, 0],
  ['landing', 'passage', 70, 8], ['passage', 'stewardRoom', 55, 8], ['stewardRoom', 'stewardBath', 60, 5], ['passage', 'bedroom', 85, 8], ['bedroom', 'ownBath', 80, 5],
  ['passage', 'dormB', 57, 11], ['passage', 'bathB', 67, 11], ['passage', 'bathA', 73, 11], ['passage', 'dormA', 83, 11],
];
// The staircase: its foot at the bottom of the first flight, its head at the top of the second (on the landing, over the stairwell).
const STAIR_FOOT = { x: 16.3, y: 5.6 }, STAIR_HEAD = { x: 73, y: 1.4 };
const STAIRS = 8;
const byId = Object.fromEntries(ROOMS.map(r => [r.id, r]));
const room = id => byId[id];
const at = (x, y) => { const r = ROOMS.find(r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h); return r ? r.id : null; };
const adj = {}; for (const r of ROOMS) adj[r.id] = [];
for (const [a, b, x, y] of DOORS) {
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
function route(from, to) {
  const rs = rooms(from.room, to.room); if (!rs) return [to];
  const pts = [];
  for (let i = 0; i + 1 < rs.length; i++) {
    const d = adj[rs[i]].find(e => e.to === rs[i + 1]);
    if (d.stair) { pts.push(Object.assign(doorIn(d, rs[i]), { room: rs[i] }), Object.assign(doorIn(d, rs[i + 1]), { room: rs[i + 1], stair: true })); }
    else pts.push({ x: d.x, y: d.y, room: rs[i + 1] });
  }
  pts.push({ x: to.x, y: to.y, room: to.room });
  return pts;
}
const seg = (a, b) => b.stair ? STAIRS : Math.hypot(b.x - a.x, b.y - a.y);
const dist = (from, pts) => { let d = 0, p = from; for (const q of pts) { d += seg(p, q); p = q; } return d; };
function spot(id, rng) {
  const r = byId[id], m = 1.2, u = rng ? rng.next() : 0.5, v = rng ? rng.next() : 0.5;
  return { x: r.x + m + u * (r.w - 2 * m), y: r.y + m + v * (r.h - 2 * m), room: id };
}
// Sight: the same room; or, outdoors (the yard, garden, barn and orchard), anyone outdoors within 18 m; or through an open doorway, within
// 7 m of it on both sides. The woods hide you from anyone not in them.
function sees(a, b) {
  if (!a.room || !b.room) return false;
  if (a.room === b.room) return true;
  const A = byId[a.room], B = byId[b.room];
  if (A.kind === 'out' && B.kind === 'out') return Math.hypot(a.x - b.x, a.y - b.y) <= 18;
  for (const d of adj[a.room]) if (d.to === b.room && !d.stair && Math.hypot(a.x - d.x, a.y - d.y) < 7 && Math.hypot(b.x - d.x, b.y - d.y) < 7) return true;
  return false;
}
// The bench outside your study: two benches of two, either side of its door; past them, standing facing the stairwell's front wall
// (corner time). BENCH_SPOT: where those sent to wait make for.
// (the door centred on the wall at y 4, a metre wide; each bench centred in the 3.5 m either side of it)
const BENCH = [{ x: 25.1, y: 1.1 }, { x: 25.1, y: 2.4 }, { x: 25.1, y: 5.6 }, { x: 25.1, y: 6.9 }];
const BENCHES = [{ x: 24.7, y: 0.45, w: 0.9, h: 2.6 }, { x: 24.7, y: 4.95, w: 0.9, h: 2.6 }];
const WALL = i => ({ x: 19.6 + 1.25 * (i % 4), y: i < 4 ? 7.3 : 6.1, room: 'stairs' });
const BENCH_SPOT = { x: 22, y: 4, room: 'stairs' };
// Where you correct someone, and where you sleep.
const SUITE = { x: 33, y: 4, room: 'study' }, SUITE_GUEST = { x: 31.5, y: 4, room: 'study' }, BED = { x: 84, y: 5, room: 'bedroom' };
// Each dorm's bathroom.
const BATH_OF = { dormA: 'bathA', dormB: 'bathB' };
// ── Furniture: [kind, x, y, w, h, label?] in metres (a 'tree' is a circle at x, y of diameter w). Drawn on the plan; not yet in anyone's
// way (spot() may put someone on a table). ──
const F = (kind, x, y, w, h, label) => ({ kind, x, y, w, h, label });
const beds = (x0, x1, ys) => ys.flatMap(y => [F('bed', x0, y, 2.1, 1.1), F('locker', x0 + 2.2, y + 0.2, 0.7, 0.7), F('bed', x1 - 2.1, y, 2.1, 1.1), F('locker', x1 - 2.9, y + 0.2, 0.7, 0.7)]);
const washroom = x => [F('shower', x + 0.3, 11.4, 1.4, 1.4, 'shower'), F('shower', x + 0.3, 13, 1.4, 1.4, 'shower'), F('wc', x + 4.3, 11.4, 1.4, 1.6, 'WC'),
  F('wc', x + 4.3, 13.2, 1.4, 1.6, 'WC'), F('basin', x + 0.3, 16, 0.6, 0.7), F('basin', x + 0.3, 17.2, 0.6, 0.7), F('basin', x + 0.3, 18.4, 0.6, 0.7),
  F('bath', x + 4.2, 19.6, 1.5, 3.2, 'bath'), F('rail', x + 0.3, 21.5, 0.4, 2)];
const FURNITURE = {
  kitchen: [F('range', 0.4, 0.3, 3, 1, 'range'), F('sink', 4, 0.3, 2, 0.8, 'sink'), F('worktop', 6.5, 0.3, 6.5, 0.8), F('table', 4, 3.4, 6, 2, 'kitchen table'), F('dresser', 0.3, 4, 0.8, 3), F('larder', 12.6, 3, 1.1, 3, 'larder')],
  stairs: [F('stand', 14.4, 6.6, 0.6, 0.6), F('hooks', 18.9, 7.5, 4, 0.3)],
  study: [F('shelves', 26.4, 0.3, 6.5, 0.6), F('desk', 34.5, 1, 3.6, 1.6, 'desk'), F('chair', 35.7, 2.8, 0.9, 0.9), F('chair', 30.6, 3.4, 1, 1, 'straight chair'),
    F('stool', 32.4, 3.6, 0.8, 0.8), F('armchair', 27, 5.8, 1.5, 1.5), F('armchair', 29.2, 5.8, 1.5, 1.5), F('cabinet', 38.9, 3, 0.8, 2.6, 'cabinet'), F('rug', 29, 2.5, 6, 3.6)],
  refectory: [F('table', 2, 10.5, 10, 1.6, 'long table'), F('bench', 2, 9.9, 10, 0.4), F('bench', 2, 12.3, 10, 0.4), F('table', 2, 15.5, 10, 1.6, 'long table'),
    F('bench', 2, 14.9, 10, 0.4), F('bench', 2, 17.3, 10, 0.4), F('table', 3, 20.5, 8, 1.2, 'top table'), F('dresser', 13, 9, 0.7, 4), F('serving', 0.3, 18.6, 0.8, 3.5)],
  hall: [F('rug', 16, 11, 8, 9), F('table', 18, 8.4, 4, 0.7, 'hall table'), F('board', 14.2, 11, 0.3, 3.5, 'timetable'), F('clock', 25.2, 9, 0.6, 0.6, 'clock'), F('stand', 14.4, 21.8, 0.7, 0.7)],
  library: [F('shelves', 26.4, 8.3, 13.3, 0.6), F('shelves', 39.1, 8.9, 0.6, 10.8), F('fire', 26.3, 15, 0.5, 2.6, 'fireplace'), F('table', 29.5, 10.6, 4, 2, 'reading table'),
    F('table', 34.2, 10.6, 4, 2, 'reading table'), F('armchair', 28, 16.4, 1.5, 1.5), F('armchair', 30.5, 17, 1.5, 1.5), F('armchair', 34, 16.6, 1.5, 1.5), F('desk', 36.6, 16.4, 2.2, 1.2, 'catalogue')],
  bootroom: [F('bench', 27, 20.3, 5.5, 0.7, 'boot bench'), F('hooks', 27, 23.4, 6, 0.3), F('basin', 33.6, 20.3, 0.7, 0.6), F('basin', 34.6, 20.3, 0.7, 0.6), F('wc', 36, 20.2, 1.6, 1.7, 'WC'), F('wc', 38, 20.2, 1.6, 1.7, 'WC')],
  yard: [F('trough', 3, 24.6, 2.5, 0.9, 'pump'), F('bench', 28, 24.4, 3, 0.5)],
  garden: [F('bed', 1.5, 28.5, 7, 1.3, 'veg'), F('bed', 1.5, 30.8, 7, 1.3, 'veg'), F('bed', 1.5, 33.1, 7, 1.3, 'veg'), F('bed', 1.5, 35.4, 7, 1.3, 'veg'), F('glass', 11.5, 28.5, 5, 4, 'glasshouse'), F('compost', 14, 34.5, 2.5, 2.5, 'compost')],
  barn: [F('workbench', 19, 28.3, 9, 1.2, 'workbench'), F('rack', 29.1, 28.5, 0.6, 6, 'tools'), F('horse', 21, 32, 2, 0.6), F('horse', 24, 32, 2, 0.6), F('stack', 19, 35.5, 4, 2, 'timber')],
  orchard: [[33, 30], [37, 29.5], [41, 30.5], [35, 34], [39.5, 34.5], [43.5, 35]].map(([x, y]) => F('tree', x, y, 2.2, 2.2)),
  woods: [[48, 27], [51.5, 26], [54, 29], [49, 31], [53, 33], [47.5, 35.5], [51, 36.5], [54.5, 36]].map(([x, y]) => F('tree', x, y, 2.6, 2.6)),
  stewardRoom: [F('bed', 50.4, 0.5, 2, 3), F('desk', 55.5, 0.4, 3, 0.9, 'desk, the app'), F('chair', 56.5, 1.5, 0.9, 0.9), F('wardrobe', 50.4, 5.6, 2.2, 0.8), F('armchair', 57.6, 5.6, 1.5, 1.5)],
  stewardBath: [F('shower', 60.3, 0.4, 1.4, 1.4), F('wc', 62.4, 0.4, 1.3, 1.5), F('basin', 63.1, 3.8, 0.6, 0.8)],
  landing: [F('press', 72.6, 5.4, 3, 1.4, 'linen press'), F('chair', 74.5, 2.4, 0.9, 0.9)],
  ownBath: [F('bath', 76.4, 0.4, 1.5, 3.2), F('wc', 78.4, 0.4, 1.3, 1.5), F('basin', 79.1, 4.6, 0.6, 0.8)],
  bedroom: [F('bed', 87.2, 0.5, 2.4, 3), F('wardrobe', 80.4, 0.4, 2.2, 0.8), F('desk', 84, 0.4, 2.4, 0.9), F('armchair', 87.8, 5.8, 1.5, 1.5), F('rug', 82, 3.2, 4, 3)],
  passage: [F('rug', 52, 9, 36, 1)],
  dormB: [...beds(50.3, 63.7, [12, 15.6, 19.2]), F('wardrobe', 52, 23.1, 4, 0.7, 'wardrobes'), F('wardrobe', 57.5, 23.1, 4, 0.7), F('table', 55.5, 16.4, 3, 1.4)],
  bathB: washroom(64), bathA: washroom(70),
  dormA: [...beds(76.3, 89.7, [12, 15.6, 19.2]), F('wardrobe', 78, 23.1, 4, 0.7, 'wardrobes'), F('wardrobe', 83.5, 23.1, 4, 0.7), F('table', 81.5, 16.4, 3, 1.4)],
};
const DUTY_ROOMS = ROOMS.filter(r => r.duty).map(r => r.id);
const HIDES = ['barn', 'orchard', 'landing', 'passage', 'dormA', 'dormB', 'bathA', 'bathB', 'bootroom'];

const api = { BATH_OF, FURNITURE, ROOMS, DOORS, STAIRS, STAIR_FOOT, STAIR_HEAD, UP_X, room, at, route, dist, spot, sees, BENCH, BENCHES, WALL, BENCH_SPOT, SUITE, SUITE_GUEST, BED, DUTY_ROOMS, HIDES, rooms };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
root.House = api;
})(typeof window !== 'undefined' ? window : globalThis);
