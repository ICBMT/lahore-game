import * as THREE from "three";
import { Batch, Mats, UNIT, mx, col } from "./geom";

export type VType = "mehran" | "corolla" | "bolan" | "rickshaw" | "bike" | "truck" | "bus" | "metro" | "police" | "qingqi" | "tanga";

export interface VSpec { name: string; len: number; wid: number; mass: number; accel: number; top: number; grip: number; steer: number; colors: number[]; wheels: [number, number, number][] }
const car4 = (x: number, zf: number, zr: number, r: number): [number, number, number][] => [[x, r, zf], [-x, r, zf], [x, r, zr], [-x, r, zr]];

export const SPECS: Record<VType, VSpec> = {
  mehran: { name: "Suzuki Mehran", len: 3.4, wid: 1.5, mass: 700, accel: 6.5, top: 33, grip: 7, steer: 0.6, colors: [0xf4f4f4, 0x9aa4ab, 0xb02a2a, 0x2b4c7e, 0x1f1f1f], wheels: car4(0.68, 1.1, -1.05, 0.29) },
  corolla: { name: "Toyota Corolla", len: 4.6, wid: 1.8, mass: 1300, accel: 9, top: 52, grip: 8.5, steer: 0.55, colors: [0xf6f6f6, 0x101114, 0xbfc3c7, 0x6b0f1a, 0x26364f], wheels: car4(0.82, 1.45, -1.35, 0.33) },
  police: { name: "Punjab Police", len: 4.6, wid: 1.8, mass: 1500, accel: 10, top: 50, grip: 9, steer: 0.58, colors: [0xf6f6f6], wheels: car4(0.82, 1.45, -1.35, 0.34) },
  bolan: { name: "Suzuki Bolan", len: 3.4, wid: 1.5, mass: 850, accel: 5.5, top: 29, grip: 6.5, steer: 0.6, colors: [0xf2f2f2, 0x8a1c1c, 0x274c77], wheels: car4(0.68, 1.15, -1.1, 0.29) },
  rickshaw: { name: "Auto Rickshaw", len: 2.7, wid: 1.35, mass: 420, accel: 5, top: 19, grip: 6, steer: 0.75, colors: [0x14804a, 0x1d6fb8, 0xf2c200], wheels: [[0, 0.24, 1.05], [0.62, 0.24, -0.85], [-0.62, 0.24, -0.85]] },
  qingqi: { name: "Chingchi", len: 3.1, wid: 1.4, mass: 480, accel: 4.2, top: 17, grip: 6, steer: 0.7, colors: [0x1d4ed8, 0xb91c1c, 0x15803d], wheels: [[0, 0.3, 1.3], [0.65, 0.28, -0.9], [-0.65, 0.28, -0.9]] },
  bike: { name: "Honda CD 70", len: 1.9, wid: 0.65, mass: 170, accel: 8.5, top: 31, grip: 9, steer: 0.62, colors: [0xb91c1c, 0x111111, 0x1d3f8f], wheels: [[0, 0.3, 0.66], [0, 0.3, -0.62]] },
  truck: { name: "Jingle Truck", len: 7.6, wid: 2.5, mass: 6000, accel: 3.4, top: 24, grip: 6, steer: 0.5, colors: [0xc62828, 0x1565c0, 0x2e7d32], wheels: [[1.1, 0.55, 2.6], [-1.1, 0.55, 2.6], [1.1, 0.55, -1.5], [-1.1, 0.55, -1.5], [1.1, 0.55, -2.8], [-1.1, 0.55, -2.8]] },
  bus: { name: "Speedo Bus", len: 9, wid: 2.5, mass: 7000, accel: 3, top: 22, grip: 7, steer: 0.5, colors: [0xe4572e], wheels: car4(1.15, 3, -2.8, 0.5) },
  metro: { name: "Metrobus", len: 14, wid: 2.6, mass: 12000, accel: 2.5, top: 22, grip: 8, steer: 0.45, colors: [0xc8102e], wheels: car4(1.2, 4.8, -4.6, 0.52) },
  tanga: { name: "Tanga", len: 4, wid: 1.5, mass: 500, accel: 2, top: 7, grip: 8, steer: 0.7, colors: [0x7a4a24], wheels: [[0.8, 0.65, -0.8], [-0.8, 0.65, -0.8]] },
};

