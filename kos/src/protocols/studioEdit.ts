import type { Layer, Timeline, TlAction } from "./timeline.ts";

// Aides du studio : dupliquer, graduations de la timeline, poignées. Logique pure, sans DOM.

const SHIFT_PX = 40;
const SHIFT_MS = 250;

/** « Cookie » → « Cookie 2 » ; « Cookie 2 » → « Cookie 3 » (premier nom libre). */
function copyName(name: string, taken: string[]): string {
  const m = name.match(/^(.*?)(?: (\d+))?$/)!;
  const base = m[1].slice(0, 36) || "Copie";
  let n = Number(m[2] ?? 1) + 1;
  while (taken.includes(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

/** Copie un élément et son animation, juste devant l'original. null : introuvable, ou caméra (une seule par scène). */
export function duplicateLayer(tl: Timeline, id: string, newId: string): Layer | null {
  const i = tl.layers.findIndex((l) => l.id === id);
  if (i < 0 || tl.layers[i].kind === "camera") return null;
  const copy = structuredClone(tl.layers[i]);
  copy.id = newId;
  copy.name = copyName(copy.name, tl.layers.map((l) => l.name));
  for (const k of copy.keys) {
    k.x += SHIFT_PX;
    k.y += SHIFT_PX;
  }
  // Deux éléments sur la même source OBS se battraient : à choisir pour la copie.
  if (copy.obs) copy.obs.source = "";
  tl.layers.splice(i + 1, 0, copy);
  return copy;
}

/** Copie une action un peu plus tard. */
export function duplicateAction(tl: Timeline, id: string, newId: string): TlAction | null {
  const a = tl.actions.find((x) => x.id === id);
  if (!a) return null;
  const copy = { ...structuredClone(a), id: newId, t: a.t + SHIFT_MS };
  tl.actions.push(copy);
  tl.actions.sort((x, y) => x.t - y.t);
  return copy;
}

const STEPS = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
const TICK_PX = 64;

/** Écart entre deux graduations (ms) pour qu'elles restent lisibles. */
export function tickStep(spanMs: number, widthPx: number): number {
  const min = (TICK_PX / Math.max(1, widthPx)) * spanMs;
  return STEPS.find((s) => s >= min) ?? STEPS[STEPS.length - 1];
}

export interface Pt {
  x: number;
  y: number;
}
export interface Box {
  /** Point d'ancrage (là où l'élément tourne). */
  x: number;
  y: number;
  w: number;
  h: number;
  rot: number;
  /** Place de l'ancrage dans la hauteur : 0.5 = centre, 0 = haut (faisceau). */
  anchorY: number;
}

const ROT_GAP = 26;
const EDGE = 8;

/** Places des poignées à l'écran ; une poignée qui sort est ramenée au bord. */
export function handlePoints(b: Box, screen: { w: number; h: number }): Record<"tl" | "tr" | "br" | "bl" | "rot", Pt> {
  const a = (b.rot * Math.PI) / 180;
  const top = -b.h * b.anchorY;
  const at = (dx: number, dy: number): Pt => ({
    x: Math.max(EDGE, Math.min(screen.w - EDGE, b.x + dx * Math.cos(a) - dy * Math.sin(a))),
    y: Math.max(EDGE, Math.min(screen.h - EDGE, b.y + dx * Math.sin(a) + dy * Math.cos(a))),
  });
  return { tl: at(-b.w / 2, top), tr: at(b.w / 2, top), br: at(b.w / 2, top + b.h), bl: at(-b.w / 2, top + b.h), rot: at(0, top - ROT_GAP) };
}

/** Nouvelle taille quand la souris passe de la distance d0 à d1 de l'ancrage. */
export function dragScale(start: number, d0: number, d1: number): number {
  return Math.max(0.05, Math.min(20, Math.round(((start * d1) / Math.max(1, d0)) * 100) / 100));
}

/** Écart entre deux angles (degrés), par le chemin le plus court : on peut faire plusieurs tours. */
export function angleDelta(from: number, to: number): number {
  return ((((to - from + 180) % 360) + 360) % 360) - 180;
}
