// Surcharge et corruption : une épreuve que Kashiro joue depuis K-OS Défense. Un
// seul nœud, `epreuve` : chaque clic y est une transaction, donc c'est gagné ou
// perdu, jamais les deux. Logique pure (epreuve.test.ts). Heures du serveur.

import { attackOf, type Fault } from "./faults.ts";

export type EpreuveKind = "surcharge" | "corruption";
export interface Epreuve {
  kind: EpreuveKind;
  seq: number;
  user: string;
  login: string;
  at: number;
  /** Le bouton de Défense apparaît. */
  from: number;
  /** Trop tard. */
  until: number;
  /** Corruption : crans de recharge. */
  crans: number;
  /** Heure du dernier clic compté. */
  last: number;
  result?: "gagne" | "perdu";
  endedAt?: number;
}

export const CRANS = 6;
/** Au moins ce temps entre deux crans. */
export const CRAN_MS = 900;
/** La corruption résiste : il faut attendre. */
export const RESIST_MS = 1_600;
const RESISTS_AT = [2_000, 4_500];
/** Le bouton vient de passer au rouge : un clic déjà parti n'est pas puni. */
export const TOO_SOON_MS = 450;
/** Le dernier clic a le temps d'arriver avant que le dock décide. */
export const GRACE_MS = 1_500;
/** Résultat gardé à l'écran. */
export const SHOW_MS = 4_000;
/** Dock fermé : l'épreuve est oubliée, sans suite. */
export const STALE_MS = 10_000;
export const TIMES: Record<EpreuveKind, { from: number; until: number }> = { surcharge: { from: 3_500, until: 11_500 }, corruption: { from: 4_000, until: 19_000 } };

export const isEpreuveKind = (v: unknown): v is EpreuveKind => v === "surcharge" || v === "corruption";

export function normalizeEpreuve(raw: unknown): Epreuve | undefined {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  if (!isEpreuveKind(r.kind) || typeof r.user !== "string" || typeof r.login !== "string") return undefined;
  if (![r.seq, r.at, r.from, r.until, r.crans, r.last].every((v) => typeof v === "number" && Number.isFinite(v))) return undefined;
  const out: Epreuve = { kind: r.kind, seq: r.seq, user: r.user, login: r.login, at: r.at, from: r.from, until: r.until, crans: Math.max(0, Math.min(CRANS, r.crans)), last: r.last };
  if ((r.result === "gagne" || r.result === "perdu") && typeof r.endedAt === "number") {
    out.result = r.result;
    out.endedAt = r.endedAt;
  }
  return out;
}

export const newEpreuve = (kind: EpreuveKind, user: string, login: string, seq: number, now: number): Epreuve => ({
  kind, seq, user: user.slice(0, 40), login: login.toLowerCase().slice(0, 40), at: now, from: now + TIMES[kind].from, until: now + TIMES[kind].until, crans: 0, last: 0,
});

/** Depuis combien de temps elle résiste ; -1 : elle ne résiste pas. */
function resistedFor(e: Epreuve, now: number): number {
  if (e.kind !== "corruption") return -1;
  const start = RESISTS_AT.find((t) => now >= e.from + t && now < e.from + t + RESIST_MS);
  return start === undefined ? -1 : now - e.from - start;
}
export const resists = (e: Epreuve, now: number) => resistedFor(e, now) >= 0;

export type Phase = "none" | "arrive" | "joue" | "attend" | "resultat";
export function epreuvePhase(e: Epreuve | undefined, now: number): Phase {
  if (!e) return "none";
  if (e.result) return now < e.endedAt! + SHOW_MS ? "resultat" : "none";
  if (now < e.from) return "arrive";
  if (now < e.until) return "joue";
  return now < e.until + STALE_MS ? "attend" : "none";
}
export const epreuveBusy = (e: Epreuve | undefined, now: number) => epreuvePhase(e, now) !== "none";

/** Un clic dans Défense : corps de la transaction (undefined = il ne compte pas). */
export function push(cur: Epreuve | null, seq: number, now: number): Epreuve | undefined {
  if (!cur || cur.seq !== seq || epreuvePhase(cur, now) !== "joue") return undefined;
  const won = { ...cur, last: now, result: "gagne" as const, endedAt: now };
  if (cur.kind === "surcharge") return won;
  if (now - cur.last < CRAN_MS) return undefined;
  const red = resistedFor(cur, now);
  if (red >= 0) return red < TOO_SOON_MS ? undefined : { ...cur, last: now, crans: Math.max(0, cur.crans - 1) };
  return cur.crans + 1 >= CRANS ? { ...won, crans: CRANS } : { ...cur, last: now, crans: cur.crans + 1 };
}

/** Numéro de l'épreuve, depuis sa panne virtuelle. */
export const seqOf = (f: Pick<Fault, "attack">) => Number(f.attack.slice(1));
export const EPREUVE_ID = "epreuve";

/** Pour Défense, l'épreuve est une panne comme une autre : même fenêtre, même clic. Jamais écrite dans `faults`. */
export function epreuveFault(e: Epreuve | undefined, now: number): Fault | null {
  if (!e || epreuvePhase(e, now) !== "joue") return null;
  return { id: EPREUVE_ID, kind: e.kind === "surcharge" ? "delester" : "recharger", attack: attackOf(e.seq), user: e.user, at: e.at, n: e.crans, from: e.from, until: e.until, ...(resists(e, now) && { rouge: true as const }) };
}
