import * as THREE from "three";
import { adj, nodeX, nodeY, nodeZ, nodeGrid, Edge, segDist, surfaceY } from "./data";
import { SPECS, VType, vehicleMesh } from "./models";
import type { World } from "./world";

const pick = <T,>(a: T[]) => a[(Math.random() * a.length) | 0];
export const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

export interface Controls { throttle: number; steer: number; handbrake: boolean }

export class Vehicle {
  spec;
  mesh!: ReturnType<typeof vehicleMesh>;
  x = 0; z = 0; y = 0; h = 0;
  vy = 0; slope = 0;
  vx = 0; vz = 0;
  steer = 0;
  health = 100;
  hasDriver: boolean;
  mode: "traffic" | "player" | "parked" | "police" | "flee" | "wreck" | "taxi";
  from = -1; to = -1; edge: Edge | null = null;
  lane = 1;
  cruise = 10;
  stuck = 0;
  reverse = 0;
  chase: [number, number][] = [];
  repath = 0;
  beacon?: THREE.Mesh[];
  roll = 0; pitch = 0;
  wheelSpin = 0;
  tag = "";
  variant = (Math.random() * 6) | 0;
  color: number;

  constructor(public type: VType, scene: THREE.Object3D, rider = true, color?: number) {
    this.spec = SPECS[type];
    this.color = color ?? pick(this.spec.colors);
    this.hasDriver = rider;
    this.mode = rider ? "traffic" : "parked";
    this.build(scene);
  }
  build(scene: THREE.Object3D) {
    if (this.mesh) scene.remove(this.mesh.root);
    this.mesh = vehicleMesh(this.type, this.color, this.hasDriver, this.variant);
    scene.add(this.mesh.root);
    this.sync(0);
  }
  get speed() { return Math.hypot(this.vx, this.vz); }
  get forwardSpeed() { return this.vx * Math.sin(this.h) + this.vz * Math.cos(this.h); }

  /** tyre-model physics: longitudinal drive/brake, lateral grip with friction limit */
  drive(c: Controls, dt: number, wet: number) {
    const s = this.spec;
    const fx = Math.sin(this.h), fz = Math.cos(this.h);
    const rx = -fz, rz = fx;
    let vf = this.vx * fx + this.vz * fz;
    let vl = this.vx * rx + this.vz * rz;
    const power = this.health <= 0 ? 0 : this.health < 30 ? 0.6 : 1;
    let a = 0;
    if (c.throttle > 0) a = vf < -0.5 ? 16 : s.accel * power * c.throttle * Math.max(0, 1 - (vf / s.top) ** 2);
    else if (c.throttle < 0) a = vf > 0.5 ? -18 * -c.throttle : s.accel * 0.6 * c.throttle * Math.max(0, 1 + vf / 8);
    a -= vf * 0.018 + Math.sign(vf) * (c.throttle ? 0.15 : 1.2);
    if (c.handbrake) a -= Math.sign(vf) * 7;
    const prev = vf;
    vf += a * dt;
    if (!c.throttle && Math.abs(vf) < 0.3) vf = 0;
    const maxSteer = s.steer / (1 + Math.abs(vf) * 0.045);
    this.steer += (c.steer * maxSteer - this.steer) * Math.min(1, dt * 7);
    const mu = (c.handbrake ? 0.35 : 1) * (1 - wet * 0.35);
    let yaw = -(vf / (s.len * 0.62)) * Math.tan(this.steer);
    const maxYaw = (s.grip * 1.7 * (c.handbrake ? 1.6 : mu)) / Math.max(4, Math.abs(vf));
    yaw = THREE.MathUtils.clamp(yaw, -maxYaw, maxYaw);
    this.h += yaw * dt;
    vl *= Math.exp(-s.grip * mu * dt);
    // velocity stays in world space: rotation of the body creates slip
    const nfx = Math.sin(this.h), nfz = Math.cos(this.h);
    const slipKeep = c.handbrake ? 0.75 : wet * 0.25;
    this.vx = (fx * slipKeep + nfx * (1 - slipKeep)) * vf + rx * vl;
    this.vz = (fz * slipKeep + nfz * (1 - slipKeep)) * vf + rz * vl;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    // suspension response
    const acc = (vf - prev) / Math.max(dt, 1e-3);
    const k = Math.min(1, dt * 8);
    const two = this.type === "bike";
    this.pitch += (THREE.MathUtils.clamp(-acc * 0.003, -0.05, 0.05) - this.pitch) * k;
    this.roll += ((two ? THREE.MathUtils.clamp(-yaw * vf * 0.05, -0.55, 0.55) * -1 : THREE.MathUtils.clamp(yaw * vf * 0.0045, -0.07, 0.07)) - this.roll) * k;
  }

