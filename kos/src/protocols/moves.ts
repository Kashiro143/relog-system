import { ease, normalizeTimeline, sample, type Ease, type Key, type Pose, type Timeline } from "./timeline.ts";

// Mouvements tout prêts des éléments vivants : calculés à partir du premier
// repos, ils marchent avec n'importe quelle image. Logique pure.

export type MoveId = "saute" | "tourne" | "tremble" | "grossit" | "salue" | "tombe" | "disparait" | "danse";

export const MOVES: Record<MoveId, string> = {
  saute: "Saute",
  tourne: "Tourne",
  tremble: "Tremble",
  grossit: "Grossit",
  salue: "Salue",
  tombe: "Tombe et se relève",
  disparait: "Disparaît et revient",
  danse: "Danse",
};
export const isMove = (v: unknown): v is MoveId => typeof v === "string" && Object.hasOwn(MOVES, v);
export const moveStateId = (m: MoveId) => `mv-${m}`;

/** Étape de l'ensemble : décalage (en largeurs), degrés, taille, opacité. */
interface Beat {
  t: number;
  dx: number;
  dy: number;
  r: number;
  s: number;
  o: number;
  ease: Ease;
}
const beat = (t: number, p: Partial<Beat> = {}): Beat => ({ t, dx: 0, dy: 0, r: 0, s: 1, o: 1, ease: "ease", ...p });

function beats(m: MoveId): Beat[] {
  switch (m) {
    case "saute":
      return [beat(0), beat(150, { s: 0.92, ease: "out" }), beat(450, { dy: -0.7, ease: "in" }), beat(750, { s: 0.94 }), beat(900)];
    case "tourne":
      return [beat(0), beat(1000, { r: 360 })];
    case "tremble":
      return Array.from({ length: 11 }, (_, i) => {
        const side = i === 0 || i === 10 ? 0 : i % 2 ? 1 : -1;
        return beat(i * 80, { dx: 0.06 * side, r: 4 * side, ease: "linear" });
      });
    case "grossit":
      return [beat(0, { ease: "back" }), beat(350, { s: 1.5 }), beat(800, { s: 1.5 }), beat(1200)];
    case "salue":
      return [beat(0), beat(300, { r: 22 }), beat(550, { r: 8 }), beat(800, { r: 22 }), beat(1050, { r: 8 }), beat(1400)];
    case "tombe":
      return [beat(0, { ease: "in" }), beat(450, { r: 90, dy: 0.25 }), beat(1500, { r: 90, dy: 0.25 }), beat(2200)];
    case "disparait":
      return [beat(0), beat(350, { s: 0.2, o: 0 }), beat(1400, { s: 0.2, o: 0, ease: "back" }), beat(2000)];
    case "danse":
      return Array.from({ length: 17 }, (_, i) => {
        if (i % 2) return beat(i * 250, { dy: -0.12 });
        const side = i === 0 || i === 16 ? 0 : i % 4 ? 1 : -1;
        return beat(i * 250, { dx: 0.18 * side, r: 9 * side });
      });
  }
}

/** Au-delà, un calque décalé couperait le cercle au lieu de le suivre. */
const MAX_TURN = 15;

/** Découpe les tours en petits pas (seulement quand plusieurs calques tournent ensemble). */
function cut(list: Beat[]): Beat[] {
  const out: Beat[] = [];
  list.forEach((b, i) => {
    const next = list[i + 1];
    const n = next ? Math.ceil(Math.abs(next.r - b.r) / MAX_TURN) : 1;
    if (n <= 1) return void out.push(b);
    // Pas réguliers en angle : le temps de chacun suit la courbe d'origine.
    const steps = 60;
    let last = 0;
    out.push({ ...b, ease: "linear" });
    for (let j = 1; j < steps; j++) {
      const k = ease(b.ease, j / steps);
      if (Math.abs((k - last) * (next.r - b.r)) < MAX_TURN * 0.6) continue;
      last = k;
      const mix = (x: number, y: number) => x + (y - x) * k;
      out.push({ t: Math.round(b.t + (next.t - b.t) * (j / steps)), dx: mix(b.dx, next.dx), dy: mix(b.dy, next.dy), r: mix(b.r, next.r), s: mix(b.s, next.s), o: mix(b.o, next.o), ease: "linear" });
    }
  });
  return out;
}

export function moveTimeline(idle: Timeline, m: MoveId): Timeline {
  // Ce qu'on voit au début du repos ; sinon, la première place de chaque calque.
  const seen = idle.layers.some((l) => sample(l, 0));
  const parts = idle.layers.flatMap((layer): { layer: typeof layer; home: Pose }[] => {
    const k = sample(layer, 0) ?? (seen ? null : layer.keys[0]);
    return k ? [{ layer, home: { x: k.x, y: k.y, scale: k.scale, rot: k.rot, opacity: k.opacity } }] : [];
  });
  const plan = parts.length > 1 ? cut(beats(m)) : beats(m);
  const length = plan[plan.length - 1].t;
  if (!parts.length) return normalizeTimeline({ length });

  const { layer: first, home: c } = parts[0];
  const unit = Math.max(80, Math.min(600, first.width * c.scale));
  const place = (home: Pose, b: Beat): Key => {
    const a = (b.r * Math.PI) / 180;
    const ox = (home.x - c.x) * b.s;
    const oy = (home.y - c.y) * b.s;
    const still = b.r % 360 === 0 && b.s === 1;
    return {
      t: b.t,
      x: (still ? home.x : c.x + ox * Math.cos(a) - oy * Math.sin(a)) + b.dx * unit,
      y: (still ? home.y : c.y + ox * Math.sin(a) + oy * Math.cos(a)) + b.dy * unit,
      scale: home.scale * b.s,
      rot: home.rot + b.r,
      opacity: home.opacity * b.o,
      ease: b.ease,
    };
  };
  const layers = parts.map(({ layer, home }) => {
    const { groove: _g, keys: _k, ...rest } = layer;
    return { ...rest, keys: plan.map((b) => place(home, b)) };
  });
  return normalizeTimeline({ length, layers, ...(idle.bpm ? { bpm: idle.bpm } : {}) });
}