const BLACK = col(0x141414), TYRE = col(0x151515), CHROME = col(0xd8dde0), GLASS = col(0x22313c), HEAD = col(0xfff3c4), TAIL = col(0xff2a1a), W = col(0xffffff),
  SKIN = col(0xb98058), SEAT = col(0x2a2220);

let vmats: Mats;
export function initVehicleMats(m: Mats) {
  vmats = m;
  const add = (k: string, mat: THREE.Material) => m.map.set(k, mat);
  add("vpaint", new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.2 }));
  add("vglass", new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.03, metalness: 0.9, envMapIntensity: 1.7 }));
  add("vmatte", new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));
  add("vchrome", new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.18, metalness: 1 }));
  const head = new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xfff0c0, emissiveIntensity: 0.2 });
  const tail = new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xff1500, emissiveIntensity: 0.3 });
  add("vhead", head); add("vtail", tail);
  m.night.push({ m: head, k: 4 }, { m: tail, k: 2 });
}

function extrudeSide(b: Batch, key: string, pts: [number, number][], width: number, c: THREE.Color, bevel = 0.07) {
  // profile in (z,y), extruded across x
  const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: width - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 6 });
  g.translate(0, 0, -(width - bevel * 2) / 2);
  g.rotateY(-Math.PI / 2);
  g.computeVertexNormals();
  b.add(key, g, new THREE.Matrix4(), c);
  g.dispose();
}

const box = (b: Batch, k: string, x: number, y: number, z: number, w: number, h: number, d: number, c: THREE.Color, rx = 0, rz = 0, ry = 0) =>
  b.add(k, UNIT.box, mx(x, y, z, ry, w, h, d, rx, rz), c);
const ball = (b: Batch, k: string, x: number, y: number, z: number, r: number, c: THREE.Color, sy = 1) => b.add(k, UNIT.sphere, mx(x, y, z, 0, r, r * sy, r), c);
const rod = (b: Batch, k: string, a: number[], e: number[], r: number, c: THREE.Color) => {
  const d = new THREE.Vector3(e[0] - a[0], e[1] - a[1], e[2] - a[2]);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
  const m = new THREE.Matrix4().compose(new THREE.Vector3((a[0] + e[0]) / 2, (a[1] + e[1]) / 2, (a[2] + e[2]) / 2), q, new THREE.Vector3(r, d.length(), r));
  b.add(k, UNIT.cyl8, m, c);
};

export function wheel(b: Batch, x: number, y: number, z: number, r: number, width = r * 0.65) {
  b.add("vmatte", UNIT.cyl, mx(x, y, z, 0, r * 0.95, width, r * 0.95, 0, Math.PI / 2), TYRE);
  for (const k of [-1, 1]) b.add("vmatte", UNIT.torus, mx(x + (k * width) / 2.4, y, z, Math.PI / 2, r * 0.82, r * 0.82, r * 0.6), TYRE);
  const s = x >= 0 ? 1 : -1;
  b.add("vchrome", UNIT.cyl, mx(x + s * (width / 2 + 0.005), y, z, 0, r * 0.6, 0.03, r * 0.6, 0, Math.PI / 2), CHROME);
  for (let i = 0; i < 5; i++) box(b, "vmatte", x + s * (width / 2 + 0.025), y + Math.cos(i * 1.257) * r * 0.32, z + Math.sin(i * 1.257) * r * 0.32, 0.02, r * 0.16, r * 0.16, BLACK, i * 1.257);
}

/** seated rider / passenger */
function sitter(b: Batch, x: number, y: number, z: number, shirt: THREE.Color, dupatta = false) {
  const leg = dupatta ? shirt : col(0xdad4c6);
  box(b, "vmatte", x, y + 0.35, z, 0.38, 0.58, 0.25, shirt, 0.12);
  ball(b, "vmatte", x, y + 0.84, z + 0.04, 0.14, SKIN, 1.15);
  ball(b, "vmatte", x, y + 0.9, z + 0.01, 0.15, dupatta ? shirt : BLACK, 0.9);
  for (const k of [-1, 1]) {
    rod(b, "vmatte", [x + k * 0.11, y + 0.1, z], [x + k * 0.17, y + 0.08, z + 0.42], 0.085, leg);
    rod(b, "vmatte", [x + k * 0.17, y + 0.08, z + 0.42], [x + k * 0.19, y - 0.34, z + 0.48], 0.07, leg);
    rod(b, "vmatte", [x + k * 0.22, y + 0.55, z], [x + k * 0.2, y + 0.3, z + 0.4], 0.055, shirt);
  }
}

