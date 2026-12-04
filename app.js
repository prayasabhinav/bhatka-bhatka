'use strict';

// Everything stays on the phone: drifts and notes live in localStorage, nothing is sent anywhere.

const $ = s => document.querySelector(s);
const KEY = 'bhatka-bhatka';
const PAPER = '#f4f1ea', INK = '#17233b', SOFT = '#4d5669', RED = '#c8351f';
const rad = Math.PI / 180;

let drifts = JSON.parse(localStorage.getItem(KEY) || '[]');
let forgotAt = Number(localStorage.getItem(KEY + '-forgot') || 0);   // the model ignores walks before this
const save = () => localStorage.setItem(KEY, JSON.stringify(drifts));

// ---- geometry: bearings in degrees clockwise from north, places as {lat, lon}

const norm = a => (a % 360 + 360) % 360;
const diff = (a, b) => norm(b - a + 180) - 180;   // the signed turn from a to b: right is positive
const east = (a, b) => (b.lon - a.lon) * Math.cos(a.lat * rad) * 111320;
const north = (a, b) => (b.lat - a.lat) * 110540;
const metres = (a, b) => Math.hypot(east(a, b), north(a, b));
const compass = h => `${String(Math.round(h) % 360).padStart(3, '0')}° ${['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(h / 45) % 8]}`;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const bearing = (a, b) => norm(Math.atan2(east(a, b), north(a, b)) / rad);
const ahead = (p, h, m) => ({ lat: p.lat + m * Math.cos(h * rad) / 110540, lon: p.lon + m * Math.sin(h * rad) / (111320 * Math.cos(p.lat * rad)) });

// ---- sensors

let heading = null, here = null, sensors = {};

// The phone held upright reads its heading from the tilt-corrected formula; held flat, from alpha.
function onOrientation(e) {
  let h = e.webkitCompassHeading;
  if (h == null && e.absolute && e.alpha != null) {
    const [a, b, g] = [e.alpha * rad, e.beta * rad, e.gamma * rad];
    const x = -Math.cos(a) * Math.sin(g) - Math.sin(a) * Math.sin(b) * Math.cos(g);
    const y = -Math.sin(a) * Math.sin(g) + Math.cos(a) * Math.sin(b) * Math.cos(g);
    h = Math.abs(e.beta) < 30 ? norm(360 - e.alpha) : norm(Math.atan2(x, y) / rad);
  }
  if (h == null || h < 0) return;
  heading = heading == null ? h : norm(heading + diff(heading, h) * 0.3);   // smoothed
}

async function askCompass() {
  if (!('DeviceOrientationEvent' in window)) return 'missing';
  if (typeof DeviceOrientationEvent.requestPermission === 'function') {   // iOS
    try { if (await DeviceOrientationEvent.requestPermission() !== 'granted') return 'refused'; } catch { return 'refused'; }
  }
  addEventListener('deviceorientationabsolute', onOrientation);
  addEventListener('deviceorientation', onOrientation);
  await new Promise(r => setTimeout(r, 1500));
  return heading == null ? 'missing' : 'ready';
}

function askPosition() {
  return new Promise(done => {
    if (!navigator.geolocation) return done('missing');
    navigator.geolocation.getCurrentPosition(p => { onFix(p); done('ready'); },
      e => done(e.code === 1 ? 'refused' : 'missing'), { enableHighAccuracy: true, timeout: 10000 });
  });
}

function onFix(p) {
  if (p.coords.accuracy > 60) return;   // too vague to place a step
  here = { t: Date.now(), lat: p.coords.latitude, lon: p.coords.longitude };
  const last = cur?.track.at(-1);
  if (cur && (!last || metres(last, here) >= 5)) { cur.track.push(here); save(); }
}

// ---- views

const views = [...document.querySelectorAll('.view')];
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// the old view lifts away, then the new one rises in; the ground between them (paper, or ink for the drift) fades
function show(id) {
  const old = views.find(v => !v.hidden);
  const swap = () => {
    views.forEach(v => { v.hidden = v.id !== id; });
    document.body.dataset.ground = id === 'drift' ? 'ink' : 'paper';
    document.querySelector('meta[name=theme-color]').content = id === 'drift' ? INK : PAPER;
    if (id === 'home') renderHome();
    if (id === 'back') renderBack();
    wake();
  };
  if (!old || old.id === id || calm()) return swap();
  old.classList.add('out');
  setTimeout(() => { old.classList.remove('out'); swap(); }, 140);
}

