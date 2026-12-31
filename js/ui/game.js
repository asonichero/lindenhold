// Linden Hold: the game (play.html). Top-down, at Subbi's pixel scale: you see the room you're in, at most your study's depth (10 m) by 16 m;
// a bigger room scrolls as you pass its middle, a smaller one sits in black. Outdoors the grounds are one view that follows you, the house
// and the barn under their roofs. Nobody on the estate has a phone: you, the Deputy, the cook and the Night Steward each have a palm-sized
// tablet. Pings and the staff's reports arrive as pages (Subbi's pager); opening the tablet pauses the clock. Conversations run at the
// correction speed. While you're asleep, or away on a day off you skip, the clock jumps forward, and what happened is waiting on the tablet.
(function () {
'use strict';
const { Sim, Bot, House, Content: C, Engine, Avatar, Pix, Spank, Guests, Figure, Icons, Sound } = window;
const $ = id => document.getElementById(id);
// (map.html: the house and grounds to walk round, and nobody in them: no sim, no clock, no tablet)
const WALK = document.body.classList.contains('walk');
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// ── The view: 40 px a metre, 16 m by 10 m (the study's depth), drawn at 1:1 and scaled up whole ──
const MP = 40, VW = 16, VH = 10, CW = VW * MP, CH = VH * MP, WALL = 0.3;
const cv = $('view'), ctx = cv.getContext('2d');
cv.width = CW; cv.height = CH; ctx.imageSmoothingEnabled = false;
let S, A, speed = 1, held = false, keys = {}, live = null, last = performance.now(), frame = 0, zoom = 2;
let tabOpen = false, tab = 'pages', fileOf = null, pages = [], seenLog = 0, jumping = null, cam = { x: 0, y: 0 };
const WARDEN_LOOK = { skin: '#c98d68', hair: '#3a3a3e', hairStyle: 'short', eyes: '#4a3020', top: '#3a3a3e', bottoms: '#2a2a2e', shoes: '#2a201c', topStyle: 'long', bottomsStyle: 'trousers' };
const DEPUTY_LOOK = { skin: '#8d5a3c', hair: '#1a1416', hairStyle: 'short', eyes: '#3a2418', top: '#5a3a4a', bottoms: '#2a2a2e', shoes: '#2a201c', topStyle: 'long', bottomsStyle: 'trousers' };
const COOK_LOOK = { skin: '#e0b090', hair: '#6a4028', hairStyle: 'ponytail', eyes: '#3a4a2a', top: '#e8e0d0', bottoms: '#4a4a52', shoes: '#2a201c', topStyle: 'long', bottomsStyle: 'skirt' };
const NIGHT_STEWARD_LOOK = { skin: '#eec1a0', hair: '#8a8a92', hairStyle: 'bob', eyes: '#3a5a8a', top: '#4a5a3a', bottoms: '#3a3a3e', shoes: '#2a201c', topStyle: 'long', bottomsStyle: 'skirt' };

// ── Where things are ──
// Indoors: the house's rooms and the barn (a building, though it's in the grounds). Outdoors: the rest of the ground floor, one view.
const indoor = id => { const r = House.room(id); return !!r && (r.kind === 'in' || id === 'barn'); };
const OUT = House.ROOMS.filter(r => r.floor === 0 && !indoor(r.id));
const GROUNDS = { x: 0, y: 0, w: Math.max(...House.ROOMS.filter(r => r.floor === 0).map(r => r.x + r.w)), h: Math.max(...House.ROOMS.filter(r => r.floor === 0).map(r => r.y + r.h)) };
const ROOFED = House.ROOMS.filter(r => r.floor === 0 && indoor(r.id));
// The camera, in metres: a room smaller than the view sits in the middle of it; a bigger one follows you, edge to edge.
function camFor(P) {
  const box = indoor(P.room) ? (r => ({ x: r.x - WALL, y: r.y - WALL, w: r.w + 2 * WALL, h: r.h + 2 * WALL }))(House.room(P.room)) : { x: GROUNDS.x - 1, y: 8, w: GROUNDS.w + 2, h: GROUNDS.h - 7 };
  const ax = (lo, len, view, at) => len <= view ? lo + len / 2 - view / 2 : Math.max(lo, Math.min(lo + len - view, at - view / 2));
  return { x: ax(box.x, box.w, VW, P.x), y: ax(box.y, box.h, VH, P.y), box };
}
const sees = (P, e) => e && e.room && (indoor(P.room) ? e.room === P.room : !indoor(e.room) && House.room(e.room) && House.room(e.room).floor === 0);

// ── Painting, in Subbi's way: flat colour, a 1-px ink line, a light top edge and a shaded foot ──
const INK = '#2a1a1e';
function block(g, x, y, w, h, fill, o = {}) {
  x = Math.round(x); y = Math.round(y); w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  g.fillStyle = fill; g.fillRect(x, y, w, h);
  if (o.flat) return;
  g.fillStyle = o.hi || 'rgba(255,248,230,0.28)'; g.fillRect(x + 1, y + 1, w - 2, 1);
  g.fillStyle = o.lo || 'rgba(0,0,0,0.22)'; g.fillRect(x + 1, y + h - 3, w - 2, 2);
  g.strokeStyle = INK; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
}
const hash = (i, j) => { const h = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return h - Math.floor(h); };
const FLOORS = {
  boards: { base: '#9a6a46', line: '#7a5034', knot: '#866040' }, flags: { base: '#8e8a82', line: '#6a665e' }, tiles: { base: '#d8d4cc', line: '#b0aaa0' },
  grass: { base: '#5a8442', line: '#4a7036', fleck: '#6e9a52' }, gravel: { base: '#a89a82', line: '#8a7e6a', fleck: '#beb29a' }, earth: { base: '#7e6044', line: '#644a34', fleck: '#8e6e50' },
  woods: { base: '#3e5e30', line: '#344f28', fleck: '#4c6e3a' },
};
function floorOf(id) {
  const r = House.room(id) || {};
  if (r.bath || id === 'ownBath') return 'tiles';
  if (['kitchen', 'scullery', 'bootroom'].includes(id)) return 'flags';
  if (id === 'barn' || id === 'sideyard') return 'earth';
  if (id === 'yard') return 'gravel';
  if (id === 'woods') return 'woods';
  if (r.kind !== 'in') return 'grass';
  return 'boards';
}
function paintFloor(g, kind, x, y, w, h, seed) {
  const F = FLOORS[kind]; g.fillStyle = F.base; g.fillRect(x, y, w, h);
  g.fillStyle = F.line;
  if (kind === 'boards') {
    for (let yy = 0; yy < h; yy += 8) { g.fillRect(x, y + yy, w, 1); for (let xx = (hash(yy, seed) * 64) | 0; xx < w; xx += 64) g.fillRect(x + xx, y + yy, 1, 8); }
    g.fillStyle = F.knot; for (let i = 0; i < w * h / 900; i++) g.fillRect(x + ((hash(i, seed + 3) * w) | 0), y + ((hash(i, seed + 5) * h) | 0), 2, 1);
  } else if (kind === 'flags' || kind === 'tiles') {
    const s = kind === 'tiles' ? 10 : 20;
    for (let yy = 0; yy < h; yy += s) { g.fillRect(x, y + yy, w, 1); for (let xx = ((yy / s) % 2) * (s / 2); xx < w; xx += s) g.fillRect(x + xx, y + yy, 1, s); }
  } else {
    for (let i = 0; i < w * h / 60; i++) { g.fillStyle = hash(i, seed) < 0.5 ? F.line : F.fleck; g.fillRect(x + ((hash(i, seed + 1) * w) | 0), y + ((hash(i, seed + 2) * h) | 0), 1, kind === 'grass' || kind === 'woods' ? 2 : 1); }
  }
}
// Furniture, by kind: its colour, and a detail or two.
const FCOL = { bed: '#7a6a8a', locker: '#6a5040', table: '#7a5232', bench: '#6a4a30', desk: '#5e3a24', chair: '#6a4a30', armchair: '#7a4446', shelves: '#5a3e2a',
  rug: '#8a4a3e', wardrobe: '#5a4030', dresser: '#5a4030', range: '#34343a', sink: '#9aa8b4', worktop: '#8a7a64', larder: '#5a4030', basin: '#d8dee4',
  wc: '#e4e8ec', shower: '#a8c4d4', bath: '#e4e8ec', rail: '#8a8a8a', cabinet: '#4a2e22', stool: '#6a4a30', fire: '#a8503a', clock: '#5a3a2a', board: '#c8b890',
  hooks: '#8a7a6a', stand: '#6a5a4a', serving: '#6a4a30', trough: '#7a8a8a', glass: '#a8d0c4', compost: '#4a3a2a', workbench: '#7a5a3a',
  rack: '#5a4a3a', horse: '#7a5a3a', stack: '#8a6a4a', press: '#5a4030', copper: '#b06a3a', mangle: '#5a5a5e', post: '#5a4030', cupboard: '#5a4030' };
function paintThing(g, f, rid, ox, oy) {
  const x = (f.x - ox) * MP, y = (f.y - oy) * MP, w = f.w * MP, h = f.h * MP, k = f.kind;
  if (k === 'flight' || k === 'well') return;
  if (k === 'tree') {
    const cx = x, cy = y, r = w / 2;
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(cx + 4, cy + 6, r, r * 0.8, 0, 0, 7); g.fill();
    g.fillStyle = INK; g.beginPath(); g.arc(cx, cy, r + 1, 0, 7); g.fill();
    g.fillStyle = rid === 'woods' ? '#2a4a24' : '#3a6a2e'; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill();
    g.fillStyle = rid === 'woods' ? '#36592c' : '#4e8a3a'; g.beginPath(); g.arc(cx - r * 0.25, cy - r * 0.25, r * 0.6, 0, 7); g.fill();
    if (rid === 'orchard') { g.fillStyle = '#c8443a'; for (let i = 0; i < 5; i++) g.fillRect(cx + (hash(i, f.x) - 0.5) * r * 1.4, cy + (hash(i, f.y) - 0.5) * r * 1.4, 3, 3); }
    return;
  }
  if (k === 'line') { g.fillStyle = '#d8d0c0'; g.fillRect(x, y, 1, h); for (let i = 0; i < 5; i++) block(g, x - 6, y + 20 + i * h / 6, 12, 10, ['#e8e0d0', '#8aa8c8', '#d8a0a0'][i % 3], { flat: true }); return; }
  if (k === 'rug') { g.fillStyle = '#8a4a3e'; g.fillRect(x, y, w, h); g.strokeStyle = '#c89a5a'; g.strokeRect(x + 3.5, y + 3.5, w - 7, h - 7); return; }
  if (k === 'glass') { g.fillStyle = 'rgba(170,215,200,0.55)'; g.fillRect(x, y, w, h); g.strokeStyle = '#e8f0ec'; for (let xx = 0; xx < w; xx += 20) { g.beginPath(); g.moveTo(x + xx + 0.5, y); g.lineTo(x + xx + 0.5, y + h); g.stroke(); } g.strokeStyle = INK; g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1); return; }
  if (k === 'bed' && (rid === 'garden')) { block(g, x, y, w, h, '#5a4030'); g.fillStyle = '#4a3424'; g.fillRect(x + 2, y + 2, w - 4, h - 4); g.fillStyle = '#5e9a42'; for (let xx = 6; xx < w - 4; xx += 10) g.fillRect(x + xx, y + 5 + (xx % 3), 4, h - 12); return; }
  block(g, x, y, w, h, FCOL[k] || '#6a5a4a');
  if (k === 'bed') { g.fillStyle = '#efe8de'; if (w > h) { g.fillRect(x + 2, y + 2, 12, h - 4); g.fillStyle = '#8a7aa8'; g.fillRect(x + w * 0.45, y + 2, w * 0.55 - 2, h - 4); } else { g.fillRect(x + 2, y + 2, w - 4, 10); g.fillStyle = '#8a7aa8'; g.fillRect(x + 2, y + h * 0.45, w - 4, h * 0.55 - 2); } }
  else if (k === 'table' || k === 'desk' || k === 'workbench' || k === 'worktop' || k === 'serving') { g.fillStyle = 'rgba(0,0,0,0.12)'; for (let yy = 8; yy < h - 3; yy += 8) g.fillRect(x + 2, y + yy, w - 4, 1); if (k === 'desk') { block(g, x + w * 0.2, y + 4, 12, 9, '#efe8de', { flat: true }); block(g, x + w * 0.6, y + 5, 6, 6, '#3a5a8a', { flat: true }); } }
  else if (k === 'shelves' || k === 'larder' || k === 'press' || k === 'cupboard') { for (let i = 3; i < Math.max(w, h) - 3; i += 7) { g.fillStyle = ['#8a4a3e', '#3a5a8a', '#c8b890', '#4a6a3a'][(i / 7 | 0) % 4]; if (w > h) g.fillRect(x + i, y + 2, 4, h - 5); else g.fillRect(x + 2, y + i, w - 5, 4); } }
  else if (k === 'range') { g.fillStyle = '#e07040'; g.fillRect(x + 4, y + 4, 6, 4); g.fillStyle = '#5a5a60'; g.fillRect(x + w / 2, y + 3, 8, 8); }
  else if (k === 'fire') { g.fillStyle = '#e8b84a'; g.fillRect(x + w / 2 - 5, y + h / 2 - 3, 10, 6); g.fillStyle = '#e0604a'; g.fillRect(x + w / 2 - 3, y + h / 2 - 2, 6, 4); }
  else if (k === 'bath' || k === 'basin' || k === 'sink' || k === 'wc') { g.fillStyle = '#b8d8e8'; g.fillRect(x + 3, y + 3, w - 6, h - 6); }
  else if (k === 'armchair' || k === 'chair' || k === 'stool' || k === 'bench') { g.fillStyle = 'rgba(255,240,220,0.15)'; g.fillRect(x + 3, y + 3, w - 6, h - 6); }
  if (f.label && w > 40 && !['bed', 'desk', 'table'].includes(k)) { g.fillStyle = 'rgba(250,240,220,0.8)'; g.font = "8px 'Subbi Pixel', monospace"; g.fillText(f.label, x + 3, y + Math.min(h - 3, 10)); }
}
// The stairs, from above: treads up the first flight, then along the back.
function paintStairs(g, ox, oy) {
  for (const f of (House.FURNITURE.stairs || []).filter(f => f.kind === 'flight' || f.kind === 'well')) {
    const x = (f.x - ox) * MP, y = (f.y - oy) * MP, w = f.w * MP, h = f.h * MP;
    if (f.kind === 'well') { g.fillStyle = '#140c10'; g.fillRect(x, y, w, h); continue; }
    block(g, x, y, w, h, '#7a5034', { flat: true });
    g.fillStyle = '#5a3a24'; if (h > w) for (let yy = 0; yy < h; yy += 10) g.fillRect(x, y + yy, w, 2); else for (let xx = 0; xx < w; xx += 10) g.fillRect(x + xx, y, 2, h);
    g.strokeStyle = INK; g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  }
}
// A room, drawn once: its floor, walls with their doorways, the furniture; cached by room id.
const roomCache = new Map();
function roomCanvas(id) {
  if (roomCache.has(id)) return roomCache.get(id);
  const r = House.room(id), ox = r.x - WALL, oy = r.y - WALL, c = document.createElement('canvas');
  c.width = Math.round((r.w + 2 * WALL) * MP); c.height = Math.round((r.h + 2 * WALL) * MP);
  const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
  const wallC = r.stone || id === 'barn' ? '#6e6a62' : '#5a3e34';
  g.fillStyle = wallC; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = 'rgba(255,240,220,0.18)'; g.fillRect(0, 0, c.width, 2);
  paintFloor(g, floorOf(id), WALL * MP, WALL * MP, r.w * MP, r.h * MP, id.length * 7);
  // (the skirting: a dark line where the floor meets the wall, and the wall's top edge)
  g.strokeStyle = INK; g.strokeRect(WALL * MP - 0.5, WALL * MP - 0.5, r.w * MP + 1, r.h * MP + 1); g.strokeRect(0.5, 0.5, c.width - 1, c.height - 1);
  // (doorways: a gap in the wall, the floor of the room beyond)
  for (const d of House.DOORS) {
    if (d[0] !== id && d[1] !== id) continue;
    if ((d[0] === 'stairs' && d[1] === 'landing')) continue;
    const [, , dx, dy, dw = 1.2] = d, other = d[0] === id ? d[1] : d[0], fk = floorOf(indoor(other) ? other : other);
    const onH = Math.abs(dy - r.y) < 0.4 || Math.abs(dy - (r.y + r.h)) < 0.4;
    const x0 = onH ? (dx - dw / 2 - ox) * MP : (Math.abs(dx - r.x) < 0.4 ? 0 : (r.w + WALL) * MP), y0 = onH ? (Math.abs(dy - r.y) < 0.4 ? 0 : (r.h + WALL) * MP) : (dy - dw / 2 - oy) * MP;
    const w0 = onH ? dw * MP : WALL * MP, h0 = onH ? WALL * MP : dw * MP;
    g.fillStyle = FLOORS[fk].base; g.fillRect(x0, y0, w0, h0); g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(x0, y0, w0, h0);
    g.fillStyle = INK; if (onH) { g.fillRect(x0 - 1, y0, 1, h0); g.fillRect(x0 + w0, y0, 1, h0); } else { g.fillRect(x0, y0 - 1, w0, 1); g.fillRect(x0, y0 + h0, w0, 1); }
  }
  if (id === 'stairs') paintStairs(g, ox, oy);
  for (const f of House.FURNITURE[id] || []) paintThing(g, f, id, ox, oy);
  if (id === 'stairs') for (const b of House.BENCHES) block(g, (b.x - ox) * MP, (b.y - oy) * MP, b.w * MP, b.h * MP, '#8a5a3a');
  if (id === 'sideyard' || id === 'scullery') {}
  const out = { c, ox, oy };
  roomCache.set(id, out); return out;
}
// The grounds, drawn once: grass, gravel and earth; the walls and fences; the trees; and over the house and the barn, their roofs.
let groundsC = null;
function groundsCanvas() {
  if (groundsC) return groundsC;
  const ox = GROUNDS.x - 1, oy = 0, c = document.createElement('canvas');
  c.width = (GROUNDS.w + 2) * MP; c.height = (GROUNDS.h + 1) * MP;
  const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
  paintFloor(g, 'woods', 0, 0, c.width, c.height, 99);
  for (const r of OUT) paintFloor(g, floorOf(r.id), (r.x - ox) * MP, (r.y - oy) * MP, r.w * MP, r.h * MP, r.id.length * 13);
  for (const r of OUT) for (const f of House.FURNITURE[r.id] || []) if (f.kind !== 'tree') paintThing(g, f, r.id, ox, oy);
  // (the trees last, their crowns over the rest)
  for (const r of OUT) for (const f of House.FURNITURE[r.id] || []) if (f.kind === 'tree') paintThing(g, f, r.id, ox, oy);
  // (the boundaries: stone walls, the picket fence, the high wooden fence)
  for (const b of House.BOUNDS) {
    const x1 = (b.x1 - ox) * MP, y1 = (b.y1 - oy) * MP, x2 = (b.x2 - ox) * MP, y2 = (b.y2 - oy) * MP, t = b.kind === 'stone' ? 10 : b.kind === 'fence' ? 6 : 3;
    const x = Math.min(x1, x2) - t / 2, y = Math.min(y1, y2) - t / 2, w = Math.abs(x2 - x1) + t, h = Math.abs(y2 - y1) + t;
    if (b.kind === 'picket') { g.fillStyle = '#e8e0d0'; for (let xx = x; xx < x + w; xx += 6) g.fillRect(xx, y - 2, 3, h + 4); g.fillRect(x, y + 1, w, 2); continue; }
    block(g, x, y, w, h, b.kind === 'stone' ? '#8a847a' : '#6a4a30');
  }
  // (the gates: the garden's in the picket fence, the iron gate in the west wall)
  const ig = House.IRON_GATE; block(g, (0 - ox) * MP - 5, (ig.y - oy) * MP - 18, 10, 36, '#2a2a2e');
  // (the house's roof, slate, with its ridge; the scullery's lower, lean-to roof; the barn's, stone tiles)
  const roof = (r, col, line, ridgeAlong) => {
    const x = (r.x - ox) * MP - 6, y = (r.y - oy) * MP - 6, w = r.w * MP + 12, h = r.h * MP + 12;
    g.fillStyle = col; g.fillRect(x, y, w, h); g.fillStyle = line;
    for (let yy = 0; yy < h; yy += 9) { g.fillRect(x, y + yy, w, 1); for (let xx = (yy / 9 % 2) * 7; xx < w; xx += 14) g.fillRect(x + xx, y + yy, 1, 9); }
    g.strokeStyle = INK; g.lineWidth = 2; g.strokeRect(x + 1, y + 1, w - 2, h - 2); g.lineWidth = 1;
    if (ridgeAlong) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x, y + h / 2, w, h / 2); g.fillStyle = INK; g.fillRect(x, y + h / 2 - 1, w, 3); }
  };
  const house = ROOFED.filter(r => r.id !== 'barn' && r.id !== 'scullery');
  const hb = { x: Math.min(...house.map(r => r.x)), y: Math.min(...house.map(r => r.y)) };
  hb.w = Math.max(...house.map(r => r.x + r.w)) - hb.x; hb.h = Math.max(...house.map(r => r.y + r.h)) - hb.y;
  roof(House.room('scullery'), '#6a5e5a', '#4e4442', false);
  roof(hb, '#4e5260', '#3a3e4a', true);
  // (chimneys)
  for (const cx of [hb.x + 4, hb.x + hb.w - 6]) block(g, (cx - ox) * MP, (hb.y + hb.h / 2 - 1.2 - oy) * MP, 26, 30, '#8a5a46');
  roof(House.room('barn'), '#8a7a66', '#6e6050', true);
  groundsC = { c, ox, oy }; return groundsC;
}

