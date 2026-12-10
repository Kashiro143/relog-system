// Pluie d'emotes : les images tombent du haut au bas de l'écran. Logique pure
// (placement des gouttes) ; l'affichage est dans relog/rainDisplay.ts.

export interface RainFields {
  /** Emote : nom (dans une recette) ou identifiant Twitch (publié) ; vide = celle du déclencheur. */
  emote: string;
  count: number;
  durationMs: number;
  size: number;
}

export const RAIN_DEFAULTS: RainFields = { emote: "", count: 30, durationMs: 4000, size: 1 };

/** Pluie publiée dans relog/rain/{membre} (emote = identifiant Twitch). */
export interface RainState extends RainFields {
  seq: number;
  ts: number;
}

/** Taille d'une emote à size = 1 (px). */
export const DROP_PX = 112;

const num = (v: unknown, min: number, max: number, d: number) => {
  const n = typeof v === "number" && Number.isFinite(v) ? v : d;
  return Math.min(max, Math.max(min, n));
};

export function normalizeRain(raw: unknown): RainFields {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    emote: typeof r.emote === "string" ? r.emote.trim().slice(0, 64) : "",
    count: Math.round(num(r.count, 1, 150, RAIN_DEFAULTS.count)),
    durationMs: Math.round(num(r.durationMs, 1000, 15000, RAIN_DEFAULTS.durationMs)),
    size: num(r.size, 0.5, 3, RAIN_DEFAULTS.size),
  };
}

export interface Drop {
  x: number;
  delay: number;
  /** Durée de la chute (ms). */
  fall: number;
  rot: number;
  /** Rotation pendant la chute (degrés). */
  spin: number;
  scale: number;
}

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function rainDrops(seed: number, f: RainFields): Drop[] {
  const r = rng(seed);
  const dur = f.durationMs;
  const out: Drop[] = [];
  for (let i = 0; i < f.count; i++) {
    const fall = Math.min(dur, Math.max(800, dur * (0.35 + r() * 0.25)));
    out.push({
      x: r() * 1920,
      delay: r() * (dur - fall),
      fall,
      rot: (r() - 0.5) * 40,
      spin: (r() - 0.5) * 120,
      scale: 0.8 + r() * 0.4,
    });
  }
  return out;
}

/** Position d'une goutte à t ms du début ; null si elle n'est pas (ou plus) à l'écran. */
export function dropPose(d: Drop, t: number, size: number): { x: number; y: number; rot: number } | null {
  const k = (t - d.delay) / d.fall;
  if (k < 0 || k > 1) return null;
  const h = DROP_PX * size * d.scale;
  // Légère accélération au début, comme une vraie chute.
  const e = k * (0.6 + 0.4 * k);
  return { x: d.x, y: -h + e * (1080 + 2 * h), rot: d.rot + d.spin * k };
}
