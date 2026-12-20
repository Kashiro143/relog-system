import type { Protocol } from "./model.ts";
import { normalizeRain, RAIN_DEFAULTS, type RainFields } from "./rain.ts";
import { normalizeTimeline, stepsToTimeline, type ObsFilterFields, type ObsSceneFields, type ObsSourceFields, type SoundFields, type TerminalFields, type Timeline } from "./timeline.ts";

// Recette d'un protocole : une liste de blocs (comme un bouton SAMMI).
// Logique pure, sans DOM ni Firebase : partagée par le moteur et l'éditeur.

export interface SpeakFields {
  text: string;
  voice: string;
  rate: number;
  pitch: number;
  caption: boolean;
}

export type CondOp = "eq" | "ne" | "lt" | "gt" | "le" | "ge" | "has";
export interface Cond {
  left: string;
  op: CondOp;
  right: string;
}

export type Block =
  | { type: "scene"; scene: string; wait: boolean }
  | { type: "wait"; ms: number }
  | ({ type: "speak" } & SpeakFields)
  | ({ type: "sound" } & SoundFields)
  | ({ type: "terminal" } & TerminalFields)
  | ({ type: "obs-scene" } & ObsSceneFields)
  | ({ type: "obs-source" } & ObsSourceFields)
  | ({ type: "obs-filter" } & ObsFilterFields)
  | { type: "var"; name: string; op: "set" | "add" | "sub"; value: string }
  | { type: "if"; match: "all" | "any"; conds: Cond[]; then: Block[]; else: Block[] }
  | { type: "random"; branches: { weight: number; blocks: Block[] }[] }
  | { type: "repeat"; times: string; blocks: Block[] }
  | { type: "timeout"; duration: number; impact: number; reason: string; onFail: Block[] }
  /** Allumer une scène en boucle (mode) ou éteindre le mode en cours. */
  | { type: "mode"; op: "on" | "off"; scene: string }
  | ({ type: "emote-rain" } & RainFields)
  /** Élément vivant : jouer une de ses réactions, le mettre à l'écran ou le retirer. */
  | { type: "element-react"; element: string; state: string; wait: boolean }
  | { type: "element"; op: "show" | "hide"; element: string }
  | { type: "stop" };

/** Une mise en scène du studio, rangée dans la bibliothèque. */
export interface Scene {
  id: string;
  name: string;
  timeline: Timeline;
  loop?: boolean;
}

export interface VarDef {
  initial: number | string;
  value: number | string;
  persist: boolean;
}

export interface TextVars {
  user: string;
  message: string;
  vars: Record<string, number | string>;
  rng?: () => number;
  /** Renseigné après un bloc Timeout réussi : {cible}, {tireur}, {cri}. */
  shot?: { cible: string; tireur: string; cri: string; /** Durée finale du timeout (s), affichée par le kill feed. */ duree?: number };
  /** Déclencheur « Emote spammée » : nom de l'emote ({emote}). */
  emote?: string;
}

/** Durée maximale d'un timeout Twitch (14 jours). */
export const TIMEOUT_MAX_S = 1209600;

export const MAX_DEPTH = 5;
export const MAX_REPEAT = 100;
export const MAX_BLOCKS = 10000;
export const MAX_LOGIC_MS = 120000;

export const BLOCK_LABELS: Record<Block["type"], string> = {
  scene: "Jouer une scène",
  wait: "Attendre",
  speak: "Parler (TTS)",
  sound: "Jouer un son",
  terminal: "Message Terminal",
  "obs-scene": "OBS : changer de scène",
  "obs-source": "OBS : afficher / masquer une source",
  "obs-filter": "OBS : activer / couper un filtre",
  var: "Variable",
  if: "Si… sinon",
  random: "Au hasard",
  repeat: "Répéter",
  timeout: "Twitch : timeout (tir)",
  mode: "Mode",
  "emote-rain": "Pluie d'emotes",
  "element-react": "Faire bouger un élément",
  element: "Élément : afficher / retirer",
  stop: "Arrêter",
};

const DEFAULT_VOICE = "Microsoft Henri Online (Natural) - French (France)";

