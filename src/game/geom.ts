import * as THREE from "three";
import { asphalt, facade, shopfront, ground, grass, paver, marble, mosaic, truckArt, leaves, Facade } from "./textures";

const flatCache = new WeakMap<THREE.BufferGeometry, { p: ArrayLike<number>; n: ArrayLike<number>; u?: ArrayLike<number> }>();
const NM = new THREE.Matrix3();
function release(this: THREE.BufferAttribute) { (this as unknown as { array: null }).array = null; }

/** growable vertex buffers for one material */
class Part {
  p = new Float32Array(768);
  n = new Float32Array(768);
  u = new Float32Array(512);
  c = new Float32Array(768);
  /** vertex count */
  len = 0;
  private cap = 256;
  reserve(extra: number) {
    if (this.len + extra <= this.cap) return;
    while (this.len + extra > this.cap) this.cap *= 2;
    const grow = (a: Float32Array, k: number) => { const o = new Float32Array(this.cap * k); o.set(a); return o; };
    this.p = grow(this.p, 3); this.n = grow(this.n, 3); this.u = grow(this.u, 2); this.c = grow(this.c, 3);
  }
  push(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, col: THREE.Color) {
    const i = this.len * 3, j = this.len * 2;
    this.p[i] = x; this.p[i + 1] = y; this.p[i + 2] = z;
    this.n[i] = nx; this.n[i + 1] = ny; this.n[i + 2] = nz;
    this.c[i] = col.r; this.c[i + 1] = col.g; this.c[i + 2] = col.b;
    this.u[j] = u; this.u[j + 1] = v;
    this.len++;
  }
}

/** Accumulates triangles per material so whole city blocks become a few draw calls. */
export class Batch {
  parts = new Map<string, Part>();
  part(key: string) {
    let q = this.parts.get(key);
    if (!q) this.parts.set(key, (q = new Part()));
    return q;
  }
  tri(key: string, a: number[], b: number[], c: number[], col: THREE.Color, ua: number[], ub: number[], uc: number[]) {
    const q = this.part(key);
    const ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2];
    const fx = c[0] - a[0], fy = c[1] - a[1], fz = c[2] - a[2];
    let nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    q.reserve(3);
    q.push(a[0], a[1], a[2], nx, ny, nz, ua[0], ua[1], col);
    q.push(b[0], b[1], b[2], nx, ny, nz, ub[0], ub[1], col);
    q.push(c[0], c[1], c[2], nx, ny, nz, uc[0], uc[1], col);
  }
  /** horizontal triangle, automatically facing up; world-space UVs */
  flat(key: string, a: number[], b: number[], c: number[], col: THREE.Color, s = 8) {
    const up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    if (up < 0) [b, c] = [c, b];
    this.tri(key, a, b, c, col, [a[0] / s, -a[2] / s], [b[0] / s, -b[2] / s], [c[0] / s, -c[2] / s]);
  }
  /** vertical wall from a to b, outward = (dz,-dx) */
  wall(key: string, ax: number, az: number, bx: number, bz: number, y0: number, y1: number, col: THREE.Color, u0: number, u1: number, v0: number, v1: number) {
    u0 = -u0; u1 = -u1; // read left-to-right from outside
    this.tri(key, [ax, y0, az], [ax, y1, az], [bx, y1, bz], col, [u0, v0], [u0, v1], [u1, v1]);
    this.tri(key, [ax, y0, az], [bx, y1, bz], [bx, y0, bz], col, [u0, v0], [u1, v1], [u1, v0]);
  }
  /** any geometry, transformed; UVs box-projected in metres/texSize */
  add(key: string, geo: THREE.BufferGeometry, m: THREE.Matrix4, col: THREE.Color, texSize = 4, keepUV = false) {
    let src = flatCache.get(geo);
    if (!src) {
      const g = geo.index ? geo.toNonIndexed() : geo;
      src = { p: g.attributes.position.array, n: g.attributes.normal.array, u: g.attributes.uv?.array };
      flatCache.set(geo, src);
    }
    const q = this.part(key);
    const e = m.elements, k = NM.getNormalMatrix(m).elements;
    const { p, n, u } = src;
    q.reserve(p.length / 3);
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i], y = p[i + 1], z = p[i + 2];
      const px = e[0] * x + e[4] * y + e[8] * z + e[12], py = e[1] * x + e[5] * y + e[9] * z + e[13], pz = e[2] * x + e[6] * y + e[10] * z + e[14];
      const a = n[i], b = n[i + 1], c = n[i + 2];
      let nx = k[0] * a + k[3] * b + k[6] * c, ny = k[1] * a + k[4] * b + k[7] * c, nz = k[2] * a + k[5] * b + k[8] * c;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      let tu: number, tv: number;
      if (keepUV && u) { tu = u[(i / 3) * 2]; tv = u[(i / 3) * 2 + 1]; }
      else {
        const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
        if (ay > ax && ay > az) { tu = px / texSize; tv = pz / texSize; }
        else if (ax > az) { tu = pz / texSize; tv = py / texSize; }
        else { tu = px / texSize; tv = py / texSize; }
      }
      q.push(px, py, pz, nx, ny, nz, tu, tv, col);
    }
  }
  build(mats: Mats, shadows = true, freeCpu = false) {
    const group = new THREE.Group();
    for (const [key, q] of this.parts) {
      if (!q.len) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(q.p.slice(0, q.len * 3), 3));
      g.setAttribute("normal", new THREE.BufferAttribute(q.n.slice(0, q.len * 3), 3));
      g.setAttribute("uv", new THREE.BufferAttribute(q.u.slice(0, q.len * 2), 2));
      g.setAttribute("color", new THREE.BufferAttribute(q.c.slice(0, q.len * 3), 3));
      g.computeBoundingSphere();
      if (freeCpu) for (const a of Object.values(g.attributes)) (a as THREE.BufferAttribute).onUpload(release);
      const mesh = new THREE.Mesh(g, mats.get(key));
      const flat = /road|ground|grass|paint|water|glowdecal/.test(key);
      mesh.castShadow = shadows && !flat && !/glow|lamp/.test(key);
      mesh.receiveShadow = shadows;
      group.add(mesh);
    }
    return group;
  }
}

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), S = new THREE.Vector3();
export function mx(x: number, y: number, z: number, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) {
  return M.compose(V.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz, "YXZ")), S.set(sx, sy, sz)).clone();
}
export const col = (hex: number | string) => new THREE.Color(hex);

