import * as THREE from "three";
import { Batch, UNIT, mx, col } from "./geom";

/** Shared state while one city block is being assembled. */
export interface Ctx {
  b: Batch;
  /** small detail, hidden at distance */
  d: Batch;
  rand: () => number;
  wires: number[];
  lamps: THREE.Vector3[];
  signs: THREE.Mesh[];
  addWall: (ax: number, az: number, bx: number, bz: number, h: number, y0?: number) => void;
}

export const W = col(0xffffff), DARK = col(0x222222), WOOD = col(0x6b4a2f), TRUNK = col(0x5c4634), STEEL = col(0x8b9094), CONC = col(0xc9c2b4);
const C = (list: number[]) => list.map((h) => col(h));
const CLOTH = C([0xf1ede4, 0x2f4858, 0x6b705c, 0xc9184a, 0x0a9396, 0x1d3557, 0xddd5c3, 0x444444, 0xee9b00, 0x7b2cbf, 0x2d6a4f, 0xd00000]);
const SKIN = C([0xb98058, 0xa56e47, 0xc99670, 0x8d5a3a]);
const BRIGHT = C([0xe63946, 0x1d7874, 0xf4a261, 0x457b9d, 0xffd166, 0x06d6a0, 0xef476f]);
const LEAF = C([0xcfe0b0, 0xffffff, 0xb8d0a0]);
export const pick = <T,>(r: () => number, a: T[]) => a[(r() * a.length) | 0];

/** low-poly bystander; y is the floor they stand on */
export function person(b: Batch, rand: () => number, x: number, y: number, z: number, ry: number, sit = false) {
  const c = Math.cos(ry), s = Math.sin(ry);
  const at = (lx: number, lz: number) => [x + lx * c + lz * s, z - lx * s + lz * c] as const;
  const shirt = pick(rand, CLOTH), pant = rand() < 0.5 ? shirt : pick(rand, CLOTH);
  const hip = sit ? 0.5 : 0.82;
  for (const k of [-0.1, 0.1]) {
    if (sit) {
      const [tx, tz] = at(k, 0.2);
      b.add("plain", UNIT.box, mx(tx, y + hip, tz, ry, 0.13, 0.13, 0.42), pant);
      const [sx, sz] = at(k, 0.4);
      b.add("plain", UNIT.box, mx(sx, y + 0.25, sz, ry, 0.11, 0.5, 0.11), pant);
    } else {
      const [lx, lz] = at(k, 0);
      b.add("plain", UNIT.box, mx(lx, y + 0.41, lz, ry, 0.13, 0.82, 0.13), pant);
    }
  }
  b.add("plain", UNIT.cyl8, mx(x, y + hip + 0.34, z, ry, 0.23, 0.68, 0.17), shirt);
  for (const k of [-0.28, 0.28]) {
    const [ax, az] = at(k, 0.02);
    b.add("plain", UNIT.box, mx(ax, y + hip + 0.33, az, ry, 0.09, 0.6, 0.09), shirt);
  }
  b.add("plain", UNIT.blob, mx(x, y + hip + 0.85, z, ry, 0.14, 0.16, 0.14), pick(rand, SKIN));
  b.add("plain", UNIT.blob, mx(x - s * 0.03, y + hip + 0.93, z - c * 0.03, ry, 0.15, 0.11, 0.15), DARK);
}

export function tree(cx: Ctx, x: number, z: number, palm = false) {
  const { b, rand } = cx;
  const s = 0.8 + rand() * 0.6;
  if (palm) {
    b.add("plain", UNIT.cyl8, mx(x, 3.5 * s, z, 0, 0.2, 7 * s, 0.2), TRUNK);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * 6.283;
      b.add("leaf", UNIT.cone, mx(x + Math.cos(a) * 1.3, 7 * s - 0.1, z + Math.sin(a) * 1.3, -a, 0.12, 3.1, 0.6, 0, -1.85), W);
    }
  } else {
    b.add("plain", UNIT.cyl8, mx(x, 1.6 * s, z, 0, 0.26 * s, 3.2 * s, 0.26 * s), TRUNK);
    const tint = pick(rand, LEAF);
    b.add("leaf", UNIT.blob, mx(x, 4.3 * s, z, rand() * 6, 2.3 * s, 1.8 * s, 2.3 * s), tint);
    b.add("leaf", UNIT.blob, mx(x + 1.1 * s, 3.8 * s, z + 0.5, rand() * 6, 1.5 * s, 1.2 * s, 1.5 * s), tint);
    b.add("leaf", UNIT.blob, mx(x - 0.8 * s, 5.2 * s, z - 0.6, rand() * 6, 1.6 * s, 1.3 * s, 1.6 * s), tint);
    // whitewashed, red-banded trunk the way the PHA paints them
    b.add("plain", UNIT.cyl8, mx(x, 0.5, z, 0, 0.28 * s, 1, 0.28 * s), col(0xe8e4d8));
    b.add("plain", UNIT.cyl8, mx(x, 1.05, z, 0, 0.285 * s, 0.16, 0.285 * s), col(0xa33a2a));
  }
  cx.addWall(x - 0.3, z, x + 0.3, z, 3);
}

