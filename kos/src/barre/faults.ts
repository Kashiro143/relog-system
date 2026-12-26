// Pannes de la Barre K-OS : des fenêtres que Kashiro ferme (pop-ups) ou
// auxquelles Kashiro répond (captcha) depuis K-OS Défense. Logique pure, sans
// Firebase ni DOM (testée par faults.test.ts). Heures du serveur (serverNow).

import { POPUP_LINES, QUESTIONS, type Question } from "./bugContent.ts";
import { isCid, type PetitSigne } from "../atelier/model.ts";
import { cleanPetit, petitFilled } from "../atelier/petit.ts";
import { CROOKED_MS, HIT_MS, MAJ_MS } from "./variants.ts";

export const MAX_FAULTS = 20;
/** Panne d'intrusion : elle disparaît d'elle-même après ce délai, le live ne reste jamais cassé. */
export const FAULT_MS = 60_000;
export const BEAT_MS = 20_000;
export const DEFENSE_LOST_MS = 45_000;
export const POPUP_COUNT = 5;
/** Une fenêtre oubliée en ouvre une autre, toutes les 5 s, jusqu'à 10. */
export const POPUP_MAX = 10;
export const POPUP_EVERY_MS = 5_000;
/** Temps pour réparer hors intrusion, après la notification. */
export const TIMED_MS = 15_000;
export const LEAD_MS = 1_100;
/** Pop-ups d'une commande d'intrusion. */
export const HACK_POPUPS = 4;
/** Numéros de captcha possibles : grille ou question, même dessin partout. */
const CAPTCHAS = 100;

export interface FaultData {
  /** delester, recharger : une épreuve (epreuve.ts), jamais écrite dans `faults`.
   *  bouton : le gros bouton qui répare un bug déjà en cours (BUTTONS). */
  kind: "popup" | "captcha" | "bouton" | "delester" | "recharger";
  /** Attaque d'origine : avec la place, identifie la panne. */
  attack: string;
  user: string;
  at: number;
  /** Numéro du texte (pop-up), du captcha ou du bouton. */
  n: number;
  /** Le bouton n'apparaît qu'à cette heure, quand il y a quelque chose à réparer. */
  from?: number;
  /** Fin du temps pour réparer. Absent : panne d'intrusion, 60 s. */
  until?: number;
  /** Captcha raté : une seule chance. */
  ko?: true;
  /** Création de viewer montrée par cette panne, et sa copie : le stream et Défense lisent la même. */
  c?: string;
  petit?: PetitSigne;
  /** La corruption résiste : cliquer coûte un cran. */
  rouge?: true;
}
export interface Fault extends FaultData {
  /** Place f00 à f19 : la limite de 20 est tenue par les règles Firebase. */
  id: string;
}
export type NewFaults = Record<string, Omit<FaultData, "at">>;

const SLOTS = Array.from({ length: MAX_FAULTS }, (_, i) => `f${String(i).padStart(2, "0")}`);

export const attackOf = (seq: number) => `b${seq}`;
/** Le bug vit par ses pannes. Un bouton n'en est pas une : l'effet du stream part quand même. */
export const hasFaultsOf = (faults: Fault[], seq: number) => faults.some((f) => f.kind !== "bouton" && f.attack === attackOf(seq));
/** Un gros bouton de K-OS Défense par bug, en millisecondes depuis le lancement. */
export const BUTTONS: { bug: string; label: string; done: string; from: number; until: number }[] = [
  { bug: "fakead", label: "Passer l'annonce", done: "Annonce passée", from: 5_000, until: 20_000 },
  { bug: "ecranbleu", label: "Rallumer le K-OS", done: "K-OS rallumé", from: 5_500, until: 20_000 },
  { bug: "crash", label: "Relancer la barre", done: "Barre relancée", from: 3_500, until: 20_000 },
  { bug: "projectile", label: "Redresser la barre", done: "Barre redressée", from: 5_500, until: HIT_MS + CROOKED_MS },
  // Celui-ci ne sert à rien, exprès.
  { bug: "maj", label: "Annuler", done: "", from: LEAD_MS, until: MAJ_MS },
];
export const PROJECTILE_BUTTON = 3;
export const CANCEL_BUTTON = 4;
/** Fusible grillé : l'écran bleu couvre déjà tout, il ne dure qu'un peu plus. */
export const DOUBLE_BLUE_MS = 3_000;
/** L'écran bleu complet met plus de temps à s'éteindre. */
const FULL_BLUE_FROM = 9_500;

/** Copie lisible, ou rien : la panne montre alors un texte de la maison. */
function petitIn(v: Record<string, any>): Pick<FaultData, "c" | "petit"> {
  const p = cleanPetit(v.petit);
  return p && p.type === v.kind && petitFilled(p) && isCid(v.c) && typeof v.petit.by === "string" ? { c: v.c, petit: { ...p, by: v.petit.by } } : {};
}