const when = t => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const length = d => d.track.slice(1).reduce((m, p, i) => m + metres(d.track[i], p), 0);

function renderHome() {
  const list = $('#drifts');
  list.replaceChildren(...drifts.map(d => {
    const li = document.createElement('li'), b = document.createElement('button');
    const m = length(d), n = d.notes.length;
    b.innerHTML = '<span class="when"></span><span class="what"></span>';
    b.firstChild.textContent = `Drift ${d.n} · ${when(d.started)}`;
    b.lastChild.textContent = `${m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(1) + ' km'} · ${n} ${n === 1 ? 'note' : 'notes'}`;
    b.onclick = () => { shown = d; show('back'); };
    li.append(b);
    return li;
  }));
  $('#no-drifts').hidden = drifts.length > 0;
}

// ---- frames: the compass tape and the drift arrow move at the screen's pace, only while one of them is showing

let raf = 0, lastFrame = 0, tapeHeading = 0, angle = 0, want = 0;
const wake = () => { if (!raf) raf = requestAnimationFrame(frame); };

function frame(t) {
  raf = 0;
  const ease = calm() ? 1 : 1 - Math.exp(-Math.min((t - lastFrame) / 1000, 0.1) * 9);
  lastFrame = t;
  const onDrift = !$('#drift').hidden && cur, onName = !$('#name').hidden && sensors.compass === 'ready';
  if (onDrift) drawArrow(ease);
  if (onName) drawTape(ease);
  if (onDrift || onName) wake();
}

function drawArrow(ease) {
  let aim = want;
  if (cur.mode === 'compass' && heading != null) {
    const d = diff(heading, target), k = clamp((Math.abs(d) - 12) / 30, 0, 1);
    aim = d * k * k * (3 - 2 * k);   // straight within 12 degrees, following the turn fully from 42
  }
  angle = diff(0, angle + diff(angle, aim) * ease);
  $('#arrow').style.transform = `rotate(${angle.toFixed(2)}deg)`;
}

// a strip of bearings sliding past a fixed index, the way wanted marked on it once named
function drawTape(ease) {
  const c = $('#tape'), w = c.clientWidth, h = c.clientHeight, dpr = devicePixelRatio || 1;
  if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  const ctx = c.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  tapeHeading = norm(tapeHeading + diff(tapeHeading, heading ?? tapeHeading) * ease);
  const span = 90, ppd = w / span;
  ctx.strokeStyle = ctx.fillStyle = INK;
  ctx.font = '11px "IBM Plex Mono"';
  ctx.textAlign = 'center';
  ctx.lineWidth = 1;
  for (let b = Math.ceil((tapeHeading - span / 2) / 5) * 5; b <= tapeHeading + span / 2; b += 5) {
    const X = w / 2 + (b - tapeHeading) * ppd, major = norm(b) % 15 === 0;
    ctx.beginPath(); ctx.moveTo(X, h); ctx.lineTo(X, h - (major ? 14 : 7)); ctx.stroke();
    if (norm(b) % 45 === 0) ctx.fillText(compass(norm(b)).slice(5), X, h - 22);
  }
  if (named) {
    const off = diff(tapeHeading, goal), X = w / 2 + off * ppd;
    ctx.strokeStyle = ctx.fillStyle = SOFT;
    ctx.lineWidth = 2;
    if (Math.abs(off) < span / 2) {
      ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.moveTo(X, 0); ctx.lineTo(X, h); ctx.stroke();
      ctx.setLineDash([]);
    } else {
      const s = Math.sign(off), E = s > 0 ? w - 6 : 6;
      ctx.beginPath(); ctx.moveTo(E, h / 2 - 7); ctx.lineTo(E + 7 * s, h / 2); ctx.lineTo(E, h / 2 + 7); ctx.fill();
    }
  }
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h); ctx.stroke();
  const text = named ? `Heading for ${compass(goal)}` : `Facing ${heading == null ? '—' : compass(heading)}`;
  if ($('#readout').textContent !== text) $('#readout').textContent = text;
}

// ---- 1. name where you want to go

const WORDS = { asking: 'asking', ready: 'ready', refused: 'refused', missing: 'not available on this phone' };
let named = false, goal = null;

$('#begin').onclick = () => {
  named = false; goal = null; sensors = {};
  const asked = Promise.all([askCompass(), askPosition()]);   // both asked inside this tap, as iOS requires
  show('name');
  renderName();
  asked.then(([c, p]) => { sensors = { compass: c, position: p }; renderName(); });
};

