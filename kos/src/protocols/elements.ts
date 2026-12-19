import { normalizeTimeline, publicTimeline, type Timeline } from "./timeline.ts";

// Éléments vivants : un élément reste à l'écran, joue ses repos au hasard et
// réagit (récompense, commande, abonnement…). Logique pure, sans DOM ni Firebase :
// l'état à dessiner se calcule avec ce qui est publié et l'heure du serveur, donc
// l'overlay vit seul, même quand la page Protocoles est fermée.

export const MAX_ELEMENTS = 6;
export const MAX_WAITING = 5;
export const MAX_STATES = 10;
export const MIN_STATE_MS = 500;

export interface ElementState {
  id: string;
  name: string;
  kind: "idle" | "reaction";
  /** Réaction : garde sa dernière image au lieu de revenir au repos. */
  stay: boolean;
  timeline: Timeline;
}
export interface LivingElement {
  id: string;
  name: string;
  /** Décalage (px) et taille, communs à tous les états. */
  x: number;
  y: number;
  scale: number;
  states: ElementState[];
}
export interface Reaction {
  state: string;
  seq: number;
  /** Heure serveur du départ. */
  ts: number;
  /** "i{index du calque}" → texte rempli. */
  texts?: Record<string, string>;
}
export interface PublicState {
  id: string;
  kind: "idle" | "reaction";
  stay: boolean;
  tl: Timeline;
}
export interface PublicElement {
  name: string;
  x: number;
  y: number;
  scale: number;
  seed: number;
  /** Heure serveur de l'arrivée à l'écran (ou de la remise au repos). */
  ts: number;
  states: PublicState[];
  reaction?: Reaction;
}

const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v : Object.values(obj(v))).filter((x) => x && typeof x === "object");
const bound = (v: unknown, min: number, max: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : d);
const text = (v: unknown, max: number, d: string) => (typeof v === "string" ? v.trim().slice(0, max) : "") || d;

const place = (r: Record<string, unknown>) => ({ x: bound(r.x, -1920, 1920, 0), y: bound(r.y, -1920, 1920, 0), scale: bound(r.scale, 0.1, 4, 1) });

/** Élément de départ : un cookie en bas à droite, qui se balance. */
export function newElement(id: string, name: string): LivingElement {
  const timeline = normalizeTimeline({
    length: 4000,
    layers: [{ id: "l0", name: "Cookie", kind: "avatar", src: "cookie-sub", width: 360, groove: { kind: "sway", amount: 1, mult: 0.5 }, keys: [{ t: 0, x: 1650, y: 850 }] }],
  });
  return { id, name: text(name, 60, "Élément"), x: 0, y: 0, scale: 1, states: [{ id: "repos", name: "Repos", kind: "idle", stay: false, timeline }] };
}

/** Remet d'aplomb un élément lu dans Firebase : il a toujours au moins un repos. */
export function normalizeElement(id: string, raw: unknown): LivingElement {
  const r = obj(raw);
  const states = arr(r.states)
    .slice(0, MAX_STATES)
    .map((s, i): ElementState => {
      const kind = s.kind === "reaction" ? "reaction" : "idle";
      return { id: text(s.id, 40, `s${i}`), name: text(s.name, 60, kind === "idle" ? "Repos" : "Réaction"), kind, stay: kind === "reaction" && s.stay === true, timeline: normalizeTimeline(s.timeline) };
    });
  if (!states.length) states.push(...newElement(id, "").states);
  if (!states.some((s) => s.kind === "idle")) Object.assign(states[0], { kind: "idle", stay: false });
  return { id, name: text(r.name, 60, "Élément"), ...place(r), states };
}

/** Ce qu'un état sait jouer : sans source OBS, caméra, kill ni parole. */
export function stateTimeline(tl: Timeline): Timeline {
  const pub = publicTimeline(tl);
  return { ...pub, actions: pub.actions.filter((a) => a.type !== "kill" && a.type !== "speak") };
}

