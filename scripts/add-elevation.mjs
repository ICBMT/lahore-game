// Adds bridge / flyover heights to src/data/map.json and writes src/data/transit.json.
// Input: scripts/osm-extra.json (compact OpenStreetMap extract, © OSM contributors, ODbL).
// To rebuild that extract from raw Overpass dumps:  node scripts/add-elevation.mjs <dir with b.json and s.json>
// Safe to run repeatedly.
import fs from "node:fs";

const LAT0 = 31.565, LON0 = 74.32;
const MX = 111320 * Math.cos((LAT0 * Math.PI) / 180), MZ = 110950;
const proj = (p) => [Math.round((p.lon - LON0) * MX), Math.round(-(p.lat - LAT0) * MZ)];
const EXTRA = "scripts/osm-extra.json";
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const CLS = { motorway: 0, trunk: 0, primary: 1, secondary: 2, tertiary: 3, residential: 4, unclassified: 4, living_street: 4, motorway_link: 5, trunk_link: 5, primary_link: 5, secondary_link: 5, tertiary_link: 5, pedestrian: 6 };

/** join polylines end to end and return the longest chain */
function stitch(parts, tol = 12) {
  const used = new Set();
  const len = (p) => p.reduce((a, q, i) => (i ? a + dist(q, p[i - 1]) : 0), 0);
  let best = [];
  for (let s = 0; s < parts.length; s++) {
    if (used.has(s)) continue;
    let chain = [...parts[s]];
    used.add(s);
    for (let grew = true; grew; ) {
      grew = false;
      let pick = null, bd = tol;
      for (let i = 0; i < parts.length; i++) {
        if (used.has(i)) continue;
        const q = parts[i], a = chain[0], b = chain[chain.length - 1];
        for (const [d, mode] of [[dist(b, q[0]), 0], [dist(b, q[q.length - 1]), 1], [dist(a, q[q.length - 1]), 2], [dist(a, q[0]), 3]])
          if (d < bd) { bd = d; pick = [i, mode]; }
      }
      if (pick) {
        const [i, mode] = pick, q = parts[i];
        if (mode === 0) chain = chain.concat(q.slice(1));
        else if (mode === 1) chain = chain.concat([...q].reverse().slice(1));
        else if (mode === 2) chain = q.slice(0, -1).concat(chain);
        else chain = [...q].reverse().slice(0, -1).concat(chain);
        used.add(i);
        grew = true;
      }
    }
    if (len(chain) > len(best)) best = chain;
  }
  return best;
}

/** shortest path from the southern-most to the northern-most vertex along a set of ways */
function through(parts) {
  const id = new Map(), pts = [], adj = [];
  const node = (q) => { const k = q + ""; let i = id.get(k); if (i === undefined) { i = pts.length; id.set(k, i); pts.push(q); adj.push([]); } return i; };
  for (const w of parts) for (let i = 1; i < w.length; i++) { const a = node(w[i - 1]), b = node(w[i]); adj[a].push(b); adj[b].push(a); }
  let s = 0, t = 0;
  pts.forEach((q, i) => { if (q[1] > pts[s][1]) s = i; if (q[1] < pts[t][1]) t = i; });
  const d = pts.map(() => 1e9), prev = pts.map(() => -1), open = new Set([s]);
  d[s] = 0;
  while (open.size) {
    let u = -1;
    for (const i of open) if (u < 0 || d[i] < d[u]) u = i;
    open.delete(u);
    for (const v of adj[u]) { const nd = d[u] + dist(pts[u], pts[v]); if (nd < d[v]) { d[v] = nd; prev[v] = u; open.add(v); } }
  }
  const out = [];
  for (let u = t; u >= 0; u = prev[u]) out.push(pts[u]);
  return out.reverse();
}