function renderName() {
  const { compass: c, position: p } = sensors;
  $('#s-compass').textContent = WORDS[c || 'asking'];
  $('#s-position').textContent = WORDS[p || 'asking'];
  const notes = [];
  if (c && !isSecureContext) notes.push('This page is not served over HTTPS, so the phone refuses the compass and position.');
  if (c === 'refused') notes.push('Allow motion and orientation for this page in the browser settings, then reload.');
  if (p === 'refused') notes.push('Allow location for this page in the browser settings, then reload.');
  if (c === 'ready' && p !== 'ready') notes.push('Without position no point can be placed, so the way you named turns aside every few minutes instead, and no route can be drawn.');
  if (c && c !== 'ready') notes.push('Without the compass the drift can only turn you at random. On a timer, a turn every twenty to forty seconds. From a die, tap the screen to roll: 1 or 2 left, 3 or 4 right, 5 go on, 6 stop and look.');
  $('#s-notes').replaceChildren(...notes.map(t => Object.assign(document.createElement('p'), { textContent: t })));

  const ok = c === 'ready';
  $('#tape').hidden = !ok;
  $('#readout').hidden = !ok;
  $('#point').hidden = !ok;
  $('#point').textContent = named ? 'Point again' : 'Point and tap';
  $('#point').className = named ? '' : 'primary';
  $('#go').hidden = !(ok && named);
  $('#pass').hidden = !(ok && !named && p === 'ready');
  $('#use-timer').hidden = !(c && !ok);
  $('#use-die').hidden = !(c && !ok);
  wake();
}

$('#point').onclick = () => { goal = heading; named = true; renderName(); };
$('#go').onclick = () => startDrift('compass', goal);
$('#pass').onclick = () => startDrift('compass', null);
$('#use-timer').onclick = () => startDrift('timer', null);
$('#use-die').onclick = () => startDrift('die', null);
$('#name-home').onclick = () => show('home');

// ---- 2. drift

let cur = null, shown = null, watch = null, lock = null, tickTimer = null;
let target = 0, nextTurn = 0, lookUntil = 0, buzz = true;
const sig = $('#signal');
const LABEL = { go: 'Go on', left: 'Turn left', right: 'Turn right', look: 'Stop and look' };
const BUZZ = { left: [250], right: [120, 100, 120], look: [80, 80, 80, 80, 80] };
const AIM = { go: 0, left: -90, right: 90 };   // the arrow's angle when the compass is not steering it
const rand = (a, b) => a + Math.random() * (b - a);

function startDrift(mode, wanted) {
  lookUntil = 0;
  cur = { n: (drifts[0]?.n || 0) + 1, started: Date.now(), ended: null, mode, want: wanted ?? (mode === 'compass' ? rand(0, 360) : null), points: [], track: [], notes: [] };
  target = cur.want ?? 0;
  leg = null; taken = new Set();
  if (here && Date.now() - here.t < 30000) cur.track.push(here);
  drifts.unshift(cur);
  save();
  nsmnum.fit(drifts, forgotAt);   // trained afresh on every earlier drift
  if (sensors.position === 'ready') watch = navigator.geolocation.watchPosition(onFix, () => {}, { enableHighAccuracy: true });
  keepAwake();
  $('#d-buzz').hidden = !navigator.vibrate;
  show('drift');
  $('#brief-how').textContent = { compass: 'Walk where the arrow points. When it swings, turn with it.', timer: 'Walk where the arrow points. Every half a minute or so it may turn you.', die: 'Walk on, and tap the screen to roll for a turn whenever you come to a corner.' }[mode];
  $('#brief').hidden = false;
  setSignal('go');
  turn();
  tickTimer = setInterval(tick, 500);
}

// A point that keeps leaving. The drift hides a point POINT metres off in the way named and leads
// the walker to it; each time they come within NEAR metres it slides off to one side, 60 to 120
// degrees round and POINT metres away again. The model, nsmnum.js, trained on this walker's earlier
// drifts, gives the chances of their next turn; the code slides the point to the side they are less
// likely to turn to, or to either at random when the two are level or the model has not seen enough.
// Without a position no point can be placed, so the way itself turns aside every few minutes.
const POINT = 400, NEAR = 100;

