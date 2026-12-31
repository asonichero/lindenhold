// Linden Hold: the house drawn the way Subbi draws its flat (Subbi's js/ui/room.js): a 3/4 view from the front, 3 cm a pixel across and
// upright, 5 cm a pixel into the room (depth is foreshortened, heights aren't), so its room sprites (vendor/subbi/ui/avatar.js: a man of
// about 1.77 m, 59 pixels) stand in it at their own size. The back wall stands up behind the floor, with its doors, windows and
// skirting; the side and front walls are a trim, with their doorways in it. Furniture is built from Subbi's pixel materials (Pix.mat:
// outlined and shaded in one pass), a top and a front for each piece, and drawn back to front with whoever's in the room.
// Outdoors is one picture: the grounds, the walls and fences standing up, the trees, and the house, the scullery and the barn, each
// its roof and its south face.
//
// The stairs, in the stairwell's north-west corner: a wide first flight rising north to a half-landing, a narrower second along the back
// wall and out of the picture at the top, drawn as a height field (House.stairHeight); on the landing, the same dropping into the well. What hangs on a back wall (the timetable, the coat hooks) is painted on it.
//
//   Art.room(id) → { bg, props: [{ c, x, y, at }], w, h, toPx(x, y) → [px, py], toM(px, py) → [x, y], wells? }   (cached; at: the front edge, for depth)
//   Art.grounds() → the same, for the outdoors · Art.PXM, Art.DEP, Art.WALL
(function (root) {
'use strict';
const { Pix, House } = root;
const PXM = 100 / 3, DEP = 20, WALL = 70, PAD = 3;
const X = m => Math.round(m * PXM), D = m => Math.round(m * DEP), U = m => Math.round(m * PXM);

// ── Materials, as Subbi's (z: what's over what) ──
const M = {}, mats = [];
let n = 0;
function def(name, base, o) { M[name] = ++n; mats[n] = Pix.mat(base, o); }
// walls and floors
def('wall', '#e0c8b0', { z: 1, outline: false, shade: 0 }); def('stripe', '#d4b8a0', { flat: true }); def('skirting', '#f2e6d4', { z: 2, shade: 1 });
def('panel', '#8a5a3e', { z: 1.5, outline: false, shade: 0 }); def('panelLine', '#6e4430', { flat: true }); def('dado', '#a8744e', { z: 2, shade: 1 });
def('wallBlue', '#c8d4d8', { z: 1, outline: false, shade: 0 }); def('wallGreen', '#c8d0b0', { z: 1, outline: false, shade: 0 });
def('tileW', '#eceae4', { z: 1, outline: false, shade: 0 }); def('tileLine', '#cfcac0', { flat: true });
def('stoneW', '#a8a090', { z: 1, outline: false, shade: 0 }); def('stoneLine', '#857e70', { flat: true });
def('trim', '#7a4e42', { z: 2, outline: false, shade: 0 });
def('floor', '#b8845a', { z: 0.5, outline: false, shade: 0 }); def('plank', '#9c6c48', { flat: true }); def('floorShade', '#8a5e40', { flat: true });
def('flag', '#a8a298', { z: 0.5, outline: false, shade: 0 }); def('flagLine', '#847e74', { flat: true });
def('tile', '#e6e2da', { z: 0.5, outline: false, shade: 0 }); def('tileF', '#c8c2b8', { flat: true });
def('earth', '#8e6e4e', { z: 0.5, outline: false, shade: 0 }); def('earthDot', '#745638', { flat: true }); def('earthHi', '#a08060', { flat: true });
def('grass', '#6a9a4e', { z: 0.5, outline: false, shade: 0 }); def('grassDot', '#5a8842', { flat: true }); def('grassHi', '#80b060', { flat: true });
def('gravel', '#b8ab92', { z: 0.5, outline: false, shade: 0 }); def('gravelDot', '#9a8e78', { flat: true }); def('gravelHi', '#d0c4aa', { flat: true });
def('woodsF', '#4a6e3a', { z: 0.5, outline: false, shade: 0 }); def('woodsDot', '#3e5e30', { flat: true });
def('dark', '#2a1e1c', { z: 1.2, outline: false, shade: 0 }); def('doorFrame', '#7a4e36', { z: 3 }); def('mat', '#b8955e', { z: 2, shade: 0 }); def('matLine', '#9a7646', { flat: true });
def('frame', '#f2ead8', { z: 3 }); def('glass', '#9ad0f0', { flat: true }); def('glassNight', '#3a4a6a', { flat: true }); def('curtain', '#a85a5a', { z: 4, light: true });
def('rug', '#8e4e62', { z: 1, shade: 0 }); def('rugBorder', '#d8a070', { z: 1.1, shade: 0, outline: false }); def('rugDot', '#e8c08a', { flat: true });
def('rugB', '#4e6a8e', { z: 1, shade: 0 });
// furniture
def('wood', '#9a6a44', { z: 5 }); def('woodTop', '#9a6a44', { z: 6, tone: 'l' }); def('woodD', '#6e4a30', { z: 5 }); def('woodDTop', '#6e4a30', { z: 6, tone: 'l' });
def('oak', '#b08458', { z: 5 }); def('oakTop', '#b08458', { z: 6, tone: 'l' }); def('pine', '#c8a06a', { z: 5 }); def('pineTop', '#c8a06a', { z: 6, tone: 'l' });
def('metal', '#e0c060', { flat: true }); def('iron', '#4a4a52', { z: 7 }); def('ironTop', '#4a4a52', { z: 8, tone: 'l' }); def('ring', '#6a6a72', { flat: true });
def('bedFrame', '#8a5a3a', { z: 5 }); def('sheet', '#efe8de', { z: 6 }); def('blanket', '#5a7ab0', { z: 7, light: true }); def('blanketFold', '#7a9ad0', { z: 8 });
def('blanketR', '#a8505a', { z: 7, light: true }); def('blanketG', '#5a8a5a', { z: 7, light: true }); def('pillow', '#fbf8f2', { z: 8, light: true });
def('cushion', '#86a874', { z: 7, light: true }); def('uph', '#8a4a4a', { z: 5 }); def('uphTop', '#8a4a4a', { z: 6, tone: 'l' }); def('uphC', '#a86060', { z: 7, light: true });
def('book1', '#c85a5a', { z: 6, shade: 0 }); def('book2', '#5a8ac8', { z: 6, shade: 0 }); def('book3', '#e8c85a', { z: 6, shade: 0 }); def('book4', '#5a9a5a', { z: 6, shade: 0 });
def('shelfBack', '#5a3a26', { z: 4.5, outline: false, shade: 0 });
def('porcelain', '#eef2f4', { z: 6 }); def('porcelainTop', '#eef2f4', { z: 7, tone: 'l' }); def('water', '#9ac8e0', { flat: true }); def('chrome', '#b8c0c8', { z: 8 });
def('screen', '#c8e4ec', { z: 8, shade: 0 }); def('towel', '#e8a0a0', { z: 8, light: true }); def('towel2', '#a0c0e8', { z: 8, light: true });
def('counter', '#d8d0c4', { z: 6, tone: 'l' }); def('cabinet', '#7a9a8a', { z: 5 }); def('stove', '#3a3a42', { z: 7, shade: 0 }); def('stoveTop', '#4a4a52', { z: 8, tone: 'l' });
def('fire', '#e8904a', { flat: true }); def('fire2', '#f0c850', { flat: true }); def('brick', '#a8604a', { z: 5 }); def('brickTop', '#a8604a', { z: 6, tone: 'l' }); def('soot', '#2a2224', { z: 6, outline: false, shade: 0 });
def('paper', '#f4ecd8', { flat: true }); def('ink', '#3a5a8a', { flat: true }); def('cork', '#c8a070', { z: 5 }); def('face', '#fbf4e4', { z: 7, shade: 0 });
def('coat1', '#5a6a8a', { z: 7, light: true }); def('coat2', '#8a6a4a', { z: 7, light: true }); def('coat3', '#4a6a4a', { z: 7, light: true });
def('copper', '#c87a44', { z: 6 }); def('copperTop', '#c87a44', { z: 7, tone: 'l' }); def('stoneB', '#9a948a', { z: 5 }); def('stoneBTop', '#9a948a', { z: 6, tone: 'l' });
def('soil', '#5a4030', { z: 4, shade: 0 }); def('leaf', '#5a9a4a', { z: 6, light: true }); def('leaf2', '#4a8240', { z: 7 }); def('apple', '#d84a3a', { flat: true });
def('crown', '#4e8a3e', { z: 9, light: true }); def('crown2', '#3e7034', { flat: true }); def('crownW', '#36592c', { z: 9, light: true }); def('trunk', '#6a4a30', { z: 6 });
def('glassH', '#b8e0d4', { z: 6, shade: 0 }); def('glassHTop', '#d0f0e8', { z: 7, shade: 0 }); def('white', '#f2efe8', { z: 7 }); def('rope', '#d8d0c0', { flat: true });
def('cloth1', '#e8e0d0', { z: 8 }); def('cloth2', '#8aa8c8', { z: 8 }); def('cloth3', '#d8a0a0', { z: 8 });
// the buildings, outdoors
def('slate', '#4e5262', { z: 3, outline: false, shade: 0 }); def('slateLine', '#3a3e4a', { flat: true }); def('ridge', '#34363e', { z: 3.5, shade: 0 });
def('tileR', '#9a6a52', { z: 3, outline: false, shade: 0 }); def('tileRLine', '#7a5040', { flat: true });
def('facade', '#d8c8a8', { z: 2, outline: false, shade: 0 }); def('facadeLine', '#bca88a', { flat: true }); def('stoneF', '#a8a090', { z: 2, outline: false, shade: 0 });
def('chimney', '#a8604a', { z: 4 }); def('chimneyTop', '#a8604a', { z: 5, tone: 'l' });
def('wallS', '#a8a090', { z: 4 }); def('wallSTop', '#bcb4a4', { z: 5, tone: 'l' }); def('fence', '#7a5634', { z: 4 }); def('fenceTop', '#8a6440', { z: 5, tone: 'l' }); def('picket', '#efe8dc', { z: 4 });
def('gate', '#2e2e34', { z: 5 }); def('runner', '#8e4e62', { z: 6, shade: 0 }); def('riser', '#7a5236', { z: 5, outline: false, shade: 0 }); def('tread', '#b08458', { z: 5, outline: false, shade: 0 });
def('pit', '#1e1614', { z: 1, outline: false, shade: 0 }); def('pitWall', '#4a3a30', { z: 1.1, outline: false, shade: 0 }); def('treadD', '#6a4a32', { z: 1.2, outline: false, shade: 0 }); def('riserD', '#4a3424', { z: 1.2, outline: false, shade: 0 });
def('stringer', '#9a7050', { z: 5, outline: false, shade: 0 }); def('runnerD', '#5a3040', { z: 1.3, outline: false, shade: 0 }); def('nosing', '#c89a6a', { z: 5.5, outline: false, shade: 0 }); def('nosingD', '#7a5a40', { z: 1.3, outline: false, shade: 0 });
def('stallDoor', '#b9a78c', { z: 6.5 }); def('stallIn', '#9a9284', { z: 5, outline: false, shade: 0 }); def('stallBack', '#d0cabe', { z: 5.2, outline: false, shade: 0 });
def('showerC', '#dce8ee', { z: 8.5, light: true }); def('showerCL', '#a8c4d4', { flat: true }); def('vanityF', '#8a6a4c', { z: 6 });
def('pictureF', '#b8904a', { z: 3 }); def('pictureD', '#5a3e2a', { z: 3 }); def('canvasSky', '#a8c8d8', { flat: true }); def('canvasHill', '#6a8a5a', { flat: true }); def('canvasHill2', '#4e6e48', { flat: true });
def('canvasDark', '#4a3a3a', { flat: true }); def('canvasFace', '#d8b090', { flat: true }); def('canvasCoat', '#3a3048', { flat: true }); def('pot', '#3a3a40', { z: 9 }); def('potTop', '#5a5a62', { z: 10, tone: 'l' });
def('copperPan', '#c07848', { z: 4 }); def('leafD', '#3e6a34', { z: 7 }); def('leafL', '#5e9a4a', { z: 8, light: true }); def('terracotta', '#b0603e', { z: 6 }); def('wicker', '#c8a468', { z: 6 }); def('wickerTop', '#d8b878', { z: 7, tone: 'l' });
def('boot', '#3a2a22', { z: 3 }); def('bootL', '#5a4032', { z: 3.5 }); def('umbrella', '#2e3a4e', { z: 8 });
def('partition', '#c8b49a', { z: 6 }); def('partitionTop', '#dccab0', { z: 7, tone: 'l' }); def('stallFloor', '#d8d2c6', { z: 5, outline: false, shade: 0 });

// ── Drawing into a piece's own buffer, in the room picture's pixels ──
function piece(x0, y0, w, h, at, draw) {
  x0 = Math.floor(x0); y0 = Math.floor(y0); w = Math.ceil(w); h = Math.ceil(h);
  const P = Pix.buffer(w, h), o = {
    rect: (x, y, ww, hh, id, op) => P.rect(Math.round(x - x0), Math.round(y - y0), Math.round(ww), Math.round(hh), id, op),
    px: (x, y, id) => P.px(Math.round(x - x0), Math.round(y - y0), id),
    ellipse: (x, y, rx, ry, id, op) => P.ellipse(x - x0, y - y0, rx, ry, id, op),
    line: (a, b, c, d, id, op) => P.line(Math.round(a - x0), Math.round(b - y0), Math.round(c - x0), Math.round(d - y0), id, op),
    poly: (pts, id, op) => P.poly(pts.map(([x, y]) => [x - x0, y - y0]), id, op),
  };
  draw(o);
  return { c: Pix.toCanvas(Pix.render(P, mats), w, h), x: x0, y: y0, at, w, h };
}
// ── The stairs, as a height field: column by column, back to front, each 5 cm of floor a pixel row of tread at its height; the drop to
// the next, nearer, lower step its riser, facing you (the step's nosing above it); a drop of more than a step, the flight's closed side.
// put(x, y, h, mat) paints a run of pixels; base: the floor the picture is of (0 in the stairwell, the rise on the landing). ──
function stairField(put, toPx, toM, x0, x1, ox, base, dark) {
  const S = House.STAIR, step = S.rise / (S.first.treads * 2), [pL] = toPx(x0 + ox, 0), [pR] = toPx(x1 + ox, 0);
  const T = dark ? [M.treadD, M.riserD, M.runnerD, M.nosingD, M.pitWall] : [M.tread, M.riser, M.runner, M.nosing, M.stringer];
  const fx = S.first.x + S.first.w / 2, ry0 = S.second.y + 0.2, ry1 = S.second.y + S.second.h - 0.2;
  for (let X = Math.round(pL); X < Math.round(pR); X++) {
    const wx = toM(X + 0.5, 0)[0] - ox; let lastTop = null, lastZ = null;
    for (let y = S.half.y; y < S.first.y + S.first.h + 0.3; y += 0.05) {
      const z = House.stairHeight(wx, y), Y = toPx(0, y)[1];
      if (z == null) {
        if (lastZ != null && !base && lastZ > 0.01) {
          if (lastZ > step * 1.5) {   // (the flight's closed side: panelled, the string along under the treads, a skirting at the foot)
            put(X, lastTop + 1, Y - lastTop - 1, T[4]); put(X, lastTop + 1, 3, T[1]); put(X, Y - 3, 3, T[1]);
            if ((X - Math.round(pL)) % 22 === 0) put(X, lastTop + 4, Y - lastTop - 7, T[1]);
          } else put(X, lastTop + 1, Y - lastTop - 1, T[1]);
        }
        break;
      }
      const top = Math.round(Y - U(z - base));
      if (lastTop != null && top > lastTop + 1) { put(X, lastTop + 1, top - lastTop - 1, top - lastTop > U(step) * 1.6 + 2 ? T[4] : T[1]); put(X, lastTop, 1, T[3]); }
      const run = wx < S.second.x ? (Math.abs(wx - fx) < 0.42 && y > ry0) || (y > ry0 && y < ry1 && wx > fx - 0.42) : y > ry0 && y < ry1;
      put(X, top, 1, run ? T[2] : T[0]); lastTop = top; lastZ = z;
    }
  }
}
// (a handrail on its balusters, along a run of points: zOf, the height of what it stands on)
function rail(o, toPx, pts, zOf, hh = 0.9) {
  let prev = null;
  for (let k = 0; k < pts.length - 1; k++) {
    const [ax, ay] = pts[k], [bx, by] = pts[k + 1], n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / 0.22));
    for (let i = (k ? 1 : 0); i <= n; i++) {
      const x = ax + (bx - ax) * i / n, y = ay + (by - ay) * i / n, [px, py] = toPx(x, y), z = zOf(x, y), top = py - U(z + hh), end = i === n && k === pts.length - 2 || i === 0;
      if (end || (i === n)) { o.rect(px - 2, top - 2, 5, U(hh) + 2, M.woodD); o.rect(px - 2, top - 4, 5, 2, M.oakTop); } else o.rect(px - 1, top, 2, U(hh), M.oak);
      if (prev) { o.line(prev[0], prev[1], px, top, M.woodD); o.line(prev[0], prev[1] + 1, px, top + 1, M.woodD); }
      prev = [px, top];
    }
  }
}
// A box: its top (foreshortened) and its front (upright, hp pixels), from the back edge b to the front edge f on the floor.
function box(o, L, R, b, f, hp, top, front, shade = true) {
  if (shade) o.rect(L, f, R - L, 2, M.floorShade);
  o.rect(L, b - hp, R - L, Math.max(1, f - b), top);
  if (front) o.rect(L, f - hp, R - L, hp, front);
}