/** thela: fruit / chaat cart with its vendor */
export function cart(cx: Ctx, x: number, z: number, ry: number) {
  const { d, rand } = cx;
  const c = Math.cos(ry), s = Math.sin(ry);
  d.add("plain", UNIT.box, mx(x, 0.85, z, ry, 1, 0.16, 1.8), WOOD);
  for (const [dx, dz] of [[-0.55, -0.5], [0.55, -0.5], [-0.55, 0.6], [0.55, 0.6]])
    d.add("metal", UNIT.cyl8, mx(x + dx * c + dz * s, 0.4, z - dx * s + dz * c, ry, 0.4, 0.09, 0.4, 0, Math.PI / 2), DARK);
  const fruit = col(pick(rand, [0xff8c00, 0xd62828, 0xf6e05e, 0x6ab04c, 0x8e44ad]));
  for (let i = 0; i < 9; i++) {
    const lx = (rand() - 0.5) * 0.7, lz = (rand() - 0.5) * 1.4;
    d.add("plain", UNIT.blob, mx(x + lx * c + lz * s, 1.02 + rand() * 0.14, z - lx * s + lz * c, 0, 0.18, 0.18, 0.18), fruit);
  }
  d.add("metal", UNIT.cyl8, mx(x, 1.6, z, 0, 0.03, 1.5, 0.03), DARK);
  d.add("plain", UNIT.cone, mx(x, 2.45, z, 0, 1.3, 0.45, 1.3), pick(rand, BRIGHT));
  person(d, rand, x - s * 1.35, 0.1, z - c * 1.35, ry);
  cx.addWall(x - 0.5, z, x + 0.5, z, 2);
}

/** roadside chai dhaba: charpoys, stools, a kettle stove and customers */
export function dhaba(cx: Ctx, x: number, z: number, ry: number) {
  const { d, rand } = cx;
  const c = Math.cos(ry), s = Math.sin(ry);
  const at = (lx: number, lz: number) => [x + lx * c + lz * s, z - lx * s + lz * c] as const;
  d.add("metal", UNIT.box, mx(x, 0.45, z, ry, 0.7, 0.9, 0.7), STEEL);
  d.add("metal", UNIT.sphere, mx(x, 1.05, z, ry, 0.18, 0.15, 0.18), col(0xc9a227));
  for (const lz of [-1.6, 1.6]) {
    const [tx, tz] = at(0, lz);
    d.add("plain", UNIT.box, mx(tx, 0.5, tz, ry, 0.7, 0.06, 0.9), WOOD);
    d.add("metal", UNIT.cyl8, mx(tx, 0.25, tz, 0, 0.05, 0.5, 0.05), DARK);
    for (const k of [-0.65, 0.65]) {
      const [px, pz] = at(k, lz);
      d.add("plain", UNIT.box, mx(px, 0.42, pz, ry, 0.36, 0.05, 0.36), col(0x8a5a33));
      if (rand() < 0.75) person(d, rand, px, 0.02, pz, ry + (k < 0 ? Math.PI / 2 : -Math.PI / 2), true);
    }
  }
  d.add("plain", UNIT.box, mx(x, 2.7, z, ry, 1.9, 0.08, 4.6), pick(rand, BRIGHT));
  for (const [a, b] of [[-0.9, -2.2], [0.9, -2.2], [-0.9, 2.2], [0.9, 2.2]]) {
    const [px, pz] = at(a, b);
    d.add("metal", UNIT.cyl8, mx(px, 1.35, pz, 0, 0.04, 2.7, 0.04), DARK);
  }
  cx.addWall(x - 0.5, z, x + 0.5, z, 2);
}

/** paan / cigarette khokha */
export function kiosk(cx: Ctx, x: number, z: number, ry: number) {
  const { d, rand } = cx;
  const paint = pick(rand, BRIGHT);
  d.add("plain", UNIT.box, mx(x, 1.05, z, ry, 1.2, 2.1, 1.5), paint);
  d.add("plain", UNIT.box, mx(x, 2.2, z, ry, 1.8, 0.1, 1.9), col(0x2b2b2b));
  d.add("neon", UNIT.box, mx(x, 2.45, z, ry, 0.08, 0.38, 1.7), pick(rand, BRIGHT));
  const s = Math.cos(ry), t = Math.sin(ry);
  for (let i = 0; i < 6; i++) {
    const lz = (i - 2.5) * 0.2;
    d.add("plain", UNIT.box, mx(x + 0.63 * s + lz * t, 1.4, z - 0.63 * t + lz * s, ry, 0.08, 0.32, 0.14), pick(rand, BRIGHT));
  }
  cx.addWall(x - 0.6, z, x + 0.6, z, 2.2);
}

