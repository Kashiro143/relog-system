// Instances viewer : un viewer paie une récompense de points de chaîne avec
// un code, et son téléphone devient pour un moment une télécommande du live
// (projectiles, un GIF, un clip). Logique pure, sans Firebase (testée avec node --test).
//
// relog/instances/{membre}/
//   settings, guard, kill                 réglages, battement du gardien, « Tout couper »
//   claims/{uid}  { code, at }           demande du téléphone (code à taper dans la récompense)
//   open/{uid}    OpenInst               instance ouverte (écrite par le gardien)
//   queue/{uid}   QueueEntry             file d'attente
//   used/{uid}    Used                   compteurs du viewer (vérifiés par les règles)
//   acts/{uid}/{id} Act                  actions à afficher
//   search/{uid}, results/{uid}          recherche GIF faite par le gardien
//   leave/{uid}                          « Me retirer »
//   banned/{uid}, bannedLogins/{login}
//   clipIndex/{id}, clipData/{id}        bibliothèque de clips du membre

export const CODE_ALPHABET = "ACDEFHJKMNPRTUVWXY3479";
export const CODE_TTL = 900_000;
export const HEARTBEAT = 20_000;
export const GUARD_STALE = 60_000;
export const GIF_SECONDS = 6;
export const MAX_SEARCHES = 4;
export const MAX_RESULTS = 12;
export const MAX_SECONDS = 300;
export const CLIP_MAX_BYTES = 3 * 1024 * 1024;
export const CLIP_MAX_SECONDS = 10;

export interface InstSettings {
  on: boolean;
  rewardId: string;
  /** Durée d'une instance, en secondes. */
  seconds: number;
  /** Instances ouvertes en même temps. */
  slots: number;
  /** Secondes entre deux projectiles d'un même viewer. */
  gap: number;
  /** Le viewer peut viser ailleurs que l'avatar. */
  aim: boolean;
  /** Plafond du volume des clips (0 à 1). */
  volume: number;
  /** QR code affiché dans le bloc Instances. */
  qr: boolean;
}

export const DEFAULT_SETTINGS: InstSettings = { on: false, rewardId: "", seconds: 60, slots: 3, gap: 2, aim: true, volume: 0.8, qr: true };

export interface Claim {
  code: string;
  at: number;
}

export interface OpenInst {
  name: string;
  login: string;
  startedAt: number;
  until: number;
  gifs: number;
  clips: number;
}

export interface QueueEntry {
  name: string;
  login: string;
  at: number;
}

export interface Used {
  /** Projectiles lancés : la clé de l'action est « t » + ce nombre. */
  throws?: number;
  gif?: number;
  clip?: number;
  last?: number;
}

export type ActKind = "throw" | "gif" | "clip";

export interface Act {
  k: ActKind;
  /** Projectile : son id. GIF : index du résultat. Clip : id du clip. */
  item: string;
  /** Point visé, de 0 à 1 sur l'écran 1920 x 1080 (sinon : l'avatar). */
  x?: number;
  y?: number;
  at: number;
}

export interface Projectile {
  id: string;
  emoji: string;
  label: string;
}

/** Même liste d'ids dans les règles Firebase. */
export const PROJECTILES: Projectile[] = [
  { id: "tomate", emoji: "🍅", label: "Tomate" },
  { id: "oeuf", emoji: "🥚", label: "Œuf" },
  { id: "caca", emoji: "💩", label: "Caca" },
  { id: "coeur", emoji: "💖", label: "Cœur" },
  { id: "poisson", emoji: "🐟", label: "Poisson" },
  { id: "chaussure", emoji: "👟", label: "Chaussure" },
];

export interface ClipMeta {
  name: string;
  kind: "file" | "link";
  url?: string;
  /** Durée en secondes. */
  dur: number;
  /** Volume propre au clip (0 à 1). */
  vol: number;
  size: number;
}

export function makeCode(rand: () => number = Math.random): string {
  let out = "";
  for (let i = 0; i < 4; i++) out += CODE_ALPHABET[Math.min(CODE_ALPHABET.length - 1, Math.floor(rand() * CODE_ALPHABET.length))];
  return out;
}

const CODE_RE = new RegExp(`^[${CODE_ALPHABET}]{4}$`);

export const isCode = (c: string) => CODE_RE.test(c);

/** Premier mot de 4 caractères qui forme un code, dans le texte d'une récompense. */
export function findCode(text: string): string | null {
  for (const w of text.toUpperCase().split(/[^A-Z0-9]+/)) if (isCode(w)) return w;
  return null;
}

/**
 * Le code est visible dans le chat : une demande ne compte que si elle a été
 * écrite avant le message d'achat, et la plus ancienne gagne.
 */
export function matchClaim(claims: Record<string, Claim>, code: string, msgAt: number): string | null {
  let best: string | null = null;
  let bestAt = Infinity;
  for (const [uid, c] of Object.entries(claims)) {
    if (c.code !== code || c.at > msgAt || c.at < msgAt - CODE_TTL) continue;
    if (c.at < bestAt) {
      best = uid;
      bestAt = c.at;
    }
  }
  return best;
}

