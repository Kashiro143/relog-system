import { appUrl } from "../appUrl";
import type { BugId } from "./model";
import { DEFAULT_SON, SAMPLES, audible, gainOf, type Sample, type Son } from "./sonModel";

// Sons des bugs : bruitages libres en couches, plus quelques notes fabriquées ici.
// Le K-OS (Kashiro) parle en notes propres ; les attaques sont sales ou criardes.
// Un son absent, en retard ou refusé ne bloque jamais un bug : play() ne lève rien.

/** Équilibre : chocs devant, signaux au milieu, petits bruits derrière. */
const GAIN: Partial<Record<string, number>> = {
  info: 1.2, alert: 0.65, lose: 1.4, open: 2.2, close: 2.6, popup: 1.8, tick: 4, type: 3, whoosh: 1.6, charge: 2.2, count: 3.2, seg: 3.2, pop: 2.6, jingle: 2,
  glitch: 0.8, scan: 0.75, scanEnd: 0.6, glass: 0.8, clang: 0.8, seek: 1.7, lock: 2, gather: 1.3, powerOn: 0.5, powerOff: 0.6, wave: 0.7, strain: 1.4, bounce: 0.9,
};
/** Le missile au loin, pendant le verrouillage. */
const APPROACH: Sample = "thrusterFire_001";
/** Marge : jamais de saturation, même à 100 %. */
const HEADROOM = 0.58;
const REDUCED = 0.6;

interface Shape {
  /** Retard, en secondes. */
  d?: number;
  /** Force. */
  p?: number;
  /** Montée. */
  at?: number;
  /** Part du son tenue avant de s'éteindre. */
  hold?: number;
  /** Filtre : type, fréquence de départ et d'arrivée, résonance. */
  ft?: BiquadFilterType;
  c0?: number;
  c1?: number;
  q?: number;
}
interface Note extends Shape {
  t?: OscillatorType;
  k?: number;
}
interface Clip extends Shape {
  off?: number;
  dur?: number;
  /** Vitesse : plus lent = plus grave. */
  v?: number;
}

const st = (n: number) => 293.66 * 2 ** (n / 12);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** Ce qui joue maintenant : où, à quelle force, avec quels bruitages. */
interface Desk {
  ac: AudioContext;
  bus: GainNode;
  g: number;
  noise: AudioBuffer;
  clips: Map<Sample, AudioBuffer>;
}

function tools({ ac, bus, g, noise, clips }: Desk) {
  const chain = (src: AudioScheduledSourceNode, T: number, dur: number, o: Shape, off?: number) => {
    const amp = ac.createGain();
    const f = ac.createBiquadFilter();
    const p = (o.p ?? 0.1) * g;
    const at = Math.min(o.at ?? 0.004, dur * 0.8);
    f.type = o.ft ?? "lowpass";
    f.Q.value = o.q ?? 0.7;
    f.frequency.setValueAtTime(o.c0 ?? 9000, T);
    if (o.c1) f.frequency.exponentialRampToValueAtTime(o.c1, T + dur);
    amp.gain.setValueAtTime(0.0001, T);
    amp.gain.exponentialRampToValueAtTime(p, T + at);
    if (o.hold) amp.gain.setValueAtTime(p, T + Math.max(at, dur * o.hold));
    amp.gain.exponentialRampToValueAtTime(0.0001, T + dur);
    src.connect(f).connect(amp).connect(bus);
    if (src instanceof AudioBufferSourceNode) src.start(T, off ?? 0);
    else src.start(T);
    src.stop(T + dur + 0.03);
  };
  const T0 = (o: Shape) => ac.currentTime + 0.01 + (o.d ?? 0);
  /** Une note qui glisse de f0 à f1. */
  const n = (f0: number, f1: number, dur: number, o: Note = {}) => {
    const s = ac.createOscillator();
    s.type = o.t ?? "triangle";
    s.frequency.setValueAtTime(f0, T0(o));
    if (f1 !== f0) s.frequency.exponentialRampToValueAtTime(f1, T0(o) + dur * (o.k ?? 1));
    chain(s, T0(o), dur, o);
  };
  /** Un souffle filtré de c0 à c1. */
  const h = (dur: number, o: Shape = {}) => {
    const s = ac.createBufferSource();
    s.buffer = noise;
    s.loop = true;
    chain(s, T0(o), dur, { ft: "bandpass", ...o }, rnd(0, 2));
  };
  /** Un vrai bruitage. Pas encore chargé ou illisible : silence. */
  const f = (name: Sample, o: Clip = {}) => {
    const b = clips.get(name);
    if (!b) return;
    const s = ac.createBufferSource();
    const v = (o.v ?? 1) * rnd(0.98, 1.02);
    s.buffer = b;
    s.playbackRate.value = v;
    chain(s, T0(o), o.dur ?? (b.duration - (o.off ?? 0)) / v, { c0: 18000, hold: 0.55, p: 0.5, at: 0.002, ...o }, o.off);
  };
  const sub = (p = 0.5, d = 0, dur = 0.35, hz = 110) => n(hz, hz * 0.38, dur, { t: "sine", p, d, k: 0.6 });
  const chord = (notes: number[], dur: number, step: number, o: Note) => notes.forEach((k, i) => n(st(k), st(k), dur, { ...o, d: i * step }));
  return { n, h, f, sub, chord };
}
type Tools = ReturnType<typeof tools>;