function slide(b) {
  const o = nsmnum.odds(cur.track);
  const side = !o || Math.abs(o.left - o.right) < 0.05 ? (Math.random() < 0.5 ? -1 : 1) : o.left < o.right ? -1 : 1;
  return norm(b + side * rand(60, 120));
}

// the point sits on the nearest street the app knows, if one is near, so it can be reached
function place(h) {
  const q = ahead(here, h, POINT), s = streets.near(q.lat, q.lon);
  cur.points.push({ t: Date.now(), ...(s && s.d < 150 ? streets.place(s.a) : q) });
  save();
}

// On a known street the arrow follows the street, and at the next place where it divides it
// takes the way that heads most nearly for the point; at a dead end it turns back. Off the
// streets the app knows, it points straight at the point.
let leg = null;      // the junction ahead and the way chosen at it, so the choice does not flicker
let taken = new Set();   // ways already taken from a junction on this drift, tried last, so a dead end is not walked twice
function streetTarget(p) {
  const s = streets.near(here.lat, here.lon);
  if (!s || s.d > 40) return bearing(here, p);
  const back = cur.track.findLast(t => metres(t, here) >= 10);
  const dir = back ? bearing(back, here) : heading ?? bearing(here, p);
  const [A, B] = [streets.place(s.a), streets.place(s.b)];
  const [a, b] = Math.abs(diff(dir, bearing(A, B))) <= 90 ? [s.a, s.b] : [s.b, s.a];
  const j = streets.next(a, b), J = streets.place(j.at);
  if (j.d - metres(streets.place(a), here) > 35) return bearing(streets.place(a), streets.place(b));
  const ways = streets.ways(j.at).filter(n => n !== j.from);
  if (!ways.length) return bearing(here, streets.place(a));
  if (leg?.at !== j.at) {
    const fresh = ways.filter(n => !taken.has(`${j.at}>${n}`));
    const off = n => Math.abs(diff(bearing(J, streets.place(n)), bearing(J, p)));
    leg = { at: j.at, way: (fresh.length ? fresh : ways).reduce((x, y) => off(y) < off(x) ? y : x) };
    taken.add(`${j.at}>${leg.way}`);
  }
  return bearing(J, streets.place(leg.way));
}

function turn() {
  const now = Date.now();
  nextTurn = now + (cur.mode === 'timer' ? rand(20000, 40000) : rand(120000, 240000));
  if (cur.mode === 'compass' && !here) { target = norm(target + (Math.random() < 0.5 ? -1 : 1) * rand(60, 120)); lookUntil = now + 8000; }
  else if (cur.mode === 'timer') setSignal(['go', 'go', 'go', 'left', 'right', 'look'][Math.floor(Math.random() * 6)]);
}

function tick() {
  const now = Date.now();
  if (now >= nextTurn && cur.mode !== 'die') turn();
  if (cur.mode !== 'compass') return;
  if (here) {
    if (!cur.points.length) place(cur.want);
    const p = cur.points.at(-1);
    if (metres(here, p) < NEAR) { place(slide(bearing(here, p))); lookUntil = now + 8000; }
    target = streetTarget(cur.points.at(-1));
  }
  if (heading == null) return;
  if (now < lookUntil) return setSignal('look');
  const d = diff(heading, target);
  setSignal(Math.abs(d) <= 25 ? 'go' : d > 0 ? 'right' : 'left');
}

function setSignal(s, again) {
  if (sig.dataset.state === s && !again) return;
  sig.dataset.state = s;
  sig.setAttribute('aria-label', LABEL[s]);
  $('#say').textContent = LABEL[s];
  if (s in AIM) want = AIM[s];
  if (buzz && !$('#drift').hidden) navigator.vibrate?.(BUZZ[s] || []);
}

function dip() {
  sig.classList.remove('roll');
  void sig.getBoundingClientRect();
  sig.classList.add('roll');
}

$('#field').onclick = () => {
  if (cur?.mode !== 'die') return;
  dip();
  setSignal(['left', 'left', 'right', 'right', 'go', 'look'][Math.floor(Math.random() * 6)], true);
};

$('#brief-go').onclick = () => { $('#brief').hidden = true; };
$('#d-buzz').onclick = e => { buzz = !buzz; e.target.textContent = buzz ? 'Buzz on' : 'Buzz off'; };
$('#d-end').onclick = () => {
  cur.ended = Date.now();
  save();
  clearInterval(tickTimer);
  navigator.geolocation?.clearWatch(watch);
  lock?.release();
  shown = cur;
  cur = null;
  show('back');
};

