import { useEffect, useMemo, useRef, useState } from "react";
import type { Game } from "../game/engine";
import { drawMap } from "../game/mapdraw";
import { pois, places, roads, transit } from "../game/data";
import { LANDMARKS } from "../game/landmarks";

interface Result { name: string; kind: string; x: number; z: number }

export default function MapScreen({ game, onClose }: { game: Game; onClose: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const view = useRef({ x: game.pos.x, z: game.pos.z, s: 0.22 });
  const [sel, setSel] = useState<Result | null>(null);
  const [q, setQ] = useState("");
  const [tick, setTick] = useState(0);
  const redraw = () => setTick((t) => t + 1);

  const index = useMemo(() => {
    const out: Result[] = LANDMARKS.map((l) => ({ name: l.name, kind: "Landmark", x: l.x, z: l.z }));
    for (const p of places) out.push({ name: p.name, kind: "Area", x: p.x, z: p.z });
    for (const l of game.transit.lines) for (const s of l.stations) out.push({ name: `${s.name} (${l.short})`, kind: "Station", x: s.entrance.x, z: s.entrance.z });
    const seen = new Set<string>();
    for (const r of roads) {
      if (!r.name || seen.has(r.name)) continue;
      seen.add(r.name);
      const m = r.pts[r.pts.length >> 1];
      out.push({ name: r.name, kind: "Road", x: m[0], z: m[1] });
    }
    const cats = ["Sight", "Worship", "Hospital", "Education", "Market", "Hotel"];
    for (const p of pois) out.push({ name: p.name, kind: cats[p.cat], x: p.x, z: p.z });
    return out;
  }, [game]);
  const results = q.length > 1 ? index.filter((r) => r.name.toLowerCase().includes(q.toLowerCase())).slice(0, 10) : [];

  useEffect(() => {
    const c = ref.current!;
    const dpr = Math.min(2, devicePixelRatio);
    const W = c.clientWidth, H = c.clientHeight;
    c.width = W * dpr; c.height = H * dpr;
    const g = c.getContext("2d")!;
    const { x, z, s } = view.current;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = "#14181c";
    g.fillRect(0, 0, W, H);
    g.save();
    g.translate(W / 2, H / 2);
    g.scale(s, s);
    g.translate(-x, -z);
    const x0 = x - W / 2 / s, x1 = x + W / 2 / s, z0 = z - H / 2 / s, z1 = z + H / 2 / s;
    drawMap(g, x0, z0, x1, z1, s, true);
    if (game.path.length) {
      g.strokeStyle = "#c084fc"; g.lineWidth = 4 / s;
      g.beginPath();
      game.path.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
      g.stroke();
    }
    g.restore();

    const sx = (wx: number) => (wx - x) * s + W / 2, sz = (wz: number) => (wz - z) * s + H / 2;
    const boxes: number[][] = [];
    const label = (text: string, px: number, py: number, color: string, font: string) => {
      if (px < -50 || px > W + 50 || py < 0 || py > H) return;
      g.font = font;
      const w = g.measureText(text).width, box = [px - w / 2 - 3, py - 9, px + w / 2 + 3, py + 6];
      if (boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) return;
      boxes.push(box);
      g.textAlign = "center";
      g.lineWidth = 3; g.strokeStyle = "rgba(10,12,14,.9)"; g.strokeText(text, px, py);
      g.fillStyle = color; g.fillText(text, px, py);
    };
    const dot = (wx: number, wz: number, color: string, r: number) => {
      g.fillStyle = color; g.beginPath(); g.arc(sx(wx), sz(wz), r, 0, 7); g.fill();
      g.strokeStyle = "#000"; g.lineWidth = 1.5; g.stroke();
    };
    if (s > 0.16) for (const [line, color] of [[transit.orange, "#fdba74"], [transit.metrobus, "#fca5a5"]] as const)
      for (const [name, wx, wz] of line.stations) label(name, sx(wx), sz(wz) - 8, color, "600 11px system-ui");
    for (const l of LANDMARKS) { dot(l.x, l.z, "#f59e0b", 5); label(l.name, sx(l.x), sz(l.z) - 10, "#fcd34d", "bold 13px system-ui"); }
    if (!game.mission) for (const m of game.missions) { dot(m.start[0], m.start[1], "#facc15", 7); label("★ " + m.title, sx(m.start[0]), sz(m.start[1]) + 18, "#fef08a", "bold 12px system-ui"); }
    // road names
    if (s > 0.18) {
      const used = new Map<string, number[][]>();
      const sorted = [...roads].filter((r) => r.name && (s > 0.9 || r.c <= (s > 0.45 ? 3 : 2))).sort((a, b) => a.c - b.c);
      for (const r of sorted) {
        const i = r.pts.length >> 1;
        const a = r.pts[Math.max(0, i - 1)], b = r.pts[i];
        const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
        if (mx < x0 || mx > x1 || mz < z0 || mz > z1) continue;
        const prev = used.get(r.name) ?? [];
        if (prev.some((p) => Math.hypot(sx(mx) - p[0], sz(mz) - p[1]) < 320)) continue;
        prev.push([sx(mx), sz(mz)]); used.set(r.name, prev);
        label(r.name, sx(mx), sz(mz), "#e5e7eb", "11px system-ui");
      }
    }
    for (const p of places) if (s > 0.12 || /^(Gulberg|Johar Town|Model Town|Samanabad|Anarkali|Township|Defence|Mughalpura|Ichhra|Shad Bagh|Baghban|Garden Town)/.test(p.name)) {
      if (/^(Kucha|Mohall|Katr|Gali)/.test(p.name) && s < 1.2) continue;
      label(p.name.toUpperCase(), sx(p.x), sz(p.z), "#7dd3fc", "600 11px system-ui");
    }
    if (s > 0.8) for (const p of pois) label(p.name, sx(p.x), sz(p.z), "#a7f3d0", "10px system-ui");
    if (sel) dot(sel.x, sel.z, "#ef4444", 8);
    g.save();
    g.translate(sx(game.pos.x), sz(game.pos.z));
    g.rotate(Math.PI - game.pos.h);
    g.fillStyle = "#38bdf8"; g.strokeStyle = "#fff"; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -12); g.lineTo(8, 9); g.lineTo(0, 4); g.lineTo(-8, 9); g.closePath(); g.fill(); g.stroke();
    g.restore();
  }, [tick, sel, game]);

  useEffect(() => {
    const c = ref.current!;
    const pointers = new Map<number, { x: number; y: number }>();
    let moved = 0, pinch = 0;
    const zoom = (f: number, px: number, py: number) => {
      const v = view.current, r = c.getBoundingClientRect();
      const ox = px - r.left - r.width / 2, oy = py - r.top - r.height / 2;
      const ns = Math.min(4, Math.max(0.03, v.s * f));
      v.x += ox / v.s - ox / ns; v.z += oy / v.s - oy / ns; v.s = ns;
      redraw();
    };
    const down = (e: PointerEvent) => { pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); moved = 0; pinch = 0; c.setPointerCapture(e.pointerId); };
    const move = (e: PointerEvent) => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved += Math.abs(dx) + Math.abs(dy);
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) zoom(d / pinch, (a.x + b.x) / 2, (a.y + b.y) / 2);
        pinch = d;
        return;
      }
      view.current.x -= dx / view.current.s; view.current.z -= dy / view.current.s;
      redraw();
    };
    const up = (e: PointerEvent) => {
      if (!pointers.delete(e.pointerId) || moved > 6 || pointers.size) return;
      const v = view.current, r = c.getBoundingClientRect();
      const x = v.x + (e.clientX - r.left - r.width / 2) / v.s, z = v.z + (e.clientY - r.top - r.height / 2) / v.s;
      const hit = LANDMARKS.find((l) => Math.hypot(l.x - x, l.z - z) * v.s < 12);
      const s = hit ? { name: hit.name, kind: "Landmark", x: hit.x, z: hit.z } : { name: "Dropped pin", kind: "Pin", x, z };
      setSel(s);
    };
    const wheel = (e: WheelEvent) => { e.preventDefault(); zoom(e.deltaY < 0 ? 1.25 : 0.8, e.clientX, e.clientY); };
    const key = (e: KeyboardEvent) => { if (e.code === "Escape" || (e.code === "KeyM" && !(e.target instanceof HTMLInputElement))) onClose(); };
    c.addEventListener("pointerdown", down); c.addEventListener("pointermove", move); c.addEventListener("pointerup", up); c.addEventListener("pointercancel", up);
    c.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("keydown", key);
    window.addEventListener("resize", redraw);
    return () => {
      c.removeEventListener("pointerdown", down); c.removeEventListener("pointermove", move); c.removeEventListener("pointerup", up); c.removeEventListener("pointercancel", up);
      c.removeEventListener("wheel", wheel);
      window.removeEventListener("keydown", key);
      window.removeEventListener("resize", redraw);
    };
  }, [onClose]);

  const go = (r: Result) => { view.current = { x: r.x, z: r.z, s: Math.max(view.current.s, 0.7) }; setSel(r); setQ(""); redraw(); };

  return (
    <div className="absolute inset-0 z-40 bg-neutral-950 text-white">
      <canvas ref={ref} className="h-full w-full cursor-crosshair touch-none" />
      <div className="absolute left-3 top-3 w-[min(340px,70vw)]">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search roads, areas, places… e.g. Mall Road"
          className="w-full rounded-lg border border-white/20 bg-black/85 px-3 py-2 text-sm outline-none focus:border-amber-400" />
        {results.length > 0 && (
          <div className="mt-1 max-h-[50vh] overflow-auto rounded-lg border border-white/10 bg-black/95">
            {results.map((r, i) => (
              <button key={i} onClick={() => go(r)} className="flex w-full justify-between gap-2 px-3 py-1.5 text-left text-sm hover:bg-white/10">
                <span className="truncate">{r.name}</span><span className="shrink-0 text-xs text-white/50">{r.kind}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <button onClick={onClose} className="absolute right-3 top-3 rounded-lg bg-white px-4 py-2 text-sm font-bold text-black">Close (M)</button>
      {sel && (
        <div className="absolute bottom-10 left-1/2 flex w-max max-w-[94vw] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-xl border border-white/15 bg-black/90 p-3">
          <div className="px-2"><div className="font-bold">{sel.name}</div><div className="text-xs text-white/50">{sel.kind} · {(Math.hypot(sel.x - game.pos.x, sel.z - game.pos.z) / 1000).toFixed(1)} km away</div></div>
          <button onClick={() => { game.setWaypoint(sel.x, sel.z); onClose(); }} className="rounded-lg bg-purple-500 px-4 py-2 text-sm font-bold">Set GPS</button>
          <button disabled={!!game.mission || game.wanted > 0} onClick={() => { game.teleport(sel.x, sel.z); onClose(); }} className="rounded-lg bg-amber-400 px-4 py-2 text-sm font-bold text-black disabled:opacity-40">Fast travel</button>
        </div>
      )}
      <div className="pointer-events-none absolute bottom-2 left-3 text-[11px] text-white/50">Drag to pan · scroll / pinch to zoom · click to drop a pin</div>
      <div className="pointer-events-none absolute bottom-2 right-3 text-[11px] text-white/50">Map data © OpenStreetMap contributors (ODbL)</div>
    </div>
  );
}
