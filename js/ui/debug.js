// Linden Hold: the sim's debug view (debug.html). A top-down plan of the house drawn from js/house.js, the guests and you as Subbi's room
// sprites (vendor/subbi/ui/avatar.js) with the markers over them (docs/design.md §9), the bench with its wait rings, and a panel with the
// clock, the bench, who waits later, the phone, the selected guest and the log. Click the floor to walk; click a guest for what you can do. With "Play my
// corrections" on, your corrections open Subbi's own scene (vendor/subbi/ui/spank.js) and the sim keeps running while you're in it;
// otherwise they're played headless and take as long as the engine says (js/play.js).
(function () {
'use strict';
const { Sim, Bot, House, Content: C, Engine, Avatar, Pix, Spank, Guests } = window;
const PX = 12, OY = 2.5, W = 106 * PX, H = (40 + OY) * PX;   // OY: room above the plan for the figures along its top edge
const $ = id => document.getElementById(id);
const cv = $('plan'), ctx = cv.getContext('2d');
cv.width = W; cv.height = H;
let S, A, speed = 1, paused = false, sel = null, keys = {}, live = null, last = performance.now(), frame = 0;
const WARDEN_LOOK = { skin: '#c98d68', hair: '#3a3a3e', hairStyle: 'short', eyes: '#4a3020', top: '#3a3a3e', bottoms: '#2a2a2e', shoes: '#2a201c', topStyle: 'long', bottomsStyle: 'trousers' };
const DEPUTY_LOOK = { skin: '#8d5a3c', hair: '#1a1416', hairStyle: 'short', eyes: '#3a2418', top: '#5a3a4a', bottoms: '#2a2a2e', shoes: '#2a201c', topStyle: 'long', bottomsStyle: 'trousers' };
const COOK_LOOK = { skin: '#e0b090', hair: '#6a4028', hairStyle: 'ponytail', eyes: '#3a4a2a', top: '#e8e0d0', bottoms: '#4a4a52', shoes: '#2a201c', topStyle: 'long', bottomsStyle: 'skirt' };
const NIGHT_STEWARD_LOOK = { skin: '#eec1a0', hair: '#8a8a92', hairStyle: 'bob', eyes: '#3a5a8a', top: '#4a5a3a', bottoms: '#3a3a3e', shoes: '#2a201c', topStyle: 'long', bottomsStyle: 'skirt' };

function start() {
  const seed = +$('seed').value || 1;
  S = Sim.create({ seed, offMode: $('offmode').value }); A = Sim.api(S); sel = null; live = null;
  Object.assign(S.player, House.SUITE);
}

// ── Sprites ──
const sprites = new Map();
function sprite(look, body, pose, facing, f, arms) {
  const k = JSON.stringify([look, body, pose, facing, f, arms]);
  if (!sprites.has(k)) { const s = Avatar.draw(look, { body, pose, facing, frame: f, arms }); sprites.set(k, { c: Pix.toCanvas(s.data, s.w, s.h), ax: s.ax, ay: s.ay }); }
  return sprites.get(k);
}
const SCALE = 0.55;
// Poses on the plan: Subbi's stand, walk, sit and floor (kneeling); lying in bed, and across a lap or bent over, are the standing figure
// turned on its side.
function drawFigure(look, body, x, y, o = {}) {
  if (o.pose === 'lie' || o.pose === 'over') {
    const sp = sprite(look, body, 'stand', 'front', 0), w = sp.c.width * SCALE, h = sp.c.height * SCALE;
    ctx.save(); ctx.translate(x * PX, y * PX); ctx.rotate(o.pose === 'lie' ? -Math.PI / 2 : Math.PI / 2.4); ctx.drawImage(sp.c, -w / 2, -h / 2, w, h); ctx.restore();
    return { top: y * PX - w / 2 - 4 };
  }
  const sp = sprite(look, body, o.pose || 'stand', o.facing || 'front', o.frame || 0, o.arms);
  const w = sp.c.width * SCALE, h = sp.c.height * SCALE;
  ctx.save(); if (o.flip) { ctx.translate(x * PX, 0); ctx.scale(-1, 1); ctx.translate(-x * PX, 0); }
  ctx.drawImage(sp.c, x * PX - sp.ax * SCALE, y * PX - sp.ay * SCALE, w, h); ctx.restore();
  return { top: y * PX - sp.ay * SCALE };
}

// ── The plan ──
const FLOOR = { in: '#4a3a32', out: '#33452e', oob: '#22301f' };
function drawPlan() {
  for (const r of House.ROOMS) {
    ctx.fillStyle = r.ground === 'earth' ? '#5a4a36' : r.suite ? '#5a3a3e' : r.floor === 1 && !r.id.startsWith('dorm') && r.id !== 'passage' && r.id !== 'landing' ? '#4e3e3a' : FLOOR[r.kind];
    ctx.fillRect(r.x * PX, r.y * PX, r.w * PX, r.h * PX);
    ctx.strokeStyle = r.kind === 'in' ? '#c8b8a0' : '#5a6a4a'; ctx.lineWidth = r.kind === 'in' ? 2 : 1;
    ctx.strokeRect(r.x * PX + 1, r.y * PX + 1, r.w * PX - 2, r.h * PX - 2);
    ctx.fillStyle = 'rgba(242,226,196,0.55)'; ctx.font = '11px system-ui'; ctx.fillText(r.label, r.x * PX + 5, r.y * PX + 13);
  }
  ctx.fillStyle = '#c8b8a0'; ctx.font = 'bold 11px system-ui'; ctx.fillText('GROUND FLOOR', 0, -0.9 * PX); ctx.fillText('UPSTAIRS', (House.UP_X + House.HX) * PX, -0.9 * PX);
  for (const [a, b, x, y, wide] of House.DOORS) { if ((a === 'stairs' && b === 'landing') || wide > 2) continue; ctx.fillStyle = '#e8b84a'; ctx.fillRect(x * PX - 4, y * PX - 4, 8, 8); }
  // The stairs: a wide first flight rising north to the half-landing in the corner, a narrower second along the back wall; upstairs, the well.
  const line = (x1, y1, x2, y2) => { ctx.beginPath(); ctx.moveTo(x1 * PX, y1 * PX); ctx.lineTo(x2 * PX, y2 * PX); ctx.stroke(); };
  const St = House.STAIR;
  for (const ox of [0, House.UP_X]) {
    ctx.strokeStyle = ox ? 'rgba(200,184,160,0.45)' : '#c8b8a0'; ctx.lineWidth = 1;
    const A1 = St.first, B1 = St.second, Hf = St.half;
    for (let k = 0; k <= A1.treads; k++) { const y = A1.y + A1.h * k / A1.treads; line(ox + A1.x, y, ox + A1.x + A1.w, y); }
    for (let k = 0; k <= B1.treads; k++) { const x = B1.x + B1.w * k / B1.treads; line(ox + x, B1.y, ox + x, B1.y + B1.h); }
    ctx.strokeRect((ox + Hf.x) * PX, Hf.y * PX, Hf.w * PX, Hf.h * PX); line(ox + A1.x + A1.w, A1.y, ox + A1.x + A1.w, A1.y + A1.h); line(ox + B1.x, B1.y + B1.h, ox + B1.x + B1.w, B1.y + B1.h);
  }
  ctx.strokeStyle = '#e8b84a'; ctx.setLineDash([4, 4]); ctx.lineWidth = 1; line(House.STAIR_FOOT.x, House.STAIR_FOOT.y, House.STAIR_FOOT.x, 0.6); line(House.STAIR_FOOT.x, 0.6, House.STAIR_HEAD.x - House.UP_X, 0.6); ctx.setLineDash([]);
  // The grounds' walls and fences: stone (the garden's west and south, the barn), the garden's picket fence, the high wooden fence.
  for (const b of House.BOUNDS) {
    ctx.save(); ctx.strokeStyle = b.kind === 'stone' ? '#9a9a92' : b.kind === 'picket' ? '#e8e0d0' : '#7a5a34'; ctx.lineWidth = b.kind === 'stone' ? 5 : b.kind === 'fence' ? 4 : 2;
    if (b.kind === 'picket') ctx.setLineDash([3, 3]);
    line(b.x1, b.y1, b.x2, b.y2); ctx.restore();
  }
  for (const d of House.DOORS) if (d[5] && d[5].gate) { ctx.fillStyle = '#c8443a'; ctx.fillRect(d[2] * PX - 3, d[3] * PX - 6, 6, 12); ctx.fillStyle = 'rgba(242,226,196,0.75)'; ctx.font = '8px system-ui'; ctx.fillText('gate, bolted inside', d[2] * PX + 5, d[3] * PX + 12); }
  { const g = House.IRON_GATE; ctx.fillStyle = '#3a3a44'; ctx.fillRect(g.x * PX - 9, g.y * PX - 7, 6, 14); ctx.fillStyle = 'rgba(242,226,196,0.75)'; ctx.font = '8px system-ui'; ctx.fillText('iron gate (staff)', g.x * PX + 2, g.y * PX + 16); }
  // The furniture.
  drawFurniture();
  // The benches, either side of the study door.
  ctx.fillStyle = '#8a5a3a'; for (const b of House.BENCHES) ctx.fillRect(b.x * PX, b.y * PX, b.w * PX, b.h * PX);
}

const FCOL = { bed: '#8a7a9a', locker: '#6a5a4a', table: '#7a5a3a', bench: '#6a4a30', desk: '#7a5a3a', chair: '#6a4a30', armchair: '#7a4a4a', shelves: '#5a3e2a',
  rug: 'rgba(150,70,60,0.28)', wardrobe: '#5a4030', dresser: '#5a4030', range: '#3a3a3e', sink: '#8a9aa8', worktop: '#7a6a5a', larder: '#5a4030', basin: '#c8d0d8',
  wc: '#d8dce0', plant: '#4e7a40', basket: '#c8a468', pans: '#8a6a4c', stall: '#c8b49a', vanity: '#8a6a4c', shower: '#9ab8c8', bath: '#d8dce0', rail: '#8a8a8a', cabinet: '#4a2e22', stool: '#6a4a30', fire: '#a8503a', clock: '#5a3a2a', board: '#c8b890',
  hooks: '#8a7a6a', stand: '#6a5a4a', serving: '#6a4a30', trough: '#7a8a8a', glass: 'rgba(170,210,200,0.35)', compost: '#4a3a2a', workbench: '#7a5a3a',
  rack: '#5a4a3a', horse: '#7a5a3a', stack: '#8a6a4a', press: '#5a4030', tree: '#2e5a2a' };
function drawFurniture() {
  for (const items of Object.values(House.FURNITURE)) for (const f of items) {
    if (f.kind === 'stair' || f.kind === 'well') continue;   // (drawn as the stairs)
    ctx.fillStyle = FCOL[f.kind] || '#6a5a4a';
    if (f.kind === 'tree') { ctx.beginPath(); ctx.arc(f.x * PX, f.y * PX, f.w / 2 * PX, 0, Math.PI * 2); ctx.fill(); continue; }
    ctx.fillRect(f.x * PX, f.y * PX, f.w * PX, f.h * PX);
    if (f.kind === 'bed') { ctx.fillStyle = '#e8e0d0'; const pw = Math.min(f.w, f.h) * 0.8; if (f.w > f.h) ctx.fillRect(f.x * PX + 1, f.y * PX + 2, 0.5 * PX, f.h * PX - 4); else ctx.fillRect(f.x * PX + 2, f.y * PX + 1, f.w * PX - 4, 0.5 * PX); }
    if (f.label && f.w * PX > 26) { ctx.fillStyle = 'rgba(250,240,220,0.75)'; ctx.font = '8px system-ui'; ctx.fillText(f.label, f.x * PX + 2, f.y * PX + Math.min(f.h * PX - 2, 9)); }
  }
}
const MOOD = { calm: '#8ab8d8', restless: '#d8c87a', mischievous: '#e8963a', defiant: '#e0505a', contrite: '#b89ae0' };
const WAITC = { green: '#6aa05a', amber: '#e8b84a', red: '#c8443a' };
const LINES = ['Whatever.', 'Oh, come on.', 'Not again…', 'Fine. FINE.', 'You\'re not my—', 'I was going to!', 'Seriously?'];
function drawGuest(v, g) {
  const moving = g.path.length > 0, f = moving ? Math.floor(frame / 8) % 4 : 0;
  const dx = moving ? g.path[0].x - g.x : 0;
  const pz = v.pose || { pose: 'stand' }, pose = pz.pose;
  const { top } = drawFigure(g.look, g.body, g.x, g.y, { pose, frame: f, arms: pz.arms, facing: moving ? (g.path[0].y < g.y ? 'back' : 'front') : pz.facing || 'front', flip: dx < -0.01 });
  const x = g.x * PX, y = top - 4;
  if (sel === g.id) { ctx.strokeStyle = '#fbf3e4'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(x, g.y * PX, 11, 5, 0, 0, Math.PI * 2); ctx.stroke(); }
  // The wait ring: how far through their patience, coloured by band.
  if (v.wait) {
    const fr = Math.min(1, v.wait.mins / v.wait.of);
    ctx.lineWidth = 3; ctx.strokeStyle = '#3a2a30'; ctx.beginPath(); ctx.arc(x, y - 6, 8, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = WAITC[v.wait.band]; ctx.beginPath(); ctx.arc(x, y - 6, 8, -Math.PI / 2, -Math.PI / 2 + fr * Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#fbf3e4'; ctx.font = '9px system-ui'; ctx.textAlign = 'center'; ctx.fillText(Math.round(v.wait.mins), x, y - 3); ctx.textAlign = 'left';
  } else {
    // The mood pip, and what's going on.
    const mood = v.markers.find(m => MOOD[m]);
    if (mood) { ctx.fillStyle = MOOD[mood]; ctx.beginPath(); ctx.arc(x, y - 4, 4, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#1a1418'; ctx.lineWidth = 1; ctx.stroke(); }
    const tags = [];
    if (v.breach) tags.push(C.BREACHES[v.breach].label);
    if (v.report) tags.push('⏱ ' + (v.report.left > 0 ? Math.ceil(v.report.left) + 'm' : 'overdue'));
    if (v.markers.includes('owed') && !v.report) tags.push('!');
    if (v.markers.includes('late')) tags.push('late');
    if (v.markers.includes('away')) tags.push('📍');
    if (tags.length) { ctx.font = '10px system-ui'; const t = tags.join(' · '), w = ctx.measureText(t).width + 6; ctx.fillStyle = v.report && v.report.left <= 0 ? '#c8443a' : '#fbf3e4'; ctx.fillRect(x - w / 2, y - 22, w, 13); ctx.fillStyle = '#3a2228'; ctx.fillText(t, x - w / 2 + 3, y - 12); }
    if (v.markers.includes('defiant')) {
      const line = LINES[(g.name.length + Math.floor(g.defiantUntil / 7)) % LINES.length]; ctx.font = 'italic 11px system-ui';
      const w = ctx.measureText(line).width + 10; ctx.fillStyle = '#fbf3e4'; ctx.beginPath(); ctx.roundRect(x + 8, y - 36, w, 16, 6); ctx.fill(); ctx.fillStyle = '#a8443a'; ctx.fillText(line, x + 13, y - 24);
    }
  }
  const seated = v.state === 'waiting' && !moving;
  ctx.fillStyle = '#fbf3e4'; ctx.font = seated ? '9px system-ui' : '10px system-ui'; ctx.textAlign = 'center'; ctx.fillText(g.name, x, g.y * PX + (seated && g.seat % 2 ? 20 : 11)); ctx.textAlign = 'left';
}
function draw() {
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#1a1418'; ctx.fillRect(0, 0, W, H); ctx.translate(0, OY * PX);
  drawPlan();
  const v = Sim.view(S), vs = Object.fromEntries(v.guests.map(x => [x.id, x]));
  const tod = S.t % 86400;
  // The Night Steward: about their night while you sleep; off duty by day, in their room.
  { const St = S.steward, mv = St.path.length > 0; drawFigure(NIGHT_STEWARD_LOOK, 'f', St.x, St.y, { pose: mv ? 'walk' : 'stand', frame: mv ? Math.floor(frame / 6) % 4 : 0 });
    if (St.on) { ctx.fillStyle = '#9ab0e8'; ctx.font = '9px system-ui'; ctx.textAlign = 'center'; ctx.fillText('Night Steward ' + St.who + (St.asleep ? ' (asleep)' : ''), St.x * PX, St.y * PX + 11); ctx.textAlign = 'left'; } }
  // The cook (the relief cook, Friday to Sunday): about the kitchen, the scullery and the refectory.
  { const K = S.cook, mv = K.path.length > 0;
    if (!K.away) { drawFigure(COOK_LOOK, 'f', K.x, K.y, { pose: mv ? 'walk' : 'stand', frame: mv ? Math.floor(frame / 6) % 4 : 0 });
      ctx.fillStyle = '#e8d8a0'; ctx.font = '9px system-ui'; ctx.textAlign = 'center'; ctx.fillText(K.who === 'relief' ? 'Relief cook' : 'Cook', K.x * PX, K.y * PX + 11); ctx.textAlign = 'left'; } }
  // The Deputy, walking the house on a day you roam (and holding your study).
  if (S.deputy.on) { const p = S.deputy, mv = p.path.length > 0; drawFigure(DEPUTY_LOOK, 'm', p.x, p.y, { pose: mv ? 'walk' : p.room === 'study' && !mv ? 'sit' : 'stand', frame: mv ? Math.floor(frame / 6) % 4 : 0 }); ctx.fillStyle = '#d8a0c0'; ctx.font = 'bold 9px system-ui'; ctx.textAlign = 'center'; ctx.fillText('Deputy', p.x * PX, p.y * PX + 12); ctx.textAlign = 'left'; }
  const order = S.guests.filter(g => g.present && vs[g.id]).sort((a, z) => a.y - z.y);
  for (const g of order) drawGuest(vs[g.id], g);
  const P = S.player, moving = P.path.length > 0, pp = v.player.pose, dep = P.who === 'deputy';
  if (P.who !== 'away') {
  drawFigure(dep ? DEPUTY_LOOK : WARDEN_LOOK, 'm', P.x, P.y, { pose: moving ? 'walk' : pp.pose === 'lie' || pp.pose === 'sit' ? pp.pose : 'stand', frame: moving ? Math.floor(frame / 6) % 4 : 0, facing: moving && P.path[0].y < P.y ? 'back' : 'front', flip: moving && P.path[0].x < P.x });
  ctx.strokeStyle = '#e8b84a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(P.x * PX, P.y * PX, 12, 5, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#e8b84a'; ctx.font = 'bold 10px system-ui'; ctx.textAlign = 'center'; ctx.fillText((dep ? 'Deputy' : 'You') + (P.asleep ? ' (asleep)' : P.lunch ? ' (lunch)' : P.busy ? ' (busy)' : ''), P.x * PX, P.y * PX + 12); ctx.textAlign = 'left';
  }
  // Your sight: the room you're in.
  const r = House.room(P.room); if (r) { ctx.strokeStyle = 'rgba(232,184,74,0.35)'; ctx.lineWidth = 4; ctx.strokeRect(r.x * PX + 3, r.y * PX + 3, r.w * PX - 6, r.h * PX - 6); }
  if (live) { ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fillRect(0, -OY * PX, W, H); }
}

// ── The panel ──
const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
function panel() {
  const v = Sim.view(S);
  $('when').textContent = v.clock; $('block').textContent = v.block + (paused ? ' · paused' : speed !== 1 ? ` · ${speed}×` : '');
  const inSuite = S.player.room === 'study' || S.player.room === 'stairs';
  const rows = [];
  for (const q of ['warden']) {
    const ids = v.queues[q]; rows.push(`<div><b>Waiting for you</b> (${v.bench} of ${House.BENCH.length} seats)</div>`);
    for (const id of ids) {
      const g = v.guests.find(x => x.id === id); if (!g) continue;
      const w = g.wait;
      const bar = w ? `<div class="bar"><i style="width:${Math.min(100, 100 * w.mins / w.of)}%;background:${WAITC[w.band]}"></i><b style="left:40%"></b></div><span>${Math.round(w.mins)}/${Math.round(w.of)}m</span>` : `<span>${g.state}</span>`;
      const see = q === 'warden' && w ? `<button data-serve="${id}" ${inSuite && !S.player.busy ? '' : 'disabled'}>See now</button>` : '';
      rows.push(`<div class="q"><span style="width:70px">${esc(g.name)}</span>${bar}${see}</div>`);
    }
  }
  const coming = v.guests.filter(g => g.report); if (coming.length) rows.push(`<div><i>On their way: ${coming.map(g => esc(g.name) + ` (${g.report.left > 0 ? Math.ceil(g.report.left) + 'm' : 'overdue'})`).join(', ')}</i></div>`);
  $('bench').innerHTML = rows.join('');
  $('ledger').innerHTML = (v.ledger.length ? v.ledger.map(id => esc((v.guests.find(g => g.id === id) || {}).name || id)).join(', ') : '<i>Nobody.</i>') + ` <span class="dim">(${v.tonight} of ${House.BENCH.length})</span>`;
  // The day's plan: the book, the breakfast rota, appointments, punishments set.
  const tod = S.t % 86400, planRows = [];
  if (tod >= 6 * 3600 && tod < 7 * 3600) planRows.push(v.reported ? '<div>The Night Steward\'s report: given.</div>' : `<div><b>The Night Steward's report</b>: in your study${v.book ? ` (${v.book} in the book)` : ''}.</div>`);
  if (v.rota.length) planRows.push(`<div>Breakfast rota: ${v.rota.map(esc).join(', ')}</div>`);
  for (const a of v.appts) planRows.push(`<div>${a.at} · ${esc(a.name)}: see me</div>`);
  for (const x of v.sanctions) planRows.push(`<div>${x.at} · ${esc(x.name)}: ${esc(x.label)}${x.state === 'on' ? ' (now)' : x.state === 'dodging' ? ' (not there!)' : ''}</div>`);
  $('dayplan').innerHTML = planRows.join('') || '<i>Nothing planned.</i>';
  // Who's on.
  const staff = [];
  staff.push(`<div><b>In charge:</b> ${v.inCharge === 'warden' ? 'you' : v.inCharge === 'deputy' ? 'the Deputy Warden' + (v.deputy.seeing ? ` (seeing ${esc(v.deputy.seeing)})` : '') : 'the staff (you\'re off)'}${v.who === 'away' ? ' · you: away (skipping)' : ''}</div>`);
  staff.push(`<div><b>${v.cook.who === 'relief' ? 'Relief cook' : 'Cook'}:</b> ${esc(v.cook.on ? v.cook.doing : v.cook.away ? 'gone home' : 'off duty')}</div>`);
  staff.push(`<div><b>Night Steward ${v.steward.who}:</b> ${esc(v.steward.on ? v.steward.doing : 'off duty')}</div>`);
  staff.push(`<div class="dim">Slots today: ${v.slots.join(', ')}</div>`);
  $('staff').innerHTML = staff.join('');
  // Aftercare, after a spanking (yours to choose, unless autoplay is on).
  const AF = $('after');
  if (v.after && !$('auto').checked) {
    const g = S.guests.find(x => x.id === v.after);
    if (AF.dataset.id !== v.after) {
      AF.dataset.id = v.after; AF.hidden = false;
      AF.innerHTML = `<b>Aftercare for ${esc(g.name)}</b> ` + Object.entries(C.AFTER).map(([k, a]) => {
        const ok = !a.accord || g.accord[a.accord];
        return `<label title="${ok ? a.mins + ' min' : 'Not in their Accord'}"><input type="checkbox" value="${k}" ${ok ? '' : 'disabled'} ${k === 'corner' || k === 'kind' ? 'checked' : ''}> ${a.label}</label>`;
      }).join(' ') + ' <button type="button" id="afterGo">Done</button>';
      $('afterGo').onclick = () => { A.after(g.id, [...AF.querySelectorAll('input:checked')].map(i => i.value)); AF.hidden = true; AF.dataset.id = ''; };
    }
  } else if (!v.after) { AF.hidden = true; AF.dataset.id = ''; }
  // After an appointment's conversation: your decision.
  const DC = $('decide');
  if (v.decide && !$('auto').checked) {
    const d = v.decide;
    if (DC.dataset.id !== d.id) {
      DC.dataset.id = d.id; DC.hidden = false;
      const opts = [['spank', 'A spanking']].concat(['word', 'corner', 'lines', 'chore', 'early'].map(k => [k, C.SANCTIONS[k].label]));
      DC.innerHTML = `<b>${esc(d.name)}, at your desk</b><div class="dim">${d.owed.map(o => `${esc(o.label)} (${Engine.BANDS[o.band].label}, ${esc(o.how)})`).join('; ')}. Needs ${Engine.BANDS[d.band].label}; the house's usual: ${d.usual === 'spank' ? 'a spanking' : esc(C.SANCTIONS[d.usual].label.toLowerCase())}.</div>`
        + opts.map(([k, l]) => `<button type="button" data-k="${k}" title="${k === 'spank' ? '' : esc(C.SANCTIONS[k].blurb)}">${esc(l)}</button>`).join(' ');
      for (const b of DC.querySelectorAll('button')) b.onclick = () => {
        const g = S.guests.find(x => x.id === d.id); DC.hidden = true; DC.dataset.id = '';
        if (b.dataset.k === 'spank') S.player.busy.live = $('live').checked && !!Spank;
        A.decide(d.id, b.dataset.k);
        if (S.player.busy && !S.player.busy.kind && S.player.busy.until == null && g) scene(g);
      };
    }
  } else if (!v.decide) { DC.hidden = true; DC.dataset.id = ''; }
  const pings = v.phone.length ? v.phone.map(p => `<div class="${p.still ? 'still' : 'gone'}">${Sim.hhmm(p.t)} ${esc(p.name)}: ${esc(p.where)}${p.still ? '' : ' (back now)'}</div>`).join('') : '<i>No pings.</i>';
  const live = v.track.map(t => `<span class="trk${t.ok ? '' : ' off'}" title="${t.log ? t.log + ' in the log' : ''}">${esc(t.name)}: ${esc(t.where)}${t.log ? ' •' + t.log : ''}</span>`).join(' ');
  $('phone').innerHTML = (S.player.asleep ? `<i>Asleep. The Night Steward has the bracelets: ${esc(v.steward.doing)}.</i>` : pings) + `<div class="live">${live}</div>`;
  const d = v.today;
  $('today').innerHTML = [['Breaches', d.breaches.minor + d.breaches.moderate + d.breaches.serious], ['Caught', d.caught], ['Found by evidence', d.evidence], ['Owned up', d.confessions],
    ['Passing smacks', d.smacks], ['…unwarranted', d.unwarranted], ['Dealt with there', d.here], ['Go and wait', d.sentWarden], ['See me at…', d.appointments], ['See me tonight', d.writeUps], ['Punishments set / done / dodged', `${d.sanctions} / ${d.sanctionsDone} / ${d.dodged}`], ['Aftercare given', d.aftercare],
    ['Pings / answered', d.pings + ' / ' + d.pingsAnswered], ['Night Steward found', d.nightCaught], ['From bracelet logs', d.checked], ['Deferred at 18:00', d.deferredAt18], ['Reckoning: queue / seen', d.reckoningQueue + ' / ' + d.reckoningServed], ['Undisciplined', d.undisciplined],
    ['Fair / under / over', `${d.fair} / ${d.under} / ${d.over}`], ['Slipped / didn\'t report', d.slipped + ' / ' + d.noReport],
    ['Standing (7-day)', S.standing.length ? Math.round(S.standing.slice(-7).reduce((a, x) => a + x, 0) / Math.min(7, S.standing.length)) : '—']].map(([k, x]) => `<div>${k}: <b>${x}</b></div>`).join('');
  const g = sel && S.guests.find(x => x.id === sel && x.present);
  if (g) {
    const gv = v.guests.find(x => x.id === g.id), pct = x => Math.round(100 * x);
    $('selh').textContent = `${g.name} ${g.surname}, ${g.age}`;
    $('sel').innerHTML = `<table>
      <tr><td>Stream · trait</td><td>${C.STREAMS[g.stream].label} · ${C.TRAITS[g.trait].label}</td></tr>
      <tr><td>Duty team</td><td>${esc(gv.team || '—')}${gv.duty ? ` (${esc(House.room(gv.duty) ? House.room(gv.duty).label : gv.duty)})` : ''}</td></tr>
      <tr><td>Doing</td><td>${esc(g.state)}${gv.breach ? ': ' + C.BREACHES[gv.breach].label : ''} (${esc(House.room(g.room) ? House.room(g.room).label : g.room)})</td></tr>
      <tr><td>Markers</td><td>${gv.markers.join(', ')}</td></tr>
      <tr><td>Owes</td><td>${g.owed.map(o => `${C.BREACHES[o.key].label} (${Engine.BANDS[o.band].label}, ${o.how})`).join('; ') || '—'}</td></tr>
      <tr><td>Trust · defiance</td><td>${pct(g.stats.trust)} · ${pct(g.stats.defiance)}</td></tr>
      <tr><td>Resentment · guilt</td><td>${pct(g.stats.resentment)} · ${pct(g.stats.guilt)}</td></tr>
      <tr><td>Thinks they'll be caught</td><td>${pct(g.risk)}% (catch rate learned: ${pct(g.certainty)}%)</td></tr>
      <tr><td>Patience</td><td>${Math.round(Sim.patience(g, S) / 60)} min (temper ${g.temper.toFixed(2)})</td></tr>
      <tr><td>Habits</td><td>${Object.entries(g.habits).map(([k, x]) => `${k} ${pct(x)}`).join(', ')}</td></tr>
      <tr><td>Accord</td><td>${g.accord.witnessed ? 'witnessed' : 'private only'}; ${g.accord.held ? 'held after' : 'not held'}; bracelet; ${g.accord.implements.join(', ')}; ${g.accord.bare ? 'bare' : 'not bare'}; word: ${g.accord.word}</td></tr></table>`;
  } else { $('selh').textContent = 'Guest'; $('sel').innerHTML = '<i>Click a guest.</i>'; }
  $('log').innerHTML = S.log.slice(-40).reverse().map(l => `<div class="${l.kind}">${Sim.hhmm(l.t)} ${esc(l.text)}</div>`).join('');
  for (const b of document.querySelectorAll('[data-serve]')) b.onclick = () => serve(b.dataset.serve);
}

// ── Doing things ──
function guestAt(mx, my) {
  let best = null, bd = 1.6;
  for (const g of S.guests) if (g.present) { const d = Math.hypot(g.x - mx, g.y - 0.9 - my); if (d < bd) { bd = d; best = g; } }
  return best;
}
function radial(g, px, py, menu) {
  const R = $('radial'); R.innerHTML = ''; R.hidden = false; R.style.left = px + 'px'; R.style.top = py + 'px';
  const P = S.player, near = Math.hypot(g.x - P.x, g.y - P.y), owed = g.owed.length > 0, busy = !!P.busy, free = owed && g.state === 'routine' && !g.sanction;
  const tod = S.t % 86400, hm = t => Sim.hhmm(t), sub = m => () => radial(g, px, py, m);
  let items;
  if (menu === 'when') items = C.SLOTS.filter(t => t > tod + 5 * 60).map(t => [hm(t), free, () => A.appoint(g.id, t), 'Two to a slot']).concat([['Tonight (19:00)', free && !S.ledger.includes(g.id), () => A.writeUp(g.id), 'Six at the Reckoning, at most']]);
  else if (menu === 'punish') items = Object.entries(C.SANCTIONS).map(([k, x]) => [x.label, free && (x.when !== 'now' || (!busy && near <= 6)) && !(k === 'early' && tod >= 20.5 * 3600), () => A.sanction(g.id, k), x.blurb + ' Fair for ' + x.covers.map(b => Engine.BANDS[b].label).join(' or ') + '.']);
  else items = [
    ['Passing smack', !busy && near <= 2.5, () => A.smack(g.id), 'Walk up to them first (2.5 m)'],
    ['Correct here', !busy && owed && g.state !== 'waiting', () => correct(g.id, 'here'), 'Nothing to answer for'],
    ['Go and wait', !busy && free && Sim.benchCount(S) < House.BENCH.length, () => A.report(g.id), 'Nothing to answer for, or the bench is full (six)'],
    ['See me at…', free, sub('when'), 'Nothing to answer for', true],
    ['Punish…', free, sub('punish'), 'Nothing to answer for', true],
    ['Check bracelet', g.log.some(br => !br.seen), () => A.check(g.id), 'Nothing in the log'],
    ['Praise', !busy && near <= 4 && !g.breach, () => A.praise(g.id)],
    ['Walk to them', !busy, () => A.goTo({ x: g.x, y: g.y, room: g.room })],
  ];
  if (menu) items.push(['‹ Back', true, sub(null), '', true]);
  const who = document.createElement('div'); who.className = 'who'; who.textContent = g.name; R.appendChild(who);
  items.forEach(([label, ok, fn, why, keep], i) => {
    const a = -Math.PI / 2 + i * 2 * Math.PI / items.length, b = document.createElement('button');
    b.textContent = label; b.disabled = !ok; if (why) b.title = why;
    b.style.left = Math.cos(a) * 100 + 'px'; b.style.top = Math.sin(a) * 66 + 'px';
    b.onclick = e => { e.stopPropagation(); fn(); if (!keep) R.hidden = true; panel(); };
    R.appendChild(b);
  });
}
function serve(id) { correct(id, 'serve'); }
// Your correction: Subbi's scene if "Play my corrections" is on (the sim keeps running), else headless.
function correct(id, how) {
  const g = S.guests.find(x => x.id === id); if (!g) return;
  const isLive = $('live').checked && !$('auto').checked && Spank;
  const ok = how === 'here' ? A.here(id, { live: isLive }) : A.serve(id, { live: isLive });
  if (!ok || !isLive || !S.player.busy || S.player.busy.kind) return;   // (an appointment starts with a conversation: the scene comes after)
  scene(g);
}
function scene(g) {
  const id = g.id;
  live = id;
  const c = S.player.busy.c, st = Sim.view(S).player.station;
  Spank.open({ look: Engine.Sub.create({ name: g.name, age: g.age, look: g.look }).look, body: g.body, profile: g.profile, rel: Guests.rel(g), marks: {},
    rng: Engine.Rng.create((S.t * 31 + 7) >>> 0), name: g.name, word: 'Red', scale: 1, hideMarks: false, still: false,
    clothes: { top: 'down', bottoms: g.accord.bare ? 'down' : 'up', under: g.accord.bare ? 'down' : 'up' },
    voice: { react: () => null, you: () => null }, say: () => null, strokes: [4, 30, 12],
    aim: Object.assign({}, Engine.BANDS[c.band]),
    overLabel: st && st.over || undefined, otkOnly: !!(st && !st.over) }).then(res => {
    live = null;
    if (S.player.busy && S.player.busy.id === id) A.finish(id, { peak: res && res.peak || 0, word: res && res.outcome === 'word' });
    log(`${g.name}: needed ${Engine.BANDS[c.band].label}, reached ${res && res.peak != null ? (Engine.BANDS[Engine.bandOf(res.peak)] || { label: 'too harsh' }).label : '—'}.`);
  });
}
function log(text) { S.log.push({ t: S.t, day: S.day, kind: 'ui', text }); }

cv.addEventListener('click', e => {
  if (S.player.who !== 'warden') return;   // (the Deputy's day)
  const b = cv.getBoundingClientRect(), mx = (e.clientX - b.left) / PX, my = (e.clientY - b.top) / PX - OY;
  const R = $('radial'); if (!R.hidden) { R.hidden = true; return; }
  const g = guestAt(mx, my);
  if (g) { sel = g.id; radial(g, e.clientX - b.left, e.clientY - b.top); panel(); return; }
  const room = House.at(mx, my); if (room && !S.player.busy) A.goTo({ x: mx, y: my, room });
});
cv.addEventListener('mousemove', e => {
  const b = cv.getBoundingClientRect(), mx = (e.clientX - b.left) / PX, my = (e.clientY - b.top) / PX - OY, g = guestAt(mx, my), T = $('tip');
  if (g) { T.hidden = false; T.style.left = (e.clientX - b.left + 12) + 'px'; T.style.top = (e.clientY - b.top + 12) + 'px'; T.textContent = `${g.name}: ${Sim.markers(S, g).join(', ')}`; } else T.hidden = true;
});
addEventListener('keydown', e => { if (e.target.tagName === 'INPUT' || live) return; keys[e.key.toLowerCase()] = true; if (e.key === ' ') { paused = !paused; e.preventDefault(); } });
addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
// WASD: walk straight; you can't go through walls, only through doorways.
function steer(dt) {
  const P = S.player; if (P.busy || P.who !== 'warden') return;
  let dx = (keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0), dy = (keys.s || keys.arrowdown ? 1 : 0) - (keys.w || keys.arrowup ? 1 : 0);
  if (!dx && !dy) return;
  P.path = []; const k = 3.2 / Sim.R * dt / Math.hypot(dx, dy), nx = P.x + dx * k, ny = P.y + dy * k, to = House.at(nx, ny);
  if (!to || !House.isOpen(nx, ny)) return;
  if (to !== P.room) { const door = House.DOORS.find(([a, b2, x, y]) => ((a === P.room && b2 === to) || (b2 === P.room && a === to)) && Math.hypot(x - nx, y - ny) < 1.6); if (!door) return; }
  P.x = nx; P.y = ny; P.room = to;
}

// ── The loop ──
let ctl = null;
// On a day off, skipped, the Deputy walks the house (the balanced autoplay) and the clock runs on fast to your return.
const deputyBot = Bot.make('balanced');
function setCtl() { const mine = $('auto').checked ? Bot.make($('policy').value, { order: $('order').value }) : null; ctl = (S2, A2) => (S2.player.who === 'deputy' ? deputyBot : mine || (() => {}))(S2, A2); }
function tick(now) {
  const real = Math.min(0.25, (now - last) / 1000); last = now; frame++;
  if (!paused) {
    // (in a correction the clock slows to the scene's rate: CLOCK.scene)
    const skip = S.offMode === 'skip' && S.player.who !== 'warden';
    let game = real * (S.player.busy && !skip ? C.CLOCK.scene : Sim.R) * speed * (skip ? 30 : 1);
    while (game > 0) { const dt = Math.min(10, game); steer(dt); Sim.step(S, dt, ctl); game -= dt; }
  }
  draw();
  if (frame % 10 === 0) panel();
  requestAnimationFrame(tick);
}
for (const s of [0, 1, 3, 10, 60]) {
  const b = document.createElement('button'); b.type = 'button'; b.textContent = s === 0 ? 'Pause' : s + '×';
  b.onclick = () => { if (s === 0) paused = !paused; else { speed = s; paused = false; } for (const x of $('speeds').children) x.classList.toggle('on', x === b); };
  if (s === 1) b.classList.add('on'); $('speeds').appendChild(b);
}
for (const p of Bot.POLICIES) { const o = document.createElement('option'); o.value = o.textContent = p; $('policy').appendChild(o); }
$('auto').onchange = setCtl; $('policy').onchange = setCtl; $('order').onchange = setCtl;
$('restart').onclick = () => { start(); setCtl(); };
$('offmode').onchange = () => { start(); setCtl(); };
$('enter').onclick = () => { $('gate').remove(); $('app').hidden = false; };
if (new URLSearchParams(location.search).has('adult')) { $('gate').remove(); $('app').hidden = false; }
const q = new URLSearchParams(location.search);
if (q.get('seed')) $('seed').value = q.get('seed');
if (q.get('off')) $('offmode').value = q.get('off');
start();
if (q.get('auto')) { $('auto').checked = true; $('policy').value = q.get('auto'); }
if (q.get('speed')) speed = +q.get('speed');
if (q.get('at')) { const to = C.CLOCK.dayStart + (+q.get('at')) * 3600; setCtl(); while (S.t < to) Sim.step(S, 10, ctl); }
setCtl();
window.__S = () => S;
requestAnimationFrame(tick);
})();