// ── Furniture, by kind: its height, and how it's built ──
// g: { L, R, b, f } its footprint in pixels; w, d: its size in metres; f: the item (from House.FURNITURE); rid: the room.
const H = { vanity: 0.85, plant: 1.0, stand: 1.8, basket: 0.55, mangle: 1.1, bed: 0.5, table: 0.75, desk: 0.76, chair: 0.45, armchair: 0.45, bench: 0.45, shelves: 2.0, larder: 2.0, press: 1.9, wardrobe: 1.95, dresser: 1.9,
  cabinet: 1.0, cupboard: 2.0, range: 0.9, sink: 0.9, worktop: 0.9, serving: 0.9, fire: 1.1, clock: 2.0, board: 1.7, hooks: 1.7, basin: 0.85, wc: 0.42,
  shower: 2.0, bath: 0.55, rail: 1.0, stall: 1.9, locker: 0.9, stool: 0.6, workbench: 0.9, rack: 1.8, horse: 0.7, stack: 0.6, copper: 0.9, mangle: 1.3, trough: 0.6,
  compost: 0.9, glass: 2.3, post: 1.9, line: 1.7, tree: 0 };
const BLANK = { white: 1 };
function build(f, rid, toPx) {
  const k = f.kind;
  if (k === 'tree') f = Object.assign({}, f, { x: f.x - f.w / 2, y: f.y - f.h / 2 });   // (a tree: written by its trunk)
  if (k === 'rug' || k === 'stair' || k === 'well' || k === 'board' || k === 'hooks' || k === 'pans') return null;
  const [L, b] = toPx(f.x, f.y), [R, fr] = toPx(f.x + f.w, f.y + f.h), hp = U(H[k] == null ? 0.8 : H[k]), w = R - L;
  const pad = 4, top = b - hp - (k === 'tree' ? U(4.2) : k === 'chair' || k === 'armchair' ? U(0.55) : k === 'bed' ? U(0.5) : 8);
  // (a chair facing north: its back, on the near side, is in front of whoever sits in it, so it's a piece of its own)
  if (k === 'chair' && f.face === 'back') {
    const s = U(0.45), bk = U(0.45);
    return [piece(L - pad, top, w + 2 * pad, fr - top + 4, fr, o => BUILD.chair(o, { L, R, b, f: fr, hp }, f, rid, 'seat')),
      piece(L - 1, fr - s - bk - 1, w + 2, s + bk + 3, fr + 9, o => { o.rect(L, fr - s - bk, R - L, bk, M.wood); o.rect(L + 3, fr - s - bk + 3, R - L - 6, bk - 7, M.woodD); })];
  }
  return piece(L - pad - (k === 'tree' ? U(f.w) : 0), top, w + 2 * pad + (k === 'tree' ? U(f.w) * 2 : 0), fr - top + 4, fr, o => {
    const g = { L, R, b, f: fr, hp };
    (BUILD[k] || BUILD.other)(o, g, f, rid);
  });
}
const BUILD = {
  other: (o, g) => box(o, g.L, g.R, g.b, g.f, g.hp, M.woodTop, M.wood),
  bed(o, g, f, rid) {
    if (rid === 'garden') { box(o, g.L, g.R, g.b, g.f, U(0.25), M.woodDTop, M.woodD); o.rect(g.L + 2, g.b - U(0.25) + 1, g.R - g.L - 4, g.f - g.b - 2, M.soil); for (let x = g.L + 4; x < g.R - 4; x += 7) { o.ellipse(x + 2, g.b - U(0.25) + (g.f - g.b) / 2, 3, 2.5, M.leaf); o.px(x + 1, g.b - U(0.25) + (g.f - g.b) / 2 - 1, M.leaf2); } return; }
    const hp = U(0.5), across = f.w > f.h;   // (its head against a side wall, or against the back wall)
    const bl = [M.blanket, M.blanketR, M.blanketG][Math.floor(f.x * 7 + f.y * 3) % 3];
    box(o, g.L, g.R, g.b, g.f, hp, M.sheet, M.bedFrame);
    if (across) {
      const headLeft = f.x - House.room(rid).x < House.room(rid).x + House.room(rid).w - (f.x + f.w);
      const hx = headLeft ? g.L : g.R - 5;
      o.rect(hx, g.b - hp - U(0.45), 5, g.f - g.b + U(0.45) + hp, M.bedFrame);
      const px = headLeft ? g.L + 7 : g.R - 7 - 12; o.rect(px, g.b - hp + 2, 12, g.f - g.b - 4, M.pillow);
      const bx = headLeft ? g.L + 22 : g.L + 2; o.rect(bx, g.b - hp, g.R - g.L - 24, g.f - g.b + 4, bl); o.rect(headLeft ? bx : bx + g.R - g.L - 28, g.b - hp, 4, g.f - g.b + 4, M.blanketFold);
    } else {
      o.rect(g.L, g.b - hp - U(0.5), g.R - g.L, U(0.5) + 2, M.bedFrame);
      o.rect(g.L + 3, g.b - hp + 2, g.R - g.L - 6, 8, M.pillow);
      const by = g.b - hp + Math.round((g.f - g.b) * 0.38); o.rect(g.L, by, g.R - g.L, g.f - hp - by + 3, bl); o.rect(g.L, by, g.R - g.L, 3, M.blanketFold);
    }
  },
  table(o, g, f, rid) {
    const t = rid === 'scullery' ? [M.pineTop, M.pine] : rid === 'kitchen' ? [M.pineTop, M.pine] : rid.startsWith('dorm') ? [M.woodTop, M.wood] : [M.oakTop, M.oak];
    o.rect(g.L, g.f, g.R - g.L, 2, M.floorShade);
    for (const x of [g.L + 1, g.R - 4]) o.rect(x, g.f - g.hp + 4, 3, g.hp - 4, t[1]);
    if (g.f - g.b > 10) for (const x of [g.L + 2, g.R - 5]) o.rect(x, g.b - g.hp + 6, 3, g.hp - 6 - 2, t[1]);
    box(o, g.L, g.R, g.b, g.f, g.hp, t[0], null, false); o.rect(g.L, g.f - g.hp, g.R - g.L, 4, t[1]);
    if (rid === 'refectory') for (const u of House.USES.filter(u => u.room === 'refectory' && (u.use === 'meal' || u.use === 'staff') && u.x > f.x && u.x < f.x + f.w && Math.abs(u.y - (f.y + f.h / 2)) < 1.3)) {
      const px = g.L + X(u.x - f.x), py = u.y < f.y ? g.b - g.hp + 3 : g.f - g.hp - 3;   // (a place at every seat, at its side of the table)
      o.ellipse(px, py, 3, 2, M.porcelainTop); o.rect(px - 6, py - 1, 1, 3, M.metal); o.rect(px + 5, py - 1, 1, 3, M.metal);
    }
    if (rid === 'scullery') o.rect(g.L + 6, g.b - g.hp + 2, 14, 6, M.cloth1);
  },
  desk(o, g, f, rid) {
    box(o, g.L, g.R, g.b, g.f, g.hp, M.woodDTop, M.woodD);
    const dw = Math.min(18, (g.R - g.L) / 3);
    for (const x of [g.L + 3, g.R - 3 - dw]) { o.rect(x, g.f - g.hp + 4, dw, 7, M.wood); o.rect(x, g.f - g.hp + 13, dw, 7, M.wood); o.px(x + dw / 2, g.f - g.hp + 7, M.metal); o.px(x + dw / 2, g.f - g.hp + 16, M.metal); }
    // (on top: papers, and on your desk a book and the inkwell; turned side on, laid along it)
    const tw = g.R - g.L, td = g.f - g.b, T = g.b - g.hp;
    if (tw >= td) { o.rect(g.L + tw * 0.25, T + 3, 10, 7, M.paper); o.rect(g.L + tw * 0.25 + 12, T + 4, 9, 6, M.paper); if (f.label === 'desk') { o.rect(g.L + tw * 0.65, T + 2, 6, 8, M.book1); o.px(g.L + tw * 0.15, T + 5, M.ink); } }
    else { o.rect(g.L + 3, T + 4, tw - 8, 9, M.paper); o.rect(g.L + 5, T + 15, tw - 8, 8, M.paper); if (f.label === 'desk') { o.rect(g.L + 4, T + td - 12, tw - 10, 6, M.book1); o.px(g.R - 5, T + 3, M.ink); } }
  },
  // (a chair at its real size: a seat 45 cm up, a back 45 cm above it; side on, its back is the far edge, a plank seen end on)
  chair(o, g, f, rid, only) {
    const s = U(0.45), back = U(0.45), face = f.face || 'front', t = rid === 'refectory' || rid === 'kitchen' ? [M.oakTop, M.oak] : [M.woodTop, M.wood];
    o.rect(g.L, g.f, g.R - g.L, 2, M.floorShade);
    o.rect(g.L + 1, g.f - s, 2, s, t[1]); o.rect(g.R - 3, g.f - s, 2, s, t[1]); o.rect(g.L + 2, g.b - s + 2, 2, s - 4, M.woodD); o.rect(g.R - 4, g.b - s + 2, 2, s - 4, M.woodD);
    box(o, g.L, g.R, g.b, g.f, s, t[0], null, false); o.rect(g.L, g.f - s, g.R - g.L, 3, t[1]);
    if (face === 'left') { o.rect(g.R - 3, g.b - s - back, 3, back + (g.f - g.b), t[1]); o.rect(g.R - 3, g.b - s - back + 4, 3, 2, M.woodD); }
    else if (face === 'right') { o.rect(g.L, g.b - s - back, 3, back + (g.f - g.b), t[1]); o.rect(g.L, g.b - s - back + 4, 3, 2, M.woodD); }
    else if (face === 'front') { o.rect(g.L, g.b - s - back, g.R - g.L, back, t[1]); o.rect(g.L + 3, g.b - s - back + 3, g.R - g.L - 6, back - 7, M.woodD); }
  },
  // (an armchair: deep, its arms along it, its back the far edge when it's side on)
  armchair(o, g, f) {
    const s = U(0.42), back = U(0.5), arm = U(0.22), face = f.face || 'front';
    o.rect(g.L, g.f, g.R - g.L, 2, M.floorShade);
    if (face === 'front') {
      o.rect(g.L - 1, g.b - s - back, g.R - g.L + 2, back + 4, M.uph);
      box(o, g.L, g.R, g.b, g.f, s, M.uphTop, M.uph); o.rect(g.L + 6, g.b - s + 2, g.R - g.L - 12, g.f - g.b - 3, M.uphC);
      for (const x of [g.L, g.R - 6]) box(o, x, x + 6, g.b, g.f, s + arm, M.uphTop, M.uph, false);
      return;
    }
    const bx = face === 'left' ? g.R - 8 : g.L;
    box(o, g.L, g.R, g.b, g.f, s, M.uphTop, M.uph);
    box(o, g.L, g.R, g.b, g.b + 4, s + arm, M.uphTop, M.uph, false);
    o.rect(face === 'left' ? g.L + 2 : g.L + 9, g.b - s + 2, g.R - g.L - 11, g.f - g.b - 4, M.uphC);
    o.rect(bx, g.b - s - back, 8, back + (g.f - g.b) + 2, M.uph); o.rect(bx + 2, g.b - s - back + 3, 4, back + (g.f - g.b) - 6, M.uphC);
    box(o, g.L, g.R, g.f - 4, g.f, s + arm, M.uphTop, M.uph, false);
  },
  bench(o, g, f, rid) {
    const s = U(0.45), t = rid === 'stairs' || rid === 'bootroom' ? [M.woodDTop, M.woodD] : [M.oakTop, M.oak];
    o.rect(g.L, g.f, g.R - g.L, 2, M.floorShade);
    const long = g.R - g.L > g.f - g.b;
    if (long) for (const x of [g.L + 2, g.R - 5]) o.rect(x, g.f - s + 3, 3, s - 3, t[1]);
    else for (const y of [g.b + 2, g.f - 1]) o.rect(g.L + 1, y - s + 3, g.R - g.L - 2, s - 3, t[1]);
    if (rid === 'bootroom' && long) for (let x = g.L + 8, i = 0; x < g.R - 12; x += 15, i++) if (i % 4 !== 2) { o.rect(x, g.f - 9, 4, 9, i % 2 ? M.boot : M.bootL); o.rect(x + 5, g.f - 9, 4, 9, i % 2 ? M.boot : M.bootL); o.rect(x, g.f - 2, 11, 2, M.boot); }   // (boots under it)
    box(o, g.L, g.R, g.b, g.f, s, t[0], null, false); o.rect(g.L, g.f - s, g.R - g.L, 3, t[1]);
  },
  shelves(o, g, f) {
    box(o, g.L, g.R, g.b, g.f, g.hp, M.woodDTop, M.woodD);
    const fr = g.f - g.hp, rows = Math.floor((g.hp - 6) / 14);
    o.rect(g.L + 3, fr + 3, g.R - g.L - 6, g.hp - 6, M.shelfBack);
    for (let r = 0; r < rows; r++) {
      const y = fr + 4 + r * 14; o.rect(g.L + 3, y + 12, g.R - g.L - 6, 2, M.woodD);
      if (f.label === 'linen') { for (let x = g.L + 4; x < g.R - 8; x += 9) o.rect(x, y + 5, 8, 7, [M.cloth1, M.cloth2, M.cloth3][(x + r) % 3]); continue; }
      for (let x = g.L + 4, i = 0; x < g.R - 5; i++) { const bw = 2 + ((i * 7 + r * 3) % 3), bh = 8 + ((i * 5 + r) % 4); o.rect(x, y + 12 - bh, bw, bh, M['book' + (1 + (i + r) % 4)]); x += bw + (i % 5 === 4 ? 3 : 0); }
    }
  },
  larder(o, g) { BUILD.cupboard(o, g, true); },
  press(o, g) { BUILD.cupboard(o, g); },
  wardrobe(o, g) { BUILD.cupboard(o, g); },
  cupboard(o, g, pale) {
    box(o, g.L, g.R, g.b, g.f, g.hp, pale ? M.pineTop : M.woodTop, pale ? M.pine : M.wood);
    const fr = g.f - g.hp, n = Math.max(1, Math.round((g.R - g.L) / 30)), dw = (g.R - g.L - 4) / n;
    for (let i = 0; i < n; i++) { const x = g.L + 2 + i * dw; o.rect(x + 2, fr + 4, dw - 4, g.hp - 10, pale ? M.oak : M.woodD); o.px(x + dw - 6, fr + g.hp / 2, M.metal); }
  },
  dresser(o, g) {
    const lower = U(0.9);
    box(o, g.L, g.R, g.b, g.f, lower, M.oakTop, M.oak);
    o.rect(g.L + 2, g.b - g.hp, g.R - g.L - 4, g.hp - lower, M.oak); o.rect(g.L + 4, g.b - g.hp + 3, g.R - g.L - 8, g.hp - lower - 4, M.shelfBack);
    for (let r = 0; r < 2; r++) { const y = g.b - g.hp + 6 + r * 16; o.rect(g.L + 4, y + 10, g.R - g.L - 8, 2, M.oak); for (let x = g.L + 8; x < g.R - 8; x += 10) o.ellipse(x, y + 5, 4, 4, M.porcelain); }
    for (let x = g.L + 4; x < g.R - 12; x += 16) { o.rect(x, g.f - lower + 6, 12, 6, M.wood); o.px(x + 6, g.f - lower + 9, M.metal); }
  },
  cabinet(o, g) { BUILD.cupboard(o, g); },
  range(o, g) {
    box(o, g.L, g.R, g.b, g.f, g.hp, M.stoveTop, M.stove);
    for (let x = g.L + 6; x < g.R - 6; x += 14) { o.ellipse(x + 3, g.b - g.hp + (g.f - g.b) / 2, 4, 2, M.ring); }
    const fr = g.f - g.hp; o.rect(g.L + 4, fr + 6, (g.R - g.L) / 2 - 6, g.hp - 12, M.iron); o.rect(g.L + (g.R - g.L) / 2 + 2, fr + 6, (g.R - g.L) / 2 - 6, g.hp - 12, M.iron);
    o.rect(g.L + 4, fr + 3, g.R - g.L - 8, 2, M.metal); o.rect(g.L + 6, fr + g.hp - 12, 6, 3, M.fire);
    const ty = g.b - g.hp + (g.f - g.b) / 2; o.rect(g.L + 6, ty - 9, 12, 9, M.pot); o.ellipse(g.L + 12, ty - 9, 6, 2, M.potTop); o.rect(g.L + 34, ty - 7, 10, 7, M.copperPan); o.rect(g.L + 44, ty - 6, 8, 2, M.iron);   // (a stockpot, a pan)
  },
  sink(o, g) {
    box(o, g.L, g.R, g.b, g.f, g.hp, M.counter, M.cabinet);
    o.rect(g.L + 4, g.b - g.hp + 2, g.R - g.L - 8, g.f - g.b - 4, M.porcelainTop); o.rect(g.L + 6, g.b - g.hp + 3, g.R - g.L - 12, g.f - g.b - 6, M.water);
    o.line((g.L + g.R) / 2, g.b - g.hp - 6, (g.L + g.R) / 2, g.b - g.hp + 2, M.ring);
  },
  worktop(o, g) {
    box(o, g.L, g.R, g.b, g.f, g.hp, M.counter, M.cabinet);
    const fr = g.f - g.hp; for (let x = g.L + 3; x < g.R - 10; x += 16) { o.rect(x, fr + 5, 13, g.hp - 10, M.cabinet); o.px(x + 10, fr + 9, M.metal); }
    o.rect(g.L + 8, g.b - g.hp + 2, 10, 5, M.pine); o.ellipse(g.R - 14, g.b - g.hp + 4, 4, 2, M.porcelain);
  },
  serving(o, g) { BUILD.worktop(o, g); },
  fire(o, g) {
    box(o, g.L, g.R, g.b, g.f, g.hp, M.brickTop, M.brick);
    const fr = g.f - g.hp; o.rect(g.L + 6, fr + 10, g.R - g.L - 12, g.hp - 10, M.soot);
    o.rect(g.L + 10, g.f - 9, g.R - g.L - 20, 4, M.woodD); o.ellipse((g.L + g.R) / 2, g.f - 12, 6, 5, M.fire); o.ellipse((g.L + g.R) / 2, g.f - 11, 3, 3, M.fire2);
    o.rect(g.L - 2, fr - 2, g.R - g.L + 4, 4, M.woodDTop);
  },
  clock(o, g) {
    box(o, g.L, g.R, g.b, g.f, g.hp, M.woodDTop, M.woodD);
    const fr = g.f - g.hp, cx = (g.L + g.R) / 2; o.ellipse(cx, fr + 10, 7, 7, M.face); o.line(cx, fr + 10, cx, fr + 5, M.ink); o.line(cx, fr + 10, cx + 3, fr + 11, M.ink);
    o.rect(cx - 3, fr + 24, 6, 20, M.shelfBack); o.ellipse(cx, fr + 40, 3, 3, M.metal);
  },
  boardOld(o, g) {
    o.rect(g.L, g.b - g.hp, g.R - g.L, U(1.0), M.cork);
    for (let x = g.L + 4; x < g.R - 10; x += 12) for (let y = g.b - g.hp + 4; y < g.b - g.hp + U(1.0) - 10; y += 10) o.rect(x, y, 9, 8, M.paper);
  },
  hooksOld(o, g) {
    o.rect(g.L, g.b - g.hp, g.R - g.L, 3, M.woodD);
    for (let x = g.L + 3, i = 0; x < g.R - 8; x += 11, i++) o.rect(x, g.b - g.hp + 2, 9, U(0.9), [M.coat1, M.coat2, M.coat3][i % 3]);
  },
  basin(o, g) {
    const cx = (g.L + g.R) / 2;
    o.rect(cx - 3, g.f - g.hp + 6, 6, g.hp - 6, M.porcelain); o.rect(g.L + 1, g.f, g.R - g.L - 2, 2, M.floorShade);
    box(o, g.L + 1, g.R - 1, g.b, g.f, g.hp, M.porcelainTop, null, false); o.rect(g.L + 1, g.f - g.hp, g.R - g.L - 2, 5, M.porcelain);
    o.ellipse(cx, g.b - g.hp + (g.f - g.b) / 2, (g.R - g.L) / 2 - 4, 2, M.water); o.rect(cx - 1, g.b - g.hp - 4, 2, 4, M.chrome);
  },
  // (a WC at its real size: the bowl 42 cm up, its cistern against the wall behind)
  wc(o, g) {
    const cx = (g.L + g.R) / 2, cis = U(0.8);
    o.rect(g.L, g.f, g.R - g.L, 2, M.floorShade);
    box(o, g.L - 1, g.R + 1, g.b, g.b + 5, cis, M.porcelainTop, M.porcelain, false); o.rect(cx - 1, g.b - cis + 1, 3, 1, M.chrome);
    o.rect(cx - 3, g.f - U(0.42) + 3, 6, U(0.42) - 3, M.porcelain);
    o.ellipse(cx, g.b + 5 - U(0.42) + (g.f - g.b - 5) / 2, (g.R - g.L) / 2, (g.f - g.b - 5) / 2 + 1, M.porcelainTop); o.ellipse(cx, g.b + 5 - U(0.42) + (g.f - g.b - 5) / 2, (g.R - g.L) / 2 - 2, (g.f - g.b - 5) / 2 - 1, M.water);
  },
  stall(o, g, f) {
    // (partitions 1.9 m high, standing 15 cm off the floor on their feet, a chrome headrail along the top; the door shut, a green
    // VACANT by its handle, or (the first in a row) ajar into the stall, the WC inside seen through it)
    const hp = g.hp, w = g.R - g.L, top = g.b - hp, gap = U(0.15), dep = g.f - g.b;
    o.rect(g.L + 2, top + 2, w - 4, dep - 2, M.stallIn);
    o.rect(g.L, top, 3, dep, M.partitionTop); o.rect(g.R - 3, top, 3, dep, M.partitionTop);
    o.rect(g.L, g.f - gap, w, gap, M.stallIn); o.rect(g.L + 3, g.f - 2, w - 6, 2, M.floorShade);
    for (const x of [g.L, g.R - 3]) { o.rect(x, g.f - hp, 3, hp - gap, M.partition); o.rect(x, g.f - gap, 3, gap, M.chrome); }
    if (!f.ajar) {
      o.rect(g.L + 3, g.f - hp + 2, w - 6, hp - gap - 2, M.stallDoor); o.rect(g.L + 3, g.f - hp + 2, w - 6, 1, M.partitionTop);
      o.rect(g.R - 8, g.f - U(1.0), 3, 2, M.chrome); o.rect(g.R - 9, g.f - U(1.0) - 6, 4, 3, M.leaf);
    } else {
      // (the opening: the stall's tiled back wall and floor, the WC against the back, the door swung in on the left)
      const oL = g.L + 9, oR = g.R - 3, cx = (oL + oR) / 2 + 1, fl = g.b + D(0.75);
      o.rect(oL, g.f - hp + 2, oR - oL, g.b - (g.f - hp + 2), M.stallBack); o.rect(oL, g.b, oR - oL, g.f - gap - g.b, M.tile);
      o.rect(cx - 5, g.b - U(0.85), 10, U(0.4), M.porcelain); o.rect(cx - 1, g.b - U(0.85) + 2, 3, 1, M.chrome);
      o.rect(cx - 3, fl - U(0.42), 6, U(0.42), M.porcelain); o.ellipse(cx, fl - U(0.42), 6, 3, M.porcelainTop); o.ellipse(cx, fl - U(0.42), 4, 1.5, M.water);
      o.rect(g.L + 3, g.f - hp + 2, 6, hp - gap - 2, M.stallDoor); o.rect(g.L + 8, g.f - hp + 2, 1, hp - gap - 2, M.partition);
    }
    o.rect(g.L, g.f - hp - 1, w, 2, M.chrome);
  },
  // (a shower: its tray, a curtain on an L of rail 1.9 m up, drawn back to the wall it's against; the head on the wall)
  shower(o, g, f, rid) {
    const r = House.room(rid), west = Math.abs(f.x - r.x) < 0.1, east = Math.abs(f.x + f.w - r.x - r.w) < 0.1, back = Math.abs(f.y - r.y) < 0.1, rail = g.f - g.hp;
    box(o, g.L, g.R, g.b, g.f, U(0.08), M.porcelainTop, M.porcelain); o.ellipse((g.L + g.R) / 2, (g.b + g.f) / 2 - U(0.08), 2, 1, M.chrome);
    if (back) { const x = (g.L + g.R) / 2; o.rect(x, g.b - U(2.0), 2, U(1.1), M.chrome); o.rect(x - 3, g.b - U(2.0), 8, 3, M.chrome); }
    else { const x = west ? g.L + 1 : g.R - 3, y = (g.b + g.f) / 2; o.rect(x, y - U(2.0), 2, U(1.1), M.chrome); o.rect(west ? x : x - 6, y - U(2.0), 8, 3, M.chrome); }
    o.rect(g.L, rail, g.R - g.L, 2, M.chrome);
    if (!west) o.rect(g.L, g.b - g.hp, 2, g.f - g.b, M.chrome);
    if (!east) o.rect(g.R - 2, g.b - g.hp, 2, g.f - g.b, M.chrome);
    const cw = Math.round((g.R - g.L) * 0.42), cx = east && !west ? g.R - cw - 1 : g.L + 1;   // (the curtain, half drawn, from the wall end)
    o.rect(cx, rail + 2, cw, g.hp - 8, M.showerC); for (let x = cx + 2; x < cx + cw - 1; x += 4) o.rect(x, rail + 3, 1, g.hp - 10, M.showerCL);
    for (let x = cx + 1; x < cx + cw; x += 4) o.rect(x, rail, 2, 3, M.chrome);   // (its rings)
  },
  // (basins along the wall: a counter at 85 cm, a cupboard under it, a bowl and a tap for each)
  vanity(o, g, f) {
    const n = Math.max(1, Math.round(Math.max(f.w, f.h) / 0.7)), along = f.h > f.w;
    box(o, g.L, g.R, g.b, g.f, g.hp, M.porcelainTop, M.vanityF);
    for (let k = 0; k < n; k++) {
      if (along) { const cy = g.b + (g.f - g.b) * (k + 0.5) / n - g.hp, cx = (g.L + g.R) / 2 - 1; o.ellipse(cx, cy, (g.R - g.L) / 2 - 4, 4, M.porcelain); o.ellipse(cx, cy, (g.R - g.L) / 2 - 6, 2, M.water); o.rect(g.R - 4, cy - 1, 3, 2, M.chrome); }
      else { const cx = g.L + (g.R - g.L) * (k + 0.5) / n, cy = (g.b + g.f) / 2 - g.hp; o.ellipse(cx, cy, 6, 3, M.porcelain); o.ellipse(cx, cy, 4, 1.5, M.water); o.rect(cx - 1, g.b - g.hp - 3, 2, 4, M.chrome); }
    }
  },
  bath(o, g) {
    box(o, g.L, g.R, g.b, g.f, g.hp, M.porcelainTop, M.porcelain);
    o.rect(g.L + 4, g.b - g.hp + 3, g.R - g.L - 8, g.f - g.b - 6, M.water); o.rect(g.L + 6, g.b - g.hp - 3, 3, 4, M.chrome);
  },
  rail(o, g) { o.rect(g.L, g.b - g.hp, g.R - g.L, 2, M.chrome); for (let x = g.L + 2, i = 0; x < g.R - 8; x += 12, i++) o.rect(x, g.b - g.hp + 2, 10, U(0.5), i % 2 ? M.towel2 : M.towel); },
  locker(o, g) { box(o, g.L, g.R, g.b, g.f, g.hp, M.woodTop, M.wood); o.rect(g.L + 3, g.f - g.hp + 4, g.R - g.L - 6, 6, M.woodD); o.px((g.L + g.R) / 2, g.f - g.hp + 7, M.metal); },
  stool(o, g) { o.rect(g.L + 2, g.f - g.hp + 3, 2, g.hp - 3, M.wood); o.rect(g.R - 4, g.f - g.hp + 3, 2, g.hp - 3, M.wood); box(o, g.L, g.R, g.b, g.f, g.hp, M.woodTop, null, false); o.rect(g.L, g.f - g.hp, g.R - g.L, 3, M.wood); },
  workbench(o, g) {
    for (const x of [g.L + 2, g.R - 6]) o.rect(x, g.f - g.hp + 4, 4, g.hp - 4, M.woodD);
    o.rect(g.L + 4, g.f - 8, g.R - g.L - 8, 3, M.woodD);
    box(o, g.L, g.R, g.b, g.f, g.hp, M.pineTop, null, false); o.rect(g.L, g.f - g.hp, g.R - g.L, 5, M.pine);
    o.rect(g.L + 10, g.b - g.hp + 3, 14, 3, M.iron); o.rect(g.R - 20, g.b - g.hp + 2, 4, 6, M.metal);
  },
  rack(o, g) {
    o.rect(g.L, g.b - g.hp, g.R - g.L, g.hp, M.woodD); o.rect(g.L + 2, g.b - g.hp + 2, g.R - g.L - 4, g.hp - 4, M.shelfBack);
    for (let x = g.L + 4, i = 0; x < g.R - 4; x += 7, i++) { o.rect(x, g.b - g.hp + 6, 2, g.hp * 0.6, i % 3 ? M.wood : M.pine); o.rect(x - 1, g.b - g.hp + 6 + g.hp * 0.6, 4, 5, M.iron); }
  },
  horse(o, g) { for (const x of [g.L + 2, g.R - 4]) { o.line(x - 2, g.f, x + 1, g.f - g.hp, M.wood); o.line(x + 4, g.f, x + 1, g.f - g.hp, M.wood); } o.rect(g.L, g.f - g.hp - 2, g.R - g.L, 4, M.pine); },
  stack(o, g) { for (let i = 0; i < 4; i++) box(o, g.L, g.R, g.b, g.f, g.hp - i * 5, M.pineTop, M.pine, i === 0); },
  copper(o, g) {
    const cx = (g.L + g.R) / 2, rx = (g.R - g.L) / 2 - 1;
    o.rect(g.L + 1, g.f - g.hp, g.R - g.L - 2, g.hp, M.brick); o.ellipse(cx, g.b - g.hp + (g.f - g.b) / 2, rx, (g.f - g.b) / 2, M.copperTop); o.ellipse(cx, g.b - g.hp + (g.f - g.b) / 2, rx - 4, (g.f - g.b) / 2 - 3, M.water);
    o.rect(cx - 4, g.f - 10, 8, 6, M.soot); o.rect(cx - 2, g.f - 9, 4, 3, M.fire);
  },
  // (a mangle: an iron frame, two wooden rollers one over the other, the big wheel at the side and its handle, a tub under)
  mangle(o, g) {
    const t = g.f - g.hp;
    o.rect(g.L + 3, g.f - U(0.45), g.R - g.L - 6, U(0.35), M.wicker); o.rect(g.L + 3, g.f - U(0.45), g.R - g.L - 6, 2, M.wickerTop);
    for (const x of [g.L + 2, g.R - 5]) { o.rect(x, t, 3, g.hp, M.iron); o.rect(x - 1, g.f - 2, 5, 2, M.iron); }
    o.rect(g.L + 2, t - 2, g.R - g.L - 4, 3, M.iron);
    o.rect(g.L + 5, t + 4, g.R - g.L - 10, 6, M.pine); o.rect(g.L + 5, t + 11, g.R - g.L - 10, 6, M.pine); o.rect(g.L + 5, t + 4, g.R - g.L - 10, 1, M.white);
    const wx = g.R - 3, wy = t + 10; o.ellipse(wx, wy, 9, 9, M.iron); o.ellipse(wx, wy, 6, 6, M.floorShade); o.rect(wx - 1, wy - 8, 2, 16, M.iron); o.rect(wx - 8, wy - 1, 16, 2, M.iron); o.rect(wx + 6, wy - 12, 2, 5, M.wood);
  },
  // (a potted plant: a terracotta pot, leaves fanning up)
  plant(o, g) {
    const cx = (g.L + g.R) / 2, pf = g.f - 2;
    o.rect(g.L + 2, g.f, g.R - g.L - 4, 2, M.floorShade); o.rect(cx - 5, pf - 10, 10, 10, M.terracotta); o.rect(cx - 6, pf - 12, 12, 3, M.terracotta);
    for (let i = 0; i < 7; i++) { const a = -Math.PI / 2 + (i - 3) * 0.38, L = 18 + (i % 2) * 6; o.line(cx, pf - 12, cx + Math.cos(a) * L * 0.7, pf - 12 + Math.sin(a) * L, i % 2 ? M.leafL : M.leafD); o.ellipse(cx + Math.cos(a) * L * 0.7, pf - 12 + Math.sin(a) * L, 3, 2, i % 2 ? M.leafL : M.leafD); }
  },
  // (a hall stand: a post with coats on its pegs, umbrellas in the pot at its foot)
  stand(o, g) {
    const cx = (g.L + g.R) / 2, top = g.f - U(1.8);
    o.rect(g.L + 2, g.f, g.R - g.L - 4, 2, M.floorShade); o.rect(cx - 1, top, 3, U(1.8), M.woodD); o.rect(cx - 6, top + 2, 13, 2, M.woodD);
    o.rect(cx - 7, top + 4, 6, U(0.9), M.coat1); o.rect(cx + 2, top + 4, 6, U(0.8), M.coat2);
    o.rect(cx - 6, g.f - 12, 12, 12, M.iron); for (const dx of [-3, 0, 3]) o.rect(cx + dx, g.f - 22, 2, 11, M.umbrella);
  },
  // (a laundry basket, heaped)
  basket(o, g) {
    box(o, g.L, g.R, g.b, g.f, g.hp, M.wickerTop, M.wicker); for (let x = g.L + 2; x < g.R - 2; x += 4) o.rect(x, g.f - g.hp + 2, 1, g.hp - 3, M.wood);
    o.ellipse((g.L + g.R) / 2, g.b - g.hp + 2, (g.R - g.L) / 2 - 2, 5, M.cloth1); o.ellipse((g.L + g.R) / 2 + 3, g.b - g.hp, 5, 3, M.cloth2);
  },
  trough(o, g) {
    box(o, g.L, g.R, g.b, g.f, g.hp, M.stoneBTop, M.stoneB); o.rect(g.L + 3, g.b - g.hp + 2, g.R - g.L - 6, g.f - g.b - 4, M.water);
    o.rect(g.L + 6, g.b - g.hp - U(1.0), 5, U(1.0), M.iron); o.rect(g.L + 6, g.b - g.hp - U(1.0), 12, 3, M.iron);
  },
  compost(o, g) { box(o, g.L, g.R, g.b, g.f, g.hp, M.soil, M.woodD); const fr = g.f - g.hp; for (let y = fr + 4; y < g.f - 2; y += 6) o.rect(g.L + 1, y, g.R - g.L - 2, 1, M.wood); },
  glass(o, g) {
    const hp = g.hp, ridge = U(0.6);
    o.rect(g.L, g.f, g.R - g.L, 2, M.floorShade);
    o.rect(g.L, g.b - hp - ridge, g.R - g.L, g.f - g.b + ridge, M.glassHTop); o.rect(g.L, g.f - hp, g.R - g.L, hp, M.glassH);
    for (let x = g.L; x <= g.R; x += 12) o.rect(x, g.b - hp - ridge, 1, g.f - g.b + ridge + hp, M.white);
    o.rect(g.L, g.f - hp, g.R - g.L, 1, M.white); o.rect(g.L, g.b - hp - ridge + (g.f - g.b + ridge) / 2, g.R - g.L, 1, M.white);
    for (let x = g.L + 4; x < g.R - 4; x += 9) o.ellipse(x, g.f - 6, 3, 4, M.leaf);
  },
  post(o, g) { o.rect(g.L, g.f - g.hp, Math.max(3, g.R - g.L), g.hp, M.wood); },
  line(o, g) {
    const x = g.L, y0 = g.b - g.hp, y1 = g.f - g.hp;
    o.line(x, y0, x, y1, M.rope);
    for (let y = y0 + 8, i = 0; y < y1 - 8; y += 18, i++) o.rect(x - 6, y, 12, 14 + (i % 2) * 4, [M.cloth1, M.cloth2, M.cloth3][i % 3]);
  },
  tree(o, g, f, rid) {
    const cx = (g.L + g.R) / 2, cy = (g.b + g.f) / 2, r = U(f.w / 2) + 6, trunkH = U(1.4);
    o.ellipse(cx + 4, cy + 3, r * 0.9, r * 0.35, M.floorShade);
    o.rect(cx - 3, cy - trunkH, 6, trunkH, M.trunk);
    const C = rid === 'woods' ? [M.crownW, M.crown2] : [M.crown, M.crown2];
    o.ellipse(cx, cy - trunkH - r * 0.7, r, r * 0.9, C[0]); o.ellipse(cx + r * 0.3, cy - trunkH - r * 0.45, r * 0.6, r * 0.5, C[1]);
    if (rid === 'orchard') for (let i = 0; i < 6; i++) o.rect(cx + Math.sin(i * 2.3 + f.x) * r * 0.65, cy - trunkH - r * 0.7 + Math.cos(i * 1.7 + f.y) * r * 0.55, 2, 2, M.apple);
  },
};

