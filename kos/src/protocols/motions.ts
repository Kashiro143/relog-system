import { sample, type Ease, type Groove, type GrooveKind, type Key, type Layer, type Pose } from "./timeline.ts";

// Mouvements du studio Club. Logique pure, sans DOM.
// - Ponctuels (« + Mouvement ») : produisent des images clés normales.
// - En boucle (groove) : un décalage ajouté à la pose au moment du rendu,
//   calé sur le tempo (battements écoulés depuis le début de la scène).

export type MotionKind =
  | "enter-left"
  | "enter-right"
  | "enter-top"
  | "enter-bottom"
  | "enter-zoom"
  | "exit-left"
  | "exit-right"
  | "exit-top"
  | "exit-bottom"
  | "exit-zoom"
  | "jump"
  | "bounce"
  | "shake"
  | "spin"
  | "pulse";

export const MOTION_LABELS: Record<MotionKind, string> = {
  "enter-left": "Entrer par la gauche",
  "enter-right": "Entrer par la droite",
  "enter-top": "Entrer par le haut",
  "enter-bottom": "Entrer par le bas",
  "enter-zoom": "Entrer en grandissant",
  "exit-left": "Sortir par la gauche",
  "exit-right": "Sortir par la droite",
  "exit-top": "Sortir par le haut",
  "exit-bottom": "Sortir par le bas",
  "exit-zoom": "Sortir en rétrécissant",
  jump: "Sauter",
  bounce: "Rebondir",
  shake: "Trembler",
  spin: "Tourner",
  pulse: "Battre",
};

export interface MotionOpts {
  dur: number;
  amount: number;
  repeat: number;
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, Number.isFinite(v) ? v : min));
const pick = (p: Pose): Pose => ({ x: p.x, y: p.y, scale: p.scale, rot: p.rot, opacity: p.opacity });

/** Images clés d'un mouvement ponctuel qui commence à t, à partir de la pose base. */
export function motionKeys(kind: MotionKind, base: Pose, t: number, o: MotionOpts, size: { w: number; h: number }): Key[] {
  const dur = clamp(o.dur, 100, 10000);
  const rep = Math.round(clamp(o.repeat, 1, 20));
  const a = clamp(o.amount, 0, 2);
  const b = pick(base);
  const w = size.w * Math.abs(b.scale || 1);
  const h = size.h * Math.abs(b.scale || 1);
  const key = (dt: number, p: Partial<Pose>, ease: Ease): Key => ({ ...b, ...p, t: Math.round(t + dt), ease });

  const off: Partial<Pose> | null =
    kind.endsWith("-left")
      ? { x: -w / 2 - 40 }
      : kind.endsWith("-right")
        ? { x: 1920 + w / 2 + 40 }
        : kind.endsWith("-top")
          ? { y: -h / 2 - 40 }
          : kind.endsWith("-bottom")
            ? { y: 1080 + h / 2 + 40 }
            : kind.endsWith("-zoom")
              ? { scale: 0 }
              : null;
  if (off && kind.startsWith("enter-")) return [key(0, off, kind === "enter-zoom" ? "back" : "out"), key(dur, {}, "ease")];
  if (off && kind.startsWith("exit-")) return [key(0, {}, "in"), key(dur, off, "linear")];

  // Mouvements répétés : un cycle par répétition, qui revient à la pose.
  const keys: Key[] = [];
  const push = (k: Key) => {
    const last = keys[keys.length - 1];
    if (last && last.t === k.t) keys[keys.length - 1] = k;
    else keys.push(k);
  };
  for (let i = 0; i < rep; i++) {
    const s = i * dur;
    switch (kind) {
      case "jump":
        push(key(s, {}, "out"));
        push(key(s + dur / 2, { y: b.y - 120 * a }, "in"));
        push(key(s + dur, {}, "out"));
        break;
      case "bounce":
        push(key(s, {}, "out"));
        push(key(s + dur * 0.4, { y: b.y - 80 * a }, "in"));
        push(key(s + dur * 0.7, { scale: b.scale * (1 - 0.08 * a) }, "out"));
        push(key(s + dur * 0.85, { y: b.y - 20 * a }, "in"));
        push(key(s + dur, {}, "out"));
        break;
      case "shake":
        push(key(s, {}, "linear"));
        push(key(s + dur * 0.25, { x: b.x - 20 * a }, "linear"));
        push(key(s + dur * 0.75, { x: b.x + 20 * a }, "linear"));
        push(key(s + dur, {}, "linear"));
        break;
      case "spin":
        if (i === 0) push(key(0, {}, "linear"));
        push(key(s + dur, { rot: b.rot + 360 * (i + 1) }, i === rep - 1 ? "ease" : "linear"));
        break;
      case "pulse":
        push(key(s, {}, "out"));
        push(key(s + dur / 2, { scale: b.scale * (1 + 0.25 * a) }, "in"));
        push(key(s + dur, {}, "out"));
        break;
    }
  }
  return keys;
}

/** Ajoute des clés en remplaçant celles qui tombent dans leur intervalle. */
export function insertKeys(layer: Layer, keys: Key[]): void {
  if (!keys.length) return;
  const sorted = [...keys].sort((x, y) => x.t - y.t);
  const from = sorted[0].t;
  const to = sorted[sorted.length - 1].t;
  layer.keys = layer.keys.filter((k) => k.t < from || k.t > to).concat(sorted);
  layer.keys.sort((x, y) => x.t - y.t);
}

export const GROOVE_LABELS: Record<GrooveKind, string> = {
  jump: "Sauter",
  sway: "Balancer",
  pulse: "Battre",
  float: "Flotter",
};

/** Battements écoulés depuis le début de la scène. */
export function beatPhase(realMs: number, bpm: number, mult: number): number {
  return (Math.max(0, realMs) / 60000) * bpm * mult;
}

const frac = (v: number) => v - Math.floor(v);

/** Décalage du mouvement en boucle (à ajouter à la pose). member : décalage propre d'un cookie de foule. */
export function grooveOffset(g: Groove, beats: number, member?: { phase: number; amp: number }): { dx: number; dy: number; dscale: number; drot: number } {
  const amp = g.amount * (member?.amp ?? 1);
  const b = beats + (member?.phase ?? 0);
  const out = { dx: 0, dy: 0, dscale: 0, drot: 0 };
  switch (g.kind) {
    case "jump":
      // Au sol sur le battement, en haut au milieu.
      out.dy = -40 * amp * Math.sin(Math.PI * frac(b)) + 0;
      break;
    case "sway": {
      const s = Math.sin(Math.PI * b);
      out.dx = 20 * amp * s;
      out.drot = 8 * amp * s;
      break;
    }
    case "pulse":
      out.dscale = 0.12 * amp * (1 - frac(b)) ** 2;
      break;
    case "float":
      out.dy = 15 * amp * Math.sin((Math.PI * 2 * b) / 4);
      break;
  }
  return out;
}

/** Pose à afficher : images clés (temps t) + mouvement en boucle (temps réel). */
export function layerPose(l: Layer, t: number, realMs: number, bpm: number): Pose | null {
  const p = sample(l, t);
  if (!p || !l.groove) return p;
  const o = grooveOffset(l.groove, beatPhase(realMs, bpm, l.groove.mult));
  return { x: p.x + o.dx, y: p.y + o.dy, scale: p.scale * (1 + o.dscale), rot: p.rot + o.drot, opacity: p.opacity };
}
