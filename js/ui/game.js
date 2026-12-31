// Linden Hold: the game (play.html). Top-down, at Subbi's pixel scale: you see the room you're in, at most your study's depth (10 m) by 16 m;
// a bigger room scrolls as you pass its middle, a smaller one sits in black. Outdoors the grounds are one view that follows you, the house
// and the barn under their roofs. Nobody on the estate has a phone: you, the Deputy, the cook and the Night Steward each have a palm-sized
// tablet. Pings and the staff's reports arrive as pages (Subbi's pager); opening the tablet pauses the clock. Conversations run at the
// correction speed. While you're asleep, or away on a day off you skip, the clock jumps forward, and what happened is waiting on the tablet.
(function () {
'use strict';
const { Sim, Bot, House, Content: C, Engine, Avatar, Pix, Spank, Guests, Figure, Icons, Sound, Dialogue, Talk } = window;
// (what's said on screen and nowhere else: its own dice, so the sim's stay the same)
const ur = { pick: l => l[Math.floor(Math.random() * l.length)], chance: p => Math.random() < p };
const $ = id => document.getElementById(id);
// (map.html: the house and grounds to walk round, and nobody in them: no sim, no clock, no tablet)
const WALK = document.body.classList.contains('walk');
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// ── The view: Subbi's 3/4 view (js/ui/art.js), 3 cm a pixel across and upright, 5 cm into the room: your study, whole, drawn at 1:1 and
// scaled up whole (a bigger room scrolls as you cross it, a smaller one sits in the dark) ──
const ART = window.Art, CW = ART.room('study').w, CH = ART.room('study').h;
const cv = $('view'), ctx = cv.getContext('2d');
cv.width = CW; cv.height = CH; ctx.imageSmoothingEnabled = false;
let S, A, speed = 1, held = false, keys = {}, live = null, last = performance.now(), frame = 0, zoom = 2;
let animT = 0;   // (real seconds the house has been running: the figures' work and glances, still while it's paused)
let note = null;   // (what you've just seen for yourself, across the top of the view a few seconds: a room looked over, someone sent back)
const NOTED = { inspect: 1, sentBack: 1, defied: 1, lying: 1, caught: 1, overheard: 1, told: 1, term: 1, intake: 1 };
let tabOpen = false, tab = 'pages', fileOf = null, pages = [], seenLog = 0, jumping = null, cam = { x: 0, y: 0 }, pic = null;
const WARDEN_LOOK = { skin: '#c98d68', hair: '#3a3a3e', hairStyle: 'short', eyes: '#4a3020', top: '#3a3a3e', bottoms: '#2a2a2e', shoes: '#2a201c', topStyle: 'long', bottomsStyle: 'trousers' };
const DEPUTY_LOOK = { skin: '#8d5a3c', hair: '#1a1416', hairStyle: 'short', eyes: '#3a2418', top: '#5a3a4a', bottoms: '#2a2a2e', shoes: '#2a201c', topStyle: 'long', bottomsStyle: 'trousers' };
const COOK_LOOK = { skin: '#e0b090', hair: '#6a4028', hairStyle: 'ponytail', eyes: '#3a4a2a', top: '#e8e0d0', bottoms: '#4a4a52', shoes: '#2a201c', topStyle: 'long', bottomsStyle: 'skirt' };
const NIGHT_STEWARD_LOOK = { skin: '#eec1a0', hair: '#8a8a92', hairStyle: 'bob', eyes: '#3a5a8a', top: '#4a5a3a', bottoms: '#3a3a3e', shoes: '#2a201c', topStyle: 'long', bottomsStyle: 'skirt' };

// ── Where things are ──
// Indoors: the house's rooms and the barn (a building, though it's in the grounds). Outdoors: the rest of the ground floor, one picture.
const indoor = id => { const r = House.room(id); return !!r && (r.kind === 'in' || id === 'barn'); };
const picFor = P => indoor(P.room) ? ART.room(P.room) : ART.grounds();
// The camera, in the picture's pixels: a picture smaller than the view sits in the middle of it; a bigger one follows you, edge to edge.
function camFor(P, pc) {
  const [px, py] = pc.toPx(P.x, P.y), ax = (len, view, at) => len <= view ? (len - view) / 2 : Math.max(0, Math.min(len - view, at - view / 2));
  return { x: Math.round(ax(pc.w, CW, px)), y: Math.round(ax(pc.h, CH, py - 30)) };
}
const sees = (P, e) => e && e.room && (indoor(P.room) ? e.room === P.room : !indoor(e.room) && House.room(e.room) && House.room(e.room).floor === 0);
const floorOf = id => ART.floorOf(id);
const INK = '#2a1a1e';

// ── Figures: Subbi's room sprites, at 1:1, walking as Subbi's do: a step every 14 cm of floor, facing the way they're mostly going (away
// up the picture, else towards you), mirrored when they're going left; sat side on in profile. On the stairs, lifted as high as they've
// climbed (or, on the landing, sunk into the well, and hidden by the floor in front of it). ──
const sprites = new Map();
function sprite(look, body, pose, facing, f, arms, flip) {
  const k = JSON.stringify([look, body, pose, facing, f, arms, flip ? 1 : 0]);
  if (!sprites.has(k)) { const s = Avatar.draw(look, { body, pose, facing, frame: f, arms, flip: !!flip }); sprites.set(k, { c: Pix.toCanvas(s.data, s.w, s.h), ax: s.ax, ay: s.ay }); if (sprites.size > 800) sprites.delete(sprites.keys().next().value); }
  return sprites.get(k);
}
const gaits = new Map();
function gait(key, e) {
  let G = gaits.get(key);
  if (!G) { G = { x: e.x, y: e.y, d: 0, hx: 1, dir: 'down' }; gaits.set(key, G); }
  const dx = e.x - G.x, dy = e.y - G.y, d = Math.hypot(dx, dy); G.x = e.x; G.y = e.y;
  if (d > 0.0005 && d < 2.5) {
    G.d += d; G.t = performance.now(); const sx = dx * ART.PXM, sy = dy * ART.DEP;
    G.dir = Math.abs(sx) > Math.abs(sy) ? (sx > 0 ? 'right' : 'left') : sy > 0 ? 'down' : 'up';
    if (Math.abs(sx) > 0.05) G.hx = sx > 0 ? 1 : -1;
  }
  return G;
}
// (how they're drawn: walking, or as they are, which way they face)
function stance(key, e, moving, pose, facing, arms) {
  const G = gait(key, e);
  if (moving || performance.now() - (G.t || 0) < 160) return { pose: 'walk', facing: G.dir === 'up' ? 'back' : 'front', flip: G.hx < 0, frame: Math.floor(G.d / 0.14) % 4 };
  if (facing === 'left' || facing === 'right') return { pose, facing: pose === 'sit' ? 'side' : 'front', flip: facing === 'left', frame: 0, arms };
  return { pose, facing: facing || 'front', flip: G.hx < 0, frame: 0, arms };
}
// (where they come in the drawing order: by where they stand; sat or lying, after what they're on; climbing, after the flight)
function atOf(e, pose) {
  let at = pic.toPx(e.x, e.y)[1] + 0.5;
  if (pose === 'sit' || pose === 'lie') {   // (on something: drawn after it, whatever stands in front of them)
    const on = (House.FURNITURE[e.room] || []).concat(e.room === 'stairs' ? House.BENCHES : []).find(f => f.kind !== 'rug' && e.x > f.x - 0.1 && e.x < f.x + f.w + 0.1 && e.y > f.y - 0.1 && e.y < f.y + f.h + 0.1);
    at = Math.max(at + 6, on ? pic.toPx(e.x, on.y + on.h)[1] + 1 + (e.y - on.y) * 0.01 : 0);
  }
  // (on the stairs: after them, the nearest part of them)
  return House.stairLift(e.x, e.y, e.room) > 0 ? Math.max(at, pic.toPx(e.x, House.STAIR.first.y + House.STAIR.first.h)[1] + 0.5) : at;
}
const SX = 1;      // (Subbi's room sprites at their own size, pixel for pixel, in a room drawn at Subbi's scale)
function figure(look, body, e, o = {}) {
  const [qx, qy] = pic.toPx(e.x, e.y), lift = Math.round(House.stairLift(e.x, e.y, e.room) * ART.PXM), px = Math.round(qx - cam.x), py = Math.round(qy - cam.y) - lift;
  ctx.save();
  const W = lift < 0 && pic.wells && pic.wells.find(w => e.x >= w.x - 0.05 && e.x <= w.x + w.w + 0.05 && e.y >= w.y - 0.05 && e.y <= w.y + w.h + 0.05);
  if (W) { ctx.beginPath(); ctx.rect(W.L - cam.x, -1e3, W.R - W.L, W.f - cam.y + 1e3); ctx.clip(); }
  if (o.pose === 'lie' || o.pose === 'over') {
    const sp = sprite(look, body, 'stand', 'front', 0), w = sp.c.width * SX, h = sp.c.height * SX;
    ctx.translate(px, py - 6); ctx.rotate(o.pose === 'lie' ? -Math.PI / 2 : Math.PI / 2.4); ctx.drawImage(sp.c, -w / 2, -h / 2, w, h); ctx.restore();
    return { px, py, top: py - w / 2 };
  }
  const sp = sprite(look, body, o.pose || 'stand', o.facing || 'front', o.frame || 0, o.arms, o.flip), w = sp.c.width * SX, h = sp.c.height * SX;
  if (!lift) { ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.beginPath(); ctx.ellipse(px, py, 9, 3, 0, 0, 7); ctx.fill(); }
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
  const moving = g.path.length > 0, B = S.player.busy;
  // (in the conversation, and while you decide, they stand at your desk: across it comes later)
  const pz = B && B.id === g.id && B.kind && !moving ? { pose: 'stand', facing: 'back' } : v.pose || { pose: 'stand' };
  const st = stance(g.id, g, moving, pz.pose === 'walk' ? 'stand' : pz.pose, pz.facing, pz.arms), seed = g.id.charCodeAt(g.id.length - 1) || 0;
  if (st.pose !== 'walk') {
    if (pz.work) st.frame = Math.floor(animT / 0.38 + seed) % 2;   // (at it: the arms working)
    if (pz.look) { const k = Math.floor(animT / 0.45 + seed) % 4; st.facing = k === 3 ? 'back' : 'front'; st.flip = k === 1; }   // (looking about them)
    // (a correction going on in the room: everyone else stops and looks)
    const cg = B && !B.kind && B.id !== g.id && S.guests.find(x => x.id === B.id);
    if (cg && cg.room === g.room && g.state !== 'correcting' && (st.pose === 'stand' || pz.work)) { st.pose = 'stand'; st.arms = undefined; st.facing = 'front'; st.flip = cg.x < g.x; st.frame = 0; }
  }
  const { px, py, top } = figure(g.look, g.body, g, st);
  if (v.wait) {
    const fr = Math.min(1, v.wait.mins / v.wait.of), y = top - 7;
    ctx.lineWidth = 2; ctx.strokeStyle = INK; ctx.beginPath(); ctx.arc(px, y, 5, 0, 7); ctx.stroke();
    ctx.strokeStyle = WAITC[v.wait.band]; ctx.beginPath(); ctx.arc(px, y, 5, -Math.PI / 2, -Math.PI / 2 + fr * Math.PI * 2); ctx.stroke(); ctx.lineWidth = 1;
  } else {
    const mood = v.markers.find(m => MOOD[m]);
    if (v.startled) { ctx.fillStyle = INK; ctx.fillRect(px - 2, top - 12, 5, 10); ctx.fillStyle = '#f2d24a'; ctx.fillRect(px - 1, top - 11, 3, 5); ctx.fillRect(px - 1, top - 5, 3, 2); }   // (they've seen you: straightening up)
    else if (mood) { ctx.fillStyle = INK; ctx.fillRect(px - 3, top - 9, 6, 6); ctx.fillStyle = MOOD[mood]; ctx.fillRect(px - 2, top - 8, 4, 4); }
    const tags = [];
    if (v.breach) tags.push(C.BREACHES[v.breach].label);
    if (v.report) tags.push(v.report.left > 0 ? Math.ceil(v.report.left) + 'm' : 'late!');
    else if (v.markers.includes('owed')) tags.push('!');
    if (tags.length) label(tags.join(' · '), px, top - 12, v.report && v.report.left <= 0 ? '#fff' : INK, v.report && v.report.left <= 0 ? '#c8443a' : '#fbf3e4');
  }
  label(g.name, px, py + 10, '#fbf3e4', 'rgba(36,24,32,0.55)');
}
// (what someone's on, when they're still: a chair or a bench, sat, facing as it faces; a bed, lying)
function restOn(e) {
  const f = (House.FURNITURE[e.room] || []).concat(e.room === 'stairs' ? House.BENCHES.map(b => Object.assign({ kind: 'bench' }, b)) : [])
    .find(f => ['chair', 'armchair', 'bench', 'stool', 'bed'].includes(f.kind) && e.x > f.x && e.x < f.x + f.w && e.y > f.y && e.y < f.y + f.h + 0.06);
  if (!f) return null;
  if (f.kind === 'bed') return { pose: 'lie' };
  return { pose: 'sit', facing: f.face === 'left' || f.face === 'right' || f.face === 'back' ? f.face : 'front' };
}
function drawStaff(look, body, e, name, col, pose, facing) {
  const mv = e.path && e.path.length > 0, on = !mv && !pose ? restOn(e) : null;
  if (on) { pose = on.pose; facing = on.facing; }
  const { px, py } = figure(look, body, e, stance(name, e, mv, pose || 'stand', facing));
  label(name, px, py + 10, col, 'rgba(36,24,32,0.7)');
}

// ── A frame ──
function draw() {
  const P = S.player, v = WALK ? { guests: [], player: { pose: { pose: 'stand' } } } : Sim.view(S), vs = Object.fromEntries(v.guests.map(x => [x.id, x]));
  pic = picFor(P); cam = camFor(P, pic);
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, CW, CH);
  const inside = indoor(P.room);
  ctx.drawImage(pic.bg, -cam.x, -cam.y);
  ctx.save(); ctx.beginPath(); ctx.rect(-cam.x, -cam.y, pic.w, pic.h); ctx.clip();
  // The furniture and whoever's here, back to front (by where each stands on the floor); a building you're behind, seen through.
  const people = [], [ppx, ppy] = pic.toPx(P.x, P.y);
  if (!WALK) messOf(v, P, inside, people);
  for (const p of pic.props) people.push({ at: p.at, f: () => {
    const behind = !inside && p.building && ppy < p.at && ppy > p.y && ppx > p.x && ppx < p.x + p.w;
    if (behind) ctx.globalAlpha = 0.4; ctx.drawImage(p.c, p.x - cam.x, p.y - cam.y); ctx.globalAlpha = 1;
  } });

  for (const g of S.guests) if (g.present && vs[g.id] && sees(P, g)) people.push({ at: atOf(g, vs[g.id].pose && vs[g.id].pose.pose), f: () => drawGuest(vs[g.id], g) });
  const K = S.cook; if (!K.away && sees(P, K)) people.push({ at: atOf(K, !(K.path && K.path.length) && restOn(K) ? restOn(K).pose : null), f: () => drawStaff(COOK_LOOK, 'f', K, K.who === 'relief' ? 'Relief cook' : 'Cook', '#e8d8a0') });
  const St = S.steward; if (sees(P, St)) people.push({ at: atOf(St, St.asleep ? 'lie' : !(St.path && St.path.length) && restOn(St) ? restOn(St).pose : null), f: () => drawStaff(NIGHT_STEWARD_LOOK, 'f', St, St.on ? 'Night Steward' + (St.asleep ? ' (asleep)' : '') : 'Night Steward (off)', '#9ab0e8', St.asleep ? 'lie' : null) });
  if (S.deputy.on && sees(P, S.deputy)) people.push({ at: atOf(S.deputy, S.deputy.room === 'study' && !S.deputy.path.length ? 'sit' : null), f: () => drawStaff(DEPUTY_LOOK, 'm', S.deputy, 'Deputy', '#d8a0c0', S.deputy.room === 'study' && !S.deputy.path.length ? 'sit' : null, 'left') });
  if (P.who === 'warden') { const pp = v.player.pose, pose = pp.pose === 'lie' || pp.pose === 'sit' ? pp.pose : 'stand'; people.push({ at: atOf(P, P.path.length ? null : pose), f: () => {
    const { px, py } = figure(WARDEN_LOOK, 'm', P, stance('warden', P, P.path.length > 0, pose, pp.facing));
    ctx.strokeStyle = '#e8b84a'; ctx.beginPath(); ctx.ellipse(px, py, 11, 4, 0, 0, 7); ctx.stroke();
  } }); }
  people.sort((a, b) => a.at - b.at).forEach(p => p.f());
  ctx.restore();
  if (!WALK) drawBubbles();
  // (the doorways' signs: where each goes)
  for (const d of doorsOf(P.room)) { const [qx, qy] = signAt(d), x = qx - cam.x, y = qy - cam.y; if (x > -20 && x < CW + 20 && y > -10 && y < CH + 10) label('› ' + d.label, Math.max(30, Math.min(CW - 30, x)), Math.max(10, Math.min(CH - 4, y + 3)), '#3a2228', '#f2e2c4'); }
  if (note && animT < note.until) {
    ctx.font = "8px 'Subbi Pixel', monospace"; const words = note.text.split(' '), lines = [''], max = CW - 24;
    for (const w of words) { const t = lines[lines.length - 1] ? lines[lines.length - 1] + ' ' + w : w; if (ctx.measureText(t).width > max) lines.push(w); else lines[lines.length - 1] = t; }
    const h = lines.length * 10 + 6; ctx.fillStyle = 'rgba(36,24,32,0.82)'; ctx.fillRect(8, 6, CW - 16, h); ctx.fillStyle = '#fbf3e4'; lines.forEach((t, i) => ctx.fillText(t, 12, 15 + i * 10));
  }
  // Night: lamplight indoors, dark outdoors.
  const tod = S.t % 86400, dark = tod >= 21 * 3600 || tod < 6.5 * 3600;
  if (dark) { ctx.fillStyle = inside ? 'rgba(20,16,40,0.28)' : 'rgba(10,12,36,0.55)'; ctx.fillRect(0, 0, CW, CH); }
}
// ── The work, to be seen: a room's mess (Sim's S.mess, 0–1) as smudges on its floor (leaves and weeds outdoors), and dishes or laundry
// waiting on its counters. It thins as they work, and thickens after meals, the morning, and the hours. ──
const smudges = new Map();
function spotsOf(room) {
  if (smudges.has(room)) return smudges.get(room);
  const r = House.room(room), rng = Engine.Rng.create([...room].reduce((a, c) => a * 31 + c.charCodeAt(0) >>> 0, 7)), out = [];
  for (let i = 0; i < 80 && out.length < 18; i++) { const x = r.x + 0.4 + rng.next() * (r.w - 0.8), y = r.y + 0.6 + rng.next() * (r.h - 1.0); if (House.isOpen(x, y) && House.at(x, y) === room) out.push({ x, y, k: rng.next() }); }
  smudges.set(room, out); return out;
}
const PILE = { sink: 'dishes', worktop: 'dishes', table: 'dishes', range: 'pans', copper: 'laundry', sinks: 'laundry', mangle: 'laundry', ironing: 'laundry' };
function messOf(v, P, inside, people) {
  const rooms = inside ? [P.room] : Object.keys(v.mess).filter(id => House.room(id) && !indoor(id));
  for (const id of rooms) {
    const m = v.mess[id]; if (m == null) continue;
    const out = !indoor(id), n = Math.round(m * 18);
    for (const s of spotsOf(id).slice(0, n)) {
      const [x, y] = pic.toPx(s.x, s.y), px = Math.round(x - cam.x), py = Math.round(y - cam.y);
      if (out) { ctx.fillStyle = s.k < 0.5 ? '#6a7a3a' : '#8a6a3a'; ctx.fillRect(px, py, 2, 1); ctx.fillRect(px + 3, py + 1, 1, 1); ctx.fillRect(px - 2, py + 1, 2, 1); }
      else { ctx.fillStyle = 'rgba(70,48,32,0.22)'; ctx.beginPath(); ctx.ellipse(px, py, 4 + s.k * 4, 1.5 + s.k, 0, 0, 7); ctx.fill(); ctx.fillStyle = 'rgba(60,40,28,0.35)'; ctx.fillRect(px + 2, py, 1, 1); }
    }
    if (m < 0.3) continue;
    // (what's waiting on the counters: at each place of work there's a counter, a pile, as much as there's left to do)
    for (const u of House.USES.filter(u => u.room === id && u.use === 'work' && PILE[u.at])) {
      const cy = u.facing === 'front' ? u.y + 0.45 : u.y - 0.45, f = (House.FURNITURE[id] || []).find(f => u.x > f.x && u.x < f.x + f.w && cy > f.y - 0.1 && cy < f.y + f.h + 0.1); if (!f) continue;
      const [x, y0] = pic.toPx(u.x, f.y + f.h / 2), top = Math.round(y0 - (f.kind === 'table' ? 0.75 : 0.9) * ART.PXM - cam.y), px = Math.round(x - cam.x), kind = PILE[u.at], heap = m > 0.6 ? 2 : 1;
      people.push({ at: pic.toPx(0, f.y + f.h)[1] + 0.6, f: () => {
        for (let i = 0; i < heap; i++) {
          const hx = px - 6 + i * 9;
          if (kind === 'laundry') { ctx.fillStyle = INK; ctx.fillRect(hx - 1, top - 6, 10, 6); ctx.fillStyle = ['#c8d0e0', '#d8b8a8', '#b8c8b0'][i % 3]; ctx.fillRect(hx, top - 5, 8, 4); ctx.fillStyle = '#e8e8f0'; ctx.fillRect(hx + 1, top - 5, 3, 1); }
          else if (kind === 'pans') { ctx.fillStyle = INK; ctx.fillRect(hx - 1, top - 5, 9, 5); ctx.fillStyle = '#5a5a62'; ctx.fillRect(hx, top - 4, 7, 3); }
          else for (let k = 0; k < 3; k++) { ctx.fillStyle = INK; ctx.fillRect(hx - 1, top - 2 - k * 2, 9, 2); ctx.fillStyle = '#f0ece4'; ctx.fillRect(hx, top - 2 - k * 2, 7, 1); }
        }
      } });
    }
  }
}
// Where a doorway's sign goes: over a doorway in the back wall, the house's door in its south face, beside one in a side wall.
function signAt(d) {
  const [x, y] = pic.toPx(d.x, d.y), r = House.room(S.player.room);
  if (!indoor(S.player.room)) return [x, y - (House.room(d.to) && House.room(d.to).kind === 'in' ? 70 : 74)];
  if (Math.abs(d.y - r.y) < 0.4) return [x, y - 68];
  return [x, y];
}
// The doorways out of a room: as many as lead somewhere, the stairs by their foot or head.
function doorsOf(id) {
  if (!indoor(id)) return House.DOORS.filter(d => !indoor(d[0]) !== !indoor(d[1])).map(d => { const inn = indoor(d[0]) ? d[0] : d[1]; return { x: d[2], y: d[3], to: inn, label: House.room(inn).label }; }).filter(d => !(House.DOORS.find(x => (x[0] === d.to || x[1] === d.to) && x[5] && x[5].gate)));
  const out = [];
  for (const d of House.DOORS) {
    if (d[0] !== id && d[1] !== id) continue;
    const to = d[0] === id ? d[1] : d[0];
    if (d[5] && d[5].gate) continue;
    if (d[0] === 'stairs' && d[1] === 'landing') { const p = id === 'stairs' ? { x: House.STAIR_FOOT.x, y: 3.4 } : House.STAIR_HEAD; out.push({ x: p.x, y: p.y, to, label: id === 'stairs' ? 'Upstairs' : 'Downstairs' }); continue; }
    out.push({ x: d[2], y: d[3], to, label: indoor(to) ? House.room(to).label : 'Outside' });
  }
  return out;
}
function through(d) {
  const r = House.room(d.to); if (!r) return;
  let pt;
  if (d.label === 'Upstairs') pt = { x: House.STAIR_HEAD.x, y: House.STAIR_HEAD.y + 1, room: 'landing' };
  else if (d.label === 'Downstairs') pt = { x: House.STAIR_FOOT.x, y: House.STAIR_FOOT.y - 0.5, room: 'stairs' };
  else { const cx = Math.max(r.x + 0.6, Math.min(r.x + r.w - 0.6, d.x)), cy = Math.max(r.y + 0.6, Math.min(r.y + r.h - 0.6, d.y)); const p = House.openNear(cx, cy, d.to); pt = { x: p.x, y: p.y, room: p.room || d.to }; }
  A.goTo(pt);
}

// ── The HUD ──
function hud() {
  const v = Sim.view(S), P = S.player;
  $('when').textContent = v.clock;
  const doing = P.asleep ? 'asleep' : P.lunch ? 'at lunch' : P.busy ? (P.busy.kind === 'hearing' ? 'talking it over' : P.busy.kind === 'decide' ? 'deciding' : P.busy.kind === 'after' ? 'aftercare' : P.busy.kind === 'talk' ? 'talking' : 'busy') : '';
  $('block').textContent = v.block + (doing ? ' · you: ' + doing : '') + (held ? ' · paused' : '') + (P.busy && !held ? ' · slowed' : '');
  $('where').textContent = indoor(P.room) ? House.room(P.room).label : 'The grounds' + (House.room(P.room) ? ' · ' + House.room(P.room).label : '');
  const n = pages.filter(p => !p.read).length; $('unread').textContent = n ? n : ''; $('pager').classList.toggle('lit', n > 0);
  talk(v); talkRun(v); afterTalk(v); chatterIn(v);
}

// ── Pages: the bracelets and the staff's tablets, as they come ──
const PAGED = { ping: 'Bracelet', cook: 'Cook', deputy: 'Deputy', night: 'Night Steward', staff: 'Staff', decide: 'Deputy', answered: 'Deputy', rise: 'Morning', arrived: 'The house', departed: 'The house', left: 'The house', leaving: 'The house', verdict: 'The licence' };
function pageLog() {
  const L = S.log;
  if (seenLog > L.length) seenLog = 0;
  for (; seenLog < L.length; seenLog++) {
    const l = L[seenLog];
    if (NOTED[l.kind] && !jumping && !l.quiet && (l.kind !== 'sentBack' || /^You /.test(l.text))) note = { text: l.text, until: animT + (l.kind === 'inspect' ? 7 : 4) };
    if (!PAGED[l.kind]) continue;
    if (l.kind === 'ping' && /^Night Steward/.test(l.text)) { if (jumping) jumping.lines.push(l); continue; }
    if (l.kind === 'decide' && !/Deputy/.test(l.text)) continue;
    if (l.kind === 'answered' && !/Deputy/.test(l.text)) continue;
    if (jumping) { jumping.lines.push(l); continue; }
    if (l.kind === 'verdict') setTimeout(() => openTablet('house'), 50);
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
const TABS = [['pages', 'Pages'], ['bracelets', 'Bracelets'], ['bench', 'Bench'], ['today', 'Today'], ['rota', 'Rota'], ['guests', 'Guests'], ['house', 'Standing'], ['saves', 'Saves']];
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
    h += q.length ? q.map(g => `<div class="rowi"><b>${esc(g.name)}</b>${g.wait && g.wait.kind ? `<span class="dim">${{ intake: 'their intake', review: 'their review', leaving: 'to say goodbye' }[g.wait.kind]}</span>` : g.wait ? `<span class="bar"><i style="width:${Math.min(100, 100 * g.wait.mins / g.wait.of)}%;background:${WAITC[g.wait.band]}"></i></span><span>${Math.round(g.wait.mins)} min</span>` : `<span>${esc(g.state)}</span>`}${g.wait ? `<button class="btn mini" data-serve="${g.id}" ${inSuite && !S.player.busy ? '' : 'disabled title="From your study"'}>See now</button>` : ''}</div>`).join('') : '<p class="dim">Nobody.</p>';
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
    if (v.sunday) h += `<h3>Changeover</h3><p>Leaving today (to see you from 16:00, gone by 17:00): ${v.sunday.leaving.length ? v.sunday.leaving.map(esc).join(', ') : 'nobody'}. Intakes still to do: ${v.sunday.intakes.length ? v.sunday.intakes.map(esc).join(', ') : 'none'}.</p>`;
    const ending = S.guests.filter(g => g.present && g.term && g.term.ends - S.day <= 14 && g.term.ends > S.day).map(g => `${esc(g.name)} (${g.term.ends - S.day <= 7 ? 'this Sunday' : 'in a fortnight'})`);
    if (ending.length) h += `<p>Terms ending soon: ${ending.join(', ')}. Reviews are two weeks before, at the Sunday Reckoning.</p>`;
  } else if (tab === 'house') {
    const d = v.today, avg = S.standing.length ? Math.round(S.standing.slice(-7).reduce((a, x) => a + x, 0) / Math.min(7, S.standing.length)) : null;
    const V = S.verdict, wk = Math.max(0, 56 - S.day);
    h = (V ? `<div class="panel verdict"><h3>The season's review: ${V.score}</h3><p>The licence is <b>${V.level === 'renewed' ? 'renewed' : V.level === 'conditions' ? 'renewed, with conditions' : 'revoked'}</b>. ${V.completed} finished their terms (${V.well} settled); ${V.left} walked out.</p><p class="dim">The house runs on.</p></div>` : `<p class="dim">The licence is reviewed at the end of the season: day 56, ${wk ? wk + ' days from now' : 'today'}. ${Sim.SEASON.renew} or more renews it; ${Sim.SEASON.conditions} renews it with conditions; under that, it's revoked.</p>`) +
      `<p>Finished their terms: <b>${S.completed.length}</b> (${S.completed.filter(c => c.well).length} settled) · walked out: <b>${S.left.length}</b></p>` +
      `<h3>The house's standing: ${avg == null ? '—' : avg}</h3><p class="dim">The last seven days. It rises as the guests' habits settle and the breaches thin out (a newcomer counts for less until they've had a fortnight).</p>` +
      [['Breaches', d.breaches.minor + d.breaches.moderate + d.breaches.serious], ['Caught', d.caught], ['Owned up', d.confessions], ['Passing smacks', d.smacks], ['Fair / too light / too hard', `${d.fair} / ${d.under} / ${d.over}`], ['Punishments set / done / dodged', `${d.sanctions} / ${d.sanctionsDone} / ${d.dodged}`], ['Aftercare given', d.aftercare], ['Undisciplined', d.undisciplined]].map(([k, x]) => `<div class="rowi"><span>${k}</span><b>${x}</b></div>`).join('');
  } else if (tab === 'saves') {
    h = `<p class="dim">The house saves itself every minute, and when you leave the page. Three slots of your own besides, kept in this browser.</p>` +
      SLOTS.map(k => { const m = saveInfo(k);
        return `<div class="slot"><div><b>${k === 'auto' ? 'Autosave' : 'Slot ' + k}</b> ${m ? `${esc(m.clock)} <span class="dim">· saved ${ago(m.at)}</span>` : '<span class="dim">Empty</span>'}</div><div>` +
          (k !== 'auto' ? `<button class="btn mini" data-save="${k}" ${canSave() ? '' : 'disabled'}>${m ? 'Save over' : 'Save here'}</button>` : '') +
          (m ? `<button class="btn mini" data-load="${k}">${loadArm === k ? 'Sure? Load' : 'Load'}</button>` : '') + (m && k !== 'auto' ? `<button class="btn mini" data-del="${k}">Delete</button>` : '') + '</div></div>'; }).join('');
  }
  sc.innerHTML = h;
  for (const b of sc.querySelectorAll('[data-file]')) b.onclick = () => { tab = 'guests'; fileOf = b.dataset.file; renderTablet(); };
  for (const b of sc.querySelectorAll('[data-save]')) b.onclick = () => { saveTo(b.dataset.save); renderTablet(); };
  for (const b of sc.querySelectorAll('[data-del]')) b.onclick = () => { try { localStorage.removeItem(SAVE + b.dataset.del); } catch (e) { /* (storage unavailable) */ } renderTablet(); };
  for (const b of sc.querySelectorAll('[data-load]')) b.onclick = () => { if (loadArm !== b.dataset.load) { loadArm = b.dataset.load; renderTablet(); return; } loadArm = null; loadFrom(b.dataset.load); closeTablet(); };
  for (const b of sc.querySelectorAll('[data-check]')) b.onclick = () => { A.check(b.dataset.check); renderTablet(); };
  for (const b of sc.querySelectorAll('[data-serve]')) b.onclick = () => { closeTablet(); correct(b.dataset.serve, 'serve'); };
  for (const b of sc.querySelectorAll('[data-appt]')) b.onclick = () => { A.appoint(fileOf, +b.dataset.appt); renderTablet(); };
  for (const b of sc.querySelectorAll('[data-tonight]')) b.onclick = () => { A.writeUp(fileOf); renderTablet(); };
  for (const b of sc.querySelectorAll('[data-sanction]')) b.onclick = () => { A.sanction(fileOf, b.dataset.sanction); renderTablet(); };
  for (const b of sc.querySelectorAll('[data-back]')) b.onclick = () => { fileOf = null; renderTablet(); };
}
// A guest's file: their Accord, what they owe, the bracelet, and what you can set from here (appointments, tonight, a punishment).
function guestFile(id) {
  const g = S.guests.find(x => x.id === id && x.present); if (!g) return '<p class="dim">Gone: their term over, or they walked out.</p><button class="btn mini" data-back>‹ Back</button>';
  const owed = g.owed.length > 0, free = owed && g.state === 'routine' && !g.sanction, tod = S.t % 86400, word = x => x >= 0.8 ? 'settled' : x >= 0.55 ? 'coming on' : x >= 0.3 ? 'shaky' : 'poor';
  let h = `<button class="btn mini" data-back>‹ Back</button><h3>${esc(g.name)} ${esc(g.surname)}, ${g.age}</h3>`;
  h += `<p>${esc(C.STREAMS[g.stream].label)} · ${esc(C.TRAITS[g.trait].label)} · team: ${esc(g.team ? C.TEAMS[g.team].label : '—')}</p>`;
  if (g.term) h += `<p><b>Term:</b> ${g.term.weeks} weeks, to ${esc(C.WEEK ? 'Sunday' : '')} day ${g.term.ends}${g.term.extended ? ` (extended ${g.term.extended}×)` : ''}; ${Math.max(0, Math.ceil((g.term.ends - S.day) / 7))} weeks left.${g.welcome && g.welcome.done && !g.welcome.missed && g.welcome.day != null && g.notes ? ` Induction: ${g.welcome.band ? Engine.BANDS[g.welcome.band].label : 'none'}.` : ''}</p>`;
  if (g.notes && g.notes.length) h += `<p><b>At intake they said:</b></p>${g.notes.slice(0, 5).map(n => `<p class="say">“${esc(n.text)}”</p>`).join('')}`;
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
  const kind = live ? null : v.hearing ? 'hearing' : v.decide ? 'decide' : null;   // (aftercare: afterTalk)
  const ac = v.account, key = kind && g ? kind + ':' + g.id + (ac ? ':' + ac.state + ac.pressed + ac.log + (ac.said || '') : '') : '';
  if (!key) { T.hidden = true; talkKey = ''; return; }
  if (key === talkKey) return;
  talkKey = key; T.hidden = false; T.innerHTML = '';
  T.appendChild(portrait(g, kind === 'after' ? 'soft' : g.stats.defiance > 0.5 ? 'neutral' : 'shy'));
  const box = document.createElement('div'); box.className = 'words'; T.appendChild(box);
  // (what they say for themselves, and what you make of it: accept it, press them once, or check the bracelet's log)
  const said = () => !ac ? '' : `<p class="say">“${esc(ac.text)}”</p>` + (ac.said ? `<p class="dim">${esc(ac.said)}</p>` : '') +
    (ac.state === 'open' ? `<div class="row"><button class="btn" data-ask="accept">Accept it</button><button class="btn" data-ask="press" ${ac.pressed ? 'disabled' : ''}>Press them</button>${ac.log ? '<button class="btn" data-ask="log">Check the bracelet log</button>' : ''}</div>`
      : `<p class="dim">${{ caught: 'A lie, and owned: a band more.', believed: 'You take their word for it.', excused: 'A fair excuse: a band less.', heard: 'Heard.' }[ac.state] || ''}</p>`);
  const wire = () => { for (const b of box.querySelectorAll('[data-ask]')) b.onclick = () => { A.ask(g.id, b.dataset.ask); talkKey = ''; }; };
  if (kind === 'hearing') {
    box.innerHTML = `<b>${esc(g.name)}</b>, across your desk. <p>You go over it: ${g.owed.map(o => esc(C.BREACHES[o.key].label.toLowerCase())).join('; ')}. What do they have to say for themselves?</p>` + said();
    wire();
  } else if (kind === 'decide') {
    const d = v.decide, opts = [['spank', 'A spanking']].concat(['word', 'corner', 'lines', 'chore', 'early'].map(k => [k, C.SANCTIONS[k].label]));
    box.innerHTML = said() + `<b>${esc(d.name)}</b> <p>${d.owed.map(o => `${esc(o.label)} (${Engine.BANDS[o.band].label})`).join('; ')}. It needs <b>${Engine.BANDS[d.band].label}</b>; the house's usual would be ${d.usual === 'spank' ? 'a spanking' : esc(C.SANCTIONS[d.usual].label.toLowerCase())}.</p><div class="row">${opts.map(([k, l]) => `<button class="btn${k === 'spank' ? ' go' : ''}" data-k="${k}" title="${k === 'spank' ? '' : esc(C.SANCTIONS[k].blurb)}">${esc(l)}</button>`).join('')}</div>`;
    wire();
    for (const b of box.querySelectorAll('[data-k]')) b.onclick = () => {
      if (b.dataset.k === 'spank') S.player.busy.live = !!Spank;
      A.decide(d.id, b.dataset.k); talkKey = '';
    };
  }
}
// Aftercare, as a conversation: how they are (by how it went: v.afterQ), what you say (which is what aftercare it is: Talk.AFTER), and theirs.
let afterRun = null;
function afterTalk(v) {
  const id = live ? null : v.after;
  if (!id) { if (afterRun && !v.after) { afterRun.D.close(); afterRun = null; } return; }
  if (afterRun && afterRun.id === id) return;
  const g = S.guests.find(x => x.id === id); if (!g || !Dialogue || !Talk) return;
  const D = Dialogue.create(lookOf(g)), run = afterRun = { id, D }, q = v.afterQ || 'fair', T = Talk.AFTER;
  (async () => {
    await D.line({ who: 'sub', text: Talk.say(T.theirs[q], g, ur), expr: q === 'over' ? 'crying' : q === 'word' ? 'sad' : Talk.tier(g) === 'defiant' ? 'sulk' : 'sad' }, 'choices');
    const opts = T.choices.filter(o => !o.accord || g.accord[o.accord]);
    const o = await D.choose(opts);
    if (afterRun !== run) return;
    await D.line({ who: 'you', text: o.label, react: o.k === 'held' ? 'tender' : 'neutral' }, 'click');
    if (afterRun !== run) return;
    await D.line({ who: 'sub', text: Talk.say(T.reply[o.k], g, ur), expr: o.k === 'held' || o.k === 'kind' ? 'tender' : o.k === 'none' ? 'sulk' : 'neutral' }, 'click');
    if (afterRun !== run) return;
    A.after(id, o.kinds);
    D.close(); afterRun = null;
  })();
}

// ── Conversations (Sim's talk: a guest, or one of the staff): their lines, then your choices; what you chose is said, and the next of
// it plays. Done, a tap closes it (A.say('end')). ──
let convo = null;
const STAFF_LOOK = { cook: () => ({ look: COOK_LOOK, body: 'f' }), steward: () => ({ look: NIGHT_STEWARD_LOOK, body: 'f' }), deputy: () => ({ look: DEPUTY_LOOK, body: 'm' }) };
function lookOf(g) { return { name: g.name, look: Engine.Sub.create({ name: g.name, age: g.age, look: g.look }).look, body: g.body, expr: 'neutral' }; }
function talkRun(v) {
  const t = live ? null : v.talk;
  if (!t || !Dialogue) { if (convo) { convo.D.close(); convo = null; } return; }
  const key = t.id + ':' + t.topic;
  if (!convo || convo.key !== key) {
    if (convo) convo.D.close();
    const g = t.staff ? null : S.guests.find(x => x.id === t.id), who = g ? lookOf(g) : Object.assign({ name: t.name, expr: 'neutral' }, STAFF_LOOK[t.staff]());
    convo = { key, n: 0, D: Dialogue.create(who), echo: null };
  }
  if (convo.n === t.n || convo.running) return;
  const c = convo; c.n = t.n; c.running = true;
  (async () => {
    const lines = (c.echo ? [{ who: 'you', text: c.echo }] : []).concat(t.lines); c.echo = null;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i], lastHold = i === lines.length - 1 && !t.done ? 'choices' : 'click';
      await c.D.line({ who: l.who === 'you' ? 'you' : 'sub', text: l.text, expr: l.expr }, lastHold);
      if (convo !== c) return;
    }
    if (t.done) { if (!lines.length) await c.D.say('…'); c.running = false; if (convo === c) A.say('end'); return; }
    const o = await c.D.choose(t.choices, null, t.prompt);
    if (convo !== c) return;
    c.echo = o.act ? null : o.label; c.running = false; A.say(o.k);
  })();
}

