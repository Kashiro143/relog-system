// Explosion « Nucléaire » synthétisée (son de secours du Tir surchargé) :
// aucun fichier, donc aucun son sous droits dans le dépôt.

let ac: AudioContext | null = null;
/** Sorties des explosions en cours (coupées par « Tout couper »). */
let playing: GainNode[] = [];

function ctx() {
  ac ??= new AudioContext();
  if (ac.state === "suspended") ac.resume().catch(() => {});
  return ac;
}

function noise(a: AudioContext, dur: number) {
  const b = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s = a.createBufferSource();
  s.buffer = b;
  return s;
}

function brown(a: AudioContext, dur: number) {
  const b = a.createBuffer(2, Math.ceil(a.sampleRate * dur), a.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    let l = 0;
    for (let i = 0; i < d.length; i++) {
      l = (l + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      d[i] = l * 3.5;
    }
  }
  const s = a.createBufferSource();
  s.buffer = b;
  return s;
}

function verb(a: AudioContext, sec: number) {
  const len = Math.ceil(a.sampleRate * sec);
  const b = a.createBuffer(2, len, a.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.5);
  }
  const v = a.createConvolver();
  v.buffer = b;
  return v;
}

function dist(a: AudioContext, amt: number) {
  const w = a.createWaveShaper();
  const n = 2048;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) c[i] = Math.tanh((i * 2 / n - 1) * amt);
  w.curve = c;
  w.oversample = "4x";
  return w;
}

function env(g: GainNode, T: number, peak: number, att: number, dec: number) {
  g.gain.setValueAtTime(0.0001, T);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), T + att);
  g.gain.exponentialRampToValueAtTime(0.0001, T + att + dec);
}

function master(a: AudioContext, volume: number) {
  const c = a.createDynamicsCompressor();
  c.threshold.value = -10;
  c.knee.value = 6;
  c.ratio.value = 8;
  c.attack.value = 0.002;
  c.release.value = 0.3;
  c.connect(a.destination);
  const g = a.createGain();
  g.gain.value = 0.9 * volume;
  g.connect(c);
  return g;
}

function sub(a: AudioContext, T: number, out: AudioNode, f0: number, f1: number, dur: number, peak: number, drive: number) {
  const o = a.createOscillator();
  const g = a.createGain();
  o.frequency.setValueAtTime(f0, T);
  o.frequency.exponentialRampToValueAtTime(f1, T + dur * 0.7);
  env(g, T, peak, 0.005, dur);
  o.connect(dist(a, drive)).connect(g).connect(out);
  o.start(T);
  o.stop(T + dur + 0.1);
}

function crack(a: AudioContext, T: number, bus: AudioNode, peak: number) {
  const n = noise(a, 0.3);
  const g = a.createGain();
  const hp = a.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 900;
  env(g, T, peak, 0.001, 0.18);
  n.connect(hp).connect(dist(a, 6)).connect(g).connect(bus);
  n.start(T);
}

function body(a: AudioContext, T: number, bus: AudioNode, peak: number, dur: number, cut: number) {
  const n = noise(a, dur + 0.5);
  const g = a.createGain();
  const lp = a.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.setValueAtTime(cut, T);
  lp.frequency.exponentialRampToValueAtTime(90, T + dur);
  env(g, T, peak, 0.004, dur);
  n.connect(dist(a, 4)).connect(lp).connect(g).connect(bus);
  n.start(T);
}

function rumble(a: AudioContext, T: number, out: AudioNode, peak: number, dur: number) {
  const n = brown(a, dur + 1);
  const g = a.createGain();
  const lp = a.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.setValueAtTime(600, T);
  lp.frequency.exponentialRampToValueAtTime(60, T + dur);
  g.gain.setValueAtTime(0.0001, T);
  g.gain.exponentialRampToValueAtTime(peak, T + 0.25);
  g.gain.exponentialRampToValueAtTime(0.0001, T + dur);
  n.connect(lp).connect(g).connect(out);
  n.start(T);
}

function crackles(a: AudioContext, T: number, bus: AudioNode, count: number, spread: number, peak: number) {
  for (let i = 0; i < count; i++) {
    const d = T + 0.15 + Math.pow(Math.random(), 1.7) * spread;
    const n = noise(a, 0.06);
    const g = a.createGain();
    const bp = a.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 800 + Math.random() * 3500;
    bp.Q.value = 4;
    env(g, d, peak * (1 - (d - T) / (spread + 0.5)), 0.001, 0.03 + Math.random() * 0.05);
    n.connect(bp).connect(g).connect(bus);
    n.start(d);
  }
}

/** Joue l'explosion tout de suite (volume 0..1). */
export function playNukeBoom(volume: number): void {
  if (typeof AudioContext === "undefined" || volume <= 0) return;
  const a = ctx();
  const out = master(a, Math.min(1, volume));
  playing.push(out);
  const t = setTimeout(() => (playing = playing.filter((g) => g !== out)), 12000) as unknown as { unref?: () => void };
  t.unref?.();
  const rv = verb(a, 5);
  const wet = a.createGain();
  wet.gain.value = 0.6;
  rv.connect(wet).connect(out);
  const bus = a.createGain();
  bus.connect(out);
  bus.connect(rv);
  const T = a.currentTime + 0.05;
  crack(a, T, bus, 1.2);
  sub(a, T, out, 90, 24, 3.2, 1.6, 3);
  body(a, T, bus, 1.3, 1.6, 5000);
  rumble(a, T, out, 1.1, 7);
  crackles(a, T, bus, 60, 3.5, 0.5);
  sub(a, T + 0.9, out, 45, 28, 2.5, 0.6, 2);
}

/** Coupe net toutes les explosions en cours. */
export function stopNukeBoom(): void {
  for (const g of playing) {
    try {
      g.disconnect();
    } catch {}
  }
  playing = [];
}