// the screen must stay on, or the position stops arriving
const keepAwake = () => navigator.wakeLock?.request('screen').then(l => { lock = l; }, () => {});
document.addEventListener('visibilitychange', () => { if (cur && !document.hidden) keepAwake(); });

// ---- 3. stop and write

$('#d-write').onclick = () => { $('#text').value = ''; show('write'); };
$('#write-back').onclick = () => show('drift');
$('#pin').onclick = () => {
  const text = $('#text').value.trim();
  if (text) cur.notes.push({ t: Date.now(), lat: here?.lat ?? null, lon: here?.lon ?? null, text });
  save();
  show('drift');
  if (text) setTimeout(() => { dip(); navigator.vibrate?.(30); }, 200);   // the light blinks once: pinned
};

// ---- 4. bring it back

let anim = 0;

function renderBack() {
  const d = shown;
  $('#notes').replaceChildren(...d.notes.map((n, i) => {
    const li = document.createElement('li');
    li.textContent = n.text;
    li.dataset.n = i + 1;
    return li;
  }));
  $('#map').hidden = d.track.length < 2;
  $('#map-note').hidden = d.track.length > 1;
  if (d.track.length > 1) paintMap(true);
}

// draws the route in, arrow by arrow (a tap on the map draws it again); without motion, all at once
function paintMap(play) {
  const c = $('#map'), r = c.getBoundingClientRect(), dpr = devicePixelRatio || 1;
  c.width = Math.round(r.width * dpr);
  c.height = Math.round(r.height * dpr);
  const ctx = c.getContext('2d');
  cancelAnimationFrame(anim);
  if (!play || calm()) return drawMap(ctx, c.width, c.height, shown, 1);
  const t0 = performance.now();
  const step = t => {
    const q = clamp((t - t0) / 2600, 0, 1);
    drawMap(ctx, c.width, c.height, shown, q * q * (3 - 2 * q));
    if (q < 1) anim = requestAnimationFrame(step);
  };
  anim = requestAnimationFrame(step);
}
$('#map').onclick = () => paintMap(true);
addEventListener('resize', () => { if (!$('#back').hidden && shown.track.length > 1) paintMap(false); });

// metres east and north of the drift's first fix, fitted to the canvas
function mapFrame(w, h, d) {
  const k = w / 360, pad = 28 * k, o = d.track[0];
  const xy = p => ({ x: east(o, p), y: -north(o, p) });
  const pts = d.track.map(xy);
  const marks = d.notes.map((n, i) => n.lat == null ? null : { ...xy(n), i }).filter(Boolean);
  const bounds = [...pts, ...marks];
  const span = f => Math.max(80, Math.max(...bounds.map(f)) - Math.min(...bounds.map(f)));
  const L = 0.3 * Math.max(span(p => p.x), span(p => p.y));
  const goals = (d.points || []).map(xy);
  // drifts made before the moving point named a way to avoid; it is drawn as a dashed line
  const usual = goals.length || d.avoid == null ? null : { x: Math.sin(d.avoid * rad) * L, y: -Math.cos(d.avoid * rad) * L };
  if (usual) bounds.push(usual);
  bounds.push(...goals);
  const [x0, y0] = [Math.min(...bounds.map(p => p.x)), Math.min(...bounds.map(p => p.y))];
  const [sx, sy] = [span(p => p.x), span(p => p.y)];
  const s = Math.min((w - 2 * pad) / sx, (h - 2 * pad) / sy);
  const [ox, oy] = [(w - sx * s) / 2, (h - sy * s) / 2];
  return {
    pts, marks, usual, goals,
    px: p => ({ x: ox + (p.x - x0) * s, y: oy + (p.y - y0) * s }),
  };
}

