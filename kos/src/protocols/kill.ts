// Tir (timeout par récompense) : logique pure, sans DOM ni Firebase.
import { fillText, type TextVars } from "./recipe.ts";
import type { TlAction } from "./timeline.ts";
import type { ChatMessage } from "../twitch/chat.ts";
import type { Redemption } from "../twitch/eventsubModel.ts";

export interface Shot { target: string; cry: string }

export const CRY_MAX = 80;
const EDGE = /^[^\p{L}\p{N}_]+|[^\p{L}\p{N}_]+$/gu;
const LINK = /(?:https?:\/\/|www\.)\S*/giu;

/** « @Cible le cri » → cible en minuscules sans @, cri sans liens (80 max). */
export function parseShot(message: string): Shot {
  const s = String(message ?? "").trim();
  const sp = s.search(/\s/u);
  const head = sp < 0 ? s : s.slice(0, sp);
  const rest = sp < 0 ? "" : s.slice(sp + 1);
  const target = head.replace(EDGE, "").toLowerCase();
  const cry = rest.replace(LINK, "").replace(/\s+/gu, " ").trim().slice(0, CRY_MAX).trim();
  return { target, cry };
}

/** Message brut du chat → tir. Les liens sont retirés AVANT le filtre de mots (qui écrirait « lien »). */
export function shotFromChat(raw: string, clean: (s: string) => string): Shot {
  const s = parseShot(raw);
  return { target: s.target, cry: clean(s.cry).slice(0, CRY_MAX).trim() };
}

export interface Seen { login: string; userId: string; user: string; broadcaster: boolean; moderator: boolean; vip: boolean; at: number }
type Note = Omit<Seen, "at">;

/** Qui a parlé récemment, retrouvable par login ou nom d'affichage. */
export class RecentChat {
  private byLogin = new Map<string, Seen>();
  private byName = new Map<string, string>();
  private max: number;
  constructor(max = 2000) { this.max = max; }

  note(m: Note, now: number): void {
    const login = m.login.toLowerCase();
    if (!login) return;
    const seen: Seen = { login, userId: m.userId, user: m.user, broadcaster: m.broadcaster, moderator: m.moderator, vip: m.vip, at: now };
    this.byLogin.delete(login);
    this.byLogin.set(login, seen);
    this.byName.set((m.user || login).toLowerCase(), login);
    while (this.byLogin.size > this.max) {
      const first = this.byLogin.keys().next().value as string;
      this.drop(first);
    }
  }

  find(name: string, now: number, windowMs: number): Seen | null {
    const n = name.toLowerCase();
    const login = this.byLogin.has(n) ? n : this.byName.get(n);
    const s = login ? this.byLogin.get(login) : undefined;
    if (!s || now - s.at > windowMs) return null;
    return s;
  }

  prune(now: number, windowMs: number): void {
    for (const [login, s] of this.byLogin) if (now - s.at > windowMs) this.drop(login);
  }

  private drop(login: string): void {
    const s = this.byLogin.get(login);
    this.byLogin.delete(login);
    if (s) {
      const k = (s.user || login).toLowerCase();
      if (this.byName.get(k) === login) this.byName.delete(k);
    }
  }
}

export const DEFAULT_PROTECTED: string[] = [
  "nightbot", "streamelements", "streamlabs", "moobot", "sery_bot", "fossabot", "wizebot", "kashiro143",
];

export interface KillSettings { windowMin: number; protected: string[] }
export const KILL_DEFAULTS: KillSettings = { windowMin: 10, protected: DEFAULT_PROTECTED };

export type Refusal = "vide" | "soi-meme" | "absent" | "protege" | "connexion" | "scope" | "chaine" | "twitch";

export const REFUSAL_TEXT: Record<Refusal, string> = {
  vide: "aucune cible écrite",
  "soi-meme": "on ne se tire pas dessus soi-même",
  absent: "n'a pas parlé dans le chat depuis 10 min",
  protege: "cible protégée (modo, VIP, chaîne ou bot)",
  connexion: "Twitch n'est pas connecté dans Mon compte",
  scope: "Reconnecte Twitch dans Mon compte pour autoriser les timeouts",
  chaine: "le chat lu n'est pas la chaîne connectée à Twitch dans Mon compte",
  twitch: "Twitch a refusé le timeout",
};

