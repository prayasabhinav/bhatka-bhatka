// node nsmnum.test.js : the model must learn a walker's habit of turning, and say nothing before it has seen enough.
const nsmnum = require('./nsmnum.js');
const rad = Math.PI / 180, m = Math.cos(23.03 * rad);
let bad = 0; const check = (ok, what) => { if (!ok) { bad++; console.log('FAIL:', what); } };
const show = (label, o) => console.log(label.padEnd(46), o ? `left ${o.left.toFixed(2)}  straight ${o.straight.toFixed(2)}  right ${o.right.toFixed(2)}` : 'null');

// a walk of 30 m steps following a list of turns: 'L', 'S' or 'R' (each R or L is 90 degrees)
function walk(plan, started = Date.now()) {
  let lat = 23.03, lon = 72.46, h = 0; const track = [{ t: started, lat, lon }];
  const go = () => { lat += 30 * Math.cos(h * rad) / 110540; lon += 30 * Math.sin(h * rad) / (111320 * m); track.push({ t: started, lat, lon }); };
  go();
  for (const c of plan) { h += c === 'R' ? 90 : c === 'L' ? -90 : 0; go(); }
  return { started, track };
}

console.log('trained on', nsmnum.fit([]), 'turns');
show('no drifts yet', nsmnum.odds(walk('SS').track));
check(nsmnum.odds(walk('SS').track) === null, 'untrained must answer null');

// a walker who, after two straight steps, turns right
const habit = 'SSRSSRSSRSSRSSRSSRSSRSSRSSR';
console.log('trained on', nsmnum.fit([walk(habit), walk(habit)]), 'turns');
const afterTwo = nsmnum.odds(walk('SSRSS').track), afterRight = nsmnum.odds(walk('SSR').track);
show('after two straight steps', afterTwo);
show('just after a right turn', afterRight);
check(afterTwo.right > 0.6 && afterTwo.right > afterTwo.left, 'must learn: after two straights, right');
check(afterRight.straight > afterRight.right, 'must learn: after a right, straight');

// the same habit, mirrored
const mirror = habit.replaceAll('R', 'L');
nsmnum.fit([walk(mirror), walk(mirror)]);
const m2 = nsmnum.odds(walk('SSLSS').track);
show('mirrored walker, after two straight steps', m2);
check(m2.left > 0.6, 'must learn the mirrored habit');

// drifts before "forget" are left out
const old = Date.now() - 864e5;
console.log('trained on', nsmnum.fit([walk(habit, old)], Date.now() - 1000), 'turns after forgetting');
check(nsmnum.odds(walk('SS').track) === null, 'forgotten drifts must not train it');

console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
