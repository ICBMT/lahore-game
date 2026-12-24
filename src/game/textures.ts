import * as THREE from "three";

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return [c, c.getContext("2d")!] as const;
}

export function tex(c: HTMLCanvasElement, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function speckle(g: CanvasRenderingContext2D, w: number, h: number, n: number, a: number, size = 2) {
  for (let i = 0; i < n; i++) {
    const v = rnd() > 0.5 ? 255 : 0;
    g.fillStyle = `rgba(${v},${v},${v},${rnd() * a})`;
    g.fillRect(rnd() * w, rnd() * h, rnd() * size + 1, rnd() * size + 1);
  }
}
function stains(g: CanvasRenderingContext2D, w: number, h: number, n: number, color = "60,45,30") {
  for (let i = 0; i < n; i++) {
    const x = rnd() * w, y = rnd() * h, r = 8 + rnd() * 50;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${color},${0.05 + rnd() * 0.12})`);
    gr.addColorStop(1, `rgba(${color},0)`);
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

/** Sobel normal map from canvas luminance */
function normalFrom(src: HTMLCanvasElement, strength = 2) {
  const { width: w, height: h } = src;
  const data = src.getContext("2d")!.getImageData(0, 0, w, h).data;
  const [c, g] = canvas(w, h);
  const out = g.createImageData(w, h);
  const L = (x: number, y: number) => data[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dx = (L(x - 1, y) - L(x + 1, y)) * strength;
      const dy = (L(x, y + 1) - L(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * w + x) * 4;
      out.data[i] = (dx / len) * 127 + 128;
      out.data[i + 1] = (dy / len) * 127 + 128;
      out.data[i + 2] = (1 / len) * 127 + 128;
      out.data[i + 3] = 255;
    }
  g.putImageData(out, 0, 0);
  return tex(c, false);
}

function brickwork(g: CanvasRenderingContext2D, w: number, h: number, bw: number, bh: number, base: [number, number, number], mortar = "#b9a58c") {
  g.fillStyle = mortar;
  g.fillRect(0, 0, w, h);
  for (let y = 0, r = 0; y < h; y += bh, r++)
    for (let x = r % 2 ? -bw / 2 : 0; x < w; x += bw) {
      const k = 0.8 + rnd() * 0.35;
      g.fillStyle = `rgb(${base[0] * k},${base[1] * k},${base[2] * k})`;
      g.fillRect(x + 1, y + 1, bw - 2, bh - 2);
    }
}

function arch(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  g.beginPath();
  g.moveTo(x, y + h);
  g.lineTo(x, y + w * 0.45);
  g.quadraticCurveTo(x, y + w * 0.1, x + w / 2, y);
  g.quadraticCurveTo(x + w, y + w * 0.1, x + w, y + w * 0.45);
  g.lineTo(x + w, y + h);
  g.closePath();
}

export interface Facade { map: THREE.Texture; emissive: THREE.Texture; normal: THREE.Texture }

/** Upper storeys: 2 bays x 2 floors = 7m x 6.4m */
export function facade(style: number): Facade {
  const [c, g] = canvas(512, 512);
  const [e, eg] = canvas(512, 512);
  eg.fillStyle = "#000"; eg.fillRect(0, 0, 512, 512);
  if (style === 0 || style === 3) brickwork(g, 512, 512, 24, 9, style === 0 ? [158, 84, 58] : [172, 62, 45]);
  else if (style === 1) { g.fillStyle = "#e8e2d6"; g.fillRect(0, 0, 512, 512); speckle(g, 512, 512, 5000, 0.08); }
  else { g.fillStyle = "#b9b4ac"; g.fillRect(0, 0, 512, 512); brickwork(g, 512, 512, 64, 32, [200, 195, 188], "#8d8880"); }
  stains(g, 512, 512, 40);
  for (let fy = 0; fy < 2; fy++)
    for (let fx = 0; fx < 2; fx++) {
      const x = fx * 256, y = fy * 256;
      const lit = rnd() > 0.45;
      const glow = rnd() > 0.3 ? "#b98a48" : "#7f93a8";
      // slab band
      g.fillStyle = style === 2 ? "#6d6a66" : "#d8cbb2";
      g.fillRect(x, y + 240, 256, 16);
      g.fillStyle = "rgba(0,0,0,.35)"; g.fillRect(x, y + 254, 256, 3);
      if (style === 0) {
        // haveli jharokha with wooden shutters
        g.fillStyle = "#e4d7bd"; arch(g, x + 62, y + 34, 132, 180); g.fill();
        g.fillStyle = "#4a2d1b"; arch(g, x + 74, y + 50, 108, 164); g.fill();
        const col = ["#2f6b4f", "#2a5d7c", "#6b4226", "#7b3b2e"][(rnd() * 4) | 0];
        for (const sx of [80, 131]) {
          g.fillStyle = col; g.fillRect(x + sx, y + 90, 45, 112);
          g.fillStyle = "rgba(0,0,0,.35)";
          for (let k = 96; k < 196; k += 9) g.fillRect(x + sx + 5, y + k, 35, 3);
        }
        g.fillStyle = "#5a3a22"; g.fillRect(x + 50, y + 204, 156, 10);
        for (let k = 54; k < 204; k += 12) g.fillRect(x + k, y + 214, 5, 24);
        g.fillStyle = "#c9b489"; for (let k = 40; k < 220; k += 16) { g.beginPath(); g.arc(x + k + 8, y + 24, 7, Math.PI, 0); g.fill(); }
        if (lit) { eg.fillStyle = glow; arch(eg, x + 84, y + 56, 88, 32); eg.fill(); eg.fillRect(x + 123, y + 92, 9, 106); }
      } else if (style === 3) {
        g.fillStyle = "#efe6d3"; arch(g, x + 58, y + 30, 140, 204); g.fill();
        g.fillStyle = "#263238"; arch(g, x + 76, y + 52, 104, 176); g.fill();
        g.strokeStyle = "#efe6d3"; g.lineWidth = 5;
        g.beginPath(); g.moveTo(x + 128, y + 52); g.lineTo(x + 128, y + 228); g.moveTo(x + 76, y + 120); g.lineTo(x + 180, y + 120); g.stroke();
        g.fillStyle = "#efe6d3"; g.fillRect(x + 20, y, 14, 240);
        if (lit) { eg.fillStyle = glow; eg.fillRect(x + 82, y + 126, 40, 96); eg.fillRect(x + 134, y + 126, 40, 96); }
      } else if (style === 1) {
        g.fillStyle = "#cfc6b4"; g.fillRect(x + 48, y + 54, 160, 130);
        const gr = g.createLinearGradient(x, y + 60, x, y + 178);
        gr.addColorStop(0, "#5d7584"); gr.addColorStop(1, "#1c262d");
        g.fillStyle = gr; g.fillRect(x + 56, y + 62, 144, 114);
        g.strokeStyle = "#222"; g.lineWidth = 3;
        for (let k = 56; k <= 200; k += 24) { g.beginPath(); g.moveTo(x + k, y + 62); g.lineTo(x + k, y + 176); g.stroke(); }
        g.beginPath(); g.moveTo(x + 56, y + 119); g.lineTo(x + 200, y + 119); g.stroke();
        g.fillStyle = "#b7ad9b"; g.fillRect(x + 38, y + 40, 180, 12);
        g.fillStyle = "rgba(0,0,0,.25)"; g.fillRect(x + 38, y + 52, 180, 8);
        if (rnd() > 0.4) { g.fillStyle = "#eee"; g.fillRect(x + 160, y + 192, 66, 34); g.fillStyle = "#999"; g.beginPath(); g.arc(x + 182, y + 209, 13, 0, 7); g.fill(); }
        else { g.fillStyle = ["#c0392b", "#2980b9", "#16a085", "#f39c12"][(rnd() * 4) | 0]; g.fillRect(x + 70, y + 190, 34, 42); g.fillStyle = "#eee"; g.fillRect(x + 110, y + 190, 30, 36); }
        if (lit) { eg.fillStyle = glow; eg.fillRect(x + 60, y + 66, 136, 106); eg.fillStyle = "#000"; for (let k = 56; k <= 200; k += 24) eg.fillRect(x + k - 2, y + 62, 4, 114); }
      } else {
        const gr = g.createLinearGradient(x, y, x + 256, y + 220);
        gr.addColorStop(0, "#7fa6bd"); gr.addColorStop(0.5, "#2b4a5e"); gr.addColorStop(1, "#6d93a8");
        g.fillStyle = gr; g.fillRect(x + 14, y + 24, 228, 200);
        g.fillStyle = "#d7d9da";
        for (let k = 14; k <= 242; k += 57) g.fillRect(x + k - 2, y + 24, 4, 200);
        g.fillRect(x + 14, y + 70, 228, 4);
        if (lit) { eg.fillStyle = glow; eg.fillRect(x + 18, y + 78, 106, 140); if (rnd() > 0.5) eg.fillRect(x + 132, y + 78, 106, 140); }
      }
    }
  return { map: tex(c), emissive: tex(e), normal: normalFrom(c, style === 2 ? 1 : 2.5) };
}

const SHOPS: [string, string][] = [
  ["بٹ کڑاہی", "BUTT KARAHI"], ["فضلِ حق", "FAZAL-E-HAQ FOODS"], ["گورمے بیکرز", "GOURMET BAKERS"], ["جاوید جنرل سٹور", "JAVED GENERAL STORE"],
  ["لاہوری چائے", "LAHORI CHAI"], ["نعمت کلاتھ ہاؤس", "NAIMAT CLOTH HOUSE"], ["چشتی پان شاپ", "CHISHTI PAAN SHOP"], ["حاجی موبائل", "HAJI MOBILES"],
  ["پھجا سری پائے", "PHAJJA SIRI PAYE"], ["ملک دودھ دہی", "MALIK MILK SHOP"], ["شاہی کھسہ محل", "SHAHI KHUSSA MAHAL"], ["وارث نہاری", "WARIS NIHARI"],
  ["امرتسری ہریسہ", "AMRITSARI HAREESA"], ["اقبال بک ڈپو", "IQBAL BOOK DEPOT"], ["رفیق الیکٹرک", "RAFIQ ELECTRIC"], ["لسی کارنر", "LASSI CORNER"],
];

/** Ground floor: 4 shops = 16m x 3.6m */
export function shopfront(variant: number): Facade {
  seed = 100 + variant * 31;
  const [c, g] = canvas(1024, 256);
  const [e, eg] = canvas(1024, 256);
  eg.fillStyle = "#000"; eg.fillRect(0, 0, 1024, 256);
  g.fillStyle = "#a89a86"; g.fillRect(0, 0, 1024, 256);
  const bg = ["#c62828", "#1565c0", "#2e7d32", "#f9a825", "#4a148c", "#00695c", "#111", "#e65100"];
  for (let i = 0; i < 4; i++) {
    const x = i * 256, s = SHOPS[(variant * 4 + i) % SHOPS.length];
    const col = bg[(rnd() * bg.length) | 0];
    g.fillStyle = "#1b1714"; g.fillRect(x + 14, 80, 228, 176);
    const open = rnd() > 0.2;
    if (open) {
      const kind = (variant + i) % 4;
      g.fillStyle = ["#6b4a30", "#3a2c3e", "#4a3b26", "#dfe8ee"][kind]; g.fillRect(x + 16, 82, 224, 174);
      if (kind === 0) {
        // karahi / halwa stall: tandoor glow, deghs, steam, stacked naan
        for (let k = 0; k < 3; k++) {
          const cx = x + 56 + k * 70;
          g.fillStyle = "#b9bcc0"; g.beginPath(); g.ellipse(cx, 190, 30, 26, 0, 0, Math.PI); g.fill();
          g.fillStyle = ["#c4501c", "#e8a825", "#7a3a14"][k]; g.beginPath(); g.ellipse(cx, 190, 30, 9, 0, 0, 7); g.fill();
          g.strokeStyle = "rgba(255,255,255,.22)"; g.lineWidth = 4;
          g.beginPath(); g.moveTo(cx, 176); g.bezierCurveTo(cx - 20, 150, cx + 20, 130, cx - 4, 100); g.stroke();
        }
        g.fillStyle = "#d9a25c"; for (let k = 0; k < 6; k++) { g.beginPath(); g.ellipse(x + 200, 172 - k * 6, 24, 6, 0, 0, 7); g.fill(); }
        g.fillStyle = "#8d3b24"; g.fillRect(x + 16, 214, 224, 42);
      } else if (kind === 1) {
        // cloth merchant: hanging dupattas and bolts of lawn
        for (let k = 0; k < 11; k++) {
          const hue = rnd() * 360, cx = x + 20 + k * 20;
          g.fillStyle = `hsl(${hue},65%,48%)`; g.fillRect(cx, 86, 18, 84 + rnd() * 30);
          g.fillStyle = `hsl(${hue + 40},75%,72%)`; for (let y = 96; y < 165; y += 18) { g.beginPath(); g.arc(cx + 9, y, 4, 0, 7); g.fill(); }
        }
        for (let r = 0; r < 3; r++) for (let k = 0; k < 6; k++) { g.fillStyle = `hsl(${rnd() * 360},55%,${40 + rnd() * 25}%)`; g.fillRect(x + 22 + k * 36, 204 + r * 17, 34, 14); }
      } else if (kind === 2) {
        // kiryana store: jars, tins, sacks of spice
        for (let r = 0; r < 3; r++) {
          g.fillStyle = "#8a6a46"; g.fillRect(x + 18, 116 + r * 28, 220, 4);
          for (let k = 0; k < 9; k++) {
            g.fillStyle = `hsl(${20 + rnd() * 40},60%,${35 + rnd() * 35}%)`; g.fillRect(x + 24 + k * 24, 96 + r * 28, 18, 20);
            g.fillStyle = "#d8d2c0"; g.fillRect(x + 24 + k * 24, 92 + r * 28, 18, 5);
          }
        }
        for (let k = 0; k < 4; k++) {
          const cx = x + 46 + k * 55;
          g.fillStyle = "#b59a6a"; g.fillRect(cx - 24, 214, 48, 42);
          g.fillStyle = ["#b3261e", "#e0a100", "#6e7b2a", "#e9dfc4"][k]; g.beginPath(); g.moveTo(cx - 24, 214); g.quadraticCurveTo(cx, 180, cx + 24, 214); g.fill();
        }
      } else {
        // mobile & electronics: glass counter and posters
        for (let k = 0; k < 3; k++) {
          g.fillStyle = `hsl(${200 + k * 60},70%,45%)`; g.fillRect(x + 28 + k * 72, 92, 58, 72);
          g.fillStyle = "#111"; g.fillRect(x + 46 + k * 72, 104, 24, 46);
          g.fillStyle = "#9fd8ff"; g.fillRect(x + 49 + k * 72, 108, 18, 36);
        }
        g.fillStyle = "#7d97a8"; g.fillRect(x + 22, 188, 212, 68);
        for (let r = 0; r < 2; r++) for (let k = 0; k < 8; k++) { g.fillStyle = "#15181c"; g.fillRect(x + 30 + k * 26, 196 + r * 26, 14, 20); }
      }
      // shopkeeper
      if (rnd() > 0.45) {
        const px = x + 60 + rnd() * 130;
        g.fillStyle = ["#ded8c8", "#3d5a6c", "#59624a"][(rnd() * 3) | 0]; g.fillRect(px - 17, 160, 34, 58);
        g.fillStyle = "#a96f48"; g.beginPath(); g.arc(px, 146, 13, 0, 7); g.fill();
        g.fillStyle = "#17110d"; g.beginPath(); g.arc(px, 142, 13, Math.PI, 0); g.fill(); g.fillRect(px - 7, 150, 14, 4);
      }
      // lit interior: the goods themselves, warmed and dimmed
      eg.globalAlpha = 0.55; eg.drawImage(c, x + 16, 82, 224, 174, x + 16, 82, 224, 174); eg.globalAlpha = 1;
      eg.fillStyle = "rgba(255,170,80,.14)"; eg.fillRect(x + 16, 82, 224, 174);
      eg.fillStyle = "#fff1cc"; eg.fillRect(x + 40, 84, 176, 4);
    } else {
      g.fillStyle = "#8d9499"; g.fillRect(x + 16, 82, 224, 174);
      g.fillStyle = "rgba(0,0,0,.28)"; for (let y = 86; y < 256; y += 10) g.fillRect(x + 16, y, 224, 3);
    }
    g.fillStyle = col; g.fillRect(x + 6, 6, 244, 68);
    g.strokeStyle = "#fff8"; g.lineWidth = 3; g.strokeRect(x + 10, 10, 236, 60);
    g.textAlign = "center";
    g.fillStyle = col === "#f9a825" ? "#111" : "#fff";
    g.font = "bold 32px 'Noto Nastaliq Urdu','Noto Naskh Arabic',Arial";
    g.fillText(s[0], x + 128, 40, 225);
    g.font = "bold 17px Arial";
    g.fillText(s[1], x + 128, 64, 225);
    eg.globalAlpha = 0.55; eg.drawImage(c, x + 6, 6, 244, 68, x + 6, 6, 244, 68); eg.globalAlpha = 1;
    g.fillStyle = "#cbbfa8"; g.fillRect(x, 0, 6, 256); g.fillRect(x + 250, 0, 6, 256);
  }
  stains(g, 1024, 256, 30);
  return { map: tex(c), emissive: tex(e), normal: normalFrom(c, 1.5) };
}

export function asphalt() {
  seed = 11;
  const [c, g] = canvas(512, 512);
  g.fillStyle = "#77736d"; g.fillRect(0, 0, 512, 512);
  speckle(g, 512, 512, 14000, 0.1);
  stains(g, 512, 512, 30, "0,0,0");
  stains(g, 512, 512, 36, "196,166,120");
  g.strokeStyle = "rgba(10,10,10,.35)";
  for (let i = 0; i < 12; i++) {
    let x = rnd() * 512, y = rnd() * 512;
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 10; k++) g.lineTo((x += rnd() * 30 - 15), (y += rnd() * 30 - 8));
    g.stroke();
  }
  return { map: tex(c), normal: normalFrom(c, 0.6) };
}

export function ground() {
  seed = 23;
  const [c, g] = canvas(512, 512);
  g.fillStyle = "#9a8567"; g.fillRect(0, 0, 512, 512);
  stains(g, 512, 512, 140, "90,70,45");
  stains(g, 512, 512, 50, "190,175,140");
  stains(g, 512, 512, 25, "70,100,40");
  speckle(g, 512, 512, 16000, 0.2, 3);
  return tex(c);
}

export function grass() {
  seed = 41;
  const [c, g] = canvas(256, 256);
  g.fillStyle = "#4d7030"; g.fillRect(0, 0, 256, 256);
  stains(g, 256, 256, 60, "25,60,15");
  stains(g, 256, 256, 20, "150,140,70");
  for (let i = 0; i < 6000; i++) {
    g.strokeStyle = `hsla(${80 + rnd() * 40},50%,${20 + rnd() * 30}%,.7)`;
    const x = rnd() * 256, y = rnd() * 256;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + rnd() * 3 - 1.5, y - 3 - rnd() * 4); g.stroke();
  }
  return tex(c);
}

export function paver(base: [number, number, number], bw: number, bh: number, mortar: string) {
  seed = 57;
  const [c, g] = canvas(256, 256);
  brickwork(g, 256, 256, bw, bh, base, mortar);
  speckle(g, 256, 256, 3000, 0.12);
  stains(g, 256, 256, 14);
  return { map: tex(c), normal: normalFrom(c, 2) };
}

export function marble() {
  seed = 63;
  const [c, g] = canvas(256, 256);
  g.fillStyle = "#e9e5dc"; g.fillRect(0, 0, 256, 256);
  stains(g, 256, 256, 30, "150,140,130");
  g.strokeStyle = "rgba(110,110,120,.18)";
  for (let i = 0; i < 18; i++) {
    let x = rnd() * 256, y = rnd() * 256;
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 8; k++) g.lineTo((x += rnd() * 30 - 10), (y += rnd() * 24 - 12));
    g.stroke();
  }
  g.strokeStyle = "rgba(90,80,70,.2)"; g.strokeRect(0, 0, 128, 128); g.strokeRect(128, 128, 128, 128);
  return tex(c);
}

/** Kashi-kari mosaic (Wazir Khan style) */
export function mosaic() {
  seed = 77;
  const [c, g] = canvas(512, 512);
  brickwork(g, 512, 512, 24, 10, [196, 140, 80]);
  for (let y = 0; y < 2; y++)
    for (let x = 0; x < 2; x++) {
      const ox = x * 256, oy = y * 256;
      g.fillStyle = "#e8dcc0"; g.fillRect(ox + 34, oy + 20, 188, 216);
      g.fillStyle = "#12608a"; g.fillRect(ox + 42, oy + 28, 172, 200);
      g.fillStyle = "#e2a62b"; arch(g, ox + 62, oy + 46, 132, 172); g.fill();
      g.fillStyle = "#0f6e55"; arch(g, ox + 74, oy + 62, 108, 148); g.fill();
      for (let i = 0; i < 46; i++) {
        const px = ox + 84 + rnd() * 88, py = oy + 100 + rnd() * 100;
        g.fillStyle = ["#f4d35e", "#1f7a9e", "#fff3d6", "#c8502e"][i % 4];
        for (let p = 0; p < 5; p++) { g.beginPath(); g.arc(px + Math.cos(p * 1.256) * 4, py + Math.sin(p * 1.256) * 4, 3, 0, 7); g.fill(); }
      }
      g.fillStyle = "#fff3d6"; g.font = "bold 22px Arial"; g.textAlign = "center";
      g.fillText("ماشاءاللہ", ox + 128, oy + 94);
    }
  return tex(c);
}

export function truckArt() {
  seed = 91;
  const [c, g] = canvas(512, 256);
  const cols = ["#e53935", "#fdd835", "#1e88e5", "#43a047", "#fb8c00", "#8e24aa", "#ffffff", "#00acc1"];
  g.fillStyle = "#b71c1c"; g.fillRect(0, 0, 512, 256);
  for (let r = 0; r < 4; r++) {
    g.strokeStyle = cols[(r + 1) % 8]; g.lineWidth = 7; g.strokeRect(8 + r * 9, 8 + r * 9, 496 - r * 18, 240 - r * 18);
  }
  g.fillStyle = "#0d47a1"; g.fillRect(48, 48, 416, 160);
  for (let i = 0; i < 9; i++) {
    const x = 80 + i * 44, y = i % 2 ? 76 : 180;
    for (let p = 8; p > 0; p -= 2) { g.fillStyle = cols[(i + p / 2) % 8]; g.beginPath(); for (let k = 0; k < 12; k++) { const a = (k / 12) * 7, rr = p * 3 * (k % 2 ? 0.6 : 1); g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } g.fill(); }
  }
  g.textAlign = "center"; g.fillStyle = "#fdd835"; g.font = "bold 50px 'Noto Nastaliq Urdu',Arial";
  g.fillText("ماں کی دعا", 256, 138);
  g.font = "bold 20px Arial"; g.fillStyle = "#fff"; g.fillText("HORN PLEASE • LAHORE LAHORE AYE", 256, 170);
  return tex(c);
}

export function textSign(lines: string[], bg: string, fg = "#fff", w = 512, h = 128) {
  const [c, g] = canvas(w, h);
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.strokeStyle = fg; g.lineWidth = 6; g.strokeRect(8, 8, w - 16, h - 16);
  g.fillStyle = fg; g.textAlign = "center"; g.textBaseline = "middle";
  lines.forEach((l, i) => {
    g.font = `bold ${Math.floor((h / (lines.length + 0.7)) * (i ? 0.72 : 1))}px 'Noto Nastaliq Urdu',Arial`;
    g.fillText(l, w / 2, (h / (lines.length + 0.3)) * (i + 0.68), w - 36);
  });
  return tex(c);
}

export function glow() {
  const [c, g] = canvas(64, 64);
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.35, "rgba(255,255,255,.4)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return tex(c);
}

export function leaves() {
  seed = 131;
  const [c, g] = canvas(256, 256);
  g.fillStyle = "#55762f"; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = `hsl(${75 + rnd() * 45},${35 + rnd() * 30}%,${14 + rnd() * 34}%)`;
    g.save(); g.translate(rnd() * 256, rnd() * 256); g.rotate(rnd() * 6);
    g.beginPath(); g.ellipse(0, 0, 7, 3, 0, 0, 7); g.fill(); g.restore();
  }
  return tex(c);
}
