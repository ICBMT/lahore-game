import { useCallback, useEffect, useRef, useState } from "react";
import type { Game, Hud, Quality, Weather } from "./game/engine";
import MapScreen from "./ui/MapScreen";

type Screen = "loading" | "title" | "play" | "menu" | "map" | "error";

const CONTROLS: [string, string][] = [
  ["W A S D / Arrows", "Walk · Drive · Steer"], ["Mouse", "Click to capture · or drag (wheel zooms)"], ["Left click", "Punch (mouse captured)"], ["Shift", "Sprint · Nitro boost in vehicle"], ["Space", "Jump · Handbrake / drift"],
  ["F", "Enter / exit vehicle · Board / leave train or bus"], ["E", "Start mission · Enter station · Leave platform"], ["B", "Rickshaw ride to your GPS point"], ["N", "Skip to next stop / end of ride"], ["Z", "Look behind (hold)"], ["Gamepad", "Sticks move + look · RT/LT gas/brake · X car · Y use · B ride"], ["H", "Horn"], ["R", "Radio station"], ["C", "Camera: chase · far · first person"],
  ["M", "City map, search, GPS, fast travel"], ["V", "Call a bike (on foot)"], ["G", "Reset vehicle to road"], ["Q", "Punch · Cross to other platform"], ["T", "Advance time"], ["X", "Abandon mission"], ["Esc / P", "Pause"],
];

function Toast({ toast }: { toast: Hud["toast"] }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!toast) return;
    setShow(true);
    const t = setTimeout(() => setShow(false), 3500);
    return () => clearTimeout(t);
  }, [toast?.id]);
  return show && toast ? <div className="rounded-lg bg-black/75 px-4 py-2 text-center text-sm font-medium">{toast.text}</div> : null;
}

function Banner({ banner }: { banner: Hud["banner"] }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!banner) return;
    setShow(true);
    const t = setTimeout(() => setShow(false), 5500);
    return () => clearTimeout(t);
  }, [banner?.id]);
  if (!show || !banner) return null;
  const color = /PASSED/.test(banner.title) ? "text-amber-300" : /FAILED|BUSTED|HOSPITAL/.test(banner.title) ? "text-red-400" : "text-white";
  return (
    <div className="absolute inset-x-0 top-[22%] bg-gradient-to-r from-transparent via-black/75 to-transparent px-4 py-4 text-center">
      <div className={`font-display text-3xl font-black italic tracking-tight sm:text-5xl ${color}`}>{banner.title}</div>
      <div className="mx-auto mt-1 max-w-2xl text-sm text-white/85">{banner.sub}</div>
    </div>
  );
}

