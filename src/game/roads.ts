import * as THREE from "three";
import { UNIT, mx, col } from "./geom";
import { Seg, degreeAt, widthAt, segDist, segGrid, isWalled, transitAt, nearStation } from "./data";
import { Ctx, W, DARK, WOOD, STEEL, CONC, pick, tree, cart, dhaba, kiosk, parkedBike, bench, bin, lineAcross, person } from "./props";
import { inLandmark } from "./landmarks";

const CURB_Y = col(0xf2c200), CURB_K = col(0x1b1b1b), MARK = col(0xe8e6da), MARKY = col(0xf0b800),
  PATCH = col(0x77736c), MANHOLE = col(0x3a342c), GALI = col(0xd8d0c4), UNDER = col(0x9d968a);

export interface RoadEnv { nameSign: (name: string) => THREE.Material; adMaterial: (i: number) => THREE.Material }

/** is (x,z) covered by another road whose surface height satisfies `level`? */
function covered(s: Seg, x: number, z: number, pad: number, level: (h: number) => boolean) {
  let hit = false;
  segGrid.query(x, z, 16, (q) => {
    if (hit || q === s) return;
    const r = segDist(x, z, q.ax, q.az, q.bx, q.bz);
    if (r.d < q.w / 2 + pad && level(q.ya + (q.yb - q.ya) * r.t)) hit = true;
  });
  return hit;
}

