// Barre K-OS : la barre des tâches du stream (programme + notifications).
// Logique pure, sans Firebase ni DOM (testée par model.test.ts).

import type { ChatEvent, ChatMessage } from "../twitch/chat";

export type NotifKind = "sub" | "gift" | "bits" | "lurk" | "raid" | "bug";

export interface Notif {
  kind: NotifKind;
  /** Titre affiché à l'écran, façon message système (jamais un mot de Twitch). */
  title: string;
  who: string;
  /** Détail affiché après le pseudo. */
  text: string;
  color: string;
  /** true : la notification « s'ouvre » en pop-up sur l'écran. */
  popup: boolean;
  count?: number;
}

export interface ProgramItem {
  id: string;
  name: string;
}

export type BugId = "fakead" | "popups" | "crash";

export interface BarreEvent {
  seq: number;
  kind: "bug" | "test";
  /** bug : id du bug ; test : type de notification. */
  text: string;
  user?: string;
  at: number;
}

export interface BarreState {
  current: { name: string; from: "twitch" | "dock" };
  next: ProgramItem[];
  intensity: "normal" | "reduced";
  /** Récompense Twitch créée pour chaque bug. */
  rewards: Partial<Record<BugId, string>>;
  event?: BarreEvent;
}

export type Program = Pick<BarreState, "current" | "next">;

export const MAX_NEXT = 20;
export const MAX_NAME = 40;
export const MAX_QUEUE = 20;
export const EVENT_FRESH_MS = 15000;
export const BITS_COOLDOWN_MS = 30000;

export const NOTIF_COLORS: Record<NotifKind, string> = {
  sub: "#ff5fa2",
  gift: "#ff5fa2",
  bits: "#a46bff",
  lurk: "#9fd8ff",
  raid: "#ff9a3c",
  bug: "#ff4757",
};

/** Titres par défaut, façon système. Dans l'histoire, Kashiro est le virus et les viewers sont les programmes du système. */
export const NOTIF_LABELS: Record<NotifKind, string> = { sub: "INSTALLATION", gift: "PAQUET REÇU", bits: "TRANSFERT", lurk: "VEILLE", raid: "CONNEXION ENTRANTE", bug: "ERREUR CRITIQUE" };

/** Ce que le coin affiche quand un bug est acheté : une notification qui a l'air normale. */
const BUG_NOTIFS: Record<BugId, { title: string; exe: boolean; text: string }> = {
  fakead: { title: "OFFRE SPÉCIALE", exe: false, text: "vous a envoyé un cadeau" },
  popups: { title: "MISE À JOUR", exe: false, text: "installe 14 fichiers…" },
  crash: { title: "AVERTISSEMENT", exe: true, text: "ne répond pas" },
};

export const BUGS: { id: BugId; title: string; prompt: string; cost: number }[] = [
  { id: "fakead", title: "Fausse pub", prompt: "Le K-OS affiche une fausse pub impossible à fermer.", cost: 500 },
  { id: "popups", title: "Pluie de pop-ups", prompt: "Des fenêtres d'erreur s'ouvrent partout sur l'écran.", cost: 1000 },
  { id: "crash", title: "Barre qui plante", prompt: "La barre des tâches du K-OS plante et redémarre.", cost: 750 },
];

export const isBug = (v: unknown): v is BugId => BUGS.some((b) => b.id === v);

export const DEFAULT_BARRE: BarreState = { current: { name: "", from: "dock" }, next: [], intensity: "normal", rewards: {} };

export const cleanName = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, MAX_NAME);

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

export function sameName(a: string, b: string): boolean {
  return fold(a) === fold(b);
}