// ── Figures: Subbi's room sprites, at 1:1 ──
const sprites = new Map();
function sprite(look, body, pose, facing, f, arms) {
  const k = JSON.stringify([look, body, pose, facing, f, arms]);
  if (!sprites.has(k)) { const s = Avatar.draw(look, { body, pose, facing, frame: f, arms }); sprites.set(k, { c: Pix.toCanvas(s.data, s.w, s.h), ax: s.ax, ay: s.ay }); if (sprites.size > 600) sprites.delete(sprites.keys().next().value); }
  return sprites.get(k);
}
const SX = 1;      // (Subbi's room sprites at their own size, pixel for pixel: about 1.6 m tall at 40 px a metre, the room drawn to match)
function figure(look, body, x, y, o = {}) {
  const px = Math.round((x - cam.x) * MP), py = Math.round((y - cam.y) * MP);
  if (o.pose === 'lie' || o.pose === 'over') {
    const sp = sprite(look, body, 'stand', 'front', 0), w = sp.c.width * SX, h = sp.c.height * SX;
    ctx.save(); ctx.translate(px, py); ctx.rotate(o.pose === 'lie' ? -Math.PI / 2 : Math.PI / 2.4); ctx.drawImage(sp.c, -w / 2, -h / 2, w, h); ctx.restore();
    return { px, py, top: py - w / 2 };
  }
  const sp = sprite(look, body, o.pose || 'stand', o.facing || 'front', o.frame || 0, o.arms), w = sp.c.width * SX, h = sp.c.height * SX;
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(px, py, 12, 4, 0, 0, 7); ctx.fill();
  ctx.save(); if (o.flip) { ctx.translate(px, 0); ctx.scale(-1, 1); ctx.translate(-px, 0); }
  ctx.drawImage(sp.c, Math.round(px - sp.ax * SX), Math.round(py - sp.ay * SX), Math.round(w), Math.round(h)); ctx.restore();
  return { px, py, top: py - sp.ay * SX };
}
function label(text, x, y, col = '#fbf3e4', bg = 'rgba(36,24,32,0.7)') {
  ctx.font = "8px 'Subbi Pixel', monospace"; const w = Math.ceil(ctx.measureText(text).width) + 4;
  ctx.fillStyle = bg; ctx.fillRect(Math.round(x - w / 2), Math.round(y - 7), w, 9); ctx.fillStyle = col; ctx.fillText(text, Math.round(x - w / 2 + 2), Math.round(y));
}
const MOOD = { calm: '#8ab8d8', restless: '#d8c87a', mischievous: '#e8963a', defiant: '#e0505a', contrite: '#b89ae0' };
const WAITC = { green: '#6aa05a', amber: '#e8b84a', red: '#c8443a' };
function drawGuest(v, g) {
  const moving = g.path.length > 0, f = moving ? Math.floor(frame / 8) % 4 : 0, dx = moving ? g.path[0].x - g.x : 0, B = S.player.busy;
  // (in the conversation, and while you decide, they stand at your desk: across it comes later)
  const pz = B && B.id === g.id && B.kind && !moving ? { pose: 'stand', facing: 'back' } : v.pose || { pose: 'stand' };
  const { px, py, top } = figure(g.look, g.body, g.x, g.y, { pose: pz.pose, frame: f, arms: pz.arms, facing: moving ? (g.path[0].y < g.y ? 'back' : 'front') : pz.facing || 'front', flip: dx < -0.01 });
  if (v.wait) {
    const fr = Math.min(1, v.wait.mins / v.wait.of), y = top - 7;
    ctx.lineWidth = 2; ctx.strokeStyle = INK; ctx.beginPath(); ctx.arc(px, y, 5, 0, 7); ctx.stroke();
    ctx.strokeStyle = WAITC[v.wait.band]; ctx.beginPath(); ctx.arc(px, y, 5, -Math.PI / 2, -Math.PI / 2 + fr * Math.PI * 2); ctx.stroke(); ctx.lineWidth = 1;
  } else {
    const mood = v.markers.find(m => MOOD[m]);
    if (mood) { ctx.fillStyle = INK; ctx.fillRect(px - 3, top - 9, 6, 6); ctx.fillStyle = MOOD[mood]; ctx.fillRect(px - 2, top - 8, 4, 4); }
    const tags = [];
    if (v.breach) tags.push(C.BREACHES[v.breach].label);
    if (v.report) tags.push(v.report.left > 0 ? Math.ceil(v.report.left) + 'm' : 'late!');
    else if (v.markers.includes('owed')) tags.push('!');
    if (tags.length) label(tags.join(' · '), px, top - 12, v.report && v.report.left <= 0 ? '#fff' : INK, v.report && v.report.left <= 0 ? '#c8443a' : '#fbf3e4');
  }
  label(g.name, px, py + 10, '#fbf3e4', 'rgba(36,24,32,0.55)');
}
function drawStaff(look, body, e, name, col, pose) {
  const mv = e.path && e.path.length > 0;
  const { px, py } = figure(look, body, e.x, e.y, { pose: mv ? 'walk' : pose || 'stand', frame: mv ? Math.floor(frame / 6) % 4 : 0, facing: mv && e.path[0].y < e.y ? 'back' : 'front', flip: mv && e.path[0].x < e.x });
  label(name, px, py + 10, col, 'rgba(36,24,32,0.7)');
}

