// Fins des bugs, tirées au sort par le dock, et effets qui durent (patch, barre
// de travers, restes de pop-ups). Écrits avec leurs heures : toutes les sources
// montrent la même chose, même rechargées. Logique pure (variants.test.ts).

import type { BugId } from "./model.ts";

/** Nombre de fins par bug. Écran bleu : 0 = scène complète, 1 à 4 = version courte. */
export const VARIANTS: Record<BugId, number> = { fakead: 10, popups: 1, crash: 2, projectile: 2, ecranbleu: 5, scan: 4, captcha: 1, intrusion: 1, maj: 5, surcharge: 1, corruption: 1 };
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
/** Surcharge ratée : les bugs comptent double. */
export const FUSE_MS = 30_000;
/** Corruption ratée : elle garde les bords. */
export const BORDS_MS = 30_000;
/** Surcharge réussie : le prochain bug de ce viewer est bloqué. */
export const SHIELD_MS = 4 * 3_600_000;
export const MAX_SHIELDS = 5;

export const isFull = (bug: BugId) => bug === "ecranbleu" || bug === "maj" || bug === "surcharge";

export const drawVariant = (bug: BugId, rng: () => number = Math.random) => Math.min(VARIANTS[bug] - 1, Math.floor(rng() * VARIANTS[bug]));

/** Heures du serveur, en millisecondes. */
export interface Span {
  from: number;
  until: number;
}
export interface Shield {
  /** Place b0 à b4. */
  id: string;
  user: string;
  login: string;
  until: number;
}
export interface Effets {
  /** Patch de la mise à jour forcée : change la barre. */
  patch?: Span & { n: number };
  /** Barre percutée par le projectile. */
  travers?: Span;
  /** Pop-ups oubliées, rangées dans la barre. */
  restes?: { n: number; user: string; until: number };
  /** Fusible grillé : les bugs comptent double. */
  fusible?: Span;
  /** La corruption tient les bords. */
  bords?: Span & { user: string };
  boucliers?: Shield[];
  /** Heure du dernier « Tout arrêter » (0 = jamais). */
  stop: number;
}

const SHIELD_SLOTS = Array.from({ length: MAX_SHIELDS }, (_, i) => `b${i}`);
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
  const f = obj(r.fusible);
  if (num(f.from) && num(f.until)) out.fusible = { from: f.from, until: f.until };
  const b = obj(r.bords);
  if (num(b.from) && num(b.until) && typeof b.user === "string") out.bords = { from: b.from, until: b.until, user: b.user };
  const boucliers = SHIELD_SLOTS.flatMap((id) => {
    const s = obj(obj(r.boucliers)[id]);
    return typeof s.user === "string" && typeof s.login === "string" && num(s.until) ? [{ id, user: s.user, login: s.login, until: s.until }] : [];
  });
  if (boucliers.length) out.boucliers = boucliers;
  return out;
}

/** Ce qu'un bug laisse derrière lui, à écrire en même temps que son événement. `double` : fusible grillé. */
export function lasting(bug: BugId, variant: number, now: number, double = false): Record<string, unknown> {
  const k = double ? 2 : 1;
  if (bug === "maj") return { "effets/patch": { n: variant, from: now + MAJ_MS, until: now + MAJ_MS + PATCH_MS * k } };
  if (bug === "projectile" && variant === 1) return { "effets/travers": { from: now + HIT_MS, until: now + HIT_MS + CROOKED_MS * k } };
  return {};
}

const onNow = (s: Span | undefined, now: number) => !!s && now >= s.from && now < s.until;
export const isDouble = (e: Effets, now: number) => onNow(e.fusible, now);
export const shieldOf = (e: Effets, login: string, now: number) => e.boucliers?.find((s) => s.login === login.toLowerCase() && now < s.until);
/** Bouclier à écrire : la place de ce viewer, sinon une libre, sinon la plus ancienne. */
export function addShield(e: Effets, user: string, login: string, now: number): Record<string, unknown> {
  const live = (e.boucliers ?? []).filter((s) => now < s.until);
  const who = login.toLowerCase().slice(0, 40);
  const id = live.find((s) => s.login === who)?.id ?? SHIELD_SLOTS.find((x) => !live.some((s) => s.id === x)) ?? live.reduce((a, b) => (b.until < a.until ? b : a)).id;
  return { [`effets/boucliers/${id}`]: { user: user.slice(0, 40), login: who, until: now + SHIELD_MS } };
}

/** Ce qui est visible maintenant. `next` : prochaine heure où quelque chose change. */
export function activeEffets(e: Effets, now: number): { patch: number | null; travers: boolean; restes: { n: number; user: string } | null; fusible: boolean; bords: { user: string } | null; next: number | null } {
  const on = (s?: Span) => onNow(s, now);
  const times = [e.patch?.from, e.patch?.until, e.travers?.from, e.travers?.until, e.restes?.until, e.fusible?.from, e.fusible?.until, e.bords?.from, e.bords?.until].filter((t): t is number => t !== undefined && t > now);
  return {
    patch: on(e.patch) ? e.patch!.n : null,
    travers: on(e.travers),
    restes: e.restes && now < e.restes.until ? { n: e.restes.n, user: e.restes.user } : null,
    fusible: on(e.fusible),
    bords: on(e.bords) ? { user: e.bords!.user } : null,
    next: times.length ? Math.min(...times) : null,
  };
}
