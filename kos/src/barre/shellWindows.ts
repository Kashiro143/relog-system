import type { Fault } from "./faults.ts";

// K-OS Défense dans la coque Tauri : quelles fenêtres ouvrir ou fermer, et où.
// Logique pure, sans Tauri ni DOM (testée par shellWindows.test.ts).

export const SIZE = { popup: { w: 380, h: 168 }, captcha: { w: 440, h: 520 }, bouton: { w: 380, h: 200 }, delester: { w: 380, h: 200 }, recharger: { w: 380, h: 260 } };

/** Rectangle en pixels logiques. */
export interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Messages entre la page et les fenêtres de panne. */
export interface FaultState {
  f: Fault;
  /** Secondes avant la réparation automatique. */
  left: number;
  busy: boolean;
  error: string;
}

/** La place peut resservir : l'attaque fait partie du nom. */
export const labelOf = (f: Fault) => `fault-${f.id}-${f.attack}`.replace(/[^a-zA-Z0-9-]/g, "");

/** Tauri donne l'écran en pixels physiques et place les fenêtres en pixels logiques. */
export function logicalArea(m: { position: { x: number; y: number }; size: { width: number; height: number }; scaleFactor: number }): Area {
  const s = m.scaleFactor || 1;
  return { x: m.position.x / s, y: m.position.y / s, w: m.size.width / s, h: m.size.height / s };
}

/** `failed` : fenêtres qui n'ont pas pu s'ouvrir ; leur panne se répare dans la page. */
export function planWindows(open: ReadonlySet<string>, failed: ReadonlySet<string>, live: Fault[]) {
  const labels = new Set(live.map(labelOf));
  return {
    open: live.filter((f) => !open.has(labelOf(f)) && !failed.has(labelOf(f))),
    close: [...open].filter((l) => !labels.has(l)),
    inPage: live.filter((f) => failed.has(labelOf(f))),
  };
}

const TRIES = 24;

/** Part cachée de la plus petite des deux fenêtres. */
export function overlap(a: Area, b: Area): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? (w * h) / Math.min(a.w * a.h, b.w * b.h) : 0;
}

/** Place au hasard, entière dans l'écran, en gardant l'essai qui cache le moins les autres. */
export function placeWindow(kind: Fault["kind"], area: Area, taken: Area[], rng: () => number = Math.random): Area {
  const { w, h } = SIZE[kind];
  let best: Area | null = null;
  let bestHidden = Infinity;
  for (let i = 0; i < TRIES && bestHidden > 0; i++) {
    const at = { x: Math.round(area.x + rng() * Math.max(0, area.w - w)), y: Math.round(area.y + rng() * Math.max(0, area.h - h)), w, h };
    const hidden = Math.max(0, ...taken.map((t) => overlap(at, t)));
    if (hidden < bestHidden) [best, bestHidden] = [at, hidden];
  }
  return best!;
}
