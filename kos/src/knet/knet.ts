import { ref, onValue, query, limitToLast, push, set, update, remove, runTransaction, serverTimestamp, type Unsubscribe } from "firebase/database";
import { db } from "../firebase";
import { connectChat, type ChatConnection, type ChatMessage } from "../twitch/chat";

// K-NET : le réseau social du virus, partagé par tout le collectif.
// Les viewers postent depuis le chat (« !knet message »), votent (« !up 12 »),
// et les membres publient des « transmissions » depuis leur dock.
// Un seul écrivain par chaîne : le dock K-NET du membre (connecté) lit son chat
// et écrit dans relog/knet/posts. Les overlays et la page publique ne font que lire.

export interface KnetPost {
  /** Numéro court affiché (#12), utilisé par « !up 12 ». */
  n: number;
  /** Chaîne d'origine (membre du collectif) : la « souche ». */
  ch: string;
  user: string;
  login?: string;
  color?: string;
  text: string;
  at: number;
  kind: "chat" | "transmission";
  state: "pending" | "live";
  spoiler?: boolean;
  /** Horodatage de l'épinglage (le plus récent gagne). */
  pinned?: number;
  up?: number;
}

export interface KnetSettings {
  /** Les messages du chat attendent une validation dans le dock. */
  validation: boolean;
  /** Afficher le fil sur l'overlay OBS. */
  overlay: boolean;
  /** Fil de tout le collectif, ou de ma chaîne seulement. */
  scope: "all" | "mine";
  /** Commande pour poster (par défaut « !knet »). */
  command: string;
}

export const DEFAULT_SETTINGS: KnetSettings = { validation: true, overlay: true, scope: "all", command: "!knet" };
export const MAX_TEXT = 200;

export type PostMap = Record<string, KnetPost>;

export function watchPosts(cb: (posts: PostMap) => void, limit = 80): Unsubscribe {
  return onValue(query(ref(db, "relog/knet/posts"), limitToLast(limit)), (s) => cb((s.val() as PostMap) ?? {}));
}

export function watchSettings(actor: string, cb: (s: KnetSettings) => void): Unsubscribe {
  return onValue(ref(db, `relog/knet/settings/${actor}`), (s) => cb({ ...DEFAULT_SETTINGS, ...(s.val() ?? {}) }));
}

export function saveSettings(actor: string, patch: Partial<KnetSettings>) {
  return update(ref(db, `relog/knet/settings/${actor}`), patch);
}

/** Retire liens et espaces superflus, coupe à la longueur maximale. */
export function cleanText(text: string) {
  const t = text.replace(/https?:\/\/\S+|www\.\S+/gi, "[lien]").replace(/\s+/g, " ").trim();
  return t.length > MAX_TEXT ? `${t.slice(0, MAX_TEXT - 1)}…` : t;
}

