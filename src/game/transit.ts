import * as THREE from "three";
import { Batch, UNIT, mx, col } from "./geom";
import { Pt, onRoad, rails, route, segDist, surfaceY, toWorld, transit } from "./data";
import { person, pick } from "./props";
import { textSign } from "./textures";
import type { World } from "./world";

export interface Station {
  name: string; s: number; x: number; z: number; y: number; ux: number; uz: number;
  elevated: boolean; entrance: { x: number; z: number }; group: THREE.Group; people: Passenger[];
}
export interface Line {
  id: string; name: string; short: string; css: string; color: number; fare: number; vmax: number; accel: number; offset: number;
  loop: boolean; cars: number; carLen: number; dwell: number;
  path: Pt[]; y: number[]; acc: number[]; total: number; stations: Station[]; vehicles: Service[];
}
interface Service {
  s: number; dir: 1 | -1; v: number; next: number; wait: number; at: number;
  cars: THREE.Group[]; doors: THREE.Object3D[];
}
interface Passenger { mesh: THREE.Object3D; side: number; a: number; n: number; ta: number; tn: number; away: number }
interface Host {
  money: () => number; pay: (n: number) => void; toast: (t: string) => void; banner: (a: string, b: string) => void;
  chime: () => void; wanted: () => number;
}
type Ride =
  | { kind: "platform"; line: Line; i: number; side: number }
  | { kind: "lift"; line: Line; i: number; side: number; t: number; up: boolean; from: THREE.Vector3 }
  | { kind: "ride"; line: Line; svc: Service };
export interface Pos { x: number; y: number; z: number; h: number }
export interface TransitHud { line: string; color: string; title: string; sub: string }

let seed = 99;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const FLOOR = 0.35;

/** shortest way along the mapped mainline track between a list of stations */
function railPath(points: Pt[]): Pt[] {
  const xs: Pt[] = [], adj: number[][] = [], cells = new Map<string, number[]>();
  const node = (p: Pt) => {
    const cx = Math.floor(p[0] / 25), cz = Math.floor(p[1] / 25);
    for (let i = cx - 1; i <= cx + 1; i++) for (let j = cz - 1; j <= cz + 1; j++)
      for (const n of cells.get(i + "," + j) ?? []) if (Math.hypot(xs[n][0] - p[0], xs[n][1] - p[1]) < 7) return n;
    const id = xs.push(p) - 1;
    adj.push([]);
    const k = cx + "," + cz;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k)!.push(id);
    return id;
  };
  for (const r of rails) {
    if (r.metro) continue;
    for (let i = 1; i < r.pts.length; i++) {
      const a = node(r.pts[i - 1]), b = node(r.pts[i]);
      if (a !== b) { adj[a].push(b); adj[b].push(a); }
    }
  }
  const nearest = (p: Pt) => xs.reduce((best, q, i) => (adj[i].length && Math.hypot(q[0] - p[0], q[1] - p[1]) < Math.hypot(xs[best][0] - p[0], xs[best][1] - p[1]) ? i : best), 0);
  const leg = (s: number, t: number) => {
    const d = new Array(xs.length).fill(Infinity), prev = new Array(xs.length).fill(-1), open = new Set([s]);
    d[s] = 0;
    while (open.size) {
      let u = -1;
      for (const i of open) if (u < 0 || d[i] < d[u]) u = i;
      open.delete(u);
      if (u === t) break;
      for (const v of adj[u]) {
        const nd = d[u] + Math.hypot(xs[u][0] - xs[v][0], xs[u][1] - xs[v][1]);
        if (nd < d[v]) { d[v] = nd; prev[v] = u; open.add(v); }
      }
    }
    if (prev[t] < 0) return [] as Pt[];
    const out: Pt[] = [];
    for (let u = t; u >= 0; u = prev[u]) out.push(xs[u]);
    return out.reverse();
  };
  let out: Pt[] = [];
  for (let i = 1; i < points.length; i++) {
    const part = leg(nearest(points[i - 1]), nearest(points[i]));
    if (!part.length) return out;
    out = out.concat(part);
  }
  return out;
}

export class Transit {
  group = new THREE.Group();
  lines: Line[] = [];
  ride: Ride | null = null;
  private lamps: THREE.Vector3[] = [];
  private tiles: THREE.Group[] = [];
  private proto: THREE.Group[] = [];
  private glass = new THREE.MeshStandardMaterial({ color: 0x9fd0e6, transparent: true, opacity: 0.28, roughness: 0.05, metalness: 0.6, depthWrite: false, side: THREE.DoubleSide });
  private lastNext = "";

  constructor(private world: World, private host: Host) {
    for (let i = 0; i < 6; i++) {
      const b = new Batch();
      person(b, rnd, 0, 0, 0, 0);
      this.proto.push(b.build(world.mats, false));
    }
    const o = transit.orange, m = transit.metrobus;
    this.addLine({ id: "orange", name: "Orange Line Metro Train", short: "Orange Line", css: "#f07d1a", color: 0xf07d1a, fare: 40, vmax: 24, accel: 1.5, offset: 2.2, loop: false, cars: 4, carLen: 13, dwell: 10 }, o.path, o.y, o.stations.map((s) => [s[0], s[1], s[2]]), 6);
    this.addLine({ id: "metro", name: "Lahore Metrobus", short: "Metrobus", css: "#e11d2e", color: 0xc8102e, fare: 30, vmax: 17, accel: 1.7, offset: 2.1, loop: false, cars: 2, carLen: 8.5, dwell: 9 }, m.path, m.y, m.stations, 6);
    this.addSpeedo();
    this.addRailway();
  }