// ── A frame ──
function draw() {
  const P = S.player, v = WALK ? { guests: [], player: { pose: { pose: 'stand' } } } : Sim.view(S), vs = Object.fromEntries(v.guests.map(x => [x.id, x]));
  const c = camFor(P); cam = c;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, CW, CH);
  const inside = indoor(P.room);
  if (inside) { const R = roomCanvas(P.room); ctx.drawImage(R.c, Math.round((R.ox - cam.x) * MP), Math.round((R.oy - cam.y) * MP)); }
  else { const G = groundsCanvas(); ctx.drawImage(G.c, Math.round((G.ox - cam.x) * MP), Math.round((G.oy - cam.y) * MP)); }
  // Who's here, back to front.
  const people = [];
  for (const g of S.guests) if (g.present && vs[g.id] && sees(P, g)) people.push({ y: g.y, f: () => drawGuest(vs[g.id], g) });
  const K = S.cook; if (!K.away && sees(P, K)) people.push({ y: K.y, f: () => drawStaff(COOK_LOOK, 'f', K, K.who === 'relief' ? 'Relief cook' : 'Cook', '#e8d8a0') });
  const St = S.steward; if (sees(P, St)) people.push({ y: St.y, f: () => drawStaff(NIGHT_STEWARD_LOOK, 'f', St, St.on ? 'Night Steward' + (St.asleep ? ' (asleep)' : '') : 'Night Steward (off)', '#9ab0e8', St.asleep ? 'lie' : null) });
  if (S.deputy.on && sees(P, S.deputy)) people.push({ y: S.deputy.y, f: () => drawStaff(DEPUTY_LOOK, 'm', S.deputy, 'Deputy', '#d8a0c0', S.deputy.room === 'study' && !S.deputy.path.length ? 'sit' : null) });
  if (P.who === 'warden') people.push({ y: P.y, f: () => {
    const mv = P.path.length > 0, pp = v.player.pose;
    const { px, py } = figure(WARDEN_LOOK, 'm', P.x, P.y, { pose: mv ? 'walk' : pp.pose === 'lie' || pp.pose === 'sit' ? pp.pose : 'stand', frame: mv ? Math.floor(frame / 6) % 4 : 0, facing: mv && P.path[0].y < P.y ? 'back' : 'front', flip: mv && P.path[0].x < P.x });
    ctx.strokeStyle = '#e8b84a'; ctx.beginPath(); ctx.ellipse(px, py, 14, 5, 0, 0, 7); ctx.stroke();
  } });
  people.sort((a, b) => a.y - b.y).forEach(p => p.f());
  // (the doorways' signs: where each goes)
  for (const d of doorsOf(P.room)) { const x = (d.x - cam.x) * MP, y = (d.y - cam.y) * MP; if (x > -20 && x < CW + 20 && y > -10 && y < CH + 10) label('› ' + d.label, Math.max(30, Math.min(CW - 30, x)), Math.max(10, Math.min(CH - 4, y + 3)), '#3a2228', '#f2e2c4'); }
  // Night: lamplight indoors, dark outdoors.
  const tod = S.t % 86400, dark = tod >= 21 * 3600 || tod < 6.5 * 3600;
  if (dark) { ctx.fillStyle = inside ? 'rgba(20,16,40,0.28)' : 'rgba(10,12,36,0.55)'; ctx.fillRect(0, 0, CW, CH); }
}
// The doorways out of a room: as many as lead somewhere, the stairs by their foot or head.
function doorsOf(id) {
  if (!indoor(id)) return House.DOORS.filter(d => !indoor(d[0]) !== !indoor(d[1])).map(d => { const inn = indoor(d[0]) ? d[0] : d[1]; return { x: d[2], y: d[3], to: inn, label: House.room(inn).label }; }).filter(d => !(House.DOORS.find(x => (x[0] === d.to || x[1] === d.to) && x[5] && x[5].gate)));
  const out = [];
  for (const d of House.DOORS) {
    if (d[0] !== id && d[1] !== id) continue;
    const to = d[0] === id ? d[1] : d[0];
    if (d[5] && d[5].gate) continue;
    if (d[0] === 'stairs' && d[1] === 'landing') { const p = id === 'stairs' ? House.STAIR_FOOT : House.STAIR_HEAD; out.push({ x: p.x, y: p.y, to, label: id === 'stairs' ? 'Upstairs' : 'Downstairs' }); continue; }
    out.push({ x: d[2], y: d[3], to, label: indoor(to) ? House.room(to).label : 'Outside' });
  }
  return out;
}
function through(d) {
  const r = House.room(d.to); if (!r) return;
  let pt;
  if (d.label === 'Upstairs') pt = { x: House.STAIR_HEAD.x, y: House.STAIR_HEAD.y + 1, room: 'landing' };
  else if (d.label === 'Downstairs') pt = { x: House.STAIR_FOOT.x, y: House.STAIR_FOOT.y - 0.5, room: 'stairs' };
  else { const cx = Math.max(r.x + 0.6, Math.min(r.x + r.w - 0.6, d.x)), cy = Math.max(r.y + 0.6, Math.min(r.y + r.h - 0.6, d.y)); const p = House.nearestOpen ? House.nearestOpen(cx, cy) : { x: cx, y: cy }; pt = { x: p.x, y: p.y, room: House.at(p.x, p.y) || d.to }; }
  A.goTo(pt);
}