const boom = ({ f }: Tools) => (f("lowFrequency_explosion_001", { p: 0.3 }), f("hit_02", { p: 0.8, v: 0.85 }));

const SOUNDS = {
  // K-OS : quinte claire, la signature
  info: ({ n }: Tools) => (n(st(12), st(12), 0.12, { p: 0.12 }), n(st(19), st(19), 0.26, { p: 0.12, d: 0.08 })),
  alert: ({ n }: Tools) => [0, 0.16].forEach((d) => (n(207, 196, 0.13, { t: "square", c0: 1100, p: 0.13, d }), n(220, 207, 0.13, { t: "square", c0: 1100, p: 0.1, d }))),
  win: ({ n }: Tools) => [0, 7, 12, 19].forEach((k, i) => n(st(k), st(k), 0.18 + i * 0.09, { p: 0.12, d: i * 0.075 })),
  lose: ({ n }: Tools) => [7, 3, 0, -5].forEach((k, i) => n(st(k - 12), st(k - 12.6), 0.24, { t: "sawtooth", c0: 1300, c1: 300, p: 0.13, d: i * 0.12 })),
  open: ({ n, h }: Tools) => (h(0.2, { c0: 500, c1: 3200, q: 1.4, p: 0.16, at: 0.1 }), n(st(24), st(24), 0.05, { p: 0.05, d: 0.17 })),
  close: ({ h }: Tools) => h(0.14, { c0: 2600, c1: 450, q: 1.4, p: 0.13 }),
  popup: ({ n, h }: Tools) => (n(st(17), st(17), 0.1, { t: "square", c0: 1800, p: 0.06 }), n(st(11), st(11), 0.16, { t: "square", c0: 1500, p: 0.07, d: 0.07 }), h(0.05, { c0: 1400, p: 0.12 })),
  tick: ({ h }: Tools) => h(0.03, { ft: "highpass", c0: 3500, p: 0.09, at: 0.002 }),
  type: ({ n }: Tools) => n(233, 226, 0.045, { t: "square", c0: 2200, p: 0.08 }),
  whoosh: ({ h }: Tools, dur = 0.4) => h(dur, { c0: 350, c1: 2400, q: 1, p: 0.22, at: dur * 0.6 }),
  slam: ({ f, sub }: Tools) => (sub(0.4), f("hit_02", { p: 0.6 }), f("lowFrequency_explosion_001", { p: 0.35 })),
  stamp: ({ f }: Tools) => (f("wood_hit_02", { p: 0.6, v: 0.9 }), f("hit_07", { p: 0.4 })),
  // la corruption : grondement et craquements
  creep: ({ n, h, f }: Tools, dur = 2.5) => {
    h(dur, { ft: "lowpass", c0: 90, c1: 420, q: 3, p: 0.5, at: dur * 0.7 });
    f("slime_001", { p: 0.22, dur, v: 0.55, at: dur * 0.5, hold: 0.8 });
    f("rock_falling_03", { p: 0.3, v: 0.6, d: dur * 0.3 });
    n(48, 66, dur, { t: "sawtooth", c0: 180, c1: 380, p: 0.2, at: dur * 0.6 });
    for (let i = 0; i < dur * 9; i++) h(rnd(0.02, 0.06), { c0: rnd(500, 2600), q: 5, p: rnd(0.08, 0.26), d: rnd(0, dur) });
  },
  crunch: ({ f, sub }: Tools) => (f(Math.random() < 0.5 ? "rock_breaking_01" : "rock_breaking_02", { p: 0.7, v: 0.75 }), sub(0.3, 0, 0.3, 80)),
  // un cran de réparation : la note monte à chaque cran
  charge: ({ n, h }: Tools, i = 1) => (n(st(i), st(i), 0.2, { p: 0.13 }), n(st(i + 12), st(i + 12), 0.1, { t: "sine", p: 0.05 }), h(0.05, { c0: 700, q: 3, p: 0.12 })),
  // mise à jour : une seule montée continue, une note juste qui s'efface, puis un accord grave et rond
  load: ({ n, h }: Tools, dur = 3.2) => {
    n(st(-12), st(0), dur, { t: "triangle", p: 0.16, at: 0.25, hold: 0.88 });
    n(st(-5), st(7), dur, { t: "sine", p: 0.08, at: 0.5, hold: 0.88 });
    h(dur, { c0: 300, c1: 1800, q: 1.2, p: 0.1, at: dur * 0.6, hold: 0.88 });
  },
  // surcharge : une seule montée d'une octave, ronde, sans grain ni battement
  strain: ({ n, h }: Tools, dur = 11) => {
    n(st(-24), st(-12), dur, { t: "triangle", c0: 500, c1: 2400, p: 0.14, at: 0.6, hold: 0.95 });
    n(st(-17), st(-5), dur, { t: "sine", p: 0.07, at: dur * 0.5, hold: 0.95 });
    h(dur, { c0: 180, c1: 1500, q: 1, p: 0.12, at: dur * 0.8, hold: 0.95 });
  },
  // le bouclier renvoie : un choc souple, puis un souffle qui s'éloigne
  bounce: ({ f, h, sub }: Tools) => (sub(0.4, 0, 0.3, 150), f("forceField_000", { p: 0.5, v: 0.9, c0: 5000 }), h(0.4, { c0: 1800, c1: 350, p: 0.16, d: 0.05 })),
  hang: ({ n }: Tools, dur = 2.4) => (n(st(0), st(0), dur, { t: "sine", p: 0.12, at: 0.2, hold: 0.25 }), n(st(-12), st(-12), dur, { t: "sine", p: 0.1, at: 0.2, hold: 0.25 })),
  done: ({ n }: Tools) => [-12, -5, 0, 7].forEach((k, i) => n(st(k), st(k), 1.3, { t: "sine", p: [0.08, 0.055, 0.055, 0.025][i], at: 0.14, hold: 0.12, d: i * 0.03 })),
  powerOn: ({ n, chord }: Tools) => {
    chord([-12, -5, 0, 7], 1.25, 0.05, { t: "sawtooth", c0: 200, c1: 3200, p: 0.065, at: 0.3 });
    n(40, 74, 0.8, { t: "sine", p: 0.4, at: 0.2 });
    n(st(24), st(24), 0.7, { t: "sine", p: 0.06, d: 0.55 });
  },
  powerOff: ({ n }: Tools, dur = 1.6) => {
    [-12, -5, 0].forEach((k) => n(st(k), st(k - 26), dur, { t: "sawtooth", c0: 2600, c1: 120, p: 0.08 }));
    n(74, 30, dur, { t: "sine", p: 0.35 });
  },
  wave: ({ h, sub }: Tools) => (sub(0.6, 0, 0.7, 120), h(0.9, { ft: "lowpass", c0: 4500, c1: 150, p: 0.3 })),
  count: ({ n }: Tools) => n(st(19), st(19), 0.07, { t: "square", c0: 2000, p: 0.07 }),
  freeze: ({ n }: Tools) => {
    for (let i = 0; i < 7; i++) n(150, 150, 0.032, { t: "square", c0: 1600, p: 0.14, d: i * 0.045 });
  },
  beat: ({ n }: Tools, l = 1) => (n(74, 42, 0.16, { t: "sine", p: 0.5 * l }), n(66, 38, 0.2, { t: "sine", p: 0.34 * l, d: 0.17 })),
  split: ({ n, f }: Tools) => (f("glass_hit_01", { p: 0.7, v: 0.8 }), n(st(20), st(14), 0.25, { p: 0.06 })),
  shatter: ({ f }: Tools) => (f("glass_breaking_03", { p: 0.7, v: 0.9 }), f("glass_falling_03", { p: 0.35, d: 0.35 })),
  gather: ({ n, h }: Tools) => {
    for (let i = 0; i < 14; i++) n(st(5 + i), st(6 + i), 0.09, { t: "sine", p: 0.03 + i * 0.004, d: i * 0.045 });
    h(0.75, { c0: 300, c1: 3500, p: 0.12, at: 0.68 });
  },
  // les pubs : un jingle criard, volontairement bon marché
  jingle: ({ n }: Tools) => [0, 4, 7, 12, 7, 12].forEach((k, i) => n(st(k + 13), st(k + 13), 0.1, { t: "square", c0: 3500, p: 0.055, d: i * 0.085 })),
  pop: ({ n }: Tools) => n(rnd(420, 560), rnd(900, 1200), 0.07, { t: "sine", p: 0.12 }),
  peel: ({ n, h }: Tools) => {
    for (let i = 0; i < 7; i++) n(rnd(600, 800), 170, 0.2, { t: "sine", p: 0.08, d: 0.1 + i * 0.09 });
    h(0.8, { c0: 1800, c1: 250, p: 0.14 });
  },
  scan: ({ h, f }: Tools) => {
    f("scan", { p: 0.6 });
    f("computerNoise_002", { p: 0.05, dur: 2.9, ft: "bandpass", c0: 1800, q: 0.6, at: 0.4, hold: 0.8 });
    // un souffle à chaque passage de la barre lumineuse
    [0, 0.68, 1.36, 2.04].forEach((d, i) => h(0.66, { c0: i % 2 ? 3400 : 700, c1: i % 2 ? 700 : 3400, q: 5, p: 0.3, at: 0.32, d }));
  },
  scanEnd: ({ f }: Tools) => (f("forceField_000", { p: 0.4, v: 1.25 }), f("hit_07", { p: 0.3 })),
  fall: ({ h, f }: Tools) => {
    f("falling_07", { p: 0.45, v: 0.7 });
    h(0.6, { c0: 1400, c1: 250, p: 0.2, d: 1.35, at: 0.4 });
    f("metal_hit_02", { p: 0.7, v: 0.65, d: 1.95 });
    f("lowFrequency_explosion_001", { p: 0.5, d: 1.95 });
    f("metal_falling_01", { p: 0.4, d: 2.1 });
  },
  glitch: ({ f }: Tools) => (f("computerNoise_000", { p: 0.4, off: rnd(0, 4), dur: 0.09, v: rnd(0.4, 1.4) }), f("metal_hit_05", { p: 0.35, v: rnd(0.7, 1.1), d: 0.04 })),
  seg: ({ n }: Tools, i = 0) => n(st(i), st(i), 0.09, { p: 0.09 }),
  seek: ({ n }: Tools) => [0, 0.45, 0.8, 1.05, 1.25, 1.4].forEach((d) => n(880, 880, 0.045, { t: "square", c0: 2400, p: 0.055, d })),
  lock: ({ n }: Tools) => [0, 0.09, 0.18].forEach((d) => n(1175, 1175, 0.06, { t: "square", c0: 2800, p: 0.075, d })),
  missile: ({ n, f }: Tools, dur = 0.8) => {
    f("thrusterFire_004", { p: 0.5, off: 1, dur, v: 1.25, c0: 500, c1: 9000, at: dur * 0.9, hold: 0.95 });
    f("thrusterFire_001", { p: 0.5, off: 1, dur, v: 0.8, at: dur * 0.9, hold: 0.95 });
    n(1500, 620, dur, { t: "sine", p: 0.05, at: dur * 0.7 });
  },
  approach: ({ f }: Tools) => f(APPROACH, { p: 0.35, dur: 1.5, v: 0.6, at: 1.1, hold: 0.8, c0: 900 }),
  glass: (t: Tools) => {
    boom(t);
    t.f("glass_breaking_01", { p: 0.75 });
    t.f("glass_breaking_06", { p: 0.7, d: 0.03, v: 0.85 });
    t.f("glass_falling_02", { p: 0.4, d: 0.45 });
    t.f("glass_falling_04", { p: 0.28, d: 0.95 });
    t.f("glass_falling_03", { p: 0.16, d: 1.5, v: 1.1 });
  },
  clang: (t: Tools) => {
    boom(t);
    t.f("metal_hit_02", { p: 0.8, v: 0.7 });
    t.f("metal_hit_04", { p: 0.6, v: 0.6, d: 0.02 });
    t.f("impactMetal_000", { p: 0.6 });
    t.f("metal_falling_02", { p: 0.4, d: 0.4, v: 0.85 });
    t.f("falling_07", { p: 0.25, d: 0.8 });
    t.f("metal_falling_04", { p: 0.2, d: 1.5 });
  },
} satisfies Record<string, (t: Tools, arg?: number) => unknown>;