export function parkedBike(cx: Ctx, x: number, z: number, ry: number) {
  const { d, rand } = cx;
  const c = Math.cos(ry), s = Math.sin(ry);
  for (const k of [-0.62, 0.62]) d.add("plain", UNIT.torus, mx(x + s * k, 0.3, z + c * k, ry + Math.PI / 2, 0.27, 0.27, 0.3), DARK);
  d.add("metal", UNIT.box, mx(x, 0.52, z, ry, 0.2, 0.22, 1.0), pick(rand, [col(0xb91c1c), col(0x111111), col(0x1d4ed8)]));
  d.add("plain", UNIT.box, mx(x - s * 0.18, 0.72, z - c * 0.18, ry, 0.22, 0.1, 0.65), DARK);
  d.add("metal", UNIT.box, mx(x + s * 0.55, 0.92, z + c * 0.55, ry, 0.62, 0.05, 0.05), STEEL);
}

export function bench(b: Batch, x: number, y: number, z: number, ry: number) {
  const c = Math.cos(ry), s = Math.sin(ry);
  b.add("plain", UNIT.box, mx(x, y + 0.45, z, ry, 0.5, 0.07, 1.6), WOOD);
  b.add("plain", UNIT.box, mx(x - 0.26 * c, y + 0.8, z + 0.26 * s, ry, 0.06, 0.4, 1.6), WOOD);
  for (const k of [-0.65, 0.65]) b.add("metal", UNIT.box, mx(x + s * k, y + 0.22, z + c * k, ry, 0.45, 0.44, 0.07), DARK);
}

export function bin(b: Batch, x: number, z: number) {
  b.add("plain", UNIT.cyl8, mx(x, 0.55, z, 0, 0.28, 0.9, 0.28), col(0x1f7a48));
  b.add("plain", UNIT.cyl8, mx(x, 1.03, z, 0, 0.31, 0.07, 0.31), DARK);
}

/** bunting or washing strung across a narrow lane */
export function lineAcross(cx: Ctx, ax: number, az: number, bx: number, bz: number, h: number, laundry: boolean) {
  const { d, rand, wires } = cx;
  wires.push(ax, h, az, (ax + bx) / 2, h - 0.35, (az + bz) / 2, (ax + bx) / 2, h - 0.35, (az + bz) / 2, bx, h, bz);
  const L = Math.hypot(bx - ax, bz - az), n = Math.floor(L / (laundry ? 1 : 0.6));
  const ry = Math.atan2(bx - ax, bz - az);
  for (let i = 1; i < n; i++) {
    const t = i / n, y = h - 0.35 * (1 - Math.abs(t - 0.5) * 2);
    const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
    if (laundry) d.add("plain", UNIT.box, mx(x, y - 0.45, z, ry, 0.03, 0.55 + rand() * 0.35, 0.55), pick(rand, CLOTH));
    else d.add("plain", UNIT.cone, mx(x, y - 0.16, z, ry, 0.04, 0.3, 0.17, Math.PI), pick(rand, BRIGHT));
  }
}

export function fountain(b: Batch, x: number, z: number) {
  b.add("marble", UNIT.cyl, mx(x, 0.3, z, 0, 3.2, 0.6, 3.2), W);
  b.add("water", UNIT.cyl, mx(x, 0.62, z, 0, 2.9, 0.04, 2.9), col(0x3d8a9a));
  b.add("marble", UNIT.cyl8, mx(x, 1.2, z, 0, 0.35, 1.3, 0.35), W);
  b.add("marble", UNIT.cyl, mx(x, 1.9, z, 0, 1.1, 0.18, 1.1), W);
  b.add("water", UNIT.cone, mx(x, 2.6, z, 0, 0.18, 1.3, 0.18), col(0xbfe6ef));
}

export function flowerBed(b: Batch, rand: () => number, x: number, z: number) {
  b.add("brick", UNIT.cyl8, mx(x, 0.14, z, 0, 1.5, 0.28, 1.5), W);
  const tint = pick(rand, BRIGHT);
  for (let i = 0; i < 9; i++) {
    const a = rand() * 6.28, r = rand() * 1.15;
    b.add("leaf", UNIT.blob, mx(x + Math.cos(a) * r, 0.36, z + Math.sin(a) * r, a, 0.22, 0.2, 0.22), i % 2 ? tint : W);
  }
}