// ── The HUD ──
function hud() {
  const v = Sim.view(S), P = S.player;
  $('when').textContent = v.clock;
  const doing = P.asleep ? 'asleep' : P.lunch ? 'at lunch' : P.busy ? (P.busy.kind === 'hearing' ? 'talking it over' : P.busy.kind === 'decide' ? 'deciding' : P.busy.kind === 'after' ? 'aftercare' : 'busy') : '';
  $('block').textContent = v.block + (doing ? ' · you: ' + doing : '') + (held ? ' · paused' : '') + (P.busy && !held ? ' · slowed' : '');
  $('where').textContent = indoor(P.room) ? House.room(P.room).label : 'The grounds' + (House.room(P.room) ? ' · ' + House.room(P.room).label : '');
  const n = pages.filter(p => !p.read).length; $('unread').textContent = n ? n : ''; $('pager').classList.toggle('lit', n > 0);
  talk(v);
}

// ── Pages: the bracelets and the staff's tablets, as they come ──
const PAGED = { ping: 'Bracelet', cook: 'Cook', deputy: 'Deputy', night: 'Night Steward', staff: 'Staff', decide: 'Deputy', answered: 'Deputy', rise: 'Morning' };
function pageLog() {
  const L = S.log;
  if (seenLog > L.length) seenLog = 0;
  for (; seenLog < L.length; seenLog++) {
    const l = L[seenLog]; if (!PAGED[l.kind]) continue;
    if (l.kind === 'ping' && /^Night Steward/.test(l.text)) { if (jumping) jumping.lines.push(l); continue; }
    if (l.kind === 'decide' && !/Deputy/.test(l.text)) continue;
    if (l.kind === 'answered' && !/Deputy/.test(l.text)) continue;
    if (jumping) { jumping.lines.push(l); continue; }
    pages.push({ t: l.t, from: PAGED[l.kind], text: l.text, id: l.id, read: false });
    if (Sound) Sound.play('pager');
  }
  if (pages.length > 120) pages.splice(0, pages.length - 120);
}