export function buildRoad(cx: Ctx, s: Seg, env: RoadEnv) {
  const { b, d, rand, wires, lamps, signs, addWall } = cx;
  const dx = s.bx - s.ax, dz = s.bz - s.az;
  const L = Math.hypot(dx, dz);
  if (L < 0.4) return;
  const ux = dx / L, uz = dz / L, lx = uz, lz = -ux, hw = s.w / 2, ry = Math.atan2(ux, uz);
  const yAt = (t: number) => s.ya + (s.yb - s.ya) * Math.max(0, Math.min(1, t / L));
  const y = 0.03 + (6 - s.c) * 0.004;
  const P = (t: number, o: number, yy: number) => [s.ax + ux * t + lx * o, yy + yAt(t), s.az + uz * t + lz * o];
  const strip = (mk: string, t0: number, t1: number, o0: number, o1: number, yy: number, c: THREE.Color, sc = 8) => {
    b.flat(mk, P(t0, o0, yy), P(t0, o1, yy), P(t1, o1, yy), c, sc);
    b.flat(mk, P(t0, o0, yy), P(t1, o1, yy), P(t1, o0, yy), c, sc);
  };
  const raised = Math.max(s.ya, s.yb) > 0.15;
  const pt = (t: number, o: number) => [s.ax + ux * t + lx * o, s.az + uz * t + lz * o] as const;
  /** nothing else at this height here */
  const clear = (t: number, o: number, pad: number) => {
    const [x, z] = pt(t, o), h = yAt(t);
    return !covered(s, x, z, pad, (q) => Math.abs(q - h) < 2.5);
  };
  /** free ground for a kerbside object: no road, station or transit corridor */
  const free = (t: number, o: number, pad: number) => {
    const [x, z] = pt(t, o);
    // anything with a road over or under it stays empty, so poles never pierce a flyover
    if (covered(s, x, z, pad, () => true) || inLandmark(x, z) || nearStation(x, z, 16)) return false;
    const line = transitAt(x, z, 4.5);
    return line < 0 || line > 9;
  };
  /** call fn at evenly spaced distances measured along the whole road */
  const every = (step: number, phase: number, fn: (t: number, k: number) => void) => {
    for (let k = Math.ceil((s.s0 - phase) / step); k * step + phase - s.s0 < L; k++) fn(k * step + phase - s.s0, k);
  };
  const dashes = (step: number, len: number, o: number, c: THREE.Color, width = 0.16) => {
    for (let k = Math.floor(s.s0 / step); k * step - s.s0 < L; k++) {
      const t0 = Math.max(0, k * step - s.s0), t1 = Math.min(L, k * step - s.s0 + len);
      if (t1 - t0 > 0.3 && clear((t0 + t1) / 2, o, 0)) strip("paint", t0, t1, o - width / 2, o + width / 2, y + 0.008, c);
    }
  };

  /* ----- surface ----- */
  const road = s.c === 6 ? "brick" : "road";
  const tint = s.c === 4 ? GALI : W;
  strip(road, 0, L, -hw, hw, y, tint, s.c === 6 ? 4 : 8);
  // round joints
  for (const [jx, jz, jy] of [[s.ax, s.az, s.ya], [s.bx, s.bz, s.yb]]) {
    for (let k = 0; k < 8; k++) {
      const a0 = (k / 8) * 6.2832, a1 = ((k + 1) / 8) * 6.2832;
      b.flat(road, [jx, jy + y - 0.002, jz], [jx + Math.cos(a0) * hw, jy + y - 0.002, jz + Math.sin(a0) * hw], [jx + Math.cos(a1) * hw, jy + y - 0.002, jz + Math.sin(a1) * hw], tint);
    }
  }
  // repairs and manhole covers
  every(47, 11, (t) => {
    if (t < 1 || t > L - 3 || !clear(t, 0, 0)) return;
    const o = (rand() - 0.5) * s.w * 0.6;
    if (rand() < 0.5) strip("road", t, t + 1.5 + rand() * 1.5, o - 0.6, o + 0.7, y + 0.004, PATCH, 3);
    else d.add("metal", UNIT.cyl, mx(s.ax + ux * t + lx * o, yAt(t) + y, s.az + uz * t + lz * o, 0, 0.42, 0.03, 0.42), MANHOLE);
  });

  /* ----- markings ----- */
  const major = s.c <= 3 || s.c === 5;
  const median = !s.oneway && s.c <= 2 && s.w >= 13 && !raised;
  if (major) {
    if (s.oneway) {
      const lanes = s.w >= 13 ? 3 : s.w >= 8 ? 2 : 1;
      for (let i = 1; i < lanes; i++) dashes(9, 3.5, -hw + (s.w * i) / lanes, MARK);
    } else if (s.w >= 9) {
      if (!median) for (const o of [-0.16, 0.16]) dashes(9, 9, o, MARKY, 0.12);
      if (s.w >= 13) for (const o of [-s.w / 4, s.w / 4]) dashes(9, 3, o, MARK, 0.13);
    } else dashes(9, 3.5, 0, MARK);
    for (const side of [-1, 1]) if (clear(L / 2, side * (hw - 0.5), -0.6)) {
      strip("paint", 0, L, side * (hw - 0.55), side * (hw - 0.42), y + 0.007, MARK);
      // cat's eyes
      every(12, 4, (t) => { if (t > 0 && t < L) d.add("neon", UNIT.box, mx(s.ax + ux * t + lx * side * (hw - 0.75), yAt(t) + y + 0.02, s.az + uz * t + lz * side * (hw - 0.75), ry, 0.1, 0.04, 0.14), side > 0 ? CURB_Y : W); });
    }
    // direction arrows
    if (s.oneway && s.w >= 8) every(70, 30, (t) => {
      if (t < 1 || t > L - 4 || !clear(t, 0, 0)) return;
      const o = s.w / 4;
      strip("paint", t, t + 2.2, o - 0.1, o + 0.1, y + 0.009, MARK);
      b.flat("paint", P(t + 2.2, o - 0.45, y + 0.009), P(t + 2.2, o + 0.45, y + 0.009), P(t + 3.3, o, y + 0.009), MARK);
    });
    // zebra crossings, stop lines and signals where roads meet
    for (const end of [0, 1]) {
      const ex = end ? s.bx : s.ax, ez = end ? s.bz : s.az;
      if (raised || degreeAt(ex, ez) < 3) continue;
      const back = widthAt(ex, ez) / 2 + 1.5;
      if (back + 4.5 > L) continue;
      const T = (v: number) => (end ? L - v : v);
      const span = (a: number, c: number, o0: number, o1: number) => strip("paint", Math.min(T(a), T(c)), Math.max(T(a), T(c)), o0, o1, y + 0.01, MARK);
      for (let o = -hw + 0.6; o < hw - 1; o += 1.1) span(back, back + 2.8, o, o + 0.55);
      // traffic keeps left, so the stop line covers only the approaching half
      if (s.oneway ? end === 1 : true) span(back + 3.5, back + 3.85, s.oneway ? -hw + 0.5 : end ? 0.2 : -hw + 0.5, s.oneway ? hw - 0.5 : end ? hw - 0.5 : -0.2);
      if (s.c <= 2 && widthAt(ex, ez) >= 11) {
        const side = end ? 1 : -1, t = T(back + 4), o = side * (hw + 0.7);
        if (!free(t, o, 0.2)) continue;
        const [px, pz] = pt(t, o);
        b.add("metal", UNIT.cyl8, mx(px, 2, pz, 0, 0.09, 4, 0.09), DARK);
        b.add("plain", UNIT.box, mx(px, 4.3, pz, ry, 0.34, 1.05, 0.34), DARK);
        const lit = (rand() * 3) | 0;
        [0xff2b2b, 0xffb000, 0x22e06a].forEach((c, i) => {
          const face = end ? -0.19 : 0.19;
          d.add("neon", UNIT.blob, mx(px + ux * face, 4.62 - i * 0.32, pz + uz * face, 0, 0.11, 0.11, 0.11), col(i === lit ? c : 0x2a2a2a));
        });
        addWall(px - 0.12, pz, px + 0.12, pz, 5);
      }
    }
  }
  // speed breakers in residential streets
  if (s.c === 4 && !raised) every(95, 50, (t) => {
    if (t < 1 || t > L - 1.5 || !clear(t, 0, 0)) return;
    for (let o = -hw; o < hw; o += 0.7) strip("paint", t, t + 0.8, o, o + 0.35, y + 0.02, MARKY);
  });

  /* ----- planted median on wide two-way roads ----- */
  if (median) every(3, 0, (t, k) => {
    if (t < 0 || t > L - 0.5 || !clear(t, 0, 0.5)) return;
    if (degreeAt(s.ax, s.az) >= 3 && t < widthAt(s.ax, s.az) / 2 + 7) return;
    if (degreeAt(s.bx, s.bz) >= 3 && L - t < widthAt(s.bx, s.bz) / 2 + 7) return;
    const t1 = Math.min(L, t + 3);
    strip("plain", t, t1, -0.45, 0.45, 0.22, k % 2 ? CURB_Y : CURB_K);
    const [px, pz] = pt(t + 1.5, 0);
    strip("grass", t, t1, -0.3, 0.3, 0.225, W, 3);
    if (k % 2 === 0) b.add("leaf", UNIT.blob, mx(px, 0.55, pz, rand() * 6, 0.35, 0.38, 0.5), W);
  });

  /* ----- kerbs and footpaths ----- */
  if (major && !raised) for (const side of [-1, 1]) {
    for (let t = 0; t < L; t += 3) {
      const t1 = Math.min(L, t + 3);
      if (!clear((t + t1) / 2, side * (hw + 0.4), 0.2)) continue;
      strip("paint", t, t1, side * (hw - 0.3), side * (hw - 0.14), y + 0.008, MARKY);
      const c = Math.floor((s.s0 + t) / 3) % 2 ? CURB_Y : CURB_K;
      const a = P(t, side * (hw + 0.05), 0), e = P(t1, side * (hw + 0.05), 0);
      if (s.c <= 2) {
        if (side > 0) b.wall("plain", e[0], e[2], a[0], a[2], 0, 0.28, c, 0, 1, 0, 1);
        else b.wall("plain", a[0], a[2], e[0], e[2], 0, 0.28, c, 0, 1, 0, 1);
        strip("plain", t, t1, side * (hw + 0.05), side * (hw + 0.35), 0.28, c);
      }
      strip("footpath", t, t1, side * (hw + 0.35), side * (hw + 2.6), 0.1, W, 4);
    }
  }

  /* ----- flyovers, bridges and their ramps ----- */
  if (raised) buildDeck(cx, s, { L, ux, uz, lx, lz, hw, ry, yAt, clear, every, strip });

  /* ----- streetlights ----- */
  if (s.c <= 3) every(34, 12, (t, k) => {
    if (t < 0 || t >= L) return;
    const side = k % 2 ? 1 : -1;
    const base = yAt(t), o = side * (hw + (base > 0.15 ? -0.15 : 0.9));
    if (base > 0.15 ? !clear(t, o, -0.6) || covered(s, ...pt(t, o), 0.3, (h) => h > base + 1) : !free(t, o, 0.3)) return;
    const [px, pz] = pt(t, o);
    b.add("metal", UNIT.cyl8, mx(px, base + 4, pz, 0, 0.11, 8, 0.11), STEEL);
    const ex = px - lx * side * 1.6, ez = pz - lz * side * 1.6;
    b.add("metal", UNIT.box, mx((px + ex) / 2, base + 8, (pz + ez) / 2, Math.atan2(ex - px, ez - pz), 0.09, 0.09, 1.7), STEEL);
    b.add("lamp", UNIT.box, mx(ex, base + 7.9, ez, ry, 0.3, 0.16, 0.7), W);
    lamps.push(new THREE.Vector3(ex, base + 7.7, ez));
    addWall(px - 0.12, pz, px + 0.12, pz, base + 8, base);
    // PHA planters and bunting on major roads
    if (s.c <= 2 && rand() < 0.25) b.add("plain", UNIT.box, mx(px, base + 5.5, pz, ry, 0.05, 2.2, 1), col(pick(rand, [0x0b7a3b, 0xc1121f, 0x1d4ed8])));
  });
  if (raised) return;

  /* ----- electricity poles with the famous tangle of wires ----- */
  if (s.c === 4 || s.c === 6) every(24, 5, (t) => {
    if (t < 0 || t >= L || !free(t, hw + 0.3, 0)) return;
    const [px, pz] = pt(t, hw + 0.3);
    b.add("concrete", UNIT.cyl8, mx(px, 3.6, pz, 0, 0.14, 7.2, 0.14), col(0xb8b0a0));
    d.add("plain", UNIT.box, mx(px, 6.9, pz, ry, 1.3, 0.1, 0.1), WOOD);
    d.add("plain", UNIT.box, mx(px, 5.6, pz, ry + 0.4, 0.5, 0.45, 0.3), col(0x8a8f93));
    const [qx, qz] = pt(t + 24, hw + 0.3);
    for (let w = 0; w < 5; w++) {
      const h = 6.9 - w * 0.3, sag = 0.25 + rand() * 0.6, o = (rand() - 0.5) * 1.4;
      const xm = (px + qx) / 2 + lx * o, zm = (pz + qz) / 2 + lz * o;
      wires.push(px, h, pz, xm, h - sag, zm, xm, h - sag, zm, qx, h, qz);
    }
    lamps.push(new THREE.Vector3(px, 5.2, pz));
    d.add("lamp", UNIT.box, mx(px - lx * 0.3, 5.2, pz - lz * 0.3, 0, 0.18, 0.18, 0.18), W);
  });

  /* ----- bunting and washing across old-city lanes ----- */
  if ((s.c === 4 || s.c === 6) && isWalled(s.ax, s.az)) every(13, 7, (t, k) => {
    if (t < 0 || t >= L || rand() < 0.35) return;
    const [ax, az] = pt(t, -hw - 0.7), [bx, bz] = pt(t + rand() * 3 - 1.5, hw + 0.7);
    lineAcross(cx, ax, az, bx, bz, 4.6 + rand() * 1.4, k % 2 === 0);
  });

  /* ----- trees ----- */
  if (s.c <= 4) {
    const canalSide = /Canal/.test(s.name);
    every(canalSide ? 9 : 17, 8, (t) => {
      if (t < 0 || t >= L) return;
      const side = rand() < 0.5 ? 1 : -1;
      const off = side * (hw + (s.c <= 3 ? 2 : 1));
      if (!free(t, off, 0.6)) return;
      const [px, pz] = pt(t, off);
      if (rand() < (canalSide ? 0.95 : isWalled(px, pz) ? 0.02 : 0.38)) tree(cx, px, pz, rand() < (/Mall/.test(s.name) ? 0.5 : 0.1));
    });
  }

  /* ----- street life ----- */
  if (s.c !== 0 && s.c !== 5) every(14, 3, (t) => {
    if (t < 0 || t >= L) return;
    const side = rand() < 0.5 ? 1 : -1;
    const r = rand();
    const off = side * (hw + (s.c <= 3 ? 2.9 : 0.85));
    if (!free(t, off, s.c <= 3 ? 0.6 : 0.15)) return;
    const [px, pz] = pt(t, off);
    const face = ry + (side > 0 ? -Math.PI : 0);
    const narrow = s.c === 4 || s.c === 6;
    if (r < 0.1) cart(cx, px, pz, ry);
    else if (r < 0.2) { for (let i = 0; i < 3; i++) { const [qx, qz] = pt(t + i * 0.75, off); parkedBike(cx, qx, qz, ry + side * 1.25); } }
    else if (narrow) {
      if (r < 0.3) { d.add("plain", UNIT.box, mx(px, 0.3, pz, ry, 0.6, 0.6, 1.4), WOOD); person(d, rand, px, 0.1, pz, face + side * 1.57, true); }
      else if (r < 0.42) person(d, rand, px, 0, pz, rand() * 6.3);
    } else if (r < 0.25) kiosk(cx, px, pz, ry);
    else if (r < 0.31 && s.c === 3) dhaba(cx, px, pz, ry);
    else if (r < 0.39) { bench(d, px, 0.1, pz, ry + (side > 0 ? 0 : Math.PI)); if (rand() < 0.6) person(d, rand, px, 0.1, pz, ry + (side > 0 ? Math.PI / 2 : -Math.PI / 2), true); }
    else if (r < 0.45) bin(d, px, pz);
    else if (r < 0.5) { for (let i = 0; i < 4; i++) { const [qx, qz] = pt(t + i * 1.2, side * (hw + 0.8)); if (free(t + i * 1.2, side * (hw + 0.8), 0.1)) d.add("metal", UNIT.cyl8, mx(qx, 0.45, qz, 0, 0.09, 0.9, 0.09), DARK); } }
  });

  /* ----- street name sign ----- */
  if (s.name && L > 25 && signs.length < 6 && rand() < 0.35 && /^[\x20-\x7E]+$/.test(s.name)) {
    const t = L * 0.5;
    if (free(t, hw + 1.6, 0.5)) {
      const [px, pz] = pt(t, hw + 1.6);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.8), env.nameSign(s.name));
      m.position.set(px, 3, pz);
      m.rotation.y = Math.atan2(-ux, -uz);
      const back = m.clone(); back.rotation.y += Math.PI;
      signs.push(m, back);
      b.add("metal", UNIT.cyl8, mx(px, 1.3, pz, 0, 0.07, 2.6, 0.07), STEEL);
    }
  }
  /* ----- billboards ----- */
  if (s.c <= 2 && L > 30 && rand() < 0.09 && free(L / 2, hw + 3.4, 1) && signs.length < 8) {
    const [px, pz] = pt(L / 2, hw + 3.4);
    if (!inLandmark(px, pz, 15)) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(9, 4), env.adMaterial((rand() * 4) | 0));
      m.position.set(px, 8, pz);
      m.rotation.y = Math.atan2(-ux, -uz);
      signs.push(m);
      b.add("metal", UNIT.cyl8, mx(px, 3, pz, 0, 0.2, 6, 0.2), col(0x555555));
      addWall(px - 0.2, pz, px + 0.2, pz, 6);
    }
  }
}

