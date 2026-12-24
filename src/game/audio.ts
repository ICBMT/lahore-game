/** Fully synthesised audio: engine, horns, crashes, sirens, rain and three radio stations. */
export const STATIONS = ["Radio Off", "Dhol FM 101 · Bhangra", "Sufi Soul 89.4", "Lahore Lo-Fi"];

export class Sound {
  ctx: AudioContext | null = null;
  master!: GainNode;
  private engine!: OscillatorNode;
  private engine2!: OscillatorNode;
  private engineGain!: GainNode;
  private engineFilter!: BiquadFilterNode;
  private cityGain!: GainNode;
  private rainGain!: GainNode;
  private sirenOsc!: OscillatorNode;
  private sirenGain!: GainNode;
  private musicGain!: GainNode;
  private noiseBuf!: AudioBuffer;
  station = 0;
  private step = 0;
  private next = 0;
  private nextAmbient = 0;

  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const c = (this.ctx = new AudioContext());
    this.master = c.createGain(); this.master.gain.value = 0.55; this.master.connect(c.destination);
    this.noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const gain = (v: number, to: AudioNode = this.master) => { const g = c.createGain(); g.gain.value = v; g.connect(to); return g; };
    this.engineGain = gain(0);
    this.engineFilter = c.createBiquadFilter(); this.engineFilter.type = "lowpass"; this.engineFilter.frequency.value = 400; this.engineFilter.connect(this.engineGain);
    this.engine = c.createOscillator(); this.engine.type = "sawtooth"; this.engine.connect(this.engineFilter); this.engine.start();
    this.engine2 = c.createOscillator(); this.engine2.type = "square"; this.engine2.connect(this.engineFilter); this.engine2.start();
    const loop = (type: BiquadFilterType, freq: number, out: GainNode) => {
      const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
      const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq;
      s.connect(f); f.connect(out); s.start();
    };
    this.cityGain = gain(0.05); loop("lowpass", 260, this.cityGain);
    this.rainGain = gain(0); loop("highpass", 2500, this.rainGain);
    this.sirenGain = gain(0);
    this.sirenOsc = c.createOscillator(); this.sirenOsc.type = "triangle"; this.sirenOsc.connect(this.sirenGain); this.sirenOsc.start();
    this.musicGain = gain(0.5);
  }

  tone(freq: number, dur: number, type: OscillatorType = "sine", vol = 0.2, when = 0, slide = 0, out?: AudioNode) {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime + when;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(out ?? this.master);
    o.start(t); o.stop(t + dur + 0.05);
  }

  noise(dur: number, freq: number, vol: number, when = 0, out?: AudioNode) {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime + when;
    const s = c.createBufferSource(); s.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = freq; f.Q.value = 0.8;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(out ?? this.master);
    s.start(t, Math.random()); s.stop(t + dur);
  }

  horn(type: string) {
    if (type === "truck" || type === "bus" || type === "metro") [392, 494, 587, 494, 659].forEach((f, i) => this.tone(f, 0.18, "square", 0.12, i * 0.14));
    else if (type === "rickshaw" || type === "qingqi" || type === "bike") { this.tone(830, 0.12, "square", 0.1); this.tone(830, 0.18, "square", 0.1, 0.17); }
    else { this.tone(415, 0.4, "sawtooth", 0.09); this.tone(523, 0.4, "sawtooth", 0.09); }
  }
  crash(v: number) { this.noise(0.35, 500, Math.min(0.8, v / 20)); this.tone(90, 0.3, "sine", Math.min(0.5, v / 30), 0, -50); }
  punch() { this.noise(0.12, 300, 0.5); }
  pickup() { this.tone(660, 0.1, "sine", 0.2); this.tone(990, 0.2, "sine", 0.2, 0.09); }
  success() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.35, "triangle", 0.22, i * 0.12)); }
  fail() { [392, 330, 262].forEach((f, i) => this.tone(f, 0.35, "sawtooth", 0.1, i * 0.18)); }

  update(o: { driving: boolean; type: string; speed: number; top: number; throttle: number; siren: number; rain: number; time: number }) {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime;
    const r = Math.abs(o.speed) / o.top;
    const gear = Math.min(4, Math.floor(r * 4.5));
    const rpm = 0.25 + (r * 4.5 - gear) * 0.6 + gear * 0.08;
    const base = o.type === "bike" || o.type === "qingqi" ? 70 : o.type === "rickshaw" ? 48 : o.type === "truck" || o.type === "bus" || o.type === "metro" ? 30 : 40;
    this.engine.frequency.setTargetAtTime(base * (1 + rpm * 2.2), t, 0.05);
    this.engine2.frequency.setTargetAtTime(base * 0.5 * (1 + rpm * 2.2) + (o.type === "rickshaw" ? 3 : 0.7), t, 0.05);
    this.engineFilter.frequency.setTargetAtTime(220 + rpm * 700 + o.throttle * 300, t, 0.1);
    this.engineGain.gain.setTargetAtTime(o.driving && o.type !== "tanga" ? 0.07 + Math.abs(o.throttle) * 0.05 : 0, t, 0.1);
    this.sirenGain.gain.setTargetAtTime(o.siren * 0.1, t, 0.1);
    this.sirenOsc.frequency.setTargetAtTime(Math.sin(o.time * 5) > 0 ? 960 : 640, t, 0.04);
    this.rainGain.gain.setTargetAtTime(o.rain * 0.12, t, 0.5);
    this.cityGain.gain.setTargetAtTime(0.06, t, 1);
    // distant horns: the sound of Lahore
    if (t > this.nextAmbient) {
      this.nextAmbient = t + 0.8 + Math.random() * 3.5;
      const f = 300 + Math.random() * 600;
      this.tone(f, 0.12 + Math.random() * 0.25, "square", 0.008 + Math.random() * 0.012);
      if (Math.random() < 0.3) this.tone(f, 0.12, "square", 0.012, 0.25);
    }
    this.music();
  }

  private music() {
    const c = this.ctx!;
    if (!this.station) return;
    const bpm = this.station === 1 ? 104 : this.station === 2 ? 80 : 72;
    const spb = 60 / bpm / 4;
    if (this.next < c.currentTime) this.next = c.currentTime + 0.05;
    const scale = [0, 1, 4, 5, 7, 8, 11, 12, 13, 16];
    const note = (n: number, base = 220) => base * Math.pow(2, scale[((n % 10) + 10) % 10] / 12);
    const out = this.musicGain;
    while (this.next < c.currentTime + 0.2) {
      const w = this.next - c.currentTime, i = this.step % 16, bar = Math.floor(this.step / 16);
      if (this.station === 1) {
        if ([0, 3, 6, 10, 12].includes(i)) { this.tone(110, 0.22, "sine", 0.35, w, -60, out); this.noise(0.08, 200, 0.2, w, out); }
        if ([2, 4, 7, 9, 11, 14, 15].includes(i)) this.noise(0.05, 2600, 0.16, w, out);
        const mel = [7, 7, 6, 4, 5, 4, 3, 4];
        if (i % 2 === 0) this.tone(note(mel[(i / 2 + bar * 3) % 8], 294), 0.16, "square", 0.035, w, 0, out);
      } else if (this.station === 2) {
        if (i === 0) { this.tone(110, spb * 16, "triangle", 0.12, w, 0, out); this.tone(165, spb * 16, "triangle", 0.07, w, 0, out); }
        if (i % 4 === 0) { this.tone(90, 0.3, "sine", 0.2, w, -30, out); this.noise(0.06, 1800, 0.08, w + spb * 2, out); }
        if (i % 3 === 0) { const n = [4, 5, 7, 6, 4, 3, 1, 0, 2, 3, 4][(this.step / 3) % 11 | 0]; this.tone(note(n), spb * 4, "sawtooth", 0.028, w, 0, out); this.tone(note(n) * 1.004, spb * 4, "sine", 0.08, w, 0, out); }
      } else {
        if (i === 0 || i === 10) this.tone(75, 0.25, "sine", 0.3, w, -30, out);
        if (i === 4 || i === 12) this.noise(0.14, 1300, 0.16, w, out);
        if (i % 2 === 0) this.noise(0.03, 7000, 0.06, w, out);
        if (i === 0) for (const n of [[0, 2, 4], [3, 5, 7], [1, 3, 5], [2, 4, 6]][bar % 4]) this.tone(note(n), spb * 14, "triangle", 0.05, w, 0, out);
        if (i % 6 === 2) this.tone(note((bar * 3 + i) % 10, 440), 0.4, "sine", 0.05, w, 0, out);
      }
      this.next += spb;
      this.step++;
    }
  }
}