// ── Asleep, or away on a day you skip: the clock jumps forward, and it's all on the tablet when you're back ──
const away = () => S.player.asleep || S.player.who !== 'warden';
function startJump() {
  jumping = { from: S.t, lines: [], why: S.player.asleep ? 'night' : 'off' };
  $('jump').hidden = false; closeTablet();
}
function endJump() {
  const J = jumping; jumping = null; $('jump').hidden = true;
  const count = k => J.lines.filter(l => l.kind === k).length;
  const head = J.why === 'night' ? `Overnight, ${Sim.hhmm(J.from)}–${Sim.hhmm(S.t)}` : `While you were off, ${Sim.hhmm(J.from)}–${Sim.hhmm(S.t)}`;
  const facts = [['the Night Steward found or heard', J.lines.filter(l => l.kind === 'night' && /found|heard/.test(l.text)).length], ['bracelet pings', count('ping')],
    ['the cook caught', count('cook')], ['the Deputy caught', J.lines.filter(l => l.kind === 'deputy').length], ['the Deputy saw', J.lines.filter(l => l.kind === 'answered').length]].filter(([, n]) => n);
  const text = head + (facts.length ? ': ' + facts.map(([k, n]) => `${k} ${n}`).join('; ') + '.' : ': a quiet one.');
  pages.push({ t: S.t, from: 'Summary', text, lines: J.lines.slice(-30).map(l => `${Sim.hhmm(l.t)} ${l.text}`), read: false, summary: true });
  if (Sound) Sound.play('pager');
  openTablet('pages');
}