  /** wall collision with front/centre/rear circles. returns impact speed */
  collideWorld(world: World) {
    let impact = 0;
    const s = this.spec, r = s.wid / 2 + 0.05;
    const span = Math.max(0, s.len / 2 - r);
    for (const o of [span, 0, -span]) {
      const fx = Math.sin(this.h), fz = Math.cos(this.h);
      const p = { x: this.x + fx * o, y: this.y, z: this.z + fz * o };
      const bx = p.x, bz = p.z;
      const n = world.collide(p, r);
      if (!n) continue;
      this.x += p.x - bx; this.z += p.z - bz;
      const vn = this.vx * n.x + this.vz * n.z;
      if (vn < 0) {
        impact = Math.max(impact, -vn);
        this.vx -= n.x * vn * 1.25; this.vz -= n.z * vn * 1.25;
        this.vx *= 0.96; this.vz *= 0.96;
        this.h += (n.x * fz - n.z * fx) * o * Math.min(0.05, -vn * 0.004);
      }
    }
    return impact;
  }

  /** follow ramps and decks, fall if driven off something */
  settle(dt: number) {
    const g = surfaceY(this.x, this.z, this.y);
    let landing = 0;
    if (this.y > g + 0.45) {
      this.vy -= 16 * dt;
      this.y = Math.max(g, this.y + this.vy * dt);
      if (this.y === g) { landing = -this.vy; this.vy = 0; }
    } else { this.y = g; this.vy = 0; }
    this.slope = 0;
    if (this.y > 0.05) {
      const half = Math.max(1, this.spec.len / 2), fx = Math.sin(this.h) * half, fz = Math.cos(this.h) * half;
      const a = surfaceY(this.x + fx, this.z + fz, this.y), b = surfaceY(this.x - fx, this.z - fz, this.y);
      if (Math.abs(a - b) < half * 0.6) this.slope = Math.atan((a - b) / (half * 2));
    }
    return landing;
  }

  sync(dt: number) {
    const m = this.mesh;
    m.root.position.set(this.x, this.y, this.z);
    m.root.rotation.set(-this.slope, this.h, 0, "YXZ");
    m.tilt.rotation.set(this.pitch, 0, this.roll);
    this.wheelSpin += (this.forwardSpeed * dt) / Math.max(0.2, this.spec.wheels[0][1]);
    for (const w of m.wheels) {
      w.spin.rotation.x = this.wheelSpin;
      if (w.front) w.pivot.rotation.y = -this.steer;
      if (this.type === "bike") w.pivot.rotation.z = this.roll;
    }
  }

