// L'Intrusion : un acheteur lance les bugs avec des commandes pendant 90 s,
// Kashiro répare depuis K-OS Défense. Règles du jeu pures, sans Firebase ni DOM
// (testées par intrusion.test.ts). Le dock fait tourner le pilote ; la source et
// Défense calculent la même chose en lisant l'état.

import { attackOf, defensePresent, isLive, planFaults, type Fault } from "./faults.ts";
import { drawVariant, isFull, lasting } from "./variants.ts";

export const INTRUSION_MS = 90_000;
/** Temps laissé à Kashiro pour réparer après la dernière commande. */
export const GRACE_MS = 20_000;
export const RESULT_MS = 6_000;
/** Au-delà, sans résultat écrit, plus aucun dock ne pilote : l'intrusion est périmée. */
export const STALE_MS = 5_000;
export const HACK_GAP_MS = 3_000;
/** Écran bleu et mise à jour couvrent tout : sans cette pause, ils cacheraient le live pendant toute l'intrusion. */
export const HACK_FULL_GAP_MS = 20_000;
export const MAX_ATTACKS = 4;

export type HackBug = "fakead" | "popups" | "crash" | "projectile" | "ecranbleu" | "scan" | "captcha" | "maj";

export const HACKS: { cmd: string; bug: HackBug }[] = [
  { cmd: "!pub", bug: "fakead" },
  { cmd: "!popups", bug: "popups" },
  { cmd: "!plantage", bug: "crash" },
  { cmd: "!projectile", bug: "projectile" },
  { cmd: "!ecranbleu", bug: "ecranbleu" },
  { cmd: "!scan", bug: "scan" },
  { cmd: "!captcha", bug: "captcha" },
  { cmd: "!maj", bug: "maj" },
];

/** Durée à l'écran des attaques du stream. Les attaques PC durent jusqu'à leur réparation. */
export const EFFECT_MS: Record<Exclude<HackBug, "popups" | "captcha">, number> = { fakead: 7500, crash: 6500, projectile: 6000, ecranbleu: 10_500, scan: 9500, maj: 12_500 };

export interface Attack {
  /** Place a0 à a3 : la limite de 4 est tenue aussi par les règles Firebase. */
  id: string;
  bug: HackBug;
  seq: number;
  at: number;
}
export interface Intrusion {
  user: string;
  login: string;
  until: number;
  attacks: Attack[];
  /** Dernière commande refusée faute de place (0 = jamais). */
  fullAt: number;
  result?: "kashiro" | "pirate";
  endedAt?: number;
}
export interface World {
  intrusion?: Intrusion;
  faults: Fault[];
  defenseSeen: number;
}

const SLOTS = Array.from({ length: MAX_ATTACKS }, (_, i) => `a${i}`);

export function normalizeIntrusion(raw: unknown): Intrusion | undefined {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  if (typeof r.user !== "string" || typeof r.login !== "string" || typeof r.until !== "number") return undefined;
  const attacks = SLOTS.flatMap((id) => {
    const a = r.attacks?.[id];
    return a && HACKS.some((h) => h.bug === a.bug) && typeof a.seq === "number" && typeof a.at === "number" ? [{ id, bug: a.bug as HackBug, seq: a.seq, at: a.at }] : [];
  });
  const out: Intrusion = { user: r.user, login: r.login, until: r.until, attacks, fullAt: typeof r.fullAt === "number" ? r.fullAt : 0 };
  if ((r.result === "kashiro" || r.result === "pirate") && typeof r.endedAt === "number") {
    out.result = r.result;
    out.endedAt = r.endedAt;
  }
  return out;
}

/** Premier mot du message, sans casse ni accents. Le reste est libre (« !pub encore »). */
export function parseHack(text: string): HackBug | null {
  const word = text.trim().split(/\s+/)[0].normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return HACKS.find((h) => h.cmd === word)?.bug ?? null;
}

const isActive = (a: Attack, faults: Fault[], now: number) =>
  a.bug === "popups" || a.bug === "captcha" ? faults.some((f) => f.attack === attackOf(a.seq) && isLive(f, now)) : now - a.at < EFFECT_MS[a.bug];

export const activeAttacks = (w: World, now: number) => (w.intrusion?.attacks ?? []).filter((a) => isActive(a, w.faults, now));
export const flux = (w: World, now: number) => Math.max(0, 100 - 20 * activeAttacks(w, now).length);

export function phase(i: Intrusion | undefined, now: number): "none" | "open" | "repair" | "result" {
  if (!i) return "none";
  if (i.result) return now < i.endedAt! + RESULT_MS ? "result" : "none";
  if (now < i.until) return "open";
  return now <= i.until + GRACE_MS + STALE_MS ? "repair" : "none";
}

// ---------- Pilote ----------

