import { ADS, type Ad, type Face } from "../barre/bugContent.ts";
import { CODE_TTL, findCode, matchClaim, type Claim } from "../viewers/code.ts";
import type { BugId } from "../barre/model.ts";
import { cleanPetit, petitFilled, petitProblem, type Petit, type PetitType } from "./petit.ts";
import { cleanText, textProblem } from "./texte.ts";

export { cleanText };

// L'Atelier : un viewer écrit son bug, l'achète avec un code, Kashiro le juge.
// Une création contient une pub (`ad`) ou un petit texte (`petit`, petit.ts).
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
export const MAX = { title: 40, text: 140, cta: 24, bit: 28, bits: 6, star: 16 };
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
  /** Facultatif : texte de l'étoile, réaction de {moi}. */
  star?: string;
  face?: Face;
}
export type BugType = "pub" | PetitType;
export type Contenu = { ad: ViewerAd; petit?: undefined } | { petit: Petit; ad?: undefined };
export type Draft = Claim & Contenu;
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
export type Pending = Contenu & {
  uid: string;
  cid: string;
  user: string;
  login: string;
  rewardId: string;
  at: number;
  decision?: "ok" | "no";
};
export type Creation = Contenu & {
  /** Pseudo affiché de l'auteur. */
  by: string;
  at: number;
  on: boolean;
};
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

export const FACES: { id: Face; label: string }[] = [
  { id: "coeur", label: "Fait un cœur" },
  { id: "salut", label: "Salue" },
  { id: "boit", label: "Boit son thé" },
];

/** Ce qu'un viewer peut créer, et le bug qui le montre. */
export const TYPES: { id: BugType; label: string; bug: BugId; reward: string }[] = [
  { id: "pub", label: "Pub", bug: "fakead", reward: "Fausse pub" },
  { id: "popup", label: "Pop-up", bug: "popups", reward: "Pluie de pop-ups" },
  { id: "maj", label: "Mise à jour", bug: "maj", reward: "Mise à jour forcée" },
  { id: "bleu", label: "Écran bleu", bug: "ecranbleu", reward: "Écran bleu du K-OS" },
  { id: "captcha", label: "Captcha", bug: "captcha", reward: "Captcha" },
  { id: "scan", label: "Scan", bug: "scan", reward: "Scan antivirus" },
];

const obj = (v: unknown) => (v && typeof v === "object" ? v : {}) as Record<string, any>;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Remet la pub d'un viewer dans la forme attendue, quoi qu'il ait envoyé. */
export function cleanAd(raw: unknown): ViewerAd {
  const r = obj(raw);
  const star = cleanText(r.star, MAX.star);
  const face = FACES.find((f) => f.id === r.face)?.id;
  return {
    look: LOOKS.find((l) => l.id === r.look)?.id ?? "gold",
    title: cleanText(r.title, MAX.title),
    text: cleanText(r.text, MAX.text),
    cta: cleanText(r.cta, MAX.cta),
    bits: Object.values(obj(r.bits)).map((b) => cleanText(b, MAX.bit)).filter(Boolean).slice(0, MAX.bits),
    ...(star && { star }),
    ...(face && { face }),
  };
}

export type AdField = "title" | "text" | "cta" | "bits" | "star";

/** Premier problème de la pub, et le champ où il se trouve (`bit` : lequel des autocollants). */
export function adProblem(ad: ViewerAd): { field: AdField; text: string; bit?: string } | null {
  if (!ad.title) return { field: "title", text: "Écris un titre." };
  if (!ad.text) return { field: "text", text: "Écris le texte de la pub." };
  if (!ad.cta) return { field: "cta", text: "Écris le texte du bouton." };
  for (const [field, t] of [["title", ad.title], ["text", ad.text], ["cta", ad.cta], ...ad.bits.map((b) => ["bits", b]), ["star", ad.star ?? ""]] as [AdField, string][]) {
    const text = textProblem(t);
    if (text) return { field, text, ...(field === "bits" ? { bit: t } : {}) };
  }
  return null;
}
export const checkAd = (ad: ViewerAd): string | null => adProblem(ad)?.text ?? null;

