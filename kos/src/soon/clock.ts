import type { SoonConfig } from "./model.ts";

// Horloge du Starting soon : compte à rebours, touche « Lancer », +2 min, et la
// mémoire du live gardée par l'écran OBS lui-même (il n'écrit pas dans Firebase).

export const PLUS_MS = 120_000;
/** Un lancement ou un compte à rebours plus vieux compte comme un live fini. */
export const STALE_MS = 6 * 3600_000;
/** Un compte à rebours déjà dépassé de plus que ça quand l'écran le découvre ne lance rien. */
export const LATE_MS = 60_000;

export interface LocalLive {
  liveId: string;
  /** Logins déjà « connectés » pendant ce live. */
  seen: string[];
  /** +2 min venus du Stream Deck. */
  plusMs: number;
  /** Appui sur « Lancer le live » (Stream Deck). */
  goAt: number | null;
  launchedAt: number | null;
  /** Le dernier `startAt` découvert par l'écran. */
  firstSeenStartAt: number | null;
  /** Ce `startAt` était déjà loin dans le passé quand l'écran l'a découvert. */
  late: boolean;
}

export const freshLocal = (liveId: string): LocalLive => ({ liveId, seen: [], plusMs: 0, goAt: null, launchedAt: null, firstSeenStartAt: null, late: false });

/**
 * Remet la mémoire à zéro au changement de live, et retient tout nouveau compte à rebours.
 * `reopened` : première lecture après l'ouverture de la page (OBS rouvert, source rechargée).
 */
export function syncLocal(local: LocalLive | null, cfg: SoonConfig, now: number, reopened = false): LocalLive {
  let l = local && local.liveId === cfg.liveId ? { ...local, seen: [...local.seen] } : freshLocal(cfg.liveId);
  if (l.launchedAt !== null && now - l.launchedAt > STALE_MS) l = freshLocal(cfg.liveId);
  if (cfg.startAt !== null && cfg.startAt !== l.firstSeenStartAt) {
    // Un nouveau compte à rebours remplace les +2 min et l'appui venus du Stream Deck.
    if (l.firstSeenStartAt !== null) {
      l.plusMs = 0;
      l.goAt = null;
    }
    l.firstSeenStartAt = cfg.startAt;
    l.late = now - cfg.startAt > LATE_MS;
  } else if (reopened && cfg.startAt !== null && l.launchedAt === null && l.goAt === null && now - (cfg.startAt + l.plusMs) > LATE_MS) {
    l.late = true;
  }
  return l;
}

export type ScreenPhase = "attente" | "lancement" | "fini";
/** L'écran fini repart en attente dès qu'un nouveau live commence. */
export function screenPhase(current: ScreenPhase, local: LocalLive): ScreenPhase {
  return current === "fini" && local.launchedAt === null ? "attente" : current;
}

/** Un live dont l'heure est passée est parti : le relancer en ouvre un nouveau. */
const liveFor = (cfg: SoonConfig, now: number, newLive: () => string) => (!cfg.liveId || (cfg.startAt !== null && cfg.startAt <= now) ? newLive() : cfg.liveId);

/** « Lancer maintenant » sur le site. */
export function goPatch(cfg: SoonConfig, now: number, newLive: () => string): { startAt: number; liveId: string } {
  return { startAt: now, liveId: liveFor(cfg, now, newLive) };
}
/** « +2 min » sur le site. */
export function plusPatch(cfg: SoonConfig, now: number, newLive: () => string): { startAt: number; liveId: string } {
  const liveId = liveFor(cfg, now, newLive);
  const base = liveId === cfg.liveId && cfg.startAt !== null ? cfg.startAt : now;
  return { startAt: base + PLUS_MS, liveId };
}

export type View = { mode: "compte"; leftMs: number } | { mode: "attente" } | { mode: "lancer" } | { mode: "fini" };

export function viewOf(cfg: SoonConfig, local: LocalLive, now: number): View {
  if (local.launchedAt !== null) return { mode: "fini" };
  if (local.goAt !== null) return { mode: "lancer" };
  if (cfg.startAt === null || local.late || now - cfg.startAt > STALE_MS) return { mode: "attente" };
  const leftMs = cfg.startAt + local.plusMs - now;
  return leftMs <= 0 ? { mode: "lancer" } : { mode: "compte", leftMs };
}

export function formatLeft(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/** Vrai si la personne est nouvelle pour ce live ; elle est alors retenue. */
export function markSeen(local: LocalLive, login: string): boolean {
  const k = login.toLowerCase();
  if (local.seen.includes(k)) return false;
  local.seen.push(k);
  return true;
}
