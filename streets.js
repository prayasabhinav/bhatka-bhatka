// streets.js: the walkable streets of one area, from OpenStreetMap, kept on the phone.
//
// get(lat, lon, km) asks OpenStreetMap's Overpass service, once, for every street, lane and path
// within km of a centre, and returns a small graph: nodes as [lat, lon] and ways as lists of node
// numbers. It is the only thing the app ever asks the internet for, and it sends only the centre and
// the radius, never anyone's position. use(graph) loads a graph so that near() and next() can answer.
// Street data © OpenStreetMap contributors, under the Open Database Licence.

const streets = (() => {
  const OVERPASS = 'https://overpass-api.de/api/interpreter';
  const rad = Math.PI / 180;
  let g = null, links = [], cells = new Map();

  const m = (a, b) => Math.hypot((b[1] - a[1]) * Math.cos(a[0] * rad) * 111320, (b[0] - a[0]) * 110540);
  const cell = p => `${Math.floor(p[0] / 0.001)},${Math.floor(p[1] / 0.001)}`;   // about 110 m square

  async function get(lat, lon, km) {
    const query = `[out:json][timeout:120];
way(around:${Math.round(km * 1000)},${lat},${lon})[highway][highway!~"^(motorway|motorway_link|construction|proposed|raceway|bus_guideway|elevator|platform)$"][foot!~"^(no|private)$"][access!~"^(no|private)$"];
(._;>;);
out skel qt;`;
    const headers = typeof window === 'undefined' ? { 'User-Agent': 'bhatka-bhatka' } : {};   // a browser sends its own; Overpass refuses none
    const r = await fetch(OVERPASS, { method: 'POST', headers, body: new URLSearchParams({ data: query }) });
    if (!r.ok) throw new Error(`OpenStreetMap answered ${r.status}`);
    const els = (await r.json()).elements;
    const index = new Map(), nodes = [];
    for (const e of els) if (e.type === 'node') { index.set(e.id, nodes.length); nodes.push([+e.lat.toFixed(6), +e.lon.toFixed(6)]); }
    const ways = els.filter(e => e.type === 'way').map(e => e.nodes.map(id => index.get(id)).filter(i => i != null)).filter(w => w.length > 1);
    return { lat, lon, km, fetched: new Date().toISOString().slice(0, 10), nodes, ways };
  }

  function use(graph) {
    g = graph;
    links = g.nodes.map(() => []);
    cells = new Map();
    for (const w of g.ways) for (let i = 1; i < w.length; i++) {
      const [a, b] = [w[i - 1], w[i]];
      links[a].push(b); links[b].push(a);
      for (const k of new Set([cell(g.nodes[a]), cell(g.nodes[b])])) {
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push([a, b]);
      }
    }
  }

  // the nearest stretch of street to a place, within the nine cells round it: {a, b, d} or null
  function near(lat, lon) {
    if (!g) return null;
    const [r, c] = [Math.floor(lat / 0.001), Math.floor(lon / 0.001)], p = [lat, lon];
    let best = null;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [a, b] of cells.get(`${r + i},${c + j}`) || []) {
      const A = g.nodes[a], B = g.nodes[b], k = Math.cos(A[0] * rad);
      const bx = (B[1] - A[1]) * k, by = B[0] - A[0], px = (lon - A[1]) * k, py = lat - A[0];
      const t = Math.max(0, Math.min(1, (px * bx + py * by) / (bx * bx + by * by || 1)));
      const d = m(p, [A[0] + t * (B[0] - A[0]), A[1] + t * (B[1] - A[1])]);
      if (!best || d < best.d) best = { a, b, d };
    }
    return best;
  }

  // walking from a towards b, the next place where the way divides or ends: {at, from, d}
  function next(a, b) {
    let from = a, at = b, d = m(g.nodes[a], g.nodes[b]);
    while (links[at].length === 2) {
      const on = links[at][0] === from ? links[at][1] : links[at][0];
      d += m(g.nodes[at], g.nodes[on]);
      [from, at] = [at, on];
      if (d > 2000) break;   // a loop with no junction on it
    }
    return { at, from, d };
  }

  const place = i => ({ lat: g.nodes[i][0], lon: g.nodes[i][1] });
  const ways = i => links[i];
  const loaded = () => g && { lat: g.lat, lon: g.lon, km: g.km, fetched: g.fetched, junctions: links.filter(l => l.length > 2).length };

  return { get, use, near, next, place, ways, loaded };
})();

if (typeof module !== 'undefined') module.exports = streets;