function buildBody(type: VType, color: number, rider: boolean, v: number) {
  const b = new Batch();
  const P = col(color);
  const spec = SPECS[type];
  const hw = spec.wid / 2;
  const lights = (zf: number, zr: number, y: number, x: number) => {
    for (const k of [-1, 1]) {
      box(b, "vhead", k * x, y, zf, 0.28, 0.14, 0.05, HEAD);
      box(b, "vtail", k * x, y + 0.08, zr, 0.25, 0.16, 0.05, TAIL);
    }
    box(b, "vmatte", 0, y - 0.2, zr - 0.01, 0.42, 0.13, 0.02, col(0xf2e14c));
    box(b, "vmatte", 0, y - 0.22, zf + 0.01, 0.42, 0.13, 0.02, col(0xf2f2f2));
  };
  const carLike = (belly: [number, number][], cabin: [number, number][], glass: [number, number][], roofZ: [number, number], roofY: number) => {
    extrudeSide(b, "vpaint", belly, spec.wid, P, 0.1);
    extrudeSide(b, "vpaint", cabin, spec.wid - 0.16, P, 0.08);
    extrudeSide(b, "vglass", glass, spec.wid - 0.1, GLASS, 0.02);
    box(b, "vpaint", 0, roofY, (roofZ[0] + roofZ[1]) / 2, spec.wid - 0.2, 0.07, Math.abs(roofZ[0] - roofZ[1]), P);
    for (const k of [-1, 1]) {
      box(b, "vpaint", k * (hw - 0.05), (roofY + 0.9) / 2, (roofZ[0] + roofZ[1]) / 2, 0.04, roofY - 0.9, 0.09, P);
      box(b, "vpaint", k * (hw + 0.1), 0.98, glass[glass.length - 1][0] - 0.1, 0.18, 0.11, 0.12, P);
      box(b, "vchrome", k * (hw + 0.004), 0.82, -0.1, 0.02, 0.04, 0.18, CHROME);
    }
    for (const [x, , z] of spec.wheels) b.add("vmatte", UNIT.cyl, mx(x * 1.01, spec.wheels[0][1], z, 0, spec.wheels[0][1] * 1.17, 0.2, spec.wheels[0][1] * 1.17, 0, Math.PI / 2), BLACK);
  };

  if (type === "mehran") {
    carLike(
      [[-1.68, 0.3], [1.66, 0.3], [1.7, 0.62], [1.55, 0.8], [0.75, 0.9], [-1.66, 0.92], [-1.72, 0.55]],
      [[-1.64, 0.9], [0.78, 0.9], [0.3, 1.45], [-1.45, 1.47]],
      [[-1.55, 0.97], [0.65, 0.97], [0.27, 1.39], [-1.42, 1.4]],
      [0.28, -1.45], 1.48,
    );
    lights(1.79, -1.81, 0.62, 0.5);
    box(b, "vmatte", 0, 0.42, 1.76, 1.45, 0.16, 0.14, BLACK); box(b, "vmatte", 0, 0.42, -1.76, 1.45, 0.16, 0.14, BLACK);
  } else if (type === "corolla" || type === "police") {
    carLike(
      [[-2.25, 0.34], [2.2, 0.34], [2.3, 0.58], [2.15, 0.78], [1.05, 0.93], [-1.55, 0.96], [-2.22, 0.9], [-2.3, 0.6]],
      [[-1.65, 0.92], [1.12, 0.92], [0.35, 1.44], [-0.75, 1.45]],
      [[-1.5, 0.98], [0.95, 0.98], [0.32, 1.39], [-0.72, 1.4]],
      [0.38, -0.78], 1.46,
    );
    lights(2.38, -2.39, 0.66, 0.6);
    box(b, "vmatte", 0, 0.5, 2.37, 0.8, 0.18, 0.06, BLACK); box(b, "vchrome", 0, 0.7, 2.37, 0.55, 0.07, 0.05, CHROME);
    if (type === "police") {
      for (const k of [-1, 1]) {
        box(b, "vpaint", k * (hw + 0.012), 0.68, -0.05, 0.02, 0.34, 2.1, col(0x123a7a));
        box(b, "vmatte", k * (hw + 0.028), 0.72, -0.05, 0.01, 0.08, 1.8, col(0xd62828));
      }
      box(b, "vmatte", 0, 1.55, -0.2, 1.1, 0.08, 0.3, BLACK);
    }
  } else if (type === "bolan") {
    carLike(
      [[-1.65, 0.32], [1.68, 0.32], [1.72, 0.8], [1.6, 1.0], [-1.68, 1.02]],
      [[-1.66, 1.0], [1.62, 1.0], [1.3, 1.82], [-1.62, 1.84]],
      [[-1.5, 1.1], [1.54, 1.1], [1.3, 1.7], [-1.48, 1.72]],
      [1.28, -1.62], 1.86,
    );
    box(b, "vpaint", 0, 1.4, -0.3, 1.5, 0.75, 0.1, P); box(b, "vpaint", 0, 1.4, 0.6, 1.5, 0.75, 0.08, P);
    lights(1.79, -1.76, 0.68, 0.52);
    for (let i = -1; i <= 1; i++) box(b, "vchrome", i * 0.55, 1.95, 0, 0.04, 0.04, 2.4, CHROME);
    if (v % 2) for (let i = 0; i < 3; i++) box(b, "vmatte", 0, 2.1, -0.8 + i * 0.7, 1.1, 0.25, 0.55, col([0x8d6e48, 0x3e6b8c, 0xa33b3b][i]));
  } else if (type === "rickshaw") {
    extrudeSide(b, "vpaint", [[-1.3, 0.3], [0.55, 0.3], [1.15, 0.55], [1.25, 0.95], [0.95, 1.0], [0.5, 0.62], [-0.55, 0.62], [-0.6, 0.98], [-1.3, 1.0]], 1.3, P, 0.06);
    extrudeSide(b, "vmatte", [[-1.34, 1.55], [-1.3, 1.82], [-0.9, 1.93], [0.6, 1.92], [1.02, 1.7], [0.9, 1.62], [-1.2, 1.64]], 1.34, col(0x171717), 0.05);
    box(b, "vmatte", 0, 1.3, -1.28, 1.28, 0.65, 0.06, BLACK); box(b, "vglass", 0, 1.38, -1.32, 0.5, 0.25, 0.02, GLASS);
    box(b, "vglass", 0, 1.34, 0.98, 1.0, 0.55, 0.03, GLASS, -0.18);
    for (const k of [-1, 1]) { rod(b, "vchrome", [k * 0.6, 0.95, 0.95], [k * 0.62, 1.65, 0.92], 0.025, CHROME); rod(b, "vchrome", [k * 0.62, 0.95, -0.55], [k * 0.63, 1.65, -0.6], 0.025, CHROME); }
    box(b, "vmatte", 0, 0.82, -0.85, 1.1, 0.14, 0.45, SEAT);
    for (let i = -2; i <= 2; i++) box(b, "vmatte", i * 0.24, 0.75, -1.37, 0.16, 0.16, 0.02, col([0xffd166, 0xef476f, 0x06d6a0, 0xf8f9fa, 0x118ab2][i + 2]), 0, 0.78);
    box(b, "vhead", 0, 0.85, 1.29, 0.2, 0.16, 0.06, HEAD);
    for (const k of [-1, 1]) box(b, "vtail", k * 0.5, 0.8, -1.37, 0.14, 0.12, 0.03, TAIL);
    if (rider) { sitter(b, 0, 0.66, 0.35, col(0x8a8f7a)); if (v % 2) sitter(b, -0.25, 0.9, -0.85, col(0x7a2f52), true); }
  } else if (type === "bike" || type === "qingqi") {
    const z = type === "qingqi" ? 0.65 : 0;
    extrudeSide(b, "vpaint", [[z + 0.02, 0.66], [z + 0.4, 0.68], [z + 0.45, 0.86], [z + 0.12, 0.9]], 0.3, P, 0.04);
    box(b, "vmatte", 0, 0.76, z - 0.26, 0.24, 0.12, 0.75, SEAT);
    box(b, "vpaint", 0, 0.6, z - 0.55, 0.2, 0.16, 0.45, P);
    box(b, "vchrome", 0, 0.42, z + 0.05, 0.26, 0.3, 0.36, col(0x8a8f93));
    rod(b, "vchrome", [0.17, 0.3, z + 0.05], [0.18, 0.33, z - 0.85], 0.045, CHROME);
    for (const k of [-1, 1]) {
      rod(b, "vchrome", [k * 0.09, 0.3, z + 0.66], [k * 0.08, 1.02, z + 0.42], 0.025, CHROME);
      rod(b, "vchrome", [k * 0.08, 0.3, z - 0.62], [k * 0.08, 0.72, z - 0.55], 0.025, CHROME);
    }
    rod(b, "vchrome", [-0.34, 1.05, z + 0.4], [0.34, 1.05, z + 0.4], 0.02, CHROME);
    box(b, "vpaint", 0, 0.94, z + 0.52, 0.22, 0.2, 0.16, P);
    box(b, "vhead", 0, 0.94, z + 0.61, 0.14, 0.12, 0.02, HEAD);
    box(b, "vtail", 0, 0.66, z - 0.83, 0.14, 0.08, 0.04, TAIL);
    box(b, "vpaint", 0, 0.66, z + 0.66, 0.14, 0.04, 0.44, P, 0.15);
    if (rider) {
      sitter(b, 0, 0.78, z - 0.08, col([0xd9d2c3, 0x33526e, 0x555b48, 0x222222][v % 4]));
      if (v % 3 === 1 && type === "bike") sitter(b, 0.04, 0.8, z - 0.5, col([0x9d2449, 0x0f766e, 0x6d28d9][v % 3]), true);
    }
    if (type === "qingqi") {
      box(b, "vpaint", 0, 0.55, -0.9, 1.3, 0.1, 1.25, P);
      for (const k of [-1, 1]) { box(b, "vpaint", k * 0.66, 0.8, -0.9, 0.06, 0.4, 1.25, P); rod(b, "vchrome", [k * 0.64, 0.8, -0.35], [k * 0.64, 1.8, -0.35], 0.025, CHROME); rod(b, "vchrome", [k * 0.64, 0.8, -1.45], [k * 0.64, 1.8, -1.45], 0.025, CHROME); }
      box(b, "art", 0, 0.8, -1.52, 1.3, 0.5, 0.05, W);
      box(b, "vmatte", 0, 0.82, -0.9, 1.1, 0.2, 0.3, SEAT);
      box(b, "vpaint", 0, 1.85, -0.9, 1.4, 0.08, 1.4, P);
      if (rider) for (const k of [-0.33, 0.33]) sitter(b, k, 0.92, -1.0, col(v % 2 ? 0x4b6584 : 0xa55eea), k > 0);
    }
  } else if (type === "truck") {
    box(b, "vmatte", 0, 0.85, -0.2, 1.8, 0.3, 7.2, BLACK);
    extrudeSide(b, "vpaint", [[1.9, 0.9], [3.7, 0.9], [3.75, 2.1], [3.55, 2.95], [1.9, 2.98]], 2.45, P, 0.08);
    box(b, "vglass", 0, 2.45, 3.66, 2.1, 0.7, 0.05, GLASS, -0.2);
    for (const k of [-1, 1]) box(b, "vglass", k * 1.235, 2.4, 2.9, 0.03, 0.65, 0.9, GLASS);
    box(b, "art", 0, 3.45, 3.0, 2.5, 0.95, 1.5, W);
    b.add("art", UNIT.cyl, mx(0, 3.9, 3.0, 0, 0.45, 2.5, 0.75, 0, Math.PI / 2), W);
    for (const k of [-1, 1]) {
      box(b, "art", k * 1.24, 2.1, -1.0, 0.1, 2.0, 5.4, W);
      for (let i = 0; i < 12; i++) rod(b, "vchrome", [k * 1.27, 0.85, -3.6 + i * 0.47], [k * 1.27, 0.5, -3.6 + i * 0.47], 0.02, CHROME);
    }
    box(b, "art", 0, 2.1, -3.72, 2.5, 2.0, 0.1, W);
    box(b, "vpaint", 0, 3.2, -1.0, 2.6, 0.14, 5.5, col(0xf2c200));
    for (let i = 0; i < 8; i++) ball(b, "vmatte", (i % 2 ? 0.45 : -0.45), 3.5, -3.3 + i * 0.6, 0.65, col(0xc7b08a), 0.6);
    box(b, "vchrome", 0, 1.0, 3.84, 2.5, 0.35, 0.18, CHROME);
    lights(3.83, -3.8, 1.4, 0.85);
  } else if (type === "bus" || type === "metro") {
    const L = spec.len / 2;
    extrudeSide(b, "vpaint", [[-L, 0.45], [L - 0.1, 0.45], [L, 1.2], [L - 0.15, 2.95], [L - 0.6, 3.15], [-L + 0.3, 3.15], [-L, 2.9]], spec.wid, P, 0.1);
    for (const k of [-1, 1]) {
      box(b, "vglass", k * (hw + 0.008), 2.05, -0.2, 0.02, 1.0, spec.len - 1.5, GLASS);
      for (let z = -L + 1; z < L - 1; z += 1.5) box(b, "vpaint", k * (hw + 0.02), 2.05, z, 0.02, 1.0, 0.1, P);
      box(b, "vpaint", k * (hw + 0.016), 1.3, 0, 0.02, 0.16, spec.len - 0.4, W);
    }
    box(b, "vglass", 0, 2.0, L + 0.02, spec.wid - 0.3, 1.3, 0.04, GLASS, -0.08);
    box(b, "vmatte", 0, 3.28, -0.5, 1.8, 0.28, spec.len * 0.55, col(0xdddddd));
    box(b, "vhead", 0, 2.88, L - 0.06, 1.4, 0.22, 0.05, col(0xffaa00));
    lights(L + 0.04, -L - 0.1, 0.85, 0.85);
  } else if (type === "tanga") {
    box(b, "vpaint", 0, 1.05, -0.8, 1.4, 0.12, 1.5, P);
    for (const k of [-1, 1]) { box(b, "art", k * 0.7, 1.32, -0.8, 0.06, 0.45, 1.5, W); rod(b, "vmatte", [k * 0.45, 1.0, -0.1], [k * 0.35, 1.0, 1.6], 0.035, col(0x5a3a1e)); rod(b, "vmatte", [k * 0.65, 1.1, -1.4], [k * 0.65, 2.3, -1.4], 0.03, BLACK); }
    box(b, "vpaint", 0, 2.32, -0.9, 1.55, 0.07, 1.5, col(0x1b4332));
    const H = col(0x6e4628);
    b.add("vmatte", UNIT.sphere, mx(0, 1.15, 1.35, 0, 0.32, 0.38, 0.75), H);
    rod(b, "vmatte", [0, 1.3, 1.85], [0, 1.85, 2.2], 0.15, H);
    b.add("vmatte", UNIT.sphere, mx(0, 1.9, 2.32, 0, 0.14, 0.17, 0.33, 0.5), H);
    for (const x of [-0.2, 0.2]) for (const z of [0.85, 1.75]) rod(b, "vmatte", [x, 1.0, z], [x, 0.02, z + 0.05], 0.07, H);
    rod(b, "vmatte", [0, 1.3, 0.65], [0, 0.6, 0.45], 0.07, BLACK);
    box(b, "vmatte", 0, 2.2, 2.2, 0.08, 0.35, 0.08, col(0xe63946));
    if (rider) { sitter(b, 0, 1.15, -0.2, col(0x9a8c78)); sitter(b, 0.35, 1.15, -1.1, col(0x2d6a4f)); }
  }
  return b;
}

