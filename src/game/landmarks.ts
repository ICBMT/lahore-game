import * as THREE from "three";
import { Batch, Mats, UNIT, mx, col } from "./geom";
import { toWorld, nearestRoad, onRoad, Grid } from "./data";
import { textSign } from "./textures";

export interface Wall { ax: number; az: number; bx: number; bz: number; h: number; y0?: number }
export interface Landmark { name: string; urdu: string; x: number; z: number; r: number; info: string; group?: THREE.Group }


const WHITE = col(0xffffff), CREAM = col(0xefe2c4), DARK = col(0x1c130f), GOLD = col(0xffc94a),
  GREEN = col(0x1f7a48), STONE = col(0xb9ab94), BLUE = col(0x2a7fb0), GRASSC = col(0xffffff);

export const LANDMARKS: Landmark[] = [];
const def = (name: string, urdu: string, lat: number, lon: number, r: number, info: string): Landmark => {
  const [x, z] = toWorld(lat, lon);
  const l: Landmark = { name, urdu, x, z, r, info };
  LANDMARKS.push(l);
  return l;
};

const L = {
  minar: def("Minar-e-Pakistan", "مینارِ پاکستان", 31.5925, 74.3095, 75, "70 m tower marking the 1940 Lahore Resolution, set in Greater Iqbal Park."),
  badshahi: def("Badshahi Mosque", "بادشاہی مسجد", 31.5881, 74.3101, 112, "Aurangzeb's great mosque of red sandstone and white marble, completed 1673."),
  fort: def("Lahore Fort (Shahi Qila)", "شاہی قلعہ", 31.5882, 74.3148, 215, "Mughal citadel. Alamgiri Gate faces Hazuri Bagh and the mosque."),
  wazir: def("Wazir Khan Mosque", "مسجد وزیر خان", 31.5832, 74.3236, 46, "1630s masterpiece of kashi-kari tile work inside Delhi Gate."),
  sunehri: def("Sunehri Masjid", "سنہری مسجد", 31.5831, 74.3197, 18, "The Golden Mosque of Kashmiri Bazaar, 1753."),
  delhi: def("Delhi Gate", "دہلی دروازہ", 31.5821, 74.3263, 18, "Eastern entrance of the Walled City and start of the Shahi Guzargah."),
  lohari: def("Lohari Gate", "لوہاری دروازہ", 31.5773, 74.3134, 16, "Gateway from Anarkali into the old city."),
  bhati: def("Bhati Gate", "بھاٹی دروازہ", 31.5797, 74.3095, 16, "Famous for food, qawwali and old-city life."),
  data: def("Data Darbar", "داتا دربار", 31.5789, 74.3046, 70, "Shrine of Hazrat Ali Hajveri, the heart of spiritual Lahore."),
  museum: def("Lahore Museum", "عجائب گھر", 31.5682, 74.3085, 48, "Indo-Saracenic museum on the Mall, home of the Fasting Buddha."),
  gpo: def("General Post Office", "جی پی او", 31.5658, 74.3138, 34, "Red brick GPO with its domes and clock, at the Mall's GPO Chowk."),
  high: def("Lahore High Court", "لاہور ہائی کورٹ", 31.5651, 74.3172, 46, "Indo-Saracenic court building on Mall Road."),
  station: def("Lahore Railway Station", "ریلوے اسٹیشن", 31.5771, 74.3362, 85, "1860 fortress-style station with castle turrets."),
  chauburji: def("Chauburji", "چوبرجی", 31.5539, 74.3046, 22, "Four-towered Mughal gateway on Multan Road."),
  assembly: def("Punjab Assembly & Summit Minar", "پنجاب اسمبلی", 31.5603, 74.325, 45, "Charing Cross: the Assembly and the 1977 Islamic Summit Minar."),
  shalimar: def("Shalimar Gardens", "شالامار باغ", 31.587, 74.3821, 190, "Shah Jahan's terraced paradise garden with hundreds of fountains."),
  stadium: def("Gaddafi Stadium", "قذافی اسٹیڈیم", 31.5133, 74.3336, 140, "Home of Lahore cricket, wrapped in Mughal brick arches."),
  liberty: def("Liberty Market", "لبرٹی مارکیٹ", 31.5108, 74.3447, 38, "Gulberg's beloved shopping roundabout."),
  jahangir: def("Tomb of Jahangir", "مقبرہ جہانگیر", 31.6226, 74.3031, 90, "Emperor Jahangir's mausoleum across the Ravi at Shahdara."),
  emporium: def("Emporium Mall", "ایمپوریم مال", 31.467, 74.2659, 100, "One of Lahore's biggest malls, in Johar Town."),
  packages: def("Packages Mall", "پیکجز مال", 31.4712, 74.356, 100, "Popular mall on Walton Road."),
};

export const inLandmark = (x: number, z: number, pad = 0) =>
  LANDMARKS.some((l) => (x - l.x) ** 2 + (z - l.z) ** 2 < (l.r + pad) ** 2);