// ── The tablet ──
const TABS = [['pages', 'Pages'], ['bracelets', 'Bracelets'], ['bench', 'Bench'], ['today', 'Today'], ['rota', 'Rota'], ['guests', 'Guests'], ['house', 'Standing']];
function openTablet(which) { if (live) return; tabOpen = true; if (which) tab = which; $('tablet').hidden = false; renderTablet(); }
function closeTablet() { tabOpen = false; $('tablet').hidden = true; fileOf = null; for (const p of pages) if (p.seen) p.read = true; }
function renderTablet() {
  if (!tabOpen) return;
  const v = Sim.view(S);
  $('tclock').textContent = v.clock;
  $('tabs').innerHTML = TABS.map(([k, l]) => `<button class="btn${k === tab ? ' on' : ''}" data-tab="${k}">${l}${k === 'pages' && pages.some(p => !p.read) ? ' •' : ''}</button>`).join('');
  for (const b of $('tabs').children) b.onclick = () => { tab = b.dataset.tab; fileOf = null; renderTablet(); };
  const sc = $('screen'), name = id => esc((S.guests.find(g => g.id === id) || {}).name || id);
  let h = '';
  if (tab === 'pages') {
    if (!pages.length) h = '<p class="dim">No pages.</p>';
    for (const p of pages.slice().reverse()) {
      p.seen = true;
      h += `<div class="pg${p.read ? '' : ' new'}${p.summary ? ' sum' : ''}"><div><b>${esc(p.from)}</b> <span class="dim">${Sim.hhmm(p.t)}</span>${p.id ? ` <button class="btn mini" data-file="${p.id}">File</button>` : ''}</div><div>${esc(p.text)}</div>${p.lines ? `<details><summary>The log</summary>${p.lines.map(l => `<div class="dim">${esc(l)}</div>`).join('')}</details>` : ''}</div>`;
    }
  } else if (tab === 'bracelets') {
    h = '<p class="dim">Where each guest\'s bracelet puts them. A ping means somewhere the timetable doesn\'t.</p>' + v.track.map(t => `<div class="rowi"><b>${esc(t.name)}</b><span>${esc(t.where)}${t.ok ? '' : ' <em class="red">pinged</em>'}</span>${t.log ? `<button class="btn mini" data-check="${t.id}">${t.log} in the log</button>` : ''}</div>`).join('');
  } else if (tab === 'bench') {
    const inSuite = S.player.room === 'study' || S.player.room === 'stairs';
    h = `<h3>Waiting for you <span class="dim">(${v.bench} of ${House.BENCH.length})</span></h3>`;
    const q = v.queues.warden.map(id => v.guests.find(g => g.id === id)).filter(Boolean);
    h += q.length ? q.map(g => `<div class="rowi"><b>${esc(g.name)}</b>${g.wait ? `<span class="bar"><i style="width:${Math.min(100, 100 * g.wait.mins / g.wait.of)}%;background:${WAITC[g.wait.band]}"></i></span><span>${Math.round(g.wait.mins)} min</span>` : `<span>${esc(g.state)}</span>`}${g.wait ? `<button class="btn mini" data-serve="${g.id}" ${inSuite && !S.player.busy ? '' : 'disabled title="From your study"'}>See now</button>` : ''}</div>`).join('') : '<p class="dim">Nobody.</p>';
    const coming = v.guests.filter(g => g.report); if (coming.length) h += `<p>On their way: ${coming.map(g => `${esc(g.name)} (${g.report.left > 0 ? Math.ceil(g.report.left) + ' min' : 'late'})`).join(', ')}</p>`;
    h += `<h3>See me tonight <span class="dim">(${v.tonight} of ${House.BENCH.length})</span></h3><p>${v.ledger.length ? v.ledger.map(name).join(', ') : '<span class="dim">Nobody.</span>'}</p>`;
  } else if (tab === 'today') {
    const T = Sim.turnsOf(S);
    h = `<h3>${esc(v.weekday)}: ${esc(v.block)}</h3><p>In charge: <b>${v.inCharge === 'warden' ? 'you' : v.inCharge === 'deputy' ? 'the Deputy Warden' : 'the staff'}</b>. ${v.cook.who === 'relief' ? 'Relief cook' : 'Cook'}: ${esc(v.cook.on ? v.cook.doing : v.cook.away ? 'gone home' : 'off duty')}. Night Steward ${esc(v.steward.who)}: ${esc(v.steward.on ? v.steward.doing : 'off duty')}.</p>`;
    h += `<h3>Appointments</h3>` + (v.appts.length ? v.appts.map(a => `<div>${a.at} · ${esc(a.name)}</div>`).join('') : '<p class="dim">None.</p>');
    h += `<p class="dim">Slots today: ${v.slots.join(', ')} · the bench at ${Sim.hhmm(T.bench)}, the Reckoning at ${Sim.hhmm(T.reckoning)}.</p>`;
    h += `<h3>Punishments set</h3>` + (v.sanctions.length ? v.sanctions.map(x => `<div>${x.at} · ${esc(x.name)}: ${esc(x.label)}${x.state === 'on' ? ' (now)' : x.state === 'dodging' ? ' <em class="red">not there</em>' : ''}</div>`).join('') : '<p class="dim">None.</p>');
    if (v.rota.length) h += `<p>Breakfast rota: ${v.rota.map(esc).join(', ')}</p>`;
    const plan = C.dayPlan(Sim.dowOf(S)); h += `<h3>The day</h3><div class="cols">${plan.map(b => `<div>${Sim.hhmm(b.from % 86400)} ${esc(b.label)}</div>`).join('')}</div>`;
  } else if (tab === 'rota') {
    const by = {}; for (const g of v.guests) (by[g.team || '—'] = by[g.team || '—'] || []).push(g);
    h = '<p class="dim">The week\'s duty teams, about four and a half hours a day.</p>' + Object.entries(by).map(([t, gs]) => `<div class="rowi"><b>${esc(t)}</b><span>${gs.map(g => esc(g.name) + (g.duty && House.room(g.duty) ? ` (${esc(House.room(g.duty).label)})` : '')).join(', ')}</span></div>`).join('');
  } else if (tab === 'guests') {
    if (fileOf) h = guestFile(fileOf);
    else h = v.guests.map(g => `<div class="rowi"><button class="btn mini" data-file="${g.id}">${esc(g.name)}</button><span>${esc(House.room(g.room) ? House.room(g.room).label : g.room)}${g.owed.length ? ` · <em class="red">owes ${g.owed.length}</em>` : ''}</span></div>`).join('');
  } else if (tab === 'house') {
    const d = v.today, avg = S.standing.length ? Math.round(S.standing.slice(-7).reduce((a, x) => a + x, 0) / Math.min(7, S.standing.length)) : null;
    h = `<h3>The house's standing: ${avg == null ? '—' : avg}</h3><p class="dim">The last seven days. It rises as the guests' habits settle and the breaches thin out.</p>` +
      [['Breaches', d.breaches.minor + d.breaches.moderate + d.breaches.serious], ['Caught', d.caught], ['Owned up', d.confessions], ['Passing smacks', d.smacks], ['Fair / too light / too hard', `${d.fair} / ${d.under} / ${d.over}`], ['Punishments set / done / dodged', `${d.sanctions} / ${d.sanctionsDone} / ${d.dodged}`], ['Aftercare given', d.aftercare], ['Undisciplined', d.undisciplined]].map(([k, x]) => `<div class="rowi"><span>${k}</span><b>${x}</b></div>`).join('');
  }
  sc.innerHTML = h;
  for (const b of sc.querySelectorAll('[data-file]')) b.onclick = () => { tab = 'guests'; fileOf = b.dataset.file; renderTablet(); };
  for (const b of sc.querySelectorAll('[data-check]')) b.onclick = () => { A.check(b.dataset.check); renderTablet(); };
  for (const b of sc.querySelectorAll('[data-serve]')) b.onclick = () => { closeTablet(); correct(b.dataset.serve, 'serve'); };
  for (const b of sc.querySelectorAll('[data-appt]')) b.onclick = () => { A.appoint(fileOf, +b.dataset.appt); renderTablet(); };
  for (const b of sc.querySelectorAll('[data-tonight]')) b.onclick = () => { A.writeUp(fileOf); renderTablet(); };
  for (const b of sc.querySelectorAll('[data-sanction]')) b.onclick = () => { A.sanction(fileOf, b.dataset.sanction); renderTablet(); };
  for (const b of sc.querySelectorAll('[data-back]')) b.onclick = () => { fileOf = null; renderTablet(); };
}
// A guest's file: their Accord, what they owe, the bracelet, and what you can set from here (appointments, tonight, a punishment).
function guestFile(id) {
  const g = S.guests.find(x => x.id === id && x.present); if (!g) return '<p class="dim">Moved on.</p><button class="btn mini" data-back>‹ Back</button>';
  const owed = g.owed.length > 0, free = owed && g.state === 'routine' && !g.sanction, tod = S.t % 86400, word = x => x >= 0.8 ? 'settled' : x >= 0.55 ? 'coming on' : x >= 0.3 ? 'shaky' : 'poor';
  let h = `<button class="btn mini" data-back>‹ Back</button><h3>${esc(g.name)} ${esc(g.surname)}, ${g.age}</h3>`;
  h += `<p>${esc(C.STREAMS[g.stream].label)} · ${esc(C.TRAITS[g.trait].label)} · team: ${esc(g.team ? C.TEAMS[g.team].label : '—')}</p>`;
  h += `<p><b>Owes:</b> ${owed ? g.owed.map(o => `${esc(C.BREACHES[o.key].label)} (${Engine.BANDS[o.band].label}, ${esc(o.how)})`).join('; ') : 'nothing'}</p>`;
  h += `<p><b>Habits:</b> ${Object.entries(g.habits).map(([k, x]) => `${esc(k)} ${word(x)}`).join(', ')}</p>`;
  h += `<p><b>Accord:</b> ${g.accord.witnessed ? 'may be witnessed' : 'private only'}; ${g.accord.held ? 'may be held after' : 'not held'}; ${g.accord.implements.map(esc).join(', ')}; ${g.accord.bare ? 'bare' : 'not bare'}. Their word: <b>${esc(g.accord.word)}</b>.</p>`;
  const un = g.log.filter(b => !b.seen).length; if (un) h += `<p><button class="btn mini" data-check="${g.id}">Check the bracelet log (${un})</button></p>`;
  if (free) {
    h += `<h3>See me at…</h3><div class="row">${Sim.slotsFor(S).filter(t => t > tod + 300).map(t => `<button class="btn mini" data-appt="${t}">${Sim.hhmm(t)}</button>`).join('')}<button class="btn mini" data-tonight ${S.ledger.includes(g.id) ? 'disabled' : ''}>Tonight</button></div>`;
    h += `<h3>Or set…</h3><div class="row">${Object.entries(C.SANCTIONS).filter(([, x]) => x.when !== 'now').map(([k, x]) => `<button class="btn mini" data-sanction="${k}" title="${esc(x.blurb)}" ${k === 'early' && tod >= 20.5 * 3600 ? 'disabled' : ''}>${esc(x.label)}</button>`).join('')}</div>`;
  } else if (owed) h += `<p class="dim">${g.state === 'waiting' ? 'On the bench.' : g.sanction ? 'Already set something.' : 'Busy: ' + esc(g.state) + '.'}</p>`;
  return h;
}