// ── A room: the back wall, the floor, the side and front trims, the doorways; and its furniture ──
const WALLS = { kitchen: 'tile', scullery: 'tile', bootroom: 'stone', barn: 'stone', study: 'panel', library: 'panel', hall: 'panel', refectory: 'panel', stairs: 'panel', landing: 'plain', passage: 'plain', dormA: 'green', dormB: 'blue' };
const wallOf = r => WALLS[r.id] || (r.bath || /Bath$/.test(r.id) ? 'tile' : 'plain');
function floorOf(id) {
  const r = House.room(id) || {};
  if (r.bath || /Bath$/.test(id)) return 'tiles';
  if (['kitchen', 'scullery', 'bootroom'].includes(id)) return 'flags';
  if (id === 'barn' || id === 'sideyard') return 'earth';
  if (id === 'yard') return 'gravel';
  if (id === 'woods') return 'woods';
  if (r.kind !== 'in') return 'grass';
  return 'boards';
}
const hash = (i, j) => { const h = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return h - Math.floor(h); };
function paintFloor(P, kind, x, y, w, h, seed) {
  if (kind === 'boards') { P.rect(x, y, w, h, M.floor); for (let r = 0, yy = y; yy < y + h; r++, yy += 6) { P.rect(x, yy, w, 1, M.plank); for (let xx = x + (r * 29 + seed) % 52; xx < x + w; xx += 52) P.rect(xx, yy, 1, 6, M.plank); } }
  else if (kind === 'flags') { P.rect(x, y, w, h, M.flag); for (let r = 0, yy = y; yy < y + h; r++, yy += 10) { P.rect(x, yy, w, 1, M.flagLine); for (let xx = x + (r % 2) * 13; xx < x + w; xx += 26) P.rect(xx, yy, 1, 10, M.flagLine); } }
  else if (kind === 'tiles') { P.rect(x, y, w, h, M.tile); for (let yy = y; yy < y + h; yy += 5) P.rect(x, yy, w, 1, M.tileF); for (let xx = x; xx < x + w; xx += 8) P.rect(xx, y, 1, h, M.tileF); }
  else {
    const [base, dot, hi] = { earth: [M.earth, M.earthDot, M.earthHi], grass: [M.grass, M.grassDot, M.grassHi], gravel: [M.gravel, M.gravelDot, M.gravelHi], woods: [M.woodsF, M.woodsDot, M.grassDot] }[kind];
    P.rect(x, y, w, h, base);
    for (let i = 0; i < w * h / 26; i++) { const xx = x + Math.floor(hash(i, seed) * w), yy = y + Math.floor(hash(i, seed + 1) * h); P.px(xx, yy, i % 3 ? dot : hi); if (kind === 'grass' && i % 4 === 0) P.px(xx, yy - 1, dot); }
  }
}
function paintWall(P, r, w) {
  const k = wallOf(r);
  if (k === 'tile') { P.rect(0, 0, w, WALL, M.tileW); for (let y = 6; y < WALL; y += 7) P.rect(0, y, w, 1, M.tileLine); for (let x = 0; x < w; x += 9) P.rect(x, 0, 1, WALL, M.tileLine); }
  else if (k === 'stone') { P.rect(0, 0, w, WALL, M.stoneW); for (let r2 = 0, y = 4; y < WALL; r2++, y += 9) { P.rect(0, y, w, 1, M.stoneLine); for (let x = (r2 % 2) * 11; x < w; x += 22) P.rect(x, y, 1, 9, M.stoneLine); } }
  else {
    P.rect(0, 0, w, WALL, k === 'green' ? M.wallGreen : k === 'blue' ? M.wallBlue : M.wall);
    for (let x = 6; x < w; x += 8) P.rect(x, 3, 1, WALL - 10, M.stripe);
    if (k === 'panel') { P.rect(0, WALL - 30, w, 30, M.panel); for (let x = 4; x < w; x += 24) P.rect(x, WALL - 26, 18, 20, M.panelLine); for (let x = 5; x < w; x += 24) P.rect(x, WALL - 25, 16, 18, M.panel); P.rect(0, WALL - 32, w, 3, M.dado); }
  }
  P.rect(0, 0, w, 3, M.trim); P.rect(0, WALL - 6, w, 6, M.skirting);
}
// (windows: on the back wall where it's the house's outside wall, the north)
const outsideBack = r => r.y < 0.5;
function window_(P, x) { P.rect(x, 12, 34, 34, M.frame); P.rect(x + 3, 15, 28, 28, M.glass); P.rect(x + 16, 15, 2, 28, M.frame); P.rect(x + 3, 28, 28, 2, M.frame); P.rect(x - 2, 45, 38, 3, M.frame); P.rect(x - 4, 10, 6, 37, M.curtain); P.rect(x + 32, 10, 6, 37, M.curtain); }
// (a picture: a landscape, a portrait or a seascape-ish view, in a gilt or a dark frame)
function picture_(P, cx, kind) {
  const w = kind === 1 ? 18 : 26, hh = kind === 1 ? 24 : 18, x = cx - w / 2, y = 18;
  P.rect(x - 2, y - 2, w + 4, hh + 4, kind === 2 ? M.pictureD : M.pictureF);
  if (kind === 1) { P.rect(x, y, w, hh, M.canvasDark); P.ellipse(cx, y + 9, 4, 5, M.canvasFace); P.rect(cx - 6, y + 15, 12, hh - 15, M.canvasCoat); }
  else {   // (two hills, row by row, kept inside the canvas)
    P.rect(x, y, w, hh, M.canvasSky);
    for (const [hx, rx, ry, m] of [[x + w * 0.3, w * 0.45, hh * 0.55, M.canvasHill], [x + w * 0.8, w * 0.4, hh * 0.4, M.canvasHill2]])
      for (let yy = Math.ceil(y + hh - ry); yy < y + hh; yy++) { const t = (y + hh - yy) / ry, half = rx * Math.sqrt(Math.max(0, 1 - t * t)), a = Math.max(x, Math.round(hx - half)), z = Math.min(x + w, Math.round(hx + half)); if (z > a) P.rect(a, yy, z - a, 1, m); }
  }
  P.rect(cx - 1, y - 6, 2, 4, M.pictureD);
}
const roomCache = new Map();
function room(id) {
  if (roomCache.has(id)) return roomCache.get(id);
  const r = House.room(id), w = PAD * 2 + X(r.w), h = WALL + D(r.h) + PAD;
  const toPx = (x, y) => [PAD + (x - r.x) * PXM, WALL + (y - r.y) * DEP], toM = (px, py) => [r.x + (px - PAD) / PXM, r.y + (py - WALL) / DEP];
  const P = Pix.buffer(w, h);
  paintWall(P, r, w);
  paintFloor(P, floorOf(id), 0, WALL, w, h - WALL, id.length * 7);
  // (rugs, flat on the floor)
  for (const f of House.FURNITURE[id] || []) if (f.kind === 'rug') {
    const [L, b] = toPx(f.x, f.y), [R, fr] = toPx(f.x + f.w, f.y + f.h), c = id === 'passage' || id === 'hall' ? M.rugB : M.rug;
    P.rect(L, b, R - L, fr - b, c); P.rect(L + 3, b + 2, R - L - 6, 2, M.rugBorder); P.rect(L + 3, fr - 4, R - L - 6, 2, M.rugBorder); P.rect(L + 3, b + 2, 2, fr - b - 4, M.rugBorder); P.rect(R - 5, b + 2, 2, fr - b - 4, M.rugBorder);
    for (let x = L + 10; x < R - 8; x += 8) for (let y = b + 8; y < fr - 6; y += 6) P.px(x + ((y / 6) % 2) * 4, y, M.rugDot);
  }
  // (the well on the landing, an L: the stairs dropping away into it, the second flight's treads and, deep down, the half-landing,
  // until the floor in front hides them)
  const wells = [];
  for (const f of House.FURNITURE[id] || []) if (f.kind === 'well') {
    const [L, b] = toPx(f.x, f.y), [R, fr] = toPx(f.x + f.w, f.y + f.h), clip = [L, b, R, fr];
    wells.push({ L, R, b, f: fr, x: f.x, y: f.y, w: f.w, h: f.h });
    P.rect(L, b, R - L, fr - b, M.pit); P.rect(L, b, R - L, Math.min(fr - b, U(1.6)), M.pitWall);
    stairField((x, y, hh, m) => P.rect(x, y, 1, hh, m, { clip }), toPx, toM, f.x - House.UP_X, f.x + f.w - House.UP_X, House.UP_X, House.STAIR.rise, true);
  }
  // (what hangs on the back wall: the timetable, the coat hooks)
  for (const f of House.FURNITURE[id] || []) if ((f.kind === 'board' || f.kind === 'hooks' || f.kind === 'pans') && Math.abs(f.y - r.y) < 0.2) {
    const [L] = toPx(f.x, 0), [R] = toPx(f.x + f.w, 0);
    if (f.kind === 'board') { P.rect(L, WALL - U(1.75), R - L, U(1.0), M.cork); for (let x = L + 3; x < R - 7; x += 10) for (let y = WALL - U(1.75) + 3; y < WALL - U(0.75) - 8; y += 9) P.rect(x, y, 8, 7, M.paper); P.rect(L + 4, WALL - U(1.75) + 3, 8, 3, M.book1); }
    else if (f.kind === 'pans') { P.rect(L, WALL - U(1.95), R - L, 2, M.iron); for (let x = L + 4, i = 0; x < R - 10; x += 14, i++) { const sz = 5 + (i % 3) * 2; P.rect(x + sz - 1, WALL - U(1.95) + 2, 2, 5, M.iron); P.ellipse(x + sz, WALL - U(1.95) + 7 + sz, sz, sz, i % 2 ? M.copperPan : M.iron); } }
    else { P.rect(L, WALL - U(1.7), R - L, 3, M.woodD); for (let x = L + 3, i = 0; x < R - 8; x += 11, i++) P.rect(x, WALL - U(1.7) + 2, 9, U(0.95), [M.coat1, M.coat2, M.coat3][i % 3]); }
  }
  // the side and front walls: a trim, as Subbi's
  P.rect(0, 0, PAD, h, M.trim); P.rect(w - PAD, 0, PAD, h, M.trim); P.rect(0, h - PAD, w, PAD, M.trim);
  // windows on an outside back wall, between the doors
  const doors = House.DOORS.filter(d => (d[0] === id || d[1] === id) && !(d[0] === 'stairs' && d[1] === 'landing'));
  // (windows on an outside back wall, and pictures on an inside one, in the stretches the doors, what hangs there and anything tall
  // against it leave free)
  const occ = [];
  for (const d of doors) if (Math.abs(d[3] - r.y) < 0.4) { const [px] = toPx(d[2], 0), half = X((d[4] || 1.2) / 2); occ.push([px - half - 8, px + half + 8]); }
  for (const f of House.FURNITURE[id] || []) if (f.y - r.y < 0.2 && ((H[f.kind] || 0) >= 1.1 || ['board', 'hooks', 'pans', 'stall', 'shower', 'stair', 'clock'].includes(f.kind))) occ.push([toPx(f.x, 0)[0] - 6, toPx(f.x + f.w, 0)[0] + 6]);
  occ.sort((a, z) => a[0] - z[0]);
  const runs = []; let at = PAD + 4;
  for (const [a, z] of occ) { if (a > at) runs.push([at, a]); at = Math.max(at, z); }
  if (w - PAD - 4 > at) runs.push([at, w - PAD - 4]);
  const PICTURES = !/bath|kitchen|scullery|bootroom/i.test(id);
  for (const [a, z] of runs) {
    const len = z - a;
    if (outsideBack(r) && len >= 50) { const n = Math.max(1, Math.floor((len + 40) / 115)); for (let k = 0; k < n; k++) window_(P, Math.round(a + len * (k + 0.5) / n - 17)); }
    else if (PICTURES && len >= 34) { const n = len > 170 ? 2 : 1; for (let k = 0; k < n; k++) picture_(P, Math.round(a + len * (k + 0.5) / n), (id.length + k + Math.round(a)) % 3); }
  }
  // doorways
  for (const d of doors) {
    const [, , dx, dy, dw = 1.2] = d, other = d[0] === id ? d[1] : d[0];
    if (d[5] && d[5].gate) continue;
    const [px, py] = toPx(dx, dy), half = X(dw / 2), outside = House.room(other) && House.room(other).kind !== 'in' && other !== 'barn';
    if (Math.abs(dy - r.y) < 0.4) {               // the back wall: a doorway, upright
      P.rect(px - half - 3, WALL - 66, half * 2 + 6, 66, M.doorFrame); P.rect(px - half, WALL - 63, half * 2, 63, outside ? M.glass : M.dark);
      if (outside) P.rect(px - half, WALL - 20, half * 2, 20, M.grass);
    } else if (Math.abs(dy - (r.y + r.h)) < 0.4) { // the front wall: a gap in the trim, a mat inside it
      P.rect(px - half, h - PAD, half * 2, PAD, M.dark); P.rect(px - half + 2, h - PAD - 7, half * 2 - 4, 6, M.mat); for (let x = px - half + 4; x < px + half - 3; x += 3) P.rect(x, h - PAD - 6, 1, 4, M.matLine);
    } else {                                       // a side wall: the doorway in the trim, and a threshold
      const left = Math.abs(dx - r.x) < 0.4, x = left ? 0 : w - PAD, hh = D(dw);
      P.rect(x, py - hh / 2, PAD, hh, M.dark); P.rect(left ? PAD : w - PAD - 5, py - hh / 2, 5, hh, M.mat);
    }
  }
  const props = [];
  for (const f of House.FURNITURE[id] || []) { const p = build(f, id, toPx); if (p) props.push(p); }
  if (id === 'stairs') for (const bch of House.BENCHES) props.push(build({ kind: 'bench', x: bch.x, y: bch.y, w: bch.w, h: bch.h }, 'stairs', toPx));
  // (the stairs, in the stairwell: the first flight and the half-landing, railed on their open side; the second flight along the back
  // wall, its closed side to you, its rail on top. On the landing, the balustrade round the well, open at the head of the stairs.)
  if (id === 'stairs') {
    const S = House.STAIR, Z = (x, y) => House.stairHeight(x, y) || 0, Y = y => toPx(0, y)[1];
    const xA = S.first.x, xB = S.second.x, xC = S.second.x + S.second.w, fA = S.first.y + S.first.h, fB = S.second.y + S.second.h;
    props.push(piece(toPx(xA, 0)[0] - 2, Y(S.half.y) - U(S.half_at + 1.2), toPx(xB, 0)[0] - toPx(xA, 0)[0] + 7, Y(fA) - Y(S.half.y) + U(S.half_at + 1.2) + 4, Y(fA), o => {
      stairField((x, y, hh, m) => o.rect(x, y, 1, hh, m), toPx, toM, xA, xB, 0, 0, false);
      rail(o, toPx, [[xB, fA], [xB, S.first.y], [xB, fB]], (x, y) => Z(x - 0.02, y));
    }));
    props.push(piece(toPx(xB, 0)[0] - 2, Y(S.second.y) - U(S.rise + 1.2), toPx(xC, 0)[0] - toPx(xB, 0)[0] + 6, Y(fB) - Y(S.second.y) + U(S.rise + 1.2) + 3, Y(fB), o => {
      stairField((x, y, hh, m) => o.rect(x, y, 1, hh, m), toPx, toM, xB, xC, 0, 0, false);
      rail(o, toPx, [[xB, fB], [xC, fB]], (x, y) => Z(Math.min(x + 0.02, xC - 0.02), y - 0.02));
    }));
  }
  if (wells.length) {
    const S = House.STAIR, ox = House.UP_X, xA = S.first.x + ox, xB = S.second.x + ox, xC = S.second.x + S.second.w + ox, fA = S.first.y + S.first.h, fB = S.second.y + S.second.h;
    for (const pts of [[[xA, fA], [xB, fA]], [[xB, fA], [xB, fB]], [[xB, fB], [xC, fB]]]) {
      const [L] = toPx(Math.min(pts[0][0], pts[1][0]), 0), [R] = toPx(Math.max(pts[0][0], pts[1][0]), 0), b = toPx(0, Math.min(pts[0][1], pts[1][1]))[1], fr = toPx(0, Math.max(pts[0][1], pts[1][1]))[1];
      props.push(piece(L - 3, b - U(1.0) - 5, R - L + 7, fr - b + U(1.0) + 7, fr + 1, o => rail(o, toPx, pts, () => 0, 0.95)));
    }
  }
  const out = { bg: Pix.toCanvas(Pix.render(P, mats), w, h), props: props.flat(), w, h, toPx, toM, wells };
  roomCache.set(id, out); return out;
}