interface Frame {
  L: number; ux: number; uz: number; lx: number; lz: number; hw: number; ry: number;
  yAt: (t: number) => number;
  clear: (t: number, o: number, pad: number) => boolean;
  every: (step: number, phase: number, fn: (t: number, k: number) => void) => void;
  strip: (mk: string, t0: number, t1: number, o0: number, o1: number, yy: number, c: THREE.Color, sc?: number) => void;
}

/** structure under and beside a raised carriageway */
function buildDeck(cx: Ctx, s: Seg, f: Frame) {
  const { b, addWall } = cx;
  const { L, ux, uz, lx, lz, hw, ry, yAt, clear, every, strip } = f;
  const at = (t: number, o: number) => [s.ax + ux * t + lx * o, s.az + uz * t + lz * o] as const;
  /** quad between two plan points, with a sloping bottom and top, visible from both sides */
  const panel = (key: string, p: readonly [number, number], q: readonly [number, number], p0: number, p1: number, q0: number, q1: number, c: THREE.Color) => {
    const A = [p[0], p0, p[1]], B = [p[0], p1, p[1]], C = [q[0], q1, q[1]], D = [q[0], q0, q[1]];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]) / 3;
    b.tri(key, A, B, C, c, [0, p0 / 3], [0, p1 / 3], [len, q1 / 3]);
    b.tri(key, A, C, D, c, [0, p0 / 3], [len, q1 / 3], [len, q0 / 3]);
    b.tri(key, C, B, A, c, [len, q1 / 3], [0, p1 / 3], [0, p0 / 3]);
    b.tri(key, D, C, A, c, [len, q0 / 3], [len, q1 / 3], [0, p0 / 3]);
  };
  for (const side of [-1, 1]) {
    for (let t = 0; t < L - 0.05; t += 3) {
      const t1 = Math.min(L, t + 3), mid = (t + t1) / 2;
      const y0 = yAt(t), y1 = yAt(t1), o = side * (hw + 0.12);
      if (Math.max(y0, y1) < 0.25 || [t, mid, t1].some((v) => !clear(v, side * (hw - 0.05), -0.55))) continue;
      const p = at(t, o), q = at(t1, o);
      // deck fascia and crash barrier
      panel("concrete", p, q, Math.max(0, y0 - 0.9), y0 + 0.05, Math.max(0, y1 - 0.9), y1 + 0.05, CONC);
      panel("plain", p, q, y0 + 0.05, y0 + 0.85, y1 + 0.05, y1 + 0.85, Math.floor((s.s0 + t) / 3) % 2 ? CONC : col(0xe5ded0));
      panel("plain", p, q, y0 + 0.62, y0 + 0.8, y1 + 0.62, y1 + 0.8, Math.floor((s.s0 + t) / 3) % 2 ? CURB_Y : CURB_K);
      strip("plain", t, t1, side * (hw - 0.08), side * (hw + 0.28), 0.86, CONC);
      addWall(p[0], p[1], q[0], q[1], Math.max(y0, y1) + 1, Math.min(y0, y1) - 0.7);
    }
    // brick-faced earth ramp
    if (!s.br) for (let t = 0; t < L - 0.05; t += 3) {
      const t1 = Math.min(L, t + 3), y0 = yAt(t), y1 = yAt(t1), o = side * (hw + 0.1);
      if (Math.max(y0, y1) < 0.7) continue;
      if ([t, (t + t1) / 2, t1].some((v) => { const [px, pz] = at(v, o); return covered(s, px, pz, 0.2, (h) => h < yAt(v) - 1.2); })) continue;
      const p = at(t, o), q = at(t1, o);
      panel("brick", p, q, 0, Math.max(0, y0 - 0.85), 0, Math.max(0, y1 - 0.85), W);
      addWall(p[0], p[1], q[0], q[1], Math.min(y0, y1) - 0.9);
    }
  }
  if (!s.br) return;
  // underside
  const u0 = Math.max(0, s.ya - 0.9), u1 = Math.max(0, s.yb - 0.9);
  if (Math.min(u0, u1) > 0.3) {
    const a = at(0, -hw), c = at(0, hw), e = at(L, hw), g = at(L, -hw);
    for (const [p, q, r] of [[[a[0], u0, a[1]], [c[0], u0, c[1]], [e[0], u1, e[1]]], [[a[0], u0, a[1]], [e[0], u1, e[1]], [g[0], u1, g[1]]]]) {
      b.tri("concrete", p, q, r, UNDER, [0, 0], [1, 0], [1, 1]);
      b.tri("concrete", r, q, p, UNDER, [1, 1], [1, 0], [0, 0]);
    }
  }
  // expansion joints and pillars
  every(24, 6, (t) => {
    if (t < 0 || t >= L) return;
    const h = yAt(t);
    if (h < 0.3) return;
    strip("paint", t, Math.min(L, t + 0.12), -hw, hw, 0.075, col(0x4a4640));
    if (h < 2.4) return;
    const offs = s.w > 11 ? [-hw * 0.55, hw * 0.55] : [0];
    let placed = false;
    for (const o of offs) {
      const [px, pz] = at(t, o);
      if (covered(s, px, pz, 1.1, (q) => q < h - 2)) continue;
      b.add("concrete", UNIT.cyl, mx(px, (h - 0.9) / 2, pz, 0, 0.75, h - 0.9, 0.75), CONC);
      // painted lower band, as on Lahore's flyovers
      b.add("plain", UNIT.cyl, mx(px, 0.6, pz, 0, 0.77, 1.2, 0.77), col(0x1f7a48));
      addWall(px - 0.55, pz, px + 0.55, pz, Math.max(1, h - 1.5));
      placed = true;
    }
    if (placed) {
      const [px, pz] = at(t, 0);
      b.add("concrete", UNIT.box, mx(px, h - 1.15, pz, ry, s.w * 0.92, 0.55, 1.5), CONC);
    }
  });
}