const cache = new Map<string, THREE.Group>();
export function vehicleMesh(type: VType, color: number, rider: boolean, variant: number) {
  const key = `${type}|${color}|${rider}|${variant % 6}`;
  let g = cache.get(key);
  if (!g) cache.set(key, (g = buildBody(type, color, rider, variant % 6).build(vmats)));
  const body = g.clone();
  const root = new THREE.Group();
  const tilt = new THREE.Group();
  tilt.add(body);
  root.add(tilt);
  const wheels: { pivot: THREE.Group; spin: THREE.Group; front: boolean }[] = [];
  for (const [x, y, z] of SPECS[type].wheels) {
    const wkey = `w|${y}|${x}|${type}`;
    let w = cache.get(wkey);
    if (!w) {
      const b = new Batch();
      wheel(b, x, 0, 0, y, type === "bike" ? 0.1 : type === "tanga" ? 0.09 : y * 0.65);
      w = b.build(vmats);
      w.children.forEach((m) => (m as THREE.Mesh).geometry.translate(-x, 0, 0));
      cache.set(wkey, w);
    }
    const pivot = new THREE.Group();
    pivot.position.set(x, y, z);
    const spin = w.clone();
    pivot.add(spin);
    root.add(pivot);
    wheels.push({ pivot, spin, front: z > 0 });
  }
  return { root, tilt, wheels };
}