/** Même panne : la place seule ne suffit pas, elle peut avoir resservi. */
const same = (a: Fault, b: Fault) => a.id === b.id && a.attack === b.attack;

export function normalizeFaults(raw: unknown): Fault[] {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  return SLOTS.flatMap((id) => {
    const v = r[id];
    if (!v || (v.kind !== "popup" && v.kind !== "captcha" && v.kind !== "bouton") || typeof v.attack !== "string" || typeof v.user !== "string" || typeof v.at !== "number" || typeof v.n !== "number") return [];
    return [{ id, kind: v.kind, attack: v.attack, user: v.user, at: v.at, n: v.n, ...(typeof v.from === "number" && { from: v.from }), ...(typeof v.until === "number" && { until: v.until }), ...(v.ko === true && { ko: true as const }), ...petitIn(v) }];
  });
}

export const endOf = (f: FaultData) => f.until ?? f.at + FAULT_MS;
export const isLive = (f: FaultData, now: number) => !f.ko && now < endOf(f);
/** En cours, et déjà montrée dans Défense. */
export const isVisible = (f: FaultData, now: number) => isLive(f, now) && now >= (f.from ?? 0);
/** Secondes restantes pour réparer, pour l'affichage. */
export const secondsLeft = (f: FaultData, now: number) => Math.max(0, Math.min(spanOf(f) / 1000, Math.ceil((endOf(f) - now) / 1000)));
/** Temps total donné pour réparer. */
export const spanOf = (f: FaultData) => (!f.until ? FAULT_MS : f.from ? f.until - f.from : TIMED_MS);
export const defensePresent = (seen: number, now: number) => seen > 0 && now - seen <= DEFENSE_LOST_MS;

/** Pannes à écrire pour un bug. Vide : Défense absente, bug sans panne, ou plus de place. `hack` : commande d'une intrusion. `double` : fusible grillé. `made` : création de viewer, montrée par une panne, ou une par message. */
export function planFaults(bug: string, user: string, seq: number, s: { faults: Fault[]; defenseSeen: number }, now: number, rng: () => number = Math.random, hack = false, variant = 0, double = false, made?: { cid: string; petit: PetitSigne }): NewFaults {
  if (!defensePresent(s.defenseSeen, now)) return {};
  const taken = new Set(s.faults.filter((f) => isLive(f, now)).map((f) => f.id));
  const button = BUTTONS.findIndex((b) => b.bug === bug);
  if (button >= 0) {
    const id = SLOTS.find((x) => !taken.has(x));
    // La vitre fêlée laisse la barre droite : rien à redresser.
    if (hack || !id || (button === PROJECTILE_BUTTON && variant !== 1)) return {};
    const { from, until } = BUTTONS[button];
    const more = !double ? 0 : button === PROJECTILE_BUTTON ? CROOKED_MS : bug === "ecranbleu" ? DOUBLE_BLUE_MS : button === CANCEL_BUTTON ? 0 : from;
    const later = button === PROJECTILE_BUTTON ? 0 : more;
    return { [id]: { kind: "bouton", attack: attackOf(seq), user: user.slice(0, 40), n: button, from: now + (bug === "ecranbleu" && variant === 0 ? FULL_BLUE_FROM : from) + later, until: now + until + more } };
  }
  if (bug !== "popups" && bug !== "captcha") return {};
  const free = SLOTS.filter((id) => !taken.has(id)).slice(0, hack ? (bug === "popups" ? HACK_POPUPS : 1) : (bug === "popups" ? POPUP_COUNT : 1) * (double ? 2 : 1));
  const size = bug === "popups" ? POPUP_LINES.length : CAPTCHAS;
  const start = Math.floor(rng() * size);
  const kind = bug === "popups" ? "popup" : "captcha";
  const texts = hack || made?.petit.type !== kind ? [] : [made.petit.text, ...(made.petit.more ?? [])];
  // La première pop-up dit qui attaque : les messages du viewer prennent les suivantes.
  const skip = kind === "popup" ? Math.min(1, Math.max(0, free.length - texts.length)) : 0;
  const mine = (i: number): Pick<FaultData, "c" | "petit"> => (texts[i - skip] === undefined ? {} : { c: made!.cid, petit: kind === "captcha" ? made!.petit : { type: kind, text: texts[i - skip], by: made!.petit.by } });
  return Object.fromEntries(free.map((id, i) => [id, { kind, attack: attackOf(seq), user: user.slice(0, 40), n: (start + i) % size, ...(!hack && { until: now + LEAD_MS + TIMED_MS }), ...mine(i) }]));
}