// ── Corrections: Subbi's scene, full screen, in this room and where you've put them ──
const SEAT = label => /bench/i.test(label || '') ? 'bench' : /bed/i.test(label || '') ? 'bed' : 'chair';
// (here: where you chose, the room's chair or its table, or your study; you both walk there, and the scene opens when you're both there:
// arrived(). An appointment starts with a conversation; the scene comes after.)
function correct(id, how, place) {
  const g = S.guests.find(x => x.id === id); if (!g) return;
  if (how === 'here') A.here(id, { live: !!Spank, place }); else A.serve(id, { live: !!Spank });
}
const walking = () => { const B = S.player.busy, g = B && !B.kind && B.until == null && S.guests.find(x => x.id === B.id); return !!g && (S.player.path.length > 0 || g.path.length > 0); };
function arrived() {
  const B = S.player.busy; if (live || jumping || !Spank || !B || B.kind || B.until != null) return;
  const g = S.guests.find(x => x.id === B.id); if (!g || S.player.path.length || g.path.length) return;
  if (B.x && B.x.induction || !Dialogue || !Talk) { scene(g); return; }
  if (B.pre || preRun) return;
  // (before it begins: they say something; you explain it, ask them why, or say nothing; they answer; then it begins)
  const D = Dialogue.create(lookOf(g)), run = preRun = { id: g.id }, rule = C.RULES && C.RULES[C.BREACHES[B.c.key].rule], T = Talk.PRE;
  (async () => {
    await D.line({ who: 'sub', text: Talk.say(T.arrive, g, ur), expr: Talk.tier(g) === 'defiant' ? 'defiant' : 'sad' }, 'choices');
    const o = await D.choose(T.choices);
    A.words(g.id, o.k);
    if (o.k !== 'none') await D.line({ who: 'you', text: Talk.fill(T.you[o.k], { rule: (rule && rule.label || C.BREACHES[B.c.key].label).toLowerCase() }) }, 'click');
    await D.line({ who: 'sub', text: Talk.say(T.reply[o.k], g, ur), expr: Talk.tier(g) === 'defiant' ? 'sulk' : 'sad' }, 'click');
    D.close(); preRun = null;
    const B2 = S.player.busy; if (B2 && B2.id === run.id && !B2.kind && B2.until == null) scene(g);
  })();
}
let preRun = null;
function scene(g) {
  const id = g.id; live = id; $('convo').hidden = true; $('radial').hidden = true;
  const c = S.player.busy.c, st = Sim.view(S).player.station, room = (st && st.room) || S.player.room;
  const setting = { floor: { boards: 'boards', flags: 'flags', tiles: 'flags', grass: 'grass', gravel: 'earth', earth: 'earth', woods: 'grass' }[floorOf(room)], seat: SEAT(st && st.otk), over: st && st.over ? (/desk/i.test(st.over) ? 'desk' : 'table') : null };
  Spank.open({ look: Engine.Sub.create({ name: g.name, age: g.age, look: g.look }).look, body: g.body, profile: g.profile, rel: Guests.rel(g), marks: {},
    rng: Engine.Rng.create((S.t * 31 + 7) >>> 0), name: g.name, word: 'Red', scale: 1, hideMarks: false, still: false, setting,
    clothes: { top: 'down', bottoms: g.accord.bare ? 'down' : 'up', under: g.accord.bare ? 'down' : 'up' },
    voice: Talk ? { you: k => Talk.SCENE.you[k] || null, react: k => Talk.SCENE.you[k] ? Talk.say(Talk.SCENE.react, g, ur) : null } : { react: () => null, you: () => null }, say: () => null, strokes: [4, 30, 12],
    aim: Object.assign({}, Engine.BANDS[c.band]), overLabel: st && st.over || undefined, otkOnly: !!(st && !st.over), position: st && st.place === 'over' && st.over ? 'arm' : 'otk' }).then(res => {
    live = null;
    if (S.player.busy && S.player.busy.id === id) A.finish(id, { peak: res && res.peak || 0, word: res && res.outcome === 'word' });
  });
}