  /* ---------- line construction ---------- */
  private addSpeedo() {
    const stops: [string, number, number][] = [
      ["Railway Station", 31.5756, 74.3357], ["Lakshmi Chowk", 31.5692, 74.3262], ["GPO Chowk", 31.5654, 74.3142], ["Charing Cross", 31.5598, 74.3243],
      ["Gaddafi Stadium", 31.515, 74.3315], ["Liberty Market", 31.511, 74.3445], ["Qartaba Chowk", 31.548, 74.3153], ["Chauburji", 31.5539, 74.3052], ["Data Darbar", 31.5785, 74.3055],
    ];
    const pts = stops.map((s) => toWorld(s[1], s[2]));
    let path: Pt[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const leg = route(a[0], a[1], b[0], b[1]);
      path = path.concat(path.length ? leg.slice(1) : leg);
    }
    if (path.length < 10) return;
    let h = 0;
    const y = path.map(([x, z]) => (h = surfaceY(x, z, h)));
    this.addLine({ id: "speedo", name: "Speedo Feeder Bus SL-1", short: "Speedo SL-1", css: "#22c55e", color: 0x15803d, fare: 20, vmax: 13, accel: 1.8, offset: 2.4, loop: true, cars: 1, carLen: 11, dwell: 8 }, path, y, stops.map((s, i) => [s[0], pts[i][0], pts[i][1]]), 4);
  }

  private addRailway() {
    const st: [string, number, number][] = [
      ["Shahdara Bagh Junction", 31.62675, 74.2906], ["Badami Bagh", 31.59603, 74.31719], ["Lahore Junction", 31.5774, 74.33648],
      ["Lahore Cantonment", 31.53055, 74.36112], ["Walton", 31.4874, 74.35427], ["Kot Lakhpat", 31.45961, 74.33855],
    ];
    const pts = st.map((s) => toWorld(s[1], s[2]));
    const path = railPath(pts);
    if (path.length < 10) return;
    this.addLine({ id: "rail", name: "Pakistan Railways Local", short: "Pakistan Railways", css: "#14b8a6", color: 0x14532d, fare: 60, vmax: 22, accel: 0.9, offset: 0, loop: false, cars: 4, carLen: 15, dwell: 12 }, path, path.map(() => 0), st.map((s, i) => [s[0], pts[i][0], pts[i][1]]), 2);
  }