export function newBlock(type: Block["type"]): Block {
  switch (type) {
    case "scene":
      return { type, scene: "", wait: true };
    case "wait":
      return { type, ms: 1000 };
    case "speak":
      return { type, text: "{message}", voice: DEFAULT_VOICE, rate: 1, pitch: 1, caption: true };
    case "sound":
      return { type, sound: "", name: "", volume: 1, wait: false };
    case "terminal":
      return { type, text: "{pseudo} : {message}", raid: false, dur: 8000 };
    case "obs-scene":
      return { type, scene: "" };
    case "obs-source":
      return { type, scene: "", source: "", mode: "toggle" };
    case "obs-filter":
      return { type, source: "", filter: "", mode: "toggle" };
    case "var":
      return { type, name: "", op: "add", value: "1" };
    case "if":
      return { type, match: "all", conds: [{ left: "", op: "eq", right: "" }], then: [], else: [] };
    case "random":
      return { type, branches: [{ weight: 1, blocks: [] }, { weight: 1, blocks: [] }] };
    case "repeat":
      return { type, times: "2", blocks: [] };
    case "timeout":
      return { type, duration: 5, impact: 0, reason: "Tir K-OS de {tireur}", onFail: [] };
    case "mode":
      return { type, op: "on", scene: "" };
    case "emote-rain":
      return { type, ...RAIN_DEFAULTS };
    case "element-react":
      return { type, element: "", state: "", wait: false };
    case "element":
      return { type, op: "show", element: "" };
    case "stop":
      return { type };
  }
}

const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? v : v && typeof v === "object" ? (Object.values(v) as T[]) : []);
const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const str = (v: unknown, d: string) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : d);
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
const OPS: CondOp[] = ["eq", "ne", "lt", "gt", "le", "ge", "has"];

/** Remet d'aplomb une recette lue dans Firebase (tableaux vides supprimés, objets indexés…). */
export function normalizeRecipe(raw: unknown, depth = 1): Block[] {
  const out: Block[] = [];
  for (const item of arr<Record<string, unknown>>(raw)) {
    if (!item || typeof item !== "object" || typeof item.type !== "string" || !(item.type in BLOCK_LABELS)) continue;
    const type = item.type as Block["type"];
    const d = newBlock(type) as Record<string, unknown>;
    const sub = (v: unknown) => (depth >= MAX_DEPTH ? [] : normalizeRecipe(v, depth + 1));
    let b: Record<string, unknown>;
    switch (type) {
      case "if":
        b = {
          type,
          match: item.match === "any" ? "any" : "all",
          conds: arr<Record<string, unknown>>(item.conds).map((c) => ({ left: str(c?.left, ""), op: OPS.includes(c?.op as CondOp) ? c.op : "eq", right: str(c?.right, "") })),
          then: sub(item.then),
          else: sub(item.else),
        };
        break;
      case "random":
        b = { type, branches: arr<Record<string, unknown>>(item.branches).map((br) => ({ weight: Math.max(0, num(br?.weight, 1)), blocks: sub(br?.blocks) })) };
        break;
      case "repeat":
        b = { type, times: str(item.times, "2"), blocks: sub(item.blocks) };
        break;
      case "timeout": {
        const secs = (v: unknown, d: number, min: number) => Math.min(TIMEOUT_MAX_S, Math.max(min, Math.round(num(v, d))));
        b = { type, duration: secs(item.duration, 5, 1), impact: secs(item.impact, 0, 0), reason: str(item.reason, "Tir K-OS de {tireur}").slice(0, 500), onFail: sub(item.onFail) };
        break;
      }
      case "mode":
        b = { type, op: item.op === "off" ? "off" : "on", scene: str(item.scene, "") };
        break;
      case "emote-rain":
        b = { type, ...normalizeRain(item) };
        break;
      case "element":
        b = { type, op: item.op === "hide" ? "hide" : "show", element: str(item.element, "") };
        break;
      default:
        b = { type };
        for (const [k, def] of Object.entries(d)) {
          if (k === "type") continue;
          const v = item[k];
          b[k] = typeof def === "number" ? num(v, def) : typeof def === "boolean" ? bool(v, def) : str(v, def as string);
        }
    }
    if (type === "var") b.op = ["set", "add", "sub"].includes(item.op as string) ? item.op : "add";
    out.push(b as Block);
  }
  return out;
}

export function normalizeScene(id: string, raw: unknown): Scene {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return { id, name: str(r.name, "Scène").slice(0, 60) || "Scène", timeline: normalizeTimeline(r.timeline), ...(r.loop === true ? { loop: true } : {}) };
}