export const UNIT = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 12),
  cyl8: new THREE.CylinderGeometry(1, 1, 1, 6),
  cone: new THREE.ConeGeometry(1, 1, 8),
  sphere: new THREE.SphereGeometry(1, 10, 7),
  blob: new THREE.IcosahedronGeometry(1, 1),
  torus: new THREE.TorusGeometry(1, 0.22, 6, 14),
};

export class Mats {
  map = new Map<string, THREE.Material>();
  /** materials whose emissive follows the night factor */
  night: { m: THREE.MeshStandardMaterial; k: number }[] = [];
  wet: { m: THREE.MeshStandardMaterial; r: number }[] = [];

  constructor() {
    const std = (key: string, p: THREE.MeshStandardMaterialParameters) => {
      const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, ...p });
      this.map.set(key, m);
      return m;
    };
    const fac = (key: string, f: Facade) => {
      const m = std(key, { map: f.map, normalMap: f.normal, emissiveMap: f.emissive, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.82 });
      this.night.push({ m, k: 1.25 });
    };
    for (let i = 0; i < 4; i++) fac("fac" + i, facade(i));
    for (let i = 0; i < 3; i++) fac("shop" + i, shopfront(i));
    const a = asphalt();
    const rd = std("road", { map: a.map, normalMap: a.normal, roughness: 0.88 });
    rd.polygonOffset = true; rd.polygonOffsetFactor = -2; rd.polygonOffsetUnits = -2;
    this.wet.push({ m: rd, r: 0.88 });
    const pm = std("paint", { roughness: 0.6 });
    pm.polygonOffset = true; pm.polygonOffsetFactor = -4; pm.polygonOffsetUnits = -4;
    const gr = std("ground", { map: ground(), roughness: 1 });
    this.wet.push({ m: gr, r: 1 });
    std("grass", { map: grass(), roughness: 1 });
    const fp = paver([168, 112, 90], 32, 16, "#77675a");
    std("footpath", { map: fp.map, normalMap: fp.normal });
    const br = paver([165, 80, 54], 32, 12, "#c1ab90");
    std("brick", { map: br.map, normalMap: br.normal });
    const rs = paver([176, 82, 58], 64, 32, "#8a4636");
    std("redstone", { map: rs.map, normalMap: rs.normal, roughness: 0.75 });
    std("marble", { map: marble(), roughness: 0.32, metalness: 0.02 });
    std("mosaic", { map: mosaic(), roughness: 0.4 });
    std("plain", { roughness: 0.85 });
    std("concrete", { map: marble(), roughness: 0.95 });
    std("metal", { roughness: 0.4, metalness: 0.75 });
    std("gold", { roughness: 0.24, metalness: 1, envMapIntensity: 1.6 });
    std("glass", { roughness: 0.06, metalness: 0.8, envMapIntensity: 1.4 });
    std("water", { roughness: 0.08, metalness: 0.55, envMapIntensity: 1.3 });
    std("leaf", { map: leaves(), roughness: 1, flatShading: true });
    std("art", { map: truckArt(), roughness: 0.45 });
    const lamp = std("lamp", { emissive: 0xffc56e, emissiveIntensity: 0, color: 0xfff2d8 });
    this.night.push({ m: lamp, k: 5 });
    const neon = std("neon", { emissive: 0xffffff, emissiveIntensity: 0.1 });
    neon.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vColor.rgb;");
    };
    this.night.push({ m: neon, k: 2.5 });
  }
  get(key: string) { return this.map.get(key) ?? this.map.get("plain")!; }
}