if (process.argv[2]) {
  const read = (n) => JSON.parse(fs.readFileSync(`${process.argv[2]}/${n}.json`, "utf8")).elements;
  const bridges = [], foot = [], busway = [];
  for (const e of read("b")) {
    if (!e.geometry || e.tags.bridge === "no") continue;
    const h = e.tags.highway, layer = Math.max(1, parseInt(e.tags.layer) || 1);
    const pts = e.geometry.map(proj);
    if (h === "busway") busway.push(pts);
    else if (h === "footway" || h === "steps") { if (h === "footway") foot.push(pts); }
    else if (CLS[h] !== undefined)
      bridges.push({ c: CLS[h], n: e.tags["name:en"] || e.tags.name || "", l: layer, o: e.tags.oneway === "yes" ? 1 : 0, p: pts });
  }
  const s = read("s");
  const rel = (id) => s.find((e) => e.id === id);
  const ways = (r) => r.members.filter((m) => m.type === "way" && m.geometry && !/platform/.test(m.role)).map((m) => m.geometry.map(proj));
  const stops = (r) => r.members.filter((m) => m.type === "node" && m.lat).map(proj);
  const orange = rel(11803498), brt = rel(19984670);
  fs.writeFileSync(EXTRA, JSON.stringify({
    bridges, foot, busway,
    orange: { path: stitch(ways(orange), 30), stops: stops(orange) },
    metrobus: { path: through(ways(brt)), stops: stops(brt).sort((a, b) => b[1] - a[1]) },
  }));
}

const X = JSON.parse(fs.readFileSync(EXTRA, "utf8"));
const map = JSON.parse(fs.readFileSync("src/data/map.json", "utf8"));

const dec = (a) => { let x = 0, z = 0; const o = []; for (let i = 0; i < a.length; i += 2) { x += a[i]; z += a[i + 1]; o.push([x, z]); } return o; };
const enc = (p) => { let x = 0, z = 0; const o = []; for (const [a, b] of p) { o.push(a - x, b - z); x = a; z = b; } return o; };

class Grid {
  constructor(s) { this.s = s; this.m = new Map(); }
  add(it, a, b) {
    for (let i = Math.floor(Math.min(a[0], b[0]) / this.s); i <= Math.floor(Math.max(a[0], b[0]) / this.s); i++)
      for (let j = Math.floor(Math.min(a[1], b[1]) / this.s); j <= Math.floor(Math.max(a[1], b[1]) / this.s); j++) {
        const k = i + "," + j;
        if (!this.m.has(k)) this.m.set(k, []);
        this.m.get(k).push(it);
      }
  }
  near(p, r) {
    const out = new Set();
    for (let i = Math.floor((p[0] - r) / this.s); i <= Math.floor((p[0] + r) / this.s); i++)
      for (let j = Math.floor((p[1] - r) / this.s); j <= Math.floor((p[1] + r) / this.s); j++)
        for (const it of this.m.get(i + "," + j) ?? []) out.add(it);
    return out;
  }
}
const segD = (p, a, b) => {
  const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz;
  const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L)) : 0;
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t);
};
const crosses = (a, b, c, d) => {
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
};

// roads added by an earlier run are flagged and dropped before recomputing
let roads = map.roads.filter((r) => r[7] !== 1).map(([c, n, o, w, p]) => ({ c, n, o, w, p: dec(p) }));

const bGrid = new Grid(60);
X.bridges.forEach((br, id) => { br.id = id; for (let i = 1; i < br.p.length; i++) bGrid.add({ a: br.p[i - 1], b: br.p[i], br }, br.p[i - 1], br.p[i]); });

function subdivide(p, step, when) {
  const out = [p[0]];
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1], b = p[i], L = dist(a, b);
    if (L > step + 1.5 && when(a, b)) {
      const n = Math.ceil(L / step);
      for (let k = 1; k < n; k++) out.push([Math.round(a[0] + ((b[0] - a[0]) * k) / n), Math.round(a[1] + ((b[1] - a[1]) * k) / n)]);
    }
    out.push(b);
  }
  return out;
}
const nearBridge = (a, b) => {
  const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  return bGrid.near(m, dist(a, b) / 2 + 180).size > 0;
};

/** which bridge way (if any) does this road segment lie on? */
function onBridge(a, b) {
  const L = dist(a, b) || 1, u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  for (const s of bGrid.near(m, 6)) {
    const l = dist(s.a, s.b) || 1;
    if (Math.abs((u[0] * (s.b[0] - s.a[0]) + u[1] * (s.b[1] - s.a[1])) / l) < 0.9) continue;
    if (segD(m, s.a, s.b) > 3.6) continue;
    const close = (q) => s.br.p.some((_, i) => i && segD(q, s.br.p[i - 1], s.br.p[i]) < 4.2);
    if (close(a) && close(b)) return s.br;
  }
  return null;
}

for (const r of roads) {
  r.p = subdivide(r.p, 9, nearBridge);
  r.br = r.p.slice(1).map((b, i) => onBridge(r.p[i], b));
}

