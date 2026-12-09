// « Emote spammée » : la même emote Twitch envoyée par assez de personnes
// différentes en peu de temps. Logique pure, en mémoire seulement.

export interface SpamRule {
  /** Nom d'une emote précise ; vide = n'importe laquelle. */
  emote: string;
  /** Personnes différentes nécessaires. */
  people: number;
  /** Fenêtre (s). */
  seconds: number;
}

type Pos = { id: string; start: number; end: number };

const num = (v: unknown, min: number, max: number, d: number) => {
  const n = typeof v === "number" && Number.isFinite(v) ? Math.round(v) : d;
  return Math.min(max, Math.max(min, n));
};

export function normalizeSpamRule(raw: unknown): SpamRule {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    emote: typeof r.emote === "string" ? r.emote.trim().slice(0, 40) : "",
    people: num(r.people, 2, 50, 5),
    seconds: num(r.seconds, 3, 60, 10),
  };
}

/** Emotes d'un message (positions en caractères Unicode), sans doublon d'identifiant. */
export function emotesOf(text: string, emotes: Pos[] | undefined): { id: string; name: string }[] {
  if (!emotes?.length) return [];
  const chars = [...text];
  const out: { id: string; name: string }[] = [];
  for (const e of emotes) {
    if (out.some((o) => o.id === e.id)) continue;
    const name = chars.slice(e.start, e.end + 1).join("");
    if (name) out.push({ id: e.id, name });
  }
  return out;
}

/** On ne garde que la dernière minute (fenêtre maximale). */
const KEEP_MS = 60000;

export class EmoteSpamCounter {
  /** id → login → dernière fois vu. */
  private seen = new Map<string, Map<string, number>>();
  private names = new Map<string, string>();
  private ids = new Map<string, string>();

  see(login: string, text: string, emotes: Pos[] | undefined, at: number): void {
    for (const { id, name } of emotesOf(text, emotes)) {
      let who = this.seen.get(id);
      if (!who) this.seen.set(id, (who = new Map()));
      who.set(login, at);
      this.names.set(id, name);
      this.ids.set(name, id);
    }
    this.prune(at);
  }

  /** L'emote qui a atteint le seuil (la plus suivie s'il y en a plusieurs), ou null. */
  check(rule: SpamRule, at: number): { id: string; name: string } | null {
    const from = at - rule.seconds * 1000;
    let best: { id: string; name: string; n: number } | null = null;
    for (const [id, who] of this.seen) {
      const name = this.names.get(id) ?? "";
      if (rule.emote && name !== rule.emote) continue;
      let n = 0;
      for (const t of who.values()) if (t >= from && t <= at) n++;
      if (n >= rule.people && (!best || n > best.n)) best = { id, name, n };
    }
    return best ? { id: best.id, name: best.name } : null;
  }

  reset(id: string): void {
    this.seen.delete(id);
  }

  idOf(name: string): string | null {
    return this.ids.get(name) ?? null;
  }

  private prune(at: number) {
    for (const [id, who] of this.seen) {
      for (const [l, t] of who) if (t < at - KEEP_MS) who.delete(l);
      if (!who.size) this.seen.delete(id);
    }
  }
}