  private at(l: Line, s: number) {
    s = l.loop ? ((s % l.total) + l.total) % l.total : Math.max(0, Math.min(l.total, s));
    let lo = 1, hi = l.acc.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (l.acc[m] < s) lo = m + 1; else hi = m;
    }
    const a = l.path[lo - 1], b = l.path[lo], len = l.acc[lo] - l.acc[lo - 1] || 1, t = (s - l.acc[lo - 1]) / len;
    return {
      x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, y: l.y[lo - 1] + (l.y[lo] - l.y[lo - 1]) * t,
      ux: (b[0] - a[0]) / len, uz: (b[1] - a[1]) / len, slope: (l.y[lo] - l.y[lo - 1]) / len,
    };
  }

  private addLine(info: Omit<Line, "path" | "y" | "acc" | "total" | "stations" | "vehicles">, path: Pt[], y: number[], stops: [string, number, number][], perDir: number) {
    const acc = [0];
    for (let i = 1; i < path.length; i++) acc.push(acc[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
    const l: Line = { ...info, path, y, acc, total: acc[acc.length - 1], stations: [], vehicles: [] };
    // project every station onto the alignment
    let last = 0;
    for (const [name, x, z] of stops) {
      let best = 0, bd = Infinity;
      for (let i = 1; i < path.length; i++) {
        if (l.loop && acc[i] < last - 1) continue;
        const q = segDist(x, z, path[i - 1][0], path[i - 1][1], path[i][0], path[i][1]);
        if (q.d < bd) { bd = q.d; best = acc[i - 1] + (acc[i] - acc[i - 1]) * q.t; }
      }
      last = best;
      const half = (l.cars * (l.carLen + 0.6)) / 2 + 1;
      const s = l.loop ? best : Math.max(half, Math.min(l.total - half, best));
      const p = this.at(l, s);
      l.stations.push({ name, s, x: p.x, z: p.z, y: p.y, ux: p.ux, uz: p.uz, elevated: p.y > 4, entrance: { x: p.x, z: p.z }, group: new THREE.Group(), people: [] });
    }
    l.stations.sort((a, b) => a.s - b.s);
    this.lines.push(l);
    if (l.id !== "rail") this.buildTrack(l);
    for (const st of l.stations) this.buildStation(l, st);
    const n = l.loop ? Math.max(4, Math.round(l.total / 2200)) : perDir * 2;
    for (let i = 0; i < n; i++) {
      const dir = (l.loop || i < n / 2 ? 1 : -1) as 1 | -1;
      const frac = l.loop ? i / n : ((i % (n / 2)) + (dir > 0 ? 0.15 : 0.65)) / (n / 2);
      const s = frac * l.total;
      let next = dir > 0 ? l.stations.findIndex((q) => q.s > s) : l.stations.length - 1 - [...l.stations].reverse().findIndex((q) => q.s < s);
      if (next < 0 || next >= l.stations.length) next = l.loop ? 0 : dir > 0 ? l.stations.length - 1 : 0;
      const svc: Service = { s, dir, v: l.vmax * 0.6, next, wait: 0, at: -1, cars: [], doors: [] };
      for (let k = 0; k < l.cars; k++) this.buildCar(l, svc, k);
      l.vehicles.push(svc);
    }
  }

  /** viaducts, pillars and bus corridor */
  private buildTrack(l: Line) {
    if (l.id === "speedo") return;
    const tiles = new Map<string, Batch>();
    const tile = (x: number, z: number) => {
      const k = `${Math.floor(x / 800)},${Math.floor(z / 800)}`;
      let t = tiles.get(k);
      if (!t) tiles.set(k, (t = new Batch()));
      return t;
    };
    const conc = col(0xc9c2b4), stripe = col(l.color);
    const wall = (x: number, z: number, h: number) => this.world.walls.insert({ ax: x - 0.8, az: z, bx: x + 0.8, bz: z, h }, x - 0.8, z, x + 0.8, z);
    for (let i = 1; i < l.path.length; i++) {
      const [ax, az] = l.path[i - 1], [bx, bz] = l.path[i];
      const L = l.acc[i] - l.acc[i - 1];
      if (L < 0.2) continue;
      const ry = Math.atan2(bx - ax, bz - az), y0 = l.y[i - 1], y1 = l.y[i], ym = (y0 + y1) / 2, pitch = -Math.atan((y1 - y0) / L);
      const x = (ax + bx) / 2, z = (az + bz) / 2, m = tile(x, z);
      const side = (k: number, key: string, yy: number, w: number, h: number, c: THREE.Color) =>
        m.add(key, UNIT.box, mx(x + Math.cos(ry) * k, yy, z - Math.sin(ry) * k, ry, w, h, L + 0.15, pitch), c);
      const width = l.id === "orange" ? 7.4 : 8;
      if (ym > 0.4) {
        side(0, "concrete", ym - 0.75, width, 1.1, conc);
        for (const k of [-width / 2, width / 2]) {
          side(k, "plain", ym + 0.05, 0.22, 0.7, conc);
          side(k * 1.015, "plain", ym - 0.25, 0.1, 0.22, stripe);
        }
      } else if (l.id === "metro") {
        // at-grade corridor: red surface and low separators, open at junctions
        side(0, "plain", 0.055, 7.4, 0.02, col(0x8a3b34));
        for (const k of [-4, 4]) if (!onRoad(x + Math.cos(ry) * k, z - Math.sin(ry) * k, 0.2)) side(k, "plain", 0.35, 0.18, 0.7, col(0x2f6b45));
      }
      if (l.id === "orange") {
        for (const o of [-2.95, -1.45, 1.45, 2.95]) side(o, "metal", ym - 0.14, 0.09, 0.12, col(0x9aa0a4));
        side(0, "metal", ym - 0.1, 0.12, 0.14, col(0x55504a));
      } else if (ym > 0.4) for (const o of [-0.12, 0.12]) side(o, "plain", ym - 0.19, 0.08, 0.02, col(0xf0b800));
      // pillars every 28 m, never on a carriageway
      for (let k = Math.ceil(l.acc[i - 1] / 28); k * 28 < l.acc[i]; k++) {
        const t = (k * 28 - l.acc[i - 1]) / L;
        const px = ax + (bx - ax) * t, pz = az + (bz - az) * t, h = y0 + (y1 - y0) * t;
        if (h < 2.5) continue;
        const nx = (bz - az) / L, nz = -(bx - ax) / L;
        const free = (o: number) => !onRoad(px + nx * o, pz + nz * o, 1, h - 3);
        const column = (o: number) => {
          const cx = px + nx * o, cz = pz + nz * o;
          m.add("concrete", UNIT.cyl, mx(cx, (h - 1.3) / 2, cz, 0, 0.9, h - 1.3, 0.9), conc);
          m.add("plain", UNIT.cyl, mx(cx, 0.7, cz, 0, 0.93, 1.4, 0.93), stripe);
          wall(cx, cz, h - 2);
        };
        const single = [0, -3, 3, -6, 6, -9, 9, -12, 12, -16, 16].find(free);
        const span = (from: number, to: number) => m.add("concrete", UNIT.box, mx(px + (nx * (from + to)) / 2, h - 1.75, pz + (nz * (from + to)) / 2, ry, Math.abs(to - from) + 2.4, 1, 1.8), conc);
        if (single !== undefined && Math.abs(single) <= 9) {
          column(single);
          span(0, single);
        } else {
          // portal frame straddling the road
          const left = [8, 11, 14, 18, 22].find((o) => free(o)), right = [-8, -11, -14, -18, -22].find((o) => free(o));
          if (left !== undefined && right !== undefined) { column(left); column(right); span(left, right); }
          else if (single !== undefined) { column(single); span(0, single); }
        }
      }
    }
    for (const [k, t] of tiles) {
      const g = t.build(this.world.mats, true, true);
      const [i, j] = k.split(",").map(Number);
      g.userData = { x: i * 800 + 400, z: j * 800 + 400 };
      this.tiles.push(g);
      this.group.add(g);
    }
  }

  private sign(lines: string[], bg: string, w: number, h: number, fg = "#fff") {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: textSign(lines, bg, fg, 512, Math.round((512 * h) / w)), toneMapped: false }));
    m.material.color.setScalar(0.85);
    return m;
  }

  private buildStation(l: Line, st: Station) {
    const b = new Batch();
    const { x, z, y, ux, uz } = st;
    const nx = uz, nz = -ux, ry = Math.atan2(ux, uz);
    const P = (a: number, n: number) => ({ x: x + ux * a + nx * n, z: z + uz * a + nz * n });
    const box = (key: string, a: number, yy: number, n: number, w: number, h: number, d: number, c: THREE.Color) => {
      const p = P(a, n);
      b.add(key, UNIT.box, mx(p.x, yy, p.z, ry, w, h, d), c);
    };
    const wall = (a0: number, n0: number, a1: number, n1: number, h: number, y0 = 0) => {
      const p = P(a0, n0), q = P(a1, n1);
      this.world.walls.insert({ ax: p.x, az: p.z, bx: q.x, bz: q.z, h, y0 }, p.x, p.z, q.x, q.z);
    };
    const len = l.cars * (l.carLen + 0.6) + 5, color = col(l.color), conc = col(0xd6d0c2), steel = col(0x8b9094);
    const sides = l.loop || l.id === "rail" ? [1] : [1, -1];
    const inner = l.offset + 1.45, outer = inner + 3.2;
    for (const k of sides) {
      const mid = k * (inner + 1.6);
      // platform (only where it does not take away road space at street level)
      const onStreet = !st.elevated && [-len / 2.4, 0, len / 2.4].some((a) => { const p = P(a, mid); return onRoad(p.x, p.z, -0.5, 2); });
      if (!onStreet) {
        box(st.elevated ? "concrete" : "footpath", 0, y + FLOOR - (st.elevated ? 0.22 : 0.17), mid, 3.2, st.elevated ? 0.44 : 0.34, len, conc);
        box("plain", 0, y + FLOOR + 0.006, k * (inner + 0.18), 0.22, 0.01, len, col(0xf2c200));
      }
      const roofY = y + 4.6;
      for (let a = -len / 2 + 1; a <= len / 2 - 1; a += 8) {
        const p = P(a, k * (outer - 0.3));
        if (!st.elevated && onRoad(p.x, p.z, 0.3, 2)) continue;
        box("metal", a, y + 2.4, k * (outer - 0.3), 0.18, 4.4, 0.18, steel);
        box("metal", a, roofY - 0.15, mid, 3.4, 0.12, 0.16, steel);
        box("lamp", a + 3, roofY - 0.22, mid, 0.3, 0.07, 1.4, col(0xffffff));
        box("plain", a + 3, y + FLOOR + 0.45, k * (outer - 0.7), 0.5, 0.09, 2, col(0x1f4f6f));
      }
      if (!onStreet) {
        box("plain", 0, roofY, k * (inner + 1.8), 3.9, 0.16, len, col(0xe9e6de));
        box("plain", 0, roofY + 0.12, k * (outer + 0.15), 0.2, 0.34, len, color);
        const board = l.id === "rail" ? "#f4c430" : l.css;
        for (const a of [-len / 4, len / 4]) {
          const s = this.sign([st.name, l.short.toUpperCase()], board, 6, 1.3, l.id === "rail" ? "#111" : "#fff");
          const p = P(a, k * (outer - 0.45));
          s.position.set(p.x, y + 3, p.z);
          s.rotation.y = Math.atan2(-nx * k, -nz * k);
          st.group.add(s);
        }
      }
      if (st.elevated) {
        box("glass", 0, y + FLOOR + 0.65, k * outer, 0.08, 1.2, len, col(0x9fc4d4));
        box("metal", 0, y + FLOOR + 1.3, k * outer, 0.1, 0.1, len, steel);
        for (const e of [-len / 2, len / 2]) box("metal", e, y + FLOOR + 0.6, mid, 3.2, 1.2, 0.1, steel);
      }
      // waiting passengers
      if (!onStreet) for (let i = 0; i < 6; i++) {
        const mesh = pick(rnd, this.proto).clone();
        const a = (rnd() - 0.5) * (len - 4), n = inner + 0.9 + rnd() * 1.7;
        const p = P(a, k * n);
        mesh.position.set(p.x, y + FLOOR, p.z);
        mesh.rotation.y = Math.atan2(-nx * k, -nz * k);
        st.group.add(mesh);
        st.people.push({ mesh, side: k, a, n, ta: a, tn: n, away: 0 });
      }
    }

    if (st.elevated) {
      // concourse level and supports beside the road
      box("concrete", 0, y - 3.6, 0, outer * 2 + 1, 0.5, len * 0.82, conc);
      for (const k of [-1, 1]) {
        box("glass", 0, y - 2.2, k * (outer + 0.4), 0.1, 2.3, len * 0.82, col(0x7fa8bd));
        box("plain", 0, y - 0.95, k * (outer + 0.5), 0.2, 0.5, len * 0.82 + 0.4, color);
        for (let a = -len * 0.4; a <= len * 0.4; a += 5) box("metal", a, y - 2.2, k * (outer + 0.45), 0.14, 2.3, 0.14, steel);
        const s = this.sign([st.name, "اورنج لائن"], l.css, 11, 1.5);
        if (l.id !== "orange") (s.material as THREE.MeshBasicMaterial).map = textSign([st.name, "METROBUS"], l.css, "#fff", 512, 70);
        const p = P(0, k * (outer + 0.62));
        s.position.set(p.x, y - 3.6, p.z);
        s.rotation.y = Math.atan2(nx * k, nz * k);
        st.group.add(s);
      }
      for (const a of [-len * 0.36, -len * 0.12, len * 0.12, len * 0.36]) for (const k of [-1, 1]) {
        const o = [3, 6.5, 9.5, 12.5].find((o) => { const p = P(a, k * o); return !onRoad(p.x, p.z, 1, y - 5); });
        if (o === undefined) continue;
        const p = P(a, k * o);
        b.add("concrete", UNIT.cyl, mx(p.x, (y - 3.8) / 2, p.z, 0, 0.7, y - 3.8, 0.7), conc);
        box("concrete", a, y - 4.2, (k * o) / 2, o + 1.4, 0.7, 1.4, conc);
        wall(a - 0.6, k * o, a + 0.6, k * o, y - 5);
      }
    }

    /* ----- street entrance ----- */
    let best: { a: number; n: number } | null = null;
    const needRoad = st.elevated ? 2.4 : 1, stand = st.elevated ? 3.4 : 0;
    search: for (const n of st.elevated ? [10, 13, 16, 19, 23, 27] : [outer + 1.6, outer + 4, outer + 7, outer + 11, outer + 15]) {
      for (const a of [0, 12, -12, 22, -22]) for (const k of sides) {
        const p = P(a, k * n), front = P(a, k * (n - stand));
        if (!onRoad(p.x, p.z, needRoad, 2) && !onRoad(front.x, front.z, 0.3, 2)) { best = { a, n: k * n }; break search; }
      }
    }
    const e = best ?? { a: 0, n: 12 };
    const k = Math.sign(e.n) || 1;
    if (st.elevated) {
      const top = y + FLOOR;
      for (const da of [-1.5, 1.5]) for (const dn of [-1.5, 1.5]) box("concrete", e.a + da, (top + 2.6) / 2, e.n + dn, 0.35, top + 2.6, 0.35, conc);
      box("plain", e.a, (top + 3) / 2 + 1.3, e.n, 2.9, top - 0.4, 2.9, col(0x9fbccb));
      for (let yy = 5.5; yy < top; yy += 2.6) box("lamp", e.a, yy, e.n, 2.96, 0.5, 2.96, col(0xbfd8e8));
      box("plain", e.a, top + 2.8, e.n, 3.8, 0.25, 3.8, color);
      box("plain", e.a, 3.05, e.n - k * 1.4, 3.4, 0.16, 3.2, color);
      box("glass", e.a, 1.35, e.n - k * 1.46, 1.8, 2.7, 0.1, col(0x6f9db5));
      box("metal", e.a, 1.35, e.n - k * 1.52, 0.08, 2.7, 0.04, steel);
      for (let i = 0; i < 6; i++) box("concrete", e.a, 0.08 + i * 0.001, e.n - k * (1.7 + i * 0.35), 2.2, 0.16, 0.3, conc);
      // skywalk from the stair tower to the platform
      const gap = Math.abs(e.n) - outer;
      if (gap > 0.5) box("concrete", e.a, top - 0.22, k * (outer + gap / 2), gap, 0.3, 2.4, conc);
      const s = this.sign([l.short + " داخلہ", st.name], l.css, 3.3, 1.1);
      const f = P(e.a, e.n - k * 1.62);
      s.position.set(f.x, 3.75, f.z);
      s.rotation.y = Math.atan2(-nx * k, -nz * k);
      st.group.add(s);
      for (const d of [-1.55, 1.55]) {
        wall(e.a - 1.55, e.n + d, e.a + 1.55, e.n + d, 6);
        wall(e.a + d, e.n - 1.55, e.a + d, e.n + 1.55, 6);
      }
      // lit doorway and canopy
      box("lamp", e.a, 2.95, e.n - k * 2.2, 2.6, 0.08, 0.35, col(0xffffff));
      for (const da of [-1.45, 1.45]) box("lamp", e.a + da, 4.2, e.n - k * 1.72, 0.16, 2.2, 0.08, col(0xffffff));
      const front = P(e.a, e.n - k * 3.4);
      st.entrance = { x: front.x, z: front.z };
      const glow = P(e.a, e.n - k * 6);
      this.lamps.push(new THREE.Vector3(glow.x, 7, glow.z));
      for (const side of sides) for (const a of [-len / 4, len / 4]) {
        const q = P(a, side * (inner + 1.6));
        this.lamps.push(new THREE.Vector3(q.x, y + 3.8, q.z));
      }
    } else {
      const p = P(e.a, e.n);
      st.entrance = { x: p.x, z: p.z };
      box("metal", e.a, 1.5, e.n, 0.12, 3, 0.12, steel);
      const s = this.sign([st.name, l.short], l.css, 2.6, 0.9);
      s.position.set(p.x, 3.1, p.z);
      s.rotation.y = ry + Math.PI / 2;
      const back = s.clone(); back.rotation.y += Math.PI;
      st.group.add(s, back);
    }
    st.group.add(b.build(this.world.mats, true, true));
    this.group.add(st.group);
  }

  private buildCar(l: Line, svc: Service, index: number) {
    const b = new Batch(), glass = new Batch(), door = new Batch();
    const L = l.carLen, bus = l.id === "metro" || l.id === "speedo", w = bus ? 2.6 : 2.8, hw = w / 2;
    const body = col(l.color), white = col(0xf1f1ee), dark = col(0x20262c), steel = col(0xb8bfc4);
    const box = (bt: Batch, key: string, x: number, y: number, z: number, sx: number, sy: number, sz: number, c: THREE.Color) => bt.add(key, UNIT.box, mx(x, y, z, 0, sx, sy, sz), c);
    box(b, "plain", 0, FLOOR - 0.12, 0, w, 0.22, L, col(0x565b60));
    box(b, "plain", 0, 3.0, 0, w, 0.18, L, white);
    box(b, "plain", 0, 3.18, 0, w * 0.6, 0.2, L * 0.6, steel);
    const doorW = 1.7, doorsAt = L > 10 ? [-L / 4, L / 4] : [0];
    const spans: [number, number][] = [];
    let start = -L / 2;
    for (const d of doorsAt) { spans.push([start, d - doorW / 2]); start = d + doorW / 2; }
    spans.push([start, L / 2]);
    for (const k of [-1, 1]) {
      for (const [a, c] of spans) {
        const m = (a + c) / 2, n = c - a;
        box(b, "plain", k * hw, 0.85, m, 0.09, 1.0, n, body);
        box(b, "plain", k * (hw + 0.012), 1.18, m, 0.09, 0.14, n, white);
        box(glass, "plain", k * hw, 1.98, m, 0.04, 1.26, n, white);
        for (let z = a; z <= c + 0.01; z += n / Math.max(1, Math.round(n / 1.8))) box(b, "plain", k * hw, 1.98, z, 0.1, 1.28, 0.1, dark);
      }
      box(b, "plain", k * hw, 2.76, 0, 0.09, 0.34, L, body);
      // bench seats and passengers
      for (const [a, c] of spans) {
        const m = (a + c) / 2, n = c - a - 0.5;
        if (n < 0.8) continue;
        box(b, "plain", k * (hw - 0.3), FLOOR + 0.42, m, 0.45, 0.1, n, col(0x1f5f8b));
        for (let z = m - n / 2 + 0.4; z < m + n / 2; z += 0.9) if (rnd() < 0.4) person(b, rnd, k * (hw - 0.32), FLOOR, z, k > 0 ? -Math.PI / 2 : Math.PI / 2, true);
      }
      for (const d of doorsAt) for (const half of [-1, 1]) {
        // the platform side (+x, left of travel) has sliding doors
        const target = k > 0 ? door : b;
        const z = d + (half * doorW) / 4;
        box(target, "plain", k * (hw + 0.02), 0.85, z, 0.05, 1.0, doorW / 2 - 0.03, steel);
        box(target, "plain", k * (hw + 0.02), 2.38, z, 0.05, 0.14, doorW / 2 - 0.03, steel);
        box(target, "plain", k * (hw + 0.02), 1.82, z + (half * doorW) / 4 - half * 0.08, 0.05, 1.0, 0.12, steel);
      }
    }
    for (const d of doorsAt) for (const x of [-0.5, 0.5]) b.add("metal", UNIT.cyl8, mx(x, 1.65, d, 0, 0.03, 2.6, 0.03), col(0xf2c200));
    for (const e of [-1, 1]) {
      box(b, "plain", 0, 0.85, (e * L) / 2, w, 1.0, 0.1, body);
      box(b, "plain", 0, 2.7, (e * L) / 2, w, 0.5, 0.1, body);
      box(glass, "plain", 0, 1.9, (e * L) / 2, w - 0.24, 1.15, 0.04, white);
      for (const x of [-hw + 0.08, hw - 0.08]) box(b, "plain", x, 1.9, (e * L) / 2, 0.14, 1.15, 0.12, body);
      for (const x of [-0.85, 0.85]) box(b, "neon", x, 0.75, e * (L / 2 + 0.07), 0.28, 0.18, 0.04, col(e > 0 ? 0xfff2c0 : 0xff2a1a));
      box(b, "neon", 0, 2.72, e * (L / 2 + 0.07), 1.3, 0.2, 0.03, col(0xffa21a));
    }
    // running gear
    if (bus) for (const z of [-L / 2 + 1.6, L / 2 - 1.6]) for (const k of [-1, 1]) b.add("plain", UNIT.cyl, mx(k * (hw - 0.18), 0.42, z, 0, 0.48, 0.34, 0.48, 0, Math.PI / 2), dark);
    else for (const z of [-L / 2 + 2.2, L / 2 - 2.2]) box(b, "metal", 0, 0.02, z, w - 0.7, 0.45, 2.6, col(0x33363a));
    const car = new THREE.Group();
    car.add(b.build(this.world.mats, false));
    const gm = glass.build(this.world.mats, false);
    gm.children.forEach((m) => { (m as THREE.Mesh).material = this.glass; (m as THREE.Mesh).castShadow = false; });
    car.add(gm);
    const dg = door.build(this.world.mats, false);
    car.add(dg);
    // doors split into the two sliding halves
    const leaves = doorsAt.flatMap((d) => [-1, 1].map((half) => ({ d, half })));
    const slide = new THREE.Group();
    car.remove(dg);
    for (const lf of leaves) {
      const g = new THREE.Group();
      dg.children.forEach((m) => {
        const src = (m as THREE.Mesh).geometry;
        const pos = src.attributes.position, keep: number[] = [];
        for (let i = 0; i < pos.count; i += 3) {
          const zc = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
          if (Math.abs(zc - (lf.d + (lf.half * doorW) / 4)) <= doorW / 4) keep.push(i, i + 1, i + 2);
        }
        const geo = new THREE.BufferGeometry();
        for (const [name, attr] of Object.entries(src.attributes)) {
          const a = attr as THREE.BufferAttribute;
          const arr = new Float32Array(keep.length * a.itemSize);
          keep.forEach((v, j) => { for (let c = 0; c < a.itemSize; c++) arr[j * a.itemSize + c] = a.getComponent(v, c); });
          geo.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
        }
        g.add(new THREE.Mesh(geo, (m as THREE.Mesh).material));
      });
      g.userData = { half: lf.half };
      slide.add(g);
    }
    car.add(slide);
    car.userData = { index };
    svc.cars.push(car);
    svc.doors.push(...slide.children);
    this.group.add(car);
  }

  /* ---------- simulation ---------- */
  private placeService(l: Line, v: Service, fx: number, fz: number) {
    const head = this.at(l, v.s);
    const visible = (head.x - fx) ** 2 + (head.z - fz) ** 2 < 700 * 700;
    v.cars.forEach((car, k) => {
      car.visible = visible;
      if (!visible) return;
      const s = v.s + v.dir * ((l.cars - 1) / 2 - k) * (l.carLen + 0.6);
      const p = this.at(l, s);
      const tx = p.ux * v.dir, tz = p.uz * v.dir;
      car.position.set(p.x + tz * l.offset, p.y, p.z - tx * l.offset);
      car.rotation.set(-Math.atan(p.slope * v.dir), Math.atan2(tx, tz), 0, "YXZ");
    });
  }

  private step(l: Line, v: Service, dt: number) {
    if (v.wait > 0) {
      v.wait -= dt;
      v.v = 0;
      if (v.wait <= 0) {
        v.at = -1;
        let n = v.next + v.dir;
        if (l.loop) n = (n + l.stations.length) % l.stations.length;
        else if (n < 0 || n >= l.stations.length) { v.dir = -v.dir as 1 | -1; n = v.next + v.dir; }
        v.next = n;
      }
      return;
    }
    const st = l.stations[v.next];
    let dist = (st.s - v.s) * v.dir;
    if (l.loop) dist = ((dist % l.total) + l.total) % l.total;
    if (dist < 0.6 || (l.loop && dist > l.total - 3)) {
      v.s = st.s;
      v.wait = l.dwell;
      v.at = v.next;
      v.v = 0;
      return;
    }
    v.v = Math.min(l.vmax, v.v + l.accel * dt, Math.sqrt(2 * l.accel * dist) + 0.4);
    v.s += Math.min(dist, v.v * dt) * v.dir;
    if (l.loop) v.s = ((v.s % l.total) + l.total) % l.total;
  }

  private passengers(l: Line, st: Station, dt: number, t: number) {
    const nx = st.uz, nz = -st.ux;
    for (const p of st.people) {
      const train = l.vehicles.find((v) => v.wait > 1.5 && v.at >= 0 && l.stations[v.at] === st && (l.loop || l.id === "rail" || v.dir === p.side));
      if (p.away > 0) {
        if ((p.away -= dt) <= 0) {
          // step off and find a place on the platform
          p.mesh.visible = true;
          p.n = l.offset + 1.6;
          p.ta = p.a + (rnd() - 0.5) * 16;
          const half = (l.cars * (l.carLen + 0.6)) / 2;
          p.ta = Math.max(-half, Math.min(half, p.ta));
          p.tn = l.offset + 2.4 + rnd() * 1.6;
        }
        continue;
      }
      if (train && train.wait > 4 && p.tn > l.offset + 1.6) { p.ta = Math.round(p.a / 4) * 4; p.tn = l.offset + 1.5; }
      const da = p.ta - p.a, dn = p.tn - p.n, d = Math.hypot(da, dn);
      if (d > 0.1) {
        const k = Math.min(1, (1.5 * dt) / d);
        p.a += da * k; p.n += dn * k;
        const wx = st.ux * da + nx * p.side * dn, wz = st.uz * da + nz * p.side * dn;
        p.mesh.rotation.y = Math.atan2(wx, wz);
      } else {
        p.mesh.rotation.y = Math.atan2(-nx * p.side, -nz * p.side);
        if (train && p.tn <= l.offset + 1.6) { p.away = 5 + rnd() * 9; p.mesh.visible = false; }
      }
      p.mesh.position.set(st.x + st.ux * p.a + nx * p.side * p.n, st.y + FLOOR + (d > 0.1 ? Math.abs(Math.sin(t * 9 + p.a)) * 0.05 : 0), st.z + st.uz * p.a + nz * p.side * p.n);
    }
  }

  update(dt: number, player: Pos, time: number) {
    for (const t of this.tiles) t.visible = Math.hypot(t.userData.x - player.x, t.userData.z - player.z) < 1800;
    for (const l of this.lines) {
      for (const v of l.vehicles) {
        this.step(l, v, dt);
        this.placeService(l, v, player.x, player.z);
        const open = v.wait > 1.2 && v.wait < l.dwell - 0.8;
        for (const d of v.doors) {
          const want = open ? d.userData.half * 0.8 : 0;
          d.position.z += (want - d.position.z) * Math.min(1, dt * 6);
        }
      }
      for (const st of l.stations) {
        const dist = Math.hypot(st.x - player.x, st.z - player.z);
        st.group.visible = dist < 800;
        if (dist < 220) this.passengers(l, st, dt, time);
      }
    }
    this.movePlayer(dt, player);
  }

  /* ---------- the player ---------- */
  /** station lights close to the player, for the night-time point lights */
  lampsNear(p: Pos, n: number) {
    return this.lamps.filter((l) => Math.abs(l.x - p.x) < 40 && Math.abs(l.z - p.z) < 40 && Math.abs(l.y - p.y) < 8)
      .sort((a, b) => a.distanceToSquared(p as unknown as THREE.Vector3) - b.distanceToSquared(p as unknown as THREE.Vector3)).slice(0, n);
  }

  /** floor height while on a platform, otherwise null */
  floor() {
    return this.ride?.kind === "platform" ? this.ride.line.stations[this.ride.i].y + FLOOR : null;
  }
  get riding() { return this.ride?.kind === "ride"; }
  get busy() { return this.ride?.kind === "ride" || this.ride?.kind === "lift"; }
  cancel() { this.ride = null; this.lastNext = ""; }

  private platformPoint(l: Line, i: number, side: number, a = 0) {
    const st = l.stations[i], n = l.offset + 2.9;
    return new THREE.Vector3(st.x + st.ux * a + st.uz * side * n, st.y + FLOOR, st.z + st.uz * a - st.ux * side * n);
  }

  private movePlayer(dt: number, p: Pos) {
    const r = this.ride;
    if (!r) return;
    if (r.kind === "ride") {
      const { line: l, svc: v } = r;
      const s = v.s + v.dir * ((l.cars - 1) / 2 - Math.floor((l.cars - 1) / 2)) * (l.carLen + 0.6);
      const q = this.at(l, s), tx = q.ux * v.dir, tz = q.uz * v.dir;
      p.x = q.x + tz * l.offset; p.z = q.z - tx * l.offset; p.y = q.y + FLOOR; p.h = Math.atan2(tx, tz);
      const st = l.stations[v.next];
      const key = `${v.next}:${v.wait > 0}`;
      if (key !== this.lastNext) {
        this.lastNext = key;
        this.host.chime();
        this.host.toast(v.wait > 0 ? `Now at ${st.name}. Press F to get off.` : `Next station: ${st.name}`);
      }
    } else if (r.kind === "lift") {
      const st = r.line.stations[r.i];
      r.t += dt / 1.8;
      const k = Math.min(1, r.t);
      const top = this.platformPoint(r.line, r.i, r.side);
      const street = new THREE.Vector3(st.entrance.x, 0, st.entrance.z);
      const to = r.up ? top : street;
      // walk in, ride the escalator, walk out
      const mid = r.from.clone().lerp(to, 0.5);
      const a = k < 0.5 ? r.from : mid, c = k < 0.5 ? mid : to;
      const u = (k % 0.5) * 2;
      const pos = k >= 1 ? to : a.clone().lerp(c, u);
      p.x = pos.x; p.y = pos.y; p.z = pos.z;
      p.h = Math.atan2(to.x - r.from.x, to.z - r.from.z);
      if (k >= 1) this.ride = r.up ? { kind: "platform", line: r.line, i: r.i, side: r.side } : null;
    } else {
      // keep the player on the platform
      const st = r.line.stations[r.i], half = (r.line.cars * (r.line.carLen + 0.6)) / 2 + 2;
      const dx = p.x - st.x, dz = p.z - st.z;
      const a = THREE.MathUtils.clamp(dx * st.ux + dz * st.uz, -half, half);
      const n = THREE.MathUtils.clamp((dx * st.uz - dz * st.ux) * r.side, r.line.offset + 1.75, r.line.offset + 4.35);
      p.x = st.x + st.ux * a + st.uz * r.side * n;
      p.z = st.z + st.uz * a - st.ux * r.side * n;
    }
  }

  /** nearest station the player could use from street level */
  private nearby(p: Pos) {
    let best: { line: Line; i: number; d: number } | null = null;
    for (const line of this.lines) line.stations.forEach((st, i) => {
      let d = Math.hypot(st.entrance.x - p.x, st.entrance.z - p.z);
      if (!st.elevated) d = Math.min(d, Math.hypot(st.x - p.x, st.z - p.z) - 5);
      if (d < (st.elevated ? 4.5 : 6) && p.y < st.y + 2 && (!best || d < best.d)) best = { line, i, d };
    });
    return best as { line: Line; i: number; d: number } | null;
  }

  private dwelling(l: Line, i: number, side: number | null) {
    return l.vehicles.find((v) => v.at === i && v.wait > 1 && (side === null || l.loop || l.id === "rail" || v.dir === side));
  }

  private destination(l: Line, dir: number) {
    return l.loop ? "City loop" : l.stations[dir > 0 ? l.stations.length - 1 : 0].name;
  }

  private eta(l: Line, i: number, side: number | null) {
    let best = Infinity;
    for (const v of l.vehicles) {
      const dir = v.dir;
      if (side !== null && !l.loop && l.id !== "rail" && dir !== side) continue;
      let d = (l.stations[i].s - v.s) * dir;
      if (l.loop) d = (d + l.total) % l.total;
      if (d < 0) continue;
      const stops = l.stations.filter((q) => { const u = (q.s - v.s) * dir; return u > 0 && u < d; }).length;
      best = Math.min(best, d / (l.vmax * 0.8) + stops * (l.dwell + 6));
    }
    return best;
  }

  private fmt(s: number) {
    return s === Infinity ? "after turnaround" : s < 60 ? `in ${Math.max(1, Math.round(s))} s` : `in ${Math.round(s / 60)} min`;
  }

  private pay(l: Line) {
    if (this.host.money() < l.fare) { this.host.toast(`Fare is Rs ${l.fare}. You can't afford it.`); return false; }
    this.host.pay(l.fare);
    this.host.chime();
    return true;
  }

  private board(l: Line, v: Service) {
    this.ride = { kind: "ride", line: l, svc: v };
    this.lastNext = `${v.next}:true`;
    this.host.banner(l.short.toUpperCase(), `Towards ${this.destination(l, v.dir)} · N skips to the next stop · F gets off at a station`);
  }

  /** handles a key press; returns true if transit used it */
  key(code: string, p: Pos): boolean {
    const r = this.ride;
    if (r?.kind === "lift") return code === "KeyF" || code === "KeyE" || code === "Space";
    if (r?.kind === "ride") {
      const { line: l, svc: v } = r;
      if (code === "KeyF" || code === "KeyE") {
        if (v.wait <= 0 || v.at < 0) { this.host.toast("Doors open at the next station"); return true; }
        const st = l.stations[v.at];
        if (st.elevated) {
          const side = l.loop || l.id === "rail" ? 1 : v.dir;
          const q = this.platformPoint(l, v.at, side);
          this.ride = { kind: "platform", line: l, i: v.at, side };
          p.x = q.x; p.y = q.y; p.z = q.z;
        } else {
          this.ride = null;
          p.x = st.entrance.x; p.z = st.entrance.z; p.y = 0;
        }
        this.host.banner(st.name.toUpperCase(), `You got off the ${l.short}`);
        return true;
      }
      if (code === "KeyN") {
        if (v.wait > 0) v.wait = 0.01;
        else {
          v.s = l.stations[v.next].s - v.dir * 30;
          if (l.loop) v.s = (v.s + l.total) % l.total;
          v.v = 9;
        }
        return true;
      }
      return code === "Space" || code === "KeyQ" || code === "KeyV" || code === "KeyB" || code === "KeyG";
    }
    if (r?.kind === "platform") {
      const l = r.line, st = l.stations[r.i];
      if (code === "KeyF") {
        const v = this.dwelling(l, r.i, r.side);
        if (v) this.board(l, v);
        else this.host.toast(`Next train ${this.fmt(this.eta(l, r.i, r.side))}`);
        return true;
      }
      if (code === "KeyE") {
        this.ride = { kind: "lift", line: l, i: r.i, side: r.side, t: 0, up: false, from: new THREE.Vector3(p.x, p.y, p.z) };
        return true;
      }
      if (code === "KeyQ" && !l.loop && l.id !== "rail") {
        r.side = -r.side;
        const q = this.platformPoint(l, r.i, r.side);
        p.x = q.x; p.y = st.y + FLOOR; p.z = q.z;
        this.host.toast(`Platform towards ${this.destination(l, r.side)}`);
        return true;
      }
      return code === "KeyV" || code === "KeyB";
    }
    if (code !== "KeyE" && code !== "KeyF") return false;
    const near = this.nearby(p);
    if (!near) return false;
    const { line: l, i } = near, st = l.stations[i];
    if (st.elevated) {
      if (code !== "KeyE") return false;
      if (this.host.wanted() > 1) { this.host.toast("Station police are looking for you!"); return true; }
      if (!this.pay(l)) return true;
      const side = this.eta(l, i, 1) < this.eta(l, i, -1) ? 1 : -1;
      this.ride = { kind: "lift", line: l, i, side, t: 0, up: true, from: new THREE.Vector3(p.x, p.y, p.z) };
      return true;
    }
    if (code !== "KeyE") return false;
    const v = this.dwelling(l, i, null);
    if (!v) { this.host.toast(`${l.short}: arriving ${this.fmt(this.eta(l, i, null))}. Wait at the stop.`); return true; }
    if (this.pay(l)) this.board(l, v);
    return true;
  }

  prompt(p: Pos) {
    const r = this.ride;
    if (r?.kind === "platform") {
      const v = this.dwelling(r.line, r.i, r.side);
      return v ? `F · Board towards ${this.destination(r.line, v.dir)}` : `Train ${this.fmt(this.eta(r.line, r.i, r.side))} · E exit${r.line.loop || r.line.id === "rail" ? "" : " · Q other platform"}`;
    }
    if (r?.kind === "ride") return r.svc.wait > 0 ? "F · Get off here" : "N · Skip to next stop";
    if (r) return "";
    const near = this.nearby(p);
    if (!near) return "";
    const st = near.line.stations[near.i];
    if (st.elevated) return `E · ${st.name} station · ${near.line.short} · Rs ${near.line.fare}`;
    return this.dwelling(near.line, near.i, null) ? `E · Board ${near.line.short} · Rs ${near.line.fare}` : `${st.name} stop · ${near.line.short} ${this.fmt(this.eta(near.line, near.i, null))}`;
  }

  hud(): TransitHud | null {
    const r = this.ride;
    if (!r) return null;
    const l = r.line;
    if (r.kind === "ride") {
      const st = l.stations[r.svc.next];
      return { line: l.name, color: l.css, title: r.svc.wait > 0 ? st.name : `Next: ${st.name}`, sub: `Towards ${this.destination(l, r.svc.dir)}` };
    }
    return { line: l.name, color: l.css, title: l.stations[r.i].name, sub: l.loop ? "Boarding" : `Platform towards ${this.destination(l, r.side)}` };
  }
}
