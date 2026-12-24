import { ADS, type Ad, type Face } from "../barre/bugContent.ts";
import { CODE_TTL, findCode, matchClaim, type Claim } from "../viewers/code.ts";
import { isBlockedText } from "../viewers/words.ts";

// L'Atelier : un viewer écrit sa pub, l'achète avec un code, Kashiro la juge.
// Logique pure, sans Firebase ni navigateur (testée par model.test.ts).
//
// relog/atelier/{membre}/
//   settings         ouvert ou fermé, récompense (public)
//   drafts/{uid}     brouillon et code du viewer (lui et Kashiro)
//   pending/{achat}  copie faite à l'achat, puis la décision (Kashiro)
//   status/{uid}     où en est sa proposition (lui et Kashiro)
//   pool/{cid}       créations acceptées (public : la source OBS les lit)
//   play/{cid}       « Accepter et lancer » (Kashiro)

/** `bits` : autant d'autocollants que la pub en colle d'office (`FIRST` dans fx/pub.ts). */
export const MAX = { title: 40, text: 140, cta: 24, bit: 28, bits: 6 };
export const MAX_PENDING = 20;
export const MAX_POOL = 60;
export const DRAFT_MS = 7 * 86_400_000;
export const PLAY_MS = 600_000;

export interface ViewerAd {
  look: Ad["look"];
  title: string;
  text: string;
  cta: string;
  bits: string[];
}
export interface Draft extends Claim {
  ad: ViewerAd;
}
export type Why = "closed" | "full" | "banned" | "dup";
export interface Status {
  state: "pending" | "ok" | "fixed" | "no" | "refund";
  at: number;
  why?: Why;
  /** Refusée : Twitch a rendu les points (true), ou l'achat était déjà réglé là-bas (false). Absent : pas encore. */
  back?: boolean;
  /** Acceptée et lancée : elle passe dès que possible. */
  live?: boolean;
}
export interface Pending {
  uid: string;
  cid: string;
  user: string;
  login: string;
  rewardId: string;
  at: number;
  ad: ViewerAd;
  decision?: "ok" | "no";
}
export interface Creation {
  ad: ViewerAd;
  /** Pseudo affiché de l'auteur. */
  by: string;
  at: number;
  on: boolean;
}
export type Pool = Record<string, Creation>;
export interface AtelierSettings {
  on: boolean;
  rewardId: string;
}

/** Habillages, avec leur nom pour le viewer et le portrait qui va avec. */
export const LOOKS: { id: Ad["look"]; label: string; face: Face }[] = [
  { id: "gold", label: "Or", face: "boit" },
  { id: "love", label: "Amour", face: "coeur" },
  { id: "clean", label: "Propre", face: "boit" },
  { id: "coin", label: "Crypto", face: "coeur" },
  { id: "vpn", label: "VPN", face: "salut" },
  { id: "meme", label: "Meme", face: "salut" },
];

const obj = (v: unknown) => (v && typeof v === "object" ? v : {}) as Record<string, any>;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

// ---------- Texte ----------

const letters = new Intl.Segmenter("fr", { granularity: "grapheme" });

/** Coupe entre deux caractères complets : jamais un demi-emoji. */
function cut(t: string, max: number): string {
  if (t.length <= max) return t;
  let out = "";
  for (const { segment } of letters.segment(t)) {
    if (out.length + segment.length > max) break;
    out += segment;
  }
  return out;
}

const VISIBLE = /[\p{L}\p{N}\p{P}\p{S}]/u;

export function cleanText(v: unknown, max: number): string {
  const t = cut(
    str(v)
      .normalize("NFC")
      .replace(/\s+/g, " ")
      // Invisibles et écriture inversée, sauf le lien entre deux emojis.
      .replace(/(?<!\p{Extended_Pictographic}[\ufe0f\u{1f3fb}-\u{1f3ff}]?)\u200d|\u200d(?!\p{Extended_Pictographic})|(?!\u200d)[\p{Cc}\p{Cf}\p{Cs}\u034f\u115f\u1160\u2800\u3164\uffa0]/gu, "")
      // Accents empilés à l'infini.
      .replace(/(\p{M}{2})\p{M}+/gu, "$1")
      .replace(/ +/g, " ")
      .trim(),
    max,
  ).trim();
  return VISIBLE.test(t) ? t : "";
}

/** Remet la pub d'un viewer dans la forme attendue, quoi qu'il ait envoyé. */
export function cleanAd(raw: unknown): ViewerAd {
  const r = obj(raw);
  return {
    look: LOOKS.find((l) => l.id === r.look)?.id ?? "gold",
    title: cleanText(r.title, MAX.title),
    text: cleanText(r.text, MAX.text),
    cta: cleanText(r.cta, MAX.cta),
    bits: Object.values(obj(r.bits)).map((b) => cleanText(b, MAX.bit)).filter(Boolean).slice(0, MAX.bits),
  };
}