/** Le pilote passe chaque seconde : un retrait juste avant la fin est son ménage, pas une réparation. */
const LATE_MS = 700;

/** Ce qui change entre les pannes affichées et l'état reçu. */
export function diffFaults(prev: Fault[], next: Fault[], now: number) {
  const out = { added: [] as Fault[], changed: [] as Fault[], repaired: [] as Fault[], expired: [] as Fault[], failed: [] as Fault[] };
  for (const p of prev) {
    const n = next.find((x) => same(x, p));
    if (!isLive(p, now)) out.expired.push(p);
    else if (!n) (now >= endOf(p) - LATE_MS ? out.expired : out.repaired).push(p);
    else if (n.ko) out.failed.push(n);
    else if (n.n !== p.n) out.changed.push(n);
  }
  out.added = next.filter((n) => isLive(n, now) && !prev.some((p) => same(n, p)));
  return out;
}

/** Où en est le bouton d'une attaque, vu du stream : l'effet attend le clic ou l'heure. */
export function createButtons() {
  const seen = new Map<string, { until: number; gone: boolean }>();
  return {
    sync(faults: Fault[]) {
      const live = faults.filter((f) => f.kind === "bouton");
      for (const [attack, b] of seen) b.gone = !live.some((f) => f.attack === attack);
      for (const f of live) seen.set(f.attack, { until: endOf(f), gone: false });
      // Quelques attaques suffisent : un effet ne regarde que la sienne.
      for (const attack of seen.keys()) if (seen.size > MAX_FAULTS) seen.delete(attack);
    },
    of(attack: string, now: number): "none" | "wait" | "clic" | "fin" {
      const b = seen.get(attack);
      if (!b) return "none";
      if (now >= b.until || (b.gone && now >= b.until - LATE_MS)) return "fin";
      return b.gone ? "clic" : "wait";
    },
  };
}

export const popupLineOf = (n: number) => POPUP_LINES[n % POPUP_LINES.length];

// ---------- Captcha ----------

export type Tile = "vrai" | "retourne" | "rouge" | "pointille" | "penche" | "fleches" | "pub";
const TILES: Tile[] = ["vrai", "vrai", "vrai", "retourne", "rouge", "pointille", "penche", "fleches", "pub"];

/** Les 9 cases d'une grille : le même numéro donne le même dessin en stream et dans Défense. */
export function tilesOf(n: number): Tile[] {
  const t = [...TILES];
  let seed = (n + 1) * 16_807;
  for (let i = t.length - 1; i > 0; i--) {
    seed = (seed * 48_271) % 2_147_483_647;
    const j = seed % (i + 1);
    [t[i], t[j]] = [t[j], t[i]];
  }
  return t;
}

/** Trois fois sur quatre les vrais power, une fois sur quatre une question bête. */
export function captchaOf(n: number): { kind: "power"; tiles: Tile[] } | { kind: "question"; q: Question } {
  return n % 4 === 3 ? { kind: "question", q: QUESTIONS[Math.floor(n / 4) % QUESTIONS.length] } : { kind: "power", tiles: tilesOf(n) };
}

/** Ce que cette panne demande. `raw` : écrit par un viewer, à afficher tel quel. */
export function questionOf(f: Pick<FaultData, "n" | "petit">): ReturnType<typeof captchaOf> & { raw?: true } {
  const p = f.petit;
  return p?.choices && p.good !== undefined ? { kind: "question", q: { q: p.text, choices: p.choices, good: p.good }, raw: true } : captchaOf(f.n);
}

export function isGood(f: Pick<FaultData, "n" | "petit">, picks: number[]): boolean {
  const c = questionOf(f);
  if (c.kind === "question") return picks.length === 1 && picks[0] === c.q.good;
  return picks.length === 3 && new Set(picks).size === 3 && picks.every((i) => c.tiles[i] === "vrai");
}

export const nextCaptcha = (n: number, rng: () => number = Math.random) => (n + 1 + Math.floor(rng() * (CAPTCHAS - 1))) % CAPTCHAS;

// ---------- Corps des transactions (undefined = abandonner, null = supprimer) ----------

export function closeFault(cur: FaultData | null, f: Fault): null | undefined {
  return cur && cur.attack === f.attack ? null : undefined;
}

export function answerFault(cur: FaultData | null, f: Fault, picks: number[], rng: () => number = Math.random): FaultData | null | undefined {
  // Le captcha a déjà changé ou est perdu (double clic, deux fenêtres) : cette réponse ne compte pas.
  if (!cur || cur.ko || cur.attack !== f.attack || cur.n !== f.n) return undefined;
  if (isGood(cur, picks)) return null;
  return cur.until ? { ...cur, ko: true } : { ...cur, n: nextCaptcha(cur.n, rng) };
}