export function buildLandmarks(mats: Mats, walls: Grid<Wall>) {
  const root = new THREE.Group();
  let b = new Batch();

  /** collision wall, left open wherever a street runs through (gateways, arches) */
  const wallSeg = (ax: number, az: number, bx: number, bz: number, h: number) => {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 1.5));
    let from = -1;
    for (let i = 0; i <= n; i++) {
      const open = i === n || onRoad(ax + ((bx - ax) * (i + 0.5)) / n, az + ((bz - az) * (i + 0.5)) / n, -0.8, 1);
      if (!open && from < 0) from = i;
      else if (open && from >= 0) {
        const x0 = ax + ((bx - ax) * from) / n, z0 = az + ((bz - az) * from) / n, x1 = ax + ((bx - ax) * i) / n, z1 = az + ((bz - az) * i) / n;
        walls.insert({ ax: x0, az: z0, bx: x1, bz: z1, h }, x0, z0, x1, z1);
        from = -1;
      }
    }
  };
  const solid = (x: number, z: number, w: number, d: number) => {
    wallSeg(x - w / 2, z - d / 2, x + w / 2, z - d / 2, 9);
    wallSeg(x + w / 2, z - d / 2, x + w / 2, z + d / 2, 9);
    wallSeg(x + w / 2, z + d / 2, x - w / 2, z + d / 2, 9);
    wallSeg(x - w / 2, z + d / 2, x - w / 2, z - d / 2, 9);
  };
  const box = (key: string, x: number, y: number, z: number, w: number, h: number, d: number, c = WHITE, ry = 0, ts = 4) =>
    b.add(key, UNIT.box, mx(x, y + h / 2, z, ry, w, h, d), c, ts);
  const block = (key: string, x: number, z: number, w: number, h: number, d: number, c = WHITE) => {
    box(key, x, 0, z, w, h, d, c);
    solid(x, z, w, d);
  };
  const cyl = (key: string, x: number, y: number, z: number, r: number, h: number, c = WHITE, seg = 14) =>
    b.add(key, seg === 8 ? UNIT.cyl8 : UNIT.cyl, mx(x, y + h / 2, z, 0, r, h, r), c);
  const floor = (key: string, x: number, z: number, w: number, d: number, y = 0.08, c = WHITE) => {
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
    b.flat(key, [x0, y, z0], [x1, y, z0], [x1, y, z1], c, 6);
    b.flat(key, [x0, y, z0], [x1, y, z1], [x0, y, z1], c, 6);
  };
  // onion dome, profile revolved
  const domeGeo = new THREE.LatheGeometry(
    [[0.86, 0], [1.0, 0.22], [1.07, 0.45], [1.0, 0.72], [0.8, 0.98], [0.52, 1.18], [0.24, 1.34], [0.08, 1.5], [0.02, 1.62]].map(([r, y]) => new THREE.Vector2(r, y)),
    28,
  );
  const dome = (x: number, y: number, z: number, r: number, key = "marble", c = WHITE, hs = 1) => {
    cyl(key, x, y, z, r * 0.9, r * 0.35, c);
    b.add(key, domeGeo, mx(x, y + r * 0.3, z, 0, r, r * hs, r), c);
    b.add("gold", UNIT.cone, mx(x, y + r * 0.3 + r * hs * 1.62 + r * 0.18, z, 0, r * 0.05, r * 0.5, r * 0.05), GOLD);
    b.add("gold", UNIT.sphere, mx(x, y + r * 0.3 + r * hs * 1.66, z, 0, r * 0.09, r * 0.09, r * 0.09), GOLD);
  };
  const chattri = (x: number, y: number, z: number, r: number, key = "redstone", domeKey = "marble", dc = WHITE) => {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      cyl(key, x + Math.cos(a) * r * 0.82, y, z + Math.sin(a) * r * 0.82, r * 0.09, r * 1.5, WHITE, 8);
    }
    cyl(key, x, y - 0.3, z, r * 1.1, 0.35, WHITE, 8);
    cyl(key, x, y + r * 1.5, z, r * 1.2, r * 0.16, WHITE, 8);
    dome(x, y + r * 1.62, z, r * 0.85, domeKey, dc, 0.85);
  };
  const minaret = (x: number, z: number, h: number, r: number, key = "redstone", domeKey = "marble") => {
    box(key, x, 0, z, r * 2.6, h * 0.1, r * 2.6);
    cyl(key, x, 0, z, r, h * 0.42, WHITE, 8);
    cyl(key, x, h * 0.42, z, r * 0.88, h * 0.3, WHITE, 8);
    cyl(key, x, h * 0.72, z, r * 0.76, h * 0.18, WHITE, 8);
    for (const f of [0.42, 0.72, 0.9]) {
      cyl("marble", x, h * f - 0.4, z, r * 1.35, 0.7, CREAM, 8);
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        box("marble", x + Math.cos(a) * r * 1.28, h * f + 0.3, z + Math.sin(a) * r * 1.28, 0.18, 1, 0.18, CREAM);
      }
    }
    chattri(x, h * 0.92, z, r * 0.95, key, domeKey);
    solid(x, z, r * 2.6, r * 2.6);
  };
  // wall with a pointed-arch opening, extruded; faces along ry
  const archWall = (key: string, x: number, z: number, w: number, h: number, d: number, ow: number, oh: number, ry = 0, c = WHITE, y = 0) => {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, 0); s.lineTo(-w / 2, h); s.lineTo(w / 2, h); s.lineTo(w / 2, 0);
    s.lineTo(ow / 2, 0); s.lineTo(ow / 2, oh * 0.65);
    s.quadraticCurveTo(ow / 2, oh * 0.88, 0, oh);
    s.quadraticCurveTo(-ow / 2, oh * 0.88, -ow / 2, oh * 0.65);
    s.lineTo(-ow / 2, 0); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: 8 });
    g.translate(0, 0, -d / 2);
    b.add(key, g, mx(x, y, z, ry), c);
    g.dispose();
  };
  const crenels = (key: string, ax: number, az: number, bx: number, bz: number, y: number) => {
    const len = Math.hypot(bx - ax, bz - az), n = Math.floor(len / 2.6);
    const ry = -Math.atan2(bz - az, bx - ax);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      box(key, x, y, z, 1.5, 0.9, 0.8, WHITE, ry);
      b.add(key, UNIT.cyl, mx(x, y + 0.9, z, ry, 0.75, 0.8, 0.75, Math.PI / 2), WHITE);
    }
  };
  const fwall = (key: string, ax: number, az: number, bx: number, bz: number, h: number, t = 3) => {
    const len = Math.hypot(bx - ax, bz - az), ry = -Math.atan2(bz - az, bx - ax);
    box(key, (ax + bx) / 2, 0, (az + bz) / 2, len, h, t, WHITE, ry);
    crenels(key, ax, az, bx, bz, h);
    wallSeg(ax, az, bx, bz, h);
  };
  const tree = (x: number, z: number, s = 1) => {
    cyl("plain", x, 0, z, 0.3 * s, 3 * s, col(0x5c4330), 8);
    b.add("leaf", UNIT.blob, mx(x, 4.4 * s, z, x, 2.6 * s, 2.1 * s, 2.6 * s), col(0xd8e8c8));
  };
  const sign = (l: Landmark, dist: number) => {
    const road = nearestRoad(l.x, l.z + dist, 200);
    let x = l.x, z = l.z + dist;
    if (road) {
      const dx = l.x - road.x, dz = l.z - road.z, n = Math.hypot(dx, dz) || 1;
      x = road.x + (dx / n) * (road.seg.w / 2 + 2); z = road.z + (dz / n) * (road.seg.w / 2 + 2);
    }
    const m = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.5), new THREE.MeshStandardMaterial({ map: textSign([l.urdu, l.name], "#14532d"), side: THREE.DoubleSide, roughness: 0.6 }));
    m.position.set(x, 3.4, z);
    if (road) m.rotation.y = Math.atan2(road.x - x, road.z - z);
    root.add(m);
    cyl("metal", x, 0, z, 0.1, 2.7, STONE, 8);
  };

  const finish = (l: Landmark) => {
    sign(l, l.r * 0.9);
    const g = b.build(mats);
    l.group = g;
    root.add(g);
    b = new Batch();
  };

  /* ---- Minar-e-Pakistan ---- */
  {
    const { x, z } = L.minar;
    floor("grass", x, z, 190, 190, 0.05, GRASSC);
    floor("footpath", x, z, 92, 92, 0.1);
    floor("footpath", x, z + 110, 14, 70, 0.11);
    for (let i = 0; i < 4; i++) cyl("concrete", x, i * 1.1, z, 34 - i * 5, 1.1, STONE, 8);
    // petal base: unfolding flower
    for (let ring = 0; ring < 2; ring++)
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + ring * 0.314;
        const r = 13 - ring * 4;
        b.add("marble", UNIT.cone, mx(x + Math.cos(a) * r, 8 + ring * 3, z + Math.sin(a) * r, -a, 3.6, 11 + ring * 3, 5.2, 0, -0.35), col(ring ? 0xf1ede2 : 0xcfc6b2));
      }
    const shaft = new THREE.LatheGeometry([[8, 0], [6, 6], [4.6, 14], [3.9, 28], [3.5, 44], [3.1, 52], [3, 56]].map(([r, y]) => new THREE.Vector2(r, y)), 20);
    b.add("concrete", shaft, mx(x, 4, z), col(0xe9e2d0));
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      box("concrete", x + Math.cos(a) * 3.9, 10, z + Math.sin(a) * 3.9, 0.5, 49, 0.5, col(0xfaf6ea), -a);
    }
    cyl("marble", x, 59, z, 6, 1.2, CREAM);
    for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2; box("metal", x + Math.cos(a) * 5.7, 60.2, z + Math.sin(a) * 5.7, 0.15, 1.3, 0.15, STONE); }
    cyl("glass", x, 60, z, 2.8, 4.5, col(0x8fb4c4));
    cyl("marble", x, 64.5, z, 3.8, 0.8, CREAM);
    dome(x, 65.3, z, 3, "metal", col(0xd9d6cc), 0.9);
    solid(x, z, 36, 36);
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2, r = 62 + (i % 3) * 9;
      if (Math.abs(Math.cos(a)) > 0.12) tree(x + Math.cos(a) * r, z + Math.sin(a) * r, 1 + (i % 4) * 0.12);
    }
    finish(L.minar);
  }

  /* ---- Badshahi Mosque: courtyard east, prayer hall west ---- */
  {
    const { x, z } = L.badshahi;
    const W = 160;
    floor("redstone", x + 4, z, W, W, 0.25);
    floor("marble", x + 40, z, 9, 9, 0.3);
    box("marble", x + 30, 0.25, z, 16, 0.5, 16);
    box("water", x + 30, 0.78, z, 13, 0.05, 13, BLUE);
    // perimeter arcades
    const e = x + W / 2 + 4, w = x - W / 2 + 4, n = z - W / 2, s = z + W / 2;
    for (let i = 0; i < 16; i++) {
      const px = w + 5 + i * 10;
      for (const pz of [n, s]) { archWall("redstone", px, pz, 10, 11, 4, 6, 8.5); box("marble", px, 11, pz, 10, 0.6, 4.6, CREAM); solid(px, pz, 10, 4); }
      const pz = n + 5 + i * 10;
      if (Math.abs(pz - z) > 17) { archWall("redstone", e, pz, 10, 11, 4, 6, 8.5, Math.PI / 2); box("marble", e, 11, pz, 4.6, 0.6, 10, CREAM); solid(e, pz, 4, 10); }
    }
    crenels("redstone", w, n, e, n, 11.6); crenels("redstone", w, s, e, s, 11.6);
    // east gateway with steps
    archWall("redstone", e, z, 34, 21, 9, 11, 16, Math.PI / 2);
    for (const k of [-1, 1]) { chattri(e, 21.3, z + k * 14, 2.6); solid(e, z + k * 11.5, 9, 12); }
    for (let i = 0; i < 9; i++) cyl("marble", e, 21, z - 8 + i * 2, 0.35, 1.8, CREAM, 8);
    for (let i = 0; i < 6; i++) box("redstone", e + 6 + i * 1.2, 0, z, 1.2, 1.5 - i * 0.25, 30 - i);
    // prayer hall
    const hx = w - 2;
    box("redstone", hx - 12, 0, z, 12, 16, 92);
    solid(hx - 8, z, 24, 92);
    archWall("redstone", hx + 2, z, 30, 27, 6, 17, 21.5, Math.PI / 2);
    archWall("marble", hx + 5.4, z, 20, 23, 0.6, 17.4, 21.9, Math.PI / 2, CREAM);
    box("plain", hx - 3, 0, z, 1, 20, 17, DARK);
    for (let i = 1; i <= 5; i++)
      for (const k of [-1, 1]) {
        archWall("redstone", hx - 1, z + k * (15 + i * 6.2 - 3.1), 6.2, 15, 4, 4.2, 11, Math.PI / 2);
        box("plain", hx - 5.5, 0, z + k * (15 + i * 6.2 - 3.1), 1, 12, 5, DARK);
      }
    for (const k of [-1, 1]) for (let i = 0; i < 2; i++) box("marble", hx + 4, 27.5 + i * 0.1, z + k * 15, 1.5, 3 - i, 1.5, CREAM);
    crenels("marble", hx + 3, z - 15, hx + 3, z + 15, 27);
    crenels("marble", hx + 1, z - 46, hx + 1, z - 15, 15);
    crenels("marble", hx + 1, z + 15, hx + 1, z + 46, 15);
    dome(hx - 12, 18, z, 12.5, "marble", WHITE, 1.02);
    box("redstone", hx - 12, 16, z, 26, 5, 26);
    for (const k of [-1, 1]) { box("redstone", hx - 12, 16, z + k * 29, 18, 2.5, 18); dome(hx - 12, 18.5, z + k * 29, 8.6); }
    for (const kx of [-22, -2]) for (const k of [-1, 1]) minaret(hx + kx, z + k * 48, 26, 1.7);
    // the four great minarets
    minaret(w + 1, n, 54, 4); minaret(w + 1, s, 54, 4); minaret(e, n, 54, 4); minaret(e, s, 54, 4);
    finish(L.badshahi);
  }

  /* ---- Lahore Fort and Hazuri Bagh ---- */
  {
    const { x, z } = L.fort;
    const w = x - 190, e = x + 190, n = z - 155, s = z + 155;
    floor("ground", x, z, 380, 310, 0.06);
    fwall("brick", w, n, e, n, 13);
    fwall("brick", e, n, e, z - 14, 13); fwall("brick", e, z + 14, e, s, 13);
    fwall("brick", e, s, w, s, 13);
    fwall("brick", w, s, w, z + 24, 13); fwall("brick", w, z - 24, w, n, 13);
    for (let i = 0; i <= 6; i++) for (const zz of [n, s]) { cyl("brick", w + (i * 380) / 6, 0, zz, 7, 14.5, WHITE, 8); cyl("redstone", w + (i * 380) / 6, 14.5, zz, 7.6, 1, WHITE, 8); }
    // Alamgiri Gate: fluted bastions with chattris
    for (const k of [-1, 1]) {
      const bz = z + k * 16;
      cyl("brick", w, 0, bz, 9, 19);
      for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2; cyl("brick", w + Math.cos(a) * 9, 0, bz + Math.sin(a) * 9, 1.15, 18.5, col(0xe8d8c8), 8); }
      cyl("marble", w, 19, bz, 10.2, 1, CREAM);
      chattri(w, 20.4, bz, 5.4);
      solid(w, bz, 17, 17);
      archWall("redstone", e, z + k * 9, 10, 14, 6, 5, 10, Math.PI / 2);
    }
    archWall("brick", w - 3, z, 16, 18, 6, 9, 13.5, Math.PI / 2);
    archWall("marble", w - 6.2, z, 11, 15.2, 0.4, 9.4, 14, Math.PI / 2, CREAM);
    crenels("redstone", w - 3, z - 8, w - 3, z + 8, 18);
    // Diwan-e-Aam
    floor("redstone", x - 20, z + 20, 110, 90, 0.15);
    for (let i = 0; i < 9; i++) for (let j = 0; j < 4; j++) {
      cyl("redstone", x - 52 + i * 8, 1.2, z - 14 + j * 7, 0.55, 6, WHITE, 8);
      solid(x - 52 + i * 8, z - 14 + j * 7, 1, 1);
    }
    box("redstone", x - 20, 0, z - 3.5, 70, 1.2, 26);
    box("redstone", x - 20, 7.2, z - 3.5, 72, 1, 27);
    // Sheesh Mahal quadrangle & Naulakha pavilion
    block("marble", x - 120, z - 115, 60, 9, 24, CREAM);
    for (let i = 0; i < 7; i++) archWall("marble", x - 144 + i * 8, z - 102.5, 8, 8, 1, 5.5, 6.8);
    box("glass", x - 120, 0, z - 103.6, 52, 6, 0.4, col(0xd8e8ee));
    box("marble", x - 160, 0, z - 75, 11, 6, 8);
    b.add("marble", UNIT.cyl, mx(x - 160, 6, z - 75, 0, 5.6, 8, 4.2, 0, Math.PI / 2), CREAM);
    block("redstone", x + 70, z - 110, 70, 8, 16);
    for (let i = 0; i < 3; i++) chattri(x + 45 + i * 25, 8.3, z - 110, 3);
    for (const [dx, dz] of [[20, 60], [90, 40], [140, -40], [-100, 80], [60, -50], [130, 100]]) {
      floor("grass", x + dx, z + dz, 44, 34, 0.12, GRASSC);
      for (let i = 0; i < 5; i++) tree(x + dx - 18 + i * 9, z + dz + ((i % 2) * 20 - 10), 1.1);
    }
    // Hazuri Bagh + marble baradari
    const gx = w - 75;
    floor("grass", gx, z, 110, 130, 0.1, GRASSC);
    floor("redstone", gx, z, 130, 14, 0.14); floor("redstone", gx, z, 14, 130, 0.15);
    box("marble", gx, 0, z - 26, 18, 1, 18, CREAM);
    for (let i = -1; i <= 1; i++) for (const k of [-8, 8]) {
      archWall("marble", gx + i * 5.6, z - 26 + k, 5.6, 6, 0.6, 3.8, 5, 0, WHITE, 1);
      archWall("marble", gx + k, z - 26 + i * 5.6, 5.6, 6, 0.6, 3.8, 5, Math.PI / 2, WHITE, 1);
    }
    box("marble", gx, 7, z - 26, 19, 0.7, 19, CREAM);
    for (const k of [[-6, -6], [6, -6], [-6, 6], [6, 6]]) chattri(gx + k[0], 7.9, z - 26 + k[1], 1.8, "marble");
    solid(gx, z - 26, 18, 18);
    for (let i = 0; i < 24; i++) tree(gx - 45 + (i % 6) * 18, z + 18 + Math.floor(i / 6) * 13, 0.85);
    finish(L.fort);
  }

  /* ---- Wazir Khan ---- */
  {
    const { x, z } = L.wazir;
    floor("brick", x, z, 76, 48, 0.2);
    box("water", x + 4, 0.25, z, 9, 0.15, 9, BLUE);
    archWall("mosaic", x + 37, z, 26, 17, 7, 8, 12.5, Math.PI / 2);
    for (const k of [-1, 1]) { block("mosaic", x + 8, z + k * 23, 56, 8.5, 5); solid(x + 37, z + k * 9, 7, 8); }
    archWall("mosaic", x - 26, z, 17, 18, 5, 10, 14.5, Math.PI / 2);
    for (const k of [-1, 1]) for (let i = 0; i < 2; i++) {
      archWall("mosaic", x - 27, z + k * (12 + i * 8), 8, 11.5, 4, 5, 8.5, Math.PI / 2);
      box("plain", x - 30, 0, z + k * (12 + i * 8), 1, 9, 6, DARK);
    }
    box("mosaic", x - 36, 0, z, 9, 11.5, 48);
    solid(x - 32, z, 16, 48);
    dome(x - 36, 12, z, 6, "brick");
    for (const k of [-1, 1]) for (let i = 0; i < 2; i++) dome(x - 36, 11.5, z + k * (12 + i * 8), 3, "brick");
    for (const [dx, dz] of [[-24, -24], [-24, 24], [36, -22], [36, 22]]) {
      cyl("mosaic", x + dx, 0, z + dz, 2.6, 30, WHITE, 8);
      cyl("marble", x + dx, 23, z + dz, 3.8, 0.7, CREAM, 8);
      cyl("mosaic", x + dx, 30, z + dz, 3.4, 0.8, WHITE, 8);
      chattri(x + dx, 31, z + dz, 2.3, "mosaic", "brick");
      solid(x + dx, z + dz, 5, 5);
    }
    finish(L.wazir);
  }

  /* ---- Sunehri Masjid: gilded domes ---- */
  {
    const { x, z } = L.sunehri;
    block("brick", x, z, 18, 9, 12);
    box("marble", x, 9, z, 19, 0.6, 13, CREAM);
    for (let i = -1; i <= 1; i++) {
      archWall("marble", x + i * 5.6, z + 6.3, 5.6, 7, 0.5, 3.6, 5.8, 0, CREAM, 2.5);
      dome(x + i * 5.8, 9.6, z, i ? 2.5 : 3.4, "gold", GOLD);
    }
    for (const k of [-1, 1]) minaret(x + k * 10, z + 6, 20, 0.9, "brick", "gold");
    finish(L.sunehri);
  }

  /* ---- city gates ---- */
  for (const g of [L.delhi, L.lohari, L.bhati]) {
    const road = nearestRoad(g.x, g.z, 80);
    const ry = road ? Math.atan2(road.seg.bx - road.seg.ax, road.seg.bz - road.seg.az) : 0;
    const gx = road ? road.x : g.x, gz = road ? road.z : g.z;
    g.x = gx; g.z = gz;
    const span = Math.max(8, road ? road.seg.w + 2 : 8);
    const rx = Math.cos(ry), rz = -Math.sin(ry);
    archWall("brick", gx, gz, span + 14, 13, 7, span, 10.5, ry);
    archWall("marble", gx, gz, span + 1.4, 11.6, 7.3, span, 10.5, ry, CREAM);
    box("redstone", gx, 13, gz, span + 15, 0.8, 8, WHITE, ry);
    for (let i = -2; i <= 2; i++) archWall("redstone", gx + rx * i * 3, gz + rz * i * 3, 3, 3.4, 5, 1.8, 2.7, ry, WHITE, 13.8);
    for (const k of [-1, 1]) {
      const px = gx + rx * k * (span / 2 + 7), pz = gz + rz * k * (span / 2 + 7);
      cyl("brick", px, 0, pz, 3.4, 17, WHITE, 8);
      chattri(px, 17.3, pz, 2.6, "redstone", "marble");
      const qx = gx + rx * k * (span / 2 + 4), qz = gz + rz * k * (span / 2 + 4);
      solid(qx, qz, 6, 6);
    }
    const m = new THREE.Mesh(new THREE.PlaneGeometry(7, 1.7), new THREE.MeshStandardMaterial({ map: textSign([g.urdu, g.name], "#efe2c4", "#5b2314"), side: THREE.DoubleSide }));
    m.position.set(gx + Math.sin(ry) * 3.8, 12, gz + Math.cos(ry) * 3.8);
    m.rotation.y = ry;
    root.add(m);
    const m2 = m.clone();
    m2.position.set(gx - Math.sin(ry) * 3.8, 12, gz - Math.cos(ry) * 3.8);
    m2.rotation.y = ry + Math.PI;
    root.add(m2);
    const built = b.build(mats); g.group = built; root.add(built); b = new Batch();
  }

  /* ---- Data Darbar ---- */
  {
    const { x, z } = L.data;
    floor("marble", x, z, 110, 100, 0.2);
    block("marble", x, z - 5, 20, 9, 20);
    for (let i = -1; i <= 1; i++) for (const [ox, oz, ry] of [[i * 6, 10.2, 0], [i * 6, -10.2, 0], [10.2, i * 6, Math.PI / 2], [-10.2, i * 6, Math.PI / 2]])
      archWall("marble", x + ox, z - 5 + oz, 6, 7, 0.6, 4, 5.8, ry, CREAM);
    dome(x, 9, z - 5, 7, "plain", GREEN, 1.05);
    for (const [dx, dz] of [[-9, -14], [9, -14], [-9, 4], [9, 4]]) chattri(x + dx, 9.2, z + dz, 1.8, "marble", "gold", GOLD);
    for (let i = 0; i < 12; i++) {
      const px = x - 49.5 + i * 9;
      archWall("marble", px, z - 48, 9, 8, 3, 6, 6.5); solid(px, z - 48, 9, 3);
      box("marble", px, 8, z - 48, 9, 1, 4, CREAM);
      if (i % 2) dome(px, 9, z - 48, 1.8, "gold", GOLD);
    }
    for (const k of [-1, 1]) for (let i = 0; i < 9; i++) {
      const pz = z - 42 + i * 9;
      if (i === 4) continue;
      archWall("marble", x + k * 54, pz, 9, 7, 3, 6, 5.8, Math.PI / 2); solid(x + k * 54, pz, 3, 9);
      box("marble", x + k * 54, 7, pz, 4, 0.8, 9, CREAM);
      if (i % 2) dome(x + k * 54, 7.8, pz, 1.5, "plain", GREEN);
    }
    floor("redstone", x, z + 22, 44, 30, 0.23);
    minaret(x - 52, z - 45, 46, 2.4, "marble", "gold"); minaret(x + 52, z - 45, 46, 2.4, "marble", "gold");
    for (let i = -4; i <= 4; i++) box("neon", x + i * 11, 0.2, z + 42, 0.3, 5, 0.3, col(0x33ff88));
    finish(L.data);
  }

  /* ---- Lahore Museum ---- */
  {
    const { x, z } = L.museum;
    block("brick", x, z - 8, 70, 11, 24);
    for (let i = 0; i < 12; i++) if (Math.abs(i - 5.5) > 1.5) { archWall("redstone", x - 33 + i * 6, z + 5.5, 6, 9, 2, 3.6, 7.4); box("plain", x - 33 + i * 6, 0, z + 4.2, 3.6, 7, 0.3, DARK); }
    archWall("redstone", x, z + 7, 17, 17, 4, 8, 12.5);
    archWall("marble", x, z + 9.2, 10, 14.2, 0.5, 8.3, 12.9, 0, CREAM);
    box("plain", x, 0, z + 4.4, 9, 12, 0.3, DARK);
    dome(x, 17, z + 3, 5.5, "marble");
    for (const k of [-1, 1]) { chattri(x + k * 8, 17.3, z + 7, 1.8); dome(x + k * 30, 11, z - 8, 3.6, "marble"); chattri(x + k * 18, 11.3, z + 3, 2); minaret(x + k * 36, z + 5, 20, 1.3, "brick"); }
    crenels("marble", x - 35, z + 4, x + 35, z + 4, 11);
    // Zamzama cannon (Kim's gun)
    box("marble", x - 12, 0, z + 28, 8, 1.2, 4, CREAM);
    b.add("metal", UNIT.cyl, mx(x - 12, 2.2, z + 28, 0, 0.55, 7, 0.55, 0, Math.PI / 2), col(0x6b5a32));
    for (const k of [-1, 1]) b.add("metal", UNIT.torus, mx(x - 13.5, 2, z + 28 + k * 1.1, 0, 0.9, 0.9, 0.9), col(0x4a3d22));
    finish(L.museum);
  }

  /* ---- GPO, High Court ---- */
  {
    const { x, z } = L.gpo;
    block("brick", x, z, 44, 12, 18);
    for (let i = 0; i < 9; i++) for (const k of [-1, 1]) { archWall("redstone", x - 20 + i * 5, z + k * 9.6, 5, 5.6, 1.4, 3, 4.6); archWall("marble", x - 20 + i * 5, z + k * 9.4, 5, 5.6, 1, 3, 4.6, 0, CREAM, 5.8); }
    for (const k of [-1, 1]) { box("brick", x + k * 22, 0, z, 9, 18, 20); dome(x + k * 22, 18, z, 4.4, "plain", col(0xd8d2c4)); solid(x + k * 22, z, 9, 20); }
    box("brick", x, 12, z + 4, 9, 9, 9);
    cyl("marble", x, 0, z + 4, 0.1, 0.1);
    b.add("marble", UNIT.cyl, mx(x, 17.5, z + 8.7, 0, 2.3, 0.3, 2.3, Math.PI / 2), WHITE);
    box("plain", x, 17.4, z + 8.9, 0.15, 1.8, 0.08, DARK); box("plain", x + 0.6, 17.4, z + 8.9, 1.3, 0.15, 0.08, DARK);
    dome(x, 21, z + 4, 4, "marble");
    finish(L.gpo);
  }
  {
    const { x, z } = L.high;
    block("brick", x, z, 66, 13, 22);
    for (let i = 0; i < 13; i++) { archWall("redstone", x - 30 + i * 5, z + 12, 5, 7, 2, 3.2, 5.8); archWall("redstone", x - 30 + i * 5, z + 12, 5, 5.6, 2, 3, 4.8, 0, WHITE, 7.2); box("plain", x - 30 + i * 5, 0, z + 11.1, 3.2, 11.5, 0.2, DARK); }
    for (const [k, h] of [[-33, 24], [-11, 20], [11, 20], [33, 24]]) { cyl("brick", x + k, 0, z + 9, 3.4, h, WHITE, 8); chattri(x + k, h + 0.3, z + 9, 3); }
    dome(x, 13, z, 6, "marble");
    finish(L.high);
  }

  /* ---- Railway station ---- */
  {
    const { x, z } = L.station;
    block("brick", x, z + 12, 150, 11, 22);
    crenels("brick", x - 75, z + 23, x + 75, z + 23, 11);
    for (let i = 0; i < 20; i++) if (Math.abs(i - 9.5) > 2) { archWall("redstone", x - 71.25 + i * 7.5, z + 24, 7.5, 8, 2, 5, 6.8); box("plain", x - 71.25 + i * 7.5, 0, z + 23.1, 5, 6, 0.2, DARK); }
    archWall("brick", x, z + 25, 28, 17, 6, 11, 12);
    crenels("brick", x - 14, z + 27.5, x + 14, z + 27.5, 17);
    for (const dx of [-75, -40, -15, 15, 40, 75]) {
      const h = Math.abs(dx) === 15 ? 25 : 17;
      cyl("brick", x + dx, 0, z + 26, 4.2, h, WHITE, 8);
      cyl("redstone", x + dx, h, z + 26, 4.8, 1.4, WHITE, 8);
      b.add("metal", UNIT.cone, mx(x + dx, h + 4.5, z + 26, 0, 4.4, 6, 4.4), col(0x7d858b));
      solid(x + dx, z + 26, 7, 7);
    }
    b.add("metal", UNIT.cyl, mx(x, 7, z - 16, 0, 9, 140, 18, 0, Math.PI / 2), col(0x8b9297));
    const sg = new THREE.Mesh(new THREE.PlaneGeometry(16, 3), new THREE.MeshStandardMaterial({ map: textSign(["لاہور جنکشن", "LAHORE JUNCTION"], "#f4c430", "#111") }));
    sg.position.set(x, 14.3, z + 28.2); root.add(sg);
    finish(L.station);
  }

  /* ---- Chauburji ---- */
  {
    const { x, z } = L.chauburji;
    floor("grass", x, z, 40, 34, 0.14, GRASSC);
    archWall("mosaic", x, z, 16, 13, 8, 6.5, 10);
    solid(x - 6, z, 5, 8); solid(x + 6, z, 5, 8);
    for (const [dx, dz] of [[-10, -5], [10, -5], [-10, 5], [10, 5]]) {
      cyl("brick", x + dx, 0, z + dz, 2.3, 8, WHITE, 8);
      cyl("mosaic", x + dx, 8, z + dz, 2.6, 9, WHITE, 8);
      cyl("redstone", x + dx, 17, z + dz, 3.2, 0.8, WHITE, 8);
      chattri(x + dx, 18, z + dz, 1.8, "brick", "brick");
    }
    finish(L.chauburji);
  }

  /* ---- Charing Cross ---- */
  {
    const { x, z } = L.assembly;
    floor("footpath", x, z, 50, 44, 0.12);
    for (let i = 0; i < 4; i++) box("marble", x, i * 0.8, z, 20 - i * 3, 0.8, 20 - i * 3, CREAM);
    b.add("marble", new THREE.CylinderGeometry(0.9, 3, 46, 4), mx(x, 26, z, Math.PI / 4), WHITE);
    b.add("gold", UNIT.cone, mx(x, 51, z, Math.PI / 4, 1, 4, 1), GOLD);
    solid(x, z, 12, 12);
    const az = z + 40;
    block("concrete", x, az, 60, 14, 18, col(0xf0e6d2));
    for (let i = 0; i < 14; i++) cyl("marble", x - 26 + i * 4, 0, az - 10.5, 0.7, 11, CREAM);
    box("marble", x, 11, az - 10, 56, 1.6, 4, CREAM);
    dome(x, 14, az, 6, "marble");
    finish(L.assembly);
  }

  /* ---- Shalimar ---- */
  {
    const { x, z } = L.shalimar;
    const W = 130, H = 280, w = x - W, e = x + W, n = z - H / 2, s = z + H / 2;
    floor("grass", x, z, W * 2, H, 0.07, GRASSC);
    fwall("brick", w, n, e, n, 7, 2); fwall("brick", e, n, e, s, 7, 2); fwall("brick", w, s, w, n, 7, 2);
    fwall("brick", w, s, x - 9, s, 7, 2); fwall("brick", x + 9, s, e, s, 7, 2);
    archWall("redstone", x, s, 20, 14, 7, 9, 11);
    for (const k of [-1, 1]) chattri(x + k * 8, 14.3, s, 2.2);
    floor("brick", x, z, 9, H, 0.13); floor("brick", x, z, W * 2, 9, 0.14);
    box("water", x, 0.15, z - 70, 4, 0.1, 110, BLUE); box("water", x, 0.15, z + 70, 4, 0.1, 110, BLUE);
    box("marble", x, 0, z, 34, 0.8, 34, CREAM); box("water", x, 0.82, z, 30, 0.05, 30, BLUE);
    for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) b.add("glass", UNIT.cone, mx(x + i * 3.2, 1.6, z + j * 3.2, 0, 0.18, 1.6, 0.18), col(0xdff4ff));
    for (const k of [-1, 1]) {
      block("marble", x, z + k * 30, 18, 0.8, 8, CREAM);
      for (const dx of [-7, 7]) chattri(x + dx, 1, z + k * 30, 2.2, "marble", "brick");
      chattri(x + k * (W - 8), 7.4, n + 8, 4); chattri(x + k * (W - 8), 7.4, s - 8, 4);
    }
    for (const xx of [-105, -75, -45, -20, 20, 45, 75, 105]) for (let i = 0; i < 9; i++) if (Math.abs(i - 4) > 1) tree(x + xx, n + 20 + i * 30, 1);
    finish(L.shalimar);
  }

  /* ---- Gaddafi Stadium ---- */
  {
    const { x, z } = L.stadium;
    floor("footpath", x, z, 250, 250, 0.06);
    b.add("grass", UNIT.cyl, mx(x, 0.1, z, 0, 72, 0.2, 72), GRASSC);
    box("concrete", x, 0.12, z, 3, 0.2, 20, col(0xd8c39a));
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2, ry = -a + Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
      for (let t = 0; t < 4; t++) box("concrete", x + c * (78 + t * 5), 0, z + s * (78 + t * 5), 7.5 + t * 0.6, 3 + t * 3.4, 5, col(i % 8 < 4 ? 0x3f7f55 : 0xd8d2c4), ry);
      archWall("brick", x + c * 101, z + s * 101, 10, 16, 2, 6, 11.5, ry);
      box("marble", x + c * 101, 16, z + s * 101, 10, 0.8, 3, CREAM, ry);
      wallSeg(x + c * 101, z + s * 101, x + Math.cos(a + 0.098) * 101, z + Math.sin(a + 0.098) * 101, 12);
    }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.78, px = x + Math.cos(a) * 108, pz = z + Math.sin(a) * 108;
      cyl("metal", px, 0, pz, 1, 48, STONE, 8);
      box("lamp", px, 46, pz, 9, 5, 1, WHITE, -a + Math.PI / 2);
    }
    finish(L.stadium);
  }

  /* ---- Liberty ---- */
  {
    const { x, z } = L.liberty;
    cyl("grass", x, 0, z, 13, 0.5, GRASSC);
    cyl("redstone", x, 0, z, 4, 2, WHITE, 8);
    b.add("marble", new THREE.CylinderGeometry(0.4, 1.4, 14, 8), mx(x, 9, z), WHITE);
    for (let i = 0; i < 6; i++) b.add("neon", UNIT.torus, mx(x, 4 + i * 2, z, i, 2.6 - i * 0.3, 2.6 - i * 0.3, 0.6, Math.PI / 2), col([0xff3355, 0x33ddff, 0xffcc00][i % 3]));
    solid(x, z, 8, 8);
    finish(L.liberty);
  }

  /* ---- Tomb of Jahangir ---- */
  {
    const { x, z } = L.jahangir;
    floor("grass", x, z, 170, 170, 0.07, GRASSC);
    floor("brick", x, z, 10, 170, 0.12); floor("brick", x, z, 170, 10, 0.13);
    block("redstone", x, z, 64, 2, 64);
    block("redstone", x, z, 52, 7, 52);
    for (let i = -4; i <= 4; i++) for (const k of [-1, 1]) { archWall("redstone", x + i * 5.6, z + k * 27, 5.6, 7, 2, 3.8, 5.6); archWall("redstone", x + k * 27, z + i * 5.6, 5.6, 7, 2, 3.8, 5.6, Math.PI / 2); }
    box("marble", x, 7, z, 56, 0.8, 56, CREAM);
    box("marble", x, 7.8, z, 14, 1.6, 14);
    for (const [dx, dz] of [[-28, -28], [28, -28], [-28, 28], [28, 28]]) minaret(x + dx, z + dz, 30, 2.6, "brick", "marble");
    for (let i = 0; i < 40; i++) tree(x - 75 + (i % 10) * 16.5, z + [-72, -52, 52, 72][Math.floor(i / 10)], 1);
    finish(L.jahangir);
  }

  /* ---- malls ---- */
  for (const [l, accent, label] of [[L.emporium, 0xff7a00, "EMPORIUM MALL"], [L.packages, 0x00b894, "PACKAGES MALL"]] as const) {
    const { x, z } = l;
    floor("footpath", x, z, 150, 120, 0.06);
    block("concrete", x, z, 100, 20, 56, col(0xe8e4dc));
    box("glass", x, 0, z + 28.5, 70, 18, 1, col(0x9cc4d8));
    for (let i = 0; i < 15; i++) box("metal", x - 35 + i * 5, 0, z + 29.2, 0.3, 18, 0.3, col(0xdddddd));
    for (const y of [6, 12, 18]) box("neon", x, y, z + 29.3, 70, 0.35, 0.2, col(accent));
    box("concrete", x - 30, 20, z, 24, 8, 30, col(0xd0c8b8)); box("glass", x + 26, 20, z, 30, 5, 34, col(0x8fb0c8));
    const sg = new THREE.Mesh(new THREE.PlaneGeometry(36, 4.5), new THREE.MeshStandardMaterial({ map: textSign([label], "#111", "#fff", 1024, 128), emissive: 0x222222 }));
    sg.position.set(x, 22.6, z + 29.6); root.add(sg);
    finish(l);
  }

  return root;
}