  /** place on a road edge, keeping left */
  setEdge(from: number, edge: Edge) {
    this.from = from; this.to = edge.to; this.edge = edge;
  }
  laneTarget(ahead: number) {
    const e = this.edge!;
    const ax = nodeX[this.from], az = nodeZ[this.from], bx = nodeX[this.to], bz = nodeZ[this.to];
    const L = e.len || 1, ux = (bx - ax) / L, uz = (bz - az) / L;
    const q = segDist(this.x, this.z, ax, az, bx, bz);
    const t = Math.min(L, q.t * L + ahead);
    const off = e.w >= 6 ? (e.w / 4) * this.lane : 1.1;
    // left of travel direction is (uz, -ux)
    return { x: ax + ux * t + uz * off, z: az + uz * t - ux * off, remain: L - q.t * L, off: q.d };
  }
  nextEdge(prefer?: { x: number; z: number }) {
    const opts = adj[this.to].filter((e) => e.fwd && e.to !== this.from && e.c !== 6);
    if (!opts.length) {
      const back = adj[this.to].find((e) => e.to === this.from);
      if (back) this.setEdge(this.to, back);
      return;
    }
    let e: Edge;
    if (prefer) e = opts.reduce((a, c) => (Math.hypot(nodeX[c.to] - prefer.x, nodeZ[c.to] - prefer.z) < Math.hypot(nodeX[a.to] - prefer.x, nodeZ[a.to] - prefer.z) ? c : a));
    else {
      const ux = nodeX[this.to] - nodeX[this.from], uz = nodeZ[this.to] - nodeZ[this.from];
      const weighted = opts.map((o) => {
        const vx = nodeX[o.to] - nodeX[this.to], vz = nodeZ[o.to] - nodeZ[this.to];
        const straight = (ux * vx + uz * vz) / (Math.hypot(ux, uz) * Math.hypot(vx, vz) || 1);
        return { o, w: (straight + 1.15) ** 3 * (o.c <= 3 ? 2.5 : 1) };
      });
      let r = Math.random() * weighted.reduce((a, c) => a + c.w, 0);
      e = (weighted.find((c) => (r -= c.w) <= 0) ?? weighted[0]).o;
    }
    this.setEdge(this.to, e);
  }
}

/** find a random drivable edge in a ring around a point */
export function randomEdge(x: number, z: number, rMin: number, rMax: number, maxClass = 4) {
  for (let tries = 0; tries < 14; tries++) {
    const a = Math.random() * 6.283, r = rMin + Math.random() * (rMax - rMin);
    const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
    const nodes: number[] = [];
    nodeGrid.query(px, pz, 40, (i) => { nodes.push(i); });
    if (!nodes.length) continue;
    // bias to big roads
    let n = pick(nodes);
    for (let k = 0; k < 3; k++) if (!adj[n].some((e) => e.c <= 3)) n = pick(nodes);
    const d = Math.hypot(nodeX[n] - x, nodeZ[n] - z);
    if (d < rMin || d > rMax + 60) continue;
    const opts = adj[n].filter((e) => e.fwd && e.c <= maxClass && e.c !== 6);
    if (opts.length) return { from: n, edge: pick(opts) };
  }
  return null;
}

export function trafficType(c: number, walled: boolean): VType {
  const r = Math.random();
  if (walled) return r < 0.55 ? "bike" : r < 0.8 ? "rickshaw" : r < 0.9 ? "tanga" : "qingqi";
  if (r < 0.34) return "bike";
  if (r < 0.48) return "rickshaw";
  if (r < 0.62) return "mehran";
  if (r < 0.77) return "corolla";
  if (r < 0.83) return "bolan";
  if (r < 0.88) return "qingqi";
  if (r < 0.93) return c <= 2 ? "truck" : "tanga";
  if (r < 0.96) return c <= 2 ? "bus" : "mehran";
  return "police";
}

/* ---------- pedestrians: instanced crowd ---------- */
interface Ped {
  x: number; z: number; y: number; h: number;
  tx: number; tz: number; from: number; to: number; side: number;
  speed: number; phase: number; state: 0 | 1 | 2 | 3; t: number;
  vx: number; vy: number; vz: number; female: boolean; alive: boolean;
}

export class Crowd {
  group = new THREE.Group();
  peds: Ped[] = [];
  private parts: { m: THREE.InstancedMesh; x: number; y: number; z: number; swing: number }[] = [];
  private dummy = new THREE.Object3D();
  private base = new THREE.Object3D();

