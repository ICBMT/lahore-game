import * as THREE from "three";
import { makeSky } from "./sky";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { World } from "./world";
import { Crowd, Vehicle, angleDiff, randomEdge, trafficType } from "./actors";
import { initVehicleMats, makeHuman, VType } from "./models";
import { LANDMARKS } from "./landmarks";
import { Mission, makeMissions, snap } from "./missions";
import { Sound, STATIONS } from "./audio";
import { Pt, adj, areaName, isWalled, nearestNode, nearestRoad, nodeX, nodeY, nodeZ, route, segGrid, surfaceY, toWorld } from "./data";
import { Transit, TransitHud } from "./transit";
import { drawMap } from "./mapdraw";

export type Quality = "low" | "medium" | "high";
export type Weather = "clear" | "smog" | "monsoon";

export interface Hud {
  health: number; money: number; wanted: number; speed: number; vehicle: string | null;
  road: string; area: string; time: string; prompt: string; objective: string; timer: number | null;
  mission: string | null; toast: { text: string; id: number } | null; banner: { title: string; sub: string; id: number } | null;
  radio: string; fps: number; weather: Weather; damage: number; flash: number; waypoint: number | null;
  near: { name: string; urdu: string; info: string } | null; done: string[];
  transit: TransitHud | null; boost: number; inTaxi: boolean;
}

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uSpeed: { value: 0 }, uWanted: { value: 0 } },
  vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uSpeed; uniform float uWanted; varying vec2 vUv;
  void main(){
    vec2 d = vUv-0.5; float r = dot(d,d);
    vec3 c = texture2D(tDiffuse,vUv).rgb;
    if(uSpeed>0.01){ for(int i=1;i<5;i++) c += texture2D(tDiffuse, vUv - d*float(i)*0.008*uSpeed*r*3.0).rgb; c/=5.0; }
    float l = dot(c,vec3(0.299,0.587,0.114));
    c = mix(vec3(l),c,1.12);
    c *= mix(vec3(0.96,0.99,1.05), vec3(1.06,1.01,0.94), smoothstep(0.0,0.7,l));
    c *= 1.0 - r*0.55;
    gl_FragColor = vec4(c,1.0);
  }`,
};

export class Game {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(62, 1, 0.4, 9000);
  composer: EffectComposer;
  bloom: UnrealBloomPass;
  grade: ShaderPass;
  world: World;
  crowd: Crowd;
  sound = new Sound();
  vehicles: Vehicle[] = [];
  current: Vehicle | null = null;
  transit: Transit;
  private taxi: { v: Vehicle; path: Pt[]; dest: Pt; length: number } | null = null;
  private steerS = 0;
  private walkV = { x: 0, z: 0 };
  private boost = 1;
  private boosting = false;
  private padLook = { x: 0, y: 0 };
  private padMove = { x: 0, y: 0 };
  private padGas = 0;
  private padDown = new Set<number>();
  private unlockIntent = false;
  player = { x: 0, z: 0, y: 0, vy: 0, h: 0, phase: 0, health: 100, punch: 0 };
  human = makeHuman(0xf2eee3, 0xf2eee3, { vest: 0x22262e });
  keys = new Set<string>();
  touch = { x: 0, y: 0 };
  camYaw = 0;
  camPitch = 0.13;
  camDist = 1;
  camMode = 0;
  private lastLook = 0;
  private camPos = new THREE.Vector3();
  money = 500;
  wanted = 0;
  private heat = 0;
  private bustT = 0;
  time = 17.2;
  clockRun = true;
  weather: Weather = "clear";
  private wet = 0;
  quality: Quality = "medium";
  paused = true;
  started = false;
  private raf = 0;
  private last = 0;
  private elapsed = 0;
  private sun = new THREE.DirectionalLight(0xffffff, 3);
  private hemi = new THREE.HemisphereLight(0xbfd8ff, 0x8a7358, 0.8);
  private sky = makeSky();
  private envScene = new THREE.Scene();
  private pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private envTime = -99;
  private stars: THREE.Points;
  private rain: THREE.LineSegments;
  private lights: THREE.PointLight[] = [];
  private head = new THREE.SpotLight(0xfff1d0, 0, 70, 0.55, 0.6, 1.2);
  private beacons: THREE.Mesh[] = [];
  private marker: THREE.Group;
  private kites: THREE.Mesh[] = [];
  private birds: THREE.InstancedMesh;
  private birdData: { x: number; z: number; r: number; h: number; p: number }[] = [];
  private pickups: { m: THREE.Mesh; cool: number }[] = [];
  missions: Mission[];
  mission: Mission | null = null;
  stage = 0;
  private cp = 0;
  private timer: number | null = null;
  private target: Vehicle | null = null;
  private remaining: Pt[] = [];
  private done: string[] = [];
  waypoint: Pt | null = null;
  path: Pt[] = [];
  private pathT = 0;
  private toastV: Hud["toast"] = null;
  private bannerV: Hud["banner"] = null;
  private ids = 1;
  private roadName = "";
  private area = "";
  private nearL: Hud["near"] = null;
  private slowT = 0;
  private hudT = 0;
  private fps = 60;
  private slowFrames = 0;
  private damageFx = 0;
  private radioT = 0;
  minimap: HTMLCanvasElement | null = null;
  onHud: (h: Hud) => void = () => {};
  onPause: (what: "menu" | "map") => void = () => {};
  private cleanup: (() => void)[] = [];

  constructor(public canvas: HTMLCanvasElement) {
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" }));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.pmrem = new THREE.PMREMGenerator(r);
    this.scene.fog = new THREE.FogExp2(0xd8c7a8, 0.0018);

    this.world = new World();
    initVehicleMats(this.world.mats);
    this.scene.add(this.world.group);
    this.crowd = new Crowd(170);
    this.scene.add(this.crowd.group, this.human.root);

    this.envScene.add(new THREE.Mesh(this.sky.mesh.geometry, this.sky.mesh.material));
    const gnd = new THREE.Mesh(new THREE.CircleGeometry(3000, 24), new THREE.MeshBasicMaterial({ color: 0x8a7658 }));
    gnd.rotation.x = -Math.PI / 2; gnd.position.y = -5;
    this.envScene.add(gnd);
    this.scene.add(this.sky.mesh, this.hemi, this.sun, this.sun.target);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -90; sc.right = sc.top = 90; sc.near = 1; sc.far = 500;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0003;
    this.sun.shadow.normalBias = 0.6;

    for (let i = 0; i < 6; i++) {
      const l = new THREE.PointLight(0xffb45e, 0, 30, 1.6);
      this.lights.push(l);
      this.scene.add(l);
    }
    this.scene.add(this.head, this.head.target);

    // stars
    const sp: number[] = [];
    for (let i = 0; i < 1200; i++) {
      const a = Math.random() * 6.283, b = Math.random() * 1.4 + 0.1;
      sp.push(Math.cos(a) * Math.cos(b) * 5000, Math.sin(b) * 5000, Math.sin(a) * Math.cos(b) * 5000);
    }
    this.stars = new THREE.Points(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(sp, 3)), new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, color: 0xcdd8ff, transparent: true, opacity: 0, fog: false }));
    this.scene.add(this.stars);

    const rp: number[] = [];
    for (let i = 0; i < 3500; i++) {
      const x = Math.random() * 60 - 30, y = Math.random() * 30, z = Math.random() * 60 - 30;
      rp.push(x, y, z, x + 0.05, y + 0.7, z);
    }
    this.rain = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(rp, 3)), new THREE.LineBasicMaterial({ color: 0xaac4dd, transparent: true, opacity: 0.35 }));
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.scene.add(this.rain);

    // mission beacons
    this.missions = makeMissions();
    const beacon = (color: number, r = 2.2) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 40, 24, 1, true).translate(0, 20, 0), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
      this.scene.add(m);
      return m;
    };
    for (const m of this.missions) {
      const b = beacon(0xffc400);
      b.position.set(m.start[0], 0, m.start[1]);
      this.beacons.push(b);
    }
    this.marker = new THREE.Group();
    const mk = beacon(0x22ffaa, 3.5);
    this.scene.remove(mk);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(3.6, 0.2, 8, 40), new THREE.MeshBasicMaterial({ color: 0x22ffaa }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.3;
    this.marker.add(mk, ring);
    this.marker.visible = false;
    this.scene.add(this.marker);

    // Basant kites
    const kg = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([0, 1, 0, -0.8, 0, 0, 0, -1, 0, 0, 1, 0, 0, -1, 0, 0.8, 0, 0], 3));
    kg.computeVertexNormals();
    for (let i = 0; i < 70; i++) {
      const k = new THREE.Mesh(kg, new THREE.MeshBasicMaterial({ color: [0xff3b30, 0xffcc00, 0x34c759, 0x007aff, 0xff2d92, 0xffffff][i % 6], side: THREE.DoubleSide }));
      k.userData = { x: -1400 + Math.random() * 2400, z: -2800 + Math.random() * 1800, y: 35 + Math.random() * 60, p: Math.random() * 9 };
      this.kites.push(k);
      this.scene.add(k);
    }
    // pigeons & kites (birds) around landmarks
    const bg = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([-0.5, 0.1, -0.1, 0, 0, 0.15, 0, 0, -0.15, 0.5, 0.1, -0.1, 0, 0, -0.15, 0, 0, 0.15], 3));
    this.birds = new THREE.InstancedMesh(bg, new THREE.MeshBasicMaterial({ color: 0x3a3d44, side: THREE.DoubleSide }), 240);
    this.birds.frustumCulled = false;
    const roosts = LANDMARKS.filter((l) => /Minar|Badshahi|Data|Wazir|Fort|Delhi|Liberty|Shalimar/.test(l.name));
    for (let i = 0; i < 240; i++) {
      const l = roosts[i % roosts.length];
      this.birdData.push({ x: l.x, z: l.z, r: 8 + Math.random() * 45, h: 14 + Math.random() * 35, p: Math.random() * 100 });
    }
    this.scene.add(this.birds);

    this.transit = new Transit(this.world, {
      money: () => this.money,
      pay: (n) => { this.money -= n; },
      toast: (t) => this.toast(t),
      banner: (a, b) => this.banner(a, b),
      chime: () => this.sound.pickup(),
      wanted: () => this.wanted,
    });
    this.scene.add(this.transit.group);
    this.buildPickups();

    // start on the road by the Badshahi Mosque
    const sr = nearestRoad(...toWorld(31.5866, 74.3122), 600, (q) => q.c >= 1 && q.c <= 3 && Math.hypot(q.bx - q.ax, q.bz - q.az) > 25)!;
    const start = [sr.x, sr.z];
    this.player.x = start[0]; this.player.z = start[1];
    this.spawnStarterCars();
    const bl = LANDMARKS.find((l) => l.name === "Badshahi Mosque")!;
    let yaw = Math.atan2(sr.seg.bx - sr.seg.ax, sr.seg.bz - sr.seg.az);
    if (Math.abs(angleDiff(Math.atan2(bl.x - start[0], bl.z - start[1]), yaw)) > Math.PI / 2) yaw += Math.PI;
    this.camYaw = yaw;
    this.player.h = this.camYaw;

    this.composer = new EffectComposer(r);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.3, 0.5, 0.92);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);

    this.bindInput();
    this.setQuality("medium");
    this.updateSky(true);
    this.world.update(this.player.x, this.player.z, 1e9);
    this.raf = requestAnimationFrame(this.loop);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.cleanup.forEach((f) => f());
    this.renderer.dispose();
    void this.sound.ctx?.close();
  }

  setQuality(q: Quality) {
    this.quality = q;
    const pr = q === "low" ? 0.75 : q === "medium" ? Math.min(1.1, devicePixelRatio) : Math.min(1.75, devicePixelRatio);
    this.renderer.setPixelRatio(pr);
    this.composer.setPixelRatio(pr);
    this.bloom.enabled = q !== "low";
    this.sun.castShadow = q !== "low";
    const size = q === "high" ? 4096 : 2048;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.world.radius = q === "low" ? 1 : q === "medium" ? 2 : 3;
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private bindInput() {
    const on = <K extends keyof WindowEventMap>(t: EventTarget, e: K, f: (ev: WindowEventMap[K]) => void) => {
      t.addEventListener(e, f as EventListener);
      this.cleanup.push(() => t.removeEventListener(e, f as EventListener));
    };
    on(window, "resize", () => this.resize());
    on(window, "keydown", (e) => {
      if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab"].includes(e.code)) e.preventDefault();
      if (this.paused) return;
      this.keys.add(e.code);
      if (!e.repeat) this.action(e.code);
    });
    on(window, "keyup", (e) => this.keys.delete(e.code));
    on(window, "blur", () => this.keys.clear());
    on(document, "pointerlockchange" as keyof WindowEventMap, () => {
      if (document.pointerLockElement === this.canvas) return;
      if (!this.unlockIntent && !this.paused) this.onPause("menu");
      this.unlockIntent = false;
    });
    on(this.canvas, "mousemove", (e) => {
      if (document.pointerLockElement === this.canvas && !this.paused) look(e.movementX * 0.7, e.movementY * 0.7);
    });
    let drag = false, lx = 0, ly = 0;
    const look = (dx: number, dy: number) => {
      this.camYaw -= dx * 0.004;
      this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * 0.003, -0.25, 1.25);
      this.lastLook = this.elapsed;
    };
    on(this.canvas, "pointerdown", (e) => {
      if (document.pointerLockElement === this.canvas) {
        if (e.button === 0 && !this.current && !this.transit.busy && !this.paused) this.punch();
        return;
      }
      // click to capture the mouse; dragging still works where capture is not allowed
      if (e.pointerType === "mouse" && !this.paused) {
        try { void (this.canvas.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => {}); } catch { /* sandboxed frame */ }
      }
      drag = true; lx = e.clientX; ly = e.clientY;
      this.canvas.setPointerCapture(e.pointerId);
    });
    on(this.canvas, "pointermove", (e) => {
      if (!drag || this.paused || document.pointerLockElement === this.canvas) return;
      look(e.clientX - lx, e.clientY - ly);
      lx = e.clientX; ly = e.clientY;
    });
    on(this.canvas, "pointerup", () => (drag = false));
    on(this.canvas, "pointercancel", () => (drag = false));
    on(this.canvas, "wheel", (e) => (this.camDist = THREE.MathUtils.clamp(this.camDist * (1 + Math.sign(e.deltaY) * 0.1), 0.5, 3.5)));
  }

  private pause(what: "menu" | "map") {
    if (document.pointerLockElement === this.canvas) {
      this.unlockIntent = true;
      document.exitPointerLock();
    }
    this.onPause(what);
  }

  private pollPad(dt: number) {
    const pad = navigator.getGamepads?.().find((g) => g && g.mapping === "standard");
    if (!pad) return;
    const dz = (v: number) => (Math.abs(v) < 0.15 ? 0 : v);
    this.padMove = { x: dz(pad.axes[0]), y: dz(pad.axes[1]) };
    this.padLook = { x: dz(pad.axes[2]), y: dz(pad.axes[3]) };
    this.padGas = dz(pad.buttons[7].value) - dz(pad.buttons[6].value);
    if (this.padLook.x || this.padLook.y) {
      this.camYaw -= this.padLook.x * dt * 2.8;
      this.camPitch = THREE.MathUtils.clamp(this.camPitch + this.padLook.y * dt * 1.6, -0.25, 1.25);
      this.lastLook = this.elapsed;
    }
    const map: [number, string][] = [[0, "Space"], [1, "KeyB"], [2, "KeyF"], [3, "KeyE"], [4, "ShiftLeft"], [5, "KeyH"], [8, "KeyM"], [9, "Escape"], [12, "KeyC"], [13, "KeyN"], [14, "KeyQ"], [15, "KeyR"]];
    for (const [i, code] of map) {
      const down = pad.buttons[i]?.pressed;
      if (down && !this.padDown.has(i)) { this.padDown.add(i); this.keys.add(code); this.action(code); }
      else if (!down && this.padDown.delete(i)) this.keys.delete(code);
    }
  }

  action(code: string) {
    if (this.paused) return;
    if (this.taxi && ["KeyF", "Enter", "KeyN", "KeyB", "KeyQ", "Space", "KeyV", "KeyE"].includes(code)) {
      if (code === "KeyF" || code === "Enter") this.endTaxi(false);
      else if (code === "KeyN") this.skipTaxi();
      return;
    }
    if (!this.current && !this.taxi && !(code === "KeyE" && this.nearMission()) && this.transit.key(code === "Enter" ? "KeyF" : code, this.player)) return;
    if (code === "KeyF" || code === "Enter") this.toggleVehicle();
    else if (code === "KeyB" && !this.current) this.hail();
    else if (code === "KeyE") this.tryMission();
    else if (code === "KeyH") {
      this.sound.horn(this.current?.type ?? "mehran");
      this.crowd.scare(this.pos.x, this.pos.z, 9);
    } else if (code === "KeyR") {
      this.sound.station = (this.sound.station + 1) % STATIONS.length;
      this.radioT = 3;
    } else if (code === "KeyC") this.camMode = (this.camMode + 1) % 3;
    else if (code === "KeyM" || code === "Tab") this.pause("map");
    else if (code === "Escape" || code === "KeyP") this.pause("menu");
    else if (code === "KeyT") this.time = (this.time + 2) % 24;
    else if (code === "KeyX" && this.mission) this.failMission("Mission abandoned");
    else if (code === "KeyV" && !this.current) this.callVehicle("bike");
    else if (code === "Space" && !this.current && this.player.y - this.floorUnder() < 0.05) this.player.vy = 4.4;
    else if (code === "KeyQ" && !this.current) this.punch();
    else if (code === "KeyG" && this.current) this.unstick();
  }

  get pos() { return this.current ?? this.player; }

  toast(text: string) { this.toastV = { text, id: this.ids++ }; }
  banner(title: string, sub: string) { this.bannerV = { title, sub, id: this.ids++ }; }

  private floorUnder() {
    return this.transit.floor() ?? surfaceY(this.player.x, this.player.z, this.player.y);
  }

  /* ---------- ride-hailing: a rickshaw takes you to the GPS point ---------- */
  private hail() {
    if (this.wanted > 0) return this.toast("No driver will stop while the police want you");
    const dest = this.objectivePoint();
    if (!dest) { this.toast("Pick a destination on the map (M), then press B"); return; }
    const p = this.player;
    let v = this.vehicles.find((v) => ["rickshaw", "qingqi", "tanga"].includes(v.type) && v.hasDriver && v.tag !== "target" && Math.hypot(v.x - p.x, v.z - p.z) < 14 && Math.abs(v.y - p.y) < 1.5);
    if (!v) {
      v = this.parkBeside("rickshaw", p.x, p.z, 4, 0x14804a);
      v.hasDriver = true;
      v.build(this.scene);
    }
    const path = route(v.x, v.z, dest[0], dest[1]);
    if (path.length < 2) return this.toast("The driver doesn't know that way");
    const length = path.reduce((a, q, i) => (i ? a + Math.hypot(q[0] - path[i - 1][0], q[1] - path[i - 1][1]) : 0), 0);
    v.mode = "taxi";
    v.tag = "mission";
    this.taxi = { v, path, dest: [dest[0], dest[1]], length };
    this.banner("RICKSHAW", `"Chalo ji!" Fare about Rs ${this.fare(length)} · N skips the ride · F gets off`);
  }
  private fare(m: number) { return Math.round((30 + m * 0.03) / 10) * 10; }
  private endTaxi(arrived: boolean) {
    const t = this.taxi;
    if (!t) return;
    const v = t.v, p = this.player;
    const gone = arrived ? t.length : Math.max(0, t.length - Math.hypot(t.dest[0] - v.x, t.dest[1] - v.z));
    const cost = Math.min(this.money, this.fare(gone));
    this.money -= cost;
    this.taxi = null;
    v.mode = "parked"; v.tag = "keep"; v.vx = v.vz = 0; v.steer = 0;
    p.x = v.x + Math.cos(v.h) * 1.6; p.z = v.z - Math.sin(v.h) * 1.6; p.y = v.y; p.h = v.h;
    this.toast(`Paid Rs ${cost} to the rickshaw`);
  }
  private skipTaxi() {
    const t = this.taxi!;
    const [x, z] = t.dest;
    const r = nearestRoad(x, z, 100);
    t.v.x = x; t.v.z = z; t.v.y = r ? r.seg.ya + (r.seg.yb - r.seg.ya) * 0.5 : 0;
    this.world.update(x, z, 1e9);
    this.camPos.set(0, 0, 0);
    this.endTaxi(true);
  }
  private driveTaxi(v: Vehicle, dt: number) {
    const t = this.taxi!;
    while (t.path.length > 1 && Math.hypot(t.path[0][0] - v.x, t.path[0][1] - v.z) < 6) t.path.shift();
    const [ax, az] = t.path[0], [bx, bz] = t.path[1] ?? t.path[0];
    // keep left of the centre line
    const L = Math.hypot(bx - ax, bz - az) || 1;
    const tx = ax + ((bz - az) / L) * 2, tz = az - ((bx - ax) / L) * 2;
    const diff = angleDiff(Math.atan2(tx - v.x, tz - v.z), v.h);
    let target = Math.abs(diff) > 0.45 ? 5 : 13;
    const fx = Math.sin(v.h), fz = Math.cos(v.h);
    for (const o of this.vehicles) {
      if (o === v || o.speed < 1 || Math.abs(o.y - v.y) > 2.5 || Math.cos(o.h - v.h) < 0) continue;
      const rx = o.x - v.x, rz = o.z - v.z, ahead = rx * fx + rz * fz;
      if (ahead > 0 && ahead < 8 && Math.abs(rx * -fz + rz * fx) < 1.4) target = Math.min(target, Math.max(2, o.forwardSpeed));
    }
    let sp = Math.max(0, v.forwardSpeed);
    sp += THREE.MathUtils.clamp(target - sp, -18 * dt, 5 * dt);
    v.h += THREE.MathUtils.clamp(diff, -dt * 3, dt * 3);
    v.steer = THREE.MathUtils.clamp(-diff, -0.5, 0.5);
    v.vx = Math.sin(v.h) * sp; v.vz = Math.cos(v.h) * sp;
    v.x += v.vx * dt; v.z += v.vz * dt;
  }

  private addVehicle(type: VType, x: number, z: number, h: number, rider: boolean, color?: number, y = this.pos.y) {
    const v = new Vehicle(type, this.scene, rider, color);
    v.x = x; v.z = z; v.h = h;
    v.y = surfaceY(x, z, y);
    v.sync(0);
    this.vehicles.push(v);
    return v;
  }
  private removeVehicle(v: Vehicle) {
    this.scene.remove(v.mesh.root);
    this.vehicles.splice(this.vehicles.indexOf(v), 1);
  }

  private parkBeside(type: VType, x: number, z: number, along = 4, color?: number) {
    const r = nearestRoad(x, z, 200);
    let px = x + along, pz = z, h = 0;
    if (r) {
      const s = r.seg, L = Math.hypot(s.bx - s.ax, s.bz - s.az) || 1;
      const ux = (s.bx - s.ax) / L, uz = (s.bz - s.az) / L;
      const off = Math.max(0.5, s.w / 2 - 1.2);
      px = r.x + ux * along + uz * off; pz = r.z + uz * along - ux * off;
      h = Math.atan2(ux, uz);
    }
    // clear passing traffic off the parking spot
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const o = this.vehicles[i];
      if (o !== this.current && o.mode === "traffic" && Math.hypot(o.x - px, o.z - pz) < 7) this.removeVehicle(o);
    }
    const v = this.addVehicle(type, px, pz, h, false, color);
    v.tag = "keep";
    return v;
  }

  private spawnStarterCars() {
    const { x, z } = this.player;
    this.parkBeside("corolla", x, z, 6, 0xf6f6f6);
    this.parkBeside("bike", x, z, -4, 0xb91c1c);
    this.parkBeside("rickshaw", x, z, -11, 0x14804a);
  }

  callVehicle(type: VType) {
    if (this.wanted > 0) return this.toast("Can't call a vehicle while wanted");
    for (const v of this.vehicles.filter((v) => v.tag === "called")) this.removeVehicle(v);
    const p = this.player;
    const spot = { x: p.x + Math.cos(p.h) * 1.3, y: p.y, z: p.z - Math.sin(p.h) * 1.3 };
    this.world.collide(spot, 0.6);
    this.addVehicle(type, spot.x, spot.z, p.h, false, undefined, p.y).tag = "called";
    this.toast("Your dost dropped a vehicle nearby");
  }

  private unstick() {
    const v = this.current!;
    const r = nearestRoad(v.x, v.z, 300);
    if (!r) return;
    v.x = r.x; v.z = r.z; v.vx = v.vz = 0;
    v.y = surfaceY(v.x, v.z, v.y + 2); v.vy = 0;
    v.h = Math.atan2(r.seg.bx - r.seg.ax, r.seg.bz - r.seg.az);
    this.toast("Back on " + (r.seg.name || "the road"));
  }

  private toggleVehicle() {
    const p = this.player;
    if (this.current) {
      const v = this.current;
      if (v.speed > 8) return this.toast("Slow down to get out");
      v.mode = "parked"; v.tag = "keep"; v.vx = v.vz = 0; v.steer = 0;
      // exit on whichever side is free
      for (const k of [1, -1]) {
        const q = { x: v.x + Math.cos(v.h) * k * (v.spec.wid / 2 + 0.7), y: v.y, z: v.z - Math.sin(v.h) * k * (v.spec.wid / 2 + 0.7) };
        const bx = q.x, bz = q.z;
        const hit = this.world.collide(q, 0.4);
        p.x = q.x; p.z = q.z;
        if (!hit && bx === q.x && bz === q.z) break;
      }
      p.h = v.h;
      p.y = v.y; p.vy = 0;
      this.walkV = { x: 0, z: 0 };
      this.current = null;
      return;
    }
    let best: Vehicle | null = null, bd = Infinity;
    for (const v of this.vehicles) {
      if (Math.abs(v.y - p.y) > 2) continue;
      const d = Math.hypot(v.x - p.x, v.z - p.z) - v.spec.len / 2 - (v.tag === "mission" ? 1.5 : 0);
      if (d < bd) { bd = d; best = v; }
    }
    if (!best || bd > 2.5) return;
    const v = best;
    if (v === this.target) return;
    if (v.hasDriver) {
      // carjacking: the driver jumps out and runs
      const ped = this.crowd.peds.find((q) => Math.hypot(q.x - p.x, q.z - p.z) > 80) ?? this.crowd.peds[0];
      ped.x = v.x - Math.cos(v.h) * 1.6; ped.z = v.z + Math.sin(v.h) * 1.6;
      ped.alive = true; ped.state = 1; ped.t = 6; ped.h = v.h + Math.PI; ped.y = 0;
      this.addHeat(v.type === "police" ? 2 : 0.6, "Gaari chori!");
    }
    if (v.tag !== "called" && v.tag !== "mission" && v.hasDriver) this.toast(`Took a ${v.spec.name}`);
    else this.toast(v.spec.name);
    v.hasDriver = true;
    v.mode = "player";
    v.build(this.scene);
    this.current = v;
    this.human.root.visible = false;
  }

  private punch() {
    const p = this.player;
    if (p.punch > 0) return;
    p.punch = 0.35;
    const fx = Math.sin(p.h), fz = Math.cos(p.h);
    for (const q of this.crowd.peds) {
      if (q.alive && q.state < 2 && Math.hypot(q.x - p.x - fx * 0.8, q.z - p.z - fz * 0.8) < 1) {
        this.crowd.knock(q, fx * 3, fz * 3);
        this.sound.punch();
        this.addHeat(0.5, "Police ko bulao!");
        this.crowd.scare(p.x, p.z, 14);
        break;
      }
    }
  }

  private addHeat(amount: number, msg: string) {
    this.heat += amount;
    const w = Math.min(5, Math.floor(this.heat));
    if (w > this.wanted) { this.wanted = w; this.toast(msg); }
  }

  /* ---------- missions ---------- */
  private nearMission() {
    if (this.mission) return null;
    const p = this.pos;
    return this.missions.find((m) => Math.hypot(m.start[0] - p.x, m.start[1] - p.z) < 7) ?? null;
  }
  private tryMission() {
    const m = this.nearMission();
    if (m) this.startMission(m);
  }
  startMission(m: Mission) {
    this.mission = m;
    this.stage = 0;
    this.waypoint = null;
    this.banner(m.title, `${m.giver}: ${m.brief}`);
    this.sound.pickup();
    this.beginStage();
  }
  private beginStage() {
    const m = this.mission!, s = m.stages[this.stage];
    this.cp = 0;
    this.timer = s.time ?? null;
    this.remaining = s.points ? [...s.points] : [];
    this.pathT = 0;
    if (s.type === "enter") {
      if (this.current?.type === s.vehicle) return this.advance();
      const color = s.vehicle === "corolla" ? 0x101114 : s.vehicle === "rickshaw" ? 0x14804a : undefined;
      const v = this.parkBeside(s.vehicle!, this.pos.x, this.pos.z, 5, color);
      v.tag = "mission";
      this.target = null;
    }
    if (s.type === "chase") {
      const e = randomEdge(this.pos.x, this.pos.z, 25, 70, 4);
      const node = e?.from ?? nearestNode(this.pos.x + 30, this.pos.z + 30);
      const edge = e?.edge ?? adj[node][0];
      const v = this.addVehicle("bike", nodeX[node], nodeZ[node], 0, true, 0x111111, nodeY[node]);
      v.setEdge(node, edge);
      v.h = Math.atan2(nodeX[edge.to] - v.x, nodeZ[edge.to] - v.z);
      v.mode = "flee"; v.tag = "target"; v.cruise = 13; v.health = 40;
      this.target = v;
      this.timer = 180;
      if (!this.current) { const c = this.parkBeside("bike", this.pos.x, this.pos.z, 3); c.tag = "mission"; this.toast("Grab the bike! (F)"); }
    }
    if (s.type === "escape") {
      this.heat = s.wanted! + 0.2;
      this.wanted = s.wanted!;
      if (!this.current) this.parkBeside("corolla", this.pos.x, this.pos.z, 3, 0x6b0f1a).tag = "mission";
    }
  }
  private advance() {
    const m = this.mission!, s = m.stages[this.stage];
    if (s.say) this.toast(s.say);
    this.sound.pickup();
    if (++this.stage >= m.stages.length) {
      this.money += m.reward;
      if (!this.done.includes(m.id)) this.done.push(m.id);
      this.beacons[this.missions.indexOf(m)].visible = false;
      this.banner("MISSION PASSED", `${m.title} · +Rs ${m.reward.toLocaleString()}`);
      this.sound.success();
      this.endMission();
    } else this.beginStage();
  }
  failMission(reason: string) {
    if (!this.mission) return;
    this.banner("MISSION FAILED", reason);
    this.sound.fail();
    this.endMission();
  }
  private endMission() {
    this.mission = null;
    this.timer = null;
    if (this.target) {
      if (this.current !== this.target) this.removeVehicle(this.target);
      this.target = null;
    }
    for (const v of this.vehicles) if (v.tag === "mission") v.tag = "keep";
    this.path = [];
    this.marker.visible = false;
  }

  private objectivePoint(): Pt | null {
    if (!this.mission) return this.waypoint;
    const s = this.mission.stages[this.stage];
    if (s.type === "goto") return s.points![0];
    if (s.type === "checkpoints") return s.points![this.cp];
    if (s.type === "collect") {
      const p = this.pos;
      return this.remaining.reduce<Pt | null>((a, q) => (!a || Math.hypot(q[0] - p.x, q[1] - p.z) < Math.hypot(a[0] - p.x, a[1] - p.z) ? q : a), null);
    }
    if (s.type === "chase" && this.target) return [this.target.x, this.target.z];
    if (s.type === "enter") {
      const v = this.vehicles.find((v) => v.tag === "mission");
      return v ? [v.x, v.z] : null;
    }
    return null;
  }

  private updateMission(dt: number) {
    const p = this.pos;
    if (!this.mission) {
      if (this.waypoint && Math.hypot(this.waypoint[0] - p.x, this.waypoint[1] - p.z) < 12) {
        this.waypoint = null; this.path = [];
        this.toast("You have arrived. Pohanch gaye!");
      }
      return;
    }
    const s = this.mission.stages[this.stage];
    if (this.timer !== null) {
      this.timer -= dt;
      if (this.timer <= 0) return this.failMission("Time's up!");
    }
    const pt = this.objectivePoint();
    const near = pt ? Math.hypot(pt[0] - p.x, pt[1] - p.z) : Infinity;
    if (s.type === "enter" && this.current?.type === s.vehicle) return this.advance();
    if (s.type === "goto" && near < 8 && (!this.current || this.current.speed < 9)) return this.advance();
    if (s.type === "checkpoints" && near < 9) {
      this.sound.pickup();
      this.pathT = 0;
      if (++this.cp >= s.points!.length) return this.advance();
    }
    if (s.type === "collect" && near < 4) {
      this.remaining.splice(this.remaining.indexOf(pt!), 1);
      this.sound.pickup();
      this.pathT = 0;
      this.toast(`Kite collected · ${this.remaining.length} left`);
      if (!this.remaining.length) return this.advance();
    }
    if (s.type === "chase" && this.target) {
      if (near > 420) return this.failMission("The thief got away");
      if (this.target.health <= 0 || (near < 3.5 && this.target.speed < 3)) {
        const t = this.target;
        t.mode = "wreck"; t.hasDriver = false; t.tag = ""; t.vx = t.vz = 0;
        t.build(this.scene);
        t.roll = 1.3; t.sync(0);
        this.target = null;
        return this.advance();
      }
    }
    if (s.type === "escape" && this.wanted === 0) return this.advance();
  }

  /* ---------- traffic ---------- */
  private spawnTraffic(initial: boolean) {
    const p = this.pos;
    const want = this.quality === "low" ? 32 : this.quality === "medium" ? 52 : 75;
    const moving = this.vehicles.filter((v) => v.mode === "traffic").length;
    for (let i = moving, n = 0; i < want && n < (initial ? want : 2); i++, n++) {
      const e = randomEdge(p.x, p.z, initial ? 18 : 110, initial ? 260 : 270);
      if (!e) continue;
      const x = nodeX[e.from], z = nodeZ[e.from];
      if (this.vehicles.some((v) => Math.hypot(v.x - x, v.z - z) < 9)) continue;
      let t = trafficType(e.edge.c, isWalled(x, z));
      if (e.edge.c === 4 && (t === "truck" || t === "bus" || t === "metro")) t = "bike";
      const v = this.addVehicle(t, x, z, Math.atan2(nodeX[e.edge.to] - x, nodeZ[e.edge.to] - z), true, undefined, nodeY[e.from]);
      v.setEdge(e.from, e.edge);
      v.lane = t === "bike" ? 0.6 + Math.random() : 0.85 + Math.random() * 0.3;
      v.cruise = Math.min(v.spec.top * 0.7, (e.edge.c <= 1 ? 15 : e.edge.c <= 3 ? 11.5 : 7) * (0.8 + Math.random() * 0.45));
      const q = v.laneTarget(0);
      v.x = q.x; v.z = q.z;
      v.vx = Math.sin(v.h) * v.cruise * 0.6; v.vz = Math.cos(v.h) * v.cruise * 0.6;
    }
    if (this.wanted > 0) {
      const cops = this.vehicles.filter((v) => v.mode === "police").length;
      if (cops < Math.min(5, this.wanted + 1) && Math.random() < 0.03) {
        const e = randomEdge(p.x, p.z, 80, 160);
        if (e) {
          const v = this.addVehicle("police", nodeX[e.from], nodeZ[e.from], 0, true, undefined, nodeY[e.from]);
          v.setEdge(e.from, e.edge);
          v.mode = "police";
          v.h = Math.atan2(p.x - v.x, p.z - v.z);
        }
      }
    }
  }

  private flash(v: Vehicle) {
    if (!v.beacon) {
      const g = new THREE.BoxGeometry(0.4, 0.14, 0.24);
      v.beacon = [-0.3, 0.3].map((x) => {
        const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial());
        m.position.set(x, 1.63, -0.2);
        v.mesh.tilt.add(m);
        return m;
      });
    }
    const on = Math.sin(this.elapsed * 14) > 0;
    v.beacon.forEach((m, i) => (m.material as THREE.MeshBasicMaterial).color.setHex((i === 0) === on ? (i ? 0x2255ff : 0xff2222) : 0x222233).multiplyScalar(3));
  }

  private updateVehicles(dt: number) {
    const p = this.pos;
    let siren = 0;
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];
      if (v === this.current) continue;
      if (v.mode === "taxi") {
        this.driveTaxi(v, dt);
        v.settle(dt);
        v.sync(dt);
        continue;
      }
      const dist = Math.hypot(v.x - p.x, v.z - p.z);
      if (dist > (v.tag === "keep" || v.tag === "called" ? 420 : 330) && v.tag !== "mission" && v.tag !== "target") {
        this.removeVehicle(v);
        continue;
      }
      v.mesh.root.visible = dist < 280;
      if (v.mode === "traffic" || v.mode === "flee") {
        const look = v.mode === "flee" ? 7 : 4.5 + v.speed * 0.35;
        let q = v.laneTarget(look);
        if (q.remain < Math.max(3, look * 0.6)) {
          if (v.mode === "flee") {
            const opts = adj[v.to].filter((e) => e.fwd && e.to !== v.from && e.c !== 6);
            if (opts.length) {
              const far = opts.reduce((a, c) => (Math.hypot(nodeX[c.to] - p.x, nodeZ[c.to] - p.z) > Math.hypot(nodeX[a.to] - p.x, nodeZ[a.to] - p.z) ? c : a));
              v.setEdge(v.to, Math.random() < 0.7 ? far : opts[(Math.random() * opts.length) | 0]);
            } else v.nextEdge();
          } else v.nextEdge();
          q = v.laneTarget(look);
        }
        let target = v.mode === "flee" ? (dist > 90 ? 8 : 14) : v.cruise;
        const fx = Math.sin(v.h), fz = Math.cos(v.h);
        // obstacle awareness
        if (v.mode === "traffic") {
          const reach = 4 + v.speed * 1.1 + v.spec.len / 2;
          const check = (ox: number, oz: number, r: number, os: number) => {
            const rx = ox - v.x, rz = oz - v.z;
            const ahead = rx * fx + rz * fz;
            if (ahead <= 0 || ahead > reach + r) return;
            if (Math.abs(rx * -fz + rz * fx) > v.spec.wid / 2 + r * 0.6) return;
            const gap = ahead - v.spec.len / 2 - r;
            target = Math.min(target, gap < 1 ? 0 : Math.max(os, gap * 0.8));
          };
          for (const o of this.vehicles) {
            if (o === v || Math.abs(o.y - v.y) > 2.5 || Math.abs(o.x - v.x) > 30 || Math.abs(o.z - v.z) > 30) continue;
            const same = o.vx * fx + o.vz * fz;
            // ignore oncoming traffic to avoid deadlocks
            if (Math.cos(o.h - v.h) < -0.5) continue;
            check(o.x, o.z, o.spec.len * 0.45, Math.max(0, same));
          }
          if (!this.current && Math.abs(this.player.y - v.y) < 2) check(this.player.x, this.player.z, 0.6, 0);
        }
        const want = Math.atan2(q.x - v.x, q.z - v.z);
        const diff = angleDiff(want, v.h);
        if (Math.abs(diff) > 0.5) target = Math.min(target, 5);
        if (target < 0.5 && v.mode === "traffic") {
          v.stuck += dt;
          if (v.stuck > 1.5 && Math.random() < dt * 0.3 && dist < 40) this.sound.horn(v.type);
          if (v.stuck > 7) target = 2.5;
          if (v.stuck > 10) v.stuck = 0;
        } else v.stuck = Math.max(0, v.stuck - dt);
        let sp = v.forwardSpeed;
        sp += THREE.MathUtils.clamp(target - sp, -14 * dt, v.spec.accel * 0.6 * dt);
        v.h += THREE.MathUtils.clamp(diff, -dt * 3.2, dt * 3.2) * Math.min(1, Math.abs(sp) / 2.5);
        v.steer = THREE.MathUtils.clamp(-diff, -0.5, 0.5);
        const k = Math.min(1, dt * 4);
        v.vx += (Math.sin(v.h) * sp - v.vx) * k;
        v.vz += (Math.cos(v.h) * sp - v.vz) * k;
        v.x += v.vx * dt; v.z += v.vz * dt;
        v.roll *= 0.9; v.pitch *= 0.9;
        if (q.off > 25) { v.x = q.x; v.z = q.z; }
        if (v.mode === "flee") {
          const hit = v.collideWorld(this.world);
          if (hit > 2) { v.stuck += 1; if (v.stuck > 4) { v.x = q.x; v.z = q.z; v.stuck = 0; } }
        }
      } else if (v.mode === "police") {
        if (this.wanted === 0) { v.mode = "parked"; v.tag = ""; continue; }
        siren = Math.max(siren, Math.max(0, 1 - dist / 180));
        this.flash(v);
        const limit = 13 + this.wanted * 3;
        if (dist > 24) {
          // follow the road network to the suspect
          v.repath -= dt;
          if (v.repath <= 0) {
            v.repath = 1.5 + Math.random();
            v.chase = route(v.x, v.z, p.x, p.z);
            v.chase.shift();
          }
          while (v.chase.length > 1 && Math.hypot(v.chase[0][0] - v.x, v.chase[0][1] - v.z) < 7) v.chase.shift();
          const [tx, tz] = v.chase[0] ?? [p.x, p.z];
          const diff = angleDiff(Math.atan2(tx - v.x, tz - v.z), v.h);
          const target = Math.abs(diff) > 0.6 ? 6 : limit;
          let sp = Math.max(0, v.forwardSpeed);
          sp += THREE.MathUtils.clamp(target - sp, -20 * dt, 8 * dt);
          v.h += THREE.MathUtils.clamp(diff, -dt * 4, dt * 4);
          v.steer = THREE.MathUtils.clamp(-diff, -0.5, 0.5);
          v.vx = Math.sin(v.h) * sp; v.vz = Math.cos(v.h) * sp;
          v.x += v.vx * dt; v.z += v.vz * dt;
        } else {
          const diff = angleDiff(Math.atan2(p.x - v.x, p.z - v.z), v.h);
          if (v.reverse > 0) {
            v.reverse -= dt;
            v.drive({ throttle: -1, steer: Math.sign(diff), handbrake: false }, dt, this.wet);
          } else {
            const close = dist < 9 && (!this.current || this.current.speed < 3);
            const th = close ? (v.forwardSpeed > 1 ? -1 : 0) : v.speed > limit || (Math.abs(diff) > 1 && v.speed > 9) ? -0.3 : 1;
            v.drive({ throttle: th, steer: THREE.MathUtils.clamp(-diff * 2, -1, 1), handbrake: false }, dt, this.wet);
            if (v.speed < 1.5 && !close) v.stuck += dt; else v.stuck = 0;
            if (v.stuck > 1.6) { v.reverse = 1.2; v.stuck = 0; }
          }
          v.collideWorld(this.world);
        }
      } else {
        v.vx *= Math.exp(-2.5 * dt); v.vz *= Math.exp(-2.5 * dt);
        if (v.speed > 0.05) { v.x += v.vx * dt; v.z += v.vz * dt; v.collideWorld(this.world); }
      }
      v.settle(dt);
      v.sync(dt);
    }
    if (this.taxi && Math.hypot(this.taxi.dest[0] - this.taxi.v.x, this.taxi.dest[1] - this.taxi.v.z) < 9) this.endTaxi(true);
    return siren;
  }

  private vehicleCollisions() {
    const list = this.vehicles;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (Math.abs(a.x - b.x) > 12 || Math.abs(a.z - b.z) > 12 || Math.abs(a.y - b.y) > 2.5) continue;
        const important = a === this.current || b === this.current || a.mode === "police" || b.mode === "police";
        if (!important) continue;
        // multi-circle test
        const circles = (v: Vehicle) => {
          const r = v.spec.wid / 2, span = Math.max(0, v.spec.len / 2 - r), n = v.spec.len > 6 ? 5 : 3;
          return Array.from({ length: n }, (_, k) => {
            const o = span - (2 * span * k) / (n - 1);
            return { x: v.x + Math.sin(v.h) * o, z: v.z + Math.cos(v.h) * o, r, o };
          });
        };
        let best: { d: number; nx: number; nz: number; o1: number; o2: number } | null = null;
        for (const p of circles(a)) for (const q of circles(b)) {
          const dx = p.x - q.x, dz = p.z - q.z, d = Math.hypot(dx, dz), pen = p.r + q.r - d;
          if (pen > 0 && (!best || pen > best.d)) best = { d: pen, nx: dx / (d || 1), nz: dz / (d || 1), o1: p.o, o2: q.o };
        }
        if (!best) continue;
        const { nx, nz, d } = best;
        const ia = 1 / a.spec.mass, ib = 1 / b.spec.mass, inv = ia + ib;
        a.x += nx * d * (ia / inv); a.z += nz * d * (ia / inv);
        b.x -= nx * d * (ib / inv); b.z -= nz * d * (ib / inv);
        const rel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
        if (rel >= 0) continue;
        const imp = (-(1.3) * rel) / inv;
        a.vx += nx * imp * ia; a.vz += nz * imp * ia;
        b.vx -= nx * imp * ib; b.vz -= nz * imp * ib;
        const spin = (v: Vehicle, o: number, sx: number, sz: number, m: number) => (v.h += (sx * Math.cos(v.h) - sz * Math.sin(v.h)) * o * imp * m * 0.02);
        spin(a, best.o1, nx, nz, ia); spin(b, best.o2, -nx, -nz, ib);
        const hit = -rel;
        if (hit > 3) {
          if (a === this.current || b === this.current) {
            this.sound.crash(hit);
            const other = a === this.current ? b : a;
            this.damage(this.current!, hit * (other.spec.mass / (other.spec.mass + this.current!.spec.mass)) * 1.6);
            other.health -= hit * 3;
            if (other === this.target) other.health -= hit * 3;
            if (other.mode === "police") this.addHeat(hit > 7 ? 0.5 : 0.1, "Police se takkar!");
            else if (other.mode === "traffic") { other.stuck = 3; if (hit > 8) this.addHeat(0.25, "Hit and run!"); }
          }
          if (other0(a)) a.mode = "parked";
          if (other0(b)) b.mode = "parked";
          function other0(v: Vehicle) { return v.mode === "traffic" && hit > 9 && v.spec.mass < 2000; }
        }
      }
    }
  }

  private damage(v: Vehicle, amount: number) {
    if (amount < 2) return;
    v.health = Math.max(0, v.health - amount);
    if (amount > 8) {
      this.player.health -= (amount - 8) * (v.type === "bike" ? 1.4 : 0.35);
      this.damageFx = Math.min(1, this.damageFx + amount / 30);
    }
    if (v.health <= 0) this.toast("Vehicle wrecked! Press F to get out");
  }

  private updatePlayer(dt: number) {
    const k = this.keys;
    const v = this.current;
    const fwd = (k.has("KeyW") || k.has("ArrowUp") ? 1 : 0) - (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0) - this.touch.y + (v ? this.padGas : -this.padMove.y);
    const side = (k.has("KeyD") || k.has("ArrowRight") ? 1 : 0) - (k.has("KeyA") || k.has("ArrowLeft") ? 1 : 0) + this.touch.x + this.padMove.x;
    const throttle = THREE.MathUtils.clamp(fwd, -1, 1), steer = THREE.MathUtils.clamp(side, -1, 1);
    const p = this.player;
    this.boosting = false;
    if (this.taxi) {
      const t = this.taxi.v;
      p.x = t.x; p.y = t.y; p.z = t.z; p.h = t.h;
      this.human.root.visible = false;
      return 0;
    }
    if (this.transit.busy) {
      // the transit system moves the player
      this.human.root.visible = this.transit.ride?.kind === "lift";
      this.human.root.position.set(p.x, p.y, p.z);
      this.human.root.rotation.y = p.h;
      return 0;
    }
    if (v) {
      // ease keyboard steering in and out so small corrections are easy
      const rate = steer === 0 || Math.sign(steer) !== Math.sign(this.steerS) ? 7 : 3.4;
      this.steerS += THREE.MathUtils.clamp(steer - this.steerS, -rate * dt, rate * dt);
      this.boosting = (k.has("ShiftLeft") || k.has("ShiftRight")) && throttle > 0 && this.boost > 0.02 && v.forwardSpeed < v.spec.top * 1.2;
      this.boost = THREE.MathUtils.clamp(this.boost + (this.boosting ? -dt * 0.35 : dt * 0.09), 0, 1);
      const steps = 2;
      for (let i = 0; i < steps; i++) {
        v.drive({ throttle, steer: this.steerS, handbrake: k.has("Space") }, dt / steps, this.wet);
        if (this.boosting) { v.vx += Math.sin(v.h) * 7 * (dt / steps); v.vz += Math.cos(v.h) * 7 * (dt / steps); }
        const hit = v.collideWorld(this.world);
        if (hit > 4) {
          this.sound.crash(hit);
          this.damage(v, (hit - 4) * 1.5);
        }
      }
      const landing = v.settle(dt);
      if (landing > 7) { this.sound.crash(landing); this.damage(v, (landing - 7) * 3); }
      v.sync(dt);
      p.x = v.x; p.y = v.y; p.z = v.z; p.h = v.h;
      this.human.root.visible = false;
      // run over / scatter pedestrians
      const fx = Math.sin(v.h), fz = Math.cos(v.h);
      for (const q of this.crowd.peds) {
        if (!q.alive || q.state > 1 || v.y > 2) continue;
        const rx = q.x - v.x, rz = q.z - v.z;
        if (Math.abs(rx) > 8 || Math.abs(rz) > 8) continue;
        if (Math.abs(rx * fx + rz * fz) < v.spec.len / 2 + 0.3 && Math.abs(rx * -fz + rz * fx) < v.spec.wid / 2 + 0.3) {
          if (v.speed > 4) {
            this.crowd.knock(q, v.vx, v.vz);
            this.sound.punch();
            this.addHeat(v.speed > 10 ? 1 : 0.5, "Pakro isay!");
          } else { q.x += -fz * 0.2 * Math.sign(rx * -fz + rz * fx); q.z += fx * 0.2 * Math.sign(rx * -fz + rz * fx); }
        }
      }
      return throttle;
    }
    // on foot: camera-relative with a little momentum
    const run = k.has("ShiftLeft") || k.has("ShiftRight");
    const sp = run ? 8 : 3.4;
    const mag = Math.min(1, Math.hypot(throttle, steer));
    let wx = 0, wz = 0;
    if (mag > 0.1) {
      const want = this.camYaw + Math.atan2(-steer, throttle);
      p.h += angleDiff(want, p.h) * Math.min(1, dt * 14);
      wx = Math.sin(want) * sp * mag; wz = Math.cos(want) * sp * mag;
    }
    const ease = Math.min(1, dt * (mag > 0.1 ? 11 : 16));
    this.walkV.x += (wx - this.walkV.x) * ease;
    this.walkV.z += (wz - this.walkV.z) * ease;
    p.x += this.walkV.x * dt;
    p.z += this.walkV.z * dt;
    const pace = Math.hypot(this.walkV.x, this.walkV.z);
    p.phase += dt * pace * 2.6;
    const floor = this.floorUnder();
    p.vy -= 12 * dt;
    p.y += p.vy * dt;
    // step smoothly up and down ramps
    if (p.y <= floor || (p.vy <= 0 && p.y - floor < 0.35)) { if (p.vy < -13) { p.health += (p.vy + 13) * 9; this.damageFx = 1; } p.y = floor; p.vy = 0; }
    this.world.collide(p, 0.38);
    for (const o of this.vehicles) {
      if (Math.abs(o.y - p.y) > 2) continue;
      const r = o.spec.wid / 2 + 0.35, span = Math.max(0, o.spec.len / 2 - o.spec.wid / 2);
      for (const off of [span, 0, -span]) {
        const cx = o.x + Math.sin(o.h) * off, cz = o.z + Math.cos(o.h) * off;
        const dx = p.x - cx, dz = p.z - cz, d = Math.hypot(dx, dz);
        if (d < r && d > 0.01) {
          p.x = cx + (dx / d) * r; p.z = cz + (dz / d) * r;
          if (o.speed > 5) {
            p.health -= o.speed * 1.5; this.damageFx = 1; this.sound.crash(o.speed);
            p.x += o.vx * 0.15; p.z += o.vz * 0.15; p.vy = 3; p.y += 0.05;
            o.vx *= 0.3; o.vz *= 0.3;
          }
        }
      }
    }
    const h = this.human;
    h.root.visible = true;
    h.root.position.set(p.x, p.y, p.z);
    h.root.rotation.y = p.h;
    const sw = pace > 0.4 ? Math.sin(p.phase) * (run ? 1 : 0.6) : 0;
    h.legs[0].rotation.x = sw; h.legs[1].rotation.x = -sw;
    h.arms[0].rotation.x = -sw * 0.8;
    h.arms[1].rotation.x = p.punch > 0 ? -1.6 : sw * 0.8;
    p.punch -= dt;
    return 0;
  }

  private respawn(kind: "wasted" | "busted") {
    const p = this.pos;
    if (this.mission) this.failMission(kind === "busted" ? "You were arrested" : "You were hurt");
    const dest = kind === "wasted" ? toWorld(31.5745, 74.3125) : toWorld(31.5789, 74.3085);
    const [x, z] = snap(...dest);
    if (this.current) { this.current.mode = "parked"; this.current.tag = ""; this.current = null; }
    this.taxi = null;
    this.banner(kind === "wasted" ? "HOSPITAL" : "BUSTED", kind === "wasted" ? "Mayo Hospital patched you up. Rs 500 bill." : "Chai-paani cost you Rs 1,000.");
    this.money = Math.max(0, this.money - (kind === "wasted" ? 500 : 1000));
    void p;
    this.wanted = 0; this.heat = 0; this.bustT = 0;
    this.teleport(x, z);
    this.player.health = 100;
  }

  teleport(x: number, z: number) {
    const [sx, sz] = snap(x, z);
    this.transit.cancel();
    this.taxi = null;
    this.player.y = 0; this.player.vy = 0;
    this.walkV = { x: 0, z: 0 };
    for (let i = this.vehicles.length - 1; i >= 0; i--) if (this.vehicles[i] !== this.current) this.removeVehicle(this.vehicles[i]);
    this.player.x = sx; this.player.z = sz;
    const street = nearestRoad(sx, sz);
    if (street) this.player.h = this.camYaw = Math.atan2(street.seg.bx - street.seg.ax, street.seg.bz - street.seg.az);
    if (this.current) {
      const r = nearestRoad(sx, sz);
      this.current.x = sx; this.current.y = 0; this.current.z = sz; this.current.vx = this.current.vz = 0;
      if (r) this.current.h = Math.atan2(r.seg.bx - r.seg.ax, r.seg.bz - r.seg.az);
      this.current.sync(0);
    }
    this.world.update(sx, sz, 1e9);
    for (const q of this.crowd.peds) q.alive = false;
    this.spawnTraffic(true);
    this.camPos.set(0, 0, 0);
    this.pathT = 0;
  }

  setWaypoint(x: number, z: number) {
    this.waypoint = snap(x, z);
    this.pathT = 0;
    if (!this.mission) {
      this.path = route(this.pos.x, this.pos.z, this.waypoint[0], this.waypoint[1]);
      this.toast("GPS route set");
    }
  }

  private buildPickups() {
    const geo = new THREE.CylinderGeometry(0.22, 0.16, 0.5, 14);
    const mat = new THREE.MeshStandardMaterial({ color: 0xfff1d8, emissive: 0x664420, roughness: 0.3 });
    const spots: [number, number][] = [[31.5857, 74.3113], [31.5721, 74.3185], [31.5768, 74.3138], [31.5819, 74.3262], [31.567, 74.3105], [31.511, 74.3445], [31.5598, 74.3245], [31.5776, 74.336], [31.592, 74.31]];
    for (const s of spots) {
      const [x, z] = snap(...toWorld(s[0], s[1]));
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x + 2, 0.8, z + 2);
      this.scene.add(m);
      this.pickups.push({ m, cool: 0 });
    }
  }

  private updateSky(force = false) {
    const t = this.time;
    const el = Math.sin(((t - 6) / 12) * Math.PI) * 1.15; // radians-ish elevation
    const az = ((t - 6) / 12) * Math.PI; // east -> west
    const elev = Math.max(-0.4, el);
    const dir = new THREE.Vector3(Math.cos(az) * Math.cos(elev), Math.sin(elev), Math.sin(Math.min(Math.PI, Math.max(0, az))) * Math.cos(elev) * 0.55).normalize();
    const day = THREE.MathUtils.smoothstep(dir.y, -0.08, 0.3);
    const dusk = Math.max(0, 1 - Math.abs(dir.y - 0.08) / 0.32);
    const night = 1 - THREE.MathUtils.smoothstep(dir.y, -0.02, 0.22);
    const smog = this.weather === "smog" ? 1 : 0, rainy = this.weather === "monsoon" ? 1 : 0;

    const C = (h: number) => new THREE.Color(h);
    const fogDay = C(smog ? 0xb7ab98 : rainy ? 0x88929b : 0xc3d2dc);
    const fog = C(0x141a2e).lerp(fogDay, day).lerp(C(0xe2a878), dusk * 0.65 * (1 - rainy));
    const f = this.scene.fog as THREE.FogExp2;
    f.color.copy(fog);
    f.density = smog ? 0.0065 : rainy ? 0.0042 : this.quality === "low" ? 0.0042 : this.quality === "medium" ? 0.0026 : 0.0018;
    const u = this.sky.uniforms;
    u.horizon.value.copy(fog);
    u.zenith.value.set(0x050914).lerp(C(smog ? 0x8e95a0 : rainy ? 0x55606c : 0x3f7fcb), day).lerp(C(0x4a5f9a), dusk * 0.45);
    u.sunDir.value.copy(dir);
    u.sunColor.value.set(0xfff0d0).lerp(C(0xff8a3c), dusk).multiplyScalar(day * (1 - rainy) * (1 - smog * 0.7));
    u.clouds.value = rainy ? 1 : smog ? 0.15 : 0.45;
    u.cloudColor.value.set(0x1a2035).lerp(C(rainy ? 0x6d7580 : 0xf4f4f2), day).lerp(C(0xffb48a), dusk * 0.6 * (1 - rainy));
    this.scene.background = null;

    const moon = dir.y < 0.02;
    const ldir = moon ? new THREE.Vector3(-0.35, 0.75, 0.4).normalize() : dir;
    this.sun.color.set(moon ? 0x8fa6d8 : 0xfff4e2).lerp(new THREE.Color(0xff9440), moon ? 0 : dusk * 0.85);
    this.sun.intensity = (moon ? 0.5 : 0.8 + day * 3.4) * (1 - smog * 0.55) * (1 - rainy * 0.7);
    this.hemi.intensity = 0.35 + day * 0.75 + (smog + rainy) * 0.35;
    this.hemi.color.set(0x34406b).lerp(new THREE.Color(0xcfe2ff), day);
    const p = this.pos;
    this.sun.target.position.set(Math.round(p.x / 4) * 4, Math.round(p.y / 4) * 4, Math.round(p.z / 4) * 4);
    this.sun.position.copy(this.sun.target.position).addScaledVector(ldir, 220);

    for (const { m, k } of this.world.mats.night) m.emissiveIntensity = night * k;
    this.world.glowMat.opacity = night * 0.8;
    (this.stars.material as THREE.PointsMaterial).opacity = night * (smog || rainy ? 0 : 0.9);
    this.stars.position.set(p.x, 0, p.z);
    this.renderer.toneMappingExposure = 0.82 + night * 0.25 + dusk * 0.08;
    this.bloom.strength = 0.16 + night * 0.45;
    this.bloom.threshold = 0.95 - night * 0.15;
    this.scene.environmentIntensity = 0.25 + day * 0.45;

    if (force || Math.abs(t - this.envTime) > 0.5) {
      this.envTime = t;
      const old = this.envRT;
      this.envRT = this.pmrem.fromScene(this.envScene, 0, 1, 9000);
      this.sky.mesh.position.set(0, 0, 0);
      this.scene.environment = this.envRT.texture;
      old?.dispose();
    }
    return night;
  }

  setWeather(w: Weather) {
    this.weather = w;
    this.updateSky(true);
  }

  private updateCamera(dt: number) {
    const v = this.current ?? this.taxi?.v ?? null;
    const p = this.pos;
    const train = this.transit.ride?.kind === "ride";
    if (train && this.elapsed - this.lastLook > 2.5) {
      this.camYaw += angleDiff(this.player.h, this.camYaw) * Math.min(1, dt * 2);
      this.camPitch += (0.16 - this.camPitch) * Math.min(1, dt);
    }
    if (v && this.elapsed - this.lastLook > 1.6 && v.speed > 2) {
      const want = v.forwardSpeed < -2 ? v.h + Math.PI : v.h;
      this.camYaw += angleDiff(want, this.camYaw) * Math.min(1, dt * 3);
      this.camPitch += (0.14 - this.camPitch) * Math.min(1, dt);
    }
    const big = v ? v.spec.len : 0;
    let dist = (v ? 4.2 + big * 1.05 : 4.6) * this.camDist;
    let height = v ? 1.4 + big * 0.12 : 1.55;
    if (train) { dist = 17 * this.camDist; height = 4.2; }
    if (this.camMode === 1) { dist *= 2.4; height += 2; }
    const first = this.camMode === 2;
    const cp = Math.cos(this.camPitch);
    const tx = p.x, ty = height + p.y, tz = p.z;
    const yaw = this.camYaw + (this.keys.has("KeyZ") ? Math.PI : 0);
    if (first) {
      const fx = Math.sin(v ? v.h : yaw), fz = Math.cos(v ? v.h : yaw);
      const eye = p.y + (v ? (v.type === "truck" ? 3 : v.type === "bus" || v.type === "metro" ? 2.6 : 1.62) : train ? 1.6 : 1.72);
      const fo = v ? (v.spec.len > 6 ? v.spec.len / 2 + 0.2 : 0.35) : 0.18;
      this.camera.position.set(p.x + fx * fo, eye, p.z + fz * fo);
      this.camera.lookAt(p.x + Math.sin(yaw) * 20, eye - Math.sin(this.camPitch - 0.15) * 15, p.z + Math.cos(yaw) * 20);
      if (!v) this.human.root.visible = false;
    } else {
      // pull the camera in front of walls
      let d = dist;
      for (let s = 1; s <= dist && !train; s += 0.5) {
        const x = tx - Math.sin(yaw) * cp * s, z = tz - Math.cos(yaw) * cp * s, y = ty + Math.sin(this.camPitch) * s;
        let blocked = false;
        this.world.walls.query(x, z, 0.6, (w) => {
          if (blocked || w.h < y || (w.y0 ?? 0) > y || w.h - (w.y0 ?? 0) < 3) return;
          const ax = w.ax, az = w.az, dx = w.bx - ax, dz = w.bz - az, L = dx * dx + dz * dz || 1;
          const t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / L, 0, 1);
          if (Math.hypot(x - ax - dx * t, z - az - dz * t) < 0.45) blocked = true;
        });
        if (blocked) { d = Math.max(1.2, s - 0.6); break; }
      }
      const lift = d < dist ? (1 - d / dist) * 0.8 : 0;
      const want = new THREE.Vector3(tx - Math.sin(yaw) * cp * d, Math.max(p.y + 0.5, ty + Math.sin(this.camPitch) * d + lift), tz - Math.cos(yaw) * cp * d);
      if (this.camPos.lengthSq() === 0 || this.camPos.distanceTo(want) > 40) this.camPos.copy(want);
      this.camPos.lerp(want, Math.min(1, dt * 14));
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(tx, ty + 0.15, tz);
    }
    const fov = 62 + (v ? Math.min(18, v.speed * 0.42) : 0) + (this.boosting ? 8 : 0);
    if (Math.abs(this.camera.fov - fov) > 0.05) {
      this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 4);
      this.camera.updateProjectionMatrix();
    }
  }

  private loop = (now: number) => {
    this.raf = requestAnimationFrame(this.loop);
    const raw = (now - (this.last || now)) / 1000;
    this.last = now;
    const dt = Math.min(raw, 0.05);
    if (raw > 0 && raw < 5) this.fps += (1 / raw - this.fps) * 0.05;
    // drop settings automatically if this machine can't keep up
    if (!this.paused) {
      this.slowFrames = this.fps < 26 ? this.slowFrames + raw : 0;
      if (this.slowFrames > 6 && this.quality !== "low") {
        this.setQuality(this.quality === "high" ? "medium" : "low");
        this.slowFrames = 0;
        this.fps = 40;
        this.toast("Graphics lowered for smoother play (change in pause menu)");
      }
    }
    if (this.paused) {
      if (!this.started) {
        // cinematic title orbit around the Badshahi Mosque
        this.elapsed += dt;
        const l = LANDMARKS.find((l) => l.name === "Badshahi Mosque")!;
        const a = this.elapsed * 0.035 + 0.9;
        this.camera.position.set(l.x + Math.sin(a) * 190, 62, l.z + Math.cos(a) * 190);
        this.camera.lookAt(l.x, 16, l.z);
        this.updateSky();
        this.animateAmbient();
        this.transit.update(dt, { x: l.x, y: 0, z: l.z, h: 0 }, this.elapsed);
        this.composer.render();
      }
      return;
    }
    this.elapsed += dt;
    this.pollPad(dt);
    if (this.paused) return;
    if (this.clockRun) this.time = (this.time + dt / 60) % 24;
    this.wet += ((this.weather === "monsoon" ? 1 : 0) - this.wet) * Math.min(1, dt * 0.5);
    for (const { m, r } of this.world.mats.wet) { m.roughness = r - this.wet * 0.68; m.metalness = this.wet * 0.3; }

    const throttle = this.updatePlayer(dt);
    const siren = this.updateVehicles(dt);
    this.vehicleCollisions();
    this.transit.update(dt, this.player, this.elapsed);
    this.spawnTraffic(false);
    const p = this.pos;
    this.crowd.update(dt, p.x, p.z, this.world, this.vehicles);
    this.world.update(p.x, p.z, this.fps > 45 ? 5 : 8);
    this.updateMission(dt);

    // wanted decay & arrest
    if (this.wanted > 0) {
      let closest = Infinity;
      for (const v of this.vehicles) if (v.mode === "police") closest = Math.min(closest, Math.hypot(v.x - p.x, v.z - p.z) + (Math.abs(v.y - p.y) > 3 ? 100 : 0));
      if (this.transit.riding) closest = Math.max(closest, 160);
      if (closest > 70) {
        this.heat -= dt * (closest > 150 ? 0.16 : 0.08);
        const w = Math.max(0, Math.ceil(this.heat - 0.5));
        if (w < this.wanted) { this.wanted = w; if (!w) { this.heat = 0; this.toast("You lost the police"); } }
      }
      const slow = this.current ? this.current.speed < 2 : true;
      this.bustT = closest < (this.current ? 5.5 : 4) && slow ? this.bustT + dt : Math.max(0, this.bustT - dt);
      if (this.bustT > 2.5) this.respawn("busted");
    } else this.heat = Math.max(0, this.heat - dt * 0.03);
    if (this.player.health <= 0) this.respawn("wasted");
    else if (this.player.health < 100) this.player.health = Math.min(100, this.player.health + dt * 0.6);

    for (const k of this.pickups) {
      k.cool -= dt;
      k.m.visible = k.cool <= 0;
      k.m.rotation.y += dt * 2;
      if (k.cool <= 0 && p.y < 2 && Math.hypot(k.m.position.x - p.x, k.m.position.z - p.z) < 2.5) {
        this.player.health = 100; if (this.current) this.current.health = 100;
        k.cool = 60; this.sound.pickup(); this.toast("Thandi lassi! Health restored");
      }
    }

    const night = this.updateSky();
    this.animateAmbient();
    this.updateCamera(dt);

    const lampCount = this.quality === "low" ? 2 : 6;
    const lamps = night > 0.1 ? [...this.transit.lampsNear(p, lampCount), ...this.world.lampsNear(p.x, p.z, lampCount)].slice(0, lampCount) : [];
    this.lights.forEach((l, i) => {
      if (lamps[i]) { l.position.copy(lamps[i]); l.intensity = night * 60; } else l.intensity = 0;
    });
    const v = this.current;
    if (v && night > 0.1) {
      const fx = Math.sin(v.h), fz = Math.cos(v.h);
      this.head.position.set(v.x + fx * v.spec.len * 0.5, v.y + 1, v.z + fz * v.spec.len * 0.5);
      this.head.target.position.set(v.x + fx * 25, v.y + v.slope * 25, v.z + fz * 25);
      this.head.intensity = night * 260;
    } else this.head.intensity = 0;

    // markers
    const obj = this.objectivePoint();
    this.marker.visible = !!obj;
    if (obj) {
      this.marker.position.set(obj[0], 0, obj[1]);
      this.marker.children[1].scale.setScalar(1 + Math.sin(this.elapsed * 4) * 0.12);
    }
    this.beacons.forEach((b, i) => { b.visible = !this.mission && !this.done.includes(this.missions[i].id); });

    this.slowT -= dt;
    if (this.slowT <= 0) {
      this.slowT = 0.4;
      let name = "", bd = 30;
      segGrid.query(p.x, p.z, 25, (s) => {
        const dx = s.bx - s.ax, dz = s.bz - s.az, L = dx * dx + dz * dz || 1;
        const t = THREE.MathUtils.clamp(((p.x - s.ax) * dx + (p.z - s.az) * dz) / L, 0, 1);
        const d = Math.hypot(p.x - s.ax - dx * t, p.z - s.az - dz * t) - s.w / 2;
        if (d < bd) { bd = d; name = s.name || (s.c === 4 ? "Gali" : s.c === 6 ? "Bazaar" : "Link Road"); }
      });
      this.roadName = name;
      this.area = areaName(p.x, p.z);
      const l = LANDMARKS.find((l) => Math.hypot(l.x - p.x, l.z - p.z) < l.r + 25);
      this.nearL = l ? { name: l.name, urdu: l.urdu, info: l.info } : null;
      // GPS refresh
      this.pathT -= 0.4;
      if (this.pathT <= 0) {
        this.pathT = 3;
        const t = this.objectivePoint();
        this.path = t ? route(p.x, p.z, t[0], t[1]) : [];
      }
    }

    this.sound.update({ driving: !!v, type: v?.type ?? "", speed: v?.speed ?? 0, top: v?.spec.top ?? 30, throttle, siren, rain: this.wet, time: this.elapsed });
    this.radioT -= dt;
    this.damageFx = Math.max(0, this.damageFx - dt * 1.6);
    this.grade.uniforms.uSpeed.value = v ? THREE.MathUtils.smoothstep(v.speed, 22, 45) : 0;
    this.composer.render();

    this.hudT -= dt;
    if (this.hudT <= 0) {
      this.hudT = 0.08;
      this.emitHud();
      if (this.minimap) this.drawMinimap(this.minimap);
    }
  };

  private animateAmbient() {
    const e = this.elapsed;
    this.sky.uniforms.time.value = e;
    for (const k of this.kites) {
      const u = k.userData;
      k.position.set(u.x + Math.sin(e * 0.5 + u.p) * 9, u.y + Math.sin(e * 1.3 + u.p * 2) * 4, u.z + Math.cos(e * 0.4 + u.p) * 7);
      k.rotation.set(0.4, u.p, Math.sin(e * 2 + u.p) * 0.4);
    }
    const d = new THREE.Object3D();
    this.birdData.forEach((b, i) => {
      const a = e * (0.25 + (i % 5) * 0.04) + b.p;
      d.position.set(b.x + Math.cos(a) * b.r, b.h + Math.sin(a * 2.3) * 3, b.z + Math.sin(a) * b.r);
      d.rotation.y = -a;
      d.scale.set(1, 1 + Math.sin(e * 11 + i) * 3, 1);
      d.updateMatrix();
      this.birds.setMatrixAt(i, d.matrix);
    });
    this.birds.instanceMatrix.needsUpdate = true;
        this.rain.visible = this.weather === "monsoon";
    if (this.rain.visible) {
      const c = this.camera.position;
      this.rain.position.set(c.x, 28 - ((e * 32) % 30) - 14, c.z);
    }
  }

  private emitHud() {
    const m = this.mission;
    let objective = "", prompt = "";
    if (m) {
      const s = m.stages[this.stage];
      objective = s.text;
      if (s.type === "checkpoints") objective += ` (${this.cp}/${s.points!.length})`;
      if (s.type === "collect") objective += ` (${s.points!.length - this.remaining.length}/${s.points!.length})`;
    }
    const near = this.nearMission();
    const station = this.current || this.taxi ? "" : this.transit.prompt(this.player);
    if (near) prompt = `E · Start "${near.title}"`;
    else if (this.taxi) prompt = "N · Skip ride · F · Get off";
    else if (station) prompt = station;
    else if (!this.current) {
      const v = this.vehicles.find((v) => v !== this.target && Math.abs(v.y - this.player.y) < 2 && Math.hypot(v.x - this.player.x, v.z - this.player.z) - v.spec.len / 2 < 2.5);
      if (v) prompt = `F · ${v.hasDriver ? "Take" : "Drive"} ${v.spec.name}`;
    }
    const h = Math.floor(this.time), mm = Math.floor((this.time % 1) * 60);
    const tp = this.objectivePoint();
    this.onHud({
      health: this.player.health, money: this.money, wanted: this.wanted,
      speed: this.current ? this.current.speed * 3.6 : 0, vehicle: this.current?.spec.name ?? null,
      transit: this.transit.hud(), boost: this.boost, inTaxi: !!this.taxi,
      road: this.roadName, area: this.area,
      time: `${String(h).padStart(2, "0")}:${String(mm).padStart(2, "0")}`,
      prompt, objective, timer: this.timer, mission: m?.title ?? null,
      toast: this.toastV, banner: this.bannerV,
      radio: this.radioT > 0 ? STATIONS[this.sound.station] : "",
      fps: Math.round(this.fps), weather: this.weather,
      damage: this.current ? 100 - this.current.health : 0, flash: this.damageFx,
      waypoint: tp ? Math.hypot(tp[0] - this.pos.x, tp[1] - this.pos.z) : null,
      near: this.nearL, done: this.done,
    });
  }

  private drawMinimap(c: HTMLCanvasElement) {
    const g = c.getContext("2d")!;
    const p = this.pos;
    const scale = this.current ? Math.max(0.55, 1.25 - this.current.speed * 0.018) : 1.5;
    g.save();
    g.fillStyle = "#1c2126";
    g.fillRect(0, 0, c.width, c.height);
    g.translate(c.width / 2, c.height / 2);
    g.rotate(this.camYaw - Math.PI);
    g.scale(scale, scale);
    g.translate(-p.x, -p.z);
    const R = c.width / scale;
    drawMap(g, p.x - R, p.z - R, p.x + R, p.z + R, scale, false);
    if (this.path.length) {
      g.strokeStyle = this.mission ? "#22ffaa" : "#c084fc";
      g.lineWidth = 5 / scale;
      g.beginPath();
      this.path.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])));
      g.stroke();
    }
    const dot = (x: number, z: number, color: string, r: number) => {
      // clamp to minimap edge
      const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz), max = (c.width / 2 - 8) / scale;
      const k = d > max ? max / d : 1;
      g.fillStyle = color; g.beginPath(); g.arc(p.x + dx * k, p.z + dz * k, r / scale, 0, 7); g.fill();
    };
    for (const v of this.vehicles) {
      if (v.mode === "police") dot(v.x, v.z, Math.sin(this.elapsed * 10) > 0 ? "#ff3333" : "#3377ff", 5);
      else if (v.tag === "target") dot(v.x, v.z, "#ff2255", 6);
    }
    if (!this.mission) for (const m of this.missions) if (!this.done.includes(m.id)) dot(m.start[0], m.start[1], "#ffc400", 5.5);
    const o = this.objectivePoint();
    if (o) dot(o[0], o[1], this.mission ? "#22ffaa" : "#c084fc", 7);
    g.restore();
    // player arrow
    g.save();
    g.translate(c.width / 2, c.height / 2);
    g.rotate(this.camYaw - p.h);
    g.fillStyle = "#fff"; g.strokeStyle = "#000"; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -10); g.lineTo(7, 8); g.lineTo(0, 4); g.lineTo(-7, 8); g.closePath(); g.stroke(); g.fill();
    g.restore();
  }
}

