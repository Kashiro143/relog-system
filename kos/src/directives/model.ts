// Directives : le chat propose des défis et des règles, le membre accepte ou refuse.
// Modèle pur (sans Firebase), testé par model.test.ts.
//
// Données sous relog/directives/{membre}/ :
//   settings   récompenses Twitch liées, réglages (membre seul)
//   inbox/{id} propositions en attente (membre seul : rien ne passe à l'écran avant accord)
//   live       défi en cours ou dernier résultat (public, lu par l'overlay)
//   rules/{id} règles affichées (public)
//   stats      { n, won, lost } (public)
//   notice     dernier refus annoncé à l'écran (public)

export type Kind = "defi" | "regle";

export interface Settings {
  defiReward?: string;
  regleReward?: string;
  /** Les modos peuvent proposer avec !defi et !regle. */
  mods: boolean;
  /** Durée d'un défi quand l'auteur n'en donne pas (minutes, 0 = sans limite). */
  minutes: number;
}

export const DEFAULT_SETTINGS: Settings = { mods: true, minutes: 10 };

export interface Proposal {
  kind: Kind;
  text: string;
  by: string;
  /** Vient d'un modo (commande gratuite) et non des points de chaîne. */
  mod?: boolean;
  /** Durée demandée par l'auteur. */
  minutes?: number;
  /** Récompense Twitch de la demande (EventSub) : la proposition est rangée sous l'id de la demande, remboursable. */
  reward?: string;
  at: number;
}

export interface Live {
  id: string;
  n: number;
  text: string;
  by?: string;
  reward?: string;
  fail?: string;
  startedAt: number;
  endsAt?: number;
  /** Résultat quand le chrono arrive à zéro (« survivre 10 min » = réussi). */
  onZero: "won" | "lost";
  state: "live" | "won" | "lost";
  endedAt?: number;
}

export interface Rule {
  text: string;
  by?: string;
  at: number;
  endsAt?: number;
}

export interface Stats {
  n: number;
  won: number;
  lost: number;
}

export interface Notice {
  kind: Kind;
  text: string;
  by: string;
  at: number;
}

// Limites reprises (plus larges) par les règles Firebase.
export const LIMITS = { text: 140, by: 40, extra: 80, minutes: 600, rules: 6, inbox: 100 };
/** Durée d'affichage du résultat et de l'annonce d'un refus sur l'overlay. */
export const RESULT_MS = 12000;
export const NOTICE_MS = 8000;
/** L'annonce d'un nouveau défi reste en grand pendant ce temps. */
export const INTRO_MS = 8000;

/** Enlève les caractères invisibles et les espaces en trop. */
export function clean(t: string, max: number): string {
  return [...t.replace(/[\p{Cc}\p{Co}\s​⁠-⁯\u{e0000}-\u{e0fff}]+/gu, " ").trim()].slice(0, max).join("").trim();
}

/** « gagner sans sauter | 10 » : texte et durée en minutes. */
export function parseText(raw: string): { text: string; minutes?: number } {
  const m = raw.match(/^([\s\S]*)\|\s*(\d{1,4})\s*(?:m|min|minutes?)?\s*$/i);
  const text = clean(m ? m[1] : raw, LIMITS.text);
  const min = m ? Number(m[2]) : 0;
  return min > 0 ? { text, minutes: Math.min(LIMITS.minutes, min) } : { text };
}

interface Incoming {
  user: string;
  text: string;
  broadcaster: boolean;
  moderator: boolean;
  rewardId?: string;
}

/** Proposition contenue dans un message du chat, ou null. */
export function detectProposal(m: Incoming, s: Settings): Omit<Proposal, "at"> | null {
  let kind: Kind | null = null;
  let raw = "";
  let mod = false;
  if (m.rewardId) {
    if (m.rewardId === s.defiReward) kind = "defi";
    else if (m.rewardId === s.regleReward) kind = "regle";
    raw = m.text;
  } else if (m.broadcaster || (m.moderator && s.mods)) {
    const c = m.text.match(/^!(d[eé]fi|r[eè]gle)\s+([\s\S]+)$/i);
    if (c) {
      kind = /^d/i.test(c[1]) ? "defi" : "regle";
      raw = c[2];
      mod = true;
    }
  }
  if (!kind) return null;
  const { text, minutes } = parseText(raw);
  if (!text) return null;
  const p: Omit<Proposal, "at"> = { kind, text, by: clean(m.user, LIMITS.by) };
  if (mod) p.mod = true;
  if (minutes) p.minutes = minutes;
  return p;
}

/** Proposition venue d'une demande EventSub (récompense liée), ou null. */
export function proposalFromRedemption(r: { rewardId: string; user: string; input: string }, s: Settings): Omit<Proposal, "at"> | null {
  if (!r.rewardId) return null;
  const p = detectProposal({ user: r.user, text: r.input, broadcaster: false, moderator: false, rewardId: r.rewardId }, s);
  return p ? { ...p, reward: r.rewardId } : null;
}

/** 605000 : « 10:05 » ; au-delà d'une heure « 1:02:03 ». */
export function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(mm).padStart(2, "0")}:${ss}` : `${mm}:${ss}`;
}

/** Règles encore valables, de la plus ancienne à la plus récente. */
export function activeRules(rules: Record<string, Rule>, now: number): [string, Rule][] {
  return Object.entries(rules)
    .filter(([, r]) => !r.endsAt || r.endsAt > now)
    .sort((a, b) => a[1].at - b[1].at);
}