/** Remet une création dans la forme attendue, même incomplète. Illisible : une pub vide. */
export function readContenu(raw: unknown): Contenu {
  const petit = cleanPetit(obj(raw).petit);
  return petit ? { petit } : { ad: cleanAd(obj(raw).ad) };
}
const filled = (c: Contenu) => (c.petit ? petitFilled(c.petit) : !!(c.ad.title && c.ad.text && c.ad.cta));
/** Création complète, ou null. */
export function cleanContenu(raw: unknown): Contenu | null {
  if (obj(raw).ad && obj(raw).petit) return null;
  const c = readContenu(raw);
  return filled(c) ? c : null;
}
export const typeOf = (c: Contenu): BugType => c.petit?.type ?? "pub";
export const typeInfo = (c: Contenu) => TYPES.find((t) => t.id === typeOf(c))!;
/** Titre d'une ligne : celui de la pub, ou le petit texte. */
export const titleOf = (c: Contenu) => c.petit?.text ?? c.ad!.title;
export const sameContenu = (a: Contenu, b: Contenu) => JSON.stringify(readContenu(a)) === JSON.stringify(readContenu(b));
/** Premier problème, et le champ où il se trouve. */
export const contenuProblem = (c: Contenu): { field: string; text: string; bit?: string } | null => (c.petit ? petitProblem(c.petit) : adProblem(c.ad));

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
    const what = cleanContenu(c);
    if (isCid(id) && what && str(c.by)) out[id] = { ...what, by: c.by, at: num(c.at) ? c.at : 0, on: c.on === true };
  }
  return out;
}

export function normalizePending(raw: unknown): Record<string, Pending> {
  const out: Record<string, Pending> = {};
  for (const [id, v] of Object.entries(obj(raw))) {
    const p = obj(v);
    const what = cleanContenu(p);
    if (!what || !str(p.uid) || !isCid(p.cid) || !str(p.user) || !str(p.login) || !str(p.rewardId) || !num(p.at)) continue;
    out[id] = { uid: p.uid, cid: p.cid, user: p.user, login: p.login, rewardId: p.rewardId, at: p.at, ...what, ...(p.decision === "ok" || p.decision === "no" ? { decision: p.decision } : {}) };
  }
  return out;
}

export function normalizeDrafts(raw: unknown): Record<string, Draft> {
  const out: Record<string, Draft> = {};
  for (const [uid, v] of Object.entries(obj(raw))) {
    const d = obj(v);
    if (num(d.at)) out[uid] = { code: str(d.code), at: d.at, ...readContenu(d) };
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
  if (!uid || !cleanContenu(s.drafts[uid])) return { kind: "refund", why: "nocode" };
  const open = Object.values(s.pending).filter((x) => !x.decision);
  if (open.some((x) => x.uid === uid || x.login.toLowerCase() === login)) return refund("dup");
  if (open.length >= MAX_PENDING) return refund("full");
  return { kind: "take", uid };
}

// ---------- Sur le stream ----------

/** Création de ce type à jouer pour un achat. null : un texte de la maison. */
export function pickCreation(pool: Pool, type: BugType, user: string, last: string | null, rng: () => number = Math.random): string | null {
  const on = Object.keys(pool).filter((id) => pool[id].on && typeOf(pool[id]) === type);
  const draw = (ids: string[]) => ids[Math.min(ids.length - 1, Math.floor(rng() * ids.length))];
  const mine = on.filter((id) => pool[id].by.toLowerCase() === user.toLowerCase());
  if (mine.length) return draw(mine.length > 1 ? mine.filter((id) => id !== last) : mine);
  const others = on.filter((id) => id !== last);
  return others.length && rng() < 0.5 ? draw(others) : null;
}

/** Quand l'habillage n'a pas assez d'autocollants à lui. */
const SPARE = ["Offre limitée", "Dernière chance", "Satisfait ou infecté", "Vu à la télé", "Sans engagement*", "*avec engagement"];

/** Pub complète, prête pour l'écran : les autocollants vides sont remplis, sans doublon. */
export function adOf(c: (Contenu & { by: string }) | undefined): Ad | null {
  if (!c?.ad) return null;
  const ad = cleanAd(c.ad);
  const house = ADS.filter((a) => a.look === ad.look).flatMap((a) => a.bits).filter((b) => !b.includes("{"));
  const fill = [...new Set([...house, ...SPARE])].filter((b) => !ad.bits.includes(b));
  return { ...ad, bits: [...ad.bits, ...fill].slice(0, MAX.bits), face: ad.face ?? LOOKS.find((l) => l.id === ad.look)!.face, by: c.by };
}

/** Petit texte signé, prêt pour l'écran. */
export type PetitSigne = Petit & { by: string };
export const petitOf = (c: (Contenu & { by: string }) | undefined): PetitSigne | null => (c?.petit ? { ...c.petit, by: c.by } : null);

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

export function acceptPatch(id: string, p: Pending, c: Contenu, launch: boolean, now: number): Record<string, unknown> {
  const creation: Creation = { ...readContenu(c), by: p.user, at: now, on: true };
  const status: Status = { state: sameContenu(p, c) ? "ok" : "fixed", at: now, ...(launch ? { live: true } : {}) };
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