/** Lecture tolérante de relog/barre/{membre}. `next` est un objet { n00: {name}, … } trié par clé. */
export function normalizeBarre(raw: unknown): BarreState {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  const cur = r.current ?? {};
  const nextRaw = r.next && typeof r.next === "object" ? r.next : {};
  const entries: [string, any][] = Array.isArray(nextRaw) ? nextRaw.map((v, i) => [String(i), v]) : Object.entries(nextRaw).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const next = entries
    .filter(([, v]) => v && typeof v.name === "string" && cleanName(v.name))
    .slice(0, MAX_NEXT)
    .map(([id, v]) => ({ id: typeof v.id === "string" ? v.id : id, name: cleanName(v.name) }));
  const rewards: BarreState["rewards"] = {};
  for (const b of BUGS) if (typeof r.rewards?.[b.id] === "string") rewards[b.id] = r.rewards[b.id];
  const ev = r.event;
  const out: BarreState = {
    current: { name: typeof cur.name === "string" ? cleanName(cur.name) : "", from: cur.from === "twitch" ? "twitch" : "dock" },
    next,
    intensity: r.intensity === "reduced" ? "reduced" : "normal",
    rewards,
  };
  if (ev && typeof ev.seq === "number" && (ev.kind === "bug" || ev.kind === "test") && typeof ev.text === "string")
    out.event = { seq: ev.seq, kind: ev.kind, text: ev.text, user: typeof ev.user === "string" ? ev.user : undefined, at: Number(ev.at) || 0 };
  return out;
}

export type Command = { op: "add"; name: string } | { op: "skip" } | { op: "remove"; name: string };

export function parseCommand(text: string): Command | null {
  const m = /^!(ensuite|passer|retirer)\b\s*(.*)$/i.exec(text.trim());
  if (!m) return null;
  const op = m[1].toLowerCase();
  if (op === "passer") return { op: "skip" };
  const name = cleanName(m[2]);
  if (!name) return null;
  return op === "ensuite" ? { op: "add", name } : { op: "remove", name };
}

export function applyCommand(s: Program, c: Command, newId: () => string): Program {
  if (c.op === "add") {
    if (s.next.length >= MAX_NEXT || s.next.some((i) => sameName(i.name, c.name))) return s;
    return { current: s.current, next: [...s.next, { id: newId(), name: cleanName(c.name) }] };
  }
  if (c.op === "skip") {
    if (!s.next.length) return s;
    return { current: { name: s.next[0].name, from: "dock" }, next: s.next.slice(1) };
  }
  return { current: s.current, next: s.next.filter((i) => !sameName(i.name, c.name)) };
}

/**
 * La catégorie Twitch a été relue. On ne réagit qu'à un changement réel par
 * rapport au relevé précédent : un !passer ou une modif du dock tient jusqu'au
 * prochain changement de jeu. null = rien à écrire.
 */
export function categoryChange(s: Program, prevCategory: string | null, category: string): Program | null {
  const cat = cleanName(category);
  if (!cat) return null;
  if (prevCategory !== null && sameName(prevCategory, cat)) return null;
  // Premier relevé (dock qui démarre) : on ne connaît pas la catégorie d'avant, on ne touche
  // à rien sauf si la barre est vide. Sinon un !passer serait annulé à chaque rechargement.
  if (prevCategory === null && s.current.name) return null;
  const i = s.next.findIndex((x) => sameName(x.name, cat));
  if (i === 0) return { current: { name: s.next[0].name, from: "twitch" }, next: s.next.slice(1) };
  return { current: { name: cat, from: "twitch" }, next: s.next };
}

// ---------- Notifications ----------

const mk = (kind: NotifKind, who: string, text: string, popup: boolean, count?: number, title = NOTIF_LABELS[kind]): Notif => ({ kind, title, who, text, color: NOTIF_COLORS[kind], popup, ...(count !== undefined ? { count } : {}) });
const exe = (user: string) => `${user}.exe`;

