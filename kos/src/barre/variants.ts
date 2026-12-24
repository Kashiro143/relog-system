// Fins des bugs, tirées au sort par le dock, et effets qui durent (patch, barre
// de travers, restes de pop-ups). Écrits avec leurs heures : toutes les sources
// montrent la même chose, même rechargées. Logique pure (variants.test.ts).

import type { BugId } from "./model.ts";

/** Nombre de fins par bug. Écran bleu : 0 = scène complète, 1 à 4 = version courte. */
export const VARIANTS: Record<BugId, number> = { fakead: 10, popups: 1, crash: 2, projectile: 2, ecranbleu: 5, scan: 4, captcha: 1, intrusion: 1, maj: 5 };
export const isBugId = (v: unknown): v is BugId => typeof v === "string" && Object.hasOwn(VARIANTS, v);

/** Pause entre deux bugs qui couvrent tout l'écran, hors intrusion. */
export const FULL_GAP_MS = 120_000;
/** Durée de l'animation de mise à jour, notification comprise : le patch commence ensuite. */
export const MAJ_MS = 12_500;
export const PATCH_MS = 60_000;
/** Du lancement du projectile au choc sur la barre. */
export const HIT_MS = 4_500;
export const CROOKED_MS = 30_000;
export const RESTES_MS = 30_000;

export const isFull = (bug: BugId) => bug === "ecranbleu" || bug === "maj";

export const drawVariant = (bug: BugId, rng: () => number = Math.random) => Math.min(VARIANTS[bug] - 1, Math.floor(rng() * VARIANTS[bug]));

/** Heures du serveur, en millisecondes. */
export interface Span {
  from: number;
  until: number;
}
export interface Effets {
  /** Patch de la mise à jour forcée : change la barre. */
  patch?: Span & { n: number };
  /** Barre percutée par le projectile. */
  travers?: Span;
  /** Pop-ups oubliées, accrochées au-dessus de la barre. */
  restes?: { n: number; user: string; until: number };
  /** Heure du dernier « Tout arrêter » (0 = jamais). */
  stop: number;
}

const obj = (v: unknown) => (v && typeof v === "object" ? v : {}) as Record<string, any>;
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export function normalizeEffets(raw: unknown): Effets {
  const r = obj(raw);
  const out: Effets = { stop: num(r.stop) ? r.stop : 0 };
  const p = obj(r.patch);
  if (Number.isInteger(p.n) && p.n >= 0 && p.n < VARIANTS.maj && num(p.from) && num(p.until)) out.patch = { n: p.n, from: p.from, until: p.until };
  const t = obj(r.travers);
  if (num(t.from) && num(t.until)) out.travers = { from: t.from, until: t.until };
  const c = obj(r.restes);
  if (Number.isInteger(c.n) && c.n > 0 && typeof c.user === "string" && num(c.until)) out.restes = { n: Math.min(10, c.n), user: c.user, until: c.until };
  return out;
}

/** Ce qu'un bug laisse derrière lui, à écrire en même temps que son événement. */
export function lasting(bug: BugId, variant: number, now: number): Record<string, unknown> {
  if (bug === "maj") return { "effets/patch": { n: variant, from: now + MAJ_MS, until: now + MAJ_MS + PATCH_MS } };
  if (bug === "projectile" && variant === 1) return { "effets/travers": { from: now + HIT_MS, until: now + HIT_MS + CROOKED_MS } };
  return {};
}

/** Ce qui est visible maintenant. `next` : prochaine heure où quelque chose change. */
export function activeEffets(e: Effets, now: number): { patch: number | null; travers: boolean; restes: { n: number; user: string } | null; next: number | null } {
  const on = (s?: Span) => !!s && now >= s.from && now < s.until;
  const times = [e.patch?.from, e.patch?.until, e.travers?.from, e.travers?.until, e.restes?.until].filter((t): t is number => t !== undefined && t > now);
  return {
    patch: on(e.patch) ? e.patch!.n : null,
    travers: on(e.travers),
    restes: e.restes && now < e.restes.until ? { n: e.restes.n, user: e.restes.user } : null,
    next: times.length ? Math.min(...times) : null,
  };
}