// ── A guest, clicked: what you can do ──
function guestAt(cx, cy) {
  let best = null, bd = 1e9;
  for (const g of S.guests) if (g.present && sees(S.player, g)) { const [x, y] = pic.toPx(g.x, g.y); if (Math.abs(cx - x) < 15 && cy < y + 4 && cy > y - 62) { const d = Math.abs(cx - x) + Math.abs(cy - y + 30); if (d < bd) { bd = d; best = g; } } }
  return best;
}
function radial(g, px, py, menu) {
  const R = $('radial'); R.innerHTML = ''; R.hidden = false; R.style.left = px + 'px'; R.style.top = py + 'px';
  const P = S.player, near = Math.hypot(g.x - P.x, g.y - P.y), owed = g.owed.length > 0, busy = !!P.busy, free = owed && g.state === 'routine' && !g.sanction;
  const tod = S.t % 86400, sub = m => () => radial(g, px, py, m);
  let items;
  if (menu === 'where') {
    const st = House.stationFor(g.room);
    items = g.accord.witnessed ? [[st.otk.label.replace(/^./, c => c.toUpperCase()), true, () => correct(g.id, 'here', 'otk'), ''], st.over && [st.over.label, true, () => correct(g.id, 'here', 'over'), '']].filter(Boolean) : [];
    items.push([g.accord.witnessed ? 'In your study' : 'In your study (their Accord: private only)', true, () => correct(g.id, 'here', 'study'), '']);
  }
  else if (menu === 'when') items = Sim.slotsFor(S).filter(t => t > tod + 300).map(t => [Sim.hhmm(t), free, () => A.appoint(g.id, t), 'Two to a slot']).concat([['Tonight', free && !S.ledger.includes(g.id), () => A.writeUp(g.id), 'Six at the Reckoning, at most']]);
  else if (menu === 'punish') items = Object.entries(C.SANCTIONS).map(([k, x]) => [x.label, free && (x.when !== 'now' || (!busy && near <= 6)) && !(k === 'early' && tod >= 20.5 * 3600), () => A.sanction(g.id, k), x.blurb]);
  else items = [
    [g.approach ? 'They want a word' : 'Talk', !busy && near <= 2.5 && g.state === 'routine' && !g.breach && !g.sanction, () => A.talk(g.id), 'Walk up to them first (and not while they\'re in the middle of something)'],
    ['Passing smack', !busy && near <= 2.5, () => A.smack(g.id), 'Walk up to them first'],
    ['Correct here…', !busy && owed && g.state !== 'waiting', sub('where'), 'Nothing to answer for', true],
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
function staffRadial(px, py) {
  const R = $('radial'), P = S.player, K = S.cook; R.innerHTML = ''; R.hidden = false; R.style.left = px + 'px'; R.style.top = py + 'px';
  const who = document.createElement('div'); who.className = 'who panel'; who.textContent = K.who === 'relief' ? 'Relief cook' : 'Cook'; R.appendChild(who);
  const b = document.createElement('button'); b.className = 'btn'; b.textContent = 'Talk'; const ok = !P.busy && Math.hypot(K.x - P.x, K.y - P.y) <= 3; b.disabled = !ok; if (!ok) b.title = 'Walk up to them first';
  b.style.left = '0px'; b.style.top = '-72px'; b.onclick = e => { e.stopPropagation(); A.talk('cook'); R.hidden = true; }; R.appendChild(b);
}
// ── Overheard: what guests say to each other, as a bubble over them a few seconds (real ones: the house's are too quick to read) ──
const bubbles = []; let heardT = 0;
function chatterIn(v) {
  for (const c of S.chatter) if (c.t > heardT && c.t <= S.t) { heardT = c.t; bubbles.push({ id: c.id, text: c.text, kind: c.kind, until: animT + 3.5 + c.text.length * 0.04 }); }
  while (bubbles.length && (bubbles[0].until < animT || bubbles.length > 4)) bubbles.shift();
}
function drawBubbles() {
  ctx.font = "8px 'Subbi Pixel', monospace";
  for (const b of bubbles) {
    const g = S.guests.find(x => x.id === b.id); if (!g || !g.present || g.room !== S.player.room && !sees(S.player, g)) continue;
    const [gx, gy] = pic.toPx(g.x, g.y), words = b.text.split(' '), lines = [''];
    for (const w of words) { const t = lines[lines.length - 1] ? lines[lines.length - 1] + ' ' + w : w; if (ctx.measureText(t).width > 110) lines.push(w); else lines[lines.length - 1] = t; }
    const w = Math.max(...lines.map(l => ctx.measureText(l).width)) + 6, h = lines.length * 9 + 4;
    const x = Math.round(Math.max(2, Math.min(CW - w - 2, gx - cam.x - w / 2))), y = Math.round(Math.max(2, gy - cam.y - 70 - h));
    ctx.fillStyle = b.kind === 'plan' ? 'rgba(250,228,200,0.94)' : 'rgba(251,243,228,0.92)'; ctx.fillRect(x, y, w, h);
    ctx.fillRect(Math.round(gx - cam.x) - 1, y + h, 3, 3);
    ctx.fillStyle = b.kind === 'plan' ? '#8a3a1a' : '#3a2228'; lines.forEach((l, i) => ctx.fillText(l, x + 3, y + 9 + i * 9));
  }
}
const toWorld = e => {
  const b = cv.getBoundingClientRect(), cx = (e.clientX - b.left) / b.width * CW + cam.x, cy = (e.clientY - b.top) / b.height * CH + cam.y, [mx, my] = pic.toM(cx, cy);
  return { mx, my, cx, cy, sx: e.clientX - b.left, sy: e.clientY - b.top };
};
cv.addEventListener('click', e => {
  if (!S || S.player.who !== 'warden' || live || jumping || !pic) return;
  const R = $('radial'); if (!R.hidden) { R.hidden = true; return; }
  const { mx, my, cx, cy, sx, sy } = toWorld(e);
  const g = guestAt(cx, cy); if (g) { radial(g, sx, sy); return; }
  { const K = S.cook; if (K.on && !K.away && sees(S.player, K)) { const [x, y] = pic.toPx(K.x, K.y); if (Math.abs(cx - x) < 15 && cy < y + 4 && cy > y - 62) { staffRadial(sx, sy); return; } } }
  const d = doorsOf(S.player.room).find(d => { const [x, y] = signAt(d); return Math.abs(x - cx) < 34 && Math.abs(y - 3 - cy) < 9; }); if (d && !S.player.busy) { through(d); return; }
  if (S.player.busy) return;
  if (indoor(S.player.room)) {
    // (a click on the back wall walks you to the foot of it)
    const r = House.room(S.player.room), x = Math.max(r.x + 0.3, Math.min(r.x + r.w - 0.3, mx)), y = Math.max(r.y + 0.3, Math.min(r.y + r.h - 0.3, my));
    if (onStairs(r.id, x, y)) { stairsFrom(r.id); return; }   // (a click on the stairs: up them, or, in the well, down)
    if (House.solid(x, y, 0.2)) { const p = House.openNear(x, y, r.id); A.goTo({ x: p.x, y: p.y, room: r.id }); return; }   // (on furniture: as near as the floor goes)
    A.goTo({ x, y, room: r.id });
  } else { const room = House.at(mx, my); if (room && !indoor(room)) { const p = House.solid(mx, my, 0.2) ? House.openNear(mx, my, room) : { x: mx, y: my }; A.goTo({ x: p.x, y: p.y, room }); } }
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
// The stairs: whether a point is on them (in the stairwell) or over them (the well, on the landing); and taking them, from either end.
const onStairs = (rid, x, y) => (rid === 'stairs' && House.stairHeight(x, y) != null) || (rid === 'landing' && House.stairHeight(x - House.UP_X, y) != null);
const stairsFrom = rid => A.goTo(rid === 'stairs' ? Object.assign({ room: 'landing' }, House.STAIR_HEAD, { y: House.STAIR_HEAD.y + 0.5 }) : Object.assign({ room: 'stairs' }, House.STAIR_FOOT, { y: House.STAIR_FOOT.y + 0.4 }));
// WASD: walk straight; only through doorways; onto the stairs at either end, and they're taken.
function steer(dt) {
  const P = S.player; if (P.busy || P.who !== 'warden' || P.asleep) return;
  let dx = (keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0), dy = (keys.s || keys.arrowdown ? 1 : 0) - (keys.w || keys.arrowup ? 1 : 0);
  if (!dx && !dy) return;
  if (P.path.length && (P.path.some(q => q.flight) || onStairs(P.room, P.x, P.y))) return;   // (on the stairs: they're taken to the end)
  P.path = []; const k = 3.2 / Sim.R * dt / Math.hypot(dx, dy), nx = P.x + dx * k, ny = P.y + dy * k, to = House.at(nx, ny);
  const ahead = 0.35 / Math.hypot(dx, dy);   // (the stairs are taken a step before you'd touch them)
  if (onStairs(P.room, P.x + dx * ahead, P.y + dy * ahead) && (P.room === 'stairs' ? dy < 0 : dx < 0) && Math.hypot(P.x - (P.room === 'stairs' ? House.STAIR_FOOT : House.STAIR_HEAD).x, P.y - (P.room === 'stairs' ? House.STAIR_FOOT : House.STAIR_HEAD).y) < 1.1) { stairsFrom(P.room); return; }
  if (!to || !House.isOpen(nx, ny)) return;
  if (House.solid(nx, ny, 0.18) && !House.solid(P.x, P.y, 0.18)) return;   // (the body, against the furniture itself: no walking into it)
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
      let game = real * (S.player.busy && !walking() ? C.CLOCK.scene : Sim.R) * speed;
      while (game > 0) { const dt = Math.min(10, game); steer(dt); Sim.step(S, dt, ctl); game -= dt; }
      animT += real; pageLog(); arrived();
      if ((sinceSave += real) > 60) autosave();
    }
    draw();
    if (frame % 6 === 0) { hud(); if (tabOpen && frame % 30 === 0) renderTablet(); }
  }
  requestAnimationFrame(tick);
}
function fit() {
  const st = $('stage'), w = innerWidth - 16, h = innerHeight - 70;
  zoom = Math.max(1, Math.min(Math.floor(w / CW), Math.floor(h / CH)));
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
// ── Saving: the whole house is plain JSON (Sim's state), so a save is that, with your pages. An autosave each minute of play and when you
// leave the page (never mid-scene: the one before it stands), and three slots of your own; all in this browser's storage. ──
const SAVE = 'lindenhold.save.', SLOTS = ['auto', '1', '2', '3'];
let sinceSave = 0, loadArm = null;
const canSave = () => !!S && !WALK && !live && !jumping;
function saveInfo(k) { try { const j = localStorage.getItem(SAVE + k + '.meta'); return j ? JSON.parse(j) : null; } catch (e) { return null; } }
function ago(at) { const m = Math.round((Date.now() - at) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : new Date(at).toLocaleDateString(); }
function saveTo(k, quiet) {
  if (!canSave()) return false;
  const meta = { v: 1, at: Date.now(), clock: Sim.view(S).clock };
  try {
    localStorage.setItem(SAVE + k, JSON.stringify({ v: 1, S, pages, seenLog }));
    localStorage.setItem(SAVE + k + '.meta', JSON.stringify(meta));
  } catch (e) { note = { text: 'Couldn\'t save: this browser\'s storage is full or switched off.', until: animT + 5 }; return false; }
  if (!quiet) note = { text: k === 'auto' ? 'Saved.' : `Saved to slot ${k}.`, until: animT + 2.5 };
  return true;
}
function autosave() { sinceSave = 0; saveTo('auto', true); }
function loadFrom(k) {
  let d; try { d = JSON.parse(localStorage.getItem(SAVE + k)); } catch (e) { d = null; }
  if (!d || !d.S) return false;
  S = Sim.revive(d.S); S.human = true; A = Sim.api(S); heardT = S.t;
  if (convo) { convo.D.close(); convo = null; } if (afterRun) { afterRun.D.close(); afterRun = null; } pages = d.pages || []; seenLog = Math.min(d.seenLog || 0, S.log.length);
  live = null; jumping = null; talkKey = ''; note = { text: `Loaded: ${Sim.view(S).clock}.`, until: animT + 3 }; sinceSave = 0;
  // (saved mid-walk to a correction: it opens when you're both there, as ever)
  return true;
}
addEventListener('pagehide', () => { if (S && !WALK) autosave(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && S && !WALK) autosave(); });
function start(o) {
  S = Sim.create({ seed: o.seed, offMode: o.off, dayZero: true }); S.human = true; A = Sim.api(S);
  Object.assign(S.player, House.SUITE); seenLog = S.log.length; pages = [];
  pages.push({ t: S.t, from: 'Linden Hold', text: 'Welcome, Warden. Your tablet takes the bracelets\' pings and the staff\'s reports. Click the floor to walk (or WASD), click a guest for what you can do (Talk, among the rest), a doorway\'s sign to go through. T opens the tablet (the clock stops while it\'s open); Space pauses.', read: false });
  pages.push({ t: S.t, from: 'Linden Hold', text: 'Sunday evening. The first six are arriving for cold supper. At the Reckoning (18:30) see each of them in your study for their intake: go over their Accord, hear them out, settle their term, and decide their induction. Listen to how they talk: it tells you what they\'ll need. Nothing counts against them until 07:00 tomorrow.', read: false });
}
const q = new URLSearchParams(location.search);
function enter() {
  $('gate').remove(); $('game').hidden = false; if (Sound && Sound.unlock) Sound.unlock();
  start({ seed: +q.get('seed') || ((Math.random() * 1e6) | 0), off: q.get('off') || ($('offSel') && $('offSel').value) || 'skip' });
  fit(); openTablet('pages');
}
$('enter').onclick = enter;
// (a house saved before: carry on with it, from the gate)
function resume(k) { $('gate').remove(); $('game').hidden = false; if (Sound && Sound.unlock) Sound.unlock(); if (!loadFrom(k)) start({ seed: (Math.random() * 1e6) | 0, off: 'skip' }); fit(); }
{
  const have = SLOTS.map(k => [k, saveInfo(k)]).filter(([, m]) => m).sort((a, z) => z[1].at - a[1].at);
  if (have.length) {
    const box = document.createElement('div'); box.className = 'resume';
    box.innerHTML = have.map(([k, m], i) => `<button class="btn${i === 0 ? ' go big' : ''}" type="button" data-k="${k}">I'm 18 or over: continue${k === 'auto' ? '' : ' slot ' + k}<br><small>${esc(m.clock)} · saved ${ago(m.at)}</small></button>`).join('');
    for (const b of box.querySelectorAll('button')) b.onclick = () => resume(b.dataset.k);
    $('enter').before(box); $('enter').textContent = 'I\'m 18 or over: begin a new house'; $('enter').classList.remove('go');
  }
}
if (q.has('adult')) { if (q.has('continue') && saveInfo(q.get('continue') || 'auto')) resume(q.get('continue') || 'auto'); else enter(); }
window.__S = () => S; window.__G = { correct, openTablet, closeTablet, pages: () => pages, scene, saveTo, loadFrom };
requestAnimationFrame(tick);
})();