// add bridge ways that the simplified map is missing
const covered = new Map();
for (const r of roads) r.br.forEach((br, i) => br && covered.set(br.id, (covered.get(br.id) || 0) + dist(r.p[i], r.p[i + 1])));
const vGrid = new Grid(40);
for (const r of roads) for (const q of r.p) vGrid.add(q, q, q);
const names = map.names;
const nameId = (n) => { n = /^[\x20-\x7E]*$/.test(n) ? n.slice(0, 60) : ""; let i = names.indexOf(n); if (i < 0) { i = names.length; names.push(n); } return i; };
let added = 0;
for (const br of X.bridges) {
  const len = br.p.reduce((a, q, i) => (i ? a + dist(q, br.p[i - 1]) : 0), 0);
  if (len < 6 || (covered.get(br.id) || 0) > len * 0.4) continue;
  const p = br.p.map((q) => [...q]);
  for (const e of [0, p.length - 1]) {
    let best = null, bd = 9;
    for (const v of vGrid.near(p[e], 10)) if (dist(v, p[e]) < bd) { bd = dist(v, p[e]); best = v; }
    if (best) p[e] = [...best];
  }
  const s = subdivide(p, 9, () => true);
  roads.push({ c: br.c, n: nameId(br.n), o: br.o, w: [16, 12, 11, 9, 6, 7, 6][br.c], p: s, br: s.slice(1).map(() => br), added: 1 });
  added++;
}

/* ---------- graph ---------- */
const ids = new Map(), pos = [], adj = [];
const nid = (p) => { const k = p[0] + "," + p[1]; let i = ids.get(k); if (i === undefined) { i = pos.length; ids.set(k, i); pos.push(p); adj.push([]); } return i; };
const edges = [];
for (const r of roads) for (let i = 1; i < r.p.length; i++) {
  const a = nid(r.p[i - 1]), b = nid(r.p[i]), br = r.br[i - 1];
  if (a === b) continue;
  const len = dist(r.p[i - 1], r.p[i]);
  edges.push({ a, b, br, c: r.c });
  adj[a].push({ to: b, len, br });
  adj[b].push({ to: a, len, br });
}

/* ---------- how high must each structure be? ---------- */
const eGrid = new Grid(60);
for (const e of edges) eGrid.add(e, pos[e.a], pos[e.b]);
const rails = map.rails.filter((r) => !r[0]).map((r) => dec(r[1]));
const water = map.water.map(([w, p]) => ({ w, p: dec(p) }));
const need = X.bridges.map((br) => {
  let road = false, rail = false, wat = 0;
  for (let i = 1; i < br.p.length; i++) {
    const a = br.p[i - 1], b = br.p[i], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    for (const e of eGrid.near(m, dist(a, b) / 2 + 2)) if (!e.br && crosses(a, b, pos[e.a], pos[e.b])) road = true;
    for (const p of rails) for (let k = 1; k < p.length; k++) if (crosses(a, b, p[k - 1], p[k])) rail = true;
    for (const w of water) for (let k = 1; k < w.p.length; k++) if (crosses(a, b, w.p[k - 1], w.p[k])) wat = Math.max(wat, w.w);
  }
  const major = br.c <= 3 || br.c === 5;
  let h = rail && major ? 7.4 : road && major ? 6.4 : wat > 100 ? 4.2 : road ? 5 : wat ? 1.2 : br.c <= 2 ? 5.6 : 1.1;
  if (br.l >= 2 && h > 3) h += 4.6;
  return h;
});
// connected spans of one flyover share a deck height
const parent = X.bridges.map((_, i) => i);
const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
const ends = new Map();
for (const br of X.bridges) for (const q of [br.p[0], br.p[br.p.length - 1]]) {
  const k = q[0] + "," + q[1] + "," + br.l;
  if (ends.has(k)) parent[find(br.id)] = find(ends.get(k));
  else ends.set(k, br.id);
}
const top = new Map();
X.bridges.forEach((_, i) => top.set(find(i), Math.max(top.get(find(i)) || 0, need[i])));
const deck = (br) => top.get(find(br.id));