// ── Talking: the hearing, your decision, aftercare (the clock runs at the correction speed meanwhile) ──
let talkKey = '';
function portrait(g, expr) {
  const look = Engine.Sub.create({ name: g.name, age: g.age, look: g.look }).look, p = Figure.portrait(look, { body: g.body, expr });
  const c = Pix.toCanvas(p.data, p.w, p.h); c.className = 'face'; return c;
}
function talk(v) {
  const T = $('convo'), P = S.player, g = P.busy && S.guests.find(x => x.id === P.busy.id);
  const kind = live ? null : v.hearing ? 'hearing' : v.decide ? 'decide' : v.after ? 'after' : null;
  const key = kind && g ? kind + ':' + g.id : '';
  if (!key) { T.hidden = true; talkKey = ''; return; }
  if (key === talkKey) return;
  talkKey = key; T.hidden = false; T.innerHTML = '';
  T.appendChild(portrait(g, kind === 'after' ? 'soft' : g.stats.defiance > 0.5 ? 'neutral' : 'shy'));
  const box = document.createElement('div'); box.className = 'words'; T.appendChild(box);
  if (kind === 'hearing') {
    box.innerHTML = `<b>${esc(g.name)}</b>, across your desk. <p>You go over it: ${g.owed.map(o => esc(C.BREACHES[o.key].label.toLowerCase())).join('; ')}. What happened, and what it should cost.</p><p class="dim">Talking it over…</p>`;
  } else if (kind === 'decide') {
    const d = v.decide, opts = [['spank', 'A spanking']].concat(['word', 'corner', 'lines', 'chore', 'early'].map(k => [k, C.SANCTIONS[k].label]));
    box.innerHTML = `<b>${esc(d.name)}</b> <p>${d.owed.map(o => `${esc(o.label)} (${Engine.BANDS[o.band].label})`).join('; ')}. It needs <b>${Engine.BANDS[d.band].label}</b>; the house's usual would be ${d.usual === 'spank' ? 'a spanking' : esc(C.SANCTIONS[d.usual].label.toLowerCase())}.</p><div class="row">${opts.map(([k, l]) => `<button class="btn${k === 'spank' ? ' go' : ''}" data-k="${k}" title="${k === 'spank' ? '' : esc(C.SANCTIONS[k].blurb)}">${esc(l)}</button>`).join('')}</div>`;
    for (const b of box.querySelectorAll('button')) b.onclick = () => {
      if (b.dataset.k === 'spank') S.player.busy.live = !!Spank;
      A.decide(d.id, b.dataset.k); talkKey = '';
      if (S.player.busy && !S.player.busy.kind && S.player.busy.until == null) scene(g);
    };
  } else if (kind === 'after') {
    box.innerHTML = `<b>Afterwards, with ${esc(g.name)}</b><div class="row">` + Object.entries(C.AFTER).map(([k, a]) => { const ok = !a.accord || g.accord[a.accord]; return `<label class="chk" title="${ok ? a.mins + ' min' : 'Not in their Accord'}"><input type="checkbox" value="${k}" ${ok ? '' : 'disabled'} ${k === 'corner' || k === 'kind' ? 'checked' : ''}> ${esc(a.label)}</label>`; }).join('') + '</div><button class="btn good" type="button">Done</button>';
    box.querySelector('button').onclick = () => { A.after(g.id, [...box.querySelectorAll('input:checked')].map(i => i.value)); talkKey = ''; };
  }
}

// ── Corrections: Subbi's scene, full screen, in this room and where you've put them ──
const SEAT = label => /bench/i.test(label || '') ? 'bench' : /bed/i.test(label || '') ? 'bed' : 'chair';
function correct(id, how) {
  const g = S.guests.find(x => x.id === id); if (!g) return;
  const ok = how === 'here' ? A.here(id, { live: !!Spank }) : A.serve(id, { live: !!Spank });
  if (!ok || !Spank || !S.player.busy || S.player.busy.kind) return;   // (an appointment starts with a conversation; the scene comes after)
  scene(g);
}
function scene(g) {
  const id = g.id; live = id; $('convo').hidden = true; $('radial').hidden = true;
  const c = S.player.busy.c, st = Sim.view(S).player.station, room = (st && st.room) || S.player.room;
  const setting = { floor: { boards: 'boards', flags: 'flags', tiles: 'flags', grass: 'grass', gravel: 'earth', earth: 'earth', woods: 'grass' }[floorOf(room)], seat: SEAT(st && st.otk), over: st && st.over ? (/desk/i.test(st.over) ? 'desk' : 'table') : null };
  Spank.open({ look: Engine.Sub.create({ name: g.name, age: g.age, look: g.look }).look, body: g.body, profile: g.profile, rel: Guests.rel(g), marks: {},
    rng: Engine.Rng.create((S.t * 31 + 7) >>> 0), name: g.name, word: 'Red', scale: 1, hideMarks: false, still: false, setting,
    clothes: { top: 'down', bottoms: g.accord.bare ? 'down' : 'up', under: g.accord.bare ? 'down' : 'up' },
    voice: { react: () => null, you: () => null }, say: () => null, strokes: [4, 30, 12],
    aim: Object.assign({}, Engine.BANDS[c.band]), overLabel: st && st.over || undefined, otkOnly: !!(st && !st.over) }).then(res => {
    live = null;
    if (S.player.busy && S.player.busy.id === id) A.finish(id, { peak: res && res.peak || 0, word: res && res.outcome === 'word' });
  });
}