/** Remplacé par l'heure du serveur à l'écriture. */
export const STAMP = { ".sv": "timestamp" };
/** Chemins relatifs à relog/barre/{membre}, écrits d'un seul coup. */
export type Patch = Record<string, unknown>;

export interface DriverDeps {
  world(): World;
  now(): number;
  nextSeq(): number;
  /** false : les commandes de l'acheteur n'arriveraient pas. */
  chatReady(): boolean;
  write(p: Patch): Promise<void>;
  rng?: () => number;
}

export class IntrusionDriver {
  private deps: DriverDeps;
  private writing = false;
  private seen = false;
  private lastHack = -Infinity;
  private lastFullScreen = -Infinity;
  private lastFull = -Infinity;
  constructor(deps: DriverDeps) {
    this.deps = deps;
  }

  private async write(p: Patch) {
    this.writing = true;
    try {
      await this.deps.write(p);
    } finally {
      this.writing = false;
    }
  }
  private event(kind: "bug" | "hack" | "info", text: string, user: string, seq = this.deps.nextSeq()) {
    return { seq, kind, text, user, at: STAMP };
  }

  async start(user: string, login: string): Promise<"started" | "absent" | "busy"> {
    if (this.writing) return "busy";
    const w = this.deps.world();
    const now = this.deps.now();
    const who = user.slice(0, 40);
    if (w.intrusion) {
      await this.write({ event: this.event("info", "occupee", who) });
      return "busy";
    }
    if (!defensePresent(w.defenseSeen, now) || !this.deps.chatReady()) {
      await this.write({ event: this.event("info", "injoignable", who) });
      return "absent";
    }
    await this.write({ event: this.event("bug", "intrusion", who), intrusion: { user: who, login: login.toLowerCase().slice(0, 40), until: now + INTRUSION_MS } });
    this.seen = true;
    return "started";
  }

  async command(login: string, text: string): Promise<"go" | "full" | "ignored"> {
    const bug = parseHack(text);
    const w = this.deps.world();
    const now = this.deps.now();
    const i = w.intrusion;
    if (!bug || !i || this.writing || phase(i, now) !== "open" || login.toLowerCase() !== i.login) return "ignored";
    if (now - this.lastHack < HACK_GAP_MS || (isFull(bug) && now - this.lastFullScreen < HACK_FULL_GAP_MS)) return "ignored";

    const active = activeAttacks(w, now);
    const free = SLOTS.filter((id) => !active.some((a) => a.id === id));
    const seq = this.deps.nextSeq();
    const pc = bug === "popups" || bug === "captcha";
    const faults = pc ? planFaults(bug, i.user, seq, w, now, this.deps.rng, true) : {};
    if (!free.length || (pc && !Object.keys(faults).length)) {
      if (now - this.lastFull >= HACK_GAP_MS) {
        this.lastFull = now;
        await this.write({ "intrusion/fullAt": STAMP });
      }
      return "full";
    }
    const rows = Object.entries(faults).map(([id, f]) => [`faults/${id}`, { ...f, at: STAMP }]);
    // Jamais la scène complète de l'écran bleu ici : elle cacherait le live trop longtemps.
    const variant = bug === "ecranbleu" ? 1 : drawVariant(bug, this.deps.rng);
    await this.write({ event: { ...this.event("hack", bug, i.user, seq), variant }, ...lasting(bug, variant, now), [`intrusion/attacks/${free[0]}`]: { bug, seq, at: STAMP }, ...Object.fromEntries(rows) });
    this.lastHack = now;
    if (isFull(bug)) this.lastFullScreen = now;
    return "go";
  }

  /** À appeler chaque seconde. "ended" : résultat écrit. "cleared" : plus d'intrusion. */
  async tick(): Promise<"none" | "ended" | "cleared"> {
    if (this.writing) return "none";
    const w = this.deps.world();
    const now = this.deps.now();
    const i = w.intrusion;
    if (!i) {
      const was = this.seen;
      this.seen = false;
      return was ? "cleared" : "none";
    }
    this.seen = true;
    const over = phase(i, now) === "none";
    if (over || (!i.result && !defensePresent(w.defenseSeen, now))) {
      const mine = new Set(i.attacks.map((a) => attackOf(a.seq)));
      const faults = w.faults.filter((f) => mine.has(f.attack)).map((f) => [`faults/${f.id}`, null]);
      await this.write({ intrusion: null, ...Object.fromEntries(faults) });
      this.seen = false;
      return "cleared";
    }
    if (i.result || now < i.until) return "none";
    const left = activeAttacks(w, now).length;
    if (left && now < i.until + GRACE_MS) return "none";
    await this.write({ "intrusion/result": left ? "pirate" : "kashiro", "intrusion/endedAt": STAMP });
    return "ended";
  }
}