export function tagsOf(text: string): string[] {
  return [...new Set((text.match(/#[\p{L}\p{N}_]{2,24}/gu) ?? []).map((t) => t.toLowerCase()))];
}

/** Tendances : #tags les plus cités dans les posts visibles. */
export function trending(posts: KnetPost[], max = 3): { tag: string; count: number }[] {
  const count = new Map<string, number>();
  for (const p of posts) for (const t of tagsOf(p.text)) count.set(t, (count.get(t) ?? 0) + 1);
  return [...count.entries()]
    .filter(([, c]) => c >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([tag, c]) => ({ tag, count: c }));
}

async function nextNumber(): Promise<number> {
  const r = await runTransaction(ref(db, "relog/knet/seq"), (v) => (typeof v === "number" ? v : 0) + 1);
  return r.snapshot.val() as number;
}

export async function publish(post: Omit<KnetPost, "n" | "at">) {
  const n = await nextNumber();
  const p: Record<string, unknown> = { ...post, n, at: serverTimestamp() };
  for (const k of Object.keys(p)) if (p[k] === undefined) delete p[k];
  await set(push(ref(db, "relog/knet/posts")), p);
  return n;
}

export const approve = (id: string) => set(ref(db, `relog/knet/posts/${id}/state`), "live");
export const removePost = (id: string) => remove(ref(db, `relog/knet/posts/${id}`));
export const pin = (id: string) => set(ref(db, `relog/knet/posts/${id}/pinned`), serverTimestamp());
export const unpin = (id: string) => remove(ref(db, `relog/knet/posts/${id}/pinned`));

/** Un vote par pseudo et par post ; renvoie false si déjà voté. */
export async function vote(id: string, login: string): Promise<boolean> {
  try {
    // Transaction : n'écrit que si ce pseudo n'a pas encore voté (les règles le vérifient aussi).
    const r = await runTransaction(ref(db, `relog/knet/votes/${id}/${login}`), (cur) => (cur ? undefined : true));
    if (!r.committed) return false;
  } catch {
    return false;
  }
  await runTransaction(ref(db, `relog/knet/posts/${id}/up`), (v) => (typeof v === "number" ? v : 0) + 1);
  return true;
}

/** Post épinglé à afficher : le plus récemment épinglé parmi les visibles. */
export function pinnedOf(entries: [string, KnetPost][]) {
  return entries.filter(([, p]) => p.pinned && p.state === "live").sort((a, b) => (b[1].pinned ?? 0) - (a[1].pinned ?? 0))[0];
}

export interface ReaderLog {
  at: number;
  kind: "post" | "vote" | "skip" | "error" | "info";
  text: string;
}

/**
 * Lecteur du chat d'UNE chaîne : transforme « !knet … », « !spoil … » et « !up N »
 * en posts et en votes. Tourne dans le dock K-NET du membre.
 */
export class KnetReader {
  private conn: ChatConnection | null = null;
  private lastPost = new Map<string, number>();
  settings: KnetSettings = DEFAULT_SETTINGS;
  posts: PostMap = {};
  /** Tout couper : les messages du chat sont ignorés. */
  coupe = false;
  onLog?: (l: ReaderLog) => void;
  onStatus?: (s: "connecting" | "connected" | "closed") => void;

  private actor: string;

  constructor(actor: string) {
    this.actor = actor;
  }

  connect(channel: string) {
    this.conn?.close();
    this.conn = channel ? connectChat(channel, { onMessage: (m) => this.handle(m), onStatus: (s) => this.onStatus?.(s) }) : null;
    if (!channel) this.onStatus?.("closed");
  }

  close() {
    this.conn?.close();
    this.conn = null;
  }

  private log(kind: ReaderLog["kind"], text: string) {
    this.onLog?.({ at: Date.now(), kind, text });
  }

  private async handle(m: ChatMessage) {
    if (this.coupe) return;
    const low = m.text.trim().toLowerCase();
    const cmd = (this.settings.command || "!knet").toLowerCase();
    try {
      const up = low.match(/^!up\s+#?(\d{1,6})\b/);
      if (up) return await this.handleVote(m, Number(up[1]));
      let spoiler = false;
      let body: string | null = null;
      if (low === cmd || low.startsWith(`${cmd} `)) body = m.text.trim().slice(cmd.length);
      else if (low.startsWith("!spoil ")) {
        body = m.text.trim().slice(7);
        spoiler = true;
      }
      if (body === null) return;
      const text = cleanText(body);
      if (!text) return;
      const now = Date.now();
      const staff = m.broadcaster || m.moderator;
      if (!staff && now - (this.lastPost.get(m.login) ?? 0) < 30000) return this.log("skip", `${m.user} : trop rapide (30 s entre deux posts)`);
      this.lastPost.set(m.login, now);
      // Deux docks ouverts pour la même chaîne : le second voit le post du premier et s'abstient.
      await new Promise((r) => setTimeout(r, Math.random() * 700));
      if (Object.values(this.posts).some((p) => p.ch === this.actor && p.login === m.login && p.text === text && now - p.at < 60000)) return;
      const color = m.color && /^#[0-9a-f]{6}$/i.test(m.color) ? m.color : undefined;
      // Le streamer et ses modos passent sans validation.
      const state = this.settings.validation && !staff ? "pending" : "live";
      const n = await publish({ ch: this.actor, user: m.user.slice(0, 40), login: m.login, color, text, kind: "chat", state, spoiler: spoiler || undefined });
      this.log("post", `#${n} ${m.user}${state === "pending" ? " (à valider)" : ""} : ${text}`);
    } catch (e) {
      this.log("error", `Échec d'écriture : ${(e as Error).message}`);
    }
  }

  private async handleVote(m: ChatMessage, n: number) {
    const found = Object.entries(this.posts).find(([, p]) => p.n === n && p.state === "live");
    if (!found) return this.log("skip", `${m.user} : !up ${n}, post introuvable`);
    const ok = await vote(found[0], m.login);
    this.log(ok ? "vote" : "skip", ok ? `${m.user} soutient #${n}` : `${m.user} a déjà soutenu #${n}`);
  }
}