export default function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const mini = useRef<HTMLCanvasElement>(null);
  const game = useRef<Game | null>(null);
  const [screen, setScreen] = useState<Screen>("loading");
  const [hud, setHud] = useState<Hud | null>(null);
  const [quality, setQuality] = useState<Quality>("medium");
  const [, force] = useState(0);
  const touch = typeof window !== "undefined" && matchMedia("(pointer: coarse)").matches;

  useEffect(() => {
    let dead = false;
    // let the loading screen paint before the city is generated
    const t = setTimeout(async () => {
      try {
        const { Game } = await import("./game/engine");
        if (dead) return;
        const g = new Game(canvas.current!);
        g.minimap = mini.current;
        g.onHud = setHud;
        g.onPause = (w) => { g.paused = true; g.keys.clear(); setScreen(w); };
        game.current = g;
        if (matchMedia("(pointer: coarse)").matches) { g.setQuality("low"); setQuality("low"); }
        setScreen("title");
      } catch (e) {
        console.error(e);
        setScreen("error");
      }
    }, 80);
    return () => { dead = true; clearTimeout(t); game.current?.dispose(); game.current = null; };
  }, []);

  const resume = useCallback(() => {
    const g = game.current!;
    g.paused = false;
    g.started = true;
    g.sound.start();
    setScreen("play");
    (document.activeElement as HTMLElement | null)?.blur();
  }, []);

  useEffect(() => {
    if (screen !== "menu") return;
    const k = (e: KeyboardEvent) => { if (e.code === "Escape" || e.code === "KeyP") resume(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [screen, resume]);

  const start = () => {
    resume();
    const g = game.current!;
    g.banner("LAHORE", "Zinda dilaan da shehar. Gold beacons are missions. Press M for the map and ride the Orange Line from any station.");
  };

  const settings = game.current && (
    <div className="flex flex-wrap justify-center gap-3 text-sm">
      <label className="flex items-center gap-2">Graphics
        <select value={quality} onChange={(e) => { const q = e.target.value as Quality; setQuality(q); game.current!.setQuality(q); }} className="rounded bg-neutral-800 px-2 py-1">
          <option value="low">Performance</option><option value="medium">Balanced</option><option value="high">Ultra</option>
        </select>
      </label>
      <label className="flex items-center gap-2">Weather
        <select value={game.current.weather} onChange={(e) => { game.current!.setWeather(e.target.value as Weather); force((n) => n + 1); }} className="rounded bg-neutral-800 px-2 py-1">
          <option value="clear">Clear</option><option value="smog">Winter smog</option><option value="monsoon">Monsoon rain</option>
        </select>
      </label>
      <label className="flex items-center gap-2">Time
        <select value="" onChange={(e) => { game.current!.time = Number(e.target.value); game.current!.setWeather(game.current!.weather); force((n) => n + 1); }} className="rounded bg-neutral-800 px-2 py-1">
          <option value="" disabled>Set…</option><option value="6.6">Fajr dawn</option><option value="12">Noon</option><option value="17.4">Golden hour</option><option value="20.5">Night</option>
        </select>
      </label>
    </div>
  );

  const playing = screen === "play";
  const hold = (code: string) => ({
    onPointerDown: (e: React.PointerEvent) => { e.preventDefault(); game.current?.keys.add(code); game.current?.action(code); },
    onPointerUp: () => game.current?.keys.delete(code),
    onPointerLeave: () => game.current?.keys.delete(code),
    onPointerCancel: () => game.current?.keys.delete(code),
  });
  const stick = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left - r.width / 2) / (r.width / 2), y = (e.clientY - r.top - r.height / 2) / (r.height / 2);
    if (game.current) game.current.touch = { x: Math.max(-1, Math.min(1, x * 1.4)), y: Math.max(-1, Math.min(1, y * 1.4)) };
  };
  const release = () => { if (game.current) game.current.touch = { x: 0, y: 0 }; };

  return (
    <div className="relative h-screen w-screen select-none overflow-hidden bg-neutral-950 text-white">
      <canvas ref={canvas} className="absolute inset-0 h-full w-full touch-none" />

      {/* HUD */}
      <div className={`pointer-events-none absolute inset-0 ${playing ? "" : "hidden"}`}>
        {hud && hud.flash > 0 && <div className="absolute inset-0" style={{ boxShadow: `inset 0 0 120px 30px rgba(200,0,0,${hud.flash * 0.7})` }} />}
        <div className="absolute right-3 top-3 text-right [text-shadow:0_2px_4px_#000]">
          <div className="font-display text-2xl font-black text-emerald-300">Rs {hud?.money.toLocaleString()}</div>
          <div className="text-xl tracking-widest">
            {[1, 2, 3, 4, 5].map((i) => <span key={i} className={i <= (hud?.wanted ?? 0) ? "text-amber-300" : "text-white/25"}>★</span>)}
          </div>
          <div className="text-sm font-semibold">{hud?.time}</div>
          <div className="text-[10px] text-white/50">{hud?.fps} fps</div>
        </div>

        <div className="absolute left-3 top-3 max-w-[60vw]">
          {hud?.mission && (
            <div className="rounded-lg border-l-4 border-emerald-400 bg-black/65 px-3 py-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">{hud.mission}</div>
              <div className="text-sm">{hud.objective}</div>
              <div className="mt-1 flex gap-4 text-xs text-white/70">
                {hud.timer !== null && <span className={hud.timer < 20 ? "font-bold text-red-400" : ""}>⏱ {Math.floor(hud.timer / 60)}:{String(Math.floor(hud.timer % 60)).padStart(2, "0")}</span>}
                {hud.waypoint !== null && <span>{Math.round(hud.waypoint)} m</span>}
              </div>
            </div>
          )}
          {hud?.transit && (
            <div className="mb-2 min-w-52 overflow-hidden rounded-lg bg-black/70">
              <div className="px-3 py-1 text-[11px] font-black uppercase tracking-wider text-white" style={{ background: hud.transit.color }}>{hud.transit.line}</div>
              <div className="px-3 py-1.5">
                <div className="text-base font-bold">{hud.transit.title}</div>
                <div className="text-xs text-white/70">{hud.transit.sub}</div>
              </div>
            </div>
          )}
          {!hud?.mission && hud?.waypoint != null && <div className="rounded-lg bg-black/65 px-3 py-1.5 text-sm text-purple-300">GPS · {(hud.waypoint / 1000).toFixed(2)} km</div>}
          {hud?.near && !hud.mission && (
            <div className="mt-2 hidden max-w-xs rounded-lg bg-black/55 px-3 py-2 sm:block">
              <div className="text-base font-bold text-amber-200">{hud.near.name}</div>
              <div className="text-sm text-amber-100/80" dir="rtl">{hud.near.urdu}</div>
              <div className="text-xs text-white/70">{hud.near.info}</div>
            </div>
          )}
        </div>

        <Banner banner={hud?.banner ?? null} />

        <div className="absolute inset-x-0 bottom-28 flex flex-col items-center gap-2 px-4 sm:bottom-8">
          <Toast toast={hud?.toast ?? null} />
          {hud?.radio && <div className="rounded-full bg-fuchsia-700/85 px-4 py-1 text-xs font-bold">♫ {hud.radio}</div>}
          {hud?.prompt && <div className="rounded-lg border border-white/40 bg-black/70 px-4 py-2 text-sm font-bold">{hud.prompt}</div>}
        </div>

        <div className={`absolute left-3 ${touch ? "bottom-44" : "bottom-3"}`}>
          <div className={`overflow-hidden rounded-full border-2 border-white/60 shadow-2xl ${touch ? "h-28 w-28" : "h-52 w-52"}`}>
            <canvas ref={mini} width={300} height={300} className="h-full w-full" />
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded bg-black/60"><div className="h-full bg-emerald-400" style={{ width: `${hud?.health ?? 100}%` }} /></div>
          {hud?.vehicle && <div className="mt-1 h-1.5 overflow-hidden rounded bg-black/60"><div className="h-full bg-sky-400" style={{ width: `${100 - hud.damage}%` }} /></div>}
        </div>

        <div className={`absolute right-3 text-right [text-shadow:0_2px_4px_#000] ${touch ? "bottom-48" : "bottom-3"}`}>
          {hud?.vehicle && (
            <>
              <div className="font-display text-4xl font-black italic sm:text-6xl">{Math.round(hud.speed)}<span className="ml-1 text-sm not-italic text-white/60">km/h</span></div>
              <div className="text-xs text-white/70">{hud.vehicle}</div>
              <div className="ml-auto mt-1 h-1.5 w-28 overflow-hidden rounded bg-black/60" title="Nitro (Shift)"><div className="h-full bg-orange-400" style={{ width: `${Math.round(hud.boost * 100)}%` }} /></div>
            </>
          )}
          <div className="font-display text-lg font-bold text-amber-200 sm:text-2xl">{hud?.road}</div>
          <div className="text-xs text-white/80">{hud?.area}</div>
        </div>
      </div>

      {playing && touch && (
        <>
          <div className="absolute bottom-4 left-4 h-36 w-36 touch-none rounded-full border-2 border-white/40 bg-black/30"
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); stick(e); }}
            onPointerMove={(e) => { if (e.buttons) stick(e); }} onPointerUp={release} onPointerCancel={release}>
            <div className="absolute left-1/2 top-1/2 h-12 w-12 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/40" />
          </div>
          <div className="absolute bottom-4 right-4 grid touch-none grid-cols-4 gap-2 text-xs font-bold">
            {[["KeyF", "F"], ["KeyE", "USE"], ["KeyB", "RIDE"], ["KeyH", "HORN"], ["KeyM", "MAP"], ["KeyN", "SKIP"], ["ShiftLeft", "RUN"], ["Space", "BRAKE"], ["KeyC", "CAM"], ["KeyR", "RADIO"], ["KeyQ", "Q"], ["Escape", "❚❚"]].map(([c, l]) => (
              <button key={c} {...hold(c)} className="h-12 w-12 rounded-full border border-white/40 bg-black/50 active:bg-white/40">{l}</button>
            ))}
          </div>
        </>
      )}

      {screen === "loading" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-neutral-950">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-amber-400 border-t-transparent" />
          <div className="font-display text-2xl font-black">Building Lahore…</div>
          <div className="text-sm text-white/60">Laying real streets, raising minarets, waking up the rickshaws</div>
        </div>
      )}
      {screen === "error" && (
        <div className="absolute inset-0 flex items-center justify-center bg-neutral-950 p-8 text-center">
          This game needs WebGL 2. Please try a recent Chrome, Edge, Firefox or Safari with hardware acceleration turned on.
        </div>
      )}

      {screen === "title" && (
        <div className="absolute inset-0 flex flex-col justify-between overflow-auto bg-gradient-to-r from-black/85 via-black/35 to-transparent p-6 sm:p-12">
          <div>
            <div className="text-sm font-bold tracking-[0.4em] text-amber-300">OPEN WORLD</div>
            <h1 className="font-display text-5xl font-black italic leading-none tracking-tighter sm:text-8xl">GRAND<br />LAHORE</h1>
            <div className="mt-2 text-2xl text-amber-100" dir="ltr">زندہ دلانِ لاہور</div>
            <p className="mt-3 max-w-md text-sm text-white/80">
              The real street map of Lahore in 3D: Androon Shehr to Gulberg and Johar Town. Drive over real flyovers, ride the Orange Line and Metrobus, hail rickshaws, take on missions and dodge the police.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <button onClick={start} className="rounded-full bg-amber-400 px-10 py-3 text-lg font-black text-black transition hover:scale-105 hover:bg-amber-300">CHALO! PLAY</button>
            </div>
            <div className="mt-5 flex justify-start">{settings}</div>
          </div>
          <div className="mt-6 text-[11px] text-white/50">Map data © OpenStreetMap contributors (ODbL). Buildings without survey data and all characters are procedurally generated; landmarks are artistic reconstructions.</div>
        </div>
      )}

      {screen === "menu" && (
        <div className="absolute inset-0 flex items-center justify-center overflow-auto bg-black/75 p-4 backdrop-blur-sm">
          <div className="max-h-full w-full max-w-3xl overflow-auto rounded-2xl border border-white/10 bg-neutral-900/95 p-6">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-3xl font-black italic">PAUSED</h2>
              <button onClick={resume} className="rounded-full bg-amber-400 px-6 py-2 font-black text-black">Resume</button>
            </div>
            <div className="mt-4">{settings}</div>
            <div className="mt-5 grid gap-x-8 gap-y-1 text-sm sm:grid-cols-2">
              {CONTROLS.map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3 border-b border-white/5 py-1"><kbd className="font-bold text-amber-200">{k}</kbd><span className="text-right text-white/70">{v}</span></div>
              ))}
            </div>
            <h3 className="mt-5 font-bold">Missions ({hud?.done.length ?? 0}/{game.current?.missions.length})</h3>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {game.current?.missions.map((m) => (
                <div key={m.id} className="rounded-lg bg-white/5 p-3 text-sm">
                  <div className="flex justify-between font-bold"><span>{hud?.done.includes(m.id) ? "✓ " : ""}{m.title}</span><span className="text-emerald-300">Rs {m.reward.toLocaleString()}</span></div>
                  <div className="text-xs text-white/60">{m.brief}</div>
                  <button onClick={() => { game.current!.setWaypoint(m.start[0], m.start[1]); resume(); }} className="mr-2 mt-2 rounded bg-purple-500/80 px-2 py-1 text-xs font-bold">GPS</button>
                  <button disabled={!!game.current?.mission || (game.current?.wanted ?? 0) > 0} onClick={() => { const g = game.current!; g.teleport(m.start[0], m.start[1]); resume(); g.startMission(m); }} className="mt-2 rounded bg-amber-400 px-2 py-1 text-xs font-bold text-black disabled:opacity-40">Start now</button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {screen === "map" && game.current && <MapScreen game={game.current} onClose={resume} />}
    </div>
  );
}