/** Ce qu'un état contient et qui ne sera pas joué ; [] = rien. */
export function stateWarnings(s: ElementState): string[] {
  const out: string[] = [];
  const has = (t: string) => s.timeline.actions.some((a) => a.type === t);
  if (s.timeline.layers.some((l) => l.kind === "obs" || l.kind === "camera")) out.push("Les sources OBS et la caméra ne s'affichent pas dans un élément.");
  if (has("speak")) out.push("La parole ne se joue pas ici : utilise le bloc « Parler » dans le protocole.");
  if (has("kill")) out.push("L'effet kill ne se joue pas dans un élément.");
  if (s.kind === "idle" && s.timeline.actions.some((a) => a.type !== "smoke" && a.type !== "kill" && a.type !== "speak")) out.push("Au repos, les sons et les actions ne se jouent pas (seulement les fumigènes).");
  if (s.kind === "idle" && s.timeline.layers.some((l) => l.kind === "text" && /\{[a-z:]/i.test(l.text ?? ""))) out.push("Au repos, les textes à trous ({pseudo}…) s'affichent tels quels : garde-les pour les réactions.");
  return out;
}

export function toPublic(e: LivingElement, seed: number): Omit<PublicElement, "ts" | "reaction"> {
  return { name: e.name, x: e.x, y: e.y, scale: e.scale, seed, states: e.states.map((s) => ({ id: s.id, kind: s.kind, stay: s.stay, tl: stateTimeline(s.timeline) })) };
}

export function parsePublicElement(raw: unknown): PublicElement | null {
  const r = obj(raw);
  const states = arr(r.states).map((s): PublicState => ({ id: String(s.id ?? ""), kind: s.kind === "reaction" ? "reaction" : "idle", stay: s.stay === true, tl: normalizeTimeline(s.tl) }));
  if (typeof r.ts !== "number" || !states.length) return null;
  const out: PublicElement = { name: text(r.name, 60, "Élément"), ...place(r), seed: bound(r.seed, 0, 2 ** 31, 0), ts: r.ts, states };
  const q = obj(r.reaction);
  if (typeof q.state === "string" && typeof q.seq === "number" && typeof q.ts === "number") {
    const texts = Object.fromEntries(Object.entries(obj(q.texts)).filter((x): x is [string, string] => typeof x[1] === "string"));
    out.reaction = { state: q.state, seq: q.seq, ts: q.ts, ...(Object.keys(texts).length ? { texts } : {}) };
  }
  return out;
}

export const stateMs = (tl: Timeline) => Math.max(MIN_STATE_MS, tl.length);

/** Hasard reproductible (mulberry32). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(n: number, seed: number, round: number): number[] {
  const r = rng(seed + round * 7919);
  const o = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [o[i], o[j]] = [o[j], o[i]];
  }
  return o;
}

/** Ordre des repos (indices) d'un tour : tous une fois, jamais le même deux fois de suite entre deux tours. */
export function idleOrder(n: number, seed: number, round: number): number[] {
  // Deux repos alternent toujours ; la graine dit lequel commence.
  if (n === 2) return Math.abs(seed) % 2 ? [1, 0] : [0, 1];
  if (n < 2) return n ? [0] : [];
  const o = shuffled(n, seed, round);
  // L'échange ne touche jamais le dernier : le dernier du tour précédent se lit dans son mélange brut.
  if (round > 0 && o[0] === shuffled(n, seed, round - 1)[n - 1]) [o[0], o[1]] = [o[1], o[0]];
  return o;
}

const reactionState = (e: PublicElement) => (e.reaction ? e.states.find((s) => s.id === e.reaction!.state) : undefined);

/** Fin (heure serveur) de la dernière réaction, ou 0. */
export function reactionEnd(e: PublicElement): number {
  const s = reactionState(e);
  return s ? e.reaction!.ts + stateMs(s.tl) : 0;
}

export interface ElementClock {
  state: string;
  /** Moment dans la scène de l'état. */
  t: number;
  /** Temps depuis le début de l'état. */
  since: number;
  reacting: boolean;
}

/** État à dessiner à l'heure serveur `now` ; null = rien à montrer. */
export function elementClock(e: PublicElement, now: number): ElementClock | null {
  const r = reactionState(e);
  let from = e.ts;
  let seed = e.seed;
  if (r) {
    const ms = stateMs(r.tl);
    const since = Math.max(0, now - e.reaction!.ts);
    if (since < ms) return { state: r.id, t: since, since, reacting: true };
    if (r.stay) return { state: r.id, t: ms, since, reacting: false };
    from = e.reaction!.ts + ms;
    seed += e.reaction!.seq * 104729; // sinon le même repos reviendrait après chaque réaction
  }
  const idles = e.states.filter((s) => s.kind === "idle");
  if (!idles.length) return null;
  const total = idles.reduce((n, s) => n + stateMs(s.tl), 0);
  const el = Math.max(0, now - from);
  const round = Math.floor(el / total);
  let t = el - round * total;
  for (const i of idleOrder(idles.length, seed, round)) {
    const ms = stateMs(idles[i].tl);
    if (t < ms) return { state: idles[i].id, t, since: t, reacting: false };
    t -= ms;
  }
  return { state: idles[0].id, t: 0, since: 0, reacting: false };
}

/** Point autour duquel la taille s'applique : le premier point du premier repos. */
export function anchorOf(e: PublicElement): { x: number; y: number } {
  const k = e.states.find((s) => s.kind === "idle")?.tl.layers.find((l) => l.keys.length)?.keys[0];
  return { x: k?.x ?? 960, y: k?.y ?? 540 };
}