export type SonName = keyof typeof SOUNDS;
export const SON_NAMES = Object.keys(SOUNDS) as SonName[];
export type Play = (name: SonName, arg?: number) => void;

export interface SonEngine {
  /** Le son d'un bug, à son volume. */
  of(bug: BugId): Play;
  set(s: Son): void;
  reduced(on: boolean): void;
  stop(): void;
  /** Coupe les sons en cours d'un seul bug. */
  cut(bug: BugId): void;
  /** À appeler sur un clic quand la page n'est pas dans OBS. false : le navigateur refuse encore. */
  unlock(): Promise<boolean>;
  /** Niveau de sortie du moment, de 0 à 1, pour les vérifications. */
  peak(): number;
}

/** source : la page d'OBS, muette si elle n'est pas à l'écran ; dock : toujours audible ; muet : aucun son. */
export function createSon(mode: "source" | "dock" | "muet"): SonEngine {
  let s = DEFAULT_SON;
  let soft = false;
  let active: boolean | null = null;
  let ac: AudioContext | null = null;
  let noise: AudioBuffer;
  let input: AudioNode;
  let meter: AnalyserNode;
  const clips = new Map<Sample, AudioBuffer>();
  let buses = new Map<BugId, GainNode>();
  const last = new Map<string, number>();

  const heard = () => mode === "dock" || (mode === "source" && audible({ active, visible: document.visibilityState === "visible" }));
  const level = (bug: BugId) => gainOf(s, bug) * (soft ? REDUCED : 1);

  const open = () => {
    if (ac || mode === "muet") return;
    ac = new AudioContext();
    const lim = ac.createDynamicsCompressor();
    lim.threshold.value = -12;
    lim.ratio.value = 12;
    lim.attack.value = 0.002;
    lim.release.value = 0.15;
    const out = ac.createGain();
    out.gain.value = HEADROOM;
    meter = ac.createAnalyser();
    lim.connect(out).connect(meter).connect(ac.destination);
    input = lim;
    noise = ac.createBuffer(1, ac.sampleRate * 3, ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const ctx = ac;
    loaded = Promise.all(SAMPLES.map((name) =>
      fetch(appUrl(`barre/sons/${name}.ogg`))
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((b) => ctx.decodeAudioData(b))
        .then((b) => clips.set(name, b))
        .catch((e) => console.warn("son absent", name, e)),
    ));
  };
  let loaded: Promise<unknown> = Promise.resolve();
  const busOf = (bug: BugId) => {
    let b = buses.get(bug);
    if (!b) {
      b = ac!.createGain();
      b.gain.value = level(bug);
      b.connect(input);
      buses.set(bug, b);
    }
    return b;
  };
  const stop = () => {
    const old = buses;
    buses = new Map();
    last.clear();
    if (!ac) return;
    for (const b of old.values()) b.gain.setTargetAtTime(0, ac.currentTime, 0.02);
    setTimeout(() => old.forEach((b) => b.disconnect()), 100);
  };
  const cut = (bug: BugId) => {
    const b = buses.get(bug);
    if (!b || !ac) return;
    buses.delete(bug);
    b.gain.setTargetAtTime(0, ac.currentTime, 0.03);
    setTimeout(() => b.disconnect(), 200);
  };
  const check = () => heard() || stop();
  const levels = () => buses.forEach((b, bug) => (b.gain.value = level(bug)));

  if (mode === "source") {
    addEventListener("obsSourceActiveChanged", (e) => {
      active = (e as CustomEvent<{ active: boolean }>).detail?.active ?? null;
      check();
    });
    document.addEventListener("visibilitychange", check);
    open();
  }

  return {
    of: (bug) => (name, arg) => {
      try {
        if (!ac || !heard() || !level(bug)) return;
        if (ac.state !== "running") return void ac.resume().catch(() => {});
        // Un même son ne se superpose pas à lui-même.
        const key = `${bug}/${name}`;
        if (ac.currentTime - (last.get(key) ?? -1) < 0.05) return;
        last.set(key, ac.currentTime);
        const play: (t: Tools, a?: number) => unknown = SOUNDS[name];
        play(tools({ ac, bus: busOf(bug), g: GAIN[name] ?? 1, noise, clips }), arg);
      } catch (e) {
        console.warn("son", name, e);
      }
    },
    set(next) {
      s = next;
      levels();
    },
    reduced(on) {
      soft = on;
      levels();
    },
    stop,
    cut,
    async unlock() {
      open();
      if (!ac) return false;
      await Promise.race([ac.resume().catch(() => {}), new Promise((r) => setTimeout(r, 300))]);
      // Le premier son doit s'entendre : on laisse aux bruitages le temps d'arriver.
      await Promise.race([loaded, new Promise((r) => setTimeout(r, 2500))]);
      return ac.state === "running";
    },
    peak() {
      if (!ac) return 0;
      const d = new Float32Array(meter.fftSize);
      meter.getFloatTimeDomainData(d);
      return Math.max(...d.map(Math.abs));
    },
  };
}