/* ---------- on-foot characters ---------- */
export function makeHuman(shirt: number, pant: number, opts: { vest?: number; dupatta?: boolean; cap?: number } = {}) {
  const std = (c: number, r = 0.85) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
  const mShirt = std(shirt), mPant = std(pant), skin = std(0xb98058, 0.6), hair = std(0x15100c, 0.7), leather = std(0x5a3418, 0.5);
  const root = new THREE.Group();
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = root) => {
    const o = new THREE.Mesh(g, m);
    o.position.set(x, y, z);
    o.castShadow = true;
    parent.add(o);
    return o;
  };
  const torso = mesh(new THREE.CapsuleGeometry(0.19, 0.36, 6, 14), mShirt, 0, 1.24, 0);
  torso.scale.set(1.1, 1, 0.75);
  mesh(new THREE.CylinderGeometry(0.2, 0.27, 0.45, 14, 1, true), mShirt, 0, 0.9, 0).scale.z = 0.72;
  if (opts.vest !== undefined) {
    const v = mesh(new THREE.CylinderGeometry(0.215, 0.205, 0.46, 16, 1, true, 0.25, Math.PI * 2 - 0.5), std(opts.vest), 0, 1.27, 0);
    v.scale.set(1.08, 1, 0.82);
  }
  mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.1, 10), skin, 0, 1.6, 0);
  mesh(new THREE.SphereGeometry(0.135, 20, 16), skin, 0, 1.73, 0).scale.set(0.95, 1.12, 1);
  mesh(new THREE.SphereGeometry(0.147, 18, 12, 0, 6.283, 0, 1.55), hair, 0, 1.755, -0.012).rotation.x = -0.35;
  for (const k of [-1, 1]) mesh(new THREE.SphereGeometry(0.016, 8, 8), hair, k * 0.048, 1.755, 0.124);
  mesh(new THREE.ConeGeometry(0.022, 0.055, 8), skin, 0, 1.718, 0.138).rotation.x = 0.4;
  if (!opts.dupatta) {
    mesh(new THREE.BoxGeometry(0.095, 0.022, 0.025), hair, 0, 1.683, 0.127);
    mesh(new THREE.SphereGeometry(0.1, 14, 10, 0, 6.283, 1.7, 1.3), hair, 0, 1.705, 0.035);
  } else {
    const d = mesh(new THREE.SphereGeometry(0.175, 16, 12, 0, 6.283, 0, 1.9), std(opts.vest ?? 0xd6336c), 0, 1.74, -0.03);
    d.rotation.x = -0.55;
    mesh(new THREE.BoxGeometry(0.3, 0.7, 0.04), std(opts.vest ?? 0xd6336c), 0, 1.2, -0.17);
  }
  if (opts.cap !== undefined) mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.09, 16), std(opts.cap), 0, 1.86, 0);
  const limb = (x: number, y: number) => {
    const g = new THREE.Group();
    g.position.set(x, y, 0);
    root.add(g);
    return g;
  };
  const legs = [-1, 1].map((k) => {
    const g = limb(k * 0.11, 0.92);
    mesh(new THREE.CylinderGeometry(0.115, 0.065, 0.82, 10), mPant, 0, -0.41, 0, g);
    mesh(new THREE.BoxGeometry(0.11, 0.07, 0.25), leather, 0, -0.87, 0.05, g);
    return g;
  });
  const arms = [-1, 1].map((k) => {
    const g = limb(k * 0.25, 1.45);
    mesh(new THREE.CapsuleGeometry(0.058, 0.46, 4, 10), mShirt, k * 0.02, -0.27, 0, g);
    mesh(new THREE.SphereGeometry(0.047, 10, 8), skin, k * 0.02, -0.6, 0, g);
    return g;
  });
  return { root, legs, arms };
}