const LINK = /:\/\/|\bwww\.|[\p{L}\d-]\.(com|fr|net|org|io|gg|tv|be|ch|ca|eu|co|me|xyz|info|app|dev|ly|to|link|shop|site|online|store|club|ru|uk|de|es|it)\b/iu;
const PHONE = /(\+|\b00)[ .-]?\d([ .-]?\d){7,}|\b0[1-9]([ .-]?\d\d){4}\b/;

/** Ce qui ne va pas dans un texte, en français. */
function textProblem(t: string): string | null {
  if (isBlockedText(t)) return "Ce texte contient un mot refusé.";
  if (/@[\p{L}\d_]/u.test(t)) return "Les adresses et les @pseudos sont refusés.";
  if (LINK.test(t)) return "Les liens sont refusés.";
  if (PHONE.test(t)) return "Les numéros de téléphone sont refusés.";
  return null;
}

export type AdField = "title" | "text" | "cta" | "bits";

/** Premier problème de la pub, et le champ où il se trouve (`bit` : lequel des autocollants). */
export function adProblem(ad: ViewerAd): { field: AdField; text: string; bit?: string } | null {
  if (!ad.title) return { field: "title", text: "Écris un titre." };
  if (!ad.text) return { field: "text", text: "Écris le texte de la pub." };
  if (!ad.cta) return { field: "cta", text: "Écris le texte du bouton." };
  for (const [field, t] of [["title", ad.title], ["text", ad.text], ["cta", ad.cta], ...ad.bits.map((b) => ["bits", b])] as [AdField, string][]) {
    const text = textProblem(t);
    if (text) return { field, text, ...(field === "bits" ? { bit: t } : {}) };
  }
  return null;
}
export const checkAd = (ad: ViewerAd): string | null => adProblem(ad)?.text ?? null;

const filled = (ad: ViewerAd) => !!(ad.title && ad.text && ad.cta);
export const sameAd = (a: ViewerAd, b: ViewerAd) => JSON.stringify(cleanAd(a)) === JSON.stringify(cleanAd(b));

// ---------- Lecture ----------

export function newCid(rng: () => number = Math.random): string {
  const abc = "abcdefghijklmnopqrstuvwxyz0123456789";
  return "c" + Array.from({ length: 10 }, () => abc[Math.min(abc.length - 1, Math.floor(rng() * abc.length))]).join("");
}
export const isCid = (v: unknown): v is string => typeof v === "string" && /^c[a-z0-9]{10}$/.test(v);

export const normalizeSettings = (raw: unknown): AtelierSettings => ({ on: obj(raw).on === true, rewardId: str(obj(raw).rewardId) });

export function normalizePool(raw: unknown): Pool {
  const out: Pool = {};
  for (const [id, v] of Object.entries(obj(raw))) {
    const c = obj(v);
    const ad = cleanAd(c.ad);
    if (isCid(id) && filled(ad) && str(c.by)) out[id] = { ad, by: c.by, at: num(c.at) ? c.at : 0, on: c.on === true };
  }
  return out;
}

export function normalizePending(raw: unknown): Record<string, Pending> {
  const out: Record<string, Pending> = {};
  for (const [id, v] of Object.entries(obj(raw))) {
    const p = obj(v);
    const ad = cleanAd(p.ad);
    if (!str(p.uid) || !isCid(p.cid) || !str(p.user) || !str(p.login) || !str(p.rewardId) || !num(p.at) || !filled(ad)) continue;
    out[id] = { uid: p.uid, cid: p.cid, user: p.user, login: p.login, rewardId: p.rewardId, at: p.at, ad, ...(p.decision === "ok" || p.decision === "no" ? { decision: p.decision } : {}) };
  }
  return out;
}

export function normalizeDrafts(raw: unknown): Record<string, Draft> {
  const out: Record<string, Draft> = {};
  for (const [uid, v] of Object.entries(obj(raw))) {
    const d = obj(v);
    if (num(d.at)) out[uid] = { code: str(d.code), at: d.at, ad: cleanAd(d.ad) };
  }
  return out;
}

export function normalizeStatus(raw: unknown): Status | null {
  const s = obj(raw);
  if (!["pending", "ok", "fixed", "no", "refund"].includes(s.state) || !num(s.at)) return null;
  return { state: s.state, at: s.at, ...(["closed", "full", "banned", "dup"].includes(s.why) ? { why: s.why } : {}), ...(typeof s.back === "boolean" ? { back: s.back } : {}), ...(s.live === true ? { live: true } : {}) };
}

// ---------- Achat ----------

export type PurchasePlan = { kind: "take"; uid: string } | { kind: "refund"; why: Why | "nocode"; uid?: string };

