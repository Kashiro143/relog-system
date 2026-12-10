// Rythme de la musique : coups tirés des niveaux audio d'OBS (une trame toutes
// les 50 ms), tempo estimé à partir des écarts entre coups. Logique pure.
// Le tempo voyage comme { bpm, anchor } : anchor = instant d'un temps (ms).

export interface Tempo {
  bpm: number;
  /** Instant d'un temps (ms, même horloge que les entrées ; heure serveur une fois publié). */
  anchor: number;
}

export interface DetectOpts {
  /** 0..1 : plus c'est haut, plus les petits coups comptent. */
  sensitivity: number;
  /** Délai minimal entre deux coups (ms). */
  minGapMs: number;
}

export const DEFAULT_DETECT: DetectOpts = { sensitivity: 0.5, minGapMs: 250 };

const MIN_BPM = 70;
const MAX_BPM = 180;
/** Fenêtre d'écoute pour estimer le tempo. */
const WINDOW_MS = 8000;
/** Moyenne glissante du niveau (≈ 1 s). */
const AVG_MS = 1000;
/** Niveau sous lequel rien ne compte (silence, souffle). */
const FLOOR = 0.02;
const TAP_PRIORITY_MS = 30000;
const TAP_RESET_MS = 2000;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Niveau d'une entrée OBS : max sur les canaux de la crête avant le volume d'OBS. */
export function levelOf(inputLevelsMul: number[][]): number {
  if (!Array.isArray(inputLevelsMul)) return 0;
  let m = 0;
  for (const c of inputLevelsMul) {
    // 3e valeur : crête avant le volume et la coupure d'OBS. La source musique
    // peut ainsi rester coupée ou basse sur le stream sans gêner la détection.
    const v = Array.isArray(c) ? Number(c.length >= 3 ? c[2] : c[0]) : 0;
    if (Number.isFinite(v) && v > m) m = v;
  }
  return m;
}

/** BPM ramené dans 70–180 (×2 / ÷2). */
function fold(bpm: number): number {
  let b = bpm;
  while (b > 0 && b < MIN_BPM) b *= 2;
  while (b > MAX_BPM) b /= 2;
  return b;
}

/** Tempo des coups (temps croissants) ; null s'il n'y a pas assez de coups réguliers. */
function estimate(beats: number[]): Tempo | null {
  if (beats.length < 5) return null;
  const bpms: number[] = [];
  for (let i = 1; i < beats.length; i++) {
    const d = beats[i] - beats[i - 1];
    if (d > 0) bpms.push(fold(60000 / d));
  }
  // Tempo candidat : celui qui a le plus d'écarts à ± 4 BPM.
  let best = 0;
  let bestScore = 0;
  for (let c = MIN_BPM; c <= MAX_BPM; c++) {
    const score = bpms.filter((b) => Math.abs(b - c) <= 4).length;
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  if (bestScore < Math.max(4, bpms.length * 0.6)) return null;
  // Affinage : moyenne des périodes proches du candidat (les trames de 50 ms s'annulent).
  const near = bpms.filter((b) => Math.abs(b - best) <= 4);
  const period = near.reduce((s, b) => s + 60000 / b, 0) / near.length;
  return { bpm: 60000 / period, anchor: beats[beats.length - 1] };
}

export class TempoTracker {
  private opts: DetectOpts;
  private levels: { level: number; at: number }[] = [];
  private beats: number[] = [];
  private lastBeat = -Infinity;
  private detected: Tempo | null = null;
  private taps: number[] = [];
  private tapped: Tempo | null = null;
  private tapUntil = -Infinity;

  constructor(opts: DetectOpts = DEFAULT_DETECT) {
    this.opts = { ...opts };
  }

  setOpts(o: DetectOpts) {
    this.opts = { sensitivity: clamp(o.sensitivity, 0, 1), minGapMs: clamp(o.minGapMs, 150, 600) };
  }

  /** Une trame de niveau. beat : un coup vient d'être détecté. */
  push(level: number, at: number): { beat: boolean; tempo: Tempo | null } {
    const lv = Number.isFinite(level) ? Math.max(0, level) : 0;
    while (this.levels.length && this.levels[0].at < at - AVG_MS) this.levels.shift();
    const n = this.levels.length;
    const avg = n ? this.levels.reduce((s, x) => s + x.level, 0) / n : 0;
    const sd = n ? Math.sqrt(this.levels.reduce((s, x) => s + (x.level - avg) ** 2, 0) / n) : 0;
    this.levels.push({ level: lv, at });
    // Un coup dépasse la moyenne de k écarts-types (et d'au moins 8 %) : marche
    // aussi sur une musique mixée fort, où les coups ne dépassent le fond que de 20–50 %.
    const k = 0.8 + (1 - this.opts.sensitivity) * 1.6;
    // Il faut un peu d'écoute avant de juger (sinon la première trame est un « coup »).
    const beat = this.levels.length > 5 && lv > FLOOR && lv > avg + k * sd && lv > avg * 1.08 && at - this.lastBeat >= this.opts.minGapMs;
    if (beat) {
      this.lastBeat = at;
      this.beats.push(at);
    }
    while (this.beats.length && this.beats[0] < at - WINDOW_MS) this.beats.shift();
    if (beat) {
      const t = estimate(this.beats);
      if (t) this.detected = t;
    }
    return { beat, tempo: this.current(at) };
  }

  /** Bouton « taper le rythme » : 4 appuis ou plus donnent un tempo prioritaire 30 s. */
  tap(at: number): Tempo | null {
    if (this.taps.length && at - this.taps[this.taps.length - 1] > TAP_RESET_MS) this.taps = [];
    this.taps.push(at);
    if (this.taps.length > 8) this.taps.shift();
    if (this.taps.length < 4) return null;
    const span = at - this.taps[0];
    if (span <= 0) return null;
    this.tapped = { bpm: fold((60000 * (this.taps.length - 1)) / span), anchor: at };
    this.tapUntil = at + TAP_PRIORITY_MS;
    return this.tapped;
  }

  private current(at: number): Tempo | null {
    if (this.tapped && at < this.tapUntil) return this.tapped;
    return this.detected;
  }
}

/** Faut-il republier ? BPM changé de plus de 1 ou décalé de plus de 60 ms, au plus une fois par seconde. */
export function shouldPublish(prev: Tempo | null, next: Tempo, now: number, lastPublishAt: number): boolean {
  if (now - lastPublishAt < 1000) return false;
  if (!prev) return true;
  if (Math.abs(prev.bpm - next.bpm) > 1) return true;
  const period = 60000 / next.bpm;
  const d = (((next.anchor - prev.anchor) % period) + period) % period;
  return Math.min(d, period - d) > 60;
}

/** Recule l'anchor d'un nombre entier de temps : toujours au moins 50 ms dans le passé. */
export function safeAnchor(t: Tempo, serverNow: number): Tempo {
  const period = 60000 / t.bpm;
  const limit = serverNow - 50;
  if (t.anchor <= limit || !(period > 0)) return { ...t };
  const k = Math.ceil((t.anchor - limit) / period);
  return { bpm: t.bpm, anchor: t.anchor - k * period };
}

/** Horloge des mouvements en boucle : tempo publié s'il existe, sinon départ et BPM de la scène. */
export function grooveClock(sceneStart: number, sceneBpm: number, tempo: Tempo | null | undefined, now: number): { realMs: number; bpm: number } {
  if (tempo && tempo.bpm > 0 && Number.isFinite(tempo.anchor)) return { realMs: now - tempo.anchor, bpm: tempo.bpm };
  return { realMs: now - sceneStart, bpm: sceneBpm };
}