// ── The grounds ──
let groundsCache = null;
const TOPM = 170;   // (room above the house's footprint for its south face and roof to stand up into)
function grounds() {
  if (groundsCache) return groundsCache;
  const fl = House.ROOMS.filter(r => r.floor === 0), gx = -1, W0 = Math.max(...fl.map(r => r.x + r.w)) + 2, H0 = Math.max(...fl.map(r => r.y + r.h)) + 1;
  const w = X(W0), h = TOPM + D(H0);
  const toPx = (x, y) => [(x - gx) * PXM, TOPM + y * DEP], toM = (px, py) => [gx + px / PXM, (py - TOPM) / DEP];
  const P = Pix.buffer(w, h);
  paintFloor(P, 'woods', 0, 0, w, h, 5);
  const outdoor = fl.filter(r => r.kind !== 'in' && r.id !== 'barn');
  for (const r of outdoor) { const [L, b] = toPx(r.x, r.y), [R, f] = toPx(r.x + r.w, r.y + r.h); paintFloor(P, floorOf(r.id), Math.round(L), Math.round(b), Math.round(R - L), Math.round(f - b), r.id.length * 13); }
  const props = [];
  for (const r of outdoor) for (const f of House.FURNITURE[r.id] || []) { const p = build(f, r.id, toPx); if (p) props.push(...[p].flat()); }
  // the walls and fences, standing up
  const bn0 = House.room('barn'), onBarn = (x, y) => (x === bn0.x || x === bn0.x + bn0.w) && y >= bn0.y && y <= bn0.y + bn0.h || (y === bn0.y || y === bn0.y + bn0.h) && x >= bn0.x && x <= bn0.x + bn0.w;
  const gates = House.DOORS.filter(d => d[0] === 'yard' && d[1] === 'garden');
  const runs = [];
  for (const bd of House.BOUNDS) {
    if (bd.kind === 'stone' && onBarn(bd.x1, bd.y1) && onBarn(bd.x2, bd.y2)) continue;     // (the barn's own walls: the building)
    // (the picket fence, in two runs either side of its gate)
    if (bd.kind === 'picket') { let x0 = Math.min(bd.x1, bd.x2); for (const g of gates.filter(g => Math.abs(g[3] - bd.y1) < 0.1).sort((a, b) => a[2] - b[2])) { runs.push(Object.assign({}, bd, { x1: x0, x2: g[2] - 0.5 })); x0 = g[2] + 0.5; } runs.push(Object.assign({}, bd, { x1: x0, x2: Math.max(bd.x1, bd.x2) })); continue; }
    runs.push(bd);
  }
  // (the garden gate: its two posts, capped, and the gate stood half open into the garden, its pickets apart)
  for (const g of gates) {
    const [hx, hy] = toPx(g[2] - 0.5, g[3]), [ex, ey] = toPx(g[2] + 0.02, g[3] + 0.5), [px2] = toPx(g[2] + 0.5, g[3]), hp = U(0.95);
    props.push(piece(hx - 4, hy - hp - 8, px2 - hx + 10, ey - hy + hp + 12, ey + 1, o => {
      for (const x of [hx - 2, px2 - 1]) { o.rect(x, hy - hp - 4, 4, hp + 4, M.picket); o.rect(x - 1, hy - hp - 6, 6, 3, M.picket); }
      for (let i = 0; i < 5; i++) { const t = (i + 0.7) / 5.4, x = hx + 1 + (ex - hx) * t, y = hy + (ey - hy) * t; o.rect(x, y - hp + 6, 2, hp - 6, M.picket); }
      for (const dy of [hp - 9, 10]) o.line(hx + 1, hy - dy, ex, ey - dy, M.rope);
    }));
  }
  for (const bd of runs) {
    const hm = bd.kind === 'stone' ? 2.0 : bd.kind === 'fence' ? 1.8 : 0.9, hp = U(hm);
    const [x1, y1] = toPx(Math.min(bd.x1, bd.x2), Math.min(bd.y1, bd.y2)), [x2, y2] = toPx(Math.max(bd.x1, bd.x2), Math.max(bd.y1, bd.y2));
    const along = Math.abs(x2 - x1) > Math.abs(y2 - y1), t = bd.kind === 'picket' ? 3 : 8;
    const L = along ? x1 : x1 - t / 2, R = along ? x2 : x1 + t / 2, b = along ? y1 - 4 : y1, f = along ? y1 + 2 : y2;
    props.push(piece(L - 2, b - hp - 4, R - L + 4, f - b + hp + 8, f, o => {
      if (bd.kind === 'picket') { for (let x = L; x < R; x += 5) o.rect(x, f - hp, 3, hp, M.picket); o.rect(L, f - hp + 5, R - L, 2, M.picket); o.rect(L, f - 8, R - L, 2, M.picket); return; }
      const top = bd.kind === 'stone' ? M.wallSTop : M.fenceTop, front = bd.kind === 'stone' ? M.wallS : M.fence;
      box(o, L, R, b, f, hp, top, front);
      if (along && bd.kind === 'stone') for (let r2 = 0, y = f - hp + 6; y < f - 2; r2++, y += 8) { o.rect(L, y, R - L, 1, M.stoneLine); for (let x = L + (r2 % 2) * 9; x < R; x += 18) o.rect(x, y, 1, 8, M.stoneLine); }
      if (along && bd.kind === 'fence') for (let x = L; x < R; x += 6) o.rect(x, f - hp, 1, hp, M.woodD);
    }));
  }
  // the iron gate in the west wall
  { const g = House.IRON_GATE, [px, py] = toPx(0, g.y); props.push(piece(px - 6, py - 30 - U(2.1), 12, 60 + U(2.1), py + 25, o => { o.rect(px - 5, py - 25 - U(2.0), 10, D(2.4) + U(2.0) - 8, M.gate); for (let y = py - 22 - U(2.0); y < py + 20; y += 6) o.rect(px - 4, y, 8, 1, M.ring); })); }
  // the buildings: the house, the scullery, the barn; their roofs and their south faces
  const building = (x0, y0, x1, y1, eaves, roofM, lineM, faceM, doorsAt, kind) => {
    const [L, b] = toPx(x0, y0), [R, f] = toPx(x1, y1), hp = U(eaves);
    return piece(L - 8, b - hp - 8, R - L + 16, f - b + hp + 12, f, o => {
      o.rect(L - 4, b - hp - 4, R - L + 8, f - b + 4, roofM);
      for (let r2 = 0, y = b - hp - 4; y < f - hp; r2++, y += 6) { o.rect(L - 4, y, R - L + 8, 1, lineM); for (let x = L - 4 + (r2 % 2) * 6; x < R + 4; x += 12) o.rect(x, y, 1, 6, lineM); }
      if (kind !== 'scullery') o.rect(L - 4, Math.round(b - hp + (f - b) / 2) - 1, R - L + 8, 3, M.ridge);
      if (kind === 'house') for (const cx of [L + 60, R - 90, (L + R) / 2]) box(o, cx, cx + 22, b - hp + (f - b) / 2 - 10, b - hp + (f - b) / 2 + 2, U(1.4), M.chimneyTop, M.chimney, false);
      o.rect(L, f - hp, R - L, hp, faceM);
      if (kind === 'barn') { for (let r2 = 0, y = f - hp + 4; y < f; r2++, y += 9) { o.rect(L, y, R - L, 1, M.stoneLine); for (let x = L + (r2 % 2) * 11; x < R; x += 22) o.rect(x, y, 1, 9, M.stoneLine); } }
      else { for (let y = f - hp + 8; y < f; y += 12) o.rect(L, y, R - L, 1, M.facadeLine); }
      o.rect(L, f - 4, R - L, 4, M.trim);
      // windows, upstairs and down, clear of the doors
      if (kind === 'house') for (let x = L + 30; x < R - 40; x += 70) {
        for (const wy of [f - 58]) if (!doorsAt.some(dx => Math.abs(dx - x - 14) < 40)) { o.rect(x, wy, 28, 34, M.frame); o.rect(x + 3, wy + 3, 22, 28, M.glass); o.rect(x + 13, wy + 3, 2, 28, M.frame); o.rect(x + 3, wy + 16, 22, 2, M.frame); }
      }
      if (kind === 'barn') for (const x of [L + 40, R - 70]) { o.rect(x, f - 70, 26, 22, M.woodD); o.rect(x + 3, f - 67, 20, 16, M.dark); }
      for (const dx of doorsAt) { o.rect(dx - X(0.7) - 3, f - 66, X(1.4) + 6, 66, M.doorFrame); o.rect(dx - X(0.7), f - 63, X(1.4), 63, M.wood); o.rect(dx - X(0.7) + 4, f - 58, X(1.4) - 8, 22, M.woodD); o.px(dx + X(0.5), f - 32, M.metal); }
    });
  };
  const house = fl.filter(r => r.kind === 'in' && r.id !== 'scullery');
  const hx0 = Math.min(...house.map(r => r.x)), hx1 = Math.max(...house.map(r => r.x + r.w)), hy1 = Math.max(...house.map(r => r.y + r.h));
  const houseDoors = House.DOORS.filter(d => (House.room(d[0]).kind === 'in') !== (House.room(d[1]).kind === 'in') && Math.abs(d[3] - hy1) < 0.4).map(d => toPx(d[2], 0)[0]);
  props.push(building(hx0, 0, hx1, hy1, 2.1, M.slate, M.slateLine, M.facade, houseDoors, 'house'));
  const sc = House.room('scullery'); props.push(building(sc.x, sc.y, sc.x + sc.w, sc.y + sc.h, 2.1, M.slate, M.slateLine, M.facade, [toPx(3, 0)[0]], 'scullery'));
  const bn = House.room('barn'); props.push(building(bn.x, bn.y, bn.x + bn.w, bn.y + bn.h, 2.1, M.tileR, M.tileRLine, M.stoneF, [], 'barn'));
  props.forEach(p => { p.building = p.h > 110; });   // (the buildings and the glasshouse: seen through when you're behind them)
  groundsCache = { bg: Pix.toCanvas(Pix.render(P, mats), w, h), props, w, h, toPx, toM };
  return groundsCache;
}
root.Art = { room, grounds, floorOf, PXM, DEP, WALL };
})(window);