export function planPurchase(
  p: { input: string; login: string; at: number },
  s: { on: boolean; drafts: Record<string, Draft>; pending: Record<string, Pending>; banned: Record<string, boolean>; bannedLogins: Record<string, boolean> },
  now: number,
): PurchasePlan {
  const login = p.login.toLowerCase();
  // Une heure d'achat en avance sur nous ne donne pas plus de temps au code.
  const code = findCode(p.input);
  const uid = code ? matchClaim(s.drafts, code, Math.min(p.at, now)) : null;
  const refund = (why: Why): PurchasePlan => ({ kind: "refund", why, ...(uid ? { uid } : {}) });
  if (!s.on) return refund("closed");
  if (s.bannedLogins[login] || (uid && s.banned[uid])) return refund("banned");
  if (!uid || !filled(cleanAd(s.drafts[uid].ad))) return { kind: "refund", why: "nocode" };
  const open = Object.values(s.pending).filter((x) => !x.decision);
  if (open.some((x) => x.uid === uid || x.login.toLowerCase() === login)) return refund("dup");
  if (open.length >= MAX_PENDING) return refund("full");
  return { kind: "take", uid };
}

// ---------- Sur le stream ----------

/** Création à jouer pour un achat de « Fausse pub ». null : une pub maison. */
export function pickCreation(pool: Pool, user: string, last: string | null, rng: () => number = Math.random): string | null {
  const on = Object.keys(pool).filter((id) => pool[id].on);
  const draw = (ids: string[]) => ids[Math.min(ids.length - 1, Math.floor(rng() * ids.length))];
  const mine = on.filter((id) => pool[id].by.toLowerCase() === user.toLowerCase());
  if (mine.length) return draw(mine.length > 1 ? mine.filter((id) => id !== last) : mine);
  const others = on.filter((id) => id !== last);
  return others.length && rng() < 0.5 ? draw(others) : null;
}

/** Quand l'habillage n'a pas assez d'autocollants à lui. */
const SPARE = ["Offre limitée", "Dernière chance", "Satisfait ou infecté", "Vu à la télé", "Sans engagement*", "*avec engagement"];

/** Pub complète, prête pour l'écran : les autocollants vides sont remplis, sans doublon. */
export function adOf(c: Pick<Creation, "ad" | "by"> | undefined): Ad | null {
  if (!c) return null;
  const ad = cleanAd(c.ad);
  const house = ADS.filter((a) => a.look === ad.look).flatMap((a) => a.bits).filter((b) => !b.includes("{"));
  const fill = [...new Set([...house, ...SPARE])].filter((b) => !ad.bits.includes(b));
  return { ...ad, bits: [...ad.bits, ...fill].slice(0, MAX.bits), face: LOOKS.find((l) => l.id === ad.look)!.face, by: c.by };
}

/** Pour l'aperçu : le texte d'un champ reste à sa place, le K-OS remplit les autres. */
export function bitsInPlace(raw: string[], full: string[]): string[] {
  const own = raw.map((b) => cleanText(b, MAX.bit));
  const fill = full.slice(own.filter(Boolean).length);
  return own.map((b) => b || fill.shift() || "");
}

// ---------- Idées ----------

/** Pubs maison données en exemple au viewer : à modifier, pas à renvoyer telles quelles. */
export const IDEAS: ViewerAd[] = ADS.filter((a) => !`${a.title}${a.text}${a.cta}`.includes("{") && a.title.length <= MAX.title && a.text.length <= MAX.text && a.cta.length <= MAX.cta).map((a) => cleanAd({ ...a, bits: [] }));
const words = (a: ViewerAd) => JSON.stringify([cleanText(a.title, MAX.title), cleanText(a.text, MAX.text), cleanText(a.cta, MAX.cta)]);
export const isIdea = (ad: ViewerAd) => IDEAS.some((i) => words(i) === words(ad));

// ---------- Décisions de Kashiro ----------
// Une seule écriture : une coupure ne laisse jamais une décision à moitié faite.

export function acceptPatch(id: string, p: Pending, ad: ViewerAd, launch: boolean, now: number): Record<string, unknown> {
  const creation: Creation = { ad: cleanAd(ad), by: p.user, at: now, on: true };
  const status: Status = { state: sameAd(p.ad, ad) ? "ok" : "fixed", at: now, ...(launch ? { live: true } : {}) };
  return { [`pending/${id}/decision`]: "ok", [`pool/${p.cid}`]: creation, [`status/${p.uid}`]: status, ...(launch ? { [`play/${p.cid}`]: now } : {}) };
}

export function refusePatch(id: string, p: Pending, now: number): Record<string, unknown> {
  return { [`pending/${id}/decision`]: "no", [`status/${p.uid}`]: { state: "no", at: now } satisfies Status };
}

// ---------- Page du viewer ----------

export type Step = "banned" | "closed" | "edit" | "code" | "expired" | "pending" | "result";

/** `seenAt` : heure de la dernière réponse que le viewer a fermée. */
export function viewerStep(s: { on: boolean; banned: boolean; editing: boolean; draftAt: number | null; status: Status | null; seenAt: number }, now: number): Step {
  if (s.banned) return "banned";
  if (s.status?.state === "pending") return "pending";
  if (s.status && s.status.at > s.seenAt) return "result";
  if (!s.on) return "closed";
  if (s.editing || s.draftAt === null) return "edit";
  return now - s.draftAt > CODE_TTL ? "expired" : "code";
}
