import raw from "../data/map.json?raw";
import rawTransit from "../data/transit.json?raw";

export type Pt = [number, number];
export interface Road { c: number; name: string; oneway: boolean; w: number; pts: Pt[]; ys: number[] | null; br: string }
export interface Seg {
  ax: number; az: number; bx: number; bz: number; w: number; c: number; name: string; road: number;
  /** deck height at each end, metres */ ya: number; yb: number;
  /** true = open bridge span on pillars, false with height = earth ramp */ br: boolean;
  /** distance along the road, so repeating details stay evenly spaced */ s0: number;
  oneway: boolean;
}
export interface Bldg { h: number; name: string; kind: number; pts: Pt[]; cx: number; cz: number }
export interface Poi { name: string; cat: number; x: number; z: number }

const MX = 111320 * Math.cos((31.565 * Math.PI) / 180);
export const toWorld = (lat: number, lon: number): Pt => [(lon - 74.32) * MX, -(lat - 31.565) * 110950];

const dec = (a: number[], s = 1): Pt[] => {
  const out: Pt[] = [];
  let x = 0, z = 0;
  for (let i = 0; i < a.length; i += 2) {
    x += a[i]; z += a[i + 1];
    out.push([x / s, z / s]);
  }
  return out;
};

const d = JSON.parse(raw) as {
  names: string[];
  roads: [number, number, number, number, number[], (number[] | 0)?, (string | 0)?, number?][];
  buildings: [number, number, number, number[]][];
  water: [number, number[]][];
  rails: [number, number[]][];
  parks: [number, number[]][];
  pois: [number, number, number, number][];
  places: [number, number, number][];
};

export const roads: Road[] = d.roads.map(([c, n, o, w, p, ys, br]) => ({ c, name: d.names[n], oneway: !!o, w, pts: dec(p), ys: ys ? ys.map((v) => v / 10) : null, br: br || "" }));
export const buildings: Bldg[] = d.buildings.map(([h, n, kind, p]) => {
  const pts = dec(p, 2);
  let cx = 0, cz = 0;
  for (const q of pts) { cx += q[0]; cz += q[1]; }
  return { h, name: d.names[n], kind, pts, cx: cx / pts.length, cz: cz / pts.length };
});
export const water = d.water.map(([w, p]) => ({ w, pts: dec(p) }));
export const rails = d.rails.map(([metro, p]) => ({ metro: !!metro, pts: dec(p) }));
export const parks = d.parks.map(([n, p]) => {
  const pts = dec(p);
  const xs = pts.map((q) => q[0]), zs = pts.map((q) => q[1]);
  return { name: d.names[n], pts, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
});
export const pois: Poi[] = d.pois.map(([n, cat, x, z]) => ({ name: d.names[n], cat, x, z }));
export const places = d.places.map(([n, x, z]) => ({ name: d.names[n], x, z }));

/* ---------- spatial hashing ---------- */
export class Grid<T> {
  cells = new Map<number, T[]>();
  constructor(public size: number) {}
  key(i: number, j: number) { return (i + 4096) * 8192 + (j + 4096); }
  insert(item: T, x0: number, z0: number, x1: number, z1: number) {
    const s = this.size;
    for (let i = Math.floor(Math.min(x0, x1) / s); i <= Math.floor(Math.max(x0, x1) / s); i++)
      for (let j = Math.floor(Math.min(z0, z1) / s); j <= Math.floor(Math.max(z0, z1) / s); j++) {
        const k = this.key(i, j);
        let c = this.cells.get(k);
        if (!c) this.cells.set(k, (c = []));
        c.push(item);
      }
  }
  remove(item: T, x0: number, z0: number, x1: number, z1: number) {
    const s = this.size;
    for (let i = Math.floor(Math.min(x0, x1) / s); i <= Math.floor(Math.max(x0, x1) / s); i++)
      for (let j = Math.floor(Math.min(z0, z1) / s); j <= Math.floor(Math.max(z0, z1) / s); j++) {
        const c = this.cells.get(this.key(i, j));
        if (!c) continue;
        const idx = c.indexOf(item);
        if (idx >= 0) c.splice(idx, 1);
      }
  }
  query(x: number, z: number, r: number, fn: (item: T) => void) {
    const s = this.size;
    for (let i = Math.floor((x - r) / s); i <= Math.floor((x + r) / s); i++)
      for (let j = Math.floor((z - r) / s); j <= Math.floor((z + r) / s); j++) {
        const c = this.cells.get(this.key(i, j));
        if (c) for (let n = 0; n < c.length; n++) fn(c[n]);
      }
  }
}

export const segGrid = new Grid<Seg>(60);
export const allSegs: Seg[] = [];
roads.forEach((r, ri) => {
  let s0 = 0;
  for (let i = 1; i < r.pts.length; i++) {
    const [px, pz] = r.pts[i - 1], [qx, qz] = r.pts[i];
    const py = r.ys?.[i - 1] ?? 0, qy = r.ys?.[i] ?? 0;
    const len = Math.hypot(qx - px, qz - pz);
    // cut long straights into short pieces so city blocks stream them correctly
    const n = Math.max(1, Math.ceil(len / 60));
    for (let k = 0; k < n; k++) {
      const t0 = k / n, t1 = (k + 1) / n;
      const ax = px + (qx - px) * t0, az = pz + (qz - pz) * t0;
      const bx = px + (qx - px) * t1, bz = pz + (qz - pz) * t1;
      const s: Seg = { ax, az, bx, bz, w: r.w, c: r.c, name: r.name, road: ri, ya: py + (qy - py) * t0, yb: py + (qy - py) * t1, br: r.br[i - 1] === "1", s0: s0 + len * t0, oneway: r.oneway };
      allSegs.push(s);
      segGrid.insert(s, ax, az, bx, bz);
    }
    s0 += len;
  }
});

/**
 * Height of the drivable surface under (x,z) for something currently at height y.
 * Only surfaces that can be stepped onto are considered, so you pass under flyovers.
 */
export function surfaceY(x: number, z: number, y: number) {
  let best = 0;
  segGrid.query(x, z, 14, (s) => {
    if (s.ya <= 0 && s.yb <= 0) return;
    const q = segDist(x, z, s.ax, s.az, s.bx, s.bz);
    if (q.d > s.w / 2 + 0.4) return;
    const h = s.ya + (s.yb - s.ya) * q.t;
    if (h > best && h <= y + 1.3) best = h;
  });
  return best;
}

export function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az;
  const L = dx * dx + dz * dz;
  let t = L ? ((px - ax) * dx + (pz - az) * dz) / L : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const x = ax + dx * t, z = az + dz * t;
  return { d: Math.hypot(px - x, pz - z), x, z, t };
}