export function checkTarget(
  shooterLogin: string, shot: Shot, recent: RecentChat, now: number, s: KillSettings,
): { ok: true; who: Seen } | { ok: false; reason: Refusal; text: string } {
  const no = (reason: Refusal, text = REFUSAL_TEXT[reason]) => ({ ok: false as const, reason, text });
  if (!shot.target) return no("vide");
  const me = shooterLogin.toLowerCase();
  const windowMin = s.windowMin > 0 ? s.windowMin : KILL_DEFAULTS.windowMin;
  const who = recent.find(shot.target, now, windowMin * 60000);
  if (shot.target === me || who?.login === me) return no("soi-meme");
  if (!who) return no("absent", `n'a pas parlé dans le chat depuis ${windowMin} min`);
  const prot = s.protected.map((x) => x.toLowerCase());
  if (who.broadcaster || who.moderator || who.vip || prot.includes(who.login) || prot.includes(who.user.toLowerCase()))
    return no("protege");
  return { ok: true, who };
}

export const BAN_SCOPE = "moderator:manage:banned_users";

/** channel : chaîne dont on lit le chat ; la cible est mise en timeout chez le compte connecté, il doit donc s'agir du même. */
export function banPrecheck(
  session: { userId: string; login?: string; scopes: string[] } | null,
  channel?: string,
): { ok: true; id: string } | { ok: false; reason: "connexion" | "scope" | "chaine"; text: string } {
  if (!session?.userId) return { ok: false, reason: "connexion", text: REFUSAL_TEXT.connexion };
  if (!session.scopes?.includes(BAN_SCOPE)) return { ok: false, reason: "scope", text: REFUSAL_TEXT.scope };
  if (channel !== undefined && (session.login ?? "").toLowerCase() !== channel.toLowerCase())
    return { ok: false, reason: "chaine", text: REFUSAL_TEXT.chaine };
  return { ok: true, id: session.userId };
}

export const BAN_MAX_S = 1209600;

/** Durée toujours 1..1 209 600 (jamais 0 = ban définitif). */
export function banRequest(broadcasterId: string, userId: string, duration: number, reason: string): { path: string; body: string } {
  const d = Number.isFinite(duration) ? Math.min(BAN_MAX_S, Math.max(1, Math.round(duration))) : 1;
  const b = encodeURIComponent(broadcasterId);
  return {
    path: `moderation/bans?broadcaster_id=${b}&moderator_id=${b}`,
    body: JSON.stringify({ data: { user_id: userId, duration: d, reason: String(reason).slice(0, 500) } }),
  };
}

export function banOutcome(status: number): "ok" | "retry" | "refused" {
  if (status === 200) return "ok";
  if (status === 409) return "retry";
  return "refused";
}

/** Réglages du tir lus dans Firebase. `custom` = liste choisie (même vide : Firebase supprime les tableaux vides). */
export function parseKillSettings(raw: unknown): KillSettings {
  const k = (raw && typeof raw === "object" ? raw : {}) as { windowMin?: unknown; protected?: unknown; custom?: unknown };
  const windowMin = typeof k.windowMin === "number" && k.windowMin >= 1 && k.windowMin <= 60 ? Math.round(k.windowMin) : KILL_DEFAULTS.windowMin;
  const list = Array.isArray(k.protected) ? k.protected.filter((x): x is string => typeof x === "string") : null;
  return { windowMin, protected: list ?? (k.custom === true ? [] : KILL_DEFAULTS.protected) };
}

/** Champs du formulaire → valeur enregistrée dans Firebase. */
export function killSettingsToDb(windowText: string, protectedText: string): { windowMin: number; protected: string[]; custom: true } {
  const w = Math.round(Number(windowText));
  const windowMin = windowText.trim() !== "" && Number.isFinite(w) ? Math.max(1, Math.min(60, w)) : KILL_DEFAULTS.windowMin;
  const list = protectedText.split("\n").map((x) => x.trim().replace(/^@/, "").toLowerCase()).filter(Boolean).slice(0, 200);
  return { windowMin, protected: list, custom: true };
}

/** Action kill d'une scène, remplie au lancement : textes ({tireur}, {cible}, {cri}) et durée réelle du timeout. */
export function fillKill(a: Extract<TlAction, { type: "kill" }>, v: TextVars): TlAction {
  return {
    ...a,
    shooter: fillText(a.shooter, v).slice(0, 120),
    target: fillText(a.target, v).slice(0, 120),
    cry: fillText(a.cry, v).slice(0, 80),
    duration: v.shot?.duree ?? a.duration,
  };
}