  constructor(public n: number) {
    const mat = () => new THREE.MeshStandardMaterial({ roughness: 0.85 });
    const make = (g: THREE.BufferGeometry, x: number, y: number, z: number, swing = 0) => {
      const m = new THREE.InstancedMesh(g, mat(), n);
      m.castShadow = true;
      m.frustumCulled = false;
      this.group.add(m);
      this.parts.push({ m, x, y, z, swing });
      return m;
    };
    const torso = make(new THREE.CylinderGeometry(0.17, 0.27, 0.85, 9).scale(1.1, 1, 0.72), 0, 1.1, 0);
    const head = make(new THREE.SphereGeometry(0.135, 12, 10).scale(1, 1.12, 1), 0, 1.69, 0);
    const hair = make(new THREE.SphereGeometry(0.15, 12, 8, 0, 6.3, 0, 1.7).rotateX(-0.45), 0, 1.72, -0.02);
    const legG = () => new THREE.CylinderGeometry(0.1, 0.06, 0.82, 6).translate(0, -0.41, 0);
    const armG = () => new THREE.CylinderGeometry(0.055, 0.045, 0.6, 6).translate(0, -0.3, 0);
    const l1 = make(legG(), -0.1, 0.82, 0, 1), l2 = make(legG(), 0.1, 0.82, 0, -1);
    const a1 = make(armG(), -0.25, 1.45, 0, -0.7), a2 = make(armG(), 0.25, 1.45, 0, 0.7);
    const shirts = [0xf1ede4, 0x2f4858, 0x6b705c, 0x9d8a78, 0x283618, 0x1d3557, 0xddd5c3, 0x444444, 0x7a8b99];
    const fem = [0xc9184a, 0x0a9396, 0x7b2cbf, 0xee9b00, 0x2d6a4f, 0xd00000, 0x111111, 0xff6fa5];
    const skins = [0xb98058, 0xa56e47, 0xc99670, 0x8d5a3a];
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const female = Math.random() < 0.32;
      const sc = pick(female ? fem : shirts);
      for (const p of [torso, a1, a2]) p.setColorAt(i, c.setHex(sc));
      const pant = female ? pick(fem) : Math.random() < 0.6 ? sc : 0xd9d4c5;
      l1.setColorAt(i, c.setHex(pant)); l2.setColorAt(i, c.setHex(pant));
      head.setColorAt(i, c.setHex(pick(skins)));
      hair.setColorAt(i, c.setHex(female ? pick(fem) : Math.random() < 0.15 ? 0xf5f5f5 : 0x14100c));
      this.peds.push({ x: 1e6, z: 1e6, y: 0, h: 0, tx: 0, tz: 0, from: -1, to: -1, side: 1, speed: 1.2, phase: Math.random() * 6, state: 0, t: 0, vx: 0, vy: 0, vz: 0, female, alive: false });
    }
  }

  private target(p: Ped) {
    const ax = nodeX[p.from], az = nodeZ[p.from], bx = nodeX[p.to], bz = nodeZ[p.to];
    const L = Math.hypot(bx - ax, bz - az) || 1;
    const e = adj[p.from].find((e) => e.to === p.to);
    // on one-way carriageways stay on the outer (left-of-traffic) kerb, never the median
    const back = adj[p.to].find((q) => q.to === p.from);
    if (e && back && e.w >= 8 && e.fwd !== back.fwd) p.side = e.fwd ? 1 : -1;
    const off = (e ? e.w / 2 : 3) + (e && e.c === 6 ? -1.5 : 0.7);
    p.tx = bx + ((bz - az) / L) * off * p.side + (Math.random() - 0.5);
    p.tz = bz - ((bx - ax) / L) * off * p.side + (Math.random() - 0.5);
  }

  private spawn(p: Ped, x: number, z: number, near: boolean) {
    const nodes: number[] = [];
    const a = Math.random() * 6.283, r = near ? 8 + Math.random() * 60 : 40 + Math.random() * 90;
    nodeGrid.query(x + Math.cos(a) * r, z + Math.sin(a) * r, 30, (i) => { if (adj[i].length && nodeY[i] < 0.3) nodes.push(i); });
    if (!nodes.length) return;
    p.from = pick(nodes);
    p.to = pick(adj[p.from]).to;
    if (nodeY[p.to] >= 0.3) return;
    p.side = Math.random() < 0.5 ? -1 : 1;
    this.target(p);
    const t = Math.random();
    const off = { x: p.tx - nodeX[p.to], z: p.tz - nodeZ[p.to] };
    p.x = nodeX[p.from] + (nodeX[p.to] - nodeX[p.from]) * t + off.x;
    p.z = nodeZ[p.from] + (nodeZ[p.to] - nodeZ[p.from]) * t + off.z;
    p.y = 0; p.state = 0; p.alive = true;
    p.speed = 0.9 + Math.random() * 0.8;
  }

  knock(p: Ped, vx: number, vz: number) {
    p.state = 2; p.t = 0;
    p.vx = vx * 0.8 + (Math.random() - 0.5) * 2;
    p.vz = vz * 0.8 + (Math.random() - 0.5) * 2;
    p.vy = 2 + Math.hypot(vx, vz) * 0.22;
  }

  scare(x: number, z: number, r: number) {
    for (const p of this.peds) if (p.alive && p.state === 0 && (p.x - x) ** 2 + (p.z - z) ** 2 < r * r) {
      p.state = 1; p.t = 3 + Math.random() * 3;
      p.h = Math.atan2(p.x - x, p.z - z);
    }
  }

  update(dt: number, fx: number, fz: number, world: World, vehicles: Vehicle[]) {
    let budget = 12;
    for (let i = 0; i < this.n; i++) {
      const p = this.peds[i];
      const d2 = (p.x - fx) ** 2 + (p.z - fz) ** 2;
      if ((!p.alive || d2 > 160 * 160) && budget > 0) {
        budget--;
        this.spawn(p, fx, fz, !p.alive);
      }
      let swing = 0;
      if (p.state === 0 || p.state === 1) {
        let sp = p.speed;
        if (p.state === 1) { sp = 4.2; if ((p.t -= dt) <= 0) p.state = 0; }
        else {
          const dx = p.tx - p.x, dz = p.tz - p.z, d = Math.hypot(dx, dz);
          if (d < 1) {
            const opts = adj[p.to].filter((e) => e.to !== p.from && nodeY[e.to] < 0.3);
            const next = opts.length ? pick(opts).to : p.from;
            p.from = p.to; p.to = next;
            this.target(p);
          }
          p.h += angleDiff(Math.atan2(dx, dz), p.h) * Math.min(1, dt * 6);
          // step aside / wait for moving vehicles
          for (const v of vehicles) {
            const rx = v.x - p.x, rz = v.z - p.z;
            if (rx * rx + rz * rz < 16 && v.speed > 2 && d2 < 6400) { p.state = 1; p.t = 1; p.h = Math.atan2(-rx, -rz); break; }
          }
        }
        p.x += Math.sin(p.h) * sp * dt;
        p.z += Math.cos(p.h) * sp * dt;
        if (d2 < 3600) world.collide(p, 0.3);
        p.phase += sp * dt * 4;
        swing = Math.sin(p.phase) * (p.state === 1 ? 0.9 : 0.5);
      } else if (p.state === 2) {
        p.vy -= 9.8 * dt;
        p.x += p.vx * dt; p.z += p.vz * dt; p.y += p.vy * dt;
        p.t += dt;
        world.collide(p, 0.3);
        if (p.y <= 0) { p.y = 0; p.vy = -p.vy * 0.25; p.vx *= 0.7; p.vz *= 0.7; if (Math.abs(p.vy) < 0.6) { p.state = 3; p.t = 0; } }
      } else if ((p.t += dt) > 6) {
        p.state = 1; p.t = 4; // gets back up and runs
      }
      const b = this.base;
      b.position.set(p.x, p.y + (p.state === 3 ? 0.18 : 0), p.z);
      b.rotation.set(p.state === 2 ? p.t * 7 : p.state === 3 ? -Math.PI / 2 : 0, p.h, 0, "YXZ");
      const s = p.female ? 0.93 : 1;
      b.scale.setScalar(p.alive && d2 < 150 * 150 ? s : 0);
      b.updateMatrix();
      for (const part of this.parts) {
        const d = this.dummy;
        d.position.set(part.x, part.y, part.z);
        d.rotation.set(swing * part.swing, 0, 0);
        d.updateMatrix();
        d.matrix.premultiply(b.matrix);
        part.m.setMatrixAt(i, d.matrix);
      }
    }
    for (const part of this.parts) part.m.instanceMatrix.needsUpdate = true;
  }
}