export function nearestRoad(x: number, z: number, maxR = 300, filter?: (s: Seg) => boolean) {
  for (let r = 40; r <= maxR * 2; r *= 2) {
    let best: { d: number; x: number; z: number; seg: Seg } | null = null;
    segGrid.query(x, z, r, (s) => {
      if (filter && !filter(s)) return;
      const q = segDist(x, z, s.ax, s.az, s.bx, s.bz);
      if (!best || q.d < best.d) best = { d: q.d, x: q.x, z: q.z, seg: s };
    });
    const b = best as { d: number; x: number; z: number; seg: Seg } | null;
    if (b && b.d <= r) return b;
  }
  return null;
}

/** true if point lies on any carriageway (+pad) */
export function onRoad(x: number, z: number, pad = 0, maxY = 99) {
  let hit = false;
  segGrid.query(x, z, 14 + pad, (s) => {
    if (!hit && Math.min(s.ya, s.yb) <= maxY && segDist(x, z, s.ax, s.az, s.bx, s.bz).d < s.w / 2 + pad) hit = true;
  });
  return hit;
}

export function inPoly(x: number, z: number, pts: Pt[]) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i], [xj, zj] = pts[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/* ---------- road graph ---------- */
export interface Edge { to: number; len: number; w: number; c: number; name: string; fwd: boolean }
export const nodeX: number[] = [];
export const nodeZ: number[] = [];
export const nodeY: number[] = [];
export const adj: Edge[][] = [];
const nodeIds = new Map<string, number>();
const nid = ([x, z]: Pt, y: number) => {
  const k = x + "," + z;
  let i = nodeIds.get(k);
  if (i === undefined) {
    i = nodeX.length;
    nodeIds.set(k, i);
    nodeX.push(x); nodeZ.push(z); nodeY.push(y); adj.push([]);
  }
  return i;
};
export const nodeGrid = new Grid<number>(100);
/** number of road arms meeting exactly at this point (0 if it is not a road vertex) */
export const degreeAt = (x: number, z: number) => {
  const i = nodeIds.get(x + "," + z);
  return i === undefined ? 0 : adj[i].length;
};
/** widest road meeting at this point */
export const widthAt = (x: number, z: number) => {
  const i = nodeIds.get(x + "," + z);
  return i === undefined ? 0 : adj[i].reduce((a, e) => Math.max(a, e.w), 0);
};
for (const r of roads) {
  for (let i = 1; i < r.pts.length; i++) {
    const a = nid(r.pts[i - 1], r.ys?.[i - 1] ?? 0), b = nid(r.pts[i], r.ys?.[i] ?? 0);
    if (a === b) continue;
    const len = Math.hypot(nodeX[a] - nodeX[b], nodeZ[a] - nodeZ[b]);
    adj[a].push({ to: b, len, w: r.w, c: r.c, name: r.name, fwd: true });
    adj[b].push({ to: a, len, w: r.w, c: r.c, name: r.name, fwd: !r.oneway });
  }
}
for (let i = 0; i < nodeX.length; i++) nodeGrid.insert(i, nodeX[i], nodeZ[i], nodeX[i], nodeZ[i]);

// largest connected component, so GPS never targets an isolated stub
const comp = new Int32Array(nodeX.length).fill(-1);
let bestComp = 0, bestSize = 0;
for (let i = 0, c = 0; i < nodeX.length; i++) {
  if (comp[i] >= 0) continue;
  const stack = [i];
  comp[i] = c;
  let n = 0;
  while (stack.length) {
    const u = stack.pop()!;
    n++;
    for (const e of adj[u]) if (comp[e.to] < 0) { comp[e.to] = c; stack.push(e.to); }
  }
  if (n > bestSize) { bestSize = n; bestComp = c; }
  c++;
}

export function nearestNode(x: number, z: number) {
  for (let r = 100; r < 6400; r *= 2) {
    let best = -1, bd = Infinity;
    nodeGrid.query(x, z, r, (i) => {
      if (comp[i] !== bestComp) return;
      const dd = (nodeX[i] - x) ** 2 + (nodeZ[i] - z) ** 2;
      if (dd < bd) { bd = dd; best = i; }
    });
    if (best >= 0 && bd <= r * r) return best;
  }
  return 0;
}

export function route(x0: number, z0: number, x1: number, z1: number): Pt[] {
  const s = nearestNode(x0, z0), t = nearestNode(x1, z1);
  const g = new Float64Array(nodeX.length).fill(Infinity);
  const from = new Int32Array(nodeX.length).fill(-1);
  const heap: [number, number][] = [[0, s]];
  g[s] = 0;
  const h = (i: number) => Math.hypot(nodeX[i] - nodeX[t], nodeZ[i] - nodeZ[t]);
  const push = (it: [number, number]) => {
    heap.push(it);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        let m = i;
        const l = 2 * i + 1, r = l + 1;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  const done = new Uint8Array(nodeX.length);
  while (heap.length) {
    const [, u] = pop();
    if (u === t) break;
    if (done[u]) continue;
    done[u] = 1;
    for (const e of adj[u]) {
      // prefer big roads; discourage (but allow) wrong-way
      const cost = e.len * (e.c <= 2 ? 1 : e.c === 3 ? 1.12 : 1.4) * (e.fwd ? 1 : 3);
      const ng = g[u] + cost;
      if (ng < g[e.to]) {
        g[e.to] = ng;
        from[e.to] = u;
        push([ng + h(e.to), e.to]);
      }
    }
  }
  const path: Pt[] = [[x1, z1]];
  for (let u = t; u >= 0; u = from[u]) path.push([nodeX[u], nodeZ[u]]);
  path.push([x0, z0]);
  return path.reverse();
}

export function areaName(x: number, z: number) {
  if (x > -1450 && x < 800 && z > -2750 && z < -1300) return "Androon Lahore · Walled City";
  let best = "Lahore", bd = 1400 * 1400;
  for (const p of places) {
    const dd = (p.x - x) ** 2 + (p.z - z) ** 2;
    const w = /^(Kucha|Mohall|Katr|Gali)/.test(p.name) ? dd * 6 : dd;
    if (w < bd) { bd = w; best = p.name; }
  }
  return best;
}

export const isWalled = (x: number, z: number) => x > -1400 && x < 750 && z > -2450 && z < -1330;

/* ---------- public transport ---------- */
export interface LineData { path: Pt[]; y: number[]; stations: [string, number, number][] }
export const transit = JSON.parse(rawTransit) as { orange: LineData; metrobus: LineData; foot: Pt[][] };

const lineGrid = new Grid<{ a: Pt; b: Pt; y: number }>(60);
for (const l of [transit.orange, transit.metrobus])
  for (let i = 1; i < l.path.length; i++) {
    const a = l.path[i - 1], b = l.path[i];
    lineGrid.insert({ a, b, y: Math.max(l.y[i - 1], l.y[i]) }, a[0], a[1], b[0], b[1]);
  }
/** height of the lowest transit deck / corridor within r metres, or -1 */
export function transitAt(x: number, z: number, r: number) {
  let y = -1;
  lineGrid.query(x, z, r, (s) => {
    if (segDist(x, z, s.a[0], s.a[1], s.b[0], s.b[1]).d < r && (y < 0 || s.y < y)) y = s.y;
  });
  return y;
}
const stationPts = [...transit.orange.stations, ...transit.metrobus.stations];
export const nearStation = (x: number, z: number, r: number) => stationPts.some((s) => (s[1] - x) ** 2 + (s[2] - z) ** 2 < r * r);