export function planPurchase(
  s: { open: Record<string, OpenInst>; queue: Record<string, QueueEntry>; banned: Record<string, boolean>; bannedLogins: Record<string, boolean> },
  uid: string,
  login: string,
  slots: number,
): "open" | "queue" | "banned" | "dup" {
  if (s.banned[uid] || s.bannedLogins[login.toLowerCase()]) return "banned";
  if (s.open[uid] || s.queue[uid]) return "dup";
  return Object.keys(s.open).length < slots ? "open" : "queue";
}

export function nextFromQueue(open: Record<string, OpenInst>, queue: Record<string, QueueEntry>, slots: number): string | null {
  if (Object.keys(open).length >= slots) return null;
  let best: string | null = null;
  let bestAt = Infinity;
  for (const [uid, q] of Object.entries(queue)) if (q.at < bestAt) [best, bestAt] = [uid, q.at];
  return best;
}

export function expired(open: Record<string, OpenInst>, now: number): string[] {
  return Object.entries(open)
    .filter(([, o]) => o.until <= now)
    .map(([uid]) => uid);
}

export const cleanName = (n: string) => n.replace(/[<>]/g, "").trim().slice(0, 25) || "?";

export function newInstance(name: string, login: string, now: number, seconds: number): OpenInst {
  const s = Math.max(1, Math.min(MAX_SECONDS, Math.round(seconds)));
  return { name: cleanName(name), login: login.toLowerCase().slice(0, 25), startedAt: now, until: now + s * 1000, gifs: 1, clips: 1 };
}

// Mots refusés dans les recherches GIF et les titres de GIF. Comparés sans
// accents ni majuscules, sur des mots entiers ou des débuts de mots.
const BLOCKED = [
  "porn", "porno", "sex", "sexe", "sexy", "nude", "nu", "nue", "nsfw", "hentai", "boob", "boobs", "seins", "tits", "dick", "bite", "penis",
  "pussy", "chatte", "cul", "ass", "fuck", "fucking", "baise", "baiser", "pute", "salope", "slut", "whore", "encule", "connard", "conne",
  "nazi", "hitler", "kkk", "nigger", "nigga", "negre", "bougnoule", "pd", "pede", "faggot", "tapette", "retard", "mongol",
  "gore", "blood", "sang", "suicide", "kill", "tuer", "rape", "viol", "drug", "drogue", "cocaine", "weed",
];

const norm = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function isBlockedText(t: string): boolean {
  const words = norm(t).split(/[^a-z0-9]+/).filter(Boolean);
  return words.some((w) => BLOCKED.includes(w));
}

export function cleanSearch(q: string): string | null {
  const t = q.trim().replace(/\s+/g, " ");
  if (!t || t.length > 40 || isBlockedText(t)) return null;
  return t;
}

export function checkClip(f: { type: string; size: number; duration: number }): string | null {
  if (!/^video\/(mp4|webm)$/.test(f.type)) return "Format accepté : MP4 ou WebM.";
  if (f.size > CLIP_MAX_BYTES) return "Clip trop lourd (3 Mo maximum).";
  if (!Number.isFinite(f.duration) || f.duration > CLIP_MAX_SECONDS) return "Clip trop long (10 s maximum).";
  return null;
}

const CLIP_LINK = /^https:\/\/(media[0-9]*\.giphy\.com\/media\/[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+|i\.imgur\.com\/[A-Za-z0-9]+)\.mp4$/;

export function isClipLink(url: string): boolean {
  return url.length <= 300 && CLIP_LINK.test(url);
}

const clamp = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);

export function cleanSettings(raw: Partial<InstSettings> | null): InstSettings {
  const r = raw ?? {};
  const d = DEFAULT_SETTINGS;
  return {
    on: typeof r.on === "boolean" ? r.on : d.on,
    rewardId: typeof r.rewardId === "string" ? r.rewardId : d.rewardId,
    seconds: Math.round(clamp(r.seconds, 20, MAX_SECONDS, d.seconds)),
    slots: Math.round(clamp(r.slots, 1, 3, d.slots)),
    gap: Math.round(clamp(r.gap, 1, 10, d.gap)),
    aim: typeof r.aim === "boolean" ? r.aim : d.aim,
    volume: clamp(r.volume, 0, 1, d.volume),
    qr: typeof r.qr === "boolean" ? r.qr : d.qr,
  };
}

/** Trajectoire en cloche du projectile, t de 0 à 1. */
export function arc(t: number, from: { x: number; y: number }, to: { x: number; y: number }, lift: number) {
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t - lift * 4 * t * (1 - t) };
}

/** Fin d'une instance après une pause : le temps passé en pause est rendu (5 min au plus après maintenant). */
export function resumeUntil(until: number, pausedAt: number, now: number): number {
  return Math.min(until + Math.max(0, now - pausedAt), now + MAX_SECONDS * 1000);
}

// ---------- Achats Twitch (EventSub) : valider ou rembourser ----------

export type Settle = "FULFILLED" | "CANCELED";

/** Ce que devient un achat selon ce que le gardien en a fait (null = on attend encore). */
export function settleFor(kind: "opened" | "queued" | "nocode" | "banned" | "dup"): Settle | null {
  if (kind === "opened") return "FULFILLED";
  if (kind === "queued") return null;
  return "CANCELED";
}

/** Achats en file qui ont disparu sans s'ouvrir (Tout couper, bannissement) : à rembourser. */
export function droppedFromQueue(waiting: Iterable<string>, open: Record<string, unknown>, queue: Record<string, unknown>): string[] {
  return [...waiting].filter((uid) => !open[uid] && !queue[uid]);
}
