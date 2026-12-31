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
  { id: 'library', label: 'Library', x: 26, y: 8, w: 14, h: 16, kind: 'in', floor: 0, duty: true },
  { id: 'yard', label: 'Yard', x: 0, y: 24, w: 46, h: 3, kind: 'out', floor: 0 },
  { id: 'garden', label: 'Kitchen garden', x: 0, y: 27, w: 18, h: 11, kind: 'out', floor: 0, duty: true },
  { id: 'barn', label: 'Workshop barn', x: 18, y: 27, w: 12, h: 11, kind: 'out', floor: 0, duty: true },
  { id: 'orchard', label: 'Orchard edge', x: 30, y: 27, w: 16, h: 11, kind: 'out', floor: 0 },
  { id: 'woods', label: 'The woods (out of bounds)', x: 46, y: 24, w: 10, h: 14, kind: 'oob', floor: 0 },
  // Upstairs, drawn UP_X metres to the right, over the same footprint: the landing at the head of the stairs (over the stairwell), the
  // Night Steward's room over the kitchen, your bedroom over the study, and a passage between the two dorms.
  { id: 'stewardRoom', label: 'Night Steward\'s room', x: 50, y: 0, w: 14, h: 8, kind: 'in', floor: 1 },
  { id: 'landing', label: 'Landing', x: 64, y: 0, w: 12, h: 8, kind: 'in', floor: 1 },
  { id: 'bedroom', label: 'Your bedroom', x: 76, y: 0, w: 14, h: 8, kind: 'in', floor: 1 },
  { id: 'dormB', label: 'West dorm', x: 50, y: 8, w: 18, h: 16, kind: 'in', floor: 1 },
  { id: 'passage', label: 'Passage', x: 68, y: 8, w: 4, h: 16, kind: 'in', floor: 1 },
  { id: 'dormA', label: 'East dorm', x: 72, y: 8, w: 18, h: 16, kind: 'in', floor: 1 },
];
const UP_X = 50;
// Doors: [a, b, x, y]. The stairs ↔ landing "door" is the staircase.
const DOORS = [
  ['kitchen', 'refectory', 7, 8], ['kitchen', 'stairs', 14, 7], ['stairs', 'hall', 17, 8], ['stairs', 'study', 26, 4],
  ['refectory', 'hall', 14, 16], ['hall', 'library', 26, 12], ['hall', 'yard', 20, 24],
  ['refectory', 'yard', 7, 24], ['yard', 'garden', 9, 27], ['yard', 'barn', 24, 27], ['yard', 'orchard', 38, 27], ['orchard', 'woods', 46, 32],
  ['yard', 'woods', 46, 25.5], ['stairs', 'landing', 0, 0],
  ['landing', 'stewardRoom', 64, 6.5], ['landing', 'bedroom', 76, 6.5], ['landing', 'passage', 70, 8], ['passage', 'dormB', 68, 16], ['passage', 'dormA', 72, 16],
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
const SUITE = { x: 33, y: 4, room: 'study' }, SUITE_GUEST = { x: 31.5, y: 4, room: 'study' }, BED = { x: 83, y: 4, room: 'bedroom' };
const DUTY_ROOMS = ROOMS.filter(r => r.duty).map(r => r.id);
const HIDES = ['barn', 'orchard', 'landing', 'passage', 'dormA', 'dormB'];

const api = { ROOMS, DOORS, STAIRS, STAIR_FOOT, STAIR_HEAD, UP_X, room, at, route, dist, spot, sees, BENCH, BENCHES, WALL, BENCH_SPOT, SUITE, SUITE_GUEST, BED, DUTY_ROOMS, HIDES, rooms };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
root.House = api;
})(typeof window !== 'undefined' ? window : globalThis);