// A blank paper ground, no tiles: the track as red arrows, the way named as a dashed line, the moving point's trail as
// small rings joined by a dotted line, the notes as numbered squares.
// `q` is how much of the route is drawn, 0 to 1.
function drawMap(ctx, w, h, d, q) {
  const k = w / 360, { pts, marks, usual, goals, px } = mapFrame(w, h, d);
  ctx.globalAlpha = 1;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = 1;
  ctx.font = `${11 * k}px "IBM Plex Mono"`;
  ctx.textBaseline = 'middle';
  const start = px(pts[0]);

  if (usual) {
    const end = px(usual);
    ctx.strokeStyle = ctx.fillStyle = SOFT;
    ctx.lineWidth = 1.5 * k;
    ctx.setLineDash([6 * k, 5 * k]);
    ctx.beginPath(); ctx.moveTo(start.x, start.y); ctx.lineTo(end.x, end.y); ctx.stroke();
    ctx.setLineDash([]);
    ctx.textAlign = 'center';
    ctx.fillText('usual way', clamp(end.x, 34 * k, w - 34 * k), end.y + (end.y > h / 2 ? 12 : -12) * k);
  }

  if (goals.length) {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1 * k;
    ctx.setLineDash([1.5 * k, 4 * k]);
    ctx.beginPath(); goals.map(px).forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.stroke();
    ctx.setLineDash([]);
    for (const g of goals.map(px)) { ctx.beginPath(); ctx.arc(g.x, g.y, 4.5 * k, 0, 2 * Math.PI); ctx.stroke(); }
    const first = px(goals[0]);
    ctx.fillStyle = SOFT;
    ctx.textAlign = 'center';
    ctx.fillText('where you meant to go', clamp(first.x, 74 * k, w - 74 * k), first.y + (first.y > h / 2 ? 14 : -14) * k);
  }

  // at most forty arrows, whatever the length of the walk
  let total = 0;
  pts.forEach((p, i) => { if (i) total += Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y); });
  const gap = Math.max(15, total / 40), joints = [pts[0]];
  pts.forEach(p => { if (Math.hypot(p.x - joints.at(-1).x, p.y - joints.at(-1).y) >= gap) joints.push(p); });
  if (joints.at(-1) !== pts.at(-1) && pts.length > 1) joints.push(pts.at(-1));
  ctx.strokeStyle = ctx.fillStyle = RED;
  ctx.lineWidth = 2.5 * k;
  ctx.lineCap = 'round';
  const drawn = q * (joints.length - 1);
  for (let i = 1; i < joints.length && drawn > i - 1; i++) {
    const a = px(joints[i - 1]), full = px(joints[i]), f = Math.min(1, drawn - (i - 1));
    const b = { x: a.x + (full.x - a.x) * f, y: a.y + (full.y - a.y) * f };
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 6 * k) continue;
    const head = Math.min(11 * k, len * 0.6), ang = Math.atan2(b.y - a.y, b.x - a.x);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x - Math.cos(ang) * head * 0.7, b.y - Math.sin(ang) * head * 0.7); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x - Math.cos(ang - 0.45) * head, b.y - Math.sin(ang - 0.45) * head);
    ctx.lineTo(b.x - Math.cos(ang + 0.45) * head, b.y - Math.sin(ang + 0.45) * head);
    ctx.fill();
  }

  ctx.fillStyle = INK; ctx.strokeStyle = INK; ctx.lineWidth = 1.5 * k;
  ctx.fillRect(start.x - 4 * k, start.y - 4 * k, 8 * k, 8 * k);
  const last = px(pts.at(-1));
  if (pts.length > 1 && q >= 1) ctx.strokeRect(last.x - 4 * k, last.y - 4 * k, 8 * k, 8 * k);

  // a note's square appears as the arrows reach it
  ctx.textAlign = 'center';
  for (const m of marks) {
    const near = pts.reduce((b, p, i) => Math.hypot(p.x - m.x, p.y - m.y) < Math.hypot(pts[b].x - m.x, pts[b].y - m.y) ? i : b, 0);
    const at = near / Math.max(1, pts.length - 1), pop = clamp((q - at * 0.94) / 0.06, 0, 1);
    if (!pop) continue;
    const p = px(m), r = 8 * k * pop;
    ctx.fillStyle = INK;
    ctx.fillRect(p.x - r, p.y - r, 2 * r, 2 * r);
    ctx.fillStyle = PAPER;
    if (pop === 1) ctx.fillText(m.i + 1, p.x, p.y + k);
  }
}

// the PNG: the map above, the notes in full beneath it
function wrap(ctx, text, width) {
  const lines = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      if (line && ctx.measureText(line + ' ' + word).width > width) { lines.push(line); line = word; } else line = line ? line + ' ' + word : word;
    }
    lines.push(line);
  }
  return lines;
}

