import { allSegs, parks, rails, segGrid, water, buildings, transit, Seg, Pt } from "./data";

const major = allSegs.filter((s) => s.c <= 3 || s.c === 5);
const big = allSegs.filter((s) => s.c <= 2);

function line(g: CanvasRenderingContext2D, pts: Pt[]) {
  g.beginPath();
  pts.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])));
  g.stroke();
}

/** draws the city in world coordinates; context must already be transformed */
export function drawMap(g: CanvasRenderingContext2D, x0: number, z0: number, x1: number, z1: number, scale: number, full: boolean) {
  const vis = (s: Seg) => Math.max(s.ax, s.bx) > x0 && Math.min(s.ax, s.bx) < x1 && Math.max(s.az, s.bz) > z0 && Math.min(s.az, s.bz) < z1;
  g.fillStyle = "#27452e";
  for (const p of parks) {
    if (p.x1 < x0 || p.x0 > x1 || p.z1 < z0 || p.z0 > z1) continue;
    g.beginPath();
    p.pts.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])));
    g.fill();
  }
  g.strokeStyle = "#1f5673";
  g.lineCap = "round";
  for (const w of water) { g.lineWidth = Math.max(w.w, 2 / scale); line(g, w.pts); }
  if (scale > 0.5) {
    g.fillStyle = "#3a3f45";
    for (const b of buildings) {
      if (b.cx < x0 || b.cx > x1 || b.cz < z0 || b.cz > z1) continue;
      g.beginPath();
      b.pts.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])));
      g.fill();
    }
  }
  const list: Seg[] = [];
  if (!full || scale > 0.28) {
    if ((x1 - x0) < 4000) {
      const seen = new Set<Seg>();
      segGrid.query((x0 + x1) / 2, (z0 + z1) / 2, Math.max(x1 - x0, z1 - z0) / 2, (s) => { if (!seen.has(s) && vis(s)) { seen.add(s); list.push(s); } });
    } else for (const s of allSegs) if (vis(s)) list.push(s);
  } else for (const s of scale > 0.09 ? major : big) if (vis(s)) list.push(s);
  const styles: [number[], string, number, number][] = [
    [[4], "#6d737b", 6, 0.8], [[6], "#9b7b62", 5, 0.8], [[3], "#b9bec5", 10, 1.1], [[2], "#e4e6e9", 12, 1.4], [[5], "#d9b866", 7, 1], [[1], "#f2c65c", 15, 2], [[0], "#f08c4a", 17, 2.4],
  ];
  for (const [cls, color, w, min] of styles) {
    g.strokeStyle = color;
    g.lineWidth = Math.max(w, min / scale);
    g.beginPath();
    for (const s of list) if (cls.includes(s.c)) { g.moveTo(s.ax, s.az); g.lineTo(s.bx, s.bz); }
    g.stroke();
  }
  // flyovers and bridges get a dark casing so they read above the streets
  const decks = list.filter((s) => Math.max(s.ya, s.yb) > 3);
  for (const [color, width] of [["#111418", 17], ["#ffe3a3", 10]] as const) {
    g.strokeStyle = color;
    g.lineWidth = Math.max(width, (width / 6) / scale);
    g.beginPath();
    for (const s of decks) { g.moveTo(s.ax, s.az); g.lineTo(s.bx, s.bz); }
    g.stroke();
  }
  g.strokeStyle = "#8b8f94";
  g.lineWidth = 1.5 / scale;
  if (scale > 0.09) for (const r of rails) if (!r.metro) line(g, r.pts);
  for (const [l, color] of [[transit.metrobus, "#e11d2e"], [transit.orange, "#ff7a1a"]] as const) {
    g.strokeStyle = color;
    g.lineWidth = 3 / scale;
    line(g, l.path);
    g.fillStyle = "#fff";
    for (const [, x, z] of l.stations) {
      if (x < x0 || x > x1 || z < z0 || z > z1) continue;
      g.beginPath(); g.arc(x, z, 4 / scale, 0, 7); g.fill(); g.stroke();
    }
  }
}
