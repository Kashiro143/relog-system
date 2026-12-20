// Pannes de la Barre K-OS : des fenêtres que Kashiro ferme (pop-ups) ou
// auxquelles Kashiro répond (captcha) depuis K-OS Défense. Logique pure, sans
// Firebase ni DOM (testée par faults.test.ts). Heures du serveur (serverNow).

import { POPUP_LINES, QUESTIONS } from "./bugContent.ts";

export const MAX_FAULTS = 20;
/** Une panne disparaît d'elle-même après ce délai : le live ne reste jamais cassé. */
export const FAULT_MS = 60_000;
export const BEAT_MS = 20_000;
export const DEFENSE_LOST_MS = 45_000;
export const POPUP_COUNT = 8;

export interface FaultData {
  kind: "popup" | "captcha";
  /** Attaque d'origine : avec la place, identifie la panne. */
  attack: string;
  user: string;
  at: number;
  /** Numéro du texte (pop-up) ou de la question (captcha). */
  n: number;
}
export interface Fault extends FaultData {
  /** Place f00 à f19 : la limite de 20 est tenue par les règles Firebase. */
  id: string;
}
export type NewFaults = Record<string, Omit<FaultData, "at">>;

const SLOTS = Array.from({ length: MAX_FAULTS }, (_, i) => `f${String(i).padStart(2, "0")}`);

export const attackOf = (seq: number) => `b${seq}`;
export const hasFaultsOf = (faults: Fault[], seq: number) => faults.some((f) => f.attack === attackOf(seq));
/** Même panne : la place seule ne suffit pas, elle peut avoir resservi. */
const same = (a: Fault, b: Fault) => a.id === b.id && a.attack === b.attack;

export function normalizeFaults(raw: unknown): Fault[] {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  return SLOTS.flatMap((id) => {
    const v = r[id];
    if (!v || (v.kind !== "popup" && v.kind !== "captcha") || typeof v.attack !== "string" || typeof v.user !== "string" || typeof v.at !== "number" || typeof v.n !== "number") return [];
    return [{ id, kind: v.kind, attack: v.attack, user: v.user, at: v.at, n: v.n }];
  });
}

export const isLive = (f: FaultData, now: number) => now - f.at < FAULT_MS;
/** Secondes avant la réparation automatique, pour l'affichage. */
export const secondsLeft = (f: FaultData, now: number) => Math.max(0, Math.min(FAULT_MS / 1000, Math.ceil((f.at + FAULT_MS - now) / 1000)));
export const defensePresent = (seen: number, now: number) => seen > 0 && now - seen <= DEFENSE_LOST_MS;

/** Pannes à écrire pour un bug. Vide : Défense absente, bug sans panne, ou plus de place. */
export function planFaults(bug: string, user: string, seq: number, s: { faults: Fault[]; defenseSeen: number }, now: number, rng: () => number = Math.random, popups = POPUP_COUNT): NewFaults {
  if ((bug !== "popups" && bug !== "captcha") || !defensePresent(s.defenseSeen, now)) return {};
  const taken = new Set(s.faults.filter((f) => isLive(f, now)).map((f) => f.id));
  const free = SLOTS.filter((id) => !taken.has(id)).slice(0, bug === "popups" ? popups : 1);
  const size = bug === "popups" ? POPUP_LINES.length : QUESTIONS.length;
  const start = Math.floor(rng() * size);
  const kind = bug === "popups" ? "popup" : "captcha";
  return Object.fromEntries(free.map((id, i) => [id, { kind, attack: attackOf(seq), user: user.slice(0, 40), n: (start + i) % size }]));
}

/** Ce qui change entre les pannes affichées et l'état reçu. */
export function diffFaults(prev: Fault[], next: Fault[], now: number) {
  const out = { added: [] as Fault[], changed: [] as Fault[], repaired: [] as Fault[], expired: [] as Fault[] };
  for (const p of prev) {
    const n = next.find((x) => same(x, p));
    if (!isLive(p, now)) out.expired.push(p);
    else if (!n) out.repaired.push(p);
    else if (n.n !== p.n) out.changed.push(n);
  }
  out.added = next.filter((n) => isLive(n, now) && !prev.some((p) => same(n, p)));
  return out;
}

export const questionOf = (n: number) => QUESTIONS[n % QUESTIONS.length];
export const popupLineOf = (n: number) => POPUP_LINES[n % POPUP_LINES.length];
export const isGood = (n: number, choice: number) => questionOf(n).good === choice;

export function nextQuestion(n: number, rng: () => number = Math.random): number {
  return (n + 1 + Math.floor(rng() * (QUESTIONS.length - 1))) % QUESTIONS.length;
}

// ---------- Corps des transactions (undefined = abandonner, null = supprimer) ----------

export function closeFault(cur: FaultData | null, f: Fault): null | undefined {
  return cur && cur.attack === f.attack ? null : undefined;
}

export function answerFault(cur: FaultData | null, f: Fault, choice: number, rng: () => number = Math.random): FaultData | null | undefined {
  // La question a déjà changé (double clic, deux fenêtres) : cette réponse ne compte pas.
  if (!cur || cur.attack !== f.attack || cur.n !== f.n) return undefined;
  return isGood(cur.n, choice) ? null : { ...cur, n: nextQuestion(cur.n, rng) };
}
