// nsmnum.js: a small model, trained on this phone, that only answers with numbers.
//
// It reads: the tracks {lat, lon, t} of the drifts stored on this phone, and nothing else.
// It learns: how this walker turns. Each track is cut into 25 m steps; each change of heading
// between steps is a turn, left, straight or right. The model is a softmax regression that
// predicts the next turn from the two turns before it, trained by gradient descent each time a
// drift begins. The labels are the walker's own next turns, so nobody keys anything.
// It returns: odds(recent), the chances of left, straight and right after the turns given, or
// null while it has seen fewer than MIN_TURNS turns. It never decides: app.js reads the numbers.

const nsmnum = (() => {
  const STEP = 25;        // metres between headings
  const BEND = 35;        // degrees: a smaller change of heading is straight on
  const MIN_TURNS = 20;   // below this it has not seen enough to say anything
  const TURNS = ['left', 'straight', 'right'];
  let w = null;           // 3 classes x 7 inputs (two turns, one-hot, and a bias)

  const rad = Math.PI / 180;
  const diff = (a, b) => ((b - a + 540) % 360) - 180;

  // a track as a list of turns, 0 left, 1 straight, 2 right
  function turns(track) {
    const steps = [track[0]];
    for (const p of track) {
      const q = steps.at(-1), m = Math.cos(q.lat * rad);
      if (Math.hypot((p.lon - q.lon) * m * 111320, (p.lat - q.lat) * 110540) >= STEP) steps.push(p);
    }
    const heads = [];
    for (let i = 1; i < steps.length; i++) {
      const a = steps[i - 1], b = steps[i], m = Math.cos(a.lat * rad);
      heads.push(Math.atan2((b.lon - a.lon) * m * 111320, (b.lat - a.lat) * 110540) / rad);
    }
    return heads.slice(1).map((h, i) => { const d = diff(heads[i], h); return d < -BEND ? 0 : d > BEND ? 2 : 1; });
  }

  const input = (a, b) => { const x = [0, 0, 0, 0, 0, 0, 1]; x[a] = 1; x[3 + b] = 1; return x; };

  function softmax(x) {
    const z = w.map(r => r.reduce((s, v, i) => s + v * x[i], 0)), top = Math.max(...z);
    const e = z.map(v => Math.exp(v - top)), sum = e.reduce((s, v) => s + v, 0);
    return e.map(v => v / sum);
  }

  // trained afresh on every drift since `since`: 300 passes of gradient descent with a little weight decay
  function fit(drifts, since = 0) {
    const rows = [];
    for (const d of drifts) {
      if (d.started < since || d.track.length < 4) continue;
      const t = turns(d.track);
      for (let i = 2; i < t.length; i++) rows.push([input(t[i - 2], t[i - 1]), t[i]]);
    }
    w = TURNS.map(() => Array(7).fill(0));
    if (rows.length < MIN_TURNS) { w = null; return 0; }
    for (let pass = 0; pass < 300; pass++) {
      const g = TURNS.map(() => Array(7).fill(0));
      for (const [x, y] of rows) {
        const p = softmax(x);
        for (let c = 0; c < 3; c++) for (let i = 0; i < 7; i++) g[c][i] += (p[c] - (c === y)) * x[i];
      }
      for (let c = 0; c < 3; c++) for (let i = 0; i < 7; i++) w[c][i] -= 0.5 * (g[c][i] / rows.length + 0.01 * w[c][i]);
    }
    return rows.length;
  }

  // the chances of the next turn, given a track so far; null if untrained or the track is too short
  function odds(track) {
    if (!w) return null;
    const t = turns(track);
    const [a, b] = t.length >= 2 ? t.slice(-2) : [1, 1];   // a short track counts as walking straight
    const p = softmax(input(a, b));
    return { left: p[0], straight: p[1], right: p[2] };
  }

  return { fit, odds, turns };
})();

if (typeof module !== 'undefined') module.exports = nsmnum;
