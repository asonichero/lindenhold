// Linden Hold: the game (play.html). Top-down, at Subbi's pixel scale: you see the room you're in, at most your study's depth (10 m) by 16 m;
// a bigger room scrolls as you pass its middle, a smaller one sits in black. Outdoors the grounds are one view that follows you, the house
// and the barn under their roofs. Nobody on the estate has a phone: you, the Deputy, the cook and the Night Steward each have a palm-sized
// tablet. The staff, the counsellor and the oversight board send you messages; the bracelets ping; opening the tablet pauses the clock. Conversations run at the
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
let tabOpen = false, tab = 'now', fileOf = null, seenLog = 0, jumping = null, cam = { x: 0, y: 0 }, pic = null;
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
  if (facing === 'left' || facing === 'right') return { pose, facing: pose === 'sit' || pose === 'profile' ? 'side' : 'front', flip: facing === 'left', frame: 0, arms };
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
// (the bed someone's lying on: which end its pillow is, and its blanket, as js/ui/art.js draws it)
const BLANKETS = ['#5a7ab0', '#a8505a', '#5a8a5a'];
function bedAt(e) {
  const f = (House.FURNITURE[e.room] || []).find(f => f.kind === 'bed' && e.x >= f.x - 0.05 && e.x <= f.x + f.w + 0.05 && e.y >= f.y - 0.3 && e.y <= f.y + f.h + 0.3);
  if (!f) return null; const R = House.room(e.room);
  return { f, across: f.w > f.h, headLeft: f.x - R.x < R.x + R.w - (f.x + f.w), blanket: BLANKETS[Math.floor(f.x * 7 + f.y * 3) % 3] };
}
// (down for the night: under the covers. Lights out until the morning)
const night = () => { const t = S.t % 86400; return t >= Sim.turnsOf(S).lightsOut || t < 7 * 3600; };
function figure(look, body, e, o = {}) {
  const [qx, qy] = pic.toPx(e.x, e.y), lift = Math.round(House.stairLift(e.x, e.y, e.room) * ART.PXM), px = Math.round(qx - cam.x), py = Math.round(qy - cam.y) - lift;
  ctx.save();
  const W = lift < 0 && pic.wells && pic.wells.find(w => e.x >= w.x - 0.05 && e.x <= w.x + w.w + 0.05 && e.y >= w.y - 0.05 && e.y <= w.y + w.h + 0.05);
  if (W) { ctx.beginPath(); ctx.rect(W.L - cam.x, -1e3, W.R - W.L, W.f - cam.y + 1e3); ctx.clip(); }
  if (o.pose === 'over' && o.facing === 'back') {
    // (bent over the desk, away from you: the legs as they stand; above the hips, foreshortened over it)
    const sp = sprite(look, body, 'stand', 'back', 0), w = sp.c.width * SX, h = sp.c.height * SX, cut = Math.round(sp.c.height * 0.56), up = Math.round(cut * 0.42);
    const x0 = Math.round(px - sp.ax * SX), y0 = Math.round(py - sp.ay * SX);
    ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.beginPath(); ctx.ellipse(px, py, 9, 3, 0, 0, 7); ctx.fill();
    ctx.drawImage(sp.c, 0, cut, sp.c.width, sp.c.height - cut, x0, y0 + cut * SX, w, (sp.c.height - cut) * SX);
    ctx.drawImage(sp.c, 0, 0, sp.c.width, cut, x0, y0 + (cut - up) * SX, w, up * SX);
    ctx.restore();
    return { px, py, top: y0 + (cut - up) * SX };
  }
  const bed = o.pose === 'lie' && bedAt(e);
  if (bed) {
    // In bed: along it, their head on the pillow, on the mattress (not the floor); at night under the blanket, from the shoulders down, and
    // resting by day on top of it. (Across the room, the pillow's at the end by the nearer wall; a bed along it has its head at the back.)
    const f = bed.f, hp = Math.round(0.5 * ART.PXM), sp = sprite(look, body, 'stand', 'front', 0), w = sp.c.width, h = sp.c.height;
    const [L, B] = pic.toPx(f.x, f.y), [R, F] = pic.toPx(f.x + f.w, f.y + f.h), l = L - cam.x, r = R - cam.x, b = B - cam.y - hp, fr = F - cam.y - hp;
    if (bed.across) {
      const cx = Math.round((l + r) / 2 + (bed.headLeft ? 3 : -3)), cy = Math.round((b + fr) / 2);
      ctx.translate(cx, cy); ctx.rotate(bed.headLeft ? -Math.PI / 2 : Math.PI / 2); ctx.drawImage(sp.c, -w / 2, -h / 2); ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (o.cover) { const bx = Math.round(bed.headLeft ? l + 22 : l + 2), bw = Math.round(r - l - 24); ctx.fillStyle = bed.blanket; ctx.fillRect(bx, Math.round(b) - 1, bw, Math.round(fr - b) + 5); ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(bed.headLeft ? bx : bx + bw - 4, Math.round(b) - 1, 4, Math.round(fr - b) + 5); }
      ctx.restore(); return { px: cx, py: Math.round(fr), top: Math.round(b) - 8 };
    }
    const cx = Math.round((l + r) / 2), y0 = Math.round(b) - 2;
    ctx.save(); ctx.beginPath(); ctx.rect(Math.round(l), y0, Math.round(r - l), Math.round(fr) - y0 + 1); ctx.clip();   // (no longer than the bed: the feet under the foot of it)
    ctx.drawImage(sp.c, cx - Math.round(w / 2), y0); ctx.restore();
    if (o.cover) { const by = Math.round(b + (fr - b) * 0.38); ctx.fillStyle = bed.blanket; ctx.fillRect(Math.round(l), by, Math.round(r - l), Math.round(fr - by) + 3); ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(Math.round(l), by, Math.round(r - l), 3); }
    ctx.restore(); return { px: cx, py: Math.round(fr), top: y0 };
  }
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
// Text in the room, in hard pixels like the art: drawn once off screen, every pixel either on or off (the browser's soft edges, scaled
// up with the room, were what blurred it), and kept. (Kept glyphs drawn before the pixel font had loaded are thrown away once it has.)
// (the font's pixel is a tenth of its em: at 10px each of its pixels is exactly one of the room's; at 8px they fell between them)
const FONT = "10px 'Subbi Pixel', monospace", TEXT = new Map();
if (document.fonts) document.fonts.ready.then(() => TEXT.clear());
function pixText(text, x, y, col) {   // (y: the baseline, as fillText)
  const key = col + '|' + text; let c = TEXT.get(key);
  if (!c) {
    c = document.createElement('canvas'); const k = c.getContext('2d'); k.font = FONT;
    c.width = Math.max(1, Math.ceil(k.measureText(text).width) + 2); c.height = 13;
    k.font = FONT; k.fillStyle = col; k.fillText(text, 0, 10);
    const d = k.getImageData(0, 0, c.width, c.height), a = d.data;
    for (let i = 3; i < a.length; i += 4) a[i] = a[i] >= 110 ? 255 : 0;
    k.putImageData(d, 0, 0);
    if (TEXT.size > 600) TEXT.clear(); TEXT.set(key, c);
  }
  ctx.drawImage(c, Math.round(x), Math.round(y) - 10);
}
function label(text, x, y, col = '#fbf3e4', bg = 'rgba(36,24,32,0.7)') {
  ctx.font = FONT; const w = Math.ceil(ctx.measureText(text).width) + 4;
  ctx.fillStyle = bg; ctx.fillRect(Math.round(x - w / 2), Math.round(y - 8), w, 11); pixText(text, x - w / 2 + 2, y, col);
}
const MOOD = { calm: '#8ab8d8', restless: '#d8c87a', mischievous: '#e8963a', defiant: '#e0505a', contrite: '#b89ae0' };
const WAITC = { green: '#6aa05a', amber: '#e8b84a', red: '#c8443a' };
function drawGuest(v, g) {
  const moving = g.path.length > 0, B = S.player.busy;
  // (in the conversation, and while you decide, they stand at your desk: across it comes later)
  const pz = v.pose || { pose: 'stand' };
  const st = stance(g.id, g, moving, pz.pose === 'walk' ? 'stand' : pz.pose, pz.facing, pz.arms), seed = g.id.charCodeAt(g.id.length - 1) || 0;
  if (st.pose !== 'walk') {
    if (pz.work) st.frame = Math.floor(animT / 0.38 + seed) % 2;   // (at it: the arms working)
    if (pz.look) { const k = Math.floor(animT / 0.45 + seed) % 4; st.facing = k === 3 ? 'back' : 'front'; st.flip = k === 1; }   // (looking about them)
    // (a correction going on in the room: everyone else stops and looks)
    const cg = B && !B.kind && B.id !== g.id && S.guests.find(x => x.id === B.id);
    if (cg && cg.room === g.room && g.state !== 'correcting' && (st.pose === 'stand' || pz.work)) { st.pose = 'stand'; st.arms = undefined; st.facing = 'front'; st.flip = cg.x < g.x; st.frame = 0; }
  }
  if (st.pose === 'lie') st.cover = night();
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
  const st = stance(name, e, mv, pose || 'stand', facing); if (st.pose === 'lie') st.cover = true;   // (asleep: under the covers)
  const { px, py } = figure(look, body, e, st);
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
  if (P.who === 'warden') { const pp = v.player.pose, pose = pp.pose === 'lie' || pp.pose === 'sit' || pp.pose === 'profile' ? pp.pose : 'stand'; people.push({ at: atOf(P, P.path.length ? null : pose), f: () => {
    const wst = stance('warden', P, P.path.length > 0, pose, pp.facing, pp.arms); if (wst.pose === 'lie') wst.cover = true;   // (asleep: under the covers)
    const { px, py } = figure(WARDEN_LOOK, 'm', P, wst);
    if (wst.pose !== 'lie') { ctx.strokeStyle = '#e8b84a'; ctx.beginPath(); ctx.ellipse(px, py, 11, 4, 0, 0, 7); ctx.stroke(); }
  } }); }
  people.sort((a, b) => a.at - b.at).forEach(p => p.f());
  ctx.restore();
  if (!WALK) drawBubbles();
  // (the doorways' signs: where each goes)
  for (const d of doorsOf(P.room)) { const [qx, qy] = signAt(d), x = qx - cam.x, y = qy - cam.y; if (x > -20 && x < CW + 20 && y > -10 && y < CH + 10) label('› ' + d.label, Math.max(30, Math.min(CW - 30, x)), Math.max(10, Math.min(CH - 4, y + 3)), '#3a2228', '#f2e2c4'); }
  if (note && animT < note.until) {
    ctx.font = FONT; const words = note.text.split(' '), lines = [''], max = CW - 24;
    for (const w of words) { const t = lines[lines.length - 1] ? lines[lines.length - 1] + ' ' + w : w; if (ctx.measureText(t).width > max) lines.push(w); else lines[lines.length - 1] = t; }
    const h = lines.length * 11 + 6; ctx.fillStyle = 'rgba(36,24,32,0.82)'; ctx.fillRect(8, 15, CW - 16, h); lines.forEach((t, i) => pixText(t, 12, 25 + i * 11, '#fbf3e4'));   // (under the room's name)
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
  $('block').textContent = v.block + (doing ? ' · you: ' + doing : '') + (held ? ' · paused' : live || preRun || noticeOn || thought || Sim.paused(S) ? ' · the clock stops' : P.busy ? ' · slowed' : '');
  $('where').textContent = indoor(P.room) ? House.room(P.room).label : 'The grounds' + (House.room(P.room) ? ' · ' + House.room(P.room).label : '');
  const n = unread(); $('unread').textContent = n ? n : ''; $('pager').classList.toggle('lit', n > 0);
  $('tabBtn').classList.toggle('alert', v.phone.some(p => p.still) || v.queues.warden.some(id => { const g = v.guests.find(x => x.id === id); return g && g.wait && g.wait.band === 'red'; }));
  talk(v); hearTalk(v); talkRun(v); afterTalk(v); chatterIn(v); noticeStep(); thinkStep();
}

// ── Messages: from the staff (the Deputy, the cook, the Night Steward), the counsellor and the oversight board, to your tablet. The
// bracelets' pings aren't messages: they're on Now, and on the Guests list, while they last. ──
const FROM = { cook: 'Cook', deputy: 'Deputy Warden', decide: 'Deputy Warden', answered: 'Deputy Warden', night: 'Night Steward', counsel: 'Counsellor', board: 'Oversight Board', verdict: 'Oversight Board', arrived: 'Counsellor', departed: 'Counsellor', left: 'Counsellor', leaving: 'Counsellor' };
const FROM_CLASS = { 'Deputy Warden': 'staff', Cook: 'staff', 'Night Steward': 'staff', Counsellor: 'counsel', 'Oversight Board': 'board' };
let msgs = [], intro = null, pingSeen = 0;
function msgLog() {
  const L = S.log;
  if (seenLog > L.length) seenLog = 0;
  for (; seenLog < L.length; seenLog++) {
    const l = L[seenLog];
    if (NOTED[l.kind] && !jumping && !l.quiet && (l.kind !== 'sentBack' || /^You /.test(l.text))) note = { text: l.text, until: animT + (l.kind === 'inspect' ? 7 : 4) };
    if (l.kind === 'ping' && !jumping && !/^Night Steward/.test(l.text) && l.t > pingSeen) { pingSeen = l.t; if (Sound) Sound.play('pager'); notify({ ping: true, t: l.t, text: l.text.replace(/^Your tablet: /, ''), id: l.id }); }
    if (l.kind === 'slipped' && !jumping) { if (Sound) Sound.play('pager'); notify({ ping: true, t: l.t, text: l.text, id: l.id }); }
    if (l.kind === 'clock' && (!jumping || /alarm/.test(l.text))) {   // (the alarm rings as the night ends: it's shown when you're awake)
      if (Sound) Sound.play('pager'); notify({ ping: true, cal: true, t: l.t, text: l.text }); }
    if (!FROM[l.kind]) continue;
    if (l.inPerson) { msgs.push({ t: l.t, from: FROM[l.kind], kind: l.kind, text: l.text, id: l.id, read: true }); continue; }   // (told you to your face)
    if ((l.kind === 'decide' || l.kind === 'answered') && !/Deputy/.test(l.text)) continue;
    if (jumping) { jumping.lines.push(l); continue; }
    if (l.kind === 'verdict') setTimeout(() => openTablet('house'), 50);
    const m = { t: l.t, from: FROM[l.kind], kind: l.kind, text: l.text, id: l.id, read: false };
    msgs.push(m); notify({ m });
    if (Sound) Sound.play('pager');
  }
  if (msgs.length > 150) msgs.splice(0, msgs.length - 150);
}
// The opening briefing, on a new house: read through on the tablet, and then the first of them comes in.
function briefing() {
  const first = S.guests.find(g => g.id === S.queues.warden[0]), n = S.guests.length;
  return [
    ['Oversight Board', 'Welcome to Linden Hold', `Welcome, Warden. Linden Hold is licensed under the Accord Scheme. Its guests are adults, all 18 or over: some here by their own choice (electives), some referred by an officer as an alternative to a minor sanction. Each has signed an Accord that sets out what may happen to them, and each has a word, Red, that stops anything at once and is never held against them. Your licence is reviewed at the end of the season, eight weeks from tonight, on the house's standing: how well the guests keep the rules, not how much you punish them.`],
    ['Counsellor', 'Tonight: intakes', `${n} guests arrived this afternoon and have had supper. They're on the bench outside your study. See them one at a time: set the tone, go over their Accord with them, hear why they're here, and settle their term. Listen to how they talk. It tells you who's defiant, who's wary, who's carrying something, and who's already on side. What they say goes in their file. — Ruth`],
    ['Counsellor', 'Their induction', `End each intake by deciding their induction: a spanking for nothing they've done, so they know from the first night that the rules here are real. Light for someone already on side, Moderate for most, Firm for the openly defiant, or none if the talk was enough. Too light and they'll test you; too hard and they'll resent you. It stays within their Accord, and Red stops it. — Ruth`],
    ['Deputy Warden', 'The week', `Weekdays are yours, 06:00 to 22:00. I run the house on Fridays and Saturdays and on Sunday until 16:00, and hand over to you then. The Night Steward has the nights and brings you the night's report at 06:00; the cook has the kitchen and will send you anyone caught where they shouldn't be. Evenings end with the Reckoning in your study: whoever's still owed something, seen before lights out at 22:00. — Sam`],
    ['Deputy Warden', 'Getting about', `Click the floor to walk, or use WASD; click a doorway's sign to go through. Click a guest and you'll go over to them (they'll stop for you), or stand beside one and press E: talk, correct them there and then, send them to wait on the bench, or see them later. This tablet (T) has Now (who needs you), Guests, Messages and the House; the clock stops while it's open. Space pauses. — Sam`],
    ['Counsellor', 'Ready when you are', `Nothing they do tonight counts against them; from seven tomorrow morning it does. First in is ${first ? first.name : 'the first of them'}. Good luck. — Ruth`],
  ].map(([from, title, text]) => ({ t: S.t, from, title, text, read: true, intro: true }));
}
function endBriefing() {
  intro = null; closeTablet();
  const id = S.queues.warden[0]; if (id) { Object.assign(S.player, House.SUITE, { path: [] }); A.serve(id); }
}

// ── Asleep, or away on a day you skip: the clock jumps forward, and it's all on the tablet when you're back ──
const away = () => S.player.asleep || S.player.who !== 'warden';
function startJump() {
  const night = S.player.asleep && S.player.who === 'warden';
  jumping = { from: S.t, lines: [], why: night ? 'night' : 'off', go: performance.now() + (night ? 900 : 0) };
  closeTablet(); closeNotice(); notices = [];
  if (night) { const f = $('fade'); f.hidden = false; requestAnimationFrame(() => f.classList.add('on')); } else $('jump').hidden = false;
}
function endJump() {
  const J = jumping; jumping = null; $('jump').hidden = true;
  const f = $('fade'); f.classList.remove('on'); setTimeout(() => { if (!f.classList.contains('on')) f.hidden = true; }, 900);
  if (J.why === 'night') return;   // (the night: the alarm's on the tablet, and the Night Steward's in your study)
  const count = k => J.lines.filter(l => l.kind === k).length;
  const head = J.why === 'night' ? `Overnight, ${Sim.hhmm(J.from)}–${Sim.hhmm(S.t)}` : `While you were off, ${Sim.hhmm(J.from)}–${Sim.hhmm(S.t)}`;
  const facts = [['I found or heard', J.lines.filter(l => l.kind === 'night' && /found|heard/.test(l.text)).length],
    ['the cook caught', count('cook')], ['caught', J.lines.filter(l => l.kind === 'deputy').length], ['seen in the study', J.lines.filter(l => l.kind === 'answered').length]].filter(([, n]) => n);
  const text = head + (facts.length ? ': ' + facts.map(([k, n]) => `${k} ${n}`).join('; ') + '.' : ': a quiet one.');
  const m = { t: S.t, from: J.why === 'night' ? 'Night Steward' : 'Deputy Warden', text, lines: J.lines.slice(-30).map(l => `${Sim.hhmm(l.t)} ${l.text}`), read: false, summary: true, head };
  msgs.push(m); notify({ m });
  if (Sound) Sound.play('pager');   // (the Night Steward or the Deputy tells you in person; it's on the tablet too)
}

// ── Notices: a bracelet's ping, or a new message, stops the clock and comes up by itself, one at a time, once nothing else is on
// screen. A ping, or a short note from the staff: in full, to mark as read, or to open the tablet on it (Guests for a ping, Now for a
// note). A long one (the counsellor, the board, a handover you weren't there for): its subject only, to read on the tablet. ──
let notices = [], noticeOn = null;
const isLong = m => m.summary || m.kind === 'counsel' || m.from === 'Oversight Board' || (m.kind === 'night' && /report|book/.test(m.text));
function subjectOf(m) {
  const who = (S.guests.find(g => g.id === m.id) || {}).name;
  if (m.summary) return m.head || 'The handover';
  if (m.kind === 'counsel') return /worried/i.test(m.text) ? `Worried about ${who}` : /more than they'd earned/.test(m.text) ? `${who}: it felt too hard` : `About ${who}`;
  if (m.kind === 'night') return "The night's report";
  if (m.kind === 'verdict') return "The season's review";
  return (m.text.match(/^[^:.]+/) || [m.text])[0];
}
function notify(n) { if (intro || tabOpen) return; notices.push(n); }
function noticeStep() {
  if (noticeOn || !notices.length || live || preRun || jumping || tabOpen || intro || menu || document.getElementById('talk')) return;
  if (notices.length > 3) {   // (a pile of them, after a long stretch: one notice for all of them)
    const all = notices; notices = []; noticeOn = { all };
    const box = $('notice'), c = box.firstElementChild, nm = all.filter(n => n.m).length, np = all.length - nm;
    c.className = 'panel card staff';
    c.innerHTML = `<div class="mh"><b>Your tablet</b><span class="dim">${Sim.hhmm(S.t)}</span></div><div class="nt">${[nm && `${nm} new message${nm > 1 ? 's' : ''}`, np && `${np} bracelet ping${np > 1 ? 's' : ''}`].filter(Boolean).join(' and ')}.</div>` +
      `<div class="row"><button class="btn" data-n="ok">Mark all as read</button><button class="btn go" data-n="tab">Open the tablet</button></div>`;
    box.hidden = false;
    for (const b of c.querySelectorAll('[data-n]')) b.onclick = () => { const k = b.dataset.n; closeNotice(); if (k === 'ok') for (const n of all) if (n.m) n.m.read = true; if (k === 'tab') openTablet(nm ? 'messages' : 'now'); };
    return;
  }
  const n = noticeOn = notices.shift(), m = n.m, long = m && isLong(m), box = $('notice'), c = box.firstElementChild;
  const who = n.id || (m && m.id), name = who && (S.guests.find(g => g.id === who) || {}).name;
  c.className = 'panel card ' + (n.cal ? 'cal' : n.ping ? 'ping' : FROM_CLASS[m.from] || 'staff');
  c.innerHTML = `<div class="mh"><b>${n.cal ? 'Your timetable' : n.ping ? 'Bracelet' : esc(m.from)}</b><span class="dim">${Sim.hhmm(n.ping ? n.t : m.t)}</span>${notices.length ? `<span class="dim">${notices.length} more</span>` : ''}</div>` +
    (long ? `<div class="mt">${esc(subjectOf(m))}</div>` : `<div class="nt">${esc(n.ping ? n.text : m.text)}</div>`) +
    `<div class="row">${long ? `<button class="btn go" data-n="read">Read it on the tablet</button>` : `<button class="btn" data-n="ok">Mark as read</button><button class="btn go" data-n="tab">Open the tablet</button>`}</div>`;
  box.hidden = false;
  for (const b of c.querySelectorAll('[data-n]')) b.onclick = () => {
    const k = b.dataset.n; closeNotice();
    if (m && k !== 'read') m.read = true;
    if (k === 'tab') openTablet(n.ping && !n.cal ? 'guests' : 'now');
    if (k === 'read') openTablet('messages');
  };
}
// ── Your timetable: a ping as each block of the day begins, while you're on duty, with the first appointment booked in the block after
// it. (The alarm at 06:00, and off the clock at lights out, come from the house.) ──
let blockSeen = null;
const planNow = () => { const plan = C.dayPlan(Sim.dowOf(S)), tod = S.t % 86400, ht = tod < 7 * 3600 ? tod + 86400 : tod, i = plan.findIndex(b => ht >= b.from && ht < b.to); return { plan, i, ht, base: S.t - ht }; };
function blockPing() {
  const { plan, i, base } = planNow(), b = plan[i]; if (!b) return;
  const key = S.day + ':' + b.from; if (blockSeen === null || key === blockSeen) { blockSeen = key; return; }
  blockSeen = key;
  if (b.kind === 'night' || S.player.who !== 'warden' || S.player.asleep || !Sim.wardenOn(S)) return;
  const nb = plan[i + 1], first = nb && S.appts.filter(a => a.at >= base + nb.from && a.at < base + nb.to).sort((a, z) => a.at - z.at)[0];
  const g = first && S.guests.find(x => x.id === first.id);
  if (Sound) Sound.play('pager');
  notify({ ping: true, cal: true, t: S.t, text: `${Sim.hhmm(b.from % 86400)}: ${b.label}, until ${Sim.hhmm(b.to % 86400)}.` + (g ? ` First appointment in ${nb.label.toLowerCase()}: ${g.name} at ${Sim.hhmm(first.at)}.` : '') });
}
function closeNotice() { noticeOn = null; $('notice').hidden = true; }

// Between guests: back in your chair, and someone's still on the bench, you think who's next: see them (in the order they were told
// to report, or booked), or look at the tablet first. The last of them gone: that's everyone seen.
let thought = null, benchIds = [], fromBench = null, nextDue = false, leftBy = null;
function nextUp() {
  return S.queues.warden.map(id => S.guests.find(g => g.id === id)).filter(g => g && g.present && g.state === 'waiting' && g.wait && !g.enter)
    .sort((a, z) => a.wait.order - z.wait.order)[0] || null;
}
function thinkStep() {
  const P = S.player, B = P.busy;
  if (B) { if (benchIds.includes(B.id)) fromBench = B.id; }
  else if (fromBench) { leftBy = { id: fromBench, at: performance.now() }; fromBench = null; nextDue = P.room === 'study'; }
  benchIds = S.queues.warden.slice();
  if (P.room !== 'study' || P.asleep || P.who !== 'warden') nextDue = false;
  if (!nextDue || thought || B || P.path.length || Math.hypot(P.x - House.SUITE.x, P.y - House.SUITE.y) > 0.1) return;
  if (noticeOn || notices.length || live || preRun || jumping || tabOpen || intro || menu || document.getElementById('talk') || !Dialogue) return;
  const gone = leftBy && S.guests.find(x => x.id === leftBy.id);   // (once they're out of the room)
  if (gone && gone.room === 'study' && performance.now() - leftBy.at < 8000) return;
  nextDue = false;
  const g = nextUp(), on = S.guests.some(x => x.present && x.state === 'reporting');
  const D = Dialogue.create({ name: 'You', look: Engine.Sub.create({ name: 'Warden', age: 40, look: WARDEN_LOOK }).look, body: 'm', expr: 'neutral' }), run = thought = { D };
  const done = () => { D.close(); if (thought === run) thought = null; };
  (async () => {
    if (!g) { await D.line({ who: 'sub', text: on ? "That's everyone on the bench seen. There are more on their way." : "That's everyone seen." }, 'click'); return done(); }
    const more = S.queues.warden.filter(id => { const x = S.guests.find(y => y.id === id); return x && x.state === 'waiting' && x.id !== g.id; }).length;
    const why = g.wait.kind === 'intake' ? ', for their intake' : g.wait.kind === 'review' ? ', for their review' : g.wait.kind === 'leaving' ? ', to say goodbye' : g.wait.appt ? ', for their appointment' : '';
    await D.line({ who: 'sub', text: `Who next? ${g.name}${why}.${more ? ` ${more === 1 ? 'One more' : more + ' more'} waiting after them.` : ''}` }, 'choices');
    const o = await D.choose([{ k: 'see', label: `See ${g.name}` }, { k: 'tablet', label: 'Check the tablet' }]);
    done();
    if (o.k === 'tablet') { openTablet('now'); return; }
    if (g.state === 'waiting' && !S.player.busy) correct(g.id, 'serve');
  })();
}

// ── The tablet: Now (who needs you, and the rest of today), Guests (everyone, and their files), Messages, the House (standing, the
// review, the week). Saves from its foot. ──
const TABS = [['now', 'Now'], ['guests', 'Guests'], ['messages', 'Messages'], ['house', 'House']];
function openTablet(which) { if (live || (!intro && document.getElementById('talk'))) return; notices = []; closeNotice(); tabOpen = true; if (which) tab = which; $('tablet').hidden = false; renderTablet(); }
function closeTablet() { if (intro) return; tabOpen = false; $('tablet').hidden = true; fileOf = null; for (const p of msgs) if (p.seen) p.read = true; }
const unread = () => msgs.filter(p => !p.read).length;
const roomName = id => House.room(id) ? House.room(id).label : id;
const standingAvg = () => S.standing.length ? Math.round(S.standing.slice(-7).reduce((a, x) => a + x, 0) / Math.min(7, S.standing.length)) : null;
function statusOf(v, g) {
  const G = S.guests.find(x => x.id === g.id);
  if (g.state === 'waiting') return g.wait && g.wait.kind ? 'on the bench: ' + ({ intake: 'their intake', review: 'their review', leaving: 'to say goodbye' })[g.wait.kind] : 'on the bench';
  if (g.state === 'reporting') return 'on their way to the bench';
  if (g.state === 'correcting' || g.state === 'after' || (G && G.talking)) return 'with you';
  const sx = v.sanctions.find(x => x.id === g.id); if (sx) return sx.label.toLowerCase() + (sx.state === 'dodging' ? ' <em class="red">(not there)</em>' : sx.state === 'on' ? ' (now)' : ' at ' + sx.at);
  const ap = v.appts.find(a => a.id === g.id); if (ap) return 'seeing you at ' + ap.at;
  if (v.ledger.includes(g.id)) return 'seeing you tonight';
  if (g.owed.length) return `<em class="red">owes ${g.owed.length === 1 ? esc(C.BREACHES[g.owed[0].key].label.toLowerCase()) : g.owed.length + ' things'}</em>`;
  return g.markers.includes('defiant') ? '<em class="amber">defiant</em>' : '';
}
function renderTablet() {
  if (!tabOpen) return;
  const v = Sim.view(S), P = S.player, sc = $('screen'), name = id => esc((S.guests.find(g => g.id === id) || {}).name || id), who = id => `<button class="link" data-file="${id}">${name(id)}</button>`;
  $('tabs').hidden = !!intro; $('tfoot').hidden = !!intro;
  $('tabs').innerHTML = TABS.map(([k, l]) => `<button class="btn${k === tab ? ' on' : ''}" data-tab="${k}">${l}${k === 'messages' && unread() ? ` <span class="badge">${unread()}</span>` : ''}</button>`).join('');
  for (const b of $('tabs').children) b.onclick = () => { tab = b.dataset.tab; fileOf = null; renderTablet(); };
  let h = '';
  if (intro) {
    const list = msgs.filter(m => m.intro).slice(0, intro.i + 1), last = intro.i >= msgs.filter(m => m.intro).length - 1, first = S.guests.find(g => g.id === S.queues.warden[0]);
    h = `<div class="thread">${list.map((m, i) => msgCard(m, i === list.length - 1)).join('')}</div><div class="row introBar"><button class="link" data-intro-skip>Skip the briefing</button><button class="btn go" data-intro-next>${last ? `Send ${first ? esc(first.name) : 'them'} in` : 'Next ›'}</button></div>`;
  } else if (tab === 'now') h = nowTab(v, who);
  else if (tab === 'guests') {
    if (fileOf) h = guestFile(fileOf);
    else {
      const rank = g => (v.phone.some(p => p.id === g.id && p.still) ? 0 : g.state === 'waiting' || g.state === 'reporting' ? 1 : g.owed.length ? 2 : 3);
      const gs = v.guests.slice().sort((a, z) => rank(a) - rank(z) || (a.name < z.name ? -1 : 1));
      h = `<table class="gl"><thead><tr><th>Guest</th><th>Where</th><th>Team</th><th>Status</th><th>Term</th></tr></thead><tbody>${gs.map(g => {
        const G = S.guests.find(x => x.id === g.id), ping = v.phone.some(p => p.id === g.id && p.still), tr = v.track.find(t => t.id === g.id);
        const left = G.term ? Math.max(0, Math.ceil((G.term.ends - S.day) / 7)) : null;
        return `<tr><td><button class="link" data-file="${g.id}">${esc(g.name)}</button> <span class="dim small">${G.stream === 'referred' ? 'R' : 'E'}</span></td><td>${ping ? `<em class="red">${esc(tr ? tr.where : roomName(g.room))} ⚑</em>` : esc(roomName(g.room))}${tr && tr.log ? ` <button class="btn mini" data-check="${g.id}">log ${tr.log}</button>` : ''}</td><td>${esc(g.team || '—')}</td><td>${statusOf(v, g)}</td><td class="dim">${left == null ? '' : left ? left + ' wk' : 'last week'}</td></tr>`;
      }).join('')}</tbody></table><p class="dim small">⚑ a bracelet ping: somewhere the timetable doesn't allow. E elective, R referred. Click a name for their file.</p>`;
    }
  } else if (tab === 'messages') {
    const list = msgs.slice().reverse();
    h = list.length ? list.map(m => { const c = msgCard(m, !m.read); m.seen = true; return c; }).join('') : '<p class="dim">No messages.</p>';
  } else if (tab === 'house') h = houseTab(v);
  else if (tab === 'saves') {
    h = `<h3>Saves</h3><p class="dim">The house saves itself every minute, and when you leave the page. Three slots of your own besides, kept in this browser.</p>` +
      SLOTS.map(k => { const m = saveInfo(k);
        return `<div class="slot"><div><b>${k === 'auto' ? 'Autosave' : 'Slot ' + k}</b> ${m ? `${esc(m.clock)} <span class="dim">· saved ${ago(m.at)}</span>` : '<span class="dim">Empty</span>'}</div><div>` +
          (k !== 'auto' ? `<button class="btn mini" data-save="${k}" ${canSave() ? '' : 'disabled'}>${m ? 'Save over' : 'Save here'}</button>` : '') +
          (m ? `<button class="btn mini" data-load="${k}">${loadArm === k ? 'Sure? Load' : 'Load'}</button>` : '') + (m && k !== 'auto' ? `<button class="btn mini" data-del="${k}">Delete</button>` : '') + '</div></div>'; }).join('');
  }
  sc.innerHTML = h;
  if (intro) sc.scrollTop = sc.scrollHeight;
  $('tabSaves').classList.toggle('on', tab === 'saves');
  const on = (sel, f) => { for (const b of sc.querySelectorAll(sel)) b.onclick = e => { e.stopPropagation(); f(b); }; };
  on('[data-file]', b => { tab = 'guests'; fileOf = b.dataset.file; renderTablet(); });
  on('[data-save]', b => { saveTo(b.dataset.save); renderTablet(); });
  on('[data-del]', b => { try { localStorage.removeItem(SAVE + b.dataset.del); } catch (e) { /* (storage unavailable) */ } renderTablet(); });
  on('[data-load]', b => { if (loadArm !== b.dataset.load) { loadArm = b.dataset.load; renderTablet(); return; } loadArm = null; loadFrom(b.dataset.load); closeTablet(); });
  on('[data-check]', b => { A.check(b.dataset.check); renderTablet(); });
  on('[data-serve]', b => { closeTablet(); correct(b.dataset.serve, 'serve'); });
  on('[data-go]', b => { const g = S.guests.find(x => x.id === b.dataset.go); if (g) { closeTablet(); A.goTo({ x: g.x, y: g.y, room: g.room }); } });
  on('[data-appt]', b => { A.appoint(fileOf, +b.dataset.appt); renderTablet(); });
  on('[data-tonight]', () => { A.writeUp(fileOf); renderTablet(); });
  on('[data-sanction]', b => { A.sanction(fileOf, b.dataset.sanction); renderTablet(); });
  on('[data-back]', () => { fileOf = null; renderTablet(); });
  on('[data-tab]', b => { tab = b.dataset.tab; fileOf = null; renderTablet(); });
  on('[data-intro-next]', () => { const n = msgs.filter(m => m.intro).length; if (intro.i >= n - 1) endBriefing(); else { intro.i++; renderTablet(); } });
  on('[data-intro-skip]', () => endBriefing());
}
function msgCard(m, fresh) {
  const cls = FROM_CLASS[m.from] || 'staff';
  return `<div class="msg ${cls}${fresh ? ' new' : ''}"><div class="mh"><b>${esc(m.from)}</b><span class="dim">${Sim.hhmm(m.t)}</span>${m.id ? `<button class="link" data-file="${m.id}">${esc((S.guests.find(g => g.id === m.id) || {}).name || '')}</button>` : ''}</div>${m.title ? `<div class="mt">${esc(m.title)}</div>` : ''}<div>${esc(m.text)}</div>${m.lines ? `<details><summary>The log</summary>${m.lines.map(l => `<div class="dim small">${esc(l)}</div>`).join('')}</details>` : ''}</div>`;
}
// Now: the state of things in a line, then what needs you (left) and the rest of today (right).
const dur = secs => { const m = Math.round(secs / 60); return m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` : `${m}m`; };
function nowTab(v, who) {
  const T = Sim.turnsOf(S), tod = S.t % 86400, inSuite = S.player.room === 'study' || S.player.room === 'stairs', avg = standingAvg();
  const prev = S.standing.length >= 14 ? Math.round(S.standing.slice(-14, -7).reduce((a, x) => a + x, 0) / 7) : null, trend = avg == null || prev == null ? '' : avg > prev + 1 ? ' ↑' : avg < prev - 1 ? ' ↓' : ' →';
  const plan = C.dayPlan(Sim.dowOf(S)), ht = tod < 7 * 3600 ? tod + 86400 : tod, i = plan.findIndex(b => ht >= b.from && ht < b.to), cur = plan[i], nxt = plan[i + 1];
  const next = v.appts[0], days = Math.max(0, 56 - S.day);
  const load = Sim.tonightLoad(S);
  let h = `<div class="strip"><span>Bench <b>${v.bench}/${House.BENCH.length}</b></span><span>Tonight <b>${v.tonight}/${House.BENCH.length}</b>${load.n ? ` <b class="${load.secs > load.window ? 'red' : ''}" title="Tonight's list, in time, against what's left of the Reckoning">· ${dur(load.secs)} of ${dur(load.window)}</b>` : ''}</span><span>Next <b>${next ? esc(next.at + ' ' + next.name) : '—'}</b></span><span>Standing <b>${avg == null ? '—' : avg}${trend}</b></span><span>${S.verdict ? 'Reviewed' : `Review in <b>${days}</b> days`}</span></div>`;
  h += `<p class="dim">${cur ? `${esc(cur.label)} until ${Sim.hhmm(cur.to % 86400)}` : esc(v.block)}${nxt ? `, then ${esc(nxt.label.toLowerCase())}` : ''}. ${v.inCharge === 'warden' ? '' : `In charge: ${v.inCharge === 'deputy' ? 'the Deputy Warden' : 'the staff'}.`}</p>`;
  // Needs you
  const need = [];
  for (const p of v.phone.filter(p => p.still)) { const g = v.guests.find(x => x.id === p.id); if (g && !need.some(n => n.id === g.id)) need.push({ id: g.id, html: `${who(g.id)} <em class="red">${esc((v.track.find(t => t.id === g.id) || {}).where || roomName(g.room))}</em>, not where they should be <span class="dim">(${Math.round(p.mins)} min)</span> <button class="btn mini" data-go="${g.id}">Go there</button>` }); }
  for (const id of v.queues.warden) { const g = v.guests.find(x => x.id === id); if (!g) continue;
    need.push({ id, html: `${who(id)} on the bench${g.wait && g.wait.kind ? `: ${({ intake: 'their intake', review: 'their review', leaving: 'to say goodbye' })[g.wait.kind]}` : g.wait ? ` <span class="bar"><i style="width:${Math.min(100, 100 * g.wait.mins / g.wait.of)}%;background:${WAITC[g.wait.band]}"></i></span> ${Math.round(g.wait.mins)} min` : ''} ${g.wait ? `<button class="btn mini" data-serve="${id}" ${inSuite && !S.player.busy ? '' : 'disabled title="From your study"'}>See now</button>` : ''}` }); }
  for (const g of v.guests.filter(g => g.report)) need.push({ id: g.id, html: `${who(g.id)} on their way to the bench <span class="dim">(${g.report.left > 0 ? Math.ceil(g.report.left) + ' min' : 'late'})</span>` });
  for (const x of v.sanctions.filter(x => x.state === 'dodging')) need.push({ id: x.id, html: `${who(x.id)} <em class="red">isn't at</em> ${esc(x.label.toLowerCase())}` });
  for (const g of v.guests) { const G = S.guests.find(x => x.id === g.id); if (g.owed.length && !['waiting', 'reporting', 'correcting', 'after'].includes(G.state) && !G.talking && !v.sanctions.some(x => x.id === g.id) && !v.ledger.includes(g.id) && !v.appts.some(a => a.id === g.id) && !need.some(n => n.id === g.id))
    need.push({ id: g.id, html: `${who(g.id)} owes for <em class="red">${g.owed.map(o => esc(C.BREACHES[o.key].label.toLowerCase())).join(', ')}</em>. Nothing set yet.` }); }
  for (const t of v.track.filter(t => t.log)) if (!need.some(n => n.id === t.id)) need.push({ id: t.id, html: `${who(t.id)}: ${t.log} unread in the bracelet log <button class="btn mini" data-check="${t.id}">Check</button>` });
  // The rest of today
  const later = [];
  for (const a of v.appts) later.push(`${a.at} · ${who(a.id)}, to see you`);
  for (const x of v.sanctions.filter(x => x.state !== 'dodging')) later.push(`${x.at} · ${who(x.id)}: ${esc(x.label.toLowerCase())}${x.state === 'on' ? ' (now)' : ''}`);
  if (v.ledger.length) later.push(`Tonight: ${v.ledger.map(who).join(', ')}`);
  if (v.sunday && (v.sunday.leaving.length || v.sunday.intakes.length)) later.push(`Changeover: ${v.sunday.leaving.length ? 'leaving, ' + v.sunday.leaving.map(esc).join(', ') + ' (to see you from 16:00)' : ''}${v.sunday.leaving.length && v.sunday.intakes.length ? '; ' : ''}${v.sunday.intakes.length ? 'intakes, ' + v.sunday.intakes.map(esc).join(', ') : ''}.`);
  const ending = S.guests.filter(g => g.present && g.term && g.term.ends - S.day <= 14 && g.term.ends > S.day);
  if (ending.length) later.push(`Terms ending: ${ending.map(g => `${who(g.id)} (${g.term.ends - S.day <= 7 ? 'this Sunday' : 'in a fortnight: review this Sunday'})`).join(', ')}`);
  if (v.rota.length) later.push(`<span class="dim">Breakfast rota: ${v.rota.map(esc).join(', ')}</span>`);
  h += `<div class="cols3"><div><h3>Needs you</h3>${need.length ? need.map(n => `<div class="ti">${n.html}</div>`).join('') : '<p class="dim">Nothing. Walk the house.</p>'}</div><div><h3>Later today</h3>${later.map(x => `<div class="ti">${x}</div>`).join('')}</div><div><h3>Your timetable</h3>${timetable()}</div></div>`;
  return h;
}
// Your timetable, today: the alarm, the day's blocks (the one on now marked, and how many appointments are booked in each), off the
// clock at lights out, and tomorrow's alarm, or a day off.
function timetable() {
  const { plan, i, base } = planNow(), dow = Sim.dowOf(S), W = C.STAFF.warden;
  const onAt = (d, t) => W.some(w => w.dows.includes(d % 7) && t >= w.from && t < w.to), row = (at, text, cls = '') => `<div class="tt ${cls}"><b>${at}</b>${text}</div>`;
  let h = onAt(dow, C.MORNING.rise) ? row('06:00', 'Alarm; the night\'s report', i >= 0 ? 'past' : '') : W.some(w => w.dows.includes(dow)) ? row(Sim.hhmm(W.find(w => w.dows.includes(dow)).from), 'On duty') : row('', 'Your day off', 'dim');
  plan.forEach((b, k) => {
    if (b.kind === 'wake' && b.from >= 24 * 3600) return;   // (tomorrow's rising: after the alarm, below)
    const n = S.appts.filter(a => a.at >= base + b.from && a.at < base + b.to).length;
    h += row(Sim.hhmm(b.from % 86400), b.kind === 'night' ? 'Off the clock' : esc(b.label) + (n ? ` <span class="gold">· ${n} appt${n > 1 ? 's' : ''}</span>` : ''), k === i ? 'on' : k < i ? 'past' : '');
  });
  const tmr = (dow + 1) % 7;
  return h + (onAt(tmr, C.MORNING.rise) ? row('06:00', 'Alarm, tomorrow', 'dim') : row('', 'Tomorrow off', 'dim'));
}
// The House: standing and the review, terms, today's figures, the week's teams and the day.
function houseTab(v) {
  const d = v.today, avg = standingAvg(), V = S.verdict, days = Math.max(0, 56 - S.day), last = S.standing.slice(-14);
  let h = `<div class="cols2"><div><h3>Standing: ${avg == null ? '—' : avg}</h3><div class="spark">${last.map(x => `<i style="height:${Math.max(2, x)}%" title="${x}"></i>`).join('') || '<span class="dim small">From tomorrow.</span>'}</div>` +
    `<p class="dim small">The last fortnight, a bar a day. It rises as their habits settle and the breaches thin out; a newcomer counts for less until they've had a fortnight.</p>` +
    (V ? `<div class="panel verdict"><b>The season's review: ${V.score}</b><br>The licence is <b>${V.level === 'renewed' ? 'renewed' : V.level === 'conditions' ? 'renewed, with conditions' : 'revoked'}</b>. ${V.completed} finished their terms (${V.well} settled); ${V.left} walked out. The house runs on.</div>`
      : `<p>The licence review: <b>day 56</b>, in ${days} days. ${Sim.SEASON.renew}+ renews it; ${Sim.SEASON.conditions}+ with conditions; below that, it's revoked.</p>`) +
    `<p>Terms finished: <b>${S.completed.length}</b> (${S.completed.filter(c => c.well).length} settled) · walked out: <b>${S.left.length}</b></p></div>`;
  h += `<div><h3>Today</h3>` + [['Breaches', d.breaches.minor + d.breaches.moderate + d.breaches.serious], ['Caught', d.caught], ['Owned up', d.confessions], ['Fair / light / hard', `${d.fair} / ${d.under} / ${d.over}`], ['Punishments set / done / dodged', `${d.sanctions} / ${d.sanctionsDone} / ${d.dodged}`], ['Aftercare', d.aftercare], ['Talks', d.talks], ['Undisciplined', d.undisciplined]].map(([k, x]) => `<div class="rowi"><span>${k}</span><b>${x}</b></div>`).join('') + `</div></div>`;
  const by = {}; for (const g of v.guests) (by[g.team || '—'] = by[g.team || '—'] || []).push(g);
  h += `<div class="cols2"><div><h3>This week's teams</h3>${Object.entries(by).map(([t, gs]) => `<div class="rowi"><b>${esc(t)}</b><span>${gs.map(g => esc(g.name)).join(', ')}</span></div>`).join('')}</div>`;
  const plan = C.dayPlan(Sim.dowOf(S)); h += `<div><h3>${esc(v.weekday)}</h3><div class="cols">${plan.map(b => `<div class="small">${Sim.hhmm(b.from % 86400)} ${esc(b.label)}</div>`).join('')}</div></div></div>`;
  return h;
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
  h += `<p><b>Accord:</b> ${g.accord.witnessed ? 'may be witnessed' : 'private only'}; ${g.accord.held ? 'may be held after' : 'not held'}; ${g.accord.implements.map(esc).join(', ')}. Their word: <b>${esc(g.accord.word)}</b>.</p>`;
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
function talk(v) { $('convo').hidden = true; }   // (the old box: the hearing and the decision are conversations now, hearTalk)
// The hearing, as a conversation across your desk, once you're both sat: what they did; what they say for themselves (and your answer to
// it: take their word, press them, or the bracelet's log); then what it's to be, and for a spanking, how; you say it, they answer.
let hearRun = null;
function hearTalk(v) {
  const B = S.player.busy, id = live ? null : B && (B.kind === 'hearing' || B.kind === 'decide') ? B.id : null;
  if (!id) { if (hearRun) { hearRun.D.close(); hearRun = null; } return; }
  if (hearRun && hearRun.id === id) return;
  const g = S.guests.find(x => x.id === id); if (!g || !Dialogue || !Talk) return;
  if (g.enter || g.path.length || S.player.path.length) return;   // (once you're sat, and they are)
  const D = Dialogue.create(lookOf(g)), run = hearRun = { id, D }, H = Talk.HEAR, job = () => S.player.busy;
  const gone = () => hearRun !== run || !job() || job().id !== id, ex = () => Talk.tier(g) === 'defiant' ? 'defiant' : Talk.tier(g) === 'contrite' ? 'sad' : 'neutral';
  const end = () => { D.close(); if (hearRun === run) hearRun = null; };
  (async () => {
    const what = g.owed.map(o => C.BREACHES[o.key].label.toLowerCase()).filter((x, i, a) => a.indexOf(x) === i).join(', ');
    await D.line({ who: 'you', text: Talk.fill(ur.pick(H.open), { what, What: what[0].toUpperCase() + what.slice(1) }) }, 'click');
    if (gone()) return end();
    let ac = job().account;
    if (ac) await D.line({ who: 'sub', text: ac.text, expr: ex() }, 'choices');
    while (ac && ac.state === 'open') {
      const o = await D.choose(H.ask.filter(o => (o.k !== 'press' || !ac.pressed) && (o.k !== 'log' || (ac.log && !ac.logged))));
      if (gone()) return end();
      await D.line({ who: 'you', text: o.label }, 'click');
      A.ask(id, o.k);
      if (gone()) { await D.line({ who: 'you', text: H.nothing }, 'click'); return end(); }   // (a denial believed: nothing left to answer for)
      ac = job().account;
      if (ac.state === 'caught') { await D.line({ who: 'sub', text: Talk.say(H.caught, g, ur), expr: 'sad' }, 'click'); await D.line({ who: 'you', text: H.caughtYou }, 'click'); }
      else if (ac.state === 'open') await D.line({ who: 'sub', text: Talk.say(H.stand, g, ur), expr: ex() }, 'choices');
      else if (ac.said === 'The log bears it out.') await D.line({ who: 'you', text: H.logOk }, 'click');
      else await D.line({ who: 'you', text: H[ac.state] || H.heard }, 'click');
      if (gone()) return end();
    }
    const c = Sim.caseOf(g); if (!c) return end();
    const usual = Sim.decideFor(S, g), tod = S.t % 86400;
    const note = `${H.prompt} It needs ${Engine.BANDS[c.band].label}; the house's usual: ${usual === 'spank' ? 'a spanking' : C.SANCTIONS[usual].label.toLowerCase()}.`;
    const k = (await D.choose(H.decide.filter(o => o.k !== 'early' || tod < 20.5 * 3600), null, note)).k;
    if (gone()) return end();
    const place = k === 'spank' ? (await D.choose(H.place, null, H.placePrompt)).k : null;
    if (gone()) return end();
    const rule = C.RULES[C.BREACHES[c.key].rule] || '';
    await D.line({ who: 'you', text: Talk.fill(ur.pick(H.you[place || k]), { Rule: rule }) }, 'click');
    if (gone()) return end();
    await D.line({ who: 'sub', text: Talk.say(H.reply[place || k], g, ur), expr: ex() }, 'click');
    end();
    if (job() && job().id === id) { if (k === 'spank') job().live = !!Spank; A.decide(id, k, place); }
  })();
}
// Aftercare, as a conversation: how they are (by how it went: v.afterQ), what you say (which is what aftercare it is: Talk.AFTER), and theirs.
let afterRun = null;
function afterTalk(v) {
  const B = S.player.busy, id = live ? null : B && B.kind === 'after' ? B.id : null;
  if (!id) { if (afterRun) { afterRun.D.close(); afterRun = null; } return; }
  const key = id + (B.thanks ? ':thanks' : '');
  if (afterRun && afterRun.key === key) return;
  if (B.chosen && !B.thanks) return;   // (held: that plays in the room; then they thank you)
  const g = S.guests.find(x => x.id === id); if (!g || !Dialogue || !Talk) return;
  if (afterRun) afterRun.D.close();
  const D = Dialogue.create(lookOf(g)), run = afterRun = { id, key, D }, q = B.q || 'fair', T = Talk.AFTER;
  const gone = () => afterRun !== run, end = () => { D.close(); if (afterRun === run) afterRun = null; };
  (async () => {
    // Held, and they let go: they thank you, and go.
    if (B.thanks) { await D.line({ who: 'sub', text: Talk.say(T.thanks, g, ur), expr: 'tender' }, 'click'); end(); A.done(id); return; }
    // After Red: no choice of yours. You say sorry and ask what they need; they say; you answer.
    if (q === 'word') {
      await D.line({ who: 'sub', text: Talk.say(T.theirs.word, g, ur), expr: 'sad' }, 'click'); if (gone()) return;
      await D.line({ who: 'you', text: ur.pick(T.red.you), react: 'tender' }, 'click'); if (gone()) return;
      const need = B.need || 'rest';
      await D.line({ who: 'sub', text: Talk.say(T.red.need[need], g, ur), expr: need === 'held' ? 'tender' : need === 'decline' ? 'sulk' : 'sad' }, 'click'); if (gone()) return;
      await D.line({ who: 'you', text: T.red.reply[need], react: 'tender' }, 'click'); if (gone()) return;
      end(); A.after(id, []); return;
    }
    await D.line({ who: 'sub', text: Talk.say(T.theirs[q], g, ur), expr: q === 'over' ? 'crying' : Talk.tier(g) === 'defiant' ? 'sulk' : 'sad' }, 'choices');
    if (gone()) return;
    // (after an induction: nothing to forgive yet; by day, not "tomorrow")
    const day = S.t % 86400 < 17 * 3600;
    const opts = T.choices.filter(o => !o.accord || g.accord[o.accord]).map(o => Object.assign({}, o, { label: B.induction && T.induction[o.k] || (day && o.day) || o.label }));
    const o = await D.choose(opts);
    if (gone()) return;
    await D.line({ who: 'you', text: o.say || o.label, react: o.k === 'held' ? 'tender' : 'neutral' }, 'click'); if (gone()) return;
    await D.line({ who: 'sub', text: Talk.say(T.reply[o.k], g, ur), expr: o.k === 'held' || o.k === 'kind' ? 'tender' : o.k === 'none' ? 'sulk' : 'neutral' }, 'click'); if (gone()) return;
    end(); A.after(id, o.kinds);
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
    const g = t.staff ? null : S.guests.find(x => x.id === t.id);
    if (g && (g.path.length || g.enter || S.player.path.length)) { if (convo) { convo.D.close(); convo = null; } return; }   // (you sit, they come in and sit down, first)
    const who = g ? lookOf(g) : Object.assign({ name: t.name, expr: 'neutral' }, STAFF_LOOK[t.staff]());
    convo = { key, n: 0, D: Dialogue.create(who), echo: null };
  }
  if (convo.n === t.n || convo.running) return;
  const c = convo; c.n = t.n; c.running = true;
  (async () => {
    // (the induction, once their term's settled: the choices alone. Your "four weeks it is" isn't played; their answer, if you
    // suggested otherwise, is, and then the cards go)
    const bare = !t.done && t.choices.some(o => /^i\d$/.test(o.k));
    const lines = (c.echo && !(bare && !t.lines.length) ? [{ who: 'you', text: c.echo }] : []).concat(t.lines); c.echo = null;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i], lastHold = i === lines.length - 1 && !t.done && !bare ? 'choices' : 'click';
      await c.D.line({ who: l.who === 'you' ? 'you' : 'sub', text: l.text, expr: l.expr }, lastHold);
      if (convo !== c) return;
    }
    if (t.done) { if (!lines.length) await c.D.say('…'); c.running = false; if (convo === c) A.say('end'); return; }
    const o = await c.D.choose(t.choices, null, bare ? null : t.prompt, { bare });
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
const walking = () => { const B = S.player.busy, g = B && ((!B.kind && B.until == null) || B.kind === 'talk' || B.kind === 'hearing' || B.kind === 'after') && S.guests.find(x => x.id === B.id); return !!g && (S.player.path.length > 0 || g.path.length > 0); };
let beat = null;
function arrived() {
  const B = S.player.busy; if (live || jumping || !Spank || !B || B.kind || B.until != null) return;
  const g = S.guests.find(x => x.id === B.id); if (!g || S.player.path.length || g.path.length) return;
  if (B.x && (B.x.induction || B.x.heard) || !Dialogue || !Talk) {
    // (a beat in place, over the desk or across your knee, before it begins)
    if (!B.x || B.x.station !== 'study') { scene(g); return; }
    if (!beat || beat.id !== g.id) beat = { id: g.id, at: performance.now() };
    if (performance.now() - beat.at > 900) { beat = null; scene(g); }
    return;
  }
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
// (the scene's controls: one column beside the picture, or two if one would need a scroll)
function fitScene() {
  const sc = document.getElementById('scene'), ctl = sc && sc.querySelector('.ctl'); if (!ctl) return;
  sc.classList.remove('twocol');   // (measured as one column; the class goes back in the same moment, so nothing flickers)
  if (ctl.scrollHeight > ctl.clientHeight + 1) sc.classList.add('twocol');
}
function scene(g) {
  const id = g.id; live = id;
  const fitT = setInterval(() => { if (live !== id) { clearInterval(fitT); return; } fitScene(); }, 250); $('convo').hidden = true; closeMenu();
  const c = S.player.busy.c, st = Sim.view(S).player.station, room = (st && st.room) || S.player.room;
  const setting = { floor: { boards: 'boards', flags: 'flags', tiles: 'flags', grass: 'grass', gravel: 'earth', earth: 'earth', woods: 'grass' }[floorOf(room)], seat: SEAT(st && st.otk), over: st && st.over ? (/desk/i.test(st.over) ? 'desk' : 'table') : null };
  Spank.open({ look: Engine.Sub.create({ name: g.name, age: g.age, look: g.look }).look, body: g.body, profile: g.profile, rel: Guests.rel(g), marks: {},
    rng: Engine.Rng.create((S.t * 31 + 7) >>> 0), name: g.name, word: 'Red', scale: 1, hideMarks: false, still: false, setting,
    clothes: { top: 'down', bottoms: 'up', under: 'up' },   // (always clothed to begin with)
    handOnly: !!(S.player.busy.x && S.player.busy.x.immediate && S.player.busy.station !== 'study'),   // (away from your study: the hand alone)
    voice: Talk ? { you: k => Talk.SCENE.you[k] || null, react: k => Talk.SCENE.you[k] ? Talk.say(Talk.SCENE.react, g, ur) : null } : { react: () => null, you: () => null }, say: () => null, strokes: [4, 30, 12],
    aim: Object.assign({}, Engine.BANDS[c.band]), overLabel: st && st.over || undefined, otkOnly: !!(st && !st.over), position: st && st.place === 'over' && st.over ? 'arm' : 'otk' }).then(res => {
    live = null;
    const B = S.player.busy;
    if (B && B.id === id) {
      // (the clock stopped for it; now the time it takes, by what you set out to give: CORRECTION)
      for (let t = 0, n = C.CORRECTION[B.c.band] || 0; t < n; t += 10) Sim.step(S, 10, ctl);
      A.finish(id, { peak: res && res.peak || 0, word: res && res.outcome === 'word' });
    }
  });
}

// ── A guest, clicked: what you can do ──
function guestAt(cx, cy) {
  let best = null, bd = 1e9;
  for (const g of S.guests) if (g.present && sees(S.player, g)) { const [x, y] = pic.toPx(g.x, g.y); if (Math.abs(cx - x) < 15 && cy < y + 4 && cy > y - 62) { const d = Math.abs(cx - x) + Math.abs(cy - y + 30); if (d < bd) { bd = d; best = g; } } }
  return best;
}
// ── The interaction menu: press E beside someone, or click them (they stop where they are, and you walk over; it opens when you're there).
// A list: click one, or its number; Esc or E closes it, Backspace goes back. The clock stops while it's open. ──
let menu = null, hailing = null;
const whoOf = m => m.kind === 'guest' ? S.guests.find(g => g.id === m.id) : m.kind === 'cook' ? S.cook : S.steward;
const hailKey = m => m.kind === 'guest' ? m.id : m.kind;
const reach = (e, d = 1.9) => e && e.room === S.player.room && Math.hypot(e.x - S.player.x, e.y - S.player.y) <= d;
function nearest() {
  const P = S.player, cands = S.guests.filter(g => g.present && sees(P, g)).map(g => ({ kind: 'guest', id: g.id, e: g }));
  if (S.cook.on && !S.cook.away && sees(P, S.cook)) cands.push({ kind: 'cook', e: S.cook });
  if (S.steward.on && !S.steward.asleep && sees(P, S.steward)) cands.push({ kind: 'steward', e: S.steward });
  const c = cands.filter(c => reach(c.e, 2.6)).sort((a, z) => Math.hypot(a.e.x - P.x, a.e.y - P.y) - Math.hypot(z.e.x - P.x, z.e.y - P.y))[0];
  return c ? { kind: c.kind, id: c.id } : null;
}
function hail(m) {
  const e = whoOf(m), P = S.player; if (!e || P.busy || P.who !== 'warden') return;
  if (hailing) release(hailing);
  if (reach(e)) { openMenu(m); return; }
  A.hail(hailKey(m), true);
  const pt = House.openNear(e.x + (P.x < e.x ? -0.9 : 0.9), e.y, e.room);
  if (!A.goTo({ x: pt.x, y: pt.y, room: e.room })) { release(m); return; }
  hailing = m;
}
function release(m) { A.hail(hailKey(m), false); }
function hailStep() {
  if (!hailing) return;
  const e = whoOf(hailing), P = S.player;
  if (reach(e)) { const m = hailing; hailing = null; P.path = []; openMenu(m); return; }
  if (!e || P.busy || !P.path.length) { release(hailing); hailing = null; }   // (gone, or you've stopped short, or something came up)
}
function openMenu(m, sub = null) { A.hail(hailKey(m), true); menu = Object.assign({}, m, { sub }); renderMenu(); }
function closeMenu() { if (menu) release(menu); menu = null; $('imenu').hidden = true; }
function menuItems(m) {
  const P = S.player, busy = !!P.busy, tod = S.t % 86400;
  if (m.kind === 'cook') return [['Talk', !busy && reach(S.cook, 3), () => A.talk('cook'), 'Walk up to them first']];
  if (m.kind === 'steward') { const due = !S.reported && S.steward.task && S.steward.task.kind === 'report'; return [['The night\'s report', due && !busy && reach(S.steward, 3), () => A.talk('steward'), due ? 'Walk up to them first' : 'Nothing to report yet']]; }
  const g = whoOf(m), near = Math.hypot(g.x - P.x, g.y - P.y), owed = g.owed.length > 0, free = owed && g.state === 'routine' && !g.sanction, sub = k => () => { menu.sub = k; renderMenu(); };
  const c = owed ? Sim.caseOf(g) : null, handOnly = c && c.band > C.HAND_CAP ? ` <span class="dim">(the hand: ${Engine.BANDS[C.HAND_CAP].label} at most)</span>` : '';
  let items;
  if (m.sub === 'where') {
    const st = House.stationFor(g.room);
    items = g.accord.witnessed ? [[st.otk.label.replace(/^./, x => x.toUpperCase()) + handOnly, true, () => correct(g.id, 'here', 'otk')], st.over && [st.over.label.replace(/^./, x => x.toUpperCase()) + handOnly, true, () => correct(g.id, 'here', 'over')]].filter(Boolean) : [];
    items.push([g.accord.witnessed ? 'In your study' : 'In your study <span class="dim">(their Accord: private only)</span>', true, () => correct(g.id, 'here', 'study')]);
  } else if (m.sub === 'when') {
    const base = S.t - tod, load = Sim.tonightLoad(S), mins = dur;
    items = Sim.slotsFor(S).filter(t => t > tod + 300 && t <= Sim.turnsOf(S).appointBy).map(t => { const n = S.appts.filter(a => Math.abs(a.at - (base + t)) < 15 * 60).length;
      return [`${Sim.hhmm(t)} <span class="dim">${n}/${C.PER_SLOT}</span>`, free && n < C.PER_SLOT, () => A.appoint(g.id, t), n >= C.PER_SLOT ? 'That slot\'s full' : 'Nothing to answer for']; });
    items.push([`Tonight <span class="${load.secs > load.window ? 'red' : 'dim'}">${load.n}/${House.BENCH.length} · ${mins(load.secs)} of ${mins(load.window)}</span>`, free && !S.ledger.includes(g.id) && Sim.view(S).tonight < House.BENCH.length, () => A.writeUp(g.id), 'Six at the Reckoning, at most']);
  } else if (m.sub === 'punish') items = Object.entries(C.SANCTIONS).map(([k, x]) => [x.label, free && (x.when !== 'now' || (!busy && near <= 6)) && !(k === 'early' && tod >= 20.5 * 3600), () => A.sanction(g.id, k), x.blurb]);
  else items = [
    [g.approach ? 'They want a word' : 'Talk', !busy && near <= 2.5 && g.state === 'routine' && !g.breach && !g.sanction, () => A.talk(g.id), 'Not while they\'re in the middle of something'],
    ['Correct them here…', !busy && owed && g.state !== 'waiting', sub('where'), 'Nothing to answer for', true],
    ['Go and wait on the bench', !busy && free && Sim.benchCount(S) < House.BENCH.length, () => A.report(g.id), 'Nothing to answer for, or the bench is full'],
    ['See me at…', free, sub('when'), 'Nothing to answer for', true],
    ['Punish…', free, sub('punish'), 'Nothing to answer for', true],
    ['Praise', !busy && near <= 4 && !g.breach, () => A.praise(g.id)],
    ['Their file', true, () => { openTablet('guests'); fileOf = g.id; renderTablet(); }],
  ];
  if (m.sub) items.push(['‹ Back', true, () => { menu.sub = null; renderMenu(); }, '', true]);
  return items;
}
function pickMenu(i) {
  const it = menu && menuItems(menu)[i]; if (!it || !it[1]) return;
  const keep = it[4], m = menu; if (!keep) closeMenu(); it[2](); if (keep && menu === m) renderMenu();
}
function renderMenu() {
  const m = menu, e = whoOf(m), box = $('imenu'); if (!e) { closeMenu(); return; }
  const items = menuItems(m), g = m.kind === 'guest' ? e : null, c = g && g.owed.length ? Sim.caseOf(g) : null;
  const name = g ? g.name : m.kind === 'cook' ? (e.who === 'relief' ? 'Relief cook' : 'Cook') : 'Night Steward';
  const status = g ? (c ? `Owes: <em class="red">${esc(C.BREACHES[c.key].label.toLowerCase())}</em>, ${Engine.BANDS[c.band].label}` : 'Owes nothing') : '';
  box.innerHTML = `<div class="mh"><b>${esc(name)}</b>${status ? `<span class="dim">${status}</span>` : ''}</div>` +
    items.map(([lab, ok, , why], i) => `<button class="btn" data-i="${i}"${ok ? '' : ' disabled'}${!ok && why ? ` title="${esc(why)}"` : ''}><span class="k">${i + 1}</span><span>${lab}</span></button>`).join('') +
    `<div class="dim small">E or Esc to close</div>`;
  for (const b of box.querySelectorAll('[data-i]')) b.onclick = ev => { ev.stopPropagation(); pickMenu(+b.dataset.i); };
  box.hidden = false;
  // (beside them on screen, kept in the window)
  const [x, y] = pic.toPx(e.x, e.y), r = cv.getBoundingClientRect(), sx = r.left + (x - cam.x) / CW * r.width, sy = r.top + (y - cam.y) / CH * r.height;
  const w = box.offsetWidth, h = box.offsetHeight, right = sx + 40 + w < innerWidth - 8;
  box.style.left = Math.round(right ? sx + 40 : Math.max(8, sx - 40 - w)) + 'px';
  box.style.top = Math.round(Math.max(8, Math.min(innerHeight - h - 8, sy - h / 2 - 30))) + 'px';
}
// ── Overheard: what guests say to each other, as a bubble over them a few seconds (real ones: the house's are too quick to read) ──
const bubbles = []; let heardT = 0;
function chatterIn(v) {
  for (const c of S.chatter) if (c.t > heardT && c.t <= S.t) { heardT = c.t; bubbles.push({ id: c.id, text: c.text, kind: c.kind, until: animT + 3.5 + c.text.length * 0.04 }); }
  while (bubbles.length && (bubbles[0].until < animT || bubbles.length > 4)) bubbles.shift();
}
function drawBubbles() {
  ctx.font = FONT;
  for (const b of bubbles) {
    const g = S.guests.find(x => x.id === b.id); if (!g || !g.present || g.room !== S.player.room && !sees(S.player, g)) continue;
    const [gx, gy] = pic.toPx(g.x, g.y), words = b.text.split(' '), lines = [''];
    for (const w of words) { const t = lines[lines.length - 1] ? lines[lines.length - 1] + ' ' + w : w; if (ctx.measureText(t).width > 130) lines.push(w); else lines[lines.length - 1] = t; }
    const w = Math.max(...lines.map(l => ctx.measureText(l).width)) + 6, h = lines.length * 11 + 4;
    const x = Math.round(Math.max(2, Math.min(CW - w - 2, gx - cam.x - w / 2))), y = Math.round(Math.max(2, gy - cam.y - 70 - h));
    ctx.fillStyle = b.kind === 'plan' ? 'rgba(250,228,200,0.94)' : 'rgba(251,243,228,0.92)'; ctx.fillRect(x, y, w, h);
    ctx.fillRect(Math.round(gx - cam.x) - 1, y + h, 3, 3);
    lines.forEach((l, i) => pixText(l, x + 3, y + 10 + i * 11, b.kind === 'plan' ? '#8a3a1a' : '#3a2228'));
  }
}
const toWorld = e => {
  const b = cv.getBoundingClientRect(), cx = (e.clientX - b.left) / b.width * CW + cam.x, cy = (e.clientY - b.top) / b.height * CH + cam.y, [mx, my] = pic.toM(cx, cy);
  return { mx, my, cx, cy, sx: e.clientX - b.left, sy: e.clientY - b.top };
};
cv.addEventListener('click', e => {
  if (!S || S.player.who !== 'warden' || live || jumping || !pic) return;
  if (menu) { closeMenu(); return; }   // (a click away from it closes it)
  if (hailing) { release(hailing); hailing = null; }
  const { mx, my, cx, cy, sx, sy } = toWorld(e);
  const g = guestAt(cx, cy); if (g) { hail({ kind: 'guest', id: g.id }); return; }
  { const K = S.cook; if (K.on && !K.away && sees(S.player, K)) { const [x, y] = pic.toPx(K.x, K.y); if (Math.abs(cx - x) < 15 && cy < y + 4 && cy > y - 62) { hail({ kind: 'cook' }); return; } } }
  { const St = S.steward; if (St.on && !St.asleep && sees(S.player, St)) { const [x, y] = pic.toPx(St.x, St.y); if (Math.abs(cx - x) < 15 && cy < y + 4 && cy > y - 62) { hail({ kind: 'steward' }); return; } } }
  // (your bed: off the clock, a click on it ends the day)
  { const f = S.player.room === House.BED.room && (House.FURNITURE[S.player.room] || []).find(f => f.kind === 'bed' && mx > f.x - 0.1 && mx < f.x + f.w + 0.1 && my > f.y - 0.7 && my < f.y + f.h + 0.2);
    if (f && !S.player.busy) { if (!A.sleep()) note = { text: S.offClock ? 'Not now.' : `Not yet: you're on until ${Sim.hhmm(Sim.turnsOf(S).lightsOut)}.`, until: animT + 3 }; return; } }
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
  if (k === 'm') { openTablet('messages'); return; }
  if (tabOpen) return;
  // (the interaction menu: E beside someone opens it; while it's open, a number picks, Backspace goes back, E or Esc closes it)
  if (menu) {
    if (k === 'e' || k === 'escape') closeMenu();
    else if (/^[1-9]$/.test(k)) pickMenu(+k - 1);
    else if (k === 'backspace' && menu.sub) { menu.sub = null; renderMenu(); }
    e.preventDefault(); return;
  }
  if (k === 'e' && !document.getElementById('talk') && !S.player.busy) { const m = nearest(); if (m) { if (hailing) { release(hailing); hailing = null; } openMenu(m); } e.preventDefault(); return; }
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
  if (hailing) { release(hailing); hailing = null; }   // (walking off on your own: you let them go)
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
      if (now >= jumping.go) for (let i = 0; i < 54 && away(); i++) { Sim.step(S, 10, ctl); if (S.player.who !== 'warden') jumping.why = 'off'; }
      msgLog(); blockSeen = null; $('jumpClock').textContent = Sim.view(S).clock;
      if (!away()) endJump();
    } else if (!tabOpen && !held && !live && !preRun && !noticeOn && !thought && !menu && !Sim.paused(S)) {
      let game = real * (S.player.busy && !walking() ? C.CLOCK.scene : Sim.R) * speed;
      while (game > 0) { const dt = Math.min(10, game); steer(dt); Sim.step(S, dt, ctl); game -= dt; }
      animT += real; msgLog(); blockPing(); hailStep(); arrived();
      if ((sinceSave += real) > 60) autosave();
    }
    draw();
    if (frame % 6 === 0) { hud(); if (tabOpen && frame % 30 === 0) renderTablet(); }
    if (frame % 60 === 0) snap();   // (the HUD's height can change)
  }
  requestAnimationFrame(tick);
}
function fit() {
  const st = $('stage'), w = innerWidth - 16, h = innerHeight - 70;
  // (each pixel of the art a whole number of the screen's own pixels, whatever the display's scaling: 125% and 150% included)
  const dpr = devicePixelRatio || 1, k = Math.max(1, Math.min(Math.floor(w * dpr / CW), Math.floor(h * dpr / CH)));
  zoom = k / dpr;
  cv.style.width = CW * zoom + 'px'; cv.style.height = CH * zoom + 'px'; st.style.width = CW * zoom + 'px'; st.style.setProperty('--z', zoom);
  snap();
}
// (and its corner on a whole screen pixel too: centred, an odd-sized room, or a HUD of a fractional height, puts it on a half one)
function snap() {
  const st = $('stage'), d = devicePixelRatio || 1; st.style.transform = '';
  const r = cv.getBoundingClientRect(), fx = r.left * d - Math.round(r.left * d), fy = r.top * d - Math.round(r.top * d);
  if (Math.abs(fx) > 0.01 || Math.abs(fy) > 0.01) st.style.transform = `translate(${-fx / d}px, ${-fy / d}px)`;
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
$('pager').querySelector('img').src = Icons.url('talk', 2);
$('pager').onclick = () => openTablet('messages');
$('tabSaves').onclick = () => { if (intro) return; tab = 'saves'; fileOf = null; renderTablet(); };
$('tabBtn').onclick = () => tabOpen ? closeTablet() : openTablet();
$('tabClose').onclick = closeTablet;
// ── Saving: the whole house is plain JSON (Sim's state), so a save is that, with your messages. An autosave each minute of play and when you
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
    localStorage.setItem(SAVE + k, JSON.stringify({ v: 2, S, msgs, seenLog }));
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
  if (convo) { convo.D.close(); convo = null; } if (afterRun) { afterRun.D.close(); afterRun = null; } if (thought) { thought.D.close(); thought = null; } notices = []; closeNotice(); fromBench = null; nextDue = false; intro = null; msgs = d.msgs || (d.pages || []).filter(p => p.from !== 'Bracelet'); pingSeen = S.t; seenLog = Math.min(d.seenLog || 0, S.log.length);
  live = null; jumping = null; talkKey = ''; note = { text: `Loaded: ${Sim.view(S).clock}.`, until: animT + 3 }; sinceSave = 0;
  // (saved mid-walk to a correction: it opens when you're both there, as ever)
  return true;
}
addEventListener('pagehide', () => { if (S && !WALK) autosave(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && S && !WALK) autosave(); });
function start(o) {
  S = Sim.create({ seed: o.seed, offMode: o.off, dayZero: true }); S.human = true; A = Sim.api(S);
  Object.assign(S.player, House.SUITE, { path: [] }); seenLog = S.log.length; pingSeen = S.t;
  msgs = briefing(); intro = { i: 0 };
}
const q = new URLSearchParams(location.search);
function enter() {
  $('gate').remove(); $('game').hidden = false; if (Sound && Sound.unlock) Sound.unlock();
  start({ seed: +q.get('seed') || ((Math.random() * 1e6) | 0), off: q.get('off') || ($('offSel') && $('offSel').value) || 'skip' });
  fit(); openTablet('messages');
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
window.__S = () => S; window.__G = { correct, openTablet, closeTablet, msgs: () => msgs, intro: () => intro, scene, saveTo, loadFrom, A: () => A, px: (x, y) => { const [a, b] = pic.toPx(x, y), r = cv.getBoundingClientRect(); return [r.left + (a - cam.x) / CW * r.width, r.top + (b - cam.y) / CH * r.height]; }, menu: () => menu && { kind: menu.kind, id: menu.id, sub: menu.sub, items: menuItems(menu).map(i => [i[0].replace(/<[^>]+>/g, ''), !!i[1]]) }, hailing: () => hailing, notices: () => ({ on: noticeOn, n: notices.length, tab: tabOpen, held, live, preRun, thought: !!thought }) };
requestAnimationFrame(tick);
})();
