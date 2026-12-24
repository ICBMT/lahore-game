// Compiles raw OpenStreetMap (Overpass JSON) dumps into the compact game map.
// Data © OpenStreetMap contributors (ODbL).
import fs from "node:fs";

const DIR = process.argv[2] || "/tmp/osm";
const LAT0 = 31.565, LON0 = 74.32;
const MX = 111320 * Math.cos((LAT0 * Math.PI) / 180), MZ = 110950;
const proj = (p) => [(p.lon - LON0) * MX, -(p.lat - LAT0) * MZ];
const load = (n) => JSON.parse(fs.readFileSync(`${DIR}/${n}.json`, "utf8")).elements;

const names = [""];
const nameMap = new Map([["", 0]]);
const nameId = (tags = {}) => {
  let n = tags["name:en"] || tags["int_name"] || tags.name || "";
  if (/[\u0600-\u06FF]/.test(n) && !tags["name:en"]) n = n.replace(/[^\x20-\x7E]/g, "").trim() || n;
  n = n.trim().slice(0, 60);
  if (!nameMap.has(n)) { nameMap.set(n, names.length); names.push(n); }
  return nameMap.get(n);
};

function dp(pts, tol) {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0], pts[pts.length - 1]];
  let max = 0, idx = 0;
  const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    let t = L ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L : 0;
    t = Math.max(0, Math.min(1, t));
    const d = Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t);
    if (d > max) { max = d; idx = i; }
  }
  if (max <= tol) return [a, b];
  return dp(pts.slice(0, idx + 1), tol).slice(0, -1).concat(dp(pts.slice(idx), tol));
}

// delta encode, in units of 1/scale metres
function enc(pts, scale = 1) {
  const out = [];
  let px = 0, pz = 0;
  for (const [x, z] of pts) {
    const ix = Math.round(x * scale), iz = Math.round(z * scale);
    out.push(ix - px, iz - pz);
    px = ix; pz = iz;
  }
  return out;
}

/* ---------- roads ---------- */
const CLS = { motorway: 0, trunk: 0, primary: 1, secondary: 2, tertiary: 3, residential: 4, unclassified: 4, living_street: 4, motorway_link: 5, trunk_link: 5, primary_link: 5, pedestrian: 6 };
const roadEls = new Map();
for (const f of ["roads", "res", "walled", "mall", "liberty"]) {
  for (const e of load(f)) {
    if (e.type !== "way" || !e.geometry || e.tags?.building) continue;
    if (CLS[e.tags?.highway] === undefined) continue;
    roadEls.set(e.id, e);
  }
}
const key = (p) => `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`;
const use = new Map();
for (const e of roadEls.values()) for (const p of e.geometry) use.set(key(p), (use.get(key(p)) || 0) + 1);

const roads = [];
for (const e of roadEls.values()) {
  const t = e.tags;
  const c = CLS[t.highway];
  const oneway = t.oneway === "yes" || t.junction === "roundabout" || t.highway === "motorway" ? 1 : t.oneway === "-1" ? -1 : 0;
  let geom = e.geometry;
  if (oneway === -1) geom = [...geom].reverse();
  // split at junction vertices so simplification keeps connectivity
  let pts = [], seg = [];
  geom.forEach((p, i) => {
    seg.push(proj(p));
    if (i > 0 && (use.get(key(p)) > 1 || i === geom.length - 1)) {
      const s = dp(seg, c >= 4 ? 2.5 : 1.6);
      pts = pts.length ? pts.concat(s.slice(1)) : s;
      seg = [proj(p)];
    }
  });
  if (pts.length < 2) continue;
  const lanes = parseInt(t.lanes) || 0;
  let w = [16, 13, 11, 9, 6, 7, 6][c];
  if (lanes) w = Math.max(5, Math.min(22, lanes * 3.4 + 1));
  else if (oneway && c < 4) w = [13, 11, 10, 8][c];
  roads.push([c, nameId(t), oneway ? 1 : 0, Math.round(w), enc(pts)]);
}

/* ---------- buildings ---------- */
const bEls = new Map();
for (const f of ["walled", "mall", "liberty", "misc"]) {
  for (const e of load(f)) if (e.type === "way" && e.geometry && e.tags?.building) bEls.set(e.id, e);
}
const buildings = [];
for (const e of bEls.values()) {
  const t = e.tags;
  let pts = e.geometry.map(proj);
  pts = dp(pts, 1.2);
  pts.pop();
  if (pts.length < 3 || pts.length > 40) continue;
  let h = parseFloat(t.height) || (parseInt(t["building:levels"]) || 0) * 3.4;
  const kind = /mosque/.test(t.building) || t.religion === "muslim" ? 1
    : /church|cathedral/.test(t.building) || t.religion === "christian" ? 2
    : /commercial|retail|hotel|office/.test(t.building) || t.shop || t.tourism === "hotel" ? 3
    : /hospital|school|university|college|public|government/.test(t.building + " " + t.amenity) ? 4 : 0;
  buildings.push([Math.round(Math.min(h, 90)), t.name ? nameId(t) : 0, kind, enc(pts, 2)]);
}

/* ---------- environment ---------- */
const water = [], rails = [], parks = [];
for (const e of load("env")) {
  if (!e.geometry) continue;
  const t = e.tags;
  const pts = e.geometry.map(proj);
  if (t.waterway) {
    if (t.tunnel) continue;
    const w = t.waterway === "river" ? 260 : /Branch|Canal Road/.test(t.name || "") ? 26 : 8;
    water.push([w, enc(dp(pts, 4))]);
  } else if (t.railway) {
    const metro = t.railway === "subway" || t.railway === "light_rail";
    if (metro && t.service) continue;
    if (!metro && t.service) continue;
    rails.push([metro ? 1 : 0, enc(dp(pts, 3))]);
  } else if (t.leisure) {
    const s = dp(pts, 3);
    if (s.length >= 4) parks.push([nameId(t), enc(s)]);
  }
}

/* ---------- points of interest ---------- */
const pois = [], places = [], seen = new Set();
for (const e of load("poi")) {
  const t = e.tags, c = e.center || e;
  const nm = t["name:en"] || t.name;
  if (!nm || !/^[\x20-\x7E]+$/.test(nm) || c.lat === undefined) continue;
  const [x, z] = proj(c);
  if (t.place) { places.push([nameId(t), Math.round(x), Math.round(z)]); continue; }
  const cat = t.amenity === "place_of_worship" ? 1 : t.amenity === "hospital" ? 2 : /university|college/.test(t.amenity || "") ? 3
    : t.amenity === "marketplace" || t.shop ? 4 : t.tourism === "hotel" ? 5 : 0;
  const k = nm.toLowerCase();
  if (seen.has(k)) continue;
  seen.add(k);
  pois.push([nameId(t), cat, Math.round(x), Math.round(z)]);
}

const out = { names, roads, buildings, water, rails, parks, pois, places };
fs.mkdirSync("src/data", { recursive: true });
fs.writeFileSync("src/data/map.json", JSON.stringify(out));
console.log("roads", roads.length, "buildings", buildings.length, "pois", pois.length, "places", places.length,
  "size", (fs.statSync("src/data/map.json").size / 1e6).toFixed(2), "MB", "names", names.length);
console.log(places.map((p) => names[p[0]]).join("; "));