// ── A guest, clicked: what you can do ──
function guestAt(mx, my) {
  let best = null, bd = 0.9;
  for (const g of S.guests) if (g.present && sees(S.player, g)) { const d = Math.hypot(g.x - mx, g.y - 0.5 - my); if (d < bd) { bd = d; best = g; } }
  return best;
}
function radial(g, px, py, menu) {
  const R = $('radial'); R.innerHTML = ''; R.hidden = false; R.style.left = px + 'px'; R.style.top = py + 'px';
  const P = S.player, near = Math.hypot(g.x - P.x, g.y - P.y), owed = g.owed.length > 0, busy = !!P.busy, free = owed && g.state === 'routine' && !g.sanction;
  const tod = S.t % 86400, sub = m => () => radial(g, px, py, m);
  let items;
  if (menu === 'when') items = Sim.slotsFor(S).filter(t => t > tod + 300).map(t => [Sim.hhmm(t), free, () => A.appoint(g.id, t), 'Two to a slot']).concat([['Tonight', free && !S.ledger.includes(g.id), () => A.writeUp(g.id), 'Six at the Reckoning, at most']]);
  else if (menu === 'punish') items = Object.entries(C.SANCTIONS).map(([k, x]) => [x.label, free && (x.when !== 'now' || (!busy && near <= 6)) && !(k === 'early' && tod >= 20.5 * 3600), () => A.sanction(g.id, k), x.blurb]);
  else items = [
    ['Passing smack', !busy && near <= 2.5, () => A.smack(g.id), 'Walk up to them first'],
    ['Correct here', !busy && owed && g.state !== 'waiting', () => correct(g.id, 'here'), 'Nothing to answer for'],
    ['Go and wait', !busy && free && Sim.benchCount(S) < House.BENCH.length, () => A.report(g.id), 'Nothing to answer for, or the bench is full'],
    ['See me at…', free, sub('when'), 'Nothing to answer for', true],
    ['Punish…', free, sub('punish'), 'Nothing to answer for', true],
    ['Praise', !busy && near <= 4 && !g.breach, () => A.praise(g.id)],
    ['Their file', true, () => { openTablet('guests'); fileOf = g.id; renderTablet(); }],
  ];
  if (menu) items.push(['‹ Back', true, sub(null), '', true]);
  const who = document.createElement('div'); who.className = 'who panel'; who.textContent = g.name; R.appendChild(who);
  items.forEach(([lab, ok, fn, why, keep], i) => {
    const a = -Math.PI / 2 + i * 2 * Math.PI / items.length, b = document.createElement('button');
    b.className = 'btn'; b.textContent = lab; b.disabled = !ok; if (why && !ok) b.title = why;
    b.style.left = Math.cos(a) * 110 + 'px'; b.style.top = Math.sin(a) * 72 + 'px';
    b.onclick = e => { e.stopPropagation(); fn(); if (!keep) R.hidden = true; };
    R.appendChild(b);
  });
}
const toWorld = e => { const b = cv.getBoundingClientRect(); return { mx: cam.x + (e.clientX - b.left) / b.width * VW, my: cam.y + (e.clientY - b.top) / b.height * VH, sx: e.clientX - b.left, sy: e.clientY - b.top }; };
cv.addEventListener('click', e => {
  if (!S || S.player.who !== 'warden' || live || jumping) return;
  const R = $('radial'); if (!R.hidden) { R.hidden = true; return; }
  const { mx, my, sx, sy } = toWorld(e);
  const g = guestAt(mx, my); if (g) { radial(g, sx, sy); return; }
  const d = doorsOf(S.player.room).find(d => Math.hypot(d.x - mx, d.y - my) < 0.9); if (d && !S.player.busy) { through(d); return; }
  const room = House.at(mx, my); if (room && !S.player.busy && (room === S.player.room || !indoor(S.player.room) && !indoor(room))) A.goTo({ x: mx, y: my, room });
});
addEventListener('keydown', e => {
  if (live || !S) return;
  const k = e.key.toLowerCase();
  if (WALK) { keys[k] = true; return; }
  if (k === 't' || k === 'escape' && tabOpen) { tabOpen ? closeTablet() : openTablet(); e.preventDefault(); return; }
  if (k === 'p') { openTablet('pages'); return; }
  if (tabOpen) return;
  if (k === ' ') { held = !held; e.preventDefault(); return; }
  keys[k] = true;
});
addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
// WASD: walk straight; only through doorways.
function steer(dt) {
  const P = S.player; if (P.busy || P.who !== 'warden' || P.asleep) return;
  let dx = (keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0), dy = (keys.s || keys.arrowdown ? 1 : 0) - (keys.w || keys.arrowup ? 1 : 0);
  if (!dx && !dy) return;
  P.path = []; const k = 3.2 / Sim.R * dt / Math.hypot(dx, dy), nx = P.x + dx * k, ny = P.y + dy * k, to = House.at(nx, ny);
  if (!to || !House.isOpen(nx, ny)) return;
  if (to !== P.room) { const door = House.DOORS.find(([a, b2, x, y, w = 1.2]) => ((a === P.room && b2 === to) || (b2 === P.room && a === to)) && Math.hypot(x - nx, y - ny) < Math.max(1.6, w / 2 + 0.4)); if (!door) return; }
  P.x = nx; P.y = ny; P.room = to;
}

// ── The loop ──
const deputyBot = Bot.make('balanced');
const ctl = (S2, A2) => S2.player.who === 'deputy' ? deputyBot(S2, A2) : undefined;
function tick(now) {
  const real = Math.min(0.25, (now - last) / 1000); last = now; frame++;
  if (S && WALK) {
    steer(real * Sim.R); walkAlong(real); draw();
    if (frame % 6 === 0) $('where').textContent = indoor(S.player.room) ? House.room(S.player.room).label : 'The grounds · ' + House.room(S.player.room).label;
  } else if (S) {
    if (!jumping && away() && !live) startJump();
    if (jumping) {
      // (nine game minutes a frame: a night in about a second)
      for (let i = 0; i < 54 && away(); i++) Sim.step(S, 10, ctl);
      pageLog(); $('jumpClock').textContent = Sim.view(S).clock;
      if (!away()) endJump();
    } else if (!tabOpen && !held) {
      let game = real * (S.player.busy ? C.CLOCK.scene : Sim.R) * speed;
      while (game > 0) { const dt = Math.min(10, game); steer(dt); Sim.step(S, dt, ctl); game -= dt; }
      pageLog();
    }
    draw();
    if (frame % 6 === 0) { hud(); if (tabOpen && frame % 30 === 0) renderTablet(); }
  }
  requestAnimationFrame(tick);
}
function fit() {
  const st = $('stage'), w = innerWidth - 16, h = innerHeight - 70;
  zoom = Math.max(1, Math.min(Math.floor(w / CW * 2) / 2, Math.floor(h / CH * 2) / 2));
  cv.style.width = CW * zoom + 'px'; cv.style.height = CH * zoom + 'px'; st.style.width = CW * zoom + 'px';
}
addEventListener('resize', fit);
if (WALK) {
  S = { t: 12 * 3600, player: Object.assign({ who: 'warden', path: [] }, House.SUITE, { pose: 'stand' }), guests: [], cook: { away: true }, steward: {}, deputy: { on: false } };
  A = { goTo(pt) { S.player.path = House.route(S.player, pt) || []; return true; } };
  fit(); addEventListener('keydown', e => { if (e.key.startsWith('Arrow')) e.preventDefault(); });
  window.__S = () => S; requestAnimationFrame(tick);
  return;
}
for (const s of [1, 2, 4]) {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'btn' + (s === 1 ? ' on' : ''); b.textContent = s + '×';
  b.onclick = () => { speed = s; held = false; for (const x of $('speeds').children) x.classList.toggle('on', x === b); };
  $('speeds').appendChild(b);
}
// Walking the map: along the route at 3.2 m a second; up or down the stairs in a step.
function walkAlong(real) {
  const P = S.player; let left = 3.2 * real;
  while (left > 0 && P.path.length) {
    const n = P.path[0], fa = House.room(P.room), fb = House.room(n.room);
    if (fa && fb && fa.floor !== fb.floor) { P.x = n.x; P.y = n.y; P.room = n.room; P.path.shift(); continue; }
    const d = Math.hypot(n.x - P.x, n.y - P.y);
    if (d <= left) { P.x = n.x; P.y = n.y; P.room = n.room || House.at(n.x, n.y) || P.room; P.path.shift(); left -= d; }
    else { P.x += (n.x - P.x) / d * left; P.y += (n.y - P.y) / d * left; const r = House.at(P.x, P.y); if (r && (r === n.room || r === P.room)) P.room = r; left = 0; }
  }
}
$('pager').querySelector('img').src = Icons.url('pager', 2);
$('pager').onclick = () => openTablet('pages');
$('tabBtn').onclick = () => tabOpen ? closeTablet() : openTablet();
$('tabClose').onclick = closeTablet;
function start(o) {
  S = Sim.create({ seed: o.seed, offMode: o.off }); A = Sim.api(S);
  Object.assign(S.player, House.SUITE); seenLog = S.log.length; pages = [];
  pages.push({ t: S.t, from: 'Linden Hold', text: 'Welcome, Warden. Your tablet takes the bracelets\' pings and the staff\'s reports. Click the floor to walk (or WASD), click a guest for what you can do, a doorway\'s sign to go through. T opens the tablet (the clock stops while it\'s open); Space pauses.', read: false });
}
const q = new URLSearchParams(location.search);
function enter() {
  $('gate').remove(); $('game').hidden = false; if (Sound && Sound.unlock) Sound.unlock();
  start({ seed: +q.get('seed') || ((Math.random() * 1e6) | 0), off: q.get('off') || ($('offSel') && $('offSel').value) || 'skip' });
  fit(); openTablet('pages');
}
$('enter').onclick = enter;
if (q.has('adult')) enter();
window.__S = () => S; window.__G = { correct, openTablet, closeTablet, pages: () => pages, scene };
requestAnimationFrame(tick);
})();