export function cleanVarName(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, "_")
    .replace(/[^a-z0-9_]/g, "")
    .replace(/^_+|_+$/g, "")
    .slice(0, 24);
}

export function toNumber(v: number | string): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const t = v.trim().replace(",", ".");
  if (!t || !/^-?\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}

/** Nombre saisi dans un champ : borné ; vide ou illisible = valeur par défaut (0 reste 0). */
export function clampNum(text: string, min: number, max: number, fallback: number): number {
  const n = text.trim() === "" ? NaN : Number(text);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

/** Remplit un texte à trous : {pseudo}, {user}, {message}, {var:nom}, {hasard:a-b}, {cible}, {tireur}, {cri}, {emote}. Un seul passage. */
export function fillText(tpl: string, v: TextVars): string {
  return tpl.replace(/\{(pseudo|user|message|cible|tireur|cri|emote|var:([a-z0-9_]+)|hasard:(-?\d+)-(-?\d+))\}/g, (whole, key: string, name?: string, a?: string, b?: string) => {
    if (key === "pseudo" || key === "user") return v.user;
    if (key === "message") return v.message;
    if (key === "emote") return v.emote ?? whole;
    if (key === "cible" || key === "tireur" || key === "cri") return v.shot ? v.shot[key] : whole;
    if (name !== undefined) return Object.hasOwn(v.vars, name) ? String(v.vars[name]) : whole;
    let lo = Number(a);
    let hi = Number(b);
    if (lo > hi) [lo, hi] = [hi, lo];
    const r = (v.rng ?? Math.random)();
    return String(Math.min(hi, lo + Math.floor(r * (hi - lo + 1))));
  });
}

export function evalCond(c: Cond, v: TextVars): boolean {
  const l = fillText(c.left, v);
  const r = fillText(c.right, v);
  const ln = toNumber(l);
  const rn = toNumber(r);
  const cmp = ln !== null && rn !== null ? ln - rn : l.toLowerCase().localeCompare(r.toLowerCase());
  switch (c.op) {
    case "eq":
      return cmp === 0;
    case "ne":
      return cmp !== 0;
    case "lt":
      return cmp < 0;
    case "gt":
      return cmp > 0;
    case "le":
      return cmp <= 0;
    case "ge":
      return cmp >= 0;
    case "has":
      return l.toLowerCase().includes(r.toLowerCase());
  }
}

export function evalConds(match: "all" | "any", conds: Cond[], v: TextVars): boolean {
  if (!conds.length) return true;
  return match === "all" ? conds.every((c) => evalCond(c, v)) : conds.some((c) => evalCond(c, v));
}

/** Choisit une branche selon les poids ; r dans [0,1[. -1 si tous les poids sont nuls. */
export function pickBranch(weights: number[], r: number): number {
  const total = weights.reduce((s, w) => s + (w > 0 ? w : 0), 0);
  if (total <= 0) return -1;
  let x = r * total;
  for (let i = 0; i < weights.length; i++) {
    if (weights[i] <= 0) continue;
    if (x < weights[i]) return i;
    x -= weights[i];
  }
  for (let i = weights.length - 1; i >= 0; i--) if (weights[i] > 0) return i;
  return -1;
}

const OP_SIGNS: Record<CondOp, string> = { eq: "=", ne: "≠", lt: "<", gt: ">", le: "≤", ge: "≥", has: "contient" };
const short = (t: string, n = 40) => (t.length > n ? `${t.slice(0, n)}…` : t);
const pretty = (t: string) => t.replace(/\{var:([a-z0-9_]+)\}/g, "$1");

/** Résumé lisible d'un bloc (titre de sa carte). elementName : nom d'un élément, ou d'une de ses réactions. */
export function blockSummary(b: Block, sceneName: (id: string) => string | null, elementName: (id: string, state?: string) => string | null = () => null): string {
  switch (b.type) {
    case "scene": {
      const n = b.scene ? sceneName(b.scene) : null;
      if (!n) return b.scene ? "Jouer une scène introuvable" : "Jouer une scène (à choisir)";
      return `Jouer « ${n} »${b.wait ? " (attendre la fin)" : ""}`;
    }
    case "wait":
      return `Attendre ${(b.ms / 1000).toLocaleString("fr-FR")} s`;
    case "speak":
      return `Parler : « ${short(b.text)} »`;
    case "sound":
      return b.name ? `Son « ${b.name} »` : "Jouer un son";
    case "terminal":
      return `Terminal : « ${short(b.text)} »`;
    case "var": {
      const n = b.name || "?";
      return b.op === "set" ? `${n} = ${b.value}` : `${n} ${b.op === "add" ? "+" : "−"} ${b.value}`;
    }
    case "if": {
      const parts = b.conds.map((c) => `${pretty(c.left)} ${OP_SIGNS[c.op]} ${pretty(c.right)}`);
      return parts.length ? `Si ${parts.join(b.match === "all" ? " et " : " ou ")}` : "Si (toujours)";
    }
    case "random":
      return `Au hasard (${b.branches.map((br) => br.weight).join(" / ")})`;
    case "repeat":
      return `Répéter ${pretty(b.times)} fois`;
    case "timeout":
      return `Timeout ${b.duration} s${b.impact > 0 ? ` · impact ${b.impact} s` : ""}`;
    case "mode": {
      if (b.op === "off") return "Éteindre le mode";
      const n = b.scene ? sceneName(b.scene) : null;
      return n ? `Allumer le mode « ${n} »` : b.scene ? "Allumer un mode introuvable" : "Allumer un mode (à choisir)";
    }
    case "emote-rain":
      return `Pluie d'emotes (${b.count})`;
    case "element-react": {
      if (!b.element) return "Faire bouger un élément (à choisir)";
      const n = elementName(b.element);
      if (!n) return "Faire bouger : élément introuvable";
      if (!b.state) return `Faire bouger « ${n} » (à choisir)`;
      const r = elementName(b.element, b.state);
      return r ? `Faire bouger « ${n} » → « ${r} »${b.wait ? " (attendre la fin)" : ""}` : `Faire bouger « ${n} » : mouvement introuvable`;
    }
    case "element": {
      if (!b.element) return "Élément (à choisir)";
      const n = elementName(b.element);
      return !n ? "Élément introuvable" : b.op === "hide" ? `Retirer « ${n} »` : `Mettre « ${n} » à l'écran`;
    }
    default:
      return BLOCK_LABELS[b.type];
  }
}

/** Toutes les scènes utilisées par une recette (sous-listes comprises). */
export function sceneIdsUsed(blocks: Block[]): string[] {
  const out = new Set<string>();
  const walk = (list: Block[]) => {
    for (const b of list) {
      if ((b.type === "scene" || (b.type === "mode" && b.op === "on")) && b.scene) out.add(b.scene);
      else if (b.type === "if") (walk(b.then), walk(b.else));
      else if (b.type === "random") b.branches.forEach((br) => walk(br.blocks));
      else if (b.type === "repeat") walk(b.blocks);
      else if (b.type === "timeout") walk(b.onFail);
    }
  };
  walk(blocks);
  return [...out];
}

/** La recette contient-elle un bloc Timeout (sous-listes comprises) ? */
export function recipeHasTimeout(blocks: Block[] | undefined): boolean {
  const walk = (list: Block[]): boolean =>
    list.some((b) =>
      b.type === "timeout" ||
      (b.type === "if" && (walk(b.then) || walk(b.else))) ||
      (b.type === "random" && b.branches.some((br) => walk(br.blocks))) ||
      (b.type === "repeat" && walk(b.blocks)),
    );
  return Array.isArray(blocks) && walk(blocks);
}

/** Ancien protocole (étapes ou timeline) → recette « jouer cette scène ». */
export function migrateProtocol(p: Protocol): { recipe: Block[]; scene: Scene | null } {
  if (p.format === 2 || Array.isArray(p.recipe) || (p.recipe && typeof p.recipe === "object")) return { recipe: normalizeRecipe(p.recipe), scene: null };
  const steps = Array.isArray(p.steps) ? p.steps : [];
  if (p.mode !== "timeline" && !steps.length) return { recipe: [], scene: null };
  const id = `m-${p.id}`;
  const timeline = p.mode === "timeline" ? normalizeTimeline(p.timeline) : stepsToTimeline(steps);
  return { recipe: [{ type: "scene", scene: id, wait: true }], scene: { id, name: p.name, timeline } };
}
