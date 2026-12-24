import * as THREE from "three";
import { Batch, Mats, UNIT, mx, col } from "./geom";
import { Bldg, Grid, Pt, Seg, allSegs, buildings, inPoly, isWalled, nearStation, onRoad, parks, rails, segDist, segGrid, transit, transitAt, water } from "./data";
import { buildRoad } from "./roads";
import { Ctx, tree, bench, person, fountain, flowerBed } from "./props";
import { LANDMARKS, Wall, buildLandmarks, inLandmark } from "./landmarks";
import { textSign, glow } from "./textures";

export const CHUNK = 200;
const ck = (x: number, z: number) => `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;

function bucket<T>(items: T[], pos: (t: T) => Pt) {
  const m = new Map<string, T[]>();
  for (const it of items) {
    const [x, z] = pos(it);
    const k = ck(x, z);
    let a = m.get(k);
    if (!a) m.set(k, (a = []));
    a.push(it);
  }
  return m;
}
const segChunks = bucket(allSegs, (s) => [(s.ax + s.bx) / 2, (s.az + s.bz) / 2]);
const bldChunks = bucket(buildings, (b) => [b.cx, b.cz]);
const realGrid = new Grid<Bldg>(40);
for (const b of buildings) {
  const xs = b.pts.map((p) => p[0]), zs = b.pts.map((p) => p[1]);
  realGrid.insert(b, Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs));
}
interface WSeg { ax: number; az: number; bx: number; bz: number; w: number }
const waterGrid = new Grid<WSeg>(100);
for (const w of water) for (let i = 1; i < w.pts.length; i++) {
  const s = { ax: w.pts[i - 1][0], az: w.pts[i - 1][1], bx: w.pts[i][0], bz: w.pts[i][1], w: w.w };
  waterGrid.insert(s, s.ax - w.w, s.az - w.w, s.bx + w.w, s.bz + w.w);
}
for (const r of rails) for (let i = 1; i < r.pts.length; i++) {
  const s = { ax: r.pts[i - 1][0], az: r.pts[i - 1][1], bx: r.pts[i][0], bz: r.pts[i][1], w: 12 };
  waterGrid.insert(s, s.ax, s.az, s.bx, s.bz);
}
const parkGrid = new Grid<(typeof parks)[number]>(150);
for (const p of parks) parkGrid.insert(p, p.x0, p.z0, p.x1, p.z1);
const parkChunks = bucket(parks, (p) => [(p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2]);

function rng(seed: number) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

/** sample points along the outline of a footprint */
function outline(pts: Pt[]) {
  const out: Pt[] = [];
  pts.forEach(([ax, az], i) => {
    const [bx, bz] = pts[(i + 1) % pts.length];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 3));
    for (let k = 0; k < n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  });
  return out;
}
/** true if any part of a footprint would stand on a carriageway */
function blocksRoad(pts: Pt[]) {
  let cx = 0, cz = 0;
  for (const [x, z] of pts) { cx += x / pts.length; cz += z / pts.length; }
  const r = Math.max(...pts.map(([x, z]) => Math.hypot(x - cx, z - cz)));
  // gather only the roads that can possibly reach this footprint
  const near = new Set<Seg>();
  segGrid.query(cx, cz, r + 14, (s) => {
    if (segDist(cx, cz, s.ax, s.az, s.bx, s.bz).d < r + s.w / 2) near.add(s);
  });
  if (!near.size) return false;
  const list = [...near];
  if (list.some((s) => inPoly((s.ax + s.bx) / 2, (s.az + s.bz) / 2, pts))) return true;
  return outline(pts).some(([x, z]) => list.some((s) => segDist(x, z, s.ax, s.az, s.bx, s.bz).d < s.w / 2 - 0.2));
}
/** lowest viaduct passing over or beside a footprint, -1 if none */
function lowestTransit(pts: Pt[]) {
  let low = -1;
  for (const [x, z] of outline(pts)) {
    const y = transitAt(x, z, 6);
    if (y >= 0 && (low < 0 || y < low)) low = y;
  }
  return low;
}

const PLASTER = [0xf1e3c6, 0xe9c9a8, 0xcfe0d0, 0xf3efe6, 0xd8c4a0, 0xc9dbe6, 0xf0d2c8, 0xe5d08f].map((h) => col(h));
const BRICKS = [0xffffff, 0xeeddd0, 0xffe8d8, 0xd8c8c0].map((h) => col(h));
const W = col(0xffffff), ROOF = col(0x9d968a), DARK = col(0x222222), WOOD = col(0x6b4a2f);

export class World {
  group = new THREE.Group();
  mats = new Mats();
  walls = new Grid<Wall>(24);
  chunks = new Map<string, { group: THREE.Group; detail: THREE.Group; walls: Wall[]; lamps: THREE.Vector3[]; signs: THREE.Mesh[]; x: number; z: number }>();
  queue: [number, number][] = [];
  private job: { key: string; gen: Generator<void, void> } | null = null;
  private wireMat = new THREE.LineBasicMaterial({ color: 0x141414 });
  radius = 2;
  glowMat: THREE.PointsMaterial;
  private signCache = new Map<string, THREE.Material>();
  private center = "";
  private far: THREE.Group[] = [];

  constructor() {
    this.glowMat = new THREE.PointsMaterial({ map: glow(), color: 0xffb457, size: 7, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    this.group.add(buildLandmarks(this.mats, this.walls));
    this.buildBase();
  }

  /** ground, water, parks, far road network and railways: always visible */
  private buildBase() {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(44000, 44000, 160, 160), (this.mats.get("ground") as THREE.MeshStandardMaterial).clone());
    const gm = ground.material as THREE.MeshStandardMaterial;
    gm.vertexColors = false;
    gm.map = gm.map!.clone();
    gm.map.repeat.set(1600, 1600);
    gm.color.set(0xd8cdbb);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.1;
    ground.receiveShadow = true;
    this.group.add(ground);

    const b = new Batch();
    const ribbon = (key: string, pts: Pt[], w: number, y: number, c: THREE.Color, s = 8) => {
      for (let i = 1; i < pts.length; i++) {
        const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
        const L = Math.hypot(bx - ax, bz - az) || 1;
        const ox = ((bz - az) / L) * (w / 2), oz = (-(bx - ax) / L) * (w / 2);
        const ex = ((bx - ax) / L) * w * 0.15, ez = ((bz - az) / L) * w * 0.15;
        const p0 = [ax + ox - ex, y, az + oz - ez], p1 = [ax - ox - ex, y, az - oz - ez], p2 = [bx - ox + ex, y, bz - oz + ez], p3 = [bx + ox + ex, y, bz + oz + ez];
        b.flat(key, p0, p1, p2, c, s);
        b.flat(key, p0, p2, p3, c, s);
      }
    };
    for (const w of water) {
      ribbon("footpath", w.pts, w.w + 7, -0.04, W);
      ribbon("water", w.pts, w.w, -0.01, col(w.w > 100 ? 0x6d6a4e : 0x55705a), 20);
    }
    for (const r of rails) {
      if (r.metro) continue;
      ribbon("concrete", r.pts, 5, 0.01, col(0x6e6459));
      for (const off of [-0.8, 0.8]) {
        ribbon("metal", r.pts.map((p, i) => {
          const q = r.pts[Math.min(i + 1, r.pts.length - 1)], o = r.pts[Math.max(i - 1, 0)];
          const L = Math.hypot(q[0] - o[0], q[1] - o[1]) || 1;
          return [p[0] + ((q[1] - o[1]) / L) * off, p[1] - ((q[0] - o[0]) / L) * off] as Pt;
        }), 0.12, 0.16, col(0x9aa0a4));
      }
    }
    for (const p of parks) {
      const shape = p.pts.slice(0, -1).map(([x, z]) => new THREE.Vector2(x, z));
      if (shape.length < 3) continue;
      for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(shape, []))
        b.flat("grass", [shape[i].x, -0.02, shape[i].y], [shape[j].x, -0.02, shape[j].y], [shape[k].x, -0.02, shape[k].y], W, 6);
    }
    // distant roads (hidden under detailed chunks); raised ones keep their height
    for (const s of allSegs) if (s.c <= 3 || Math.max(s.ya, s.yb) > 3) {
      const L = Math.hypot(s.bx - s.ax, s.bz - s.az) || 1;
      const ox = ((s.bz - s.az) / L) * (s.w / 2), oz = (-(s.bx - s.ax) / L) * (s.w / 2);
      const p0 = [s.ax + ox, s.ya + 0.005, s.az + oz], p1 = [s.ax - ox, s.ya + 0.005, s.az - oz], p2 = [s.bx - ox, s.yb + 0.005, s.bz - oz], p3 = [s.bx + ox, s.yb + 0.005, s.bz + oz];
      b.flat("road", p0, p1, p2, col(0x9a9a9a), 8);
      b.flat("road", p0, p2, p3, col(0x9a9a9a), 8);
    }
    this.group.add(b.build(this.mats, true, true));

    // pedestrian overhead bridges
    const fb = new Batch();
    for (const path of transit.foot) for (let i = 1; i < path.length; i++) {
      const [ax, az] = path[i - 1], [bx, bz] = path[i];
      const L = Math.hypot(bx - ax, bz - az), ry = Math.atan2(bx - ax, bz - az);
      if (L < 4 || L > 90 || !onRoad((ax + bx) / 2, (az + bz) / 2, 0, 1)) continue;
      const x = (ax + bx) / 2, z = (az + bz) / 2;
      fb.add("metal", UNIT.box, mx(x, 5.6, z, ry, 2.4, 0.25, L), col(0x6f7a80));
      for (const k of [-1.15, 1.15]) fb.add("metal", UNIT.box, mx(x + Math.cos(ry) * k, 6.6, z - Math.sin(ry) * k, ry, 0.08, 1.1, L), col(0x1f7a48));
      for (const [ex, ez, dir] of [[ax, az, -1], [bx, bz, 1]]) {
        if (onRoad(ex, ez, 0.6)) continue;
        fb.add("concrete", UNIT.box, mx(ex, 2.75, ez, ry, 0.5, 5.5, 0.5), col(0xc9c2b4));
        const sx = ex + Math.sin(ry) * dir * 4, sz = ez + Math.cos(ry) * dir * 4;
        if (!onRoad(sx, sz, 0.8)) fb.add("metal", UNIT.box, mx(sx, 2.75, sz, ry, 1.8, 0.2, 9.8, dir * 0.62), col(0x6f7a80));
      }
    }
    this.group.add(fb.build(this.mats, true, true));
  }

  private adMaterial(i: number) {
    const ads = [["جیتو لاہور", "PSL • QALANDARS"], ["ٹھنڈی ٹھار لسی", "PEHLWAN LASSI"], ["زندہ دلانِ لاہور", "WELCOME TO LAHORE"], ["شادی لان", "NEW LAWN COLLECTION"]];
    let mat = this.signCache.get("ad" + i);
    if (!mat) this.signCache.set("ad" + i, (mat = new THREE.MeshStandardMaterial({ map: textSign(ads[i], ["#14532d", "#9f1239", "#1e3a8a", "#7c2d92"][i], "#fff", 512, 224), side: THREE.DoubleSide, emissive: 0x161616 })));
    return mat;
  }

  private nameSign(name: string) {
    let m = this.signCache.get(name);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ map: textSign([name, "لاہور"], "#0b4f9c"), roughness: 0.5 });
      this.signCache.set(name, m);
    }
    return m;
  }

  private *buildChunk(ci: number, cj: number): Generator<void, void> {
    const key = `${ci},${cj}`;
    const b = new Batch();
    const d = new Batch(); // small street detail, hidden at distance
    const wires: number[] = [];
    const walls: Wall[] = [];
    const lamps: THREE.Vector3[] = [];
    const signs: THREE.Mesh[] = [];
    const rand = rng((ci * 73856093) ^ (cj * 19349663));
    const pick = <T,>(a: T[]) => a[(rand() * a.length) | 0];
    const x0 = ci * CHUNK, z0 = cj * CHUNK;
    const segs = segChunks.get(key) ?? [];
    const addWall = (ax: number, az: number, bx: number, bz: number, h: number, y0 = 0) => {
      const w = { ax, az, bx, bz, h, y0 };
      walls.push(w);
      this.walls.insert(w, ax, az, bx, bz);
    };

    const ctx: Ctx = { b, d, rand, wires, lamps, signs, addWall };
    const env = {
      nameSign: (n: string) => this.nameSign(n),
      adMaterial: (i: number) => this.adMaterial(i),
    };
    let work = 0;
    for (const s of segs) {
      if (++work % 5 === 0) yield;
      buildRoad(ctx, s, env);
    }

    /* ----- buildings ----- */
    const local = new Grid<{ x: number; z: number; r: number }>(20);
    const building = (pts: Pt[], h: number, kind: number, street: boolean) => {
      let area = 0;
      for (let i = 0; i < pts.length; i++) {
        const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length];
        area += ax * bz - bx * az;
      }
      if (area < 0) pts = [...pts].reverse();
      const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cz = pts.reduce((a, p) => a + p[1], 0) / pts.length;
      const walled = isWalled(cx, cz);
      const commercialR = rand();
      const style = kind === 3 ? 2 : kind === 4 || /Mall/.test("") ? 3 : walled ? (rand() < 0.72 ? 0 : 1) : commercialR < 0.14 ? 2 : commercialR < 0.24 ? 0 : 1;
      const tint = style === 1 ? pick(PLASTER) : style === 2 ? pick(PLASTER.slice(3, 6)) : pick(BRICKS);
      const shop = street && kind !== 1 && (walled || rand() < 0.65);
      const gh = Math.min(3.6, h);
      const sv = "shop" + ((rand() * 3) | 0);
      let u = rand() * 4;
      for (let i = 0; i < pts.length; i++) {
        const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length];
        const L = Math.hypot(bx - ax, bz - az);
        if (L < 0.2) continue;
        if (shop) b.wall(sv, ax, az, bx, bz, 0, gh, W, u / 4, u / 4 + Math.max(1, Math.round(L / 4)) / 4, 0, 1);
        else b.wall("fac" + style, ax, az, bx, bz, 0, gh, tint, u / 7, (u + L) / 7, 0, gh / 6.4);
        if (h > gh) b.wall("fac" + style, ax, az, bx, bz, gh, h, tint, u / 7, (u + L) / 7, 0, (h - gh) / 6.4);
        // parapet & cornice
        b.wall("plain", ax, az, bx, bz, h, h + 0.8, tint, 0, 1, 0, 1);
        b.wall("plain", bx, bz, ax, az, h, h + 0.8, tint, 0, 1, 0, 1);
        const nx = (bz - az) / L, nz = -(bx - ax) / L, ry = Math.atan2(bx - ax, bz - az);
        if (street && L > 3) {
          if (shop && rand() < 0.45) d.add("plain", UNIT.box, mx((ax + bx) / 2 + nx * 0.6, gh - 0.1, (az + bz) / 2 + nz * 0.6, ry, 1.3, 0.07, L * 0.9, 0, 0), col(pick([0xb23a48, 0x2a6f97, 0x386641, 0xbc6c25, 0x9a8c98])));
          // window air conditioners and drain pipes
          if (h > 6 && rand() < 0.4) for (let i = 0; i < 2; i++) {
            const k = (rand() - 0.5) * L * 0.7, y = gh + 1.2 + ((rand() * Math.max(1, Math.floor((h - gh) / 3.2))) | 0) * 3.2;
            if (y < h - 0.6) d.add("metal", UNIT.box, mx((ax + bx) / 2 + ((bx - ax) / L) * k + nx * 0.22, y, (az + bz) / 2 + ((bz - az) / L) * k + nz * 0.22, ry, 0.42, 0.45, 0.75), col(0xd5d8da));
          }
          if (rand() < 0.3) d.add("plain", UNIT.box, mx(ax + ((bx - ax) / L) * 0.4 + nx * 0.1, h / 2, az + ((bz - az) / L) * 0.4 + nz * 0.1, ry, 0.12, h, 0.12), col(0x7b746a));
          // balconies / jharokay
          if (h > 6 && rand() < (walled ? 0.42 : 0.2)) {
            for (let y = gh + 0.1; y < h - 2.5; y += 6.4) {
              const bw = Math.min(L * 0.7, 3 + rand() * 2);
              const px = (ax + bx) / 2 + nx * 0.45, pz = (az + bz) / 2 + nz * 0.45;
              d.add("plain", UNIT.box, mx(px, y, pz, ry, 0.9, 0.14, bw), WOOD);
              d.add("plain", UNIT.box, mx(px + nx * 0.42, y + 0.9, pz + nz * 0.42, ry, 0.08, 0.08, bw), walled ? WOOD : DARK);
              for (let k = -bw / 2; k <= bw / 2; k += 0.8) {
                const qx = px + nx * 0.42 + ((bx - ax) / L) * k, qz = pz + nz * 0.42 + ((bz - az) / L) * k;
                d.wall("plain", qx - nz * 0.04, qz + nx * 0.04, qx + nz * 0.04, qz - nx * 0.04, y, y + 0.9, walled ? WOOD : DARK, 0, 1, 0, 1);
              }
              if (rand() < 0.3) d.add("plain", UNIT.box, mx(px + nx * 0.5, y + 0.6, pz + nz * 0.5, ry, 0.03, 0.8, bw * 0.4), col(pick([0xe63946, 0x06d6a0, 0xffd166, 0x118ab2, 0xef476f])));
            }
          }
        }
        addWall(ax, az, bx, bz, h);
        u += L;
      }
      const shape = pts.map(([x, z]) => new THREE.Vector2(x, z));
      for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(shape, []))
        b.flat("concrete", [shape[i].x, h + 0.02, shape[i].y], [shape[j].x, h + 0.02, shape[j].y], [shape[k].x, h + 0.02, shape[k].y], ROOF, 5);
      // Lahori rooftop life
      const jit = () => (rand() - 0.5) * 2.5;
      if (rand() < 0.55) {
        const tx = cx + jit(), tz = cz + jit();
        d.add("plain", UNIT.cyl8, mx(tx, h + 1.5, tz, 0, 0.75, 1.5, 0.75), col(pick([0x20334d, 0x111111, 0xd9d9d9, 0x2d6a4f])));
        d.add("plain", UNIT.box, mx(tx, h + 0.4, tz, 0, 1.2, 0.8, 1.2), ROOF);
      }
      if (rand() < 0.3) d.add("metal", UNIT.cone, mx(cx + jit(), h + 1.1, cz + jit(), rand() * 6, 0.65, 0.22, 0.65, -0.8), col(0xcccccc));
      if (rand() < 0.22) b.add("fac" + style, UNIT.box, mx(cx + jit(), h + 1.4, cz + jit(), rand(), 3, 2.8, 3), tint, 6);
      if (kind === 1) {
        b.add("marble", UNIT.sphere, mx(cx, h + 0.4, cz, 0, 2.6, 3, 2.6), col(rand() < 0.5 ? 0x2f8f5b : 0xf2eee4));
        for (let i = 0; i < Math.min(2, pts.length); i++) {
          const [px, pz] = pts[i];
          b.add("marble", UNIT.cyl8, mx(px, (h + 9) / 2, pz, 0, 0.6, h + 9, 0.6), W);
          b.add("marble", UNIT.sphere, mx(px, h + 9.5, pz, 0, 0.9, 1.2, 0.9), col(0x2f8f5b));
        }
      }
      if (kind === 2) {
        b.add("redstone", UNIT.cone, mx(cx, h + 7, cz, 0.78, 3, 14, 3), W);
        b.add("plain", UNIT.box, mx(cx, h + 15, cz, 0, 0.2, 2, 0.2), W);
        b.add("plain", UNIT.box, mx(cx, h + 15.3, cz, 0, 1.2, 0.2, 0.2), W);
      }
    };

    const major = (s: Seg) => s.c <= 3 || s.c === 6;
    for (const bd of bldChunks.get(key) ?? []) {
      if (++work % 10 === 0) yield;
      if (inLandmark(bd.cx, bd.cz)) continue;
      if (blocksRoad(bd.pts) || nearStation(bd.cx, bd.cz, 30)) continue;
      const walled = isWalled(bd.cx, bd.cz);
      let h = bd.h || (walled ? 7 + ((rand() * 3) | 0) * 3.2 : 4 + ((rand() * 3) | 0) * 3.2);
      // keep clear of the viaducts
      const over = lowestTransit(bd.pts);
      if (over >= 0) { if (over < 4) continue; h = Math.min(h, over - 2.5); }
      let street = walled;
      segGrid.query(bd.cx, bd.cz, 26, (s) => { if (!street && segDist(bd.cx, bd.cz, s.ax, s.az, s.bx, s.bz).d < 24) street = true; });
      building(bd.pts, h, bd.kind, street);
      if (bd.name && /^[\x20-\x7E]+$/.test(bd.name) && signs.length < 14) {
        let best = 0, bl = 0;
        for (let i = 0; i < bd.pts.length; i++) {
          const p = bd.pts[i], q = bd.pts[(i + 1) % bd.pts.length];
          const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
          if (l > bl) { bl = l; best = i; }
        }
        const p = bd.pts[best], q = bd.pts[(best + 1) % bd.pts.length];
        let nx = (q[1] - p[1]) / bl, nz = -(q[0] - p[0]) / bl;
        const mxm = (p[0] + q[0]) / 2, mzm = (p[1] + q[1]) / 2;
        if (inPoly(mxm + nx * 0.5, mzm + nz * 0.5, bd.pts)) { nx = -nx; nz = -nz; }
        const m = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(8, bl * 0.9), Math.min(8, bl * 0.9) / 4), this.nameSign(bd.name));
        m.position.set(mxm + nx * 0.2, Math.min(h - 0.5, 4.6), mzm + nz * 0.2);
        m.rotation.y = Math.atan2(nx, nz);
        signs.push(m);
      }
    }

    /* procedural infill along every street */
    const blocked = (x: number, z: number) => {
      if (inLandmark(x, z, 3) || onRoad(x, z, 0.5) || nearStation(x, z, 27) || transitAt(x, z, 7) >= 0) return true;
      let hit = false;
      realGrid.query(x, z, 1, (bd) => { if (!hit && inPoly(x, z, bd.pts)) hit = true; });
      waterGrid.query(x, z, 1, (s) => { if (!hit && segDist(x, z, s.ax, s.az, s.bx, s.bz).d < s.w / 2 + 4) hit = true; });
      parkGrid.query(x, z, 1, (p) => { if (!hit && x > p.x0 && x < p.x1 && z > p.z0 && z < p.z1 && inPoly(x, z, p.pts)) hit = true; });
      return hit;
    };
    const ordered = [...segs].sort((a, b) => (major(a) ? 0 : 1) - (major(b) ? 0 : 1));
    for (const s of ordered) {
      yield;
      if (s.c === 0 || s.c === 5) continue;
      const dx = s.bx - s.ax, dz = s.bz - s.az;
      const L = Math.hypot(dx, dz);
      if (L < 6) continue;
      const ux = dx / L, uz = dz / L, lx = uz, lz = -ux;
      for (const side of [-1, 1]) {
        let t = rand() * 2;
        while (t < L - 3) {
          const mid = [s.ax + ux * t, s.az + uz * t];
          const walled = isWalled(mid[0], mid[1]);
          const w = walled ? 4 + rand() * 5 : s.c <= 2 ? 8 + rand() * 10 : 7 + rand() * 6;
          const d = walled ? 6 + rand() * 5 : 8 + rand() * 6;
          const off = s.w / 2 + (s.c <= 3 ? 3.2 : walled ? 0.8 : 1.5);
          for (let row = 0; row < 2; row++) {
            const o = side * (off + row * (d + 0.6) + d / 2);
            const tc = t + w / 2;
            const x = s.ax + ux * tc + lx * o, z = s.az + uz * tc + lz * o;
            const r = Math.min(w, d) * 0.48;
            let overlap = false;
            local.query(x, z, 14, (q) => { if (!overlap && (q.x - x) ** 2 + (q.z - z) ** 2 < (q.r + r) ** 2) overlap = true; });
            if (overlap) continue;
            const corners: Pt[] = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([a, c]) => [x + ux * a * (w - 0.3) + lx * c * d, z + uz * a * (w - 0.3) + lz * c * d]);
            if (blocked(x, z) || corners.some((p) => blocked(p[0], p[1])) || blocksRoad(corners)) continue;
            local.insert({ x, z, r }, x, z, x, z);
            const floors = walled ? 2 + ((rand() * 3) | 0) : s.c <= 2 ? 1 + ((rand() * rand() * 6) | 0) : 1 + ((rand() * 2.4) | 0);
            if (row === 0 && !walled && s.c === 4 && rand() < 0.16) {
              // empty plot or boundary wall with gate and garden
              const [a, c] = [corners[0], corners[1]];
              const [e, f] = side > 0 ? [a, c] : [c, a];
              b.wall("brick", e[0], e[1], f[0], f[1], 0, 2.2, W, 0, w / 4, 0, 0.55);
              b.wall("brick", f[0], f[1], e[0], e[1], 0, 2.2, W, 0, w / 4, 0, 0.55);
              addWall(e[0], e[1], f[0], f[1], 2.2);
              tree(ctx, x, z);
              continue;
            }
            building(corners, floors * 3.2 + (walled ? 1 : 0.6), 0, row === 0);
          }
          t += w + (walled ? 0.1 : rand() < 0.85 ? 0.3 : 4);
        }
      }
    }
    // parks: trees, flower beds, benches, fountains and families
    for (const p of parkChunks.get(key) ?? []) {
      yield;
      const area = (p.x1 - p.x0) * (p.z1 - p.z0);
      const open = (x: number, z: number, pad: number) => inPoly(x, z, p.pts) && !onRoad(x, z, pad) && !inLandmark(x, z) && !nearStation(x, z, 27) && transitAt(x, z, 5) < 0;
      const n = Math.min(60, area / 350);
      for (let i = 0; i < n; i++) {
        const x = p.x0 + rand() * (p.x1 - p.x0), z = p.z0 + rand() * (p.z1 - p.z0);
        if (open(x, z, 1)) tree(ctx, x, z, rand() < 0.15);
      }
      for (let i = 0; i < Math.min(45, area / 450); i++) {
        const x = p.x0 + rand() * (p.x1 - p.x0), z = p.z0 + rand() * (p.z1 - p.z0);
        if (!open(x, z, 3)) continue;
        const r = rand(), ry = rand() * 6.3;
        if (r < 0.35) flowerBed(d, rand, x, z);
        else if (r < 0.55) { bench(d, x, 0, z, ry); if (rand() < 0.6) person(d, rand, x, 0, z, ry + Math.PI / 2, true); }
        else if (r < 0.85) { person(d, rand, x, 0, z, ry); if (rand() < 0.6) person(d, rand, x + 0.8, 0, z + 0.3, ry - 0.4); }
        else d.add("metal", UNIT.cyl8, mx(x, 1.6, z, 0, 0.07, 3.2, 0.07), col(0x333333));
      }
      const fx = (p.x0 + p.x1) / 2, fz = (p.z0 + p.z1) / 2;
      if (area > 3000 && open(fx, fz, 5)) { fountain(b, fx, fz); addWall(fx - 2.5, fz, fx + 2.5, fz, 1.2); }
    }

    yield;
    const group = b.build(this.mats, true, true);
    yield;
    const detail = d.build(this.mats, false, true);
    if (wires.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(wires, 3));
      detail.add(new THREE.LineSegments(g, this.wireMat));
    }
    group.add(detail);
    for (const s of signs) group.add(s);
    if (lamps.length) {
      const g = new THREE.BufferGeometry().setFromPoints(lamps);
      group.add(new THREE.Points(g, this.glowMat));
    }
    group.matrixAutoUpdate = false;
    this.group.add(group);
    this.chunks.set(key, { group, detail, walls, lamps, signs, x: x0 + CHUNK / 2, z: z0 + CHUNK / 2 });
  }

  private dropChunk(key: string) {
    const c = this.chunks.get(key)!;
    this.group.remove(c.group);
    c.group.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); });
    for (const w of c.walls) this.walls.remove(w, w.ax, w.az, w.bx, w.bz);
    this.chunks.delete(key);
  }

  /** streams city blocks around the focus point, spending at most `ms` milliseconds */
  update(x: number, z: number, ms = 6) {
    const ci = Math.floor(x / CHUNK), cj = Math.floor(z / CHUNK);
    const key = `${ci},${cj},${this.radius}`;
    const R = this.radius;
    const inRange = (i: number, j: number, extra = 0) => (i - ci) ** 2 + (j - cj) ** 2 <= R * R + 4 + extra;
    if (key !== this.center) {
      this.center = key;
      this.queue = [];
      for (let i = ci - R; i <= ci + R; i++) for (let j = cj - R; j <= cj + R; j++)
        if (inRange(i, j) && !this.chunks.has(`${i},${j}`) && this.job?.key !== `${i},${j}`) this.queue.push([i, j]);
      this.queue.sort((a, b) => Math.hypot(a[0] - ci, a[1] - cj) - Math.hypot(b[0] - ci, b[1] - cj));
      for (const k of [...this.chunks.keys()]) {
        const [i, j] = k.split(",").map(Number);
        if (!inRange(i, j, 5)) this.dropChunk(k);
      }
    }
    for (const c of this.chunks.values()) c.detail.visible = Math.hypot(c.x - x, c.z - z) < (this.radius === 1 ? 170 : 260);
    for (const l of LANDMARKS) if (l.group) l.group.visible = Math.hypot(l.x - x, l.z - z) < 1500;
    for (const m of this.far) m.visible = Math.hypot(m.userData.x - x, m.userData.z - z) < 1800;
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      if (!this.job) {
        const n = this.queue.shift();
        if (!n) break;
        const k = `${n[0]},${n[1]}`;
        if (this.chunks.has(k)) continue;
        this.job = { key: k, gen: this.buildChunk(n[0], n[1]) };
      }
      if (this.job.gen.next().done) this.job = null;
    }
  }

  lampsNear(x: number, z: number, n: number) {
    const all: THREE.Vector3[] = [];
    for (const c of this.chunks.values()) if (Math.abs(c.x - x) < CHUNK && Math.abs(c.z - z) < CHUNK) for (const l of c.lamps) all.push(l);
    return all.sort((a, b) => (a.x - x) ** 2 + (a.z - z) ** 2 - ((b.x - x) ** 2 + (b.z - z) ** 2)).slice(0, n);
  }

  /** push a circle out of walls that overlap its height; returns contact normal if touched */
  collide(p: { x: number; z: number; y?: number }, r: number) {
    let nx = 0, nz = 0, hit = false;
    const y = p.y ?? 0;
    this.walls.query(p.x, p.z, r + 1, (w) => {
      if (y > w.h - 0.2 || y + 1.6 < (w.y0 ?? 0)) return;
      const q = segDist(p.x, p.z, w.ax, w.az, w.bx, w.bz);
      if (q.d < r && q.d > 1e-4) {
        const ex = (p.x - q.x) / q.d, ez = (p.z - q.z) / q.d;
        p.x += ex * (r - q.d);
        p.z += ez * (r - q.d);
        nx += ex; nz += ez; hit = true;
      }
    });
    if (!hit) return null;
    const l = Math.hypot(nx, nz) || 1;
    return { x: nx / l, z: nz / l };
  }
}
