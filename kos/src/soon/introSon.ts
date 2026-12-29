// Sons de l'intro « le courant », fabriqués en WebAudio : aucun fichier, aucun droit d'auteur.

export interface IntroSon {
  /** Le bourdonnement quand le courant monte. */
  hum(ms: number): void;
  /** Le bouton d'alimentation, et chaque module qui s'allume. */
  click(): void;
  /** Un module allumé. */
  ok(): void;
  /** L'impact sur le logo. */
  impact(): void;
  /** Hors d'OBS, le navigateur attend un geste avant le premier son. */
  unlock(): void;
}

export function createIntroSon(): IntroSon {
  let ac: AudioContext | null = null;
  const ctx = () => (ac ??= new AudioContext());
  function tone(f: number, d: number, type: OscillatorType, v: number, f2?: number) {
    const a = ctx();
    const o = a.createOscillator(), g = a.createGain(), n = a.currentTime;
    o.type = type;
    o.frequency.setValueAtTime(f, n);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, n + d);
    g.gain.setValueAtTime(v, n);
    g.gain.exponentialRampToValueAtTime(0.0001, n + d);
    o.connect(g).connect(a.destination);
    o.start(n);
    o.stop(n + d);
  }
  function noise(d: number, v: number) {
    const a = ctx();
    const b = a.createBuffer(1, Math.floor(a.sampleRate * d), a.sampleRate), c = b.getChannelData(0);
    for (let i = 0; i < c.length; i++) c[i] = (Math.random() * 2 - 1) * (Math.random() < 0.3 ? 1 : 0.2);
    const s = a.createBufferSource(), g = a.createGain();
    s.buffer = b;
    g.gain.value = v;
    s.connect(g).connect(a.destination);
    s.start();
  }
  return {
    hum: (ms) => {
      tone(40, ms / 1000, "triangle", 0.08, 220);
      tone(80, ms / 1000, "sawtooth", 0.04, 900);
    },
    click: () => {
      tone(120, 0.05, "square", 0.12);
      noise(0.04, 0.1);
    },
    ok: () => tone(880, 0.07, "square", 0.035),
    impact: () => {
      tone(60, 0.9, "sine", 0.25, 30);
      noise(0.25, 0.05);
    },
    unlock: () => void ctx().resume(),
  };
}