/** Demande de récompense reçue par EventSub → message du tireur (rôles inconnus : jamais protégé comme tireur, sans effet). */
export function redemptionChat(r: Redemption): ChatMessage {
  return { id: r.id, user: r.user, login: r.login, userId: r.userId, text: r.input, broadcaster: false, moderator: false, vip: false, subscriber: false, rewardId: r.rewardId, firstMessage: false };
}

/**
 * Relie le message du chat d'une récompense à sa demande en direct (EventSub), par « login|récompense ».
 * Un message resté sans demande après `windowMs` est rendu par due() : la récompense a sauté la file
 * (pas de demande en attente envoyée), on le joue alors par le chat. Une demande qui arrive ensuite
 * (ou après un tir joué par le chat, cf. played) est « late » : à ne pas rejouer.
 */
export class RedemptionMatcher<T = unknown> {
  private reds = new Map<string, number[]>();
  private chats = new Map<string, { at: number; v: T }[]>();
  private done = new Map<string, number[]>();
  private windowMs: number;
  private lateMs: number;
  constructor(windowMs = 5000, lateMs = 60000) {
    this.windowMs = windowMs;
    this.lateMs = lateMs;
  }

  /** Demande reçue en direct : matched (son message attendait), late (déjà jouée par le chat), new. */
  redemption(key: string, now: number): "matched" | "late" | "new" {
    const c = this.chats.get(key);
    if (c?.length) {
      c.shift();
      if (!c.length) this.chats.delete(key);
      return "matched";
    }
    const d = (this.done.get(key) ?? []).filter((t) => now - t <= this.lateMs);
    if (d.length) {
      d.shift();
      if (d.length) this.done.set(key, d);
      else this.done.delete(key);
      return "late";
    }
    this.done.delete(key);
    const r = (this.reds.get(key) ?? []).filter((t) => now - t <= this.windowMs);
    r.push(now);
    this.reds.set(key, r);
    return "new";
  }

  /** Message du chat reçu : false si sa demande est déjà arrivée, true s'il attend la sienne. */
  chat(key: string, now: number, v: T): boolean {
    const r = (this.reds.get(key) ?? []).filter((t) => now - t <= this.windowMs);
    if (r.length) {
      r.shift();
      if (r.length) this.reds.set(key, r);
      else this.reds.delete(key);
      return false;
    }
    this.reds.delete(key);
    const c = this.chats.get(key) ?? [];
    c.push({ at: now, v });
    this.chats.set(key, c);
    return true;
  }

  /** Tir joué depuis le chat : sa demande, si elle arrive, ne doit pas le rejouer. */
  played(key: string, now: number): void {
    const d = this.done.get(key) ?? [];
    d.push(now);
    this.done.set(key, d);
  }

  /** Messages restés sans demande trop longtemps (rendus une seule fois, et notés comme joués). */
  due(now: number): T[] {
    const out: T[] = [];
    for (const [k, list] of this.chats) {
      const keep = list.filter((c) => {
        if (now - c.at < this.windowMs) return true;
        out.push(c.v);
        this.played(k, now);
        return false;
      });
      if (keep.length) this.chats.set(k, keep);
      else this.chats.delete(k);
    }
    // Ménage : rien ne grossit sans fin.
    for (const [k, l] of this.reds) if (l.every((t) => now - t > this.windowMs)) this.reds.delete(k);
    for (const [k, l] of this.done) if (l.every((t) => now - t > this.lateMs)) this.done.delete(k);
    return out;
  }

  /** Tout couper : plus rien en attente. */
  clear(): void {
    this.chats.clear();
    this.reds.clear();
  }
}

/** Stockage minimal (localStorage). */
export interface ClaimStore { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void; key(i: number): string | null; readonly length: number }
const CLAIM = "kos.tir.claim.";

/** Prend une demande pour cet appareil : false si une autre page K-OS l'a déjà prise. Les prises de plus d'une heure sont effacées. */
export function claimIn(store: ClaimStore, id: string, now: number): boolean {
  for (let i = store.length - 1; i >= 0; i--) {
    const k = store.key(i);
    if (k?.startsWith(CLAIM) && now - Number(store.getItem(k)) > 3_600_000) store.removeItem(k);
  }
  if (store.getItem(CLAIM + id) !== null) return false;
  store.setItem(CLAIM + id, String(now));
  return true;
}