export function notifFromEvent(e: ChatEvent): Notif {
  if (e.kind === "sub") return e.months > 1 ? mk("sub", exe(e.user), `version ${e.months}`, false, e.months, "MISE À JOUR") : mk("sub", exe(e.user), "installé", false, e.months);
  if (e.kind === "gift") return e.recipient ? mk("gift", e.user, `installe ${exe(e.recipient)}`, false, 1) : mk("gift", e.user, `installe ${e.count} copie${e.count > 1 ? "s" : ""}`, false, e.count);
  return mk("raid", e.user, `${e.viewers} utilisateur${e.viewers > 1 ? "s" : ""} connecté${e.viewers > 1 ? "s" : ""}`, true, e.viewers);
}

export function notifFromMessage(m: ChatMessage): Notif | null {
  if (!m.bits || m.bits <= 0) return null;
  return mk("bits", m.user, `envoie ${m.bits} Ko`, false, m.bits);
}

export const lurkNotif = (user: string) => mk("lurk", exe(user), "tourne en arrière-plan", true);

export function bugNotif(bug: BugId, user: string): Notif {
  const b = BUG_NOTIFS[bug];
  return mk("bug", b.exe ? exe(user) : user, b.text, true, undefined, b.title);
}

/** Notification de démonstration pour le bouton « Tester » du dock. */
export function testNotif(kind: string): Notif {
  switch (kind) {
    case "gift":
      return notifFromEvent({ kind: "gift", user: "Agent_Test", recipient: "", count: 5 });
    case "bits":
      return mk("bits", "Agent_Test", "envoie 500 Ko", false, 500);
    case "lurk":
      return lurkNotif("Agent_Test");
    case "raid":
      return notifFromEvent({ kind: "raid", user: "Agent_Test", viewers: 42 });
    default:
      return notifFromEvent({ kind: "sub", user: "Agent_Test", months: 3, tier: "1000", text: "" });
  }
}

export const TEST_KINDS: { id: string; label: string }[] = [
  { id: "sub", label: "Sub" },
  { id: "gift", label: "Sub offert" },
  { id: "bits", label: "Bits" },
  { id: "lurk", label: "!lurk" },
  { id: "raid", label: "Raid" },
];

export class NotifQueue {
  private items: Notif[] = [];
  push(n: Notif) {
    this.items.push(n);
    // File pleine : on jette d'abord la plus vieille notification « légère », jamais un raid ou un bug avant elles.
    while (this.items.length > MAX_QUEUE) {
      const i = this.items.findIndex((x) => x.kind !== "raid" && x.kind !== "bug");
      this.items.splice(i < 0 ? 0 : i, 1);
    }
  }
  shift(): Notif | undefined {
    return this.items.shift();
  }
  get size() {
    return this.items.length;
  }
}

/**
 * Twitch annonce une rafale de subs offerts une fois (« Bob offre 50 subs »), puis
 * envoie un événement par personne. On garde l'annonce et on avale les N suivants.
 */
export class GiftBombFilter {
  private pending = new Map<string, number>();
  keep(e: ChatEvent): boolean {
    if (e.kind !== "gift") return true;
    const who = e.user.toLowerCase();
    if (!e.recipient) {
      this.pending.set(who, (this.pending.get(who) ?? 0) + e.count);
      return true;
    }
    const left = this.pending.get(who) ?? 0;
    if (left <= 0) return true;
    if (left === 1) this.pending.delete(who);
    else this.pending.set(who, left - 1);
    return false;
  }
}

export class LurkTracker {
  private seen = new Set<string>();
  /** true la première fois qu'on voit ce viewer passer en veille. */
  first(login: string): boolean {
    if (this.seen.has(login)) return false;
    this.seen.add(login);
    return true;
  }
}

export class BitsLimiter {
  private last = new Map<string, number>();
  allow(login: string, now: number): boolean {
    const t = this.last.get(login);
    if (t !== undefined && now - t < BITS_COOLDOWN_MS) return false;
    this.last.set(login, now);
    return true;
  }
}

export const isFresh = (at: number, now: number) => now - at <= EVENT_FRESH_MS;