/* ---------- node heights ---------- */
const h = new Float64Array(pos.length), fixed = new Uint8Array(pos.length);
for (const e of edges) if (e.br) for (const n of [e.a, e.b]) { h[n] = Math.max(h[n], deck(e.br)); fixed[n] = 1; }
// roads that pass underneath stay on the ground
const ground = new Uint8Array(pos.length);
for (const e of edges) {
  if (!e.br || deck(e.br) < 3) continue;
  const a = pos[e.a], b = pos[e.b];
  for (const o of eGrid.near(a, 20)) if (!o.br && o.a !== e.a && o.a !== e.b && o.b !== e.a && o.b !== e.b && crosses(a, b, pos[o.a], pos[o.b])) { if (!fixed[o.a]) ground[o.a] = 1; if (!fixed[o.b]) ground[o.b] = 1; }
}
function relax(seed, better) {
  const q = [...seed];
  for (let head = 0; head < q.length; ) {
    const u = q[head++];
    for (const e of adj[u]) if (better(u, e)) q.push(e.to);
  }
}
const GRADE = 0.072;
relax([...pos.keys()].filter((i) => h[i] > 0), (u, e) => {
  const v = h[u] - GRADE * e.len;
  if (e.br || fixed[e.to] || ground[e.to] || v <= h[e.to] + 0.01) return false;
  h[e.to] = v;
  return true;
});
const cap = new Float64Array(pos.length).fill(1e9);
for (let i = 0; i < pos.length; i++) if (ground[i]) cap[i] = 0;
relax([...pos.keys()].filter((i) => ground[i]), (u, e) => {
  const v = cap[u] + 0.11 * e.len;
  if (fixed[e.to] || v >= cap[e.to]) return false;
  cap[e.to] = v;
  return true;
});
for (let i = 0; i < pos.length; i++) if (!fixed[i]) h[i] = Math.min(h[i], cap[i]);

map.roads = roads.map((r) => {
  const ys = r.p.map((q) => Math.round(h[ids.get(q[0] + "," + q[1])] * 10));
  const row = [r.c, r.n, r.o, r.w, enc(r.p)];
  if (ys.some((v) => v > 0)) row.push(ys, r.br.map((b) => (b && deck(b) > 0 ? 1 : 0)).join(""));
  else if (r.added) row.push(0, 0);
  if (r.added) row[7] = 1;
  return row;
});
fs.writeFileSync("src/data/map.json", JSON.stringify(map));

/* ---------- transit ---------- */
const ORANGE = ["Dera Gujran", "Islam Park", "Salamatpura", "Mahmood Booti", "Pakistan Mint", "Shalimar Garden", "Baghbanpura", "UET", "Sultanpura", "Railway Station", "Lakshmi Chowk", "GPO", "Anarkali", "Chauburji", "Gulshan-e-Ravi", "Samanabad", "Bund Road", "Salahudin Road", "Shahnoor", "Sabzazar", "Awan Town", "Wahdat Road", "Hanjarwal", "Canal View", "Thokar Niaz Baig", "Ali Town"];
const BRT = ["Gajjumata", "Dullu Khurd", "Youhanabad", "Nishtar Colony", "Attari Saroba", "Kamahan", "Chungi Amar Sidhu", "Ghazi Chowk", "Qainchi", "Ittefaq Hospital", "Naseerabad", "Model Town", "Kalma Chowk", "Qaddafi Stadium", "Canal", "Ichhra", "Shama", "Qartaba Chowk", "Janazgah", "MAO College", "Civil Secretariat", "Katchery", "Bhati Chowk", "Azadi Chowk", "Timber Market", "Niazi Chowk", "Shahdara"];

const line = (src, list, heightAt) => {
  const p = subdivide(src.path, 14, () => true);
  let y = p.map(heightAt);
  // ramps: never steeper than 7%
  for (let i = 1; i < p.length; i++) y[i] = Math.max(y[i], y[i - 1] - 0.07 * dist(p[i], p[i - 1]));
  for (let i = p.length - 2; i >= 0; i--) y[i] = Math.max(y[i], y[i + 1] - 0.07 * dist(p[i], p[i + 1]));
  return { path: p, y: y.map((v) => Math.round(v * 10) / 10), stations: src.stops.map((s, i) => [list[i] ?? `Stop ${i + 1}`, s[0], s[1]]) };
};
fs.writeFileSync("src/data/transit.json", JSON.stringify({
  orange: line(X.orange, ORANGE, () => 13),
  metrobus: line(X.metrobus, BRT, (q) => (X.busway.some((w) => w.some((_, i) => i && segD(q, w[i - 1], w[i]) < 9)) ? 7.6 : 0)),
  foot: X.foot.filter((p) => p.length > 1),
}));
console.log("bridge ways", X.bridges.length, "added", added, "elevated nodes", h.filter((v) => v > 0.1).length, "roads", map.roads.length,
  "orange pts", X.orange.path.length, "stops", X.orange.stops.length, "brt pts", X.metrobus.path.length, "stops", X.metrobus.stops.length);