async function makePng(d) {
  await document.fonts.load('26px "IBM Plex Sans"');
  await document.fonts.load('11px "IBM Plex Mono"');
  const W = 1080, M = d.track.length > 1 ? W : 0, pad = 48, lh = 36;
  const c = document.createElement('canvas'), ctx = c.getContext('2d');
  ctx.font = '26px "IBM Plex Sans"';
  const blocks = d.notes.map(n => wrap(ctx, n.text, W - 2 * pad - 60));
  const lines = blocks.reduce((n, b) => n + b.length, 0);
  c.width = W;
  c.height = M + pad + lines * lh + d.notes.length * 18 + 90;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, c.width, c.height);
  if (M) drawMap(ctx, W, M, d, 1);
  let y = M + pad;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  blocks.forEach((b, i) => {
    ctx.fillStyle = SOFT; ctx.font = '22px "IBM Plex Mono"'; ctx.fillText(i + 1, pad, y + 4);
    ctx.fillStyle = INK; ctx.font = '26px "IBM Plex Sans"';
    b.forEach(l => { ctx.fillText(l, pad + 60, y); y += lh; });
    y += 18;
  });
  ctx.fillStyle = SOFT; ctx.font = '20px "IBM Plex Mono"';
  ctx.fillText(`BHATKA BHATKA · DRIFT ${d.n} · ${when(d.started).toUpperCase()}`, pad, c.height - 56);
  return new Promise(r => c.toBlob(r, 'image/png'));
}

async function give(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

$('#png').onclick = async () => give(await makePng(shown), `bhatka-bhatka-drift-${shown.n}.png`);
$('#json').onclick = () => give(new Blob([JSON.stringify({ app: 'Bhatka Bhatka', ...shown }, null, 2)], { type: 'application/json' }), `bhatka-bhatka-drift-${shown.n}.json`);
$('#del').onclick = () => {
  if (!confirm('Delete this drift from the phone?')) return;
  drifts = drifts.filter(d => d !== shown);
  save();
  show('home');
};
$('#back-home').onclick = () => show('home');

// ---- about

$('#to-about').onclick = () => show('about');
$('#about-back').onclick = () => show('home');
$('#forget').onclick = () => {
  if (!confirm('Forget where you have walked? The drift will no longer remember it. Your drifts and notes stay.')) return;
  forgotAt = Date.now();
  localStorage.setItem(KEY + '-forgot', forgotAt);
};
$('#wipe').onclick = () => {
  if (!confirm('Delete every drift on this phone?')) return;
  drifts = [];
  save();
  show('home');
};

// ---- streets: one area's ways, from OpenStreetMap, kept in the phone's cache

const STREETS = new Request('streets.json');
const showArea = () => {
  const a = streets.loaded();
  $('#area-now').textContent = a ? `Streets within ${a.km} km of ${a.lat}, ${a.lon}: ${a.junctions} junctions, from OpenStreetMap, ${a.fetched}.` : 'No streets yet: the arrow points straight at the place. Set an area to have it turn only where a way divides.';
  if (a) [$('#area-lat').value, $('#area-lon').value, $('#area-km').value] = [a.lat, a.lon, a.km];
};

// the cached area, or else the area this copy of the app was set up with (area-streets.json beside it), if any
(async () => {
  const cache = await caches.open('bhatka-streets');
  let r = await cache.match(STREETS);
  if (!r) {
    r = await fetch('area-streets.json').catch(() => null);
    if (r?.ok) await cache.put(STREETS, r.clone());
  }
  if (r?.ok) streets.use(await r.json());
  showArea();
})();

$('#area-here').onclick = () => navigator.geolocation?.getCurrentPosition(p => {
  $('#area-lat').value = p.coords.latitude.toFixed(3);   // about 100 m: the request carries no more than that
  $('#area-lon').value = p.coords.longitude.toFixed(3);
});
$('#area-get').onclick = async () => {
  const [lat, lon, km] = ['#area-lat', '#area-lon', '#area-km'].map(s => Number($(s).value));
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && km >= 0.5 && km <= 10)) return void ($('#area-now').textContent = 'The centre needs a latitude and a longitude, and the radius between 0.5 and 10 km.');
  $('#area-now').textContent = 'Asking OpenStreetMap for the streets…';
  try {
    const g = await streets.get(lat, lon, km);
    await (await caches.open('bhatka-streets')).put(STREETS, new Response(JSON.stringify(g)));
    streets.use(g);
    showArea();
  } catch (e) {
    $('#area-now').textContent = `The streets could not be fetched (${e.message}). The area is unchanged.`;
  }
};

show('home');
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
